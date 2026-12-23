import test from "node:test";
import assert from "node:assert/strict";
import {buildMuseCall,validateMuseRequest,museSize,deterministicMuseClaim,sendMuseImage,handleMuseImage} from "./_museImage";
const brand="54ee57a4-0b4d-47dd-a5ab-de9422e42fec";
const taskId="task_1",executionId="exec_1";
const path=`brands/${brand}/production/image/locked.png`;
const fixture="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/b2QAAAAASUVORK5CYII=";
test("Muse request uses only official fixed endpoint, one PNG, hashed user ID",()=>{
 const result=buildMuseCall({prompt:"A village",size:"1280x720",userId:brand});
 assert.equal(result.url,"https://api.meta.ai/v1/images/generations");
 assert.equal(result.body.model,"muse-image-2.0");
 assert.equal(result.body.n,1);
 assert.equal(result.body.response_format,"b64_json");
 assert.match(result.body.safety_identifier,/^[a-f0-9]{64}$/);
 assert.notEqual(result.body.safety_identifier,brand);
 const edit=buildMuseCall({prompt:"Edit @Image1",size:"1280x720",userId:brand,references:[`data:image/png;base64,${fixture}`]});
 assert.equal(edit.url,"https://api.meta.ai/v1/images/edits");
 assert.equal(edit.body.images?.length,1);
 assert.throws(()=>buildMuseCall({prompt:"x",size:"1280x720",userId:brand,references:["https://localhost/secret"]}));
});
test("Muse pilot validates size, exact private paths, reference tags, output count",()=>{
 const body={model:"muse-image-2.0",prompt:"Edit @Image1",taskId,executionId,referenceStoragePaths:[path],aspectRatio:"16:9"};
 assert.equal(validateMuseRequest(body,brand).size,"1280x720");
 assert.throws(()=>validateMuseRequest({...body,referenceStoragePaths:["https://localhost/img.png"]},brand));
 assert.throws(()=>validateMuseRequest({...body,prompt:"@Image2"},brand));
 assert.throws(()=>validateMuseRequest({...body,n:2},brand));
 assert.throws(()=>validateMuseRequest({...body,referenceStoragePaths:Array.from({length:11},(_,i)=>path+i)},brand));
 assert.throws(()=>museSize("16:9","3840x2160"));
 assert.equal(deterministicMuseClaim(brand),deterministicMuseClaim(brand));
});
test("Muse transport does not retry an unknown outcome",async()=>{
 let calls=0;
 const fake=async()=>{calls++;throw Error("network reset");};
 await assert.rejects(()=>sendMuseImage({prompt:"test",size:"1280x720",userId:brand,apiKey:"fixture"},fake as typeof fetch),/unknown/);
 assert.equal(calls,1);
});
test("synthetic PNG fixture parser expects b64 and exact returned metadata",async()=>{
 const good=async()=>new Response(JSON.stringify({data:[{b64_json:fixture}],output_format:"png",size:"1x1"}));
 const result=await sendMuseImage({prompt:"fixture",size:"1x1",userId:brand,apiKey:"fixture"},good as typeof fetch);
 assert.equal(result.width,1);assert.equal(result.height,1);
 const wrong=async()=>new Response(JSON.stringify({data:[{url:"https://bad.example/"}],output_format:"png",size:"1x1"}));
 await assert.rejects(()=>sendMuseImage({prompt:"fixture",size:"1x1",userId:brand,apiKey:"fixture"},wrong as typeof fetch),/base64/);
});
test("disabled Muse fails before any reservation/storage/provider network",async(t)=>{
 const prev=process.env.SPARK_MUSE_ENABLED;process.env.SPARK_MUSE_ENABLED="false";
 t.after(()=>{if(prev===undefined)delete process.env.SPARK_MUSE_ENABLED;else process.env.SPARK_MUSE_ENABLED=prev;});
 t.mock.method(globalThis,"fetch",async()=>{throw Error("Unexpected live request")});
 let code=0,payload:any;const res={setHeader(){},status(v:number){code=v;return this;},json(v:any){payload=v;return this;}};
 await handleMuseImage({body:{action:"muse_image_eligibility"}} as any,res as any,brand);
 assert.equal(payload.eligible,false);
 await handleMuseImage({body:{action:"muse_image_submit"}} as any,res as any,brand);
 assert.equal(code,403);assert.equal(payload.submissionState,"not_submitted");
});
test("Muse requires scoped canonical reservation before any provider call",async(t)=>{
 const env={SPARK_MUSE_ENABLED:"true",SPARK_MUSE_OWNER_ID:brand,SPARK_MUSE_MODEL_API_KEY:"test-fixture-only",SUPABASE_URL:"https://test.spark.invalid",SUPABASE_SERVICE_ROLE_KEY:"test-service"};
 const old=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));Object.assign(process.env,env);
 t.after(()=>Object.entries(old).forEach(([k,v])=>{if(v===undefined)delete process.env[k];else process.env[k]=v;}));
 const production="a453f223-701c-4c02-b7b8-e223aa903690";
 const seen:string[]=[];
 t.mock.method(globalThis,"fetch",async(input:any)=>{
  const url=new URL(String(input));seen.push(url.pathname);
  if(url.pathname==="/rest/v1/brands"||url.pathname==="/rest/v1/productions")return new Response(JSON.stringify({id:brand}));
  if(url.pathname==="/rest/v1/credit_reservations"){
    assert.equal(url.searchParams.get("user_id"),"eq."+brand);
    assert.equal(url.searchParams.get("idempotency_key"),`eq.res_${production}_${taskId}`);
    return new Response("null");
  }
  throw Error("Unexpected provider or storage request");
 });
 let code=0,payload:any;const res={setHeader(){},status(v:number){code=v;return this;},json(v:any){payload=v;return this;}};
 await handleMuseImage({body:{action:"muse_image_submit",brandId:brand,productionId:production,taskId,executionId,model:"muse-image-2.0",prompt:"test"}} as any,res as any,brand);
 assert.equal(code,402);assert.equal(payload.submissionState,"not_submitted");
 assert.equal(seen.length,3);
});
test("existing fenced Muse request never submits again when no result was recorded",async(t)=>{
 const env={SPARK_MUSE_ENABLED:"true",SPARK_MUSE_OWNER_ID:brand,SPARK_MUSE_MODEL_API_KEY:"test-fixture-only",SUPABASE_URL:"https://test.spark.invalid",SUPABASE_SERVICE_ROLE_KEY:"test-service"};
 const old=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));Object.assign(process.env,env);
 t.after(()=>Object.entries(old).forEach(([k,v])=>{if(v===undefined)delete process.env[k];else process.env[k]=v;}));
 const production="a453f223-701c-4c02-b7b8-e223aa903690";
 const seen:string[]=[];
 t.mock.method(globalThis,"fetch",async(input:any)=>{
  const url=new URL(String(input));seen.push(url.pathname);
  if(url.pathname==="/rest/v1/brands"||url.pathname==="/rest/v1/productions")return new Response(JSON.stringify({id:brand}));
  if(url.pathname==="/rest/v1/credit_reservations")return new Response(JSON.stringify({id:brand,status:"RESERVED",amount:1,estimated_provider_cost_usd:.01,metadata:{provider:"muse",model:"muse-image-2.0",taskId}}));
  if(url.pathname==="/rest/v1/production_events")return new Response(JSON.stringify({id:deterministicMuseClaim(brand),metadata:{evidence:{}}}));
  if(url.pathname==="/rest/v1/production_assets")return new Response("null");
  throw Error("Duplicate touched provider");
 });
 let code=0,payload:any;const res={setHeader(){},status(v:number){code=v;return this;},json(v:any){payload=v;return this;}};
 await handleMuseImage({body:{action:"muse_image_status",brandId:brand,productionId:production,taskId}} as any,res as any,brand);
 assert.equal(code,409);assert.equal(payload.submissionState,"unknown");
 assert.ok(seen.includes("/rest/v1/production_assets"));
 assert.ok(!seen.includes("/v1/images/generations"));
});
