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

// The token alone only stops playback. speakText passed no AbortSignal
// to generateSuperSparkVoice, so muting, closing or starting a newer
// reply left the silenced synthesis running through its whole fallback
// chain (up to the 15s chat budget): provider work and credit spent on
// audio nobody would hear, competing with the next reply's synthesis
// and delaying its first audio. The gate pairs each token with an
// AbortController: begin() aborts any earlier synthesis, stop() aborts
// the current one, and the signal is handed to the provider chain,
// which already honours it per attempt.
export interface SpeakAttempt {
  token: number;
  signal: AbortSignal;
}

export interface SpeakAbortGate {
  /** Start a speakText call, aborting any synthesis still in flight. */
  begin(): SpeakAttempt;
  /** Silence intent: abort in-flight synthesis and invalidate its token. */
  stop(): void;
  isCurrent(token: number): boolean;
}

export function createSpeakAbortGate(): SpeakAbortGate {
  let current = 0;
  let controller: AbortController | null = null;
  const abortInFlight = () => {
    controller?.abort();
    controller = null;
  };
  return {
    begin() {
      abortInFlight();
      current = nextSpeakToken(current);
      controller = new AbortController();
      return { token: current, signal: controller.signal };
    },
    stop() {
      abortInFlight();
      current = invalidateSpeakToken(current);
    },
    isCurrent(token) {
      return isSpeakCurrent(token, current);
    },
  };
}
