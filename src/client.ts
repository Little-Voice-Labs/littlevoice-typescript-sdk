import {
  APIConnectionError,
  APITimeoutError,
  LittleVoiceError,
  makeAPIError,
  type APIError,
} from "./errors.js";
import type {
  ExplainResult,
  G2PResult,
  Health,
  PhonemesResult,
  ReadResult,
  ScoreMode,
  ScoreResult,
  TranscribeResult,
  Usage,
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

/** A recording in any common format (WAV, FLAC, MP3, M4A, OGG, WebM). A Node `Buffer` is a `Uint8Array`. */
export type AudioInput = Uint8Array | ArrayBuffer | Blob;

interface AudioParams {
  audio: AudioInput;
  /** Sent as the upload's file name. Defaults to the Blob's name, or "audio". Don't put student names here. */
  filename?: string;
}

export type PhonemesParams = AudioParams;

export interface ScoreParams extends AudioParams {
  /** The words the child was meant to say. Give this or `expected_ipa`. */
  text?: string;
  /** Expected sounds in IPA, for made-up words; overrides the lookup from `text`. */
  expected_ipa?: string;
  /** Sound errors allowed per word before it's marked wrong (match mode). Default 0. */
  tolerance?: number;
  /** `match` (default): count sound errors per word. `gop`: also a 0-100 goodness-of-pronunciation score per word and sound. */
  mode?: ScoreMode;
  /** gop mode: a word scoring at least this (0-100) is correct. Default 50. */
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

type FormValue = string | number | boolean | readonly string[] | undefined;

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
    this.#fetch = f;
  }

  /** The API key this client sends (the `apiKey` option, else `LITTLEVOICE_API_KEY`), or undefined when it sends none. Keep it out of logs. */
  get apiKey(): string | undefined {
    return this.#apiKey;
  }

  /** Status of the service. Resolves for 503 too: `status` is then "loading" or "error". */
  health(options?: RequestOptions): Promise<Health> {
    return this.#request<Health>("GET", "/healthz", undefined, options, [503]);
  }

  /** The sounds heard, in IPA, with timings. No target needed. Up to 60 s of audio. */
  async phonemes(params: PhonemesParams, options?: RequestOptions): Promise<PhonemesResult> {
    return this.#request("POST", "/v1/phonemes", await form(params, {}), options);
  }

  /** How a child said known words: per-word results, sound errors and (gop mode) 0-100 scores. Up to 60 s. */
  async score(params: ScoreParams, options?: RequestOptions): Promise<ScoreResult> {
    if (!params.text && !params.expected_ipa) throw new TypeError("score() needs `text` or `expected_ipa`.");
    checkRange("gop_threshold", params.gop_threshold);
    if (params.tolerance !== undefined && !(Number.isInteger(params.tolerance) && params.tolerance >= 0)) {
      throw new TypeError("tolerance must be a whole number, 0 or more.");
    }
    const body = await form(params, {
      text: params.text,
      expected_ipa: params.expected_ipa,
      tolerance: params.tolerance,
      mode: params.mode,
      gop_threshold: params.gop_threshold,
    });
    return this.#request("POST", "/v1/score", body, options);
  }

  /** Assess a passage read aloud: per-word results, accuracy and words correct per minute. Up to 2 minutes. */
  async read(params: ReadParams, options?: RequestOptions): Promise<ReadResult> {
    if (!params.passage || !params.passage.trim()) throw new TypeError("read() needs a non-empty `passage`.");
    checkRange("misread_threshold", params.misread_threshold);
    const body = await form(params, { passage: params.passage, misread_threshold: params.misread_threshold });
    return this.#request("POST", "/v1/read", body, options);
  }

  /**
   * A child explaining their thinking: their exact words with timings, pauses, fillers,
   * self-corrections, key terms and word confidence. Features, not scores. Up to 2 minutes.
   */
  async explain(params: ExplainParams, options?: RequestOptions): Promise<ExplainResult> {
    const { key_terms, pause_threshold_ms: pause } = params;
    if (key_terms !== undefined && !(Array.isArray(key_terms) && key_terms.every((t) => typeof t === "string"))) {
      throw new TypeError("key_terms must be an array of strings.");
    }
    if (pause !== undefined && !(Number.isInteger(pause) && pause >= 200 && pause <= 5000)) {
      throw new TypeError("pause_threshold_ms must be a whole number from 200 to 5000.");
    }
    const body = await form(params, {
      prompt: params.prompt,
      // One field holding a JSON list: the server never splits it, so a term may contain a comma.
      key_terms: key_terms?.length ? JSON.stringify(key_terms) : undefined,
      pause_threshold_ms: pause,
      count_like_as_filler: params.count_like_as_filler,
    });
    return this.#request("POST", "/v1/explain", body, options);
  }

  /** The words heard, transcribed freely by the word model. Up to 60 s. */
  async transcribe(params: TranscribeParams, options?: RequestOptions): Promise<TranscribeResult> {
    return this.#request("POST", "/v1/transcribe", await form(params, {}), options);
  }

  /** The sounds Little Voice expects for some text: handy for checking what will be scored. */
  g2p(text: string, options?: RequestOptions): Promise<G2PResult> {
    if (!text || !text.trim()) throw new TypeError("g2p() needs some text.");
    return this.#request("GET", `/v1/g2p?text=${encodeURIComponent(text)}`, undefined, options);
  }

  /** Waits before a retry. Override in a subclass to change or skip waiting (e.g. in tests). */
  protected sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async #request<T>(
    method: string,
    path: string,
    body: FormData | undefined,
    options: RequestOptions = {},
    okStatuses: number[] = [],
  ): Promise<T> {
    const maxRetries = options.maxRetries ?? this.maxRetries;
    const timeout = options.timeout ?? this.timeout;
    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": `littlevoice-typescript/${VERSION}`,
    };
    if (this.#apiKey) headers.Authorization = `Bearer ${this.#apiKey}`;

    for (let attempt = 0; ; attempt++) {
      let response: Response;
      try {
        response = await this.#fetchWithTimeout(`${this.baseUrl}${path}`, { method, headers, body }, timeout, options.signal);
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

      const error = toAPIError(response, text);
      if (attempt < maxRetries && shouldRetry(error)) {
        const wait = error.retryAfter !== undefined ? Math.min(error.retryAfter, MAX_RETRY_AFTER_S) * 1000 : backoff(attempt);
        await this.sleep(wait);
        continue;
      }
      throw error;
    }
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

async function form(params: AudioParams, fields: Record<string, FormValue>): Promise<FormData> {
  const { audio, filename } = params;
  if (audio == null) throw new TypeError("`audio` is required.");
  let blob: Blob;
  if (audio instanceof Blob) blob = audio;
  else if (audio instanceof ArrayBuffer || ArrayBuffer.isView(audio)) {
    // Copy into a fresh ArrayBuffer: a Node Buffer may be a view into a larger shared pool.
    const bytes = audio instanceof ArrayBuffer ? new Uint8Array(audio) : new Uint8Array(audio.buffer, audio.byteOffset, audio.byteLength);
    blob = new Blob([bytes.slice()], { type: "application/octet-stream" });
  } else throw new TypeError("`audio` must be a Uint8Array, Buffer, ArrayBuffer or Blob.");

  const own = (audio as { name?: unknown }).name;
  const name = filename?.trim() ? filename : typeof own === "string" ? own : "audio";
  const fd = new FormData();
  fd.append("audio", blob, typeof name === "string" ? baseName(name) : "audio");
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === null) continue;
    if (typeof value === "string") fd.append(key, value);
    else if (typeof value === "number") fd.append(key, formatNumber(value));
    else if (typeof value === "boolean") fd.append(key, value ? "true" : "false");
    else for (const item of value) fd.append(key, item); // repeated field, one per item
  }
  return fd;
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

function toAPIError(response: Response, text: string): APIError {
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
