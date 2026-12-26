/**
 * Explicit studio image submit.
 * Canonical router chooses the provider. CreditService reserves before ModelRouter,
 * which is transport only. This is not GenerationExecutionEngine and not a second ledger.
 */

import { routeMediaCapability } from "./capability/router";
import { CostEngine } from "./economics/costEngine";
import { CreditService } from "./credits/creditService";

const STUDIO_AUTH_REQUIRED =
  "Studio image generation requires a signed-in user and credit authorization. No provider submit.";

function promptKey(prompt: string): string {
  let h = 0;
  for (let i = 0; i < prompt.length; i++) h = (h * 31 + prompt.charCodeAt(i)) >>> 0;
  return h.toString(16);
}

export interface MeteredImageQuote {
  /** Exact Spark credits reserve/settle will use for this submit. */
  credits: number;
  providerId: string;
  modelId: string;
  estimatedCostUsd: number;
}

/**
 * Exact pre-spend quote for the inline generation cost gate. Runs the same
 * canonical router, CostEngine estimate and CreditService conversion the
 * submit below uses, but reserves nothing and calls no provider, so the
 * gate can show the real price before the user confirms.
 */
export function quoteMeteredStoryboardImage(params: {
  prompt: string;
  tag: string;
  aspectRatio?: string;
  preferredProvider?: string;
  model?: string;
  creditService?: CreditService;
}): MeteredImageQuote {
  const resolved = resolveMeteredImage(params);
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
  };
}

function resolveMeteredImage(params: {
  aspectRatio?: string;
  preferredProvider?: string;
  model?: string;
}): { providerId: string; modelId: string; estimatedCostUsd: number } {
  const preferred =
    params.preferredProvider && params.preferredProvider !== "auto" ? params.preferredProvider : undefined;
  let decision = routeMediaCapability({
    modality: "image",
    generationMode: "text_to_image",
    preferences: preferred
      ? {
          preferredProviderId: preferred,
          preferredModelId: params.model,
          manualOverride: Boolean(params.model),
        }
      : undefined,
  });
  if (!decision.selected && preferred) {
    decision = routeMediaCapability({
      modality: "image",
      generationMode: "text_to_image",
      preferences: { preferredProviderId: preferred },
    });
  }
  if (!decision.selected) {
    throw new Error("No compatible image provider from the canonical router. No provider submit.");
  }
  const providerId = decision.selected.providerId;
  const modelId = params.model || decision.selected.modelId;
  const est = CostEngine.estimateCost({
    providerId,
    modelId,
    modality: "image",
    aspectRatio: params.aspectRatio,
  });
  if (est.status === "UNKNOWN" || !(typeof est.amount === "number" && est.amount > 0)) {
    throw new Error("Unknown studio image cost — refusing to reserve zero or submit.");
  }
  return { providerId, modelId, estimatedCostUsd: est.amount };
}

export async function submitMeteredStoryboardImage(params: {
  prompt: string;
  userId?: string | null;
  tag: string;
  aspectRatio?: string;
  referenceImageUrl?: string;
  referenceImageUrls?: string[];
  preferredProvider?: string;
  model?: string;
  capability?: string;
  creditService?: CreditService;
  /** Real pipeline stages for inline progress: reserved, then generating. */
  onStage?: (stage: "reserved" | "generating", credits: number) => void;
}): Promise<string> {
  if (!params.userId) {
    throw new Error(STUDIO_AUTH_REQUIRED);
  }
  const { providerId, modelId, estimatedCostUsd } = resolveMeteredImage(params);
  const creditService = params.creditService || CreditService.getInstance();
  const quote = creditService.quote({
    estimatedCostUsd,
    generationId: `studio_${params.tag}_${promptKey(params.prompt)}`,
  });
  const reserved = await creditService.reserve({
    quote,
    userId: params.userId,
    idempotencyKey: `studio_${params.userId}_${params.tag}_${promptKey(params.prompt)}`,
    metadata: { scope: "studio_image", tag: params.tag, providerId, modelId },
  });
  params.onStage?.("reserved", quote.sparkCredits);
  try {
    params.onStage?.("generating", quote.sparkCredits);
    const { ModelRouter } = await import("../runtime/modelRouter");
    const raw = await ModelRouter.executeCategoryRequest("storyboardImages", {
      prompt: params.prompt,
      aspectRatio: params.aspectRatio,
      capability: (params.capability || "Image Generation") as "Image Generation",
      preferredProvider: providerId as "openai",
      model: modelId,
      referenceImageUrl: params.referenceImageUrl,
      referenceImageUrls: params.referenceImageUrls,
    });
    if (typeof raw !== "string" || !raw.trim()) {
      throw new Error("Image provider returned empty or invalid URL");
    }
    await creditService.settle({
      reservationId: reserved.reservation.id,
      userId: params.userId,
      actualProviderCostUsd: estimatedCostUsd,
    });
    return raw;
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
