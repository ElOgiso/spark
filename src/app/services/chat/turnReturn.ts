// Presence tracking for one in-flight chat turn.
//
// A turn keeps running when the user switches conversation, starts a new
// chat or switches workspace. Chunks that arrive while the user is away
// must not render or speak in the conversation they moved to, and the
// reply must not be lost: streaming messages are not part of the cached
// history, so returning mid-reply finds no streaming bubble to update,
// and a reply that completes while the user is away has nowhere to land.
//
// The tracker only answers three questions per observation: is the user
// in the turn's conversation now, did they just come back, and have they
// been away at any point. Voice extraction treats "away" exactly like
// muted (sentences are consumed, never queued), so coming back speaks
// only what completes next instead of replaying the reply from the top.

export interface TurnPresenceObservation {
  /** The user is looking at the turn's conversation right now. */
  inScope: boolean;
  /** This observation is the first one back after being away. */
  returned: boolean;
  /** The user has left the turn's conversation at least once. */
  wasAway: boolean;
}

export interface TurnPresenceTracker {
  observe(inScope: boolean): TurnPresenceObservation;
  readonly wasAway: boolean;
}

export function createTurnPresenceTracker(): TurnPresenceTracker {
  let away = false;
  let wasAway = false;
  return {
    observe(inScope: boolean): TurnPresenceObservation {
      const returned = inScope && away;
      if (!inScope) {
        away = true;
        wasAway = true;
      } else {
        away = false;
      }
      return { inScope, returned, wasAway };
    },
    get wasAway() {
      return wasAway;
    },
  };
}

/**
 * A completed reply is stashed for delivery on return only when it
 * finished while the user was away. If they are present it renders
 * normally; stashing it as well would deliver it twice.
 */
export function shouldStashTurnResult(inScopeAtCompletion: boolean): boolean {
  return !inScopeAtCompletion;
}

/**
 * A stashed reply is delivered only into its own conversation, and only
 * when that conversation does not already contain the message (the user
 * may have returned before completion and received it live).
 */
export function shouldDeliverStashedTurnResult(
  stashedScope: string | null | undefined,
  currentScope: string,
  messageAlreadyPresent: boolean,
): boolean {
  return Boolean(stashedScope) && stashedScope === currentScope && !messageAlreadyPresent;
}

/**
 * Several replies can complete while the user is away (a streamed turn
 * plus an instant settings/memory/research command, say). Deliver every
 * stashed reply that belongs to the conversation just opened, keep the
 * rest for their own conversations, and drop duplicates: a reply already
 * present, or stashed twice under one id, must never appear twice.
 */
export function takeDeliverableStashedTurnResults<T extends { scope: string; id: string }>(
  stashed: readonly T[],
  currentScope: string,
  presentIds: ReadonlySet<string>,
): { deliver: T[]; keep: T[] } {
  const deliver: T[] = [];
  const keep: T[] = [];
  const seen = new Set<string>();
  for (const item of stashed) {
    if (item.scope !== currentScope) { keep.push(item); continue; }
    if (presentIds.has(item.id) || seen.has(item.id)) continue;
    seen.add(item.id);
    deliver.push(item);
  }
  return { deliver, keep };
}
