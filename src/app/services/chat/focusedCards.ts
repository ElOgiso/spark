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
 * Generation cards are deliberately excluded: a confirmed run's paid
 * result lives only inside that card, so collapsing it from here could
 * lose work the user already paid for. V16 snapshot cards are excluded
 * too: their collapse/Show state is internal to the component and
 * replacing the message text would destroy the card's data.
 */
import { decodeConnectCard } from "./connectChat";
import { decodePublishingCard } from "./publishingChat";
import { decodeSettingsCard, SETTINGS_CARD_SUPERSEDED_RECEIPT } from "./settingsChat";

export const CONNECT_CARD_SUPERSEDED_RECEIPT =
  "Connect card closed here — the card you asked for is below. Ask again to check whether an account connected.";
export const PUBLISHING_CARD_SUPERSEDED_RECEIPT =
  "Publish card closed here — the card you asked for is below. If you already confirmed a publish, check the platform before publishing again.";

export interface SupersededFocusedCard { id: string; receipt: string }

/**
 * Prior expanded connect/publishing/settings cards, oldest first.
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
