import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { copyRepo } from "./repo-copy.mjs";

const SETUP = JSON.stringify(pathToFileURL(join(import.meta.dirname, "test-env.mjs")).href);
const REFUSED = /^a test reached the real home folder: /;

test("T1445: npm run check names each test file whose first import is not the test setup, with the line to add, and accepts a shared helper that loads the setup first", (t) => {
  const dir = copyRepo("sage-setup-rule-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const files = {
    "wrong-none.test.mjs": 'import test from "node:test";\ntest("a", () => {});\n',
    "wrong-empty.test.mjs": "",
    "wrong-late.test.mjs": 'import test from "node:test";\nimport "./test-env.mjs";\ntest("a", () => {});\n',
    "wrong-reexport.test.mjs": 'export { join } from "node:path";\nimport "./test-env.mjs";\n',
    "wrong-comment.test.mjs": '// import "./test-env.mjs";\nimport test from "node:test";\ntest("a", () => {});\n',
    "wrong-dynamic.test.mjs": 'await import("./test-env.mjs");\n',
    "wrong-namesake.test.mjs": 'import "./fixtures/test-env.mjs";\n',
    "wrong-missing.test.mjs": 'import "./no-such-file.mjs";\n',
    "wrong-helper.test.mjs": 'import "./fixtures/late-helper.mjs";\n',
    "wrong-circle.test.mjs": 'import "./fixtures/circle.mjs";\n',
    "wrong-browser.test.mjs": 'import test from "node:test";\n',
    "right-mark.test.mjs": '\uFEFFimport "./test-env.mjs";\n',
    "right-plain.test.mjs": '// a comment\nimport "./test-env.mjs";\nimport test from "node:test";\ntest("a", () => {});\n',
    "right-names.test.mjs": "import {\n  tempDir,\n} from './test-env.mjs';\nimport test from 'node:test';\ntest('a', () => { tempDir('a-'); });\n",
    "right-helper.test.mjs": 'import "./fixtures/setup-helper.mjs";\nimport "node:test";\n',
    "broken.test.mjs": 'import "./test-env.mjs";\nconst a = "unterminated\n',
    "fixtures/setup-helper.mjs": 'export * from "../test-env.mjs";\nimport "node:os";\n',
    "fixtures/late-helper.mjs": 'import "node:os";\nimport "../test-env.mjs";\n',
    "fixtures/circle.mjs": 'import "./circle.mjs";\nimport "../test-env.mjs";\n',
    "fixtures/test-env.mjs": "",
  };
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, "scripts", name), text);
  const run = spawnSync(process.execPath, [join(dir, "scripts/check.mjs")], { encoding: "utf8" });
  assert.equal(run.status, 1, run.stdout);
  const line = (name) => `✗ scripts/${name}: the test setup is not its first import, so this test can reach your real home folder and settings; put this line above every other import: import "./test-env.mjs";`;
  assert.deepEqual(run.stderr.split("\n").filter((text) => text.includes("the test setup")).sort(), Object.keys(files).filter((name) => name.startsWith("wrong-")).map(line).sort());
  assert.match(run.stderr, /^✗ scripts\/broken\.test\.mjs: its imports cannot be read, so fix its syntax first: Parse error .*broken\.test\.mjs:2:\d+$/m);
});

function standIn(t) {
  const base = tempDir("sage-stand-in-", t), home = join(base, "Real", "Home");
  mkdirSync(home, { recursive: true });
  const start = (entry, HOME = home) => spawnSync(process.execPath, entry, { encoding: "utf8", env: { PATH: process.env.PATH, HOME, STAND_IN: HOME } });
  return { base, home, start };
}

test("T1445: the test setup guards a sibling module that spawns or looks up the home folder while it loads", (t) => {
  const { base, start } = standIn(t);
  writeFileSync(join(base, "sibling.mjs"), `import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
const HOME = process.env.STAND_IN, env = { PATH: process.env.PATH, HOME }, scratch = process.env.HOME;
const attempt = (reach) => { try { return reach(); } catch (error) { return error.message; } };
export const spawned = attempt(() => spawnSync(process.execPath, ["-e", "console.log('ran')"], { encoding: "utf8", env }).stdout);
process.env.HOME = HOME;
export const looked = attempt(() => homedir());
process.env.HOME = scratch;
`);
  writeFileSync(join(base, "entry.mjs"), `import ${SETUP};\nimport { looked, spawned } from "./sibling.mjs";\nconsole.log(JSON.stringify([spawned, looked]));\n`);
  const run = start([join(base, "entry.mjs")]);
  const [spawned, looked] = JSON.parse(run.stdout);
  assert.match(spawned, REFUSED);
  assert.match(looked, REFUSED);
  assert.equal(run.status, 1, "the file fails at its exit");
});

test("T1445: the test setup refuses the real home in another letter case or through a link, for a spawn and for a home lookup, and lets a scratch folder pass", (t) => {
  const { base, home, start } = standIn(t);
  const upper = join(base, "REAL", "HOME"), sameFolder = existsSync(upper), missing = join(base, "Real", "Later");
  symlinkSync(home, join(base, "to-home"));
  symlinkSync(join(base, "Real"), join(base, "to-parent"));
  mkdirSync(join(base, "scratch"));
  const refused = (paths, HOME) => {
    const run = start(["--input-type=module", "-e", `import ${SETUP};
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
const attempt = (reach) => { try { reach(); return false; } catch (error) { return ${REFUSED}.test(error.message); } };
const spawns = (HOME) => attempt(() => spawnSync(process.execPath, ["-e", ""], { env: { PATH: process.env.PATH, HOME } }));
const looks = (HOME) => attempt(() => { process.env.HOME = HOME; homedir(); });
console.log(JSON.stringify(${JSON.stringify(paths)}.map((path) => [spawns(path), looks(path)])));`], HOME);
    assert.ok(run.stdout, run.stderr);
    return JSON.parse(run.stdout);
  };
  const [yes, no] = [[true, true], [false, false]];
  assert.deepEqual(refused([home, join(base, "to-home"), join(base, "to-parent", "Home"), upper]), [yes, yes, yes, sameFolder ? yes : no], "a disk that ignores letter case makes the other spelling the same folder");
  assert.deepEqual(refused([join(base, "scratch"), join(base, "scratch", "later"), join(home, "inside"), join(base, "to-parent", "Later")]), [no, no, no, no]);
  assert.deepEqual(refused([missing, join(base, "to-parent", "Later"), home], missing), [yes, yes, no], "a real home that does not exist yet still compares by its folder");
});
