import test from "node:test";
import assert from "node:assert/strict";
import { tokenUsable } from "./runtimeFetch";

test("cached runtime token is reused until 60s before expiry", () => {
  const now = 1_000_000;
  assert.equal(tokenUsable({ token: "t", expiresAt: now + 61_000 }, now), true);
  assert.equal(tokenUsable({ token: "t", expiresAt: now + 59_000 }, now), false);
  assert.equal(tokenUsable({ token: "t", expiresAt: now - 1 }, now), false);
  assert.equal(tokenUsable(null, now), false);
  assert.equal(tokenUsable({ token: "", expiresAt: now + 600_000 }, now), false);
});
