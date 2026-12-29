/**
 * Inline publishing card for Super Spark chat.
 *
 * An explicit publish/schedule request opens this card instead of falling
 * through to the LLM (which used to reply "Want me to proceed?" with no
 * account choice, no confirmation gate and no real upload behind it).
 * The card shows the real connected accounts for the target platform and
 * the latest production, asks for confirmation before anything is sent,
 * and only ever reports what the real publisher returned: a verified
 * link on success, the publisher's own error on failure, or an honest
 * "no account connected" block. Nothing is faked.
 */

export interface PublishingAccount {
  /** Normalised platform key, e.g. "youtube" or "x". */
  platform: string;
  handle: string;
  displayName: string;
}

export interface PublishingCardPayload {
  kind: "publish";
  /** Platform named in the request, normalised; null when unspecified. */
  platform: string | null;
  /** The user's exact request, shown on the card. */
  ask: string;
  /** Real connected accounts at card-open time (never tokens). */
  accounts: PublishingAccount[];
  /** Latest production in this workspace, when one exists. */
  latestProduction: { title: string; status: string } | null;
}

const PUBLISHING_CARD_HEADER = "[Spark publishing card]";

export function encodePublishingCard(payload: PublishingCardPayload): string {
  return PUBLISHING_CARD_HEADER + "\n" + JSON.stringify(payload);
}

export function decodePublishingCard(text: string): PublishingCardPayload | null {
  if (!text.startsWith(PUBLISHING_CARD_HEADER + "\n")) return null;
  try {
    const parsed = JSON.parse(text.slice(PUBLISHING_CARD_HEADER.length + 1));
    return parsed && typeof parsed === "object" && parsed.kind === "publish"
      && typeof parsed.ask === "string" && Array.isArray(parsed.accounts)
      ? parsed : null;
  } catch { return null; }
}

const PLATFORM_PATTERNS: Array<[RegExp, string]> = [
  [/\byoutube\b|\byt\b/, "youtube"],
  [/\btwitter\b|\bon x\b|\bto x\b/, "x"],
  [/\btiktok\b|\btik tok\b/, "tiktok"],
  [/\binstagram\b|\binsta\b/, "instagram"],
  [/\bfacebook\b/, "facebook"],
  [/\blinkedin\b/, "linkedin"],
];

export function platformLabel(platform: string | null): string {
  switch (platform) {
    case "youtube": return "YouTube";
    case "x": return "X";
    case "tiktok": return "TikTok";
    case "instagram": return "Instagram";
    case "facebook": return "Facebook";
    case "linkedin": return "LinkedIn";
    default: return "your connected account";
  }
}

/**
 * Detect an explicit publish/schedule/post/upload request. Conservative:
 * a publishing verb plus a media/platform target, never a how/what
 * question, never a settings-style "turn on publishing".
 */
export function publishingRequest(text: string): { platform: string | null } | null {
  const lower = text.trim().toLowerCase().replace(/\s+/g, " ");
  if (!lower || /^(how|what|why|when|where|which|who|can you explain|explain)\b/.test(lower)) return null;
  if (/\b(turn|switch|enable|disable)\b.*\bpublish/.test(lower)) return null;
  const verb = /\b(publish|post|upload|schedule|ship|release)\b/.test(lower);
  if (!verb) return null;
  const platform = PLATFORM_PATTERNS.find(([re]) => re.test(lower))?.[1] ?? null;
  const media = /\b(video|clip|film|movie|short|reel|episode|production|latest|this|it)\b/.test(lower);
  if (!platform && !media) return null;
  // "post" alone is often a noun ("write a post about…"); require a
  // platform or media target for it, which the check above enforces.
  return { platform };
}

/** Accounts that can receive this publish: matching platform, or all when unspecified. */
export function eligibleAccounts(payload: PublishingCardPayload): PublishingAccount[] {
  if (!payload.platform) return payload.accounts;
  return payload.accounts.filter((a) => a.platform === payload.platform);
}

/**
 * "YouTube account" when a platform was named, plain "account" when not —
 * platformLabel(null) is "your connected account", so appending "account"
 * to it read "No your connected account account is connected".
 */
export function noAccountPhrase(platform: string | null): string {
  return platform ? `${platformLabel(platform)} account` : "account";
}

export function publishingBlockedReceipt(payload: PublishingCardPayload): string {
  return `Not published — no ${noAccountPhrase(payload.platform)} is connected in this workspace yet. Nothing was uploaded.`;
}

export const PUBLISHING_CANCELLED_RECEIPT =
  "Cancelled — nothing was published or uploaded.";

export function publishingReceipt(
  payload: PublishingCardPayload, account: PublishingAccount, postUrl?: string,
): string {
  const title = payload.latestProduction?.title;
  return `Done — published${title ? ` “${title}”` : ""} to ${platformLabel(account.platform)} (${account.handle || account.displayName}).${postUrl ? ` ${postUrl}` : ""}`;
}
