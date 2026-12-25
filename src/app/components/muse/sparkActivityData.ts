/**
 * Tap-Super-Spark activity sheet data: real workspace evidence only.
 * Callers pass the already-resolved production cards, the saved task
 * plan, recent conversations and the live credit balance. Nothing here
 * invents progress, receipts or history; empty sections say so.
 */
export type ActivityRow = {
  id: string;
  title: string;
  detail: string;
  status: string;
  tone: "active" | "attention" | "done" | "idle";
};
export type ActivityProduction = {
  production: { id: string; title?: string; status?: string };
  status: string;
  active?: boolean;
  pending?: boolean;
  unknown?: boolean;
  canApprove?: boolean;
  videoUrl?: string;
  videoLabel?: string;
  reason?: string;
  progress?: { stage: string; percent: number | null; indeterminate: boolean } | null;
  tasks?: Array<{ id: string; kind?: string; status?: string; lastError?: string }>;
};
export type ActivityPlan = {
  title: string;
  updatedAt: number;
  steps: Array<{
    id: string;
    label: string;
    state: string;
    estCredits: number;
    spentCredits: number | null;
    result: string | null;
    error: string | null;
  }>;
} | null;
export type ActivitySession = { id: string; title?: string; updatedAt?: string | number; createdAt?: string | number };

const ATTENTION = new Set(["Failed", "Needs Edit", "Ready for Review"]);
const DONE = new Set(["Published", "Approved", "Ready", "Completed"]);
const KIND_LABEL: Record<string, string> = {
  keyframe: "Image", video: "Video", extend: "Video extension", voice: "Voice",
  sfx: "Sound", music: "Music", merge: "Edit", edit: "Edit", short_cut: "Short cut",
};

export function relativeTime(at: number, now: number): string {
  if (!Number.isFinite(at) || at <= 0) return "";
  const mins = Math.max(0, Math.floor((now - at) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "1d ago" : `${days}d ago`;
}

function productionRank(p: ActivityProduction): number {
  if (p.active) return 0;
  if (p.pending || p.unknown || p.canApprove || ATTENTION.has(p.status)) return 1;
  if (p.status === "Drafting") return 2;
  return 3;
}

export function productionRow(p: ActivityProduction): ActivityRow {
  const tasks = p.tasks || [];
  const running = tasks.filter((t) => t.status === "running");
  const failed = tasks.filter((t) => t.status === "failed");
  const done = tasks.filter((t) => ["completed", "done", "succeeded"].includes(t.status || ""));
  const bits: string[] = [];
  if (p.active && p.progress) {
    bits.push(p.progress.percent != null && !p.progress.indeterminate
      ? `${p.progress.stage} · ${Math.round(p.progress.percent)}%`
      : p.progress.stage);
  }
  if (running.length) bits.push(running.map((t) => `${KIND_LABEL[t.kind || ""] || t.kind || "Task"} running`).join(", "));
  if (tasks.length) bits.push(`${done.length}/${tasks.length} tasks done`);
  if (failed.length) bits.push(`${failed.length} failed${failed[0].lastError ? `: ${failed[0].lastError}` : ""}`);
  if (p.videoUrl) bits.push(p.videoLabel || "Output ready to watch");
  if ((p.pending || p.unknown) && p.reason) bits.push(p.reason);
  if (p.canApprove) bits.push("Waiting for your approval");
  return {
    id: p.production.id,
    title: p.production.title || "Untitled production",
    detail: bits.join(" · ") || "No task detail recorded yet",
    status: p.status,
    tone: p.active ? "active" : productionRank(p) === 1 ? "attention" : DONE.has(p.status) ? "done" : "idle",
  };
}

export function buildActivitySheet(input: {
  nowLabel: string;
  isSending?: boolean;
  thinkingStep?: string | null;
  productions: ActivityProduction[];
  plan: ActivityPlan;
  sessions: ActivitySession[];
  activeSessionId?: string | null;
  creditBalance?: number | null;
  now?: number;
}) {
  const now = input.now ?? Date.now();
  const work = [...input.productions]
    .sort((a, b) => productionRank(a) - productionRank(b))
    .slice(0, 12)
    .map(productionRow);
  const planRows: ActivityRow[] = (input.plan?.steps || []).map((s, i) => ({
    id: s.id,
    title: `${i + 1}. ${s.label}`,
    detail: [
      s.result || s.error || "",
      s.spentCredits != null ? `Receipt: ${s.spentCredits} credits spent`
        : s.estCredits > 0 ? `Estimate: ${s.estCredits} credits, approval needed before it runs` : "No credit cost",
    ].filter(Boolean).join(" · "),
    status: s.state.replace(/_/g, " "),
    tone: s.state === "running" ? "active" : s.state === "done" ? "done"
      : s.state === "failed" || s.state === "awaiting_approval" ? "attention" : "idle",
  }));
  const chats: ActivityRow[] = [...input.sessions]
    .sort((a, b) => Number(new Date(b.updatedAt || b.createdAt || 0)) - Number(new Date(a.updatedAt || a.createdAt || 0)))
    .slice(0, 6)
    .map((s) => ({
      id: s.id,
      title: s.title || "Untitled conversation",
      detail: [s.id === input.activeSessionId ? "Open now" : "", relativeTime(Number(new Date(s.updatedAt || s.createdAt || 0)), now)].filter(Boolean).join(" · "),
      status: s.id === input.activeSessionId ? "current" : "past",
      tone: s.id === input.activeSessionId ? "active" as const : "idle" as const,
    }));
  return {
    now: {
      label: input.nowLabel,
      detail: input.isSending
        ? (input.thinkingStep ? `Working on your reply: ${input.thinkingStep}` : "Working on your reply")
        : work.some((r) => r.tone === "active")
          ? "Production work is running in this workspace"
          : "Nothing is running right now",
      credits: typeof input.creditBalance === "number" ? `${input.creditBalance} credits available` : null,
    },
    work,
    workEmpty: "No productions in this workspace yet. Ask Spark to make something and it will show here with its real status.",
    planTitle: input.plan ? `${input.plan.title} · updated ${relativeTime(input.plan.updatedAt, now)}` : null,
    planRows,
    planEmpty: "No task plan saved on this device. Say \"make a plan for …: step; step\" and its steps and receipts will show here.",
    chats,
    chatsEmpty: "No past conversations in this workspace yet.",
  };
}
export type ActivitySheetData = ReturnType<typeof buildActivitySheet>;
