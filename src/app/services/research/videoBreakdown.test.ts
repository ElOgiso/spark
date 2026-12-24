import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  analyseTranscriptChunks,
  formatTranscriptBreakdown,
  spokenBreakdownSummary,
} from "./videoBreakdown";

const CHUNKS = [
  { text: "Maurice: The hook decides everything in the first seconds.", startSec: 0 },
  { text: "Maurice: Most creators bury the payoff far too late.", startSec: 8 },
  { text: "Maurice: Put the promise up front, then prove it.", startSec: 30 },
];

describe("videoBreakdown", () => {
  it("measures hook, cadence and pace from stored chunk starts only", () => {
    const b = analyseTranscriptChunks(CHUNKS);
    assert.ok(b);
    assert.equal(b.timed, true);
    assert.equal(b.silentOpen, false);
    assert.match(b.hookFirst5s, /hook decides/);
    assert.equal(b.lastLineAtSec, 30);
    assert.equal(b.medianLineIntervalSec, 15);
    assert.deepEqual(b.longestLineGap, { atSec: 8, gapSec: 22 });
    // No stored ends: never claim a pause or speaking rate.
    assert.equal(b.longestPause, null);
    assert.equal(b.measurablePauses, 0);
    assert.equal(b.speechSec, null);
    assert.equal(b.speakingWordsPerMinute, null);
    assert.equal(b.lastLineEndSec, null);
    assert.deepEqual(b.speakers, ["Maurice"]);
    assert.ok(b.approxWordsPerMinute && b.approxWordsPerMinute > 0);
    const text = formatTranscriptBreakdown(b, "Pasted transcript");
    assert.match(text, /Not measured \(no evidence supplied\): cut pacing, captions, retention/);
    assert.doesNotMatch(text, /pause/i);
    assert.match(spokenBreakdownSummary(b), /hooks immediately/);
  });

  it("measures true pauses and speaking rate from real cue ends", () => {
    const b = analyseTranscriptChunks([
      { text: "one two three four five six seven eight", startSec: 0, endSec: 4 },
      { text: "nine ten eleven twelve thirteen fourteen fifteen sixteen", startSec: 9, endSec: 15 },
      { text: "seventeen eighteen nineteen twenty", startSec: 16, endSec: 20 },
    ]);
    assert.ok(b);
    assert.deepEqual(b.longestPause, { atSec: 4, pauseSec: 5 });
    assert.equal(b.measurablePauses, 2);
    assert.equal(b.speechSec, 14);
    // 20 words over 14s of speaking time, pauses excluded.
    assert.equal(b.speakingWordsPerMinute, 86);
    assert.equal(b.lastLineEndSec, 20);
    const text = formatTranscriptBreakdown(b, "T");
    assert.match(text, /Longest pause · 5s of silence from 0:04/);
    assert.match(text, /86 words per minute while speaking/);
    assert.match(text, /ending 0:20/);
  });

  it("an end-less line makes later pauses unmeasurable, never guessed", () => {
    const b = analyseTranscriptChunks([
      { text: "first line here", startSec: 0, endSec: 3 },
      { text: "second line, end unknown", startSec: 4, endSec: null },
      { text: "third line much later", startSec: 30, endSec: 33 },
    ]);
    assert.ok(b);
    assert.equal(b.longestPause, null);
    assert.equal(b.measurablePauses, 1);
    assert.doesNotMatch(formatTranscriptBreakdown(b, "T"), /Longest pause/);
  });

  it("flags a silent open instead of inventing a hook", () => {
    const b = analyseTranscriptChunks([{ text: "Late start line here.", startSec: 6 }]);
    assert.ok(b);
    assert.equal(b.silentOpen, true);
    assert.equal(b.hookFirst5s, "");
    assert.match(formatTranscriptBreakdown(b, "T"), /silent open/);
  });

  it("untimed chunks get no timing claims", () => {
    const b = analyseTranscriptChunks([{ text: "Just some words without times.", startSec: null }]);
    assert.ok(b);
    assert.equal(b.timed, false);
    assert.equal(b.approxWordsPerMinute, null);
    assert.match(formatTranscriptBreakdown(b, "T"), /no timestamps stored/);
  });

  it("empty evidence is null, never a fabricated breakdown", () => {
    assert.equal(analyseTranscriptChunks([]), null);
    assert.equal(analyseTranscriptChunks([{ text: "  ", startSec: 0 }]), null);
  });
});
