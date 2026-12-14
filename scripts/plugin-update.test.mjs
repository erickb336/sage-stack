import "./test-env.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ROOT } from "./build.mjs";

const IDENTITY = ["-c", "user.name=Erick Benitez-Ramos", "-c", "user.email=141277478+erickb336@users.noreply.github.com"];
const git = (cwd, env, ...args) => execFileSync("git", [...IDENTITY, ...args], { cwd, env, encoding: "utf8" }).trim();
const oldCatalog = (path) => JSON.stringify({ name: "sage", plugins: [{ name: "sage", source: path }] });

const PROVIDERS = {
  claude: {
    plugin: "plugins/sage", catalog: ".claude-plugin/marketplace.json", step: "claude plugin marketplace update sage && claude plugin update sage@sage",
    setUp(w) {
      const source = join(w.base, "sage-stack"), copy = join(w.env.CLAUDE_CONFIG_DIR, "plugins/marketplaces/sage");
      mkdirSync(source);
      git(source, w.env, "init", "-q", "-b", "stable");
      const commit = () => { git(source, w.env, "commit", "-q", "--allow-empty", "-m", "a reviewed change"); return git(source, w.env, "rev-parse", "HEAD"); };
      const installedCommit = commit();
      mkdirSync(join(copy, ".claude-plugin"), { recursive: true });
      const catalog = JSON.parse(readFileSync(join(ROOT, this.catalog), "utf8"));
      catalog.plugins.find((p) => p.name === "sage").source.url = source;
      writeFileSync(join(copy, this.catalog), JSON.stringify(catalog));
      writeFileSync(join(w.env.CLAUDE_CONFIG_DIR, "plugins/known_marketplaces.json"), JSON.stringify({ sage: { source: { source: "git", url: "https://example.com/sage-stack.git" }, installLocation: copy } }));
      writeFileSync(join(w.env.CLAUDE_CONFIG_DIR, "plugins/installed_plugins.json"), JSON.stringify({ version: 2, plugins: { "sage@sage": [{ scope: "user", installPath: w.installed, gitCommitSha: installedCommit }] } }));
      return { copy, moveStable: commit, unreachable: () => rmSync(source, { recursive: true }) };
    },
  },
  codex: {
    plugin: "plugins/sage-codex", catalog: ".agents/plugins/marketplace.json", step: "codex plugin marketplace upgrade sage, then codex plugin add sage@sage",
    setUp(w) {
      const copy = join(w.env.CODEX_HOME, ".tmp/marketplaces/sage");
      mkdirSync(join(copy, this.catalog, ".."), { recursive: true });
      cpSync(join(ROOT, this.catalog), join(copy, this.catalog));
      cpSync(w.installed, join(copy, this.plugin), { recursive: true });
      git(copy, w.env, "init", "-q", "-b", "main");
      const publish = () => { git(copy, w.env, "add", "-A"); git(copy, w.env, "commit", "-q", "-m", "a reviewed change"); git(copy, w.env, "update-ref", "refs/remotes/origin/stable", "HEAD"); };
      publish();
      return { copy, moveStable: () => { appendFileSync(join(copy, this.plugin, "skills/sage/SKILL.md"), "\nA newer line.\n"); publish(); } };
    },
  },
};

function world(t, name) {
  const p = PROVIDERS[name], base = mkdtempSync(join(tmpdir(), "sage-plugin-update-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const bin = join(base, "bin"), calls = join(base, "update-calls");
  const env = { ...process.env, HOME: join(base, "home"), SAGE_HOME: join(base, "sage"), CLAUDE_CONFIG_DIR: join(base, "claude"), CODEX_HOME: join(base, "codex"), PATH: `${bin}:${process.env.PATH}` };
  for (const folder of [bin, env.HOME, join(env.CLAUDE_CONFIG_DIR, "plugins"), env.CODEX_HOME]) mkdirSync(folder, { recursive: true });
  for (const tool of ["claude", "codex"]) {
    writeFileSync(join(bin, tool), `#!/bin/sh\necho "${tool} $*" >> "${calls}"\n`);
    chmodSync(join(bin, tool), 0o755);
  }
  const installed = join(base, "installed");
  cpSync(join(ROOT, p.plugin), installed, { recursive: true });
  const w = { base, env, installed, calls, step: p.step };
  Object.assign(w, p.setUp(w));
  w.oldCatalog = () => writeFileSync(join(w.copy, p.catalog), oldCatalog(`./${p.plugin}`));
  const project = join(base, "project");
  mkdirSync(project);
  git(project, env, "init", "-q", "-b", "main");
  git(project, env, "commit", "-q", "--allow-empty", "-m", "first");
  w.sage = (...args) => {
    const r = spawnSync(process.execPath, [join(installed, "skills/sage/sage.mjs"), ...args, "--project", project], { cwd: project, env, encoding: "utf8", timeout: 60_000 });
    assert.equal(r.status, 0, `sage ${args.join(" ")}: ${r.stderr}`);
    return r.stdout;
  };
  w.update = () => w.sage("status").split("\n").filter((line) => line.startsWith("update"));
  w.sage("init");
  w.sage("task", "add", "--name", tname(), "--title", "a task", "--size", "tiny", "--priority", "P2");
  return w;
}

const snapshot = (folder) => readdirSync(folder, { recursive: true }).sort().map((path) => {
  const file = join(folder, path);
  return statSync(file).isFile() ? `${path} ${createHash("sha256").update(readFileSync(file)).digest("hex")} ${statSync(file).mtimeMs}` : path;
}).join("\n");

for (const name of Object.keys(PROVIDERS)) {
  test(`T1465 (${name}): status gives no update line while the installed sage is stable's, and the owner's step once stable moves past it at a quiet moment`, (t) => {
    const w = world(t, name);
    assert.deepEqual(w.update(), [], "the installed sage is stable's: no update line");
    w.moveStable();
    const [line, ...more] = w.update();
    assert.equal(more.length, 0);
    assert.ok(line.includes("the stable branch has another sage than the installed one"), line);
    assert.ok(line.includes("Only the owner approves an update"), line);
    assert.ok(line.includes(`the owner runs in a terminal: ${w.step}.`), line);
    assert.ok(!line.includes("quiet moment"), line);
  });

  test(`T1465 (${name}): with a running run, stable ahead of the installed sage says to wait for a quiet moment and gives no update step`, (t) => {
    const w = world(t, name);
    w.moveStable();
    w.sage("run", "add", "T1", "--role", "qa");
    const [line] = w.update();
    assert.ok(line.includes("1 run of this logbook still runs"), line);
    assert.ok(line.includes("wait for a quiet moment"), line);
    assert.ok(!line.includes(w.step), line);
  });

  test(`T1465 (${name}): a marketplace copy whose catalog does not take sage from stable gets an update line with the step to stable, also when the files are the same`, (t) => {
    const w = world(t, name);
    w.oldCatalog();
    const [line, ...more] = w.update();
    assert.equal(more.length, 0);
    assert.ok(line.includes("does not take sage from the stable branch, so an update can install changes that are not reviewed yet"), line);
    assert.ok(line.includes(`the owner runs in a terminal: ${w.step}.`), line);
  });

  test(`T1465 (${name}): without the owner's approval, status runs no update step and leaves the installed sage as it is`, (t) => {
    const w = world(t, name);
    const fake = spawnSync(join(w.base, "bin", name), ["--version"], { encoding: "utf8" });
    assert.equal(fake.status, 0);
    assert.equal(readFileSync(w.calls, "utf8"), `${name} --version\n`, "the fake answers first on PATH");
    rmSync(w.calls);
    w.moveStable();
    const before = snapshot(w.installed);
    assert.equal(w.update().length, 1);
    assert.equal(existsSync(w.calls), false, "no claude or codex command ran");
    assert.equal(snapshot(w.installed), before, "no file of the installed sage changed");
  });
}

test("T1465 (claude): when sage cannot read stable's commit, for example offline, status gives no update line and still succeeds", (t) => {
  const w = world(t, "claude");
  w.moveStable();
  assert.equal(w.update().length, 1, "the source answers");
  w.unreachable();
  assert.deepEqual(w.update(), []);
});
