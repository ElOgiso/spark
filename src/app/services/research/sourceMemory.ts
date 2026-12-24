/**
 * Source memory core for Super Spark chat.
 *
 * A pasted source (video / channel / link / file) becomes a memory item
 * scoped to one channel or project. This module is pure and additive:
 * it owns classification, dedupe, the indexing lifecycle, citations,
 * search over indexed chunks and removal receipts. It never claims a
 * source is indexed ("ready") without evidence chunks, and it keeps
 * own-channel (OAuth) sources distinct from reference-study sources.
 */

export type SourceKind =
  | "youtube-video"
  | "youtube-channel"
  | "tiktok-video"
  | "instagram-post"
  | "web-link"
  | "file";

export type SourceOwnership = "own" | "reference";
export type SourceStatus = "pending" | "indexing" | "ready" | "failed" | "removed";

export interface SourceChunk {
  text: string;
  /** Seconds into the source, when known. Never invented. */
  startSec: number | null;
  /**
   * End of this section in seconds, only when the source supplied one
   * (SRT/WebVTT cues). Absent/null for older stored chunks and for plain
   * timestamped lines, whose end is unknown — never inferred.
   */
  endSec?: number | null;
}

export interface SourceMemoryItem {
  id: string;
  kind: SourceKind;
  ownership: SourceOwnership;
  /** Channel or project this memory belongs to. */
  scopeId: string;
  title: string;
  url: string | null;
  dedupeKey: string;
  status: SourceStatus;
  chunks: SourceChunk[];
  failureReason: string | null;
  addedAt: string;
  indexedAt: string | null;
}

export interface SourceCitation {
  sourceId: string;
  url: string | null;
  startSec: number | null;
  label: string;
}

const YT_ID = /^[A-Za-z0-9_-]{11}$/;

export function classifySource(input: string): { kind: SourceKind; canonical: string } {
  const raw = String(input ?? "").trim();
  let url: URL | null = null;
  try {
    url = new URL(raw);
  } catch {
    return { kind: "file", canonical: raw.toLowerCase() };
  }
  const host = url.hostname.replace(/^www\./, "").toLowerCase();
  const path = url.pathname;

  if (host === "youtu.be") {
    const id = path.slice(1);
    if (YT_ID.test(id)) return { kind: "youtube-video", canonical: `youtube:video:${id}` };
  }
  if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
    const v = url.searchParams.get("v");
    if (v && YT_ID.test(v)) return { kind: "youtube-video", canonical: `youtube:video:${v}` };
    const shorts = path.match(/^\/shorts\/([A-Za-z0-9_-]{11})/);
    if (shorts) return { kind: "youtube-video", canonical: `youtube:video:${shorts[1]}` };
    const channel = path.match(/^\/(channel\/[\w-]+|@[\w.-]+|c\/[\w.-]+|user\/[\w.-]+)/);
    if (channel) {
      return { kind: "youtube-channel", canonical: `youtube:channel:${channel[1].toLowerCase()}` };
    }
  }
  if (host.endsWith("tiktok.com")) {
    const video = path.match(/\/video\/(\d+)/);
    if (video) return { kind: "tiktok-video", canonical: `tiktok:video:${video[1]}` };
  }
  if (host.endsWith("instagram.com")) {
    const post = path.match(/^\/(p|reel|reels)\/([\w-]+)/);
    if (post) return { kind: "instagram-post", canonical: `instagram:${post[2]}` };
  }
  // Web link: strip tracking params so the same page dedupes.
  for (const p of [...url.searchParams.keys()]) {
    if (/^(utm_|fbclid|gclid|si$|feature$)/.test(p)) url.searchParams.delete(p);
  }
  url.hash = "";
  return { kind: "web-link", canonical: url.toString().replace(/\/$/, "") };
}

export function createSourceMemory(args: {
  id: string;
  input: string;
  title?: string;
  scopeId: string;
  ownership?: SourceOwnership;
  now?: string;
}): SourceMemoryItem {
  const { kind, canonical } = classifySource(args.input);
  const isUrl = /^https?:\/\//i.test(args.input.trim());
  return {
    id: args.id,
    kind,
    ownership: args.ownership ?? "reference",
    scopeId: args.scopeId,
    title: args.title?.trim() || canonical,
    url: isUrl ? args.input.trim() : null,
    dedupeKey: `${args.scopeId}::${canonical}`,
    status: "pending",
    chunks: [],
    failureReason: null,
    addedAt: args.now ?? new Date().toISOString(),
    indexedAt: null,
  };
}

/**
 * Stable content fingerprint for indexed chunks, so the same transcript
 * pasted again is recognised as the same memory instead of a second copy.
 * Whitespace and case do not make a new transcript; the words, their order
 * and their start moments do. Cue end times are excluded, so the same
 * transcript pasted as SRT and as plain timestamped lines still matches.
 */
export function sourceChunksFingerprint(chunks: SourceChunk[]): string {
  const normalised = chunks
    .map(
      (c) =>
        `${c.startSec === null ? "" : Math.round(c.startSec * 1000)}:${c.text
          .toLowerCase()
          .replace(/\s+/g, " ")
          .trim()}`,
    )
    .join("\n");
  // cyrb53 with two seeds: a 106-bit-ish fingerprint, no crypto needed.
  const hash = (seed: number): string => {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < normalised.length; i++) {
      const ch = normalised.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
  };
  return `${hash(0)}${hash(1)}`;
}

/** Same source pasted twice into the same scope is one memory, not two. */
export function findDuplicate(
  items: SourceMemoryItem[],
  candidate: SourceMemoryItem,
): SourceMemoryItem | null {
  return (
    items.find((i) => i.dedupeKey === candidate.dedupeKey && i.status !== "removed") ?? null
  );
}

export function beginIndexing(item: SourceMemoryItem): SourceMemoryItem {
  if (item.status === "removed") throw new Error("removed source cannot be indexed");
  return { ...item, status: "indexing", failureReason: null };
}

/**
 * Honest receipt: ready only with at least one non-empty evidence chunk.
 * Zero chunks is a failure with a reason, never a false "indexed".
 */
export function completeIndexing(
  item: SourceMemoryItem,
  chunks: SourceChunk[],
  now?: string,
): SourceMemoryItem {
  const usable = chunks.filter((c) => c.text.trim().length > 0);
  if (usable.length === 0) {
    return {
      ...item,
      status: "failed",
      chunks: [],
      indexedAt: null,
      failureReason: "No readable content was extracted from this source.",
    };
  }
  return {
    ...item,
    status: "ready",
    chunks: usable,
    failureReason: null,
    indexedAt: now ?? new Date().toISOString(),
  };
}

export function failIndexing(item: SourceMemoryItem, reason: string): SourceMemoryItem {
  return { ...item, status: "failed", indexedAt: null, failureReason: reason };
}

/** Removal drops chunks immediately; the receipt states what was removed. */
export function removeSource(item: SourceMemoryItem): {
  item: SourceMemoryItem;
  receipt: string;
} {
  const removed = { ...item, status: "removed" as SourceStatus, chunks: [] };
  return {
    item: removed,
    receipt: `Removed "${item.title}" from memory (${item.chunks.length} indexed section${item.chunks.length === 1 ? "" : "s"} deleted).`,
  };
}

export function formatTimestamp(startSec: number | null): string | null {
  if (startSec === null || !Number.isFinite(startSec) || startSec < 0) return null;
  const s = Math.floor(startSec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

export function citationFor(item: SourceMemoryItem, chunk: SourceChunk): SourceCitation {
  const ts = formatTimestamp(chunk.startSec);
  return {
    sourceId: item.id,
    url: item.url,
    startSec: chunk.startSec,
    label: ts ? `${item.title} · ${ts}` : item.title,
  };
}

export interface SourceSearchHit {
  item: SourceMemoryItem;
  chunk: SourceChunk;
  citation: SourceCitation;
}

/** Search only ready sources in scope; pending/failed/removed never answer. */
export function searchSourceMemory(
  items: SourceMemoryItem[],
  scopeId: string,
  query: string,
  limit = 5,
): SourceSearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hits: SourceSearchHit[] = [];
  // Legacy duplicates (same transcript stored twice before content dedupe)
  // must not answer twice with the identical line at the identical moment.
  const seen = new Set<string>();
  for (const item of items) {
    if (item.scopeId !== scopeId || item.status !== "ready") continue;
    for (const chunk of item.chunks) {
      const key = `${chunk.startSec ?? ""}:${chunk.text.toLowerCase().replace(/\s+/g, " ").trim()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (chunk.text.toLowerCase().includes(q)) {
        hits.push({ item, chunk, citation: citationFor(item, chunk) });
        if (hits.length >= limit) return hits;
      }
    }
  }
  return hits;
}

/** One-line honest status for the inline chat card / voice summary. */
export function sourceStatusSummary(item: SourceMemoryItem): string {
  switch (item.status) {
    case "pending":
      return `"${item.title}" is queued to be added to memory.`;
    case "indexing":
      return `Reading "${item.title}" now.`;
    case "ready":
      return `"${item.title}" is in memory with ${item.chunks.length} searchable section${item.chunks.length === 1 ? "" : "s"}.`;
    case "failed":
      return `I could not add "${item.title}" to memory. ${item.failureReason ?? ""}`.trim();
    case "removed":
      return `"${item.title}" has been removed from memory.`;
  }
}
