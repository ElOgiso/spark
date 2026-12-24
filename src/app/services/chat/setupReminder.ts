export interface SetupReminderState {
  isAuthenticated: boolean;
  isOnboardingComplete: boolean;
  ownsBrand: boolean;
  flowOpen: boolean;
  dismissedThisSession: boolean;
}

/** Super Spark reminds until setup is actually complete; pausing or
 * dismissing only hides it for this session, never marks setup done. */
export function shouldShowSetupReminder(s: SetupReminderState): boolean {
  return s.isAuthenticated && s.ownsBrand && !s.isOnboardingComplete && !s.flowOpen && !s.dismissedThisSession;
}

export const SETUP_REMINDER_TEXT =
  "Your Spark isn't set up yet. Set it up with me step by step — purpose, brand, accounts, format, character, voice and how much I should decide — and I'll run it properly for you. You can pause anytime and pick up where you left off.";

export const SETUP_REMINDER_SPOKEN =
  "Your Spark isn't set up yet. Tap Start setup and we'll do it together, one step at a time.";
