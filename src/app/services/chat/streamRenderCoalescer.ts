/**
 * Stream render coalescer for Super Spark chat.
 *
 * readChatCompletion emits accumulated text per SSE delta (often per token),
 * and the chat modal re-rendered the whole conversation on every delta.
 * That main-thread work competes with audio decode/playback, so voice can
 * stutter or start late even when synthesis was fast.
 *
 * This coalesces *renders only*: the first chunk renders immediately
 * (time-to-first-token on screen is unchanged), later chunks inside the
 * interval collapse into one trailing render carrying the latest text.
 * Timing capture and sentence extraction for voice stay on the raw
 * chunk path, never behind this coalescer.
 */
export const STREAM_RENDER_INTERVAL_MS = 50;

export interface StreamRenderCoalescer {
  push(text: string): void;
  /** Render the latest pending text at once (e.g. stream paused/ended). */
  flush(): void;
  /** Drop pending text; the checked final reply overwrites the bubble. */
  cancel(): void;
}

export interface StreamRenderCoalescerOptions {
  render: (text: string) => void;
  intervalMs?: number;
  now?: () => number;
  schedule?: (fn: () => void, ms: number) => unknown;
  cancelScheduled?: (handle: unknown) => void;
}

export function createStreamRenderCoalescer({
  render,
  intervalMs = STREAM_RENDER_INTERVAL_MS,
  now = () => performance.now(),
  schedule = (fn, ms) => setTimeout(fn, ms),
  cancelScheduled = (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}: StreamRenderCoalescerOptions): StreamRenderCoalescer {
  let lastRenderAt = -Infinity;
  let pendingText: string | null = null;
  let timer: unknown = null;
  let cancelled = false;

  const renderNow = (text: string) => {
    lastRenderAt = now();
    pendingText = null;
    render(text);
  };

  const clearTimer = () => {
    if (timer !== null) {
      cancelScheduled(timer);
      timer = null;
    }
  };

  return {
    push(text) {
      if (cancelled) return;
      const elapsed = now() - lastRenderAt;
      if (elapsed >= intervalMs) {
        clearTimer();
        renderNow(text);
        return;
      }
      pendingText = text;
      if (timer === null) {
        timer = schedule(() => {
          timer = null;
          if (!cancelled && pendingText !== null) renderNow(pendingText);
        }, intervalMs - elapsed);
      }
    },
    flush() {
      if (cancelled) return;
      clearTimer();
      if (pendingText !== null) renderNow(pendingText);
    },
    cancel() {
      cancelled = true;
      clearTimer();
      pendingText = null;
    },
  };
}
