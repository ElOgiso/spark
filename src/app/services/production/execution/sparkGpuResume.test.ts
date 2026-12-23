import assert from "node:assert/strict";
import {test} from "node:test";
import {GenerationExecutionEngine} from "./executionEngine";
import {createDurableIdempotencyStore,createMemoryCheckpointJournal} from "./durableIdempotency";
import {createSparkGpuAdapter,SPARK_GPU_PROVIDER,SPARK_GPU_MODEL} from "./adapters/sparkGpuAdapter";
import {ProviderSubmissionRegistry} from "./providerSubmission";
import type {ProductionSpec} from "../specification/productionSpec";
import type {GenerationTask} from "../specification/generationTask";

const brandId="11111111-1111-4111-8111-111111111111";
const prodId="22222222-2222-4222-8222-222222222222";
const jobId="33333333-3333-4333-8333-333333333333";
const imgPath="brands/"+brandId+"/"+prodId+"/first.png", resultPath="brands/"+brandId+"/"+prodId+"/video/gpu-candidate-"+jobId+".mp4";
const base="https://private.example/storage/v1/object/sign/Spark/";
function spec(token="old"):ProductionSpec { return {
 version:1,project:{id:prodId,brandId,title:"GPU",status:"draft",aspectRatio:"16:9",targetDurationSec:5},creative:{intent:"A landscape"},routing:{defaultProvider:SPARK_GPU_PROVIDER,shotDecisions:[]},
 scenes:[{id:"scene",sceneNumber:1,title:"Scene",shots:[{id:"shot",shotNumber:1,title:"Shot",visualPrompt:"A landscape",compiledPrompt:"A landscape",durationSec:5,aspectRatio:"16:9",resolution:"512x288",keyframeUrl:base+imgPath+"?token="+token,references:{firstFrameUrl:base+imgPath+"?token="+token,characterRefs:[],locationRefs:[],styleRefs:[]},generationTasks:[]}]}],
 } as ProductionSpec; }
function task():GenerationTask {return {id:"shot_video",kind:"video",productionId:prodId,sceneId:"scene",shotId:"shot",aspectRatio:"16:9",durationSec:5,strategy:{modality:"video",strategy:"image_to_video"},requiredCapabilities:["image_to_video"],dependsOn:[],status:"planned",selectedProvider:SPARK_GPU_PROVIDER,selectedModel:SPARK_GPU_MODEL,fallbackProviders:["kling"]} as GenerationTask;}
test("durable GPU job survives new engine + signed first-frame refresh and does not resubmit",async()=>{
 ProviderSubmissionRegistry.clear();let state="queued",calls:string[]= [];
 const journal=createMemoryCheckpointJournal();
 const adapter=createSparkGpuAdapter(async(action,body)=>{calls.push(action);if(action==="gpu_provider_status")assert.equal(body.jobId,jobId);return {job:{id:jobId,production_id:prodId,brand_id:brandId,status:state,...(state==="review"?{videoUrl:base+resultPath,result_storage_path:resultPath,sha256:"a".repeat(64)}:{})}}});
 const engine=()=>new GenerationExecutionEngine({ports:{enableExperimentalGpu:true},adapters:new Map([["video:"+SPARK_GPU_PROVIDER,adapter]]),brandId,idempotencyStore:createDurableIdempotencyStore({journal,persistRemote:false,storage:null}),sleep:async()=>{}});
 const first=await engine().executeTask({spec:spec(),task:task()});
 assert.equal(first.execution.status,"polling",first.execution.error?.message);assert.equal(first.task.status,"running");
 assert.equal(calls.filter(a=>a==="gpu_provider_submit").length,1);
 state="running";ProviderSubmissionRegistry.clear();
 const second=await engine().executeTask({spec:spec("new"),task:first.task});
 assert.equal(second.execution.status,"polling");assert.equal(second.execution.id,first.execution.id);
 state="review";
 const third=await engine().executeTask({spec:spec("newer"),task:second.task});
 assert.equal(third.execution.status,"succeeded",third.execution.error?.message);
 assert.equal(third.execution.id,first.execution.id);assert.equal(third.asset?.storagePath,resultPath);
 assert.equal(third.execution.usage?.actualCost,undefined);
 assert.equal(calls.filter(a=>a==="gpu_provider_submit").length,1);
});

test("crash before submission response recovers by persisted execution request ID without retry",async()=>{
 ProviderSubmissionRegistry.clear();let requestId:string|undefined, submits=0, checks=0;
 const journal=createMemoryCheckpointJournal();
 const adapter=createSparkGpuAdapter(async(action,body)=>{
   if(action==="gpu_provider_submit"){submits++;requestId=String(body.requestId);throw new Error("504 Gateway Timeout: connection reset after send")}
   checks++;
   if(!body.jobId)assert.equal(body.requestId,requestId);
   return {job:{id:jobId,production_id:prodId,brand_id:brandId,status:"running"}};
 });
 const engine=()=>new GenerationExecutionEngine({ports:{enableExperimentalGpu:true},adapters:new Map([["video:"+SPARK_GPU_PROVIDER,adapter]]),brandId,idempotencyStore:createDurableIdempotencyStore({journal,persistRemote:false,storage:null}),sleep:async()=>{}});
 const first=await engine().executeTask({spec:spec(),task:task()});
 assert.equal(first.execution.status,"polling",first.execution.error?.message);assert.ok(first.execution.providerJobId?.includes(jobId));
 ProviderSubmissionRegistry.clear();
 const second=await engine().executeTask({spec:spec("refresh"),task:first.task});
 assert.equal(second.execution.status,"polling");assert.equal(second.execution.id,first.execution.id);
 assert.equal(submits,1);assert.equal(checks,2);
});

test("included CU authorization bypasses neither ownership nor USD cap and never records zero cost",async()=>{
 ProviderSubmissionRegistry.clear();
 let submits=0, authorizedChecks=0;
 const adapter=createSparkGpuAdapter(async(action)=>{if(action==="gpu_provider_submit")submits++;return {job:{id:jobId,brand_id:brandId,production_id:prodId,status:"queued"}}});
 const engine=(allowed:boolean)=>new GenerationExecutionEngine({ports:{enableExperimentalGpu:true,authorizeExperimentalGpu:async scope=>{authorizedChecks++;assert.equal(scope.brandId,brandId);assert.equal(scope.productionId,prodId);return allowed}},adapters:new Map([["video:"+SPARK_GPU_PROVIDER,adapter]]),brandId,requireCredits:true,sleep:async()=>{}});
 const denied=await engine(false).executeTask({spec:spec(),task:task()});
 assert.equal(denied.execution.status,"failed");assert.equal(submits,0);
 const capped=spec();(capped.routing as any).budget={maxProviderCost:1};
 const blocked=await engine(true).executeTask({spec:capped,task:task()});
 assert.equal(blocked.execution.status,"failed");assert.equal(submits,0);assert.equal(authorizedChecks,1);
 const allowed=await engine(true).executeTask({spec:spec(),task:task()});
 assert.equal(allowed.execution.status,"polling",allowed.execution.error?.message);
 assert.equal(submits,1);assert.equal(allowed.execution.metadata?.gpuUsdStatus,"UNKNOWN");assert.equal(allowed.execution.usage?.actualCost,undefined);
});

test("workspace re-open status-only recovery projects candidate, never starts another render/master",async()=>{
 const {reconcilePendingGpuProduction,hasPendingGpuProduction}=await import("./reconcilePendingGpuProduction");
 const {attachGenerationTasksToSpec}=await import("../generation/generationPlanner");
 ProviderSubmissionRegistry.clear();let submits=0,state="queued";const journal=createMemoryCheckpointJournal();
 const adapter=createSparkGpuAdapter(async(action)=>{if(action==="gpu_provider_submit")submits++;return {job:{id:jobId,brand_id:brandId,production_id:prodId,status:state,...(state==="review"?{videoUrl:base+resultPath,result_storage_path:resultPath,sha256:"a".repeat(64)}:{})}}});
 const adapters=new Map([["video:"+SPARK_GPU_PROVIDER,adapter]]);
 const store=()=>createDurableIdempotencyStore({journal,persistRemote:false,storage:null});
 const first=await new GenerationExecutionEngine({ports:{enableExperimentalGpu:true},adapters,brandId,idempotencyStore:store(),sleep:async()=>{}}).executeTask({spec:spec(),task:task()});
 const production:any={id:prodId,brandId,status:"Generating",reasoning:{productionSpec:attachGenerationTasksToSpec(spec("new-token"),[first.task])},scenes:[]};
 assert.equal(hasPendingGpuProduction(production,brandId),true);
 const pending=await reconcilePendingGpuProduction(production,{userId:"owner",brandId},{adapters,idempotencyStore:store()});assert.equal(pending,null);
 state="review";
 const recovered=await reconcilePendingGpuProduction(production,{userId:"owner",brandId},{adapters,idempotencyStore:store()});
 assert.ok(recovered);assert.equal(recovered.status,"Generating");assert.equal(recovered.videoUrl,undefined);
 assert.equal(recovered.reasoning.gpuReconciliation.verified,true);assert.equal(submits,1);
 assert.equal(hasPendingGpuProduction(recovered,brandId),false);
 const foreign=await reconcilePendingGpuProduction(production,{userId:"owner",brandId:jobId},{adapters,idempotencyStore:store()});
 assert.equal(foreign,null);assert.equal(submits,1);
});
