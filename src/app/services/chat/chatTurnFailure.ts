/**
 * Failure text for a streamed Super Spark reply that dies mid-turn.
 *
 * The partial reply is already on screen (and may already have been
 * spoken sentence by sentence), so replacing it with a bare error
 * notice erases words the user has read and leaves voice talking over
 * text that no longer exists. Keep the partial, label it partial, and
 * announce only the failure so screen readers do not re-read the reply.
 */

export interface ChatTurnFailure {
  /** Message body to show in place of the streaming reply. */
  text: string;
  /** Short failure notice for the live region; never the partial reply. */
  announcement: string;
}

const STREAMING_PLACEHOLDER = "Thinking…";

export function chatTurnFailure(
  partialText: string | null | undefined,
  errorMessage?: string | null,
): ChatTurnFailure {
  const detail = (errorMessage || "").trim();
  const notice = detail
    ? `Request could not be completed: ${detail}`
    : "Request could not be completed.";
  const partial = (partialText || "").trim();
  if (!partial || partial === STREAMING_PLACEHOLDER) {
    return { text: notice, announcement: notice };
  }
  return {
    text: `${partial}\n\n(${notice} The reply above is partial; send your message again to retry.)`,
    announcement: `${notice} The partial reply above was kept.`,
  };
}
