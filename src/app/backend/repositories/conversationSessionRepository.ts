import type { ConversationSessionRow } from "../database.types";
import type { ConversationSession } from "../../domain/types";
import { getSupabaseClient, isSupabaseConfigured } from "../supabaseClient";

const SESSIONS_CACHE_KEY = "spark_conversation_sessions_v1";
const MESSAGES_CACHE_PREFIX = "spark_session_msg_v1_";

// Per-scope write queue: updateSession calls for the same
// brand+session run strictly in call order, so two concurrent manual
// renames cannot complete in reverse order and let the older remote
// write/cache win. Cross-device writes are not serialized by this
// client queue; conditional auto-title still protects manual titles.
const sessionWriteTails = new Map<string, Promise<unknown>>();

function enqueueSessionWrite<T>(key: string, run: () => Promise<T>): Promise<T> {
  const tail = sessionWriteTails.get(key) || Promise.resolve();
  const result = tail.then(run, run);
  const settled = result.then(() => undefined, () => undefined);
  sessionWriteTails.set(key, settled);
  void settled.finally(() => {
    if (sessionWriteTails.get(key) === settled) sessionWriteTails.delete(key);
  });
  return result;
}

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

  /** Create a new session. The remote insert joins the same per-scope
   * write queue as updateSession, so a first-prompt auto-title (or a
   * manual rename) issued while the insert is still pending runs after
   * it in call order instead of updating a not-yet-inserted row and
   * being dropped as a CAS miss. */
  async createSession(session: Partial<ConversationSession>): Promise<ConversationSession> {
    const queueBrandId = session.brandId || "default-brand";
    const queueId = session.id;
    if (!queueId) return this.createSessionSerialized(session);
    return enqueueSessionWrite(`${queueBrandId}:${queueId}`, () =>
      this.createSessionSerialized(session));
  },

  async createSessionSerialized(session: Partial<ConversationSession>): Promise<ConversationSession> {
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
   * options.ownerId scopes the write to owner+brand+session.
   * options.onlyIfTitleIn makes the write conditional: it applies only
   * while the stored title is still one of those values (auto-title must
   * never overwrite a manual/other-device rename).
   * options.titleOnly touches title only, never subtitle/category from
   * stale local state (manual rename).
   * Cache discipline: when Supabase is configured the local cache is
   * written only after remote success, merging just the written fields
   * into the current cache entry, so a thrown error leaves no drift and
   * a concurrent manual rename already in cache is never clobbered. On
   * a conditional (CAS) miss the authoritative remote row is fetched
   * into cache and null is returned; the previous title is never
   * restored over a concurrent rename.
   */
  async updateSession(sessionId: string, updates: Partial<ConversationSession>, brandId: string, options?: { ownerId?: string; onlyIfTitleIn?: (string | null)[]; titleOnly?: boolean; onCasMiss?: (info: { authoritativeTitle: string | null; fetchFailed: boolean }) => void }): Promise<ConversationSession | null> {
    // Serialize scoped writes in call order (see sessionWriteTails).
    return enqueueSessionWrite(`${brandId}:${sessionId}`, () =>
      this.updateSessionSerialized(sessionId, updates, brandId, options));
  },

  async updateSessionSerialized(sessionId: string, updates: Partial<ConversationSession>, brandId: string, options?: { ownerId?: string; onlyIfTitleIn?: (string | null)[]; titleOnly?: boolean; onCasMiss?: (info: { authoritativeTitle: string | null; fetchFailed: boolean }) => void }): Promise<ConversationSession | null> {
    const local = this.getLocalSessions(brandId);
    const target = local.find((s) => s.id === sessionId && s.brandId === brandId && (!options?.ownerId || s.userId === options.ownerId));
    if (!target) return null;
    if (options?.onlyIfTitleIn && !options.onlyIfTitleIn.includes(target.title ?? null)) return null;

    const titleOnly = Boolean(options?.titleOnly || options?.onlyIfTitleIn);
    const updatedAt = new Date().toISOString();
    const written: Partial<ConversationSession> = titleOnly
      ? { title: updates.title, updatedAt }
      : { ...Object.fromEntries(Object.entries(updates).filter(([, v]) => v !== undefined)), updatedAt };

    // Merge only the written fields into the *current* cache entry.
    // A conditional write never overwrites a non-default title that
    // reached the cache after this write began (concurrent manual win).
    const commitCache = (): ConversationSession | null => {
      const current = this.getLocalSessions(brandId);
      const idx = current.findIndex((s) => s.id === sessionId && s.brandId === brandId && (!options?.ownerId || s.userId === options.ownerId));
      if (idx === -1) return null;
      const entry = current[idx];
      if (options?.onlyIfTitleIn && entry.title !== written.title
        && !options.onlyIfTitleIn.includes(entry.title ?? null)) {
        return entry;
      }
      const merged: ConversationSession = { ...entry, ...written };
      current[idx] = merged;
      current.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      this.saveLocalSessions(brandId, current);
      return merged;
    };

    if (!isSupabaseConfigured()) {
      // Local-only fallback: cache is the persistence layer.
      return commitCache();
    }

    const supabase = getSupabaseClient();
    if (!supabase) {
      throw new Error("conversation_sessions update failed: Supabase client missing");
    }
    // Payload carries only explicitly provided fields (+updated_at).
    // A general non-title update must never include the stale cached
    // title, which could overwrite a manual title from another device.
    // Explicit null subtitle/category is provided and preserved;
    // absent/undefined fields are omitted entirely.
    const payload: Record<string, unknown> = titleOnly
      ? { title: written.title, updated_at: updatedAt }
      : { updated_at: updatedAt };
    if (!titleOnly) {
      if (written.title !== undefined) payload.title = written.title;
      if (written.subtitle !== undefined) payload.subtitle = written.subtitle;
      if (written.category !== undefined) payload.category = written.category;
    }
    let query = (supabase.from("conversation_sessions") as any)
      .update(payload)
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
      // Cache untouched: no optimistic drift on failure.
      console.error("[SessionRepository] conversation_sessions update failed:", error);
      throw remoteFailure("update", error);
    }
    if (!data || data.length === 0) {
      // CAS/scope miss: another writer (e.g. manual rename) won. Fetch
      // the authoritative row into cache; never restore previousTitle.
      let fetchQuery = (supabase.from("conversation_sessions") as any)
        .select("*")
        .eq("id", sessionId)
        .eq("brand_id", brandId);
      if (options?.ownerId) fetchQuery = fetchQuery.eq("user_id", options.ownerId);
      const fetched = await fetchQuery;
      const row = !fetched.error && fetched.data && fetched.data[0];
      // Report CAS outcome so callers never mark a still-default title
      // as titled when the authoritative fetch failed or found default.
      options?.onCasMiss?.({
        authoritativeTitle: row ? ((row as ConversationSessionRow).title ?? null) : null,
        fetchFailed: Boolean(fetched.error) || !row,
      });
      if (row) {
        const authoritative = mapRowToSession(row as ConversationSessionRow);
        const current = this.getLocalSessions(brandId);
        const idx = current.findIndex((s) => s.id === sessionId && s.brandId === brandId && (!options?.ownerId || s.userId === options.ownerId));
        if (idx !== -1) {
          // Keep a newer local manual title if it already landed in
          // cache after the authoritative row's update time.
          const cached = current[idx];
          const cacheIsNewerManual = cached.title !== authoritative.title
            && new Date(cached.updatedAt).getTime() > new Date(authoritative.updatedAt).getTime();
          if (!cacheIsNewerManual) {
            current[idx] = authoritative;
            this.saveLocalSessions(brandId, current);
          }
        }
      }
      return null;
    }
    return commitCache();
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
