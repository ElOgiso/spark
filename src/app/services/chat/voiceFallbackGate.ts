// Fallback voice (whole-reply synthesis when sentence voice did not run)
// must never block the turn: the final text is already on screen, so the
// composer frees immediately and synthesis/playback continue in the
// background. A token per turn keeps that background work honest: sending
// a new message (or any newer fallback) invalidates the old token, so
// audio synthesised for a previous reply can never start playing over
// the reply that replaced it.
export function nextVoiceFallbackToken(current: number): number {
  return current + 1;
}

export function isVoiceFallbackCurrent(token: number, current: number): boolean {
  return token === current;
}
