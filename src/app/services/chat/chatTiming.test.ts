import test from "node:test";
import assert from "node:assert/strict";
import {
  CHAT_TIMING_LIMIT,
  mergeChatTiming,
  parseChatTimings,
  recordChatTiming,
  summarizeChatTimings,
  type ChatTurnTiming,
} from "./chatTiming";

const turn = (id: string, extra: Partial<ChatTurnTiming> = {}): ChatTurnTiming => ({ id, at: 1000, ...extra });

test("late first audio merges into the same turn instead of duplicating it", () => {
  const first = mergeChatTiming([], turn("a", { ttftMs: 800, totalMs: 2400 }));
  const merged = mergeChatTiming(first, turn("a", { firstAudioMs: 1500, textVoiceGapMs: 700 }));
  assert.equal(merged.length, 1);
  assert.deepEqual(merged[0], { id: "a", at: 1000, ttftMs: 800, totalMs: 2400, firstAudioMs: 1500, textVoiceGapMs: 700 });
});

test("ring is capped and invalid numbers are dropped", () => {
  let timings: ChatTurnTiming[] = [];
  for (let i = 0; i < CHAT_TIMING_LIMIT + 5; i++) timings = mergeChatTiming(timings, turn(`t${i}`, { ttftMs: i }));
  assert.equal(timings.length, CHAT_TIMING_LIMIT);
  assert.equal(timings[0].id, "t5");
  assert.deepEqual(mergeChatTiming([], turn("x", { ttftMs: -1, firstAudioMs: Number.NaN })), [{ id: "x", at: 1000 }]);
});

test("summary reports p50/p95 for ttft and text-voice gap", () => {
  const timings = [100, 200, 300, 400, 1000].map((ttftMs, i) =>
    turn(`t${i}`, { ttftMs, firstAudioMs: ttftMs + 500, textVoiceGapMs: 500 }));
  const summary = summarizeChatTimings(timings);
  assert.equal(summary.turns, 5);
  assert.equal(summary.ttftP50Ms, 300);
  assert.equal(summary.ttftP95Ms, 1000);
  assert.equal(summary.firstAudioP50Ms, 800);
  assert.equal(summary.textVoiceGapP50Ms, 500);
  assert.deepEqual(summarizeChatTimings([]), {
    turns: 0, ttftP50Ms: undefined, ttftP95Ms: undefined,
    firstAudioP50Ms: undefined, textVoiceGapP50Ms: undefined, textVoiceGapP95Ms: undefined,
  });
});

test("record persists through injected storage and survives corrupt data", () => {
  const data = new Map<string, string>([["spark_chat_timings_v1", "not json"]]);
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
  };
  const summary = recordChatTiming(turn("a", { ttftMs: 900 }), storage);
  assert.equal(summary.turns, 1);
  assert.equal(parseChatTimings(data.get("spark_chat_timings_v1") ?? null)[0].ttftMs, 900);
  assert.deepEqual(parseChatTimings(null), []);
  assert.deepEqual(parseChatTimings("[{\"bad\":true}]"), []);
});

test("record never throws when storage read is blocked, and does not clobber the ring", () => {
  let writes = 0;
  const blocked = {
    getItem: () => { throw new Error("SecurityError: storage blocked"); },
    setItem: () => { writes++; },
  };
  const summary = recordChatTiming(turn("a", { ttftMs: 800, firstAudioMs: 1500, textVoiceGapMs: 700 }), blocked);
  assert.equal(summary.turns, 1);
  assert.equal(summary.ttftP50Ms, 800);
  assert.equal(summary.firstAudioP50Ms, 1500);
  // Writing after a failed read would replace the whole ring with one turn.
  assert.equal(writes, 0);
});

test("record never throws when localStorage access itself is blocked", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() { throw new Error("SecurityError: access denied"); },
  });
  try {
    assert.equal(recordChatTiming(turn("a", { ttftMs: 500 })).turns, 1);
  } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});
