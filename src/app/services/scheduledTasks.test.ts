import { describe, expect, test } from "bun:test";
import {
  computeNextRunAt, createScheduledTask, setScheduledTaskStatus,
  validateNewScheduledTask, type ScheduledTask, type ScheduledTasksDeps,
} from "./scheduledTasks";

describe("computeNextRunAt", () => {
  test("daily later today in Africa/Lagos (UTC+1)", () => {
    const after = new Date("2026-12-26T07:00:00Z"); // 08:00 Lagos
    expect(computeNextRunAt("daily", "09:00", null, "Africa/Lagos", after).toISOString())
      .toBe("2026-12-26T08:00:00.000Z");
  });
  test("daily already passed rolls to tomorrow", () => {
    const after = new Date("2026-12-26T09:00:00Z"); // 10:00 Lagos
    expect(computeNextRunAt("daily", "09:00", null, "Africa/Lagos", after).toISOString())
      .toBe("2026-12-27T08:00:00.000Z");
  });
  test("weekly lands on the named weekday at local time", () => {
    // 2026-12-26 is a Saturday; next Monday (1) 09:00 Lagos = 08:00Z.
    const after = new Date("2026-12-26T07:00:00Z");
    expect(computeNextRunAt("weekly", "09:00", 1, "Africa/Lagos", after).toISOString())
      .toBe("2026-12-28T08:00:00.000Z");
  });
  test("weekly today but time passed waits a full week", () => {
    const after = new Date("2026-12-26T09:00:00Z"); // Sat 10:00 Lagos
    expect(computeNextRunAt("weekly", "09:00", 6, "Africa/Lagos", after).toISOString())
      .toBe("2027-01-02T08:00:00.000Z");
  });
  test("daily keeps wall-clock time across the US spring-forward", () => {
    // DST starts Sun 2026-03-08 in America/New_York; 09:00 local that
    // day is EDT (UTC-4) = 13:00Z, not 14:00Z.
    const after = new Date("2026-03-07T15:00:00Z"); // Sat 10:00 EST
    expect(computeNextRunAt("daily", "09:00", null, "America/New_York", after).toISOString())
      .toBe("2026-03-08T13:00:00.000Z");
  });
});

describe("validation", () => {
  test("rejects empty prompt, bad time, weekly without weekday, bad timezone", () => {
    expect(validateNewScheduledTask({ prompt: " ", kind: "daily", timeOfDay: "09:00" })).toBeTruthy();
    expect(validateNewScheduledTask({ prompt: "x", kind: "daily", timeOfDay: "9am" })).toBeTruthy();
    expect(validateNewScheduledTask({ prompt: "x", kind: "weekly", timeOfDay: "09:00" })).toBeTruthy();
    expect(validateNewScheduledTask({ prompt: "x", kind: "daily", timeOfDay: "09:00", timezone: "Nowhere/Nope" })).toBeTruthy();
    expect(validateNewScheduledTask({ prompt: "x", kind: "daily", timeOfDay: "09:00", timezone: "Africa/Lagos" })).toBeNull();
  });
});

function fakeDeps(over: Partial<ScheduledTasksDeps> = {}) {
  const inserted: Record<string, unknown>[] = [];
  const updated: Array<[string, Record<string, unknown>]> = [];
  const row = (patch: Record<string, unknown>): ScheduledTask => ({
    id: "task-1", user_id: "user-1", brand_id: null, prompt: "check trends",
    kind: "daily", time_of_day: "09:00", weekday: null, timezone: "Africa/Lagos",
    status: "active", next_run_at: "2026-12-27T08:00:00.000Z",
    last_run_at: null, last_result: null,
    created_at: "2026-12-26T09:00:00.000Z", updated_at: "2026-12-26T09:00:00.000Z",
    ...patch,
  } as ScheduledTask);
  const deps: ScheduledTasksDeps = {
    userId: async () => "user-1",
    insert: async (r) => { inserted.push(r); return row(r); },
    list: async () => [row({})],
    update: async (id, patch) => { updated.push([id, patch]); return row(patch); },
    ...over,
  };
  return { deps, inserted, updated };
}

describe("create / status", () => {
  test("create inserts an active row with computed next run, owner from session", async () => {
    const { deps, inserted } = fakeDeps();
    const { task, error } = await createScheduledTask(
      { prompt: " check trends ", kind: "daily", timeOfDay: "09:00", timezone: "Africa/Lagos" },
      deps, new Date("2026-12-26T09:00:00Z"));
    expect(error).toBeNull();
    expect(task?.status).toBe("active");
    expect(inserted[0]).toMatchObject({
      user_id: "user-1", prompt: "check trends", kind: "daily",
      weekday: null, next_run_at: "2026-12-27T08:00:00.000Z",
    });
  });
  test("create refuses signed-out and invalid input without inserting", async () => {
    const signedOut = fakeDeps({ userId: async () => null });
    const a = await createScheduledTask(
      { prompt: "x", kind: "daily", timeOfDay: "09:00" }, signedOut.deps);
    expect(a.task).toBeNull();
    expect(signedOut.inserted.length).toBe(0);
    const bad = fakeDeps();
    const b = await createScheduledTask(
      { prompt: "", kind: "daily", timeOfDay: "09:00" }, bad.deps);
    expect(b.error).toBeTruthy();
    expect(bad.inserted.length).toBe(0);
  });
  test("pause/cancel go through update with the exact status", async () => {
    const { deps, updated } = fakeDeps();
    expect((await setScheduledTaskStatus("task-1", "paused", deps))?.status).toBe("paused");
    expect((await setScheduledTaskStatus("task-1", "cancelled", deps))?.status).toBe("cancelled");
    expect(updated).toEqual([["task-1", { status: "paused" }], ["task-1", { status: "cancelled" }]]);
  });
});
