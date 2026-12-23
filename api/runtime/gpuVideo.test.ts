import test from "node:test";
import assert from "node:assert/strict";
import { checkedCreate, isGpuAction, validReferencePath, handleGpuVideo } from "./_gpuVideo";

const brand="54ee57a4-0b4d-47dd-a5ab-de9422e42fec";
const production="a453f223-701c-4c02-b7b8-e223aa903690";
const requestId="cf53f223-701c-4c02-b7b8-e223aa903690";
const referenceStoragePath=`brands/${brand}/${production}/image/first.png`;
test("GPU dispatch recognizes only internal provider, supervisor and worker actions",()=>{
  assert.equal(isGpuAction({action:"gpu_provider_submit"}),true);
  assert.equal(isGpuAction({action:"gpu_provider_eligibility"}),true);
  assert.equal(isGpuAction({action:"gpu_provider_authorize"}),true);
  assert.equal(isGpuAction({action:"gpu_supervisor_claim"}),true);
  assert.equal(isGpuAction({action:"gpu_worker_complete"}),true);
  assert.equal(isGpuAction({action:"gpu_create"}),false);
  assert.equal(isGpuAction({action:"gpu_pair"}),false);
  assert.equal(isGpuAction({action:"mux"}),false);
});
test("GPU candidate request requires exact verified profile and a workspace-owned first frame",()=>{
  const body={requestId,prompt:"A woman steps outside",seconds:5,seed:2718,referenceStoragePath};
  assert.equal(checkedCreate(body,brand).reference_storage_path,referenceStoragePath);
  assert.throws(()=>checkedCreate({...body,seconds:3},brand));
  assert.throws(()=>checkedCreate({...body,referenceStoragePath:null},brand));
  assert.throws(()=>checkedCreate({...body,referenceStoragePath:"https://remote.example/img.png"},brand));
  assert.throws(()=>checkedCreate({...body,referenceStoragePath:`brands/${production}/other.png`},brand));
  assert.throws(()=>checkedCreate({...body,seed:-1},brand));
  assert.throws(()=>checkedCreate({...body,requestId:"not-uuid"},brand));
  assert.equal(validReferencePath(`brands/${brand}/../other.png`,brand),false);
});
test("GPU worker refuses to run unless explicit production opt-in is enabled",async()=>{
  const old=process.env.SPARK_GPU_ENABLED;
  process.env.SPARK_GPU_ENABLED="false";
  try {
    let code=0,payload:any;
    const res={setHeader(){},status(value:number){code=value;return this;},json(value:any){payload=value;return this;}};
    await handleGpuVideo({method:"POST",body:{action:"gpu_worker_claim"},headers:{}} as any,res as any);
    assert.equal(code,403);
    assert.match(payload.error,/disabled/);
  } finally {
    if (typeof old==="undefined") delete process.env.SPARK_GPU_ENABLED; else process.env.SPARK_GPU_ENABLED=old;
  }
});
test("eligibility checks authenticated owner only, does not query a job or leak config",async(t)=>{
  const env={SUPABASE_URL:"https://auth.spark.invalid",SUPABASE_PUBLISHABLE_KEY:"test-key",SPARK_GPU_ENABLED:"true",
    SPARK_GPU_OWNER_ID:brand,SPARK_GPU_SUPERVISOR_TOKEN:"test-only-secret-longer-than-32-characters"};
  const before=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));
  Object.assign(process.env,env);
  t.after(()=>Object.entries(before).forEach(([k,v])=>{if(v===undefined)delete process.env[k];else process.env[k]=v;}));
  let user=brand;
  t.mock.method(globalThis,"fetch",async(input:any)=>{
    const url=new URL(String(input));
    if(url.pathname==="/auth/v1/user")return new Response(JSON.stringify({id:user}));
    if(url.pathname==="/rest/v1/profiles")return new Response(JSON.stringify({access_status:"active"}));
    throw new Error("Eligibility must not query a private workspace or job");
  });
  let code=0,payload:any;
  const res={setHeader(){},status(value:number){code=value;return this;},json(value:any){payload=value;return this;}};
  const req={method:"POST",headers:{authorization:"Bearer verified-session"},body:{action:"gpu_provider_eligibility"}};
  await handleGpuVideo(req as any,res as any);
  assert.equal(code,200);
  assert.deepEqual(payload,{eligible:true,model:"ltx-2.3-experimental",maxSeconds:5,width:512,height:288});
  user=production;
  await handleGpuVideo(req as any,res as any);
  assert.equal(payload.eligible,false);
  assert.equal(JSON.stringify(payload).includes(env.SPARK_GPU_SUPERVISOR_TOKEN),false);
  process.env.SPARK_GPU_ENABLED="false";
  user=brand;
  await handleGpuVideo(req as any,res as any);
  assert.equal(payload.eligible,false);
});
test("included CU authorization requires enabled explicit owner and owned production",async(t)=>{
  const env={SUPABASE_URL:"https://auth.spark.invalid",SUPABASE_PUBLISHABLE_KEY:"test-key",SUPABASE_SERVICE_ROLE_KEY:"test-service-key",SPARK_GPU_ENABLED:"true",SPARK_GPU_OWNER_ID:brand,SPARK_GPU_SUPERVISOR_TOKEN:"test-only-secret-longer-than-32-characters"};
  const before=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));
  Object.assign(process.env,env);
  t.after(()=>Object.entries(before).forEach(([k,v])=>{if(v===undefined)delete process.env[k];else process.env[k]=v;}));
  let user=brand, owned=true;
  t.mock.method(globalThis,"fetch",async(input:any)=>{
    const url=new URL(String(input));
    if(url.pathname==="/auth/v1/user")return new Response(JSON.stringify({id:user}));
    if(url.pathname==="/rest/v1/profiles")return new Response(JSON.stringify({access_status:"active"}));
    if(url.pathname==="/rest/v1/brands")return new Response(JSON.stringify(owned?{id:brand}:null));
    if(url.pathname==="/rest/v1/productions") {
      assert.equal(url.searchParams.get("id"),"eq."+production);
      assert.equal(url.searchParams.get("brand_id"),"eq."+brand);
      return new Response(JSON.stringify(owned?{id:production}:null));
    }
    throw new Error("Unexpected authorization network request");
  });
  let code=0,payload:any;
  const res={setHeader(){},status(value:number){code=value;return this;},json(value:any){payload=value;return this;}};
  const req={method:"POST",headers:{authorization:"Bearer verified-session"},body:{action:"gpu_provider_authorize",brandId:brand,productionId:production}};
  await handleGpuVideo(req as any,res as any);
  assert.equal(code,200);
  assert.deepEqual(payload,{authorized:true,quota:"colab_compute_units",maxComputeUnits:10,noPaidFallback:true});
  user=production;
  await handleGpuVideo(req as any,res as any);
  assert.equal(code,403);
  user=brand;
  owned=false;
  await handleGpuVideo(req as any,res as any);
  assert.equal(code,403);
  owned=true;
  process.env.SPARK_GPU_ENABLED="false";
  await handleGpuVideo(req as any,res as any);
  assert.equal(code,403);
});
