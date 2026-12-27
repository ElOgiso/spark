/**
 * Scheduled-tasks firing worker (inline checklist item 5, hourly half).
 *
 * Trigger: Supabase pg_cron every minute -> pg_net POST to the existing
 * /api/runtime/execute function (no new Vercel function, 12-cap safe)
 * with action "scheduled_tasks_fire" and a bearer secret that lives
 * only in Supabase Vault. This handler verifies the secret through the
 * scheduled_worker_secret_ok RPC (hash compare in the database, the
 * value never reaches code, logs or the repo), claims due rows
 * atomically (scheduled_tasks_claim, skip-locked + 10-minute lease),
 * runs each prompt through the server-side chat provider keys, then
 * writes last_run_at/last_result, a notifications row for the owner,
 * and advances next_run_at (or marks a once task done). A provider
 * failure is recorded honestly in last_result and retried in 15
 * minutes; it never claims a result that did not happen.
 */
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createSparkSupabase } from "./_sparkStorage.js";

export interface DueTask {
  id: string;
  user_id: string;
  brand_id: string | null;
  prompt: string;
  kind: "once" | "daily" | "weekly";
  time_of_day: string;
  weekday: number | null;
  timezone: string;
  next_run_at: string;
}

export function isScheduledWorkerAction(body: unknown): boolean {
  return (body as Record<string, unknown> | null)?.action === "scheduled_tasks_fire";
}

export function truncateResult(text: string, max = 4000): string {
  const clean = text.trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`;
}

/* Wall-clock next-run, mirroring src/app/services/scheduledTasks.ts
   computeNextRunAt (api cannot import src under the Vercel bundler
   config used here). Keep the two in step; tests cover Lagos + DST. */
function timeZoneOffsetMs(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"),
    get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

function wallClockInstant(date: Date, timeOfDay: string, timeZone: string, addDays: number): Date {
  const [hh, mm] = timeOfDay.split(":").map(Number);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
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

export function computeNextRunAt(
  kind: DueTask["kind"], timeOfDay: string, weekday: number | null,
  timeZone: string, after: Date,
): Date {
  if (kind === "weekly" && weekday != null) {
    for (let add = 0; add <= 7; add++) {
      const candidate = wallClockInstant(after, timeOfDay, timeZone, add);
      if (candidate.getTime() > after.getTime()
        && localWeekday(candidate, timeZone) === weekday) {
        return candidate;
      }
    }
    return wallClockInstant(after, timeOfDay, timeZone, 7);
  }
  const today = wallClockInstant(after, timeOfDay, timeZone, 0);
  return today.getTime() > after.getTime()
    ? today
    : wallClockInstant(after, timeOfDay, timeZone, 1);
}

/** Row patch after a run: success advances/completes, failure retries. */
export function advancePatch(task: DueTask, now: Date, result: string, ok: boolean) {
  const base = {
    last_run_at: now.toISOString(),
    last_result: truncateResult(result),
    claimed_until: null,
    updated_at: now.toISOString(),
  };
  if (!ok) {
    return { ...base, next_run_at: new Date(now.getTime() + 15 * 60_000).toISOString() };
  }
  if (task.kind === "once") return { ...base, status: "done" };
  return {
    ...base,
    next_run_at: computeNextRunAt(task.kind, task.time_of_day, task.weekday,
      task.timezone || "UTC", now).toISOString(),
  };
}

export function extractGeminiText(data: any): string {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return "";
  return parts.map((p: any) => (typeof p?.text === "string" ? p.text : "")).join("").trim();
}

export function extractOpenAiText(data: any): string {
  const text = data?.choices?.[0]?.message?.content;
  return typeof text === "string" ? text.trim() : "";
}

const SYSTEM = "You are Spark, running a task the user scheduled earlier. "
  + "Do the task now and reply with the result only, concise and useful. "
  + "If the task needs live data you do not have, say so plainly instead of inventing it.";

async function runPrompt(prompt: string): Promise<string> {
  const googleKey = process.env.GOOGLE_AI_API_KEY || process.env.GEMINI_API_KEY
    || process.env.VITE_GEMINI_API_KEY || process.env.VITE_GOOGLE_AI_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY || process.env.OPEN_AI_KEY
    || process.env.VITE_OPENAI_API_KEY;
  const errors: string[] = [];
  if (googleKey) {
    try {
      const res = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": googleKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: SYSTEM }] },
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: { maxOutputTokens: 1200 },
          }),
          signal: AbortSignal.timeout(45_000),
        },
      );
      if (!res.ok) throw new Error(`Gemini ${res.status}`);
      const text = extractGeminiText(await res.json());
      if (text) return text;
      errors.push("Gemini returned no text");
    } catch (error) {
      errors.push(error instanceof Error ? error.message : "Gemini failed");
    }
  }
  if (openaiKey) {
    try {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${openaiKey}` },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          messages: [
            { role: "system", content: SYSTEM },
            { role: "user", content: prompt },
          ],
          max_tokens: 1200,
        }),
        signal: AbortSignal.timeout(45_000),
      });
      if (!res.ok) throw new Error(`OpenAI ${res.status}`);
      const text = extractOpenAiText(await res.json());
      if (text) return text;
      errors.push("OpenAI returned no text");
    } catch (error) {
      errors.push(error instanceof Error ? error.message : "OpenAI failed");
    }
  }
  throw new Error(errors.length ? errors.join("; ") : "No chat provider key is configured.");
}

export async function handleScheduledWorker(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const header = req.headers?.authorization;
  const token = typeof header === "string" ? /^Bearer\s+(\S+)$/i.exec(header)?.[1] : undefined;
  if (!token) return res.status(403).json({ error: "Scheduled worker unavailable." });
  let client: ReturnType<typeof createSparkSupabase>;
  try {
    client = createSparkSupabase();
  } catch {
    return res.status(503).json({ error: "Scheduled worker storage unavailable." });
  }
  const { data: secretOk, error: secretError } = await client
    .rpc("scheduled_worker_secret_ok", { p_token: token });
  if (secretError || secretOk !== true) {
    return res.status(403).json({ error: "Scheduled worker unavailable." });
  }
  const { data: due, error: claimError } = await client
    .rpc("scheduled_tasks_claim", { p_limit: 5 });
  if (claimError) return res.status(503).json({ error: "Scheduled worker claim failed." });
  const tasks = (Array.isArray(due) ? due : []) as DueTask[];
  let fired = 0;
  let failed = 0;
  for (const task of tasks) {
    const now = new Date();
    try {
      const result = await runPrompt(task.prompt);
      await client.from("scheduled_tasks")
        .update(advancePatch(task, now, result, true)).eq("id", task.id);
      await client.from("notifications").insert({
        user_id: task.user_id,
        brand_id: task.brand_id,
        type: "scheduled_task",
        title: "Scheduled task finished",
        description: truncateResult(result, 1000),
        priority: "normal",
        read: false,
        related_route: "/chat",
        metadata: { scheduled_task_id: task.id },
      });
      fired++;
    } catch (error) {
      const message = `Could not run this scheduled task: ${
        error instanceof Error ? error.message : "provider unavailable"}. Retrying in 15 minutes.`;
      await client.from("scheduled_tasks")
        .update(advancePatch(task, now, message, false)).eq("id", task.id);
      failed++;
    }
  }
  return res.status(200).json({ claimed: tasks.length, fired, failed });
}
