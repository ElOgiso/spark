import test from "node:test";
import assert from "node:assert/strict";
import {
  VAPID_PUBLIC_KEY,
  parseSubscriptionKeys,
  pushReceipt,
  pushStateLine,
  urlBase64ToUint8Array,
} from "./pushNotifications.ts";

test("VAPID public key decodes to an uncompressed P-256 point", () => {
  const bytes = urlBase64ToUint8Array(VAPID_PUBLIC_KEY);
  assert.equal(bytes.length, 65);
  assert.equal(bytes[0], 4);
});

const goodKeys = { p256dh: VAPID_PUBLIC_KEY, auth: "MDEyMzQ1Njc4OWFiY2RlZg" };

test("only an allowed-provider subscription with exact keys counts", () => {
  assert.deepEqual(
    parseSubscriptionKeys({
      endpoint: "https://fcm.googleapis.com/fcm/send/abc",
      keys: goodKeys,
    }),
    { endpoint: "https://fcm.googleapis.com/fcm/send/abc", p256dh: goodKeys.p256dh, auth: goodKeys.auth },
  );
  assert.equal(parseSubscriptionKeys(null), null);
  // SSRF / abuse shapes are refused client-side too.
  for (const endpoint of [
    "https://push.example/sub/1",
    "https://169.254.169.254/latest/meta-data",
    "https://fcm.googleapis.com.evil.example/fcm/send/abc",
    "https://evilfcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com:8443/fcm/send/abc",
    "http://fcm.googleapis.com/fcm/send/abc",
  ]) {
    assert.equal(parseSubscriptionKeys({ endpoint, keys: goodKeys }), null, endpoint);
  }
  assert.equal(parseSubscriptionKeys({ endpoint: "https://fcm.googleapis.com/x", keys: { p256dh: "k", auth: goodKeys.auth } }), null);
  assert.equal(parseSubscriptionKeys({ endpoint: "https://fcm.googleapis.com/x", keys: { p256dh: goodKeys.p256dh, auth: "short" } }), null);
});

test("state line never claims on without subscription and preference", () => {
  const base = { supported: true, permission: "granted" as const, subscribedHere: false, savedDevices: 0, preferenceOn: false };
  assert.match(pushStateLine(base), /Push is off/);
  assert.match(pushStateLine({ ...base, subscribedHere: true, preferenceOn: true }), /Push is on for this device/);
  assert.match(pushStateLine({ ...base, savedDevices: 2 }), /2 saved devices/);
  assert.match(pushStateLine({ ...base, permission: "denied" }), /blocked/);
  assert.match(pushStateLine({ ...base, supported: false, permission: "unsupported" }), /cannot receive/);
});

test("receipts state the device scope", () => {
  assert.match(pushReceipt(true), /on for this device/);
  assert.match(pushReceipt(false), /subscription was removed/);
});
