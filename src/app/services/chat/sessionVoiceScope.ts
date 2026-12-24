// Voice belongs to the conversation it was spoken in. Switching to
// another conversation, starting a new chat, deleting the open
// conversation or switching workspace must silence the previous
// reply: queued sentences, pending whole-reply synthesis and audio
// already playing would otherwise keep speaking over a conversation
// they do not belong to. Re-tapping the open conversation, or
// deleting a different one, changes nothing and must not cut voice.
export function shouldSilenceVoiceOnSessionSwitch(
  activeSessionId: string | null | undefined,
  targetSessionId: string | null | undefined,
): boolean {
  return Boolean(targetSessionId) && targetSessionId !== activeSessionId;
}

export function shouldSilenceVoiceOnSessionDelete(
  activeSessionId: string | null | undefined,
  deletedSessionId: string | null | undefined,
): boolean {
  return Boolean(activeSessionId) && deletedSessionId === activeSessionId;
}
