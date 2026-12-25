/**
 * Inline chat-speed report: answers "how fast are you?" instantly from the
 * recorded timing ring, with no provider call and no credit spend.
 *
 * Streamed model replies and instant local answers are summarised apart:
 * instant replies have near-zero first-token times and would flatter model
 * speed if averaged in. Voice numbers are only reported when an unmuted
 * reply actually played; gaps are named as gaps, never invented.
 */
import {
  CHAT_TIMING_STORAGE_KEY,
  parseChatTimings,
  type ChatTimingStorage,
  type ChatTurnTiming,
} from "./chatTiming";

const NEGATIVE = /^(?:don'?t|do not|never|stop)\b/;
const PRODUCTION = /\b(?:make|create|generate|film|movie|video|render|produce)\b/;

export function isChatSpeedIntent(prompt: unknown): boolean {
  if (typeof prompt !== "string") return false;
  const p = prompt.trim().toLowerCase().replace(/[?!.]+$/, "")
    .replace(/^(?:please |can you |could you |would you )+/, "")
    .replace(/(?:,? please)+$/, "");
  if (!p || NEGATIVE.test(p) || PRODUCTION.test(p)) return false;
  return /^(?:how fast are you|how fast do you (?:reply|respond|answer)|how fast (?:is|are) (?:your )?(?:replies|chat|voice)|how'?s your (?:chat |reply |voice )?speed|what(?:'s| is) your (?:chat |reply |voice )?(?:speed|response time|latency)|(?:show|check)(?: me)? (?:my |the |your )?(?:chat )?(?:speed(?: report)?|timings?|latency|response times?)|show(?: me)? how fast you are|(?:chat |reply )?speed report|chat speed|reply speed|response time|voice (?:timing|sync|gap|delay)|text[- ]voice gap|how long (?:do you|does it) take to (?:reply|respond|answer)|how long does your voice take)$/.test(p);
}

function percentile(values: number[], p: number): number | undefined {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)];
}

type NumericField = "ttftMs" | "firstSentenceMs" | "firstAudioMs" | "textVoiceGapMs" | "totalMs";
const pick = (timings: ChatTurnTiming[], field: NumericField): number[] =>
  timings.map((t) => t[field]).filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0);

export interface ChatSpeedSummary {
  turns: number;
  streamTurns: number;
  instantTurns: number;
  voiceTurns: number;
  ttftP50Ms?: number;
  ttftP95Ms?: number;
  firstAudioP50Ms?: number;
  textVoiceGapP50Ms?: number;
  textVoiceGapP95Ms?: number;
}

/** Stream and instant turns summarised apart; instant never flatters TTFT. */
export function summarizeByRoute(timings: ChatTurnTiming[] | null | undefined): ChatSpeedSummary {
  const all = Array.isArray(timings) ? timings : [];
  const stream = all.filter((t) => t?.route !== "instant");
  const instant = all.filter((t) => t?.route === "instant");
  return {
    turns: all.length,
    streamTurns: stream.length,
    instantTurns: instant.length,
    voiceTurns: pick(stream, "firstAudioMs").length,
    ttftP50Ms: percentile(pick(stream, "ttftMs"), 50),
    ttftP95Ms: percentile(pick(stream, "ttftMs"), 95),
    firstAudioP50Ms: percentile(pick(stream, "firstAudioMs"), 50),
    textVoiceGapP50Ms: percentile(pick(stream, "textVoiceGapMs"), 50),
    textVoiceGapP95Ms: percentile(pick(stream, "textVoiceGapMs"), 95),
  };
}

export function formatMs(ms: number | undefined): string {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "not measured";
  return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`;
}

/** Read the recorded timing ring. Never throws. */
export function readChatTimings(storage?: ChatTimingStorage | null): ChatTurnTiming[] {
  try {
    // Resolving localStorage can itself throw (blocked storage, sandboxed
    // frame); the speed answer must degrade to "not measured", not throw.
    const store = storage === undefined
      ? (typeof localStorage !== "undefined" ? localStorage : null)
      : storage;
    return parseChatTimings(store?.getItem(CHAT_TIMING_STORAGE_KEY) ?? null);
  } catch {
    return [];
  }
}

/** Honest inline report: measured numbers only, gaps named as gaps. */
export function formatChatSpeedReport(timings: ChatTurnTiming[]): string {
  const s = summarizeByRoute(timings);
  if (s.turns === 0) {
    return [
      "Chat speed",
      "No reply timings recorded on this device yet. Send a message and ask again; Spark records first-token, first-voice and text-voice gap for every turn.",
    ].join("\n");
  }
  const lines = ["Chat speed", `Measured on this device · last ${s.turns} turn${s.turns === 1 ? "" : "s"}`];
  if (s.streamTurns > 0 && s.ttftP50Ms !== undefined) {
    lines.push(`First token · typical ${formatMs(s.ttftP50Ms)} · slowest 1 in 20 ${formatMs(s.ttftP95Ms)} (${s.streamTurns} model repl${s.streamTurns === 1 ? "y" : "ies"})`);
  } else if (s.streamTurns > 0) {
    // A stream turn can be recorded without a first-token time (e.g. only
    // first audio merged in late); name the gap instead of printing
    // "typical not measured".
    lines.push(`First token · not measured yet: ${s.streamTurns} model repl${s.streamTurns === 1 ? "y" : "ies"} recorded without a first-token time.`);
  } else {
    lines.push("First token · not measured yet: no model reply recorded, only instant local answers.");
  }
  if (s.voiceTurns > 0) {
    lines.push(`First voice · typical ${formatMs(s.firstAudioP50Ms)} after sending`);
    // Voice can play (first audio recorded) without a text-voice gap ever
    // being recorded; name that gap instead of "typical not measured".
    if (s.textVoiceGapP50Ms !== undefined) {
      lines.push(`Text-voice gap · typical ${formatMs(s.textVoiceGapP50Ms)} · slowest 1 in 20 ${formatMs(s.textVoiceGapP95Ms)}`);
    } else {
      lines.push("Text-voice gap · not measured yet: voice played, but no text-voice gap was recorded.");
    }
  } else {
    lines.push("Voice timing · not measured yet: no unmuted reply has played on this device.");
  }
  if (s.instantTurns > 0) {
    lines.push(`Instant local answers (${s.instantTurns}) are counted separately and never averaged into model speed.`);
  }
  return lines.join("\n");
}

/** Two-sentence spoken version, matching the instant-reply voice cap. */
export function spokenChatSpeedSummary(timings: ChatTurnTiming[]): string {
  const s = summarizeByRoute(timings);
  if (s.turns === 0) return "I have no reply timings on this device yet. Send a message, then ask me again.";
  const first = s.streamTurns > 0 && s.ttftP50Ms !== undefined
    ? `My typical first token is ${formatMs(s.ttftP50Ms)}, measured over ${s.streamTurns} model ${s.streamTurns === 1 ? "reply" : "replies"} on this device.`
    : s.streamTurns > 0
      ? "Model replies are recorded on this device, but first-token time is not measured yet."
      : "I have only instant local answers recorded so far, so model speed is not measured yet.";
  const second = s.voiceTurns > 0 && s.textVoiceGapP50Ms !== undefined
    ? `Voice typically starts ${formatMs(s.textVoiceGapP50Ms)} after the first text.`
    : s.voiceTurns > 0
      ? "Voice has played here, but the text-voice gap is not measured yet."
      : "Voice timing is not measured yet, because no unmuted reply has played here.";
  return `${first} ${second}`;
}
