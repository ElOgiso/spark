import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseMemoryCommand, matchMemory, formatMemoryList,
  parseExportCommand, buildChatExport, buildMemoryExport,
} from "./memoryExportChat";

const items = [
  { id: "1", text: "Always open with a hook in the first two seconds", pinned: true },
  { id: "2", text: "Brand voice is warm Nigerian English" },
  { id: "3", text: "Never use orange and teal grading" },
];

test("memory list/search commands are explicit", () => {
  assert.deepEqual(parseMemoryCommand("What do you remember?"), { type: "list" });
  assert.deepEqual(parseMemoryCommand("show my memory"), { type: "list" });
  assert.deepEqual(parseMemoryCommand("what do you remember about brand voice"),
    { type: "search", query: "brand voice" });
  assert.deepEqual(parseMemoryCommand("search memory for hook"), { type: "search", query: "hook" });
  assert.equal(parseMemoryCommand("make a film about memory"), null);
  assert.equal(parseMemoryCommand("remember that hooks matter"), null); // settings owns remember
  // Polite phrasings answer inline instead of falling through to the model.
  assert.deepEqual(parseMemoryCommand("please show my memory"), { type: "list" });
  assert.deepEqual(parseMemoryCommand("can you show me what you remember?"), { type: "list" });
  assert.deepEqual(parseMemoryCommand("show my memory please"), { type: "list" });
  assert.deepEqual(parseMemoryCommand("search my memory for hooks please"),
    { type: "search", query: "hooks" });
});

test("forget/pin parse, dismissal does not", () => {
  assert.deepEqual(parseMemoryCommand("forget 2"), { type: "forget", query: "2" });
  assert.deepEqual(parseMemoryCommand("forget the orange and teal rule"),
    { type: "forget", query: "the orange and teal rule" });
  assert.deepEqual(parseMemoryCommand("delete from memory about brand voice"),
    { type: "forget", query: "brand voice" });
  assert.equal(parseMemoryCommand("forget it"), null);
  assert.deepEqual(parseMemoryCommand("pin memory 3"), { type: "pin", pinned: true, query: "3" });
  assert.deepEqual(parseMemoryCommand("unpin memory about hook"), { type: "pin", pinned: false, query: "hook" });
  assert.deepEqual(parseMemoryCommand("please forget 2"), { type: "forget", query: "2" });
  assert.deepEqual(parseMemoryCommand("can you forget the orange rule?"),
    { type: "forget", query: "the orange rule" });
  assert.deepEqual(parseMemoryCommand("delete the brand voice rule from memory"),
    { type: "forget", query: "the brand voice rule" });
  assert.deepEqual(parseMemoryCommand("remove brand voice from your memory."),
    { type: "forget", query: "brand voice" });
  assert.deepEqual(parseMemoryCommand("please pin memory 3"), { type: "pin", pinned: true, query: "3" });
  // Polite dismissal is still a dismissal, not a forget.
  assert.equal(parseMemoryCommand("please forget it"), null);
  assert.equal(parseMemoryCommand("forget it please"), null);
});

test("matching: number, exact phrase, tokens, none", () => {
  assert.equal(matchMemory(items, "2")[0].id, "2");
  assert.equal(matchMemory(items, "99").length, 0);
  assert.equal(matchMemory(items, "brand voice")[0].id, "2");
  assert.equal(matchMemory(items, "orange teal grading")[0].id, "3");
  assert.equal(matchMemory(items, "submarine").length, 0);
});

test("matching is whole-word, so forget cannot target a substring lookalike", () => {
  const lookalikes = [
    { id: "1", text: "Start every video with the product shot" },
    { id: "2", text: "Art direction: warm earthy tones" },
    { id: "3", text: "Category pages come first" },
    { id: "4", text: "Adébáyọ̀ presents the Lagos series" },
    { id: "5", text: "Hooks land in the first two seconds" },
  ];
  // "art" inside "Start" must not outrank (or join) the real art memory.
  assert.deepEqual(matchMemory(lookalikes, "art").map((i) => i.id), ["2"]);
  assert.equal(matchMemory(lookalikes, "cat").length, 0);
  // Unicode names match as whole words, not stripped fragments.
  assert.deepEqual(matchMemory(lookalikes, "Adébáyọ̀").map((i) => i.id), ["4"]);
  // Simple plurals still match either way round.
  assert.deepEqual(matchMemory(lookalikes, "hook").map((i) => i.id), ["5"]);
});

test("list formatting is honest about empty", () => {
  assert.match(formatMemoryList(items), /\[pinned\] Always open/);
  assert.match(formatMemoryList([]), /Memory is empty/);
  assert.match(formatMemoryList([], "hooks"), /Nothing in memory matches/);
});

test("export commands and formats", () => {
  assert.deepEqual(parseExportCommand("export this chat"), { target: "chat", format: "md" });
  assert.deepEqual(parseExportCommand("download conversation as json"), { target: "chat", format: "json" });
  assert.deepEqual(parseExportCommand("save memory as text"), { target: "memory", format: "txt" });
  assert.equal(parseExportCommand("export the video"), null);
  // Natural phrasings export inline instead of falling through to the model.
  assert.deepEqual(parseExportCommand("Export this chat."), { target: "chat", format: "md" });
  assert.deepEqual(parseExportCommand("please export this chat"), { target: "chat", format: "md" });
  assert.deepEqual(parseExportCommand("export chat as a markdown file"), { target: "chat", format: "md" });
  assert.deepEqual(parseExportCommand("can you export this chat?"), { target: "chat", format: "md" });
  assert.deepEqual(parseExportCommand("export my memory please"), { target: "memory", format: "md" });
  assert.deepEqual(parseExportCommand("download the conversation as a text file."),
    { target: "chat", format: "txt" });
  // Extra destination/purpose words are not a plain export.
  assert.equal(parseExportCommand("export this chat to YouTube"), null);
  assert.equal(parseExportCommand("save this chat for later"), null);
  const now = new Date("2026-12-24T20:46:00Z");
  const md = buildChatExport([
    { sender: "user", text: "Hi", timestamp: now },
    { sender: "spark", text: "Thinking…" },
    { sender: "spark", text: "Hello", timestamp: now },
  ], "md", now);
  assert.equal(md.count, 2);
  assert.match(md.filename, /^spark-chat-.*\.md$/);
  assert.match(md.content, /## You/);
  assert.doesNotMatch(md.content, /Thinking/);
  const json = JSON.parse(buildChatExport([{ sender: "user", text: "Hi" }], "json", now).content);
  assert.equal(json.messages[0].sender, "You");
  const mem = buildMemoryExport(items, "md", now);
  assert.equal(mem.count, 3);
  assert.match(mem.content, /\*\*\[pinned\]\*\*/);
});
