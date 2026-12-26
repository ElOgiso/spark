/**
 * Explicit studio voice submit (text-to-speech voiceover).
 * Canonical router chooses the provider; CostEngine prices it per
 * character; CreditService reserves before the provider call and
 * settles/releases after. This is not a second ledger: it mirrors
 * studioImageSubmit/studioVideoSubmit for the audio modality and reuses
 * generateElevenLabsVoice (the production voiceover path) as transport.
 * Only ElevenLabs has an executable studio transport today, so a
 * candidate is quotable only when it is ElevenLabs, adapter-supported
 * and exactly priced; unknown cost never looks free.
 */

import { routeMediaCapability } from "./capability/router";
import { getCapabilityProfile } from "./capability/registry";
import { CostEngine } from "./economics/costEngine";
import { CreditService } from "./credits/creditService";

const STUDIO_AUTH_REQUIRED =
  "Studio voice generation requires a signed-in user and credit authorization. No provider submit.";

/** generateElevenLabsVoice truncates at 2,500 characters; price that. */
export const STUDIO_VOICE_MAX_CHARS = 2500;

function promptKey(prompt: string): string {
  let h = 0;
  for (let i = 0; i < prompt.length; i++) h = (h * 31 + prompt.charCodeAt(i)) >>> 0;
  return h.toString(16);
}

export interface MeteredVoiceQuote {
  /** Exact Spark credits reserve/settle will use for this submit. */
  credits: number;
  providerId: string;
  modelId: string;
  estimatedCostUsd: number;
  characterCount: number;
}

function pricedExecutableVoice(
  candidate: { providerId: string; modelId: string },
  characterCount: number,
): { providerId: string; modelId: string; estimatedCostUsd: number } | null {
  if (candidate.providerId !== "elevenlabs") return null;
  const profile = getCapabilityProfile(candidate.providerId, candidate.modelId);
  if (!profile || !profile.adapterSupported) return null;
  const est = CostEngine.estimateCost({
    providerId: candidate.providerId,
    modelId: candidate.modelId,
    modality: "audio",
    generationMode: "text_to_speech",
    characterCount,
  });
  if (est.status === "UNKNOWN" || typeof est.amount !== "number" || est.amount <= 0) return null;
  return {
    providerId: candidate.providerId,
    modelId: candidate.modelId,
    estimatedCostUsd: est.amount,
  };
}

function resolveMeteredVoice(params: {
  characterCount: number;
  /** Exact provider/model quoted at the gate; never silently swapped. */
  providerId?: string;
  modelId?: string;
}): { providerId: string; modelId: string; estimatedCostUsd: number } {
  if (params.providerId && params.modelId) {
    const exact = pricedExecutableVoice(
      { providerId: params.providerId, modelId: params.modelId },
      params.characterCount,
    );
    if (!exact) {
      throw new Error(
        `Quoted voice provider ${params.providerId} · ${params.modelId} is no longer executable at a known price — refusing to reserve or submit.`,
      );
    }
    return exact;
  }
  const decision = routeMediaCapability({
    modality: "audio",
    generationMode: "text_to_speech",
  });
  if (!decision.selected) {
    throw new Error("No compatible voice provider from the canonical router. No provider submit.");
  }
  // Walk the router's own ranked fallback plan to the first candidate
  // that is executable and exactly priced (the same unpriced-top-pick
  // defect signed-in QC found for image/video on 2026-12-26).
  const candidates = [
    decision.selected,
    ...(decision.fallbackPlan || []).map((f) => f.candidate),
  ];
  for (const candidate of candidates) {
    const priced = pricedExecutableVoice(candidate, params.characterCount);
    if (priced) return priced;
  }
  // The router fallback plan holds only its top few audio candidates,
  // which can all be unpriced or without a studio transport (Grok/Gemini
  // TTS, OpenAI tts-1). ElevenLabs multilingual v2 is the one executable,
  // exactly priced voice transport Spark actually runs in production, so
  // check it directly before refusing; the quote still names it exactly.
  const executable = pricedExecutableVoice(
    { providerId: "elevenlabs", modelId: "eleven_multilingual_v2" },
    params.characterCount,
  );
  if (executable) return executable;
  throw new Error(
    `Unknown studio voice cost for ${decision.selected.providerId} · ${decision.selected.modelId} and every routed fallback — refusing to reserve zero or submit.`,
  );
}

/**
 * Exact pre-spend quote for the inline generation cost gate. Same
 * router, CostEngine per-character estimate and CreditService
 * conversion the submit below uses, but reserves nothing and calls
 * no provider.
 */
export function quoteMeteredVoice(params: {
  text: string;
  tag: string;
  creditService?: CreditService;
}): MeteredVoiceQuote {
  const characterCount = Math.min(params.text.trim().length, STUDIO_VOICE_MAX_CHARS);
  if (characterCount < 1) {
    throw new Error("Voice generation needs the exact words to speak. No provider submit.");
  }
  const resolved = resolveMeteredVoice({ characterCount });
  const creditService = params.creditService || CreditService.getInstance();
  const quote = creditService.quote({
    estimatedCostUsd: resolved.estimatedCostUsd,
    generationId: `studio_${params.tag}_${promptKey(params.text)}`,
  });
  return {
    credits: quote.sparkCredits,
    providerId: resolved.providerId,
    modelId: resolved.modelId,
    estimatedCostUsd: resolved.estimatedCostUsd,
    characterCount,
  };
}

export async function submitMeteredVoice(params: {
  text: string;
  userId?: string | null;
  tag: string;
  /** Exact provider/model from the gate quote. */
  providerId: string;
  modelId: string;
  voiceId?: string;
  creditService?: CreditService;
  /** Real pipeline stages for inline progress: reserved, then generating. */
  onStage?: (stage: "reserved" | "generating", credits: number) => void;
}): Promise<string> {
  if (!params.userId) {
    throw new Error(STUDIO_AUTH_REQUIRED);
  }
  const characterCount = Math.min(params.text.trim().length, STUDIO_VOICE_MAX_CHARS);
  const { providerId, modelId, estimatedCostUsd } = resolveMeteredVoice({
    characterCount,
    providerId: params.providerId,
    modelId: params.modelId,
  });
  const creditService = params.creditService || CreditService.getInstance();
  const quote = creditService.quote({
    estimatedCostUsd,
    generationId: `studio_${params.tag}_${promptKey(params.text)}`,
  });
  const reserved = await creditService.reserve({
    quote,
    userId: params.userId,
    idempotencyKey: `studio_${params.userId}_${params.tag}_${promptKey(params.text)}`,
    metadata: { scope: "studio_voice", tag: params.tag, providerId, modelId, characterCount },
  });
  params.onStage?.("reserved", quote.sparkCredits);
  try {
    params.onStage?.("generating", quote.sparkCredits);
    const { generateElevenLabsVoice } = await import(
      "../runtime/providers/elevenLabsTTS");
    const url = await generateElevenLabsVoice(params.text, params.voiceId, modelId);
    if (!url?.trim()) {
      throw new Error("Voice provider returned no audio");
    }
    await creditService.settle({
      reservationId: reserved.reservation.id,
      userId: params.userId,
      actualProviderCostUsd: estimatedCostUsd,
    });
    return url;
  } catch (err) {
    await creditService
      .release({
        reservationId: reserved.reservation.id,
        userId: params.userId,
        reason: err instanceof Error ? err.message : String(err),
      })
      .catch(() => undefined);
    throw err;
  }
}
