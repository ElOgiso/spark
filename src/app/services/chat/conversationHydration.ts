import { normalizeConversationArtifactRefs, type ConversationArtifactRef, type ConversationScope, type FinalizedConversationMessage } from "../../backend/repositories/conversationRepository";
export type ConversationSaveStatus = "pending" | "saved" | "local_only" | "legacy";
export type ScopedChatMessage = {
  id?: string; sender: "user" | "spark"; text: string; timestamp: Date | string;
  isStreaming?: boolean; persistenceStatus?: ConversationSaveStatus; artifactRefs?: ConversationArtifactRef[];
  media?: any;
};
export function conversationScopeKey(scope: ConversationScope) {
  return JSON.stringify([scope.ownerId, scope.brandId, scope.sessionId]);
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function conversationArtifactRefs(message: ScopedChatMessage, productionIds: readonly string[]): ConversationArtifactRef[] {
  const m=message.media;
  if (message.sender !== "spark" || !m || !["video","production_status","storyboard"].includes(m.type)) return [];
  const id=m.productionId || m.id;
  // Only identity is serialized; current media URLs, controls, status and action receipts are not.
  return typeof id === "string" && uuid.test(id) && productionIds.includes(id) ? [{kind:"production",productionId:id}] : [];
}
/** No raw media, audio URL, provider metadata or streaming state in the session cache. */
export function cacheableChatMessages(messages: readonly ScopedChatMessage[]): ScopedChatMessage[] {
  if (!Array.isArray(messages)) return [];
  return messages.filter(m=>m && ["user","spark"].includes(m.sender) && !m.isStreaming && typeof m.text==="string" && m.text.trim() && m.text.length<=50000)
    .filter(m=>!/(?:Bearer\s+[A-Za-z0-9._~+/-]{8,}|(?:sk-|AIza|sb_secret_|gh[pousr]_|github_pat_)[A-Za-z0-9_-]{12,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|[?&](?:token|access_token|signature|sig|x-amz-signature|x-amz-credential|x-goog-signature|x-goog-credential|googleaccessid|api_key|key)=|(?:api[_ -]?key|access[_ -]?token|refresh[_ -]?token|password|secret)\s*[:=]\s*\S{8,})/i.test(m.text))
    .map(m=>({id:m.id,sender:m.sender,text:m.text,timestamp:m.timestamp,
      persistenceStatus:m.persistenceStatus || "legacy",
      artifactRefs:safeRefs(m.artifactRefs)}));
}
function safeRefs(raw:unknown): ConversationArtifactRef[] {
  try { return normalizeConversationArtifactRefs(raw); } catch { return []; }
}
function mediaFromRefs(refs?: ConversationArtifactRef[]) {
  const ref=refs?.[0];
  return ref ? {type:"production_status",id:ref.productionId,productionId:ref.productionId,title:"Saved production reference"} : undefined;
}
export function restoreLocalConversation(cached: readonly ScopedChatMessage[]): ScopedChatMessage[] {
  return cacheableChatMessages(cached).map(m=>({...m,
    persistenceStatus: m.persistenceStatus==="legacy"?"legacy":"local_only",
    ...(m.artifactRefs?.length?{media:mediaFromRefs(m.artifactRefs)}:{})}));
}
export function mergeFinalizedConversation(remote: readonly FinalizedConversationMessage[], local: readonly ScopedChatMessage[]): ScopedChatMessage[] {
  const byId=new Map(remote.map(m=>[m.id,m]));
  const rows:ScopedChatMessage[]=remote.map(m=>({...m,persistenceStatus:"saved",media:mediaFromRefs(m.artifactRefs)}));
  // Retain pending/local/legacy rows as separate unsynced material; no text-based deduplication.
  for(const m of local) {
    const record=m.id?byId.get(m.id):undefined;
    if(!record){rows.push(m);continue;}
    // Keep current live card, if the canonical text agrees, but use remote receipt for saved status.
    if(record.text===m.text && record.sender===m.sender && JSON.stringify(record.artifactRefs)===JSON.stringify(m.artifactRefs||[])) {
      const i=rows.findIndex(x=>x.id===m.id);
      if(m.media) rows[i]={...rows[i],media:m.media};
    } else {
      // Keep conflict text local without presenting it as the existing saved message.
      rows.push({...m,id:m.id+"-local-conflict",persistenceStatus:"local_only"});
    }
  }
  return rows.sort((a,b)=> new Date(a.timestamp).getTime()-new Date(b.timestamp).getTime());
}
