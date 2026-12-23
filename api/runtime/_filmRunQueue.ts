/** Experimental control plane for existing canonical productions. Executes no media. */
import type { VercelRequest,VercelResponse } from "@vercel/node";
import { createSparkSupabase } from "./_sparkStorage.js";
import { requireRuntimeUser } from "./_requestAuth.js";
import { createHash,timingSafeEqual } from "crypto";
const ownerActions=new Set(["film_run_enqueue","film_run_status","film_run_cancel"]);
const workerActions=new Set(["film_run_worker_claim","film_run_worker_renew","film_run_worker_reconcile","film_run_worker_review","film_run_worker_fail"]);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const safeFields="id,request_id,brand_id,production_id,not_before,state,lease_mode,checkpoint_event_id,created_at,updated_at";
type Client=ReturnType<typeof createSparkSupabase>;
class RunError extends Error {constructor(readonly status:number,message:string){super(message)}}
function reject(status:number,message:string):never{throw new RunError(status,message)}
export function isFilmRunAction(body:unknown):boolean{
 const a=(body as Record<string,unknown>|null)?.action;
 return typeof a==="string"&&(ownerActions.has(a)||workerActions.has(a));
}
function requiredId(value:unknown):string{
 if(typeof value!=="string"||!uuid.test(value))reject(400,"Invalid production run scope.");
 return value;
}
function ownerId(){return process.env.SPARK_FILM_RUN_OWNER_ID||""}
function hostEnabled(){
 return process.env.SPARK_FILM_RUN_ENABLED==="true"&&process.env.SPARK_FILM_RUN_HOST_READY==="true"&&uuid.test(ownerId())&&(process.env.SPARK_FILM_RUN_WORKER_TOKEN||"").length>=32;
}
function checkedDb(error:any){
 if(!error)return;
 if(error.code==="42501")reject(403,"Production run authorization is unavailable.");
 if(error.code==="23505"||error.code==="40001")reject(409,"A conflicting or expired production run requires reconciliation.");
 if(error.code==="22023")reject(422,"Canonical production evidence is not ready.");
 reject(503,"Production run storage unavailable.");
}
function rpcRow(value:any) {
 // PostgREST versions may return a composite row or a one-element row array.
 if(Array.isArray(value)){if(value.length>1)reject(503,"Unexpected queue response.");return value[0]||null;}
 return value||null;
}
function sanitize(row:any){
 const out:Record<string,unknown>={};
 for(const k of safeFields.split(","))out[k]=row[k];
 return out;
}
export function checkFilmRunIntent(body:any,now=Date.now()){
 // Policy is deliberately fixed: only the explicitly authorized included-compute path.
 // Do not accept arbitrary execution configuration, external URLs, worker instructions or paid fallback.
 if(body.includedComputeOnly!==true||body.noPaidFallback!==true)reject(400,"Included compute and no paid fallback must be explicit.");
 const notBefore=(typeof body.notBefore==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(body.notBefore))?Date.parse(body.notBefore):NaN;
 if(!Number.isFinite(notBefore)||notBefore>now+31*86400_000)reject(400,"A valid start time within 31 days is required.");
 // Historical schedules aren't rerun; allow small caller/client clock skew.
 if(notBefore<now-300_000)reject(400,"Run start time has already expired.");
 return {p_request:requiredId(body.requestId),p_not_before:new Date(notBefore).toISOString()};
}
export function workerLeaseScope(body:any){
 return {p_id:requiredId(body.jobId),p_lease:requiredId(body.leaseId),
   p_checkpoint:body.checkpointEventId==null?null:requiredId(body.checkpointEventId)};
}
async function owned(client:Client,user:string,brand:string,prod:string){
 const b=await client.from("brands").select("id").eq("id",brand).eq("owner_id",user).maybeSingle();
 checkedDb(b.error); if(!b.data)reject(403,"Workspace not owned.");
 const p=await client.from("productions").select("id").eq("id",prod).eq("brand_id",brand).maybeSingle();
 checkedDb(p.error); if(!p.data)reject(403,"Production not owned.");
}
async function owner(req:VercelRequest,res:VercelResponse,action:string){
 const user=await requireRuntimeUser(req,res); if(!user)return;
 if(user!==ownerId()||!uuid.test(ownerId()))reject(403,"Production run unavailable for this account.");
 const body=req.body, brand=requiredId(body.brandId),prod=requiredId(body.productionId);
 const client=createSparkSupabase();
 await owned(client,user,brand,prod);
 if(action==="film_run_enqueue"){
  if(!hostEnabled())reject(503,"Autonomous film host is not enabled and verified.");
  const fields=checkFilmRunIntent(body);
  const result=await client.rpc("film_run_enqueue",{p_owner:user,p_brand:brand,p_production:prod,...fields});
  checkedDb(result.error); const row=rpcRow(result.data); if(!row?.id)reject(503,"Production run unavailable.");
  return res.status(200).json({run:sanitize(row)});
 }
 const scope=client.from("film_run_intents");
 if(action==="film_run_status"){
  let query=scope.select(safeFields).eq("owner_id",user).eq("brand_id",brand).eq("production_id",prod);
  if(body.requestId!=null)query=query.eq("request_id",requiredId(body.requestId));
  if(body.jobId!=null)query=query.eq("id",requiredId(body.jobId));
  const result=await query.order("created_at",{ascending:false}).limit(20);
  checkedDb(result.error);return res.status(200).json({enabled:hostEnabled(),runs:(result.data||[]).map(sanitize)});
 }
 const cancelled=await scope.update({state:"cancelled",lease_id:null,lease_until:null,lease_mode:"reconcile_only",updated_at:new Date().toISOString()})
  .eq("id",requiredId(body.jobId)).eq("owner_id",user).eq("brand_id",brand).eq("production_id",prod)
  .in("state",["queued","leased","reconciliation_required"]).select(safeFields).maybeSingle();
 checkedDb(cancelled.error);if(!cancelled.data)reject(409,"Production run cannot be cancelled in its current state.");
 // This revokes the run's lease, not proof that an already submitted provider job has physically stopped.
 return res.status(200).json({run:sanitize(cancelled.data),providerCancellationConfirmed:false});
}
function authorizedWorker(req:VercelRequest){
 const expected=process.env.SPARK_FILM_RUN_WORKER_TOKEN||"";
 const presented=typeof req.headers.authorization==="string"?/^Bearer (\S+)$/.exec(req.headers.authorization)?.[1]:"";
 const digest=(s:string)=>createHash("sha256").update(s).digest();
 if(!hostEnabled()||!presented||!timingSafeEqual(digest(expected),digest(presented)))reject(403,"Production worker unavailable.");
}
async function worker(req:VercelRequest,res:VercelResponse,action:string){
 authorizedWorker(req);
 const client=createSparkSupabase();
 if(action==="film_run_worker_claim"){
  const result=await client.rpc("film_run_claim",{p_owner:ownerId()});
  checkedDb(result.error);
  const row=rpcRow(result.data);
  if(!row?.id)return res.status(200).json({run:null});
  return res.status(200).json({run:{...sanitize(row),leaseId:row.lease_id,leaseUntil:row.lease_until,
    includedComputeOnly:true,noPaidFallback:true,maySubmitNewWork:row.lease_mode==="execute"}});
 }
 const transition=action.replace("film_run_worker_","");
 const result=await client.rpc("film_run_update",{p_owner:ownerId(),...workerLeaseScope(req.body),p_action:transition});
 checkedDb(result.error); const row=rpcRow(result.data); if(!row?.id)reject(409,"Production lease unavailable.");
 return res.status(200).json({run:{...sanitize(row),leaseId:row.lease_id,leaseUntil:row.lease_until,
   includedComputeOnly:true,noPaidFallback:true,maySubmitNewWork:row.state==="leased"&&row.lease_mode==="execute"}});
}
export async function handleFilmRunQueue(req:VercelRequest,res:VercelResponse){
 res.setHeader("Cache-Control","no-store");
 if(req.method!=="POST")return res.status(405).json({error:"Method not allowed"});
 try{
  const action=req.body?.action;
  if(ownerActions.has(action))return await owner(req,res,action);
  if(workerActions.has(action))return await worker(req,res,action);
  return res.status(400).json({error:"Unknown production run action"});
 }catch(error){
  return res.status(error instanceof RunError?error.status:503).json({error:error instanceof RunError?error.message:"Production run operation unavailable."});
 }
}
