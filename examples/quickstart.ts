// Score a recording against the words the child was meant to say.
//
//   LITTLEVOICE_API_KEY=lv_test_... npx tsx examples/quickstart.ts ship.wav "ship"
//   LITTLEVOICE_BASE_URL=http://127.0.0.1:8080 npx tsx examples/quickstart.ts ship.wav "ship"   # local, no key
import { readFile } from "node:fs/promises";
import { APIError, LittleVoice } from "../src/index.js";

const [path, text] = process.argv.slice(2);
if (!path || !text) {
  console.error('usage: quickstart.ts <audio file> "<words>"');
  process.exit(2);
}

const lv = new LittleVoice();

try {
  const result = await lv.score({ audio: await readFile(path), text, mode: "gop" });
  console.log(`expected ${result.expected_ipa}, heard ${result.heard_ipa}`);
  for (const word of result.words) {
    const phones = (word.phone_scores ?? []).map((p) => `${p.phone}:${p.score}`).join(" ");
    console.log(`${word.word.padEnd(12)} ${String(word.score ?? "-").padStart(3)}  ${word.correct ? "correct" : "check"}  ${phones}`);
  }
  console.log(result.notes.join("\n"));
} catch (err) {
  if (err instanceof APIError) {
    console.error(`${err.status} ${err.code}: ${err.message}`);
    process.exit(1);
  }
  throw err;
}
