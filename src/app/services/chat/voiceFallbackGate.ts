// Fallback voice (whole-reply synthesis when sentence voice did not run)
// must never block the turn: the final text is already on screen, so the
// composer frees immediately and synthesis/playback continue in the
// background. A token per turn keeps that background work honest: sending
// a new message (or any newer fallback) invalidates the old token, so
// audio synthesised for a previous reply can never start playing over
// the reply that replaced it.
//
// Explicit silence intents invalidate too, not just new sends. Muting
// only paused audio that had already started; synthesis still in flight
// was merely held back by the live mute check, so muting and then
// unmuting before it landed resurrected the old reply — unmuting must
// speak the next reply only. Closing the chat (or stopping voice mode)
// had the same hole: pending fallback audio could start playing after
// the chat was gone. Invalidating on silence makes the pending work
// stale for good; unmuting or reopening never revives it.
export function nextVoiceFallbackToken(current: number): number {
  return current + 1;
}

export function invalidateVoiceFallbackToken(current: number): number {
  return current + 1;
}

export function isVoiceFallbackCurrent(token: number, current: number): boolean {
  return token === current;
}
