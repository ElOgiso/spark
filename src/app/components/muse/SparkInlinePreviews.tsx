import React from "react";
import { FileText, Link2, ExternalLink } from "lucide-react";
import type { InlinePreview } from "../../services/chat/inlinePreview";

/** Inline preview cards: media plays/shows in chat; files and links open out. */
export function SparkInlinePreviews({ previews }: { previews: InlinePreview[] }) {
  if (!previews.length) return null;
  return (
    <div className="spark-inline-previews">
      {previews.map((p, i) => (
        <figure key={p.url + i} className="spark-inline-preview">
          {p.kind === "image" && (
            <a href={p.url} target="_blank" rel="noopener noreferrer">
              <img src={p.url} alt={p.label} loading="lazy" />
            </a>
          )}
          {p.kind === "video" && /\.(?:mp4|webm|mov|m4v)(?:\?.*)?$/i.test(p.url) && (
            <video controls playsInline preload="metadata" src={p.url} aria-label={p.label} />
          )}
          {p.kind === "audio" && <audio controls preload="metadata" src={p.url} aria-label={p.label} />}
          {(p.kind === "file" || p.kind === "link" || (p.kind === "video" && !/\.(?:mp4|webm|mov|m4v)(?:\?.*)?$/i.test(p.url))) && (
            <a className="spark-inline-preview-link" href={p.url} target="_blank" rel="noopener noreferrer">
              {p.kind === "file" ? <FileText size={16} /> : <Link2 size={16} />}
              <span>{p.label}</span><ExternalLink size={13} />
            </a>
          )}
          {(p.kind === "image" || p.kind === "video" || p.kind === "audio") && (
            <figcaption>{p.label}</figcaption>
          )}
        </figure>
      ))}
    </div>
  );
}
