import test from "node:test";
import assert from "node:assert/strict";
import {
  blobToPlayableUrl,
  chatSpokenText,
  chatVoiceAttemptMs,
  CHAT_TTS_ATTEMPT_MS,
  createVoiceDeadline,
  shouldAttemptVoice,
  voiceAttemptSignal,
} from "./voiceFetch";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("deadline tracks remaining budget and expiry", () => {
  let now = 1_000;
  const deadline = createVoiceDeadline(15_000, () => now);
  assert.equal(deadline.remainingMs(), 15_000);
  assert.equal(deadline.expired(), false);
  now += 6_000;
  assert.equal(deadline.remainingMs(), 9_000);
  now += 9_000;
  assert.equal(deadline.remainingMs(), 0);
  assert.equal(deadline.expired(), true);
});

test("shouldAttemptVoice stops on caller abort or expired budget", () => {
  const parent = new AbortController();
  let now = 0;
  const deadline = createVoiceDeadline(100, () => now);
  assert.equal(shouldAttemptVoice(parent.signal, deadline), true);
  assert.equal(shouldAttemptVoice(undefined, undefined), true);
  now = 100;
  assert.equal(shouldAttemptVoice(parent.signal, deadline), false);
  parent.abort();
  assert.equal(shouldAttemptVoice(parent.signal, undefined), false);
});

test("attempt signal times out at the per-attempt cap", async () => {
  const deadline = createVoiceDeadline(10_000);
  const attempt = voiceAttemptSignal(undefined, deadline, 20);
  assert.equal(attempt.signal.aborted, false);
  await sleep(40);
  assert.equal(attempt.signal.aborted, true);
  assert.equal(attempt.timedOut(), true);
  attempt.cleanup();
});

test("attempt signal is capped by remaining budget, not just attempt cap", async () => {
  const deadline = createVoiceDeadline(25);
  const attempt = voiceAttemptSignal(undefined, deadline, 10_000);
  await sleep(45);
  assert.equal(attempt.signal.aborted, true);
  assert.equal(attempt.timedOut(), true);
  attempt.cleanup();
});

test("caller abort wins and is not reported as a timeout", async () => {
  const parent = new AbortController();
  const deadline = createVoiceDeadline(10_000);
  const attempt = voiceAttemptSignal(parent.signal, deadline, 10_000);
  parent.abort();
  assert.equal(attempt.signal.aborted, true);
  assert.equal(attempt.timedOut(), false);
  attempt.cleanup();
});

test("expired budget or aborted parent yields an already-aborted attempt", () => {
  let now = 0;
  const deadline = createVoiceDeadline(50, () => now);
  now = 60;
  assert.equal(voiceAttemptSignal(undefined, deadline).signal.aborted, true);
  const parent = new AbortController();
  parent.abort();
  assert.equal(voiceAttemptSignal(parent.signal, createVoiceDeadline()).signal.aborted, true);
});

test("without a deadline the parent signal passes through (production)", () => {
  const parent = new AbortController();
  const attempt = voiceAttemptSignal(parent.signal, undefined);
  assert.equal(attempt.signal, parent.signal);
  assert.equal(attempt.timedOut(), false);
  attempt.cleanup();
});

test("cleanup prevents a late timeout abort", async () => {
  const deadline = createVoiceDeadline(10_000);
  const attempt = voiceAttemptSignal(undefined, deadline, 15);
  attempt.cleanup();
  await sleep(30);
  assert.equal(attempt.signal.aborted, false);
});

test("chat prefers object URLs, production keeps data URLs", async () => {
  const blob = new Blob(["audio"], { type: "audio/mpeg" });
  const deps = {
    createObjectURL: () => "blob:spark-voice",
    readAsDataUrl: async () => "data:audio/mpeg;base64,AAAA",
  };
  assert.equal(await blobToPlayableUrl(blob, true, deps), "blob:spark-voice");
  assert.equal(await blobToPlayableUrl(blob, false, deps), "data:audio/mpeg;base64,AAAA");
});

test("object URL failure falls back to a data URL", async () => {
  const blob = new Blob(["audio"], { type: "audio/mpeg" });
  const url = await blobToPlayableUrl(blob, true, {
    createObjectURL: () => { throw new Error("unsupported"); },
    readAsDataUrl: async () => "data:audio/mpeg;base64,BBBB",
  });
  assert.equal(url, "data:audio/mpeg;base64,BBBB");
});

test("attempt cap scales with spoken length so a hung short clause falls back sooner", () => {
  // The ~46-char opening clause the queue speaks first no longer waits the
  // flat 8s on a hung primary before the next fallback may start.
  assert.equal(chatVoiceAttemptMs(46), 4_552);
  assert.ok(chatVoiceAttemptMs(46) < CHAT_TTS_ATTEMPT_MS);
  assert.ok(chatVoiceAttemptMs(112) > chatVoiceAttemptMs(46));
  // Long sentences keep the full cap; degenerate lengths get the floor.
  assert.equal(chatVoiceAttemptMs(400), CHAT_TTS_ATTEMPT_MS);
  assert.equal(chatVoiceAttemptMs(0), 4_000);
  assert.equal(chatVoiceAttemptMs(Number.NaN), 4_000);
});

test("chat spoken text drops links, URLs and symbols, keeps the words", () => {
  assert.equal(
    chatSpokenText("**Done.** Your cut is at [the studio page](https://spark.example/cuts/42?x=1) now."),
    "Done. Your cut is at the studio page now.",
  );
  assert.equal(
    chatSpokenText("Preview: https://spark.example/preview/abc123."),
    "Preview.",
  );
  // A sentence that is only a harvested preview link cleans to empty,
  // so the queue skips it without a provider call.
  assert.equal(chatSpokenText("https://spark.example/preview/abc123"), "");
  assert.equal(chatSpokenText("See www.spark.example/help for details."), "See for details.");
});

test("chat spoken text strips markdown structure but not meaning", () => {
  assert.equal(chatSpokenText("## Ready\n- First *hook* lands\n- Second `scene` works"), "Ready First hook lands Second scene works");
  assert.equal(chatSpokenText("1. Open the studio. 2. Press record."), "Open the studio. 2. Press record.");
  assert.equal(chatSpokenText("| Scene | Status |\n| --- | --- |\n| Opening | Ready |"), "Scene Status Opening Ready");
  assert.equal(chatSpokenText("Great work 🎬✨ today."), "Great work today.");
  // Numbers, decimals, multiplication and snake_case survive untouched.
  assert.equal(chatSpokenText("It costs 3.5 credits, 2 * 3 renders, file cut_final_v2."), "It costs 3.5 credits, 2 * 3 renders, file cut_final_v2.");
});

test("chat spoken text drops HTML tags, entities and arrows, keeps comparisons", () => {
  assert.equal(
    chatSpokenText("Use <strong>this</strong> ~~old~~ plan &amp; save."),
    "Use this old plan & save.",
  );
  assert.equal(
    chatSpokenText("Go to Settings -> Voice, then enable it."),
    "Go to Settings, Voice, then enable it.",
  );
  assert.equal(chatSpokenText("First line<br>second line."), "First line, second line.");
  // A comparison is not a tag: the numbers and their relation survive.
  assert.equal(chatSpokenText("Keep it under 5 < 10 credits."), "Keep it under 5 < 10 credits.");
});

test("chat spoken text decodes numeric and named entities instead of reading them out", () => {
  // These reached TTS verbatim before: voice read hashes and entity
  // names behind text already on screen.
  assert.equal(
    chatSpokenText("It&#8217;s ready &mdash; press play&hellip;"),
    "It’s ready — press play…",
  );
  // A decoded © is stripped by the pictograph pass, like a literal one.
  assert.equal(chatSpokenText("It&rsquo;s &copy; Spark &ndash; go."), "It’s Spark – go.");
  assert.equal(chatSpokenText("Fish &amp; chips &#x2014; &#163;5 &euro;5"), "Fish & chips — £5 €5");
  assert.equal(chatSpokenText("5 &times; 3, 30&deg;C"), "5 × 3, 30°C");
  // Encoded markup stays literal text, an unknown name stays as written,
  // and an invalid code point becomes a pause, never spoken noise.
  assert.equal(chatSpokenText("Write &lt;strong&gt; here."), "Write <strong> here.");
  assert.equal(chatSpokenText("Unknown &foobar; stays."), "Unknown &foobar; stays.");
  assert.equal(chatSpokenText("Bad &#0; entity."), "Bad entity.");
  // A decoded emoji is still stripped like a literal one.
  assert.equal(chatSpokenText("Great &#127916; work."), "Great work.");
});

test("chat spoken text drops bare domains and reference links, keeps emails and filenames", () => {
  // No scheme and no www: these reached TTS verbatim, query string and
  // all, so voice ran long behind text already on screen.
  assert.equal(
    chatSpokenText("Open youtube.com/watch?v=abc123&t=42s and tap share."),
    "Open and tap share.",
  );
  assert.equal(
    chatSpokenText("Your link is spark-media-os-v1-test-20260701.vercel.app, sign in there."),
    "Your link is, sign in there.",
  );
  assert.equal(chatSpokenText("Visit example.com. Then sign in."), "Visit. Then sign in.");
  // Reference-style links speak their text only; the definition line
  // (address and label) is never read out.
  assert.equal(
    chatSpokenText("See [the guide][1] for steps.\n\n[1]: https://example.com/guide"),
    "See the guide for steps.",
  );
  // An email address, a filename, a decimal and an abbreviation are not
  // bare domains and survive untouched.
  assert.equal(
    chatSpokenText("Email hello@sparkstudios.com, file cut_final_v2.mp4, 3.5 credits, e.g. today."),
    "Email hello@sparkstudios.com, file cut_final_v2.mp4, 3.5 credits, e.g. today.",
  );
});
