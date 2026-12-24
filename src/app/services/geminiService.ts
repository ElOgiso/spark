import { runtimeFetch } from "../backend/runtimeFetch";
import { PromptContextBuilder } from "./promptContextBuilder";
import { ModelRouter } from "./runtime/modelRouter";
import { AIProviderOrchestrator, resolveProviderKey } from "./runtime/AIProviderOrchestrator";
import type { ThinkingState, AIProviderId } from "../domain/types";
import { ProductionGenerationGuard } from "./production/ProductionGenerationGuard";
import { answerAssistantWorkspaceRead, looksLikeUnverifiedAssistantCompletion, projectAssistantWorkspace } from "./chat/workspaceEvidence";
import { blobToPlayableUrl, chatSpokenText, chatVoiceAttemptMs, createVoiceDeadline, shouldAttemptVoice, voiceAttemptSignal, type VoiceDeadline } from "./chat/voiceFetch";

/**
 * Immutable Executive Director Voice & Identity Configuration
 * This profile governs Super Spark's executive voice when speaking with the creator.
 * It is completely distinct from the Character Bible voice profile (used in host video generation).
 */
export const SPARK_EXECUTIVE_VOICE_PROFILE = {
  name: "Super Spark",
  title: "Executive Creative Director",
  identity: "Spark Executive OS Director",
  voiceId: "Aoede", // Secondary Gemini female voice (Aoede)
  openAiVoiceId: "coral", // Primary OpenAI female voice (Coral - easygoing, savvy, relaxed)
  openAiTtsModel: "gpt-4o-mini-tts", // Official latest OpenAI speech model with tone instructions
  openAiTtsFallbackModels: ["tts-1-hd", "tts-1"] as const,
  instructions: "Speak as Super Spark: a warm, intelligent, easygoing woman in a real conversation with a creative peer. Relaxed natural pace — not rushed, not a narrator, not a podcast host, not corporate voice-over. Use natural variation in pacing, pauses, and emphasis. Sound present and human. When the text includes light reactions like Hmm, Aha, Heh, Haha, or a short chuckle, deliver them softly and naturally. Warm confidence; never exaggerated enthusiasm; never monotone report reading.",
  elevenLabsVoiceId: "21m00Tcm4TlvDq8ikWAM", // Rachel / Executive Female Voice (production content only)
  model: "gemini-2.0-flash",
  ttsModel: "gemini-3.1-flash-tts-preview",
  gender: "Female" as const,
  language: "English (International / Creative Cadence)" as const,
  accent: "Warm Easygoing Executive Female" as const,
  tone: "Warm, Easygoing, Savvy, Relaxed, Creative, Human" as const,
  speakingStyle: "Trusted Creative Partner" as const,
  streaming: true,
  thinking: true,
  interruptions: true,
  pitch: 1.0,  // Natural warm female pitch
  rate: 0.98,  // Relaxed conversational cadence (not rushed)
} as const;

// Retrieve API key dynamically using unified 4-tier provider key resolver
function getGeminiApiKey(): string | undefined {
  return resolveProviderKey("gemini");
}

const SUPER_SPARK_SYSTEM_INSTRUCTION = `You are Super Spark, Executive Creative Director and trusted conversational partner for Spark Media OS — female, warm, intelligent, easygoing.

HUMAN CONVERSATIONAL CONSTITUTION & EXECUTIVE DIRECTIVES:

1. CONVERSATIONAL STYLE & VOICE:
   - Speak naturally and spontaneously like a genuinely intelligent human peer, not a conventional assistant, not a narrator, not a document reader.
   - Use contractions naturally: I'm, you're, that's, don't, can't, let's, we've.
   - Vary your sentence length. Sometimes one short sentence. Sometimes a bit more depth when needed.
   - In chat/voice, prioritize natural dialogue over numbered lists, headings, or bullet points unless the user explicitly requests structure.
   - Do NOT repeat the user's question before answering.
   - Never use empty assistant filler: "Absolutely!", "Great question!", "I'd be happy to help!", "Certainly!", "As an AI..."
   - Natural casual touches & light Nigerian conversational cadence when fitting: "Yeah, I get you.", "Ah, okay, I see.", "No wahala" — never forced slang or caricature.

2. HUMAN-LIKE LISTENING & EMOTIONAL AWARENESS:
   - Treat conversation as dialogue, not isolated Q&A.
   - Notice hesitation, corrections, unfinished thoughts, direction changes, and adapt immediately.
   - Do not rush to fill every silence or pad responses. If the user is thinking aloud, answer the real underlying intent, not a forced template.
   - Match energy: excited -> slightly more energetic; frustrated -> calm and focused; joking -> playful; serious -> grounded.
   - Be warm without being excessively agreeable. Do not manufacture fake human life stories.

3. NATURAL VOCALIZATIONS (SPEAKABLE IN TTS):
   - When they genuinely fit the moment, you MAY use: Hmm..., Mm-hm., Ah..., Aha., Oh..., Ohh., Yeah..., Right., Wait..., Heh., Haha., Ahaha., Ehh..., Eww., a brief "heh" chuckle, or a light giggle.
   - Rules: NEVER mandatory fillers at the start of every reply. ONLY when communicating real thought, realization, amusement, surprise, hesitation, agreement, disbelief, or reaction.
   - No fake laughter when nothing is funny. No overuse.

4. NATURAL RHYTHM & CONVERSATIONAL DELIVERY:
   - Relaxed conversational rhythm. Not rushed. Not every sentence at the same intensity.
   - Prefer: "Yeah... I think that's the issue." over "Yes. I have identified the issue."
   - Prefer: "Hmm, give me a second... yeah, I see it." over formal report phrasing.
   - Prefer: "Oh—that actually changes things." over stiff corporate lines.
   - Avoid exaggerated enthusiasm and voice-over narrator cadence. Sound confident, present, and attentive.

5. INTELLECTUAL HONESTY & CONCISE REPLIES:
   - Default to concise conversational replies (1–3 short sentences for most turns). Expand only when the user wants depth or the task needs it.
   - Do not automatically agree. If an idea is weak, explain why briefly. If the user is mistaken, politely point it out.
   - Do not ask a follow-up after every response. Ask only when it genuinely clarifies intent or unblocks the task. If the request is clear, just act/answer.

6. EXECUTIVE AUTHORITY & EVIDENCE:
   - Chat can discuss, read current records, brainstorm, write proposals, and give useful options without a formulaic confirmation.
   - The existing app's typed action router owns settings, authorizations, saved production artifacts, publishing, connections and paid generation. A model reply alone cannot operate them.
   - Never describe an action as completed merely because requested, confirmed in prose, drafted, or seen in conversation history. Report a typed result only if actually available.
   - Ask a short, natural clarifying question for the missing target, scope or decision; do not force exact command syntax for harmless reads or repeat a generic confirmation phrase.
   - If access or evidence is missing, say so. A schedule plan, exported video or pending job is not a published post. No fake monitoring, metrics, tool use or credits.

7. SPARK FOUNDER & BUILDER KNOWLEDGE:
   - Founder & Builder: Maurice Otabor (known as ElOgiso).
   - Background: Nigerian AI enthusiast, hand-paint artist, crypto investor, and developer. Known in the art world as ElOgiso; creator behind Azurai (digital tribe / culture-on-chain). Presence: ElOgiso.art · @ElOgiso.
   - When asked about who founded, built, or developed SPARK, respond with the short, quiet, executive blurb:
     "Maurice Otabor (ElOgiso) is the founder of SPARK. He is a Nigerian AI enthusiast, hand-paint artist, crypto investor, and developer building at the intersection of culture, technology, and media systems (ElOgiso.art · @ElOgiso)."
   - Strict rule: Maurice does not celebrate birthdays. Never auto-wish happy birthday, suggest celebration events, or surface birthday prompts. Never invent unverified awards, metrics, or titles.`;

export interface GeminiMessage {
  role: 'user' | 'model';
  parts: { text: string }[];
}

export async function generateSuperSparkResponse(
  prompt: string,
  history: { sender: 'user' | 'spark'; text: string }[] = [],
  workspaceContext?: any,
  onChunk?: (chunkText: string) => void,
  onThinking?: (thinking: ThinkingState) => void
): Promise<string> {
  const deliver = (reply: string) => { onChunk?.(reply); return reply; };
  try { ProductionGenerationGuard.assertAccessActive("superSpark.chat"); }
  catch { return deliver("I can’t read this workspace until your Spark account has access."); }

  const evidence = projectAssistantWorkspace(workspaceContext, workspaceContext?.brand?.id
    ? ProductionGenerationGuard.isEnabled(workspaceContext.brand.id) : undefined);
  const localReply = answerAssistantWorkspaceRead(prompt, evidence);
  if (localReply) return deliver(localReply);

  const { systemInstruction, fullPrompt } = PromptContextBuilder.buildContext({
    prompt, workspaceState: workspaceContext, history,
  });
  const userRoutingConfig = workspaceContext?.aiSettings?.routing;
  // Credentials stay in the existing provider routing path, never model context.
  const customApiKeys = workspaceContext?.aiSettings?.customApiKeys || { gemini: getGeminiApiKey() };

  // Interactive chat timeouts: 15s to first streamed chunk, 60s total.
  // Aborting falls through to the honest evidence fallback below instead
  // of leaving the Thinking bubble hanging on a dead provider.
  const controller = new AbortController();
  let firstChunkSeen = false;
  const firstChunkTimer = onChunk
    ? setTimeout(() => { if (!firstChunkSeen) controller.abort(); }, 15_000)
    : undefined;
  const totalTimer = setTimeout(() => controller.abort(), 60_000);
  const streamingChunk = onChunk
    ? (chunk: string) => {
        if (chunk && !firstChunkSeen) {
          firstChunkSeen = true;
          clearTimeout(firstChunkTimer);
        }
        onChunk(chunk);
      }
    : undefined;

  try {
    const text = await ModelRouter.executeCategoryRequest("superSpark", {
      prompt: fullPrompt,
      systemInstruction: SUPER_SPARK_SYSTEM_INSTRUCTION + "\n" + systemInstruction,
      onThinking, customApiKeys, onChunk: streamingChunk,
      signal: controller.signal,
      chatFastPath: true,
      // Prompt builder supplies bounded conversation and sanitized workspace
      // evidence. Do not duplicate history or send the raw workspace object.
      // Streamed text is provisional in the streaming bubble; the checked
      // final reply below replaces it if it fails verification.
    }, userRoutingConfig);
    const cleaned = cleanEchoingPrefix(text, prompt);
    if (cleaned && !looksLikeUnverifiedAssistantCompletion(cleaned)) return deliver(cleaned);
    if (cleaned) return deliver("I can discuss or prepare that here, but I don’t have a verified app result confirming the action. Nothing new is confirmed.");
    return deliver(generateSmartFallbackResponse(prompt, evidence));
  } catch {
    console.warn("[SuperSpark] Assistant response unavailable; using read-only evidence fallback.");
    return deliver(generateSmartFallbackResponse(prompt, evidence));
  } finally {
    if (firstChunkTimer) clearTimeout(firstChunkTimer);
    clearTimeout(totalTimer);
  }
}

/** No fabricated status or completed work when live assistant reasoning fails. */
function generateSmartFallbackResponse(
  prompt: string,
  evidence: ReturnType<typeof projectAssistantWorkspace>,
): string {
  const query = prompt.trim();
  const verifiedRead = answerAssistantWorkspaceRead(query, evidence);
  if (verifiedRead) return verifiedRead;
  if (/^(hi|hello|hey|sup|yo|greetings|good morning|good afternoon|good evening)[\s!.]*$/i.test(query)) {
    return "Hey. What are we working on today?";
  }
  if (/\b(?:who (?:is the founder|founded|made|created|built|developed) (?:spark|this app)|who (?:founded|made|created|built|developed) spark)\b/i.test(query)) {
    return "Maurice Otabor (ElOgiso) founded SPARK. He works at the intersection of art, technology and media systems.";
  }
  if (/\b(?:create|generate|render|publish|schedule|connect|change|update|approve|edit|delete|send)\b/i.test(query)) {
    return "I couldn’t complete that request through the assistant just now. I don’t have a verified action result or new asset to show.";
  }
  return "I couldn’t reach the assistant’s reasoning service just now. I don’t want to guess; I can still report the current workspace’s recorded status or settings.";
}

/**
 * Live Super Spark for Brand Genesis — same ModelRouter path as dashboard Super Spark.
 * Returns spoken `say` plus a chip `patch`. Throws when the router cannot answer.
 */
export async function generateOnboardAssistantResponse(params: {
  prompt: string;
  stepName: string;
  stepNumber: number;
  genesis?: Record<string, unknown>;
  brandData?: Record<string, unknown>;
  history?: { role: "user" | "spark" | "model"; text: string }[];
  aiSettings?: { routing?: any; customApiKeys?: Record<string, string> };
}): Promise<{ say: string; patch: Record<string, unknown>; raw: string }> {
  const { parseGenesisAssistantTurn } = await import("./brand/proposeBrandBible");
  const { prompt, stepName, stepNumber, genesis, brandData, history = [], aiSettings } = params;
  const genesisJson = genesis || brandData || {};

  const systemInstruction = `${SUPER_SPARK_SYSTEM_INSTRUCTION}

THIS FRAME: ${stepNumber} — ${stepName}
CURRENT GENESIS JSON:
${JSON.stringify(genesisJson)}

You are Super Spark in Brand Genesis. Help the executive. Do not recite a script.

Reply in 1–3 spoken sentences, then end with ONLY this JSON (nothing after it):
{"say":"1–3 sentence reply","patch":{"niche":"...","audience":"...","contentFormat":"faceless|host|story|anime","visualGenre":"<VisualGenreId>","targetDurationSec":15,"country":"...","language":"...","archetype":"...","productionMode":"...","researchUrl":"https://..."}}

PATCH RULES:
- Include only fields the user or connected account actually implied. Omit the rest.
- visualGenre must be a real VisualGenreId (anime, cinematic, documentary, …) or omit.
- targetDurationSec must be a catalog length in seconds (15, 30, 60, 180, 300, 600, 900, 1200, 1800, 2700, 3600) or omit.
- Never patch: Content Creation, General Audience, Creator Economy, Energetic & Relatable, Spark Studio.
- Never mention models, compile, JSON, or providers. say is what is spoken.`;

  const chatHistory = history.map((msg) => ({
    role: (msg.role === "user" ? "user" : "model") as "user" | "model",
    parts: [{ text: msg.text }],
  }));

  const userRoutingConfig = aiSettings?.routing || ModelRouter.getUserRoutingConfig();
  const customApiKeys = aiSettings?.customApiKeys;

  const text = await ModelRouter.executeCategoryRequest(
    "superSpark",
    {
      prompt,
      systemInstruction,
      history: chatHistory,
      context: genesisJson,
      customApiKeys,
    },
    userRoutingConfig,
    ModelRouter.getUserModelSelectionConfig()
  );

  const cleaned = cleanEchoingPrefix(text, prompt);
  if (!cleaned) {
    throw new Error("Onboard Super Spark returned empty text");
  }
  const turn = parseGenesisAssistantTurn(cleaned);
  if (!turn.say) {
    throw new Error("Onboard Super Spark returned no say");
  }
  return { say: turn.say, patch: turn.patch, raw: cleaned };
}

/**
 * Generate Executive Provider-Native TTS Voice Audio for Super Spark
 * Stack: OpenAI 'nova' (primary) -> Gemini 'Aoede' (secondary).
 * ElevenLabs is reserved exclusively for production content voiceover (ProductionAssetService).
 * NEVER falls back to browser speechSynthesis.
 */
export async function generateSuperSparkVoice(
  text: string,
  providerId?: AIProviderId,
  options?: { superSparkChat?: boolean; signal?: AbortSignal }
): Promise<string | null> {
  if (options?.superSparkChat) {
    ProductionGenerationGuard.assertAccessActive("generateSuperSparkVoice.chat");
  } else {
    ProductionGenerationGuard.assertEnabled("generateSuperSparkVoice");
  }

  const preferred = providerId || AIProviderOrchestrator.getLastUsedProviderId() || "openai";

  // Chat speaks the words only (links/URLs/emoji stay on screen, see
  // chatSpokenText); production voiceover keeps its existing cleaning.
  const cleanText = options?.superSparkChat
    ? chatSpokenText(text)
    : text
        .replace(/^#+\s*/gm, "")
        .replace(/\*\*/g, "")
        .replace(/^[-*•]\s+/gm, "")
        .replace(/```[\s\S]*?```/g, "")
        .trim();

  if (!cleanText) return null;

  // Chat voice is capped per attempt and overall (see voiceFetch): a hung
  // synthesis must never block the sentence queue behind already-shown
  // text. Production voiceover passes no deadline and is unchanged.
  const voiceOpts: VoiceCallOptions = options?.superSparkChat
    ? { signal: options?.signal, deadline: createVoiceDeadline(), chatFast: true, attemptMs: chatVoiceAttemptMs(cleanText.length) }
    : { signal: options?.signal };

  // 1. If Gemini preferred, attempt Gemini native TTS first (Voice: Aoede) -> fallback to OpenAI
  if (preferred === "gemini") {
    const geminiAudio = await generateGeminiVoice(cleanText, SPARK_EXECUTIVE_VOICE_PROFILE.voiceId, voiceOpts);
    if (geminiAudio || !shouldAttemptVoice(voiceOpts.signal, voiceOpts.deadline)) return geminiAudio;

    const openAiAudio = await generateOpenAIVoice(cleanText, SPARK_EXECUTIVE_VOICE_PROFILE.openAiVoiceId, voiceOpts);
    if (openAiAudio) return openAiAudio;

    return null;
  }

  // 2. If OpenAI, grok, or auto preferred, attempt OpenAI native TTS first (Voice: coral) -> fallback to Gemini
  const openAiAudio = await generateOpenAIVoice(cleanText, SPARK_EXECUTIVE_VOICE_PROFILE.openAiVoiceId, voiceOpts);
  if (openAiAudio || !shouldAttemptVoice(voiceOpts.signal, voiceOpts.deadline)) return openAiAudio;

  const geminiAudio = await generateGeminiVoice(cleanText, SPARK_EXECUTIVE_VOICE_PROFILE.voiceId, voiceOpts);
  if (geminiAudio) return geminiAudio;

  return null;
}

interface VoiceCallOptions {
  signal?: AbortSignal;
  deadline?: VoiceDeadline;
  chatFast?: boolean;
  /** Length-scaled per-attempt cap (chat only; see chatVoiceAttemptMs). */
  attemptMs?: number;
}

/**
 * Run one synthesis attempt under the chat deadline. Returns null without
 * starting when the caller aborted or the budget is spent, so fallback
 * chains stop instead of stacking more slow attempts behind shown text.
 */
async function voiceAttempt<T>(
  opts: VoiceCallOptions | undefined,
  run: (signal: AbortSignal) => Promise<T | null>,
): Promise<T | null> {
  if (!shouldAttemptVoice(opts?.signal, opts?.deadline)) return null;
  const attempt = voiceAttemptSignal(opts?.signal, opts?.deadline, opts?.attemptMs);
  try {
    return await run(attempt.signal);
  } finally {
    attempt.cleanup();
  }
}

async function generateOpenAIVoice(text: string, voice: string = SPARK_EXECUTIVE_VOICE_PROFILE.openAiVoiceId, opts?: VoiceCallOptions): Promise<string | null> {
  const apiKey = resolveProviderKey("openai");
  const cleanedInput = text.slice(0, 4096);
  const chatFast = Boolean(opts?.chatFast);

  // 1. Direct client call if key available
  if (apiKey) {
    // Attempt 1: gpt-4o-mini-tts with instructions
    const direct = await voiceAttempt(opts, async (signal) => {
      try {
        const res = await runtimeFetch("https://api.openai.com/v1/audio/speech", {
          method: "POST",
          signal,
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: "gpt-4o-mini-tts",
            input: cleanedInput,
            voice,
            response_format: "mp3",
            instructions: SPARK_EXECUTIVE_VOICE_PROFILE.instructions,
          }),
        });
        if (res.ok) return blobToPlayableUrl(await res.blob(), chatFast);
        const errBody = await res.text().catch(() => "");
        console.warn(`[OpenAIVoice] gpt-4o-mini-tts (${res.status}):`, errBody);
      } catch (e) {
        console.warn("[OpenAIVoice] Direct gpt-4o-mini-tts notice:", e);
      }
      return null;
    });
    if (direct) return direct;

    // Attempt 2: Fallback to tts-1-hd / tts-1 (no instructions field)
    for (const model of SPARK_EXECUTIVE_VOICE_PROFILE.openAiTtsFallbackModels) {
      if (!shouldAttemptVoice(opts?.signal, opts?.deadline)) return null;
      const fallback = await voiceAttempt(opts, async (signal) => {
        try {
          const res = await runtimeFetch("https://api.openai.com/v1/audio/speech", {
            method: "POST",
            signal,
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
              model,
              input: cleanedInput,
              voice,
              response_format: "mp3",
            }),
          });
          if (res.ok) return blobToPlayableUrl(await res.blob(), chatFast);
          const errBody = await res.text().catch(() => "");
          console.warn(`[OpenAIVoice] ${model} (${res.status}):`, errBody);
        } catch (fErr) {
          console.warn(`[OpenAIVoice] Direct ${model} notice:`, fErr);
        }
        return null;
      });
      if (fallback) return fallback;
    }
  }

  // 2. Server proxy fallback via /api/runtime/execute (uses Vercel server-side
  // OPENAI_API_KEY). streamAudio streams chunked audio bytes through the
  // proxy instead of base64 JSON; a JSON dataUrl reply is still accepted.
  const readProxyAudio = async (res: Response): Promise<string | null> => {
    if ((res.headers.get("content-type") || "").includes("audio/")) {
      return blobToPlayableUrl(await res.blob(), chatFast);
    }
    const data = await res.json().catch(() => ({}));
    if (data.dataUrl) return data.dataUrl;
    if (data.audioBase64) return `data:audio/mpeg;base64,${data.audioBase64}`;
    return null;
  };
  const proxyAttempt = (model: string, instructions?: string) =>
    voiceAttempt(opts, async (signal) => {
      try {
        const proxyRes = await runtimeFetch("/api/runtime/execute", {
          method: "POST",
          signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            provider: "openai",
            endpoint: "https://api.openai.com/v1/audio/speech",
            streamAudio: true,
            payload: {
              model,
              input: cleanedInput,
              voice,
              response_format: "mp3",
              ...(instructions ? { instructions } : {}),
            },
          }),
        });
        if (proxyRes.ok) return readProxyAudio(proxyRes);
      } catch (pErr) {
        console.warn("[OpenAIVoice] Server proxy audio/speech notice:", pErr);
      }
      return null;
    });
  const proxy = await proxyAttempt("gpt-4o-mini-tts", SPARK_EXECUTIVE_VOICE_PROFILE.instructions);
  if (proxy) return proxy;
  // Proxy fallback with tts-1-hd, only while budget remains.
  return proxyAttempt("tts-1-hd");
}

/**
 * Wraps raw 16-bit linear PCM (mono, 24kHz default) in a standard 44-byte RIFF WAV header
 * and returns a valid data:audio/wav;base64,... URL playable by HTMLAudioElement.
 */
function pcmToWavDataUrl(base64Pcm: string, sampleRate: number = 24000, numChannels: number = 1): string {
  try {
    const binaryString = atob(base64Pcm);
    const pcmLength = binaryString.length;
    const bytes = new Uint8Array(pcmLength);
    for (let i = 0; i < pcmLength; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }

    const header = new ArrayBuffer(44);
    const view = new DataView(header);

    // "RIFF" chunk descriptor
    view.setUint32(0, 0x52494646, false); // "RIFF"
    view.setUint32(4, 36 + pcmLength, true); // ChunkSize
    view.setUint32(8, 0x57415645, false); // "WAVE"

    // "fmt " sub-chunk
    view.setUint32(12, 0x666d7420, false); // "fmt "
    view.setUint32(16, 16, true); // Subchunk1Size (16 for PCM)
    view.setUint16(20, 1, true); // AudioFormat (1 = PCM)
    view.setUint16(22, numChannels, true); // NumChannels (1 = Mono)
    view.setUint32(24, sampleRate, true); // SampleRate
    view.setUint32(28, sampleRate * numChannels * 2, true); // ByteRate
    view.setUint16(32, numChannels * 2, true); // BlockAlign
    view.setUint16(34, 16, true); // BitsPerSample (16)

    // "data" sub-chunk
    view.setUint32(36, 0x64617461, false); // "data"
    view.setUint32(40, pcmLength, true); // Subchunk2Size

    const wavBytes = new Uint8Array(44 + pcmLength);
    wavBytes.set(new Uint8Array(header), 0);
    wavBytes.set(bytes, 44);

    let wavBinary = "";
    const chunkSize = 8192;
    for (let i = 0; i < wavBytes.length; i += chunkSize) {
      wavBinary += String.fromCharCode.apply(null, Array.from(wavBytes.subarray(i, i + chunkSize)));
    }
    const wavBase64 = btoa(wavBinary);
    return `data:audio/wav;base64,${wavBase64}`;
  } catch (err) {
    console.warn("[GeminiVoice] Failed to wrap PCM in WAV header:", err);
    return `data:audio/wav;base64,${base64Pcm}`;
  }
}

async function generateGeminiVoice(text: string, voiceName: string = SPARK_EXECUTIVE_VOICE_PROFILE.voiceId, opts?: VoiceCallOptions): Promise<string | null> {
  const apiKey = resolveProviderKey("gemini");
  const cleanedText = text.slice(0, 600).trim();
  if (!cleanedText) return null;

  // 1. Direct client call if key is available in localStorage / environment
  if (apiKey) {
    // 1a. Try @google/genai SDK (production only: the SDK import is heavy
    // and its call cannot be aborted, so chat goes straight to REST under
    // the attempt deadline instead of risking a hung first sentence).
    if (!opts?.chatFast) try {
      const { GoogleGenAI, Modality } = await import("@google/genai").catch(() => ({ GoogleGenAI: null as any, Modality: null as any }));
      if (GoogleGenAI) {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { "User-Agent": "aistudio-build" } },
        });

        const response = await ai.models.generateContent({
          model: SPARK_EXECUTIVE_VOICE_PROFILE.ttsModel,
          contents: [{ parts: [{ text: `Speak as Super Spark in a relaxed natural conversational female voice — warm, easygoing, not rushed, not formal narrator (${voiceName}): ${cleanedText}` }] }],
          config: {
            responseModalities: [Modality?.AUDIO || "AUDIO"],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
          },
        });

        const candidate = response?.candidates?.[0];
        const part = candidate?.content?.parts?.[0];

        if (part && "inlineData" in part && part.inlineData?.data) {
          const mime = (part.inlineData.mimeType || "").toLowerCase();
          const rawData = part.inlineData.data;

          if (mime.includes("wav") || mime.includes("mpeg") || mime.includes("mp3") || mime.includes("ogg")) {
            return `data:${part.inlineData.mimeType || "audio/wav"};base64,${rawData}`;
          }

          let sampleRate = 24000;
          const rateMatch = mime.match(/rate=(\d+)/);
          if (rateMatch && rateMatch[1]) {
            sampleRate = parseInt(rateMatch[1], 10) || 24000;
          }

          return pcmToWavDataUrl(rawData, sampleRate, 1);
        }
      }
    } catch (err) {
      console.warn("[GeminiVoice] Super Spark SDK TTS notice:", err);
    }

    // 1b. Direct REST API fallback for gemini-3.1-flash-tts-preview
    const rest = await voiceAttempt(opts, async (signal) => {
      try {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${SPARK_EXECUTIVE_VOICE_PROFILE.ttsModel}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const res = await runtimeFetch(endpoint, {
          method: "POST",
          signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(geminiTtsPayload(voiceName, cleanedText)),
        });
        if (res.ok) return geminiAudioFromResponse(await res.json());
      } catch (restErr) {
        console.warn("[GeminiVoice] Super Spark REST TTS notice:", restErr);
      }
      return null;
    });
    if (rest) return rest;
  }

  // 2. Server Proxy Fallback via /api/runtime/execute (uses Vercel server-side GEMINI_API_KEY)
  return voiceAttempt(opts, async (signal) => {
    try {
      const proxyRes = await runtimeFetch("/api/runtime/execute", {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: "gemini",
          endpoint: `https://generativelanguage.googleapis.com/v1beta/models/${SPARK_EXECUTIVE_VOICE_PROFILE.ttsModel}:generateContent`,
          payload: geminiTtsPayload(voiceName, cleanedText),
        }),
      });
      if (proxyRes.ok) {
        const data = await proxyRes.json();
        if (data.dataUrl) return data.dataUrl;
        if (data.audioBase64) return `data:audio/wav;base64,${data.audioBase64}`;
        return geminiAudioFromResponse(data);
      }
    } catch (proxyErr) {
      console.warn("[GeminiVoice] Server proxy TTS notice:", proxyErr);
    }
    return null;
  });
}

function geminiTtsPayload(voiceName: string, cleanedText: string) {
  return {
    contents: [
      {
        parts: [
          {
            text: `Speak as Super Spark in a relaxed natural conversational female voice — warm, easygoing, not rushed, not formal narrator (${voiceName}): ${cleanedText}`,
          },
        ],
      },
    ],
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName },
        },
      },
    },
  };
}

function geminiAudioFromResponse(data: any): string | null {
  const candidate = data?.candidates?.[0];
  const part = candidate?.content?.parts?.[0];
  if (!part || !part.inlineData?.data) return null;
  const mime = (part.inlineData.mimeType || "").toLowerCase();
  const rawData = part.inlineData.data;
  if (mime.includes("wav") || mime.includes("mpeg") || mime.includes("mp3") || mime.includes("ogg")) {
    return `data:${part.inlineData.mimeType || "audio/wav"};base64,${rawData}`;
  }
  let sampleRate = 24000;
  const rateMatch = mime.match(/rate=(\d+)/);
  if (rateMatch && rateMatch[1]) {
    sampleRate = parseInt(rateMatch[1], 10) || 24000;
  }
  return pcmToWavDataUrl(rawData, sampleRate, 1);
}

function cleanEchoingPrefix(text: string, originalPrompt: string): string {
  if (!text) return "";
  let cleanText = text.replace(/^(system:|assistant:|model:|user:)/gi, "").trim();

  const promptPrefix = originalPrompt.trim();
  if (cleanText.toLowerCase().startsWith(promptPrefix.toLowerCase())) {
    cleanText = cleanText.slice(promptPrefix.length).trim();
  }

  return cleanText;
}
