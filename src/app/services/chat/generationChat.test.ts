import { describe, expect, test } from "bun:test";
import {
  encodeGenerationCard, decodeGenerationCard, imagePromptFromRequest,
  generationReceipt, GENERATION_CANCELLED_RECEIPT,
} from "./generationChat";

const payload = {
  kind: "image" as const, prompt: "a Lagos market at sunrise",
  credits: 4, providerId: "openai", modelId: "gpt-image-1", balance: 50,
};

describe("generation card codec", () => {
  test("round-trips a valid payload", () => {
    expect(decodeGenerationCard(encodeGenerationCard(payload))).toEqual(payload);
  });
  test("rejects plain text and malformed payloads", () => {
    expect(decodeGenerationCard("hello")).toBeNull();
    expect(decodeGenerationCard("[Spark generation card]\nnot json")).toBeNull();
    expect(decodeGenerationCard('[Spark generation card]\n{"kind":"video"}')).toBeNull();
  });
});

describe("imagePromptFromRequest", () => {
  test("strips verb and image noun", () => {
    expect(imagePromptFromRequest("Generate an image of a Lagos market at sunrise"))
      .toBe("a Lagos market at sunrise");
    expect(imagePromptFromRequest("Draw a picture of a cat")).toBe("a cat");
    expect(imagePromptFromRequest("please create an illustration showing a river"))
      .toBe("a river");
  });
  test("falls back to the full request when stripping leaves too little", () => {
    expect(imagePromptFromRequest("Make an image")).toBe("Make an image");
  });
});

describe("receipts", () => {
  test("receipt names exact credits, provider, model and result", () => {
    expect(generationReceipt(payload, "https://example.com/i.png"))
      .toBe("Done — image generated for 4 credits (openai · gpt-image-1). https://example.com/i.png");
  });
  test("cancelled receipt states nothing was charged", () => {
    expect(GENERATION_CANCELLED_RECEIPT).toContain("nothing was generated or charged");
  });
});
