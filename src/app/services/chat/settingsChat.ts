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
  ["superSpark", "Chat model", ["chat model", "chat provider", "super spark model", "conversation model"]],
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
  appearance: "Appearance", theme: "Appearance",
};

export function parseSettingsCommand(raw: string): SettingsAction | null {
  const text = raw.trim();
  // Polite dressing is not part of the command or its value: "show my
  // settings please", "can you set automation to balanced?" and "set brand
  // name to Discover Africa please" must parse exactly like the bare forms,
  // never fall through to the model or save "please" into a free-text value.
  const p = clean(text).replace(/^(?:please |can you |could you |would you |spark,? )+/, "")
    .replace(/,? please$/, "");
  if (!p) return null;
  const dressed = text.replace(/^(?:please\s+|can you\s+|could you\s+|would you\s+|spark,?\s*)+/i, "")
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

  // Show the inline setting tab.
  const show = p.match(/^(?:show|open|list|view|see)?\s*(?:my |our |the )?(settings|controls|preferences|setting tab)(?:\s+for\s+(.+))?$/);
  if (show) {
    const section = show[2] ? SECTION_ALIASES[clean(show[2]).split(" ")[0]] : undefined;
    return { type: "show", section };
  }

  // turn X on/off
  const toggle = p.match(/^turn\s+(.+?)\s+(on|off)$/);
  if (toggle) {
    const def = findDef(toggle[1]);
    const option = def && matchOption(def, toggle[2]);
    if (def && option) return setAction(def, option.value, option.label);
  }

  // set/change/switch/update X to Y
  const set = dressed.match(/^(?:set|change|switch|update|make)\s+(.+?)\s+(?:to|as|=)\s+(.+)$/i);
  if (set) {
    const def = findDef(set[1]);
    if (def) {
      if (def.freeText) {
        const value = set[2].trim().replace(/[.!]+$/, "");
        if (value) return setAction(def, value, value);
      } else {
        const option = matchOption(def, set[2]);
        if (option) return setAction(def, option.value, option.label);
        return { type: "show", section: def.section, focusKey: def.key };
      }
    }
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
