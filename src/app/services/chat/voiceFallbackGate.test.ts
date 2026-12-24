import test from "node:test";
import assert from "node:assert/strict";
import { isVoiceFallbackCurrent, nextVoiceFallbackToken } from "./voiceFallbackGate";

test("the current turn's fallback may play", () => {
  const token = nextVoiceFallbackToken(0);
  assert.equal(isVoiceFallbackCurrent(token, token), true);
});

test("a new send invalidates fallback audio from the previous reply", () => {
  const stale = nextVoiceFallbackToken(0);
  const current = nextVoiceFallbackToken(stale);
  assert.equal(isVoiceFallbackCurrent(stale, current), false);
  assert.equal(isVoiceFallbackCurrent(current, current), true);
});

test("tokens only move forward, so an old token never becomes current again", () => {
  let current = 0;
  const seen = new Set<number>();
  for (let i = 0; i < 5; i++) {
    current = nextVoiceFallbackToken(current);
    assert.ok(!seen.has(current));
    seen.add(current);
  }
});
