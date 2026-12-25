/**
 * Inline task-plan chat for Super Spark.
 *
 * Explicit plan commands only: production requests are never hijacked, and
 * conversational mentions ("make a plan for tomorrow") fall through to the
 * model because creating a plan requires the explicit separator form
 * ("make a plan for <title>: step; step (40 credits)").
 *
 * Honest states: starting a step marks it running, it does not claim the
 * work was executed; a step is done only when completed with a result.
 * Any step with an estimated credit cost needs approval before it runs,
 * and nothing here spends credits or calls a provider. Replies are
 * instant (no model turn), with a short spoken summary for the voice
 * queue, so mute still stops voice only.
 *
 * Storage is this device's localStorage for now (one plan per
 * user:brand scope, reload safe); a backend sync can replace load/save
 * without changing callers.
 */

export const PLAN_STORAGE_KEY = "spark.taskPlan.v1";

export type PlanStepState =
  | "pending"
  | "awaiting_approval"
  | "running"
  | "paused"
  | "failed"
  | "done"
  | "cancelled";

export interface PlanStep {
  id: string;
  label: string;
  state: PlanStepState;
  estCredits: number;
  spentCredits: number | null;
  attempts: number;
  result: string | null;
  error: string | null;
}

export interface TaskPlanRecord {
  id: string;
  scope: string;
  title: string;
  costGateCredits: number;
  createdAt: number;
  updatedAt: number;
  steps: PlanStep[];
}

export interface PlanChatReply {
  text: string;
  spoken: string;
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

const TRANSITIONS: Record<PlanStepState, PlanStepState[]> = {
  pending: ["awaiting_approval", "running", "cancelled"],
  awaiting_approval: ["running", "pending", "cancelled"],
  running: ["paused", "failed", "done", "cancelled"],
  paused: ["running", "cancelled"],
  failed: ["pending", "cancelled"],
  done: [],
  cancelled: [],
};

// Creating a plan requires an explicit separator ("for <title>:" or a
// colon/dash after "plan") so ordinary conversation falls through.
const CREATE_RE =
  /^(?:please\s+)?(?:make|create|start|set up)\s+(?:a\s+|the\s+)?plan\b\s*(?:for\s+([^:;—\n]+?)\s*[:—]\s*|[:—-]\s*)([\s\S]+)$/i;
const PLAN_THIS_RE = /^plan\s+this\s*[:—-]\s*([\s\S]+)$/i;
const SHOW_RE =
  /^(?:show|what(?:'s| is)|check)\s+(?:my\s+|the\s+)?plan(?:\s+status)?\s*\??$|^plan\s+status\s*\??$/i;
const RECEIPT_RE = /^(?:show\s+)?(?:my\s+|the\s+)?plan\s+receipt\s*\??$/i;
const CANCEL_PLAN_RE = /^(?:cancel|clear|delete|remove)\s+(?:my\s+|the\s+)?plan\s*$/i;
const STEP_CMD_RE =
  /^(start|approve|reject|pause|resume|retry|cancel|complete|finish|fail)\s+(?:the\s+)?(?:next\s+)?step\s*(\d+)?\s*(?:[:—-]\s*([\s\S]+))?$/i;
const START_NEXT_RE = /^start\s+(?:the\s+)?next\s+step\s*$/i;

// Polite dressing ("can you show my plan?", "start next step please") is
// stripped from both ends before matching, so polite forms parse exactly
// like the bare commands and a trailing "please" never lands in a step
// label or completion detail. Conversational mentions still fall through:
// stripping dressing cannot create the explicit separator a plan needs.
function stripPlanDressing(text: string): string {
  let out = text.trim();
  for (;;) {
    const next = out.replace(/^(?:please|can you|could you|would you)\s+/i, "");
    if (next === out) break;
    out = next;
  }
  out = out.replace(/\s+please[.!?]*$/i, "");
  if (out.endsWith("?")) out = out.slice(0, -1).trimEnd();
  return out;
}

const seenByStorage = new WeakMap<object, Set<string>>();
function seenScopes(storage: StorageLike | null): Set<string> {
  const key: object = storage ?? globalThis;
  let seen = seenByStorage.get(key);
  if (!seen) {
    seen = new Set<string>();
    seenByStorage.set(key, seen);
  }
  return seen;
}

function defaultStorage(): StorageLike | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadPlans(
  storage: StorageLike | null = defaultStorage(),
): Record<string, TaskPlanRecord> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(PLAN_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, TaskPlanRecord>)
      : {};
  } catch {
    return {};
  }
}

export function savePlans(
  plans: Record<string, TaskPlanRecord>,
  storage: StorageLike | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(PLAN_STORAGE_KEY, JSON.stringify(plans));
  } catch {
    // Never throw into the send path.
  }
}

function parseStep(raw: string): { label: string; estCredits: number } | null {
  let label = raw.trim().replace(/^\d+[.)]\s*/, "").replace(/^[-*•]\s*/, "").trim();
  let estCredits = 0;
  const cost =
    label.match(/[\[(]\s*(\d+(?:\.\d+)?)\s*(?:credits?|cr)\s*[\])]\s*$/i) ||
    label.match(/[—-]\s*(\d+(?:\.\d+)?)\s*(?:credits?|cr)\s*$/i);
  if (cost && cost.index !== undefined) {
    estCredits = Number(cost[1]);
    label = label.slice(0, cost.index).trim().replace(/[—-]$/, "").trim();
  }
  return label ? { label, estCredits } : null;
}

export function parsePlanCreate(
  text: string,
): { title: string; steps: { label: string; estCredits: number }[] } | null {
  const trimmed = stripPlanDressing(text);
  let title: string | null = null;
  let body: string;
  const create = trimmed.match(CREATE_RE);
  if (create) {
    title = create[1]?.trim() || null;
    body = create[2];
  } else {
    const planThis = trimmed.match(PLAN_THIS_RE);
    if (!planThis) return null;
    body = planThis[1];
  }
  // "Title — step; step" form when no explicit "for <title>:" was given.
  if (!title) {
    const dash = body.match(/^([^;:\n]{3,80}?)\s+—\s+([\s\S]+)$/);
    if (dash && /[;]|\n/.test(dash[2])) {
      title = dash[1].trim();
      body = dash[2];
    }
  }
  const steps = body
    .split(/;|\n/)
    .map(parseStep)
    .filter((s): s is { label: string; estCredits: number } => s !== null)
    .slice(0, 30);
  if (steps.length === 0) return null;
  return { title: title || "Untitled plan", steps };
}

export function createPlan(
  scope: string,
  parsed: { title: string; steps: { label: string; estCredits: number }[] },
  now = Date.now(),
): TaskPlanRecord {
  return {
    id: `plan-${now}`,
    scope,
    title: parsed.title,
    costGateCredits: 0,
    createdAt: now,
    updatedAt: now,
    steps: parsed.steps.map((s, i) => ({
      id: `step-${i + 1}`,
      label: s.label,
      state: "pending" as PlanStepState,
      estCredits: s.estCredits,
      spentCredits: null,
      attempts: 0,
      result: null,
      error: null,
    })),
  };
}

export function planStatus(plan: TaskPlanRecord): string {
  if (plan.steps.every((s) => s.state === "done")) return "done";
  if (plan.steps.some((s) => s.state === "awaiting_approval")) return "awaiting approval";
  if (plan.steps.some((s) => s.state === "running")) return "running";
  if (plan.steps.some((s) => s.state === "paused")) return "paused";
  if (plan.steps.some((s) => s.state === "failed")) return "failed";
  if (plan.steps.every((s) => s.state === "cancelled" || s.state === "done")) return "cancelled";
  return "pending";
}

function isFinished(plan: TaskPlanRecord): boolean {
  return ["done", "cancelled"].includes(planStatus(plan));
}

export function formatPlan(plan: TaskPlanRecord): string {
  const done = plan.steps.filter((s) => s.state === "done").length;
  const lines = plan.steps.map((s, i) => {
    const cost = s.estCredits > 0 ? ` (est. ${s.estCredits} credits)` : "";
    const spent = s.spentCredits !== null ? `, spent ${s.spentCredits}` : "";
    const detail =
      s.state === "done" && s.result
        ? `: ${s.result}`
        : s.state === "failed" && s.error
          ? `: ${s.error}`
          : "";
    return `${i + 1}. ${s.label} [${s.state.replace("_", " ")}]${cost}${spent}${detail}`;
  });
  const remaining = plan.steps
    .filter((s) => !["done", "cancelled"].includes(s.state))
    .reduce((a, s) => a + s.estCredits, 0);
  return [
    `Plan: ${plan.title} — ${planStatus(plan)}, ${done}/${plan.steps.length} done.`,
    ...lines,
    remaining > 0 ? `Remaining estimate: ${remaining} credits (not spent).` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

export function formatReceipt(plan: TaskPlanRecord): string {
  const finished = plan.steps.filter((s) => s.spentCredits !== null);
  const totalSpent = finished.reduce((a, s) => a + (s.spentCredits ?? 0), 0);
  const remaining = plan.steps
    .filter((s) => !["done", "cancelled"].includes(s.state))
    .reduce((a, s) => a + s.estCredits, 0);
  return [
    `Receipt for "${plan.title}" (${planStatus(plan)}):`,
    ...plan.steps.map(
      (s, i) =>
        `${i + 1}. ${s.label} — ${s.state.replace("_", " ")}${s.spentCredits !== null ? `, spent ${s.spentCredits} credits` : ""}`,
    ),
    `Total spent: ${totalSpent} credits. Remaining estimate: ${remaining} credits (not spent).`,
  ].join("\n");
}

function move(step: PlanStep, to: PlanStepState): void {
  if (!TRANSITIONS[step.state].includes(to)) {
    throw new Error(
      `Step "${step.label}" is ${step.state.replace("_", " ")}, so it cannot move to ${to.replace("_", " ")}.`,
    );
  }
  step.state = to;
}

function nextPending(plan: TaskPlanRecord): PlanStep | null {
  for (const s of plan.steps) {
    if (s.state === "done" || s.state === "cancelled") continue;
    return s.state === "pending" ? s : null;
  }
  return null;
}

function pickStep(plan: TaskPlanRecord, verb: string, indexText?: string): PlanStep {
  if (indexText) {
    const step = plan.steps[Number(indexText) - 1];
    if (!step) {
      throw new Error(`There is no step ${indexText}; this plan has ${plan.steps.length} steps.`);
    }
    return step;
  }
  const wanted: Record<string, PlanStepState[]> = {
    start: ["pending"],
    approve: ["awaiting_approval"],
    reject: ["awaiting_approval"],
    pause: ["running"],
    resume: ["paused"],
    retry: ["failed"],
    cancel: ["pending", "awaiting_approval", "running", "paused", "failed"],
    complete: ["running"],
    finish: ["running"],
    fail: ["running"],
  };
  const step = plan.steps.find((s) => (wanted[verb] ?? []).includes(s.state));
  if (!step) throw new Error(`No step is ready to ${verb} right now.`);
  return step;
}

function reply(plan: TaskPlanRecord, lead: string): PlanChatReply {
  const done = plan.steps.filter((s) => s.state === "done").length;
  // Spoken summary stays short: first line of the lead only, never the
  // full plan or receipt read aloud.
  const spokenLead = lead.split("\n")[0];
  return {
    text: `${lead}\n\n${formatPlan(plan)}`,
    spoken: `${spokenLead} ${done} of ${plan.steps.length} steps done.`,
  };
}

/**
 * Handle an explicit plan command. Returns {text, spoken} or null when the
 * message is not a plan command (caller falls through to normal chat).
 */
export function handlePlanChatMessage(
  text: string,
  scope: string,
  storage: StorageLike | null = defaultStorage(),
): PlanChatReply | null {
  const trimmed = stripPlanDressing(text);
  const plans = loadPlans(storage);
  const plan = plans[scope] ?? null;

  const parsed = parsePlanCreate(trimmed);
  if (parsed) {
    if (plan && !isFinished(plan)) {
      return {
        text: `You already have an unfinished plan, "${plan.title}" (${planStatus(plan)}). Say "cancel plan" first if you want to replace it.\n\n${formatPlan(plan)}`,
        spoken: `You already have an unfinished plan. Say cancel plan first if you want to replace it.`,
      };
    }
    const created = createPlan(scope, parsed);
    seenScopes(storage).add(scope);
    plans[scope] = created;
    savePlans(plans, storage);
    const paid = created.steps.filter((s) => s.estCredits > 0);
    const lead = `Plan saved: "${created.title}" with ${created.steps.length} steps. Nothing has run yet and no credits are spent.${paid.length ? ` ${paid.length} step${paid.length === 1 ? "" : "s"} with a credit estimate will ask for approval before running.` : ""} Say "start next step" when ready.`;
    return reply(created, lead);
  }

  const isPlanCommand =
    SHOW_RE.test(trimmed) ||
    RECEIPT_RE.test(trimmed) ||
    CANCEL_PLAN_RE.test(trimmed) ||
    STEP_CMD_RE.test(trimmed) ||
    START_NEXT_RE.test(trimmed);
  if (!isPlanCommand) return null;

  if (!plan) {
    return {
      text: `No plan saved for this chat yet. Say "make a plan for <title>: step one; step two (20 credits)" and I will track it here.`,
      spoken: "No plan saved for this chat yet.",
    };
  }
  // Reload honesty: on first load in a session, a step left running by a
  // previous session surfaces as paused, never done.
  if (!seenScopes(storage).has(scope)) {
    seenScopes(storage).add(scope);
    let changed = false;
    for (const s of plan.steps) {
      if (s.state === "running") {
        s.state = "paused";
        changed = true;
      }
    }
    if (changed) {
      plans[scope] = plan;
      savePlans(plans, storage);
    }
  }

  try {
    if (SHOW_RE.test(trimmed)) return reply(plan, `Here is your plan.`);
    if (RECEIPT_RE.test(trimmed)) {
      return { text: formatReceipt(plan), spoken: `Receipt for ${plan.title}. ${planStatus(plan)}.` };
    }
    if (CANCEL_PLAN_RE.test(trimmed)) {
      delete plans[scope];
      savePlans(plans, storage);
      return {
        text: `Plan "${plan.title}" cleared. No credits were spent by clearing it.`,
        spoken: `Plan cleared.`,
      };
    }
    const startNext = START_NEXT_RE.test(trimmed);
    const cmd = startNext ? null : trimmed.match(STEP_CMD_RE);
    const verb = startNext ? "start" : (cmd?.[1] ?? "").toLowerCase();
    const indexText = cmd?.[2];
    const detail = cmd?.[3]?.trim() || null;
    const step =
      verb === "start" && !indexText
        ? (nextPending(plan) ?? pickStep(plan, verb, indexText))
        : pickStep(plan, verb, indexText);
    let lead: string;
    switch (verb) {
      case "start": {
        if (nextPending(plan) !== step) {
          throw new Error(`Steps run in order; "${step.label}" is not next.`);
        }
        if (step.estCredits > plan.costGateCredits) {
          move(step, "awaiting_approval");
          lead = `Step "${step.label}" is estimated at ${step.estCredits} credits, so it needs your approval first. Say "approve step" to run it or "reject step" to hold it. Nothing is spent yet.`;
        } else {
          move(step, "running");
          step.attempts += 1;
          step.error = null;
          lead = `Step "${step.label}" marked running. I have not claimed any result yet; say "complete step: <result>" or "fail step: <what happened>".`;
        }
        break;
      }
      case "approve":
        move(step, "running");
        step.attempts += 1;
        step.error = null;
        lead = `Approved. Step "${step.label}" marked running; the estimate is ${step.estCredits} credits and nothing is recorded as spent until it completes.`;
        break;
      case "reject":
        move(step, "pending");
        lead = `Held. Step "${step.label}" is back to pending and nothing was spent.`;
        break;
      case "pause":
        move(step, "paused");
        lead = `Paused step "${step.label}".`;
        break;
      case "resume":
        move(step, "running");
        lead = `Resumed step "${step.label}".`;
        break;
      case "retry":
        move(step, "pending");
        step.spentCredits = null;
        lead = `Step "${step.label}" reset to pending for another attempt (${step.attempts} so far).`;
        break;
      case "cancel":
        move(step, "cancelled");
        lead = `Cancelled step "${step.label}".`;
        break;
      case "complete":
      case "finish": {
        let spent = 0;
        let result = detail;
        const spentMatch = detail?.match(/\(spent\s+(\d+(?:\.\d+)?)\s*(?:credits?|cr)\)\s*$/i);
        if (spentMatch && spentMatch.index !== undefined && detail) {
          spent = Number(spentMatch[1]);
          result = detail.slice(0, spentMatch.index).trim() || null;
        }
        move(step, "done");
        step.result = result;
        step.spentCredits = spent;
        lead = isFinished(plan)
          ? `Done. That completes "${plan.title}".\n\n${formatReceipt(plan)}`
          : `Step "${step.label}" done${spent ? `, ${spent} credits recorded as spent` : ""}.`;
        break;
      }
      case "fail":
        move(step, "failed");
        step.error = detail || "failed";
        step.spentCredits = 0;
        lead = `Step "${step.label}" marked failed: ${step.error}. Say "retry step" to try again.`;
        break;
      default:
        return null;
    }
    plan.updatedAt = Date.now();
    plans[scope] = plan;
    savePlans(plans, storage);
    return reply(plan, lead);
  } catch (err) {
    const message = err instanceof Error ? err.message : "That plan step could not be changed.";
    return {
      text: `${message}\n\n${formatPlan(plan)}`,
      spoken: message,
    };
  }
}
