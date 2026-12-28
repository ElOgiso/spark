/**
 * Push notifications — backend authority for inline checklist item 6.
 *
 * A device is only "on" when three things are verified: the browser
 * granted permission, pushManager returned a real subscription for
 * Spark's VAPID public key, and that subscription row plus
 * notification_preferences.push_enabled read back saved. The private
 * VAPID key never reaches the client; it lives in the server
 * environment and signs sends in api/runtime/push.ts.
 */

export const VAPID_PUBLIC_KEY =
  "BEyHmFk8QJgAVcrxXXhSOuNih7C0024LsnL-t8mbZE-lPnDtlR-li3Y9Elyyg8G_RNttgn0aelmfqC8ySmxSZqo";

export type PushState = {
  supported: boolean;
  permission: NotificationPermission | "unsupported";
  subscribedHere: boolean;
  savedDevices: number;
  preferenceOn: boolean | null;
};

export type PushResult =
  | { ok: true; message: string }
  | { ok: false; message: string };

/** base64url VAPID public key -> the Uint8Array pushManager expects. */
export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

const EXACT_PUSH_HOSTS = new Set(["fcm.googleapis.com", "updates.push.services.mozilla.com"]);
const PUSH_HOST_SUFFIXES = [".push.apple.com", ".notify.windows.com"];

/** Mirror of the server allowlist: known push providers, https, port 443 only. */
export function isAllowedPushEndpoint(raw: unknown): boolean {
  if (typeof raw !== "string" || raw.length > 2048) return false;
  let url: URL;
  try { url = new URL(raw); } catch { return false; }
  if (url.protocol !== "https:" || url.username || url.password || url.hash) return false;
  if (url.port && url.port !== "443") return false;
  const host = url.hostname.toLowerCase();
  if (!host || host.endsWith(".") || /^[0-9.]+$/.test(host) || host.includes("xn--")) return false;
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) return false;
  return EXACT_PUSH_HOSTS.has(host) ||
    PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix) && host.length > suffix.length);
}

function decodedLength(value: string): number {
  try { return urlBase64ToUint8Array(value).length; } catch { return -1; }
}

/** Only a subscription with an allowed endpoint + exact keys can receive a push. */
export function parseSubscriptionKeys(json: unknown): {
  endpoint: string;
  p256dh: string;
  auth: string;
} | null {
  if (!json || typeof json !== "object") return null;
  const sub = json as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  if (
    !isAllowedPushEndpoint(sub.endpoint) ||
    typeof sub.keys?.p256dh !== "string" ||
    decodedLength(sub.keys.p256dh) !== 65 ||
    urlBase64ToUint8Array(sub.keys.p256dh)[0] !== 4 ||
    typeof sub.keys?.auth !== "string" ||
    decodedLength(sub.keys.auth) !== 16
  ) {
    return null;
  }
  return { endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth };
}

export function pushStateLine(state: PushState | null): string {
  if (!state) return "Checking this device…";
  if (!state.supported)
    return "This browser cannot receive push notifications. On iPhone, add Spark to your Home Screen first, then open this card there.";
  if (state.permission === "denied")
    return "Notifications are blocked for Spark in this browser, so nothing can alert this device. Allow them in your browser or device settings, then come back here.";
  if (state.subscribedHere && state.preferenceOn)
    return "Push is on for this device. Spark can alert it when a task finishes.";
  if (state.savedDevices > 0)
    return `Push is on for ${state.savedDevices} saved device${state.savedDevices === 1 ? "" : "s"}, but not this one yet.`;
  return "Push is off. Turn it on and your browser will ask permission for this device only.";
}

export function pushReceipt(enabled: boolean): string {
  return enabled
    ? "Done — push notifications are on for this device. Send a test to prove it arrives."
    : "Done — push notifications are off for this device and its subscription was removed.";
}

async function pushClient(): Promise<{ supabase: any; userId: string } | null> {
  const { getSupabaseClient } = await import("../backend/supabaseClient");
  const supabase: any = getSupabaseClient();
  if (!supabase) return null;
  const { data } = await supabase.auth.getUser();
  const userId = data?.user?.id;
  return typeof userId === "string" && userId ? { supabase, userId } : null;
}

function pushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

async function registration(): Promise<ServiceWorkerRegistration> {
  return navigator.serviceWorker.register("/sw.js", { scope: "/" });
}

/** Real state: browser permission + this device + saved rows. */
export async function getPushState(): Promise<PushState> {
  const supported = pushSupported();
  const base: PushState = {
    supported,
    permission: supported ? Notification.permission : "unsupported",
    subscribedHere: false,
    savedDevices: 0,
    preferenceOn: null,
  };
  try {
    if (supported) {
      const reg = await registration();
      base.subscribedHere = !!(await reg.pushManager.getSubscription());
    }
    const ctx = await pushClient();
    if (ctx) {
      const [subs, pref] = await Promise.all([
        ctx.supabase.from("push_subscriptions").select("id").eq("user_id", ctx.userId),
        ctx.supabase
          .from("notification_preferences")
          .select("push_enabled")
          .eq("user_id", ctx.userId)
          .maybeSingle(),
      ]);
      if (!subs.error && Array.isArray(subs.data)) base.savedDevices = subs.data.length;
      if (!pref.error && typeof pref.data?.push_enabled === "boolean")
        base.preferenceOn = pref.data.push_enabled;
    }
  } catch {
    // State stays at what was verified; the card says checking/off.
  }
  return base;
}

async function savePreference(supabase: any, userId: string, on: boolean): Promise<boolean> {
  const { data, error } = await supabase
    .from("notification_preferences")
    .upsert(
      { user_id: userId, push_enabled: on, updated_at: new Date().toISOString() },
      { onConflict: "user_id" },
    )
    .select("push_enabled")
    .maybeSingle();
  return !error && data?.push_enabled === on;
}

/** Enable on this device; ok only when the saved row reads back. */
export async function enablePush(): Promise<PushResult> {
  if (!pushSupported())
    return {
      ok: false,
      message:
        "This browser cannot receive push notifications, so nothing was enabled. On iPhone, add Spark to your Home Screen first.",
    };
  const ctx = await pushClient();
  if (!ctx) return { ok: false, message: "Sign in first, then turn push on here." };
  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted")
      return {
        ok: false,
        message:
          permission === "denied"
            ? "Notifications are blocked for Spark in this browser, so nothing was enabled. Allow them in your browser or device settings, then retry."
            : "Permission was not granted, so nothing was enabled.",
      };
    const reg = await registration();
    const existing = await reg.pushManager.getSubscription();
    const subscription =
      existing ??
      (await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as BufferSource,
      }));
    const keys = parseSubscriptionKeys(subscription.toJSON());
    if (!keys) {
      await subscription.unsubscribe().catch(() => false);
      return { ok: false, message: "This device did not return a usable subscription, so nothing was enabled." };
    }
    const { data, error } = await ctx.supabase
      .from("push_subscriptions")
      // Endpoint ownership: insert only; the unique endpoint constraint
      // plus own-row RLS mean another user's endpoint can never be
      // claimed or overwritten from here. A conflict on our own row is
      // handled by the read-back check below.
      .upsert(
        {
          user_id: ctx.userId,
          endpoint: keys.endpoint,
          p256dh: keys.p256dh,
          auth_key: keys.auth,
          user_agent: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 300) : null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "endpoint", ignoreDuplicates: false },
      )
      .select("endpoint")
      .maybeSingle();
    if (error || data?.endpoint !== keys.endpoint) {
      if (!existing) await subscription.unsubscribe().catch(() => false);
      return { ok: false, message: "The subscription could not be saved, so push is not on. Please retry." };
    }
    if (!(await savePreference(ctx.supabase, ctx.userId, true)))
      return { ok: false, message: "This device subscribed, but the preference could not be saved. Please retry." };
    return { ok: true, message: pushReceipt(true) };
  } catch {
    return { ok: false, message: "Push could not be turned on for this device, so nothing changed. Please retry." };
  }
}

/** Disable on this device: browser unsubscribe + row + preference. */
export async function disablePush(): Promise<PushResult> {
  const ctx = await pushClient();
  if (!ctx) return { ok: false, message: "Sign in first, then turn push off here." };
  try {
    let endpoint: string | null = null;
    if (pushSupported()) {
      const reg = await registration();
      const subscription = await reg.pushManager.getSubscription();
      if (subscription) {
        endpoint = subscription.endpoint;
        await subscription.unsubscribe();
      }
    }
    if (endpoint) {
      const { error } = await ctx.supabase
        .from("push_subscriptions")
        .delete()
        .eq("user_id", ctx.userId)
        .eq("endpoint", endpoint);
      if (error) return { ok: false, message: "This device unsubscribed, but its saved row could not be removed. Please retry." };
    }
    const { data: remaining } = await ctx.supabase
      .from("push_subscriptions")
      .select("id")
      .eq("user_id", ctx.userId);
    if (Array.isArray(remaining) && remaining.length === 0) {
      if (!(await savePreference(ctx.supabase, ctx.userId, false)))
        return { ok: false, message: "This device is off, but the preference could not be saved. Please retry." };
    }
    return { ok: true, message: pushReceipt(false) };
  } catch {
    return { ok: false, message: "Push could not be turned off here, so nothing changed. Please retry." };
  }
}

/** Ask the server to push a test to your own saved devices. */
export async function sendTestPush(): Promise<PushResult> {
  try {
    const ctx = await pushClient();
    if (!ctx) return { ok: false, message: "Sign in first, then send a test here." };
    const { data } = await ctx.supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (!token) return { ok: false, message: "Your session expired. Sign in again, then retry." };
    const res = await fetch("/api/runtime/push", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: "test" }),
    });
    const body = await res.json().catch(() => null);
    if (res.ok && body?.sent > 0)
      return {
        ok: true,
        message: `Done — a test notification was sent to ${body.sent} device${body.sent === 1 ? "" : "s"}. It should appear on this device now.`,
      };
    return {
      ok: false,
      message:
        typeof body?.error === "string"
          ? body.error
          : "The test could not be sent, so nothing was delivered. Please retry.",
    };
  } catch {
    return { ok: false, message: "The test could not be sent, so nothing was delivered. Please retry." };
  }
}
