import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ROOT } from "./build.mjs";
import { FILMS } from "./board-clip-films.mjs";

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

test("T1664: each film has its files in docs/assets, and a clip is at most 2.5 MB", () => {
  for (const film of Object.keys(FILMS)) for (const theme of ["dark", "light"]) {
    const { size } = statSync(join(ROOT, `docs/assets/board-${film}-${theme}.${film === "still" ? "png" : "avif"}`));
    assert.ok(size > 10_000 && size <= 2_500_000, `${film} ${theme}: ${size} bytes`);
  }
});
