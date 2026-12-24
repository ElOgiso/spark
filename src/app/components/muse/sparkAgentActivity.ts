/** Presentation only: callers project existing workspace/turn evidence, never schedule tasks here. */
export type SparkAgentPack = "idle"|"listening"|"bored-eating"|"bored-playing"|"bored-dancing"|"bored-movie"|"talking"|"dancing"|"production"|"generating"|"singing"|"magic"|"posting"|"done"|"blocked"|"warning"|"setup-hint";
export type SparkAgentActivity = { pack:SparkAgentPack; label:string };
export type ChatActivityEvidence = {
  /** True only for the active owner/workspace/session or verified current production. */
  scopeMatches:boolean;
  chatSending?:boolean;
  thinkingStep?:string|null;
  /** Actual active task from current canonical production; not inferred from assistant text. */
  task?:{kind:"research"|"screenplay"|"previs"|"image"|"video"|"audio"|"music"|"edit"|"publish"; state:"running"|"awaiting_approval"|"failed"|"reconciliation_required"|"completed"; verifiedReceipt?:boolean; platform?:"YouTube"|"TikTok"|"Instagram"|"X"};
  /** A current turn's verified result or gate; do not reuse historical completed tasks. */
  turn?:{state:"done"|"blocked"|"warning"; verifiedReceipt?:boolean};
};
export function resolveSparkAgentActivity(e:ChatActivityEvidence):SparkAgentActivity {
  if(!e.scopeMatches)return {pack:"idle",label:"Here with you"};
  const t=e.task;
  if(t?.state==="reconciliation_required")return {pack:"warning",label:"Checking task status"};
  if(t?.state==="failed"||e.turn?.state==="warning")return {pack:"warning",label:"Something needs attention"};
  if(t?.state==="awaiting_approval"||e.turn?.state==="blocked")return {pack:"blocked",label:"Needs your approval"};
  if(t?.state==="running"){
    switch(t.kind){
      case "research":return {pack:"dancing",label:"Researching references…"};
      case "screenplay":return {pack:"production",label:"Writing your screenplay…"};
      case "previs":return {pack:"production",label:"Planning your scene…"};
      case "image":return {pack:"magic",label:"Generating your image…"};
      case "video":return {pack:"generating",label:"Generating your video…"};
      case "music":return {pack:"singing",label:"Scoring the moment…"};
      case "audio":return {pack:"singing",label:"Generating audio…"};
      case "edit":return {pack:"magic",label:"Editing your scene…"};
      case "publish":return {pack:"posting",label:t.platform?`Posting to ${t.platform}…`:"Publishing your content…"};
    }
  }
  if(e.chatSending){
    // Existing model router emits these generic progress steps. They do not prove actual media generation.
    const known:Record<string,string>={"Reviewing workspace...":"Reviewing workspace…","Researching...":"Working on your request…","Thinking...":"Thinking…","Finalizing...":"Finalizing reply…","Planning...":"Planning your reply…"};
    return {pack:"talking",label:known[e.thinkingStep||""]||"Thinking…"};
  }
  if((e.turn?.state==="done"&&e.turn.verifiedReceipt===true)||(t?.state==="completed"&&t.verifiedReceipt===true))return {pack:"done",label:"Done"};
  return {pack:"idle",label:"Here with you"};
}

/** Existing GenerationTask kind/status subset. Keep only the explicitly focused task.
 * A queued/blocked dependency does not mean user approval. "Scheduled" is not posting.
 */
export type ExistingSparkActivitySnapshot = {
  workspaceReady:boolean;
  activeBrandId?:string|null;
  loadedBrandId?:string|null;
  currentSessionId?:string|null;
  turnSessionId?:string|null;
  isSending?:boolean;
  thinkingState?:{step:string}|null;
  activeProductionId?:string|null;
  currentTask?:{id:string;productionId:string;kind:string;status:string;reconciliationRequired?:boolean};
  /** Derived only from current verified review or execution receipt by caller. */
  currentGate?:"approval"|"failed"|"reconciliation";
  currentTurnResult?:{state:"done"|"warning"|"blocked";verifiedReceipt?:boolean};
  /** Existing verified active publisher attempt, never a scheduled calendar row. */
  publishingAttempt?:{active:true;platform:"YouTube"|"TikTok"|"Instagram"|"X"};
};
export function activityFromExistingSpark(s:ExistingSparkActivitySnapshot):SparkAgentActivity {
  const scopeMatches=!!s.workspaceReady&&!!s.activeBrandId&&s.activeBrandId===s.loadedBrandId&&!!s.currentSessionId&&s.currentSessionId===s.turnSessionId;
  if(!scopeMatches)return resolveSparkAgentActivity({scopeMatches:false});
  const current=s.currentTask;
  const kinds:Record<string,NonNullable<ChatActivityEvidence["task"]>["kind"]>={keyframe:"image",video:"video",extend:"video",voice:"audio",sfx:"audio",music:"music",merge:"edit",edit:"edit",short_cut:"edit"};
  const kind=current?kinds[current.kind]:undefined;
  let task:ChatActivityEvidence["task"];
  if(current&&kind&&s.activeProductionId&&current.productionId===s.activeProductionId){
    if(current.reconciliationRequired)task={kind,state:"reconciliation_required"};
    else if(current.status==="running")task={kind,state:"running"};
    else if(current.status==="failed")task={kind,state:"failed"};
  }
  if(s.currentGate)task={kind:task?.kind||"previs",state:s.currentGate==="approval"?"awaiting_approval":s.currentGate==="failed"?"failed":"reconciliation_required"};
  else if(s.publishingAttempt?.active===true)task={kind:"publish",state:"running",platform:s.publishingAttempt.platform};
  return resolveSparkAgentActivity({scopeMatches,chatSending:s.isSending,thinkingStep:s.thinkingState?.step,task,turn:s.currentTurnResult});
}
