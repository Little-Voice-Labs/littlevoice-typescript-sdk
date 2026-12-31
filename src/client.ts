import {
  APIConnectionError,
  APITimeoutError,
  LittleVoiceError,
  makeAPIError,
  type APIError,
} from "./errors.js";
import type {
  CheckoutResult,
  ExplainResult,
  G2PResult,
  Health,
  OffersResult,
  PhonemesResult,
  PricingResult,
  PurchasesResult,
  ReadResult,
  ScoreMode,
  ScoreResult,
  TranscribeResult,
  Usage,
  WarmupResult,
} from "./types.js";
import { ErrorCodes } from "./constants.js";
import { VERSION } from "./version.js";

export const DEFAULT_BASE_URL = "https://api.littlevoicelabs.com";
const DEFAULT_TIMEOUT_MS = 300_000;
const DEFAULT_MAX_RETRIES = 2;
const MAX_RETRY_AFTER_S = 60;

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface ClientOptions {
  /**
   * Defaults to `process.env.LITTLEVOICE_API_KEY`. Surrounding whitespace is trimmed; a blank key
   * means no key, even if the variable is set. Omit for a local server that runs without keys.
   * Keep keys on your server.
   */
  apiKey?: string | undefined;
  /** Defaults to `process.env.LITTLEVOICE_BASE_URL`, then `https://api.littlevoicelabs.com`. */
  baseUrl?: string | undefined;
  /** Milliseconds per attempt. Default 300 000 (a 3-minute reading plus a cold start). */
  timeout?: number;
  /** Retries for connection errors, 408, 429 (rate_limited, too_many_concurrent), 502, 503 and 504. Default 2. */
  maxRetries?: number;
  /** A custom `fetch`, e.g. for proxies or tests. Defaults to the global `fetch`. */
  fetch?: FetchLike;
}

export interface RequestOptions {
  signal?: AbortSignal;
  /** Overrides the client's timeout for this call (milliseconds). */
  timeout?: number;
  /** Overrides the client's maxRetries for this call. */
  maxRetries?: number;
}

/**
 * A recording in any common format (WAV, FLAC, MP3, M4A, OGG, WebM): bytes (a Node `Buffer` is a
 * `Uint8Array`), a `Blob`/`File`, a file path (Node only), or an `http(s)://` URL, which the SDK
 * downloads first without sending your key.
 */
export type AudioInput = Uint8Array | ArrayBuffer | Blob | string | URL;

interface AudioParams {
  audio: AudioInput;
  /**
   * Sent as the upload's file name. Defaults to the Blob's name, the path's or URL's last part,
   * or "audio". Don't put student names here.
   */
  filename?: string;
}

export type PhonemesParams = AudioParams;

export interface ScoreParams extends AudioParams {
  /** The words the child was meant to say. Give this or `expected_ipa`. */
  text?: string;
  /** Expected sounds in IPA, for made-up words; overrides the lookup from `text`. */
  expected_ipa?: string;
  /** Add a 0-100 score per word and per sound, and `sounded_like`. Default false. */
  scores?: boolean;
  /** With scores: a word scoring at least this (more than 0, at most 100) is correct. Server default 50. Giving it turns `scores` on. */
  pass_score?: number;
  /** Without scores: sound errors allowed per word before it's marked wrong. Server default 0. */
  allowed_errors?: number;
  /** Old name for `allowed_errors`; still works. */
  tolerance?: number;
  /** Old form of `scores`: `"gop"` is `scores: true`, `"match"` is `scores: false`. Still works. */
  mode?: ScoreMode;
  /** Old name for `pass_score`; still works (but, unlike `pass_score`, doesn't turn scores on). */
  gop_threshold?: number;
}

export interface ReadParams extends AudioParams {
  /** The passage the child read. */
  passage: string;
  /** Score (0-100) below which a word the word model calls correct is flagged possible_misread. */
  misread_threshold?: number;
}

export type TranscribeParams = AudioParams;

export interface ExplainParams extends AudioParams {
  /** The question the child was asked, at most 2000 characters. Returned as `prompt`; never used for transcription. */
  prompt?: string;
  /** Up to 50 words or short phrases (each at most 6 words) to look for. Sent as one form field holding a JSON list, so a term may contain a comma. */
  key_terms?: readonly string[];
  /** Shortest silence counted as a pause, in milliseconds: a whole number from 200 to 5000. Server default 700. */
  pause_threshold_ms?: number;
  /** Count "like" as a filler. Server default false. */
  count_like_as_filler?: boolean;
}

/** What to buy with `checkout()`: exactly one of `pack` or `offer`. */
export type CheckoutParams =
  | { /** A pack code from `pricing()`, e.g. "starter". */ pack: string; offer?: undefined }
  | { pack?: undefined; /** A custom offer id from `offers()`. */ offer: string };

/** Options for the one-line `score(audio, text, options)`: the score options plus the request options. */
export type ScoreOptions = Omit<ScoreParams, "audio" | "text"> & RequestOptions;
/** Options for the one-line `read(audio, passage, options)`. */
export type ReadOptions = Omit<ReadParams, "audio" | "passage"> & RequestOptions;
/** Options for the one-line `explain(audio, options)`. */
export type ExplainOptions = Omit<ExplainParams, "audio"> & RequestOptions;
/** Options for the one-line `phonemes(audio, options)` and `transcribe(audio, options)`. */
export type AudioOptions = Omit<AudioParams, "audio"> & RequestOptions;

/** Largest recording the SDK downloads from a URL. */
const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024;

type FormValue = string | number | boolean | readonly string[] | undefined;

/** A request body: multipart form data, or a value sent as JSON. */
type Body = FormData | { json: unknown } | undefined;

/** Which failures `#request` retries: all the usual ones, all but 429, or none. */
type RetryPolicy = "normal" | "not429" | "never";

/** Client for the Little Voice API. */
export class LittleVoice {
  readonly baseUrl: string;
  readonly timeout: number;
  readonly maxRetries: number;
  readonly #apiKey: string | undefined;
  readonly #fetch: FetchLike;

  constructor(options: ClientOptions = {}) {
    const env = typeof process !== "undefined" ? process.env : {};
    this.#apiKey = (options.apiKey ?? env.LITTLEVOICE_API_KEY)?.trim() || undefined;
    this.baseUrl = (options.baseUrl ?? env.LITTLEVOICE_BASE_URL ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.timeout = options.timeout ?? DEFAULT_TIMEOUT_MS;
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    const f = options.fetch ?? (globalThis.fetch as FetchLike | undefined);
    if (!f) throw new LittleVoiceError("No fetch available: use Node 18 or later, or pass `fetch` in the options.");
    // Call it as a plain function: browsers throw "Illegal invocation" when `fetch` runs with `this` set to the client.
    this.#fetch = (input, init) => f(input, init);
  }

  /** The API key this client sends (the `apiKey` option, else `LITTLEVOICE_API_KEY`), or undefined when it sends none. Keep it out of logs. */
  get apiKey(): string | undefined {
    return this.#apiKey;
  }

  /** Status of the service. Resolves for 503 too: `status` is then "loading" or "error". */
  health(options?: RequestOptions): Promise<Health> {
    return this.#request<Health>("GET", "/healthz", undefined, options, [503]);
  }

  /**
   * Starts the word model (used by read, transcribe and explain) so the first of those calls
   * doesn't wait for a cold start. Returns at once; needs no API key and uses no minutes. Call it
   * when a user is about to record. A 429 (too many warm-ups from this address) throws
   * RateLimitError at once: it isn't retried, since the wait can be up to an hour.
   */
  warmup(options?: RequestOptions): Promise<WarmupResult> {
    return this.#request<WarmupResult>("POST", "/v1/warmup?source=sdk", undefined, options, [], "not429");
  }

  /** Public prices: the packs on sale, their rates and the free minutes. Needs no API key. */
  pricing(options?: RequestOptions): Promise<PricingResult> {
    return this.#request("GET", "/v1/pricing", undefined, options);
  }

  /** Your account's private custom offers that can be bought now. */
  offers(options?: RequestOptions): Promise<OffersResult> {
    return this.#request("GET", "/v1/offers", undefined, options);
  }

  /** Your recent purchases, newest first, and their state. */
  purchases(options?: RequestOptions): Promise<PurchasesResult> {
    return this.#request("GET", "/v1/purchases", undefined, options);
  }

  /**
   * Starts a checkout for one pack (a code from pricing()) or one of your custom offers (an id
   * from offers()). Open checkout_url in a browser to pay; the minutes are added once payment
   * clears (see purchases()). Never retried, so a failure can't open a second checkout.
   *
   *     const { checkout_url } = await lv.checkout({ pack: "starter" })
   *
   * `options.maxRetries` is ignored: this call is always made once.
   */
  checkout(params: CheckoutParams, options?: RequestOptions): Promise<CheckoutResult> {
    const { pack, offer } = (params ?? {}) as { pack?: unknown; offer?: unknown };
    const given = (v: unknown) => v !== undefined && v !== null;
    if (given(pack) === given(offer)) throw new TypeError("checkout() needs exactly one of `pack` or `offer`.");
    const [name, value] = given(pack) ? ["pack", pack] : ["offer", offer];
    if (typeof value !== "string" || !value.trim()) throw new TypeError(`checkout() needs \`${name}\` to be a non-empty string.`);
    return this.#request("POST", "/v1/checkout", { json: { [name]: value } }, options, [], "never");
  }

  /** The sounds heard, in IPA, with timings. No target needed. Up to 60 s of audio. */
  phonemes(audio: AudioInput, options?: AudioOptions): Promise<PhonemesResult>;
  phonemes(params: PhonemesParams, options?: AudioOptions): Promise<PhonemesResult>;
  async phonemes(...args: [AudioInput | PhonemesParams, (AudioOptions | RequestOptions)?]): Promise<PhonemesResult> {
    const [params, options] = split<PhonemesParams>(args, []);
    return this.#request("POST", "/v1/phonemes", await this.#form(params, {}, options), options);
  }

  /**
   * How a child said known words: per-word results and sound errors; with `scores: true`, a
   * 0-100 score per word and sound too. Up to 60 s.
   *
   *     await lv.score("ship.wav", "ship", { scores: true })
   */
  score(audio: AudioInput, text: string | undefined, options?: ScoreOptions): Promise<ScoreResult>;
  score(params: ScoreParams, options?: ScoreOptions): Promise<ScoreResult>;
  async score(...args: [AudioInput | ScoreParams, (string | RequestOptions)?, ScoreOptions?]): Promise<ScoreResult> {
    const [params, options] = split<ScoreParams>(args, ["text"]);
    if (!params.text && !params.expected_ipa) throw new TypeError("score() needs `text` or `expected_ipa`.");
    const { mode, threshold, tolerance } = scoreFields(params);
    const body = await this.#form(params, {
      text: params.text,
      expected_ipa: params.expected_ipa,
      tolerance,
      mode,
      gop_threshold: threshold,
    }, options);
    return this.#request("POST", "/v1/score", body, options);
  }

  /**
   * Assess a passage read aloud: per-word results, accuracy and words correct per minute. Up to 2 minutes.
   *
   *     await lv.read("reading.webm", "The cat sat on the mat.")
   */
  read(audio: AudioInput, passage: string, options?: ReadOptions): Promise<ReadResult>;
  read(params: ReadParams, options?: ReadOptions): Promise<ReadResult>;
  async read(...args: [AudioInput | ReadParams, (string | RequestOptions)?, ReadOptions?]): Promise<ReadResult> {
    const [params, options] = split<ReadParams>(args, ["passage"]);
    if (!params.passage || !params.passage.trim()) throw new TypeError("read() needs a non-empty `passage`.");
    checkRange("misread_threshold", params.misread_threshold);
    const body = await this.#form(params, { passage: params.passage, misread_threshold: params.misread_threshold }, options);
    return this.#request("POST", "/v1/read", body, options);
  }

  /**
   * A child explaining their thinking: their exact words with timings, pauses, fillers,
   * self-corrections, key terms and word confidence. Features, not scores. Up to 2 minutes.
   */
  explain(audio: AudioInput, options?: ExplainOptions): Promise<ExplainResult>;
  explain(params: ExplainParams, options?: ExplainOptions): Promise<ExplainResult>;
  async explain(...args: [AudioInput | ExplainParams, (ExplainOptions | RequestOptions)?]): Promise<ExplainResult> {
    const [params, options] = split<ExplainParams>(args, []);
    const { key_terms, pause_threshold_ms: pause } = params;
    if (key_terms !== undefined && !(Array.isArray(key_terms) && key_terms.every((t) => typeof t === "string"))) {
      throw new TypeError("key_terms must be an array of strings.");
    }
    if (pause !== undefined && !(Number.isInteger(pause) && pause >= 200 && pause <= 5000)) {
      throw new TypeError("pause_threshold_ms must be a whole number from 200 to 5000.");
    }
    const body = await this.#form(params, {
      prompt: params.prompt,
      // One field holding a JSON list: the server never splits it, so a term may contain a comma.
      key_terms: key_terms?.length ? JSON.stringify(key_terms) : undefined,
      pause_threshold_ms: pause,
      count_like_as_filler: params.count_like_as_filler,
    }, options);
    return this.#request("POST", "/v1/explain", body, options);
  }

  /** The words heard, transcribed freely by the word model. Up to 60 s. */
  transcribe(audio: AudioInput, options?: AudioOptions): Promise<TranscribeResult>;
  transcribe(params: TranscribeParams, options?: AudioOptions): Promise<TranscribeResult>;
  async transcribe(...args: [AudioInput | TranscribeParams, (AudioOptions | RequestOptions)?]): Promise<TranscribeResult> {
    const [params, options] = split<TranscribeParams>(args, []);
    return this.#request("POST", "/v1/transcribe", await this.#form(params, {}, options), options);
  }

  /** The sounds Little Voice expects for some text: handy for checking what will be scored. */
  g2p(text: string, options?: RequestOptions): Promise<G2PResult> {
    if (!text || !text.trim()) throw new TypeError("g2p() needs some text.");
    return this.#request("GET", `/v1/g2p?text=${encodeURIComponent(text)}`, undefined, options);
  }

  /** Your account's minutes used and remaining, tier and request limits, as on every result. Uses no minutes. */
  async usage(options?: RequestOptions): Promise<Usage> {
    const { usage } = await this.#request<{ usage?: Usage }>("GET", "/v1/usage", undefined, options);
    if (!usage) throw new LittleVoiceError("The response had no usage report.");
    return usage;
  }

  /** Waits before a retry. Override in a subclass to change or skip waiting (e.g. in tests). */
  protected sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async #request<T>(
    method: string,
    path: string,
    body: Body,
    options: RequestOptions = {},
    okStatuses: number[] = [],
    retry: RetryPolicy = "normal",
  ): Promise<T> {
    const maxRetries = retry === "never" ? 0 : (options.maxRetries ?? this.maxRetries);
    const timeout = options.timeout ?? this.timeout;
    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": `littlevoice-typescript/${VERSION}`,
    };
    if (this.#apiKey) headers.Authorization = `Bearer ${this.#apiKey}`;
    let payload: FormData | string | undefined;
    if (body instanceof FormData || body === undefined) payload = body;
    else {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(body.json);
    }

    for (let attempt = 0; ; attempt++) {
      let response: Response;
      try {
        response = await this.#fetchWithTimeout(`${this.baseUrl}${path}`, { method, headers, body: payload }, timeout, options.signal);
      } catch (err) {
        if (err instanceof APIConnectionError && !options.signal?.aborted && attempt < maxRetries) {
          await this.sleep(backoff(attempt));
          continue;
        }
        throw err;
      }

      const text = await response.text();
      if (response.ok || okStatuses.includes(response.status)) {
        try {
          return JSON.parse(text) as T;
        } catch (cause) {
          throw new LittleVoiceError(`Expected JSON from ${method} ${path}, got: ${text.slice(0, 200)}`, { cause });
        }
      }

      const error = toAPIError(response, text, this.#apiKey ? undefined : NO_KEY_HINT);
      if (attempt < maxRetries && shouldRetry(error) && (retry !== "not429" || error.status !== 429)) {
        const wait = error.retryAfter !== undefined ? Math.min(error.retryAfter, MAX_RETRY_AFTER_S) * 1000 : backoff(attempt);
        await this.sleep(wait);
        continue;
      }
      throw error;
    }
  }

  /** Builds the multipart body, reading a path or downloading a URL first (once, so retries resend the same bytes). */
  async #form(params: AudioParams, fields: Record<string, FormValue>, options: RequestOptions): Promise<FormData> {
    const { blob, name } = await this.#audio(params.audio, options);
    const own = params.filename?.trim() ? params.filename : name;
    const fd = new FormData();
    fd.append("audio", blob, baseName(own));
    for (const [key, value] of Object.entries(fields)) {
      if (value === undefined || value === null) continue;
      if (typeof value === "string") fd.append(key, value);
      else if (typeof value === "number") fd.append(key, formatNumber(value));
      else if (typeof value === "boolean") fd.append(key, value ? "true" : "false");
      else for (const item of value) fd.append(key, item); // repeated field, one per item
    }
    return fd;
  }

  async #audio(audio: AudioInput, options: RequestOptions): Promise<{ blob: Blob; name: string }> {
    if (audio == null) throw new TypeError("`audio` is required.");
    if (audio instanceof Blob) {
      const own = (audio as { name?: unknown }).name;
      return { blob: audio, name: typeof own === "string" ? own : "audio" };
    }
    if (audio instanceof ArrayBuffer || ArrayBuffer.isView(audio)) return { blob: toBlob(audio), name: "audio" };
    if (typeof audio === "string" && /^https?:\/\//i.test(audio)) return this.#download(new URL(audio), options);
    if (audio instanceof URL) {
      if (audio.protocol === "http:" || audio.protocol === "https:") return this.#download(audio, options);
      if (audio.protocol === "file:") return readPath(audio);
      throw new TypeError(`Can't read audio from a ${audio.protocol} URL: use http(s), file, a path or bytes.`);
    }
    if (typeof audio === "string") {
      if (!audio.trim()) throw new TypeError("`audio` is an empty path.");
      return readPath(audio);
    }
    throw new TypeError("`audio` must be a file path, an http(s) URL, a Uint8Array, Buffer, ArrayBuffer or Blob.");
  }

  /** Downloads audio with no Authorization or Little Voice headers, following redirects. No retries. */
  async #download(url: URL, options: RequestOptions): Promise<{ blob: Blob; name: string }> {
    const where = `${url.origin}${url.pathname}`; // no query: it may hold a signed token
    const timeout = options.timeout ?? this.timeout;
    let response: Response;
    try {
      response = await this.#fetchWithTimeout(url.href, { method: "GET", redirect: "follow" }, timeout, options.signal);
    } catch (err) {
      if (err instanceof APITimeoutError) throw new APITimeoutError(`Could not download audio from ${where}: timed out after ${timeout} ms.`, { cause: err });
      if (err instanceof APIConnectionError) throw new APIConnectionError(`Could not download audio from ${where}: ${err.message}`, { cause: err });
      throw err;
    }
    const tooBig = () => new LittleVoiceError(`Could not download audio from ${where}: larger than 50 MB.`);
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new LittleVoiceError(`Could not download audio from ${where}: HTTP ${response.status}`);
    }
    const length = Number(response.headers.get("content-length"));
    if (Number.isFinite(length) && length > MAX_DOWNLOAD_BYTES) {
      await response.body?.cancel().catch(() => {});
      throw tooBig();
    }
    const parts: Uint8Array[] = [];
    let total = 0;
    if (response.body) {
      const reader = response.body.getReader();
      for (;;) {
        let chunk: ReadableStreamReadResult<Uint8Array>;
        try {
          chunk = await reader.read();
        } catch (err) {
          throw new APIConnectionError(`Could not download audio from ${where}: ${(err as Error)?.message ?? err}`, { cause: err });
        }
        if (chunk.done) break;
        total += chunk.value.byteLength;
        if (total > MAX_DOWNLOAD_BYTES) {
          await reader.cancel().catch(() => {});
          throw tooBig();
        }
        parts.push(chunk.value);
      }
    }
    const last = decodeSegment(url.pathname.split("/").pop() ?? "");
    return { blob: new Blob(parts as BlobPart[], { type: "application/octet-stream" }), name: last || "audio" };
  }

  async #fetchWithTimeout(url: string, init: RequestInit, timeout: number, signal?: AbortSignal): Promise<Response> {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeout);
    const onAbort = () => controller.abort(signal?.reason);
    if (signal?.aborted) onAbort();
    else signal?.addEventListener("abort", onAbort, { once: true });
    try {
      return await this.#fetch(url, { ...init, signal: controller.signal });
    } catch (err) {
      if (timedOut) throw new APITimeoutError(`Request timed out after ${timeout} ms.`, { cause: err });
      if (signal?.aborted) throw err; // the caller cancelled: rethrow their AbortError as is
      throw new APIConnectionError(`Connection error: ${(err as Error)?.message ?? err}`, { cause: err });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }
}

const REQUEST_OPTION_KEYS = new Set(["signal", "timeout", "maxRetries"]);

/** True for a params object (`{ audio, ... }`), as opposed to audio given on its own. */
function isParams(value: unknown): value is AudioParams {
  return (
    typeof value === "object" &&
    value !== null &&
    !(value instanceof Blob) &&
    !(value instanceof ArrayBuffer) &&
    !ArrayBuffer.isView(value) &&
    !(value instanceof URL) &&
    "audio" in value
  );
}

/**
 * Turns either calling form into `[params, requestOptions]`. Object form: `(params, options?)`.
 * Positional form: `(audio, ...named, options?)`, where `options` mixes the method's options with
 * the request options.
 */
function split<P extends AudioParams>(args: readonly unknown[], named: readonly string[]): [P, RequestOptions] {
  if (isParams(args[0])) {
    // Object form: the second argument may add method options (e.g. `score(samples.word, { scores: true })`).
    const params: Record<string, unknown> = { ...args[0] };
    const request: Record<string, unknown> = {};
    for (const [key, value] of Object.entries((args[1] ?? {}) as Record<string, unknown>)) {
      if (REQUEST_OPTION_KEYS.has(key)) request[key] = value;
      else if (value !== undefined) params[key] = value;
    }
    return [params as unknown as P, request as RequestOptions];
  }
  const params: Record<string, unknown> = { audio: args[0] };
  named.forEach((key, i) => {
    const value = args[i + 1];
    if (value !== undefined && value !== null && typeof value !== "string") {
      throw new TypeError(`\`${key}\` must be a string (the one-line form is (audio, ${named.join(", ")}, options)).`);
    }
    if (value != null) params[key] = value;
  });
  const request: Record<string, unknown> = {};
  const rest = (args[named.length + 1] ?? {}) as Record<string, unknown>;
  for (const [key, value] of Object.entries(rest)) {
    if (REQUEST_OPTION_KEYS.has(key)) request[key] = value;
    else if (!named.includes(key) || params[key] === undefined) params[key] = value;
  }
  return [params as unknown as P, request as RequestOptions];
}

/** Resolves score's new option names and their old aliases into the wire fields. */
function scoreFields(p: ScoreParams): { mode: ScoreMode | undefined; threshold: number | undefined; tolerance: number | undefined } {
  if (p.scores !== undefined && typeof p.scores !== "boolean") throw new TypeError("scores must be true or false.");
  const fromScores = p.scores === undefined ? undefined : p.scores ? "gop" : "match";
  if (fromScores && p.mode && fromScores !== p.mode) {
    throw new TypeError(`scores: ${p.scores} conflicts with mode: "${p.mode}" (they're the same setting: use scores).`);
  }
  let mode: ScoreMode | undefined = fromScores ?? p.mode;

  const threshold = alias("pass_score", p.pass_score, "gop_threshold", p.gop_threshold);
  checkRange(p.pass_score !== undefined ? "pass_score" : "gop_threshold", threshold);
  if (p.pass_score !== undefined) {
    if (mode === "match") throw new TypeError("pass_score needs scores; it can't be used with scores: false.");
    mode = "gop";
  }

  const tolerance = alias("allowed_errors", p.allowed_errors, "tolerance", p.tolerance);
  if (tolerance !== undefined && !(Number.isInteger(tolerance) && tolerance >= 0)) {
    throw new TypeError(`${p.allowed_errors !== undefined ? "allowed_errors" : "tolerance"} must be a whole number, 0 or more.`);
  }
  return { mode, threshold, tolerance };
}

function alias(name: string, value: number | undefined, oldName: string, oldValue: number | undefined): number | undefined {
  if (value !== undefined && oldValue !== undefined && value !== oldValue) {
    throw new TypeError(`${name}: ${value} conflicts with ${oldName}: ${oldValue} (${oldName} is the old name: give just ${name}).`);
  }
  return value ?? oldValue;
}

/** Copies bytes into a Blob. A Node Buffer may be a view into a larger shared pool, so copy just the view. */
function toBlob(audio: ArrayBuffer | ArrayBufferView): Blob {
  const bytes = audio instanceof ArrayBuffer ? new Uint8Array(audio) : new Uint8Array(audio.buffer, audio.byteOffset, audio.byteLength);
  return new Blob([bytes.slice()], { type: "application/octet-stream" });
}

/** Reads a file (Node only). `node:fs/promises` is loaded only here, so bundles for browsers still work. */
async function readPath(path: string | URL): Promise<{ blob: Blob; name: string }> {
  let fs: typeof import("node:fs/promises");
  try {
    fs = await import(/* webpackIgnore: true */ /* @vite-ignore */ "node:fs/promises");
  } catch (cause) {
    throw new LittleVoiceError("Reading audio from a file path needs Node: pass bytes, a Blob or a URL instead.", { cause });
  }
  let data: Uint8Array;
  try {
    data = await fs.readFile(path);
  } catch (cause) {
    throw new LittleVoiceError(`Could not read the audio file: ${(cause as Error)?.message ?? cause}`, { cause });
  }
  const name = typeof path === "string" ? path : decodeSegment(path.pathname.split("/").pop() ?? "");
  return { blob: toBlob(data), name };
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** The last part of a path, trimmed, so no directory names leave the machine; "audio" when empty. */
function baseName(name: string): string {
  return name.split(/[\\/]/).pop()?.trim() || "audio";
}

/** Plain decimal, never exponent notation. */
function formatNumber(n: number): string {
  if (!Number.isFinite(n)) throw new TypeError(`Not a finite number: ${n}`);
  const s = String(n);
  return /e/i.test(s) ? n.toFixed(20).replace(/\.?0+$/, "") : s;
}

function checkRange(name: string, value: number | undefined): void {
  if (value === undefined) return;
  if (!(typeof value === "number" && value > 0 && value <= 100)) {
    throw new TypeError(`${name} must be more than 0 and at most 100.`);
  }
}

function backoff(attempt: number): number {
  const base = Math.min(0.5 * 2 ** attempt, 8);
  return base * (0.75 + Math.random() * 0.5) * 1000;
}

const RETRY_STATUSES = new Set([408, 502, 503, 504]);
const RETRY_429_CODES = new Set<string>([ErrorCodes.RATE_LIMITED, ErrorCodes.TOO_MANY_CONCURRENT]);

function shouldRetry(error: APIError): boolean {
  if (error.status === 429) return RETRY_429_CODES.has(error.code);
  return RETRY_STATUSES.has(error.status);
}

function parseRetryAfter(value: string | null): number | undefined {
  if (value == null || value.trim() === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/** Where to get a key: added to a 401 when the client sent none. */
const SIGNUP_URL = "https://littlevoicelabs.com/signup";
const NO_KEY_HINT =
  `No API key was sent: pass \`apiKey\` or set LITTLEVOICE_API_KEY. ` +
  `Get a key at ${SIGNUP_URL} (30 free minutes; sign up with a work email, then create a key on your dashboard).`;

function toAPIError(response: Response, text: string, noKeyHint?: string): APIError {
  let body: unknown = text;
  let code: string = ErrorCodes.HTTP_ERROR;
  let message = `HTTP ${response.status}${text ? `: ${text.slice(0, 200)}` : ""}`;
  let docsUrl: string | undefined;
  let buyUrl: string | undefined;
  let usage: Usage | undefined;
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const err = parsed?.error as Record<string, unknown> | undefined;
    if (err && typeof err === "object") {
      body = parsed;
      code = typeof err.code === "string" ? err.code : code;
      message = typeof err.message === "string" ? err.message : message;
      docsUrl = typeof err.docs_url === "string" ? err.docs_url : undefined;
      buyUrl = typeof err.buy_url === "string" ? err.buy_url : undefined;
      usage = (parsed.usage as Usage | undefined) ?? undefined;
    }
  } catch {
    // not JSON: keep the text
  }
  if (response.status === 401 && noKeyHint) message = `${message} ${noKeyHint}`;
  return makeAPIError({
    status: response.status,
    code,
    message,
    docsUrl,
    buyUrl,
    retryAfter: parseRetryAfter(response.headers.get("retry-after")),
    usage,
    headers: response.headers,
    body,
  });
}
