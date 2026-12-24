import { describe, expect, test } from "bun:test";
import { shouldShowSetupReminder } from "./setupReminder";

const base = { isAuthenticated: true, isOnboardingComplete: false, ownsBrand: true, flowOpen: false, dismissedThisSession: false };

describe("setup reminder", () => {
  test("reminds an authenticated owner who has not set up", () => {
    expect(shouldShowSetupReminder(base)).toBe(true);
  });
  test("never reminds once setup is complete", () => {
    expect(shouldShowSetupReminder({ ...base, isOnboardingComplete: true })).toBe(false);
  });
  test("hides while the inline flow is open and after Later, this session only", () => {
    expect(shouldShowSetupReminder({ ...base, flowOpen: true })).toBe(false);
    expect(shouldShowSetupReminder({ ...base, dismissedThisSession: true })).toBe(false);
    // Next session (dismissal reset) reminds again until complete.
    expect(shouldShowSetupReminder({ ...base, dismissedThisSession: false })).toBe(true);
  });
  test("does not remind signed-out or non-owner accounts", () => {
    expect(shouldShowSetupReminder({ ...base, isAuthenticated: false })).toBe(false);
    expect(shouldShowSetupReminder({ ...base, ownsBrand: false })).toBe(false);
  });
});
