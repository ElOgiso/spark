import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createSparkSupabase, SPARK_STORAGE_BUCKET, sparkBrandMediaPath } from "./_sparkStorage.js";
import { requireRuntimeUser } from "./_requestAuth.js";
import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { mkdtemp, writeFile, rm } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import ffprobe from "@ffprobe-installer/ffprobe";

const exec = promisify(execFile);
const MAX_REFERENCE = 10 * 1024 * 1024;
const MAX_VIDEO = 40 * 1024 * 1024;
const TOKEN_TTL = 2 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA = /^[0-9a-f]{64}$/;
const OWNER_ACTIONS = new Set(["gpu_provider_eligibility","gpu_provider_authorize","gpu_provider_submit","gpu_provider_status","gpu_provider_cancel"]);
const SUPERVISOR_ACTIONS = new Set(["gpu_supervisor_claim","gpu_supervisor_fail","gpu_supervisor_report"]);
const WORKER_ACTIONS = new Set(["gpu_worker_claim","gpu_worker_status","gpu_worker_complete"]);
const JOB_FIELDS = "id,brand_id,production_id,status,progress,message,prompt,negative_prompt,seconds,seed,created_at,updated_at,reference_storage_path,result_storage_path,sha256,cu_observation";

type Client = ReturnType<typeof createSparkSupabase>;
type Job = Record<string, any>;
class GpuError extends Error { constructor(public code: number, message: string) {super(message);} }
function fail(code: number, message: string): never { throw new GpuError(code,message); }
function checkedUuid(v: unknown): string {
  if (typeof v !== "string" || !UUID.test(v)) fail(400,"A valid UUID is required.");
  return v;
}
function hash(token: string) { return createHash("sha256").update(token).digest("hex"); }
function now() { return new Date().toISOString(); }
function dbOkay(error: unknown) { if (error) fail(503,"GPU job storage is unavailable."); }
function ownerId() { return process.env.SPARK_GPU_OWNER_ID || ""; }
function enabled() { return process.env.SPARK_GPU_ENABLED === "true" && UUID.test(ownerId()) && (process.env.SPARK_GPU_SUPERVISOR_TOKEN || "").length >= 32; }
export function isGpuAction(body: unknown): boolean {
  const action = (body as Record<string, unknown> | null)?.action;
  return typeof action === "string" && (OWNER_ACTIONS.has(action)||SUPERVISOR_ACTIONS.has(action)||WORKER_ACTIONS.has(action));
}
export function validReferencePath(path: unknown, brandId: string): path is string {
  return typeof path === "string" && path.length <= 1000 && path.startsWith("brands/"+brandId+"/") &&
    !path.includes("..") && !path.includes("\\") && !/[?#\u0000-\u001f]/.test(path) && /\.(jpg|jpeg|png|webp)$/i.test(path);
}
export function referenceMime(path: string): string {
  return /\.png$/i.test(path) ? "image/png" : /\.webp$/i.test(path) ? "image/webp" : "image/jpeg";
}
export function checkedCreate(body: any, brandId: string) {
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  const negativePrompt = body.negativePrompt ?? "";
  const seed = body.seed ?? 2718;
  if (!prompt || prompt.length > 8000 || typeof negativePrompt !== "string" || negativePrompt.length > 8000)
    fail(400,"Prompt or negative prompt is invalid.");
  if (body.seconds !== 5 || !Number.isInteger(seed) || seed < 0 || seed > 4294967295)
    fail(400,"Only 5 seconds at 512×288 and a valid seed are supported.");
  if (!validReferencePath(body.referenceStoragePath,brandId))
    fail(400,"Reference must be an existing image in this workspace's private Spark storage.");
  return { request_id: checkedUuid(body.requestId), prompt, negative_prompt: negativePrompt,
    seconds: 5, seed, reference_storage_path: body.referenceStoragePath };
}
async function ownsProduction(client: Client, user: string, brand: string, production: string) {
  const b = await client.from("brands").select("id").eq("id",brand).eq("owner_id",user).maybeSingle();
  if (b.error || !b.data) fail(403,"Workspace is not owned by this account.");
  const p = await client.from("productions").select("id").eq("id",production).eq("brand_id",brand).maybeSingle();
  if (p.error || !p.data) fail(403,"Production is not owned by this workspace.");
}
async function sizedObject(client: Client, path: string, max: number) {
  const info = await client.storage.from(SPARK_STORAGE_BUCKET).info(path);
  if (info.error || !info.data) fail(404,"Private storage object is unavailable.");
  const metadata = info.data as any;
  const size = Number(metadata.size ?? metadata.metadata?.size ?? metadata.metadata?.contentLength);
  if (!Number.isFinite(size) || size <= 0 || size > max) fail(422,"Storage object exceeds limits or size is unavailable.");
  return size;
}
async function publicJob(client: Client, job: Job) {
  // Selects and returns no pairing hash or token. Signed URL is always refreshed for playback.
  const safe: Job = {};
  for (const k of JOB_FIELDS.split(",")) safe[k] = job[k];
  if (job.status === "review" && job.result_storage_path) {
    const signed = await client.storage.from(SPARK_STORAGE_BUCKET).createSignedUrl(job.result_storage_path,3600);
    if (!signed.error) safe.videoUrl = signed.data?.signedUrl;
  }
  return safe;
}
function scoped(client: Client, id: string, user: string, brand: string, production: string) {
  return client.from("gpu_render_jobs").select(JOB_FIELDS).eq("id",id).eq("owner_id",user).eq("brand_id",brand).eq("production_id",production);
}
async function ownerRequest(req: VercelRequest,res: VercelResponse,action: string) {
  const user = await requireRuntimeUser(req,res);
  if (!user) return;
  if (action === "gpu_provider_eligibility") {
    const eligible=enabled() && user===ownerId();
    return res.status(200).json({eligible,model:"ltx-2.3-experimental",maxSeconds:5,width:512,height:288,
      ...(eligible ? {} : {reason:"Experimental GPU provider is not available for this account."})});
  }
  if (!enabled() || user !== ownerId()) {
    return res.status(403).json({error:"GPU provider is not enabled for this account."});
  }
  const body = req.body;
  const brand = checkedUuid(body.brandId), production = checkedUuid(body.productionId);
  const client = createSparkSupabase();
  await ownsProduction(client,user,brand,production);
  if (action === "gpu_provider_authorize") {
    // Authorization for the included-unit workflow is not a USD quote or confirmed quota.
    // The independently authenticated supervisor must still verify current reserve and assignments.
    return res.status(200).json({authorized:true,quota:"colab_compute_units",maxComputeUnits:10,noPaidFallback:true});
  }
  if (action === "gpu_provider_submit") {
    const fields = checkedCreate(body,brand);
    const previous = await client.from("gpu_render_jobs").select(JOB_FIELDS).eq("owner_id",user).eq("request_id",fields.request_id).maybeSingle();
    dbOkay(previous.error);
    if (previous.data) {
      if (previous.data.brand_id !== brand || previous.data.production_id !== production || previous.data.prompt!==fields.prompt || previous.data.negative_prompt!==fields.negative_prompt || Number(previous.data.seed)!==fields.seed || previous.data.reference_storage_path!==fields.reference_storage_path) fail(409,"Request ID is already in use for a different generation.");
      return res.status(200).json({job:await publicJob(client,previous.data)});
    }
    if (fields.reference_storage_path) await sizedObject(client,fields.reference_storage_path,MAX_REFERENCE);
    const added = await client.from("gpu_render_jobs").insert({...fields,owner_id:user,brand_id:brand,production_id:production}).select(JOB_FIELDS).single();
    if (added.error?.code === "23505") {
      const existing = await client.from("gpu_render_jobs").select(JOB_FIELDS).eq("owner_id",user).eq("request_id",fields.request_id).eq("brand_id",brand).eq("production_id",production).maybeSingle();
      if (existing.data && existing.data.prompt===fields.prompt && existing.data.negative_prompt===fields.negative_prompt && Number(existing.data.seed)===fields.seed && existing.data.reference_storage_path===fields.reference_storage_path) return res.status(200).json({job:await publicJob(client,existing.data)});
      fail(409,"Another GPU job is already active. Cancel it or wait for it to finish.");
    }
    dbOkay(added.error);
    return res.status(201).json({job:await publicJob(client,added.data!)});
  }
  if (action === "gpu_provider_status" && body.requestId !== undefined && body.jobId === undefined) {
    const requestId=checkedUuid(body.requestId);
    const result=await client.from("gpu_render_jobs").select(JOB_FIELDS).eq("request_id",requestId).eq("owner_id",user).eq("brand_id",brand).eq("production_id",production).maybeSingle();
    dbOkay(result.error);
    if(!result.data) fail(404,"GPU job not found for this request.");
    return res.status(200).json({job:await publicJob(client,result.data)});
  }
  const id = checkedUuid(body.jobId);
  const existing = await scoped(client,id,user,brand,production).maybeSingle();
  dbOkay(existing.error); if (!existing.data) fail(404,"GPU job not found.");
  if (action === "gpu_provider_status") {
    return res.status(200).json({job:await publicJob(client,existing.data)});
  }
  if (action === "gpu_provider_cancel") {
    // No cancellation after commit starts; avoids ambiguous output state.
    const update = await client.from("gpu_render_jobs").update({status:"cancelled",pairing_hash:null,pairing_expires_at:null,message:"Cancelled by owner",updated_at:now()})
      .eq("id",id).eq("owner_id",user).in("status",["queued","starting","running"]).select(JOB_FIELDS).maybeSingle();
    dbOkay(update.error); if(!update.data) fail(409,"Job can no longer be cancelled.");
    return res.status(200).json({job:await publicJob(client,update.data)});
  }
}
async function verifyMp4(buffer: Buffer, seconds: number) {
  if (buffer.length < 16 || buffer.length > MAX_VIDEO || buffer.toString("ascii",4,8)!=="ftyp")
    fail(422,"Invalid or oversized MP4.");
  const directory = await mkdtemp(join(tmpdir(),"spark-gpu-"));
  try {
    const filename = join(directory,"result.mp4");
    await writeFile(filename,buffer);
    const result = await exec(ffprobe.path,["-v","error","-protocol_whitelist","file,pipe","-show_streams","-show_format","-of","json",filename],{timeout:30000,maxBuffer:1024*1024});
    const metadata = JSON.parse(result.stdout);
    const video = metadata.streams?.find((s:any)=>s.codec_type==="video");
    const audio = metadata.streams?.find((s:any)=>s.codec_type==="audio");
    const duration = Number(metadata.format?.duration);
    if (!video || video.codec_name!=="h264" || video.width!==512 || video.height!==288 || video.r_frame_rate!=="24/1" ||
      Number(video.nb_frames)!==seconds*24+1 || !audio || audio.codec_name!=="aac" || !Number(audio.channels) ||
      !Number.isFinite(duration) || Math.abs(duration-seconds)>0.15)
      fail(422,"Rendered media does not match the verified GPU profile.");
    return duration;
  } finally {await rm(directory,{recursive:true,force:true});}
}
async function supervisorRequest(req: VercelRequest,res: VercelResponse,action: string) {
  if (!enabled()) fail(403,"GPU provider is disabled.");
  const secret=process.env.SPARK_GPU_SUPERVISOR_TOKEN!;
  const token=typeof req.headers.authorization==="string" ? /^Bearer (\S+)$/.exec(req.headers.authorization)?.[1] : undefined;
  if(!token || !timingSafeEqual(Buffer.from(hash(token)),Buffer.from(hash(secret)))) fail(401,"Supervisor authorization required.");
  const client=createSparkSupabase();
  if(action==="gpu_supervisor_claim") {
    // A CPU supervisor calls this only after proving positive authorized compute balance.
    // Expired leases are never retried or marked successful. The authorized CPU host preflight
    // requires zero live assignments, allowing abandoned leases to be failed safely after expiry.
    const stale=await client.from("gpu_render_jobs").update({status:"failed",message:"GPU lease expired; inspect prior candidate before retrying.",pairing_hash:null,pairing_expires_at:null,updated_at:now()})
      .eq("owner_id",ownerId()).in("status",["starting","running","verifying"]).lt("pairing_expires_at",now());
    dbOkay(stale.error);
    const available=await client.from("gpu_render_jobs").select("id,brand_id,production_id").eq("owner_id",ownerId()).eq("status","queued").order("created_at",{ascending:true}).limit(1).maybeSingle();
    dbOkay(available.error);
    if(!available.data) return res.status(200).json({job:null});
    const job=available.data;
    await ownsProduction(client,ownerId(),job.brand_id,job.production_id);
    const pairing=randomBytes(32).toString("hex");
    const expiry=new Date(Date.now()+TOKEN_TTL).toISOString();
    const claimed=await client.from("gpu_render_jobs").update({status:"starting",progress:0,message:"Authorized GPU supervisor starting runtime",pairing_hash:hash(pairing),pairing_expires_at:expiry,updated_at:now()})
      .eq("id",job.id).eq("owner_id",ownerId()).eq("status","queued").select("id").maybeSingle();
    dbOkay(claimed.error);
    if(!claimed.data) return res.status(200).json({job:null});
    return res.status(200).json({job:{id:job.id,token:pairing,expiresAt:expiry}});
  }
  if(action==="gpu_supervisor_report") {
    const id=checkedUuid(req.body.jobId);
    const before=req.body.balanceBefore, after=req.body.balanceAfter, elapsed=req.body.elapsedSeconds;
    if (![before,after].every(n=>typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=1_000_000)
        || typeof elapsed!=="number"||!Number.isInteger(elapsed)||elapsed<0||elapsed>604800
        || req.body.cleanupVerified!==true) fail(400,"Invalid compute-unit observation.");
    const observation={balance_before:before,balance_after:after,observed_delta:after<=before?Math.round((before-after)*1000)/1000:null,
      elapsed_seconds:elapsed,cleanup_verified:true,observed_at:now(),scope:"account_balance_observation",usd_amount:null,usd_status:"UNKNOWN"};
    const saved=await client.from("gpu_render_jobs").update({cu_observation:observation,updated_at:now()})
      .eq("id",id).eq("owner_id",ownerId()).is("cu_observation",null).select("id").maybeSingle();
    dbOkay(saved.error);
    return res.status(200).json({ok:true,changed:Boolean(saved.data)});
  }
  if(action==="gpu_supervisor_fail") {
    const id=checkedUuid(req.body.jobId);
    // Never overwrite a verified result or a user cancellation.
    const failed=await client.from("gpu_render_jobs").update({status:"failed",message:"GPU supervisor did not observe a successful completion. Check runtime cleanup and retry deliberately.",pairing_hash:null,pairing_expires_at:null,updated_at:now()})
      .eq("id",id).eq("owner_id",ownerId()).in("status",["starting","running"]).select("id").maybeSingle();
    dbOkay(failed.error);
    return res.status(200).json({ok:true,changed:Boolean(failed.data)});
  }
}
async function workerRequest(req: VercelRequest,res: VercelResponse,action: string) {
  if (!enabled()) fail(403,"GPU provider is disabled.");
  const token = typeof req.headers.authorization==="string" ? /^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization)?.[1] : undefined;
  if (!token) fail(401,"A valid job pairing token is required.");
  const client = createSparkSupabase();
  const pairingHash = hash(token);
  const matched = await client.from("gpu_render_jobs").select("*").eq("owner_id",ownerId()).eq("pairing_hash",pairingHash).gt("pairing_expires_at",now()).maybeSingle();
  if (matched.error || !matched.data) fail(401,"Pairing expired or invalid.");
  const job = matched.data;
  await ownsProduction(client,ownerId(),job.brand_id,job.production_id);
  if (action === "gpu_worker_claim") {
    if(job.status!=="starting") fail(409,"Job was already claimed or cancelled.");
    const storagePath = sparkBrandMediaPath(job.brand_id,job.production_id,"video/gpu-candidate-"+job.id+".mp4");
    // Signed upload is bound to a single unique existing-workspace candidate path; never overwrites a shot/master.
    const signedUpload = await client.storage.from(SPARK_STORAGE_BUCKET).createSignedUploadUrl(storagePath,{upsert:false});
    if(signedUpload.error || !signedUpload.data?.signedUrl) fail(503,"Unable to prepare candidate upload.");
    const assets: Job[]=[];
    if(job.reference_storage_path) {
      await sizedObject(client,job.reference_storage_path,MAX_REFERENCE);
      const signed = await client.storage.from(SPARK_STORAGE_BUCKET).createSignedUrl(job.reference_storage_path,600);
      if(signed.error || !signed.data?.signedUrl) fail(503,"Unable to prepare reference download.");
      assets.push({id:"reference",mime:referenceMime(job.reference_storage_path),url:signed.data.signedUrl});
    }
    const claimed=await client.from("gpu_render_jobs").update({status:"running",progress:1,message:"Worker claimed job",updated_at:now(),result_storage_path:storagePath})
      .eq("id",job.id).eq("status","starting").eq("pairing_hash",pairingHash).gt("pairing_expires_at",now()).select("id").maybeSingle();
    dbOkay(claimed.error); if(!claimed.data) fail(409,"Job was already claimed or cancelled.");
    return res.status(200).json({job:{id:job.id,prompt:job.prompt,negative_prompt:job.negative_prompt,seconds:job.seconds,width:512,height:288,seed:job.seed,assets,uploadUrl:signedUpload.data.signedUrl,storageOrigin:new URL(signedUpload.data.signedUrl).origin}});
  }
  if(action==="gpu_worker_status"){
    const body=req.body;
    if(body.jobId!==job.id || !["running","failed"].includes(body.status) || !Number.isInteger(body.progress)
      || body.progress<0 || body.progress>95 || typeof body.message!=="string") fail(400,"Invalid job status.");
    const fields:Job={status:body.status,progress:Math.max(job.progress,body.progress),message:body.message.slice(0,1200),updated_at:now()};
    if(body.status==="failed"){fields.pairing_hash=null;fields.pairing_expires_at=null;}
    const update=await client.from("gpu_render_jobs").update(fields).eq("id",job.id).eq("status","running").eq("pairing_hash",pairingHash).select("id").maybeSingle();
    dbOkay(update.error); if(!update.data) fail(409,"Job is no longer running.");
    return res.status(200).json({ok:true});
  }
  if(action==="gpu_worker_complete"){
    if(req.body.jobId!==job.id || !SHA.test(req.body.sha256 || "")) fail(400,"Invalid result checksum.");
    const lock=await client.from("gpu_render_jobs").update({status:"verifying",progress:96,message:"Server verifying uploaded candidate",updated_at:now()})
      .eq("id",job.id).eq("status","running").eq("pairing_hash",pairingHash).select("id").maybeSingle();
    dbOkay(lock.error); if(!lock.data) fail(409,"Job is no longer running.");
    try {
      await sizedObject(client,job.result_storage_path,MAX_VIDEO);
      const download=await client.storage.from(SPARK_STORAGE_BUCKET).download(job.result_storage_path);
      if(download.error || !download.data) fail(422,"Candidate upload missing.");
      const bytes=Buffer.from(await download.data.arrayBuffer());
      if(bytes.length>MAX_VIDEO || createHash("sha256").update(bytes).digest("hex")!==req.body.sha256) fail(422,"Candidate checksum mismatch.");
      await verifyMp4(bytes,job.seconds);
      // The queue records evidence and private candidate storage only. The
      // canonical GenerationExecutionEngine owns ProductionAsset lineage/QC;
      // do not independently insert a second production_assets record here.
      const finished=await client.from("gpu_render_jobs").update({status:"review",progress:100,message:"Technical verification passed. Creative review required.",sha256:req.body.sha256,pairing_hash:null,pairing_expires_at:null,updated_at:now()})
        .eq("id",job.id).eq("status","verifying").select(JOB_FIELDS).maybeSingle();
      dbOkay(finished.error); if(!finished.data) fail(409,"Job changed during verification.");
      return res.status(200).json({job:await publicJob(client,finished.data)});
    } catch(error) {
      await client.from("gpu_render_jobs").update({status:"failed",message:"Uploaded candidate did not complete server verification.",pairing_hash:null,pairing_expires_at:null,updated_at:now()}).eq("id",job.id).eq("status","verifying");
      throw error;
    }
  }
}
export async function handleGpuVideo(req:VercelRequest,res:VercelResponse) {
  res.setHeader("Cache-Control","no-store");
  if(req.method!=="POST") return res.status(405).json({error:"Method not allowed"});
  const action=req.body?.action;
  try {
    if(OWNER_ACTIONS.has(action)) return await ownerRequest(req,res,action);
    if(SUPERVISOR_ACTIONS.has(action)) return await supervisorRequest(req,res,action);
    if(WORKER_ACTIONS.has(action)) return await workerRequest(req,res,action);
    return res.status(400).json({error:"Unknown GPU action"});
  } catch(error) {
    const code=error instanceof GpuError ? error.code : 503;
    return res.status(code).json({error:error instanceof GpuError ? error.message : "GPU provider operation failed. Check the queue before retrying."});
  }
}
