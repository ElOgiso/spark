import { getSupabaseClient } from "../supabaseClient";

export interface ConversationScope { ownerId: string; brandId: string; sessionId: string }
export type ConversationArtifactRef =
  | { kind: "production"; productionId: string }
  | { kind: "production_asset"; productionId: string; assetId: string };
export interface FinalizedConversationInput {
  id: string;
  sender: "user" | "spark";
  text: string;
  artifactRefs?: readonly ConversationArtifactRef[];
  isStreaming?: boolean;
}
export interface FinalizedConversationMessage {
  id: string;
  sender: "user" | "spark";
  text: string;
  timestamp: Date;
  artifactRefs: ConversationArtifactRef[];
}
type RpcResult = { data: unknown; error: unknown };
type AuthResult = { data: { user: { id: string } | null } | null; error: unknown };
/** Narrow injectable port for deterministic two-client and retry tests. */
export interface ConversationRemote {
  getUser(): Promise<AuthResult>;
  rpc(name: "spark_list_finalized_messages" | "spark_append_finalized_message", args: Record<string, unknown>): PromiseLike<RpcResult>;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID = /^[a-zA-Z0-9_-]{1,160}$/;
const sensitive = /(?:\bBearer\s+[A-Za-z0-9._~+/-]{8,}|\b(?:sk-(?:proj-|svcacct-)?|AIza|sb_secret_|gh[pousr]_|github_pat_)[A-Za-z0-9_-]{12,}|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|(?:[?&](?:token|access_token|signature|sig|x-amz-signature|x-amz-credential|x-goog-signature|x-goog-credential|googleaccessid|api_key|key)=)|(?:api[_ -]?key|access[_ -]?token|refresh[_ -]?token|password|secret)\s*[:=]\s*\S{8,})/i;
function safeText(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.length > 50_000 || sensitive.test(value)) {
    throw new Error("Message cannot be saved: missing text, size limit, or credential/signed URL detected.");
  }
  return value;
}
function validateScope(scope: ConversationScope) {
  if (!UUID.test(scope.ownerId) || !UUID.test(scope.brandId) || !ID.test(scope.sessionId) || scope.sessionId === "default-session") {
    throw new Error("Conversation requires a valid signed-in owner, workspace and actual session.");
  }
}
export function createFinalizedMessageId(): string {
  return crypto.randomUUID();
}
export function normalizeConversationArtifactRefs(raw: unknown): ConversationArtifactRef[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > 20) throw new Error("Invalid conversation artifact references.");
  const refs = raw.map((value): ConversationArtifactRef => {
    if (!value || typeof value !== "object") throw new Error("Invalid conversation artifact reference.");
    const ref = value as Record<string, unknown>;
    if (typeof ref.productionId !== "string" || !UUID.test(ref.productionId)) throw new Error("Invalid production reference.");
    if (ref.kind === "production" && Object.keys(ref).every(k => ["kind","productionId"].includes(k))) {
      return { kind: "production", productionId: ref.productionId };
    }
    if (ref.kind === "production_asset" && typeof ref.assetId === "string" && ID.test(ref.assetId)
      && Object.keys(ref).every(k => ["kind","productionId","assetId"].includes(k))) {
      return { kind: "production_asset", productionId: ref.productionId, assetId: ref.assetId };
    }
    throw new Error("Only typed durable production or production asset IDs may be saved.");
  });
  if (new Set(refs.map(ref => JSON.stringify(ref))).size !== refs.length) throw new Error("Duplicate artifact reference.");
  return refs;
}
function remote(): ConversationRemote {
  const client = getSupabaseClient();
  if (!client) throw new Error("Remote conversation storage unavailable.");
  return {
    getUser: () => client.auth.getUser(),
    rpc: (name, args) => (client as any).rpc(name, args),
  };
}
async function authorize(scope: ConversationScope, client: ConversationRemote) {
  validateScope(scope);
  const user = await client.getUser();
  if (user.error || user.data?.user?.id !== scope.ownerId) throw new Error("Conversation authentication or workspace scope changed.");
}
function mapRow(raw: unknown, scope: ConversationScope): FinalizedConversationMessage {
  if (!raw || typeof raw !== "object") throw new Error("Invalid remote conversation receipt.");
  const row = raw as Record<string, any>;
  if (typeof row.id !== "string" || !UUID.test(row.id) || row.brand_id !== scope.brandId || row.session_id !== scope.sessionId ||
    row.metadata?.chat_schema_version !== 1 || !["user","director"].includes(row.sender)) {
    throw new Error("Invalid or out-of-scope finalized message receipt.");
  }
  const timestamp = new Date(row.created_at);
  if (!Number.isFinite(timestamp.getTime())) throw new Error("Invalid conversation timestamp.");
  return { id: row.id, sender: row.sender === "director" ? "spark" : "user",
    text: safeText(row.text), timestamp, artifactRefs: normalizeConversationArtifactRefs(row.metadata.artifact_refs) };
}
function args(scope: ConversationScope) {
  return { p_owner: scope.ownerId, p_brand: scope.brandId, p_session: scope.sessionId };
}
export async function listFinalizedConversationMessages(scope: ConversationScope, client = remote()): Promise<FinalizedConversationMessage[]> {
  await authorize(scope, client);
  const result = await client.rpc("spark_list_finalized_messages", args(scope));
  if (result.error || !Array.isArray(result.data)) throw new Error("Remote conversation history unavailable. Try again.");
  return result.data.map(row => mapRow(row, scope));
}
export async function persistFinalizedConversationMessage(scope: ConversationScope, message: FinalizedConversationInput, client = remote()): Promise<FinalizedConversationMessage> {
  await authorize(scope, client);
  if (!UUID.test(message.id) || message.isStreaming || !["user","spark"].includes(message.sender)) throw new Error("Only finalized chat messages with a stable UUID can be saved.");
  const text = safeText(message.text);
  const artifactRefs = normalizeConversationArtifactRefs(message.artifactRefs);
  const result = await client.rpc("spark_append_finalized_message", {
    ...args(scope), p_id: message.id, p_sender: message.sender === "spark" ? "director" : "user", p_text: text,
    p_artifacts: artifactRefs,
  });
  if (result.error || !result.data) throw new Error("Message was not confirmed saved. Retry with the same message ID.");
  const rows = Array.isArray(result.data) ? result.data : [result.data];
  if (rows.length !== 1) throw new Error("Invalid remote conversation receipt.");
  const receipt = mapRow(rows[0], scope);
  if (receipt.id !== message.id || receipt.sender !== message.sender || receipt.text !== text ||
      JSON.stringify(receipt.artifactRefs) !== JSON.stringify(artifactRefs)) throw new Error("Remote message receipt conflicts with the requested message.");
  return receipt;
}
