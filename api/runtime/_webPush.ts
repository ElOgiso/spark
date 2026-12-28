import {
  createCipheriv,
  createECDH,
  createHmac,
  createPrivateKey,
  randomBytes,
  sign,
} from "node:crypto";

/**
 * Web Push sender (RFC 8291 aes128gcm + RFC 8292 VAPID), no dependency.
 * The VAPID private key comes from the server environment only.
 */

export type PushSubscriptionRow = {
  endpoint: string;
  p256dh: string;
  auth_key: string;
};


/**
 * SSRF hardening (DOT 2026-12-27): endpoint URLs come from DB rows any
 * authenticated user can insert under own-row RLS, so an https:// prefix
 * proves nothing. Only known Web Push provider origins may be fetched:
 * FCM (Chrome/Chromium), Mozilla autopush (Firefox), Apple (*.push.apple.com,
 * Safari) and WNS (*.notify.windows.com, Edge). Everything else — IP
 * literals, private/loopback names, credentials, fragments, non-443 ports,
 * punycode labels, lookalike suffixes — is rejected before any fetch.
 * Redirects are refused (redirect:"error") so a provider URL can never
 * bounce the server at an internal target.
 */
export const MAX_PUSH_PAYLOAD_BYTES = 3072;
export const MAX_PUSH_SUBSCRIPTIONS_PER_SEND = 10;
export const PUSH_SEND_TIMEOUT_MS = 10000;

const EXACT_PUSH_HOSTS = new Set([
  "fcm.googleapis.com",
  "updates.push.services.mozilla.com",
]);
const PUSH_HOST_SUFFIXES = [".push.apple.com", ".notify.windows.com"];

export function isAllowedPushEndpoint(raw: unknown): boolean {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 2048) return false;
  let url: URL;
  try { url = new URL(raw); } catch { return false; }
  if (url.protocol !== "https:") return false;
  if (url.username || url.password || url.hash) return false;
  if (url.port && url.port !== "443") return false;
  const host = url.hostname.toLowerCase();
  if (!host || host.endsWith(".")) return false;
  // No IP literals (v4/v6), no punycode/IDN labels, plain DNS labels only.
  if (/^[0-9.]+$/.test(host) || host.includes(":") || host.includes("xn--")) return false;
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) return false;
  if (EXACT_PUSH_HOSTS.has(host)) return true;
  return PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix) && host.length > suffix.length);
}

/** Subscription keys must be exact: p256dh 65-byte uncompressed point, auth 16 bytes. */
export function isValidSubscriptionKeys(p256dh: unknown, authKey: unknown): boolean {
  if (typeof p256dh !== "string" || typeof authKey !== "string") return false;
  if (!/^[A-Za-z0-9_-]+$/.test(p256dh) || !/^[A-Za-z0-9_-]+$/.test(authKey)) return false;
  const pub = Buffer.from(p256dh, "base64url");
  const auth = Buffer.from(authKey, "base64url");
  return pub.length === 65 && pub[0] === 4 && auth.length === 16;
}

/** Click target must be a same-origin absolute path, never a URL. */
export function isSafePushClickPath(raw: unknown): boolean {
  return typeof raw === "string" && raw.length <= 512 &&
    /^\/(?!\/)[^\s\\]*$/.test(raw) && !raw.includes("://");
}

const b64url = (buf: Buffer) => buf.toString("base64url");
const fromB64url = (value: string) => Buffer.from(value, "base64url");

function hkdfExpand(prk: Buffer, info: Buffer, length: number): Buffer {
  const out: Buffer[] = [];
  let previous = Buffer.alloc(0);
  let counter = 1;
  while (Buffer.concat(out).length < length) {
    previous = createHmac("sha256", prk)
      .update(Buffer.concat([previous, info, Buffer.from([counter])]))
      .digest();
    out.push(previous);
    counter += 1;
  }
  return Buffer.concat(out).subarray(0, length);
}

function hkdfExtract(salt: Buffer, ikm: Buffer): Buffer {
  return createHmac("sha256", salt).update(ikm).digest();
}

/** Encrypt one payload for one subscription (single record, rs=4096). */
export function encryptPushPayload(
  subscription: PushSubscriptionRow,
  payload: string,
  salt: Buffer = randomBytes(16),
  serverKeys: { publicKey: Buffer; privateKey: Buffer } | null = null,
): Buffer {
  const uaPublic = fromB64url(subscription.p256dh);
  const authSecret = fromB64url(subscription.auth_key);
  if (!isValidSubscriptionKeys(subscription.p256dh, subscription.auth_key)) throw new Error("bad subscription keys");
  if (Buffer.byteLength(payload, "utf8") > MAX_PUSH_PAYLOAD_BYTES) throw new Error("payload too large");
  const ecdh = createECDH("prime256v1");
  if (serverKeys) ecdh.setPrivateKey(serverKeys.privateKey);
  else ecdh.generateKeys();
  const asPublic = serverKeys ? serverKeys.publicKey : ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);
  const prkKey = hkdfExtract(authSecret, shared);
  const ikm = hkdfExpand(
    prkKey,
    Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]),
    32,
  );
  const prk = hkdfExtract(salt, ikm);
  const cek = hkdfExpand(prk, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = hkdfExpand(prk, Buffer.from("Content-Encoding: nonce\0"), 12);
  const plaintext = Buffer.concat([Buffer.from(payload, "utf8"), Buffer.from([2])]);
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header[20] = asPublic.length;
  return Buffer.concat([header, asPublic, ciphertext]);
}

/** VAPID Authorization header value for one push endpoint origin. */
export function vapidAuthorization(
  endpoint: string,
  publicKey: string,
  privateKey: string,
  subject: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): string {
  if (!isAllowedPushEndpoint(endpoint)) throw new Error("push endpoint not allowed");
  const aud = new URL(endpoint).origin;
  const header = b64url(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64url(
    Buffer.from(JSON.stringify({ aud, exp: nowSeconds + 12 * 60 * 60, sub: subject })),
  );
  const unsigned = `${header}.${claims}`;
  const pub = fromB64url(publicKey);
  const key = createPrivateKey({
    key: {
      kty: "EC",
      crv: "P-256",
      d: privateKey,
      x: b64url(pub.subarray(1, 33)),
      y: b64url(pub.subarray(33, 65)),
    },
    format: "jwk",
  });
  const signature = sign("sha256", Buffer.from(unsigned), {
    key,
    dsaEncoding: "ieee-p1363",
  });
  return `vapid t=${unsigned}.${b64url(signature)}, k=${publicKey}`;
}

export type PushSendResult = { ok: boolean; status: number; gone: boolean };

/** Send one notification payload to one subscription endpoint. */
export async function sendWebPush(
  subscription: PushSubscriptionRow,
  payload: { title: string; body: string; url?: string },
  vapid: { publicKey: string; privateKey: string; subject: string },
  fetchImpl: typeof fetch = fetch,
): Promise<PushSendResult> {
  if (!isAllowedPushEndpoint(subscription.endpoint)) throw new Error("push endpoint not allowed");
  if (payload.url !== undefined && !isSafePushClickPath(payload.url)) throw new Error("unsafe click path");
  const serialized = JSON.stringify(payload);
  if (Buffer.byteLength(serialized, "utf8") > MAX_PUSH_PAYLOAD_BYTES) throw new Error("payload too large");
  const body = encryptPushPayload(subscription, serialized);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PUSH_SEND_TIMEOUT_MS);
  try {
    const res = await fetchImpl(subscription.endpoint, {
      method: "POST",
      redirect: "error",
      signal: controller.signal,
      headers: {
        Authorization: vapidAuthorization(
          subscription.endpoint,
          vapid.publicKey,
          vapid.privateKey,
          vapid.subject,
        ),
        TTL: "86400",
        Urgency: "normal",
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
      },
      body: new Uint8Array(body),
    });
    return { ok: res.status >= 200 && res.status < 300, status: res.status, gone: res.status === 404 || res.status === 410 };
  } finally {
    clearTimeout(timer);
  }
}
