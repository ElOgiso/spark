import test from "node:test";
import assert from "node:assert/strict";
import { createECDH, createDecipheriv, createHmac, generateKeyPairSync, verify } from "node:crypto";
import { encryptPushPayload, vapidAuthorization, isAllowedPushEndpoint, isValidSubscriptionKeys, isSafePushClickPath, sendWebPush, MAX_PUSH_PAYLOAD_BYTES } from "./_webPush.ts";

const b64url = (b: Buffer) => b.toString("base64url");

function hkdfExpand(prk: Buffer, info: Buffer, length: number): Buffer {
  const out: Buffer[] = [];
  let prev = Buffer.alloc(0);
  let counter = 1;
  while (Buffer.concat(out).length < length) {
    prev = createHmac("sha256", prk).update(Buffer.concat([prev, info, Buffer.from([counter])])).digest();
    out.push(prev);
    counter += 1;
  }
  return Buffer.concat(out).subarray(0, length);
}

test("aes128gcm body decrypts back to the payload for the subscription keys", () => {
  const ua = createECDH("prime256v1");
  ua.generateKeys();
  const auth = Buffer.from("0123456789abcdef");
  const sub = {
    endpoint: "https://fcm.googleapis.com/fcm/send/abc",
    p256dh: b64url(ua.getPublicKey()),
    auth_key: b64url(auth),
  };
  const body = encryptPushPayload(sub, JSON.stringify({ title: "Spark", body: "Done" }));
  const salt = body.subarray(0, 16);
  assert.equal(body.readUInt32BE(16), 4096);
  assert.equal(body[20], 65);
  const asPublic = body.subarray(21, 86);
  const ciphertext = body.subarray(86);
  const shared = ua.computeSecret(asPublic);
  const prkKey = createHmac("sha256", auth).update(shared).digest();
  const ikm = hkdfExpand(prkKey, Buffer.concat([Buffer.from("WebPush: info\0"), ua.getPublicKey(), asPublic]), 32);
  const prk = createHmac("sha256", salt).update(ikm).digest();
  const cek = hkdfExpand(prk, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = hkdfExpand(prk, Buffer.from("Content-Encoding: nonce\0"), 12);
  const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
  const plain = Buffer.concat([
    decipher.update(ciphertext.subarray(0, ciphertext.length - 16)),
    decipher.final(),
  ]);
  assert.equal(plain[plain.length - 1], 2);
  assert.deepEqual(JSON.parse(plain.subarray(0, plain.length - 1).toString()), {
    title: "Spark",
    body: "Done",
  });
});

test("VAPID header carries a verifiable ES256 JWT for the endpoint origin", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = privateKey.export({ format: "jwk" }) as { d: string; x: string; y: string };
  const raw = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]);
  const header = vapidAuthorization(
    "https://fcm.googleapis.com/fcm/send/abc",
    b64url(raw),
    jwk.d,
    "https://spark.example",
    1798400000,
  );
  const match = /^vapid t=([^,]+), k=(.+)$/.exec(header);
  assert.ok(match);
  const [h, claims, signature] = match[1].split(".");
  assert.deepEqual(JSON.parse(Buffer.from(h, "base64url").toString()), { typ: "JWT", alg: "ES256" });
  const payload = JSON.parse(Buffer.from(claims, "base64url").toString());
  assert.equal(payload.aud, "https://fcm.googleapis.com");
  assert.equal(payload.exp, 1798400000 + 43200);
  assert.ok(
    verify("sha256", Buffer.from(`${h}.${claims}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url")),
  );
});

test("endpoint allowlist accepts only known push providers on 443", () => {
  for (const ok of [
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/abc",
    "https://abc123.push.apple.com/abc",
    "https://cloud.notify.windows.com/abc",
    "https://fcm.googleapis.com:443/fcm/send/abc",
  ]) assert.equal(isAllowedPushEndpoint(ok), true, ok);
  for (const bad of [
    "https://push.example/sub/1",
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://169.254.169.254/latest/meta-data",
    "https://127.0.0.1/admin",
    "https://[::1]/admin",
    "https://10.0.0.5/internal",
    "https://fcm.googleapis.com.evil.example/fcm/send/abc",
    "https://evilfcm.googleapis.com/fcm/send/abc",
    "https://push.apple.com.evil.example/abc",
    "https://notify.windows.com.evil.example/abc",
    "https://fcm.googleapis.com:8443/fcm/send/abc",
    "https://user:pass@fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com/fcm/send/abc#fragment",
    "https://xn--fcm-9na.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com./fcm/send/abc",
    "https://localhost/admin",
    "",
    null,
    42,
  ]) assert.equal(isAllowedPushEndpoint(bad), false, String(bad));
});

test("subscription keys must be exact lengths", () => {
  const ua = createECDH("prime256v1"); ua.generateKeys();
  const good = b64url(ua.getPublicKey());
  assert.equal(isValidSubscriptionKeys(good, b64url(Buffer.from("0123456789abcdef"))), true);
  assert.equal(isValidSubscriptionKeys(good, b64url(Buffer.from("short"))), false);
  assert.equal(isValidSubscriptionKeys(b64url(Buffer.alloc(65, 7)), b64url(Buffer.from("0123456789abcdef"))), false);
  assert.equal(isValidSubscriptionKeys("not!base64url", b64url(Buffer.from("0123456789abcdef"))), false);
});

test("click path must be same-origin absolute path", () => {
  assert.equal(isSafePushClickPath("/chat"), true);
  assert.equal(isSafePushClickPath("//evil.example/chat"), false);
  assert.equal(isSafePushClickPath("https://evil.example/chat"), false);
  assert.equal(isSafePushClickPath("\\evil.example"), false);
});

test("sendWebPush refuses malicious endpoints without fetching", async () => {
  let fetched = false;
  const fetchImpl = async () => { fetched = true; return new Response(null, { status: 201 }); };
  const ua = createECDH("prime256v1"); ua.generateKeys();
  await assert.rejects(sendWebPush(
    { endpoint: "https://169.254.169.254/latest", p256dh: b64url(ua.getPublicKey()), auth_key: b64url(Buffer.from("0123456789abcdef")) },
    { title: "Spark", body: "x", url: "/chat" },
    { publicKey: "x", privateKey: "y", subject: "https://spark.example" },
    fetchImpl as typeof fetch,
  ), /not allowed/);
  assert.equal(fetched, false);
});

test("sendWebPush blocks redirects, caps payload, sets timeout signal", async () => {
  const ua = createECDH("prime256v1"); ua.generateKeys();
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = privateKey.export({ format: "jwk" }) as { d: string; x: string; y: string };
  const vapidPub = b64url(Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]));
  let seen: RequestInit | undefined;
  const fetchImpl = async (_url: unknown, init: RequestInit) => { seen = init; return new Response(null, { status: 201 }); };
  const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", p256dh: b64url(ua.getPublicKey()), auth_key: b64url(Buffer.from("0123456789abcdef")) };
  const result = await sendWebPush(sub, { title: "Spark", body: "Done", url: "/chat" },
    { publicKey: vapidPub, privateKey: jwk.d, subject: "https://spark.example" }, fetchImpl as typeof fetch);
  assert.equal(result.ok, true);
  assert.equal(seen?.redirect, "error");
  assert.ok(seen?.signal instanceof AbortSignal);
  await assert.rejects(sendWebPush(sub,
    { title: "Spark", body: "x".repeat(MAX_PUSH_PAYLOAD_BYTES + 1), url: "/chat" },
    { publicKey: vapidPub, privateKey: jwk.d, subject: "https://spark.example" }, fetchImpl as typeof fetch),
    /too large/);
  await assert.rejects(sendWebPush(sub,
    { title: "Spark", body: "x", url: "https://evil.example" },
    { publicKey: vapidPub, privateKey: jwk.d, subject: "https://spark.example" }, fetchImpl as typeof fetch),
    /unsafe click/);
});
