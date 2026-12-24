import { getSupabaseClient } from './supabaseClient';

/**
 * Session token cache: getSession() before every runtime call added a
 * storage round-trip to the chat hot path. Reuse the token until 60s
 * before expiry; a 401 clears the cache and retries once, but only when
 * the refreshed token actually differs (never replay a request that may
 * already have been processed with the same credentials).
 */
interface CachedToken {
  token: string;
  /** Epoch milliseconds. */
  expiresAt: number;
}

let cached: CachedToken | null = null;
let inFlight: Promise<CachedToken | null> | null = null;

export function tokenUsable(entry: CachedToken | null, now = Date.now()): boolean {
  return Boolean(entry && entry.token && entry.expiresAt - 60_000 > now);
}

async function fetchToken(): Promise<CachedToken | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const session = (await client.auth.getSession())?.data.session;
  if (!session?.access_token) return null;
  return {
    token: session.access_token,
    expiresAt: session.expires_at ? session.expires_at * 1000 : Date.now() + 5 * 60_000,
  };
}

async function getToken(forceFresh = false): Promise<CachedToken | null> {
  if (!forceFresh && tokenUsable(cached)) return cached;
  if (!inFlight) {
    inFlight = fetchToken()
      .then((entry) => {
        cached = entry;
        return entry;
      })
      .catch(() => null)
      .finally(() => {
        inFlight = null;
      });
  }
  return inFlight;
}

/** Test hook / sign-out hygiene. */
export function clearRuntimeTokenCache(): void {
  cached = null;
}

/** Attach Spark's session only to our own runtime, never to a provider URL. */
export async function runtimeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const path = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  if (!path.startsWith('/api/runtime/') && !path.startsWith('/api/auth/')) return fetch(input, init);

  const attempt = async (token: string | undefined): Promise<Response> => {
    const headers = new Headers(input instanceof Request ? input.headers : undefined);
    new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return fetch(input, { ...init, headers });
  };

  const entry = await getToken();
  const response = await attempt(entry?.token);
  if (response.status !== 401 || !entry || input instanceof Request) return response;

  // Stale cached token: refresh once and retry only with a different token.
  cached = null;
  const fresh = await getToken(true);
  if (!fresh || fresh.token === entry.token) return response;
  return attempt(fresh.token);
}
