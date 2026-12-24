import test from "node:test";
import assert from "node:assert/strict";
import { readChatCompletion } from "./AIProviderOrchestrator";

test("SSE chat stream accumulates deltas and reports provisional text", async () => {
  const body = [
    'data: {"choices":[{"delta":{"content":"Hel"}}]}',
    "",
    'data: {"choices":[{"delta":{"content":"lo"}}]}',
    "",
    "data: [DONE]",
    "",
  ].join("\n");
  const res = new Response(body, { headers: { "content-type": "text/event-stream" } });
  const chunks: string[] = [];
  const text = await readChatCompletion(res, (chunk) => chunks.push(chunk));
  assert.equal(text, "Hello");
  assert.deepEqual(chunks, ["Hel", "Hello"]);
});

test("non-SSE chat reply still returns final text once", async () => {
  const res = new Response(
    JSON.stringify({ choices: [{ message: { content: "Done" } }] }),
    { headers: { "content-type": "application/json" } },
  );
  const chunks: string[] = [];
  const text = await readChatCompletion(res, (chunk) => chunks.push(chunk));
  assert.equal(text, "Done");
  assert.deepEqual(chunks, ["Done"]);
});

test("SSE reader handles JSON split across chunks and malformed lines", async () => {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Hel'));
      controller.enqueue(encoder.encode('lo"}}]}\n\ndata: not-json\n\ndata: {"choices":[{"delta":{"content":" world"}}]}\n\ndata: [DONE]\n\n'));
      controller.close();
    },
  });
  const res = new Response(stream, { headers: { "content-type": "text/event-stream" } });
  const chunks: string[] = [];
  const text = await readChatCompletion(res, (chunk) => chunks.push(chunk));
  assert.equal(text, "Hello world");
  assert.deepEqual(chunks, ["Hello", "Hello world"]);
});
