/**
 * Inline settings control for Super Spark chat.
 *
 * Every app setting a user can set or select is registered here once.
 * Chat parses an explicit request into a typed action; AIChatModal executes
 * it through the existing SparkContext actions (the same ones the settings
 * screens use), shows the setting card inline, and collapses the card to a
 * one-line receipt once the task is done so the chat never stays cramped.
 *
 * Rules: an explicit "set X to Y" auto-applies; anything that can publish,
 * spend, or destroy asks for confirmation first; secrets (API keys) are
 * never accepted in chat; OAuth connections open the real connect flow.
 */

export interface SettingOption { value: string; label: string; aliases?: string[] }
export interface SettingDef {
  key: string;
  section: string;
  label: string;
  aliases: string[];
  options?: SettingOption[];
  freeText?: boolean;
  /** Value (or any value when "*") that must be confirmed before applying. */
  confirmFor?: string;
  confirmReason?: string;
}

const opt = (value: string, label = value, aliases?: string[]): SettingOption => ({ value, label, aliases });

export const PROVIDER_OPTIONS: SettingOption[] = [
  opt("auto", "Auto"), opt("muse", "Muse"), opt("openai", "OpenAI", ["gpt", "chatgpt"]),
  opt("gemini", "Gemini", ["google"]), opt("claude", "Claude", ["anthropic"]),
  opt("grok", "Grok", ["xai"]), opt("elevenlabs", "ElevenLabs", ["eleven labs"]),
  opt("higgsfield", "Higgsfield"), opt("kling", "Kling"), opt("seedance", "Seedance"),
  opt("luma", "Luma"), opt("runway", "Runway"),
];

const ROUTING: Array<[string, string, string[]]> = [
  ["superSpark", "Chat model", ["chat model", "chat provider", "super spark model", "conversation model", "provider", "ai provider", "model"]],
  ["research", "Research model", ["research model", "research provider"]],
  ["videoUnderstanding", "Video understanding model", ["video understanding model", "video watching model"]],
  ["production", "Production model", ["production model", "production compiler model"]],
  ["automation", "Automation model", ["automation model", "autonomous engine model"]],
  ["executive", "Executive model", ["executive model"]],
  ["analytics", "Analytics model", ["analytics model"]],
  ["publishing", "Publishing model", ["publishing model"]],
  ["scheduling", "Scheduling model", ["scheduling model"]],
  ["memory", "Memory model", ["memory model"]],
  ["review", "Review model", ["review model"]],
  ["storyboardImages", "Storyboard image model", ["storyboard model", "image model", "storyboard image model", "image provider"]],
  ["videoGeneration", "Video generation model", ["video model", "video generation model", "video provider", "clip model"]],
  ["voice", "Voice model", ["voice model", "voice provider", "tts model"]],
];

export const SETTING_DEFS: SettingDef[] = [
  // Brand
  { key: "brand.name", section: "Brand", label: "Brand name", aliases: ["brand name", "workspace name", "channel name"], freeText: true },
  { key: "brand.niche", section: "Brand", label: "Niche", aliases: ["niche", "brand niche"], freeText: true },
  { key: "brand.archetype", section: "Brand", label: "Archetype", aliases: ["archetype", "brand archetype"], freeText: true },
  { key: "brand.purpose", section: "Brand", label: "Purpose", aliases: ["purpose", "brand purpose"], freeText: true },
  { key: "brand.audience", section: "Brand", label: "Audience", aliases: ["audience", "target audience"], freeText: true },
  // Character & voice
  { key: "character.name", section: "Character & voice", label: "Character name", aliases: ["character name", "host name"], freeText: true },
  { key: "character.role", section: "Character & voice", label: "Character role", aliases: ["character role", "host role"], freeText: true },
  { key: "character.style", section: "Character & voice", label: "Character style", aliases: ["character style", "host style", "visual style"], freeText: true },
  { key: "character.voiceName", section: "Character & voice", label: "Narrator voice", aliases: ["narrator voice", "voice name", "brand voice"], freeText: true },
  { key: "character.voiceLanguage", section: "Character & voice", label: "Voice language", aliases: ["voice language", "language", "accent"], freeText: true },
  { key: "character.voiceTone", section: "Character & voice", label: "Voice tone", aliases: ["voice tone"], freeText: true },
  // Automation & production
  { key: "automationMode", section: "Automation", label: "Automation mode", aliases: ["automation", "automation mode", "control mode"],
    options: [opt("manual", "Manual"), opt("balanced", "Balanced", ["approve actions", "approval"]), opt("autonomous", "Autonomous", ["full", "full auto"])],
    confirmFor: "autonomous", confirmReason: "Autonomous mode lets Spark publish without asking each time." },
  { key: "productionMode", section: "Automation", label: "Production mode", aliases: ["production mode"],
    options: [opt("Narrator"), opt("Hybrid"), opt("Cinematic")] },
  { key: "productionGeneration", section: "Automation", label: "Production generation", aliases: ["production generation", "generation switch", "production"],
    options: [opt("on", "On"), opt("off", "Off")],
    confirmFor: "on", confirmReason: "Turning generation on lets productions spend credits when they run." },
  // Format
  { key: "format.contentFormat", section: "Format", label: "Show format", aliases: ["show format", "content format", "format"],
    options: [opt("faceless", "Faceless"), opt("host", "Host"), opt("story", "Story"), opt("anime", "Anime")] },
  { key: "format.visualGenre", section: "Format", label: "Visual genre", aliases: ["visual genre", "genre", "look", "visual style genre"],
    options: [opt("auto", "Auto"), opt("cinematic", "Cinematic"), opt("realistic", "Realistic"), opt("anime", "Anime"),
      opt("donghua_wuxia", "Wuxia / Donghua", ["wuxia", "donghua"]), opt("cartoon_3d", "3D Cartoon", ["3d cartoon", "3d"]),
      opt("documentary", "Documentary"), opt("horror", "Horror"), opt("noir", "Noir"), opt("cyberpunk", "Cyberpunk"),
      opt("music_video", "Music Video", ["music video"]), opt("commercial", "Commercial"), opt("western", "Western"),
      opt("stop_motion", "Stop Motion", ["stop motion"]), opt("comic", "Comic", ["graphic novel"])] },
  { key: "format.aspectMode", section: "Format", label: "Aspect ratio", aliases: ["aspect ratio", "aspect", "orientation"],
    options: [opt("portrait", "Portrait 9:16", ["9:16", "vertical"]), opt("landscape", "Landscape 16:9", ["16:9", "horizontal", "wide"]), opt("dynamic", "Dynamic")] },
  { key: "format.targetDurationSec", section: "Format", label: "Target length", aliases: ["target length", "video length", "duration", "length"],
    options: [["15", "15s"], ["30", "30s"], ["60", "1m"], ["180", "3m"], ["300", "5m"], ["600", "10m"], ["900", "15m"], ["1200", "20m"], ["1800", "30m"], ["2700", "45m"], ["3600", "60m"]]
      .map(([v, l]) => opt(v, l, [v + "s", v + " seconds", l.replace("m", " minutes"), l.replace("m", " minute")])) },
  { key: "format.cinematicCraft", section: "Format", label: "Cinematic craft", aliases: ["cinematic craft"],
    options: [opt("on", "On"), opt("off", "Off")] },
  { key: "format.singleLocation", section: "Format", label: "Single locked location", aliases: ["single location", "locked location", "location lock"],
    options: [opt("on", "On"), opt("off", "Off")] },
  { key: "format.preferredVideoProvider", section: "Format", label: "Preferred video provider", aliases: ["preferred video provider", "clip provider"],
    options: PROVIDER_OPTIONS },
  // Credit controls
  { key: "credit.thumbnailCount", section: "Credit controls", label: "Thumbnail variants", aliases: ["thumbnail count", "thumbnail variants", "thumbnails"],
    options: [opt("1"), opt("2"), opt("3")] },
  { key: "credit.keyframeCount", section: "Credit controls", label: "Keyframes", aliases: ["keyframe count", "keyframes", "storyboard count", "panels"],
    options: [opt("1"), opt("2"), opt("3"), opt("4"), opt("5"), opt("6")] },
  { key: "credit.maxVideoClips", section: "Credit controls", label: "Max video clips", aliases: ["max video clips", "max clips", "clip count"],
    options: [opt("1"), opt("2"), opt("3"), opt("4"), opt("5"), opt("6")] },
  { key: "credit.shortsDurationSec", section: "Credit controls", label: "Shorts clip length", aliases: ["shorts duration", "shorts clip length", "shorts video duration"],
    options: [opt("5", "5s"), opt("8", "8s"), opt("10", "10s"), opt("15", "15s")] },
  { key: "credit.cinematicDurationSec", section: "Credit controls", label: "Cinematic clip length", aliases: ["cinematic duration", "cinematic clip length", "cinematic video duration"],
    options: [opt("8", "8s"), opt("12", "12s"), opt("15", "15s"), opt("20", "20s")] },
  // AI models
  ...ROUTING.map(([cat, label, aliases]): SettingDef => ({
    key: "ai.routing." + cat, section: "AI models", label, aliases, options: PROVIDER_OPTIONS,
  })),
  // Appearance
  { key: "theme", section: "Appearance", label: "Theme", aliases: ["theme", "appearance"],
    options: [opt("spark_chat", "Spark Chat", ["spark chat", "approved", "new"]), opt("violet", "Obsidian Violet", ["violet", "obsidian"]),
      opt("slate", "Classic Slate", ["slate", "classic", "old"]), opt("light", "Studio Light", ["light"]),
      opt("spark_media", "Spark Media", ["spark media", "media"])] },
];

export const SETTING_SECTIONS = [...new Set(SETTING_DEFS.map((d) => d.section))];
export const settingDef = (key: string) => SETTING_DEFS.find((d) => d.key === key);

export type SettingsAction =
  | { type: "show"; section?: string; focusKey?: string }
  | { type: "query"; key: string; label: string }
  | { type: "set"; key: string; value: string; label: string; display: string; needsConfirm: boolean; reason?: string }
  | { type: "confirm" }
  | { type: "cancel" }
  | { type: "research"; query: string }
  | { type: "open"; page: string; label: string; note: string }
  | { type: "remember"; text: string }
  | { type: "destructive"; kind: "wipe-learning"; label: string };

const clean = (s: string) => s.trim().toLowerCase().replace(/[.!?]+$/, "").replace(/\s+/g, " ");

function matchOption(def: SettingDef, raw: string): SettingOption | undefined {
  const v = clean(raw).replace(/^the /, "");
  return def.options?.find((o) =>
    [o.value, o.label, ...(o.aliases || [])].some((a) => clean(a) === v));
}

function findDef(name: string): SettingDef | undefined {
  const n = clean(name).replace(/^(?:my|the|our) /, "");
  // Longest alias first so "video generation model" beats "format" etc.
  const sorted = [...SETTING_DEFS].sort((a, b) =>
    Math.max(...b.aliases.map((x) => x.length)) - Math.max(...a.aliases.map((x) => x.length)));
  return sorted.find((d) => d.aliases.some((a) => n === a || n.endsWith(" " + a)));
}

const SECTION_ALIASES: Record<string, string> = {
  brand: "Brand", character: "Character & voice", voice: "Character & voice",
  automation: "Automation", format: "Format", credit: "Credit controls",
  credits: "Credit controls", ai: "AI models", models: "AI models", model: "AI models",
  provider: "AI models", providers: "AI models",
  appearance: "Appearance", theme: "Appearance",
  channel: "Channels", channels: "Channels",
  account: "Channels", accounts: "Channels",
  notification: "Notifications", notifications: "Notifications",
  billing: "Billing", subscription: "Subscription", usage: "Usage",
  team: "Team", privacy: "Privacy", data: "Data",
  security: "Security", help: "Help",
  agreement: "Agreements", agreements: "Agreements",
  approval: "Approvals", approvals: "Approvals",
  calendar: "Calendar", insight: "Insights", insights: "Insights",
  project: "Projects", projects: "Projects",
  follower: "Followers", followers: "Followers", revenue: "Revenue",
  asset: "Assets", assets: "Assets", idea: "Ideas", ideas: "Ideas",
  script: "Scripts", scripts: "Scripts",
  draft: "Drafts", drafts: "Drafts", library: "Library", queue: "Queue",
  post: "Posts", posts: "Posts", video: "Videos", videos: "Videos",
  publishing: "Publishing",
};

export function parseSettingsCommand(raw: string): SettingsAction | null {
  const text = raw.trim();
  // Polite dressing is not part of the command or its value: "show my
  // settings please", "can you set automation to balanced?" and "set brand
  // name to Discover Africa please" must parse exactly like the bare forms,
  // never fall through to the model or save "please" into a free-text value.
  // Phone typing is messy: "I want to chnage the provider to Gpt for chat"
  // (real user report 2026-12-26) must parse like "change chat provider to
  // GPT", not fall through to the model saying it cannot switch providers.
  // Intent prefixes and common command-word typos are normalised for
  // matching only; free-text values keep the user's own words via `dressed`.
  const fixTypos = (s: string) => s
    .replace(/\b(?:chnage|chagne|chnage|chnge)\b/g, "change")
    .replace(/\bswtich\b/g, "switch").replace(/\bsetttings?\b/g, "settings")
    .replace(/\bprovder\b/g, "provider").replace(/\bgenration\b/g, "generation")
    .replace(/\bprodution\b/g, "production");
  const p = fixTypos(clean(text)
    .replace(/^(?:please |can you |could you |would you |spark,? |i want to |i need to |i would like to |i'd like to |help me )+/, "")
    .replace(/,? please$/, ""));
  if (!p) return null;
  const dressed = text.replace(/^(?:please\s+|can you\s+|could you\s+|would you\s+|spark,?\s*|i want to\s+|i need to\s+|i would like to\s+|i'd like to\s+|help me\s+)+/i, "")
    .replace(/,?\s+please[.!?]*$/i, "");

  // Internet research — explicit only, never hijacks ordinary chat.
  const research = dressed
    .match(/^(?:research|search (?:the )?(?:internet|web|online)(?: for)?|look up|google|check online(?: for)?)\s+(.+)$/i);
  if (research && !/^(?:my|our) (?:channel|analytics|credits|settings)\b/i.test(research[1])) {
    const query = research[1].replace(/\s+online$/i, "").replace(/[.!?]+$/, "").trim();
    if (query.length >= 3) return { type: "research", query };
  }

  if (/^(?:confirm|yes,? (?:do it|confirm|apply it)|apply it|do it)$/.test(p)) return { type: "confirm" };
  if (/^(?:cancel|never ?mind|forget it|don'?t)$/.test(p)) return { type: "cancel" };

  const remember = dressed.match(/^remember(?: that)?\s+(.+)$/i);
  if (remember && remember[1].trim().length >= 4) return { type: "remember", text: remember[1].trim() };

  // Secrets never go through chat.
  if (/\bapi key\b/.test(p) && /\b(?:set|add|enter|use|save|change)\b/.test(p)) {
    return { type: "open", page: "home", label: "API keys",
      note: "Never paste an API key in chat. Add it in Settings, where it is stored securely — I have opened Settings for you." };
  }
  // OAuth connections use the real connect flow, never a fake inline success.
  const connect = p.match(/^(?:connect|link|add)\s+(?:my\s+)?(youtube|x|twitter|tiktok|instagram|facebook|linkedin|threads)\b/);
  if (connect) {
    const name = connect[1] === "x" || connect[1] === "twitter" ? "X" : connect[1][0].toUpperCase() + connect[1].slice(1);
    return { type: "open", page: "channels", label: name + " connection",
      note: "Connecting " + name + " needs its secure sign-in, so I have opened Channels — tap Connect there and you will come straight back here." };
  }
  if (/^(?:delete|remove) (?:my )?(?:account|workspace|brand)$/.test(p)) {
    return { type: "open", page: "home", label: "Delete account",
      note: "Deleting is permanent, so it finishes in Settings with its own confirmation — I have opened Settings for you. Nothing has been deleted." };
  }
  if (/^(?:wipe|clear|erase) (?:my )?(?:workspace )?learning(?: data)?$/.test(p)) {
    return { type: "destructive", kind: "wipe-learning", label: "Wipe workspace learning" };
  }

  // "Show my channels" / "show my account" name the connected-accounts
  // surface directly, with no "settings" word. Signed-in QC 2026-12-28:
  // the same phrase non-deterministically opened the generic Settings
  // index or fell through to the model, never the focused Channels card
  // that already exists. Parse it deterministically; exact phrase only,
  // so "show my account balance" still belongs to the credits card.
  // "Show my connections" names the same surface. Signed-in QC
  // 2026-12-29: it fell through to the model, then briefly to the
  // connect chooser, which asks which account to connect instead of
  // showing existing connections and their status. Exact phrase only,
  // so "show my connections in Lagos" stays prose and "show my
  // connected accounts" keeps its diagnostics route.
  if (/^(?:show|open|list|view|see)\s+(?:my\s+|our\s+|the\s+)?(?:channels?|accounts?|(?:account\s+)?connections?)$/.test(p)) {
    return { type: "show", section: "Channels" };
  }
  // "Show my notifications" names the notifications surface directly.
  // Signed-in QC 2026-12-28: it fell through to the model, which said it
  // had no notifications feed or settings panel to show, instead of the
  // one focused honest card. Exact phrase only.
  if (/^(?:show|open|list|view|see)\s+(?:my\s+|our\s+|the\s+)?notifications?$/.test(p)) {
    return { type: "show", section: "Notifications" };
  }
  // "Show my billing / subscription / usage" name the billing surface
  // directly. Signed-in QC 2026-12-30: all three fell through to the
  // model and came back as plain-text deflections with no card, even
  // though the honest facts are known (real credit balance, no
  // subscription, payment method or checkout in Spark yet). One
  // focused card states exactly that; it invents no plan, price,
  // invoice or usage history. Each phrase opens its own titled card
  // (Billing / Subscription / Usage) — signed-in re-QC 2026-12-30
  // judged one combined Billing card not focused enough for the
  // subscription and usage asks. Exact phrase only, so "show my
  // subscription ideas" stays prose, "show my plan" keeps its
  // production-plan route, and "show my credits" stays the credits card.
  const billingAsk = p.match(/^(?:show|open|list|view|see)\s+(?:my\s+|our\s+|the\s+)?(billing|subscription|usage)$/);
  if (billingAsk) {
    return { type: "show", section: billingAsk[1][0].toUpperCase() + billingAsk[1].slice(1) };
  }
  // "Show my team" names the team surface directly. Signed-in QC
  // 2026-12-30: it fell through to the model and stalled as truncated
  // plain text with no card. The chat payload carries no member list,
  // so the focused Team card states that plainly and invents no
  // members, roles or invites. Exact phrase only, so "show my team
  // building ideas" stays prose.
  if (/^(?:show|open|list|view|see)\s+(?:my\s+|our\s+|the\s+)?team$/.test(p)) {
    return { type: "show", section: "Team" };
  }
  // "Show my privacy / data" name those surfaces directly. Signed-in
  // QC 2026-12-30: both fell through to the model, which printed the
  // raw settings payload as JSON overflowing the chat column, with no
  // card, receipt or Show. Each exact phrase opens its own titled
  // honest card; no privacy controls or data inventory are invented.
  // Exact phrase only, so "show my privacy policy draft" and "show my
  // data analysis" stay prose.
  const privacyAsk = p.match(/^(?:show|open|list|view|see)\s+(?:my\s+|our\s+|the\s+)?(privacy|data)$/);
  if (privacyAsk) {
    return { type: "show", section: privacyAsk[1][0].toUpperCase() + privacyAsk[1].slice(1) };
  }
  // "Show my security / help" name those surfaces directly. Signed-in
  // QC 2026-12-30: both fell through to the model and came back as
  // plain-text deflections with no card, receipt or Show. Each exact
  // phrase opens its own titled honest card; no security controls or
  // help guides are invented. Exact phrase only, so "show my security
  // plan" and "show my help desk ideas" stay prose.
  const securityAsk = p.match(/^(?:show|open|list|view|see)\s+(?:my\s+|our\s+|the\s+)?(security|help)$/);
  if (securityAsk) {
    return { type: "show", section: securityAsk[1][0].toUpperCase() + securityAsk[1].slice(1) };
  }
  // "Show my agreements / approvals / calendar / insights" name those
  // surfaces directly. Signed-in QC 2026-12-30: all four fell through
  // to the model and came back as plain text with no card, receipt or
  // Show; the approvals reply even claimed nothing was waiting, which
  // chat cannot prove. Each exact phrase opens its own titled honest
  // card stating it is not shown in chat yet; no agreements, approval
  // counts, calendar entries or performance figures are invented.
  // Exact phrase only, so "show my calendar ideas", "show my insights
  // report" and "show my agreements draft" stay prose.
  const workspaceAsk = p.match(/^(?:show|open|list|view|see)\s+(?:my\s+|our\s+|the\s+)?(agreements|approvals|calendar|insights)$/);
  if (workspaceAsk) {
    return { type: "show", section: workspaceAsk[1][0].toUpperCase() + workspaceAsk[1].slice(1) };
  }
  // "Show my projects / followers / revenue" likewise (signed-in QC
  // 2026-12-30: all three fell through to plain text, no card,
  // receipt or Show; projects even listed a generating project in
  // prose). Exact phrase opens its own titled honest card; no
  // project list, follower count or revenue figure is invented.
  // Exact phrase only, so "show my projects plan", "show my
  // followers growth ideas" and "show my revenue forecast" stay prose.
  const metricsAsk = p.match(/^(?:show|open|list|view|see)\s+(?:my\s+|our\s+|the\s+)?(projects|followers|revenue)$/);
  if (metricsAsk) {
    return { type: "show", section: metricsAsk[1][0].toUpperCase() + metricsAsk[1].slice(1) };
  }
  // "Show my assets / ideas / scripts" likewise (signed-in QC
  // 2026-12-30: all three fell through to plain text, no card,
  // receipt or Show). Exact phrase opens its own titled honest
  // card; no asset, idea or script list is invented. Exact phrase
  // only, so "show my assets folder", "show my ideas for shorts"
  // and "show my scripts draft" stay prose.
  const libraryAsk = p.match(/^(?:show|open|list|view|see)\s+(?:my\s+|our\s+|the\s+)?(assets|ideas|scripts)$/);
  if (libraryAsk) {
    return { type: "show", section: libraryAsk[1][0].toUpperCase() + libraryAsk[1].slice(1) };
  }
  // "Show my drafts / library / queue" likewise (signed-in QC
  // 2026-12-30: all three fell through to plain text, no card,
  // receipt or Show; drafts even named a generating production in
  // prose). Exact phrase opens its own titled honest card; no
  // draft, library or queue list is invented. Exact phrase only,
  // so "show my drafts folder", "show my library books" and
  // "show my queue position" stay prose.
  const draftsAsk = p.match(/^(?:show|open|list|view|see)\s+(?:my\s+|our\s+|the\s+)?(drafts|library|queue)$/);
  if (draftsAsk) {
    return { type: "show", section: draftsAsk[1][0].toUpperCase() + draftsAsk[1].slice(1) };
  }
  // "Show my posts / videos / publishing" likewise (signed-in QC
  // 2026-12-30: all three fell through to plain text, no card,
  // receipt or Show; the publishing card is a publish-confirmation
  // gate, not a status card, so routing "show" there would be
  // wrong). Exact phrase opens its own titled honest card; no
  // post, video or publishing list is invented and nothing is
  // published by asking. Exact phrase only, so "show my posts
  // ideas", "show my videos folder" and "show my publishing
  // schedule ideas" stay prose.
  const postsAsk = p.match(/^(?:show|open|list|view|see)\s+(?:my\s+|our\s+|the\s+)?(posts|videos|publishing)$/);
  if (postsAsk) {
    return { type: "show", section: postsAsk[1][0].toUpperCase() + postsAsk[1].slice(1) };
  }
  // "Show my research" names the research surface directly. Signed-in QC
  // 2026-12-28: it fell through to the model, which deflected with no
  // card, instead of the one focused Research model row the user can
  // show and change inline. Exact phrase only, so "research trending
  // formats" still runs internet research and "show my research on
  // comedy" stays ordinary chat.
  if (/^(?:show|open|list|view|see)\s+(?:my\s+|our\s+|the\s+)?research(?:\s+(?:model|provider|settings?))?$/.test(p)) {
    return { type: "show", section: "AI models", focusKey: "ai.routing.research" };
  }
  // "Show my models" / "show my voice" name those surfaces directly.
  // Signed-in QC 2026-12-29: both fell through to the model — models
  // came back as truncated plain text with no card, voice as a text
  // summary — instead of the one focused card that already exists for
  // each. Exact phrase only, so "show my voiceover script" and "show
  // my model of the market" stay ordinary chat.
  if (/^(?:show|open|list|view|see)\s+(?:my\s+|our\s+|the\s+)?(?:ai\s+)?(?:models?|providers?)$/.test(p)) {
    return { type: "show", section: "AI models" };
  }
  if (/^(?:show|open|list|view|see)\s+(?:my\s+|our\s+|the\s+)?voice(?:\s+(?:model|provider))?$/.test(p)) {
    return /\s(?:model|provider)$/.test(p)
      ? { type: "show", section: "AI models", focusKey: "ai.routing.voice" }
      : { type: "show", section: "Character & voice" };
  }
  // The remaining settings sections named directly, same defect class.
  // Signed-in QC 2026-12-29: "show my brand / character / automation /
  // format / theme / profile" all fell through to the model and came
  // back as plain-text summaries (theme even answered about visual
  // genre, not the theme) instead of the one focused card that already
  // exists for each section. Exact phrase only, so "show my brand
  // story", "show my format for shorts" and "show my credits" (the
  // credits card) stay themselves. Billing routes to its own honest
  // card above, never to Credit controls (thumbnail/keyframe counts).
  // "Show my workspace" is the same surface: signed-in QC 2026-12-30
  // showed it falling through to the model as plain text with no card,
  // while "show my brand / profile" opened the focused Brand card that
  // holds the workspace name, niche, archetype, purpose and audience.
  // Exact phrase only, so "show my workspace ideas" stays prose and
  // "show my workspace name" keeps its one focused row below.
  const directSection = p.match(
    /^(?:show|open|list|view|see)\s+(?:my\s+|our\s+|the\s+)?(brands?|profile|workspaces?|character|automation|format|theme|appearance|credit controls?)$/);
  if (directSection) {
    const section = {
      brand: "Brand", brands: "Brand", profile: "Brand",
      workspace: "Brand", workspaces: "Brand",
      character: "Character & voice", automation: "Automation",
      format: "Format", theme: "Appearance", appearance: "Appearance",
      "credit control": "Credit controls", "credit controls": "Credit controls",
    }[directSection[1]];
    return { type: "show", section };
  }
  // One single setting named directly. Signed-in QC 2026-12-29: "show
  // my brand name / niche / aspect ratio / thumbnail variants" all fell
  // through to the model and came back as plain text with no card (the
  // thumbnail reply even talked about production being off), instead of
  // the one focused row that already exists for each setting. Exact
  // alias only, longest first, so "show my brand name ideas" and "show
  // my credits" (the credits card) stay themselves; section names above
  // keep winning over a same-word setting alias ("show my automation"
  // is the Automation section, not only the mode row).
  const singleShow = p.match(/^(?:show|open|list|view|see)\s+(?:my\s+|our\s+|the\s+)?(.+)$/);
  if (singleShow) {
    const name = singleShow[1];
    const def = [...SETTING_DEFS]
      .sort((a, b) => Math.max(...b.aliases.map((x) => x.length)) - Math.max(...a.aliases.map((x) => x.length)))
      .find((d) => d.aliases.some((a) => name === a));
    if (def) return { type: "show", section: def.section, focusKey: def.key };
  }

  // Show the inline setting tab, including a section named before the
  // word settings: "open the provider settings" used to fall through to
  // the model, which replied it cannot open settings (2026-12-26).
  const show = p.match(/^(?:show|open|list|view|see|go to)?\s*(?:my |our |the )?(?:(\w+(?: \w+)?) )?(settings|controls|preferences|setting tab)(?:\s+for\s+(.+))?$/);
  if (show && show[1] === "all") return { type: "show", section: "All" };
  if (show && (!show[1] || SECTION_ALIASES[show[1].split(" ")[0]] || SECTION_ALIASES[show[1]])) {
    const section = SECTION_ALIASES[(show[3] ? clean(show[3]).split(" ")[0] : show[1]?.split(" ")[0]) || ""];
    return { type: "show", section };
  }

  // Which provider/model is doing X? Answered from the real routing
  // preference, never by the model claiming it has no visibility.
  const taskKey = (task?: string): string =>
    !task || /chat|conversation/.test(task) ? "ai.routing.superSpark"
    : /image|picture|storyboard/.test(task) ? "ai.routing.storyboardImages"
    : /video|clip/.test(task) ? "ai.routing.videoGeneration"
    : /voice|tts|narration/.test(task) ? "ai.routing.voice"
    : /research/.test(task) ? "ai.routing.research" : "ai.routing.superSpark";
  const providerQuery = p.match(/^(?:which|what|who)(?:'s| is| s)?\s+(?:the\s+)?(?:current\s+)?(?:provider|model)(?:\s+is)?(?:\s+(?:now|currently))?(?:\s+(?:doing|handling|running|powering|used for|for))?\s*(?:the\s+|my\s+)?(chats?|conversation|images?|pictures?|storyboard|videos?|clips?|voice|narration|research)?$/)
    || p.match(/^(?:which|what)\s+(?:provider|model)\s+am i using(?:\s+for\s+(?:the\s+)?(chats?|conversation|images?|videos?|voice|research))?$/)
    || p.match(/^(?:current|my)\s+(chat|image|video|voice|research)?\s*(?:provider|model)$/);
  if (providerQuery) {
    const key = taskKey(providerQuery[1]);
    return { type: "query", key, label: settingDef(key)?.label || "Chat model" };
  }
  const toggleQuery = p.match(/^is\s+(.+?)\s+(on|off)$/);
  if (toggleQuery) {
    const def = findDef(toggleQuery[1]);
    if (def?.options?.some((o) => o.value === "on")) {
      return { type: "query", key: def.key, label: def.label };
    }
  }

  // Toggles in every natural word order. "Turn on production generation"
  // and "turn off production generation" (verb first) used to miss the
  // old turn-X-on pattern, so on the phone nothing could be switched.
  const toggle = p.match(/^(?:turn|switch)\s+(.+?)\s+(on|off)$/)
    || (() => { const m = p.match(/^(?:turn|switch)\s+(on|off)\s+(.+)$/); return m ? [m[0], m[2], m[1]] : null; })()
    || (() => { const m = p.match(/^(enable|activate|disable|deactivate)\s+(.+)$/); return m ? [m[0], m[2], /^(enable|activate)$/.test(m[1]) ? "on" : "off"] : null; })()
    || p.match(/^(.+?)\s+(on|off)$/);
  if (toggle) {
    const def = findDef(toggle[1]);
    const option = def && matchOption(def, toggle[2]);
    if (def && option && (option.value === "on" || option.value === "off")) {
      return setAction(def, option.value, option.label);
    }
  }

  // set/change/switch/update X to Y, with an optional task suffix:
  // "change the provider to GPT for chat" names the chat routing slot.
  const set = dressed.match(/^(?:set|change|chnage|chagne|switch|swtich|update|make)\s+(.+?)\s+(?:to|as|=)\s+(.+)$/i)
    || p.match(/^(?:set|change|switch|update|make)\s+(.+?)\s+(?:to|as|=)\s+(.+)$/);
  if (set) {
    let def = findDef(set[1]);
    let rawValue = set[2].trim();
    const forTask = rawValue.match(/^(.+?)\s+for\s+(?:the\s+)?(chats?|chatting|conversation|images?|pictures?|videos?|clips?|voice|narration|research)$/i);
    if (forTask && def && def.key.startsWith("ai.routing.")) {
      rawValue = forTask[1].trim();
      def = settingDef(taskKey(forTask[2].toLowerCase())) || def;
    }
    if (def) {
      if (def.freeText) {
        const value = rawValue.replace(/[.!]+$/, "");
        if (value) return setAction(def, value, value);
      } else {
        const option = matchOption(def, rawValue);
        if (option) return setAction(def, option.value, option.label);
        return { type: "show", section: def.section, focusKey: def.key };
      }
    }
  }
  // "use GPT for chat" / "use Gemini for images"
  const useFor = p.match(/^use\s+(.+?)\s+for\s+(?:the\s+)?(chats?|chatting|conversation|images?|pictures?|videos?|clips?|voice|narration|research)$/);
  if (useFor) {
    const def = settingDef(taskKey(useFor[2]));
    const option = def && matchOption(def, useFor[1]);
    if (def && option) return setAction(def, option.value, option.label);
    if (def) return { type: "show", section: def.section, focusKey: def.key };
  }

  // change X (no value) -> inline options card for that setting
  const changeOnly = p.match(/^(?:change|edit|adjust|set)\s+(.+)$/);
  if (changeOnly) {
    const def = findDef(changeOnly[1]);
    if (def) return { type: "show", section: def.section, focusKey: def.key };
  }
  return null;
}

function setAction(def: SettingDef, value: string, display: string): SettingsAction {
  const needsConfirm = def.confirmFor === "*" || def.confirmFor === value;
  return { type: "set", key: def.key, value, label: def.label, display, needsConfirm, reason: needsConfirm ? def.confirmReason : undefined };
}

/* ---------- Inline card payload (travels in the message text) ---------- */

export interface SettingsSnapshot {
  values: Record<string, string>;
  accounts?: Array<{ platform: string; username?: string; connected?: boolean }>;
  creditBalance?: number | null;
}
export interface SettingsCardPayload {
  section?: string;
  focusKey?: string;
  values: Record<string, string>;
  accounts?: SettingsSnapshot["accounts"];
  creditBalance?: number | null;
  pendingLabel?: string;
  /** Done / result receipt: card stays encoded so Show can reopen it. */
  collapsed?: boolean;
  receipt?: string;
}

export const SETTINGS_CARD_HEADER = "Spark settings";
export function encodeSettingsCard(payload: SettingsCardPayload): string {
  return SETTINGS_CARD_HEADER + "\n" + JSON.stringify(payload);
}
export function decodeSettingsCard(text: string): SettingsCardPayload | null {
  if (!text.startsWith(SETTINGS_CARD_HEADER + "\n")) return null;
  try {
    const parsed = JSON.parse(text.slice(SETTINGS_CARD_HEADER.length + 1));
    return parsed && typeof parsed === "object" && parsed.values ? parsed : null;
  } catch { return null; }
}

/**
 * One active settings card, at the bottom where the command was sent.
 * Updating the reused card in place left it screens up the history in a
 * long session, so "show settings" / "show all settings" looked
 * unanswered from the composer and stale cards stayed expanded. The
 * modal collapses every superseded card to this receipt and appends the
 * new focused card as the newest message.
 */
export const SETTINGS_CARD_CLOSED_RECEIPT =
  "Settings closed. Ask me to show settings or set anything, any time.";
/**
 * Focused inline, collapse after done (Sparkly 2026-12-26): Done used to
 * replace the card message with plain receipt text, so unlike the credits
 * and plans receipts it had no Show to reopen. Keep the payload encoded
 * with collapsed + receipt; Show re-expands the same focused card. The
 * modal refreshes values on collapse/expand so a reopened card never
 * shows a stale pre-change value.
 */
export function collapseSettingsCardPayload(
  payload: SettingsCardPayload, receipt: string,
): SettingsCardPayload {
  const { pendingLabel: _pending, ...rest } = payload;
  return { ...rest, collapsed: true, receipt };
}
export function expandSettingsCardPayload(
  payload: SettingsCardPayload,
): SettingsCardPayload {
  const { collapsed: _collapsed, receipt: _receipt, ...rest } = payload;
  return rest;
}
export const SETTINGS_CARD_SUPERSEDED_RECEIPT =
  "Settings closed here — the card you asked for is below.";
export function supersededSettingsCardIds(
  messages: { id?: string; sender: string; text: string }[],
): string[] {
  return messages
    .filter((m) => m.sender === "spark" && m.id && decodeSettingsCard(m.text))
    .map((m) => m.id as string);
}

/* ---------- Pending confirmation (scoped, device-local) ---------- */

const pendingKey = (scope: string) => "spark_settings_pending_" + scope;
export function savePendingSettingsAction(scope: string, action: SettingsAction): void {
  try { localStorage.setItem(pendingKey(scope), JSON.stringify(action)); } catch {}
}
export function readPendingSettingsAction(scope: string): SettingsAction | null {
  try {
    const raw = localStorage.getItem(pendingKey(scope));
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && (parsed.type === "set" || parsed.type === "destructive") ? parsed : null;
  } catch { return null; }
}
export function clearPendingSettingsAction(scope: string): void {
  try { localStorage.removeItem(pendingKey(scope)); } catch {}
}

/* ---------- Media generation request (production-off gate) ---------- */

/**
 * Explicit request to generate media now, e.g. "generate an image of a
 * Lagos market". Conservative: a generation verb plus a media noun, and
 * never a question about how generation works. Used only to offer the
 * real Production generation control when generation is off, instead of
 * a dead-end reply; when generation is on the request falls through to
 * the normal production pipeline untouched.
 */
export function mediaGenerationRequestKind(text: string): "image" | "video" | "voice" | null {
  const lower = clean(text);
  if (!lower || /^(how|what|why|when|where|which|who|can you explain|explain)\b/.test(lower)) return null;
  if (!/\b(generate|create|make|draw|render|produce|design)\b/.test(lower)) return null;
  if (/\b(video|clip|film|movie|reel|short)\b/.test(lower)) return "video";
  if (/\b(voice ?over|narration|voice note|audio)\b/.test(lower)) return "voice";
  if (/\b(image|picture|photo|thumbnail|poster|illustration|artwork)\b/.test(lower)) return "image";
  return null;
}

/* ---------- Focused inline card layout (Sparkly 2026-12-26) ---------- */

/**
 * One request = one focused card. A named setting shows alone; a named
 * section shows only that section (AI models slimmed to the four models
 * people actually change, the rest behind an explicit "more" tap); a bare
 * "show settings" shows the section index only. Every row and tab appears
 * together only when the user asked for all settings (section "All").
 */
export const PRIMARY_MODEL_KEYS = [
  "ai.routing.superSpark", "ai.routing.storyboardImages",
  "ai.routing.videoGeneration", "ai.routing.voice",
];
export type SettingsCardLayout =
  | { mode: "single"; rows: SettingDef[] }
  | { mode: "section"; section: string; rows: SettingDef[]; moreRows: SettingDef[] }
  | { mode: "index"; sections: string[] }
  | { mode: "all"; sections: string[] };
export function settingsCardLayout(payload: { section?: string; focusKey?: string }): SettingsCardLayout {
  const focus = payload.focusKey ? settingDef(payload.focusKey) : undefined;
  if (focus) return { mode: "single", rows: [focus] };
  if (payload.section === "All") return { mode: "all", sections: SETTING_SECTIONS };
  // A payload naming the connected-accounts surface by a synonym
  // ("Account", "Channel") is the Channels section, not an unknown
  // section for the generic index.
  if (payload.section && SECTION_ALIASES[payload.section.trim().toLowerCase()] === "Channels") {
    return { mode: "section", section: "Channels", rows: [], moreRows: [] };
  }
  // Notifications has no switchable settings yet (push is not connected);
  // it is still its own focused section with honest copy in the card,
  // never the generic index and never an empty card.
  if (payload.section && SECTION_ALIASES[payload.section.trim().toLowerCase()] === "Notifications") {
    return { mode: "section", section: "Notifications", rows: [], moreRows: [] };
  }
  // Billing likewise: no switchable settings and no subscription or
  // payment data behind it, but its own focused section with honest
  // copy and the real balance, never the generic index or empty card.
  if (payload.section && ["Billing", "Subscription", "Usage", "Team", "Privacy", "Data", "Security", "Help", "Agreements", "Approvals", "Calendar", "Insights", "Projects", "Followers", "Revenue", "Assets", "Ideas", "Scripts", "Drafts", "Library", "Queue", "Posts", "Videos", "Publishing"].includes(
      SECTION_ALIASES[payload.section.trim().toLowerCase()] || "")) {
    const name = SECTION_ALIASES[payload.section.trim().toLowerCase()];
    return { mode: "section", section: name, rows: [], moreRows: [] };
  }
  if (payload.section && payload.section !== "Channels" && payload.section !== "Notifications" && !["Billing", "Subscription", "Usage", "Team", "Privacy", "Data", "Security", "Help", "Agreements", "Approvals", "Calendar", "Insights", "Projects", "Followers", "Revenue", "Assets", "Ideas", "Scripts", "Drafts", "Library", "Queue", "Posts", "Videos", "Publishing"].includes(payload.section)) {
    const rows = SETTING_DEFS.filter((d) => d.section === payload.section);
    // A section name with no settings behind it (signed-in QC 2026-12-28:
    // an unknown section opened an empty card) must never render an
    // empty focused card; fall back to the section index so the user can
    // pick a real section instead.
    if (rows.length === 0) return { mode: "index", sections: SETTING_SECTIONS };
    if (payload.section === "AI models") {
      return { mode: "section", section: payload.section,
        rows: rows.filter((d) => PRIMARY_MODEL_KEYS.includes(d.key)),
        moreRows: rows.filter((d) => !PRIMARY_MODEL_KEYS.includes(d.key)) };
    }
    return { mode: "section", section: payload.section, rows, moreRows: [] };
  }
  if (payload.section === "Channels") return { mode: "section", section: "Channels", rows: [], moreRows: [] };
  if (payload.section === "Notifications") return { mode: "section", section: "Notifications", rows: [], moreRows: [] };
  if (["Billing", "Subscription", "Usage", "Team", "Privacy", "Data", "Security", "Help", "Agreements", "Approvals", "Calendar", "Insights", "Projects", "Followers", "Revenue", "Assets", "Ideas", "Scripts", "Drafts", "Library", "Queue", "Posts", "Videos", "Publishing"].includes(payload.section)) {
    return { mode: "section", section: payload.section, rows: [], moreRows: [] };
  }
  return { mode: "index", sections: SETTING_SECTIONS };
}

/**
 * Card view state for a payload. The modal reuses one card message for
 * every settings command, so the card must re-sync from this whenever the
 * payload changes; useState initial values alone left "show all settings"
 * looking unanswered after a bare "show settings" (signed-in QC
 * 2026-12-27).
 */
export interface SettingsCardViewState {
  showAll: boolean; section?: string; focusKey?: string; moreOpen: boolean;
}
export function settingsCardViewState(payload: { section?: string; focusKey?: string }): SettingsCardViewState {
  const layout = settingsCardLayout(payload);
  return {
    showAll: layout.mode === "all",
    section: layout.mode === "section" ? layout.section : undefined,
    focusKey: layout.mode === "single" ? layout.rows[0].key : undefined,
    moreOpen: layout.mode === "all",
  };
}

/**
 * Apply one parsed "set" through the real settings setters and report only
 * the verified outcome. Brand/character/automation/production/routing
 * setters return Promise<boolean> from the actual persist result (hourly
 * 1260f8e); format/credit already did. Chat used to return true blindly for
 * the first group, so its "Done — X is now Y" receipt could claim a save
 * that never landed. Theme and the production-generation gate are local:
 * their closures return a read-back of what was just written, never a bare
 * true. A missing setter is a failure, not a success.
 */
export interface SettingsSetters {
  updateBrand: (data: any) => Promise<boolean>;
  updateCharacter: (data: any) => Promise<boolean>;
  updateAutomationMode: (value: string) => Promise<boolean>;
  updateProductionMode?: (value: string) => Promise<boolean>;
  toggleProductionGeneration?: (on: boolean) => boolean;
  updateFormatSettings: (data: any) => Promise<boolean>;
  updateCreditSettings: (data: any) => Promise<boolean>;
  updateAISettings?: (settings: any) => Promise<boolean>;
  applyTheme: (value: string) => boolean;
}
export interface SettingsSetCurrent {
  brandAudience?: any;
  characterVoice?: any;
  aiSettings?: any;
}
export async function applySettingsSetVerified(
  action: Extract<SettingsAction, { type: "set" }>,
  setters: SettingsSetters,
  current: SettingsSetCurrent,
): Promise<boolean> {
  const { key, value } = action;
  if (key.startsWith("brand.")) {
    const field = key.slice(6);
    return (await setters.updateBrand(
      field === "audience"
        ? { audience: { ...(current.brandAudience || {}), primary: value } }
        : { [field]: value },
    )) === true;
  }
  if (key.startsWith("character.")) {
    const field = key.slice(10);
    const voice = current.characterVoice || {};
    const data =
      field === "voiceName" ? { voice: { ...voice, name: value } }
      : field === "voiceLanguage" ? { voice: { ...voice, language: value } }
      : field === "voiceTone" ? { voice: { ...voice, tone: value } }
      : { [field]: value };
    return (await setters.updateCharacter(data)) === true;
  }
  if (key === "automationMode") return (await setters.updateAutomationMode(value)) === true;
  if (key === "productionMode") {
    if (!setters.updateProductionMode) return false;
    return (await setters.updateProductionMode(value)) === true;
  }
  if (key === "productionGeneration") {
    if (!setters.toggleProductionGeneration) return false;
    return setters.toggleProductionGeneration(value === "on") === true;
  }
  if (key.startsWith("format.")) {
    const field = key.slice(7);
    const coerced = field === "targetDurationSec" ? Number(value)
      : field === "cinematicCraft" || field === "singleLocation" ? value === "on" : value;
    return (await setters.updateFormatSettings({ [field]: coerced })) === true;
  }
  if (key.startsWith("credit.")) {
    return (await setters.updateCreditSettings({ [key.slice(7)]: Number(value) })) === true;
  }
  if (key.startsWith("ai.routing.")) {
    if (!setters.updateAISettings) return false;
    const cat = key.slice(11);
    const settings = current.aiSettings || { routing: {} };
    return (await setters.updateAISettings({
      ...settings, routing: { ...settings.routing, [cat]: value },
    })) === true;
  }
  if (key === "theme") return setters.applyTheme(value) === true;
  return false;
}

/**
 * The one expanded settings card a settings reply should close before the
 * reply itself appends at the bottom. Signed-in QC 2026-12-27: a typed
 * "set automation to manual" wrote its Done receipt into an old card up
 * the history, so no reply appeared under the command and the next Done
 * overwrote the first. Collapsed receipts are left alone.
 */
export function expandedSettingsCardId(
  messages: { id?: string; sender: string; text: string }[],
): string | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.sender !== "spark" || !m.id) continue;
    const payload = decodeSettingsCard(m.text);
    if (payload && !payload.collapsed) return m.id;
  }
  return undefined;
}
