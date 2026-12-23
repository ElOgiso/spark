import test from "node:test";
import assert from "node:assert/strict";
import {checkFilmRunIntent,workerLeaseScope,isFilmRunAction,handleFilmRunQueue} from "./_filmRunQueue";
const id="54ee57a4-0b4d-47dd-a5ab-de9422e42fec";
test("film queue never accepts implicit spending or arbitrary payloads",()=>{
 const now=Date.parse("2026-12-23T12:00:00Z");
 const base={requestId:id,notBefore:"2026-12-23T12:10:00Z",includedComputeOnly:true,noPaidFallback:true};
 assert.deepEqual(checkFilmRunIntent({...base,provider:"paid-model",prompt:"ignored"},now),{p_request:id,p_not_before:"2026-12-23T12:10:00.000Z"});
 assert.throws(()=>checkFilmRunIntent({...base,noPaidFallback:false},now));
 assert.throws(()=>checkFilmRunIntent({...base,includedComputeOnly:false},now));
 assert.throws(()=>checkFilmRunIntent({...base,notBefore:"tomorrow"},now));
 assert.throws(()=>checkFilmRunIntent({...base,notBefore:"2026-12-20T12:00:00Z"},now));
 assert.throws(()=>checkFilmRunIntent({...base,notBefore:"2027-12-20T12:00:00Z"},now));
});
test("lease continuation requires exact scoped run, token and optional canonical event ID",()=>{
 assert.deepEqual(workerLeaseScope({jobId:id,leaseId:id}),{p_id:id,p_lease:id,p_checkpoint:null});
 assert.throws(()=>workerLeaseScope({jobId:id,leaseId:"wrong"}));
 assert.throws(()=>workerLeaseScope({jobId:id,leaseId:id,checkpointEventId:"not-an-event-id"}));
});
test("dispatch isolated from existing provider routes",()=>{
 assert.equal(isFilmRunAction({action:"film_run_worker_claim"}),true);
 assert.equal(isFilmRunAction({action:"film_run_enqueue"}),true);
 assert.equal(isFilmRunAction({action:"gpu_provider_submit"}),false);
 assert.equal(isFilmRunAction({provider:"openai",endpoint:"/v1/chat/completions"}),false);
});
test("disabled worker rejects before any network or queue access",async(t)=>{
 const old=process.env.SPARK_FILM_RUN_ENABLED;process.env.SPARK_FILM_RUN_ENABLED="false";
 t.after(()=>{if(old===undefined)delete process.env.SPARK_FILM_RUN_ENABLED;else process.env.SPARK_FILM_RUN_ENABLED=old;});
 t.mock.method(globalThis,"fetch",async()=>{throw Error("Unexpected network");});
 let code=0;
 const res={setHeader(){},status(value:number){code=value;return this;},json(){return this;}};
 await handleFilmRunQueue({method:"POST",body:{action:"film_run_worker_claim"},headers:{}} as any,res as any);
 assert.equal(code,403);
});
test("expired work is exposed to an authenticated worker as reconcile-only and never a new submit",async(t)=>{
 const env={SPARK_FILM_RUN_ENABLED:"true",SPARK_FILM_RUN_HOST_READY:"true",SPARK_FILM_RUN_OWNER_ID:id,
   SPARK_FILM_RUN_WORKER_TOKEN:"mock-only-token-12345678901234567890",SUPABASE_URL:"https://test.spark.invalid",SUPABASE_SERVICE_ROLE_KEY:"mock-service"};
 const old=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));Object.assign(process.env,env);
 t.after(()=>Object.entries(old).forEach(([k,v])=>{if(v===undefined)delete process.env[k];else process.env[k]=v;}));
 let called=0;
 t.mock.method(globalThis,"fetch",async(input:any)=>{
  called++;
  assert.equal(new URL(String(input)).pathname,"/rest/v1/rpc/film_run_claim");
  return new Response(JSON.stringify([{id,request_id:id,brand_id:id,production_id:id,state:"leased",lease_mode:"reconcile_only",lease_id:id,lease_until:"2026-12-23T16:00:00Z",owner_id:"private-owner"}]));
 });
 let code=0,payload:any;
 const res={setHeader(){},status(value:number){code=value;return this;},json(value:any){payload=value;return this;}};
 await handleFilmRunQueue({method:"POST",body:{action:"film_run_worker_claim"},headers:{authorization:"Bearer wrong"}} as any,res as any);
 assert.equal(code,403);assert.equal(called,0);
 await handleFilmRunQueue({method:"POST",body:{action:"film_run_worker_claim"},headers:{authorization:"Bearer "+env.SPARK_FILM_RUN_WORKER_TOKEN}} as any,res as any);
 assert.equal(code,200);assert.equal(called,1);
 assert.equal(payload.run.maySubmitNewWork,false);assert.equal(payload.run.leaseId,id);
 assert.equal(payload.run.owner_id,undefined);
 assert.equal(JSON.stringify(payload).includes(env.SPARK_FILM_RUN_WORKER_TOKEN),false);
});
test("owner status does not expose lease or another ownership scope",async(t)=>{
 const env={SPARK_FILM_RUN_ENABLED:"false",SPARK_FILM_RUN_HOST_READY:"false",SPARK_FILM_RUN_OWNER_ID:id,
   SUPABASE_URL:"https://test.spark.invalid",SUPABASE_PUBLISHABLE_KEY:"mock-pub",SUPABASE_SERVICE_ROLE_KEY:"mock-service"};
 const old=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));Object.assign(process.env,env);
 t.after(()=>Object.entries(old).forEach(([k,v])=>{if(v===undefined)delete process.env[k];else process.env[k]=v;}));
 t.mock.method(globalThis,"fetch",async(input:any)=>{
  const url=new URL(String(input));
  if(url.pathname==="/auth/v1/user")return new Response(JSON.stringify({id}));
  if(url.pathname==="/rest/v1/profiles")return new Response(JSON.stringify({access_status:"active"}));
  if(url.pathname==="/rest/v1/brands"||url.pathname==="/rest/v1/productions")return new Response(JSON.stringify({id}));
  if(url.pathname==="/rest/v1/film_run_intents"){
    assert.equal(url.searchParams.get("owner_id"),"eq."+id);assert.equal(url.searchParams.get("brand_id"),"eq."+id);
    assert.equal(url.searchParams.get("production_id"),"eq."+id);assert.ok(!url.searchParams.get("select")?.includes("lease_id"));
    return new Response(JSON.stringify([{id,state:"queued"}]));
  }
  throw new Error("Unexpected request "+url.pathname);
 });
 let code=0,payload:any;
 const res={setHeader(){},status(value:number){code=value;return this;},json(value:any){payload=value;return this;}};
 await handleFilmRunQueue({method:"POST",body:{action:"film_run_status",brandId:id,productionId:id},headers:{authorization:"Bearer verified-user"}} as any,res as any);
 assert.equal(code,200);assert.equal(payload.enabled,false);assert.equal(payload.runs[0].id,id);
 assert.equal(payload.runs[0].lease_id,undefined);
});
