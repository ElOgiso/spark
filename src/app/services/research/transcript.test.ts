import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  chunkSegmentsForAnalysis,
  looksLikeTranscript,
  parseTranscript,
  searchSegments,
  transcriptStats,
} from "./transcript";

const SRT = `1
00:00:00,000 --> 00:00:03,500
Adesuwa: You don't have to stay.

2
00:00:04,000 --> 00:00:07,000
Then I choose to stand here.`;

describe("transcript", () => {
  it("parses SRT with speakers and times", () => {
    const parsed = parseTranscript(SRT);
    assert.equal(parsed.format, "srt");
    assert.equal(parsed.segments.length, 2);
    assert.equal(parsed.segments[0].speaker, "Adesuwa");
    assert.equal(parsed.segments[1].startSec, 4);
    assert.equal(parsed.timed, true);
  });

  it("parses WebVTT voice tags", () => {
    const parsed = parseTranscript(
      "WEBVTT\n\n00:01.000 --> 00:03.000\n<v Maurice>Welcome back.</v>",
    );
    assert.equal(parsed.format, "vtt");
    assert.equal(parsed.segments[0].speaker, "Maurice");
    assert.equal(parsed.segments[0].text, "Welcome back.");
  });

  it("plain timestamped lines keep an unknown end, cue ends are real", () => {
    const plain = parseTranscript("[0:00] Hook line here\n[0:08] Second point lands");
    assert.equal(plain.segments[0].startSec, 0);
    assert.equal(plain.segments[0].endSec, null);
    const srt = parseTranscript(SRT);
    assert.equal(srt.segments[0].endSec, 3.5);
    assert.equal(srt.segments[1].endSec, 7);
  });

  it("keeps untimed plain lines untimed", () => {
    const parsed = parseTranscript("Hello there.\nGeneral Kenobi.");
    assert.equal(parsed.timed, false);
    assert.equal(parsed.segments[0].startSec, null);
  });

  it("only flags real transcripts", () => {
    assert.equal(looksLikeTranscript(SRT), true);
    assert.equal(
      looksLikeTranscript("[0:00] Hook line here\n[0:05] Second point lands\n[0:12] Payoff arrives"),
      true,
    );
    assert.equal(looksLikeTranscript("Make me a video about Lagos at 12:30 tomorrow please"), false);
    assert.equal(looksLikeTranscript("short"), false);
  });

  it("searches and chunks the whole transcript with time spans", () => {
    const parsed = parseTranscript(SRT);
    const hits = searchSegments(parsed.segments, "choose");
    assert.equal(hits.length, 1);
    assert.equal(hits[0].segment.startSec, 4);
    const chunks = chunkSegmentsForAnalysis(parsed.segments, 40);
    assert.ok(chunks.length >= 2);
    assert.match(chunks[0].text, /\[0:00\]/);
    const stats = transcriptStats(parsed);
    assert.equal(stats.durationSec, 7);
    assert.deepEqual(stats.speakers, ["Adesuwa"]);
  });
});
