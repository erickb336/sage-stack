import "./test-env.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as claude from "../plugins/sage/skills/sage/sage.mjs";
import { cachedMachine, keepStartAnswers } from "../plugins/sage/core/start-cache.mjs";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const LAUNCHER = [at("../plugins/sage/hooks/launcher.mjs"), "sage-hook.mjs"], TOOL = at("../plugins/sage/skills/sage/sage.mjs");
const gitEnv = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
const git = (...args) => execFileSync("git", args, { env: gitEnv, stdio: ["ignore", "pipe", "pipe"] }).toString();
const WRITE = "task add --title a --size small --priority P2";

function world(t) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "sage-start-cache-")));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const env = { ...process.env, HOME: join(base, "home"), CLAUDE_CONFIG_DIR: join(base, "claude"), SAGE_SHARED_HOME: join(base, "shared"), SAGE_HOOKS_STATE: join(base, "hooks"), SAGE_TEST_PIDS: "{}" };
  delete env.SAGE_HOME;
  const repo = (name) => {
    const path = join(base, name);
    git("init", "-q", "-b", "main", path);
    git("-C", path, "commit", "-q", "--allow-empty", "-m", `first of ${name}`);
    return path;
  };
  const a = repo("a"), b = repo("b"), w = join(base, "w");
  claude.sage(["link", "--separate", "--project", a], env);
  const spawns = join(base, "spawns.log"), spy = join(base, "spy.mjs");
  writeFileSync(spy, `import cp from "node:child_process"; import { appendFileSync } from "node:fs"; import { syncBuiltinESMExports } from "node:module";
for (const name of ["spawnSync", "execFileSync", "execSync"]) { const call = cp[name]; cp[name] = function (...a) { appendFileSync(${JSON.stringify(spawns)}, String(a[0]).split("/").pop() + "\\n"); return call.apply(this, a); }; }
syncBuiltinESMExports();\n`);
  const write = (extra = {}) => {
    const r = spawnSync("node", LAUNCHER, { input: JSON.stringify({ session_id: "s1", hook_event_name: "PreToolUse", cwd: w, tool_name: "Bash", tool_input: { command: `node ${TOOL} ${WRITE}` } }), env: { ...env, ...extra }, encoding: "utf8", timeout: 60_000 });
    assert.equal(r.status, 0, r.stderr);
    const out = r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : undefined;
    return out?.permissionDecision === "deny" ? out.permissionDecisionReason : out?.updatedInput ? `added ${out.updatedInput.command.split(" ").at(-1)}` : "allowed";
  };
  const spied = () => {
    rmSync(spawns, { force: true });
    const answer = write({ NODE_OPTIONS: `--import=${pathToFileURL(spy).href}` });
    return { answer, gits: existsSync(spawns) ? readFileSync(spawns, "utf8").split("\n").filter((line) => line === "git").length : 0 };
  };
  return { base, env, a, b, w, write, spied };
}

const SHARED = "added --chief=C1";
const CHANGES = {
  "the folder moved, and a worktree of another project took its path": ({ base, a, w }) => {
    renameSync(w, join(base, "w-moved"));
    git("-C", a, "worktree", "add", "-q", "-b", "t2", w);
  },
  "its .git changed to a worktree of another project": ({ a, b, w }) => {
    git("-C", b, "worktree", "remove", "--force", w);
    git("-C", a, "worktree", "add", "-q", "-b", "t2", w);
  },
};
for (const [name, change] of Object.entries(CHANGES)) {
  test(`T1440: a kept project root is used only while its checkout is unchanged: ${name}, and the hook refuses what a fresh answer refuses`, (t) => {
    const s = world(t);
    git("-C", s.b, "worktree", "add", "-q", "-b", "t1", s.w);
    const cold = s.spied();
    assert.equal(cold.answer, "allowed", "a worktree of b: b has no shared logbook, so the write passes");
    assert.ok(cold.gits > 0, "the first start in the folder asks git for its project root");
    assert.ok(readdirSync(join(s.base, "hooks", "cache", "roots")).length > 0, "the hook keeps the answer in its own folder of the sage root");
    assert.equal(git("-C", s.w, "status", "--porcelain", "--ignored"), "", "and writes nothing in the checkout");
    const warm = s.spied();
    assert.deepEqual(warm, { answer: "allowed", gits: 0 }, "a later start in the unchanged folder gives the same answer and runs no git");
    change(s);
    const after = s.spied();
    assert.equal(after.answer, SHARED, "the worktree is a's now: the kept answer (b) is stale, so the hook asks git again and adds the chief id that a's logbook needs");
    assert.ok(after.gits > 0, "the stale answer made the hook ask git");
    assert.equal(s.write(), SHARED, "the next start adds it too");
    assert.equal(claude.projectRoot(s.w), s.a, "the state tool in one process answers a too");
  });
}

test("T1440: the state tool's project root in one process follows a worktree that moves to another project", (t) => {
  const s = world(t);
  git("-C", s.b, "worktree", "add", "-q", "-b", "t1", s.w);
  assert.equal(claude.projectRoot(s.w), s.b);
  assert.equal(claude.projectRoot(s.w), s.b, "the second answer, from memory");
  CHANGES["its .git changed to a worktree of another project"](s);
  assert.equal(claude.projectRoot(s.w), s.a);
  rmSync(join(s.w, ".git"));
  assert.equal(claude.projectRoot(s.w), s.w, "a folder that is no checkout any more is its own root");
});

test("T1440: the machine id is read once for each boot", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sage-machine-"));
  t.after(() => { keepStartAnswers(undefined); rmSync(dir, { recursive: true, force: true }); });
  keepStartAnswers(dir);
  let reads = 0;
  const read = () => `id-${++reads}`;
  assert.equal(cachedMachine(1_000_000, read), "id-1");
  assert.equal(cachedMachine(1_030_000, read), "id-1", "the same boot (within a minute): no second read");
  assert.equal(cachedMachine(1_000_000 + 3_600_000, read), "id-2", "a new boot reads the id again");
});
