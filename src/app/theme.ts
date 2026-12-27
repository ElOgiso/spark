export type ThemeMode = "violet" | "slate" | "light" | "spark_media" | "spark_chat";

export const THEME_KEY = "spark_app_theme";
export const THEME_RELEASE_KEY = "spark_approved_ui_default_v16";

export const THEME_OPTIONS: { id: ThemeMode; name: string; desc: string; previewColor: string }[] = [
  {
    id: "spark_chat",
    name: "Spark Chat",
    desc: "Chat-first workspace, review and cinematic studio",
    previewColor: "bg-gradient-to-r from-fuchsia-600 via-purple-700 to-indigo-900",
  },
  {
    id: "violet",
    name: "Obsidian & Electric Violet (Dark)",
    desc: "Deep obsidian canvas with luminous purple & electric violet accents",
    previewColor: "bg-gradient-to-r from-purple-600 via-fuchsia-600 to-indigo-600",
  },
  {
    id: "slate",
    name: "Classic Media OS Slate (Dark)",
    desc: "Clean dark neutral slate with high contrast monochrome & blue highlights",
    previewColor: "bg-gradient-to-r from-slate-700 via-zinc-800 to-neutral-900",
  },
  {
    id: "light",
    name: "Studio Light (Light)",
    desc: "Clean off-white studio layout with dark crisp typography and subtle borders",
    previewColor: "bg-gradient-to-r from-neutral-100 via-stone-200 to-zinc-300",
  },
  {
    id: "spark_media",
    name: "Spark Media",
    desc: "Mobile Home uses the Spark Media layout.",
    previewColor: "bg-gradient-to-r from-fuchsia-600 via-purple-700 to-cyan-500",
  },
];

export function getStoredTheme(): ThemeMode {
  if (typeof window === "undefined") return "spark_chat";
  try {
    const stored = localStorage.getItem(THEME_KEY);
    // Existing browser preferences predate the approved design. Present it once
    // by default; every deliberate choice after this release is respected.
    if (localStorage.getItem(THEME_RELEASE_KEY) !== "1") return "spark_chat";
    if (stored === "system") {
      localStorage.setItem(THEME_KEY, "violet");
      return "violet";
    }
    if (stored && ["violet", "slate", "light", "spark_media", "spark_chat"].includes(stored)) {
      return stored as ThemeMode;
    }
  } catch (e) {
    console.warn("Could not read stored theme:", e);
  }
  return "spark_chat";
}

export function applyTheme(theme: ThemeMode): boolean {
  if (typeof window === "undefined") return false;
  const root = document.documentElement;
  
  // Remove existing theme classes
  root.classList.remove("theme-violet", "theme-slate", "theme-light", "dark", "light");

  const effectiveTheme: ThemeMode = (theme as string) === "system" ? "violet" : theme;

  if (effectiveTheme === "violet" || effectiveTheme === "spark_media" || effectiveTheme === "spark_chat") {
    root.classList.add("theme-violet", "dark");
  } else if (effectiveTheme === "slate") {
    root.classList.add("theme-slate", "dark");
  } else if (effectiveTheme === "light") {
    root.classList.add("theme-light", "light");
  }

  try {
    localStorage.setItem(THEME_KEY, effectiveTheme);
    localStorage.setItem(THEME_RELEASE_KEY, "1");
    // Verified receipt: only report success when the stored preference reads
    // back as the theme just applied, so chat/settings Done receipts are
    // truthful instead of assuming the write landed (private mode / quota
    // can silently drop localStorage writes).
    const saved =
      localStorage.getItem(THEME_KEY) === effectiveTheme &&
      localStorage.getItem(THEME_RELEASE_KEY) === "1";
    window.dispatchEvent(new Event("spark_theme_change"));
    return saved;
  } catch (e) {
    console.warn("Could not save theme preference:", e);
    return false;
  }
}
