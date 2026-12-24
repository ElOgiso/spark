import { describe, expect, test } from "bun:test";
import {
  shouldSilenceVoiceOnSessionDelete,
  shouldSilenceVoiceOnSessionSwitch,
} from "./sessionVoiceScope";

describe("session voice scope", () => {
  test("switching to another conversation silences the previous reply", () => {
    expect(shouldSilenceVoiceOnSessionSwitch("a", "b")).toBe(true);
    expect(shouldSilenceVoiceOnSessionSwitch(null, "b")).toBe(true);
  });

  test("re-tapping the open conversation keeps voice playing", () => {
    expect(shouldSilenceVoiceOnSessionSwitch("a", "a")).toBe(false);
    expect(shouldSilenceVoiceOnSessionSwitch("a", null)).toBe(false);
  });

  test("deleting the open conversation silences its reply", () => {
    expect(shouldSilenceVoiceOnSessionDelete("a", "a")).toBe(true);
  });

  test("deleting a different conversation keeps voice playing", () => {
    expect(shouldSilenceVoiceOnSessionDelete("a", "b")).toBe(false);
    expect(shouldSilenceVoiceOnSessionDelete(null, "a")).toBe(false);
  });
});
