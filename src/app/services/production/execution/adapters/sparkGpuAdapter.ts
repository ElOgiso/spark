/** Owner-scoped, experimental GPU adapter. Never part of default automatic routing. */
import { runtimeFetch } from "../../../../backend/runtimeFetch";
import { extractSparkStoragePath } from "../../mediaUrlUtils";
import { makeExecutionError } from "../errors";
import type { ProviderGenerationRequest, ProviderJobStatus } from "../types";
import type { MediaProviderAdapter } from "./types";

export const SPARK_GPU_PROVIDER = "spark_gpu";
export const SPARK_GPU_MODEL = "ltx-2.3-experimental";
type Scope = {brandId:string;productionId:string};
type Job = {id:string;brand_id:string;production_id:string;status:string;progress?:number;message?:string;videoUrl?:string;result_storage_path?:string;sha256?:string};
type Transport = (action:string, body:Record<string,unknown>)=>Promise<{job:Job}>;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validUuid=(x:unknown):x is string=>typeof x==="string"&&uuid.test(x);
const noRetry=(msg:string)=>makeExecutionError("unsupported_capability",msg,{retryable:false});
async function defaultTransport(action:string,body:Record<string,unknown>):Promise<{job:Job}>{
 const response=await runtimeFetch("/api/runtime/video",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,...body})});
 if(!response.ok)throw makeExecutionError("provider_unavailable","Experimental GPU service could not complete the request. No fallback is authorized.",{retryable:false});
 const data=await response.json();if(!data?.job||!validUuid(data.job.id))throw makeExecutionError("provider_unavailable","GPU service did not return a valid job.",{retryable:false});
 return data;
}
function scopedJobId(scope:Scope,id:string){return [SPARK_GPU_PROVIDER,scope.brandId,scope.productionId,id].join(":")}
function parseJobId(composite:string):Scope&{jobId:string}{const [provider,brandId,productionId,jobId,...rest]=composite.split(":");if(provider!==SPARK_GPU_PROVIDER||rest.length||![brandId,productionId,jobId].every(validUuid))throw noRetry("Invalid scoped GPU job ID.");return {brandId,productionId,jobId}}
async function requestUuid(executionId:string){if(validUuid(executionId))return executionId;const bytes=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(executionId)));bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;const hex=Array.from(bytes.slice(0,16)).map(x=>x.toString(16).padStart(2,"0")).join("");return hex.replace(/^(........)(....)(....)(....)(............)$/,"$1-$2-$3-$4-$5")}
function normalize(scope:Scope,job:Job):ProviderJobStatus{
 if(!validUuid(job.id)||job.brand_id!==scope.brandId||job.production_id!==scope.productionId)throw noRetry("GPU job workspace mismatch.");
 const raw={provider:SPARK_GPU_PROVIDER,model:SPARK_GPU_MODEL,progress:job.progress,resultStoragePath:job.result_storage_path,sha256:job.sha256};
 const providerJobId=scopedJobId(scope,job.id);
 if(job.status==="review"){
  if(!job.videoUrl||!job.videoUrl.startsWith("https://")||!job.result_storage_path||!/^[a-f0-9]{64}$/i.test(job.sha256||"")||extractSparkStoragePath(job.videoUrl)!==job.result_storage_path||!job.result_storage_path.startsWith("brands/"+scope.brandId+"/"+scope.productionId+"/"))return {providerJobId,status:"failed",errorMessage:"GPU output verification evidence is incomplete."};
  return {providerJobId,status:"succeeded",outputUrl:job.videoUrl,raw};
 }
 if(job.status==="queued"||job.status==="starting")return {providerJobId,status:"queued",raw};
 if(job.status==="running"||job.status==="verifying")return {providerJobId,status:"running",raw};
 if(job.status==="cancelled")return {providerJobId,status:"cancelled",raw};
 return {providerJobId,status:"failed",errorMessage:job.message||"GPU job failed or returned an unrecognized state.",raw};
}
export function createSparkGpuAdapter(transport:Transport=defaultTransport):MediaProviderAdapter {
 return {
  providerId:SPARK_GPU_PROVIDER,
  capabilities:()=>({providerId:SPARK_GPU_PROVIDER,mediaTypes:["video"],strategies:["image_to_video"],capabilities:["image_to_video","first_frame_conditioning","native_audio"],requiresCredentials:["SPARK_GPU_ENABLED","SPARK_GPU_SUPERVISOR_TOKEN","SPARK_GPU_OWNER_ID"],statusMechanism:"poll",knownLimitations:["Experimental owner-only worker; 5s, 512x288, 16:9; exactly one existing first-frame asset; no paid fallback."]}),
  async submit(req:ProviderGenerationRequest){
   if(req.providerId!==SPARK_GPU_PROVIDER||req.model!==SPARK_GPU_MODEL||!validUuid(req.brandId)||!validUuid(req.productionId)||!req.executionId||req.modality!=="video")throw noRetry("GPU provider requires explicit scoped LTX model and execution.");
   if(req.durationSec!==5||req.aspectRatio!=="16:9"||req.resolution!=="512x288")throw noRetry("GPU accepts only a 5s 512x288 16:9 shot.");
   if(req.inputs.length!==1||req.inputs[0].role!=="first_frame")throw noRetry("GPU accepts exactly one first-frame input.");
   const path=extractSparkStoragePath(req.inputs[0].url);
   if(!path||!path.startsWith("brands/"+req.brandId+"/")||path.includes("..")||!(/\.(png|jpe?g|webp)$/i.test(path)))throw noRetry("First frame must be private Spark storage belonging to this brand.");
   const scope={brandId:req.brandId,productionId:req.productionId};
   const body={...scope,requestId:await requestUuid(req.executionId),prompt:req.prompt,negativePrompt:req.negativePrompt||"",seconds:5,seed:2718,referenceStoragePath:path};
   const result=await transport("gpu_provider_submit",body);
   const status=normalize(scope,result.job);
   return {providerJobId:status.providerJobId,status:status.status,progress:result.job.progress,raw:status.raw};
  },
  async getStatus(id){const {jobId,...scope}=parseJobId(id);const {job}=await transport("gpu_provider_status",{...scope,jobId});return normalize(scope,job)},
  async cancel(id){const {jobId,...scope}=parseJobId(id);const {job}=await transport("gpu_provider_cancel",{...scope,jobId});return {cancelled:normalize(scope,job).status==="cancelled"}},
  async normalizeOutput(status){
   if(status.status!=="succeeded"||!status.outputUrl||!status.raw?.sha256)throw makeExecutionError("output_unavailable","GPU candidate is not verified.");
   return {mediaType:"video",sourceUrl:status.outputUrl,mimeType:"video/mp4",width:512,height:288,durationSec:5,providerJobId:status.providerJobId,metadata:{...status.raw,nativeAudio:true}};
  }
 };
}
