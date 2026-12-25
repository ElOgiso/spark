/**
 * Durable Super Spark chat timing: time-to-first-token, first sentence,
 * first audio and the text-voice gap, kept as a small local ring so speed
 * work is measured from real turns instead of console.debug lines that
 * vanish. Pure helpers are testable; storage is injected.
 */

export interface ChatTurnTiming {
  /** Turn id; a later record with the same id merges (e.g. first audio
   *  arriving after the final text was already recorded). */
  id: string;
  at: number;
  ttftMs?: number;
  firstSentenceMs?: number;
  firstAudioMs?: number;
  textVoiceGapMs?: number;
  totalMs?: number;
  provider?: string;
  /** "stream" for model replies, "instant" for local inline cards. */
  route?: "stream" | "instant";
}

export const CHAT_TIMING_LIMIT = 50;
export const CHAT_TIMING_STORAGE_KEY = "spark_chat_timings_v1";

const NUMERIC_FIELDS = ["ttftMs", "firstSentenceMs", "firstAudioMs", "textVoiceGapMs", "totalMs"] as const;

function clean(timing: ChatTurnTiming): ChatTurnTiming {
  const out: ChatTurnTiming = { id: timing.id, at: timing.at };
  for (const field of NUMERIC_FIELDS) {
    const value = timing[field];
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) out[field] = Math.round(value);
  }
  if (timing.provider) out.provider = timing.provider;
  if (timing.route) out.route = timing.route;
  return out;
}

/** Append or merge-by-id, newest last, capped at CHAT_TIMING_LIMIT. */
export function mergeChatTiming(existing: ChatTurnTiming[], timing: ChatTurnTiming): ChatTurnTiming[] {
  const next = clean(timing);
  const index = existing.findIndex((entry) => entry.id === next.id);
  const merged = index === -1
    ? [...existing, next]
    : existing.map((entry, i) => (i === index ? { ...entry, ...next, at: entry.at } : entry));
  return merged.slice(-CHAT_TIMING_LIMIT);
}

export function parseChatTimings(raw: string | null): ChatTurnTiming[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry) => entry && typeof entry.id === "string" && typeof entry.at === "number")
      .map((entry) => clean(entry as ChatTurnTiming))
      .slice(-CHAT_TIMING_LIMIT);
  } catch {
    return [];
  }
}

export interface ChatTimingSummary {
  turns: number;
  ttftP50Ms?: number;
  ttftP95Ms?: number;
  firstAudioP50Ms?: number;
  textVoiceGapP50Ms?: number;
  textVoiceGapP95Ms?: number;
}

function percentile(values: number[], p: number): number | undefined {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)];
}

export function summarizeChatTimings(timings: ChatTurnTiming[]): ChatTimingSummary {
  const pick = (field: (typeof NUMERIC_FIELDS)[number]) =>
    timings.map((t) => t[field]).filter((v): v is number => typeof v === "number");
  return {
    turns: timings.length,
    ttftP50Ms: percentile(pick("ttftMs"), 50),
    ttftP95Ms: percentile(pick("ttftMs"), 95),
    firstAudioP50Ms: percentile(pick("firstAudioMs"), 50),
    textVoiceGapP50Ms: percentile(pick("textVoiceGapMs"), 50),
    textVoiceGapP95Ms: percentile(pick("textVoiceGapMs"), 95),
  };
}

export interface ChatTimingStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Record one turn (or merge late first-audio into it). Never throws. */
export function recordChatTiming(timing: ChatTurnTiming, storage?: ChatTimingStorage | null): ChatTimingSummary {
  // Accessing localStorage itself can throw (blocked storage, sandboxed
  // frame), and so can getItem; timing is diagnostics only and must never
  // break the turn it is measuring, first-audio recording included.
  let store: ChatTimingStorage | null = null;
  try {
    store = storage === undefined
      ? (typeof localStorage !== "undefined" ? localStorage : null)
      : storage;
  } catch {
    store = null;
  }
  let existing: ChatTurnTiming[] = [];
  let readFailed = false;
  try {
    existing = parseChatTimings(store?.getItem(CHAT_TIMING_STORAGE_KEY) ?? null);
  } catch {
    readFailed = true;
  }
  const merged = mergeChatTiming(existing, timing);
  // A failed read must not be followed by a write: that would replace the
  // whole recorded ring with this single turn.
  if (!readFailed) {
    try {
      store?.setItem(CHAT_TIMING_STORAGE_KEY, JSON.stringify(merged));
    } catch {
      // Timing is diagnostics only; storage failure must not break chat.
    }
  }
  return summarizeChatTimings(merged);
}
