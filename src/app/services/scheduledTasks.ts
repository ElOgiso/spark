/**
 * Scheduled Spark tasks — backend authority for inline checklist item 5.
 *
 * The chat card (40-min ownership) creates, lists, pauses and cancels
 * rows in public.scheduled_tasks through this service; RLS keeps every
 * user to their own tasks. Firing due tasks is the worker's job (next
 * step): it claims rows where status='active' and next_run_at <= now,
 * runs the prompt, writes last_run_at/last_result and advances
 * next_run_at with computeNextRunAt (or marks a 'once' task done).
 * Nothing here claims a task has fired — create/list/pause/cancel only
 * ever report what the database confirmed.
 */

export type ScheduledTaskKind = "once" | "daily" | "weekly";
export type ScheduledTaskStatus = "active" | "paused" | "cancelled" | "done";

export interface ScheduledTask {
  id: string;
  user_id: string;
  brand_id: string | null;
  prompt: string;
  kind: ScheduledTaskKind;
  time_of_day: string;
  weekday: number | null;
  timezone: string;
  status: ScheduledTaskStatus;
  next_run_at: string;
  last_run_at: string | null;
  last_result: string | null;
  created_at: string;
  updated_at: string;
}

export interface NewScheduledTask {
  prompt: string;
  kind: ScheduledTaskKind;
  /** Wall-clock "HH:MM" in `timezone`. */
  timeOfDay: string;
  /** 0 = Sunday .. 6 = Saturday; required for weekly. */
  weekday?: number | null;
  timezone?: string;
  brandId?: string | null;
}

const TIME_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

export function validateNewScheduledTask(input: NewScheduledTask): string | null {
  if (!input.prompt?.trim()) return "Tell me what the scheduled task should do.";
  if (input.prompt.trim().length > 2000) return "That task description is too long.";
  if (!TIME_RE.test(input.timeOfDay || "")) return "Give a time like 09:00.";
  if (input.kind === "weekly") {
    if (input.weekday == null || input.weekday < 0 || input.weekday > 6) {
      return "Pick a day of the week for a weekly task.";
    }
  }
  if (input.timezone) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: input.timezone });
    } catch {
      return `I don't recognise the timezone "${input.timezone}".`;
    }
  }
  return null;
}

/** Offset (ms) of `timeZone` from UTC at instant `date`. */
function timeZoneOffsetMs(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"),
    get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Instant of wall-clock `timeOfDay` on the local date containing `date` in `timeZone`, plus `addDays`. */
function wallClockInstant(date: Date, timeOfDay: string, timeZone: string, addDays: number): Date {
  const [hh, mm] = timeOfDay.split(":").map(Number);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
  // Guess UTC, then correct by the zone offset at that guess (twice is
  // enough across a DST boundary for a wall-clock schedule).
  let guess = Date.UTC(get("year"), get("month") - 1, get("day") + addDays, hh, mm);
  for (let i = 0; i < 2; i++) {
    guess = Date.UTC(get("year"), get("month") - 1, get("day") + addDays, hh, mm)
      - timeZoneOffsetMs(new Date(guess), timeZone);
  }
  return new Date(guess);
}

function localWeekday(date: Date, timeZone: string): number {
  const name = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(date);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(name);
}

/**
 * Next firing instant strictly after `after` for a wall-clock schedule.
 * Daily/weekly keep the same local time across DST changes.
 */
export function computeNextRunAt(
  kind: ScheduledTaskKind,
  timeOfDay: string,
  weekday: number | null,
  timeZone: string,
  after: Date,
): Date {
  if (kind === "weekly" && weekday != null) {
    for (let add = 0; add <= 7; add++) {
      const candidate = wallClockInstant(after, timeOfDay, timeZone, add);
      if (candidate.getTime() > after.getTime()
        && localWeekday(candidate, timeZone) === weekday) {
        return candidate;
      }
    }
    // Unreachable: a 7-day window always contains the weekday once more.
    return wallClockInstant(after, timeOfDay, timeZone, 7);
  }
  const today = wallClockInstant(after, timeOfDay, timeZone, 0);
  return today.getTime() > after.getTime()
    ? today
    : wallClockInstant(after, timeOfDay, timeZone, 1);
}

export interface ScheduledTasksDeps {
  userId: () => Promise<string | null>;
  insert: (row: Record<string, unknown>) => Promise<ScheduledTask | null>;
  list: () => Promise<ScheduledTask[]>;
  update: (id: string, patch: Record<string, unknown>) => Promise<ScheduledTask | null>;
}

async function defaultDeps(): Promise<ScheduledTasksDeps | null> {
  const { getSupabaseClient } = await import("../backend/supabaseClient");
  const supabase = getSupabaseClient();
  if (!supabase) return null;
  const table = () => (supabase as any).from("scheduled_tasks");
  return {
    userId: async () => {
      const { data } = await supabase.auth.getUser();
      return data?.user?.id || null;
    },
    insert: async (row) => {
      const { data, error } = await table().insert(row).select("*").single();
      if (error) console.warn("[scheduledTasks] insert notice:", error);
      return error ? null : (data as ScheduledTask);
    },
    list: async () => {
      const { data, error } = await table()
        .select("*").neq("status", "cancelled")
        .order("next_run_at", { ascending: true });
      if (error) console.warn("[scheduledTasks] list notice:", error);
      return error ? [] : ((data || []) as ScheduledTask[]);
    },
    update: async (id, patch) => {
      const { data, error } = await table()
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq("id", id).select("*").single();
      if (error) console.warn("[scheduledTasks] update notice:", error);
      return error ? null : (data as ScheduledTask);
    },
  };
}

export async function createScheduledTask(
  input: NewScheduledTask,
  deps?: ScheduledTasksDeps,
  now: Date = new Date(),
): Promise<{ task: ScheduledTask | null; error: string | null }> {
  const invalid = validateNewScheduledTask(input);
  if (invalid) return { task: null, error: invalid };
  const resolved = deps || (await defaultDeps());
  if (!resolved) return { task: null, error: "Scheduling is not available right now." };
  const userId = await resolved.userId();
  if (!userId) return { task: null, error: "Sign in to schedule a task." };
  const timezone = input.timezone || "UTC";
  const weekday = input.kind === "weekly" ? (input.weekday ?? null) : null;
  const task = await resolved.insert({
    user_id: userId,
    brand_id: input.brandId || null,
    prompt: input.prompt.trim(),
    kind: input.kind,
    time_of_day: input.timeOfDay,
    weekday,
    timezone,
    status: "active",
    next_run_at: computeNextRunAt(input.kind, input.timeOfDay, weekday, timezone, now).toISOString(),
  });
  return task
    ? { task, error: null }
    : { task: null, error: "The schedule could not be saved. Please retry." };
}

export async function listScheduledTasks(
  deps?: ScheduledTasksDeps,
): Promise<ScheduledTask[]> {
  const resolved = deps || (await defaultDeps());
  return resolved ? resolved.list() : [];
}

export async function setScheduledTaskStatus(
  id: string,
  status: Extract<ScheduledTaskStatus, "active" | "paused" | "cancelled">,
  deps?: ScheduledTasksDeps,
): Promise<ScheduledTask | null> {
  const resolved = deps || (await defaultDeps());
  if (!resolved) return null;
  return resolved.update(id, { status });
}
