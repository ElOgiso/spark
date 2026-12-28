// Actual repository-level tests: imports the staged
// conversationSessionRepository.ts byte-for-byte (loader only redirects
// ../supabaseClient to a controllable stub) and exercises its real
// localStorage cache code. Mock Supabase query builder is controllable:
// rows, failure injection, per-call delay, payload capture.
import assert from "node:assert/strict";

// --- localStorage shim (actual cache code runs against it) ---
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

const { control } = await import("./supabase-stub.mjs");
const { conversationSessionRepository: repo } = await import(
  "../../src/app/backend/repositories/conversationSessionRepository.ts"
);
const { DEFAULT_TITLE_VALUES } = await import(
  "../../src/app/services/chat/sessionTitle.ts"
);

// --- Controllable mocked Supabase ---
function makeDb(rows) {
  const db = {
    rows: new Map(rows.map((r) => [r.id, { ...r }])),
    failNextUpdate: false, updateDelay: 0, delayByTitle: {}, failSelect: false, payloads: [], queries: [],
    from() {
      const q = { op: null, payload: null, filters: [], orFilter: null, delay: 0 };
      const builder = {
        update(payload) { q.op = "update"; q.payload = payload; q.delay = db.delayByTitle[payload.title] ?? db.updateDelay; db.payloads.push(payload); return builder; },
        select() { if (!q.op) q.op = "select"; return builder; },
        eq(col, val) { q.filters.push([col, val]); return builder; },
        or(expr) { q.orFilter = expr; return builder; },
        then(resolve, reject) { return run().then(resolve, reject); },
      };
      async function run() {
        db.queries.push({ ...q });
        if (q.op === "update" && q.delay) await new Promise((r) => setTimeout(r, q.delay));
        const match = (row) => q.filters.every(([c, v]) => row[c] === v)
          && (!q.orFilter || q.orFilter.split(",").some((part) => {
            if (part === "title.is.null") return row.title === null;
            const m = part.match(/^title\.eq\."(.*)"$/);
            return m && row.title === m[1].replace(/\\"/g, '"');
          }));
        if (q.op === "update") {
          if (db.failNextUpdate) { db.failNextUpdate = false; return { data: null, error: { message: "boom" } }; }
          const hit = [...db.rows.values()].filter(match);
          for (const row of hit) Object.assign(row, q.payload);
          return { data: hit.map((r) => ({ id: r.id })), error: null };
        }
        if (db.failSelect) return { data: null, error: { message: "select boom" } };
        return { data: [...db.rows.values()].filter(match).map((r) => ({ ...r })), error: null };
      }
      return builder;
    },
  };
  return db;
}

const baseRow = { id: "s1", workspace_id: null, brand_id: "b1", user_id: "u1", title: "New Executive Session", subtitle: "keep-sub", category: "executive", is_archived: false, created_at: "2026-12-28T00:00:00.000Z", updated_at: "2026-12-28T00:00:00.000Z" };
function seed({ row = {}, cache = {} } = {}) {
  store.clear();
  const db = makeDb([{ ...baseRow, ...row }]);
  control.configured = true; control.client = db;
  repo.saveLocalSessions("b1", [{ id: "s1", brandId: "b1", userId: "u1", title: "New Executive Session", subtitle: "keep-sub", category: "executive", isArchived: false, createdAt: baseRow.created_at, updatedAt: baseRow.updated_at, ...cache }]);
  return db;
}
const cacheTitle = () => repo.getLocalSessions("b1")[0]?.title;
let pass = 0;
const ok = (name, cond) => { assert.ok(cond, name); pass++; console.log("PASS", name); };

// 1. Failed remote write: no cache drift (auto + manual)
{
  const db = seed(); db.failNextUpdate = true;
  await assert.rejects(repo.updateSession("s1", { title: "Auto" }, "b1", { ownerId: "u1", onlyIfTitleIn: DEFAULT_TITLE_VALUES }));
  ok("failed auto write leaves cache default", cacheTitle() === "New Executive Session");
  db.failNextUpdate = true;
  await assert.rejects(repo.updateSession("s1", { title: "Mine" }, "b1", { ownerId: "u1", titleOnly: true }));
  ok("failed manual write leaves cache default", cacheTitle() === "New Executive Session");
  ok("remote row untouched after failures", db.rows.get("s1").title === "New Executive Session");
}
// 2. CAS miss: authoritative manual title fetched into cache, not previousTitle
{
  const db = seed({ row: { title: "Manual elsewhere", subtitle: "remote-sub", updated_at: "2026-12-28T01:00:00.000Z" } });
  const r = await repo.updateSession("s1", { title: "Auto" }, "b1", { ownerId: "u1", onlyIfTitleIn: DEFAULT_TITLE_VALUES });
  ok("CAS miss returns null", r === null);
  ok("CAS miss cache holds authoritative manual title", cacheTitle() === "Manual elsewhere");
  ok("CAS miss cache subtitle from authoritative row", repo.getLocalSessions("b1")[0].subtitle === "remote-sub");
}
// 3. Manual-over-auto, auto starts first (delayed), manual lands, auto CAS misses
{
  const db = seed(); db.updateDelay = 30;
  const autoP = repo.updateSession("s1", { title: "Auto" }, "b1", { ownerId: "u1", onlyIfTitleIn: DEFAULT_TITLE_VALUES });
  db.updateDelay = 0;
  const manual = await repo.updateSession("s1", { title: "Mine" }, "b1", { ownerId: "u1", titleOnly: true });
  ok("manual succeeds after serialized auto", manual?.title === "Mine");
  ok("auto landed first under serialization, manual overwrote", (await autoP)?.title === "Auto");
  ok("cache keeps manual title", cacheTitle() === "Mine");
  ok("remote keeps manual title", db.rows.get("s1").title === "Mine");
}
// 4. Manual-over-auto, auto lands first, manual overwrites; cache merge guard
{
  const db = seed();
  const auto = await repo.updateSession("s1", { title: "Auto" }, "b1", { ownerId: "u1", onlyIfTitleIn: DEFAULT_TITLE_VALUES });
  ok("auto succeeds first", auto?.title === "Auto" && cacheTitle() === "Auto");
  const manual = await repo.updateSession("s1", { title: "Mine" }, "b1", { ownerId: "u1", titleOnly: true });
  ok("manual overwrites auto", manual?.title === "Mine" && cacheTitle() === "Mine");
}
// 5. No subtitle/category overwrite on manual title-only rename (stale cache)
{
  const db = seed({ row: { subtitle: "remote-sub", category: "finance" }, cache: { subtitle: "stale-sub", category: "executive" } });
  await repo.updateSession("s1", { title: "Mine", subtitle: "stale-sub", category: "executive" }, "b1", { ownerId: "u1", titleOnly: true });
  const payload = db.payloads.at(-1);
  ok("manual payload is title+updated_at only", JSON.stringify(Object.keys(payload).sort()) === JSON.stringify(["title", "updated_at"]));
  ok("remote subtitle/category preserved", db.rows.get("s1").subtitle === "remote-sub" && db.rows.get("s1").category === "finance");
  ok("cache subtitle not overwritten by stale value", repo.getLocalSessions("b1")[0].subtitle === "stale-sub");
}
// 6. Stale scope owner/brand: no write, no cache change
{
  const db = seed();
  ok("wrong owner returns null", (await repo.updateSession("s1", { title: "X" }, "b1", { ownerId: "u2", titleOnly: true })) === null);
  ok("wrong brand returns null", (await repo.updateSession("s1", { title: "X" }, "b2", { ownerId: "u1", titleOnly: true })) === null);
  ok("no remote payload sent for stale scope", db.payloads.length === 0);
  ok("cache unchanged for stale scope", cacheTitle() === "New Executive Session");
}
// 7. Local-only fallback: conditional + titleOnly against cache persistence
{
  seed(); control.configured = false; control.client = null;
  const auto = await repo.updateSession("s1", { title: "Auto" }, "b1", { ownerId: "u1", onlyIfTitleIn: DEFAULT_TITLE_VALUES });
  ok("local-only auto writes cache", auto?.title === "Auto" && cacheTitle() === "Auto");
  ok("local-only second auto blocked (non-default)", (await repo.updateSession("s1", { title: "Again" }, "b1", { ownerId: "u1", onlyIfTitleIn: DEFAULT_TITLE_VALUES })) === null);
  const manual = await repo.updateSession("s1", { title: "Mine", subtitle: "nope" }, "b1", { ownerId: "u1", titleOnly: true });
  ok("local-only manual title only", manual?.title === "Mine" && repo.getLocalSessions("b1")[0].subtitle === "keep-sub");
  control.configured = true;
}
// 8. Concurrent auto writes: exactly one CAS wins
{
  const db = seed(); db.updateDelay = 10;
  const results = await Promise.all([
    repo.updateSession("s1", { title: "One" }, "b1", { ownerId: "u1", onlyIfTitleIn: DEFAULT_TITLE_VALUES }),
    repo.updateSession("s1", { title: "Two" }, "b1", { ownerId: "u1", onlyIfTitleIn: DEFAULT_TITLE_VALUES }),
  ]);
  ok("concurrent auto exactly one wins", results.filter(Boolean).length === 1);
  ok("cache equals remote winner", cacheTitle() === db.rows.get("s1").title);
}

// 9. Two concurrent manual renames, first delayed: serialized in call
// order, older write/cache must not win over the newer rename.
{
  const db = seed(); db.delayByTitle = { First: 40, Second: 0 };
  const firstP = repo.updateSession("s1", { title: "First" }, "b1", { ownerId: "u1", titleOnly: true });
  const secondP = repo.updateSession("s1", { title: "Second" }, "b1", { ownerId: "u1", titleOnly: true });
  const [first, second] = await Promise.all([firstP, secondP]);
  ok("reverse-order manual: both complete", first?.title === "First" && second?.title === "Second");
  ok("reverse-order manual: remote holds newer rename", db.rows.get("s1").title === "Second");
  ok("reverse-order manual: cache holds newer rename", cacheTitle() === "Second");
  ok("reverse-order manual: payloads in call order", db.payloads.map((p) => p.title).join(",") === "First,Second");
}
// 10. CAS miss reports manualWon authoritative title via onCasMiss
{
  const db = seed({ row: { title: "Manual elsewhere", updated_at: "2026-12-28T01:00:00.000Z" } });
  let info = null;
  const r = await repo.updateSession("s1", { title: "Auto" }, "b1", { ownerId: "u1", onlyIfTitleIn: DEFAULT_TITLE_VALUES, onCasMiss: (i) => { info = i; } });
  ok("CAS manualWon returns null", r === null);
  ok("CAS manualWon authoritative title reported", info?.authoritativeTitle === "Manual elsewhere" && info?.fetchFailed === false);
  ok("CAS manualWon cache authoritative", cacheTitle() === "Manual elsewhere");
}
// 11. CAS miss + authoritative fetch fails: fetchFailed reported, cache
// stays default (caller must not mark titled), no drift.
{
  const db = seed({ row: { title: "Manual elsewhere" } }); db.failSelect = true;
  let info = null;
  const r = await repo.updateSession("s1", { title: "Auto" }, "b1", { ownerId: "u1", onlyIfTitleIn: DEFAULT_TITLE_VALUES, onCasMiss: (i) => { info = i; } });
  ok("CAS fetch-fail returns null", r === null);
  ok("CAS fetch-fail reported", info?.fetchFailed === true && info?.authoritativeTitle === null);
  ok("CAS fetch-fail cache stays default, not titled", cacheTitle() === "New Executive Session");
}
// 12. Null semantics for unrelated updateSession calls: explicit null
// clears subtitle/category; absent fields fall back to current values.
{
  const db = seed();
  await repo.updateSession("s1", { subtitle: null, category: null }, "b1", { ownerId: "u1" });
  const payload = db.payloads.at(-1);
  ok("unrelated null subtitle preserved in payload", payload.subtitle === null);
  ok("unrelated null category preserved in payload", payload.category === null);
  ok("unrelated absent title falls back", payload.title === "New Executive Session");
  ok("unrelated nulls merged into cache", repo.getLocalSessions("b1")[0].subtitle === null && repo.getLocalSessions("b1")[0].category === null);
  await repo.updateSession("s1", { subtitle: "new-sub" }, "b1", { ownerId: "u1" });
  ok("unrelated absent category falls back to current", db.payloads.at(-1).category === null && db.payloads.at(-1).subtitle === "new-sub");
}
console.log(`\n${pass}/${pass} repository tests pass`);
