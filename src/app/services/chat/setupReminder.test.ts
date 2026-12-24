import { describe, expect, test } from "bun:test";
import { setupOutstanding, setupReminderDue } from "./setupReminder";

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
});
