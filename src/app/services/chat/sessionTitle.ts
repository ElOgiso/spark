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

/** Marks are scoped owner+brand+session: switching owner/brand never
 * inherits or mutates another scope's titled/manual/in-flight state. */
export function titleMarkKey(scope: TitleScope): string {
  return `${scope.ownerId}:${scope.brandId}:${scope.sessionId}`;
}

/** After a superseding manual rename fails, React must reconcile to the
 * persisted winning title (repository cache), not stay default/stale.
 * A persisted non-default title stays titled+manual (auto must not
 * overwrite it); a still-default title clears marks for retry. */
export function reconcileTitleAfterFailure(cachedTitle: string | null | undefined): { syncTitle: string | null; titled: boolean; manual: boolean } {
  if (cachedTitle && !isDefaultSessionTitle(cachedTitle)) {
    return { syncTitle: cachedTitle, titled: true, manual: true };
  }
  return { syncTitle: cachedTitle ?? null, titled: false, manual: false };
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
    && !marks.titled.has(titleMarkKey(scope))
    && !marks.manual.has(titleMarkKey(scope))
    && !marks.inFlight.has(titleMarkKey(scope)));
}

/** Conditional persistence predicate: stored title must still be default. */
export function titleConditionHolds(storedTitle: string | null | undefined): boolean {
  return DEFAULT_TITLE_VALUES.includes(storedTitle ?? null) || isDefaultSessionTitle(storedTitle);
}
