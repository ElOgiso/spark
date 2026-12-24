import { describe, expect, test } from "bun:test";
import {
  createTurnPresenceTracker,
  shouldDeliverStashedTurnResult,
  shouldStashTurnResult,
} from "./turnReturn";

describe("turn presence", () => {
  test("staying in the conversation is never a return", () => {
    const tracker = createTurnPresenceTracker();
    expect(tracker.observe(true)).toEqual({ inScope: true, returned: false, wasAway: false });
    expect(tracker.observe(true)).toEqual({ inScope: true, returned: false, wasAway: false });
    expect(tracker.wasAway).toBe(false);
  });

  test("leaving then coming back reports one return per trip", () => {
    const tracker = createTurnPresenceTracker();
    tracker.observe(true);
    expect(tracker.observe(false)).toEqual({ inScope: false, returned: false, wasAway: true });
    expect(tracker.observe(false).returned).toBe(false);
    expect(tracker.observe(true)).toEqual({ inScope: true, returned: true, wasAway: true });
    expect(tracker.observe(true).returned).toBe(false);
    tracker.observe(false);
    expect(tracker.observe(true).returned).toBe(true);
  });

  test("a turn that starts away still counts the first arrival as a return", () => {
    const tracker = createTurnPresenceTracker();
    expect(tracker.observe(false).wasAway).toBe(true);
    expect(tracker.observe(true).returned).toBe(true);
  });
});

describe("stashed turn result", () => {
  test("only a reply that completes while away is stashed", () => {
    expect(shouldStashTurnResult(false)).toBe(true);
    expect(shouldStashTurnResult(true)).toBe(false);
  });

  test("delivery needs the same conversation and no existing copy", () => {
    expect(shouldDeliverStashedTurnResult("a:b:c", "a:b:c", false)).toBe(true);
    expect(shouldDeliverStashedTurnResult("a:b:c", "a:b:other", false)).toBe(false);
    expect(shouldDeliverStashedTurnResult("a:b:c", "a:b:c", true)).toBe(false);
    expect(shouldDeliverStashedTurnResult(null, "a:b:c", false)).toBe(false);
    expect(shouldDeliverStashedTurnResult("", "", false)).toBe(false);
  });
});
