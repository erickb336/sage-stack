import "./test-env.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

const GUIDE = "Run the size check before a push.\nA test reads this line when the old phrase holds.\n";
const FILES = {
  ".github/workflows/check.yml": "jobs:\n  test:\n    strategy:\n      matrix:\n        shard: [1, 2, 3]\n",
  "scripts/build.mjs": "",
  "scripts/check.mjs": "import { statSync } from \"node:fs\";\nif (statSync(\"docs/guide.md\").size > 200) { console.error(\"✗ docs/guide.md is over its limit of 200 bytes\"); process.exit(1); }\n",
  "scripts/browser-prerequisite.mjs": "process.exit(1);\n",
  "scripts/file-events.mjs": "process.exit(11);\n",
  "scripts/fixtures/quiet-board.mjs": "export const quietBoard = () => {};\n",
  "lib/board.mjs": "export const board = () => \"board\";\n",
  "scripts/board-words.test.mjs": "import { test } from \"node:test\";\nimport { board } from \"../lib/board.mjs\";\ntest(\"a test that only names the fixture\", () => board(\"./fixtures/quiet-board.mjs\"));\n",
  "scripts/board-watch.test.mjs": "import { test } from \"node:test\";\nimport assert from \"node:assert/strict\";\nimport { board } from \"../lib/board.mjs\";\nimport { quietBoard } from \"./fixtures/quiet-board.mjs\";\ntest(\"a stand-in for a board test that waits for native file events\", () => assert.equal(board(), \"board\"));\n",
  "docs/guide.md": GUIDE,
  "lib/sum.mjs": "export const sum = (a, b) => a + b;\n",
  "lib/shard.mjs": "export const part = () => process.env.TEST_SHARD;\n",
  "scripts/publication-env.test.mjs": "import { test } from \"node:test\";\nimport assert from \"node:assert/strict\";\nimport { readFileSync } from \"node:fs\";\ntest(\"the guide\", () => assert.match(readFileSync(\"docs/\" + \"guide\" + \".md\", \"utf8\"), /when the old phrase holds/));\n",
  "scripts/sum.test.mjs": "import { test } from \"node:test\";\nimport assert from \"node:assert/strict\";\nimport { sum } from \"../lib/sum.mjs\";\ntest(\"sum\", () => assert.equal(sum(1, 2), 3));\n",
  "scripts/shard.test.mjs": "import { test } from \"node:test\";\nimport assert from \"node:assert/strict\";\nimport { part } from \"../lib/shard.mjs\";\ntest(\"a stand-in run that inherits CI's TEST_SHARD\", () => assert.equal(part(), undefined));\n",
  "scripts/other.test.mjs": "import { test } from \"node:test\";\ntest(\"fails whenever it runs\", () => { throw new Error(\"other ran\"); });\n",
  "scripts/sum-browser.test.mjs": "import \"../lib/sum.mjs\";\nthrow new Error(\"Browser prerequisite: completion marker missing\");\n",
  "scripts/big-tests.mjs": "import assert from \"node:assert/strict\";\nimport { splitTest } from \"./test-split.mjs\";\nconst test = splitTest(2, globalThis.BIG_PART);\ntest(\"sum in part 1\", async () => assert.equal((await import(\"../lib/sum.mjs\")).sum(1, 2), 3));\ntest(\"part 2 fails whenever it runs\", () => { throw new Error(\"part 2 ran\"); });\ntest(\"a test of part 1 that reads no changed file fails whenever it runs\", () => { throw new Error(\"it ran\"); });\n",
  "scripts/big-1.test.mjs": "globalThis.BIG_PART = 1;\nawait import(\"./big-tests.mjs\");\n",
  "scripts/big-2.test.mjs": "globalThis.BIG_PART = 2;\nawait import(\"./big-tests.mjs\");\n",
};

function project(t, base = {}) {
  const dir = mkdtempSync(join(tmpdir(), "sage-before-push-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "project");
  const put = (files) => {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      writeFileSync(join(root, name), text);
    }
  };
  mkdirSync(join(root, "scripts"), { recursive: true });
  for (const name of ["before-push.mjs", "test-commands.mjs", "test-list.mjs", "test-split.mjs"]) copyFileSync(join(import.meta.dirname, name), join(root, "scripts", name));
  put({ ...FILES, ...base });
  const git = (...args) => execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { encoding: "utf8" });
  git("init", "-q", "-b", "main");
  const commit = (files) => {
    put(files);
    git("add", "-A");
    git("commit", "-q", "-m", "change");
  };
  commit({});
  git("update-ref", "refs/remotes/origin/main", "main");
  git("checkout", "-q", "-b", "work");
  const run = (...args) => {
    const env = { ...process.env, HOME: join(dir, "home"), TMPDIR: dir };
    const r = spawnSync(process.execPath, ["scripts/before-push.mjs", ...args], { cwd: root, encoding: "utf8", env, timeout: 120_000 });
    return { status: r.status, out: r.stdout + r.stderr };
  };
  return { put, commit, run, git };
}

test("a change that keeps every test green passes, and runs only the tests that name the changed file", (t) => {
  const p = project(t);
  p.commit({ "lib/sum.mjs": "export const sum = (a, b) => b + a;\n" });
  const { status, out } = p.run();
  assert.equal(status, 0, out);
  assert.match(out, /^✔ npm run build/m);
  assert.match(out, /^✔ npm run check/m);
  assert.match(out, /^✔ scripts\/sum\.test\.mjs \([\d.]+ s\): names lib\/sum\.mjs$/m);
  assert.match(out, /^✔ scripts\/big-1\.test\.mjs .*: names lib\/sum\.mjs, in 1 of its tests$/m, "of a split body, only the test that names the file runs");
  assert.doesNotMatch(out, /other\.test\.mjs|publication-env\.test\.mjs|shard\.test\.mjs|big-2\.test\.mjs/, "a test that reads no changed file does not run, nor a part file whose tests do not read it");
  assert.match(out, /^PASS/m);
});

test("F-T1330-2: a reworded text fails the test whose regex reads the removed phrase, although the test never names the file and runs in the static job", (t) => {
  const p = project(t);
  p.commit({ "docs/guide.md": GUIDE.replace("when the old phrase holds", "when the new wording holds") });
  const { status, out } = p.run();
  assert.equal(status, 1, out);
  assert.match(out, /^✖ scripts\/publication-env\.test\.mjs \([\d.]+ s\): reads "when the old phrase holds", which docs\/guide\.md no longer has$/m);
  assert.match(out, /^FAIL/m);
});

test("F-T1377-1: a text over a size limit of the check fails before a push", (t) => {
  const p = project(t);
  p.commit({ "docs/guide.md": GUIDE + "x".repeat(200) });
  const { status, out } = p.run();
  assert.equal(status, 1, out);
  assert.match(out, /^✖ npm run check/m);
  assert.match(out, /docs\/guide\.md is over its limit of 200 bytes/);
});

test("F-T1317-5: a selected test runs with the TEST_SHARD of its CI part, so a test that breaks under CI's sharding fails here too", (t) => {
  const p = project(t);
  p.commit({ "lib/shard.mjs": "export const part = () => process.env.TEST_SHARD;\nexport const parts = 3;\n" });
  const { status, out } = p.run();
  assert.equal(status, 1, out);
  assert.match(out, /^✖ scripts\/shard\.test\.mjs .*: names lib\/shard\.mjs$/m);
});

test("a change that no commit holds fails, because a push would not carry what the run tested", (t) => {
  const p = project(t);
  p.put({ "lib/sum.mjs": "export const sum = (a, b) => b + a;\n" });
  const { status, out } = p.run();
  assert.equal(status, 1, out);
  assert.match(out, /^✔ scripts\/sum\.test\.mjs/m, "the run tests the working tree");
  assert.match(out, /^✖ no commit holds 1 of the changes \(git status\)/m);
});

test("a selected browser test that stops on the missing pinned browser is listed as skipped, and does not fail the run", (t) => {
  const p = project(t);
  p.commit({ "lib/sum.mjs": "export const sum = (a, b) => b + a;\n" });
  const { status, out } = p.run();
  assert.equal(status, 0, out);
  assert.match(out, /^- scripts\/sum-browser\.test\.mjs: skipped, no pinned browser/m);
});

test("F-T1434-3: where native file events are off, a selected test that watches real folders is listed as skipped with one line, and the others run", (t) => {
  const p = project(t);
  p.commit({ "lib/board.mjs": "export const board = () => \"bo\" + \"ard\";\n", "lib/sum.mjs": "export const sum = (a, b) => b + a;\n" });
  const { status, out } = p.run();
  assert.equal(status, 0, out);
  assert.match(out, /^- native file events are off here: this run skips the test files that watch real folders, and CI runs them: scripts\/board-watch\.test\.mjs$/m);
  assert.doesNotMatch(out, /^. scripts\/board-watch\.test\.mjs \(/m, "the watcher file does not run");
  assert.match(out, /^✔ scripts\/sum\.test\.mjs /m, "a test that watches nothing still runs");
  assert.match(out, /^✔ scripts\/board-words\.test\.mjs /m, "a test that names the fixture in a text, and does not import it, still runs");
});

test("F-T1434-3: where native file events arrive, a test that watches real folders runs, and no line says that events are off", (t) => {
  const p = project(t, { "scripts/file-events.mjs": "process.exit(0);\n" });
  p.commit({ "lib/board.mjs": "export const board = () => \"bo\" + \"ard\";\n" });
  const { status, out } = p.run();
  assert.equal(status, 0, out);
  assert.match(out, /^✔ scripts\/board-watch\.test\.mjs \([\d.]+ s\): names lib\/board\.mjs$/m);
  assert.doesNotMatch(out, /file events are off/);
});

test("F-T1534-4, F-T1534-6: a probe that gives no answer (its 30 s limit or an error, such as a throw) does not count as events off: the test files that watch real folders run, and one line says why", (t) => {
  const p = project(t, { "scripts/file-events.mjs": "import { mkdtempSync } from \"node:fs\";\nmkdtempSync(\"/no-such-folder/file-events-\");\n" });
  p.commit({ "lib/board.mjs": "export const board = () => \"bo\" + \"ard\";\n" });
  const { status, out } = p.run();
  assert.equal(status, 0, out);
  assert.match(out, /^- the file event probe \(scripts\/file-events\.mjs\) gave no answer \(its 30 s limit or an error\), so this run runs the test files that watch real folders: scripts\/board-watch\.test\.mjs$/m);
  assert.match(out, /^✔ scripts\/board-watch\.test\.mjs \(/m);
  assert.doesNotMatch(out, /file events are off/);
});

test("F-T1534-3: only a test that imports the board's quiet-board fixture watches real folders; a test that imports another file of that name runs where events are off", (t) => {
  const p = project(t, {
    "lib/quiet-board.mjs": "export const quiet = () => \"quiet\";\n",
    "scripts/quiet-words.test.mjs": "import { test } from \"node:test\";\nimport { board } from \"../lib/board.mjs\";\nimport { quiet } from \"../lib/quiet-board.mjs\";\ntest(\"a test that imports a library file named quiet-board.mjs\", () => [board(), quiet()]);\n",
  });
  p.commit({ "lib/board.mjs": "export const board = () => \"bo\" + \"ard\";\n" });
  const { status, out } = p.run();
  assert.equal(status, 0, out);
  assert.match(out, /^- native file events are off here: this run skips the test files that watch real folders, and CI runs them: scripts\/board-watch\.test\.mjs$/m);
  assert.match(out, /^✔ scripts\/quiet-words\.test\.mjs \(/m);
});

const WATCH_THAT_HEARS_NOTHING_AND_BLOCKS_ON_CLOSE = `data:text/javascript,${encodeURIComponent([
  "import fs from \"node:fs\"; import { EventEmitter } from \"node:events\"; import { syncBuiltinESMExports } from \"node:module\";",
  "fs.watch = () => Object.assign(new EventEmitter(), { close() { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60_000); } });",
  "syncBuiltinESMExports();",
].join("\n"))}`;

test("F-T1534-1: where no file event arrives and closing a watcher blocks (an agent's sandbox), the probe says so after its 5 s wait and ends", () => {
  const nineTimesTheWaitAndBelowTheBlock = 45_000;
  const r = spawnSync(process.execPath, ["--import", WATCH_THAT_HEARS_NOTHING_AND_BLOCKS_ON_CLOSE, join(import.meta.dirname, "file-events.mjs")], { encoding: "utf8", timeout: nineTimesTheWaitAndBelowTheBlock });
  assert.deepEqual([r.status, r.signal, r.stdout], [11, null, "no native file event in 5 s\n"], r.stderr);
});

test("F-T1409-1: a test file that the branch changed runs, also when it names no changed file, and a changed part file runs whole", (t) => {
  const p = project(t);
  p.commit({
    "scripts/other.test.mjs": FILES["scripts/other.test.mjs"] + "test(\"a new test of old code\", () => {});\n",
    "scripts/big-2.test.mjs": FILES["scripts/big-2.test.mjs"] + "\n",
  });
  const { status, out } = p.run();
  assert.equal(status, 1, out);
  assert.match(out, /^✖ scripts\/other\.test\.mjs \([\d.]+ s\): changed on this branch$/m);
  assert.match(out, /^✖ scripts\/big-2\.test\.mjs \([\d.]+ s\): changed on this branch$/m);
  assert.doesNotMatch(out, /big-1\.test\.mjs|sum\.test\.mjs/, "a test file that the branch did not change and that reads no change does not run");
});

test("F-T1409-3: a changed file with a non-ASCII name picks the tests that name it and the tests that read its removed phrases", (t) => {
  const p = project(t, {
    "docs/café.md": "Read this page before a push.\nA test reads this line when the cafe phrase holds.\n",
    "scripts/cafe-name.test.mjs": "import { test } from \"node:test\";\nimport { readFileSync } from \"node:fs\";\ntest(\"the page\", () => readFileSync(\"docs/café.md\", \"utf8\"));\n",
    "scripts/cafe-phrase.test.mjs": "import { test } from \"node:test\";\nimport assert from \"node:assert/strict\";\nimport { readFileSync } from \"node:fs\";\ntest(\"the page\", () => assert.match(readFileSync(\"docs/caf\\u00e9.md\", \"utf8\"), /when the cafe phrase holds/));\n",
  });
  p.commit({ "docs/café.md": "Read this page before a push.\nA test reads this line when the new wording holds.\n" });
  const { status, out } = p.run();
  assert.equal(status, 1, out);
  assert.match(out, /^✔ scripts\/cafe-name\.test\.mjs \([\d.]+ s\): names docs\/café\.md$/m);
  assert.match(out, /^✖ scripts\/cafe-phrase\.test\.mjs \([\d.]+ s\): reads "when the cafe phrase holds", which docs\/café\.md no longer has$/m);
});

test("F-T1409-4: with no origin/main and no --base, the run ends with one line that names the next step, not a stack trace", (t) => {
  const p = project(t);
  p.git("update-ref", "-d", "refs/remotes/origin/main");
  for (const args of [[], ["--list"]]) {
    const { status, out } = p.run(...args);
    assert.equal(status, 1, out);
    assert.equal(out, "✖ no merge base with origin/main: run git fetch origin, or pass --base <commit>\n");
  }
});
