/**
 * Inline previews for anything a model, provider, or setting brings back
 * to Spark: images, video, audio, files, and links found in a reply are
 * shown in the chat itself, not left as bare URLs. Only https (and data
 * images) preview; everything else stays plain text.
 */
export interface InlinePreview {
  kind: "image" | "video" | "audio" | "file" | "link";
  url: string;
  label: string;
}

const IMAGE_EXT = /\.(?:png|jpe?g|webp|gif|avif|svg)(?:\?.*)?$/i;
const VIDEO_EXT = /\.(?:mp4|webm|mov|m4v)(?:\?.*)?$/i;
const AUDIO_EXT = /\.(?:mp3|wav|m4a|ogg|aac|flac)(?:\?.*)?$/i;
const FILE_EXT = /\.(?:pdf|docx?|xlsx?|pptx?|zip|txt|md|csv|json|srt|vtt)(?:\?.*)?$/i;
const VIDEO_HOSTS = ["youtube.com", "youtu.be", "vimeo.com", "tiktok.com", "instagram.com"];

export function classifyPreviewUrl(url: string): InlinePreview["kind"] | null {
  if (/^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(url)) return "image";
  let parsed: URL;
  try { parsed = new URL(url); } catch { return null; }
  if (parsed.protocol !== "https:") return null;
  const path = parsed.pathname + parsed.search;
  if (IMAGE_EXT.test(path)) return "image";
  if (VIDEO_EXT.test(path)) return "video";
  if (AUDIO_EXT.test(path)) return "audio";
  if (FILE_EXT.test(path)) return "file";
  // Exact host or a real subdomain only: a substring match also claimed
  // notyoutube.com and youtube.com.evil.example as video hosts, so an
  // ordinary (or spoofed) link rendered as a video preview in chat.
  const host = parsed.hostname.toLowerCase();
  if (VIDEO_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return "video";
  return "link";
}

function labelFor(url: string, kind: InlinePreview["kind"], given?: string): string {
  if (given && given.trim()) return given.trim().slice(0, 120);
  try {
    const parsed = new URL(url);
    const name = decodeURIComponent(parsed.pathname.split("/").filter(Boolean).pop() || "");
    return name || parsed.hostname;
  } catch { return kind === "image" ? "Image" : "Link"; }
}

export function extractInlinePreviews(text: string, exclude: string[] = [], max = 6): InlinePreview[] {
  if (!text) return [];
  const seen = new Set(exclude.filter(Boolean));
  const previews: InlinePreview[] = [];
  const push = (url: string, label?: string, forceKind?: InlinePreview["kind"]) => {
    const cleanUrl = url.replace(/[),.;]+$/, "");
    if (!cleanUrl || seen.has(cleanUrl) || previews.length >= max) return;
    // Markdown image syntax is intent, not proof: it used to bypass
    // classification entirely, so ![cut](…/opening.mp4) previewed as a
    // broken image and data:image/svg+xml (rejected by classify) still
    // previewed. Classification decides; the forced kind only upgrades
    // an extensionless https link, where image CDNs commonly live.
    const classified = classifyPreviewUrl(cleanUrl);
    if (!classified) return;
    const kind = forceKind && classified === "link" ? forceKind : classified;
    seen.add(cleanUrl);
    previews.push({ kind, url: cleanUrl, label: labelFor(cleanUrl, kind, label) });
  };
  // Single pass in text order: markdown images/links (labelled) and bare URLs.
  const pattern = /!\[([^\]]*)\]\((https:\/\/[^\s)]+|data:image\/[^\s)]+)\)|\[([^\]]+)\]\((https:\/\/[^\s)]+)\)|(https:\/\/[^\s<>"')\]]+)/g;
  for (const m of text.matchAll(pattern)) {
    if (m[2]) push(m[2], m[1], "image");
    else if (m[4]) push(m[4], m[3]);
    else if (m[5]) push(m[5]);
  }
  return previews;
}

/** Harvest media fields a provider result may carry, as preview lines. */
export function harvestResultPreviews(res: any): InlinePreview[] {
  if (!res || typeof res !== "object") return [];
  const previews: InlinePreview[] = [];
  const seen = new Set<string>();
  const add = (url: unknown, label: string, kind?: InlinePreview["kind"]) => {
    if (typeof url !== "string" || !url || seen.has(url) || previews.length >= 6) return;
    if (!classifyPreviewUrl(url)) return; // https/data-image only, even when kind is known
    const classified = kind || classifyPreviewUrl(url);
    if (!classified) return;
    seen.add(url);
    previews.push({ kind: classified, url, label });
  };
  add(res.imageUrl, "Image", "image");
  add(res.videoUrl, "Video", "video");
  add(res.audioUrl, "Audio", "audio");
  add(res.fileUrl, "File", "file");
  add(res.url, "Link");
  const lists = [res.attachments, res.results, res.files, res.mediaItems];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (typeof item === "string") add(item, labelFor(item, classifyPreviewUrl(item) || "link"));
      else if (item && typeof item === "object") {
        add(item.url || item.imageUrl || item.videoUrl || item.audioUrl || item.fileUrl,
          String(item.title || item.name || item.label || "Result").slice(0, 120));
      }
    }
  }
  return previews;
}

export function previewsToText(previews: InlinePreview[]): string {
  return previews.map((p) => p.kind === "image" ? `![${p.label}](${p.url})` : `[${p.label}](${p.url})`).join("\n");
}
