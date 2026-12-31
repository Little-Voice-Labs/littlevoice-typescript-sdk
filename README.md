# Little Voice TypeScript SDK

Score how children say words, read passages aloud and explain their thinking, with the
[Little Voice API](https://littlevoicelabs.com/developers).

## Install

```bash
npm install github:Little-Voice-Labs/littlevoice-typescript-sdk
```

The package isn't on npm at the moment, so this installs it from GitHub (it needs git, and builds on
install). The import name is still `@littlevoice/sdk`.

Node 18 or later. Keep your API key on your server, never in a browser or mobile app.

## Get an API key

1. Sign up at **[littlevoicelabs.com/signup](https://littlevoicelabs.com/signup)** with your work
   email (personal addresses like Gmail aren't accepted). We email you a 6-digit code to confirm it.
2. Your account starts with **30 free minutes** of audio, every endpoint included.
3. On your [dashboard](https://littlevoicelabs.com/dashboard), under **API keys**, name a key and
   click **Create key**. Copy it straight away: it's shown only once.
4. Put it in your server's environment:

   ```bash
   export LITTLEVOICE_API_KEY=lv_live_...
   ```

Already have an account? [Sign in](https://littlevoicelabs.com/signin). Need more minutes?
[Contact us](https://littlevoicelabs.com/contact). If a call is made without a key, the error
message says where to get one.

## Quickstart

```ts
import { LittleVoice, samples } from "@littlevoice/sdk";

const lv = new LittleVoice(); // key from LITTLEVOICE_API_KEY

const result = await lv.score(samples.word, { scores: true });
console.log(result.words.map((w) => `${w.word} ${w.score}`)); // ["ship 100", "red 100"]
```

With your own recording: `await lv.score("ship.wav", "ship", { scores: true })`.

`samples` are three bundled clips (a word pair, a passage, an explanation) so the first call
needs no recording. Synthetic adult speech (Piper, public-domain LJSpeech voice), for trying
the API; not children's speech.

## What you can call

```ts
// How words were said: right or wrong per word, 0-100 per word and sound
await lv.score("ship.wav", "ship", { scores: true });
// → { words: [{ word: "ship", correct: false, score: 67, phone_scores: [{ phone: "ʃ", score: 22 }, ...], sounded_like: { "ʃ": "s" } }] }

// A passage read aloud
await lv.read(samples.reading); // or lv.read("reading.webm", "The cat sat on the mat. ...")
// → { accuracy: 0.95, words_correct_per_minute: ..., words: [..., { word: "mat.", result: "substitution", said: "hat" }, ...] }

// A child explaining their thinking: features, not scores
await lv.explain(samples.explanation); // or lv.explain("why.webm", { prompt, key_terms: ["tens"] })
// → { transcript: "...", key_terms: [{ term: "tens", said: true, count: 2, times: [1.12, 4.8] }, ...], timing, fillers, ... }

await lv.phonemes("ship.wav");   // → { heard_ipa: "ʃɪp", symbols: [{ symbol: "ʃ", start: 0.31, end: 0.42 }, ...] }
await lv.transcribe("clip.wav"); // → { text: "the cat sat on the hat ...", chunks: [...] }
await lv.g2p("ship red");        // → { expected_ipa: "ʃɪp ɹɛd", words: [...] }: the sounds Little Voice expects
await lv.usage();                // → { minutes_remaining: 25.8, minutes_used: 4.2, tier: "free", ... }
```

Audio can be a file path, an `https://` URL, or bytes (`Buffer`, `Uint8Array`, `ArrayBuffer`,
`Blob`/`File`).

**Scores support a teacher's judgment; they are not a diagnosis or placement decision.** Scoring
responses include this in `notes`. Keep it in any interface that shows Little Voice scores to
teachers or families: the terms of service require it.

## Reference

### Audio

Every audio method (`score`, `read`, `explain`, `phonemes`, `transcribe`) takes:

- **a file path** (Node only; the file is read when you call),
- **an `http://` or `https://` URL**, as a string or `URL`. The SDK downloads it first, following
  redirects, and never sends your key or any Little Voice header to that host. A non-2xx answer
  throws a `LittleVoiceError` (`Could not download audio from …: HTTP 404`); recordings over
  50 MB are refused. The download uses the client's timeout, isn't retried, and happens once, so
  API retries resend the same bytes,
- **bytes**: a `Buffer`, `Uint8Array`, `ArrayBuffer` or `Blob`/`File`.

Any common format works (WAV, FLAC, MP3, M4A, OGG, WebM). The upload is named by the `filename`
option, else a `File`'s own name, the path's or URL's last part, or "audio". Only the last part
of a name is sent, never its directories. **Don't put student names or IDs in file names or
fields.**

### Methods and options

Each method has a one-line form, `(audio, text-or-passage, options)`, and an object form,
`({ audio, ...options }, options?)`; `samples.word`, `samples.reading` and
`samples.explanation` are ready-made objects for the second, so `lv.score(samples.word, { scores: true })` works.

| Method | Endpoint | Options |
|---|---|---|
| `score(audio, text, options?)` | `POST /v1/score` | `expected_ipa` (IPA for made-up words; overrides the lookup from `text`; pass `text` as `undefined`), `scores` (add a 0-100 score per word and sound, and `sounded_like`; default false), `pass_score` (with scores: a word is correct at this score or above, more than 0 and at most 100, default 50; turns `scores` on), `allowed_errors` (without scores: sound errors allowed per word before it's marked wrong, default 0), `filename`. Up to 60 s. |
| `read(audio, passage, options?)` | `POST /v1/read` | `misread_threshold` (0-100: a word the word model calls correct but scores below this is flagged `possible_misread`), `filename`. Up to 2 minutes. |
| `explain(audio, options?)` | `POST /v1/explain` | `prompt` (the question asked, at most 2000 characters; returned as `prompt`, never used for transcription), `key_terms` (up to 50 words or phrases of at most 6 words each), `pause_threshold_ms` (200-5000, default 700), `count_like_as_filler` (default false), `filename`. Up to 2 minutes. |
| `phonemes(audio, options?)` | `POST /v1/phonemes` | `filename`. The sounds heard, in IPA, with timings. Up to 60 s. |
| `transcribe(audio, options?)` | `POST /v1/transcribe` | `filename`. The words heard, transcribed freely. Up to 60 s. |
| `g2p(text, options?)` | `GET /v1/g2p` | The sounds Little Voice expects for some text. |
| `usage(options?)` | `GET /v1/usage` | Your account's minutes used and remaining, tier and request limits: the [`usage`](#usage) block on its own. Uses no minutes and works with none left; counts as one request toward your per-minute limit. |
| `health(options?)` | `GET /healthz` | Service status (resolves with `status: "loading"` while the model loads). |
| `warmup(options?)` | `POST /v1/warmup?source=sdk` | Starts the word model (used by `read`, `transcribe` and `explain`) so the first of those calls doesn't wait for a cold start. Returns at once with `status` (`WarmupStatuses`: `"warming"`, `"warm"` or `"skipped"`); needs no key and uses no minutes. Call it when a user is about to record. Too many from one address throw `RateLimitError` at once (not retried). |
| `pricing(options?)` | `GET /v1/pricing` | Public prices: the packs on sale (`code`, `name`, `minutes`, `price_usd`, `rate_usd_per_minute`, ...), the free minutes, billing by the second and when minutes expire. Needs no key. |
| `offers(options?)` | `GET /v1/offers` | Your account's private custom offers that can be bought now (`id`, `name`, `minutes`, `price_usd`, `last_buy_on`). |
| `purchases(options?)` | `GET /v1/purchases` | Your recent purchases, newest first (up to 20), with `status` (`PurchaseStatuses`) and `paid_at`. |
| `checkout({ pack } \| { offer }, options?)` | `POST /v1/checkout` | Starts a checkout for one pack (a `code` from `pricing()`) or one of your custom offers (an `id` from `offers()`); give exactly one. Returns `checkout_id`, `checkout_url` and `purchase`. Open `checkout_url` in a browser to pay; the minutes are added once payment clears (see `purchases()`; a bank transfer shows `payment_pending` until then). **Never retried**, whatever the error or `maxRetries`, so a failure can't open a second checkout. |

Every method also takes the request options `{ signal?, timeout?, maxRetries? }`, mixed into its
last argument.

Old score option names still work: `mode: "gop"` / `"match"` (= `scores: true` / `false`),
`gop_threshold` (= `pass_score`, without turning scores on) and `tolerance` (= `allowed_errors`).
Giving an old and a new name with different values throws a `TypeError`, as does `pass_score`
with `scores: false`.

**score** returns per-word `correct`, `expected`, `heard` and sound `errors`; with scores, also
`score`, `phone_scores`, `sounded_like` and `mean_score`. `result.mode` is `"gop"` with scores,
`"match"` without.

**read** returns each passage word as `correct`, `substitution`, `omission`, `self_correction`,
`not_reached` or `possible_misread` (the word model heard the word, but its sounds didn't match),
plus `accuracy`, `words_correct_per_minute`, `insertions` and `flags`. `passage` is the passage as
sent, punctuation included; `words` has one entry per word of it, in order.

**explain** returns features, not scores: the `transcript` (fillers and restarts included), each
word with its start and end (seconds) and a 0-1 `confidence` (null when unavailable), pauses
(`timing.pauses`, `timing.words_per_minute`), `fillers`, `self_corrections` (`repeat` or
`restart`), `low_confidence_words`, and where each key term was said.

**Buying minutes.** Money and rates (`price_usd`, `rate_usd_per_minute`, `rate_cents_per_minute`)
are decimal strings such as `"10.00"` and `"0.045"`, never floats.

```ts
const { packs } = await lv.pricing();          // no key needed
const { checkout_url } = await lv.checkout({ pack: packs[0].code });
// send the customer to checkout_url; later:
const { purchases } = await lv.purchases();    // → [{ name: "Starter", status: "paid", ... }]
```

Results are the API's JSON, typed, with the API's field names (`words_correct_per_minute`,
`heard_ipa`, ...).

### Configuration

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

### Errors and retries

Every error is a `LittleVoiceError`. Non-2xx responses throw an `APIError` (or a subclass) with
`status`, `code`, `message`, `docsUrl`, `retryAfter` (seconds) and `usage`:

| Class | When |
|---|---|
| `AuthenticationError` | 401: the key is missing, invalid or revoked |
| `InsufficientMinutesError` | 402: not enough minutes for this recording. Add minutes at `err.buyUrl`; **retrying won't help** |
| `PermissionDeniedError` | 403: the account is suspended |
| `RateLimitError` | 429: `code` is `rate_limited`, `too_many_concurrent` or `daily_passage_limit` |
| `APIError` | anything else, e.g. `audio_too_long`, `no_speech`, `word_service_unavailable`, and from `checkout()`: `unknown_pack`, `unknown_offer`, `billing_unavailable` (503: buying minutes isn't available) |
| `APIConnectionError` / `APITimeoutError` | no response / an attempt timed out |

Bad arguments (a missing `text`, conflicting options) throw a `TypeError` before anything is sent.

The client retries (2 times by default) on connection errors, timeouts, 408, 502, 503, 504 and
429 `rate_limited` / `too_many_concurrent`, waiting `Retry-After` when the server sends it
(capped at 60 s) and otherwise backing off from 0.5 s. It never retries a 402 or a 429
`daily_passage_limit` (a free key's 10 passage reads a day; resets at midnight UTC). A call
that fails uses no minutes, so retrying is safe. `checkout()` is the exception: it is never
retried, so a failure can't open a second checkout.

```ts
import { ErrorCodes, InsufficientMinutesError, RateLimitError } from "@littlevoice/sdk";

try {
  await lv.read(audio, passage);
} catch (err) {
  if (err instanceof InsufficientMinutesError) showBuyMinutes(err.buyUrl);
  else if (err instanceof RateLimitError && err.code === ErrorCodes.DAILY_PASSAGE_LIMIT) tryAgainTomorrow();
  else throw err;
}
```

### Usage

Calls made with a key include `usage`: your tier, this call's billed seconds, rate and cost,
minutes used (`minutes_used_period` is `"lifetime"` on Free, `"calendar_month"` otherwise) and
remaining, and requests left this minute. Every plan is prepaid, Custom included, so
`minutes_remaining` is always a number; `next_expiry` (YYYY-MM-DD) appears on any tier when some
of your minutes have an expiry date. `rate_usd_per_minute` is the rate actually paid for the call
and can be a blended value such as `0.04333`. Errors carry `usage` too, as `err.usage`.

To check without scoring anything, call `usage()`: `(await lv.usage()).minutes_remaining`.

### Named values

Fields with a fixed set of values are plain strings, so a value a newer server adds never breaks
parsing. Compare them with these constants (and treat anything else as unknown); the result
types are built from them, so your editor suggests them too:

| Object | Values of |
|---|---|
| `ReadWordResults` | `ReadWord.result`: `CORRECT`, `SUBSTITUTION`, `OMISSION`, `SELF_CORRECTION`, `NOT_REACHED`, `POSSIBLE_MISREAD` |
| `InsertionTypes` | `Insertion.type`: `INSERTION`, `REPETITION` |
| `ReadFlags` | `ReadResult.flags`, e.g. `NOISY_AUDIO`, `POSSIBLE_MISREAD`, `NO_TIMING` |
| `SelfCorrectionTypes` | `SelfCorrection.type` in `explain` results: `REPEAT`, `RESTART` |
| `ExplainFlags` | `ExplainResult.flags`: `NOISY_AUDIO`, `FORCED_CHUNK_CUT`, `NO_WORDS_RECOGNISED`, `CONFIDENCE_UNAVAILABLE` |
| `PhoneErrorTypes` | `PhoneError.type`: `SUBSTITUTION`, `DELETION`, `INSERTION` |
| `AlignmentOpTypes` | `AlignmentOp.type`: `MATCH` plus the three above |
| `ScoreModes` | `ScoreResult.mode` (and the old `mode` option): `MATCH`, `GOP` |
| `HealthStatuses`, `WordServiceStatuses` | `Health.status` and `Health.word_service` |
| `WarmupStatuses` | `WarmupResult.status`: `WARMING`, `WARM`, `SKIPPED` |
| `PurchaseStatuses` | `Purchase.status`: `OPEN`, `PAYMENT_PENDING`, `PAID`, `FAILED`, `EXPIRED` |
| `ErrorCodes` | `APIError.code`, e.g. `NO_SPEECH`, `AUDIO_TOO_LONG`, `WORD_SERVICE_UNAVAILABLE`, `BILLING_UNAVAILABLE`, `PRICING_UNAVAILABLE`, `UNKNOWN_PACK`, `UNKNOWN_OFFER`, `INVALID_REQUEST` |

```ts
import { ReadFlags, ReadWordResults } from "@littlevoice/sdk";

const reading = await lv.read(audio, passage);
for (const w of reading.words) {
  if (w.result === ReadWordResults.OMISSION) console.log(`${w.word} was skipped`);
}
if (reading.flags.includes(ReadFlags.NOISY_AUDIO)) console.log("Noisy recording: check it by ear.");
```

### Development

```bash
npm install
npm test                 # unit tests against an in-process fake server
npm run typecheck
npm run build            # dist/: ESM, CommonJS and type declarations
npm run gen:samples      # regenerate src/samples.ts after changing samples/*.ogg

# against a real server, using the bundled samples (add LITTLEVOICE_LIVE_READ=1 for read, transcribe and explain):
LITTLEVOICE_LIVE_BASE_URL=http://127.0.0.1:8080 npm test

npx tsx examples/quickstart.ts                  # scores the bundled sample
npx tsx examples/quickstart.ts ship.wav "ship"  # your own file
```

## License

MIT. See [LICENSE](LICENSE).
