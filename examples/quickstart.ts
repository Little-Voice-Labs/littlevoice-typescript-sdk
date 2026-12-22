// Score a recording against the words that were meant to be said.
//
//   npx tsx examples/quickstart.ts                      # the bundled sample ("ship red")
//   npx tsx examples/quickstart.ts ship.wav "ship"      # your own file (or an https:// URL)
//
// The key comes from LITTLEVOICE_API_KEY. For a local server with no key:
//   LITTLEVOICE_BASE_URL=http://127.0.0.1:8080 npx tsx examples/quickstart.ts
import { LittleVoice, samples } from "../src/index.js";

const [audio = samples.word.audio, text = samples.word.text] = process.argv.slice(2);
if (process.argv.length === 3) {
  console.error('usage: quickstart.ts [<audio file or URL> "<words>"]');
  process.exit(2);
}

const lv = new LittleVoice();
const result = await lv.score(audio, text, { scores: true });

for (const word of result.words) {
  const sounds = (word.phone_scores ?? []).map((p) => `${p.phone}:${p.score}`).join(" ");
  console.log(`${word.word.padEnd(12)} ${String(word.score ?? "-").padStart(3)}  ${word.correct ? "correct" : "check"}  ${sounds}`);
}
console.log(result.notes.join("\n"));
