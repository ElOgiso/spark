import { test } from "node:test";
import assert from "node:assert/strict";
import { extractInlinePreviews, harvestResultPreviews, classifyPreviewUrl } from "./inlinePreview";

test("extracts image/video/audio/file/link previews from a reply", () => {
  const text = [
    "Here is the still ![Adesuwa](https://cdn.example.com/adesuwa.png)",
    "Cut: https://cdn.example.com/opening.mp4",
    "Score https://cdn.example.com/score.mp3 and script https://cdn.example.com/script.pdf",
    "Source: [Report](https://example.com/report) plus https://youtube.com/watch?v=abc",
  ].join("\n");
  const kinds = extractInlinePreviews(text).map((p) => p.kind);
  assert.deepEqual(kinds, ["image", "video", "audio", "file", "link", "video"]);
});

test("unsafe and duplicate urls never preview", () => {
  assert.equal(classifyPreviewUrl("javascript:alert(1)"), null);
  assert.equal(classifyPreviewUrl("http://example.com/a.png"), null);
  const previews = extractInlinePreviews("https://example.com/a.png https://example.com/a.png",
    ["https://example.com/a.png"]);
  assert.equal(previews.length, 0);
});

test("harvests provider result media fields and lists", () => {
  const previews = harvestResultPreviews({
    imageUrl: "https://cdn.example.com/i.png",
    attachments: [{ url: "https://cdn.example.com/v.mp4", title: "Clip" }, "https://example.com/page"],
    audioUrl: "blob:unsafe",
  });
  assert.deepEqual(previews.map((p) => p.kind), ["image", "video", "link"]);
});

test("markdown image syntax does not override what the url actually is", () => {
  // A video/file in image syntax previews as itself, not a broken image;
  // a data type classify rejects never previews; an extensionless https
  // image (common CDN shape) still previews as the image it claims to be.
  assert.equal(extractInlinePreviews("![cut](https://cdn.example.com/opening.mp4)")[0]?.kind, "video");
  assert.equal(extractInlinePreviews("![script](https://cdn.example.com/script.pdf)")[0]?.kind, "file");
  assert.equal(extractInlinePreviews("![x](data:image/svg+xml;base64,PHN2Zz4=)").length, 0);
  assert.equal(extractInlinePreviews("![still](https://cdn.example.com/still?id=1)")[0]?.kind, "image");
  assert.equal(extractInlinePreviews("![still](data:image/png;base64,iVBORw0KGgo=)")[0]?.kind, "image");
});

test("video hosts match exactly or as subdomains, never as substrings", () => {
  assert.equal(classifyPreviewUrl("https://www.youtube.com/watch?v=abc"), "video");
  assert.equal(classifyPreviewUrl("https://youtu.be/abc"), "video");
  assert.equal(classifyPreviewUrl("https://notyoutube.com/watch?v=abc"), "link");
  assert.equal(classifyPreviewUrl("https://youtube.com.evil.example/watch"), "link");
});
