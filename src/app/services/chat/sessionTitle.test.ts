import { test } from "node:test";
import assert from "node:assert/strict";
import { isDefaultSessionTitle, isReusableEmptySession, provisionalSessionTitle } from "./sessionTitle";

test("focused-card commands title the session from the prompt", () => {
  assert.equal(provisionalSessionTitle("Show my credits"), "Show my credits");
  assert.equal(provisionalSessionTitle("  Turn   on production generation "), "Turn on production generation");
});

test("long prompts truncate at a word boundary", () => {
  const title = provisionalSessionTitle("Generate an image of a Lagos market at dawn with traders opening their stalls");
  assert.ok(title && title.length <= 49 && title.endsWith("…"));
  assert.ok(!title.slice(0, -1).endsWith(" "));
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

test("reuse requires an empty, loaded, default-titled session", () => {
  const s = { title: "New Executive Session" };
  assert.equal(isReusableEmptySession(s, 0, true), true);
  assert.equal(isReusableEmptySession(s, 2, true), false);
  assert.equal(isReusableEmptySession(s, 0, false), false);
  assert.equal(isReusableEmptySession({ title: "Show my credits" }, 0, true), false);
  assert.equal(isReusableEmptySession(null, 0, true), false);
});
