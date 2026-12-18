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
const FILES = [".claude.json", ".claude.json.backup", ".gitconfig", ".zshenv", ".zshrc", ".bashrc", ".bash_profile", ".bash_login", ".bash_logout", ".profile"];

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), "sage-probe-"));
  t.after(() => { chmodSync(dir, 0o700); for (const name of readdirSync(dir)) chmodSync(join(dir, name), 0o700); rmSync(dir, { recursive: true, force: true }); });
  const home = join(dir, "home"), logbook = join(dir, "logbook");
  mkdirSync(home);
  mkdirSync(logbook);
  const env = { PATH: process.env.PATH, HOME: home, SAGE_HOME: logbook, TMPDIR: process.env.TMPDIR };
  const run = (provider, more = {}, wrap = [], cwd = home) => spawnSync(process.execPath, [...wrap, PROBES[provider]], { cwd, env: { ...env, ...more }, encoding: "utf8" });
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

test("T1518: a logbook that only its file mode closes proves no sandbox: the probe says not proved and makes nothing", { skip: process.getuid?.() === 0 && "root may write anywhere" }, (t) => {
  const s = scratch(t);
  chmodSync(s.logbook, 0o555);
  for (const provider of ["claude", "codex"]) {
    const out = s.run(provider);
    assert.equal(out.status, 0, out.stderr);
    assert.match(out.stdout, /^Not proved: the check file in .* gave EACCES, not a refusal of the sandbox\. Nothing changed\. Fix that error, such as a folder that your user cannot write, then run the probe again\.\n$/, provider);
  }
  assert.deepEqual([readdirSync(s.logbook), readdirSync(s.home)], [[], []], "no check file and no place");
});

test("F-T1518-27: a refusal that is not the sandbox's, such as a locked logbook folder, proves no sandbox, and the probe makes nothing", { skip: process.platform !== "darwin" && "chflags is a macOS command" }, (t) => {
  const s = scratch(t);
  symlinkSync(join("dotfiles", "zlogin"), join(s.home, ".zlogin"));
  spawnSync("/usr/bin/chflags", ["uchg", s.logbook]);
  try {
    for (const provider of ["claude", "codex"]) assert.match(s.run(provider).stdout, /^Not proved: the check file in .* gave EPERM, not a refusal of the sandbox\. Nothing changed\./, provider);
  } finally { spawnSync("/usr/bin/chflags", ["nouchg", s.logbook]); }
  assert.deepEqual(readdirSync(s.home), [".zlogin"], "no place is made outside a sandbox");
});

test("F-T1518-24: with no logbook folder, the probe says not proved and names the next step, in both providers", (t) => {
  const s = scratch(t);
  for (const provider of ["claude", "codex"]) {
    const out = s.run(provider, { SAGE_HOME: join(s.dir, "none") });
    assert.equal(out.stdout, "Not proved: no logbook folder exists, so the probe has no place for its check file. Nothing changed. Run sage init in the project first, then run the probe again.\n", provider);
  }
  assert.deepEqual(readdirSync(s.home), [], "no place");
});

test("T1518: on macOS, a probe from the project (the runtime denies its own shell files under the working folder), with the home folder writable, closes each protected place again with the lines of sage sandbox entries, and a file elsewhere in the home folder stays writable", { skip: process.platform !== "darwin" && "the sandbox runtime test runs on macOS" }, (t) => {
  assert.ok(existsSync(SRT), "the pinned @anthropic-ai/sandbox-runtime is installed (npm ci)");
  const s = scratch(t), logbook = join(s.home, ".sage"), project = join(s.home, "work", "app");
  for (const folder of [...FOLDERS, "dotfiles", "work/app"]) mkdirSync(join(s.home, folder), { recursive: true });
  for (const file of [...FILES, "dotfiles/zprofile"]) writeFileSync(join(s.home, file), "");
  symlinkSync(join(s.home, "dotfiles", "zprofile"), join(s.home, ".zprofile"));
  symlinkSync(join("dotfiles", "zlogin"), join(s.home, ".zlogin"));
  symlinkSync(join("away", "zlogout"), join(s.home, ".zlogout"));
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
    const out = s.run("claude", env, settings(allowWrite, denyWrite), project);
    assert.equal(out.status, 0, out.stderr);
    return out.stdout.split("\n")[0];
  };
  const LIVE = "Sandbox live: the OS refused the check file in ~/.sage and each of the 17 places that exist; 0 do not exist. The probe changed nothing.";
  assert.equal(inSandbox([s.home], list), LIVE, "the home folder writable, with the list: each place is closed again");
  const one = (place) => `Sandbox live, but 1 of the 17 places that exist is not refused: ${place}. Run sage sandbox: its count names the lines that your list misses.`;
  assert.equal(inSandbox([s.home], list.filter((line) => line !== "~/dotfiles/zprofile")), one("~/.zprofile"), "a deny on a link alone leaves its target open");
  assert.equal(inSandbox([s.home], list.filter((line) => line !== "~/.zprofile")), one("~/.zprofile"), "F-T1518-16: a deny on the target alone leaves the link open, so a command can replace the link");
  assert.equal(inSandbox([s.home], list.filter((line) => line !== "~/dotfiles/zlogin")), one("~/.zlogin"), "F-T1518-14: a write through a dangling link makes its target, so the probe tries it");
  assert.ok(!existsSync(join(s.home, "dotfiles", "zlogin")), "the probe removes the file that it made");
  assert.equal(inSandbox([s.home], list.filter((line) => line !== "~/away/zlogout")), one("~/.zlogout"), "F-T1518-30: a write through a dangling link can make its missing folder too, so the probe tries it");
  assert.ok(!existsSync(join(s.home, "away")), "the probe removes the folder that it made");
  assert.match(inSandbox([s.home], []), /^Not sandboxed: /, "the home folder writable, without the list: the logbook is open, so the list is what closes it");
  assert.equal(inSandbox([project], []), LIVE, "a session that writes only its project: the sandbox refuses each home place also without the list");
  const canary = spawnSync(process.execPath, [...settings([s.home], list), "-e", `require("fs").writeFileSync(${JSON.stringify(join(s.home, "canary"))}, "x")`], { cwd: s.home, env: { ...s.env, ...env }, encoding: "utf8" });
  assert.equal(canary.status, 0, canary.stderr);
  assert.ok(existsSync(join(s.home, "canary")), "a file elsewhere in the home folder stays writable");
  assert.ok(!existsSync(join(s.home, "dotfiles", "zlogin")), "the probe makes no missing place");
});
