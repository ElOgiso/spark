import { describe, expect, test } from "bun:test";
import {
  encodeConnectCard, decodeConnectCard, connectRequest, isConnectable,
  storedAccountFor, isConnectedStatus, connectReceipt, disconnectReceipt,
  notConnectedReceipt, connectUnavailableReceipt, connectPlatformLabel,
  type ConnectCardPayload,
} from "./connectChat";

const payload: ConnectCardPayload = {
  kind: "connect", action: "connect", platform: "youtube",
  ask: "Connect my YouTube account",
  accounts: [
    { platform: "x", handle: "@draftbrand", displayName: "Draft Brand", status: "Connected" },
  ],
};

describe("connect card codec", () => {
  test("round-trips a valid payload", () => {
    expect(decodeConnectCard(encodeConnectCard(payload))).toEqual(payload);
  });
  test("rejects plain text and malformed payloads", () => {
    expect(decodeConnectCard("hello")).toBeNull();
    expect(decodeConnectCard("[Spark connect card]\nnot json")).toBeNull();
    expect(decodeConnectCard('[Spark connect card]\n{"kind":"publish"}')).toBeNull();
  });
});

describe("connectRequest", () => {
  test("detects explicit connect asks with platform", () => {
    expect(connectRequest("Connect my YouTube account"))
      .toEqual({ action: "connect", platform: "youtube" });
    expect(connectRequest("please reconnect X"))
      .toEqual({ action: "connect", platform: "x" });
    expect(connectRequest("Link my Twitter account"))
      .toEqual({ action: "connect", platform: "x" });
    expect(connectRequest("Connect TikTok"))
      .toEqual({ action: "connect", platform: "tiktok" });
  });
  test("detects music connect asks for the honest unavailable card", () => {
    expect(connectRequest("connect my music"))
      .toEqual({ action: "connect", platform: "music" });
    expect(connectRequest("Connect my Spotify account"))
      .toEqual({ action: "connect", platform: "spotify" });
    expect(connectRequest("link Apple Music"))
      .toEqual({ action: "connect", platform: "apple-music" });
    expect(connectRequest("Disconnect SoundCloud"))
      .toEqual({ action: "disconnect", platform: "soundcloud" });
    expect(isConnectable("music")).toBe(false);
    expect(isConnectable("spotify")).toBe(false);
    expect(connectUnavailableReceipt("music"))
      .toContain("Music connection is not available in Spark yet");
  });
  test("exact show-my-music phrases open the honest unavailable card", () => {
    expect(connectRequest("show my music"))
      .toEqual({ action: "connect", platform: "music" });
    expect(connectRequest("Show my Spotify account"))
      .toEqual({ action: "connect", platform: "spotify" });
    expect(connectRequest("see my Apple Music"))
      .toEqual({ action: "connect", platform: "apple-music" });
    expect(connectRequest("show my music on comedy")).toBeNull();
    expect(connectRequest("show my channels")).toBeNull();
    expect(connectRequest("show my research")).toBeNull();
  });
  test("exact show-my-platform phrases open that platform's status card", () => {
    expect(connectRequest("show my youtube"))
      .toEqual({ action: "connect", platform: "youtube" });
    expect(connectRequest("show my tiktok"))
      .toEqual({ action: "connect", platform: "tiktok" });
    expect(connectRequest("show my instagram"))
      .toEqual({ action: "connect", platform: "instagram" });
    expect(connectRequest("Show my X account"))
      .toEqual({ action: "connect", platform: "x" });
    expect(connectRequest("see my LinkedIn page"))
      .toEqual({ action: "connect", platform: "linkedin" });
    expect(connectRequest("show my youtube videos")).toBeNull();
    expect(connectRequest("show my instagram growth ideas")).toBeNull();
    expect(connectRequest("show my publishing")).toBeNull();
  });
  test("exact show phrases for snapchat/pinterest/twitch/discord open honest cards", () => {
    for (const platform of ["snapchat", "pinterest", "twitch", "discord"]) {
      expect(connectRequest(`show my ${platform}`))
        .toEqual({ action: "connect", platform });
      expect(isConnectable(platform)).toBe(false);
    }
    expect(connectPlatformLabel("snapchat")).toBe("Snapchat");
    expect(connectPlatformLabel("pinterest")).toBe("Pinterest");
    expect(connectPlatformLabel("twitch")).toBe("Twitch");
    expect(connectPlatformLabel("discord")).toBe("Discord");
    expect(connectUnavailableReceipt("twitch"))
      .toContain("Twitch connection is not available in Spark yet");
    expect(connectRequest("Connect my Discord account"))
      .toEqual({ action: "connect", platform: "discord" });
    expect(connectRequest("show my discord server ideas")).toBeNull();
    expect(connectRequest("show my snapchat memories")).toBeNull();
  });
  test("exact show phrases for whatsapp/telegram/reddit open honest cards", () => {
    for (const platform of ["whatsapp", "telegram", "reddit"]) {
      expect(connectRequest(`show my ${platform}`))
        .toEqual({ action: "connect", platform });
      expect(isConnectable(platform)).toBe(false);
    }
    expect(connectPlatformLabel("whatsapp")).toBe("WhatsApp");
    expect(connectPlatformLabel("telegram")).toBe("Telegram");
    expect(connectPlatformLabel("reddit")).toBe("Reddit");
    expect(connectUnavailableReceipt("whatsapp"))
      .toContain("WhatsApp connection is not available in Spark yet");
    expect(connectRequest("Connect my Telegram account"))
      .toEqual({ action: "connect", platform: "telegram" });
    expect(connectRequest("show my reddit posts ideas")).toBeNull();
    expect(connectRequest("show my whatsapp messages")).toBeNull();
  });
  test("exact show phrases for bluesky/mastodon/substack open honest cards", () => {
    for (const platform of ["bluesky", "mastodon", "substack"]) {
      expect(connectRequest(`show my ${platform}`))
        .toEqual({ action: "connect", platform });
      expect(isConnectable(platform)).toBe(false);
    }
    expect(connectPlatformLabel("bluesky")).toBe("Bluesky");
    expect(connectPlatformLabel("mastodon")).toBe("Mastodon");
    expect(connectPlatformLabel("substack")).toBe("Substack");
    expect(connectUnavailableReceipt("bluesky"))
      .toContain("Bluesky connection is not available in Spark yet");
    expect(connectRequest("Connect my Substack account"))
      .toEqual({ action: "connect", platform: "substack" });
    expect(connectRequest("show my bluesky posts ideas")).toBeNull();
    expect(connectRequest("show my substack subscribers")).toBeNull();
  });
  test("detects disconnect asks", () => {
    expect(connectRequest("Disconnect my YouTube channel"))
      .toEqual({ action: "disconnect", platform: "youtube" });
    expect(connectRequest("Unlink X account"))
      .toEqual({ action: "disconnect", platform: "x" });
  });
  test("detects platform-free account asks for the chooser", () => {
    expect(connectRequest("Connect my account"))
      .toEqual({ action: "connect", platform: null });
    expect(connectRequest("connect my accounts"))
      .toEqual({ action: "connect", platform: null });
    expect(connectRequest("Link my channels"))
      .toEqual({ action: "connect", platform: null });
    expect(connectRequest("Disconnect my accounts"))
      .toEqual({ action: "disconnect", platform: null });
  });
  test("ignores questions and prose", () => {
    expect(connectRequest("How do I connect YouTube?")).toBeNull();
    expect(connectRequest("Connect with your audience through story")).toBeNull();
    expect(connectRequest("Remove this research source")).toBeNull();
    expect(connectRequest("Publish my latest video to YouTube")).toBeNull();
    expect(connectRequest("Connect with your audience through music")).toBeNull();
  });
});

describe("accounts and receipts", () => {
  test("only YouTube and X are connectable today", () => {
    expect(isConnectable("youtube")).toBe(true);
    expect(isConnectable("x")).toBe(true);
    expect(isConnectable("tiktok")).toBe(false);
    expect(isConnectable(null)).toBe(false);
  });
  test("stored account lookup matches platform only", () => {
    expect(storedAccountFor(payload.accounts, "x")?.handle).toBe("@draftbrand");
    expect(storedAccountFor(payload.accounts, "youtube")).toBeNull();
    expect(storedAccountFor(payload.accounts, null)).toBeNull();
  });
  test("connected status is strict", () => {
    expect(isConnectedStatus("Connected")).toBe(true);
    expect(isConnectedStatus("Needs Reauthorization")).toBe(false);
    expect(isConnectedStatus("Disconnected")).toBe(false);
    expect(isConnectedStatus("")).toBe(false);
  });
  test("receipts name the real outcome", () => {
    expect(connectReceipt(payload.accounts[0]))
      .toBe("Done — X connected (@draftbrand).");
    expect(disconnectReceipt("youtube"))
      .toBe("Done — YouTube disconnected from this workspace.");
    expect(notConnectedReceipt("youtube")).toContain("Nothing changed");
    expect(connectUnavailableReceipt("tiktok"))
      .toContain("YouTube and X can be connected now");
  });
});
