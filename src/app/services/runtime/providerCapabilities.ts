import type { AICapabilityType, AIProviderId, AIModelRoutingConfig } from "../../domain/types";
import { resolveProviderKey } from "./AIProviderOrchestrator";
import { isServerProviderAvailable, probeServerProviders } from "./serverProviderProbe";

export { isServerProviderAvailable, probeServerProviders };

export type ConcreteAIProviderId = Exclude<AIProviderId, "auto">;

export interface ProviderCapabilityProfile {
  providerId: ConcreteAIProviderId;
  displayName: string;
  capabilities: AICapabilityType[];
  maxVideoDurationSec?: number; // native single-shot peak quality limit (seconds)
  allowedDurationsSec?: number[]; // official supported durations in seconds (e.g. [4, 6, 8] for Veo)
  supportsImageRefs?: boolean;
  supportsNativeAudio?: boolean;
  /**
   * Max multimodal reference image/slots for a single generation request.
   * Read by preproduction reference budget optimizer — do not hard-code in cinematography/storyboard.
   */
  maxMultimodalReferences?: number;
  notes: string;
}

export interface ProviderVideoCapability {
  providerId: ConcreteAIProviderId;
  displayName: string;
  logoName: string;
  allowedDurationsSec: number[];
  maxNativeSec: number;
  supportsImageRefs: boolean;
  supportsNativeAudio: boolean;
  /** Updatable registry value for multimodal reference packing */
  maxMultimodalReferences: number;
  notes: string;
}

/** Default when a provider has no explicit multimodal reference budget */
export const DEFAULT_MAX_MULTIMODAL_REFERENCES = 4;

/**
 * Official Provider Native Video Capabilities & Duration Limits.
 * Single source of truth for scene planning, video generation duration parameters, and UI settings.
 */
export const PROVIDER_VIDEO_CAPABILITIES: Record<ConcreteAIProviderId, ProviderVideoCapability> = {
  muse: { providerId: "muse", displayName: "Muse", logoName: "muse", allowedDurationsSec: [5, 10, 15], maxNativeSec: 15, supportsImageRefs: true, supportsNativeAudio: true, maxMultimodalReferences: 10, notes: "Muse Video 2.0 via Meta Model API" },
  gemini: {
    providerId: "gemini",
    displayName: "Google Gemini / Veo",
    logoName: "gemini",
    allowedDurationsSec: [4, 6, 8],
    maxNativeSec: 8,
    supportsImageRefs: true,
    supportsNativeAudio: true,
    maxMultimodalReferences: 3,
    notes: "Google Veo 3.1 & 2.0 (4s, 6s, or 8s vertical clips with synchronized native audio)",
  },
  grok: {
    providerId: "grok",
    displayName: "xAI Grok",
    logoName: "grok",
    allowedDurationsSec: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    maxNativeSec: 15,
    supportsImageRefs: true,
    supportsNativeAudio: true,
    maxMultimodalReferences: 7,
    notes: "xAI Grok Imagine Video (1–15s I2V, audio on, start-frame + up to 7 reference faces)",
  },
  kling: {
    providerId: "kling",
    displayName: "Kling AI",
    logoName: "kling",
    allowedDurationsSec: [5, 10],
    maxNativeSec: 10,
    supportsImageRefs: true,
    supportsNativeAudio: true,
    maxMultimodalReferences: 4,
    notes: "Kling image2video JWT (5s or 10s, image_tail last-frame in pro/turbo/v2.6)",
  },
  seedance: {
    providerId: "seedance",
    displayName: "Seedance",
    logoName: "seedance",
    allowedDurationsSec: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    maxNativeSec: 15,
    supportsImageRefs: true,
    supportsNativeAudio: true,
    maxMultimodalReferences: 12,
    notes: "ByteDance Seedance Ark I2V (first_frame + last_frame continuation, 4–15s, 720p/1080p)",
  },
  runway: {
    providerId: "runway",
    displayName: "Runway Gen-3",
    logoName: "runway",
    allowedDurationsSec: [5, 10],
    maxNativeSec: 10,
    supportsImageRefs: true,
    supportsNativeAudio: false,
    maxMultimodalReferences: 3,
    notes: "Runway Gen-3 Alpha cinematic camera control (5s or 10s)",
  },
  luma: {
    providerId: "luma",
    displayName: "Luma Dream Machine",
    logoName: "luma",
    allowedDurationsSec: [5, 9],
    maxNativeSec: 9,
    supportsImageRefs: true,
    supportsNativeAudio: false,
    maxMultimodalReferences: 2,
    notes: "Luma Ray 2 keyframe-to-motion interpolation (5s or 9s)",
  },
  higgsfield: {
    providerId: "higgsfield",
    displayName: "Higgsfield AI",
    logoName: "higgsfield",
    allowedDurationsSec: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30],
    maxNativeSec: 30,
    supportsImageRefs: true,
    supportsNativeAudio: true,
    maxMultimodalReferences: 3,
    notes: "Higgsfield Seedance 2.5 (4–30s) / 2.0 (4–15s) I2V/R2V motion with audio",
  },
  openai: {
    providerId: "openai",
    displayName: "OpenAI",
    logoName: "openai",
    allowedDurationsSec: [],
    maxNativeSec: 0,
    supportsImageRefs: true,
    supportsNativeAudio: false,
    maxMultimodalReferences: 4,
    notes: "Reasoning & DALL-E / GPT Image only (no native video model)",
  },
  claude: {
    providerId: "claude",
    displayName: "Anthropic Claude",
    logoName: "claude",
    allowedDurationsSec: [],
    maxNativeSec: 0,
    supportsImageRefs: false,
    supportsNativeAudio: false,
    maxMultimodalReferences: 0,
    notes: "Reasoning & Scriptwriting only",
  },
  elevenlabs: {
    providerId: "elevenlabs",
    displayName: "ElevenLabs",
    logoName: "elevenlabs",
    allowedDurationsSec: [],
    maxNativeSec: 0,
    supportsImageRefs: false,
    supportsNativeAudio: true,
    maxMultimodalReferences: 0,
    notes: "Voiceover & Audio Narration only",
  },
  spark_gpu: {
    providerId: "spark_gpu",
    displayName: "Spark GPU / LTX-2.3",
    logoName: "auto",
    allowedDurationsSec: [5],
    maxNativeSec: 5,
    supportsImageRefs: true,
    supportsNativeAudio: true,
    maxMultimodalReferences: 1,
    notes: "Owner-only experimental LTX-2.3; 512x288, 16:9, first-frame reference, native audio. Included compute units; no automatic paid fallback.",
  },
};

/**
 * Single source of truth for AI Provider Physics & Capabilities in SPARK.
 * Scene planners, media compilers, and router engines read real max durations and modalities from here.
 */
export const PROVIDER_CAPABILITY_MAP: Record<ConcreteAIProviderId, ProviderCapabilityProfile> = {
  muse: { providerId: "muse", displayName: "Muse", capabilities: ["Chat", "Reasoning", "Vision", "Image Generation", "Video Generation"], maxVideoDurationSec: 15, allowedDurationsSec: [5, 10, 15], supportsImageRefs: true, supportsNativeAudio: true, maxMultimodalReferences: 10, notes: "Muse Spark 1.3 chat, Muse Image 2.0, Muse Video 2.0 via Meta Model API" },
  gemini: {
    providerId: "gemini",
    displayName: "Google Gemini / Veo",
    capabilities: ["Chat", "Reasoning", "Vision", "Video Understanding", "Image Generation", "Video Generation", "Text To Speech"],
    maxVideoDurationSec: 8,
    allowedDurationsSec: [4, 6, 8],
    supportsImageRefs: true,
    supportsNativeAudio: true,
    maxMultimodalReferences: PROVIDER_VIDEO_CAPABILITIES.gemini.maxMultimodalReferences,
    notes: "Google Veo native 9:16 vertical video (~8s single-shot, multimodal image ref conditioned, native synchronized audio)",
  },
  grok: {
    providerId: "grok",
    displayName: "xAI Grok",
    capabilities: ["Chat", "Reasoning", "Vision", "Image Generation", "Video Generation", "Text To Speech"],
    maxVideoDurationSec: 15,
    allowedDurationsSec: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    supportsImageRefs: true,
    supportsNativeAudio: true,
    maxMultimodalReferences: PROVIDER_VIDEO_CAPABILITIES.grok.maxMultimodalReferences,
    notes: "xAI Grok Imagine Video (up to 15s I2V, start-frame data URI + reference faces, audio on)",
  },
  openai: {
    providerId: "openai",
    displayName: "OpenAI",
    capabilities: ["Chat", "Reasoning", "Vision", "Video Understanding", "Image Generation", "Text To Speech"],
    supportsImageRefs: true,
    supportsNativeAudio: false,
    maxMultimodalReferences: PROVIDER_VIDEO_CAPABILITIES.openai.maxMultimodalReferences,
    notes: "GPT-5.6 Flagship reasoning, GPT Image 1.5 high-fidelity stills, Super Spark voice synthesis",
  },
  claude: {
    providerId: "claude",
    displayName: "Anthropic Claude",
    capabilities: ["Chat", "Reasoning", "Vision", "Video Understanding"],
    supportsImageRefs: false,
    supportsNativeAudio: false,
    maxMultimodalReferences: PROVIDER_VIDEO_CAPABILITIES.claude.maxMultimodalReferences,
    notes: "Claude Sonnet 5 & Opus 5 executive production compiling, scriptwriting, and critique",
  },
  elevenlabs: {
    providerId: "elevenlabs",
    displayName: "ElevenLabs",
    capabilities: ["Text To Speech"],
    supportsImageRefs: false,
    supportsNativeAudio: true,
    maxMultimodalReferences: PROVIDER_VIDEO_CAPABILITIES.elevenlabs.maxMultimodalReferences,
    notes: "Dedicated production voiceover narration & brand voice cloning (Eleven Multilingual v2)",
  },
  kling: {
    providerId: "kling",
    displayName: "Kling AI",
    capabilities: ["Video Generation", "Image Generation"],
    maxVideoDurationSec: 10,
    allowedDurationsSec: [5, 10],
    supportsImageRefs: true,
    supportsNativeAudio: true,
    maxMultimodalReferences: PROVIDER_VIDEO_CAPABILITIES.kling.maxMultimodalReferences,
    notes: "Kling image2video with JWT, first-frame + image_tail continuity (~10s max)",
  },
  seedance: {
    providerId: "seedance",
    displayName: "Seedance",
    capabilities: ["Video Generation"],
    maxVideoDurationSec: 15,
    allowedDurationsSec: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    supportsImageRefs: true,
    supportsNativeAudio: true,
    maxMultimodalReferences: PROVIDER_VIDEO_CAPABILITIES.seedance.maxMultimodalReferences,
    notes: "ByteDance Seedance Ark I2V with first_frame / last_frame / reference_image roles (~15s max)",
  },
  runway: {
    providerId: "runway",
    displayName: "Runway Gen-3",
    capabilities: ["Video Generation"],
    maxVideoDurationSec: 10,
    allowedDurationsSec: [5, 10],
    supportsImageRefs: true,
    supportsNativeAudio: false,
    maxMultimodalReferences: PROVIDER_VIDEO_CAPABILITIES.runway.maxMultimodalReferences,
    notes: "Runway Gen-3 Alpha cinematic camera control & continuous movement (~10s max)",
  },
  luma: {
    providerId: "luma",
    displayName: "Luma Dream Machine",
    capabilities: ["Video Generation"],
    maxVideoDurationSec: 9,
    allowedDurationsSec: [5, 9],
    supportsImageRefs: true,
    supportsNativeAudio: false,
    maxMultimodalReferences: PROVIDER_VIDEO_CAPABILITIES.luma.maxMultimodalReferences,
    notes: "Luma Ray 2 keyframe-to-motion interpolation (~9s max)",
  },
  higgsfield: {
    providerId: "higgsfield",
    displayName: "Higgsfield AI",
    capabilities: ["Image Generation", "Video Generation", "Video Understanding"],
    maxVideoDurationSec: 30,
    allowedDurationsSec: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30],
    supportsImageRefs: true,
    supportsNativeAudio: true,
    maxMultimodalReferences: PROVIDER_VIDEO_CAPABILITIES.higgsfield.maxMultimodalReferences,
    notes: "Higgsfield Seedance 2.5 (4–30s) / 2.0 (4–15s) I2V/R2V with audio",
  },
  spark_gpu: {
    providerId: "spark_gpu",
    displayName: "Spark GPU / LTX-2.3",
    capabilities: ["Video Generation"],
    maxVideoDurationSec: 5,
    allowedDurationsSec: [5],
    supportsImageRefs: true,
    supportsNativeAudio: true,
    maxMultimodalReferences: 1,
    notes: PROVIDER_VIDEO_CAPABILITIES.spark_gpu.notes,
  },
};

/**
 * Resolves the accurate native max clip duration in seconds for a provider and model.
 * - Higgsfield Seedance 2.5: 30s
 * - Higgsfield Seedance 2.0: 15s
 * - Grok / Seedance Ark: 15s
 * - Kling / Runway: 10s
 * - Luma: 9s
 * - Gemini Veo: 8s
 * Never defaults to 8 unless the provider truly maxes at 8.
 */
export function resolveMaxNativeClipSec(providerId?: string, modelId?: string): number {
  const p = String(providerId || "").toLowerCase();
  const m = String(modelId || "").toLowerCase();
  if (p === "higgsfield" || p === "higgsfield-seedance") {
    if (m.includes("2.0")) return 15;
    return 30; // Seedance 2.5 allows up to 30s
  }
  if (p === "grok") return 15;
  if (p === "seedance" || p === "ark") return 15;
  if (p === "kling") return 10;
  if (p === "runway") return 10;
  if (p === "luma") return 9;
  if (p === "gemini" || p === "google") return 8;
  const cap = PROVIDER_VIDEO_CAPABILITIES[p as ConcreteAIProviderId];
  if (cap && cap.maxNativeSec > 0) return cap.maxNativeSec;
  return 8;
}

export function resolveAllowedDurationsSec(providerId?: string, modelId?: string): number[] {
  const p = String(providerId || "").toLowerCase();
  const m = String(modelId || "").toLowerCase();
  if (p === "higgsfield" || p === "higgsfield-seedance") {
    const max = m.includes("2.0") ? 15 : 30;
    const res: number[] = [];
    for (let i = 4; i <= max; i++) res.push(i);
    return res;
  }
  if (p === "grok") {
    const res: number[] = [];
    for (let i = 1; i <= 15; i++) res.push(i);
    return res;
  }
  if (p === "seedance" || p === "ark") {
    const res: number[] = [];
    for (let i = 4; i <= 15; i++) res.push(i);
    return res;
  }
  if (p === "spark_gpu") return [5];
  if (p === "kling") return [5, 10];
  if (p === "runway") return [5, 10];
  if (p === "luma") return [5, 9];
  if (p === "gemini" || p === "google") return [4, 6, 8];
  return [4, 6, 8];
}

/**
 * Snaps a target scene duration to the largest legal duration supported by the provider.
 * For example: for Gemini/Veo (allowed: [4, 6, 8]), 8s -> 8, 7s -> 6, 5s -> 4.
 */
export function snapToAllowedDuration(targetSec: number, providerId: ConcreteAIProviderId): number {
  const cap = PROVIDER_VIDEO_CAPABILITIES[providerId] || PROVIDER_VIDEO_CAPABILITIES.gemini;
  const allowed = cap.allowedDurationsSec;
  if (!allowed || allowed.length === 0) return Math.min(targetSec, 8);

  const validLessOrEqual = allowed.filter((d) => d <= targetSec);
  if (validLessOrEqual.length > 0) {
    return Math.max(...validLessOrEqual);
  }
  return Math.min(...allowed);
}

/**
 * Max multimodal reference slots for a provider — single registry lookup.
 * Preproduction / storyboard must read this instead of hard-coding Seedance or other ceilings.
 */
export function getMaxMultimodalReferences(providerId: string): number {
  const id = providerId as ConcreteAIProviderId;
  const video = PROVIDER_VIDEO_CAPABILITIES[id];
  if (video && typeof video.maxMultimodalReferences === "number") {
    return video.maxMultimodalReferences;
  }
  const profile = PROVIDER_CAPABILITY_MAP[id];
  if (profile && typeof profile.maxMultimodalReferences === "number") {
    return profile.maxMultimodalReferences;
  }
  return DEFAULT_MAX_MULTIMODAL_REFERENCES;
}

/**
 * Update a provider's multimodal reference budget in the live registry (both maps stay in sync).
 */
export function setMaxMultimodalReferences(
  providerId: ConcreteAIProviderId,
  maxSlots: number
): void {
  const slots = Math.max(0, Math.floor(maxSlots));
  if (PROVIDER_VIDEO_CAPABILITIES[providerId]) {
    PROVIDER_VIDEO_CAPABILITIES[providerId].maxMultimodalReferences = slots;
  }
  if (PROVIDER_CAPABILITY_MAP[providerId]) {
    PROVIDER_CAPABILITY_MAP[providerId].maxMultimodalReferences = slots;
  }
}

/**
 * Resolves the active video generation provider by checking user AI preferences,
 * verifying that the provider has the "Video Generation" capability, and confirming an API key exists.
 * Falls back dynamically to the Best Available video provider.
 */
export function resolveActiveVideoProvider(params?: {
  preferredVideoProvider?: AIProviderId;
  userRoutingConfig?: Partial<AIModelRoutingConfig>;
  customKeys?: Record<string, string>;
}): {
  providerId: ConcreteAIProviderId;
  maxVideoDurationSec: number;
  allowedDurationsSec: number[];
  supportsImageRefs: boolean;
  supportsNativeAudio: boolean;
  profile: ProviderCapabilityProfile;
  videoCapability: ProviderVideoCapability;
} {
  const { preferredVideoProvider, userRoutingConfig, customKeys } = params || {};
  let userConfig: Partial<AIModelRoutingConfig> | undefined = userRoutingConfig;

  if (!userConfig && typeof localStorage !== "undefined") {
    try {
      const saved = localStorage.getItem("spark_ai_model_routing");
      if (saved) userConfig = JSON.parse(saved);
    } catch {}
  }

  const pinnedVideoProvider = preferredVideoProvider && preferredVideoProvider !== "auto"
    ? preferredVideoProvider
    : userConfig?.videoGeneration;

  // An explicit owner GPU selection must fail closed at execution if disabled.
  // Never turn it into another provider (and potentially spend paid credits).
  if (pinnedVideoProvider === "spark_gpu") {
    const profile = PROVIDER_CAPABILITY_MAP.spark_gpu;
    return {
      providerId: "spark_gpu",
      maxVideoDurationSec: 5,
      allowedDurationsSec: [5],
      supportsImageRefs: true,
      supportsNativeAudio: true,
      profile,
      videoCapability: PROVIDER_VIDEO_CAPABILITIES.spark_gpu,
    };
  }

  // 1. If user pinned a specific video provider, verify capability & key
  if (pinnedVideoProvider && pinnedVideoProvider !== "auto") {
    const profile = PROVIDER_CAPABILITY_MAP[pinnedVideoProvider as ConcreteAIProviderId];
    if (profile && profile.capabilities.includes("Video Generation")) {
      const hasKey =
        resolveProviderKey(pinnedVideoProvider, customKeys) ||
        isServerProviderAvailable(pinnedVideoProvider) ||
        pinnedVideoProvider === "higgsfield";
      if (hasKey) {
        const vidCap = PROVIDER_VIDEO_CAPABILITIES[pinnedVideoProvider as ConcreteAIProviderId];
        return {
          providerId: pinnedVideoProvider as ConcreteAIProviderId,
          maxVideoDurationSec: profile.maxVideoDurationSec || 8,
          allowedDurationsSec: profile.allowedDurationsSec || [4, 6, 8],
          supportsImageRefs: profile.supportsImageRefs ?? true,
          supportsNativeAudio: profile.supportsNativeAudio ?? false,
          profile,
          videoCapability: vidCap,
        };
      }
    }
  }

  // 2. Best Available: Priority order of video-capable providers with available keys
  const videoCandidates: ConcreteAIProviderId[] = ["gemini", "grok", "kling", "seedance", "runway", "luma", "higgsfield"];
  for (const candidateId of videoCandidates) {
    const profile = PROVIDER_CAPABILITY_MAP[candidateId];
    if (profile && profile.capabilities.includes("Video Generation")) {
      const hasKey =
        resolveProviderKey(candidateId, customKeys) ||
        isServerProviderAvailable(candidateId);
      if (hasKey) {
        const vidCap = PROVIDER_VIDEO_CAPABILITIES[candidateId];
        return {
          providerId: candidateId,
          maxVideoDurationSec: profile.maxVideoDurationSec || 8,
          allowedDurationsSec: profile.allowedDurationsSec || [4, 6, 8],
          supportsImageRefs: profile.supportsImageRefs ?? true,
          supportsNativeAudio: profile.supportsNativeAudio ?? false,
          profile,
          videoCapability: vidCap,
        };
      }
    }
  }

  // 3. Fallback: Gemini Veo default profile
  const defaultProfile = PROVIDER_CAPABILITY_MAP.gemini;
  const defaultVidCap = PROVIDER_VIDEO_CAPABILITIES.gemini;
  return {
    providerId: "gemini",
    maxVideoDurationSec: defaultProfile.maxVideoDurationSec || 8,
    allowedDurationsSec: defaultProfile.allowedDurationsSec || [4, 6, 8],
    supportsImageRefs: defaultProfile.supportsImageRefs ?? true,
    supportsNativeAudio: defaultProfile.supportsNativeAudio ?? true,
    profile: defaultProfile,
    videoCapability: defaultVidCap,
  };
}

export interface VideoProductionPlanMetrics {
  targetDurationSec: number;
  activeProviderId: ConcreteAIProviderId;
  displayName: string;
  maxNativeClipSec: number;
  allowedDurationsSec: number[];
  isMultiScene: boolean;
  estimatedSceneCount: number;
  perSceneMaxSec: number;
  summaryText: string;
  helperText: string;
}

/**
 * Derives unified video length and clip engine metrics for UI display and scene planning.
 * Guarantees that target duration and clip engine operate as one unified control system.
 */
export function deriveVideoProductionPlanMetrics(params: {
  targetDurationSec?: number;
  preferredVideoProvider?: AIProviderId;
  customKeys?: Record<string, string>;
}): VideoProductionPlanMetrics {
  const targetDurationSec = params.targetDurationSec || 60;
  const activeVideo = resolveActiveVideoProvider({
    preferredVideoProvider: params.preferredVideoProvider,
    customKeys: params.customKeys,
  });

  const maxNativeClipSec = activeVideo.maxVideoDurationSec || 8;
  const isMultiScene = targetDurationSec > maxNativeClipSec;
  const estimatedSceneCount = isMultiScene ? Math.ceil(targetDurationSec / maxNativeClipSec) : 1;
  const perSceneMaxSec = snapToAllowedDuration(Math.min(targetDurationSec, maxNativeClipSec), activeVideo.providerId);

  const formattedTarget =
    targetDurationSec >= 60
      ? `${Math.round(targetDurationSec / 60)}m (${targetDurationSec}s)`
      : `${targetDurationSec}s`;

  const summaryText = isMultiScene
    ? `${estimatedSceneCount} continuous scenes (~${perSceneMaxSec}s max per clip) for ${formattedTarget} total runtime`
    : `Single take (1 scene, ~${perSceneMaxSec}s) matching ${activeVideo.videoCapability.displayName} native limits`;

  const helperText = "SPARK splits long targets into scenes at this engine's max clip length.";

  return {
    targetDurationSec,
    activeProviderId: activeVideo.providerId,
    displayName: activeVideo.videoCapability.displayName,
    maxNativeClipSec,
    allowedDurationsSec: activeVideo.allowedDurationsSec,
    isMultiScene,
    estimatedSceneCount,
    perSceneMaxSec,
    summaryText,
    helperText,
  };
}
