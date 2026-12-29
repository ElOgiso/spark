import { describe, expect, test } from "bun:test";
import {
  encodePublishingCard, decodePublishingCard, publishingRequest,
  eligibleAccounts, publishingBlockedReceipt, publishingReceipt,
  PUBLISHING_CANCELLED_RECEIPT, type PublishingCardPayload,
} from "./publishingChat";

const payload: PublishingCardPayload = {
  kind: "publish", platform: "youtube",
  ask: "Publish my latest video to YouTube",
  accounts: [
    { platform: "youtube", handle: "@draftbrand", displayName: "Draft Brand" },
    { platform: "x", handle: "@draftbrand", displayName: "Draft Brand" },
  ],
  latestProduction: { title: "Lagos Sunrise", status: "Review" },
};

describe("publishing card codec", () => {
  test("round-trips a valid payload", () => {
    expect(decodePublishingCard(encodePublishingCard(payload))).toEqual(payload);
  });
  test("rejects plain text and malformed payloads", () => {
    expect(decodePublishingCard("hello")).toBeNull();
    expect(decodePublishingCard("[Spark publishing card]\nnot json")).toBeNull();
    expect(decodePublishingCard('[Spark publishing card]\n{"kind":"image"}')).toBeNull();
  });
});

describe("publishingRequest", () => {
  test("detects explicit publish/schedule asks with platform", () => {
    expect(publishingRequest("Publish my latest video to YouTube")).toEqual({ platform: "youtube" });
    expect(publishingRequest("please schedule this clip on TikTok for tomorrow")).toEqual({ platform: "tiktok" });
    expect(publishingRequest("Upload the film to YouTube")).toEqual({ platform: "youtube" });
    expect(publishingRequest("Post it on X")).toEqual({ platform: "x" });
  });
  test("detects platform-free media publish asks", () => {
    expect(publishingRequest("Publish my latest video")).toEqual({ platform: null });
  });
  test("ignores questions, settings toggles and noun-posts", () => {
    expect(publishingRequest("How do I publish to YouTube?")).toBeNull();
    expect(publishingRequest("What time should I post this video?")).toBeNull();
    expect(publishingRequest("turn publishing on")).toBeNull();
    expect(publishingRequest("Write a post about Lagos markets")).toBeNull();
    expect(publishingRequest("Generate an image of a market")).toBeNull();
  });
});

describe("accounts and receipts", () => {
  test("eligible accounts match the named platform only", () => {
    expect(eligibleAccounts(payload).map((a) => a.platform)).toEqual(["youtube"]);
    expect(eligibleAccounts({ ...payload, platform: null })).toHaveLength(2);
  });
  test("blocked receipt is honest about nothing uploaded", () => {
    expect(publishingBlockedReceipt(payload)).toContain("no YouTube account is connected");
    expect(publishingBlockedReceipt(payload)).toContain("Nothing was uploaded");
  });
  test("platform-free blocked receipt never doubles the word account", () => {
    const receipt = publishingBlockedReceipt({ ...payload, platform: null });
    expect(receipt).toContain("no account is connected");
    expect(receipt).not.toContain("account account");
  });
  test("receipt names title, platform, account and link", () => {
    expect(publishingReceipt(payload, payload.accounts[0], "https://youtu.be/abc"))
      .toBe("Done — published “Lagos Sunrise” to YouTube (@draftbrand). https://youtu.be/abc");
  });
  test("cancelled receipt states nothing was published", () => {
    expect(PUBLISHING_CANCELLED_RECEIPT).toContain("nothing was published");
  });
});
