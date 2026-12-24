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

  it("never hijacks a production request that contains a link", () => {
    const storage = fakeStorage();
    const reply = handleSourceChatMessage(
      "Make a short like https://youtu.be/dQw4w9WgXcQ but about Lagos founders",
      "proj1",
      storage,
    );
    assert.equal(reply, null);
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

  it("scopes memory per project and survives corrupt storage", () => {
    const storage = fakeStorage();
    handleSourceChatMessage(TRANSCRIPT, "proj1", storage);
    const other = handleSourceChatMessage("what sources do you remember?", "proj2", storage);
    assert.match(other?.text ?? "", /No sources saved/);
    const corrupt = { getItem: () => "{nope", setItem: () => {} };
    assert.deepEqual(loadSourceMemory(corrupt), []);
  });
});
