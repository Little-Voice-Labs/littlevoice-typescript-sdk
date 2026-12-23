/**
 * Named values for the API's enum-like strings, matching the Python, Java and .NET SDKs.
 *
 * Result fields stay plain strings (typed as unions of these values), so a value a newer server
 * adds still parses: compare against these constants and treat anything else as unknown.
 *
 *   if (word.result === ReadWordResults.OMISSION) console.log(`${word.word} was skipped`);
 */

/** Values for `score({ mode })` and `ScoreResult.mode`. */
export const ScoreModes = {
  /** The default: the sounds heard, and the sound errors in each word. */
  MATCH: "match",
  /** Also a 0-100 goodness-of-pronunciation score for each word and each sound. */
  GOP: "gop",
} as const;

/** Values of `ReadWord.result`: how each passage word was read. */
export const ReadWordResults = {
  /** Read as written. */
  CORRECT: "correct",
  /** Another word was said instead (see `ReadWord.said`). */
  SUBSTITUTION: "substitution",
  /** Skipped. */
  OMISSION: "omission",
  /** Misread, then corrected (see `ReadWord.said`). Counts as correct. */
  SELF_CORRECTION: "self_correction",
  /** After the last word the reader attempted. */
  NOT_REACHED: "not_reached",
  /** The word model heard the word, but its sounds didn't match. Counts as correct; worth a listen. */
  POSSIBLE_MISREAD: "possible_misread",
} as const;

/** Values of `Insertion.type`: words said that aren't in the passage. */
export const InsertionTypes = {
  /** An extra word, such as "um". */
  INSERTION: "insertion",
  /** A passage word said again. */
  REPETITION: "repetition",
} as const;

/** Values in `ReadResult.flags`: reasons a reading result needs care. */
export const ReadFlags = {
  /** Background noise was high enough to affect the result. */
  NOISY_AUDIO: "noisy_audio",
  /** A long stretch of speech had to be cut without a pause. */
  FORCED_CHUNK_CUT: "forced_chunk_cut",
  /** The word model recognised no words. */
  NO_WORDS_RECOGNISED: "no_words_recognised",
  /** Some words were marked `self_correction`, which is a heuristic. */
  SELF_CORRECTION_HEURISTIC: "self_correction_heuristic",
  /** Some words were marked `possible_misread`. */
  POSSIBLE_MISREAD: "possible_misread",
  /** Words were attempted but no reading time could be measured, so there is no words-correct-per-minute. */
  NO_TIMING: "no_timing",
} as const;

/** Values of `SelfCorrection.type` in an explain result. */
export const SelfCorrectionTypes = {
  /** A word or short phrase said twice in a row ("the the tens"). Heuristic. */
  REPEAT: "repeat",
  /** Words reworded after a correction word such as "I mean", "no" or "wait" ("seven, no, eight"). Heuristic. */
  RESTART: "restart",
} as const;

/** Values in `ExplainResult.flags`: reasons an explain result needs care. */
export const ExplainFlags = {
  /** Background noise was high enough to affect the result. */
  NOISY_AUDIO: "noisy_audio",
  /** A long stretch of speech had to be cut without a pause. */
  FORCED_CHUNK_CUT: "forced_chunk_cut",
  /** The word model recognised no words. */
  NO_WORDS_RECOGNISED: "no_words_recognised",
  /** The word model gave no confidence for some words, so their `confidence` is null. */
  CONFIDENCE_UNAVAILABLE: "confidence_unavailable",
} as const;

/** Values of `PhoneError.type`: the sound errors in a scored word. */
export const PhoneErrorTypes = {
  /** A different sound was heard. */
  SUBSTITUTION: "substitution",
  /** An expected sound wasn't heard. */
  DELETION: "deletion",
  /** An extra sound was heard. */
  INSERTION: "insertion",
} as const;

/** Values of `AlignmentOp.type`: each step of the expected-to-heard alignment. */
export const AlignmentOpTypes = {
  /** The expected sound was heard. */
  MATCH: "match",
  ...PhoneErrorTypes,
} as const;

/** Values of `Health.status`. */
export const HealthStatuses = {
  /** Ready. */
  OK: "ok",
  /** The model is still loading (the server answers 503). */
  LOADING: "loading",
  /** The model failed to load (see `Health.detail`). */
  ERROR: "error",
} as const;

/** Values of `WarmupResult.status`. */
export const WarmupStatuses = {
  /** A warm-up has started (or one is already running). */
  WARMING: "warming",
  /** The word model is already warm. */
  WARM: "warm",
  /** Nothing to warm: this server has no word model configured. */
  SKIPPED: "skipped",
} as const;

/** Values of `Purchase.status`: where a purchase has got to. */
export const PurchaseStatuses = {
  /** Checkout started; not paid yet. */
  OPEN: "open",
  /** Paid by bank transfer that hasn't cleared yet; the minutes are added when it does. */
  PAYMENT_PENDING: "payment_pending",
  /** Paid: the minutes have been added. */
  PAID: "paid",
  /** The payment failed. */
  FAILED: "failed",
  /** The checkout expired unpaid. */
  EXPIRED: "expired",
} as const;

/** Values of `Health.word_service`: whether reading and transcription are available. */
export const WordServiceStatuses = {
  /** Available. */
  UP: "up",
  /** Unavailable: read and transcribe fail with `word_service_unavailable`. */
  DOWN: "down",
  /** Configured but not probed (probing would start a GPU); assumed up until a call fails. */
  CONFIGURED: "configured",
} as const;

/** Values of `APIError.code`. */
export const ErrorCodes = {
  /** 401: the API key is missing, invalid or revoked (`AuthenticationError`). */
  INVALID_API_KEY: "invalid_api_key",
  /** 402: not enough minutes for this recording; retrying won't help (`InsufficientMinutesError`). */
  INSUFFICIENT_MINUTES: "insufficient_minutes",
  /** 403: the account is suspended (`PermissionDeniedError`). */
  ACCOUNT_SUSPENDED: "account_suspended",
  /** 429: too many requests this minute. Retried automatically (`RateLimitError`). */
  RATE_LIMITED: "rate_limited",
  /** 429: too many requests running at once. Retried automatically (`RateLimitError`). */
  TOO_MANY_CONCURRENT: "too_many_concurrent",
  /** 429: a free key's passage reads for today are used up; resets at midnight UTC. Not retried. */
  DAILY_PASSAGE_LIMIT: "daily_passage_limit",
  /** 413: over the length limit for this endpoint. */
  AUDIO_TOO_LONG: "audio_too_long",
  /** 422: under 0.3 seconds, or empty. */
  AUDIO_TOO_SHORT: "audio_too_short",
  /** 415: the audio couldn't be decoded. */
  UNSUPPORTED_FORMAT: "unsupported_format",
  /** 422: no speech was found in the recording. */
  NO_SPEECH: "no_speech",
  /** 400: `expected_ipa` has symbols Little Voice doesn't support. */
  BAD_IPA: "bad_ipa",
  /** 422: a field is missing or out of range. */
  BAD_REQUEST: "bad_request",
  /** 422: `checkout()` was sent neither or both of `pack` and `offer`. */
  INVALID_REQUEST: "invalid_request",
  /** 404: `checkout()` was given a pack code that isn't on sale. */
  UNKNOWN_PACK: "unknown_pack",
  /** 404: `checkout()` was given an offer id that isn't open on this account. */
  UNKNOWN_OFFER: "unknown_offer",
  /** 503: buying minutes isn't available right now (or isn't open yet). `checkout()` doesn't retry it. */
  BILLING_UNAVAILABLE: "billing_unavailable",
  /** 503: prices can't be loaded right now. Retried automatically. */
  PRICING_UNAVAILABLE: "pricing_unavailable",
  /** 503: the word model is unavailable; read and transcribe fail, phoneme endpoints still work. */
  WORD_SERVICE_UNAVAILABLE: "word_service_unavailable",
  /** 503: the API can't check keys right now. Retried automatically. */
  SERVICE_UNAVAILABLE: "service_unavailable",
  /** 503: the phonetic model hasn't finished loading. Retried automatically. */
  MODEL_NOT_LOADED: "model_not_loaded",
  /** 404: no such endpoint. */
  NOT_FOUND: "not_found",
  /** Any other HTTP error, including responses with no Little Voice error body (e.g. a proxy page). */
  HTTP_ERROR: "http_error",
} as const;

/** One of the known values of a constants object, e.g. `ValueOf<typeof ErrorCodes>`. */
export type ValueOf<T> = T[keyof T];
