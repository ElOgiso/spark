const KEY = 'spark_youtube_oauth_pending_state_v1';
const TTL = 20 * 60 * 1000;
type StateStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Browser-side one-time state binding for same-tab Google OAuth navigation. */
export function rememberYouTubeOAuthState(storage: StateStore, state: string, now = Date.now()): void {
  if (!state.startsWith('spark_oauth_youtube_')) throw new Error('Invalid YouTube OAuth state.');
  storage.setItem(KEY, JSON.stringify({ state, issuedAt: now }));
}

/** Consume on exact match, preventing state substitution and replay. */
export function consumeYouTubeOAuthState(storage: StateStore, state: string, now = Date.now()): boolean {
  try {
    const raw = storage.getItem(KEY);
    if (!raw) return false;
    const record = JSON.parse(raw);
    const age = now - Number(record?.issuedAt);
    if (typeof record?.state !== 'string' || !Number.isFinite(age) || age < 0 || age > TTL) {
      storage.removeItem(KEY);
      return false;
    }
    if (record.state !== state) return false;
    storage.removeItem(KEY);
    return true;
  } catch { return false; }
}
