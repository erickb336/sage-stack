import "./test-env.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import * as claude from "../plugins/sage/skills/sage/sage.mjs";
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
