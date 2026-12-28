import assert from "node:assert/strict";
import { projectSparkHome, isProductionAwaitingReview } from "../../src/app/services/production/ui/sparkHomeProjection.ts";
let n = 0; const ok = (name, fn) => { fn(); n++; console.log("ok - " + name); };
ok("Generating excluded even with Pending Review row", () => {
  assert.equal(isProductionAwaitingReview({ status: "Generating" }), false);
  const m = projectSparkHome({ productions: [{ id: "g", title: "G", status: "Generating", scenes: [] }], reviews: [{ id: "r", productionId: "g", status: "Pending Review" }], jobs: [] });
  assert.equal(m.needsReview.length, 0); assert.equal(m.inProgress.length, 1);
});
ok("Drafting excluded even with Pending Review row", () => {
  assert.equal(isProductionAwaitingReview({ status: "Drafting" }), false);
  const m = projectSparkHome({ productions: [{ id: "d", title: "D", status: "Drafting", scenes: [] }], reviews: [{ id: "r", productionId: "d", status: "Pending Review" }], jobs: [] });
  assert.equal(m.needsReview.length, 0);
});
ok("actively generating assets excluded regardless of status label", () => {
  assert.equal(isProductionAwaitingReview({ status: "Ready for Review", isGeneratingAssets: true }), false);
});
ok("Ready for Review with Pending Review counts once", () => {
  const m = projectSparkHome({ productions: [{ id: "ok", title: "OK", status: "Ready for Review", scenes: [] }], reviews: [{ id: "r", productionId: "ok", status: "Pending Review" }], jobs: [] });
  assert.equal(m.needsReview.length, 1);
});
ok("mixed workspace counts only awaiting-review", () => {
  const productions = [
    { id: "g", title: "G", status: "Generating", scenes: [] },
    { id: "d", title: "D", status: "Drafting", scenes: [] },
    { id: "ok", title: "OK", status: "Ready for Review", scenes: [] },
    { id: "a", title: "A", status: "Approved", scenes: [] },
  ];
  const reviews = productions.map(p => ({ id: "r-" + p.id, productionId: p.id, status: "Pending Review" }));
  const m = projectSparkHome({ productions, reviews, jobs: [] });
  assert.deepEqual(m.needsReview.map(p => p.id), ["ok", "a"]);
});
ok("zero awaiting-review is an empty count (card shows Nothing awaiting review)", () => {
  const m = projectSparkHome({ productions: [{ id: "g", title: "G", status: "Generating", scenes: [] }], reviews: [{ id: "r", productionId: "g", status: "Pending Review" }], jobs: [] });
  assert.equal(m.needsReview.length, 0);
});
console.log(n + "/" + n + " productions-card tests pass");
