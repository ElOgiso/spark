import { test } from "node:test";
import assert from "node:assert/strict";
import { parseGeminiGrounding, parseDuckDuckGo } from "./web-research";

test("gemini grounding keeps answer and cited sources only", () => {
  const result = parseGeminiGrounding({ candidates: [{ content: { parts: [{ text: "Fact." }] },
    groundingMetadata: { groundingChunks: [
      { web: { uri: "https://example.com/a", title: "A" } },
      { web: { uri: "https://example.com/a", title: "dup" } },
      { web: { uri: "javascript:bad", title: "bad" } },
    ] } }] });
  assert.equal(result?.answer, "Fact.");
  assert.deepEqual(result?.sources, [{ title: "A", url: "https://example.com/a" }]);
  assert.equal(parseGeminiGrounding({}), null);
});

test("duckduckgo fallback is honest when empty", () => {
  assert.equal(parseDuckDuckGo({ AbstractText: "", RelatedTopics: [] }), null);
  const result = parseDuckDuckGo({ AbstractText: "About.", AbstractURL: "https://example.com", Heading: "Topic", RelatedTopics: [] });
  assert.equal(result?.sources[0].url, "https://example.com");
});
