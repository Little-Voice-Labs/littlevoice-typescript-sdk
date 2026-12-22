# Little Voice TypeScript SDK

The official TypeScript and Node.js client for the [Little Voice API](https://littlevoicelabs.com/developers):
speech scoring and reading assessment for children's voices.

```bash
npm install @littlevoice/sdk
```

Node 18 or later (it uses the built-in `fetch`). Keep API keys on your server: don't put them
in a browser or mobile app.

## Quickstart

```ts
import { LittleVoice } from "@littlevoice/sdk";
import { readFile } from "node:fs/promises";

const lv = new LittleVoice({ apiKey: process.env.LITTLEVOICE_API_KEY });

const result = await lv.score({
  audio: await readFile("ship.wav"),
  text: "ship",
  mode: "gop",
});

const ship = result.words[0];
console.log(ship.correct, ship.score);   // false 67
console.log(ship.phone_scores);          // [{ phone: "ʃ", score: 22 }, { phone: "ɪ", score: 91 }, ...]
console.log(ship.sounded_like);          // { "ʃ": "s" }
```

Results are the API's JSON, typed, with the API's field names (`words_correct_per_minute`,
`heard_ipa`, ...).

## Reading a passage

```ts
const reading = await lv.read({
  audio: await readFile("reading.webm"),
  passage: "The horse ran to the barn.",
});

console.log(reading.accuracy, reading.words_correct_per_minute);
for (const w of reading.words) {
  if (w.result !== "correct") console.log(w.word, w.result, w.said ?? "");
}
console.log(reading.insertions, reading.flags);
```

Each passage word comes back as `correct`, `substitution`, `omission`, `self_correction`,
`not_reached`, or `possible_misread` (the word model heard the word, but its sounds didn't
match).

## A child explaining their thinking

```ts
const explanation = await lv.explain({
  audio: await readFile("explanation.webm"),
  prompt: "How did you solve 23 + 18?",
  key_terms: ["tens", "regroup", "because"],
});
console.log(explanation.key_terms);
// [{ term: "tens", said: true, count: 2, times: [1.12, 4.8] }, { term: "regroup", said: false, count: 0, times: [] }, ...]

console.log(explanation.transcript);                  // the child's exact words, fillers and restarts included
console.log(explanation.timing.words_per_minute, explanation.timing.pauses);
console.log(explanation.fillers.count, explanation.self_corrections, explanation.low_confidence_words);
```

`explain` returns features, not scores: each word with its start and end (seconds) and a 0-1
`confidence` (null when unavailable), pauses longer than `pause_threshold_ms` (default 700),
fillers (`count_like_as_filler: true` also counts "like"), self-corrections (`repeat` or
`restart`), and where each key term was said. `prompt` is returned as `prompt` and is never used
for transcription. Up to 2 minutes of audio, and up to 50 key terms of at most 6 words each.

## All methods

| Method | Endpoint | What it does |
|---|---|---|
| `score({ audio, text \| expected_ipa, tolerance?, mode?, gop_threshold? })` | `POST /v1/score` | How a child said known words. `mode`: `"match"` (default) counts sound errors; `"gop"` adds a 0-100 score per word and sound. Up to 60 s. |
| `phonemes({ audio })` | `POST /v1/phonemes` | The sounds heard, in IPA, with timings. Up to 60 s. |
| `read({ audio, passage, misread_threshold? })` | `POST /v1/read` | A passage read aloud: per-word results, accuracy, words correct per minute. Up to 2 minutes. |
| `explain({ audio, prompt?, key_terms?, pause_threshold_ms?, count_like_as_filler? })` | `POST /v1/explain` | A child explaining their thinking: exact words with timings, pauses, fillers, self-corrections, key terms and word confidence. Up to 2 minutes. |
| `transcribe({ audio })` | `POST /v1/transcribe` | The words heard, transcribed freely. Up to 60 s. |
| `g2p(text)` | `GET /v1/g2p` | The sounds Little Voice expects for some text. |
| `health()` | `GET /healthz` | Service status (resolves with `status: "loading"` while the model loads). |

`audio` is a `Buffer`, `Uint8Array`, `ArrayBuffer` or `Blob`/`File`, in any common format (WAV,
FLAC, MP3, M4A, OGG, WebM). Pass `filename` to name the upload; otherwise a `File` keeps its own name and anything else is
sent as "audio". Only the last part of a name is sent, never its directories. Don't put student names or IDs
in file names or fields.

Every method takes an optional second argument `{ signal?, timeout?, maxRetries? }`.

## Configuration

```ts
const lv = new LittleVoice({
  apiKey: "lv_live_...",     // default: process.env.LITTLEVOICE_API_KEY
  baseUrl: "https://...",    // default: process.env.LITTLEVOICE_BASE_URL, then https://api.littlevoicelabs.com
  timeout: 300_000,          // ms per attempt (default 5 minutes: long readings plus a cold start)
  maxRetries: 2,             // default 2
  fetch: myFetch,            // optional custom fetch
});
```

`lv.apiKey` is the key the client sends (trimmed; a blank key means none), or `undefined`.

**Local server.** A Little Voice server running with Docker Compose needs no key:
`new LittleVoice({ baseUrl: "http://127.0.0.1:8080" })`.

## Errors and retries

Every error is a `LittleVoiceError`. Non-2xx responses throw an `APIError` (or a subclass) with
`status`, `code`, `message`, `docsUrl`, `retryAfter` (seconds) and `usage`:

| Class | When |
|---|---|
| `AuthenticationError` | 401: the key is missing, invalid or revoked |
| `InsufficientMinutesError` | 402: not enough minutes for this recording. Add minutes at `err.buyUrl`; **retrying won't help** |
| `PermissionDeniedError` | 403: the account is suspended |
| `RateLimitError` | 429: `code` is `rate_limited`, `too_many_concurrent` or `daily_passage_limit` |
| `APIError` | anything else, e.g. `audio_too_long`, `no_speech`, `word_service_unavailable` |
| `APIConnectionError` / `APITimeoutError` | no response / an attempt timed out |

The client retries (2 times by default) on connection errors, timeouts, 408, 502, 503, 504 and
429 `rate_limited` / `too_many_concurrent`, waiting `Retry-After` when the server sends it
(capped at 60 s) and otherwise backing off from 0.5 s. It never retries a 402 or a 429
`daily_passage_limit` (a free key's 10 passage reads a day; resets at midnight UTC). A call
that fails uses no minutes, so retrying is safe.

```ts
import { ErrorCodes, InsufficientMinutesError, RateLimitError } from "@littlevoice/sdk";

try {
  await lv.read({ audio, passage });
} catch (err) {
  if (err instanceof InsufficientMinutesError) showBuyMinutes(err.buyUrl);
  else if (err instanceof RateLimitError && err.code === ErrorCodes.DAILY_PASSAGE_LIMIT) tryAgainTomorrow();
  else throw err;
}
```

## Named values

Fields with a fixed set of values are plain strings, so a value a newer server adds never breaks
parsing. Compare them with these constants (and treat anything else as unknown); the result
types are built from them, so your editor suggests them too:

| Object | Values of |
|---|---|
| `ScoreModes` | `score({ mode })` and `ScoreResult.mode`: `MATCH`, `GOP` |
| `ReadWordResults` | `ReadWord.result`: `CORRECT`, `SUBSTITUTION`, `OMISSION`, `SELF_CORRECTION`, `NOT_REACHED`, `POSSIBLE_MISREAD` |
| `InsertionTypes` | `Insertion.type`: `INSERTION`, `REPETITION` |
| `ReadFlags` | `ReadResult.flags`, e.g. `NOISY_AUDIO`, `POSSIBLE_MISREAD`, `NO_TIMING` |
| `SelfCorrectionTypes` | `SelfCorrection.type` in `explain` results: `REPEAT`, `RESTART` |
| `ExplainFlags` | `ExplainResult.flags`: `NOISY_AUDIO`, `FORCED_CHUNK_CUT`, `NO_WORDS_RECOGNISED`, `CONFIDENCE_UNAVAILABLE` |
| `PhoneErrorTypes` | `PhoneError.type`: `SUBSTITUTION`, `DELETION`, `INSERTION` |
| `AlignmentOpTypes` | `AlignmentOp.type`: `MATCH` plus the three above |
| `HealthStatuses`, `WordServiceStatuses` | `Health.status` and `Health.word_service` |
| `ErrorCodes` | `APIError.code`, e.g. `NO_SPEECH`, `AUDIO_TOO_LONG`, `WORD_SERVICE_UNAVAILABLE` |

```ts
import { ReadFlags, ReadWordResults } from "@littlevoice/sdk";

const reading = await lv.read({ audio, passage });
for (const w of reading.words) {
  if (w.result === ReadWordResults.OMISSION) console.log(`${w.word} was skipped`);
}
if (reading.flags.includes(ReadFlags.NOISY_AUDIO)) console.log("Noisy recording: check it by ear.");
```

## Usage

Calls made with a key include `usage`: your tier, this call's billed seconds, rate and cost,
minutes used (`minutes_used_period` is `"lifetime"` on Free, `"calendar_month"` otherwise) and
remaining, and requests left this minute. Every plan is prepaid, Custom included, so
`minutes_remaining` is always a number; `next_expiry` (YYYY-MM-DD) appears on any tier when some
of your minutes have an expiry date. `rate_usd_per_minute` is the rate actually paid for the call
and can be a blended value such as `0.04333`. Errors carry `usage` too, as `err.usage`.

## Scores and teachers

Scoring responses include `notes`: *"Scores support a teacher's judgment; they are not a
diagnosis or placement decision."* Keep this message in any interface that shows Little Voice
scores to teachers or families. The terms of service require it.

## Development

```bash
npm install
npm test                 # unit tests against an in-process fake server
npm run typecheck
npm run build            # dist/: ESM, CommonJS and type declarations

# against a real server (e.g. local Docker Compose), plus read/transcribe/explain with the word service:
LITTLEVOICE_LIVE_BASE_URL=http://127.0.0.1:8080 LITTLEVOICE_LIVE_READ=1 npm test

npx tsx examples/quickstart.ts ship.wav "ship"
```
