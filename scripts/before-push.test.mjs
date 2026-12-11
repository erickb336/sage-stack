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

function project(t) {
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
  put(FILES);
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
  const run = () => {
    const env = { ...process.env, HOME: join(dir, "home"), TMPDIR: dir };
    const r = spawnSync(process.execPath, ["scripts/before-push.mjs"], { cwd: root, encoding: "utf8", env, timeout: 120_000 });
    return { status: r.status, out: r.stdout + r.stderr };
  };
  return { put, commit, run };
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
