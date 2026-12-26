import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { runsInEachShard, testFiles } from "./test-commands.mjs";

const SCRIPTS = import.meta.dirname, scratch = tempDir("test-split-");
const { TEST_SHARD, ...env } = { ...process.env, HOME: join(scratch, "home"), SAGE_HOME: join(scratch, "sage"), TEST_LIST_OUT: join(scratch, "list.json") };
const load = (file, shard) => spawnSync(process.execPath, ["--import", join(SCRIPTS, "test-list.mjs"), file], { encoding: "utf8", env: { ...env, ...(shard !== undefined && { TEST_SHARD: shard }) } });
function registered(file, shard) {
  const run = load(file, shard);
  assert.equal(run.status, 0, `${file} loads with a recorder in place of node:test:\n${run.stderr}`);
  return JSON.parse(readFileSync(env.TEST_LIST_OUT, "utf8"));
}
function longFile(name, ...lines) {
  for (const file of ["test-split.mjs", "test-commands.mjs"]) copyFileSync(join(SCRIPTS, file), join(scratch, file));
  writeFileSync(join(scratch, name), ['import { splitTest } from "./test-split.mjs";', ...lines].join("\n"));
  return join(scratch, name);
}

test("the test jobs of check.yml together run each test of each long file exactly once", () => {
  const workflow = readFileSync(join(SCRIPTS, "../.github/workflows/check.yml"), "utf8");
  const count = workflow.match(/TEST_SHARD: \$\{\{ matrix\.shard \}\}\/(\d+)$/m)[1];
  const shards = workflow.match(/^ +shard: \[([\d, ]+)\]$/m)[1].split(", ").map((n) => `${n}/${count}`);
  const root = join(SCRIPTS, ".."), long = testFiles(root).test.filter((file) => runsInEachShard(join(root, file)));
  assert.ok(long.length, "npm test has long files");
  for (const file of long) {
    const names = (shard) => registered(join(root, file), shard).map((call) => call.name);
    const extra = shards.flatMap(names), missing = names().filter((name) => !extra.includes(name) || !extra.splice(extra.indexOf(name), 1));
    assert.deepEqual(missing, [], `${file}: these tests run in no test job. Register the same tests in the same order in each job, and keep every shard from 1 to ${count} in check.yml`);
    assert.deepEqual([...new Set(extra)], [], `${file}: these tests run in more than one test job. Take test from splitTest, not from node:test`);
  }
});

test("splitTest gives node:test each test's name, options and function, runs share n of m for TEST_SHARD=n/m, and runs every test with no TEST_SHARD", () => {
  const file = longFile("long.test.mjs", "const test = splitTest({ timeout: 5 });", 'test("one", () => {});', 'test("two", { timeout: 9 }, () => {});', 'test("three", { skip: true }, () => {});');
  const [one, two, three] = [["one", { timeout: 5 }], ["two", { timeout: 9 }], ["three", { timeout: 5, skip: true }]].map(([name, options]) => ({ name, options, fn: true }));
  assert.deepEqual([registered(file), registered(file, "1/2"), registered(file, "2/2")], [[one, two, three], [one, three], [two]]);
});

test("a long file fails, and runs no share, for a malformed TEST_SHARD, or when the runner cannot see that the file uses splitTest", () => {
  const file = longFile("long.test.mjs", "splitTest();");
  for (const shard of ["", "1", "0/3", "4/3", "a/b"]) {
    const run = load(file, shard);
    assert.deepEqual([run.status, run.stderr.includes(`TEST_SHARD takes <n>/<m> with 1 <= n <= m, not "${shard}"`)], [1, true], run.stderr);
  }
  const hidden = join(scratch, "hidden.test.mjs");
  writeFileSync(hidden, 'await import("./long.test.mjs");');
  assert.equal(load(hidden).status, 0);
  assert.match(load(hidden, "1/2").stderr, /hidden\.test\.mjs uses splitTest, but the runner gives this file to one shard only/);
});
