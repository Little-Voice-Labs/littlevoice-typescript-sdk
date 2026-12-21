export { LittleVoice, DEFAULT_BASE_URL } from "./client.js";
export type {
  AudioInput,
  ClientOptions,
  ExplainParams,
  PhonemesParams,
  ReadParams,
  RequestOptions,
  ScoreParams,
  TranscribeParams,
} from "./client.js";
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
  ReadFlags,
  ReadWordResults,
  ScoreModes,
  SelfCorrectionTypes,
  WordServiceStatuses,
} from "./constants.js";
export type { ValueOf } from "./constants.js";
export type * from "./types.js";
export { VERSION } from "./version.js";
