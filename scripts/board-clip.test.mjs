import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ROOT } from "./build.mjs";
import { CLIPS } from "./board-clip.mjs";

test("T1664: npm run clip stops with the way forward before it films, when ffmpeg or its AV1 encoder is missing", t => {
  const dir = tempDir("sage-clip-", t), fake = join(dir, "ffmpeg");
  writeFileSync(fake, `#!/usr/bin/env node\nconsole.log(process.argv.includes("-version") ? "ffmpeg version 8.0 sample" : "Codec 'libsvtav1' is not recognized by FFmpeg.");\n`, { mode: 0o755 });
  const run = ffmpeg => spawnSync(process.execPath, [join(ROOT, "scripts/board-clip.mjs")], { encoding: "utf8", env: { ...process.env, FFMPEG: ffmpeg, BOARD_BROWSER_PATH: join(dir, "no-browser") } });
  for (const [ffmpeg, says] of [[join(dir, "none"), /^The film needs ffmpeg 6 or later\. Install it/], [fake, /^The clip needs an ffmpeg with the AV1 encoder libsvtav1/]]) {
    const { status, stdout, stderr } = run(ffmpeg);
    assert.equal(status, 1);
    assert.match(stderr, says);
    assert.equal(stdout, "", "nothing is filmed");
  }
});

const files = Object.entries(CLIPS).map(([name, clip]) => [name, Object.keys(clip.files)]);

test("T1664, T1665: each file of a clip is in docs/assets, and a moving one is at most 2.5 MB", () => {
  for (const name of files.flatMap(([, own]) => own)) {
    const { size } = statSync(join(ROOT, "docs/assets", name));
    assert.ok(size > 10_000 && size <= 2_500_000, `${name}: ${size} bytes`);
  }
});

test("T1665: npm run clip takes one name of a clip: --help and a refusal give each name with its files, and a refusal films nothing", () => {
  const run = (...args) => spawnSync(process.execPath, [join(ROOT, "scripts/board-clip.mjs"), ...args], { encoding: "utf8", env: { ...process.env, FFMPEG: "/no/ffmpeg" } });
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
  assert.match(run("tabs").stderr, /^The film needs ffmpeg/, "a true name passes the check of the name");
  assert.deepEqual(assets(), before);
});
