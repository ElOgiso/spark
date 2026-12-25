/** A chat confirmation is a short-lived, session-bound capability, never an interpretation of assistant prose. */
export interface PendingChatCommand {
  scope: string;
  prompt: string;
  createdAt: number;
}
export type ChatCommandResult =
  | { kind: "confirm"; pending: PendingChatCommand }
  | { kind: "cancelled" }
  | { kind: "unbound_confirmation" }
  | { kind: "execute"; prompt: string; confirmed: boolean };

// Exact short replies only, with the politeness dressing voice dictation adds
// ("yes please", "yeah, go ahead", "no thanks"); anything qualified
// ("yes but wait", "ok cancel it") still does not confirm or cancel.
const YES = /^(?:(?:yes|yeah|yep|sure|ok|okay)[\s,]+)?(?:please[\s,]+)?(?:go ahead|do it|confirm|proceed|approve it|yes|yeah|yep|sure|ok|okay)(?:[\s,]+please)?[\s!.]*$/i;
const NO = /^(?:(?:no|nope)[\s,]+)?(?:cancel(?: that| it)?|never mind|not now|don['’]t proceed|don['’]t do it|no|nope)(?:[\s,]+(?:please|thanks|thank you))?[\s!.]*$/i;
const ACTION = /^(?:(?:please|can you|could you|would you|i want you to|i want to|let's|now)\s+)*(?:change\b|update\b|adjust\b|use\b|cancel\b|stop\b|abort\b|reject\b|request edit\b|show sample\b|preview\b|draft\b|write\b|turn\b|enable\b|disable\b|resume\b|pause\b|generate\b|create\b|make\b|design\b|draw\b|render\b|retry\b|regenerate\b|publish\b|schedule\b|set\b|switch\b|activate\b|approve\b|ship\b|connect\b|log\s*in\b|sign\s*in\b)/i;
const RESEARCH_ADD = /^(?:(?:please|can you|could you|would you)\s+)*(?:research this|study this|add this channel|add this creator|add this video|add this as research)\b.*https?:\/\//i;
const WRITE = /\b(?:production|video|film|movie|clip|scene|character|storyboard|screenplay|script|episode|series|short|reel|cut|autonomous mode|full auto|copilot mode|semi auto|publish|schedule|cadence|format|aspect|duration|length|model|workspace|landscape|portrait|16:9|9:16|\d+\s*(?:seconds?|sec|minutes?|min|s|m)\b)\b/i;
export const isExplicitChatAction = (prompt: string): boolean => ACTION.test(prompt.trim()) || /^(?:from now on|always use)\b/i.test(prompt.trim()) || /^(?:episode\s+\d+|continue the story)[\s.!]*$/i.test(prompt.trim());
export function resolveScopedChatCommand(prompt: string, scope: string, pending: PendingChatCommand | null, now = Date.now()): ChatCommandResult {
  const clean = prompt.trim();
  const valid = Boolean(scope && pending?.scope === scope && now - pending.createdAt >= 0 && now - pending.createdAt <= 15 * 60_000);
  if (YES.test(clean)) return valid ? { kind: "execute", prompt: pending!.prompt, confirmed: true } : { kind: "unbound_confirmation" };
  if (NO.test(clean) && valid) return { kind: "cancelled" };
  // Read-only questions and negation must not trigger the mutation path.
  if (RESEARCH_ADD.test(clean) || (isExplicitChatAction(clean) && (WRITE.test(clean) || /^(?:from now on|always use)\b/i.test(clean)) && !/^(?:please\s+)?(?:connect|log\s*in|sign\s*in)\b/i.test(clean))) {
    return scope ? { kind: "confirm", pending: { scope, prompt: clean, createdAt: now } } : { kind: "unbound_confirmation" };
  }
  return { kind: "execute", prompt: clean, confirmed: false };
}

export function explicitYoutubeConnection(prompt: string): boolean {
  return /^(?:(?:please|can you|could you|i want to)\s+)*(?:connect|log\s*in(?:\s+to)?|sign\s*in(?:\s+to)?)\s+(?:my\s+)?youtube(?:\s+(?:channel|account))?[\s.!]*$/i.test(prompt.trim());
}

/** Existing topic planner cadence settings only, not a promise to publish. */
export function parseChatCadence(prompt: string): { longFormPerWeek?: number; shortsPerDay?: number; timezone?: string } | null {
  if (!/^(?:(?:please|can you|could you)\s+)*(?:set|change|update)\s+(?:the\s+)?(?:production\s+|content\s+)?(?:cadence|schedule)\b/i.test(prompt)) return null;
  // A count is a whole number as written: the bare \d+ below used to read
  // "-2 shorts/day" as 2, "1.5 shorts per day" as 5, "1/2 shorts" as 2 and
  // "1,000 shorts" as 0, silently applying a cadence nobody asked for.
  // Reject the whole command, like an over-limit count, rather than
  // applying the remaining fields around a count that cannot be honoured.
  if (/(?:[-−]\s*\d+|\d+\s*[.,/]\s*\d+|\.\d+)\s*(?:long[- ]?forms?|shorts?)\b/i.test(prompt)) return null;
  const long = prompt.match(/\b(\d+)\s+long[- ]?forms?(?:\s+videos?)?\s*(?:\/|per\s+)\s*week\b/i);
  const shorts = prompt.match(/\b(\d+)\s+shorts?\s*(?:\/|per\s+)\s*day\b/i);
  const tz = prompt.match(/\b(?:time\s*zone)\s*[:=]?\s*([A-Za-z_]+\/[A-Za-z_]+(?:\/[A-Za-z_]+)?|UTC)\b/i);
  const result: { longFormPerWeek?: number; shortsPerDay?: number; timezone?: string } = {};
  if (long) { const n=Number(long[1]); if(n>8) return null; result.longFormPerWeek=n; }
  if (shorts) { const n=Number(shorts[1]); if(n>12) return null; result.shortsPerDay=n; }
  if(tz){try{new Intl.DateTimeFormat('en',{timeZone:tz[1]}).format();result.timezone=tz[1]}catch{return null}}
  return Object.keys(result).length ? result : null;
}
