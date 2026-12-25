/**
 * Sentence-level voice queue for Super Spark chat replies.
 *
 * Text streams in as accumulated chunks; complete sentences are synthesised
 * (max 3 in flight) and played strictly in order, so first audio starts
 * after the first sentence instead of after the whole reply + whole TTS.
 * Playback checks mute at play time, and cancel() aborts in-flight
 * synthesis and stops playback immediately.
 */

const ABBREVIATIONS = new Set([
  "mr", "mrs", "ms", "dr", "prof", "sr", "jr", "st", "vs", "etc",
  "e.g", "i.e", "a.m", "p.m", "u.s", "u.k",
]);

const MIN_SENTENCE_CHARS = 12;

/**
 * A short complete sentence ("Done.", "Got it.", "Ready?") still counts:
 * holding it until the next sentence finishes delays first audio behind
 * text the user can already see, and merges it into a longer synthesis.
 * It must carry at least two letters, so list markers ("1.") and version
 * fragments ("v2.") never emit alone; abbreviations, single initials and
 * enumerations ("fig. 3") are guarded in firstSentenceEnd below.
 */
const MIN_SHORT_SENTENCE_LETTERS = 2;
const ENUMERATION_WORDS = new Set([
  "no", "fig", "vol", "ch", "p", "pp", "art", "sec", "approx", "est",
]);

/**
 * First-utterance clause split: when a reply opens with one long sentence,
 * waiting for its full stop delays first audio behind the whole sentence.
 * Once a clause boundary (comma/semicolon/colon/dash) sits at least this
 * far in and more text has arrived after it, the clause is spoken first
 * and the rest of the sentence follows as the next utterance. Only the
 * first emission of a reply may split this way; later sentences keep
 * natural sentence boundaries.
 */
const MIN_FIRST_CLAUSE_CHARS = 36;
const MIN_AFTER_CLAUSE_CHARS = 10;

export function firstClauseEnd(text: string): number {
  for (let i = MIN_FIRST_CLAUSE_CHARS; i < text.length; i++) {
    const ch = text[i];
    if (ch !== "," && ch !== ";" && ch !== ":" && ch !== "—") continue;
    // A colon inside a time or ratio (12:30, 16:9) is not a clause break.
    if (ch === ":" && /\d/.test(text[i - 1] || "") && /\d/.test(text[i + 1] || "")) continue;
    if (text.length - (i + 1) < MIN_AFTER_CLAUSE_CHARS) return -1;
    if (!/\s/.test(text[i + 1] || "")) continue;
    return i + 1;
  }
  return -1;
}

/**
 * Find the end index (exclusive) of the first complete sentence in `text`,
 * or -1 if none is complete yet. A sentence ends at [.!?…] (plus closing
 * quotes/brackets) followed by whitespace or end-of-text, is at least
 * MIN_SENTENCE_CHARS long (or a short sentence with enough letters, see
 * MIN_SHORT_SENTENCE_LETTERS), and is not an abbreviation or decimal point.
 * A substantive line (list item, heading, paragraph) also ends an
 * utterance at its newline: structured replies often carry no sentence
 * punctuation at all, so waiting for a full stop held every line back
 * until the stream ended and voice then synthesised the whole reply as
 * one long utterance, far behind the text already on screen. Short
 * lines ("Steps:") merge into the line after them instead of becoming
 * a fragment utterance, and a fenced code block is never split by line,
 * so spoken-text cleanup can still strip it whole.
 * When `flush` is true the whole remaining text counts as one sentence.
 */
export function firstSentenceEnd(text: string, flush = false): number {
  if (flush) return text.trim() ? text.length : -1;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\n") {
      const candidate = text.slice(0, i).trim();
      if (candidate.length < MIN_SENTENCE_CHARS) continue;
      if ((candidate.match(/[A-Za-z]/g)?.length ?? 0) < MIN_SHORT_SENTENCE_LETTERS) continue;
      // Inside a fenced code block (odd fence count) a newline is code,
      // not speech; the block boundary comes after its closing fence.
      if ((candidate.match(/```/g)?.length ?? 0) % 2 === 1) continue;
      // A hyphenated word split across lines continues on the next line.
      if (/[A-Za-z]-$/.test(candidate) && /^\s*[a-z]/.test(text.slice(i + 1))) continue;
      return i;
    }
    if (ch !== "." && ch !== "!" && ch !== "?" && ch !== "…") continue;
    // Decimal point between digits, e.g. 3.5
    if (ch === "." && /\d/.test(text[i - 1] || "") && /\d/.test(text[i + 1] || "")) continue;
    // Ellipsis written as "..." — only the last dot can end a sentence.
    if (ch === "." && text[i + 1] === ".") continue;
    let end = i + 1;
    while (end < text.length && "\"'”’)\\]]".includes(text[end])) end++;
    const next = text[end];
    if (next !== undefined && !/\s/.test(next)) continue;
    const candidate = text.slice(0, end).trim();
    if (candidate.length < MIN_SENTENCE_CHARS) {
      const letters = candidate.match(/[A-Za-z]/g)?.length ?? 0;
      if (letters < MIN_SHORT_SENTENCE_LETTERS) continue;
    }
    if (ch === ".") {
      const word = (candidate.match(/([A-Za-z](?:\.[A-Za-z])?|[A-Za-z]+)\.$/)?.[1] || "").toLowerCase();
      if (ABBREVIATIONS.has(word)) continue;
      // Single initial, e.g. "J. Smith said …" (word is lowercased above,
      // so this must test lowercase or the guard never fires).
      if (/^[a-z]$/.test(word)) continue;
      // Enumeration, e.g. "fig. 3" or "No. 5" — not a sentence end. A
      // standalone "No." with no digit after it still emits at once.
      if (ENUMERATION_WORDS.has(word) && /^\s*\d/.test(text.slice(end))) continue;
    }
    return end;
  }
  return -1;
}

/** Split a complete text into sentences (remainder flushed as last item). */
export function splitSentences(text: string): string[] {
  const sentences: string[] = [];
  let rest = text;
  for (;;) {
    const end = firstSentenceEnd(rest);
    if (end === -1) break;
    const sentence = rest.slice(0, end).trim();
    if (sentence) sentences.push(sentence);
    rest = rest.slice(end).replace(/^\s+/, "");
    if (!rest) return sentences;
  }
  const tail = rest.trim();
  if (tail) sentences.push(tail);
  return sentences;
}

/**
 * Incremental extractor fed with accumulated streamed text. Emits each
 * sentence once, as soon as it completes. If the accumulated text stops
 * extending what was seen before (a replaced reply), it stops emitting —
 * the caller decides what to do with the replacement.
 */
export class SentenceExtractor {
  private consumed = 0;
  private seen = "";
  readonly emitted: string[] = [];

  push(accumulated: string): string[] {
    if (!accumulated.startsWith(this.seen.slice(0, this.consumed))) return [];
    if (accumulated.length > this.seen.length) this.seen = accumulated;
    const fresh: string[] = [];
    for (;;) {
      const rest = this.seen.slice(this.consumed);
      let end = firstSentenceEnd(rest);
      if (this.emitted.length === 0) {
        // A fast chunk can deliver the whole long opening sentence at
        // once; clause-split it exactly as a slow stream would, or first
        // audio waits for synthesis of the full sentence.
        const clauseEnd = firstClauseEnd(rest);
        if (clauseEnd !== -1 && (end === -1 || clauseEnd < end)) end = clauseEnd;
      }
      if (end === -1) break;
      const sentence = rest.slice(0, end).trim();
      this.consumed += end;
      while (this.consumed < this.seen.length && /\s/.test(this.seen[this.consumed])) this.consumed++;
      if (sentence) {
        fresh.push(sentence);
        this.emitted.push(sentence);
      }
    }
    return fresh;
  }

  /** Emit whatever remains of the final text as one last sentence. */
  flush(finalText: string): string[] {
    if (!finalText.startsWith(this.seen.slice(0, this.consumed))) return [];
    const tail = finalText.slice(this.consumed).trim();
    this.consumed = finalText.length;
    this.seen = finalText;
    if (!tail) return [];
    // A non-streamed final reply reaches flush with nothing emitted:
    // clause-split a long opening sentence so first audio is not held
    // behind synthesis of the whole reply.
    if (this.emitted.length === 0) {
      const clauseEnd = firstClauseEnd(tail);
      if (clauseEnd !== -1) {
        const clause = tail.slice(0, clauseEnd).trim();
        const rest = tail.slice(clauseEnd).trim();
        if (clause && rest) {
          this.emitted.push(clause, rest);
          return [clause, rest];
        }
      }
    }
    this.emitted.push(tail);
    return [tail];
  }

  /** True when `finalText` still contains everything already emitted. */
  matchesFinal(finalText: string): boolean {
    return finalText.startsWith(this.seen.slice(0, this.consumed));
  }
}

/**
 * Sentences to enqueue from a streamed chunk, honouring live mute.
 * Extraction must advance even while muted: the caller used to skip
 * push() entirely when muted, so unmuting mid-reply emitted every
 * sentence from the start at once and voice restarted far behind the
 * text already on screen (plus a burst of parallel synthesis). Muted
 * sentences are consumed and dropped; only sentences completing after
 * an unmute are returned. The "Thinking…" placeholder is never
 * consumed or spoken.
 */
export function extractSentencesForVoice(
  extractor: SentenceExtractor,
  accumulated: string,
  muted: boolean,
): string[] {
  if (!accumulated || accumulated === "Thinking…") return [];
  const sentences = extractor.push(accumulated);
  return muted ? [] : sentences;
}

/**
 * Final-text tail to enqueue, honouring live mute the same way: a
 * muted flush still consumes the tail, so unmuting afterwards cannot
 * replay the whole reply behind its text.
 */
export function flushSentencesForVoice(
  extractor: SentenceExtractor,
  finalText: string,
  muted: boolean,
): string[] {
  const tail = extractor.flush(finalText);
  return muted ? [] : tail;
}

/**
 * Utterances for an instant (already-complete) reply: the first two
 * sentences, with a long opening sentence clause-split so first audio
 * starts after the opening clause instead of the whole sentence's
 * synthesis. Same spoken words, sooner first audio.
 */
export function instantSpeechChunks(text: string, maxSentences = 2): string[] {
  const sentences = splitSentences(text.replace(/\s*\n\s*/g, " ")).slice(0, maxSentences);
  if (!sentences.length) return [];
  const clauseEnd = firstClauseEnd(sentences[0]);
  if (clauseEnd === -1) return sentences;
  const clause = sentences[0].slice(0, clauseEnd).trim();
  const rest = sentences[0].slice(clauseEnd).trim();
  return [clause, ...(rest ? [rest] : []), ...sentences.slice(1)];
}

export interface VoiceAudioLike {
  play(): Promise<void>;
  pause(): void;
  onended: (() => void) | null;
  onplaying?: (() => void) | null;
  preload?: string;
  load?: () => void;
}

export interface VoiceQueueOptions {
  synthesize: (sentence: string, signal: AbortSignal) => Promise<string | null>;
  /** Read at play time, not enqueue time. */
  isMuted: () => boolean;
  createAudio?: (url: string) => VoiceAudioLike;
  onFirstAudio?: () => void;
  onSentenceStart?: (sentence: string) => void;
  maxInFlight?: number;
  cacheLimit?: number;
  /** Release a blob: object URL once nothing can play it again. */
  revokeObjectUrl?: (url: string) => void;
}

interface QueueItem {
  sentence: string;
  status: "pending" | "synthesizing" | "ready" | "playing" | "done" | "failed";
  url: string | null;
  controller: AbortController | null;
  /** Preloaded element for this sentence, created before its turn. */
  audio: VoiceAudioLike | null;
  /** True when awaiting another item's synthesis of the same sentence. */
  shared: boolean;
}

export class VoiceQueue {
  private items: QueueItem[] = [];
  private generation = 0;
  private playing = false;
  private currentAudio: VoiceAudioLike | null = null;
  private firstAudioFired = false;
  private readonly cache = new Map<string, string>();
  private readonly inFlightSynth = new Map<string, Promise<string | null>>();
  private readonly options: VoiceQueueOptions;

  constructor(options: VoiceQueueOptions) {
    this.options = options;
  }

  get active(): boolean {
    return this.items.some((item) => item.status !== "done" && item.status !== "failed");
  }

  enqueue(sentence: string): void {
    const trimmed = sentence.trim();
    if (!trimmed) return;
    // Muted when the sentence arrives: never synthesise it. Synthesis is
    // a provider call (and up to 3 run in parallel against the same
    // connection the text stream needs), so a muted reply was paying
    // full TTS for every sentence only to drop the audio at play time.
    // Sentences arriving after an unmute enqueue and speak as before;
    // text and animation are untouched either way.
    if (this.options.isMuted()) return;
    this.pruneFinished();
    if (!this.active) this.firstAudioFired = false;
    this.items.push({ sentence: trimmed, status: "pending", url: null, controller: null, shared: false, audio: null });
    this.pump();
  }

  /** Stop playback, abort in-flight synthesis, drop everything queued. */
  cancel(): void {
    const droppedUrls = this.items.map((item) => item.url).filter((url): url is string => Boolean(url));
    this.generation++;
    this.inFlightSynth.clear();
    for (const item of this.items) {
      item.controller?.abort();
      if (item.audio && item.audio !== this.currentAudio) {
        try { item.audio.pause(); } catch { /* never started */ }
        item.audio.onended = null;
        item.audio = null;
      }
    }
    this.items = [];
    this.playing = false;
    if (this.currentAudio) {
      try { this.currentAudio.pause(); } catch { /* already stopped */ }
      this.currentAudio.onended = null;
      this.currentAudio = null;
    }
    // Cached audio stays for reuse; anything dropped that the cache no
    // longer holds can never play again, so release its blob now.
    for (const url of droppedUrls) this.maybeRelease(url);
  }

  /**
   * Drop the finished prefix. Items were never removed, so a long chat
   * session retained every sentence and audio URL it had ever spoken
   * and every pump/play scan walked all of them again.
   */
  private pruneFinished(): void {
    while (this.items.length && (this.items[0].status === "done" || this.items[0].status === "failed")) {
      this.items.shift();
    }
  }

  /**
   * Revoke a blob: URL once it is neither cached for reuse nor still
   * queued/playing. Chat synthesis returns object URLs; evicting one
   * from the cache without revoking pinned its audio blob for the
   * whole session. Data URLs and remote URLs need no release.
   */
  private maybeRelease(url: string | null): void {
    if (!url || !url.startsWith("blob:")) return;
    for (const cached of this.cache.values()) if (cached === url) return;
    if (this.items.some((item) => item.url === url && item.status !== "done" && item.status !== "failed")) return;
    const revoke = this.options.revokeObjectUrl
      ?? (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function"
        ? (u: string) => URL.revokeObjectURL(u)
        : undefined);
    try { revoke?.(url); } catch { /* already released */ }
  }

  private pump(): void {
    this.pruneFinished();
    const maxInFlight = this.options.maxInFlight ?? 3;
    let inFlight = this.items.filter((item) => item.status === "synthesizing" && !item.shared).length;
    for (const item of this.items) {
      if (item.status !== "pending") continue;
      const cached = this.cache.get(item.sentence);
      if (cached) {
        item.url = cached;
        item.status = "ready";
        continue;
      }
      const shared = this.inFlightSynth.get(item.sentence);
      if (!shared && inFlight >= maxInFlight) break;
      // Muted while this sentence waited for a synthesis slot: skip it
      // instead of starting a provider call whose audio playNext would
      // only drop. Already in-flight synthesis is left to the play-time
      // mute check, which cancels the queue when its audio lands.
      if (!shared && this.options.isMuted()) {
        item.status = "failed";
        continue;
      }
      item.status = "synthesizing";
      item.shared = Boolean(shared);
      const generation = this.generation;
      let synthesis: Promise<string | null>;
      if (shared) {
        synthesis = shared;
      } else {
        inFlight++;
        const controller = new AbortController();
        item.controller = controller;
        synthesis = this.options.synthesize(item.sentence, controller.signal);
        this.inFlightSynth.set(item.sentence, synthesis);
        const clear = () => {
          if (this.inFlightSynth.get(item.sentence) === synthesis) this.inFlightSynth.delete(item.sentence);
        };
        synthesis.then(clear, clear);
      }
      synthesis
        .then((url) => {
          if (generation !== this.generation) {
            // Cancelled while synthesising: this audio will never be
            // cached or played. The non-shared item owns the release;
            // shared waiters resolve with the same URL.
            if (!item.shared) this.maybeRelease(url);
            return;
          }
          item.controller = null;
          if (url) {
            item.url = url;
            item.status = "ready";
            this.remember(item.sentence, url);
          } else {
            item.status = "failed";
          }
        })
        .catch(() => {
          if (generation !== this.generation) return;
          item.controller = null;
          item.status = "failed";
        })
        .finally(() => {
          if (generation !== this.generation) return;
          this.pump();
          this.playNext();
        });
    }
    this.pruneFinished();
    this.prepareNext();
    this.playNext();
  }

  /**
   * Create and load the next ready sentence's audio element while the
   * current one is still playing. Without this the element is only
   * created after the previous sentence ends, so MP3 decode of the
   * blob/data URL starts then and inserts a gap between sentences,
   * drifting voice behind the text already shown.
   */
  private prepareNext(): void {
    if (!this.playing) return;
    const next = this.items.find(
      (item) => item.status === "ready" && item.url && !item.audio,
    );
    if (!next || !next.url) return;
    const createAudio = this.options.createAudio ?? ((url: string) => new Audio(url) as VoiceAudioLike);
    try {
      const audio = createAudio(next.url);
      audio.preload = "auto";
      audio.load?.();
      next.audio = audio;
    } catch { /* playNext creates a fresh element as before */ }
  }

  private remember(sentence: string, url: string): void {
    const limit = this.options.cacheLimit ?? 50;
    this.cache.delete(sentence);
    this.cache.set(sentence, url);
    while (this.cache.size > limit) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      const evictedUrl = this.cache.get(oldest) ?? null;
      this.cache.delete(oldest);
      // If a queued/playing repeat still needs this audio, release is
      // deferred until that item finishes or is cancelled.
      this.maybeRelease(evictedUrl);
    }
  }

  private playNext(): void {
    if (this.playing) return;
    const head = this.items.find((item) => item.status !== "done" && item.status !== "failed");
    if (!head || head.status !== "ready" || !head.url) return;
    if (this.options.isMuted()) {
      // Muted at play time: drop queued speech, keep text untouched.
      this.cancel();
      return;
    }
    const generation = this.generation;
    head.status = "playing";
    this.playing = true;
    const createAudio = this.options.createAudio ?? ((url: string) => new Audio(url) as VoiceAudioLike);
    const audio = head.audio ?? createAudio(head.url);
    head.audio = null;
    this.currentAudio = audio;
    const advance = () => {
      if (generation !== this.generation) return;
      head.status = "done";
      this.maybeRelease(head.url);
      this.playing = false;
      if (this.currentAudio === audio) this.currentAudio = null;
      this.pump();
    };
    audio.onended = advance;
    let started = false;
    const markStarted = () => {
      if (started || generation !== this.generation) return;
      started = true;
      this.options.onSentenceStart?.(head.sentence);
      if (!this.firstAudioFired) {
        this.firstAudioFired = true;
        this.options.onFirstAudio?.();
      }
    };
    if ("onplaying" in audio) audio.onplaying = markStarted;
    this.prepareNext();
    audio.play().then(
      // Some players never fire onplaying; a resolved play() still starts
      // the sentence, so text/animation sync fires exactly once either way.
      () => markStarted(),
      () => advance(),
    );
  }
}
