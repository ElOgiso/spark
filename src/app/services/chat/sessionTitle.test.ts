import { test } from "node:test";
import assert from "node:assert/strict";
import { canAutoTitle, isDefaultSessionTitle, isValidTitleScope, provisionalSessionTitle, titleConditionHolds, DEFAULT_TITLE_VALUES } from "./sessionTitle";

test("focused-card commands title the session from the prompt", () => {
  assert.equal(provisionalSessionTitle("Show my credits"), "Show my credits");
  assert.equal(provisionalSessionTitle("  Turn   on production generation "), "Turn on production generation");
});
test("long prompts truncate at a word boundary", () => {
  const title = provisionalSessionTitle("Generate an image of a Lagos market at dawn with traders opening their stalls");
  assert.ok(title && title.length <= 49 && title.endsWith("…"));
});
test("empty or marker-only prompts produce no title", () => {
  assert.equal(provisionalSessionTitle("   "), null);
  assert.equal(provisionalSessionTitle("[[spark-card]]"), null);
});
test("only the default title counts as untitled", () => {
  assert.equal(isDefaultSessionTitle("New Executive Session"), true);
  assert.equal(isDefaultSessionTitle(""), true);
  assert.equal(isDefaultSessionTitle(undefined), true);
  assert.equal(isDefaultSessionTitle("Show my credits"), false);
});

// --- Integration harness: mirrors SparkContext guards + repository
// conditional-update semantics (owner+brand+session scope, onlyIfTitleIn).
type Row = { id: string; userId: string; brandId: string; title: string | null; subtitle?: string };
class MockRepo {
  rows = new Map<string, Row>(); failNext = false; delay = 0;
  async update(id: string, title: string, brandId: string, opts?: { ownerId?: string; onlyIfTitleIn?: (string|null)[] }) {
    if (this.delay) await new Promise(r => setTimeout(r, this.delay));
    if (this.failNext) { this.failNext = false; throw new Error("write failed"); }
    const row = this.rows.get(id);
    if (!row || row.brandId !== brandId || (opts?.ownerId && row.userId !== opts.ownerId)) return null;
    if (opts?.onlyIfTitleIn && !opts.onlyIfTitleIn.includes(row.title)) return null;
    row.title = title; return { ...row };
  }
}
class Ctx {
  titled = new Set<string>(); manual = new Set<string>(); inFlight = new Set<string>();
  repo: MockRepo; sessions: Row[]; constructor(repo: MockRepo, sessions: Row[]) { this.repo = repo; this.sessions = sessions; }
  async auto(scope: {ownerId:string;brandId:string;sessionId:string}, title: string) {
    const cur = this.sessions.find(s => s.id === scope.sessionId && s.userId === scope.ownerId && s.brandId === scope.brandId);
    if (!canAutoTitle(cur, scope, { titled: this.titled, manual: this.manual, inFlight: this.inFlight })) return false;
    this.inFlight.add(scope.sessionId);
    try {
      const updated = await this.repo.update(scope.sessionId, title, scope.brandId, { ownerId: scope.ownerId, onlyIfTitleIn: DEFAULT_TITLE_VALUES });
      if (!updated) return false;
      this.titled.add(scope.sessionId);
      this.sessions = this.sessions.map(s => s.id === scope.sessionId ? updated : s);
      return true;
    } catch { return false; } finally { this.inFlight.delete(scope.sessionId); }
  }
  async rename(id: string, title: string, ownerId: string, brandId: string) {
    this.manual.add(id); this.titled.add(id);
    try {
      const updated = await this.repo.update(id, title, brandId, { ownerId });
      if (!updated) { this.manual.delete(id); this.titled.delete(id); return false; }
      this.sessions = this.sessions.map(s => s.id === id ? updated : s);
      return true;
    } catch { this.manual.delete(id); this.titled.delete(id); return false; }
  }
}
const scope = { ownerId: "u1", brandId: "b1", sessionId: "s1" };
const seed = () => { const repo = new MockRepo(); const row: Row = { id: "s1", userId: "u1", brandId: "b1", title: "New Executive Session", subtitle: "keep" }; repo.rows.set("s1", row); return { repo, ctx: new Ctx(repo, [{ ...row }]) }; };

test("stale scope: title effect blocked before any write", async () => {
  const { repo, ctx } = seed();
  assert.equal(isValidTitleScope("k1", "k2", "k1", scope), false);
  assert.equal(isValidTitleScope("k1", "k1", "k2", scope), false);
  assert.equal(isValidTitleScope("", "", "", scope), false);
  assert.equal(isValidTitleScope("k1", "k1", "k1", scope), true);
  // wrong owner/brand session never auto-titles
  assert.equal(await ctx.auto({ ...scope, ownerId: "u2" }, "Hijack"), false);
  assert.equal(await ctx.auto({ ...scope, brandId: "b2" }, "Hijack"), false);
  assert.equal(repo.rows.get("s1")!.title, "New Executive Session");
});
test("manual rename wins over in-flight auto-title", async () => {
  const { repo, ctx } = seed(); repo.delay = 20;
  const autoP = ctx.auto(scope, "Auto title");
  repo.delay = 0;
  assert.equal(await ctx.rename("s1", "My title", "u1", "b1"), true);
  assert.equal(await autoP, false); // conditional write sees non-default
  assert.equal(repo.rows.get("s1")!.title, "My title");
  assert.equal(repo.rows.get("s1")!.subtitle, "keep");
});
test("other-device rename wins via conditional persistence", async () => {
  const { repo, ctx } = seed();
  repo.rows.get("s1")!.title = "Renamed elsewhere"; // local cache still default
  assert.equal(await ctx.auto(scope, "Auto title"), false);
  assert.equal(repo.rows.get("s1")!.title, "Renamed elsewhere");
  assert.equal(ctx.titled.has("s1"), false);
});
test("failed auto write does not mark titled; next prompt retries", async () => {
  const { repo, ctx } = seed(); repo.failNext = true;
  assert.equal(await ctx.auto(scope, "First"), false);
  assert.equal(ctx.titled.has("s1"), false);
  assert.equal(await ctx.auto(scope, "First"), true);
  assert.equal(repo.rows.get("s1")!.title, "First");
});
test("failed manual rename clears marks and returns false", async () => {
  const { repo, ctx } = seed(); repo.failNext = true;
  assert.equal(await ctx.rename("s1", "Mine", "u1", "b1"), false);
  assert.equal(ctx.manual.has("s1"), false);
  assert.equal(ctx.titled.has("s1"), false);
  assert.equal(await ctx.auto(scope, "Auto after failure"), true);
});
test("concurrent auto-titles: exactly one writes", async () => {
  const { repo, ctx } = seed(); repo.delay = 10;
  const results = await Promise.all([ctx.auto(scope, "One"), ctx.auto(scope, "Two")]);
  assert.deepEqual(results.sort(), [false, true]);
  assert.ok(["One", "Two"].includes(repo.rows.get("s1")!.title!));
});
test("title condition holds only for default values", () => {
  assert.equal(titleConditionHolds("New Executive Session"), true);
  assert.equal(titleConditionHolds(""), true);
  assert.equal(titleConditionHolds(null), true);
  assert.equal(titleConditionHolds("Mine"), false);
});
