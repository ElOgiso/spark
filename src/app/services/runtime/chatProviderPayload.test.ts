import test from "node:test";
import assert from "node:assert/strict";
import {
  buildOpenAiChatPayload,
  chatCandidateLimit,
  GEMINI_CHAT_FALLBACK_MODEL,
  isOpenAiReasoningModel,
} from "./AIProviderOrchestrator";

const messages = [{ role: "user", content: "hi" }];

test("GPT-5 reasoning chat payload omits temperature, keeps low effort", () => {
  const payload = buildOpenAiChatPayload("gpt-5.6", messages, {
    stream: true,
    chatFastPath: true,
  });
  assert.equal("temperature" in payload, false);
  assert.equal(payload.reasoning_effort, "low");
  assert.equal(payload.max_completion_tokens, 800);
  assert.equal(payload.stream, true);
});

test("o-series payload omits temperature too", () => {
  const payload = buildOpenAiChatPayload("o3", messages, { chatFastPath: true });
  assert.equal("temperature" in payload, false);
  assert.equal(isOpenAiReasoningModel("o3"), true);
});

test("gpt-4o failover payload keeps temperature, no reasoning effort", () => {
  const payload = buildOpenAiChatPayload("gpt-4o", messages, {
    stream: true,
    chatFastPath: true,
  });
  assert.equal(payload.temperature, 0.7);
  assert.equal("reasoning_effort" in payload, false);
});

test("non-fast-path payload has no token cap or effort", () => {
  const payload = buildOpenAiChatPayload("gpt-5.6", messages, {});
  assert.equal("max_completion_tokens" in payload, false);
  assert.equal("reasoning_effort" in payload, false);
  assert.equal("temperature" in payload, false);
});

test("lean chat reaches all four chat providers, once each", () => {
  assert.equal(chatCandidateLimit(4), 4);
  assert.equal(chatCandidateLimit(6), 4);
  assert.equal(chatCandidateLimit(1), 1);
});

test("Gemini fallback uses the catalog-recommended chat model", () => {
  assert.equal(GEMINI_CHAT_FALLBACK_MODEL, "gemini-2.5-flash");
});
