/**
 * Fast-path guards for Super Spark chat voice synthesis.
 *
 * Chat TTS used to have no timeout at all: generateSuperSparkVoice walks a
 * sequential fallback chain (OpenAI direct x3 models, server proxy x2,
 * Gemini SDK/REST/proxy), so one hung request blocked the voice queue head
 * indefinitely — text was already on screen while voice never arrived, and
 * the full-reply fallback kept the turn marked "sending". These helpers cap
 * each attempt and the whole chain for chat only; production voiceover keeps
 * its existing uncapped behaviour and data-URL results.
 */

/** One synthesis attempt may take at most this long in chat. */
export const CHAT_TTS_ATTEMPT_MS = 8_000;
/** The whole chat fallback chain may take at most this long. */
export const CHAT_TTS_BUDGET_MS = 15_000;

/**
 * Per-attempt cap scaled to the text being spoken. The flat 8s cap meant a
 * hung primary provider held first audio for the full 8s even for the short
 * opening clause the queue speaks first (~46 chars), although synthesising
 * that little text legitimately takes far less; the fallback that might
 * answer quickly only started afterwards. Short text now gives up on a hung
 * attempt sooner and lets the next fallback try inside the same 15s budget,
 * while long sentences keep the full 8s cap they may genuinely need.
 */
export function chatVoiceAttemptMs(textLength: number): number {
  const chars = Number.isFinite(textLength) ? Math.max(0, textLength) : 0;
  return Math.min(CHAT_TTS_ATTEMPT_MS, Math.round(4_000 + chars * 12));
}

// Only a handful of entities were decoded, so a reply carrying
// "It&#8217;s ready &mdash; press play&hellip;" reached TTS verbatim and
// voice read out hashes and entity names behind text already on screen.
// Decode numeric (decimal/hex) entities and the named ones replies
// actually carry; an unknown name stays as written, and an invalid or
// control code point becomes a pause instead of spoken noise. Decoding
// runs where the old replaces ran, after tag stripping, so an encoded
// "&lt;strong&gt;" still speaks as literal text, never as markup, and a
// decoded emoji is still stripped by the pictograph pass below.
const NAMED_ENTITIES: Record<string, string> = {
  nbsp: " ", amp: "&", quot: '"', apos: "'", lt: "<", gt: ">",
  rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", sbquo: "‚", bdquo: "„",
  mdash: "—", ndash: "–", hellip: "…", middot: "·", bull: "•",
  copy: "©", reg: "®", trade: "™", deg: "°", plusmn: "±",
  times: "×", divide: "÷", frac12: "½", frac14: "¼", frac34: "¾",
  euro: "€", pound: "£", yen: "¥", cent: "¢",
  laquo: "«", raquo: "»", iexcl: "¡", iquest: "¿",
  eacute: "é", egrave: "è", agrave: "à", ccedil: "ç", ntilde: "ñ",
  ouml: "ö", uuml: "ü", auml: "ä", szlig: "ß",
};

function decodeChatEntity(entity: string, body: string): string {
  if (body.startsWith("#")) {
    const hex = body[1] === "x" || body[1] === "X";
    const code = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
    if (!Number.isFinite(code) || code < 0x20 || code > 0x10ffff
      || (code >= 0xd800 && code <= 0xdfff) || code === 0x7f) return " ";
    return String.fromCodePoint(code);
  }
  return NAMED_ENTITIES[body.toLowerCase()] ?? entity;
}

/**
 * Spoken form of a chat sentence. Replies are written for the screen:
 * Markdown links, bare URLs (including harvested preview links flushed
 * into the queue), emoji, table pipes and list markers were sent to TTS
 * verbatim, so synthesis input and audio both ran long while voice
 * read out addresses and symbols behind text already shown. Chat voice
 * speaks the words only; the link itself stays on screen. A sentence
 * that is only a URL cleans to empty and is skipped without a provider
 * call. Production voiceover does not use this.
 */
export function chatSpokenText(text: string): string {
  // Drop the address but keep the sentence punctuation that followed it,
  // so "Go to https://…, then save." keeps its pause.
  const dropUrl = (url: string): string => {
    const trailing = url.match(/[,.!?;:]+$/)?.[0] ?? "";
    return trailing ? ` ${trailing}` : " ";
  };
  return text
    .replace(/```[\s\S]*?```/g, " ")
    // Inline HTML in a reply ("Use <strong>this</strong> plan") was read
    // out as tag names, and entities ("fish &amp; chips") as symbols,
    // holding voice behind the text on screen. Keep the words inside
    // the tags; a comparison ("5 < 10") is not a tag and survives.
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<br\s*\/?>/gi, ", ")
    .replace(/<\/?[A-Za-z][^>]*>/g, " ")
    .replace(/&(#(?:x|X)?[0-9a-fA-F]+|[A-Za-z][A-Za-z0-9]*);/g, decodeChatEntity)
    // Arrows are navigation, not words: "Settings -> Voice" speaks as
    // a pause between the two places, not "dash greater than".
    .replace(/\s*(?:->|=>|→|➜|⟶)\s*/g, ", ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    // Reference-style links ("[the guide][1]" plus its "[1]: https://…"
    // definition) kept their brackets and label, so voice read them out
    // behind the words on screen. Keep the link text, drop the rest.
    .replace(/^\s*\[[^\]]+\]:\s*\S+(?:\s+["'][^"']*["'])?\s*$/gm, " ")
    .replace(/!\[([^\]]*)\]\[[^\]]*\]/g, "$1")
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1")
    .replace(/https?:\/\/\S+/gi, dropUrl)
    .replace(/\bwww\.\S+/gi, dropUrl)
    // A bare domain with no scheme or www ("youtube.com/watch?v=…",
    // "spark-media-os-….vercel.app") was read out in full, query string
    // and all, lengthening synthesis and audio behind text already on
    // screen. Drop it like any other address; the link stays visible.
    // The lookbehind keeps email addresses ("hello@sparkstudios.com")
    // and path fragments intact, and the TLD list keeps filenames
    // ("cut_final_v2.mp4"), decimals and abbreviations spoken as before.
    .replace(
      /(?<![\w@./-])(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+(?:com|app|ng|io|ai|co|net|org|dev|site|online|me|tv|xyz|info|biz|store|tech|live|studio|media|link|page|world|today|agency|digital|network|solutions|company|group|global|pro|fm|gg|to|ly|be)(?:[/?#]\S*)?/gi,
      dropUrl,
    )
    .replace(/`([^`]*)`/g, "$1")
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/#(?=[A-Za-z])/g, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*(?:[-*•]|\d{1,3}[.)])\s+/gm, "")
    .replace(/^\s*\|?[\s:|-]+\|?\s*$/gm, " ")
    .replace(/\|/g, " ")
    .replace(/~~(\S(?:[^~]*\S)?)~~/g, "$1")
    .replace(/\*\*(\S(?:[^*]*\S)?)\*\*/g, "$1")
    .replace(/__(\S(?:[^_]*\S)?)__/g, "$1")
    .replace(/\*(\S(?:[^*\n]*\S)?)\*/g, "$1")
    .replace(/\p{Extended_Pictographic}/gu, " ")
    .replace(/[\u200d\ufe0f]/g, "")
    .replace(/\s+/g, " ")
    .replace(/\s+([,.!?;:])/g, "$1")
    .replace(/[:;,]+([.!?])/g, "$1")
    .replace(/^[,;:]\s*/, "")
    .trim();
}

export interface VoiceDeadline {
  remainingMs: () => number;
  expired: () => boolean;
}

export function createVoiceDeadline(
  budgetMs: number = CHAT_TTS_BUDGET_MS,
  now: () => number = () => Date.now(),
): VoiceDeadline {
  const startedAt = now();
  return {
    remainingMs: () => Math.max(0, budgetMs - (now() - startedAt)),
    expired: () => now() - startedAt >= budgetMs,
  };
}

/** True when another fallback attempt is still worth starting. */
export function shouldAttemptVoice(
  parentSignal?: AbortSignal,
  deadline?: VoiceDeadline,
): boolean {
  if (parentSignal?.aborted) return false;
  if (deadline?.expired()) return false;
  return true;
}

export interface VoiceAttempt {
  signal: AbortSignal;
  /** True when this attempt was cut by its own timeout, not the caller. */
  timedOut: () => boolean;
  cleanup: () => void;
}

/**
 * Signal for one synthesis attempt: aborts when the caller aborts (mute /
 * new turn) or when the per-attempt cap / remaining budget runs out,
 * whichever comes first. Without a deadline the parent signal passes
 * through unchanged (production path).
 */
export function voiceAttemptSignal(
  parentSignal?: AbortSignal,
  deadline?: VoiceDeadline,
  attemptMs: number = CHAT_TTS_ATTEMPT_MS,
): VoiceAttempt {
  if (!deadline) {
    return {
      signal: parentSignal ?? new AbortController().signal,
      timedOut: () => false,
      cleanup: () => {},
    };
  }
  const controller = new AbortController();
  let timedOut = false;
  if (parentSignal?.aborted || deadline.expired()) {
    controller.abort();
    return { signal: controller.signal, timedOut: () => false, cleanup: () => {} };
  }
  const onParentAbort = () => controller.abort();
  parentSignal?.addEventListener("abort", onParentAbort, { once: true });
  const waitMs = Math.min(attemptMs, deadline.remainingMs());
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, waitMs);
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      parentSignal?.removeEventListener("abort", onParentAbort);
    },
  };
}

export interface BlobUrlDeps {
  createObjectURL?: (blob: Blob) => string;
  readAsDataUrl?: (blob: Blob) => Promise<string | null>;
}

function defaultReadAsDataUrl(blob: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

/**
 * Playable URL for synthesized audio. Chat prefers an object URL: the old
 * FileReader base64 round-trip inflated every sentence by a third and made
 * the audio element decode base64 before first sound. Production keeps
 * data URLs, which survive being stored with the asset.
 */
export async function blobToPlayableUrl(
  blob: Blob,
  preferObjectUrl: boolean,
  deps: BlobUrlDeps = {},
): Promise<string | null> {
  if (preferObjectUrl) {
    const create = deps.createObjectURL
      ?? (typeof URL !== "undefined" && typeof URL.createObjectURL === "function"
        ? (b: Blob) => URL.createObjectURL(b)
        : undefined);
    if (create) {
      try {
        return create(blob);
      } catch {
        /* fall through to data URL */
      }
    }
  }
  return (deps.readAsDataUrl ?? defaultReadAsDataUrl)(blob);
}
