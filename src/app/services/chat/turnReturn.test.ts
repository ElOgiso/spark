import { describe, expect, test } from "bun:test";
import {
  createTurnPresenceTracker,
  shouldDeliverStashedTurnResult,
  shouldStashTurnResult,
  takeDeliverableStashedTurnResults,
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

describe("stashed queue", () => {
  test("delivers only this conversation's replies, keeps the rest", () => {
    const q=[{scope:"a:b:c",id:"1"},{scope:"a:b:other",id:"2"},{scope:"a:b:c",id:"3"}];
    const r=takeDeliverableStashedTurnResults(q,"a:b:c",new Set());
    expect(r.deliver.map(x=>x.id)).toEqual(["1","3"]);
    expect(r.keep.map(x=>x.id)).toEqual(["2"]);
  });
  test("drops already-present and duplicate ids", () => {
    const q=[{scope:"s",id:"1"},{scope:"s",id:"1"},{scope:"s",id:"2"}];
    const r=takeDeliverableStashedTurnResults(q,"s",new Set(["2"]));
    expect(r.deliver.map(x=>x.id)).toEqual(["1"]);
    expect(r.keep).toEqual([]);
  });
  test("empty queue delivers and keeps nothing", () => {
    expect(takeDeliverableStashedTurnResults([],"s",new Set())).toEqual({deliver:[],keep:[]});
  });
});
