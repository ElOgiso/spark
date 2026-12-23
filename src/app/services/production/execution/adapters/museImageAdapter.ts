/** Experimental explicit image provider, never an implicit fallback. */
import { runtimeFetch } from "../../../../backend/runtimeFetch";
import { extractSparkStoragePath } from "../../mediaUrlUtils";
import { makeExecutionError } from "../errors";
import type { ProviderGenerationRequest,ProviderJobStatus } from "../types";
import type { MediaProviderAdapter } from "./types";
export const MUSE_IMAGE_PROVIDER="muse";
export const MUSE_IMAGE_MODEL="muse-image-2.0";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Scope={brandId:string;productionId:string;taskId:string};
type Image={providerJobId:string;imageUrl:string;storagePath:string;width:number;height:number;costUsd:number};
type Transport=(action:string,payload:Record<string,unknown>)=>Promise<{image:Image}>;
const invalid=(msg:string)=>makeExecutionError("invalid_request",msg,{retryable:false,retryability:"DO_NOT_RETRY"});
const unknown=(msg:string)=>makeExecutionError("unknown_submission",msg,{retryable:false,retryability:"RECONCILE_FIRST"});
async function transport(action:string,payload:Record<string,unknown>){
 let response:Response;
 try{response=await runtimeFetch("/api/runtime/image",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({provider:MUSE_IMAGE_PROVIDER,action,...payload})})}
 catch{throw unknown("Muse request outcome unavailable; do not retry or switch providers.")}
 let body:any;try{body=await response.json()}catch{throw unknown("Muse response unreadable; reconcile existing request.")}
 if(!response.ok){
  if(action==="muse_image_submit"&&[400,402,403].includes(response.status)&&body?.submissionState==="not_submitted")throw invalid("Muse stopped before submission: "+String(body.error||"unavailable").slice(0,200));
  throw unknown("Muse submission or result remains unverified; do not retry.")
 }
 if(!body?.image)throw unknown("Muse image response incomplete.");
 return body;
}
function composite(scope:Scope,id:string){return [MUSE_IMAGE_PROVIDER,scope.brandId,scope.productionId,encodeURIComponent(scope.taskId),id].join("|")}
function parse(id:string):Scope{
 const [provider,brandId,productionId,task,...rest]=id.split("|");
 if(provider!==MUSE_IMAGE_PROVIDER||!uuid.test(brandId||"")||!uuid.test(productionId||"")||!task||rest.length!==1||!uuid.test(rest[0]))throw invalid("Invalid Muse job scope.");
 return {brandId,productionId,taskId:decodeURIComponent(task)};
}
function status(scope:Scope,image:Image):ProviderJobStatus{
 if(!uuid.test(image.providerJobId)||!image.imageUrl||!image.storagePath?.startsWith("brands/"+scope.brandId+"/"+scope.productionId+"/image/muse-")||
    extractSparkStoragePath(image.imageUrl)!==image.storagePath||!Number.isInteger(image.width)||!Number.isInteger(image.height)||image.width<1||image.height<1||image.costUsd!==0.01)
   throw unknown("Muse output evidence incomplete; reconcile existing request.");
 return {providerJobId:composite(scope,image.providerJobId),status:"succeeded",outputUrl:image.imageUrl,
  raw:{provider:MUSE_IMAGE_PROVIDER,model:MUSE_IMAGE_MODEL,width:image.width,height:image.height,imageCount:1,resultStoragePath:image.storagePath}};
}
export function createMuseImageAdapter(send:Transport=transport):MediaProviderAdapter{
 const cached=new Map<string,ProviderJobStatus>();
 return {
  providerId:MUSE_IMAGE_PROVIDER,
  capabilities:()=>({providerId:MUSE_IMAGE_PROVIDER,mediaTypes:["image"],strategies:["text_to_image","image_to_image","slideshow_still"],capabilities:["text_to_image","image_to_image","high_resolution","multi_reference"],requiresCredentials:["SPARK_MUSE_ENABLED","SPARK_MUSE_OWNER_ID","MODEL_API_KEY"],statusMechanism:"sync",knownLimitations:["Staged owner-only image provider; one image per task, up to ten owned private references; no paid fallback or resubmission after uncertainty."]}),
  async submit(req:ProviderGenerationRequest){
   if(req.providerId!==MUSE_IMAGE_PROVIDER||req.model!==MUSE_IMAGE_MODEL||!["image","text_to_image","image_to_image","slideshow_still","edit"].includes(req.modality)||!uuid.test(req.brandId||"")||!uuid.test(req.productionId)||!req.taskId||!req.executionId)throw invalid("Muse requires explicit scoped image execution.");
   if(req.inputs.length>20||req.inputs.some(i=>!["reference","character","first_frame"].includes(i.role)))throw invalid("Unsupported Muse reference role or count.");
   const scope={brandId:req.brandId!,productionId:req.productionId,taskId:req.taskId};
   // prepareTaskInputs represents a locked character twice (typed character and generic reference).
   // Collapse that exact same private object, never a different approved reference.
   const preparedPaths=req.inputs.map(i=>extractSparkStoragePath(i.url));
   const compiledPaths=(req.compiledRequest?.media.inputs||[]).map(i=>extractSparkStoragePath(i.url));
   const privatePath=(p:string|null):p is string=>!!p&&p.startsWith("brands/"+scope.brandId+"/")&&!p.includes("..")&&/\.(png|jpe?g|webp)$/i.test(p);
   if([...preparedPaths,...compiledPaths].some(p=>!privatePath(p)))throw invalid("Muse references must be owned private Spark image objects.");
   const prepared=[...new Set(preparedPaths.filter(privatePath))];
   const compiled=[...new Set(compiledPaths.filter(privatePath))];
   if(compiled.length&&prepared.some(p=>!compiled.includes(p)))throw invalid("Muse compiled references omit a prepared reference; do not silently lose approved assets.");
   const paths=compiled.length?compiled:prepared;
   if(paths.length>10)throw invalid("Muse accepts no more than ten distinct private references.");
   const compiledSize=req.compiledRequest?.parameters?.size;
   const size=typeof compiledSize==="string"?compiledSize:typeof req.resolution==="string"&&/^\d{3,4}x\d{3,4}$/.test(req.resolution)?req.resolution:undefined;
   const result=await send("muse_image_submit",{...scope,executionId:req.executionId,model:MUSE_IMAGE_MODEL,prompt:req.prompt,aspectRatio:req.aspectRatio,size,n:1,referenceStoragePaths:paths});
   const job=status(scope,result.image);cached.set(job.providerJobId,job);
   return {providerJobId:job.providerJobId,status:job.status,raw:job.raw};
  },
  async getStatus(jobId){
   const known=cached.get(jobId);if(known)return known;
   const scope=parse(jobId);const result=await send("muse_image_status",scope);
   const job=status(scope,result.image);
   if(job.providerJobId!==jobId)throw unknown("Muse recovered job does not match original request.");
   return job;
  },
  async cancel(){return {cancelled:false,reason:"Muse synchronous submission cannot be cancelled by Spark."}},
  async normalizeOutput(job){
   if(job.status!=="succeeded"||!job.outputUrl||!job.raw?.resultStoragePath)throw unknown("Muse candidate is not verified.");
   return {mediaType:"image",sourceUrl:job.outputUrl,mimeType:"image/png",providerJobId:job.providerJobId,width:Number(job.raw.width),height:Number(job.raw.height),metadata:{...job.raw}};
  },
  extractUsage(job){return job.status==="succeeded"?{imageCount:1,resolution:`${job.raw?.width}x${job.raw?.height}`}:undefined;}
 };
}
