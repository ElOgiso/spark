/**
 * Explicit studio video submit (image-to-video).
 * Spark's video providers are still-first: every executable I2V adapter
 * requires a first-frame still, so an inline video request quotes and runs
 * a metered still plus this metered video step. Canonical router chooses
 * the provider; CostEngine prices it; CreditService reserves before the
 * provider call and settles/releases after. This is not a second ledger:
 * it mirrors studioImageSubmit for the video modality and reuses
 * requestProductionVideoClip (the production I2V path) as transport.
 */

import { routeMediaCapability } from "./capability/router";
import { getCapabilityProfile } from "./capability/registry";
import { CostEngine } from "./economics/costEngine";
import { CreditService } from "./credits/creditService";
import { isI2vApiProvider, requestProductionVideoClip } from "./productionVideoRequest";

const STUDIO_AUTH_REQUIRED =
  "Studio video generation requires a signed-in user and credit authorization. No provider submit.";

export const STUDIO_VIDEO_DURATION_SEC = 5;
export const STUDIO_VIDEO_ASPECT_RATIO = "9:16";

function promptKey(prompt: string): string {
  let h = 0;
  for (let i = 0; i < prompt.length; i++) h = (h * 31 + prompt.charCodeAt(i)) >>> 0;
  return h.toString(16);
}

export interface MeteredVideoQuote {
  /** Exact Spark credits reserve/settle will use for this submit. */
  credits: number;
  providerId: string;
  modelId: string;
  estimatedCostUsd: number;
  durationSec: number;
  aspectRatio: string;
}

/**
 * A candidate is only quotable when it can actually run and is exactly
 * priced: an I2V API provider with an adapter-supported profile and a
 * known positive CostEngine price. Unknown cost never looks free.
 */
function pricedExecutableVideo(
  candidate: { providerId: string; modelId: string },
  durationSec: number,
): { providerId: string; modelId: string; estimatedCostUsd: number } | null {
  if (!isI2vApiProvider(candidate.providerId)) return null;
  const profile = getCapabilityProfile(candidate.providerId, candidate.modelId);
  if (!profile || !profile.adapterSupported) return null;
  const est = CostEngine.estimateCost({
    providerId: candidate.providerId,
    modelId: candidate.modelId,
    modality: "video",
    durationSeconds: durationSec,
  });
  if (est.status === "UNKNOWN" || typeof est.amount !== "number" || est.amount <= 0) return null;
  return {
    providerId: candidate.providerId,
    modelId: candidate.modelId,
    estimatedCostUsd: est.amount,
  };
}

function resolveMeteredVideo(params: {
  durationSec: number;
  aspectRatio: string;
  /** Exact provider/model quoted at the gate; never silently swapped. */
  providerId?: string;
  modelId?: string;
}): { providerId: string; modelId: string; estimatedCostUsd: number } {
  if (params.providerId && params.modelId) {
    const exact = pricedExecutableVideo(
      { providerId: params.providerId, modelId: params.modelId },
      params.durationSec,
    );
    if (!exact) {
      throw new Error(
        `Quoted video provider ${params.providerId} · ${params.modelId} is no longer executable at a known price — refusing to reserve or submit.`,
      );
    }
    return exact;
  }
  const decision = routeMediaCapability({
    modality: "video",
    generationMode: "image_to_video",
    temporal: { requiresStartFrame: true },
    output: { durationSeconds: params.durationSec, aspectRatio: params.aspectRatio },
  });
  if (!decision.selected) {
    throw new Error("No compatible video provider from the canonical router. No provider submit.");
  }
  // The router's top pick can be a model with no pricing rule (the same
  // defect signed-in QC found for image on 2026-12-26). Walk the router's
  // own ranked fallback plan to the first candidate that is executable
  // and exactly priced; total failure refuses with the pick named.
  const candidates = [
    decision.selected,
    ...(decision.fallbackPlan || []).map((f) => f.candidate),
  ];
  for (const candidate of candidates) {
    const priced = pricedExecutableVideo(candidate, params.durationSec);
    if (priced) return priced;
  }
  throw new Error(
    `Unknown studio video cost for ${decision.selected.providerId} · ${decision.selected.modelId} and every routed fallback — refusing to reserve zero or submit.`,
  );
}

/**
 * Exact pre-spend quote for the inline generation cost gate. Same router,
 * CostEngine estimate and CreditService conversion the submit below uses,
 * but reserves nothing and calls no provider.
 */
export function quoteMeteredVideo(params: {
  prompt: string;
  tag: string;
  durationSec?: number;
  aspectRatio?: string;
  creditService?: CreditService;
}): MeteredVideoQuote {
  const durationSec = params.durationSec ?? STUDIO_VIDEO_DURATION_SEC;
  const aspectRatio = params.aspectRatio ?? STUDIO_VIDEO_ASPECT_RATIO;
  const resolved = resolveMeteredVideo({ durationSec, aspectRatio });
  const creditService = params.creditService || CreditService.getInstance();
  const quote = creditService.quote({
    estimatedCostUsd: resolved.estimatedCostUsd,
    generationId: `studio_${params.tag}_${promptKey(params.prompt)}`,
  });
  return {
    credits: quote.sparkCredits,
    providerId: resolved.providerId,
    modelId: resolved.modelId,
    estimatedCostUsd: resolved.estimatedCostUsd,
    durationSec,
    aspectRatio,
  };
}

export async function submitMeteredVideo(params: {
  prompt: string;
  /** First-frame still URL; Spark video is still-first, never text-only. */
  firstFrameUrl: string;
  userId?: string | null;
  tag: string;
  durationSec?: number;
  aspectRatio?: string;
  /** Exact provider/model from the gate quote. */
  providerId: string;
  modelId: string;
  creditService?: CreditService;
  /** Real pipeline stages for inline progress: reserved, then generating. */
  onStage?: (stage: "reserved" | "generating", credits: number) => void;
}): Promise<string> {
  if (!params.userId) {
    throw new Error(STUDIO_AUTH_REQUIRED);
  }
  if (!params.firstFrameUrl?.trim()) {
    throw new Error("Still required before motion: video generation needs a first-frame still. No provider submit.");
  }
  const durationSec = params.durationSec ?? STUDIO_VIDEO_DURATION_SEC;
  const aspectRatio = params.aspectRatio ?? STUDIO_VIDEO_ASPECT_RATIO;
  const { providerId, modelId, estimatedCostUsd } = resolveMeteredVideo({
    durationSec,
    aspectRatio,
    providerId: params.providerId,
    modelId: params.modelId,
  });
  const creditService = params.creditService || CreditService.getInstance();
  const quote = creditService.quote({
    estimatedCostUsd,
    generationId: `studio_${params.tag}_${promptKey(params.prompt)}`,
  });
  const reserved = await creditService.reserve({
    quote,
    userId: params.userId,
    idempotencyKey: `studio_${params.userId}_${params.tag}_${promptKey(params.prompt)}`,
    metadata: { scope: "studio_video", tag: params.tag, providerId, modelId, durationSec },
  });
  params.onStage?.("reserved", quote.sparkCredits);
  try {
    params.onStage?.("generating", quote.sparkCredits);
    const result = await requestProductionVideoClip({
      provider: providerId,
      model: modelId,
      prompt: params.prompt,
      firstFrameUrl: params.firstFrameUrl,
      aspectRatio,
      durationSec,
    });
    if (!result.videoUrl?.trim()) {
      throw new Error("Video provider returned no videoUrl");
    }
    await creditService.settle({
      reservationId: reserved.reservation.id,
      userId: params.userId,
      actualProviderCostUsd: estimatedCostUsd,
    });
    return result.videoUrl;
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
