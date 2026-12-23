import assert from "node:assert/strict";
import {test} from "node:test";
import {createSparkGpuAdapter,SPARK_GPU_MODEL,SPARK_GPU_PROVIDER} from "./sparkGpuAdapter";
import {createDefaultAdapterRegistry,resolveAdapterForTask} from "./registry";
import {routeMediaCapability} from "../../capability/router";
import {listProviderModelCandidates} from "../../capability/registry";
import type {ProviderGenerationRequest} from "../types";

const brandId="11111111-1111-4111-8111-111111111111";
const productionId="22222222-2222-4222-8222-222222222222";
const id="33333333-3333-4333-8333-333333333333";
const path="brands/"+brandId+"/"+productionId+"/first.png";
const url="https://private.example/storage/v1/object/sign/Spark/"+path;
const request:ProviderGenerationRequest={providerId:SPARK_GPU_PROVIDER,model:SPARK_GPU_MODEL,modality:"video",prompt:"Original scene",aspectRatio:"16:9",durationSec:5,resolution:"512x288",brandId,productionId,taskId:"scene",executionId:id,inputs:[{role:"first_frame",url}]};
test("experimental GPU is excluded from default adapter and model candidates",()=>{
 assert.equal(resolveAdapterForTask(createDefaultAdapterRegistry(),SPARK_GPU_PROVIDER,"video"),undefined);
 assert.equal(listProviderModelCandidates().some(c=>c.providerId===SPARK_GPU_PROVIDER),false);
 assert.equal(listProviderModelCandidates({providerIds:[SPARK_GPU_PROVIDER],requireAdapter:true}).length,0);
 const candidate=listProviderModelCandidates({providerIds:[SPARK_GPU_PROVIDER],requireAdapter:true,enableExperimentalGpu:true});
 assert.equal(candidate.length,1);
 assert.deepEqual(candidate[0].effective.output.aspectRatios,["16:9"]);
 assert.deepEqual(candidate[0].effective.output.duration?.supportedValues,[5]);
 assert.equal(candidate[0].effective.references.supportsMultipleReferences,false);
});
test("GPU submit and polling use one scoped persisted job; queued is not success",async()=>{
 const calls:Array<{action:string,body:Record<string,unknown>}>=[];
 let status="queued";const a=createSparkGpuAdapter(async(action,body)=>{calls.push({action,body});return {job:{id,brand_id:brandId,production_id:productionId,status}}});
 const queued=await a.submit(request);
 assert.equal(queued.status,"queued");
 assert.equal(calls[0].body.requestId,id);
 assert.equal(calls[0].body.referenceStoragePath,path);
 assert.equal(calls[0].action,"gpu_provider_submit");
 status="running";const running=await a.getStatus(queued.providerJobId);
 assert.equal(running.status,"running");
 assert.equal(calls[1].body.jobId,id);
 status="review";assert.equal((await a.getStatus(queued.providerJobId)).status,"failed");
});
test("unsupported dimensions, extra refs, foreign storage and offline transport fail closed",async()=>{
 let sent=0;const a=createSparkGpuAdapter(async()=>{sent++;throw new Error("offline")});
 const cases=[{...request,durationSec:8},{...request,aspectRatio:"9:16"},{...request,resolution:"720p"},{...request,inputs:[...request.inputs,{role:"reference" as const,url}]},{...request,inputs:[{role:"first_frame" as const,url:url.replace(brandId,productionId)}]}];
 for(const candidate of cases)await assert.rejects(()=>a.submit(candidate));
 assert.equal(sent,0);
 await assert.rejects(()=>a.submit(request));assert.equal(sent,1);
});
test("only server-verified private video normalizes; mismatched brand rejected",async()=>{
 const resultPath="brands/"+brandId+"/"+productionId+"/video/candidate.mp4";
 const resultUrl="https://private.example/storage/v1/object/sign/Spark/"+resultPath;
 const a=createSparkGpuAdapter(async()=>({job:{id,brand_id:brandId,production_id:productionId,status:"review",videoUrl:resultUrl,result_storage_path:resultPath,sha256:"a".repeat(64)}}));
 const job=await a.submit(request);const status=await a.getStatus(job.providerJobId);assert.equal(status.status,"succeeded");
 const out=await a.normalizeOutput(status);assert.equal(out.width,512);assert.equal(out.durationSec,5);assert.equal(out.metadata.nativeAudio,true);
 const b=createSparkGpuAdapter(async()=>({job:{id,brand_id:productionId,production_id:productionId,status:"queued"}}));await assert.rejects(()=>b.submit(request));
});

test("explicit GPU capability route has no paid alternatives; normal router never chooses GPU",()=>{
 const candidates=listProviderModelCandidates({providerIds:[SPARK_GPU_PROVIDER],requireAdapter:true,enableExperimentalGpu:true});
 const requirements={modality:"video" as const,generationMode:"image_to_video" as const,output:{durationSeconds:5,aspectRatio:"16:9",resolution:"512x288",requiresNativeAudio:true},preferences:{manualOverride:true,preferredProviderId:SPARK_GPU_PROVIDER,preferredModelId:SPARK_GPU_MODEL}};
 const enabled=routeMediaCapability(requirements,{candidates});
 assert.equal(enabled.selected?.providerId,SPARK_GPU_PROVIDER);
 assert.deepEqual(enabled.fallbackPlan,[]);
 const rejected=routeMediaCapability({...requirements,output:{...requirements.output,durationSeconds:8}},{candidates});
 assert.equal(rejected.selected,undefined);assert.deepEqual(rejected.fallbackPlan,[]);
 const disabled=routeMediaCapability(requirements);
 assert.equal(disabled.selected,undefined);assert.deepEqual(disabled.fallbackPlan,[]);
});
