import { createClient } from "@supabase/supabase-js";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireRuntimeUser } from "./_requestAuth";
import { sendWebPush, isAllowedPushEndpoint, MAX_PUSH_SUBSCRIPTIONS_PER_SEND, type PushSubscriptionRow } from "./_webPush";

/**
 * Push test-send (item 6): an authenticated user can push a test
 * notification to their own saved devices only. Subscriptions are read
 * through the caller's own JWT, so row-level security scopes them;
 * expired endpoints (404/410) are deleted. Task-finish sends reuse
 * sendWebPush from the worker that finishes the task.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "POST only." });
    return;
  }
  if (req.body?.action !== "test") {
    res.status(400).json({ error: "Unknown push action." });
    return;
  }
  const userId = await requireRuntimeUser(req, res);
  if (!userId) return;
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) {
    res.status(503).json({ error: "Push sending is not configured on the server yet, so nothing was sent." });
    return;
  }
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key =
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY;
  const token = /^Bearer\s+(\S+)$/i.exec(String(req.headers?.authorization || ""))?.[1];
  if (!url || !key || !token) {
    res.status(503).json({ error: "Push sending is not configured on the server yet, so nothing was sent." });
    return;
  }
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  // Durable per-user rate limit (SQL-backed, survives serverless
  // instances): claim_push_send atomically records this send attempt
  // and returns false once the hourly cap is hit.
  const { data: claimed, error: claimError } = await client.rpc("claim_push_send", {
    p_action: "test",
  });
  if (claimError) {
    res.status(503).json({ error: "Push sending could not be verified, so nothing was sent." });
    return;
  }
  if (claimed !== true) {
    res.status(429).json({ error: "Too many test notifications. Wait a while, then retry." });
    return;
  }
  const { data, error } = await client
    .from("push_subscriptions")
    .select("endpoint,p256dh,auth_key")
    .eq("user_id", userId)
    .limit(MAX_PUSH_SUBSCRIPTIONS_PER_SEND);
  if (error) {
    res.status(503).json({ error: "Your saved devices could not be read, so nothing was sent." });
    return;
  }
  const subscriptions = ((data || []) as PushSubscriptionRow[]).filter((row) =>
    isAllowedPushEndpoint(row.endpoint),
  );
  if (!subscriptions.length) {
    res.status(409).json({ error: "No device is subscribed yet. Turn push on for this device first." });
    return;
  }
  const subject = process.env.VAPID_SUBJECT || "https://spark-media-os-v1-test-20260701.vercel.app";
  let sent = 0;
  for (const subscription of subscriptions) {
    try {
      const result = await sendWebPush(
        subscription,
        {
          title: "Spark",
          body: "Test notification — push is working on this device.",
          url: "/chat",
        },
        { publicKey, privateKey, subject },
      );
      if (result.ok) sent += 1;
      else if (result.gone) {
        await client
          .from("push_subscriptions")
          .delete()
          .eq("user_id", userId)
          .eq("endpoint", subscription.endpoint);
      }
    } catch {
      // One dead endpoint must not block the user's other devices.
    }
  }
  if (!sent) {
    res.status(502).json({ error: "The push service did not accept the test, so nothing was delivered." });
    return;
  }
  res.status(200).json({ sent });
}
