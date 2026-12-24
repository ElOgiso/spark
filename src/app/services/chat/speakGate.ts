// Whole-text speakText synthesis is asynchronous: muting, closing the
// chat, stopping voice mode, leaving the conversation or unmounting it
// can all happen while synthesis is still in flight. Pausing audio that
// has already started does not stop that pending synthesis from playing
// when it lands, so a silenced reply could start speaking afterwards —
// and two overlapping speakText calls could play out of order, the older
// synthesis landing last and speaking over the newer reply.
//
// A token per speakText call keeps it honest: starting a new call, or
// any stopSpeaking, invalidates every earlier token, so only the latest
// unsilenced call may start playing.
export function nextSpeakToken(current: number): number {
  return current + 1;
}

export function invalidateSpeakToken(current: number): number {
  return current + 1;
}

export function isSpeakCurrent(token: number, current: number): boolean {
  return token === current;
}
