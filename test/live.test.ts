// Runs against a real server only when LITTLEVOICE_LIVE_BASE_URL is set, using the bundled samples:
//   LITTLEVOICE_LIVE_BASE_URL=http://127.0.0.1:8080 npm test
//   LITTLEVOICE_LIVE_BASE_URL=https://api.littlevoicelabs.com LITTLEVOICE_LIVE_API_KEY=lv_... LITTLEVOICE_LIVE_READ=1 npm test
// read, transcribe and explain need the word service (LITTLEVOICE_LIVE_READ=1).
import { describe, expect, it } from "vitest";
import { LittleVoice, ReadWordResults, samples } from "../src/index.js";

const baseUrl = process.env.LITTLEVOICE_LIVE_BASE_URL;
const withWords = !!process.env.LITTLEVOICE_LIVE_READ;
// The first call after a quiet spell can wait for a GPU to start.
const SLOW = 240_000;

describe.skipIf(!baseUrl)("live server", () => {
  const lv = new LittleVoice({ baseUrl, apiKey: process.env.LITTLEVOICE_LIVE_API_KEY, timeout: SLOW });

  it("phonemes", async () => {
    const r = await lv.phonemes(samples.word.audio);
    expect(r.heard_ipa.length).toBeGreaterThan(0);
    expect(r.symbols.length).toBeGreaterThan(0);
  }, SLOW);

  it("score (match)", async () => {
    const r = await lv.score(samples.word);
    expect(r.mode).toBe("match");
    expect(r.words.map((w) => w.word)).toEqual(["ship", "red"]);
    expect(r.notes.length).toBeGreaterThan(0);
  }, SLOW);

  it("score (scores: true): both words correct", async () => {
    const r = await lv.score(samples.word.audio, samples.word.text, { scores: true });
    expect(r.mode).toBe("gop");
    expect(r.words.map((w) => w.correct)).toEqual([true, true]);
    expect(r.words[0]!.phone_scores!.length).toBeGreaterThan(0);
    expect(typeof r.mean_score).toBe("number");
  }, SLOW);

  it.skipIf(!withWords)("read: finds mat read as hat", async () => {
    const r = await lv.read(samples.reading);
    expect(r.passage).toBe(samples.reading.passage);
    expect(r.passage_words).toBe(samples.reading.passage.split(" ").length);
    expect(r.words).toHaveLength(r.passage_words);
    const mat = r.words.find((w) => w.word.replace(/\W/g, "") === "mat");
    expect(mat?.result).toBe(ReadWordResults.SUBSTITUTION);
    expect(mat?.said?.toLowerCase()).toContain("hat");
    expect(typeof r.words_correct_per_minute).toBe("number");
  }, SLOW);

  it.skipIf(!withWords)("transcribe", async () => {
    const r = await lv.transcribe(samples.reading.audio);
    expect(r.text.toLowerCase()).toContain("sunny day");
    expect(r.chunks.length).toBeGreaterThan(0);
  }, SLOW);

  it.skipIf(!withWords)("explain: finds every key term", async () => {
    const r = await lv.explain({ ...samples.explanation, pause_threshold_ms: 500 });
    expect(r.timing.pause_threshold_ms).toBe(500);
    expect(r.transcript.length).toBeGreaterThan(0);
    expect(r.key_terms.map((k) => k.term)).toEqual(["tens", "regroup", "because"]);
    expect(r.key_terms.every((k) => k.said)).toBe(true);
    expect(r.prompt).toBe(samples.explanation.prompt);
    expect(r.notes).toEqual([]);
  }, SLOW);

  it("pricing (no key)", async () => {
    const r = await new LittleVoice({ baseUrl, apiKey: "" }).pricing();
    expect(r.currency).toBeTruthy();
    expect(r.packs.length).toBeGreaterThan(0);
    expect(typeof r.packs[0]!.rate_usd_per_minute).toBe("string");
  });

  it.skipIf(!process.env.LITTLEVOICE_LIVE_API_KEY)("offers and purchases", async () => {
    expect(Array.isArray((await lv.offers()).offers)).toBe(true);
    expect(Array.isArray((await lv.purchases()).purchases)).toBe(true);
  });

  it.skipIf(!process.env.LITTLEVOICE_LIVE_API_KEY)("usage", async () => {
    const u = await lv.usage();
    expect(typeof u.minutes_remaining).toBe("number");
    expect(u.this_call_seconds).toBe(0);
  });

  it("g2p", async () => {
    const r = await lv.g2p("ship red");
    expect(r.words).toHaveLength(2);
    expect(r.expected_ipa).toContain("ʃ");
  });
});
