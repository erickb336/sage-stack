import "./test-env.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import * as claude from "../plugins/sage/skills/sage/sage.mjs";
import { createStateTool } from "../packages/sage-core/index.mjs";
import { logbookFolder } from "../packages/sage-core/logbook-fields.mjs";
import { tname } from "./task-names.mjs";

function world(t) {
  const base = mkdtempSync(join(tmpdir(), "sage-real-paths-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const env = { ...process.env, HOME: join(base, "home"), SAGE_HOME: join(base, "logbooks"), CLAUDE_CONFIG_DIR: join(base, "claude"), CODEX_HOME: join(base, "codex"), SAGE_SHARED_HOME: join(base, "shared"), SAGE_TEST_PIDS: "{}", SAGE_TEST_MACHINE_ID: "test-machine" };
  const real = join(base, "real", "app"), via = join(base, "via", "app");
  mkdirSync(real, { recursive: true });
  symlinkSync(join(base, "real"), join(base, "via"));
  const init = (project) => claude.sage(["init", "--project", project], env);
  const add = (project) => claude.sage(["task", "add", "--name", tname(), "--title", "t", "--size", "small", "--priority", "P2", "--project", project], env);
  const ids = (project) => claude.read(claude.storeDir(project, env), "tasks").map((task) => task.id);
  return { env, real, via, init, add, ids };
}

test("T1362: a project started through a symlinked path keeps its logbook after git init, and its real path finds the same logbook", (t) => {
  const { env, real, via, init, add, ids } = world(t);
  init(via);
  add(via);
  const before = claude.storeDir(via, env);
  assert.equal(claude.storeDir(real, env), before, "the real path finds the logbook of the linked path");
  execFileSync("git", ["init", "-q", "-b", "main", real]);
  assert.equal(claude.storeDir(via, env), before, "git init keeps the logbook of the linked path");
  assert.equal(claude.storeDir(real, env), before, "git init keeps the logbook of the real path");
  assert.deepEqual(ids(via), ["T1"]);
});

test("T1362: a logbook that an older sage keyed by the linked path is still found through that path, before and after git init", (t) => {
  const { env, real, via, init, add, ids } = world(t);
  init(real);
  add(real);
  const made = claude.storeDir(real, env), old = join(env.SAGE_HOME, logbookFolder(via));
  assert.notEqual(basename(made), basename(old), "the old key form names another folder");
  renameSync(made, old);
  assert.equal(claude.storeDir(via, env), old, "the linked path finds the logbook of the old key form");
  assert.deepEqual(ids(via), ["T1"]);
  execFileSync("git", ["init", "-q", "-b", "main", real]);
  assert.equal(claude.storeDir(via, env), old, "after git init, the linked path still finds it");
  add(via);
  assert.deepEqual(ids(via), ["T1", "T2"], "a write goes to the same logbook");
});

test("T1362: link through the linked path of a logbook that an older sage keyed by that path is refused, and its tasks stay in view (F-T1362-12)", (t) => {
  const { env, real, via, init, add, ids } = world(t);
  init(real);
  add(real);
  const old = join(env.SAGE_HOME, logbookFolder(via));
  renameSync(claude.storeDir(real, env), old);
  assert.throws(() => claude.sage(["link", "--separate", "--project", via], env), /A link would hide its tasks/);
  assert.equal(claude.storeDir(via, env), old, "no row: the linked path still finds the old logbook");
  assert.deepEqual(ids(via), ["T1"]);
});

test("T1362: the move through the linked path takes a logbook that an older sage keyed by that path, also after a stop (F-T1362-12)", (t) => {
  const base = mkdtempSync(join(tmpdir(), "sage-real-paths-move-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const claudeRoot = join(base, "claude-root"), shared = join(base, "shared");
  const env = { ...process.env, HOME: join(base, "home"), SAGE_HOME: claudeRoot, SAGE_SHARED_HOME: shared, SAGE_TEST_PIDS: "{}" };
  const tool = createStateTool({ provider: "claude", defaultRoot: () => claudeRoot, legacyRoots: () => [{ provider: "claude", path: claudeRoot }, { provider: "codex", path: join(base, "codex-root") }] });
  const real = join(base, "real", "app"), via = join(base, "via", "app");
  mkdirSync(real, { recursive: true });
  symlinkSync(join(base, "real"), join(base, "via"));
  const gitEnv = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  execFileSync("git", ["init", "-q", "-b", "main", real]);
  execFileSync("git", ["-C", real, "commit", "-q", "--allow-empty", "-m", "first"], { env: gitEnv });
  const run = (project, extra = {}) => (...args) => {
    const { code, text } = tool.command([...args, "--project", project], { ...env, ...extra }, { project, native: "test-chief" });
    if (code) throw new Error(text);
    return text;
  };
  run(real)("init");
  run(real)("task", "add", "--name", tname(), "--title", "open work", "--size", "small", "--priority", "P2");
  const old = join(claudeRoot, logbookFolder(via));
  renameSync(tool.storeDir(real, env), old);
  writeFileSync(join(old, "checkout.txt"), `${via}\n`);
  const plan = /plan ([0-9a-f]{8})\n/.exec(run(via)("move", "--preview"))[1];
  const id = /^(G\d+) /.exec(run(via)("move", "--plan", plan))[1];
  run(via)("gate", "answer", id, "--option", "1");
  assert.throws(() => run(via, { SAGE_TEST_MOVE_STOP: "1" })("move", "--gate", id), /test stop after step 1/);
  run(via)("move", "--gate", id);
  const dir = tool.storeDir(via, env);
  assert.equal(dirname(dir), shared, "the linked path now finds the shared logbook");
  assert.equal(tool.storeDir(real, env), dir, "and so does the real path");
  assert.deepEqual(tool.read(dir, "tasks").map((task) => task.title), ["open work"]);
});
