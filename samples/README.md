# Sample recordings

Three short clips bundled with the SDK (as `samples` in `src/samples.ts`) so a first call needs
no recording of your own. Synthetic adult speech (Piper, public-domain LJSpeech voice), for
trying the API; not children's speech.

| File | Says | Use with |
|---|---|---|
| `word.ogg` | "ship red" | `lv.score(samples.word)` |
| `reading.ogg` | "The cat sat on the hat. It was a sunny day, so the cat went to sleep in the sun." (the passage has "mat") | `lv.read(samples.reading)` |
| `explanation.ogg` | an explanation of 23 + 18 using "tens", "regroup" and "because" | `lv.explain(samples.explanation)` |

After changing a clip, run `npm run gen:samples` to regenerate `src/samples.ts`.
