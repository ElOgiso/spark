/**
 * Captions default preference — backend authority for inline checklist item 6.
 *
 * The account default lives on profiles.captions_default (migration
 * 20261227194600). The focused captions card reads and sets it here; a set is
 * only reported done when the updated row comes back with the new value.
 * Editorial assembly honours the default for newly assembled timelines via
 * the cached copy below, so turning captions off here stops new timelines
 * building caption cues. Existing productions keep the captions they have.
 */

export const CAPTIONS_DEFAULT_CACHE_KEY = "spark.captionsDefault";

export type CaptionsResult =
  | { ok: true; enabled: boolean }
  | { ok: false; message: string };

/** Only a real boolean from the database counts; anything else is unknown. */
export function parseCaptionsDefault(data: unknown): boolean | null {
  if (!data || typeof data !== "object") return null;
  const value = (data as { captions_default?: unknown }).captions_default;
  return typeof value === "boolean" ? value : null;
}

export function captionsReceipt(enabled: boolean): string {
  return enabled
    ? "Done — captions are on for new productions."
    : "Done — captions are off for new productions. Existing productions keep theirs.";
}

export function captionsFailureMessage(): string {
  return "That captions change could not be saved, so nothing changed. Please retry.";
}

/** Synchronous cached default for assembly; defaults on when never set. */
export function cachedCaptionsDefault(
  storage?: { getItem(key: string): string | null } | null,
): boolean {
  try {
    const store =
      storage ??
      (typeof localStorage !== "undefined" ? localStorage : null);
    return store?.getItem(CAPTIONS_DEFAULT_CACHE_KEY) !== "off";
  } catch {
    return true;
  }
}

function cacheCaptionsDefault(enabled: boolean): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(CAPTIONS_DEFAULT_CACHE_KEY, enabled ? "on" : "off");
    }
  } catch {
    // The database row is the authority; a dropped cache only means this
    // device assembles with the previous default until the card re-reads it.
  }
}

async function profileClient(): Promise<{ supabase: any; userId: string } | null> {
  const { getSupabaseClient } = await import("../backend/supabaseClient");
  const supabase: any = getSupabaseClient();
  if (!supabase) return null;
  const { data } = await supabase.auth.getUser();
  const userId = data?.user?.id;
  return typeof userId === "string" && userId ? { supabase, userId } : null;
}

/** Current saved default, or null when it cannot be read. */
export async function getCaptionsDefault(): Promise<boolean | null> {
  try {
    const ctx = await profileClient();
    if (!ctx) return null;
    const { data, error } = await ctx.supabase
      .from("profiles")
      .select("captions_default")
      .eq("id", ctx.userId)
      .maybeSingle();
    if (error) return null;
    const enabled = parseCaptionsDefault(data);
    if (enabled !== null) cacheCaptionsDefault(enabled);
    return enabled;
  } catch {
    return null;
  }
}

/** Set the default; ok only when the returned row carries the new value. */
export async function setCaptionsDefault(enabled: boolean): Promise<CaptionsResult> {
  try {
    const ctx = await profileClient();
    if (!ctx) return { ok: false, message: "Sign in first, then set captions here." };
    const { data, error } = await ctx.supabase
      .from("profiles")
      .update({ captions_default: enabled, updated_at: new Date().toISOString() })
      .eq("id", ctx.userId)
      .select("captions_default")
      .maybeSingle();
    if (error || parseCaptionsDefault(data) !== enabled) {
      return { ok: false, message: captionsFailureMessage() };
    }
    cacheCaptionsDefault(enabled);
    return { ok: true, enabled };
  } catch {
    return { ok: false, message: captionsFailureMessage() };
  }
}
