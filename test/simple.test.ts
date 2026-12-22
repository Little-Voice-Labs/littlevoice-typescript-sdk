// The simple calling styles: audio from a path, a URL or bytes; one-line positional calls; plain
// score option names (and their old aliases); and the bundled samples.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { APIError, LittleVoice, LittleVoiceError, samples, type ClientOptions } from "../src/index.js";

interface Seen {
  url: string;
  headers: IncomingMessage["headers"];
  form?: FormData;
}

let api: Server;
let files: Server;
let apiUrl: string;
let filesUrl: string;
let seen: Seen[] = [];
let apiReplies: number[] = [];
let downloads: Seen[] = [];
let dir: string;

const clip = new Uint8Array([79, 103, 103, 83, 1, 2, 3, 4]);
const MB = 1024 * 1024;

async function listen(handler: (req: IncomingMessage, res: ServerResponse) => void): Promise<[Server, string]> {
  const server = createServer(handler);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return [server, `http://127.0.0.1:${(server.address() as AddressInfo).port}`];
}

beforeAll(async () => {
  [api, apiUrl] = await listen(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks);
    const entry: Seen = { url: req.url!, headers: req.headers };
    if (raw.length) {
      entry.form = await new Request("http://x", {
        method: "POST",
        headers: { "content-type": req.headers["content-type"]! },
        body: raw,
      }).formData();
    }
    seen.push(entry);
    const status = apiReplies.shift() ?? 200;
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(status === 200 ? { ok: true } : { error: { code: "unavailable", message: "busy" } }));
  });
  // A different host (port) standing in for wherever the recordings live.
  [files, filesUrl] = await listen(async (req, res) => {
    downloads.push({ url: req.url!, headers: req.headers });
    const path = new URL(req.url!, "http://x").pathname;
    if (path === "/missing.wav") {
      res.writeHead(404).end("not found");
    } else if (path === "/redirect") {
      res.writeHead(302, { location: "/recordings/child%201.wav?sig=secret" }).end();
    } else if (path === "/huge-declared.wav") {
      res.writeHead(200, { "content-length": String(51 * MB) });
      res.end(); // the client gives up on the header alone
    } else if (path === "/huge-streamed.wav") {
      res.writeHead(200); // chunked, no length
      const chunk = Buffer.alloc(MB);
      let sent = 0;
      const pump = () => {
        while (sent < 52) {
          sent++;
          if (!res.write(chunk)) return void res.once("drain", pump);
        }
        res.end();
      };
      res.on("error", () => {});
      req.socket.on("close", () => (sent = 99));
      pump();
    } else if (path === "/") {
      res.writeHead(200).end(Buffer.from(clip));
    } else {
      res.writeHead(200, { "content-type": "audio/wav" }).end(Buffer.from(clip));
    }
  });
  dir = await mkdtemp(join(tmpdir(), "lv-sdk-test-"));
});

afterAll(async () => {
  for (const s of [api, files]) {
    s.closeAllConnections();
    s.close();
  }
  await rm(dir, { recursive: true, force: true });
});

beforeEach(() => {
  seen = [];
  apiReplies = [];
  downloads = [];
});

class TestClient extends LittleVoice {
  protected override sleep(): Promise<void> {
    return Promise.resolve();
  }
}

const client = (options: ClientOptions = {}) => new TestClient({ apiKey: "lv_test_secret", baseUrl: apiUrl, ...options });

async function sentAudio(i = 0): Promise<{ name: string; bytes: Uint8Array }> {
  const file = seen[i]!.form!.get("audio") as File;
  return { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
}

const sha1 = (b: Uint8Array) => createHash("sha1").update(b).digest("hex");

describe("audio from a path", () => {
  it("reads the file and sends its base name only", async () => {
    const path = join(dir, "ship.wav");
    await writeFile(path, clip);
    await client().phonemes(path);
    const { name, bytes } = await sentAudio();
    expect(name).toBe("ship.wav");
    expect(bytes).toEqual(clip);
  });

  it("accepts a file: URL, and an explicit filename wins", async () => {
    const path = join(dir, "red.wav");
    await writeFile(path, clip);
    await client().transcribe(pathToFileURL(path), { filename: "renamed.wav" });
    expect((await sentAudio()).name).toBe("renamed.wav");
    await client().transcribe(pathToFileURL(path));
    expect((await sentAudio(1)).name).toBe("red.wav");
  });

  it("raises LittleVoiceError for a missing file, before any request", async () => {
    await expect(client().phonemes(join(dir, "nope.wav"))).rejects.toThrow(LittleVoiceError);
    expect(seen).toHaveLength(0);
  });
});

describe("audio from a URL", () => {
  it("downloads it without the key or any Little Voice header, then uploads it", async () => {
    await client().score(`${filesUrl}/clips/ship.wav?token=abc#frag`, "ship");
    expect(downloads).toHaveLength(1);
    const h = downloads[0]!.headers;
    expect(h.authorization).toBeUndefined();
    expect(String(h["user-agent"] ?? "")).not.toMatch(/littlevoice/i);
    expect(Object.keys(h).filter((k) => /littlevoice|^lv-/i.test(k))).toEqual([]);
    expect(seen[0]!.headers.authorization).toBe("Bearer lv_test_secret");
    const { name, bytes } = await sentAudio();
    expect(name).toBe("ship.wav");
    expect(bytes).toEqual(clip);
  });

  it("is recognised case-insensitively, and as a URL object", async () => {
    await client().phonemes(`HTTP://${filesUrl.slice("http://".length)}/a.wav`);
    await client().phonemes(new URL(`${filesUrl}/b.wav`));
    expect(downloads.map((d) => d.url)).toEqual(["/a.wav", "/b.wav"]);
  });

  it("follows redirects and names the upload from the requested URL", async () => {
    await client().phonemes(`${filesUrl}/redirect`);
    expect(downloads.map((d) => d.url)).toEqual(["/redirect", "/recordings/child%201.wav?sig=secret"]);
    expect(downloads[1]!.headers.authorization).toBeUndefined();
    expect((await sentAudio()).name).toBe("redirect");
  });

  it('names the upload "audio" when the URL has no path, and an explicit filename wins', async () => {
    await client().phonemes(`${filesUrl}/`);
    expect((await sentAudio(0)).name).toBe("audio");
    await client().phonemes({ audio: `${filesUrl}/x.wav`, filename: "mine.wav" });
    expect((await sentAudio(1)).name).toBe("mine.wav");
  });

  it("raises LittleVoiceError (not APIError) on a non-2xx download, without the query", async () => {
    const err = await client().phonemes(`${filesUrl}/missing.wav?sig=secret`).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LittleVoiceError);
    expect(err).not.toBeInstanceOf(APIError);
    expect((err as Error).message).toBe(`Could not download audio from ${filesUrl}/missing.wav: HTTP 404`);
    expect(seen).toHaveLength(0);
  });

  it("refuses more than 50 MB, by Content-Length or while reading", async () => {
    for (const path of ["/huge-declared.wav", "/huge-streamed.wav"]) {
      const err = await client().phonemes(`${filesUrl}${path}`).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(LittleVoiceError);
      expect((err as Error).message).toMatch(/larger than 50 MB/);
    }
    expect(seen).toHaveLength(0);
  });

  it("downloads once, so retries resend the same bytes", async () => {
    apiReplies.push(503, 200);
    await client().read(`${filesUrl}/r.wav`, "The cat sat.");
    expect(downloads).toHaveLength(1);
    expect(seen).toHaveLength(2);
    expect((await sentAudio(1)).bytes).toEqual(clip);
  });
});

describe("one-line calls", () => {
  it("score(audio, text, options) splits score options from request options", async () => {
    apiReplies.push(503);
    await expect(client().score(clip, "ship red", { scores: true, pass_score: 70, maxRetries: 0 })).rejects.toThrow(APIError);
    expect(seen).toHaveLength(1); // maxRetries: 0 was honoured
    const form = seen[0]!.form!;
    expect([...form.keys()].sort()).toEqual(["audio", "gop_threshold", "mode", "text"]);
    expect(form.get("mode")).toBe("gop");
    expect(form.get("gop_threshold")).toBe("70");
  });

  it("score(audio, undefined, { expected_ipa }) works", async () => {
    await client().score(clip, undefined, { expected_ipa: "ʃɪp" });
    expect(seen[0]!.form!.get("expected_ipa")).toBe("ʃɪp");
    expect(seen[0]!.form!.has("text")).toBe(false);
  });

  it("read, explain, phonemes and transcribe take audio first", async () => {
    const lv = client();
    await lv.read(clip, "The cat sat.", { misread_threshold: 40, filename: "r.ogg" });
    await lv.explain(clip, { prompt: "Why?", key_terms: ["tens"], timeout: 5000 });
    await lv.phonemes(clip.buffer);
    await lv.transcribe(new Blob([clip]));
    expect(seen.map((s) => s.url)).toEqual(["/v1/read", "/v1/explain", "/v1/phonemes", "/v1/transcribe"]);
    expect(seen[0]!.form!.get("passage")).toBe("The cat sat.");
    expect(seen[0]!.form!.get("misread_threshold")).toBe("40");
    expect((await sentAudio(0)).name).toBe("r.ogg");
    expect(seen[1]!.form!.get("key_terms")).toBe('["tens"]');
    expect(seen[1]!.form!.has("timeout")).toBe(false);
  });

  it("still accepts the object form", async () => {
    await client().score({ audio: clip, text: "ship", mode: "gop" }, { maxRetries: 0 });
    expect(seen[0]!.form!.get("mode")).toBe("gop");
  });

  it("lets the object form's second argument add method options", async () => {
    await client().score(samples.word, { scores: true, maxRetries: 0 });
    await client().read({ audio: clip, passage: "x" }, { misread_threshold: 30 });
    expect(seen[0]!.form!.get("mode")).toBe("gop");
    expect(seen[0]!.form!.get("text")).toBe("ship red");
    expect(seen[0]!.form!.has("maxRetries")).toBe(false);
    expect(seen[1]!.form!.get("misread_threshold")).toBe("30");
  });

  it("rejects a non-string text or passage in the one-line form", async () => {
    // @ts-expect-error: options in the text position
    await expect(client().score(clip, { scores: true })).rejects.toThrow(TypeError);
    // @ts-expect-error
    await expect(client().read(clip, 5)).rejects.toThrow(TypeError);
    expect(seen).toHaveLength(0);
  });
});

describe("score option names", () => {
  async function wire(params: Record<string, unknown>) {
    seen = [];
    await client().score({ audio: clip, text: "ship", ...params });
    const form = seen[0]!.form!;
    return Object.fromEntries([...form.entries()].filter(([k]) => k !== "audio" && k !== "text"));
  }

  it("maps the new names to the same wire fields", async () => {
    expect(await wire({ scores: true })).toEqual({ mode: "gop" });
    expect(await wire({ scores: false })).toEqual({ mode: "match" });
    expect(await wire({ pass_score: 62.5 })).toEqual({ mode: "gop", gop_threshold: "62.5" });
    expect(await wire({ scores: true, pass_score: 70 })).toEqual({ mode: "gop", gop_threshold: "70" });
    expect(await wire({ allowed_errors: 1 })).toEqual({ tolerance: "1" });
    expect(await wire({})).toEqual({});
  });

  it("keeps the old names working, alone or agreeing with the new ones", async () => {
    expect(await wire({ mode: "gop", gop_threshold: 60 })).toEqual({ mode: "gop", gop_threshold: "60" });
    expect(await wire({ gop_threshold: 60 })).toEqual({ gop_threshold: "60" });
    expect(await wire({ tolerance: 2 })).toEqual({ tolerance: "2" });
    expect(await wire({ scores: true, mode: "gop" })).toEqual({ mode: "gop" });
    expect(await wire({ pass_score: 60, gop_threshold: 60 })).toEqual({ mode: "gop", gop_threshold: "60" });
    expect(await wire({ allowed_errors: 1, tolerance: 1 })).toEqual({ tolerance: "1" });
  });

  it("refuses conflicting values before sending anything", async () => {
    const lv = client();
    const bad: Record<string, unknown>[] = [
      { scores: true, mode: "match" },
      { scores: false, mode: "gop" },
      { pass_score: 60, scores: false },
      { pass_score: 60, mode: "match" },
      { pass_score: 60, gop_threshold: 70 },
      { allowed_errors: 1, tolerance: 2 },
      { pass_score: 0 },
      { pass_score: 101 },
      { allowed_errors: -1 },
      { allowed_errors: 1.5 },
    ];
    for (const params of bad) {
      await expect(lv.score({ audio: clip, text: "ship", ...params }), JSON.stringify(params)).rejects.toThrow(TypeError);
    }
    expect(seen).toHaveLength(0);
  });
});

describe("samples", () => {
  const committed = async (name: string) => sha1(await readFile(new URL(`../samples/${name}.ogg`, import.meta.url)));

  it("are the committed clips, byte for byte, with their text", async () => {
    expect(sha1(samples.word.audio)).toBe(await committed("word"));
    expect(sha1(samples.reading.audio)).toBe(await committed("reading"));
    expect(sha1(samples.explanation.audio)).toBe(await committed("explanation"));
    expect(sha1(samples.word.audio)).toBe("0317bd6dbc4d525479087f413bc9bf2867beae22");
    expect(samples.word).toMatchObject({ filename: "word.ogg", text: "ship red" });
    expect(samples.reading.filename).toBe("reading.ogg");
    expect(samples.reading.passage).toBe("The cat sat on the mat. It was a sunny day, so the cat went to sleep in the sun.");
    expect(samples.explanation).toMatchObject({
      filename: "explanation.ogg",
      prompt: "How did you solve 23 + 18?",
      key_terms: ["tens", "regroup", "because"],
    });
  });

  it("are valid params objects", async () => {
    const lv = client();
    await lv.score(samples.word);
    await lv.read(samples.reading);
    await lv.explain(samples.explanation);
    await lv.score({ ...samples.word, scores: true });
    await lv.score(samples.word.audio, samples.word.text);
    expect(seen[0]!.form!.get("text")).toBe("ship red");
    expect((await sentAudio(0)).name).toBe("word.ogg");
    expect(sha1((await sentAudio(0)).bytes)).toBe(sha1(samples.word.audio));
    expect((await sentAudio(1)).name).toBe("reading.ogg");
    expect(seen[2]!.form!.get("key_terms")).toBe('["tens","regroup","because"]');
    expect(seen[3]!.form!.get("mode")).toBe("gop");
    expect((await sentAudio(4)).name).toBe("audio");
  });

  const dist = new URL("../dist/index.js", import.meta.url);
  it.skipIf(!existsSync(dist))("are in the built package (run npm run build first)", async () => {
    const built = (await import(dist.href)) as typeof import("../src/index.js");
    expect(sha1(built.samples.word.audio)).toBe(await committed("word"));
    expect(sha1(built.samples.reading.audio)).toBe(await committed("reading"));
    expect(sha1(built.samples.explanation.audio)).toBe(await committed("explanation"));
    const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")) as { files: string[] };
    expect(pkg.files).toContain("dist");
  });
});
