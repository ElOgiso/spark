import { describe, expect, test } from "bun:test";
import {
  createSpeakAbortGate,
  invalidateSpeakToken,
  isSpeakCurrent,
  nextSpeakToken,
} from "./speakGate";

describe("speak gate", () => {
  test("the latest speakText call may play when its synthesis lands", () => {
    const token = nextSpeakToken(0);
    expect(isSpeakCurrent(token, token)).toBe(true);
  });

  test("stopSpeaking during synthesis silences it for good", () => {
    const token = nextSpeakToken(0);
    const afterStop = invalidateSpeakToken(token);
    expect(isSpeakCurrent(token, afterStop)).toBe(false);
  });

  test("a newer speakText supersedes an older pending synthesis", () => {
    const older = nextSpeakToken(0);
    const newer = nextSpeakToken(older);
    expect(isSpeakCurrent(older, newer)).toBe(false);
    expect(isSpeakCurrent(newer, newer)).toBe(true);
  });

  test("speaking again after a stop works with a fresh token", () => {
    const silenced = nextSpeakToken(0);
    const stopped = invalidateSpeakToken(silenced);
    const next = nextSpeakToken(stopped);
    expect(isSpeakCurrent(silenced, next)).toBe(false);
    expect(isSpeakCurrent(next, next)).toBe(true);
  });

  test("stop aborts in-flight synthesis, not just its playback", () => {
    const gate = createSpeakAbortGate();
    const attempt = gate.begin();
    expect(attempt.signal.aborted).toBe(false);
    gate.stop();
    expect(attempt.signal.aborted).toBe(true);
    expect(gate.isCurrent(attempt.token)).toBe(false);
  });

  test("a newer speakText aborts the older synthesis still in flight", () => {
    const gate = createSpeakAbortGate();
    const older = gate.begin();
    const newer = gate.begin();
    expect(older.signal.aborted).toBe(true);
    expect(newer.signal.aborted).toBe(false);
    expect(gate.isCurrent(older.token)).toBe(false);
    expect(gate.isCurrent(newer.token)).toBe(true);
  });

  test("speaking again after a stop gets a fresh unaborted signal", () => {
    const gate = createSpeakAbortGate();
    const silenced = gate.begin();
    gate.stop();
    const next = gate.begin();
    expect(silenced.signal.aborted).toBe(true);
    expect(next.signal.aborted).toBe(false);
    expect(gate.isCurrent(next.token)).toBe(true);
  });
});
