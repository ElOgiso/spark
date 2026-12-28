import { test } from "node:test";
import assert from "node:assert/strict";
import { isDefaultSessionTitle, isValidTitleScope, provisionalSessionTitle, reconcileTitleAfterFailure, titleConditionHolds, titleMarkKey } from "./sessionTitle";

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

test("title scope requires key, desired and state to agree", () => {
  const scope = { ownerId: "u1", brandId: "b1", sessionId: "s1" };
  assert.equal(isValidTitleScope("k1", "k1", "k1", scope), true);
  assert.equal(isValidTitleScope("k1", "k2", "k1", scope), false);
  assert.equal(isValidTitleScope("k1", "k1", "k2", scope), false);
  assert.equal(isValidTitleScope("", "", "", scope), false);
});
test("title condition holds only for default values", () => {
  assert.equal(titleConditionHolds("New Executive Session"), true);
  assert.equal(titleConditionHolds(""), true);
  assert.equal(titleConditionHolds(null), true);
  assert.equal(titleConditionHolds("Mine"), false);
});

test("marks are scoped by owner, brand and session", () => {
  const a = titleMarkKey({ ownerId: "u1", brandId: "b1", sessionId: "s1" });
  assert.notEqual(a, titleMarkKey({ ownerId: "u2", brandId: "b1", sessionId: "s1" }));
  assert.notEqual(a, titleMarkKey({ ownerId: "u1", brandId: "b2", sessionId: "s1" }));
  assert.equal(a, titleMarkKey({ ownerId: "u1", brandId: "b1", sessionId: "s1" }));
});
test("failed superseding rename reconciles to persisted winning title", () => {
  assert.deepEqual(reconcileTitleAfterFailure("Auto title"), { syncTitle: "Auto title", titled: true, manual: true });
  assert.deepEqual(reconcileTitleAfterFailure("New Executive Session"), { syncTitle: "New Executive Session", titled: false, manual: false });
  assert.deepEqual(reconcileTitleAfterFailure(undefined), { syncTitle: null, titled: false, manual: false });
});
