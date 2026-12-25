import { describe, expect, test } from "bun:test";
import { buildActivitySheet, relativeTime } from "./sparkActivityData";

const now = Date.parse("2026-12-25T22:16:00Z");
const prod = (id: string, status: string, extra: object = {}) => ({
  production: { id, title: `Film ${id}`, status }, status, ...extra,
});

describe("tap Super Spark activity sheet", () => {
  test("active work first, then attention, with real task detail", () => {
    const sheet = buildActivitySheet({
      nowLabel: "Generating your video…", now,
      productions: [
        prod("a", "Published", { videoUrl: "https://x/v.mp4", videoLabel: "Production master preview" }),
        prod("b", "Failed", { tasks: [{ id: "t1", kind: "video", status: "failed", lastError: "provider timeout" }] }),
        prod("c", "Generating", {
          active: true, progress: { stage: "Rendering", percent: 42, indeterminate: false },
          tasks: [{ id: "t2", kind: "video", status: "running" }, { id: "t3", kind: "voice", status: "completed" }],
        }),
      ],
      plan: null, sessions: [], creditBalance: 120,
    });
    expect(sheet.work.map((r) => r.id)).toEqual(["c", "b", "a"]);
    expect(sheet.work[0].detail).toContain("Rendering · 42%");
    expect(sheet.work[0].detail).toContain("Video running");
    expect(sheet.work[0].detail).toContain("1/2 tasks done");
    expect(sheet.work[1].detail).toContain("provider timeout");
    expect(sheet.work[2].detail).toContain("Production master preview");
    expect(sheet.now.credits).toBe("120 credits available");
    expect(sheet.now.detail).toContain("running");
  });

  test("plan steps carry cost gate and receipt, never invented spend", () => {
    const sheet = buildActivitySheet({
      nowLabel: "Here with you", now, productions: [], sessions: [],
      plan: {
        title: "Launch", updatedAt: now - 3600000,
        steps: [
          { id: "1", label: "Script", state: "done", estCredits: 10, spentCredits: 8, result: "Draft saved", error: null },
          { id: "2", label: "Render", state: "awaiting_approval", estCredits: 40, spentCredits: null, result: null, error: null },
        ],
      },
    });
    expect(sheet.planRows[0].detail).toContain("Receipt: 8 credits spent");
    expect(sheet.planRows[1].detail).toContain("approval needed");
    expect(sheet.planRows[1].tone).toBe("attention");
    expect(sheet.planTitle).toContain("1h ago");
  });

  test("empty workspace is honest, chats sorted with current marked", () => {
    const sheet = buildActivitySheet({
      nowLabel: "Here with you", now, productions: [], plan: null, activeSessionId: "s2",
      sessions: [
        { id: "s1", title: "Old", updatedAt: now - 86400000 },
        { id: "s2", title: "Now chat", updatedAt: now - 60000 },
      ],
    });
    expect(sheet.workEmpty).toContain("No productions");
    expect(sheet.planEmpty).toContain("No task plan");
    expect(sheet.chats.map((c) => c.id)).toEqual(["s2", "s1"]);
    expect(sheet.chats[0].status).toBe("current");
    expect(sheet.now.detail).toBe("Nothing is running right now");
    expect(sheet.now.credits).toBeNull();
  });

  test("relative time", () => {
    expect(relativeTime(now - 30000, now)).toBe("just now");
    expect(relativeTime(now - 5 * 60000, now)).toBe("5m ago");
    expect(relativeTime(0, now)).toBe("");
  });
});
