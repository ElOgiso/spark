import test from "node:test";
import assert from "node:assert/strict";
import {
  advancePatch, computeNextRunAt, extractGeminiText, extractOpenAiText,
  handleScheduledWorker, isScheduledWorkerAction, truncateResult,
  type DueTask,
} from "./_scheduledWorker";

const task = (over: Partial<DueTask> = {}): DueTask => ({
  id: "54ee57a4-0b4d-47dd-a5ab-de9422e42fec",
  user_id: "54ee57a4-0b4d-47dd-a5ab-de9422e42fec",
  brand_id: null, prompt: "check trends", kind: "daily",
  time_of_day: "09:00", weekday: null, timezone: "Africa/Lagos",
  next_run_at: "2026-12-26T08:00:00.000Z", ...over,
});

test("dispatch only claims the worker action", () => {
  assert.equal(isScheduledWorkerAction({ action: "scheduled_tasks_fire" }), true);
  assert.equal(isScheduledWorkerAction({ action: "film_run_worker_claim" }), false);
  assert.equal(isScheduledWorkerAction({ provider: "google" }), false);
  assert.equal(isScheduledWorkerAction(null), false);
});

test("next run keeps Lagos wall clock and US DST wall clock", () => {
  // 2026-12-26T10:00Z is 11:00 Lagos; next 09:00 Lagos is tomorrow 08:00Z.
  assert.equal(
    computeNextRunAt("daily", "09:00", null, "Africa/Lagos",
      new Date("2026-12-26T10:00:00Z")).toISOString(),
    "2026-12-27T08:00:00.000Z");
  // US spring forward 2026-03-08: 09:00 New York after is 13:00Z (EDT).
  assert.equal(
    computeNextRunAt("daily", "09:00", null, "America/New_York",
      new Date("2026-03-08T12:00:00Z")).toISOString(),
    "2026-03-08T13:00:00.000Z");
  // Weekly Monday 09:00 Lagos after Saturday 2026-12-26.
  assert.equal(
    computeNextRunAt("weekly", "09:00", 1, "Africa/Lagos",
      new Date("2026-12-26T10:00:00Z")).toISOString(),
    "2026-12-28T08:00:00.000Z");
});

test("advance patch: once completes, daily advances, failure retries in 15m", () => {
  const now = new Date("2026-12-26T08:00:30Z");
  const once = advancePatch(task({ kind: "once" }), now, "done result", true) as any;
  assert.equal(once.status, "done");
  assert.equal(once.last_result, "done result");
  assert.equal(once.claimed_until, null);
  const daily = advancePatch(task(), now, "ok", true) as any;
  assert.equal(daily.next_run_at, "2026-12-27T08:00:00.000Z");
  assert.equal(daily.status, undefined);
  const failed = advancePatch(task(), now, "Could not run", false) as any;
  assert.equal(failed.next_run_at, "2026-12-26T08:15:30.000Z");
  assert.equal(failed.status, undefined);
});

test("provider text extraction and truncation are honest", () => {
  assert.equal(extractGeminiText({
    candidates: [{ content: { parts: [{ text: "a" }, { text: "b" }] } }],
  }), "ab");
  assert.equal(extractGeminiText({}), "");
  assert.equal(extractOpenAiText({
    choices: [{ message: { content: " hi " } }],
  }), "hi");
  assert.equal(extractOpenAiText(null), "");
  assert.equal(truncateResult("  x  "), "x");
  assert.equal(truncateResult("y".repeat(10), 5), "yyyy…");
});

test("missing bearer is rejected before any storage or provider access", async (t) => {
  t.mock.method(globalThis, "fetch", async () => { throw Error("Unexpected network"); });
  let code = 0;
  const res = { setHeader() {}, status(v: number) { code = v; return this; }, json() { return this; } };
  await handleScheduledWorker(
    { method: "POST", body: { action: "scheduled_tasks_fire" }, headers: {} } as any,
    res as any);
  assert.equal(code, 403);
  await handleScheduledWorker(
    { method: "GET", body: { action: "scheduled_tasks_fire" }, headers: {} } as any,
    res as any);
  assert.equal(code, 405);
});
