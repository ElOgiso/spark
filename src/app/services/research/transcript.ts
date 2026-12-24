/**
 * Transcript core for Super Spark chat.
 * Pure and dependency-free. Honest states: timestamps and speakers are
 * only present when the source provided them; untimed text stays untimed.
 */

export interface TranscriptSegment {
  startSec: number | null;
  endSec: number | null;
  speaker: string | null;
  text: string;
}

export type TranscriptFormat = "srt" | "vtt" | "plain";

export interface ParsedTranscript {
  format: TranscriptFormat;
  segments: TranscriptSegment[];
  timed: boolean;
  hasSpeakers: boolean;
}

const TIME_RE = /(?:(\d+):)?(\d{1,3}):(\d{2})(?:[.,](\d{1,3}))?/;

export function parseTimestamp(value: string): number | null {
  const m = String(value).trim().match(new RegExp(`^${TIME_RE.source}$`));
  if (!m) return null;
  const [, h, min, s, ms] = m;
  // Seconds are always 00-59; minutes too when hours are present. A bare
  // "75:20" stays valid (long video, minutes past the hour).
  if (Number(s) > 59 || (h && Number(min) > 59)) return null;
  return (
    Number(h || 0) * 3600 +
    Number(min) * 60 +
    Number(s) +
    (ms ? Number(ms.padEnd(3, "0")) / 1000 : 0)
  );
}

export function formatTranscriptTimestamp(sec: number | null): string | null {
  if (sec == null || !Number.isFinite(sec)) return null;
  const total = Math.max(0, Math.floor(sec));
  const h = Math.floor(total / 3600);
  const min = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = h ? String(min).padStart(2, "0") : String(min);
  const ss = String(s).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function cleanText(text: string): string {
  return text.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
}

function extractSpeaker(raw: string): { speaker: string | null; text: string } {
  const voice = raw.match(/<v\s+([^>]+)>/i);
  if (voice) {
    return {
      speaker: voice[1].trim(),
      text: raw.replace(/<v\s+[^>]+>/i, "").replace(/<\/v>/gi, ""),
    };
  }
  const labelled = raw.match(/^([A-Z][\w .'-]{0,40}):\s+(.+)$/s);
  if (labelled && !/^\d+$/.test(labelled[1])) {
    return { speaker: labelled[1].trim(), text: labelled[2] };
  }
  return { speaker: null, text: raw };
}

// SRT and WebVTT share the cue shape: optional id line, "start --> end", text.
function parseCues(input: string): TranscriptSegment[] {
  const segments: TranscriptSegment[] = [];
  const blocks = input.replace(/\r\n?/g, "\n").split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split("\n").filter((l) => l.trim() !== "");
    const timingIdx = lines.findIndex((l) => l.includes("-->"));
    if (timingIdx === -1) continue;
    const [startRaw, endRaw] = lines[timingIdx]
      .split("-->")
      .map((p) => p.trim().split(/\s+/)[0]);
    const startSec = parseTimestamp(startRaw);
    const endSec = parseTimestamp(endRaw);
    if (startSec == null) continue;
    const { speaker, text } = extractSpeaker(lines.slice(timingIdx + 1).join(" "));
    const cleaned = cleanText(text);
    if (!cleaned) continue;
    segments.push({ startSec, endSec, speaker, text: cleaned });
  }
  return segments;
}

// Plain text: lines may carry "[mm:ss]", "(mm:ss)", "mm:ss", "h:mm:ss"
// prefixes and/or "Speaker: text". A timestamp alone on its own line (the
// shape copied from YouTube's transcript panel) times the text lines that
// follow it, until the next timestamp. Lines without a time stay untimed
// (startSec null) rather than inventing a position.
const TIME_ONLY_RE = /^[[(]?((?:\d+:)?\d{1,3}:\d{2}(?:[.,]\d{1,3})?)[\])]?\s*[-–—]?$/;
const TIME_PREFIX_RE =
  /^[[(]?((?:\d+:)?\d{1,3}:\d{2}(?:[.,]\d{1,3})?)(?:[\])]\s*[-–—]?\s*|\s+[-–—]?\s*|\s*[-–—]\s*)(.+)$/;

function parsePlain(input: string): TranscriptSegment[] {
  const segments: TranscriptSegment[] = [];
  let pendingStart: number | null = null;
  let open: TranscriptSegment | null = null;
  for (const rawLine of input.replace(/\r\n?/g, "\n").split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const alone = line.match(TIME_ONLY_RE);
    if (alone && parseTimestamp(alone[1]) != null) {
      pendingStart = parseTimestamp(alone[1]);
      open = null;
      continue;
    }
    const timed = line.match(TIME_PREFIX_RE);
    const timedStart = timed ? parseTimestamp(timed[1]) : null;
    if (timed && timedStart != null) {
      pendingStart = null;
      open = null;
    }
    const startSec = timedStart ?? pendingStart;
    const rest = timed && timedStart != null ? timed[2] : line;
    const { speaker, text } = extractSpeaker(rest);
    const cleaned = cleanText(text);
    if (!cleaned) continue;
    // Wrapped lines under one timestamp-only line are one segment.
    if (open && pendingStart != null && !speaker) {
      open.text = `${open.text} ${cleaned}`;
      continue;
    }
    const segment: TranscriptSegment = { startSec, endSec: null, speaker, text: cleaned };
    segments.push(segment);
    open = pendingStart != null ? segment : null;
  }
  // No end inference: a plain timestamped line's end is unknown, so pause
  // and speaking-rate measurement stay honest. Only SRT/WebVTT cues carry
  // a real end time.
  return segments;
}

export function detectTranscriptFormat(input: string): TranscriptFormat {
  const head = input.trimStart().slice(0, 200);
  if (/^WEBVTT/i.test(head)) return "vtt";
  if (/-->\s*\d/.test(input) && /\d{2}:\d{2}:\d{2},\d{3}/.test(input)) return "srt";
  if (/-->\s*\d/.test(input)) return "vtt";
  return "plain";
}

export function parseTranscript(
  input: string,
  format: TranscriptFormat | "auto" = "auto",
): ParsedTranscript {
  if (typeof input !== "string" || !input.trim()) {
    return { format: "plain", segments: [], timed: false, hasSpeakers: false };
  }
  const resolved = format === "auto" ? detectTranscriptFormat(input) : format;
  const segments = resolved === "plain" ? parsePlain(input) : parseCues(input);
  segments.sort((a, b) => (a.startSec ?? Infinity) - (b.startSec ?? Infinity));
  return {
    format: resolved,
    segments,
    timed: segments.some((s) => s.startSec != null),
    hasSpeakers: segments.some((s) => s.speaker),
  };
}

/**
 * True only when a pasted message really looks like a transcript: SRT/VTT
 * cues, or at least three timestamped lines. A normal chat message that
 * merely mentions a time is never hijacked.
 */
export function looksLikeTranscript(input: string): boolean {
  const text = String(input ?? "");
  if (text.trim().length < 40) return false;
  const format = detectTranscriptFormat(text);
  if (format !== "plain") return parseTranscript(text, format).segments.length >= 2;
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const timedLines = lines.filter(
    (l) => TIME_ONLY_RE.test(l) || TIME_PREFIX_RE.test(l),
  ).length;
  // Timestamp-only lines need real text under them; a bare list of times
  // is not a transcript.
  const textLines = lines.filter((l) => !TIME_ONLY_RE.test(l)).length;
  return timedLines >= 3 && textLines >= 2;
}

export interface TranscriptSearchHit {
  index: number;
  segment: TranscriptSegment;
  matchStart: number;
  matchEnd: number;
}

export function searchSegments(
  segments: TranscriptSegment[],
  query: string,
): TranscriptSearchHit[] {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return [];
  const hits: TranscriptSearchHit[] = [];
  segments.forEach((segment, index) => {
    const at = segment.text.toLowerCase().indexOf(q);
    if (at !== -1) hits.push({ index, segment, matchStart: at, matchEnd: at + q.length });
  });
  return hits;
}

export interface TranscriptChunk {
  startSec: number | null;
  endSec: number | null;
  text: string;
}

/**
 * Chunk the WHOLE transcript for analysis (never just the first slice).
 * Each chunk keeps its time span so findings can cite a moment.
 */
export function chunkSegmentsForAnalysis(
  segments: TranscriptSegment[],
  maxChars = 6000,
): TranscriptChunk[] {
  const chunks: TranscriptChunk[] = [];
  let current: TranscriptChunk | null = null;
  for (const segment of segments) {
    const line =
      `${segment.startSec != null ? `[${formatTranscriptTimestamp(segment.startSec)}] ` : ""}` +
      `${segment.speaker ? `${segment.speaker}: ` : ""}${segment.text}`;
    if (!current || (current.text.length + line.length + 1 > maxChars && current.text)) {
      current = { startSec: segment.startSec, endSec: segment.endSec, text: line };
      chunks.push(current);
    } else {
      current.text += `\n${line}`;
      if (segment.endSec != null) current.endSec = segment.endSec;
    }
  }
  return chunks;
}

export function transcriptStats(parsed: ParsedTranscript): {
  segmentCount: number;
  speakers: string[];
  durationSec: number | null;
  wordCount: number;
} {
  const speakers = [...new Set(parsed.segments.map((s) => s.speaker).filter(Boolean))] as string[];
  const ends = parsed.segments
    .map((s) => s.endSec ?? s.startSec)
    .filter((v): v is number => v != null);
  return {
    segmentCount: parsed.segments.length,
    speakers,
    durationSec: ends.length ? Math.max(...ends) : null,
    wordCount: parsed.segments.reduce(
      (n, s) => n + s.text.split(/\s+/).filter(Boolean).length,
      0,
    ),
  };
}
