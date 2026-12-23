export { LittleVoice, DEFAULT_BASE_URL } from "./client.js";
export type {
  AudioInput,
  AudioOptions,
  CheckoutParams,
  ClientOptions,
  ExplainOptions,
  ExplainParams,
  PhonemesParams,
  ReadOptions,
  ReadParams,
  RequestOptions,
  ScoreOptions,
  ScoreParams,
  TranscribeParams,
} from "./client.js";
export { samples } from "./samples.js";
export type { ExplanationSample, ReadingSample, Samples, WordSample } from "./samples.js";
export {
  APIConnectionError,
  APIError,
  APITimeoutError,
  AuthenticationError,
  InsufficientMinutesError,
  LittleVoiceError,
  PermissionDeniedError,
  RateLimitError,
} from "./errors.js";
export {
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
} from "./constants.js";
export type { ValueOf } from "./constants.js";
export type * from "./types.js";
export { VERSION } from "./version.js";
