import { describe, expect, it } from "vitest";
import * as sdk from "../src/index.js";
import {
  AlignmentOpTypes,
  ErrorCodes,
  ExplainFlags,
  HealthStatuses,
  InsertionTypes,
  PhoneErrorTypes,
  PurchaseStatuses,
  ReadFlags,
  ReadWordResults,
  ScoreModes,
  SelfCorrectionTypes,
  WarmupStatuses,
  WordServiceStatuses,
  type ReadWord,
} from "../src/index.js";

describe("named constants", () => {
  it("match the strings on the wire", () => {
    expect(ScoreModes).toEqual({ MATCH: "match", GOP: "gop" });
    expect(ReadWordResults).toEqual({
      CORRECT: "correct",
      SUBSTITUTION: "substitution",
      OMISSION: "omission",
      SELF_CORRECTION: "self_correction",
      NOT_REACHED: "not_reached",
      POSSIBLE_MISREAD: "possible_misread",
    });
    expect(InsertionTypes).toEqual({ INSERTION: "insertion", REPETITION: "repetition" });
    expect(ReadFlags).toEqual({
      NOISY_AUDIO: "noisy_audio",
      FORCED_CHUNK_CUT: "forced_chunk_cut",
      NO_WORDS_RECOGNISED: "no_words_recognised",
      SELF_CORRECTION_HEURISTIC: "self_correction_heuristic",
      POSSIBLE_MISREAD: "possible_misread",
      NO_TIMING: "no_timing",
    });
    expect(SelfCorrectionTypes).toEqual({ REPEAT: "repeat", RESTART: "restart" });
    expect(ExplainFlags).toEqual({
      NOISY_AUDIO: "noisy_audio",
      FORCED_CHUNK_CUT: "forced_chunk_cut",
      NO_WORDS_RECOGNISED: "no_words_recognised",
      CONFIDENCE_UNAVAILABLE: "confidence_unavailable",
    });
    expect(PhoneErrorTypes).toEqual({ SUBSTITUTION: "substitution", DELETION: "deletion", INSERTION: "insertion" });
    expect(AlignmentOpTypes).toEqual({ MATCH: "match", SUBSTITUTION: "substitution", DELETION: "deletion", INSERTION: "insertion" });
    expect(HealthStatuses).toEqual({ OK: "ok", LOADING: "loading", ERROR: "error" });
    expect(WarmupStatuses).toEqual({ WARMING: "warming", WARM: "warm", SKIPPED: "skipped" });
    expect(PurchaseStatuses).toEqual({
      OPEN: "open",
      PAYMENT_PENDING: "payment_pending",
      PAID: "paid",
      FAILED: "failed",
      EXPIRED: "expired",
    });
    expect(WordServiceStatuses).toEqual({ UP: "up", DOWN: "down", CONFIGURED: "configured" });
    expect(ErrorCodes).toEqual({
      INVALID_API_KEY: "invalid_api_key",
      INSUFFICIENT_MINUTES: "insufficient_minutes",
      ACCOUNT_SUSPENDED: "account_suspended",
      RATE_LIMITED: "rate_limited",
      TOO_MANY_CONCURRENT: "too_many_concurrent",
      DAILY_PASSAGE_LIMIT: "daily_passage_limit",
      AUDIO_TOO_LONG: "audio_too_long",
      AUDIO_TOO_SHORT: "audio_too_short",
      UNSUPPORTED_FORMAT: "unsupported_format",
      NO_SPEECH: "no_speech",
      BAD_IPA: "bad_ipa",
      BAD_REQUEST: "bad_request",
      INVALID_REQUEST: "invalid_request",
      UNKNOWN_PACK: "unknown_pack",
      UNKNOWN_OFFER: "unknown_offer",
      BILLING_UNAVAILABLE: "billing_unavailable",
      PRICING_UNAVAILABLE: "pricing_unavailable",
      WORD_SERVICE_UNAVAILABLE: "word_service_unavailable",
      SERVICE_UNAVAILABLE: "service_unavailable",
      MODEL_NOT_LOADED: "model_not_loaded",
      NOT_FOUND: "not_found",
      HTTP_ERROR: "http_error",
    });
  });

  it("are exported from the package", () => {
    for (const name of [
      "AlignmentOpTypes", "ErrorCodes", "ExplainFlags", "HealthStatuses", "InsertionTypes", "PhoneErrorTypes",
      "PurchaseStatuses", "ReadFlags", "ReadWordResults", "ScoreModes", "SelfCorrectionTypes", "WarmupStatuses", "WordServiceStatuses",
    ]) {
      expect(sdk).toHaveProperty(name);
    }
  });

  it("type-check against result fields", () => {
    const word: ReadWord = { index: 0, word: "dog", result: ReadWordResults.OMISSION };
    expect(word.result === ReadWordResults.OMISSION).toBe(true);
    // a value a newer server adds still fits the type
    const future: ReadWord = { index: 1, word: "ran", result: "a_result_from_the_future" };
    expect(Object.values(ReadWordResults)).not.toContain(future.result);
  });
});
