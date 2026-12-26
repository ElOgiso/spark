/**
 * Inline generation cost gate for Super Spark chat.
 *
 * An explicit image or video request while Production generation is on
 * opens this card instead of falling through to the LLM: exact credit
 * quote from the same metered pipeline that will run (studioImageSubmit;
 * video is still-first, so a metered still plus studioVideoSubmit),
 * Confirm/Cancel before anything is reserved or spent, real progress
 * while it runs, the viewable/playable result, then collapse to a
 * one-line receipt. Cancel at the gate spends nothing; a failed run
 * releases its reservation in the pipeline and offers Retry here.
 */

export interface GenerationCardPayload {
  kind: "image" | "video";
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
      && (parsed.kind === "image" || parsed.kind === "video")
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
  const noun = payload.kind === "video" ? "video" : "image";
  return `Done — ${noun} generated for ${payload.credits} credit${payload.credits === 1 ? "" : "s"} (${payload.providerId} · ${payload.modelId}). ${resultUrl}`;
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
