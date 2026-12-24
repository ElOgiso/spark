import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { handleSourceChatMessage, loadSourceMemory } from "./sourceChat";

function fakeStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
  };
}

const TRANSCRIPT = `[0:00] Maurice: The hook decides everything.
[0:08] Most creators bury the payoff too late.
[0:15] Put the promise in the first three seconds.`;

describe("sourceChat", () => {
  it("queues a bare pasted link honestly, without claiming it was read", () => {
    const storage = fakeStorage();
    const reply = handleSourceChatMessage("https://youtu.be/dQw4w9WgXcQ", "proj1", storage);
    assert.ok(reply);
    assert.match(reply.text, /queued to be read/);
    assert.match(reply.text, /not read it yet/);
    const items = loadSourceMemory(storage);
    assert.equal(items.length, 1);
    assert.equal(items[0].status, "pending");
    assert.equal(items[0].chunks.length, 0);
  });

  it("dedupes the same video pasted in another form", () => {
    const storage = fakeStorage();
    handleSourceChatMessage("remember this https://youtu.be/dQw4w9WgXcQ", "proj1", storage);
    const again = handleSourceChatMessage(
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "proj1",
      storage,
    );
    assert.match(again?.text ?? "", /already saved/);
    assert.equal(loadSourceMemory(storage).length, 1);
  });

  it("saves every link in a multi-link paste, collapsing repeats", () => {
    const storage = fakeStorage();
    const reply = handleSourceChatMessage(
      "https://youtu.be/dQw4w9WgXcQ\nhttps://www.youtube.com/watch?v=dQw4w9WgXcQ, https://example.com/hook-guide",
      "proj1",
      storage,
    );
    assert.match(reply?.text ?? "", /Saved 2 sources/);
    assert.match(reply?.text ?? "", /not read them yet/);
    const items = loadSourceMemory(storage);
    assert.equal(items.length, 2);
    assert.ok(items.every((i) => i.status === "pending" && i.chunks.length === 0));
    const again = handleSourceChatMessage(
      "remember these https://youtu.be/dQw4w9WgXcQ and https://example.com/hook-guide",
      "proj1",
      storage,
    );
    assert.match(again?.text ?? "", /already/);
    assert.equal(loadSourceMemory(storage).length, 2);
  });

  it("names links beyond the per-message limit instead of dropping them silently", () => {
    const storage = fakeStorage();
    const links = Array.from({ length: 12 }, (_, n) => `https://example.com/page-${n}`).join("\n");
    const reply = handleSourceChatMessage(links, "proj1", storage);
    assert.match(reply?.text ?? "", /Saved 10 sources/);
    assert.match(reply?.text ?? "", /2 more links were not saved/);
    assert.equal(loadSourceMemory(storage).length, 10);
  });

  it("saves bare links pasted without a scheme, in a list, or wrapped", () => {
    const storage = fakeStorage();
    const schemeLess = handleSourceChatMessage("www.youtube.com/watch?v=dQw4w9WgXcQ", "proj1", storage);
    assert.match(schemeLess?.text ?? "", /Saved that YouTube video/);
    // Same video with a scheme dedupes against the scheme-less save.
    const again = handleSourceChatMessage("https://youtu.be/dQw4w9WgXcQ", "proj1", storage);
    assert.match(again?.text ?? "", /already saved/);
    const list = handleSourceChatMessage(
      "1. https://example.com/hook-guide\n2) <https://example.com/pacing>",
      "proj1",
      storage,
    );
    assert.match(list?.text ?? "", /Saved 2 sources/);
    const markdown = handleSourceChatMessage("[Hook guide](https://example.com/hooks)", "proj1", storage);
    assert.match(markdown?.text ?? "", /Saved that web link/);
    const items = loadSourceMemory(storage);
    assert.equal(items.length, 4);
    assert.ok(items.every((i) => i.status === "pending" && /^https:\/\//.test(i.url ?? "")));
  });

  it("never hijacks a production request that contains a link", () => {
    const storage = fakeStorage();
    const reply = handleSourceChatMessage(
      "Make a short like https://youtu.be/dQw4w9WgXcQ but about Lagos founders",
      "proj1",
      storage,
    );
    assert.equal(reply, null);
    assert.equal(
      handleSourceChatMessage("Make a short like www.youtube.com/watch?v=dQw4w9WgXcQ", "proj1", storage),
      null,
    );
    assert.equal(loadSourceMemory(storage).length, 0);
  });

  it("indexes a pasted transcript and answers search with citations", () => {
    const storage = fakeStorage();
    const added = handleSourceChatMessage(TRANSCRIPT, "proj1", storage);
    assert.match(added?.text ?? "", /Transcript added to memory/);
    const items = loadSourceMemory(storage);
    assert.equal(items[0].status, "ready");
    const found = handleSourceChatMessage('search for "payoff" in the transcript', "proj1", storage);
    assert.match(found?.text ?? "", /Pasted transcript · 0:08/);
    const missing = handleSourceChatMessage("search for zebra in the transcript", "proj1", storage);
    assert.match(missing?.text ?? "", /No match/);
  });

  it("does not store a second copy when the same transcript is pasted again", () => {
    const storage = fakeStorage();
    handleSourceChatMessage(TRANSCRIPT, "proj1", storage);
    const again = handleSourceChatMessage(TRANSCRIPT, "proj1", storage);
    assert.match(again?.text ?? "", /already saved/);
    assert.match(again?.text ?? "", /did not add a second copy/);
    assert.equal(loadSourceMemory(storage).length, 1);
    // Same words at different moments are a different transcript.
    const shifted = TRANSCRIPT.replace("[0:08]", "[0:09]");
    const added = handleSourceChatMessage(shifted, "proj1", storage);
    assert.match(added?.text ?? "", /Transcript added to memory/);
    assert.equal(loadSourceMemory(storage).length, 2);
    // Another project still gets its own copy.
    handleSourceChatMessage(TRANSCRIPT, "proj2", storage);
    assert.equal(loadSourceMemory(storage).length, 3);
  });

  it("upgrades a saved transcript with cue ends instead of duplicating it", () => {
    const storage = fakeStorage();
    handleSourceChatMessage(TRANSCRIPT, "proj1", storage);
    const srt = [
      "1\n00:00:00,000 --> 00:00:04,000\nMaurice: The hook decides everything.",
      "2\n00:00:08,000 --> 00:00:12,000\nMost creators bury the payoff too late.",
      "3\n00:00:15,000 --> 00:00:19,000\nPut the promise in the first three seconds.",
    ].join("\n\n");
    const reply = handleSourceChatMessage(srt, "proj1", storage);
    assert.match(reply?.text ?? "", /already saved/);
    assert.match(reply?.text ?? "", /cue end times/);
    const items = loadSourceMemory(storage);
    assert.equal(items.length, 1);
    assert.equal(items[0].chunks[0].endSec, 4);
  });

  it("lists and forgets saved sources with receipts", () => {
    const storage = fakeStorage();
    handleSourceChatMessage(TRANSCRIPT, "proj1", storage);
    const list = handleSourceChatMessage("what sources do you remember?", "proj1", storage);
    assert.match(list?.text ?? "", /Saved sources/);
    const forgot = handleSourceChatMessage("forget that source", "proj1", storage);
    assert.match(forgot?.text ?? "", /Removed/);
    const after = handleSourceChatMessage("what sources do you remember?", "proj1", storage);
    assert.match(after?.text ?? "", /No sources saved/);
  });

  it("breaks down a remembered transcript from stored evidence", () => {
    const storage = fakeStorage();
    handleSourceChatMessage(TRANSCRIPT, "proj1", storage);
    const reply = handleSourceChatMessage("break down this transcript", "proj1", storage);
    assert.match(reply?.text ?? "", /Breakdown · Pasted transcript/);
    assert.match(reply?.text ?? "", /hook decides everything/);
    assert.match(reply?.text ?? "", /Not measured/);
    assert.match(reply?.spoken ?? "", /hooks immediately/);
  });

  it("stores SRT cue ends so the breakdown can measure real pauses", () => {
    const storage = fakeStorage();
    const srt = [
      "1\n00:00:00,000 --> 00:00:04,000\nThe hook decides everything here today.",
      "2\n00:00:09,000 --> 00:00:15,000\nMost creators bury the payoff far too late.",
      "3\n00:00:16,000 --> 00:00:20,000\nPut the promise up front first.",
    ].join("\n\n");
    handleSourceChatMessage(srt, "proj1", storage);
    const items = loadSourceMemory(storage);
    assert.equal(items[0].chunks[0].endSec, 4);
    assert.equal(items[0].chunks[2].endSec, 20);
    const reply = handleSourceChatMessage("break down this transcript", "proj1", storage);
    assert.match(reply?.text ?? "", /Longest pause · 5s of silence from 0:04/);
  });

  it("breakdown with only a queued link stays honest, production falls through", () => {
    const storage = fakeStorage();
    handleSourceChatMessage("https://youtu.be/dQw4w9WgXcQ", "proj1", storage);
    const reply = handleSourceChatMessage("analyse this video", "proj1", storage);
    assert.match(reply?.text ?? "", /still queued and unread/);
    assert.equal(
      handleSourceChatMessage("make a video and break down this transcript style", "proj1", storage),
      null,
    );
    const empty = handleSourceChatMessage("break down this video", "proj2", storage);
    assert.match(empty?.text ?? "", /Nothing readable is saved/);
  });

  it("scopes memory per project and survives corrupt storage", () => {
    const storage = fakeStorage();
    handleSourceChatMessage(TRANSCRIPT, "proj1", storage);
    const other = handleSourceChatMessage("what sources do you remember?", "proj2", storage);
    assert.match(other?.text ?? "", /No sources saved/);
    const corrupt = { getItem: () => "{nope", setItem: () => {} };
    assert.deepEqual(loadSourceMemory(corrupt), []);
  });

  it("never claims a save that storage rejected", () => {
    const blocked = {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    const link = handleSourceChatMessage("https://youtu.be/dQw4w9WgXcQ", "proj1", blocked);
    assert.match(link?.text ?? "", /could not save/);
    assert.match(link?.text ?? "", /not queued/);
    assert.doesNotMatch(link?.text ?? "", /Saved that/);
    const transcript = handleSourceChatMessage(TRANSCRIPT, "proj1", blocked);
    assert.match(transcript?.text ?? "", /could not save it/);
    assert.match(transcript?.text ?? "", /not searchable/);
    assert.doesNotMatch(transcript?.text ?? "", /Transcript added/);
    // No storage at all is the same honest failure, not a silent save.
    const none = handleSourceChatMessage("https://youtu.be/dQw4w9WgXcQ", "proj1", null);
    assert.match(none?.text ?? "", /could not save/);
  });

  it("stores a compact copy when full per-line storage does not fit", () => {
    const map = new Map<string, string>();
    const tight = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (v.length > 4000) throw new Error("QuotaExceededError");
        map.set(k, v);
      },
    };
    const lines = Array.from(
      { length: 60 },
      (_, n) => `[${Math.floor(n / 6)}:${String((n % 6) * 10).padStart(2, "0")}] Line ${n} about the hook and payoff.`,
    ).join("\n");
    const reply = handleSourceChatMessage(lines, "proj1", tight);
    assert.match(reply?.text ?? "", /Transcript added to memory/);
    assert.match(reply?.text ?? "", /compact sections/);
    const items = loadSourceMemory(tight);
    assert.equal(items.length, 1);
    assert.equal(items[0].status, "ready");
    assert.ok(items[0].chunks.length < 60);
    // Re-pasting recognises the compact copy instead of storing another.
    const again = handleSourceChatMessage(lines, "proj1", tight);
    assert.match(again?.text ?? "", /already saved/);
    assert.equal(loadSourceMemory(tight).length, 1);
    const found = handleSourceChatMessage('search for "Line 42" in the transcript', "proj1", tight);
    assert.match(found?.text ?? "", /Line 42/);
  });

  it("does not claim a removal that storage rejected", () => {
    const map = new Map<string, string>();
    let failing = false;
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (failing) throw new Error("QuotaExceededError");
        map.set(k, v);
      },
    };
    handleSourceChatMessage(TRANSCRIPT, "proj1", storage);
    failing = true;
    const reply = handleSourceChatMessage("forget that source", "proj1", storage);
    assert.match(reply?.text ?? "", /could not remove that source/);
    assert.doesNotMatch(reply?.text ?? "", /Removed/);
    failing = false;
    assert.equal(loadSourceMemory(storage).filter((i) => i.status !== "removed").length, 1);
  });

  it("names the oldest source dropped when device memory is full", () => {
    const storage = fakeStorage();
    const seed = Array.from({ length: 100 }, (_, n) => ({
      id: `seed-${n}`,
      kind: "web-link",
      ownership: "reference",
      scopeId: "proj1",
      title: `https://example.com/old-${n}`,
      url: `https://example.com/old-${n}`,
      dedupeKey: `proj1::https://example.com/old-${n}`,
      status: "pending",
      chunks: [],
      failureReason: null,
      addedAt: "2026-12-24T00:00:00.000Z",
      indexedAt: null,
    }));
    storage.setItem("spark.sourceMemory.v1", JSON.stringify(seed));
    const reply = handleSourceChatMessage("https://example.com/new-one", "proj1", storage);
    assert.match(reply?.text ?? "", /Saved that web link/);
    assert.match(reply?.text ?? "", /holds 100 sources/);
    assert.match(reply?.text ?? "", /old-0/);
    assert.match(reply?.text ?? "", /dropped to make room/);
    const items = loadSourceMemory(storage);
    assert.equal(items.length, 100);
    assert.ok(!items.some((i) => i.id === "seed-0"));
    assert.ok(items.some((i) => i.title.includes("new-one")));
  });

  it("drops forgotten tombstones before any live source at the cap", () => {
    const storage = fakeStorage();
    const seed = Array.from({ length: 104 }, (_, n) => ({
      id: `seed-${n}`,
      kind: "web-link",
      ownership: "reference",
      scopeId: "proj1",
      title: `https://example.com/old-${n}`,
      url: `https://example.com/old-${n}`,
      dedupeKey: `proj1::https://example.com/old-${n}`,
      status: n < 5 ? "removed" : "pending",
      chunks: [],
      failureReason: null,
      addedAt: "2026-12-24T00:00:00.000Z",
      indexedAt: null,
    }));
    storage.setItem("spark.sourceMemory.v1", JSON.stringify(seed));
    const reply = handleSourceChatMessage("https://example.com/new-one", "proj1", storage);
    assert.match(reply?.text ?? "", /Saved that web link/);
    assert.doesNotMatch(reply?.text ?? "", /dropped to make room/);
    const items = loadSourceMemory(storage);
    assert.equal(items.length, 100);
    // Every live seed survives; only tombstones made room.
    assert.equal(items.filter((i) => i.status !== "removed").length, 100);
    assert.ok(items.some((i) => i.id === "seed-5"));
  });
});
