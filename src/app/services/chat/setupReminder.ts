export interface SetupReminderState {
  isAuthenticated: boolean;
  isOnboardingComplete: boolean;
  ownsBrand: boolean;
  flowOpen: boolean;
}

/** Setup is still outstanding. This only gates the gentle idle sign and
 * the occasional inline reminder — never a popup or warning. */
export function setupOutstanding(s: SetupReminderState): boolean {
  return s.isAuthenticated && s.ownsBrand && !s.isOnboardingComplete && !s.flowOpen;
}

/** Inline reminder cadence: first after a couple of user messages, then
 * every 3 user messages. If it is ignored (the user just keeps chatting)
 * it disappears and the count restarts from there. */
export const SETUP_REMINDER_EVERY = 3;

export function setupReminderDue(userMessages: number, lastReminderAt: number | null): boolean {
  if (userMessages < 2) return false;
  // The message count is per conversation, but the last-reminder mark
  // survives a conversation switch. A mark ahead of the current count
  // belongs to the previous conversation: treat it as no mark, or the
  // reminder stays suppressed until this conversation outgrows the old
  // one by SETUP_REMINDER_EVERY messages.
  if (lastReminderAt === null || lastReminderAt > userMessages) return true;
  return userMessages - lastReminderAt >= SETUP_REMINDER_EVERY;
}

export const SETUP_SIGN_LABEL = "Setup your account";
export const SETUP_REMINDER_TEXT =
  "Setup your account with me, one step at a time — pause anytime and pick up where you left off.";
export const SETUP_REMINDER_SPOKEN =
  "Tap Start setup and we'll set up your account together, one step at a time.";

/** A visible reminder hides once the user keeps chatting (count moves
 * past the mark). The count is per conversation while the mark survives
 * a switch, so a count below the mark means the reminder was shown in a
 * longer previous conversation: hide it too and restart the cadence
 * from here, instead of leaving it pinned until this conversation
 * outgrows the old mark. */
export function setupReminderShouldHide(userMessages: number, lastReminderAt: number | null): boolean {
  return lastReminderAt !== null && userMessages !== lastReminderAt;
}
