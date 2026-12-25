import test from "node:test";
import assert from "node:assert/strict";
import { SentenceExtractor, VoiceQueue, extractSentencesForVoice, flushSentencesForVoice, instantSpeechChunks, splitSentences, type VoiceAudioLike } from "./voiceQueue";

test("splitSentences keeps abbreviations and decimals together", () => {
  assert.deepEqual(
    splitSentences("Dr. Smith paid 3.5 credits for it. That worked well! Ready?"),
    ["Dr. Smith paid 3.5 credits for it.", "That worked well!", "Ready?"],
  );
  assert.deepEqual(splitSentences("One short reply"), ["One short reply"]);
  assert.deepEqual(splitSentences(""), []);
});

test("short opening sentence emits at once instead of waiting for the next", () => {
  const extractor = new SentenceExtractor();
  // Mid-stream: the next sentence has barely started, but "Done." is
  // already complete and visible, so its synthesis starts now.
  assert.deepEqual(extractor.push("Done. Your cut is"), ["Done."]);
  assert.deepEqual(extractor.push("Done. Your cut is ready to review."), [
    "Your cut is ready to review.",
  ]);
  assert.deepEqual(splitSentences("Got it. Rendering the opening scene now."), [
    "Got it.",
    "Rendering the opening scene now.",
  ]);
  assert.deepEqual(instantSpeechChunks("Ready? Your cut is ready to review. Third stays text."), [
    "Ready?",
    "Your cut is ready to review.",
  ]);
});

test("short-sentence rule never splits initials, list markers or enumerations", () => {
  assert.deepEqual(
    splitSentences("He finally met J. Smith at the studio today. Then they left together."),
    ["He finally met J. Smith at the studio today.", "Then they left together."],
  );
  assert.deepEqual(
    splitSentences("1. Open the studio door now. Then press record."),
    ["1. Open the studio door now.", "Then press record."],
  );
  assert.deepEqual(
    splitSentences("See fig. 3 for the layout details today. It helps a lot."),
    ["See fig. 3 for the layout details today.", "It helps a lot."],
  );
  assert.deepEqual(
    splitSentences("No. 5 is the ready cut for review. Ship it today please."),
    ["No. 5 is the ready cut for review.", "Ship it today please."],
  );
  // A standalone short answer still emits immediately.
  assert.deepEqual(splitSentences("No. That version will not work well."), [
    "No.",
    "That version will not work well.",
  ]);
});

test("incremental extraction equals whole-text split", () => {
  const full = "First sentence is here now. Second one follows after it! And a trailing fragment";
  const extractor = new SentenceExtractor();
  const emitted: string[] = [];
  for (let i = 4; i <= full.length; i += 4) emitted.push(...extractor.push(full.slice(0, i)));
  emitted.push(...extractor.flush(full));
  assert.deepEqual(emitted, splitSentences(full));
});

test("extractor stops emitting when the reply is replaced", () => {
  const extractor = new SentenceExtractor();
  assert.deepEqual(extractor.push("Original first sentence here. More"), ["Original first sentence here."]);
  assert.deepEqual(extractor.push("Completely different replacement text. More"), []);
  assert.equal(extractor.matchesFinal("Completely different replacement text."), false);
  assert.equal(extractor.matchesFinal("Original first sentence here. More text"), true);
});

function fakeAudioFactory(played: string[]) {
  const audios: VoiceAudioLike[] = [];
  return {
    audios,
    createAudio: (url: string): VoiceAudioLike => {
      const audio: VoiceAudioLike = {
        onended: null,
        onplaying: null,
        play: async () => { played.push(url); audio.onplaying?.(); },
        pause: () => {},
      };
      audios.push(audio);
      return audio;
    },
  };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test("voice queue plays in order despite out-of-order synthesis", async () => {
  const played: string[] = [];
  const { audios, createAudio } = fakeAudioFactory(played);
  const resolvers = new Map<string, (url: string) => void>();
  const queue = new VoiceQueue({
    isMuted: () => false,
    createAudio,
    synthesize: (sentence) => new Promise<string>((resolve) => resolvers.set(sentence, resolve)),
  });
  queue.enqueue("Sentence one is here.");
  queue.enqueue("Sentence two is here.");
  await tick();
  resolvers.get("Sentence two is here.")!("url-two");
  await tick();
  assert.deepEqual(played, []);
  resolvers.get("Sentence one is here.")!("url-one");
  await tick();
  assert.deepEqual(played, ["url-one"]);
  audios[0].onended?.();
  await tick();
  assert.deepEqual(played, ["url-one", "url-two"]);
});

test("cancel aborts in-flight synthesis and stops playback", async () => {
  const played: string[] = [];
  const { createAudio } = fakeAudioFactory(played);
  let aborted = false;
  const queue = new VoiceQueue({
    isMuted: () => false,
    createAudio,
    synthesize: (_sentence, signal) => new Promise<string | null>((resolve) => {
      signal.addEventListener("abort", () => { aborted = true; resolve(null); });
    }),
  });
  queue.enqueue("A sentence that will be cancelled.");
  await tick();
  queue.cancel();
  await tick();
  assert.equal(aborted, true);
  assert.deepEqual(played, []);
  assert.equal(queue.active, false);
});

test("mute at play time produces no playback", async () => {
  const played: string[] = [];
  const { createAudio } = fakeAudioFactory(played);
  let muted = false;
  let resolveSynth: (url: string) => void = () => {};
  const queue = new VoiceQueue({
    isMuted: () => muted,
    createAudio,
    synthesize: () => new Promise<string>((resolve) => { resolveSynth = resolve; }),
  });
  queue.enqueue("Generated while unmuted, muted before play.");
  await tick();
  muted = true;
  resolveSynth("url");
  await tick();
  assert.deepEqual(played, []);
});

test("cache hit skips synthesis on repeat", async () => {
  const played: string[] = [];
  const { audios, createAudio } = fakeAudioFactory(played);
  let syntheses = 0;
  const queue = new VoiceQueue({
    isMuted: () => false,
    createAudio,
    synthesize: async () => { syntheses++; return "url"; },
  });
  queue.enqueue("Same greeting every time.");
  await tick();
  audios[0].onended?.();
  await tick();
  queue.enqueue("Same greeting every time.");
  await tick();
  assert.equal(syntheses, 1);
  assert.deepEqual(played, ["url", "url"]);
});

test("failed synthesis is skipped, never blocks the queue", async () => {
  const played: string[] = [];
  const { createAudio } = fakeAudioFactory(played);
  const queue = new VoiceQueue({
    isMuted: () => false,
    createAudio,
    synthesize: async (sentence) => (sentence.startsWith("Bad") ? null : "url-good"),
  });
  queue.enqueue("Bad sentence fails synthesis.");
  queue.enqueue("Good sentence still plays.");
  await tick();
  await tick();
  assert.deepEqual(played, ["url-good"]);
});

test("long opening sentence speaks its first clause before the full stop", () => {
  const extractor = new SentenceExtractor();
  const opening = "Your new cut is ready to review in the studio, and the opening hook lands much harder than the last version did.";
  // Streamed up to just past the comma: clause is emitted, no waiting.
  assert.deepEqual(
    extractor.push("Your new cut is ready to review in the studio, and the opening"),
    ["Your new cut is ready to review in the studio,"],
  );
  assert.deepEqual(extractor.push(opening), ["and the opening hook lands much harder than the last version did."]);
  assert.equal(extractor.matchesFinal(opening), true);
});

test("long opening sentence arriving in one chunk still clause-splits", () => {
  const extractor = new SentenceExtractor();
  const opening = "Your new cut is ready to review in the studio, and the opening hook lands much harder than the last version did.";
  // One fast chunk with the full stop already present must not skip the
  // clause split a slow stream would have taken.
  assert.deepEqual(extractor.push(opening), [
    "Your new cut is ready to review in the studio,",
    "and the opening hook lands much harder than the last version did.",
  ]);
  assert.equal(extractor.matchesFinal(opening), true);
});

test("flush clause-splits a long opening sentence when nothing streamed", () => {
  const extractor = new SentenceExtractor();
  const reply = "Your transcript is saved and searchable with timestamp citations, so you can ask about any moment in it.";
  assert.deepEqual(extractor.flush(reply), [
    "Your transcript is saved and searchable with timestamp citations,",
    "so you can ask about any moment in it.",
  ]);
  const short = new SentenceExtractor();
  assert.deepEqual(short.flush("Done."), ["Done."]);
});

test("clause split never fires for short openings, later sentences, or times", () => {
  const short = new SentenceExtractor();
  assert.deepEqual(short.push("Ready, when you are. Next sentence follows here now."), ["Ready, when you are.", "Next sentence follows here now."]);
  const later = new SentenceExtractor();
  assert.deepEqual(
    later.push("First sentence done. Then a much longer second sentence arrives, with a clause that keeps going and going."),
    ["First sentence done.", "Then a much longer second sentence arrives, with a clause that keeps going and going."],
  );
  const time = new SentenceExtractor();
  assert.deepEqual(time.push("We publish at 12:30 today for the lunch audience in Lagos"), []);
});

test("instantSpeechChunks clause-splits a long opening sentence for sooner first audio", () => {
  const chunks = instantSpeechChunks(
    "Your transcript is saved and searchable with timestamp citations, so you can ask about any moment in it. Search it any time you like. A third sentence stays on screen only.",
  );
  assert.deepEqual(chunks, [
    "Your transcript is saved and searchable with timestamp citations,",
    "so you can ask about any moment in it.",
    "Search it any time you like.",
  ]);
  assert.deepEqual(instantSpeechChunks("Short reply. Second one here."), [
    "Short reply.",
    "Second one here.",
  ]);
  assert.deepEqual(instantSpeechChunks(""), []);
});

test("sentence-start fires once even when onplaying never fires", async () => {
  const starts: string[] = [];
  let firstAudio = 0;
  const queue = new VoiceQueue({
    isMuted: () => false,
    synthesize: async () => "url",
    onSentenceStart: (s) => starts.push(s),
    onFirstAudio: () => { firstAudio++; },
    createAudio: (): VoiceAudioLike => ({
      onended: null,
      onplaying: null,
      play: async () => { /* resolves, never fires onplaying */ },
      pause: () => {},
    }),
  });
  queue.enqueue("A sentence with a quiet player.");
  await tick();
  await tick();
  assert.deepEqual(starts, ["A sentence with a quiet player."]);
  assert.equal(firstAudio, 1);
});

test("three syntheses overlap by default before any resolves", async () => {
  let started = 0;
  const queue = new VoiceQueue({
    isMuted: () => false,
    synthesize: () => { started++; return new Promise<string | null>(() => {}); },
  });
  queue.enqueue("Sentence number one here.");
  queue.enqueue("Sentence number two here.");
  queue.enqueue("Sentence number three here.");
  queue.enqueue("Sentence number four here.");
  await tick();
  assert.equal(started, 3);
  queue.cancel();
});

test("duplicate sentence in flight shares one synthesis, plays twice", async () => {
  const played: string[] = [];
  const { audios, createAudio } = fakeAudioFactory(played);
  let syntheses = 0;
  let resolveSynth: (url: string) => void = () => {};
  const queue = new VoiceQueue({
    isMuted: () => false,
    createAudio,
    synthesize: () => { syntheses++; return new Promise<string>((resolve) => { resolveSynth = resolve; }); },
  });
  queue.enqueue("Repeated line spoken twice.");
  queue.enqueue("Repeated line spoken twice.");
  await tick();
  assert.equal(syntheses, 1);
  resolveSynth("url-repeat");
  await tick();
  assert.deepEqual(played, ["url-repeat"]);
  audios[0].onended?.();
  await tick();
  assert.deepEqual(played, ["url-repeat", "url-repeat"]);
  assert.equal(syntheses, 1);
});

test("next sentence audio is preloaded while current plays, same element then plays", async () => {
  const played: string[] = [];
  const loaded: string[] = [];
  const audios: VoiceAudioLike[] = [];
  const queue = new VoiceQueue({
    isMuted: () => false,
    createAudio: (url: string): VoiceAudioLike => {
      const audio: VoiceAudioLike = {
        onended: null,
        onplaying: null,
        play: async () => { played.push(url); audio.onplaying?.(); },
        pause: () => {},
        load: () => { loaded.push(url); },
      };
      audios.push(audio);
      return audio;
    },
    synthesize: async (sentence) => `url-${sentence.slice(0, 3).toLowerCase()}`,
  });
  queue.enqueue("One opening sentence here.");
  queue.enqueue("Two following sentence here.");
  await tick();
  await tick();
  // First is playing; second element already exists and was loaded,
  // before the first ends, so no decode gap between sentences.
  assert.deepEqual(played, ["url-one"]);
  assert.equal(audios.length, 2);
  assert.deepEqual(loaded, ["url-two"]);
  assert.equal(audios[1].preload, "auto");
  audios[0].onended?.();
  await tick();
  assert.deepEqual(played, ["url-one", "url-two"]);
  assert.equal(audios.length, 2, "preloaded element is reused, not recreated");
});

test("muted sentences are never synthesised, later unmuted ones speak", async () => {
  const played: string[] = [];
  const { createAudio } = fakeAudioFactory(played);
  let muted = true;
  let syntheses = 0;
  const queue = new VoiceQueue({
    isMuted: () => muted,
    createAudio,
    synthesize: async () => { syntheses++; return "url"; },
  });
  // A whole muted reply: no provider call per sentence, nothing queued.
  queue.enqueue("First muted sentence here.");
  queue.enqueue("Second muted sentence here.");
  await tick();
  assert.equal(syntheses, 0);
  assert.equal(queue.active, false);
  assert.deepEqual(played, []);
  // Unmute mid-reply: the next sentence to arrive synthesises and plays.
  muted = false;
  queue.enqueue("Sentence after the unmute.");
  await tick();
  assert.equal(syntheses, 1);
  assert.deepEqual(played, ["url"]);
});

test("sentence muted while waiting for a synthesis slot is skipped, not synthesised", async () => {
  let muted = false;
  let syntheses = 0;
  const resolvers: Array<(url: string) => void> = [];
  const queue = new VoiceQueue({
    isMuted: () => muted,
    createAudio: (): VoiceAudioLike => ({
      onended: null,
      onplaying: null,
      play: async () => {},
      pause: () => {},
    }),
    synthesize: () => {
      syntheses++;
      return new Promise<string>((resolve) => resolvers.push(resolve));
    },
  });
  queue.enqueue("Sentence number one here.");
  queue.enqueue("Sentence number two here.");
  queue.enqueue("Sentence number three here.");
  queue.enqueue("Sentence number four here.");
  await tick();
  assert.equal(syntheses, 3);
  // Mute before a slot frees: the queued fourth sentence must not start
  // a provider call when the first synthesis lands.
  muted = true;
  resolvers[0]("url-one");
  await tick();
  await tick();
  assert.equal(syntheses, 3);
  queue.cancel();
});

test("finished items are pruned and evicted blob audio is released", async () => {
  const played: string[] = [];
  const revoked: string[] = [];
  const { audios, createAudio } = fakeAudioFactory(played);
  const queue = new VoiceQueue({
    isMuted: () => false,
    createAudio,
    cacheLimit: 2,
    revokeObjectUrl: (url) => revoked.push(url),
    synthesize: async (sentence) => `blob:${sentence.split(" ")[0].toLowerCase()}`,
  });
  queue.enqueue("Alpha sentence spoken first.");
  await tick();
  audios[0].onended?.();
  queue.enqueue("Bravo sentence spoken second.");
  await tick();
  audios[1].onended?.();
  await tick();
  // Nothing finished is retained for later scans to walk again.
  assert.equal((queue as unknown as { items: unknown[] }).items.length, 0);
  assert.equal(queue.active, false);
  assert.deepEqual(revoked, []);
  // Third distinct sentence evicts Alpha from the 2-entry cache; its
  // blob can never play again, so it is released instead of pinned.
  queue.enqueue("Charlie sentence spoken third.");
  await tick();
  assert.deepEqual(revoked, ["blob:alpha"]);
  audios[2].onended?.();
});

test("blob audio still playing is not released on cache eviction, only after it ends", async () => {
  const played: string[] = [];
  const revoked: string[] = [];
  const { audios, createAudio } = fakeAudioFactory(played);
  const queue = new VoiceQueue({
    isMuted: () => false,
    createAudio,
    cacheLimit: 1,
    revokeObjectUrl: (url) => revoked.push(url),
    synthesize: async (sentence) => `blob:${sentence.split(" ")[0].toLowerCase()}`,
  });
  queue.enqueue("Alpha sentence spoken first.");
  await tick();
  audios[0].onended?.();
  // Repeat plays from cache; while it is playing, Bravo's synthesis
  // evicts Alpha from the 1-entry cache.
  queue.enqueue("Alpha sentence spoken first.");
  await tick();
  queue.enqueue("Bravo sentence spoken second.");
  await tick();
  await tick();
  assert.deepEqual(played, ["blob:alpha", "blob:alpha"]);
  assert.deepEqual(revoked, [], "playing audio must not be revoked under the player");
  audios[1].onended?.();
  await tick();
  assert.deepEqual(revoked, ["blob:alpha"]);
  assert.deepEqual(played, ["blob:alpha", "blob:alpha", "blob:bravo"]);
});

test("audio synthesised for a cancelled queue is released, not leaked", async () => {
  const revoked: string[] = [];
  let resolveSynth: (url: string) => void = () => {};
  const queue = new VoiceQueue({
    isMuted: () => false,
    createAudio: fakeAudioFactory([]).createAudio,
    revokeObjectUrl: (url) => revoked.push(url),
    synthesize: () => new Promise<string>((resolve) => { resolveSynth = resolve; }),
  });
  queue.enqueue("Sentence cancelled while synthesising.");
  await tick();
  queue.cancel();
  resolveSynth("blob:cancelled");
  await tick();
  await tick();
  assert.deepEqual(revoked, ["blob:cancelled"]);
});

test("unmuting mid-reply speaks only new sentences, never restarts from sentence one", () => {
  const extractor = new SentenceExtractor();
  // Muted while the first two sentences stream in: consumed, not spoken.
  assert.deepEqual(
    extractSentencesForVoice(extractor, "Your opening scene is ready. The colour pass finished cleanly. ", true),
    [],
  );
  // Unmute: only the sentence completing now is spoken, so voice stays
  // with the text instead of replaying the reply from the start.
  assert.deepEqual(
    extractSentencesForVoice(
      extractor,
      "Your opening scene is ready. The colour pass finished cleanly. Next we check the sound mix together.",
      false,
    ),
    ["Next we check the sound mix together."],
  );
});

test("muted final flush consumes the tail and the Thinking placeholder is never spoken", () => {
  const extractor = new SentenceExtractor();
  assert.deepEqual(extractSentencesForVoice(extractor, "Thinking…", false), []);
  assert.deepEqual(
    extractSentencesForVoice(extractor, "Your cut is ready to review", true),
    [],
  );
  assert.deepEqual(
    flushSentencesForVoice(extractor, "Your cut is ready to review", true),
    [],
  );
  // Nothing left to replay after a later unmute.
  assert.deepEqual(
    flushSentencesForVoice(extractor, "Your cut is ready to review", false),
    [],
  );
  const unmuted = new SentenceExtractor();
  assert.deepEqual(
    flushSentencesForVoice(unmuted, "Your cut is ready to review", false),
    ["Your cut is ready to review"],
  );
});

test("list lines emit as they complete instead of waiting for a full stop", () => {
  const reply = [
    "Here is the plan for today:",
    "- Open the studio and load the cut",
    "- Trim the opening scene to twelve seconds",
    "- Export and send it for review",
    "That is everything for now",
  ].join("\n");
  const extractor = new SentenceExtractor();
  let accumulated = "";
  const emitted: string[] = [];
  for (const line of reply.split("\n")) {
    accumulated += (accumulated ? "\n" : "") + line;
    emitted.push(...extractor.push(accumulated));
  }
  // Every line except the unterminated tail spoke while the reply was
  // still streaming; the tail arrives on flush.
  assert.deepEqual(emitted, [
    "Here is the plan for today:",
    "- Open the studio and load the cut",
    "- Trim the opening scene to twelve seconds",
    "- Export and send it for review",
  ]);
  assert.deepEqual(extractor.flush(reply), ["That is everything for now"]);
  assert.deepEqual(splitSentences(reply), [...emitted, "That is everything for now"]);
});

test("short lines merge forward and paragraphs split without punctuation", () => {
  assert.deepEqual(
    splitSentences("Steps:\n- Open the studio door\n- Press record now"),
    ["Steps:\n- Open the studio door", "- Press record now"],
  );
  assert.deepEqual(
    splitSentences("First paragraph has no full stop\n\nSecond paragraph follows here"),
    ["First paragraph has no full stop", "Second paragraph follows here"],
  );
  // A table separator row never becomes an utterance of its own.
  assert.deepEqual(
    splitSentences("| Scene | Status |\n|---|---|\n| Opening | Ready |"),
    ["| Scene | Status |", "|---|---|\n| Opening | Ready |"],
  );
});

test("fenced code is never split by line", () => {
  assert.deepEqual(
    splitSentences("Use this snippet:\n```js\nconst total = price + tax\nreturn total\n```\nThen save the file."),
    [
      "Use this snippet:",
      "```js\nconst total = price + tax\nreturn total\n```",
      "Then save the file.",
    ],
  );
});
