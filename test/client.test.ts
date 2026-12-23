import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  APIConnectionError,
  APIError,
  APITimeoutError,
  AuthenticationError,
  ExplainFlags,
  InsufficientMinutesError,
  LittleVoice,
  PermissionDeniedError,
  RateLimitError,
  SelfCorrectionTypes,
  VERSION,
  WarmupStatuses,
  type ClientOptions,
  type ExplainResult,
} from "../src/index.js";

interface Seen {
  method: string;
  url: string;
  headers: IncomingMessage["headers"];
  form?: FormData;
}

type Reply = { status: number; body: unknown; headers?: Record<string, string> } | "hang" | "drop";

let server: Server;
let baseUrl: string;
let seen: Seen[] = [];
let replies: Reply[] = [];

beforeAll(async () => {
  server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks);
    const entry: Seen = { method: req.method!, url: req.url!, headers: req.headers };
    if (raw.length) {
      entry.form = await new Request("http://x", {
        method: "POST",
        headers: { "content-type": req.headers["content-type"]! },
        body: raw,
      }).formData();
    }
    seen.push(entry);
    const reply = replies.shift() ?? { status: 200, body: {} };
    if (reply === "hang") return; // never answer
    if (reply === "drop") return void req.socket.destroy();
    res.writeHead(reply.status, { "content-type": "application/json", ...reply.headers });
    res.end(typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

beforeEach(() => {
  seen = [];
  replies = [];
});

/** A client that records retry waits instead of sleeping. */
class TestClient extends LittleVoice {
  waits: number[] = [];
  protected override sleep(ms: number): Promise<void> {
    this.waits.push(ms);
    return Promise.resolve();
  }
}

function client(options: ClientOptions = {}) {
  return new TestClient({ apiKey: "lv_test_abc", baseUrl, ...options });
}

const audio = new Uint8Array([82, 73, 70, 70, 1, 2, 3]);
const usage = {
  tier: "payg",
  price_plan: "payg",
  rate_usd_per_minute: 0.045,
  this_call_seconds: 2,
  this_call_cost_usd: 0.0015,
  requests_per_minute_limit: 100,
  requests_remaining_this_minute: 88,
  minutes_used: 310.25,
  minutes_used_period: "calendar_month",
  minutes_remaining: 1689.75,
};
const err = (code: string, message = "nope", extra: object = {}) => ({
  error: { code, message, ...extra },
  littlevoice_version: "0.1.0",
  usage,
});

describe("requests", () => {
  it("sends the key, user agent and multipart fields, omitting unset options", async () => {
    replies.push({ status: 200, body: { mode: "match", words: [], usage } });
    const result = await client().score({ audio, text: "ship red" });
    expect(result.mode).toBe("match");
    expect(result.usage?.minutes_remaining).toBe(1689.75);
    const [req] = seen;
    expect(req!.method).toBe("POST");
    expect(req!.url).toBe("/v1/score");
    expect(req!.headers.authorization).toBe("Bearer lv_test_abc");
    expect(req!.headers["user-agent"]).toBe(`littlevoice-typescript/${VERSION}`);
    expect(req!.headers.accept).toBe("application/json");
    const form = req!.form!;
    expect([...form.keys()].sort()).toEqual(["audio", "text"]);
    expect(form.get("text")).toBe("ship red");
    const file = form.get("audio") as File;
    expect(file.name).toBe("audio");
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(audio);
  });

  it("sends every score option as a plain string", async () => {
    await client().score({ audio, expected_ipa: "ʃɪp", tolerance: 1, mode: "gop", gop_threshold: 62.5, filename: "/tmp/x/ship.wav" });
    const form = seen[0]!.form!;
    expect(form.get("expected_ipa")).toBe("ʃɪp");
    expect(form.get("tolerance")).toBe("1");
    expect(form.get("mode")).toBe("gop");
    expect(form.get("gop_threshold")).toBe("62.5");
    expect((form.get("audio") as File).name).toBe("ship.wav");
  });

  it("accepts a Node Buffer slice without leaking the rest of its pool", async () => {
    const pool = Buffer.from("xxxxRIFFyyyy");
    await client().phonemes({ audio: pool.subarray(4, 8) });
    const file = seen[0]!.form!.get("audio") as File;
    expect(Buffer.from(await file.arrayBuffer()).toString()).toBe("RIFF");
  });

  it("uses a Blob/File's own name", async () => {
    await client().transcribe({ audio: new File([audio], "clip.webm") });
    expect(seen[0]!.url).toBe("/v1/transcribe");
    expect((seen[0]!.form!.get("audio") as File).name).toBe("clip.webm");
  });

  it("sends read fields", async () => {
    await client().read({ audio, passage: "The horse ran.", misread_threshold: 40 });
    expect(seen[0]!.url).toBe("/v1/read");
    expect(seen[0]!.form!.get("passage")).toBe("The horse ran.");
    expect(seen[0]!.form!.get("misread_threshold")).toBe("40");
  });

  it("encodes g2p text in the query string", async () => {
    replies.push({ status: 200, body: { text: "ship & red", words: [] } });
    await client().g2p("ship & red");
    expect(seen[0]!.method).toBe("GET");
    expect(seen[0]!.url).toBe("/v1/g2p?text=ship%20%26%20red");
  });

  it("sends no Authorization header without a key", async () => {
    const prev = process.env.LITTLEVOICE_API_KEY;
    delete process.env.LITTLEVOICE_API_KEY;
    try {
      await new LittleVoice({ baseUrl }).phonemes({ audio });
      expect(seen[0]!.headers.authorization).toBeUndefined();
    } finally {
      if (prev !== undefined) process.env.LITTLEVOICE_API_KEY = prev;
    }
  });

  it("reads key and base URL from the environment and trims a trailing slash", () => {
    process.env.LITTLEVOICE_BASE_URL = "https://example.test/";
    try {
      expect(new LittleVoice().baseUrl).toBe("https://example.test");
    } finally {
      delete process.env.LITTLEVOICE_BASE_URL;
    }
    expect(new LittleVoice({ baseUrl: undefined }).baseUrl).toBe("https://api.littlevoicelabs.com");
  });

  it("exposes the key it sends, trimmed; a blank key means none", async () => {
    expect(new LittleVoice({ apiKey: "  lv_test_x \n", baseUrl }).apiKey).toBe("lv_test_x");
    process.env.LITTLEVOICE_API_KEY = " lv_env\n";
    try {
      expect(new LittleVoice({ baseUrl }).apiKey).toBe("lv_env");
      // an explicit blank key wins over the environment and means no key
      const blank = new LittleVoice({ apiKey: "   ", baseUrl });
      expect(blank.apiKey).toBeUndefined();
      await blank.phonemes({ audio });
      expect(seen[0]!.headers.authorization).toBeUndefined();
    } finally {
      delete process.env.LITTLEVOICE_API_KEY;
    }
    expect(new LittleVoice({ baseUrl }).apiKey).toBeUndefined();
    await new LittleVoice({ apiKey: " lv_test_y ", baseUrl }).phonemes({ audio });
    expect(seen[1]!.headers.authorization).toBe("Bearer lv_test_y");
  });

  it("names uploads by their last path part, falling back to the Blob's name", async () => {
    await client().phonemes({ audio, filename: "/home/me/students/jane/clip.wav" });
    await client().phonemes({ audio, filename: "C:\\rec\\take1.webm" });
    await client().phonemes({ audio: new File([audio], "own.webm"), filename: "  " });
    await client().phonemes({ audio, filename: "/tmp/dir/" });
    const names = seen.map((r) => (r.form!.get("audio") as File).name);
    expect(names).toEqual(["clip.wav", "take1.webm", "own.webm", "audio"]);
  });

  it("validates arguments before sending anything", async () => {
    const lv = client();
    await expect(lv.score({ audio })).rejects.toThrow(TypeError);
    await expect(lv.score({ audio, text: "a", gop_threshold: 0 })).rejects.toThrow(/gop_threshold/);
    await expect(lv.score({ audio, text: "a", tolerance: -1 })).rejects.toThrow(/tolerance/);
    await expect(lv.read({ audio, passage: "  " })).rejects.toThrow(/passage/);
    await expect(lv.read({ audio, passage: "a", misread_threshold: 101 })).rejects.toThrow(/misread_threshold/);
    expect(() => lv.g2p("")).toThrow(TypeError);
    expect(seen).toHaveLength(0);
  });

  it("ignores fields it doesn't know", async () => {
    replies.push({ status: 200, body: { heard_ipa: "ʃɪp", brand_new_field: { x: 1 } } });
    const r = await client().phonemes({ audio });
    expect(r.heard_ipa).toBe("ʃɪp");
  });
});

describe("explain", () => {
  // A realistic body, as the server sends it: optional word marks absent unless set, nulls where
  // the server has no value, and a field this SDK doesn't know yet.
  const explainBody = {
    littlevoice_version: "0.4.0",
    transcript: "um I put the the tens together I mean the ones",
    words: [
      { word: "um", start: 0.31, end: 0.52, confidence: 0.91, filler: true },
      { word: "I", start: 0.6, end: 0.68, confidence: 0.98 },
      { word: "put", start: 0.7, end: 0.9, confidence: 0.97, filler_before: true },
      { word: "the", start: 0.92, end: 1.0, confidence: 0.95 },
      { word: "the", start: 1.02, end: 1.1, confidence: 0.94 },
      { word: "tens", start: 1.12, end: 1.5, confidence: 0.42 },
      { word: "together", start: 2.6, end: 3.1, confidence: 0.96 },
      { word: "I", start: 3.2, end: 3.25, confidence: 0.9 },
      { word: "mean", start: 3.26, end: 3.4, confidence: 0.93 },
      { word: "the", start: null, end: null, confidence: null, timing_estimated: true },
      { word: "ones", start: 3.6, end: 3.9, confidence: 0.88 },
    ],
    timing: {
      duration_s: 4.2,
      speech_s: 2.3,
      words_per_minute: 260.87,
      pause_threshold_ms: 900,
      pauses: [
        { start: 1.5, end: 2.6, duration_s: 1.1, after_word: 5, before_word: 6 },
        { start: 3.9, end: 4.2, duration_s: 0.3, after_word: 10, before_word: null },
      ],
      longest_pause_s: 1.1,
    },
    fillers: { count: 2, words: ["um"], inferred: [{ before_word: 2, at: 0.7 }], approximate: true },
    self_corrections: [
      { start: 0.92, end: 1.1, type: "repeat", said: "the the", words: [3, 4] },
      { start: 0.92, end: null, type: "restart", said: "the the tens together I mean the", words: [3, 9] },
    ],
    key_terms: [
      { term: "tens", said: true, count: 1, times: [1.12] },
      { term: "regroup", said: false, count: 0, times: [] },
      { term: "the", said: true, count: 1, times: [null] },
    ],
    low_confidence_words: [{ index: 5, word: "tens", start: 1.12, confidence: 0.42 }],
    flags: ["noisy_audio", "confidence_unavailable"],
    notes: ["Features, not scores: they describe how the child explained, not whether they understood."],
    chunks: [{ index: 0, start: 0, end: 4.2, forced_cut: false, text: "um I put the the tens together I mean the ones" }],
    audio_quality: { snr_db: null, speech_seconds: 3.4, noisy: true },
    duration_s: 4.2,
    phonetic_s: 0.21,
    phonetic_on: "gpu",
    word_service_s: 1.84,
    gpu_seconds: null,
    processing_s: 2.3,
    prompt: "How did you solve 23 + 18?",
    usage,
    brand_new_field: { x: 1 },
  };

  it("sends every field, key_terms as one JSON list field", async () => {
    replies.push({ status: 200, body: explainBody });
    await client().explain({
      audio,
      filename: "explanation.webm",
      prompt: "How did you solve 23 + 18?",
      key_terms: ["tens", "regroup", "carry the one"],
      pause_threshold_ms: 900,
      count_like_as_filler: true,
    });
    const [req] = seen;
    expect(req!.method).toBe("POST");
    expect(req!.url).toBe("/v1/explain");
    expect(req!.headers.authorization).toBe("Bearer lv_test_abc");
    const form = req!.form!;
    expect([...form.keys()]).toEqual([
      "audio", "prompt", "key_terms", "pause_threshold_ms", "count_like_as_filler",
    ]);
    expect(form.get("prompt")).toBe("How did you solve 23 + 18?");
    expect(form.getAll("key_terms")).toEqual(['["tens","regroup","carry the one"]']);
    expect(form.get("pause_threshold_ms")).toBe("900");
    expect(form.get("count_like_as_filler")).toBe("true");
    const file = form.get("audio") as File;
    expect(file.name).toBe("explanation.webm");
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(audio);
  });

  it("sends only the audio when no options are set", async () => {
    await client().explain({ audio });
    expect(seen[0]!.url).toBe("/v1/explain");
    expect([...seen[0]!.form!.keys()]).toEqual(["audio"]);
  });

  it("keeps a comma inside a key term", async () => {
    await client().explain({ audio, key_terms: ["tens, ones"] });
    expect(seen[0]!.form!.getAll("key_terms")).toEqual(['["tens, ones"]']);
  });

  it("sends count_like_as_filler: false, and no key_terms field for an empty list", async () => {
    await client().explain({ audio, key_terms: [], count_like_as_filler: false });
    const form = seen[0]!.form!;
    expect([...form.keys()]).toEqual(["audio", "count_like_as_filler"]);
    expect(form.get("count_like_as_filler")).toBe("false");
  });

  it("parses a full response, keeping nulls, absent marks and unknown fields", async () => {
    replies.push({ status: 200, body: explainBody });
    const r: ExplainResult = await client().explain({ audio, prompt: "How did you solve 23 + 18?", key_terms: ["tens", "regroup", "the"] });
    expect(r).toEqual(explainBody); // exactly what the server sent
    expect(r.transcript).toContain("the the tens");
    expect(r.words[0]!.filler).toBe(true);
    expect(r.words[1]!.filler).toBeUndefined();
    expect(r.words[2]!.filler_before).toBe(true);
    expect(r.words[9]).toEqual({ word: "the", start: null, end: null, confidence: null, timing_estimated: true });
    expect(r.timing.words_per_minute).toBe(260.87);
    expect(r.timing.pauses[1]!.before_word).toBeNull();
    expect(r.timing.longest_pause_s).toBe(1.1);
    expect(r.fillers.inferred[0]).toEqual({ before_word: 2, at: 0.7 });
    expect(r.self_corrections.map((c) => c.type)).toEqual([SelfCorrectionTypes.REPEAT, SelfCorrectionTypes.RESTART]);
    expect(r.self_corrections[0]!.words).toEqual([3, 4]);
    expect(r.key_terms.find((k) => k.term === "regroup")).toEqual({ term: "regroup", said: false, count: 0, times: [] });
    expect(r.key_terms[2]!.times).toEqual([null]);
    expect(r.low_confidence_words[0]!.index).toBe(5);
    expect(r.flags).toContain(ExplainFlags.NOISY_AUDIO);
    expect(r.flags).toContain(ExplainFlags.CONFIDENCE_UNAVAILABLE);
    expect(r.audio_quality.snr_db).toBeNull();
    expect(r.gpu_seconds).toBeNull();
    expect(r.phonetic_on).toBe("gpu");
    expect(r.prompt).toBe("How did you solve 23 + 18?");
    expect(r.usage?.this_call_seconds).toBe(2);
  });

  it("parses a response with no words, no prompt and no usage", async () => {
    replies.push({
      status: 200,
      body: {
        ...explainBody,
        transcript: "",
        words: [],
        timing: { duration_s: 1, speech_s: null, words_per_minute: null, pause_threshold_ms: 700, pauses: [], longest_pause_s: 0 },
        fillers: { count: 0, words: [], inferred: [], approximate: true },
        self_corrections: [],
        key_terms: [],
        low_confidence_words: [],
        flags: [ExplainFlags.NO_WORDS_RECOGNISED],
        prompt: null,
        usage: undefined,
      },
    });
    const r = await client().explain({ audio });
    expect(r.words).toEqual([]);
    expect(r.timing.speech_s).toBeNull();
    expect(r.timing.words_per_minute).toBeNull();
    expect(r.flags).toEqual(["no_words_recognised"]);
    expect(r.prompt).toBeNull();
    expect(r.usage).toBeUndefined();
  });

  it("validates arguments before sending anything", async () => {
    const lv = client();
    await expect(lv.explain({ audio, pause_threshold_ms: 199 })).rejects.toThrow(/pause_threshold_ms/);
    await expect(lv.explain({ audio, pause_threshold_ms: 5001 })).rejects.toThrow(/pause_threshold_ms/);
    await expect(lv.explain({ audio, pause_threshold_ms: 700.5 })).rejects.toThrow(/pause_threshold_ms/);
    await expect(lv.explain({ audio, key_terms: "tens" as unknown as string[] })).rejects.toThrow(/key_terms/);
    await expect(lv.explain({ audio, key_terms: ["tens", 3 as unknown as string] })).rejects.toThrow(/key_terms/);
    expect(seen).toHaveLength(0);
  });

  it("maps errors like the other endpoints", async () => {
    replies.push({ status: 422, body: err("bad_request", "key_terms has more than 50 terms.") });
    const e = (await client().explain({ audio, key_terms: ["tens"] }).catch((x) => x)) as APIError;
    expect(e).toBeInstanceOf(APIError);
    expect(e.status).toBe(422);
    expect(e.code).toBe("bad_request");
    expect(e.message).toBe("key_terms has more than 50 terms.");
    expect(e.usage?.tier).toBe("payg");
    expect(seen).toHaveLength(1);
  });

  it("does not retry 429 daily_passage_limit", async () => {
    replies.push({ status: 429, body: err("daily_passage_limit") });
    const lv = client();
    await expect(lv.explain({ audio })).rejects.toBeInstanceOf(RateLimitError);
    expect(seen).toHaveLength(1);
    expect(lv.waits).toEqual([]);
  });
});

describe("health", () => {
  it("returns the body on 503 while the model loads", async () => {
    replies.push({ status: 503, body: { status: "loading", word_service: "down", littlevoice_version: "0.1.0" } });
    const h = await client().health();
    expect(h.status).toBe("loading");
    expect(seen).toHaveLength(1);
  });
});

describe("warmup", () => {
  it("POSTs /v1/warmup?source=sdk with no body and parses status", async () => {
    replies.push({ status: 202, body: { status: "warming" } });
    const w = await client().warmup();
    expect(w.status).toBe(WarmupStatuses.WARMING);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.method).toBe("POST");
    const url = new URL(seen[0]!.url, baseUrl);
    expect(url.pathname).toBe("/v1/warmup");
    expect(url.searchParams.get("source")).toBe("sdk");
    expect(seen[0]!.form).toBeUndefined();
  });

  it("raises RateLimitError on 429 at once, without retrying", async () => {
    replies.push({ status: 429, body: { error: { code: "rate_limited", message: "slow down" } }, headers: { "retry-after": "3600" } });
    const lv = client({ maxRetries: 2 });
    const e = await lv.warmup().catch((x) => x);
    expect(e).toBeInstanceOf(RateLimitError);
    expect(e.code).toBe("rate_limited");
    expect(e.retryAfter).toBe(3600);
    expect(seen).toHaveLength(1);
  });

  it("still retries a 503", async () => {
    replies.push({ status: 503, body: { error: { code: "unavailable", message: "busy" } } });
    replies.push({ status: 202, body: { status: "warm" } });
    const w = await client({ maxRetries: 2 }).warmup();
    expect(w.status).toBe(WarmupStatuses.WARM);
    expect(seen).toHaveLength(2);
  });
});

describe("errors", () => {
  const cases: [number, string, Function][] = [
    [401, "invalid_api_key", AuthenticationError],
    [402, "insufficient_minutes", InsufficientMinutesError],
    [403, "account_suspended", PermissionDeniedError],
    [429, "daily_passage_limit", RateLimitError],
    [413, "audio_too_long", APIError],
    [422, "no_speech", APIError],
  ];
  for (const [status, code, cls] of cases) {
    it(`maps ${status} ${code} to ${cls.name}`, async () => {
      replies.push({ status, body: err(code, "msg", { docs_url: `https://docs/${code}` }) });
      const e = (await client().phonemes({ audio }).catch((x) => x)) as APIError;
      expect(e).toBeInstanceOf(cls);
      expect(e).toBeInstanceOf(APIError);
      expect(e.name).toBe(cls.name);
      expect(e.status).toBe(status);
      expect(e.code).toBe(code);
      expect(e.message).toBe("msg");
      expect(e.docsUrl).toBe(`https://docs/${code}`);
      expect(e.usage?.tier).toBe("payg");
      expect(seen).toHaveLength(1); // never retried
    });
  }

  it("exposes buy_url on 402", async () => {
    replies.push({ status: 402, body: err("insufficient_minutes", "buy more", { buy_url: "https://buy" }) });
    const e = (await client().phonemes({ audio }).catch((x) => x)) as InsufficientMinutesError;
    expect(e.buyUrl).toBe("https://buy");
  });

  it("handles a body that isn't JSON", async () => {
    replies.push({ status: 500, body: "<html>Internal Server Error</html>" });
    const e = (await client().phonemes({ audio }).catch((x) => x)) as APIError;
    expect(e.code).toBe("http_error");
    expect(e.message).toBe("HTTP 500: <html>Internal Server Error</html>");
    expect(e.body).toBe("<html>Internal Server Error</html>");
    expect(seen).toHaveLength(1);
  });

  it("reports a Custom (prepaid) balance as a number, with next_expiry", async () => {
    const custom = { ...usage, tier: "custom", price_plan: "custom-acme", rate_usd_per_minute: 0.04333, minutes_remaining: 412.5, next_expiry: "2027-06-01" };
    replies.push({ status: 422, body: { ...err("no_speech"), usage: custom } });
    const e = (await client().phonemes({ audio }).catch((x) => x)) as APIError;
    expect(e.usage?.minutes_remaining).toBe(412.5);
    expect(e.usage?.next_expiry).toBe("2027-06-01");
    expect(e.usage?.rate_usd_per_minute).toBe(0.04333);
    expect(e.usage?.minutes_used_period).toBe("calendar_month");
    expect(e.usage).not.toHaveProperty("cycle_cost_usd");
  });
});

describe("retries", () => {
  it("waits Retry-After on 429 rate_limited, then succeeds", async () => {
    replies.push({ status: 429, body: err("rate_limited"), headers: { "retry-after": "7" } });
    replies.push({ status: 200, body: { heard_ipa: "ʃɪp" } });
    const lv = client();
    const r = await lv.phonemes({ audio });
    expect(r.heard_ipa).toBe("ʃɪp");
    expect(seen).toHaveLength(2);
    expect(lv.waits).toEqual([7000]);
    // the audio is sent in full on the retry too
    expect(new Uint8Array(await (seen[1]!.form!.get("audio") as File).arrayBuffer())).toEqual(audio);
  });

  it("caps Retry-After at 60 s", async () => {
    replies.push({ status: 429, body: err("too_many_concurrent"), headers: { "retry-after": "3600" } });
    const lv = client();
    await lv.phonemes({ audio });
    expect(lv.waits).toEqual([60_000]);
  });

  it("backs off on 503 and gives up after maxRetries", async () => {
    for (let i = 0; i < 3; i++) replies.push({ status: 503, body: err("word_service_unavailable") });
    const lv = client();
    const e = await lv.read({ audio, passage: "a" }).catch((x) => x);
    expect(e).toBeInstanceOf(APIError);
    expect((e as APIError).code).toBe("word_service_unavailable");
    expect(seen).toHaveLength(3);
    expect(lv.waits).toHaveLength(2);
    expect(lv.waits[0]).toBeGreaterThanOrEqual(375);
    expect(lv.waits[0]).toBeLessThanOrEqual(625);
    expect(lv.waits[1]).toBeGreaterThanOrEqual(750);
    expect(lv.waits[1]).toBeLessThanOrEqual(1250);
  });

  it("does not retry 402 or 429 daily_passage_limit", async () => {
    replies.push({ status: 429, body: err("daily_passage_limit"), headers: { "retry-after": "1" } });
    const lv = client();
    await expect(lv.read({ audio, passage: "a" })).rejects.toBeInstanceOf(RateLimitError);
    expect(seen).toHaveLength(1);
    expect(lv.waits).toEqual([]);
  });

  it("respects maxRetries: 0", async () => {
    replies.push({ status: 503, body: err("word_service_unavailable") });
    await expect(client({ maxRetries: 0 }).phonemes({ audio })).rejects.toBeInstanceOf(APIError);
    expect(seen).toHaveLength(1);
  });

  it("retries a dropped connection, then raises APIConnectionError", async () => {
    replies.push("drop", "drop", "drop");
    const e = await client().phonemes({ audio }).catch((x) => x);
    expect(e).toBeInstanceOf(APIConnectionError);
    expect(e).not.toBeInstanceOf(APITimeoutError);
    expect(seen).toHaveLength(3);
  });

  it("times out an attempt", async () => {
    replies.push("hang");
    const e = await client({ timeout: 100, maxRetries: 0 }).phonemes({ audio }).catch((x) => x);
    expect(e).toBeInstanceOf(APITimeoutError);
  });

  it("does not retry when the caller aborts", async () => {
    replies.push("hang");
    const controller = new AbortController();
    const p = client().phonemes({ audio }, { signal: controller.signal });
    setTimeout(() => controller.abort(), 50);
    const e = await p.catch((x) => x);
    expect((e as Error).name).toBe("AbortError");
    expect(seen).toHaveLength(1);
  });
});

describe("fetch binding", () => {
  it("calls fetch without the client as `this` (browsers throw Illegal invocation otherwise)", async () => {
    let self: unknown = "unset";
    const strictFetch = function (this: unknown, _input: string, _init: RequestInit) {
      self = this;
      if (this !== undefined && this !== globalThis) throw new TypeError("Illegal invocation");
      return Promise.resolve(new Response(JSON.stringify({ status: "ok" }), { status: 200 }));
    };
    const lv = new LittleVoice({ baseUrl: "http://x", fetch: strictFetch, maxRetries: 0 });
    await expect(lv.health()).resolves.toEqual({ status: "ok" });
    expect(self === undefined || self === globalThis).toBe(true);
  });
});
