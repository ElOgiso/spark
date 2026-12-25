import test from "node:test";
import assert from "node:assert/strict";
import {
  formatChatSpeedReport,
  formatMs,
  isChatSpeedIntent,
  readChatTimings,
  spokenChatSpeedSummary,
  summarizeByRoute,
} from "./chatSpeedReport";
import type { ChatTurnTiming } from "./chatTiming";

const turn = (id: string, extra: Partial<ChatTurnTiming> = {}): ChatTurnTiming => ({ id, at: 1000, ...extra });

test("speed intent matches asks, not production or negatives", () => {
  for (const p of ["How fast are you?", "show chat speed", "Reply speed", "voice gap", "how long do you take to reply", "please show my response times"])
    assert.equal(isChatSpeedIntent(p), true, p);
  for (const p of ["how fast are you please", "show me your speed", "What's your reply speed?", "how fast do you reply?", "speed report", "show speed report", "check your speed", "How's your speed?", "can you show me how fast you are?", "show chat speed please", "what is your response time?", "how long does your voice take?", "voice delay please", "show my timings please"])
    assert.equal(isChatSpeedIntent(p), true, p);
  for (const p of ["Make a film about speed", "Don't show chat speed", "Show my credits", "Generate a fast video", "how fast can you make a video?", "what's your fastest render speed?", "", null, undefined])
    assert.equal(isChatSpeedIntent(p), false, String(p));
});

test("instant turns never flatter model TTFT", () => {
  const s = summarizeByRoute([
    turn("i1", { route: "instant", ttftMs: 5 }),
    turn("i2", { route: "instant", ttftMs: 8 }),
    turn("s1", { route: "stream", ttftMs: 900, firstAudioMs: 1600, textVoiceGapMs: 700 }),
    turn("s2", { route: "stream", ttftMs: 1100, firstAudioMs: 1900, textVoiceGapMs: 800 }),
  ]);
  assert.equal(s.turns, 4);
  assert.equal(s.streamTurns, 2);
  assert.equal(s.instantTurns, 2);
  assert.equal(s.ttftP50Ms, 900);
  assert.equal(s.textVoiceGapP50Ms, 700);
  assert.equal(s.voiceTurns, 2);
});

test("report is honest with no data and with text-only data", () => {
  assert.match(formatChatSpeedReport([]), /No reply timings recorded/);
  const textOnly = formatChatSpeedReport([turn("a", { route: "stream", ttftMs: 1200 })]);
  assert.match(textOnly, /First token · typical 1\.2s/);
  assert.match(textOnly, /Voice timing · not measured yet/);
  assert.doesNotMatch(textOnly, /First voice · typical/);
});

test("report and spoken summary carry measured numbers only", () => {
  const timings = [800, 1000, 1400].map((ttftMs, i) =>
    turn(`t${i}`, { route: "stream", ttftMs, firstAudioMs: ttftMs + 600, textVoiceGapMs: 600 }));
  const report = formatChatSpeedReport(timings);
  assert.match(report, /typical 1\.0s/);
  assert.match(report, /Text-voice gap · typical 600ms/);
  const spoken = spokenChatSpeedSummary(timings);
  assert.match(spoken, /typical first token is 1\.0s/);
  assert.match(spoken, /Voice typically starts 600ms after the first text/);
  assert.equal(spoken.split(". ").length, 2);
});

test("formatMs boundaries and storage read survives corrupt data", () => {
  assert.equal(formatMs(0), "0ms");
  assert.equal(formatMs(999), "999ms");
  assert.equal(formatMs(1000), "1.0s");
  assert.equal(formatMs(undefined), "not measured");
  assert.equal(summarizeByRoute(null).turns, 0);
  const corrupt = { getItem: () => "not json", setItem: () => {} };
  assert.deepEqual(readChatTimings(corrupt), []);
  const good = {
    getItem: () => JSON.stringify([{ id: "a", at: 1, route: "stream", ttftMs: 900 }]),
    setItem: () => {},
  };
  assert.equal(readChatTimings(good)[0].ttftMs, 900);
  assert.deepEqual(readChatTimings(null), []);
});

test("storage read never throws when localStorage access itself is blocked", () => {
  const blocked = { getItem: () => { throw new Error("SecurityError: storage blocked"); }, setItem: () => {} };
  assert.deepEqual(readChatTimings(blocked), []);
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() { throw new Error("SecurityError: access denied"); },
  });
  try {
    assert.deepEqual(readChatTimings(), []);
  } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});

test("partially recorded turns name the missing measurement, never speak it as a duration", () => {
  // Voice played (first audio recorded) but no text-voice gap was recorded.
  const gapMissing = [turn("g", { route: "stream", ttftMs: 900, firstAudioMs: 1600 })];
  const gapReport = formatChatSpeedReport(gapMissing);
  assert.match(gapReport, /First voice · typical 1\.6s after sending/);
  assert.match(gapReport, /Text-voice gap · not measured yet/);
  assert.doesNotMatch(gapReport, /typical not measured/);
  const gapSpoken = spokenChatSpeedSummary(gapMissing);
  assert.match(gapSpoken, /text-voice gap is not measured yet/);
  assert.doesNotMatch(gapSpoken, /starts not measured/);
  assert.equal(gapSpoken.split(". ").length, 2);
  // Stream turn recorded without a first-token time.
  const ttftMissing = [turn("t", { route: "stream", firstAudioMs: 1600, textVoiceGapMs: 700 })];
  const ttftReport = formatChatSpeedReport(ttftMissing);
  assert.match(ttftReport, /First token · not measured yet/);
  assert.doesNotMatch(ttftReport, /typical not measured/);
  const ttftSpoken = spokenChatSpeedSummary(ttftMissing);
  assert.match(ttftSpoken, /first-token time is not measured yet/);
  assert.doesNotMatch(ttftSpoken, /first token is not measured,/);
  assert.match(ttftSpoken, /Voice typically starts 700ms after the first text/);
});
