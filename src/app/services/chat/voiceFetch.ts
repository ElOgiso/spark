/**
 * Fast-path guards for Super Spark chat voice synthesis.
 *
 * Chat TTS used to have no timeout at all: generateSuperSparkVoice walks a
 * sequential fallback chain (OpenAI direct x3 models, server proxy x2,
 * Gemini SDK/REST/proxy), so one hung request blocked the voice queue head
 * indefinitely — text was already on screen while voice never arrived, and
 * the full-reply fallback kept the turn marked "sending". These helpers cap
 * each attempt and the whole chain for chat only; production voiceover keeps
 * its existing uncapped behaviour and data-URL results.
 */

/** One synthesis attempt may take at most this long in chat. */
export const CHAT_TTS_ATTEMPT_MS = 8_000;
/** The whole chat fallback chain may take at most this long. */
export const CHAT_TTS_BUDGET_MS = 15_000;

export interface VoiceDeadline {
  remainingMs: () => number;
  expired: () => boolean;
}

export function createVoiceDeadline(
  budgetMs: number = CHAT_TTS_BUDGET_MS,
  now: () => number = () => Date.now(),
): VoiceDeadline {
  const startedAt = now();
  return {
    remainingMs: () => Math.max(0, budgetMs - (now() - startedAt)),
    expired: () => now() - startedAt >= budgetMs,
  };
}

/** True when another fallback attempt is still worth starting. */
export function shouldAttemptVoice(
  parentSignal?: AbortSignal,
  deadline?: VoiceDeadline,
): boolean {
  if (parentSignal?.aborted) return false;
  if (deadline?.expired()) return false;
  return true;
}

export interface VoiceAttempt {
  signal: AbortSignal;
  /** True when this attempt was cut by its own timeout, not the caller. */
  timedOut: () => boolean;
  cleanup: () => void;
}

/**
 * Signal for one synthesis attempt: aborts when the caller aborts (mute /
 * new turn) or when the per-attempt cap / remaining budget runs out,
 * whichever comes first. Without a deadline the parent signal passes
 * through unchanged (production path).
 */
export function voiceAttemptSignal(
  parentSignal?: AbortSignal,
  deadline?: VoiceDeadline,
  attemptMs: number = CHAT_TTS_ATTEMPT_MS,
): VoiceAttempt {
  if (!deadline) {
    return {
      signal: parentSignal ?? new AbortController().signal,
      timedOut: () => false,
      cleanup: () => {},
    };
  }
  const controller = new AbortController();
  let timedOut = false;
  if (parentSignal?.aborted || deadline.expired()) {
    controller.abort();
    return { signal: controller.signal, timedOut: () => false, cleanup: () => {} };
  }
  const onParentAbort = () => controller.abort();
  parentSignal?.addEventListener("abort", onParentAbort, { once: true });
  const waitMs = Math.min(attemptMs, deadline.remainingMs());
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, waitMs);
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      parentSignal?.removeEventListener("abort", onParentAbort);
    },
  };
}

export interface BlobUrlDeps {
  createObjectURL?: (blob: Blob) => string;
  readAsDataUrl?: (blob: Blob) => Promise<string | null>;
}

function defaultReadAsDataUrl(blob: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

/**
 * Playable URL for synthesized audio. Chat prefers an object URL: the old
 * FileReader base64 round-trip inflated every sentence by a third and made
 * the audio element decode base64 before first sound. Production keeps
 * data URLs, which survive being stored with the asset.
 */
export async function blobToPlayableUrl(
  blob: Blob,
  preferObjectUrl: boolean,
  deps: BlobUrlDeps = {},
): Promise<string | null> {
  if (preferObjectUrl) {
    const create = deps.createObjectURL
      ?? (typeof URL !== "undefined" && typeof URL.createObjectURL === "function"
        ? (b: Blob) => URL.createObjectURL(b)
        : undefined);
    if (create) {
      try {
        return create(blob);
      } catch {
        /* fall through to data URL */
      }
    }
  }
  return (deps.readAsDataUrl ?? defaultReadAsDataUrl)(blob);
}
