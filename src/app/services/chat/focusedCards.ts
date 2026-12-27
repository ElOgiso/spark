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
 * retry lives inside it.
 *
 * V16 snapshot cards (credits, plans, scheduled, redeem, invite,
 * captions, push, productions, trends, analytics) collapse by a
 * marker line appended to the card text itself, so the collapsed
 * state persists in the message across reloads and Show reopens the
 * exact card by stripping the marker. Their collapse/Show used to be
 * component-internal: signed-in QC 2026-12-27 showed a stale credits
 * card expanded beside a second one. The collapsed receipt is
 * generic on purpose: a redeem/invite/captions result receipt lives
 * in component state, so the card's subtitle ("nothing redeemed
 * yet") may be stale and must not be repeated as fact.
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

export const V16_CARD_COLLAPSED_MARKER = "[[spark-v16-card-collapsed]]";
export const V16_CARD_CLOSED_RECEIPT =
  "Card closed here — the card you asked for is below. Ask again to see the current state.";

export function isV16CardCollapsed(text: string): boolean {
  return text.endsWith("\n" + V16_CARD_COLLAPSED_MARKER);
}
export function collapseV16CardText(text: string): string {
  return isV16CardCollapsed(text) ? text : text + "\n" + V16_CARD_COLLAPSED_MARKER;
}
export function expandV16CardText(text: string): string {
  return isV16CardCollapsed(text)
    ? text.slice(0, -(V16_CARD_COLLAPSED_MARKER.length + 1)) : text;
}
export function v16CardTitle(text: string): string {
  return text.split("\n")[0] || "Spark card";
}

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
  isV16Card?: (text: string) => boolean,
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
      else if (!settings && isV16Card?.(m.text) && !isV16CardCollapsed(m.text))
        out.push({ id: m.id, receipt: collapseV16CardText(m.text) });
    }
  }
  return out;
}

/**
 * Show on a closed V16 snapshot: collapse every other expanded focused
 * card first, then reopen this one with its exact original text.
 * Expanding in place alone left a second card open beside it
 * (DOT review 2026-12-27). Running/done/failed generation cards are
 * never collapsed: their paid result or retry lives inside them.
 * Returns message updates in apply order: collapses, then the expand.
 */
export function showV16CardUpdates(
  messages: { id?: string; sender: string; text: string }[],
  showId: string,
  isV16Card?: (text: string) => boolean,
): SupersededFocusedCard[] {
  const target = messages.find((m) => m.id === showId && m.sender === "spark");
  if (!target) return [];
  const collapses = supersededFocusedCards(
    messages.filter((m) => m.id !== showId), isV16Card);
  return [...collapses, { id: showId, receipt: expandV16CardText(target.text) }];
}
