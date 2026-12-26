import type {
  AlignmentOpTypes,
  ExplainFlags,
  HealthStatuses,
  InsertionTypes,
  PhoneErrorTypes,
  PurchaseStatuses,
  ReadWordResults,
  ScoreModes,
  SelfCorrectionTypes,
  ValueOf,
  WarmupStatuses,
  WordServiceStatuses,
} from "./constants.js";

/**
 * Response types. Field names match the JSON on the wire (snake_case), so the objects the SDK
 * returns are exactly what the API sent. Fields marked optional may be absent or null.
 */

/** The key's limits and the customer's minutes and costs. Present on every call made with a valid key. */
export interface Usage {
  tier: "free" | "payg" | "custom" | (string & {});
  price_plan: string;
  /** US dollars per audio minute actually paid for this call; can be a blended rate (e.g. 0.04333). */
  rate_usd_per_minute: number;
  /** Billed length of this call in seconds (0 when nothing was billed). */
  this_call_seconds: number;
  this_call_cost_usd: number;
  requests_per_minute_limit: number;
  requests_remaining_this_minute?: number | null;
  minutes_used: number;
  /** `"lifetime"` on Free; `"calendar_month"` on Pay as you go and Custom. */
  minutes_used_period: "lifetime" | "calendar_month" | (string & {});
  /** Prepaid minutes left. Every tier, Custom included, is prepaid, so this is always a number. */
  minutes_remaining: number;
  /** When the soonest-expiring minutes expire (YYYY-MM-DD), on any tier; absent when no minutes expire. */
  next_expiry?: string | null;
}

export interface Health {
  status: ValueOf<typeof HealthStatuses> | (string & {});
  detail?: string | null;
  threads?: number | null;
  littlevoice_version: string;
  word_service: ValueOf<typeof WordServiceStatuses> | (string & {});
}

/** What `warmup()` returns. No `usage`: the endpoint needs no key. */
export interface WarmupResult {
  status: ValueOf<typeof WarmupStatuses> | (string & {});
}

interface Traced {
  littlevoice_version: string;
  usage?: Usage | null;
}

// ---- /v1/phonemes ------------------------------------------------------------------------

export interface PhoneSymbol {
  symbol: string;
  start: number;
  end: number;
}

export interface PhonemesResult extends Traced {
  /** What was heard, in IPA, in the form the scorer compares. */
  heard_ipa: string;
  /** The model's own output before normalisation. */
  heard_ipa_raw: string;
  symbols: PhoneSymbol[];
  duration_s: number;
  inference_s: number;
  processing_s: number;
}

// ---- /v1/score ---------------------------------------------------------------------------

export type ScoreMode = ValueOf<typeof ScoreModes>;

export interface PhoneError {
  type: ValueOf<typeof PhoneErrorTypes> | (string & {});
  expected?: string | null;
  heard?: string | null;
  position: number;
}

export interface PhoneScore {
  phone: string;
  /** Goodness of pronunciation, 0-100. */
  score: number;
}

export interface ScoredWord {
  word: string;
  expected: string;
  heard: string;
  correct: boolean;
  start?: number | null;
  end?: number | null;
  errors: PhoneError[];
  /** gop mode: whether the word was correct by sound matching alone. */
  match_correct?: boolean;
  /** gop mode: goodness of pronunciation, 0-100 (null when it couldn't be scored). */
  score?: number | null;
  /** gop mode: each weak expected sound mapped to the sound the model preferred. */
  sounded_like?: Record<string, string>;
  /** gop mode: a 0-100 score per expected sound. */
  phone_scores?: PhoneScore[];
}

export interface AlignmentOp {
  type: ValueOf<typeof AlignmentOpTypes> | (string & {});
  expected?: string | null;
  heard?: string | null;
  /** Index into the expected words. */
  word: number;
  position: number;
  start?: number | null;
  end?: number | null;
}

export interface PhoneCounts {
  expected_phones: number;
  substitutions: number;
  deletions: number;
  insertions: number;
}

export interface ScoreResult extends Traced {
  mode: ScoreMode | (string & {});
  /** gop mode only. */
  gop_threshold?: number;
  /** gop mode only: mean word score, 0-100. */
  mean_score?: number | null;
  expected_ipa: string;
  heard_ipa: string;
  heard_ipa_raw: string;
  phone_error_rate: number;
  counts: PhoneCounts;
  tolerance: number;
  words: ScoredWord[];
  alignment: AlignmentOp[];
  duration_s: number;
  inference_s: number;
  processing_s: number;
  /** Keep these in any interface that shows scores to teachers or families. */
  notes: string[];
}

// ---- /v1/read and /v1/transcribe ---------------------------------------------------------

export interface Chunk {
  index: number;
  start: number;
  end: number;
  forced_cut: boolean;
  text: string;
}

export interface AudioQuality {
  snr_db?: number | null;
  speech_seconds: number;
  noisy: boolean;
}

export type ReadWordResult = ValueOf<typeof ReadWordResults>;

export interface ReadWord {
  index: number;
  word: string;
  result: ReadWordResult | (string & {});
  /** What was said instead (substitution, self_correction). */
  said?: string;
  /** The passage word's expected sounds. */
  expected_ipa?: string;
  heard_ipa?: string;
  /** Substitutions and omissions: the IPA of what was said instead. */
  said_ipa?: string;
  /** Goodness of pronunciation, 0-100 (correct and possible_misread words). */
  score?: number;
  /** possible_misread: what the word model said ("correct"). */
  word_model?: string;
  sounded_like?: Record<string, string>;
  start?: number | null;
  end?: number | null;
}

export interface Insertion {
  /** Index of the passage word this came after; -1 means before the first word. */
  after_index: number;
  said: string;
  type: ValueOf<typeof InsertionTypes> | (string & {});
  start?: number | null;
  end?: number | null;
}

export interface ReadResult extends Traced {
  /** The passage as sent, punctuation included. `words` has one entry per word of it, in order. */
  passage: string;
  passage_words: number;
  attempted_words: number;
  correct_words: number;
  possible_misread_words: number;
  accuracy?: number | null;
  words_correct_per_minute?: number | null;
  reading_seconds?: number | null;
  words: ReadWord[];
  insertions: Insertion[];
  /** e.g. noisy_audio, possible_misread, self_correction_heuristic, no_timing. */
  flags: string[];
  notes: string[];
  transcript: string;
  chunks: Chunk[];
  audio_quality: AudioQuality;
  misread_threshold: number;
  duration_s: number;
  phonetic_s: number;
  phonetic_on: string;
  word_service_s: number;
  gpu_seconds?: number | null;
  processing_s: number;
}

export interface TranscribeResult extends Traced {
  text: string;
  chunks: Chunk[];
  audio_quality: AudioQuality;
  duration_s: number;
  word_service_s: number;
  gpu_seconds?: number | null;
  processing_s: number;
}

// ---- /v1/explain ------------------------------------------------------------------------

/** A word of the child's explanation. Times are seconds from the start of the audio. */
export interface ExplainWord {
  word: string;
  start: number | null;
  end: number | null;
  /** 0-1; null when the word model gave none. */
  confidence: number | null;
  /** The word is a filler (um, uh, ...; "like" with `count_like_as_filler`). Absent otherwise. */
  filler?: boolean;
  /** An unwritten filler was probably just before this word (inferred). Absent otherwise. */
  filler_before?: boolean;
  /** No sounds were matched to this word, so its times are spaced evenly. Absent otherwise. */
  timing_estimated?: boolean;
}

/** A silence of at least `pause_threshold_ms`. Word positions are indexes into `ExplainResult.words`. */
export interface Pause {
  start: number;
  end: number;
  duration_s: number;
  after_word: number | null;
  before_word: number | null;
}

export interface ExplainTiming {
  duration_s: number;
  /** From the first word to the last, less the pauses. */
  speech_s: number | null;
  /** Non-filler words per minute of `speech_s`. */
  words_per_minute: number | null;
  pause_threshold_ms: number;
  pauses: Pause[];
  longest_pause_s: number;
}

/** A filler that was probably said but not written down, just before `words[before_word]`. */
export interface InferredFiller {
  before_word: number;
  /** Seconds from the start of the audio. */
  at: number | null;
}

export interface Fillers {
  count: number;
  /** The fillers said, as written. */
  words: string[];
  inferred: InferredFiller[];
  approximate: boolean;
}

export interface SelfCorrection {
  start: number | null;
  end: number | null;
  type: ValueOf<typeof SelfCorrectionTypes> | (string & {});
  /** The words of the self-correction, as said. */
  said: string;
  /** First and last index into `ExplainResult.words`. */
  words: [number, number];
}

export interface KeyTermResult {
  term: string;
  said: boolean;
  count: number;
  /** When each mention started, in seconds from the start of the audio. */
  times: (number | null)[];
}

export interface LowConfidenceWord {
  /** Index into `ExplainResult.words`. */
  index: number;
  word: string;
  start: number | null;
  confidence: number;
}

export interface ExplainResult extends Traced {
  /** The child's words, fillers and restarts included. */
  transcript: string;
  words: ExplainWord[];
  timing: ExplainTiming;
  fillers: Fillers;
  self_corrections: SelfCorrection[];
  /** One entry per key term sent, in order. */
  key_terms: KeyTermResult[];
  low_confidence_words: LowConfidenceWord[];
  flags: (ValueOf<typeof ExplainFlags> | (string & {}))[];
  /** Notes from the server; empty for now. */
  notes: string[];
  chunks: Chunk[];
  audio_quality: AudioQuality;
  duration_s: number;
  phonetic_s: number;
  phonetic_on: "gpu" | "cpu" | (string & {});
  word_service_s: number;
  gpu_seconds?: number | null;
  processing_s: number;
  /** The `prompt` sent, or null. */
  prompt: string | null;
}

// ---- /v1/g2p -----------------------------------------------------------------------------

export interface G2PWord {
  word: string;
  /** Accepted pronunciations, the first being the one shown in expected_ipa. */
  ipa: string[];
  source: string;
}

export interface G2PResult extends Traced {
  text: string;
  expected_ipa: string;
  words: G2PWord[];
}

// ---- billing: /v1/pricing, /v1/offers, /v1/purchases, /v1/checkout ------------------------
// Money and rates are decimal strings (e.g. "10.00", "0.05"), never floats: parse them with a
// decimal library if you need to do arithmetic.

/** How calls are billed. */
export interface PricingBilling {
  /** "second": calls are billed by the second. */
  unit: "second" | (string & {});
  /** The least a billed call costs, in seconds. */
  minimum_seconds: number;
  /** Billed length is rounded up to a multiple of this many seconds. */
  round_up_to_seconds: number;
}

/** A pack of minutes on sale. */
export interface PricePack {
  /** Pass this to `checkout({ pack })`. */
  code: string;
  name: string;
  minutes: number;
  price_cents: number;
  /** e.g. "10.00". */
  price_usd: string;
  /** e.g. "5". */
  rate_cents_per_minute: string;
  /** e.g. "0.05". */
  rate_usd_per_minute: string;
}

/** When bought minutes expire. */
export interface PricingExpiry {
  /** Minutes expire this many months after purchase. */
  months: number;
  /** Whether the free minutes expire too. */
  applies_to_free_minutes: boolean;
}

/** What `pricing()` returns. No `usage`: the endpoint needs no key. */
export interface PricingResult {
  /** e.g. "usd". */
  currency: string;
  price_book_version: number;
  free_minutes: number;
  free_minutes_need_card: boolean;
  billing: PricingBilling;
  packs: PricePack[];
  expiry: PricingExpiry;
}

/** A private custom offer for your account. */
export interface Offer {
  /** Pass this to `checkout({ offer })`. */
  id: string;
  name: string;
  minutes: number;
  /** e.g. "0.035". */
  rate_usd_per_minute: string;
  /** e.g. "1750.00". */
  price_usd: string;
  /** The last day it can be bought (YYYY-MM-DD); null when it doesn't lapse. */
  last_buy_on: string | null;
}

export interface OffersResult {
  offers: Offer[];
  usage?: Usage | null;
}

export type PurchaseStatus = ValueOf<typeof PurchaseStatuses>;

/** One purchase of minutes. */
export interface Purchase {
  checkout_id: string;
  /** The pack bought; null for a custom offer. */
  pack_code: string | null;
  /** The custom offer bought; null for a pack. */
  offer_id: string | null;
  name: string;
  minutes: number;
  /** e.g. "10.00". */
  price_usd: string;
  status: PurchaseStatus | (string & {});
  /** ISO 8601 date-time. */
  created_at: string;
  /** ISO 8601 date-time; null until paid. */
  paid_at: string | null;
}

export interface PurchasesResult {
  /** Newest first, up to 20. */
  purchases: Purchase[];
  usage?: Usage | null;
}

/** What a checkout is for. */
export interface CheckoutPurchase {
  pack_code: string | null;
  offer_id: string | null;
  name: string;
  minutes: number;
  /** e.g. "10.00". */
  price_usd: string;
  price_book_version: number;
}

/** What `checkout()` returns. */
export interface CheckoutResult {
  checkout_id: string;
  /** Open this in a browser to pay. */
  checkout_url: string;
  purchase: CheckoutPurchase;
  usage?: Usage | null;
}
