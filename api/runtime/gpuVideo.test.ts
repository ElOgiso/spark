import test from "node:test";
import assert from "node:assert/strict";
import { checkedCreate, isGpuAction, validReferencePath, handleGpuVideo } from "./_gpuVideo";

const brand="54ee57a4-0b4d-47dd-a5ab-de9422e42fec";
const production="a453f223-701c-4c02-b7b8-e223aa903690";
const requestId="cf53f223-701c-4c02-b7b8-e223aa903690";
const referenceStoragePath=`brands/${brand}/${production}/image/first.png`;
test("GPU dispatch recognizes only internal provider, supervisor and worker actions",()=>{
  assert.equal(isGpuAction({action:"gpu_provider_submit"}),true);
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
