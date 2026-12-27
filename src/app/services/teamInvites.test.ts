import test from "node:test";
import assert from "node:assert/strict";
import {
  inviteFailureMessage,
  inviteReceipt,
  normaliseInviteEmail,
  parseBrandInvite,
} from "./teamInvites.ts";

const row = {
  id: "inv-1", brand_id: "brand-1", email: "editor@example.com",
  role: "editor", status: "pending", expires_at: "2027-01-10T00:00:00Z",
};

test("only a complete invite row counts as a saved invite", () => {
  assert.equal(parseBrandInvite(row)?.email, "editor@example.com");
  assert.equal(parseBrandInvite({ ...row, role: "owner" }), null);
  assert.equal(parseBrandInvite({ ...row, email: "" }), null);
  assert.equal(parseBrandInvite(null), null);
});

test("emails are normalised and malformed ones rejected before any call", () => {
  assert.equal(normaliseInviteEmail("  Editor@Example.COM "), "editor@example.com");
  assert.equal(normaliseInviteEmail("not-an-email"), null);
  assert.equal(normaliseInviteEmail("a@b"), null);
  assert.equal(normaliseInviteEmail(""), null);
});

test("receipt says no email was sent and failures say nobody was invited", () => {
  const invite = parseBrandInvite(row)!;
  const receipt = inviteReceipt(invite, "Maurice LAB");
  assert.match(receipt, /invite saved for editor@example\.com to Maurice LAB as editor/);
  assert.match(receipt, /Spark sends no email/);
  assert.match(receipt, /sign in with that email/);
  assert.match(inviteFailureMessage("already_invited"), /already has a pending invite/);
  assert.match(inviteFailureMessage("wrong_email"), /different email/);
  assert.match(inviteFailureMessage("boom"), /nobody was invited/);
});
