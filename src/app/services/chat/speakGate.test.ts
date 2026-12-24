import { describe, expect, test } from "bun:test";
import {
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
});
