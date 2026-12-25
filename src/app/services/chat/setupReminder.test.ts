import { describe, expect, test } from "bun:test";
import { setupOutstanding, setupReminderDue, setupReminderShouldHide } from "./setupReminder";

const base = { isAuthenticated: true, isOnboardingComplete: false, ownsBrand: true, flowOpen: false };

describe("setup reminder", () => {
  test("outstanding only for an authenticated owner who has not set up", () => {
    expect(setupOutstanding(base)).toBe(true);
    expect(setupOutstanding({ ...base, isOnboardingComplete: true })).toBe(false);
    expect(setupOutstanding({ ...base, flowOpen: true })).toBe(false);
    expect(setupOutstanding({ ...base, isAuthenticated: false })).toBe(false);
    expect(setupOutstanding({ ...base, ownsBrand: false })).toBe(false);
  });
  test("inline reminder every 2-4 user messages, not spam", () => {
    expect(setupReminderDue(0, null)).toBe(false);
    expect(setupReminderDue(1, null)).toBe(false);
    expect(setupReminderDue(2, null)).toBe(true);
    // Ignored at 2: gone, next only 3 user messages later.
    expect(setupReminderDue(3, 2)).toBe(false);
    expect(setupReminderDue(4, 2)).toBe(false);
    expect(setupReminderDue(5, 2)).toBe(true);
  });
  test("a mark from a longer previous conversation does not suppress the reminder", () => {
    // Count is per conversation; switching to a short conversation after
    // a reminder at 8 must restart the cadence, not wait until 11.
    expect(setupReminderDue(2, 8)).toBe(true);
    expect(setupReminderDue(5, 8)).toBe(true);
    // Still not before a couple of user messages in the new conversation.
    expect(setupReminderDue(1, 8)).toBe(false);
    expect(setupReminderDue(0, 8)).toBe(false);
  });
  test("visible reminder hides when chatting on or switching conversation", () => {
    // Just shown at 2 user messages: stays until the user chats on.
    expect(setupReminderShouldHide(2, 2)).toBe(false);
    expect(setupReminderShouldHide(3, 2)).toBe(true);
    // Shown at 8 in a longer conversation, switched to a shorter one:
    // hides instead of staying pinned until this count passes 8.
    expect(setupReminderShouldHide(2, 8)).toBe(true);
    expect(setupReminderShouldHide(0, 8)).toBe(true);
    // No mark, nothing to hide.
    expect(setupReminderShouldHide(5, null)).toBe(false);
  });
});
