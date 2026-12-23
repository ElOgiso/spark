/**
 * Owner-scoped background run host for the existing canonical production spine.
 * No creative/provider implementation is bundled: callers must supply a verified
 * server-side canonical execution port. The host controls leases, not filmmaking.
 */
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type FilmRunState="queued"|"leased"|"reconciliation_required"|"awaiting_review"|"failed"|"cancelled";
export type FilmLeaseMode="execute"|"reconcile_only";
export interface FilmRunRecord {
 id:string;ownerId:string;brand_id:string;production_id:string;request_id:string;
 state:FilmRunState;lease_mode:FilmLeaseMode;leaseId:string|null;leaseUntil:string|null;
 checkpoint_event_id?:string|null;cancel_requested_at?:string|null;
 includedComputeOnly:true;noPaidFallback:true;maySubmitNewWork:boolean;
}
export type FilmTransition="renew"|"reconcile"|"resume"|"review"|"fail"|"cancelled";
export interface FilmRunQueuePort {
 claim():Promise<FilmRunRecord|null>;
 update(run:FilmRunRecord,transition:FilmTransition,checkpointEventId?:string):Promise<FilmRunRecord>;
}
export type CanonicalFilmStep=
 | {kind:"continue"|"resume"|"review"|"fail"|"cancelled";checkpointEventId:string}
 | {kind:"reconcile";checkpointEventId?:string};
export interface CanonicalFilmScope {
 ownerId:string;brandId:string;productionId:string;runId:string;
 checkpointEventId?:string;signal:AbortSignal;cancelRequested:boolean;
 includedComputeOnly:true;noPaidFallback:true;
 /** Renew/recheck ownership and persisted policy at canonical execution stage boundaries. */
 assertCurrentLease():Promise<void>;
}
export interface CanonicalFilmExecutionScope extends CanonicalFilmScope {
 /** Required immediately before every potential new provider submit. */
 beforeSubmit():Promise<void>;
}
export interface CanonicalFilmPort {
 /**
  * One bounded canonical stage, using existing productionService/lifecycle,
  * durable execution journal and existing task idempotency. Must honor signal and
  * beforeSubmit; no direct/provider-specific bypass. Must append actual checkpoint
  * before returning 'continue', 'review' or terminal failure.
  */
 executeStep(scope:CanonicalFilmExecutionScope):Promise<CanonicalFilmStep>;
 /**
  * Read and reconcile exact prior provider jobs and persisted outputs only.
  * NO new provider execution, new credits, publication, or speculative retry.
  * 'resume' requires independently verified existing canonical outputs/ledger,
  * not merely a checkpoint event. Cancellation must be confirmed in canonical state.
  */
 reconcileStep(scope:CanonicalFilmScope):Promise<CanonicalFilmStep>;
}
export interface FilmHostOptions {
 expectedOwnerId:string;
 /** Default 30s heartbeat, safely below the staged 3 minute lease. */
 heartbeatMs?:number;
 maxRuntimeMs?:number;
 maxSteps?:number;
 clock?:()=>number;
}
export type FilmHostResult=
 | {status:"empty"}
 | {status:"awaiting_review"|"failed"|"cancelled"|"queued_resume"|"reconciliation_required"|"lease_lost";runId:string;checkpointEventId?:string};

function verifiedLease(row:FilmRunRecord,owner:string,now:number):FilmRunRecord{
 if(!UUID.test(row.id)||row.ownerId!==owner||!UUID.test(row.brand_id)||!UUID.test(row.production_id)||!UUID.test(row.request_id)
   ||row.state!=="leased"||!UUID.test(row.leaseId||"")||!Number.isFinite(Date.parse(row.leaseUntil||""))||Date.parse(row.leaseUntil!)<=now
   ||!["execute","reconcile_only"].includes(row.lease_mode)||row.includedComputeOnly!==true||row.noPaidFallback!==true
   ||row.maySubmitNewWork!==(row.lease_mode==="execute")||Boolean(row.cancel_requested_at)&&row.lease_mode!=="reconcile_only"
   ||row.checkpoint_event_id!=null&&!UUID.test(row.checkpoint_event_id))throw Error("Invalid or expired owner-scoped film lease.");
 return row;
}
function sameScope(row:FilmRunRecord,claimed:FilmRunRecord){
 return row.ownerId===claimed.ownerId&&row.id===claimed.id&&row.brand_id===claimed.brand_id&&row.production_id===claimed.production_id&&row.request_id===claimed.request_id;
}
function validateCheckpoint(step:CanonicalFilmStep){
 if(step.checkpointEventId!=null&&!UUID.test(step.checkpointEventId))throw Error("Invalid canonical checkpoint ID.");
 if(step.kind!=="reconcile"&&!step.checkpointEventId)throw Error("Canonical checkpoint required.");
}
function leaseResult(kind:FilmTransition):FilmHostResult["status"]{
 if(kind==="resume")return "queued_resume";
 if(kind==="review")return "awaiting_review";
 if(kind==="fail")return "failed";
 if(kind==="cancelled")return "cancelled";
 return "reconciliation_required";
}
function expectedTransitionState(kind:FilmTransition):FilmRunState{
 if(kind==="resume")return "queued";
 if(kind==="review")return "awaiting_review";
 if(kind==="fail")return "failed";
 if(kind==="cancelled")return "cancelled";
 return "reconciliation_required";
}

/**
 * Process at most one due run. No GPU starts merely because the host wakes.
 * This function has no default/fake canonical implementation or provider access.
 * The external scheduler invokes it with actual authenticated queue+canonical ports.
 */
export async function runOneDurableFilmLease(queue:FilmRunQueuePort,canonical:CanonicalFilmPort,options:FilmHostOptions):Promise<FilmHostResult>{
 const heartbeatMs=options.heartbeatMs??30_000,maxRuntimeMs=options.maxRuntimeMs??20*60_000,maxSteps=options.maxSteps??12,clock=options.clock??Date.now;
 if(!UUID.test(options.expectedOwnerId)||!Number.isFinite(heartbeatMs)||heartbeatMs<1||heartbeatMs>60_000||
    !Number.isFinite(maxRuntimeMs)||maxRuntimeMs<1||maxRuntimeMs>30*60_000||!Number.isInteger(maxSteps)||maxSteps<1||maxSteps>50)
  throw Error("Invalid film host bounds.");
 if(!canonical||typeof canonical.executeStep!=="function"||typeof canonical.reconcileStep!=="function")throw Error("Verified canonical film ports are required.");
 const row=await queue.claim();
 if(!row)return {status:"empty"};
 const claimed=verifiedLease(row,options.expectedOwnerId,clock());
 let current=claimed,checkpoint=claimed.checkpoint_event_id||undefined;
 const controller=new AbortController();
 let stopped=false,renewing:Promise<void>|undefined,leaseLost=false;
 const started=clock();
 const assertLocal=()=>{
  if(stopped||controller.signal.aborted||clock()-started>=maxRuntimeMs||clock()>=Date.parse(current.leaseUntil||""))
   throw Error("Film lease ended; no further work is authorized.");
 };
 const refresh=async()=>{
  assertLocal();
  if(renewing){await renewing;return refresh();}
  const checkpointForRenew=checkpoint;
  const operation=(async()=>{
   try{
    const next=verifiedLease(await queue.update(current,"renew",checkpointForRenew),options.expectedOwnerId,clock());
    if(!sameScope(next,claimed)||next.leaseId!==claimed.leaseId||next.lease_mode!==claimed.lease_mode||next.cancel_requested_at!==claimed.cancel_requested_at||(checkpointForRenew&&next.checkpoint_event_id!==checkpointForRenew))
     throw Error("Film lease scope changed.");
    current=next;
   }catch(error){leaseLost=true;controller.abort();throw error}
  })();
  renewing=operation;
  try{await operation}finally{if(renewing===operation)renewing=undefined}
 };
 const stop=async()=>{
  stopped=true;clearInterval(heartbeat);clearTimeout(hardLimit);
  if(renewing)await renewing.catch(()=>{});
 };
 const heartbeat=setInterval(()=>{if(!stopped&&!renewing&&!controller.signal.aborted)void refresh().catch(()=>{})},heartbeatMs);

 let timeoutReject:((reason?:unknown)=>void)|undefined;
 const timeout=new Promise<never>((_,reject)=>{timeoutReject=reject});
 const hardLimit=setTimeout(()=>{controller.abort();timeoutReject?.(Error("Film host wall-clock limit reached."));},maxRuntimeMs);
 // A real clock expiry or revocation stops the stage wait; an in-flight provider
 // request may still finish, so only reconciliation can follow.
 const abortPromise=new Promise<never>((_,reject)=>controller.signal.addEventListener("abort",()=>reject(Error("Film lease no longer authorized.")),{once:true}));
 const finish=async(transition:FilmTransition):Promise<FilmHostResult>=>{
  await stop();
  if(leaseLost||clock()>=Date.parse(current.leaseUntil||""))return {status:"lease_lost",runId:claimed.id,checkpointEventId:checkpoint};
  try{
   const result=await queue.update(current,transition,checkpoint);
   if(!sameScope(result,claimed)||result.state!==expectedTransitionState(transition)||result.leaseId!==null)
    throw Error("Unexpected terminal transition.");
   return {status:leaseResult(transition),runId:claimed.id,checkpointEventId:checkpoint};
  }catch{
   // Unknown release is not another claim/submit. Durable lease expiry fences this host.
   return {status:"lease_lost",runId:claimed.id,checkpointEventId:checkpoint};
  }
 };
 try{
  for(let index=0;index<maxSteps;index++){
   await refresh();
   assertLocal();
   const base:CanonicalFilmScope={ownerId:claimed.ownerId,brandId:claimed.brand_id,productionId:claimed.production_id,runId:claimed.id,
    checkpointEventId:checkpoint,signal:controller.signal,cancelRequested:Boolean(current.cancel_requested_at),includedComputeOnly:true,noPaidFallback:true,
    assertCurrentLease:async()=>{await refresh();assertLocal()}};
   const operation=claimed.lease_mode==="reconcile_only"
    ?canonical.reconcileStep(base)
    :canonical.executeStep({...base,beforeSubmit:async()=>{
      await refresh();assertLocal();
      if(!current.maySubmitNewWork||current.cancel_requested_at)throw Error("New film submission not authorized.");
    }});
   const step=await Promise.race([operation,timeout,abortPromise]);
   assertLocal();validateCheckpoint(step);
   const previous=checkpoint;
   if(step.checkpointEventId)checkpoint=step.checkpointEventId;
   if(step.kind==="continue"){
    // Each continued stage must advance the actual canonical event checkpoint.
    if(checkpoint===previous)return await finish("reconcile");
    await refresh();
    continue;
   }
   if(step.kind==="resume"){
    if(claimed.lease_mode!=="reconcile_only"||claimed.cancel_requested_at)throw Error("Unsafe resume decision.");
    return await finish("resume"); // next due host must obtain a fresh execute lease
   }
   if(step.kind==="cancelled"){
    if(!claimed.cancel_requested_at||claimed.lease_mode!=="reconcile_only")throw Error("Unrequested cancellation decision.");
    return await finish("cancelled");
   }
   if(step.kind==="review"||step.kind==="fail"){
    if(claimed.cancel_requested_at)throw Error("Cancellation still needs reconciliation.");
    return await finish(step.kind);
   }
   return await finish("reconcile");
  }
  // Bounded work window. All further execution requires canonical reconciliation.
  controller.abort();
  return await finish("reconcile");
 }catch{
  if(!controller.signal.aborted)controller.abort();
  // Timeout/unknown stage completion is never translated into a terminal failure.
  return await finish("reconcile");
 }finally{
  await stop();
 }
}
