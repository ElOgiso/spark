export const DEFAULT_SESSION_TITLE = "New Executive Session";

export function isDefaultSessionTitle(title: string | null | undefined): boolean {
  return !title || title.trim() === "" || title.trim() === DEFAULT_SESSION_TITLE;
}

/**
 * Deterministic title from the first prompt, applied on every chat path.
 * Focused-card commands (credits, settings, generation gate) return before
 * the general-AI path that used to be the only place a session was titled,
 * so used sessions kept the default title and the list filled with
 * indistinguishable duplicates.
 */
export function provisionalSessionTitle(prompt: string): string | null {
  const cleaned = prompt
    .replace(/\[\[[^\]]*\]\]/g, " ")
    .replace(/[*_`#>]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return null;
  if (cleaned.length <= 48) return cleaned;
  const cut = cleaned.slice(0, 48);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 24 ? cut.slice(0, lastSpace) : cut).trim()}…`;
}

/** An untouched default session can be reused instead of persisting another empty one. */
export function isReusableEmptySession(
  session: { title?: string | null } | null | undefined,
  messageCount: number,
  historyReady: boolean,
): boolean {
  return Boolean(session) && historyReady && messageCount === 0 && isDefaultSessionTitle(session?.title);
}
