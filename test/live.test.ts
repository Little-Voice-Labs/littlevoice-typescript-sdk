// Runs against a real server only when LITTLEVOICE_LIVE_BASE_URL is set, e.g.
//   LITTLEVOICE_LIVE_BASE_URL=http://127.0.0.1:8080 npm test
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { LittleVoice } from "../src/index.js";

const baseUrl = process.env.LITTLEVOICE_LIVE_BASE_URL;
const clip = process.env.LITTLEVOICE_LIVE_CLIP ?? "../littlevoice/tests/fixtures/clips/ship_red.wav";

describe.skipIf(!baseUrl)("live server", () => {
  const lv = new LittleVoice({ baseUrl, apiKey: process.env.LITTLEVOICE_LIVE_API_KEY, timeout: 120_000 });

  it("phonemes", async () => {
    const r = await lv.phonemes({ audio: await readFile(clip) });
    expect(r.heard_ipa.length).toBeGreaterThan(0);
    expect(r.symbols.length).toBeGreaterThan(0);
    expect(r.model.revision).toMatch(/^[0-9a-f]{40}$/);
  }, 120_000);

  it("score (match)", async () => {
    const r = await lv.score({ audio: await readFile(clip), text: "ship red" });
    expect(r.mode).toBe("match");
    expect(r.words.map((w) => w.word)).toEqual(["ship", "red"]);
    expect(r.notes.length).toBeGreaterThan(0);
  }, 120_000);

  it("score (gop)", async () => {
    const r = await lv.score({ audio: await readFile(clip), text: "ship red", mode: "gop" });
    expect(r.mode).toBe("gop");
    expect(r.words[0]!.phone_scores!.length).toBeGreaterThan(0);
    expect(typeof r.mean_score).toBe("number");
  }, 120_000);

  // Needs the word service. Locally: docker compose --profile fake up -d (replays recorded
  // responses for the planted clips only).
  const reading = process.env.LITTLEVOICE_LIVE_READ_CLIP ?? "../littlevoice/harness/sets/planted/short_errors.wav";
  const passage =
    "Sam has a big brown dog. The dog likes to run in the park. One day the dog ran after a red ball. Sam ran too, and they both fell in the grass.";

  it.skipIf(!process.env.LITTLEVOICE_LIVE_READ)("read", async () => {
    const r = await lv.read({ audio: await readFile(reading), passage });
    expect(r.passage_words).toBe(passage.split(" ").length);
    expect(r.words).toHaveLength(r.passage_words);
    expect(r.words.some((w) => w.result !== "correct")).toBe(true);
    expect(r.insertions.length).toBeGreaterThan(0);
    expect(typeof r.words_correct_per_minute).toBe("number");
  }, 180_000);

  it.skipIf(!process.env.LITTLEVOICE_LIVE_READ)("transcribe", async () => {
    const r = await lv.transcribe({ audio: await readFile(reading) });
    expect(r.text).toContain("Sam has a big dog");
    expect(r.chunks.length).toBeGreaterThan(0);
  }, 180_000);

  it.skipIf(!process.env.LITTLEVOICE_LIVE_READ)("explain", async () => {
    const r = await lv.explain({
      audio: await readFile(reading),
      prompt: "Tell me about the story.",
      key_terms: ["dog", "park", "elephant"],
      pause_threshold_ms: 500,
    });
    expect(r.transcript.length).toBeGreaterThan(0);
    expect(r.words.length).toBeGreaterThan(0);
    expect(r.timing.pause_threshold_ms).toBe(500);
    expect(r.key_terms.map((k) => k.term)).toEqual(["dog", "park", "elephant"]);
    expect(r.key_terms[0]!.said).toBe(true);
    expect(r.key_terms[2]!.said).toBe(false);
    expect(r.prompt).toBe("Tell me about the story.");
    expect(r.notes.length).toBeGreaterThan(0);
  }, 180_000);

  it("g2p", async () => {
    const r = await lv.g2p("ship red");
    expect(r.words).toHaveLength(2);
    expect(r.expected_ipa).toContain("ʃ");
  });
});
