import "./test-env.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { testFiles, unrunTestFiles } from "./test-commands.mjs";

test("each scripts/*.test.mjs runs with no list to edit, a browser one in test:browser, and a test file in any other folder is reported by its path (T350, T1308)", (t) => {
  const root = mkdtempSync(join(tmpdir(), "sage-test-commands-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (path, text = "") => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
  for (const path of [
    "scripts/a.test.mjs", "scripts/b-browser.test.mjs", "scripts/browser-c.test.mjs", "scripts/publication-env.test.mjs",
    "scripts/x-tests.mjs", "scripts/x-1.test.mjs", "pkg/d.test.mjs", "scripts/helper.mjs",
    "scripts/fixtures/e.test.mjs", "pkg/sub/f.test.mjs",
    "plugins/p.test.mjs", "node_modules/m.test.mjs", "pkg/node_modules/n.test.mjs", ".claude/w.test.mjs",
  ]) write(path);
  assert.deepEqual(testFiles(root), {
    test: ["scripts/a.test.mjs", "scripts/x-1.test.mjs"],
    browser: ["scripts/b-browser.test.mjs", "scripts/browser-c.test.mjs", "scripts/publication-env.test.mjs"],
  });
  assert.deepEqual(unrunTestFiles(root), ["pkg/d.test.mjs", "pkg/sub/f.test.mjs", "scripts/fixtures/e.test.mjs"]);
});

const STAND_INS = ["a", "b", "c", "d", "e", "f", "g"].map((name) => `scripts/${name}.test.mjs`);
function standIns(t) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), "sage-test-runner-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  t.after(() => rmSync(`${root}-link`, { force: true }));
  mkdirSync(join(root, "scripts"));
  copyFileSync(join(import.meta.dirname, "test-commands.mjs"), join(root, "scripts/test-commands.mjs"));
  const body = (file, names) => [
    'import { appendFileSync } from "node:fs";',
    'import { test } from "node:test";',
    ...names.map((name) => `test(${JSON.stringify(name)}, () => { appendFileSync(process.env.RAN_LOG, ${JSON.stringify(`${file} ${name}`)} + "\\n"); if (process.env.STAND_IN_FAIL === ${JSON.stringify(name)}) throw new Error("a stand-in fails"); });`),
  ].join("\n");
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
  assert.deepEqual([all.status, all.ran.sort()], [0, [...STAND_INS.slice(1).map((file) => `${file} only`), "scripts/a.test.mjs one", "scripts/a.test.mjs two"].sort()], all.stderr);
  const pattern = runner("--all", "--test-name-pattern=two");
  assert.deepEqual([pattern.status, pattern.ran], [0, ["scripts/a.test.mjs two"]], pattern.stderr);
  const failed = run(["scripts/test-commands.mjs", "--all", "--test-name-pattern=two"], { env: { STAND_IN_FAIL: "two" } });
  assert.deepEqual([failed.status, failed.ran], [1, ["scripts/a.test.mjs two"]], failed.stderr);
  const passed = run(["scripts/test-commands.mjs", "--all", "--test-name-pattern=one"], { env: { STAND_IN_FAIL: "two" } });
  assert.deepEqual([passed.status, passed.ran], [0, ["scripts/a.test.mjs one"]], passed.stderr);
});

test("the test runner lists or runs only the files that a filter or --shard <n>/<m> picks, and --shard and CI's TEST_SHARD pick the files that node's --test-shard picks (T1317)", (t) => {
  const { root, runner, run } = standIns(t);
  const files = (r) => [...new Set(r.ran.map((line) => line.split(" ")[0]))].sort();
  assert.deepEqual(runner("--list", "a.test", "c.test").stdout, "scripts/a.test.mjs\nscripts/c.test.mjs\n");
  assert.deepEqual(runner("--list", "browser", "h-").stdout, "scripts/h-browser.test.mjs\n");
  symlinkSync(root, `${root}-link`);
  assert.deepEqual(run([`${root}-link/scripts/test-commands.mjs`, "--list", "a.test"]).stdout, "scripts/a.test.mjs\n", "a path through a symbolic link");
  const filtered = runner("b.test");
  assert.deepEqual([filtered.status, filtered.ran], [0, ["scripts/b.test.mjs only"]], filtered.stderr);
  const none = runner("no-such-file");
  assert.deepEqual([none.status, none.ran, none.stdout], [1, [], ""], none.stderr);
  assert.match(none.stderr, /no test file matches no-such-file; nothing ran/);
  for (let n = 1; n <= 3; n++) {
    const node = run(["--test", `--test-shard=${n}/3`, ...STAND_INS]);
    assert.equal(node.status, 0, node.stderr);
    assert.ok(files(node).length >= 2, `node's shard ${n}/3 of ${STAND_INS.length} files`);
    assert.deepEqual(runner("--list", "--shard", `${n}/3`).stdout.trimEnd().split("\n"), files(node), `--list --shard ${n}/3`);
    if (n === 2) assert.deepEqual(files(runner("--shard", "2/3")), files(node), "--shard 2/3");
    if (n === 3) assert.deepEqual(files(run(["scripts/test-commands.mjs"], { env: { TEST_SHARD: "3/3" } })), files(node), "TEST_SHARD=3/3");
  }
});

test("the test runner runs every file only with no argument or --all: an argument that picks every file, or an empty argument, exits 2 with the usage and runs nothing (T1325)", (t) => {
  const { runner } = standIns(t);
  const everything = [...STAND_INS.slice(1).map((file) => `${file} only`), "scripts/a.test.mjs one", "scripts/a.test.mjs two"].sort();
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
