/**
 * Inline transcript/video breakdown for Super Spark chat.
 *
 * Analyses only evidence actually stored for a remembered source: indexed
 * transcript chunks with their start times, plus real end times when the
 * source supplied them (SRT/WebVTT cues). Pauses and speaking rate are
 * measured only from those real ends; chunks without ends (older stored
 * sources, plain timestamped lines) fall back to line-start gaps and never
 * claim a pause. Cut pace, captions, retention, audio and visual style
 * stay named as not measured until real shot, caption or analytics
 * evidence is supplied. No provider call, no credits.
 */

import { formatTimestamp, type SourceChunk } from "./sourceMemory";

export interface TranscriptBreakdown {
  lines: number;
  words: number;
  timed: boolean;
  firstSpeechAtSec: number | null;
  lastLineAtSec: number | null;
  /** End of the last timed line, only when a real end time is stored. */
  lastLineEndSec: number | null;
  silentOpen: boolean;
  hookFirst3s: string;
  hookFirst5s: string;
  openingLine: string;
  speakers: string[];
  /** Median start-to-start interval between lines, seconds. */
  medianLineIntervalSec: number | null;
  longestLineGap: { atSec: number; gapSec: number } | null;
  /**
   * Longest true pause between lines (next start minus previous real end),
   * only when end times are stored and the pause is >= 2s. atSec is when
   * the pause begins (the previous line's end).
   */
  longestPause: { atSec: number; pauseSec: number } | null;
  /** Consecutive line pairs whose pause could be measured from real ends. */
  measurablePauses: number;
  /** Total speaking time (union of real line spans), seconds; null if no ends. */
  speechSec: number | null;
  /**
   * Words in lines with real ends, per minute of speaking time; only when
   * speaking time is >= 10s. Excludes pauses, unlike the span rate below.
   */
  speakingWordsPerMinute: number | null;
  /** Words over the first-to-last line span; only for spans >= 10s. */
  approxWordsPerMinute: number | null;
  notMeasured: string[];
}

const NOT_MEASURED = ["cut pacing", "captions", "retention", "audio/music", "visual style"];

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const value = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return Math.round(value * 10) / 10;
}

/** Speaker prefixes are stored as "Name: line"; trust one only if it repeats. */
function speakersOf(chunks: SourceChunk[]): string[] {
  const counts = new Map<string, number>();
  for (const chunk of chunks) {
    const match = chunk.text.match(/^([A-Z][A-Za-z .'-]{0,30}):\s/);
    if (match) counts.set(match[1].trim(), (counts.get(match[1].trim()) ?? 0) + 1);
  }
  return [...counts.entries()].filter(([, n]) => n >= 2).map(([name]) => name);
}

export function analyseTranscriptChunks(chunks: SourceChunk[]): TranscriptBreakdown | null {
  const usable = chunks.filter((c) => c.text.trim().length > 0);
  if (!usable.length) return null;
  const timed = usable
    .filter((c) => c.startSec !== null && Number.isFinite(c.startSec) && c.startSec >= 0)
    .sort((a, b) => (a.startSec as number) - (b.startSec as number));
  const words = usable.reduce((n, c) => n + wordCount(c.text), 0);
  const openingLine = (timed[0] ?? usable[0]).text.replace(/\s+/g, " ").trim();

  if (!timed.length) {
    return {
      lines: usable.length,
      words,
      timed: false,
      firstSpeechAtSec: null,
      lastLineAtSec: null,
      lastLineEndSec: null,
      silentOpen: false,
      hookFirst3s: "",
      hookFirst5s: "",
      openingLine,
      speakers: speakersOf(usable),
      medianLineIntervalSec: null,
      longestLineGap: null,
      longestPause: null,
      measurablePauses: 0,
      speechSec: null,
      speakingWordsPerMinute: null,
      approxWordsPerMinute: null,
      notMeasured: ["hook timing", "speech pacing", ...NOT_MEASURED],
    };
  }

  const first = timed[0].startSec as number;
  const last = timed[timed.length - 1].startSec as number;
  const hookText = (windowSec: number) =>
    timed
      .filter((c) => (c.startSec as number) < windowSec)
      .map((c) => c.text.replace(/\s+/g, " ").trim())
      .join(" ")
      .trim();
  const intervals: number[] = [];
  let longest: { atSec: number; gapSec: number } | null = null;
  for (let i = 1; i < timed.length; i++) {
    const gap = (timed[i].startSec as number) - (timed[i - 1].startSec as number);
    if (gap > 0) intervals.push(gap);
    if (!longest || gap > longest.gapSec) {
      longest = { atSec: timed[i - 1].startSec as number, gapSec: Math.round(gap * 10) / 10 };
    }
  }
  // Real ends only: a valid end is finite and after its start. Overlapping
  // cues are unioned so speaking time is never double-counted, and a pause
  // is next start minus the latest end before it, never an invented end.
  const withEnds = timed.filter(
    (c) =>
      c.endSec !== null &&
      c.endSec !== undefined &&
      Number.isFinite(c.endSec) &&
      (c.endSec as number) > (c.startSec as number),
  );
  let speechSec: number | null = null;
  let speakingWordsPerMinute: number | null = null;
  if (withEnds.length) {
    let union = 0;
    let curStart = withEnds[0].startSec as number;
    let curEnd = withEnds[0].endSec as number;
    for (const c of withEnds.slice(1)) {
      const s = c.startSec as number;
      const e = c.endSec as number;
      if (s > curEnd) {
        union += curEnd - curStart;
        curStart = s;
        curEnd = e;
      } else if (e > curEnd) {
        curEnd = e;
      }
    }
    union += curEnd - curStart;
    speechSec = Math.round(union * 10) / 10;
    if (union >= 10) {
      const spokenWords = withEnds.reduce((n, c) => n + wordCount(c.text), 0);
      speakingWordsPerMinute = Math.round(spokenWords / (union / 60));
    }
  }
  let measurablePauses = 0;
  let longestPause: { atSec: number; pauseSec: number } | null = null;
  let latestEnd: number | null = null;
  // A pause is measurable only when every earlier line has a real end;
  // one end-less line could be filling the gap, so stay silent then.
  let allEarlierHaveEnds = true;
  for (const c of timed) {
    const start = c.startSec as number;
    if (allEarlierHaveEnds && latestEnd !== null && start >= latestEnd) {
      measurablePauses += 1;
      const pause = start - latestEnd;
      if (!longestPause || pause > longestPause.pauseSec) {
        longestPause = { atSec: latestEnd, pauseSec: Math.round(pause * 10) / 10 };
      }
    }
    if (
      c.endSec !== null &&
      c.endSec !== undefined &&
      Number.isFinite(c.endSec) &&
      (c.endSec as number) > start
    ) {
      latestEnd = latestEnd === null ? (c.endSec as number) : Math.max(latestEnd, c.endSec as number);
    } else {
      allEarlierHaveEnds = false;
    }
  }
  const lastChunk = timed[timed.length - 1];
  const lastLineEndSec =
    lastChunk.endSec !== null &&
    lastChunk.endSec !== undefined &&
    Number.isFinite(lastChunk.endSec) &&
    (lastChunk.endSec as number) > last
      ? (lastChunk.endSec as number)
      : null;
  const span = last - first;
  return {
    lines: usable.length,
    words,
    timed: true,
    firstSpeechAtSec: first,
    lastLineAtSec: last,
    lastLineEndSec,
    silentOpen: first >= 2,
    hookFirst3s: hookText(3),
    hookFirst5s: hookText(5),
    openingLine,
    speakers: speakersOf(usable),
    medianLineIntervalSec: median(intervals),
    longestLineGap: longest && longest.gapSec >= 5 ? longest : null,
    longestPause: longestPause && longestPause.pauseSec >= 2 ? longestPause : null,
    measurablePauses,
    speechSec,
    speakingWordsPerMinute,
    approxWordsPerMinute: span >= 10 ? Math.round(words / (span / 60)) : null,
    notMeasured: NOT_MEASURED,
  };
}

export function formatTranscriptBreakdown(b: TranscriptBreakdown, title: string): string {
  const lines = [`Breakdown · ${title} (from the stored transcript)`];
  if (b.timed) {
    lines.push(
      b.silentOpen
        ? `Hook · first speech at ${formatTimestamp(b.firstSpeechAtSec)} (silent open), then: "${b.openingLine}"`
        : `Hook · "${b.hookFirst5s || b.hookFirst3s || b.openingLine}" [${formatTimestamp(b.firstSpeechAtSec)}]`,
    );
    lines.push(
      `Speech · ${b.lines} lines · ${b.words} words · last line at ${formatTimestamp(b.lastLineAtSec)}` +
        (b.lastLineEndSec !== null ? `, ending ${formatTimestamp(b.lastLineEndSec)}` : "") +
        (b.speakingWordsPerMinute
          ? ` · about ${b.speakingWordsPerMinute} words per minute while speaking`
          : b.approxWordsPerMinute
            ? ` · about ${b.approxWordsPerMinute} words per minute across the span`
            : "") +
        (b.speakers.length ? ` · speakers: ${b.speakers.join(", ")}` : ""),
    );
    if (b.medianLineIntervalSec !== null) {
      lines.push(`Line cadence · a new line every ${b.medianLineIntervalSec}s (median start to start)`);
    }
    if (b.longestPause) {
      lines.push(
        `Longest pause · ${b.longestPause.pauseSec}s of silence from ${formatTimestamp(b.longestPause.atSec)}`,
      );
    } else if (b.measurablePauses > 0) {
      lines.push(`Pauses · no pause of 2s or more between lines (measured from line ends)`);
    } else if (b.longestLineGap) {
      lines.push(
        `Longest gap between line starts · ${b.longestLineGap.gapSec}s after ${formatTimestamp(b.longestLineGap.atSec)}`,
      );
    }
  } else {
    lines.push(`Opening line · "${b.openingLine}"`);
    lines.push(
      `Speech · ${b.lines} lines · ${b.words} words · no timestamps stored, so hook timing and pacing cannot be measured yet`,
    );
  }
  lines.push(`Not measured (no evidence supplied): ${b.notMeasured.join(", ")}.`);
  lines.push(`Ask me to search it for a moment, for example: search for "hook" in the transcript.`);
  return lines.join("\n");
}

/** Two-sentence spoken version; the rest stays on screen. */
export function spokenBreakdownSummary(b: TranscriptBreakdown): string {
  const first = !b.timed
    ? `The stored transcript opens with: ${b.openingLine}`
    : b.silentOpen
      ? `It opens silently, with first speech at ${formatTimestamp(b.firstSpeechAtSec)}.`
      : `It hooks immediately: ${b.hookFirst5s || b.openingLine}`;
  const rate = b.speakingWordsPerMinute ?? b.approxWordsPerMinute;
  const second = rate
    ? `Speech runs at about ${rate} words per minute across ${b.lines} lines. The full breakdown is on screen.`
    : `The full breakdown is on screen, with anything unmeasured named as a gap.`;
  return `${first} ${second}`;
}
