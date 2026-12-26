import { describe, expect, test } from "bun:test";
import {
  encodeGenerationCard, decodeGenerationCard, imagePromptFromRequest,
  videoPromptFromRequest, voiceScriptFromRequest, generationReceipt,
  GENERATION_CANCELLED_RECEIPT,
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
    expect(decodeGenerationCard('[Spark generation card]\n{"kind":"audio"}')).toBeNull();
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

const videoPayload = {
  kind: "video" as const, prompt: "a Lagos market at sunrise",
  credits: 39, providerId: "kling", modelId: "kling-v2-6", balance: 50,
  stillCredits: 4, stillProviderId: "openai", stillModelId: "dall-e-3",
  videoCredits: 35, durationSec: 5,
};

describe("video generation card", () => {
  test("round-trips a video payload with still + motion breakdown", () => {
    expect(decodeGenerationCard(encodeGenerationCard(videoPayload))).toEqual(videoPayload);
    expect(videoPayload.stillCredits + videoPayload.videoCredits).toBe(videoPayload.credits);
  });
  test("videoPromptFromRequest strips verb and video noun", () => {
    expect(videoPromptFromRequest("Generate a video of a Lagos market at sunrise"))
      .toBe("a Lagos market at sunrise");
    expect(videoPromptFromRequest("Make a 5 second clip showing a river")).toBe("a river");
    expect(videoPromptFromRequest("Make a video")).toBe("Make a video");
  });
  test("video receipt names exact total credits, provider, model and result", () => {
    expect(generationReceipt(videoPayload, "https://example.com/v.mp4"))
      .toBe("Done — video generated for 39 credits (kling · kling-v2-6). https://example.com/v.mp4");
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

const voicePayload = {
  kind: "voice" as const, prompt: "Welcome to Lagos, the city that never sleeps",
  credits: 2, providerId: "elevenlabs", modelId: "eleven_multilingual_v2",
  balance: 50, characterCount: 44,
};

describe("voice generation card", () => {
  test("round-trips a voice payload with character count", () => {
    expect(decodeGenerationCard(encodeGenerationCard(voicePayload))).toEqual(voicePayload);
  });
  test("voiceScriptFromRequest extracts the exact words to speak", () => {
    expect(voiceScriptFromRequest('Generate a voiceover saying "Welcome to Lagos"'))
      .toBe("Welcome to Lagos");
    expect(voiceScriptFromRequest("Create a voiceover saying: Welcome to Lagos."))
      .toBe("Welcome to Lagos");
    expect(voiceScriptFromRequest("make a narration reading the city wakes at dawn"))
      .toBe("the city wakes at dawn");
  });
  test("voiceScriptFromRequest never invents a script", () => {
    expect(voiceScriptFromRequest("create a voiceover for the intro")).toBeNull();
    expect(voiceScriptFromRequest("generate audio for my brand")).toBeNull();
  });
  test("voice receipt names credits/provider/model and never embeds a data URL", () => {
    expect(generationReceipt(voicePayload, "data:audio/mpeg;base64,AAAA"))
      .toBe("Done — voiceover generated for 2 credits (elevenlabs · eleven_multilingual_v2).");
  });
});
