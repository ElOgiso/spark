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
    assert.deepEqual(b.speakers, ["Maurice"]);
    assert.ok(b.approxWordsPerMinute && b.approxWordsPerMinute > 0);
    const text = formatTranscriptBreakdown(b, "Pasted transcript");
    assert.match(text, /Not measured \(no evidence supplied\): cut pacing, captions, retention/);
    assert.doesNotMatch(text, /pause/i);
    assert.match(spokenBreakdownSummary(b), /hooks immediately/);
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
