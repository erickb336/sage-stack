import { tempDir } from "./test-env.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { testFiles, unrunTestFiles } from "./test-commands.mjs";

test("each scripts/*.test.mjs runs with no list to edit, a browser one in test:browser, and a test file in any other folder is reported by its path (T350, T1308)", (t) => {
  const root = tempDir("sage-test-commands-", t);
  const write = (path, text = "") => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
  for (const path of [
    "scripts/a.test.mjs", "scripts/b-browser.test.mjs", "scripts/browser-c.test.mjs", "scripts/publication-env.test.mjs",
    "scripts/x-tests.mjs", "scripts/x.test.mjs", "pkg/d.test.mjs", "scripts/helper.mjs",
    "scripts/fixtures/e.test.mjs", "pkg/sub/f.test.mjs",
    "plugins/p.test.mjs", "node_modules/m.test.mjs", "pkg/node_modules/n.test.mjs", ".claude/w.test.mjs",
  ]) write(path);
  assert.deepEqual(testFiles(root), {
    test: ["scripts/a.test.mjs", "scripts/x.test.mjs"],
    browser: ["scripts/b-browser.test.mjs", "scripts/browser-c.test.mjs", "scripts/publication-env.test.mjs"],
  });
  assert.deepEqual(unrunTestFiles(root), ["pkg/d.test.mjs", "pkg/sub/f.test.mjs", "scripts/fixtures/e.test.mjs"]);
});

const STAND_INS = ["a", "b", "c", "d", "e", "f", "g"].map((name) => `scripts/${name}.test.mjs`);
const everything = [...STAND_INS.slice(1).map((file) => `${file} only`), "scripts/a.test.mjs one", "scripts/a.test.mjs two"].sort();
const body = (file, names) => [
  'import { appendFileSync } from "node:fs";',
  'import { test } from "node:test";',
  ...names.map((name) => `test(${JSON.stringify(name)}, () => { appendFileSync(process.env.RAN_LOG, ${JSON.stringify(`${file} ${name}`)} + "\\n"); if (process.env.STAND_IN_FAIL === ${JSON.stringify(name)}) throw new Error("a stand-in fails"); });`),
].join("\n");
function standIns(t) {
  const root = tempDir("sage-test-runner-", t);
  t.after(() => rmSync(`${root}-link`, { force: true }));
  mkdirSync(join(root, "scripts"));
  copyFileSync(join(import.meta.dirname, "test-commands.mjs"), join(root, "scripts/test-commands.mjs"));
  for (const file of STAND_INS) writeFileSync(join(root, file), body(file, file === "scripts/a.test.mjs" ? ["one", "two"] : ["only"]));
  for (const file of ["scripts/h-browser.test.mjs", "scripts/i-browser.test.mjs"]) writeFileSync(join(root, file), body(file, ["only"]));
  let runs = 0;
  const { NODE_TEST_CONTEXT, TEST_SHARD, ...envWithoutCiShard } = process.env;
  const run = (command, { env: extra = {} } = {}) => {
    const log = join(root, `ran-${runs++}.log`), env = { ...envWithoutCiShard, HOME: root, SAGE_HOME: join(root, "sage"), RAN_LOG: log, ...extra };
    const r = spawnSync(process.execPath, command, { cwd: root, encoding: "utf8", env });
    return { ...r, ran: existsSync(log) ? readFileSync(log, "utf8").trimEnd().split("\n") : [] };
  };
  return { root, run, runner: (...args) => run([join(root, "scripts/test-commands.mjs"), ...args]) };
}

test("the test runner runs nothing for --help or an unknown argument: --help prints the usage, and an unknown option or a bad shard exits 2 with the usage (T1317)", (t) => {
  const { runner } = standIns(t);
  const help = runner("--help");
  assert.deepEqual([help.status, help.ran], [0, []], help.stderr);
  assert.match(help.stdout, /^usage: node scripts\/test-commands\.mjs /);
  for (const args of [["--hlep"], ["-h"], ["--watch"], ["--test-shard=1/2"], ["--shard"], ["--shard", "0/3"], ["--shard", "4/3"], ["--shard", "1"]]) {
    const r = runner(...args);
    assert.deepEqual([r.status, r.ran, r.stdout], [2, [], ""], `${args.join(" ")}: ${r.stderr}`);
    assert.match(r.stderr, /\nusage: node scripts\/test-commands\.mjs /, args.join(" "));
  }
});

test("the test runner passes --test-* options to node's test runner, and exits 1 when a test fails, 0 when all pass (T1317)", (t) => {
  const { runner, run } = standIns(t);
  const all = runner();
  assert.deepEqual([all.status, all.ran.sort()], [0, everything], all.stderr);
  const pattern = runner("--all", "--test-name-pattern=two");
  assert.deepEqual([pattern.status, pattern.ran], [0, ["scripts/a.test.mjs two"]], pattern.stderr);
  const failed = run(["scripts/test-commands.mjs", "--all", "--test-name-pattern=two"], { env: { STAND_IN_FAIL: "two" } });
  assert.deepEqual([failed.status, failed.ran], [1, ["scripts/a.test.mjs two"]], failed.stderr);
  const passed = run(["scripts/test-commands.mjs", "--all", "--test-name-pattern=one"], { env: { STAND_IN_FAIL: "two" } });
  assert.deepEqual([passed.status, passed.ran], [0, ["scripts/a.test.mjs one"]], passed.stderr);
});

test("the test runner lists or runs only the files that a filter picks (T1317)", (t) => {
  const { root, runner, run } = standIns(t);
  assert.deepEqual(runner("--list", "a.test", "c.test").stdout, "scripts/a.test.mjs\nscripts/c.test.mjs\n");
  assert.deepEqual(runner("--list", "browser", "h-").stdout, "scripts/h-browser.test.mjs\n");
  symlinkSync(root, `${root}-link`);
  assert.deepEqual(run([`${root}-link/scripts/test-commands.mjs`, "--list", "a.test"]).stdout, "scripts/a.test.mjs\n", "a path through a symbolic link");
  const filtered = runner("b.test");
  assert.deepEqual([filtered.status, filtered.ran], [0, ["scripts/b.test.mjs only"]], filtered.stderr);
  const none = runner("no-such-file");
  assert.deepEqual([none.status, none.ran, none.stdout], [1, [], ""], none.stderr);
  assert.match(none.stderr, /no test file matches no-such-file; nothing ran/);
});

test("--shard <n>/<m> and TEST_SHARD run the same share: each long file in every shard with its share of the tests, before the other files, and each other file in one shard; with no shard a long file runs all its tests", (t) => {
  const { root, runner, run } = standIns(t), LONG = "scripts/long.test.mjs", long = ["1", "2", "3", "4"].map((name) => `${LONG} ${name}`);
  copyFileSync(join(import.meta.dirname, "test-split.mjs"), join(root, "scripts/test-split.mjs"));
  writeFileSync(join(root, LONG), body(LONG, ["1", "2", "3", "4"]).replace('import { test } from "node:test";', 'import { splitTest } from "./test-split.mjs";\nconst test = splitTest();'));
  const shares = [1, 2, 3].map((n) => {
    const { status, ran, stderr } = runner("--shard", `${n}/3`, "--test-concurrency=1"), files = [...new Set(ran.map((line) => line.split(" ")[0]))];
    assert.deepEqual([status, files[0]], [0, LONG], stderr);
    assert.deepEqual(runner("--list", "--shard", `${n}/3`).stdout.trimEnd().split("\n"), files.sort());
    assert.deepEqual(run(["scripts/test-commands.mjs"], { env: { TEST_SHARD: `${n}/3` } }).ran.sort(), ran.toSorted(), `TEST_SHARD=${n}/3`);
    return ran;
  });
  assert.deepEqual(shares.flat().sort(), [...everything, ...long].sort());
  assert.deepEqual(runner("long.test").ran, long);
  assert.deepEqual(run(["scripts/test-commands.mjs", "--shard", "2/3", "long.test"], { env: { TEST_SHARD: "1/3" } }).ran, [long[1]], "--shard goes before TEST_SHARD");
});

test("the test runner runs every file only with no argument or --all: an argument that picks every file, or an empty argument, exits 2 with the usage and runs nothing (T1325)", (t) => {
  const { runner } = standIns(t);
  for (const args of [["test"], ["s"], ["a.test", "scripts/"], [""], ["b.test", ""], ["--shard", "1/3", ""], ["--test-name-pattern=two"], ["--list", ".mjs"], ["browser", "browser."]]) {
    const r = runner(...args);
    assert.deepEqual([r.status, r.ran, r.stdout], [2, [], ""], `${JSON.stringify(args)}: ${r.stderr}`);
    assert.match(r.stderr, /\nusage: node scripts\/test-commands\.mjs /, JSON.stringify(args));
  }
  const all = runner("--all");
  assert.deepEqual([all.status, all.ran.sort()], [0, everything], all.stderr);
  const allBrowser = runner("--all", "browser");
  assert.deepEqual([allBrowser.status, allBrowser.ran.sort()], [0, ["scripts/h-browser.test.mjs only", "scripts/i-browser.test.mjs only"]], allBrowser.stderr);
  assert.deepEqual(runner("--list", "--shard", "2/3", "test").stdout, runner("--list", "--shard", "2/3").stdout, "a filter that picks a whole CI part");
});

test("the test runner gives a --test-* option and its value after a space to node, and the value is not a file filter (T1325)", (t) => {
  const { runner } = standIns(t);
  const pattern = runner("--test-name-pattern", "two", "a.test");
  assert.deepEqual([pattern.status, pattern.ran], [0, ["scripts/a.test.mjs two"]], pattern.stderr);
  const concurrency = runner("--test-concurrency", "1", "b.test");
  assert.deepEqual([concurrency.status, concurrency.ran], [0, ["scripts/b.test.mjs only"]], concurrency.stderr);
  const flag = runner("--test-force-exit", "c.test");
  assert.deepEqual([flag.status, flag.ran], [0, ["scripts/c.test.mjs only"]], flag.stderr);
  const missing = runner("b.test", "--test-timeout");
  assert.deepEqual([missing.status, missing.ran, missing.stdout], [2, [], ""], missing.stderr);
});

test("a module that imports the test runner loads when process.argv[1] is no real file, such as a glob (T1325)", (t) => {
  const { root, run } = standIns(t);
  writeFileSync(join(root, "importer.mjs"), `process.argv[1] = ${JSON.stringify(join(root, "scripts/*.test.mjs"))};\nconst { testFiles } = await import("./scripts/test-commands.mjs");\nconsole.log(testFiles(${JSON.stringify(root)}).browser.join(" "));\n`);
  const r = run([join(root, "importer.mjs")]);
  assert.deepEqual([r.status, r.stdout, r.ran], [0, "scripts/h-browser.test.mjs scripts/i-browser.test.mjs\n", []], r.stderr);
});
