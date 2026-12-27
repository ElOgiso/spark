/**
 * One request, one focused card (Sparkly 2026-12-26): when a new inline
 * card opens in chat, the card it replaces must collapse to a receipt
 * where it sits, not stay expanded up the history beside the new one.
 *
 * Settings cards already collapsed when another settings card opened;
 * connect and publishing cards never collapsed at all, so asking for
 * credits after "Connect my YouTube" left the connect card expanded
 * above the credits card. This helper lists every prior card a new
 * focused card supersedes, with the honest receipt each collapses to.
 *
 * A generation card still at its cost gate collapses too: nothing was
 * confirmed, generated or charged, so closing it loses nothing. A
 * running, done or failed generation card stays: its paid result or
 * retry lives inside it. V16 snapshot cards are excluded
 * too: their collapse/Show state is internal to the component and
 * replacing the message text would destroy the card's data.
 */
import { decodeConnectCard } from "./connectChat";
import { decodePublishingCard } from "./publishingChat";
import { decodeSettingsCard, SETTINGS_CARD_SUPERSEDED_RECEIPT } from "./settingsChat";
import { decodeGenerationCard } from "./generationChat";

export const CONNECT_CARD_SUPERSEDED_RECEIPT =
  "Connect card closed here — the card you asked for is below. Ask again to check whether an account connected.";
export const GENERATION_GATE_SUPERSEDED_RECEIPT =
  "Generation card closed here — nothing was generated or charged. Ask again when you want it.";
export const PUBLISHING_CARD_SUPERSEDED_RECEIPT =
  "Publish card closed here — the card you asked for is below. If you already confirmed a publish, check the platform before publishing again.";

function isGenerationGate(text: string): boolean {
  const card = decodeGenerationCard(text);
  return Boolean(card && (!card.state || card.state === "gate"));
}

export interface SupersededFocusedCard { id: string; receipt: string }

/**
 * Prior expanded connect/publishing/settings cards and unconfirmed
generation gates, oldest first.
 * Already-collapsed settings receipts keep their receipt and Show
 * reopen; plain messages and other card kinds are untouched.
 */
export function supersededFocusedCards(
  messages: { id?: string; sender: string; text: string }[],
): SupersededFocusedCard[] {
  const out: SupersededFocusedCard[] = [];
  for (const m of messages) {
    if (m.sender !== "spark" || !m.id) continue;
    if (decodeConnectCard(m.text)) {
      out.push({ id: m.id, receipt: CONNECT_CARD_SUPERSEDED_RECEIPT });
    } else if (isGenerationGate(m.text)) {
      out.push({ id: m.id, receipt: GENERATION_GATE_SUPERSEDED_RECEIPT });
    } else if (decodePublishingCard(m.text)) {
      out.push({ id: m.id, receipt: PUBLISHING_CARD_SUPERSEDED_RECEIPT });
    } else {
      const settings = decodeSettingsCard(m.text);
      if (settings && !settings.collapsed)
        out.push({ id: m.id, receipt: SETTINGS_CARD_SUPERSEDED_RECEIPT });
    }
  }
  return out;
}
