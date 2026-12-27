import { test } from "node:test";
import assert from "node:assert/strict";
import {
  supersededFocusedCards,
  CONNECT_CARD_SUPERSEDED_RECEIPT,
  PUBLISHING_CARD_SUPERSEDED_RECEIPT,
  GENERATION_GATE_SUPERSEDED_RECEIPT,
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
