import type { Usage } from "./types.js";

/** Base class of every error the SDK throws. */
export class LittleVoiceError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
  }
}

/** The request never got an HTTP response (DNS, refused connection, reset...). */
export class APIConnectionError extends LittleVoiceError {}

/** An attempt took longer than the client's `timeout`. */
export class APITimeoutError extends APIConnectionError {}

export interface APIErrorInit {
  status: number;
  code: string;
  message: string;
  docsUrl?: string | undefined;
  buyUrl?: string | undefined;
  retryAfter?: number | undefined;
  usage?: Usage | undefined;
  headers: Headers;
  body: unknown;
}

/** The API answered with a non-2xx status. */
export class APIError extends LittleVoiceError {
  /** HTTP status. */
  readonly status: number;
  /** Machine-readable error code, e.g. `rate_limited`, `audio_too_long`. */
  readonly code: string;
  readonly docsUrl: string | undefined;
  readonly buyUrl: string | undefined;
  /** Seconds from the `Retry-After` header, when sent. */
  readonly retryAfter: number | undefined;
  /** Usage report (present when the call had a valid key). */
  readonly usage: Usage | undefined;
  readonly headers: Headers;
  /** The parsed JSON body, or the raw text when it wasn't JSON. */
  readonly body: unknown;

  constructor(init: APIErrorInit) {
    super(init.message);
    this.status = init.status;
    this.code = init.code;
    this.docsUrl = init.docsUrl;
    this.buyUrl = init.buyUrl;
    this.retryAfter = init.retryAfter;
    this.usage = init.usage;
    this.headers = init.headers;
    this.body = init.body;
  }
}

/** 401: the API key is missing, invalid or revoked. */
export class AuthenticationError extends APIError {}

/** 402: not enough minutes left for this recording. Add minutes (see `buyUrl`); retrying won't help. */
export class InsufficientMinutesError extends APIError {}

/** 403: the account is suspended. */
export class PermissionDeniedError extends APIError {}

/**
 * 429. `code` says which limit: `rate_limited` and `too_many_concurrent` are retried
 * automatically; `daily_passage_limit` resets at midnight UTC.
 */
export class RateLimitError extends APIError {}

export function makeAPIError(init: APIErrorInit): APIError {
  switch (init.status) {
    case 401:
      return new AuthenticationError(init);
    case 402:
      return new InsufficientMinutesError(init);
    case 403:
      return new PermissionDeniedError(init);
    case 429:
      return new RateLimitError(init);
    default:
      return new APIError(init);
  }
}
