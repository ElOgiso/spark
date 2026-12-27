import { test } from "node:test";
import assert from "node:assert/strict";
import {
  supersededFocusedCards,
  CONNECT_CARD_SUPERSEDED_RECEIPT,
  PUBLISHING_CARD_SUPERSEDED_RECEIPT,
  GENERATION_GATE_SUPERSEDED_RECEIPT,
  collapseV16CardText, expandV16CardText, isV16CardCollapsed, v16CardTitle,
} from "./focusedCards";
import { encodeConnectCard } from "./connectChat";
import { encodePublishingCard } from "./publishingChat";
import { encodeGenerationCard } from "./generationChat";
import {
  encodeSettingsCard, collapseSettingsCardPayload,
  SETTINGS_CARD_SUPERSEDED_RECEIPT,
} from "./settingsChat";

const spark = (id: string, text: string) => ({ id, sender: "spark", text });

test("prior connect and publishing cards collapse to honest receipts", () => {
  const messages = [
    spark("a", encodeConnectCard({ kind: "connect", action: "connect", platform: "youtube", ask: "Connect my YouTube", accounts: [] })),
    spark("b", encodePublishingCard({ kind: "publish", platform: null, ask: "Publish my latest video", accounts: [], latestProduction: null })),
  ];
  assert.deepEqual(supersededFocusedCards(messages), [
    { id: "a", receipt: CONNECT_CARD_SUPERSEDED_RECEIPT },
    { id: "b", receipt: PUBLISHING_CARD_SUPERSEDED_RECEIPT },
  ]);
});

test("expanded settings card supersedes; collapsed receipt is preserved", () => {
  const expanded = spark("s1", encodeSettingsCard({ values: {} } as any));
  const collapsed = spark("s2", encodeSettingsCard(
    collapseSettingsCardPayload({ values: {} } as any, "Done — Automation mode is now Balanced.")));
  assert.deepEqual(supersededFocusedCards([expanded, collapsed]),
    [{ id: "s1", receipt: SETTINGS_CARD_SUPERSEDED_RECEIPT }]);
});

test("unconfirmed generation gate collapses; running/done/failed stay", () => {
  const gate = { kind: "image", prompt: "a market", credits: 4, providerId: "p", modelId: "m", balance: 50 } as const;
  const messages = [
    spark("g", encodeGenerationCard(gate)),
    spark("r", encodeGenerationCard({ ...gate, state: "running" })),
    spark("d", encodeGenerationCard({ ...gate, state: "done", resultUrl: "https://x/y.png" })),
    spark("f", encodeGenerationCard({ ...gate, state: "failed", error: "boom" })),
  ];
  assert.deepEqual(supersededFocusedCards(messages),
    [{ id: "g", receipt: GENERATION_GATE_SUPERSEDED_RECEIPT }]);
});

test("plain messages and user messages are untouched", () => {
  const messages = [
    spark("p", "Balanced."),
    { id: "u", sender: "user", text: encodeConnectCard({ kind: "connect", action: "connect", platform: null, ask: "x", accounts: [] }) },
    { sender: "spark", text: encodeConnectCard({ kind: "connect", action: "connect", platform: null, ask: "x", accounts: [] }) },
  ];
  assert.deepEqual(supersededFocusedCards(messages as any), []);
});

test("expanded V16 card supersedes to persisted collapsed text; collapsed stays", () => {
  const credits = "Your credits\n50 credits available\nCheckout is unavailable.";
  const isV16 = (t: string) => t.startsWith("Your credits\n");
  const out = supersededFocusedCards(
    [spark("v1", credits), spark("v2", collapseV16CardText(credits))], isV16);
  assert.deepEqual(out, [{ id: "v1", receipt: collapseV16CardText(credits) }]);
  assert.equal(isV16CardCollapsed(out[0].receipt), true);
  assert.equal(expandV16CardText(out[0].receipt), credits);
  assert.equal(collapseV16CardText(out[0].receipt), out[0].receipt);
  assert.equal(v16CardTitle(credits), "Your credits");
});

test("Show on closed V16 collapses other expanded cards, never paid generation", async () => {
  const { showV16CardUpdates } = await import("./focusedCards");
  const credits = "Your credits\n50 credits available";
  const plans = "Your plans\nFree plan";
  const isV16 = (t: string) => t.startsWith("Your credits\n") || t.startsWith("Your plans\n");
  const gate = { kind: "image", prompt: "a market", credits: 4, providerId: "p", modelId: "m", balance: 50 } as const;
  const messages = [
    spark("v1", collapseV16CardText(credits)),
    spark("v2", plans),
    spark("g", encodeGenerationCard(gate)),
    spark("r", encodeGenerationCard({ ...gate, state: "running" })),
    spark("d", encodeGenerationCard({ ...gate, state: "done", resultUrl: "https://x/y.png" })),
    spark("f", encodeGenerationCard({ ...gate, state: "failed", error: "boom" })),
    spark("c", encodeConnectCard({ kind: "connect", action: "connect", platform: "youtube", ask: "Connect", accounts: [] })),
  ];
  const out = showV16CardUpdates(messages, "v1", isV16);
  // Collapses first, expand last with exact original text preserved.
  assert.deepEqual(out[out.length - 1], { id: "v1", receipt: credits });
  const byId = Object.fromEntries(out.map((u) => [u.id, u.receipt]));
  assert.equal(byId.v2, collapseV16CardText(plans));
  assert.equal(byId.g, GENERATION_GATE_SUPERSEDED_RECEIPT);
  assert.equal(byId.c, CONNECT_CARD_SUPERSEDED_RECEIPT);
  assert.equal("r" in byId, false);
  assert.equal("d" in byId, false);
  assert.equal("f" in byId, false);
  // Unknown id is a no-op.
  assert.deepEqual(showV16CardUpdates(messages, "missing", isV16), []);
});
