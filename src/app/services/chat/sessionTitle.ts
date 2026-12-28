export const DEFAULT_SESSION_TITLE = "New Executive Session";
export const DEFAULT_TITLE_VALUES: (string | null)[] = [DEFAULT_SESSION_TITLE, "", null];

export function isDefaultSessionTitle(title: string | null | undefined): boolean {
  return !title || title.trim() === "" || title.trim() === DEFAULT_SESSION_TITLE;
}

/** Deterministic title from the first prompt, applied on every chat path. */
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

export interface TitleScope { ownerId: string; brandId: string; sessionId: string }

/** Scope must match desired + state scope before any title side effect. */
export function isValidTitleScope(key: string, desiredKey: string, stateKey: string, scope: TitleScope | null): scope is TitleScope {
  return Boolean(key && scope && desiredKey === key && stateKey === key);
}

/** Auto-title allowed only for the exact owner+brand+session, still default, unmarked. */
export function canAutoTitle(
  session: { id: string; userId?: string; brandId: string; title?: string | null } | null | undefined,
  scope: TitleScope,
  marks: { titled: ReadonlySet<string>; manual: ReadonlySet<string>; inFlight: ReadonlySet<string> },
): boolean {
  return Boolean(session
    && session.id === scope.sessionId
    && session.userId === scope.ownerId
    && session.brandId === scope.brandId
    && isDefaultSessionTitle(session.title)
    && !marks.titled.has(scope.sessionId)
    && !marks.manual.has(scope.sessionId)
    && !marks.inFlight.has(scope.sessionId));
}

/** Conditional persistence predicate: stored title must still be default. */
export function titleConditionHolds(storedTitle: string | null | undefined): boolean {
  return DEFAULT_TITLE_VALUES.includes(storedTitle ?? null) || isDefaultSessionTitle(storedTitle);
}
