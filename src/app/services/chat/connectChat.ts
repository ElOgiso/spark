/**
 * Inline connect-accounts card for Super Spark chat.
 *
 * "Connect my YouTube" used to fall through to the LLM, which could only
 * talk about connecting; the only real entry was a YouTube button buried
 * in an account-status card, with no X, no disconnect and no receipt.
 * An explicit connect/reconnect/disconnect request now opens this card
 * with the real stored accounts for this workspace. Connect opens the
 * platform's own secure OAuth authorisation (getOAuthAuthorizationUrl,
 * the same authority the settings screens use) in a new tab so this chat
 * stays open; the card then re-checks the real stored accounts and only
 * claims "connected" when one is actually there. Disconnect confirms
 * first, runs the real disconnectConnectedAccount, and verifies the
 * account is gone before collapsing to a receipt. Platforms without a
 * real OAuth exchange yet are stated plainly. Nothing is faked.
 */

export interface ConnectAccount {
  /** Normalised platform key, e.g. "youtube" or "x". */
  platform: string;
  handle: string;
  displayName: string;
  status: string;
}

export interface ConnectCardPayload {
  kind: "connect";
  action: "connect" | "disconnect";
  /** Platform named in the request, normalised; null when unspecified. */
  platform: string | null;
  /** The user's exact request, shown on the card. */
  ask: string;
  /** Real stored accounts at card-open time (never tokens). */
  accounts: ConnectAccount[];
}

const CONNECT_CARD_HEADER = "[Spark connect card]";

export function encodeConnectCard(payload: ConnectCardPayload): string {
  return CONNECT_CARD_HEADER + "\n" + JSON.stringify(payload);
}

export function decodeConnectCard(text: string): ConnectCardPayload | null {
  if (!text.startsWith(CONNECT_CARD_HEADER + "\n")) return null;
  try {
    const parsed = JSON.parse(text.slice(CONNECT_CARD_HEADER.length + 1));
    return parsed && typeof parsed === "object" && parsed.kind === "connect"
      && (parsed.action === "connect" || parsed.action === "disconnect")
      && typeof parsed.ask === "string" && Array.isArray(parsed.accounts)
      ? parsed : null;
  } catch { return null; }
}

const PLATFORM_PATTERNS: Array<[RegExp, string]> = [
  [/\byoutube\b|\byt\b/, "youtube"],
  [/\btwitter\b|\b(?:connect|reconnect|link|disconnect|unlink)(?: my| the)? x\b|\bon x\b|\bto x\b|\bx account\b/, "x"],
  [/\btiktok\b|\btik tok\b/, "tiktok"],
  [/\binstagram\b|\binsta\b/, "instagram"],
  [/\bfacebook\b/, "facebook"],
  [/\blinkedin\b/, "linkedin"],
  [/\bthreads\b/, "threads"],
  // Signed-in QC 2026-12-30: "show my snapchat/pinterest/twitch/discord"
  // fell through to the model as plain text (Snapchat truncated), while
  // facebook/linkedin/threads open their own honest unavailable card.
  // None has a real OAuth exchange yet, so the card states that plainly.
  [/\bsnapchat\b/, "snapchat"],
  [/\bpinterest\b/, "pinterest"],
  [/\btwitch\b/, "twitch"],
  [/\bdiscord\b/, "discord"],
  // Signed-in QC 2026-12-30 15:47 WAT: "show my whatsapp/telegram/reddit"
  // fell through to the model as plain text, no card/buttons/receipt.
  // None has a real OAuth exchange yet, so the card states that plainly.
  [/\bwhatsapp\b/, "whatsapp"],
  [/\btelegram\b/, "telegram"],
  [/\breddit\b/, "reddit"],
  // Signed-in QC 2026-12-30 16:47 WAT: "show my bluesky/mastodon/substack"
  // fell through to the model as plain text, no card/buttons/receipt.
  // None has a real OAuth exchange yet, so the card states that plainly.
  [/\bbluesky\b/, "bluesky"],
  [/\bmastodon\b/, "mastodon"],
  [/\bsubstack\b/, "substack"],
  // Music connectors (checklist item 10): signed-in QC 2026-12-28 showed
  // "connect my music" falling through to the model, which deflected to
  // settings. Named music services parse anywhere; the generic music /
  // audio target only next to the connection verb, so prose like
  // "connect with your audience through music" never opens the card.
  // None has a real OAuth exchange yet, so the card states that plainly.
  [/\bspotify\b/, "spotify"],
  [/\bapple music\b/, "apple-music"],
  [/\bsoundcloud\b/, "soundcloud"],
  [/\b(?:connect|reconnect|link|disconnect|unlink|remove|revoke)(?: my| the| our)? (?:music|audio)(?: account| accounts| service| services)?\b/, "music"],
];

export function connectPlatformLabel(platform: string | null): string {
  switch (platform) {
    case "youtube": return "YouTube";
    case "x": return "X";
    case "tiktok": return "TikTok";
    case "instagram": return "Instagram";
    case "facebook": return "Facebook";
    case "linkedin": return "LinkedIn";
    case "threads": return "Threads";
    case "snapchat": return "Snapchat";
    case "pinterest": return "Pinterest";
    case "twitch": return "Twitch";
    case "discord": return "Discord";
    case "whatsapp": return "WhatsApp";
    case "telegram": return "Telegram";
    case "reddit": return "Reddit";
    case "bluesky": return "Bluesky";
    case "mastodon": return "Mastodon";
    case "substack": return "Substack";
    case "spotify": return "Spotify";
    case "apple-music": return "Apple Music";
    case "soundcloud": return "SoundCloud";
    case "music": return "Music";
    default: return "an account";
  }
}

/** Platforms with a real OAuth token exchange behind them today. */
export const CONNECTABLE_PLATFORMS = ["youtube", "x"] as const;

export function isConnectable(platform: string | null): boolean {
  return platform !== null
    && (CONNECTABLE_PLATFORMS as readonly string[]).includes(platform);
}

/**
 * Detect an explicit connect/reconnect/disconnect request. Conservative:
 * a connection verb plus a platform or account target, never a how/what
 * question, never "connect with your audience"-style prose.
 */
export function connectRequest(
  text: string,
): { action: "connect" | "disconnect"; platform: string | null } | null {
  const lower = text.trim().toLowerCase().replace(/\s+/g, " ");
  if (!lower || /^(how|what|why|when|where|which|who|can you explain|explain)\b/.test(lower)) return null;
  // Exact show phrases for a named platform: signed-in QC showed
  // "show my music" (checklist item 10) and "show my youtube/tiktok/
  // instagram" (2026-12-30) falling through to the model with no card.
  // The connect card is the focused status answer for one platform: it
  // shows the real stored account when one exists, the real connect
  // action for YouTube/X, and the honest unavailable state otherwise.
  // Exact phrase only: "show my music on comedy", "show my youtube
  // videos" and "show my channels" keep their existing routes.
  const showPlatform = /^(?:show|open|list|view|see)(?: my| our| the)? (youtube|yt|twitter|x|tiktok|tik tok|instagram|insta|facebook|linkedin|threads|snapchat|pinterest|twitch|discord|whatsapp|telegram|reddit|bluesky|mastodon|substack|music|spotify|apple music|soundcloud)(?: account| accounts| channel| channels| page| pages| profile| profiles| service| services| settings)?[.!?]?$/.exec(lower);
  if (showPlatform) {
    const named = showPlatform[1];
    const platform = named === "apple music" ? "apple-music"
      : named === "yt" ? "youtube"
      : named === "twitter" ? "x"
      : named === "tik tok" ? "tiktok"
      : named === "insta" ? "instagram"
      : named;
    return { action: "connect", platform };
  }
  const disconnect = /\b(disconnect|unlink|remove|revoke)\b/.test(lower);
  const connect = /\b(connect|reconnect|link|authorise|authorize)\b/.test(lower);
  if (!disconnect && !connect) return null;
  const platform = PLATFORM_PATTERNS.find(([re]) => re.test(lower))?.[1] ?? null;
  const accountTarget = /\b(accounts?|channels?|profiles?|pages?)\b/.test(lower);
  if (!platform && !accountTarget) return null;
  // "remove" is only a disconnect with a platform/account target, which
  // the check above enforces; "remove this source" never reaches here.
  return { action: disconnect ? "disconnect" : "connect", platform };
}

/** Stored account for a platform, when one is really there. */
export function storedAccountFor(
  accounts: ConnectAccount[], platform: string | null,
): ConnectAccount | null {
  if (!platform) return null;
  return accounts.find((a) => a.platform === platform) ?? null;
}

export function isConnectedStatus(status: string): boolean {
  const s = status.toLowerCase().replace(/[^a-z]/g, "");
  return s === "connected" || s === "active" || s === "refreshing";
}

export const CONNECT_CANCELLED_RECEIPT =
  "Cancelled — no account was connected or disconnected.";

export function connectReceipt(account: ConnectAccount): string {
  const who = account.handle || account.displayName;
  return `Done — ${connectPlatformLabel(account.platform)} connected${who ? ` (${who})` : ""}.`;
}

export function disconnectReceipt(platform: string | null): string {
  return `Done — ${connectPlatformLabel(platform)} disconnected from this workspace.`;
}

export function notConnectedReceipt(platform: string | null): string {
  return `Not disconnected — no ${connectPlatformLabel(platform)} account is connected in this workspace. Nothing changed.`;
}

export function connectUnavailableReceipt(platform: string | null): string {
  return `${connectPlatformLabel(platform)} connection is not available in Spark yet, so nothing was connected. YouTube and X can be connected now.`;
}
