import test from "node:test";
import assert from "node:assert/strict";
import { invalidateVoiceFallbackToken, isVoiceFallbackCurrent, nextVoiceFallbackToken } from "./voiceFallbackGate";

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

test("muting invalidates pending fallback synthesis, and unmuting does not revive it", () => {
  // Synthesis for this reply is still in flight when the user mutes.
  const pending = nextVoiceFallbackToken(0);
  let current = pending;
  current = invalidateVoiceFallbackToken(current); // mute
  assert.equal(isVoiceFallbackCurrent(pending, current), false);
  // Unmute changes no token: the silenced reply stays silenced, and only
  // the next reply's fresh token may play.
  assert.equal(isVoiceFallbackCurrent(pending, current), false);
  const nextReply = nextVoiceFallbackToken(current);
  assert.equal(isVoiceFallbackCurrent(nextReply, nextReply), true);
});

test("closing the chat invalidates pending fallback synthesis for good", () => {
  const pending = nextVoiceFallbackToken(0);
  const current = invalidateVoiceFallbackToken(pending); // chat closed
  assert.equal(isVoiceFallbackCurrent(pending, current), false);
});
