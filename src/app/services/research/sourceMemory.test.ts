import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  beginIndexing,
  citationFor,
  classifySource,
  completeIndexing,
  createSourceMemory,
  findDuplicate,
  removeSource,
  searchSourceMemory,
  sourceChunksFingerprint,
  sourceStatusSummary,
} from "./sourceMemory";

describe("sourceMemory", () => {
  it("classifies youtube video forms to one canonical id", () => {
    const a = classifySource("https://www.youtube.com/watch?v=dQw4w9WgXcQ&utm_source=x");
    const b = classifySource("https://youtu.be/dQw4w9WgXcQ?si=abc");
    const c = classifySource("https://www.youtube.com/shorts/dQw4w9WgXcQ");
    assert.equal(a.kind, "youtube-video");
    assert.equal(a.canonical, b.canonical);
    assert.equal(a.canonical, c.canonical);
  });

  it("classifies channel, tiktok, instagram, web and file", () => {
    assert.equal(classifySource("https://youtube.com/@MauriceDiscoveredWorld").kind, "youtube-channel");
    assert.equal(classifySource("https://www.tiktok.com/@x/video/123456").kind, "tiktok-video");
    assert.equal(classifySource("https://www.instagram.com/reel/ABC123/").kind, "instagram-post");
    assert.equal(classifySource("https://example.com/post?utm_medium=a").canonical, "https://example.com/post");
    assert.equal(classifySource("notes.pdf").kind, "file");
  });

  it("dedupes within scope, not across scopes, and ignores removed", () => {
    const first = createSourceMemory({ id: "1", input: "https://youtu.be/dQw4w9WgXcQ", scopeId: "ch1" });
    const again = createSourceMemory({ id: "2", input: "https://youtube.com/watch?v=dQw4w9WgXcQ", scopeId: "ch1" });
    const other = createSourceMemory({ id: "3", input: "https://youtu.be/dQw4w9WgXcQ", scopeId: "ch2" });
    assert.equal(findDuplicate([first], again)?.id, "1");
    assert.equal(findDuplicate([first], other), null);
    assert.equal(findDuplicate([removeSource(first).item], again), null);
  });

  it("never reports ready without evidence chunks", () => {
    const item = beginIndexing(createSourceMemory({ id: "1", input: "https://example.com/a", scopeId: "p1" }));
    const failed = completeIndexing(item, [{ text: "  ", startSec: null }]);
    assert.equal(failed.status, "failed");
    assert.match(sourceStatusSummary(failed), /could not add/);
    const ready = completeIndexing(item, [{ text: "Hook lands in 3 seconds", startSec: 3 }]);
    assert.equal(ready.status, "ready");
    assert.ok(ready.indexedAt);
  });

  it("search answers only from ready sources in scope, with citations", () => {
    const ready = completeIndexing(
      createSourceMemory({ id: "1", input: "https://youtu.be/dQw4w9WgXcQ", title: "Ref video", scopeId: "ch1" }),
      [{ text: "The hook promises a result", startSec: 65 }],
    );
    const pending = createSourceMemory({ id: "2", input: "https://example.com/b", scopeId: "ch1" });
    const hits = searchSourceMemory([ready, pending], "ch1", "HOOK");
    assert.equal(hits.length, 1);
    assert.equal(hits[0].citation.label, "Ref video · 1:05");
    assert.equal(searchSourceMemory([ready], "other", "hook").length, 0);
  });

  it("removal drops chunks and receipts honestly; own vs reference kept", () => {
    const own = completeIndexing(
      createSourceMemory({ id: "1", input: "https://youtube.com/@mine", scopeId: "ch1", ownership: "own" }),
      [{ text: "a", startSec: null }, { text: "b", startSec: null }],
    );
    assert.equal(own.ownership, "own");
    const { item, receipt } = removeSource(own);
    assert.equal(item.status, "removed");
    assert.equal(item.chunks.length, 0);
    assert.match(receipt, /2 indexed sections deleted/);
    assert.throws(() => beginIndexing(item));
  });

  it("fingerprints chunk content, ignoring case, spacing and cue ends", () => {
    const a = sourceChunksFingerprint([{ text: "The  hook lands", startSec: 3, endSec: 5 }]);
    const b = sourceChunksFingerprint([{ text: "the hook lands", startSec: 3 }]);
    const shifted = sourceChunksFingerprint([{ text: "the hook lands", startSec: 4 }]);
    assert.equal(a, b);
    assert.notEqual(a, shifted);
  });

  it("search never answers twice from legacy duplicate copies", () => {
    const make = (id: string) =>
      completeIndexing(
        createSourceMemory({ id, input: `pasted-transcript-${id}`, title: "Pasted transcript", scopeId: "ch1" }),
        [{ text: "The hook promises a result", startSec: 65 }],
      );
    const hits = searchSourceMemory([make("1"), make("2")], "ch1", "hook");
    assert.equal(hits.length, 1);
  });

  it("citation without timestamp invents none", () => {
    const item = createSourceMemory({ id: "1", input: "notes.pdf", title: "Notes", scopeId: "p1" });
    assert.equal(citationFor(item, { text: "x", startSec: null }).label, "Notes");
  });
});
