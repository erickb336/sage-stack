import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { deflateSync } from "node:zlib";
import { ROOT } from "./build.mjs";
import { CLIPS } from "./board-clip.mjs";
import { changedBox, readPng } from "./board-clip-webp.mjs";

test("T1664, T1681: npm run clip stops with the way forward before it films, when a WebP tool is missing", t => {
  const dir = tempDir("sage-clip-", t);
  const { status, stdout, stderr } = spawnSync(process.execPath, [join(ROOT, "scripts/board-clip.mjs")], { encoding: "utf8", env: { ...process.env, PATH: dir, BOARD_BROWSER_PATH: join(dir, "no-browser") } });
  assert.equal(status, 1);
  assert.match(stderr, /^The clip needs cwebp of libwebp on PATH\. Install it \(macOS: brew install webp,/);
  assert.equal(stdout, "", "nothing is filmed");
});

const files = Object.entries(CLIPS).map(([name, clip]) => [name, Object.keys(clip.files)]);

test("T1664, T1665: each file of a clip is in docs/assets", () => {
  for (const name of files.flatMap(([, own]) => own)) assert.ok(statSync(join(ROOT, "docs/assets", name)).size > 10_000, name);
});

function movingPictureProblem(bytes) {
  const text = (from, to) => bytes.toString("latin1", from, to);
  if (text(0, 4) !== "RIFF" || text(8, 16) !== "WEBPVP8X" || !(bytes[20] & 2)) return "is not an animated WebP";
  return bytes.length > 2_500_000 ? `has ${bytes.length} bytes, more than 2.5 MB` : null;
}

test("T1681: each moving picture of the README is an animated WebP of at most 2.5 MB, because an iPhone and Safari show an AVIF with one key frame slower with each frame", () => {
  const pictures = [...readFileSync(join(ROOT, "README.md"), "utf8").matchAll(/ (?:src|srcset)="(docs\/assets\/[^"]+)"/g)].map(m => m[1]).filter(name => !/\.(png|svg)$/.test(name));
  assert.equal(pictures.length, 4, "two clips, dark and light");
  for (const name of pictures) assert.equal(movingPictureProblem(readFileSync(join(ROOT, name))), null, name);

  const header = (text, size, flags = 0) => { const bytes = Buffer.alloc(size); bytes.write(text, "latin1"); bytes[20] = flags; return bytes; };
  assert.equal(movingPictureProblem(header("\0\0\0,ftypavis", 1000)), "is not an animated WebP", "an animated AVIF");
  assert.equal(movingPictureProblem(header("RIFF\0\0\0\0WEBPVP8X", 1000)), "is not an animated WebP", "a still WebP");
  assert.equal(movingPictureProblem(header("RIFF\0\0\0\0WEBPVP8X", 2_500_000, 2)), null);
  assert.equal(movingPictureProblem(header("RIFF\0\0\0\0WEBPVP8X", 2_500_001, 2)), "has 2500001 bytes, more than 2.5 MB");
});

test("T1665: npm run clip takes one name of a clip: --help and a refusal give each name with its files, and a refusal films nothing", () => {
  const run = (...args) => spawnSync(process.execPath, [join(ROOT, "scripts/board-clip.mjs"), ...args], { encoding: "utf8", env: { ...process.env, PATH: "/no/tools" } });
  const assets = () => readdirSync(join(ROOT, "docs/assets")).map(name => [name, statSync(join(ROOT, "docs/assets", name)).mtimeMs]), before = assets();
  const help = run("--help");
  assert.equal(help.status, 0);
  for (const [name, own] of files) assert.match(help.stdout, new RegExp(`^  ${name} +${own.join(", ")}$`, "m"));
  for (const [args, says] of [[["still"], 'There is no clip "still".'], [["constructor"], 'There is no clip "constructor".'], [["tabs", "story"], "Give one name at most."]]) {
    const { status, stdout, stderr } = run(...args);
    assert.equal(status, 1);
    assert.equal(stdout, "");
    assert.equal(stderr, `${says} The names are story and tabs.\n${help.stdout}`);
  }
  assert.match(run("tabs").stderr, /^The clip needs cwebp/, "a true name passes the check of the name");
  assert.deepEqual(assets(), before);
});

test("T1681: a frame of a clip holds each pixel that changed, also by one level of colour, so a slow fade leaves no old picture behind", () => {
  const width = 9, height = 10, colour = (x, y, i) => (x * 31 + y * 57 + i * 91 + x * y * 7) % 256;
  const png = change => {
    const pixel = (x, y, i) => x < 0 || y < 0 ? 0 : colour(x, y, i) ^ (change?.x === x && change.y === y ? 1 : 0);
    const near = (a, b, c) => [a, b, c].reduce((best, value) => Math.abs(a + b - c - value) < Math.abs(a + b - c - best) ? value : best);
    const rows = Array.from({ length: height }, (_, y) => [y % 5, ...Array.from({ length: width * 3 }, (_, at) => {
      const x = Math.floor(at / 3), i = at % 3, left = pixel(x - 1, y, i), up = pixel(x, y - 1, i);
      return pixel(x, y, i) - [0, left, up, (left + up) >> 1, near(left, up, pixel(x - 1, y - 1, i))][y % 5] & 255;
    })]);
    const chunk = (name, data) => { const head = Buffer.alloc(8); head.writeUInt32BE(data.length); head.write(name, 4); return Buffer.concat([head, data, Buffer.alloc(4)]); };
    return Buffer.concat([Buffer.alloc(8), chunk("IHDR", Buffer.from([0, 0, 0, width, 0, 0, 0, height, 8, 2, 0, 0, 0])), chunk("IDAT", deflateSync(Buffer.from(rows.flat())))]);
  };
  const first = readPng(png());
  assert.deepEqual(first.rows.map(row => [...row]), Array.from({ length: height }, (_, y) => Array.from({ length: width * 3 }, (_, at) => colour(Math.floor(at / 3), y, at % 3))), "the five filters of a PNG");
  assert.equal(changedBox(first, readPng(png())), null);
  assert.deepEqual(changedBox(first, readPng(png({ x: 5, y: 7 }))), { x: 4, y: 6, width: 2, height: 2 }, "a part starts at an even place, as WebP needs");
});
