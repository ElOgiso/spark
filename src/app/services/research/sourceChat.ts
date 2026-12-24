/**
 * Paste-a-source flow for Super Spark chat.
 *
 * A pasted link or transcript becomes a source-memory item for the current
 * channel/project scope, answered inline with an honest receipt:
 * - a link alone is "queued" (pending) — never claimed as read or indexed;
 * - a pasted transcript is parsed and indexed immediately, so it is
 *   searchable with timestamp citations in the same conversation;
 * - search / list / forget commands answer from stored items only.
 *
 * Storage is this device's localStorage for now (durable per scope, reload
 * safe); a backend sync can replace load/save without changing callers.
 * No provider call and no credit spend happen here.
 */

import {
  completeIndexing,
  createSourceMemory,
  findDuplicate,
  removeSource,
  searchSourceMemory,
  sourceChunksFingerprint,
  sourceStatusSummary,
  type SourceMemoryItem,
} from "./sourceMemory";
import {
  chunkSegmentsForAnalysis,
  formatTranscriptTimestamp,
  looksLikeTranscript,
  parseTranscript,
  transcriptStats,
} from "./transcript";
import {
  analyseTranscriptChunks,
  formatTranscriptBreakdown,
  spokenBreakdownSummary,
} from "./videoBreakdown";

const STORAGE_KEY = "spark.sourceMemory.v1";
const MAX_ITEMS = 100;

export interface SourceChatReply {
  text: string;
  spoken: string;
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): StorageLike | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadSourceMemory(storage: StorageLike | null = defaultStorage()): SourceMemoryItem[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SourceMemoryItem[]) : [];
  } catch {
    return [];
  }
}

export interface SaveSourceMemoryResult {
  saved: boolean;
  /** Live sources pushed out by the device cap, oldest first. */
  evicted: SourceMemoryItem[];
}

/**
 * Persists source memory. `saved` is false when storage is unavailable,
 * full or blocked, so callers can answer honestly instead of issuing a
 * saved / indexed / removed receipt for something that never landed.
 * The device cap drops forgotten (removed) tombstones first, then the
 * oldest live sources; live evictions are returned so the receipt can
 * name them instead of a source vanishing silently. Never throws into
 * the send path.
 */
export function saveSourceMemory(
  items: SourceMemoryItem[],
  storage: StorageLike | null = defaultStorage(),
): SaveSourceMemoryResult {
  if (!storage) return { saved: false, evicted: [] };
  const kept = [...items];
  const evicted: SourceMemoryItem[] = [];
  while (kept.length > MAX_ITEMS) {
    const tombstone = kept.findIndex((i) => i.status === "removed");
    const [gone] = kept.splice(tombstone >= 0 ? tombstone : 0, 1);
    if (gone.status !== "removed") evicted.push(gone);
  }
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(kept));
    return { saved: true, evicted };
  } catch {
    return { saved: false, evicted: [] };
  }
}

/** Honest receipt suffix naming any live sources the cap pushed out. */
function evictionNote(evicted: SourceMemoryItem[]): string {
  if (!evicted.length) return "";
  const names = evicted
    .slice(0, 3)
    .map((i) => i.title.length > 80 ? `${i.title.slice(0, 77)}…` : i.title)
    .join(", ");
  const more = evicted.length > 3 ? ` and ${evicted.length - 3} more` : "";
  const one = evicted.length === 1;
  return (
    ` Memory on this device holds ${MAX_ITEMS} sources, so the oldest saved ` +
    `source${one ? "" : "s"} (${names}${more}) ${one ? "was" : "were"} dropped ` +
    `to make room — paste ${one ? "it" : "them"} again if you still need ${one ? "it" : "them"}.`
  );
}

function storageFailureReply(action: string): SourceChatReply {
  return {
    text:
      `I could not ${action} on this device — its storage is full or blocked, ` +
      `so nothing changed in memory. Free some space or remove a saved source, then try again.`,
    spoken: `I could not ${action} on this device because its storage is full or blocked. Nothing changed in memory.`,
  };
}

// Full URLs, plus the scheme-less forms people actually paste:
// www.youtube.com/watch?v=…, youtube.com/@channel, youtu.be/…,
// tiktok.com/…, instagram.com/… (normalised to https before saving).
const URL_RE =
  /(?:https?:\/\/[^\s<>"')\]]+|(?:www\.|(?:youtube\.com|youtu\.be|tiktok\.com|instagram\.com)\/)[^\s<>"')\]]+)/i;
const REMEMBER_RE =
  /\b(remember|learn from|study|save|add|keep)\b[^.?!]*\b(this|it|source|link|video|channel|page)?\b/i;
const ANALYSE_RE = /\b(analyse|analyze|watch|break down|review)\b/i;
const LIST_RE =
  /\b(what|which|list|show)\b[^.?!]*\b(sources?|links?|transcripts?)\b[^.?!]*\b(remember|saved|memory|have)\b|\bmy (saved )?sources\b/i;
const FORGET_RE = /\b(forget|remove|delete)\b[^.?!]*\b(that|the|this|last)?\s*(source|link|transcript)\b/i;
const SEARCH_RE =
  /\b(?:search|find|look up)\b\s+(?:for\s+)?["“]?(.+?)["”]?\s+in\s+(?:the\s+|my\s+)?(?:transcript|sources?|memory)\b/i;
// Breakdown of an already-remembered source. A link in the same message
// keeps the queue flow below; production verbs are never hijacked.
const BREAKDOWN_RE =
  /\b(analyse|analyze|review)\b[^.?!]*\b(transcript|video|source)\b|\bbreak ?down\b[^.?!]*\b(transcript|video|source|it|this)\b|\bwhat(?:'s| is) the hook\b/i;
const PRODUCTION_RE = /\b(make|create|generate|produce|edit|film|shoot)\b/i;

function kindLabel(item: SourceMemoryItem): string {
  switch (item.kind) {
    case "youtube-video":
      return "YouTube video";
    case "youtube-channel":
      return "YouTube channel";
    case "tiktok-video":
      return "TikTok video";
    case "instagram-post":
      return "Instagram post";
    case "web-link":
      return "web link";
    case "file":
      return "file";
  }
}

function newId(): string {
  try {
    return globalThis.crypto.randomUUID();
  } catch {
    return `src-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }
}

/**
 * Returns an inline reply when the message is a source-memory action,
 * or null to let the normal chat flow handle it. Production requests that
 * merely contain a link are never hijacked.
 */
export function handleSourceChatMessage(
  message: string,
  scopeId: string,
  storage: StorageLike | null = defaultStorage(),
): SourceChatReply | null {
  const text = String(message ?? "").trim();
  if (!text) return null;
  const items = loadSourceMemory(storage);
  const scoped = items.filter((i) => i.scopeId === scopeId && i.status !== "removed");

  // Pasted transcript: parse and index now, searchable with citations.
  if (looksLikeTranscript(text)) {
    const parsed = parseTranscript(text);
    const stats = transcriptStats(parsed);
    // One chunk per segment so a search citation lands on the exact line;
    // very long transcripts fall back to grouped chunks to bound storage.
    const chunks =
      parsed.segments.length <= 1500
        ? parsed.segments.map((s) => ({
            text: `${s.speaker ? `${s.speaker}: ` : ""}${s.text}`,
            startSec: s.startSec,
            endSec: s.endSec,
          }))
        : chunkSegmentsForAnalysis(parsed.segments, 1200).map((c) => ({
            text: c.text,
            startSec: c.startSec,
            endSec: c.endSec,
          }));
    // Content-addressed, not timestamp-addressed: pasting the same
    // transcript again (even in another format, or stored before this
    // dedupe existed) is one memory, not a second searchable copy.
    const fingerprint = sourceChunksFingerprint(chunks);
    const existing = scoped.find(
      (i) =>
        i.status === "ready" &&
        i.chunks.length > 0 &&
        i.dedupeKey.includes("::pasted-transcript-") &&
        (i.dedupeKey.endsWith(`::pasted-transcript-${fingerprint}`) ||
          sourceChunksFingerprint(i.chunks) === fingerprint),
    );
    if (existing) {
      const gainsCueEnds =
        chunks.some((c) => c.endSec != null) && !existing.chunks.some((c) => c.endSec != null);
      if (gainsCueEnds) {
        const upgraded = { ...existing, chunks };
        const upgradeSave = saveSourceMemory(
          items.map((i) => (i.id === existing.id ? upgraded : i)),
          storage,
        );
        if (!upgradeSave.saved) {
          return {
            text:
              `That transcript is already saved for this project, so I kept the one copy, ` +
              `but I could not update it with the cue end times — this device's storage is ` +
              `full or blocked. The saved copy is unchanged and still searchable.`,
            spoken:
              "That transcript was already saved, but I could not add its cue end times because storage is full or blocked. The saved copy is unchanged.",
          };
        }
        return {
          text:
            `That transcript is already saved for this project, so I kept one copy and ` +
            `updated it with the cue end times from this paste. It has ${existing.chunks.length} ` +
            `searchable section${existing.chunks.length === 1 ? "" : "s"} and pause timing is now measurable.${evictionNote(upgradeSave.evicted)}`,
          spoken: "That transcript was already saved. I kept one copy and added its cue end times.",
        };
      }
      return {
        text:
          `That transcript is already saved for this project, so I did not add a second copy. ` +
          `It has ${existing.chunks.length} searchable section${existing.chunks.length === 1 ? "" : "s"}. ` +
          `Ask me to search it, for example: search for "hook" in the transcript.`,
        spoken: "That transcript is already saved for this project, so I did not add a second copy.",
      };
    }
    const base = createSourceMemory({
      id: newId(),
      input: `pasted-transcript-${fingerprint}`,
      title: "Pasted transcript",
      scopeId,
    });
    const ready = completeIndexing(base, chunks);
    if (ready.status !== "ready") {
      return {
        text: `I could not read that transcript. ${ready.failureReason ?? ""} Paste it as SRT, WebVTT, or lines starting with timestamps like [0:12].`.trim(),
        spoken: "I could not read that transcript. Try pasting it with timestamps.",
      };
    }
    let stored = ready;
    let compactNote = "";
    let addSave = saveSourceMemory([...items, ready], storage);
    if (!addSave.saved) {
      // Device storage nearly full: one compact copy (grouped sections,
      // citations land on the section start) beats a false "added" receipt
      // for a transcript that would vanish on reload.
      const compactChunks = chunkSegmentsForAnalysis(parsed.segments, 1200).map((c) => ({
        text: c.text,
        startSec: c.startSec,
        endSec: c.endSec,
      }));
      const compact =
        compactChunks.length < chunks.length ? completeIndexing(base, compactChunks) : null;
      addSave =
        compact && compact.status === "ready"
          ? saveSourceMemory([...items, compact], storage)
          : { saved: false, evicted: [] };
      if (!compact || compact.status !== "ready" || !addSave.saved) {
        return {
          text:
            `I read that transcript (${stats.segmentCount} lines, about ${stats.wordCount} words) ` +
            `but could not save it to this device's memory — storage is full or blocked, so it is ` +
            `not searchable and would not survive a reload. Free some space, remove a saved ` +
            `source, or paste a shorter transcript, then try again.`,
          spoken:
            "I read that transcript but could not save it because this device's storage is full or blocked. It is not searchable yet.",
        };
      }
      stored = compact;
      compactNote =
        " Device storage was nearly full, so I stored it in compact sections; " +
        "search citations land on the start of the matching section.";
    }
    const duration = formatTranscriptTimestamp(stats.durationSec);
    const speakerNote = stats.speakers.length
      ? ` Speakers: ${stats.speakers.slice(0, 6).join(", ")}.`
      : "";
    const timeNote = parsed.timed
      ? ` It runs to ${duration ?? "an unknown end"}, and answers can cite the moment.`
      : " It has no timestamps, so answers cannot cite a moment yet.";
    return {
      text:
        `Transcript added to memory: ${stats.segmentCount} lines, about ${stats.wordCount} words, ` +
        `${stored.chunks.length} searchable section${stored.chunks.length === 1 ? "" : "s"}.${speakerNote}${timeNote}${compactNote}${evictionNote(addSave.evicted)} ` +
        `Ask me to search it, for example: search for "hook" in the transcript.`,
      spoken: `Transcript added to memory with ${stored.chunks.length} searchable sections.${addSave.evicted.length ? " The oldest saved source was dropped to make room." : ""} Ask me to search it any time.`,
    };
  }

  // Search stored sources/transcripts.
  const search = text.match(SEARCH_RE);
  if (search) {
    const query = search[1].trim();
    const hits = searchSourceMemory(items, scopeId, query);
    if (!hits.length) {
      const pending = scoped.filter((i) => i.status === "pending" || i.status === "indexing").length;
      const note = pending
        ? ` ${pending} saved source${pending === 1 ? " is" : "s are"} still queued and not searchable yet — paste a transcript to make one searchable now.`
        : scoped.length
          ? ""
          : " Nothing is saved in memory for this project yet — paste a link or a transcript to add one.";
      return {
        text: `No match for "${query}" in your saved sources.${note}`,
        spoken: `No match for ${query} in your saved sources.`,
      };
    }
    const lines = hits.map((h) => {
      const snippet = h.chunk.text.replace(/\s+/g, " ").slice(0, 220);
      return `• ${h.citation.label} — ${snippet}`;
    });
    return {
      text: `Found "${query}" in your saved sources:\n${lines.join("\n")}`,
      spoken: `Found ${hits.length} match${hits.length === 1 ? "" : "es"} for ${query}. The first is at ${hits[0].citation.label}.`,
    };
  }

  // List saved sources.
  if (LIST_RE.test(text)) {
    if (!scoped.length) {
      return {
        text: "No sources saved for this project yet. Paste a video, channel or page link to queue it, or paste a transcript to make it searchable straight away.",
        spoken: "No sources saved for this project yet. Paste a link or a transcript to add one.",
      };
    }
    const lines = scoped
      .slice(-10)
      .map((i) => `• ${kindLabel(i)} — ${sourceStatusSummary(i)}`);
    return {
      text: `Saved sources for this project:\n${lines.join("\n")}`,
      spoken: `You have ${scoped.length} saved source${scoped.length === 1 ? "" : "s"} for this project.`,
    };
  }

  // Forget the most recent source.
  if (FORGET_RE.test(text)) {
    const latest = scoped[scoped.length - 1];
    if (!latest) {
      return {
        text: "There is no saved source to forget for this project.",
        spoken: "There is no saved source to forget.",
      };
    }
    const { item, receipt } = removeSource(latest);
    const forgetSave = saveSourceMemory(
      items.map((i) => (i.id === item.id ? item : i)),
      storage,
    );
    if (!forgetSave.saved) {
      return storageFailureReply("remove that source");
    }
    return { text: receipt + evictionNote(forgetSave.evicted), spoken: receipt };
  }

  // Breakdown from stored evidence only: latest ready source in scope.
  if (BREAKDOWN_RE.test(text) && !URL_RE.test(text) && !PRODUCTION_RE.test(text)) {
    const ready = [...scoped].reverse().find((i) => i.status === "ready" && i.chunks.length);
    const breakdown = ready ? analyseTranscriptChunks(ready.chunks) : null;
    if (ready && breakdown) {
      return {
        text: formatTranscriptBreakdown(breakdown, ready.title),
        spoken: spokenBreakdownSummary(breakdown),
      };
    }
    const pending = scoped.filter((i) => i.status === "pending" || i.status === "indexing").length;
    return {
      text: pending
        ? `I cannot break that down honestly yet: ${pending} saved source${pending === 1 ? " is" : "s are"} still queued and unread. Paste its transcript and I will break down the hook, pacing and gaps from the stored lines straight away.`
        : "Nothing readable is saved for this project yet, so there is no transcript to break down. Paste a transcript and I will analyse its hook and pacing, or paste a link to queue it for reading.",
      spoken: pending
        ? "That source is still queued and unread, so I cannot break it down yet. Paste its transcript and I will."
        : "Nothing readable is saved yet. Paste a transcript and I will break it down.",
    };
  }

  // Pasted links: bare links, or an explicit remember/study/analyse ask.
  // Every link in the message is saved, not just the first; duplicates
  // (already saved, or repeated in this message) collapse to one item.
  const urlMatches = [...text.matchAll(new RegExp(URL_RE.source, "gi"))].map((m) =>
    m[0]
      .replace(/[.,;!?]+$/, "")
      .replace(/^www\./i, "https://www.")
      .replace(/^(youtube\.com|youtu\.be|tiktok\.com|instagram\.com)\//i, "https://$1/"),
  );
  if (urlMatches.length) {
    // What is left once the links and list/wrapper punctuation are gone:
    // a numbered or bulleted list of links, <url>, (url) and a message
    // that is one Markdown link are all bare pastes, not instructions.
    const singleMarkdownLink = /^\[[^\]]*\]\(\s*\S+\s*\)$/.test(text);
    const rest = singleMarkdownLink
      ? ""
      : text
          .replace(new RegExp(URL_RE.source, "gi"), "")
          .replace(/(^|\s)\d{1,3}[.)](?=\s|$)/g, "$1")
          .replace(/[\s,;•·\-–—<>()[\]]+/g, "")
          .trim();
    // Intent words count only outside the links themselves: the "watch"
    // in youtube.com/watch?v=… must not turn "make one like this" into
    // an analyse-and-save ask.
    const wordsOnly = text.replace(new RegExp(URL_RE.source, "gi"), " ");
    const explicit = REMEMBER_RE.test(wordsOnly) || ANALYSE_RE.test(wordsOnly);
    if (rest && !explicit) return null; // production request with a link: normal flow
    const MAX_LINKS_PER_MESSAGE = 10;
    const considered = urlMatches.slice(0, MAX_LINKS_PER_MESSAGE);
    const overflow = urlMatches.length - considered.length;
    const saved: SourceMemoryItem[] = [];
    const already: SourceMemoryItem[] = [];
    for (const url of considered) {
      const candidate = createSourceMemory({ id: newId(), input: url, scopeId });
      const duplicate = findDuplicate([...items, ...saved], candidate);
      if (duplicate) {
        if (!already.some((i) => i.id === duplicate.id)) already.push(duplicate);
      } else {
        saved.push(candidate);
      }
    }
    const linkSave = saved.length
      ? saveSourceMemory([...items, ...saved], storage)
      : { saved: true, evicted: [] as SourceMemoryItem[] };
    if (saved.length && !linkSave.saved) {
      const alreadyNote = already.length
        ? ` ${already.length} link${already.length === 1 ? " was" : "s were"} already saved and remain${already.length === 1 ? "s" : ""} in memory.`
        : "";
      return {
        text:
          `I could not save ${saved.length === 1 ? "that link" : `those ${saved.length} links`} ` +
          `to this device's memory — storage is full or blocked, so ${saved.length === 1 ? "it is" : "they are"} ` +
          `not queued to be read.${alreadyNote} Free some space or remove a saved source, then paste again.`,
        spoken:
          "I could not save that to this device's memory because storage is full or blocked. It is not queued.",
      };
    }
    const overflowNote = overflow
      ? ` ${overflow} more link${overflow === 1 ? " was" : "s were"} not saved (limit ${MAX_LINKS_PER_MESSAGE} per message) — paste ${overflow === 1 ? "it" : "them"} again to add ${overflow === 1 ? "it" : "them"}.`
      : "";
    if (urlMatches.length === 1 && already.length === 1 && !saved.length) {
      const duplicate = already[0];
      return {
        text: `That ${kindLabel(duplicate)} is already saved for this project. ${sourceStatusSummary(duplicate)}${
          duplicate.status === "pending"
            ? " Paste its transcript and I will make it searchable straight away."
            : ""
        }`,
        spoken: `That ${kindLabel(duplicate)} is already saved for this project.`,
      };
    }
    if (urlMatches.length === 1 && saved.length === 1) {
      const candidate = saved[0];
      return {
        text:
          `Saved that ${kindLabel(candidate)} to this project's memory, queued to be read. ` +
          `I have not read it yet, so I will not pretend to know what is in it. ` +
          `Paste its transcript and it becomes searchable immediately, with timestamp citations.${evictionNote(linkSave.evicted)}`,
        spoken: `Saved that ${kindLabel(candidate)}, queued to be read.${linkSave.evicted.length ? " The oldest saved source was dropped to make room." : ""} Paste its transcript to make it searchable now.`,
      };
    }
    const lines = [
      ...saved.map((i) => `• ${kindLabel(i)} — saved, queued to be read`),
      ...already.map((i) => `• ${kindLabel(i)} — already saved (${sourceStatusSummary(i)})`),
    ];
    const savedNote = saved.length
      ? `Saved ${saved.length} source${saved.length === 1 ? "" : "s"} to this project's memory, queued to be read. I have not read them yet, so I will not pretend to know what is in them. Paste a transcript and it becomes searchable immediately, with timestamp citations.`
      : "Nothing new to save — every link was already in this project's memory.";
    return {
      text: `${savedNote}\n${lines.join("\n")}${overflowNote}${evictionNote(linkSave.evicted)}`,
      spoken: saved.length
        ? `Saved ${saved.length} source${saved.length === 1 ? "" : "s"}, queued to be read.${already.length ? ` ${already.length} ${already.length === 1 ? "was" : "were"} already saved.` : ""}`
        : "Those links were already saved for this project.",
    };
  }

  return null;
}
