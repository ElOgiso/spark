import test from "node:test";
import assert from "node:assert/strict";
import { chatTurnFailure } from "./chatTurnFailure";

test("a failed stream keeps the partial reply the user already read", () => {
  const failure = chatTurnFailure(
    "Your opening scene is ready. The colour pass fin",
    "provider timed out",
  );
  assert.ok(failure.text.startsWith("Your opening scene is ready. The colour pass fin"));
  assert.ok(failure.text.includes("Request could not be completed: provider timed out"));
  assert.ok(failure.text.includes("partial"));
  // The live region announces the failure only, never re-reads the reply.
  assert.ok(!failure.announcement.includes("opening scene"));
  assert.ok(failure.announcement.includes("provider timed out"));
});

test("no partial text yet means a plain honest notice", () => {
  assert.deepEqual(chatTurnFailure("", "network lost"), {
    text: "Request could not be completed: network lost",
    announcement: "Request could not be completed: network lost",
  });
  assert.deepEqual(chatTurnFailure(undefined), {
    text: "Request could not be completed.",
    announcement: "Request could not be completed.",
  });
});

test("the streaming placeholder is never kept as a partial reply", () => {
  const failure = chatTurnFailure("Thinking…", "  ");
  assert.equal(failure.text, "Request could not be completed.");
  assert.equal(failure.announcement, "Request could not be completed.");
});
