import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function normalizeHandle(raw: string | null | undefined): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  return "@" + s.replace(/^@+/, "");
}

function parseStatePayload(state?: string): { brandId?: string; userId?: string } | null {
  if (!state || typeof state !== "string" || !state.startsWith("spark_oauth_")) return null;
  const parts = state.split("_");
  if (parts.length < 4) return null;
  const b64 = parts.slice(3).join("_");
  try {
    const jsonStr = Buffer.from(b64, "base64url").toString("utf8");
    return JSON.parse(jsonStr);
  } catch {
    return null;
  }
}

async function upsertConnectedAccount(input: {
  brandId: string;
  platform: string;
  handle: string;
  displayName: string;
  avatar?: string;
  platformUserId?: string;
  accessToken: string;
  refreshToken?: string | null;
  expiresInSeconds?: number;
  scopes?: string[];
  extraPermissions?: Record<string, unknown>;
}): Promise<{ ok: boolean; error?: string }> {
  if (!UUID_RE.test(input.brandId)) {
    return { ok: false, error: "workspace_id is not a brand UUID" };
  }
  const supabaseUrl =
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "";
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    "";
  if (!supabaseUrl || !supabaseKey) {
    return { ok: false, error: "Supabase env missing on server" };
  }

  const supabase = createClient(supabaseUrl, supabaseKey);
  const now = new Date().toISOString();
  const expiresAtMs = Date.now() + (input.expiresInSeconds || 3600) * 1000;

  // CRITICAL: Preserve existing refresh_token if Google omits it on re-authentication
  let existingRefreshToken: string | null = null;
  let existingPermissions: Record<string, unknown> = {};
  const { data: existingRows } = await (supabase.from("accounts") as any)
    .select("id, platform, permissions")
    .eq("brand_id", input.brandId)
    .in("platform", [input.platform, "YouTube Shorts", "YouTube", "youtube"])
    .limit(10);

  const existingRow = existingRows?.find((r: any) => r.platform === input.platform) || existingRows?.[0];
  const sameChannelRow = existingRows?.find((r: any) =>
    r.permissions?.platform_user_id === input.platformUserId && r.permissions?.refresh_token
  ) || existingRow;
  if (sameChannelRow?.permissions && typeof sameChannelRow.permissions === "object") {
    const prior = sameChannelRow.permissions as Record<string, unknown>;
    // A reconnected different channel must never inherit another channel's refresh token.
    if (input.platformUserId && prior.platform_user_id === input.platformUserId) {
      existingPermissions = prior;
      existingRefreshToken = (prior.refresh_token as string) || null;
    }
  }

  const effectiveRefreshToken = input.refreshToken || existingRefreshToken || null;

  const payload = {
    brand_id: input.brandId,
    platform: input.platform,
    handle: normalizeHandle(input.handle),
    display_name: input.displayName,
    status: "connected",
    permissions: {
      ...existingPermissions,
      access_token: input.accessToken,
      refresh_token: effectiveRefreshToken,
      expires_at: Math.floor(expiresAtMs / 1000),
      platform_user_id: input.platformUserId || (existingPermissions.platform_user_id as string) || null,
      avatar: input.avatar || (existingPermissions.avatar as string) || null,
      scopes: input.scopes || [],
      ...(input.extraPermissions || {}),
    },
    connected_at: now,
    last_sync_at: now,
    updated_at: now,
  };

  // Update an existing canonical/legacy account by its verified brand-scoped
  // row id instead of creating another alias row on each reconnect.
  const query = supabase.from("accounts") as any;
  if (existingRow?.id) {
    const { data, error } = await query.update(payload).eq("id", existingRow.id).eq("brand_id", input.brandId).select("id").maybeSingle();
    if (error || data?.id !== existingRow.id) return { ok: false, error: error?.message || "Existing account was not saved" };
  } else {
    const { error } = await query.upsert(payload, { onConflict: "brand_id,platform" });
    if (error) return { ok: false, error: error.message };
  }
  return { ok: true };
}

async function fetchYouTubeChannelProfile(accessToken: string): Promise<{
  profile: any | null;
  apiStatus: number | null;
  apiBody: string;
}> {
  try {
    const profileRes = await fetch(
      "https://www.googleapis.com/youtube/v3/channels?part=snippet,contentDetails,statistics&mine=true",
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/json",
        },
      }
    );

    const apiBody = await profileRes.text();
    if (!profileRes.ok) {
      console.warn(
        "[google/callback] YouTube channels?mine=true status:",
        profileRes.status,
        apiBody
      );
      return { profile: null, apiStatus: profileRes.status, apiBody };
    }

    let profileData: any = {};
    try {
      profileData = JSON.parse(apiBody);
    } catch {
      return { profile: null, apiStatus: profileRes.status, apiBody };
    }

    if (Array.isArray(profileData?.items) && profileData.items.length === 1) {
      const item = profileData.items[0];
      const rawHandle =
        item.snippet.customUrl ||
        item.snippet.title.toLowerCase().replace(/\s+/g, "");
      return {
        profile: {
          displayName: item.snippet.title,
          username: normalizeHandle(rawHandle),
          avatarUrl: item.snippet.thumbnails?.default?.url || "",
          channelId: item.id,
          subscriberCount: parseInt(item.statistics?.subscriberCount || "0", 10),
          viewCount: parseInt(item.statistics?.viewCount || "0", 10),
          videoCount: parseInt(item.statistics?.videoCount || "0", 10),
          source: "youtube_channel",
          hasYouTubeChannel: true,
        },
        apiStatus: profileRes.status,
        apiBody,
      };
    }

    // 200 but empty items = Google account has no YouTube channel yet
    return {
      profile: null,
      apiStatus: profileRes.status,
      apiBody: apiBody || '{"items":[]}',
    };
  } catch (err: any) {
    console.error("[google/callback] YouTube fetch exception:", err);
    return {
      profile: null,
      apiStatus: null,
      apiBody: err?.message || String(err),
    };
  }
}

/**
 * Server-side Google OAuth token exchange + YouTube/Google profile + accounts persist.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Access-Control-Allow-Origin", req.headers.origin || "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const { code, redirect_uri, workspace_id, state } = req.body || {};
    if (!code) {
      return res.status(400).json({ error: "Missing authorization code" });
    }

    // Client-encoded OAuth state is routing data, NOT an authenticated identity.
    // Validate session and exact brand ownership before exchanging a code or writing
    // an account with the service role.
    const parsedState = parseStatePayload(state);
    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "";
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY ||
      process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || "";
    const authHeader = req.headers?.authorization;
    const bearer = typeof authHeader === "string" ? /^Bearer\s+(\S+)$/i.exec(authHeader)?.[1] : undefined;
    if (!bearer) return res.status(401).json({ error: "Sign in to Spark before connecting YouTube." });
    if (!supabaseUrl || !supabaseKey) return res.status(503).json({ error: "Unable to verify your Spark workspace." });
    const authVerifier = createClient(supabaseUrl, supabaseKey);
    const { data: authData, error: authError } = await authVerifier.auth.getUser(bearer);
    const sessionUserId = authData?.user?.id;
    if (authError || !sessionUserId || !UUID_RE.test(sessionUserId)) {
      return res.status(401).json({ error: "Spark session expired. Sign in and reconnect YouTube." });
    }
    const effectiveBrandId = parsedState?.brandId;
    if (!effectiveBrandId || !UUID_RE.test(effectiveBrandId) || parsedState?.userId !== sessionUserId ||
        (workspace_id !== undefined && workspace_id !== effectiveBrandId)) {
      return res.status(403).json({ error: "OAuth state does not match the signed-in workspace." });
    }
    const { data: brandRow, error: brandError } = await (authVerifier.from("brands") as any)
      .select("id, owner_id").eq("id", effectiveBrandId).maybeSingle();
    if (brandError || !brandRow || brandRow.owner_id !== sessionUserId) {
      return res.status(403).json({ error: "Brand workspace does not belong to the authenticating user." });
    }

    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
      return res.status(500).json({
        error: "Google OAuth credentials not configured on server",
      });
    }

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirect_uri || "",
        grant_type: "authorization_code",
      }),
    });

    if (!tokenRes.ok) {
      return res.status(tokenRes.status).json({
        error: "Google token exchange failed. Reconnect from Spark.",
        status: tokenRes.status,
      });
    }

    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) {
      return res.status(400).json({
        error: "Google token exchange did not authorize account access.",
      });
    }

    // Google profile identity alone is not a YouTube channel. Ambiguous or
    // absent channels must reconnect instead of creating a fake Connected card.
    const yt = await fetchYouTubeChannelProfile(tokenData.access_token);
    const profile = yt.profile;
    if (!profile?.hasYouTubeChannel || !profile.channelId) {
      return res.status(409).json({
        error: "No uniquely verified YouTube channel was found.",
        hint: "Reconnect and select the intended YouTube channel. Google account sign-in alone does not connect publishing.",
      });
    }

    const persistResult = await upsertConnectedAccount({
      brandId: effectiveBrandId,
      platform: "youtube",
      handle: profile.username,
      displayName: profile.displayName,
      avatar: profile.avatarUrl,
      platformUserId: profile.channelId,
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token || null,
      expiresInSeconds: tokenData.expires_in || 3600,
      scopes: (tokenData.scope || "").split(" ").filter(Boolean),
      extraPermissions: {
        has_youtube_channel: true,
        profile_source: profile.source || "youtube_channel",
      },
    });
    if (!persistResult.ok) return res.status(503).json({
      error: "The channel authorized access but the workspace connection could not be saved. Please reconnect.",
    });

    // Never return access_token or refresh_token to the browser
    return res.status(200).json({
      success: true,
      profile,
      workspace_persisted: true,
      granted_scopes: (tokenData.scope || "").split(" ").filter(Boolean),
      workspace_persist_error: null,
      warning: null,
    });
  } catch (err: any) {
    return res.status(500).json({ error: "Unable to securely complete YouTube connection. Please reconnect." });
  }
}
