import { runtimeFetch } from "../../backend/runtimeFetch";
import type { AICapabilityType, AIProviderId, ThinkingState } from "../../domain/types";
import { isServerProviderAvailable, probeServerProviders } from "./serverProviderProbe";

export interface AIExecutionOptions {
  prompt: string;
  systemInstruction?: string;
  history?: { role: "user" | "model"; parts: { text: string }[] }[];
  context?: any;
  preferredProvider?: AIProviderId;
  capability?: AICapabilityType;
  model?: string;
  maxTokens?: number;
  onThinking?: (thinking: ThinkingState) => void;
  onChunk?: (chunkText: string) => void;
  /** Caller-owned abort (chat timeouts). Honoured by chat-path fetches. */
  signal?: AbortSignal;
  /**
   * Interactive Super Spark chat only: lean failover, low reasoning effort
   * and a bounded reply length. Never set for production/executive text,
   * which shares the Chat capability and must keep full budgets.
   */
  chatFastPath?: boolean;
  customApiKeys?: Record<string, string>;
  frames?: string[];
  referenceImageUrl?: string;
  referenceImageUrls?: string[];
  characterSheetUrl?: string;
  aspectRatio?: string;
  durationSec?: number;
  lastFrameUrl?: string;
  endFrameUrl?: string;
  firstFrameUrl?: string;
  productionId?: string;
  brandId?: string;
  shotIndex?: number;
  youtubeUrl?: string;
  sourceUrl?: string;
  sourceContent?: any;
}

export interface AIProviderPlugin {
  id: AIProviderId;
  name: string;
  capabilities: AICapabilityType[];
  isAvailable(customKeys?: Record<string, string>): boolean;
  execute(options: AIExecutionOptions): Promise<string>;
}

/**
 * Universal media helper: converts image URLs (including HTTP/HTTPS) to data URIs
 * for providers requiring base64 inlineData (Gemini, Claude)
 */
async function urlToDataUri(url: string): Promise<string> {
  if (!url || url.startsWith("data:")) return url;
  try {
    const res = await runtimeFetch(url);
    if (!res.ok) return url;
    const contentType = res.headers.get("content-type") || "image/jpeg";
    if (typeof Buffer !== "undefined") {
      const arrayBuffer = await res.arrayBuffer();
      const b64 = Buffer.from(arrayBuffer).toString("base64");
      return `data:${contentType};base64,${b64}`;
    }
    const blob = await res.blob();
    return await new Promise<string>((resolve) => {
      if (typeof FileReader !== "undefined") {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result as string);
        reader.onerror = () => resolve(url);
        reader.readAsDataURL(blob);
      } else {
        resolve(url);
      }
    });
  } catch {
    return url;
  }
}

/**
 * Read an OpenAI-compatible chat completion, streaming when the provider
 * returns SSE. onChunk receives the accumulated text so far (the chat UI
 * replaces the bubble text per chunk). Non-SSE JSON replies keep working.
 */
export async function readChatCompletion(
  res: Response,
  onChunk?: (chunkText: string) => void,
): Promise<string> {
  const contentType = res.headers.get("content-type") || "";
  if (!contentType.includes("text/event-stream") || !res.body) {
    const data = await res.json();
    const text = data.choices?.[0]?.message?.content || "";
    if (text) onChunk?.(text);
    return text;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let accumulated = "";
  const handleLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return;
    const data = trimmed.slice(5).trim();
    if (!data || data === "[DONE]") return;
    try {
      const parsed = JSON.parse(data);
      const delta = parsed.choices?.[0]?.delta?.content;
      if (typeof delta === "string" && delta) {
        accumulated += delta;
        onChunk?.(accumulated);
      }
    } catch {
      // Ignore keep-alive / partial frames; final text is what accumulated.
    }
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    lines.forEach(handleLine);
  }
  buffer += decoder.decode();
  if (buffer) handleLine(buffer);
  return accumulated;
}

/**
 * GPT-5 / o-series reasoning models reject a custom temperature on Chat
 * Completions unless reasoning effort is "none" (OpenAI GPT-5 guide:
 * temperature/top_p/logprobs only supported at effort none; other efforts
 * raise an error). Spark chat sends reasoning_effort "low" for speed, so
 * temperature must be omitted for those models or every request 400s and
 * general chat falls through to the "reasoning service" fallback.
 */
export function isOpenAiReasoningModel(model: string): boolean {
  return /^(gpt-5|o[134])/.test(model);
}

export function buildOpenAiChatPayload(
  model: string,
  messages: unknown[],
  opts: { stream?: boolean; chatFastPath?: boolean; maxTokens?: number } = {},
): Record<string, unknown> {
  return {
    model,
    messages,
    ...(isOpenAiReasoningModel(model) ? {} : { temperature: 0.7 }),
    stream: Boolean(opts.stream),
    ...(opts.chatFastPath
      ? {
          max_completion_tokens: opts.maxTokens ?? 800,
          ...(isOpenAiReasoningModel(model) ? { reasoning_effort: "low" } : {}),
        }
      : {}),
  };
}

/** Catalog-recommended Gemini chat model; used when routing resolved a
 * non-Gemini model and Gemini is the fallback provider. The previous
 * gemini-2.0-flash default is no longer the recommended chat model. */
export const GEMINI_CHAT_FALLBACK_MODEL = "gemini-2.5-flash";

/**
 * Interactive chat tries each chat provider once. Capping at 2 meant that
 * when the first two providers errored (bad parameter, quota, retired
 * model), Claude/Grok were never tried even with server keys configured,
 * and the user got the dead-end fallback. Errors return fast; a hang is
 * still bounded by the caller's first-chunk/total abort timers.
 */
export function chatCandidateLimit(candidateCount: number): number {
  return Math.min(candidateCount, 4);
}

/**
 * Phase 19A: AI Provider Orchestrator
 * SPARK is the AI Operating System — AI Providers are interchangeable execution engines.
 */
/**
 * Dynamic Provider Key Resolver (Phase 19B.2 Spec)
 * Resolves API keys in order:
 * 1. User Settings (Supabase / customKeys option)
 * 2. localStorage.spark_ai_keys or provider-specific localStorage key
 * 3. Vercel / Node Environment (process.env)
 * 4. Vite Client Environment (import.meta.env)
 */
export function resolveProviderKey(providerId: AIProviderId, customKeys?: Record<string, string>): string | undefined {
  const isNonEmpty = (val: any): val is string => typeof val === "string" && val.trim().length > 0;

  if (customKeys?.[providerId] && isNonEmpty(customKeys[providerId])) {
    return customKeys[providerId].trim();
  }

  if (typeof window !== "undefined" && window.localStorage) {
    try {
      const sparkKeysRaw = localStorage.getItem("spark_ai_keys");
      if (sparkKeysRaw) {
        const parsed = JSON.parse(sparkKeysRaw);
        if (isNonEmpty(parsed?.[providerId])) return parsed[providerId].trim();
      }
      const directKey = localStorage.getItem(`${providerId}_api_key`) || localStorage.getItem(`spark_${providerId}_key`);
      if (isNonEmpty(directKey)) return directKey.trim();
    } catch {}
  }

  if (typeof process !== "undefined" && process.env) {
    const p = process.env;
    const candidates: Record<string, (string | undefined)[]> = {
      gemini: [p.GOOGLE_AI_API_KEY, p.GEMINI_API_KEY, p.GOOGLE_API_KEY, p.VITE_GOOGLE_AI_API_KEY, p.VITE_GEMINI_API_KEY, p.VITE_GOOGLE_API_KEY],
      openai: [p.OPENAI_API_KEY, p.OPEN_AI_KEY, p.VITE_OPENAI_API_KEY],
      claude: [p.ANTHROPIC_API_KEY, p.CLAUDE_API_KEY, p.VITE_ANTHROPIC_API_KEY, p.VITE_CLAUDE_API_KEY],
      grok: [p.XAI_API_KEY, p.GROK_API_KEY, p.VITE_XAI_API_KEY, p.VITE_GROK_API_KEY],
      kling: [p.KLING_ACCESS_KEY, p.KLING_API_KEY, p.VITE_KLING_API_KEY, p.VITE_KLING_ACCESS_KEY],
      seedance: [p.ARK_API_KEY, p.SEEDANCE_API_KEY, p.VITE_ARK_API_KEY, p.VITE_SEEDANCE_API_KEY],
      runway: [p.RUNWAY_API_KEY, p.VITE_RUNWAY_API_KEY],
      luma: [p.LUMA_API_KEY, p.VITE_LUMA_API_KEY],
      elevenlabs: [
        p.elevenlabs_API_Key,
        p.ELEVENLABS_API_KEY,
        p.VITE_ELEVENLABS_API_KEY,
        p.VITE_elevenlabs_API_Key,
        p.ELEVEN_LABS_API_KEY,
        p.VITE_ELEVEN_LABS_API_KEY,
      ],
      higgsfield: [
        p.HIGGSFIELD_API_KEY,
        p.VITE_HIGGSFIELD_API_KEY,
        (p as any).Higgsfield_API,
        p.HIGGSFIELD_API,
        p.HF_CREDENTIALS,
        p.HF_KEY,
      ],
    };

    if (providerId === "higgsfield") {
      for (const val of candidates.higgsfield) {
        if (isNonEmpty(val)) return val.trim();
      }
      const hfId = (p.HF_API_KEY_ID || p.HIGGSFIELD_API_KEY_ID || p.HIGGSFIELD_KEY_ID || "").trim();
      const hfSecret = (p.HF_API_KEY_SECRET || p.HIGGSFIELD_API_KEY_SECRET || p.HIGGSFIELD_KEY_SECRET || "").trim();
      if (hfId && hfSecret) {
        return `${hfId}:${hfSecret}`;
      }
      return undefined;
    }

    const list = candidates[providerId] || [];
    for (const val of list) {
      if (isNonEmpty(val)) return val.trim();
    }
  }

  if (typeof import.meta !== "undefined" && (import.meta as any).env) {
    const m = (import.meta as any).env;
    const candidates: Record<string, (string | undefined)[]> = {
      gemini: [m.VITE_GOOGLE_AI_API_KEY, m.GOOGLE_AI_API_KEY, m.VITE_GEMINI_API_KEY, m.GEMINI_API_KEY, m.VITE_GOOGLE_API_KEY, m.GOOGLE_API_KEY],
      openai: [m.VITE_OPENAI_API_KEY, m.OPENAI_API_KEY, m.OPEN_AI_KEY],
      claude: [m.VITE_ANTHROPIC_API_KEY, m.ANTHROPIC_API_KEY, m.VITE_CLAUDE_API_KEY, m.CLAUDE_API_KEY],
      grok: [m.VITE_XAI_API_KEY, m.XAI_API_KEY, m.VITE_GROK_API_KEY, m.GROK_API_KEY],
      kling: [m.VITE_KLING_ACCESS_KEY, m.VITE_KLING_API_KEY, m.KLING_ACCESS_KEY, m.KLING_API_KEY],
      seedance: [m.VITE_ARK_API_KEY, m.VITE_SEEDANCE_API_KEY, m.ARK_API_KEY, m.SEEDANCE_API_KEY],
      runway: [m.VITE_RUNWAY_API_KEY, m.RUNWAY_API_KEY],
      luma: [m.VITE_LUMA_API_KEY, m.LUMA_API_KEY],
      elevenlabs: [
        m.VITE_ELEVENLABS_API_KEY,
        m.VITE_elevenlabs_API_Key,
        m.elevenlabs_API_Key,
        m.ELEVENLABS_API_KEY,
        m.VITE_ELEVEN_LABS_API_KEY,
        m.ELEVEN_LABS_API_KEY,
      ],
      higgsfield: [
        m.HIGGSFIELD_API_KEY,
        m.VITE_HIGGSFIELD_API_KEY,
        m.Higgsfield_API,
        m.HIGGSFIELD_API,
        m.HF_CREDENTIALS,
        m.HF_KEY,
      ],
    };

    if (providerId === "higgsfield") {
      for (const val of candidates.higgsfield) {
        if (isNonEmpty(val)) return val.trim();
      }
      const hfId = (m.HF_API_KEY_ID || m.HIGGSFIELD_API_KEY_ID || m.HIGGSFIELD_KEY_ID || "").trim();
      const hfSecret = (m.HF_API_KEY_SECRET || m.HIGGSFIELD_API_KEY_SECRET || m.HIGGSFIELD_KEY_SECRET || "").trim();
      if (hfId && hfSecret) {
        return `${hfId}:${hfSecret}`;
      }
      return undefined;
    }
    const list = candidates[providerId] || [];
    for (const val of list) {
      if (isNonEmpty(val)) return val.trim();
    }
  }

  return undefined;
}

export function extractGrokVideoUrl(data: any): string {
  if (!data) return "";
  const candidates = [
    data?.video?.url,
    data?.response?.video?.url,
    data?.logged?.video?.response?.video?.url,
    data?.video_url,
    data?.url,
    data?.data?.[0]?.url,
    data?.response?.url,
    data?.result?.url,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && c.trim().length > 0) {
      return c.trim();
    }
  }
  return "";
}

export class AIProviderOrchestrator {
  private static plugins: Map<AIProviderId, AIProviderPlugin> = new Map();
  private static providerHealth: Map<AIProviderId, { healthy: boolean; latencyMs: number; errorCount: number }> = new Map();
  private static isInitialized = false;
  private static lastUsedProviderId: AIProviderId = "gemini";

  static getLastUsedProviderId(): AIProviderId {
    return this.lastUsedProviderId;
  }

  static initialize(): void {
    if (this.isInitialized) return;
    this.isInitialized = true;
    probeServerProviders().catch(() => {});

    // 1. Google Gemini Provider Plugin (Gemini 2.5 Flash / Pro / Veo / Imagen)
    this.registerPlugin({
      id: "gemini",
      name: "Google Gemini (2.5 Flash / Pro / Veo / Imagen)",
      capabilities: ["Chat", "Vision", "Video Understanding", "Reasoning", "Text To Speech", "Video Generation", "Image Generation"],
      isAvailable: (customKeys) => true,
      execute: async (options) => {
        const apiKey = resolveProviderKey("gemini", options.customApiKeys);

        // 1A. Handle Video Generation via Google Veo (Official 9:16 short-form async pipeline)
        if (options.capability === "Video Generation") {
          const candidateVeoModels = [
            options.model,
            "veo-3.1-generate-preview",
            "veo-3.1-fast-generate-preview",
            "veo-3.1-generate-001",
            "veo-2.0-generate-001",
          ].filter(Boolean) as string[];

          const extractVeoUri = (data: any): string => {
            if (!data) return "";
            const paths = [
              data?.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri,
              data?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri,
              data?.response?.generatedVideos?.[0]?.video?.uri,
              data?.generatedVideos?.[0]?.video?.uri,
              data?.video?.uri,
              data?.uri,
              data?.videoUrl,
              data?.url,
            ];
            for (const p of paths) {
              if (typeof p === "string" && p.trim()) return p.trim();
            }
            if (data.response) {
              const nested = extractVeoUri(data.response);
              if (nested) return nested;
            }
            if (data.result) {
              const nested = extractVeoUri(data.result);
              if (nested) return nested;
            }
            return "";
          };

          const convertToPlayableUrl = async (rawUri: string): Promise<string> => {
            if (!rawUri) return "";
            if (rawUri.startsWith("data:") || rawUri.startsWith("blob:")) return rawUri;

            const needsKey =
              rawUri.includes("generativelanguage.googleapis.com") ||
              rawUri.includes("files/") ||
              rawUri.includes(":download");

            const headers: Record<string, string> = {};
            let fetchUrl = rawUri;
            if (needsKey && apiKey) {
              headers["x-goog-api-key"] = apiKey;
              if (!fetchUrl.includes("key=")) {
                fetchUrl = `${fetchUrl}${fetchUrl.includes("?") ? "&" : "?"}key=${encodeURIComponent(apiKey)}`;
              }
            }

            try {
              const res = await runtimeFetch(fetchUrl, { headers });
              if (!res.ok) {
                throw new Error(`Veo download failed ${res.status}: ${fetchUrl.slice(0, 120)}`);
              }
              const buf = await res.arrayBuffer();
              const bytes = new Uint8Array(buf);
              let binary = "";
              const chunkSize = 8192;
              for (let i = 0; i < bytes.length; i += chunkSize) {
                const chunk = bytes.subarray(i, i + chunkSize);
                binary += String.fromCharCode.apply(null, chunk as any);
              }
              const b64 = btoa(binary);
              return `data:video/mp4;base64,${b64}`;
            } catch (err) {
              throw new Error(
                `Veo persist requires MP4 bytes, not a provider URI (${err instanceof Error ? err.message : String(err)})`
              );
            }
          };

          let opName = "";
          let finalVideoUrl = "";

          const { buildOfficialVeoPayload } = await import("./veoI2vClient");
          const shotStill = options.firstFrameUrl || options.referenceImageUrl;
          const continuityLast = options.lastFrameUrl || options.endFrameUrl;
          const veoBuilt = await buildOfficialVeoPayload({
            prompt: options.prompt,
            firstFrameUrl: shotStill,
            lastFrameUrl: continuityLast && continuityLast !== shotStill ? continuityLast : undefined,
            aspectRatio: options.aspectRatio,
            durationSec: options.durationSec,
          });
          const videoPayload = {
            instances: veoBuilt.instances,
            parameters: veoBuilt.parameters,
          };
          const snappedVeoDuration = veoBuilt.parameters.durationSeconds;
          const targetAspect = veoBuilt.parameters.aspectRatio;
          console.log(
            `[Gemini Video] provider=gemini hasImage=${Boolean(shotStill)} hasSheet=${Boolean(options.characterSheetUrl || (options.referenceImageUrls && options.referenceImageUrls.length > 0))} hasLastFrame=${Boolean(veoBuilt.lastFrameDataUri)} duration=${snappedVeoDuration} aspect=${targetAspect}`
          );
          console.log(
            `[Gemini Provider] Official Veo i2v: image bytes + ${veoBuilt.lastFrameDataUri ? "lastFrame" : "no lastFrame"} duration=${snappedVeoDuration}s`
          );

          for (const videoModel of candidateVeoModels) {

            // 1. Direct Google GenAI SDK or REST call
            if (apiKey) {
              try {
                const { GoogleGenAI } = await import("@google/genai").catch(() => ({ GoogleGenAI: null as any }));
                if (GoogleGenAI) {
                  const ai = new GoogleGenAI({ apiKey });
                  try {
                    const sdkParams: any = {
                      model: videoModel,
                      prompt: options.prompt,
                      config: {
                        aspectRatio: targetAspect,
                        durationSeconds: snappedVeoDuration,
                      },
                    };
                    const firstPart = veoBuilt.instances[0]?.image as { imageBytes?: string; bytesBase64Encoded?: string; mimeType?: string; gcsUri?: string } | undefined;
                    if (firstPart?.gcsUri) {
                      sdkParams.image = { gcsUri: firstPart.gcsUri };
                    } else if (firstPart?.bytesBase64Encoded || firstPart?.imageBytes) {
                      sdkParams.image = {
                        imageBytes: firstPart.imageBytes || firstPart.bytesBase64Encoded,
                        mimeType: firstPart.mimeType || "image/jpeg",
                      };
                    }
                    const lastPart = veoBuilt.instances[0]?.lastFrame as { imageBytes?: string; bytesBase64Encoded?: string; mimeType?: string } | undefined;
                    if (lastPart?.bytesBase64Encoded || lastPart?.imageBytes) {
                      sdkParams.config.lastFrame = {
                        imageBytes: lastPart.imageBytes || lastPart.bytesBase64Encoded,
                        mimeType: lastPart.mimeType || "image/jpeg",
                      };
                    }
                    const veoRes = await (ai.models as any).generateVideos?.(sdkParams);
                    if (veoRes?.name) opName = veoRes.name;
                    const extracted = extractVeoUri(veoRes);
                    if (extracted) finalVideoUrl = extracted;
                  } catch (sdkVeoErr) {
                    console.warn(`[Gemini Provider] SDK Veo notice (${videoModel}):`, sdkVeoErr);
                  }
                }
              } catch (sdkErr) {
                console.warn("[Gemini Provider] SDK import notice:", sdkErr);
              }

              if (!opName && !finalVideoUrl) {
                const ep = `https://generativelanguage.googleapis.com/v1beta/models/${videoModel}:predictLongRunning`;
                try {
                  const videoRes = await runtimeFetch(ep, {
                    method: "POST",
                    headers: {
                      "Content-Type": "application/json",
                      "x-goog-api-key": apiKey,
                    },
                    body: JSON.stringify(videoPayload),
                  });

                  if (videoRes.ok) {
                    const vidData = await videoRes.json();
                    opName = vidData.name || "";
                    finalVideoUrl = extractVeoUri(vidData);
                    if (opName || finalVideoUrl) break;
                  } else {
                    const errTxt = await videoRes.text().catch(() => "");
                    console.warn(`[Gemini Provider] Veo predictLongRunning failed (${videoModel} - ${videoRes.status}):`, errTxt.slice(0, 300));
                  }
                } catch (vErr) {
                  console.warn(`[Gemini Provider] Video generation API direct notice (${ep}):`, vErr);
                }
              }
            }

            // 2. Server proxy fallback if no opName or direct call failed
            if (!opName && !finalVideoUrl) {
              try {
                const proxyRes = await runtimeFetch("/api/runtime/execute", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    provider: "google",
                    endpoint: `https://generativelanguage.googleapis.com/v1beta/models/${videoModel}:predictLongRunning`,
                    payload: videoPayload,
                  }),
                });

                if (proxyRes.ok) {
                  const data = await proxyRes.json();
                  opName = data.name || "";
                  finalVideoUrl = extractVeoUri(data);
                  if (opName || finalVideoUrl) break;
                } else {
                  const errTxt = await proxyRes.text().catch(() => "");
                  console.warn(`[Gemini Provider] Veo proxy failed (${videoModel} - ${proxyRes.status}):`, errTxt.slice(0, 300));
                }
              } catch (pErr) {
                console.warn("[Gemini Provider] Video generation proxy notice:", pErr);
              }
            }

            if (opName || finalVideoUrl) break;
          }

          // 3. Long Poll operation (up to 24 attempts x 15s = ~6 minutes budget)
          if (!finalVideoUrl && opName) {
            console.log(`[Gemini Provider] Polling Veo video operation: ${opName} (up to 6 min budget)`);
            for (let attempt = 0; attempt < 24; attempt++) {
              await new Promise((r) => setTimeout(r, 15000));
              try {
                let pollData: any = null;
                if (apiKey) {
                  const pollRes = await runtimeFetch(`https://generativelanguage.googleapis.com/v1beta/${opName}`, {
                    headers: { "x-goog-api-key": apiKey },
                  });
                  if (pollRes.ok) pollData = await pollRes.json();
                }

                if (!pollData) {
                  const proxyPoll = await runtimeFetch("/api/runtime/execute", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      provider: "google",
                      endpoint: `https://generativelanguage.googleapis.com/v1beta/${opName}`,
                      method: "GET",
                    }),
                  });
                  if (proxyPoll.ok) pollData = await proxyPoll.json();
                }

                if (pollData?.done) {
                  finalVideoUrl = extractVeoUri(pollData);
                  if (finalVideoUrl) {
                    console.log(`[Gemini Provider] Veo poll complete on attempt ${attempt + 1}: extracted URI -> ${finalVideoUrl.slice(0, 60)}...`);
                    break;
                  }
                }
              } catch (pollErr) {
                console.warn(`[Gemini Provider] Poll attempt ${attempt + 1} notice:`, pollErr);
              }
            }
          }

          if (finalVideoUrl) {
            const playableUrl = await convertToPlayableUrl(finalVideoUrl);
            let durableUrl = playableUrl;
            if (options.productionId && playableUrl) {
              const { scheduleAutoIngestMedia } = await import("../production/ingestMediaToSpark");
              const shot = options.shotIndex && options.shotIndex > 0 ? Math.round(options.shotIndex) : Date.now();
              void scheduleAutoIngestMedia({
                url: playableUrl,
                brandId: options.brandId,
                productionId: options.productionId,
                assetType: "video",
                storagePath: `video/shot-${shot}.mp4`,
                mimeType: "video/mp4",
              });
            }
            console.log("[Gemini Provider] Veo Video generation SUCCESS:", durableUrl.slice(0, 80));
            if (options.onChunk) options.onChunk(durableUrl);
            return durableUrl;
          }

          throw new Error("Gemini Video Generation timed out or returned no URI.");
        }

        // 1B. Handle Gemini Native Image Generation (gemini-3.1-flash-image-preview / 2.5 / 3-pro / Imagen fallback)
        if (options.capability === "Image Generation") {
          const validGeminiModel = options.model && (options.model.startsWith("gemini") || options.model.startsWith("imagen")) ? options.model : null;
          const candidateNativeModels = [
            validGeminiModel,
            "gemini-2.5-flash-image",
            "gemini-3.1-flash-image-preview",
            "gemini-3-pro-image-preview",
          ].filter(Boolean) as string[];

          // 1. Direct SDK generateContent with responseModalities
          if (apiKey) {
            try {
              const { GoogleGenAI } = await import("@google/genai").catch(() => ({ GoogleGenAI: null as any }));
              if (GoogleGenAI) {
                const ai = new GoogleGenAI({ apiKey, httpOptions: { headers: { "User-Agent": "aistudio-build" } } });
                const refList = options.referenceImageUrls?.length
                  ? options.referenceImageUrls
                  : options.referenceImageUrl
                  ? [options.referenceImageUrl]
                  : [];

                const inlineParts: { data: string; mimeType: string }[] = [];
                for (const ref of refList) {
                  if (ref && ref.startsWith("data:")) {
                    const [mimePart, b64Part] = ref.split(";base64,");
                    const mimeType = mimePart.replace("data:", "") || "image/png";
                    inlineParts.push({ data: b64Part, mimeType });
                  } else if (ref && (ref.startsWith("http://") || ref.startsWith("https://"))) {
                    try {
                      const resp = await runtimeFetch(ref);
                      if (resp.ok) {
                        const buf = await resp.arrayBuffer();
                        const bytes = new Uint8Array(buf);
                        let binary = "";
                        const chunkSize = 8192;
                        for (let i = 0; i < bytes.length; i += chunkSize) {
                          const chunk = bytes.subarray(i, i + chunkSize);
                          binary += String.fromCharCode.apply(null, chunk as any);
                        }
                        const b64 = btoa(binary);
                        const mimeType = resp.headers.get("content-type") || "image/png";
                        inlineParts.push({ data: b64, mimeType });
                      }
                    } catch (fErr) {
                      console.warn("[Gemini Provider] Reference image fetch notice:", fErr);
                    }
                  }
                }

                for (const modelId of candidateNativeModels) {
                  try {
                    const sdkParts: any[] = [];
                    for (const p of inlineParts) {
                      sdkParts.push({ inlineData: { data: p.data, mimeType: p.mimeType } });
                    }
                    const targetImageAspect = options.aspectRatio === "16:9" ? "16:9" : "9:16";
                    sdkParts.push({ text: `Generate a ${targetImageAspect} high-contrast production image:\n${options.prompt}` });

                    const response = await (ai.models as any).generateContent({
                      model: modelId,
                      contents: [{ role: "user", parts: sdkParts }],
                      config: {
                        responseModalities: ["IMAGE"],
                        imageConfig: { aspectRatio: targetImageAspect },
                      },
                    });

                    const parts = response.candidates?.[0]?.content?.parts || [];
                    for (const p of parts) {
                      if (p.inlineData?.data) {
                        const mime = p.inlineData.mimeType || "image/png";
                        const dataUri = `data:${mime};base64,${p.inlineData.data}`;
                        if (options.onChunk) options.onChunk(dataUri);
                        return dataUri;
                      }
                    }
                  } catch (sdkImgErr) {
                    console.warn(`[Gemini Provider] SDK native image notice (${modelId}):`, sdkImgErr);
                  }
                }
              }
            } catch (sdkErr) {
              console.warn("[Gemini Provider] SDK native image import notice:", sdkErr);
            }

            // Direct REST generateContent with responseModalities
            const refList = options.referenceImageUrls?.length
              ? options.referenceImageUrls
              : options.referenceImageUrl
              ? [options.referenceImageUrl]
              : [];

            const restInlineParts: { data: string; mimeType: string }[] = [];
            for (const ref of refList) {
              if (ref && ref.startsWith("data:")) {
                const [mimePart, b64Part] = ref.split(";base64,");
                const mimeType = mimePart.replace("data:", "") || "image/png";
                restInlineParts.push({ data: b64Part, mimeType });
              } else if (ref && (ref.startsWith("http://") || ref.startsWith("https://"))) {
                try {
                  const resp = await runtimeFetch(ref);
                  if (resp.ok) {
                    const buf = await resp.arrayBuffer();
                    const bytes = new Uint8Array(buf);
                    let binary = "";
                    const chunkSize = 8192;
                    for (let i = 0; i < bytes.length; i += chunkSize) {
                      const chunk = bytes.subarray(i, i + chunkSize);
                      binary += String.fromCharCode.apply(null, chunk as any);
                    }
                    const b64 = btoa(binary);
                    const mimeType = resp.headers.get("content-type") || "image/png";
                    restInlineParts.push({ data: b64, mimeType });
                  }
                } catch (fErr) {
                  console.warn("[Gemini Provider] REST reference image fetch notice:", fErr);
                }
              }
            }

            for (const modelId of candidateNativeModels) {
              try {
                const restParts: any[] = [];
                for (const p of restInlineParts) {
                  restParts.push({ inline_data: { data: p.data, mime_type: p.mimeType } });
                }
                const targetImageAspect = options.aspectRatio === "16:9" ? "16:9" : "9:16";
                restParts.push({ text: `Generate a ${targetImageAspect} high-contrast production image:\n${options.prompt}` });

                const restRes = await runtimeFetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${apiKey}`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    contents: [{ parts: restParts }],
                    generationConfig: {
                      responseModalities: ["IMAGE"],
                      imageConfig: { aspectRatio: targetImageAspect },
                    },
                  }),
                });

                if (restRes.ok) {
                  const data = await restRes.json();
                  const parts = data.candidates?.[0]?.content?.parts || [];
                  for (const p of parts) {
                    const b64 = p.inlineData?.data || p.inline_data?.data;
                    if (b64) {
                      const mime = p.inlineData?.mimeType || p.inline_data?.mime_type || "image/png";
                      const dataUri = `data:${mime};base64,${b64}`;
                      if (options.onChunk) options.onChunk(dataUri);
                      return dataUri;
                    }
                  }
                } else {
                  const errTxt = await restRes.text().catch(() => "");
                  console.warn(`[Gemini Provider] REST native image failed (${modelId} - ${restRes.status}):`, errTxt.slice(0, 300));
                }
              } catch (rErr) {
                console.warn(`[Gemini Provider] REST native image exception (${modelId}):`, rErr);
              }
            }
          }

          // 2. Server proxy fallback for Native Gemini Image
          for (const modelId of candidateNativeModels) {
            try {
              const proxyRes = await runtimeFetch("/api/runtime/execute", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  provider: "google",
                  endpoint: `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent`,
                  payload: {
                    contents: [{ parts: [{ text: `Generate a ${options.aspectRatio === "16:9" ? "16:9" : "9:16"} high-contrast production image: ${options.prompt}` }] }],
                    generationConfig: {
                      responseModalities: ["IMAGE"],
                      imageConfig: { aspectRatio: options.aspectRatio === "16:9" ? "16:9" : "9:16" },
                    },
                  },
                }),
              });

              if (proxyRes.ok) {
                const data = await proxyRes.json();
                const parts = data.candidates?.[0]?.content?.parts || [];
                for (const p of parts) {
                  const b64 = p.inlineData?.data || p.inline_data?.data;
                  if (b64) {
                    const mime = p.inlineData?.mimeType || p.inline_data?.mime_type || "image/png";
                    const dataUri = `data:${mime};base64,${b64}`;
                    if (options.onChunk) options.onChunk(dataUri);
                    return dataUri;
                  }
                }
              } else {
                const errTxt = await proxyRes.text().catch(() => "");
                console.warn(`[Gemini Provider] Proxy native image failed (${modelId} - ${proxyRes.status}):`, errTxt.slice(0, 300));
              }
            } catch (pErr) {
              console.warn(`[Gemini Provider] Proxy native image notice (${modelId}):`, pErr);
            }
          }

          // 3. Imagen fallback
          const imagenEndpoints = [
            "https://generativelanguage.googleapis.com/v1beta/models/imagen-3.0-generate-002:predict",
            "https://generativelanguage.googleapis.com/v1beta/models/imagen-3.0-generate-001:predict",
            "https://generativelanguage.googleapis.com/v1beta/models/imagegeneration@006:predict",
          ];

          const imagenPayload = {
            instances: [{ prompt: options.prompt }],
            parameters: { sampleCount: 1, aspectRatio: options.aspectRatio === "16:9" ? "16:9" : "9:16", outputMimeType: "image/png" },
          };

          if (apiKey) {
            for (const ep of imagenEndpoints) {
              try {
                const imgRes = await runtimeFetch(ep, {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    "x-goog-api-key": apiKey,
                  },
                  body: JSON.stringify(imagenPayload),
                });

                if (imgRes.ok) {
                  const imgData = await imgRes.json();
                  const b64 = imgData.predictions?.[0]?.bytesBase64Encoded;
                  if (b64) {
                    const dataUri = `data:image/png;base64,${b64}`;
                    if (options.onChunk) options.onChunk(dataUri);
                    return dataUri;
                  }
                } else {
                  const errTxt = await imgRes.text().catch(() => "");
                  console.warn(`[Gemini Provider] Imagen predict failed (${ep} - ${imgRes.status}):`, errTxt.slice(0, 300));
                }
              } catch (iErr) {
                console.warn(`[Gemini Provider] Direct Imagen call notice (${ep}):`, iErr);
              }
            }
          }

          throw new Error("Gemini image generation failed across native and Imagen models.");
        }

        const chatModel = (options.model && options.model.startsWith("gemini")) ? options.model : GEMINI_CHAT_FALLBACK_MODEL;

        const userParts: any[] = [];
        if (options.youtubeUrl) {
          userParts.push({
            fileData: {
              fileUri: options.youtubeUrl,
              mimeType: "video/*",
            },
          });
        }
        if (options.frames && options.frames.length > 0) {
          for (const frameUrl of options.frames) {
            const dataUri = await urlToDataUri(frameUrl);
            if (dataUri.startsWith("data:")) {
              const mimeType = dataUri.split(";")[0].replace("data:", "");
              const data = dataUri.split(",")[1];
              userParts.push({ inlineData: { mimeType, data } });
            } else {
              userParts.push({ text: `[Keyframe Reference: ${frameUrl}]` });
            }
          }
        }
        userParts.push({ text: options.prompt });

        const contents = (options.history || []).map((h) => ({
          role: h.role,
          parts: h.parts,
        }));
        contents.push({ role: "user", parts: userParts });

        if (apiKey) {
          try {
            const { GoogleGenAI } = await import("@google/genai").catch(() => ({ GoogleGenAI: null as any }));
            if (GoogleGenAI) {
              const ai = new GoogleGenAI({
                apiKey,
                httpOptions: { headers: { "User-Agent": "aistudio-build" } },
              });

              const response = await ai.models.generateContent({
                model: chatModel,
                contents,
                config: options.systemInstruction ? { systemInstruction: options.systemInstruction } : undefined,
              });

              const text = response.text || "";
              if (options.onChunk) options.onChunk(text);
              return text;
            }
          } catch (err) {
            console.warn("[Gemini Provider] Direct client execution notice, falling back to server proxy:", err);
          }
        }

        // Server Proxy Fallback via /api/runtime/execute (uses Vercel server-side GEMINI_API_KEY / GOOGLE_AI_API_KEY)
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${chatModel}:generateContent`;

        const payload: any = { contents };
        if (options.systemInstruction) {
          payload.systemInstruction = { parts: [{ text: options.systemInstruction }] };
        }

        const proxyRes = await runtimeFetch("/api/runtime/execute", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ provider: "google", endpoint, payload }),
        });

        if (!proxyRes.ok) {
          const errData = await proxyRes.json().catch(() => ({}));
          throw new Error(errData.error || `Gemini proxy failed (${proxyRes.status})`);
        }

        const data = await proxyRes.json();
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
        if (options.onChunk) options.onChunk(text);
        return text;
      },
    });

    // 2. OpenAI Provider Plugin (GPT-5.6 / GPT-5.6-Sol / GPT-Image-1.5 / DALL-E 3)
    this.registerPlugin({
      id: "openai",
      name: "OpenAI (GPT-5.6 / GPT-5.6-Sol / GPT-Image-1.5)",
      capabilities: ["Chat", "Vision", "Video Understanding", "Reasoning", "Tool Calling", "Image Generation", "Text To Speech"],
      isAvailable: (customKeys) => true,
      execute: async (options) => {
        const apiKey = resolveProviderKey("openai", options.customApiKeys);

        // Handle OpenAI Image Generation (GPT-Image-1.5 / GPT-Image-1 / GPT-Image-1-Mini / DALL-E 3)
        if (options.capability === "Image Generation") {
          const validOpenAiModel = (options.model && (options.model.startsWith("gpt-image") || options.model.startsWith("dall-e") || options.model.startsWith("chatgpt-image")))
            ? options.model
            : "gpt-image-1.5";
          const candidateModels = [
            validOpenAiModel,
            "gpt-image-1.5",
            "gpt-image-1",
            "gpt-image-1-mini",
            "dall-e-3",
          ].filter((m, idx, arr) => arr.indexOf(m) === idx);

          const isLandscape = options.aspectRatio === "16:9";
          const buildPayload = (model: string, size = isLandscape ? "1536x1024" : "1024x1536") => {
            const isGptImage = model.startsWith("gpt-image");
            if (isGptImage) {
              return {
                model,
                prompt: options.prompt,
                n: 1,
                size,
              };
            }
            return {
              model: "dall-e-3",
              prompt: options.prompt,
              n: 1,
              size: isLandscape ? "1792x1024" : "1024x1792",
              response_format: "b64_json",
            };
          };

          for (const modelToTry of candidateModels) {
            const sizesToTry = modelToTry.startsWith("gpt-image")
              ? (isLandscape ? ["1536x1024", "1024x1024", "auto"] : ["1024x1536", "1024x1024", "auto"])
              : [isLandscape ? "1792x1024" : "1024x1792"];

            for (const sizeChoice of sizesToTry) {
              const openAiImagePayload = buildPayload(modelToTry, sizeChoice);

              // 1. Direct client call
              if (apiKey) {
                try {
                  const imgRes = await runtimeFetch("https://api.openai.com/v1/images/generations", {
                    method: "POST",
                    headers: {
                      "Content-Type": "application/json",
                      Authorization: `Bearer ${apiKey}`,
                    },
                    body: JSON.stringify(openAiImagePayload),
                  });

                  if (imgRes.ok) {
                    const imgData = await imgRes.json();
                    const b64 = imgData.data?.[0]?.b64_json;
                    if (b64) {
                      const dataUri = `data:image/png;base64,${b64}`;
                      if (options.onChunk) options.onChunk(dataUri);
                      return dataUri;
                    }
                    const url = imgData.data?.[0]?.url;
                    if (url) {
                      if (options.onChunk) options.onChunk(url);
                      return url;
                    }
                  } else {
                    const errText = await imgRes.text().catch(() => "");
                    console.warn(`[OpenAI Provider] Direct image failed (${modelToTry}, ${sizeChoice} - ${imgRes.status}):`, errText.slice(0, 300));
                  }
                } catch (dallErr) {
                  console.warn(`[OpenAI Provider] Direct image call notice (${modelToTry}):`, dallErr);
                }
              }

              // 2. Server proxy fallback via /api/runtime/execute
              try {
                const proxyRes = await runtimeFetch("/api/runtime/execute", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    provider: "openai",
                    endpoint: "https://api.openai.com/v1/images/generations",
                    payload: openAiImagePayload,
                  }),
                });

                if (proxyRes.ok) {
                  const imgData = await proxyRes.json();
                  const b64 = imgData.data?.[0]?.b64_json;
                  if (b64) {
                    const dataUri = `data:image/png;base64,${b64}`;
                    if (options.onChunk) options.onChunk(dataUri);
                    return dataUri;
                  }
                  const url = imgData.data?.[0]?.url;
                  if (url) {
                    if (options.onChunk) options.onChunk(url);
                    return url;
                  }
                } else {
                  const errText = await proxyRes.text().catch(() => "");
                  console.warn(`[OpenAI Provider] Proxy image failed (${modelToTry}, ${sizeChoice} - ${proxyRes.status}):`, errText.slice(0, 300));
                }
              } catch (pErr) {
                console.warn(`[OpenAI Provider] Image proxy notice (${modelToTry}):`, pErr);
              }
            }
          }

          throw new Error("OpenAI image generation failed across all candidate models.");
        }

        const chatModel = (options.model && (options.model.startsWith("gpt") || options.model.startsWith("o1") || options.model.startsWith("o3") || options.model.startsWith("o4") || options.model.startsWith("chatgpt")))
          ? options.model
          : "gpt-5.6";

        const messages: any[] = [];
        if (options.systemInstruction) {
          messages.push({ role: "system", content: options.systemInstruction });
        }
        if (options.history) {
          options.history.forEach((h) => {
            messages.push({ role: h.role === "model" ? "assistant" : "user", content: h.parts[0]?.text || "" });
          });
        }
        
        let userContent: any = options.prompt;
        if (options.frames && options.frames.length > 0) {
          userContent = [
            { type: "text", text: options.prompt },
            ...options.frames.map((url) => ({
              type: "image_url",
              image_url: { url, detail: "low" },
            })),
          ];
        }
        messages.push({ role: "user", content: userContent });

        // Interactive chat: low reasoning effort + bounded reply so the
        // first token and first spoken sentence arrive quickly. Reasoning
        // effort is only sent to models that accept it (gpt-5 / o-series);
        // the user-selected model itself is never overridden.
        const chatPayload = (model: string) =>
          buildOpenAiChatPayload(model, messages, {
            stream: Boolean(options.onChunk),
            chatFastPath: options.chatFastPath,
            maxTokens: options.maxTokens,
          });
        // Once partial text has been shown/spoken, never restart the reply
        // on another route: fail instead of duplicating or replacing it.
        let sawChunk = false;
        const onChunk = options.onChunk
          ? (chunk: string) => { if (chunk) sawChunk = true; options.onChunk!(chunk); }
          : undefined;

        if (apiKey) {
          try {
            const res = await runtimeFetch("https://api.openai.com/v1/chat/completions", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${apiKey}`,
              },
              body: JSON.stringify(chatPayload(chatModel)),
              signal: options.signal,
            });

            if (res.ok) {
              return await readChatCompletion(res, onChunk);
            } else if (chatModel !== "gpt-4o" && !sawChunk) {
              // Failover to gpt-4o if newly aliased model returns 404 on legacy key
              const failoverRes = await runtimeFetch("https://api.openai.com/v1/chat/completions", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${apiKey}`,
                },
                body: JSON.stringify(chatPayload("gpt-4o")),
                signal: options.signal,
              }).catch(() => null);

              if (failoverRes && failoverRes.ok) {
                return await readChatCompletion(failoverRes, onChunk);
              }
            }
          } catch (err) {
            if (sawChunk || options.signal?.aborted) throw err;
            console.warn("[OpenAI Provider] Direct client execution notice, falling back to server proxy:", err);
          }
        }

        // Server Proxy Fallback via /api/runtime/execute (SSE passes through)
        const proxyRes = await runtimeFetch("/api/runtime/execute", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            provider: "openai",
            endpoint: "https://api.openai.com/v1/chat/completions",
            payload: chatPayload(chatModel),
          }),
          signal: options.signal,
        });

        if (!proxyRes.ok && chatModel !== "gpt-4o" && !sawChunk) {
          // Mirror the direct-call failover on the proxy route: when the
          // resolved flagship model is rejected server-side (parameter,
          // alias or quota), retry once with gpt-4o before giving up.
          const failoverRes = await runtimeFetch("/api/runtime/execute", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              provider: "openai",
              endpoint: "https://api.openai.com/v1/chat/completions",
              payload: chatPayload("gpt-4o"),
            }),
            signal: options.signal,
          }).catch(() => null);
          if (failoverRes && failoverRes.ok) {
            return await readChatCompletion(failoverRes, onChunk);
          }
        }

        if (!proxyRes.ok) {
          const errData = await proxyRes.json().catch(() => ({}));
          throw new Error(errData.error || `OpenAI proxy failed (${proxyRes.status})`);
        }

        return await readChatCompletion(proxyRes, onChunk);
      },
    });

    // 3. Anthropic Claude Provider Plugin (Claude Sonnet 5 / Opus 5 / Fable 5)
    this.registerPlugin({
      id: "claude",
      name: "Anthropic Claude (Claude Sonnet 5 / Opus 5)",
      capabilities: ["Chat", "Vision", "Reasoning", "Tool Calling"],
      isAvailable: (customKeys) => true,
      execute: async (options) => {
        const apiKey = resolveProviderKey("claude", options.customApiKeys);
        const validClaudeModel = options.model && options.model.startsWith("claude") ? options.model : "claude-sonnet-5";
        const candidateModels = [
          validClaudeModel,
          "claude-sonnet-5",
          "claude-3-5-sonnet-20241022",
          "claude-3-5-haiku-20241022",
        ].filter((m, idx, arr) => arr.indexOf(m) === idx);

        const messages: any[] = [];
        if (options.history) {
          options.history.forEach((h) => {
            messages.push({ role: h.role === "model" ? "assistant" : "user", content: h.parts[0]?.text || "" });
          });
        }

        let userContent: any = options.prompt;
        if (options.frames && options.frames.length > 0) {
          userContent = [];
          for (const frameUrl of options.frames) {
            const dataUri = await urlToDataUri(frameUrl);
            if (dataUri.startsWith("data:")) {
              const mimeType = dataUri.split(";")[0].replace("data:", "");
              const data = dataUri.split(",")[1];
              userContent.push({
                type: "image",
                source: {
                  type: "base64",
                  media_type: mimeType,
                  data,
                },
              });
            }
          }
          userContent.push({ type: "text", text: options.prompt });
        }
        messages.push({ role: "user", content: userContent });

        if (apiKey) {
          try {
            for (const modelId of candidateModels) {
              try {
                const res = await runtimeFetch("https://api.anthropic.com/v1/messages", {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    "x-api-key": apiKey,
                    "anthropic-version": "2023-06-01",
                    "anthropic-dangerous-direct-browser-access": "true",
                  },
                  body: JSON.stringify({
                    model: modelId,
                    max_tokens: options.maxTokens || 4096,
                    system: options.systemInstruction,
                    messages,
                  }),
                });

                if (res.ok) {
                  const data = await res.json();
                  const text = Array.isArray(data.content)
                    ? data.content
                        .filter((block: any) => block?.type === "text" && typeof block?.text === "string")
                        .map((block: any) => block.text)
                        .join("")
                    : data.content?.[0]?.text || "";
                  const stopReason = data.stop_reason || "";
                  const usageStr = data.usage ? ` in=${data.usage.input_tokens || 0} out=${data.usage.output_tokens || 0}` : "";
                  console.log(`[Claude] stop_reason=${stopReason} output_chars=${text.length}${usageStr}`);

                  if (stopReason === "max_tokens") {
                    throw new Error(`Anthropic Claude output truncated (stop_reason: max_tokens, output_chars: ${text.length}). Model hit token limit.`);
                  }

                  if (options.onChunk) options.onChunk(text);
                  return text;
                }
              } catch (tryErr: any) {
                if (String(tryErr?.message || "").includes("stop_reason: max_tokens")) {
                  throw tryErr;
                }
                console.warn(`[Claude Provider] Attempt with model ${modelId} notice:`, tryErr);
              }
            }
          } catch (err: any) {
            if (String(err?.message || "").includes("stop_reason: max_tokens")) {
              throw err;
            }
            console.warn("[Claude Provider] Direct client execution notice, falling back to server proxy:", err);
          }
        }

        // Server Proxy Fallback via /api/runtime/execute

        for (const modelId of candidateModels) {
          try {
            const proxyRes = await runtimeFetch("/api/runtime/execute", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                provider: "anthropic",
                endpoint: "https://api.anthropic.com/v1/messages",
                payload: {
                  model: modelId,
                  max_tokens: options.maxTokens || 4096,
                  system: options.systemInstruction,
                  messages,
                },
              }),
            });

            if (proxyRes.ok) {
              const data = await proxyRes.json();
              const text = Array.isArray(data.content)
                ? data.content
                    .filter((block: any) => block?.type === "text" && typeof block?.text === "string")
                    .map((block: any) => block.text)
                    .join("")
                : data.content?.[0]?.text || "";
              const stopReason = data.stop_reason || "";
              const usageStr = data.usage ? ` in=${data.usage.input_tokens || 0} out=${data.usage.output_tokens || 0}` : "";
              console.log(`[Claude] stop_reason=${stopReason} output_chars=${text.length}${usageStr}`);

              if (stopReason === "max_tokens") {
                throw new Error(`Anthropic Claude output truncated (stop_reason: max_tokens, output_chars: ${text.length}). Model hit token limit.`);
              }

              if (options.onChunk) options.onChunk(text);
              return text;
            }
          } catch (pErr: any) {
            if (String(pErr?.message || "").includes("stop_reason: max_tokens")) {
              throw pErr;
            }
            console.warn(`[Claude Provider] Proxy attempt with model ${modelId} notice:`, pErr);
          }
        }

        throw new Error("Anthropic Claude execution failed across all candidate models.");
      },
    });

    // 4. xAI Grok Provider Plugin (Grok 4.5 / Grok Imagine / Grok Video / Grok TTS)
    this.registerPlugin({
      id: "grok",
      name: "xAI Grok (Grok 4.5 / Imagine / Video / TTS)",
      capabilities: ["Chat", "Vision", "Reasoning", "Image Generation", "Video Generation", "Text To Speech"],
      isAvailable: (customKeys) => true,
      execute: async (options) => {
        const apiKey = resolveProviderKey("grok", options.customApiKeys);

        // 4A. Grok Image Generation (grok-imagine-image-2.0 9:16)
        if (options.capability === "Image Generation") {
          const imageModel = (options.model && (options.model.startsWith("grok") || options.model.includes("imagine")))
            ? options.model
            : "grok-imagine-image-2.0";
          const grokImagePayload: any = {
            model: imageModel,
            prompt: options.prompt,
            n: 1,
            response_format: "b64_json",
            aspect_ratio: options.aspectRatio === "16:9" ? "16:9" : "9:16",
          };
          if (options.referenceImageUrl || options.referenceImageUrls?.length) {
            grokImagePayload.image_url = options.referenceImageUrl || options.referenceImageUrls?.[0];
          }

          // 1. Direct call
          if (apiKey) {
            try {
              const imgRes = await runtimeFetch("https://api.x.ai/v1/images/generations", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${apiKey}`,
                },
                body: JSON.stringify(grokImagePayload),
              });

              if (imgRes.ok) {
                const imgData = await imgRes.json();
                const b64 = imgData.data?.[0]?.b64_json;
                if (b64) {
                  const dataUri = `data:image/png;base64,${b64}`;
                  if (options.onChunk) options.onChunk(dataUri);
                  return dataUri;
                }
                const url = imgData.data?.[0]?.url;
                if (url) {
                  if (options.onChunk) options.onChunk(url);
                  return url;
                }
              } else {
                const errText = await imgRes.text().catch(() => "");
                console.warn(`[Grok Provider] Direct image call failed (${imageModel} - ${imgRes.status}):`, errText.slice(0, 300));
              }
            } catch (gImgErr) {
              console.warn("[Grok Provider] Direct image generation notice:", gImgErr);
            }
          }

          // 2. Server proxy fallback
          try {
            const proxyRes = await runtimeFetch("/api/runtime/execute", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                provider: "grok",
                endpoint: "https://api.x.ai/v1/images/generations",
                payload: grokImagePayload,
              }),
            });

            if (proxyRes.ok) {
              const imgData = await proxyRes.json();
              const b64 = imgData.data?.[0]?.b64_json;
              if (b64) {
                const dataUri = `data:image/png;base64,${b64}`;
                if (options.onChunk) options.onChunk(dataUri);
                return dataUri;
              }
              const url = imgData.data?.[0]?.url;
              if (url) {
                if (options.onChunk) options.onChunk(url);
                return url;
              }
            } else {
              const errText = await proxyRes.text().catch(() => "");
              console.warn(`[Grok Provider] Proxy image call failed (${imageModel} - ${proxyRes.status}):`, errText.slice(0, 300));
            }
          } catch (pErr) {
            console.warn("[Grok Provider] Image generation proxy notice:", pErr);
          }

          // 3. Fallback to OpenAI / Gemini image generation
          const openAiPlugin = AIProviderOrchestrator.plugins.get("openai");
          if (openAiPlugin) {
            return openAiPlugin.execute({ ...options, capability: "Image Generation" });
          }
          throw new Error("Grok image generation failed and no fallback available.");
        }

        // 4B. Video Generation is not a spend path. Canonical I2V transport lives in videoI2vAdapter.
        if (options.capability === "Video Generation") {
          throw new Error(
            "Paid video generation refused outside GenerationExecutionEngine. Direct provider submit is closed."
          );
        }

        // 4C. Grok Voice / TTS (/v1/tts)
        if (options.capability === "Text To Speech") {
          const ttsPayload = {
            text: options.prompt,
            voice_id: "eve",
            language: "en",
          };

          if (apiKey) {
            try {
              const ttsRes = await runtimeFetch("https://api.x.ai/v1/tts", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${apiKey}`,
                },
                body: JSON.stringify(ttsPayload),
              });

              if (ttsRes.ok) {
                const blob = await ttsRes.blob();
                return await new Promise((resolve) => {
                  const reader = new FileReader();
                  reader.onloadend = () => resolve(reader.result as string);
                  reader.onerror = () => resolve("");
                  reader.readAsDataURL(blob);
                });
              }
            } catch (tErr) {
              console.warn("[Grok Provider] Direct TTS notice:", tErr);
            }
          }

          // Server proxy fallback for TTS
          try {
            const proxyRes = await runtimeFetch("/api/runtime/execute", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                provider: "grok",
                endpoint: "https://api.x.ai/v1/tts",
                payload: ttsPayload,
              }),
            });

            if (proxyRes.ok) {
              const data = await proxyRes.json();
              if (data.dataUrl) return data.dataUrl;
            }
          } catch (pErr) {
            console.warn("[Grok Provider] TTS proxy notice:", pErr);
          }

          // Fallback to ElevenLabs TTS
          const elevenPlugin = AIProviderOrchestrator.plugins.get("elevenlabs");
          if (elevenPlugin) {
            return elevenPlugin.execute(options);
          }
          throw new Error("Grok TTS failed and no fallback available.");
        }

        // 4D. Grok Chat / Reasoning (/v1/responses preferred, /v1/chat/completions fallback)
        const validGrokChat = options.model && options.model.toLowerCase().startsWith("grok");
        const chatModel = validGrokChat ? options.model! : "grok-4.5";

        let userContent: any = options.prompt;
        if (options.frames && options.frames.length > 0) {
          userContent = [
            { type: "text", text: options.prompt },
            ...options.frames.map((url) => ({
              type: "image_url",
              image_url: { url },
            })),
          ];
        }

        const messages: any[] = [];
        if (options.systemInstruction) {
          messages.push({ role: "system", content: options.systemInstruction });
        }
        if (options.history) {
          options.history.forEach((h) => {
            messages.push({ role: h.role === "model" ? "assistant" : "user", content: h.parts[0]?.text || "" });
          });
        }
        messages.push({ role: "user", content: userContent });

        const responseInput: any[] = [];
        if (options.systemInstruction) {
          responseInput.push({ role: "system", content: options.systemInstruction });
        }
        if (options.history) {
          options.history.forEach((h) => {
            responseInput.push({ role: h.role === "model" ? "assistant" : "user", content: h.parts[0]?.text || "" });
          });
        }
        responseInput.push({ role: "user", content: userContent });

        if (apiKey) {
          // 1. Try official /v1/responses endpoint
          try {
            const respRes = await runtimeFetch("https://api.x.ai/v1/responses", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${apiKey}`,
              },
              body: JSON.stringify({
                model: chatModel,
                input: responseInput,
              }),
            });

            if (respRes.ok) {
              const rData = await respRes.json();
              const text = rData.output_text || rData.choices?.[0]?.message?.content || rData.response || "";
              if (text) {
                if (options.onChunk) options.onChunk(text);
                return text;
              }
            }
          } catch (respErr) {
            console.warn("[Grok Provider] /v1/responses notice, trying /v1/chat/completions:", respErr);
          }

          // 2. Fallback to /v1/chat/completions
          try {
            const res = await runtimeFetch("https://api.x.ai/v1/chat/completions", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${apiKey}`,
              },
              body: JSON.stringify({
                model: chatModel,
                messages,
                temperature: 0.7,
              }),
            });

            if (res.ok) {
              const data = await res.json();
              const text = data.choices?.[0]?.message?.content || "";
              if (options.onChunk) options.onChunk(text);
              return text;
            }
          } catch (err) {
            console.warn("[Grok Provider] Direct client execution notice, falling back to server proxy:", err);
          }
        }

        // Server Proxy Fallback via /api/runtime/execute

        const proxyRes = await runtimeFetch("/api/runtime/execute", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            provider: "grok",
            endpoint: "https://api.x.ai/v1/chat/completions",
            payload: { model: chatModel, messages, temperature: 0.7 },
          }),
        });

        if (!proxyRes.ok) {
          const errData = await proxyRes.json().catch(() => ({}));
          throw new Error(errData.error || `xAI Grok proxy failed (${proxyRes.status})`);
        }

        const data = await proxyRes.json();
        const text = data.choices?.[0]?.message?.content || "";
        if (options.onChunk) options.onChunk(text);
        return text;
      },
    });

    // 5. ElevenLabs Provider Plugin
    this.registerPlugin({
      id: "elevenlabs",
      name: "ElevenLabs (Speech / TTS)",
      capabilities: ["Speech", "Text To Speech"],
      isAvailable: (customKeys) => Boolean(resolveProviderKey("elevenlabs", customKeys)),
      execute: async (options) => {
        const { generateElevenLabsVoice } = await import("./providers/elevenLabsTTS");
        const audioUri = await generateElevenLabsVoice(options.prompt, undefined, options.model);
        if (!audioUri) {
          throw new Error("ElevenLabs voice synthesis returned null or provider key missing.");
        }
        return audioUri;
      },
    });

    // 6. Kling AI — JWT image2video via production adapter (first frame + image_tail)
    this.registerPlugin({
      id: "kling",
      name: "Kling AI (Image2Video)",
      capabilities: ["Video Generation", "Image Generation"],
      isAvailable: (customKeys) => Boolean(resolveProviderKey("kling", customKeys)),
      execute: async (options) => {
        if (options.capability !== "Video Generation") {
          throw new Error("Kling plugin currently supports Video Generation only.");
        }
        throw new Error(
          "Paid video generation refused outside GenerationExecutionEngine. Direct provider submit is closed."
        );
      },
    });

    // 7. Seedance / Ark — first_frame + last_frame continuation via production adapter
    this.registerPlugin({
      id: "seedance",
      name: "Seedance (Ark I2V)",
      capabilities: ["Video Generation"],
      isAvailable: (customKeys) => Boolean(resolveProviderKey("seedance", customKeys)),
      execute: async (options) => {
        if (options.capability !== "Video Generation") {
          throw new Error("Seedance plugin currently supports Video Generation only.");
        }
        throw new Error(
          "Paid video generation refused outside GenerationExecutionEngine. Direct provider submit is closed."
        );
      },
    });

    // 8. Higgsfield Provider Plugin (Soul Stills & Seedance I2V)
    this.registerPlugin({
      id: "higgsfield",
      name: "Higgsfield AI (Soul & Seedance)",
      capabilities: ["Image Generation", "Video Generation"],
      isAvailable: (customKeys) =>
        Boolean(resolveProviderKey("higgsfield", customKeys)) || isServerProviderAvailable("higgsfield"),
      execute: async (options) => {
        // 8A. Higgsfield Image Generation (Soul 2 / Cinema) via server proxy
        if (options.capability === "Image Generation") {
          const endpoint = options.model?.toLowerCase().includes("cinema")
            ? "/higgsfield-ai/soul/cinema"
            : "/higgsfield-ai/soul/v2/standard";

          const proxyRes = await runtimeFetch("/api/runtime/execute", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              provider: "higgsfield",
              endpoint,
              payload: {
                prompt: options.prompt,
                model: options.model,
                aspect_ratio: options.aspectRatio,
                resolution: (options as any).resolution || "1080p",
                batch_size: 1,
                enhance_prompt: true,
                seed: (options as any).seed,
              },
            }),
          });

          if (!proxyRes.ok) {
            const errData = await proxyRes.json().catch(() => ({}));
            throw new Error(errData.error || `Higgsfield image generation failed (${proxyRes.status})`);
          }

          const data = await proxyRes.json();
          const imageUrl = data.url || data.images?.[0]?.url || data.data?.[0]?.url;
          if (!imageUrl) {
            throw new Error("Higgsfield image generation returned no image URL.");
          }
          if (options.onChunk) options.onChunk(imageUrl);
          return imageUrl;
        }

        // 8B. Higgsfield video is not a spend path beside the canonical engine.
        if (options.capability === "Video Generation") {
          throw new Error(
            "Paid video generation refused outside GenerationExecutionEngine. Direct provider submit is closed."
          );
        }

        throw new Error(`Higgsfield plugin does not support capability "${options.capability}".`);
      },
    });
  }

  static registerPlugin(plugin: AIProviderPlugin): void {
    this.plugins.set(plugin.id, plugin);
    if (!this.providerHealth.has(plugin.id)) {
      this.providerHealth.set(plugin.id, { healthy: true, latencyMs: 120, errorCount: 0 });
    }
  }

  static listPlugins(): AIProviderPlugin[] {
    this.initialize();
    return Array.from(this.plugins.values());
  }

  static getPlugin(id: AIProviderId): AIProviderPlugin | undefined {
    this.initialize();
    return this.plugins.get(id);
  }

  /**
   * Main Execution Entry Point with Dynamic Retry, Streaming Thinking & Automatic Failover
   */
  static async execute(options: AIExecutionOptions): Promise<string> {
    if (options.preferredProvider === "spark_gpu") {
      throw new Error("Spark GPU is available only through the owner-authorized durable production video path; no fallback is allowed.");
    }

    this.initialize();

    const capability = options.capability || "Chat";
    if (capability === "Video Generation") {
      throw new Error(
        "Paid video generation refused outside GenerationExecutionEngine. Direct provider submit is closed."
      );
    }
    const customKeys = options.customApiKeys;

    // Build ordered list of candidate provider plugins
    const candidates: AIProviderPlugin[] = [];

    // Priority 1: User preferred provider if available
    if (options.preferredProvider && options.preferredProvider !== "auto") {
      const pref = this.plugins.get(options.preferredProvider);
      if (
        pref &&
        (pref.isAvailable(customKeys) || options.preferredProvider === "higgsfield") &&
        pref.capabilities.includes(capability)
      ) {
        candidates.push(pref);
      }
    }

    // Priority 2: All remaining healthy providers supporting this capability
    const allPlugins = Array.from(this.plugins.values());
    const availableOthers: AIProviderPlugin[] = [];

    for (const plugin of allPlugins) {
      if (!candidates.some((c) => c.id === plugin.id)) {
        if (plugin.isAvailable(customKeys) && plugin.capabilities.includes(capability)) {
          const health = this.providerHealth.get(plugin.id);
          if (!health || health.healthy) {
            availableOthers.push(plugin);
          }
        }
      }
    }

    // Default Priority Table per Modality & Physics:
    // Video Generation: Gemini (Veo default) -> Grok -> Kling -> Runway -> Luma -> Higgsfield (Never OpenAI/Claude)
    // Image Generation: OpenAI (default) -> Gemini (Imagen) -> Grok (Imagine) -> Kling
    // Text To Speech: ElevenLabs (default) -> Grok (Eve) -> OpenAI -> Gemini
    // Video Understanding: Grok (default) -> Gemini -> OpenAI -> Claude
    // Chat / Reasoning / Production: OpenAI -> Gemini -> Claude -> Grok
    let categoryPriority: AIProviderId[];
    if (capability === "Image Generation") {
      categoryPriority = ["openai", "gemini", "grok", "kling", "higgsfield"];
    } else if (capability === "Text To Speech") {
      categoryPriority = ["elevenlabs", "grok", "openai", "gemini"];
    } else if (capability === "Video Understanding") {
      categoryPriority = ["grok", "gemini", "openai", "claude"];
    } else {
      categoryPriority = ["openai", "gemini", "claude", "grok"];
    }

    const hasExplicitKey = (p: AIProviderPlugin) =>
      Boolean(resolveProviderKey(p.id, customKeys)) || isServerProviderAvailable(p.id);

    availableOthers.sort((a, b) => {
      const keyA = hasExplicitKey(a) ? 0 : 1;
      const keyB = hasExplicitKey(b) ? 0 : 1;
      if (keyA !== keyB) return keyA - keyB;
      const posA = categoryPriority.indexOf(a.id);
      const posB = categoryPriority.indexOf(b.id);
      return (posA !== -1 ? posA : 99) - (posB !== -1 ? posB : 99);
    });

    candidates.push(...availableOthers);

    // Fallback: If no key is set anywhere, check if simulation or fallback is allowed
    if (candidates.length === 0) {
      // Include any provider that claims capability as last resort
      for (const plugin of allPlugins) {
        if (!candidates.some((c) => c.id === plugin.id) && plugin.capabilities.includes(capability)) {
          candidates.push(plugin);
        }
      }
    }

    if (candidates.length === 0) {
      throw new Error(`No AI providers registered for capability: ${capability}`);
    }

    // Emit initial thinking state with executive stages
    if (options.onThinking) {
      options.onThinking({
        step: "Reviewing workspace...",
        timestamp: new Date().toISOString(),
        provider: candidates[0]?.name,
      });
    }

    // Execute with automatic retry & seamless failover across candidate providers.
    // Interactive chat (chatFastPath) tries each chat provider once (no
    // retries) so a slow/dead provider cannot multiply latency, but a fast
    // error on the first providers still reaches Claude/Grok; every other capability —
    // including production text on the Chat capability — keeps full budgets.
    let lastError: Error | null = null;
    const leanChat = options.chatFastPath === true && capability === "Chat";
    const maxCandidates = leanChat
      ? chatCandidateLimit(candidates.length)
      : capability === "Image Generation" ? 3 : Math.min(candidates.length, 4);
    const candidatesToTry = candidates.slice(0, maxCandidates);
    const maxAttempts = leanChat ? 1 : 2;
    // Partial streamed text must never be restarted on another provider.
    let sawChunk = false;
    const executeOptions: AIExecutionOptions = options.onChunk
      ? { ...options, onChunk: (chunk) => { if (chunk) sawChunk = true; options.onChunk!(chunk); } }
      : options;

    if (options.referenceImageUrl || options.referenceImageUrls?.length) {
      const refCount = options.referenceImageUrls?.length || (options.referenceImageUrl ? 1 : 0);
      console.log(`[AIProviderOrchestrator] Visual Lock Active: Executing capability "${capability}" with ${refCount} reference image(s) [Primary: ${options.referenceImageUrl ? options.referenceImageUrl.slice(0, 50) + "..." : "none"}]`);
    }

    for (let i = 0; i < candidatesToTry.length; i++) {
      const provider = candidatesToTry[i];
      const startTime = Date.now();

      if (options.onThinking && i > 0) {
        options.onThinking({
          step: "Researching...",
          timestamp: new Date().toISOString(),
          provider: provider.name,
        });
      }

      // Try execution with 1 retry on transient error (chat fast path: none)
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (options.signal?.aborted) throw lastError || new Error("Chat request timed out.");
        try {
          if (options.onThinking && attempt === 1) {
            options.onThinking({
              step: "Thinking...",
              timestamp: new Date().toISOString(),
              provider: provider.name,
            });
          }

          const result = await provider.execute(executeOptions);
          const latencyMs = Date.now() - startTime;

          // Record healthy stats and last used provider for provider-native TTS
          this.lastUsedProviderId = provider.id;
          this.providerHealth.set(provider.id, { healthy: true, latencyMs, errorCount: 0 });

          if (options.onThinking) {
            options.onThinking({
              step: "Finalizing...",
              timestamp: new Date().toISOString(),
              provider: provider.name,
            });
          }

          return result;
        } catch (err: any) {
          lastError = err;
          console.warn(`[AIProviderOrchestrator] Attempt ${attempt} failed on ${provider.name}:`, err.message);
          // Aborted (chat timeout) or partial text already shown: stop here
          // rather than restarting the reply on a retry/next provider.
          if (options.signal?.aborted || sawChunk) throw err;

          if (attempt < maxAttempts) {
            // Wait 200ms before single retry
            await new Promise((r) => setTimeout(r, 200));
          }
        }
      }

      // Mark degraded if both attempts fail
      this.providerHealth.set(provider.id, { healthy: false, latencyMs: 9999, errorCount: 2 });

      if (options.onThinking && i < candidates.length - 1) {
        options.onThinking({
          step: "Planning...",
          timestamp: new Date().toISOString(),
          provider: candidates[i + 1].name,
        });
      }
    }

    // If all live network provider calls fail, throw error so caller handles cleanly
    throw lastError || new Error("All AI execution providers failed.");
  }
}

// Auto-initialize orchestrator on import
AIProviderOrchestrator.initialize();
