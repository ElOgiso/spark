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

  it("parses YouTube-panel transcripts: timestamp alone, text below", () => {
    const yt = [
      "0:00",
      "Welcome back to the channel, today we break",
      "down the hook that carried this video.",
      "0:08",
      "Maurice: The first three seconds decide everything.",
      "1:02:15",
      "And that is the payoff line.",
    ].join("\n");
    assert.equal(looksLikeTranscript(yt), true);
    const parsed = parseTranscript(yt);
    assert.equal(parsed.timed, true);
    assert.equal(parsed.segments.length, 3);
    assert.equal(parsed.segments[0].startSec, 0);
    assert.match(parsed.segments[0].text, /break down the hook/);
    assert.equal(parsed.segments[1].startSec, 8);
    assert.equal(parsed.segments[1].speaker, "Maurice");
    assert.equal(parsed.segments[2].startSec, 3735);
    const hits = searchSegments(parsed.segments, "payoff");
    assert.equal(hits[0].segment.startSec, 3735);
  });

  it("a bare list of timestamps is not a transcript", () => {
    assert.equal(looksLikeTranscript("0:00\n0:08\n0:15\n0:22"), false);
    assert.equal(parseTranscript("0:00\n0:08").segments.length, 0);
  });

  it("rejects impossible timestamps, keeps long-video minutes", () => {
    const parsed = parseTranscript("[0:99] Not a real moment\n[75:20] Deep into the video");
    // Untimed segments sort last; the impossible time is never invented.
    assert.equal(parsed.segments[0].startSec, 4520);
    assert.equal(parsed.segments[1].startSec, null);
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
