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

const PROVIDERS = {
  claude: { plugin: "plugins/sage", catalog: ".claude-plugin/marketplace.json", step: "claude plugin update sage@sage",
    marketplace: (w) => join(w.env.CLAUDE_CONFIG_DIR, "plugins/marketplaces/sage"),
    record: (w, folder) => writeFileSync(join(w.env.CLAUDE_CONFIG_DIR, "plugins/known_marketplaces.json"), JSON.stringify({ sage: { source: { source: "git", url: "https://example.com/sage.git" }, installLocation: folder } })) },
  codex: { plugin: "plugins/sage-codex", catalog: ".agents/plugins/marketplace.json", step: "codex plugin add sage@sage",
    marketplace: (w) => join(w.env.CODEX_HOME, ".tmp/marketplaces/sage"), record: () => {} },
};

function world(t, name) {
  const p = PROVIDERS[name], base = mkdtempSync(join(tmpdir(), "sage-plugin-update-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const bin = join(base, "bin"), calls = join(base, "update-calls");
  const env = { ...process.env, HOME: join(base, "home"), SAGE_HOME: join(base, "sage"), CLAUDE_CONFIG_DIR: join(base, "claude"), CODEX_HOME: join(base, "codex"), PATH: `${bin}:${process.env.PATH}` };
  for (const folder of [bin, env.HOME, env.CLAUDE_CONFIG_DIR, join(env.CLAUDE_CONFIG_DIR, "plugins"), env.CODEX_HOME]) mkdirSync(folder, { recursive: true });
  for (const tool of ["claude", "codex"]) {
    writeFileSync(join(bin, tool), `#!/bin/sh\necho "${tool} $*" >> "${calls}"\n`);
    chmodSync(join(bin, tool), 0o755);
  }
  const installed = join(base, "installed");
  cpSync(join(ROOT, p.plugin), installed, { recursive: true });
  const w = { base, env, installed, calls, step: p.step };
  const marketplace = p.marketplace(w);
  mkdirSync(join(marketplace, p.catalog, ".."), { recursive: true });
  cpSync(join(ROOT, p.catalog), join(marketplace, p.catalog));
  cpSync(join(ROOT, p.plugin), join(marketplace, p.plugin), { recursive: true });
  p.record(w, marketplace);
  const project = join(base, "project");
  mkdirSync(project);
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: project, env });
  execFileSync("git", ["-c", "user.name=Erick Benitez-Ramos", "-c", "user.email=141277478+erickb336@users.noreply.github.com", "commit", "-q", "--allow-empty", "-m", "first"], { cwd: project, env });
  w.sage = (...args) => {
    const r = spawnSync(process.execPath, [join(installed, "skills/sage/sage.mjs"), ...args, "--project", project], { cwd: project, env, encoding: "utf8", timeout: 60_000 });
    assert.equal(r.status, 0, `sage ${args.join(" ")}: ${r.stderr}`);
    return r.stdout;
  };
  w.update = () => w.sage("status").split("\n").filter((line) => line.startsWith("update"));
  w.change = () => appendFileSync(join(marketplace, p.plugin, "skills/sage/SKILL.md"), "\nA newer line.\n");
  w.sage("init");
  w.sage("task", "add", "--name", tname(), "--title", "a task", "--size", "tiny", "--priority", "P2");
  return w;
}

const snapshot = (folder) => readdirSync(folder, { recursive: true }).sort().map((path) => {
  const file = join(folder, path);
  return statSync(file).isFile() ? `${path} ${createHash("sha256").update(readFileSync(file)).digest("hex")} ${statSync(file).mtimeMs}` : path;
}).join("\n");

for (const name of Object.keys(PROVIDERS)) {
  test(`T1465 (${name}): status gives no update line when the marketplace copy has the installed content, and the owner's step when it differs at a quiet moment`, (t) => {
    const w = world(t, name);
    assert.deepEqual(w.update(), [], "identical content: no update prompt");
    w.change();
    const [line, ...more] = w.update();
    assert.equal(more.length, 0);
    assert.ok(line.includes("Only the owner approves an update"), line);
    assert.ok(line.includes(`the owner runs in a terminal: ${w.step}.`), line);
    assert.ok(!line.includes("quiet moment"), line);
  });

  test(`T1465 (${name}): with a running run, a pending update says to wait for a quiet moment and gives no update step`, (t) => {
    const w = world(t, name);
    w.change();
    w.sage("run", "add", "T1", "--role", "qa");
    const [line] = w.update();
    assert.ok(line.includes("1 run of this logbook still runs"), line);
    assert.ok(line.includes("wait for a quiet moment"), line);
    assert.ok(!line.includes(w.step), line);
  });

  test(`T1465 (${name}): without the owner's approval, status runs no update step and leaves the installed sage as it is`, (t) => {
    const w = world(t, name);
    const fake = spawnSync(join(w.base, "bin", name), ["--version"], { encoding: "utf8" });
    assert.equal(fake.status, 0);
    assert.equal(readFileSync(w.calls, "utf8"), `${name} --version\n`, "the fake answers first on PATH");
    rmSync(w.calls);
    w.change();
    const before = snapshot(w.installed);
    assert.equal(w.update().length, 1);
    assert.equal(existsSync(w.calls), false, "no claude or codex command ran");
    assert.equal(snapshot(w.installed), before, "no file of the installed sage changed");
  });
}
