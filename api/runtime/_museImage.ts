/** Staged explicit Muse Image 2 transport. No automatic fallback or repeated submission. */
import type { VercelRequest,VercelResponse } from "@vercel/node";
import { createHash } from "crypto";
import { createSparkSupabase,persistBufferToSpark,SPARK_STORAGE_BUCKET,sparkBrandMediaPath } from "./_sparkStorage.js";

export const MUSE_MODEL="muse-image-2.0";
export const MUSE_PRICE=0.01;
const MAX_REF=6*1024*1024,MAX_TOTAL_REF=12*1024*1024,MAX_RESPONSE=24*1024*1024;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TASK=/^[A-Za-z0-9_.:-]{1,200}$/;
const allowedMime=new Set(["image/png","image/jpeg","image/webp"]);
class MuseError extends Error{constructor(readonly status:number,readonly submitted:boolean,message:string){super(message)}}
function fail(status:number,message:string,submitted=false):never{throw new MuseError(status,submitted,message)}
function checkedId(v:unknown){if(typeof v!=="string"||!UUID.test(v))fail(400,"Invalid Muse scope.");return v}
function taskId(v:unknown){if(typeof v!=="string"||!TASK.test(v))fail(400,"Invalid Muse task.");return v}
function key(){return process.env.SPARK_MUSE_MODEL_API_KEY||process.env.MODEL_API_KEY||""}
function enabled(user:string){return process.env.SPARK_MUSE_ENABLED==="true"&&process.env.SPARK_MUSE_OWNER_ID===user&&UUID.test(user)&&Boolean(key())}
export function museSize(aspect:unknown,requested?:unknown){
 const fallback=aspect==="16:9"?"1280x720":aspect==="9:16"?"720x1280":"1024x1024";
 if(aspect!=null&&!["1:1","16:9","9:16"].includes(String(aspect)))fail(400,"Unsupported Muse aspect ratio.");
 const size=requested==null||requested===""?fallback:requested;
 if(typeof size!=="string"||!/^\d{3,4}x\d{3,4}$/.test(size))fail(400,"Use an explicit supported pixel size.");
 const [w,h]=size.split("x").map(Number), pixels=Math.ceil(w/16)*16*Math.ceil(h/16)*16;
 if(w/h<0.25||w/h>4||pixels<262144||pixels>4608000)fail(400,"Muse image dimensions exceed documented limits.");
 if(aspect&&Math.abs(w/h-({"16:9":16/9,"9:16":9/16,"1:1":1}[aspect as string]||0))>0.01)fail(400,"Image dimensions do not match requested aspect.");
 return {size,width:w,height:h};
}
export function validMusePath(path:unknown,brandId:string):path is string{
 return typeof path==="string"&&path.length<=1000&&path.startsWith("brands/"+brandId+"/")&&!path.includes("..")&&!path.includes("\\")&&!/[?#\u0000-\u001f]/.test(path)&&/\.(png|jpe?g|webp)$/i.test(path);
}
export function validateMuseRequest(body:any,brandId:string){
 if(body.model!==MUSE_MODEL||body.n!=null&&body.n!==1)fail(400,"Muse pilot allows only Muse Image 2, one image per task.");
 if(typeof body.prompt!=="string"||!body.prompt.trim()||body.prompt.length>8000)fail(400,"Invalid Muse prompt.");
 const paths=body.referenceStoragePaths??[];
 if(!Array.isArray(paths)||paths.length>10||!paths.every(p=>validMusePath(p,brandId)))fail(400,"References must be private Spark workspace images (maximum ten).");
 if(new Set(paths).size!==paths.length)fail(400,"Duplicate image reference.");
 const tags=[...body.prompt.matchAll(/@Image(\d+)/gi)].map(m=>Number(m[1]));
 if(tags.some(n=>n<1||n>paths.length)||tags.length+paths.length-new Set(tags).size>10)fail(400,"Invalid or excessive @Image reference tags.");
 const dimensions=museSize(body.aspectRatio,body.size);
 return {prompt:body.prompt.trim(),paths,...dimensions,taskId:taskId(body.taskId),executionId:taskId(body.executionId)};
}
function hash(value:string|Buffer){return createHash("sha256").update(value).digest("hex")}
export function deterministicMuseClaim(reservationId:string):string{
 const h=hash("spark-muse-image-v1:"+reservationId).slice(0,32).split("");
 h[12]="5";h[16]="a";
 return h.join("").replace(/^(........)(....)(....)(....)(............)$/,"$1-$2-$3-$4-$5");
}
export function buildMuseCall(args:{prompt:string,size:string,userId:string,references?:string[]}){
 if((args.references?.length||0)>10||args.references?.some(ref=>!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(ref)))fail(400,"Muse reference bytes must be private validated image data.");
 return {url:"https://api.meta.ai/v1/images/"+(args.references?.length?"edits":"generations"),
   body:{model:MUSE_MODEL,prompt:args.prompt,size:args.size,n:1,response_format:"b64_json",output_format:"png",
    safety_identifier:hash(args.userId),
    ...(args.references?.length?{images:args.references.map(image_url=>({image_url}))}:{})}};
}
function pngDimensions(buf:Buffer){
 if(buf.length<24||!buf.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||buf.toString("ascii",12,16)!=="IHDR")fail(502,"Muse returned invalid PNG bytes.",true);
 return {width:buf.readUInt32BE(16),height:buf.readUInt32BE(20)};
}
function referenceMime(buf:Buffer):string{
 if(buf.length>=24&&buf.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return "image/png";
 if(buf.length>=3&&buf[0]===255&&buf[1]===216&&buf[2]===255)return "image/jpeg";
 if(buf.length>=12&&buf.toString("ascii",0,4)==="RIFF"&&buf.toString("ascii",8,12)==="WEBP")return "image/webp";
 fail(400,"Private reference has unsupported image bytes.");
}
async function jsonBounded(response:Response){
 const length=Number(response.headers.get("content-length"));
 if(Number.isFinite(length)&&length>MAX_RESPONSE)fail(502,"Muse response exceeded the bounded size.",true);
 const reader=response.body?.getReader();
 if(!reader)fail(502,"Muse response body unavailable.",true);
 let total=0;const chunks:Uint8Array[]=[];
 try{
  while(true){const next=await reader.read();if(next.done)break;total+=next.value.length;if(total>MAX_RESPONSE){await reader.cancel();fail(502,"Muse response exceeded the bounded size.",true)}chunks.push(next.value)}
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
 }catch(error){if(error instanceof MuseError)throw error;fail(502,"Muse response was incomplete or unreadable.",true)}
}
export async function sendMuseImage(args:{prompt:string,size:string,userId:string,references?:string[],apiKey:string},fetcher:typeof fetch=fetch){
 const request=buildMuseCall(args);
 let response:Response;
 try{
  response=await fetcher(request.url,{method:"POST",headers:{Authorization:"Bearer "+args.apiKey,"Content-Type":"application/json"},body:JSON.stringify(request.body),redirect:"error",signal:AbortSignal.timeout(120_000)});
 }catch{fail(504,"Muse submission outcome is unknown. Do not retry or switch providers.",true)}
 // All uncertain provider outcomes preserve the existing credit hold; even a lost
 // validation response must not trigger a different paid request.
 if(!response.ok)fail(502,"Muse did not return a verified image (HTTP "+response.status+"). Reconcile before retry.",true);
 const payload=await jsonBounded(response);
 const b64=payload?.data?.[0]?.b64_json;
 if(payload?.data?.length!==1||typeof b64!=="string"||!b64||b64.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(b64))fail(502,"Muse response lacked exactly one base64 image.",true);
 const bytes=Buffer.from(b64,"base64");
 if(bytes.length>MAX_RESPONSE||payload.output_format!=="png"||payload.size!==args.size)fail(502,"Muse response metadata did not match requested PNG and size.",true);
 const dimensions=pngDimensions(bytes);
 if(bytes.length<45||bytes.toString("ascii",bytes.length-8,bytes.length-4)!=="IEND")fail(502,"Muse PNG is incomplete.",true);
 if(`${dimensions.width}x${dimensions.height}`!==args.size)fail(502,"Muse PNG dimensions did not match.",true);
 return {bytes,...dimensions};
}
type Client=ReturnType<typeof createSparkSupabase>;
async function owned(client:Client,user:string,brand:string,production:string){
 const b=await client.from("brands").select("id").eq("owner_id",user).eq("id",brand).maybeSingle();
 const p=await client.from("productions").select("id").eq("brand_id",brand).eq("id",production).maybeSingle();
 if(b.error||p.error)fail(503,"Muse workspace authorization unavailable.");
 if(!b.data||!p.data)fail(403,"Muse scope not owned by this account.");
}
async function reservation(client:Client,user:string,production:string,task:string){
 const row=await client.from("credit_reservations").select("id,user_id,generation_id,status,amount,estimated_provider_cost_usd,metadata").eq("user_id",user)
  .eq("generation_id",task).eq("idempotency_key",`res_${production}_${task}`).maybeSingle();
 if(row.error)fail(503,"Muse reservation status unavailable.");
 const r=row.data;
 if(!r||Number(r.amount)<1||Number(r.estimated_provider_cost_usd)!==MUSE_PRICE||r.metadata?.provider!=="muse"||r.metadata?.model!==MUSE_MODEL||r.metadata?.taskId!==task)fail(402,"Valid canonical Muse credit reservation required.");
 return r;
}
async function references(client:Client,paths:string[]){
 let total=0;const data:string[]=[];
 for(const path of paths){
  const info=await client.storage.from(SPARK_STORAGE_BUCKET).info(path);
  if(info.error||!info.data||!Number.isFinite(Number(info.data.size))||Number(info.data.size)<=0||Number(info.data.size)>MAX_REF)fail(400,"Private reference missing or too large.");
  const f=await client.storage.from(SPARK_STORAGE_BUCKET).download(path);
  if(f.error||!f.data)fail(400,"Private reference is unavailable.");
  const bytes=Buffer.from(await f.data.arrayBuffer());
  total+=bytes.length;
  if(bytes.length>MAX_REF||total>MAX_TOTAL_REF)fail(400,"Private reference request exceeds the pilot byte limit.");
  const mime=referenceMime(bytes);
  if(!allowedMime.has(mime))fail(400,"Unsupported private reference.");
  data.push("data:"+mime+";base64,"+bytes.toString("base64"));
 }
 return data;
}
async function prior(client:Client,claimId:string,user:string,brand:string,production:string,task:string,inputDigest?:string){
 const event=await client.from("production_events").select("id,metadata").eq("id",claimId).eq("user_id",user).eq("brand_id",brand).eq("production_id",production).eq("task_id",task).eq("event_type","muse_image_submission").maybeSingle();
 if(event.error)fail(503,"Muse submission history unavailable.",true);
 if(!event.data)return null;
 if(inputDigest&&event.data.metadata?.evidence?.inputDigest!==inputDigest)fail(409,"Muse request differs from the reserved submission. Reconcile before retry.",true);
 const result=await client.from("production_assets").select("id,storage_path,mime_type,generation_settings").eq("id",claimId).eq("brand_id",brand).eq("production_id",production).eq("provider","muse").maybeSingle();
 if(result.error)fail(503,"Muse output history unavailable.",true);
 const row=result.data;
 if(!row||row.mime_type!=="image/png")fail(409,"Muse submission exists without verified output. Reconcile; do not resubmit.",true);
 const expected=sparkBrandMediaPath(brand,production,"image/muse-"+claimId+".png");
 if(row.storage_path!==expected)fail(409,"Muse output storage scope cannot be verified.",true);
 const info=await client.storage.from(SPARK_STORAGE_BUCKET).info(expected);
 if(info.error||!info.data||!Number.isFinite(Number(info.data.size))||Number(info.data.size)<=0||Number(info.data.size)>MAX_RESPONSE)fail(503,"Muse stored output is unavailable.",true);
 const stored=await client.storage.from(SPARK_STORAGE_BUCKET).download(expected);
 if(stored.error||!stored.data||hash(Buffer.from(await stored.data.arrayBuffer()))!==row.generation_settings?.sha256)fail(503,"Muse stored output integrity is unavailable.",true);
 const signed=await client.storage.from(SPARK_STORAGE_BUCKET).createSignedUrl(expected,3600);
 if(signed.error||!signed.data?.signedUrl)fail(503,"Muse output exists but playback signing failed.",true);
 return {providerJobId:claimId,imageUrl:signed.data.signedUrl,storagePath:expected,width:row.generation_settings?.width,height:row.generation_settings?.height,costUsd:MUSE_PRICE};
}
export async function handleMuseImage(req:VercelRequest,res:VercelResponse,user:string){
 res.setHeader("Cache-Control","no-store");
 try{
  if(req.body?.action==="muse_image_eligibility")return res.status(200).json({eligible:enabled(user),model:MUSE_MODEL,costPerImageUsd:MUSE_PRICE});
  if(!enabled(user))fail(403,"Muse Image is not enabled for this account.");
  const body=req.body,brand=checkedId(body.brandId),production=checkedId(body.productionId),task=taskId(body.taskId);
  if(body.action!=="muse_image_submit"&&body.action!=="muse_image_status")fail(400,"Unsupported Muse action.");
  const client=createSparkSupabase();
  await owned(client,user,brand,production);
  const r=await reservation(client,user,production,task);
  const claimId=deterministicMuseClaim(r.id);
  if(body.action==="muse_image_status"){
   const existing=await prior(client,claimId,user,brand,production,task);
   if(!existing)fail(409,"Muse submission status not established. Do not retry.",true);
   return res.status(200).json({image:existing,submissionState:"submitted"});
  }
  const request=validateMuseRequest(body,brand);
  const inputDigest=hash(JSON.stringify({prompt:request.prompt,paths:request.paths,size:request.size}));
  const existing=await prior(client,claimId,user,brand,production,task,inputDigest);
  if(existing)return res.status(200).json({image:existing,submissionState:"submitted"});
  if(r.status!=="RESERVED")fail(409,"Muse credit reservation is not available for new submission.");
  const inputImages=await references(client,request.paths);
  // Existing append-only production journal supplies an atomic PK claim per
  // canonical credit reservation. Never delete this fence, even if a provider response is lost.
  const claim=await client.from("production_events").insert({id:claimId,user_id:user,brand_id:brand,production_id:production,
   task_id:task,execution_id:request.executionId,provider_id:"muse",model_id:MUSE_MODEL,event_type:"muse_image_submission",reservation_id:r.id,
   metadata:{evidence:{submissionState:"submitting",inputDigest}}});
  if(claim.error){
   if(claim.error.code==="23505")fail(409,"Muse submission already claimed. Reconcile before retrying.",true);
   fail(503,"Muse submission claim could not be verified.",true);
  }
  const result=await sendMuseImage({prompt:request.prompt,size:request.size,userId:user,references:inputImages,apiKey:key()});
  let persisted;
  try{
   persisted=await persistBufferToSpark({buffer:result.bytes,storagePath:sparkBrandMediaPath(brand,production,"image/muse-"+claimId+".png"),contentType:"image/png",supabase:client});
   const asset=await client.from("production_assets").insert({id:claimId,brand_id:brand,production_id:production,asset_type:"frame",provider:"muse",
    storage_bucket:SPARK_STORAGE_BUCKET,storage_path:persisted.storagePath,mime_type:"image/png",status:"completed",
    generation_settings:{executionId:request.executionId,taskId:task,width:result.width,height:result.height,model:MUSE_MODEL,providerCostUsd:MUSE_PRICE,sha256:hash(result.bytes)}});
   if(asset.error)fail(503,"Muse asset persistence did not complete.",true);
  }catch{fail(503,"Muse generated output but private persistence could not be verified. Reconcile before retrying.",true)}
  return res.status(200).json({image:{providerJobId:claimId,imageUrl:persisted.videoUrl,storagePath:persisted.storagePath,width:result.width,height:result.height,costUsd:MUSE_PRICE},submissionState:"submitted"});
 }catch(error){
  const known=error instanceof MuseError;
  return res.status(known?error.status:503).json({error:known?error.message:"Muse operation outcome unavailable. Reconcile before retrying.",submissionState:known&&!error.submitted?"not_submitted":"unknown"});
 }
}
