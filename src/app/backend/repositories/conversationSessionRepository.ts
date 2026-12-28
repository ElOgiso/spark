import type { ConversationSessionRow } from "../database.types";
import type { ConversationSession } from "../../domain/types";
import { getSupabaseClient, isSupabaseConfigured } from "../supabaseClient";

const SESSIONS_CACHE_KEY = "spark_conversation_sessions_v1";
const MESSAGES_CACHE_PREFIX = "spark_session_msg_v1_";

export function mapRowToSession(row: ConversationSessionRow): ConversationSession {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    brandId: row.brand_id,
    userId: row.user_id,
    title: row.title || "New Executive Session",
    subtitle: row.subtitle || undefined,
    category: row.category as any || "executive",
    isArchived: row.is_archived || false,
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || new Date().toISOString(),
  };
}

function remoteFailure(action: string, error: { message?: string; code?: string } | null): Error {
  const detail = error?.message || error?.code || "unknown error";
  return new Error(`conversation_sessions ${action} failed: ${detail}`);
}

export const conversationSessionRepository = {
  /** List all conversation sessions for a brand. A remote error is not an empty success. */
  async listSessions(brandId: string): Promise<ConversationSession[]> {
    const localSessions = this.getLocalSessions(brandId);

    if (!isSupabaseConfigured()) return localSessions;
    const supabase = getSupabaseClient();
    if (!supabase) {
      throw new Error("conversation_sessions list failed: Supabase client missing");
    }

    const { data, error } = await (supabase.from("conversation_sessions") as any)
      .select("*")
      .eq("brand_id", brandId)
      .eq("is_archived", false)
      .order("updated_at", { ascending: false });

    if (error) {
      console.error("[SessionRepository] conversation_sessions query failed:", error);
      throw remoteFailure("list", error);
    }

    const remoteSessions = ((data || []) as ConversationSessionRow[]).map(mapRowToSession);
    this.saveLocalSessions(brandId, remoteSessions);
    return remoteSessions;
  },

  /** Create a new session */
  async createSession(session: Partial<ConversationSession>): Promise<ConversationSession> {
    const newSession: ConversationSession = {
      id: session.id || `session-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      brandId: session.brandId || "default-brand",
      userId: session.userId,
      title: session.title || "New Executive Session",
      subtitle: session.subtitle,
      category: session.category || "executive",
      isArchived: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // Save locally
    const existing = this.getLocalSessions(newSession.brandId);
    const updated = [newSession, ...existing.filter((s) => s.id !== newSession.id)];
    this.saveLocalSessions(newSession.brandId, updated);

    // Sync to Supabase
    if (isSupabaseConfigured()) {
      const supabase = getSupabaseClient();
      if (!supabase) {
        throw new Error("conversation_sessions create failed: Supabase client missing");
      }
      if (!newSession.userId) {
        throw new Error("conversation_sessions create failed: authenticated user_id is required");
      }
      const { error } = await (supabase.from("conversation_sessions") as any).insert({
        id: newSession.id,
        workspace_id: newSession.workspaceId || null,
        brand_id: newSession.brandId,
        user_id: newSession.userId,
        title: newSession.title,
        subtitle: newSession.subtitle,
        category: newSession.category,
        is_archived: false,
        created_at: newSession.createdAt,
        updated_at: newSession.updatedAt,
      });
      if (error) {
        console.error("[SessionRepository] conversation_sessions insert failed:", error);
        throw remoteFailure("create", error);
      }
    }

    return newSession;
  },

  /**
   * Update session details (title, subtitle, category).
   * options.ownerId scopes the remote write to owner+brand+session.
   * options.onlyIfTitleIn makes the write conditional: it applies only
   * while the stored title is still one of those values (auto-title must
   * never overwrite a manual/other-device rename). Conditional writes
   * touch title only, never subtitle/category from stale local state,
   * and return null when the condition no longer holds.
   */
  async updateSession(sessionId: string, updates: Partial<ConversationSession>, brandId: string, options?: { ownerId?: string; onlyIfTitleIn?: (string | null)[] }): Promise<ConversationSession | null> {
    const local = this.getLocalSessions(brandId);
    const targetIdx = local.findIndex((s) => s.id === sessionId && s.brandId === brandId && (!options?.ownerId || s.userId === options.ownerId));
    if (targetIdx === -1) return null;
    if (options?.onlyIfTitleIn && !options.onlyIfTitleIn.includes(local[targetIdx].title ?? null)) return null;

    const previousTitle = local[targetIdx].title;
    const updatedSession: ConversationSession = {
      ...local[targetIdx],
      ...updates,
      updatedAt: new Date().toISOString(),
    };

    local[targetIdx] = updatedSession;
    // Move updated session to top
    local.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    this.saveLocalSessions(brandId, local);

    if (isSupabaseConfigured()) {
      const supabase = getSupabaseClient();
      if (!supabase) {
        throw new Error("conversation_sessions update failed: Supabase client missing");
      }
      let query = (supabase.from("conversation_sessions") as any)
        .update(options?.onlyIfTitleIn
          ? { title: updatedSession.title, updated_at: updatedSession.updatedAt }
          : {
              title: updatedSession.title,
              subtitle: updatedSession.subtitle,
              category: updatedSession.category,
              updated_at: updatedSession.updatedAt,
            })
        .eq("id", sessionId)
        .eq("brand_id", brandId);
      if (options?.ownerId) query = query.eq("user_id", options.ownerId);
      if (options?.onlyIfTitleIn) {
        const values = options.onlyIfTitleIn;
        const named = values.filter((v): v is string => v !== null);
        const parts = named.map((v) => `title.eq."${v.replace(/"/g, '\\"')}"`);
        if (values.includes(null)) parts.push("title.is.null");
        query = query.or(parts.join(","));
      }
      const { data, error } = await query.select("id");
      if (error) {
        console.error("[SessionRepository] conversation_sessions update failed:", error);
        throw remoteFailure("update", error);
      }
      if (!data || data.length === 0) {
        // Condition/scope no longer holds remotely (e.g. manual rename on
        // another device won). Restore local cache from pre-write state.
        const restore = this.getLocalSessions(brandId);
        const idx = restore.findIndex((s) => s.id === sessionId);
        if (idx !== -1) { restore[idx] = { ...restore[idx], title: previousTitle }; this.saveLocalSessions(brandId, restore); }
        return null;
      }
    }

    return updatedSession;
  },

  /** Delete a session */
  async deleteSession(sessionId: string, brandId: string): Promise<boolean> {
    const local = this.getLocalSessions(brandId);
    const filtered = local.filter((s) => s.id !== sessionId);
    this.saveLocalSessions(brandId, filtered);

    // Remove cached messages
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(`${MESSAGES_CACHE_PREFIX}${sessionId}`);
    }

    if (isSupabaseConfigured()) {
      const supabase = getSupabaseClient();
      if (!supabase) {
        throw new Error("conversation_sessions delete failed: Supabase client missing");
      }
      const { error } = await (supabase.from("conversation_sessions") as any).delete().eq("id", sessionId);
      if (error) {
        console.error("[SessionRepository] conversation_sessions delete failed:", error);
        throw remoteFailure("delete", error);
      }
      const messageDelete = await (supabase.from("executive_conversation_messages") as any).delete().eq("session_id", sessionId);
      if (messageDelete.error) {
        console.error("[SessionRepository] session message delete failed:", messageDelete.error);
        throw remoteFailure("delete messages", messageDelete.error);
      }
    }

    return true;
  },

  /** Save session messages */
  saveSessionMessages(sessionId: string, messages: any[]): void {
    if (typeof localStorage === "undefined" || !sessionId) return;
    try {
      localStorage.setItem(`${MESSAGES_CACHE_PREFIX}${sessionId}`, JSON.stringify(messages));
    } catch {}
  },

  /** Get session messages */
  getSessionMessages(sessionId: string): any[] {
    if (typeof localStorage === "undefined" || !sessionId) return [];
    try {
      const raw = localStorage.getItem(`${MESSAGES_CACHE_PREFIX}${sessionId}`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  },

  /** Internal local storage helpers */
  getLocalSessions(brandId: string): ConversationSession[] {
    if (typeof localStorage === "undefined") return [];
    try {
      const raw = localStorage.getItem(`${SESSIONS_CACHE_KEY}_${brandId}`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  },

  saveLocalSessions(brandId: string, sessions: ConversationSession[]): void {
    if (typeof localStorage === "undefined") return;
    try {
      localStorage.setItem(`${SESSIONS_CACHE_KEY}_${brandId}`, JSON.stringify(sessions));
    } catch {}
  },
};
