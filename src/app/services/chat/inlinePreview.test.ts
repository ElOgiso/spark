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
