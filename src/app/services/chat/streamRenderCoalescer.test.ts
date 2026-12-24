import test from "node:test";
import assert from "node:assert/strict";
import { createStreamRenderCoalescer } from "./streamRenderCoalescer";

function harness(intervalMs = 50) {
  let clock = 0;
  const rendered: string[] = [];
  const timers: { fn: () => void; at: number; cleared: boolean; fired?: boolean }[] = [];
  const coalescer = createStreamRenderCoalescer({
    render: (text) => rendered.push(text),
    intervalMs,
    now: () => clock,
    schedule: (fn, ms) => {
      const handle = { fn, at: clock + ms, cleared: false };
      timers.push(handle);
      return handle;
    },
    cancelScheduled: (handle) => { (handle as { cleared: boolean }).cleared = true; },
  });
  const advance = (ms: number) => {
    clock += ms;
    for (const t of timers) {
      if (!t.cleared && !t.fired && t.at <= clock) { t.fired = true; t.fn(); }
    }
  };
  return { coalescer, rendered, advance };
}

test("first chunk renders immediately, TTFT on screen unchanged", () => {
  const { coalescer, rendered } = harness();
  coalescer.push("Hello");
  assert.deepEqual(rendered, ["Hello"]);
});

test("token burst inside the interval collapses to one trailing render with latest text", () => {
  const { coalescer, rendered, advance } = harness();
  coalescer.push("H");
  for (const text of ["He", "Hel", "Hell", "Hello", "Hello "]) {
    advance(5);
    coalescer.push(text);
  }
  assert.deepEqual(rendered, ["H"]);
  advance(30); // reach 50ms since first render
  assert.deepEqual(rendered, ["H", "Hello "]);
});

test("chunk after the interval renders immediately again", () => {
  const { coalescer, rendered, advance } = harness();
  coalescer.push("One");
  advance(60);
  coalescer.push("One two");
  assert.deepEqual(rendered, ["One", "One two"]);
});

test("flush renders pending latest text at once and clears the timer", () => {
  const { coalescer, rendered, advance } = harness();
  coalescer.push("A");
  advance(10);
  coalescer.push("AB");
  coalescer.flush();
  assert.deepEqual(rendered, ["A", "AB"]);
  advance(100);
  assert.deepEqual(rendered, ["A", "AB"]);
});

test("cancel drops pending text so it cannot overwrite the final reply", () => {
  const { coalescer, rendered, advance } = harness();
  coalescer.push("partial");
  advance(10);
  coalescer.push("partial more");
  coalescer.cancel();
  advance(100);
  coalescer.push("late chunk");
  coalescer.flush();
  assert.deepEqual(rendered, ["partial"]);
});

test("a 100-token burst in 200ms renders about 5 times, not 100", () => {
  const { coalescer, rendered, advance } = harness();
  let text = "";
  for (let i = 0; i < 100; i++) {
    text += "x";
    coalescer.push(text);
    advance(2);
  }
  coalescer.flush();
  assert.ok(rendered.length <= 6, `rendered ${rendered.length} times`);
  assert.equal(rendered[rendered.length - 1], text);
});
