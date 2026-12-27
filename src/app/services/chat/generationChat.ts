/**
 * Inline generation cost gate for Super Spark chat.
 *
 * An explicit image, video or voice request while Production generation is on
 * opens this card instead of falling through to the LLM: exact credit
 * quote from the same metered pipeline that will run (studioImageSubmit;
 * video is still-first, so a metered still plus studioVideoSubmit;
 * voice is priced per character via studioVoiceSubmit),
 * Confirm/Cancel before anything is reserved or spent, real progress
 * while it runs, the viewable/playable result, then collapse to a
 * one-line receipt. Cancel at the gate spends nothing; a failed run
 * releases its reservation in the pipeline and offers Retry here.
 */

export interface GenerationCardPayload {
  kind: "image" | "video" | "voice";
  prompt: string;
  /** Exact total credits the metered pipeline will reserve and settle. */
  credits: number;
  providerId: string;
  modelId: string;
  /** Balance shown at the gate; null when unknown. */
  balance: number | null;
  /** Video only: first-frame still part of the total (Spark video is still-first). */
  stillCredits?: number;
  stillProviderId?: string;
  stillModelId?: string;
  /** Video only: motion part of the total and its length. */
  videoCredits?: number;
  durationSec?: number;
  /** Voice only: exact script length the per-character price covers. */
  characterCount?: number;
  /**
   * Persisted run state, written back into the card message as the run
   * progresses. Without it a reload resurrects the cost gate after a
   * paid run — Confirm could charge again and the result is lost.
   * Absent means the gate was never confirmed.
   */
  state?: "gate" | "running" | "done" | "failed";
  /** Done result, only when it is a real URL (never a data: URL). */
  resultUrl?: string;
  /** Video only: paid first-frame still, so a retry reuses it. */
  stillUrl?: string;
  /** Voice only: whether the result reached Library Voices. */
  librarySaved?: boolean;
  /** Failed run's honest error, kept for the retry card. */
  error?: string;
}

/** Merge a state patch into a payload, dropping data: URLs. */
export function withGenerationState(
  payload: GenerationCardPayload,
  patch: Partial<GenerationCardPayload>,
): GenerationCardPayload {
  const next = { ...payload, ...patch };
  if (next.resultUrl?.startsWith("data:")) delete next.resultUrl;
  if (next.stillUrl?.startsWith("data:")) delete next.stillUrl;
  return next;
}

const GENERATION_CARD_HEADER = "[Spark generation card]";

export function encodeGenerationCard(payload: GenerationCardPayload): string {
  return GENERATION_CARD_HEADER + "\n" + JSON.stringify(payload);
}

export function decodeGenerationCard(text: string): GenerationCardPayload | null {
  if (!text.startsWith(GENERATION_CARD_HEADER + "\n")) return null;
  try {
    const parsed = JSON.parse(text.slice(GENERATION_CARD_HEADER.length + 1));
    return parsed && typeof parsed === "object"
      && (parsed.kind === "image" || parsed.kind === "video" || parsed.kind === "voice")
      && typeof parsed.prompt === "string" && typeof parsed.credits === "number"
      ? parsed : null;
  } catch { return null; }
}

/**
 * The subject of an explicit image request: strip the leading generation
 * verb and image noun ("Generate an image of a Lagos market" -> "a Lagos
 * market"). Falls back to the full request when nothing safe strips.
 */
export function imagePromptFromRequest(text: string): string {
  const trimmed = text.trim().replace(/\s+/g, " ");
  const stripped = trimmed
    .replace(/^(please\s+)?(generate|create|make|draw|render|produce|design)\s+/i, "")
    .replace(/^(me\s+)?(an?\s+|the\s+)?(image|picture|photo|illustration|artwork|poster|thumbnail)\s+(of\s+|showing\s+|with\s+)?/i, "")
    .trim();
  if (/^(an?\s+|the\s+)?(image|picture|photo|illustration|artwork|poster|thumbnail)$/i.test(stripped)) return trimmed;
  return stripped.length >= 3 ? stripped : trimmed;
}

export function generationReceipt(payload: GenerationCardPayload, resultUrl: string): string {
  const noun = payload.kind === "video" ? "video" : payload.kind === "voice" ? "voiceover" : "image";
  const suffix = resultUrl && !resultUrl.startsWith("data:") ? ` ${resultUrl}` : "";
  return `Done — ${noun} generated for ${payload.credits} credit${payload.credits === 1 ? "" : "s"} (${payload.providerId} · ${payload.modelId}).${suffix}`;
}

/**
 * The subject of an explicit video request: strip the leading generation
 * verb and video noun ("Generate a video of a Lagos market" -> "a Lagos
 * market"). Falls back to the full request when nothing safe strips.
 */
export function videoPromptFromRequest(text: string): string {
  const trimmed = text.trim().replace(/\s+/g, " ");
  const stripped = trimmed
    .replace(/^(please\s+)?(generate|create|make|render|produce|film|shoot)\s+/i, "")
    .replace(/^(me\s+)?(an?\s+|the\s+)?(\d+\s*(second|sec|s)\s+)?(video|clip|film|movie|reel|short)\s+(of\s+|showing\s+|with\s+)?/i, "")
    .trim();
  if (/^(an?\s+|the\s+)?(video|clip|film|movie|reel|short)$/i.test(stripped)) return trimmed;
  return stripped.length >= 3 ? stripped : trimmed;
}

export const GENERATION_CANCELLED_RECEIPT =
  "Cancelled — nothing was generated or charged.";

/**
 * The exact words to speak from an explicit voice request, or null when
 * the request names no script ("create a voiceover for the intro").
 * Voice is priced per character, so the gate needs the real script:
 * quoted text, or the words after saying/says/reading or a colon.
 * Never invent a script for the user.
 */
export function voiceScriptFromRequest(text: string): string | null {
  const trimmed = text.trim().replace(/\s+/g, " ");
  const quoted = trimmed.match(/["\u201c]([^"\u201d]{3,})["\u201d]/)
    || trimmed.match(/'([^']{3,})'/);
  if (quoted) return quoted[1].trim();
  const after = trimmed.match(
    /\b(?:saying|says|that says|reading|with the words)\s*:?\s*(.+)$/i)
    || trimmed.match(/:\s*(.+)$/);
  if (after) {
    const script = after[1].trim().replace(/[.\s]+$/, "");
    if (script.length >= 3) return script;
  }
  return null;
}
