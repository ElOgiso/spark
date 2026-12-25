// Inline memory control + file export for Super Spark chat.
//
// "Remember that…" already saved to workspace memory, but asking what Spark
// remembers, searching it, pinning or forgetting an item fell through to the
// model, which could invent an answer. These explicit commands answer from
// the real memoryItems state instead: list, search, pin/unpin, and forget
// with a confirmation gate (destructive). Export turns the current
// conversation (or memory) into a real downloadable file — the artifact/file
// capability Muse and Dot users expect — entirely on-device: no provider
// call, no credit spend, nothing uploaded.

export interface MemoryLike {
  id: string;
  text: string;
  type?: string;
  pinned?: boolean;
}

export type MemoryCommand =
  | { type: "list" }
  | { type: "search"; query: string }
  | { type: "forget"; query: string }
  | { type: "pin"; query: string; pinned: boolean }
  | { type: "confirm" }
  | { type: "cancel" };

const clean = (s: string) => s.trim().replace(/[.!?]+$/, "").trim();

export function parseMemoryCommand(raw: string): MemoryCommand | null {
  // Polite dressing counts too ("please show my memory", "can you forget
  // 2?", "search memory for hooks please"): without stripping it those
  // fell through to the model, which could invent a memory answer, and
  // "hooks please" searched for a word nobody saved. Forget still goes
  // through the caller's confirmation gate; dismissal stays dismissal.
  const text = raw.trim()
    .replace(/^(?:(?:can|could|would) you\s+|please\s+)/i, "")
    .replace(/,?\s+please[.!?]?$/i, "")
    .trim();
  const p = clean(text).toLowerCase();
  if (/^(?:confirm|yes,? forget(?: it)?|forget it,? confirm)$/.test(p)) return { type: "confirm" };
  if (/^(?:cancel|never ?mind|keep it|don'?t forget)$/.test(p)) return { type: "cancel" };
  if (/^(?:what do you remember(?: about me| about this brand| for this brand)?|show(?: me)? (?:your |my )?memory|show me what you remember(?: about me)?|list (?:your |my )?memory|show memory|memory list)$/.test(p)) {
    return { type: "list" };
  }
  const about = text.match(/^what do you remember about\s+(.+)$/i);
  if (about) return { type: "search", query: clean(about[1]) };
  const search = text.match(/^(?:search|find in) (?:your |my )?memory(?: for)?\s+(.+)$/i);
  if (search) return { type: "search", query: clean(search[1]) };
  // Forget: explicit memory wording, or "forget <thing>" that is not the
  // conversational "forget it/that/this" dismissal (settings cancel owns it).
  const forget = text.match(/^(?:forget|delete|remove)(?: from)? (?:your |my )?memory(?: about| of|:)?\s+(.+)$/i)
    || text.match(/^(?:delete|remove)\s+(.+?)\s+from (?:your |my )?memory[.!?]?$/i)
    || text.match(/^forget\s+(?!it\b|that\b|this\b)(.+)$/i);
  if (forget && (clean(forget[1]).length >= 2 || /^\d+$/.test(clean(forget[1])))) return { type: "forget", query: clean(forget[1]) };
  const pin = text.match(/^(pin|unpin)(?: in)? (?:your |my )?memory(?: about| of|:)?\s+(.+)$/i)
    || text.match(/^(pin|unpin)\s+(?:the\s+)?memory\s+(.+)$/i);
  if (pin) return { type: "pin", pinned: pin[1].toLowerCase() === "pin", query: clean(pin[2]) };
  return null;
}

// Keep Unicode letters/numbers: stripping to a-z tore names like
// "Adébáyọ̀" into fragments that could match the wrong memory.
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim();
const STOP = new Set(["the", "a", "an", "about", "that", "this", "memory", "rule", "please", "my", "your"]);

// Whole-word match (with simple plural tolerance): substring matching
// made "forget art" match "Start every video…" ahead of the art memory,
// so a destructive forget/pin could target the wrong item.
const wordMatches = (word: string, token: string) =>
  word === token || word === `${token}s` || word === `${token}es` || token === `${word}s` || token === `${word}es`;

/** Ranked matches: exact phrase first, then token overlap. Number query = list position. */
export function matchMemory(items: MemoryLike[], query: string): MemoryLike[] {
  const q = clean(query);
  const num = q.match(/^(?:#|number\s*)?(\d{1,3})$/i);
  if (num) {
    const item = items[Number(num[1]) - 1];
    return item ? [item] : [];
  }
  const nq = norm(q);
  if (!nq) return [];
  const exact = items.filter((i) => ` ${norm(i.text)} `.includes(` ${nq} `));
  if (exact.length) return exact;
  const tokens = nq.split(" ").filter((t) => t.length > 2 && !STOP.has(t));
  if (!tokens.length) return [];
  return items
    .map((item) => {
      const words = norm(item.text).split(" ");
      return { item, score: tokens.filter((t) => words.some((w) => wordMatches(w, t))).length };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.item);
}

export function formatMemoryList(items: MemoryLike[], query?: string): string {
  if (!items.length) {
    return query
      ? `Nothing in memory matches “${query}”. Say “remember that …” and I will save it for this brand.`
      : "Memory is empty for this brand. Say “remember that …” and I will save it here.";
  }
  const lines = items.map((i, idx) => `${idx + 1}. ${i.pinned ? "[pinned] " : ""}${i.text}`);
  const head = query
    ? `Memory matching “${query}” (${items.length}):`
    : `What I remember for this brand (${items.length}):`;
  return `${head}\n${lines.join("\n")}\nSay “forget 2”, “pin 1”, or “search memory for …” to manage these.`;
}

// Pending forget confirmation, scoped per user:brand like settings/plan.
const pendingKey = (scope: string) => `spark-memory-pending:${scope}`;
export function savePendingForget(scope: string, item: MemoryLike): void {
  try { localStorage.setItem(pendingKey(scope), JSON.stringify({ id: item.id, text: item.text })); } catch { /* private mode */ }
}
export function readPendingForget(scope: string): { id: string; text: string } | null {
  try {
    const raw = localStorage.getItem(pendingKey(scope));
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed?.id && parsed?.text ? parsed : null;
  } catch { return null; }
}
export function clearPendingForget(scope: string): void {
  try { localStorage.removeItem(pendingKey(scope)); } catch { /* ignore */ }
}

// --- Export ---------------------------------------------------------------

export interface ExportMessage { sender: string; text: string; timestamp?: string | Date }
export type ExportFormat = "md" | "txt" | "json";
export interface ExportCommand { target: "chat" | "memory"; format: ExportFormat }

export function parseExportCommand(raw: string): ExportCommand | null {
  const text = raw.trim();
  // Natural phrasings count too ("Export this chat.", "please export my
  // memory", "as a markdown file"); anything with extra destination or
  // purpose words still falls through to the model.
  const m = text.match(/^(?:(?:can|could|would) you\s+|please\s+)?(?:export|download|save)\s+(?:(?:this|the|my)\s+)?(chat|conversation|memory)(?:\s+as\s+(?:a\s+)?(markdown|md|text|txt|json)(?:\s+file)?)?(?:\s+please)?[.!?]?$/i);
  if (!m) return null;
  const f = (m[2] || "md").toLowerCase();
  return {
    target: m[1].toLowerCase() === "memory" ? "memory" : "chat",
    format: f === "markdown" ? "md" : f === "text" ? "txt" : (f as ExportFormat),
  };
}

const stamp = (d: Date) => d.toISOString().slice(0, 16).replace(/[:T]/g, "-");

export function buildChatExport(
  messages: ExportMessage[],
  format: ExportFormat,
  now = new Date(),
): { filename: string; mime: string; content: string; count: number } {
  const usable = messages.filter((m) => m.text?.trim() && m.text.trim() !== "Thinking…");
  const who = (s: string) => (s === "user" ? "You" : "Super Spark");
  const when = (m: ExportMessage) => {
    const d = m.timestamp ? new Date(m.timestamp) : null;
    return d && Number.isFinite(d.getTime()) ? d.toISOString() : "";
  };
  let content: string;
  if (format === "json") {
    content = JSON.stringify({
      exportedAt: now.toISOString(),
      app: "Spark",
      messages: usable.map((m) => ({ sender: who(m.sender), at: when(m) || null, text: m.text })),
    }, null, 2);
  } else if (format === "txt") {
    content = usable.map((m) => `${who(m.sender)}${when(m) ? ` (${when(m)})` : ""}:\n${m.text}`).join("\n\n") + "\n";
  } else {
    content = `# Spark conversation\n\nExported ${now.toISOString()}\n\n`
      + usable.map((m) => `## ${who(m.sender)}${when(m) ? ` · ${when(m)}` : ""}\n\n${m.text}`).join("\n\n") + "\n";
  }
  return {
    filename: `spark-chat-${stamp(now)}.${format}`,
    mime: format === "json" ? "application/json" : format === "md" ? "text/markdown" : "text/plain",
    content,
    count: usable.length,
  };
}

export function buildMemoryExport(
  items: MemoryLike[],
  format: ExportFormat,
  now = new Date(),
): { filename: string; mime: string; content: string; count: number } {
  let content: string;
  if (format === "json") {
    content = JSON.stringify({ exportedAt: now.toISOString(), app: "Spark", memory: items }, null, 2);
  } else if (format === "txt") {
    content = items.map((i, n) => `${n + 1}. ${i.pinned ? "[pinned] " : ""}${i.text}`).join("\n") + "\n";
  } else {
    content = `# Spark memory\n\nExported ${now.toISOString()}\n\n`
      + items.map((i) => `- ${i.pinned ? "**[pinned]** " : ""}${i.text}`).join("\n") + "\n";
  }
  return {
    filename: `spark-memory-${stamp(now)}.${format}`,
    mime: format === "json" ? "application/json" : format === "md" ? "text/markdown" : "text/plain",
    content,
    count: items.length,
  };
}
