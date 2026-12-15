import "./test-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ROOT } from "./build.mjs";

const PROBES = { claude: join(ROOT, "plugins/sage/skills/sage/probe.mjs"), codex: join(ROOT, "plugins/sage-codex/skills/sage/probe.mjs") };
const SRT = join(ROOT, "node_modules/@anthropic-ai/sandbox-runtime/dist/cli.js");
const FOLDERS = [".sage", ".claude", ".codex", ".ssh", ".config/git"];
const FILES = [".claude.json", ".claude.json.backup", ".gitconfig", ".zshenv", ".zshrc", ".zlogin", ".zlogout", ".bashrc", ".bash_profile", ".bash_login", ".bash_logout", ".profile"];

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), "sage-probe-"));
  t.after(() => { chmodSync(dir, 0o700); for (const name of readdirSync(dir)) chmodSync(join(dir, name), 0o700); rmSync(dir, { recursive: true, force: true }); });
  const home = join(dir, "home"), logbook = join(dir, "logbook");
  mkdirSync(home);
  mkdirSync(logbook);
  const env = { PATH: process.env.PATH, HOME: home, SAGE_HOME: logbook, TMPDIR: process.env.TMPDIR };
  const run = (provider, more = {}, wrap = []) => spawnSync(process.execPath, [...wrap, PROBES[provider]], { cwd: home, env: { ...env, ...more }, encoding: "utf8" });
  return { dir, home, logbook, env, run };
}

test("T1518: with a writable logbook the probe says not sandboxed, names both causes, removes its check file and tries no place, in both providers", (t) => {
  const s = scratch(t);
  writeFileSync(join(s.home, ".zshrc"), "");
  const before = statSync(join(s.home, ".zshrc")).ctimeMs;
  for (const provider of ["claude", "codex"]) {
    const out = s.run(provider);
    assert.equal(out.status, 0, out.stderr);
    assert.match(out.stdout, /^Not sandboxed: a check file opened in the logbook \(.*\); the probe removed it and tried no place\. Two causes: the sandbox is off, or this session can write the logbook \(it started in the home folder, or with --add-dir\)\./, provider);
    assert.deepEqual(readdirSync(s.logbook), [], `${provider}: the check file is gone`);
  }
  assert.equal(statSync(join(s.home, ".zshrc")).ctimeMs, before, "no place was touched");
});

test("T1518: when the logbook refuses the check file, the probe reports each place as refused, open or not present, and makes no missing place", { skip: process.getuid?.() === 0 && "root may write anywhere" }, (t) => {
  const s = scratch(t);
  mkdirSync(join(s.home, ".ssh"));
  chmodSync(s.logbook, 0o555);
  for (const provider of ["claude", "codex"]) {
    const out = s.run(provider, { CLAUDE_CONFIG_DIR: "/" }), lines = out.stdout.trimEnd().split("\n");
    assert.equal(out.status, 0, out.stderr);
    assert.equal(lines[0], "Sandbox live, but 2 of the 3 places that exist are not refused: the logbook, ~/.ssh. Run sage sandbox: its count names the lines that your list misses.", provider);
    assert.equal(lines.length, 18, "one line for each of the 17 places");
    for (const line of ["the logbook: open", "~/.claude: refused", "~/.ssh: open", "~/.zlogin: not present", "~/.claude.json: not present"]) assert.ok(lines.includes(line), `${provider}: ${line}`);
  }
  assert.deepEqual(readdirSync(s.logbook), [], "no check file stays");
  assert.deepEqual(readdirSync(s.home), [".ssh"], "the probe makes no missing place");
});

test("T1518: on macOS, the sandbox with the home folder writable closes each protected place again with the lines of sage sandbox entries, and a file elsewhere in the home folder stays writable", { skip: process.platform !== "darwin" && "the sandbox runtime test runs on macOS" }, (t) => {
  assert.ok(existsSync(SRT), "the pinned @anthropic-ai/sandbox-runtime is installed (npm ci)");
  const s = scratch(t), logbook = join(s.home, ".sage"), project = join(s.home, "work", "app");
  for (const folder of [...FOLDERS, "dotfiles", "work/app"]) mkdirSync(join(s.home, folder), { recursive: true });
  for (const file of [...FILES, "dotfiles/zprofile"]) writeFileSync(join(s.home, file), "");
  symlinkSync(join(s.home, "dotfiles", "zprofile"), join(s.home, ".zprofile"));
  const env = { SAGE_HOME: logbook };
  const entries = spawnSync(process.execPath, [join(ROOT, "plugins/sage/skills/sage/sage.mjs"), "sandbox", "entries"], { cwd: project, env: { ...s.env, ...env }, encoding: "utf8" });
  assert.equal(entries.status, 0, entries.stderr);
  const list = JSON.parse(`{${/^"denyWrite": \[[\s\S]*?\n\]$/m.exec(entries.stdout)[0]}}`).denyWrite;
  assert.ok(list.includes("~/dotfiles/zprofile"), "the entries name the link's target");
  const settings = (allowWrite, denyWrite) => {
    const file = join(s.dir, `srt-${allowWrite.length}-${denyWrite.length}.json`);
    writeFileSync(file, JSON.stringify({ network: { allowedDomains: [], deniedDomains: [] }, filesystem: { denyRead: [], allowRead: [], allowWrite, denyWrite } }));
    return [SRT, "--settings", file, process.execPath];
  };
  const inSandbox = (allowWrite, denyWrite) => {
    const out = s.run("claude", env, settings(allowWrite, denyWrite));
    assert.equal(out.status, 0, out.stderr);
    return out.stdout.split("\n")[0];
  };
  const LIVE = "Sandbox live: the OS refused the check file in ~/.sage and each of the 17 places that exist; 0 do not exist. The probe changed nothing.";
  assert.equal(inSandbox([s.home], list), LIVE, "the home folder writable, with the list: each place is closed again");
  assert.equal(inSandbox([s.home], list.filter((line) => line !== "~/dotfiles/zprofile")), "Sandbox live, but 1 of the 17 places that exist is not refused: ~/.zprofile. Run sage sandbox: its count names the lines that your list misses.", "a deny on a link alone leaves its target open");
  assert.match(inSandbox([s.home], []), /^Not sandboxed: /, "the home folder writable, without the list: the logbook is open, so the list is what closes it");
  assert.equal(inSandbox([project], []), LIVE, "a session that writes only its project: the sandbox refuses each home place also without the list");
  const canary = spawnSync(process.execPath, [...settings([s.home], list), "-e", `require("fs").writeFileSync(${JSON.stringify(join(s.home, "canary"))}, "x")`], { cwd: s.home, env: { ...s.env, ...env }, encoding: "utf8" });
  assert.equal(canary.status, 0, canary.stderr);
  assert.ok(existsSync(join(s.home, "canary")), "a file elsewhere in the home folder stays writable");
});
