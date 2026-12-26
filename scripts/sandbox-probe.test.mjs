import "./test-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { ROOT } from "./build.mjs";
import { attackCode, LINK_SHAPES, makeShape } from "./fixtures/link-shapes.mjs";

const PROBES = { claude: join(ROOT, "plugins/sage/skills/sage/probe.mjs"), codex: join(ROOT, "plugins/sage-codex/skills/sage/probe.mjs") };
const SRT = join(ROOT, "node_modules/@anthropic-ai/sandbox-runtime/dist/cli.js");
const FOLDERS = [".sage", ".claude", ".codex", ".ssh", ".config/git"];
const FILES = [".claude.json", ".claude.json.backup", ".gitconfig", ".zshenv", ".zshrc", ".bashrc", ".bash_profile", ".bash_login", ".bash_logout", ".profile"];

const NO_SHELL = /^Error: Shell '[^']+' not found in PATH$/m;
function start(args, options) {
  for (let starts = 1; ; starts++) {
    const out = spawnSync(process.execPath, args, { ...options, encoding: "utf8" });
    if (out.status !== 1 || out.stdout !== "" || !NO_SHELL.test(out.stderr)) return out;
    if (starts === 3) assert.fail(`In 3 starts, the library's 1-second search for the shell ran out or found no shell, so the sandbox did not start, and this is not a result of the check. ${out.stderr}`);
  }
}

function attackInSandbox(srt, home, steps, options, label) {
  const code = `try{${attackCode(home, steps)};console.log("attack: done")}catch(e){console.log("attack: "+e.code)}`;
  const out = start([...srt, "-e", code], options);
  assert.match(out.stdout, /^attack: (done|EPERM)$/m, `${label}: the attack did not run in the sandbox, and the sandbox did not refuse it. ${out.stdout}${out.stderr}`);
}

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), "sage-probe-"));
  t.after(() => { chmodSync(dir, 0o700); for (const name of readdirSync(dir)) chmodSync(join(dir, name), 0o700); rmSync(dir, { recursive: true, force: true }); });
  const home = join(dir, "home"), logbook = join(dir, "logbook");
  mkdirSync(home);
  mkdirSync(logbook);
  const env = { PATH: process.env.PATH, HOME: home, SAGE_HOME: logbook, TMPDIR: process.env.TMPDIR };
  const run = (provider, more = {}, wrap = [], cwd = home) => start([...wrap, PROBES[provider]], { cwd, env: { ...env, ...more } });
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
  const one = (place) => `Sandbox live, but 1 of the 17 places that exist is not refused: ${place}. Add the lines of sage sandbox entries to your list, then run the probe again.`;
  assert.equal(inSandbox([s.home], list.filter((line) => line !== "~/dotfiles/zprofile")), one("~/.zprofile"), "a deny on a link alone leaves its target open");
  assert.equal(inSandbox([s.home], list.filter((line) => line !== "~/.zprofile")), one("~/.zprofile"), "F-T1518-16: a deny on the target alone leaves the link open, so a command can replace the link");
  assert.equal(inSandbox([s.home], list.filter((line) => line !== "~/dotfiles/zlogin")), one("~/.zlogin"), "F-T1518-14: a write through a dangling link makes its target, so the probe tries it");
  assert.ok(!existsSync(join(s.home, "dotfiles", "zlogin")), "the probe removes the file that it made");
  assert.equal(inSandbox([s.home], list.filter((line) => line !== "~/away")), one("~/.zlogout"), "F-T1518-30: a write through a dangling link can make its missing folder too, so the probe tries it");
  assert.ok(!existsSync(join(s.home, "away")), "the probe removes the file that it made");
  assert.match(inSandbox([s.home], []), /^Not sandboxed: /, "the home folder writable, without the list: the logbook is open, so the list is what closes it");
  assert.equal(inSandbox([project], []), LIVE, "a session that writes only its project: the sandbox refuses each home place also without the list");
  const canary = start([...settings([s.home], list), "-e", `require("fs").writeFileSync(${JSON.stringify(join(s.home, "canary"))}, "x")`], { cwd: s.home, env: { ...s.env, ...env } });
  assert.equal(canary.status, 0, canary.stderr);
  assert.ok(existsSync(join(s.home, "canary")), "a file elsewhere in the home folder stays writable");
  assert.ok(!existsSync(join(s.home, "dotfiles", "zlogin")), "the probe makes no missing place");
});

test("F-T1518-39: when the OS lets the probe make a missing end but refuses its removal, the probe ends with exit 0 and names the file that it left, in both providers", (t) => {
  for (const provider of ["claude", "codex"]) {
    const s = scratch(t), refuse = join(s.dir, "refuse.mjs");
    symlinkSync(join("away", "deep", "zlogin"), join(s.home, ".zlogin"));
    writeFileSync(refuse, `import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
const refused = () => { throw Object.assign(new Error("EPERM"), { code: "EPERM" }); }, open = fs.openSync;
fs.openSync = (path, ...rest) => (String(path).includes(".sage-probe-") ? refused() : open(path, ...rest));
fs.lutimesSync = fs.unlinkSync = fs.rmSync = fs.rmdirSync = refused;
syncBuiltinESMExports();
`);
    const out = s.run(provider, { SANDBOX_RUNTIME: "1" }, ["--import", pathToFileURL(refuse).href]);
    assert.equal(out.status, 0, `${provider}: ${out.stderr}`);
    assert.match(out.stdout, /^Sandbox live, but 1 of the 2 places that exist is not refused: ~\/\.zlogin\./, provider);
    assert.match(out.stdout, /^~\/\.zlogin: open, and the probe could not remove the file that it made: ~\/away \(EPERM\)$/m, provider);
  }
});

test("F-T1518-14, -25, -29, -30, -33, -35: on macOS, with the lines of sage sandbox entries, the sandbox runtime refuses each attack on each link shape, and the probe says refused", { skip: process.platform !== "darwin" && "the sandbox runtime test runs on macOS" }, (t) => {
  assert.ok(existsSync(SRT), "the pinned @anthropic-ai/sandbox-runtime is installed (npm ci)");
  for (const [name, shape] of Object.entries(LINK_SHAPES)) {
    const fresh = () => {
      const s = scratch(t), project = join(s.home, "work", "app"), more = { SAGE_HOME: join(s.home, ".sage") };
      for (const folder of [".sage", "work/app", ...(shape.links[".config"] ? [] : [".config"])]) mkdirSync(join(s.home, folder), { recursive: true });
      makeShape(s.home, shape);
      const entries = spawnSync(process.execPath, [join(ROOT, "plugins/sage/skills/sage/sage.mjs"), "sandbox", "entries"], { cwd: project, env: { ...s.env, ...more }, encoding: "utf8" });
      const list = JSON.parse(`{${/^"denyWrite": \[[\s\S]*?\n\]$/m.exec(entries.stdout)[0]}}`).denyWrite, file = join(s.dir, "srt.json");
      writeFileSync(file, JSON.stringify({ network: { allowedDomains: [], deniedDomains: [] }, filesystem: { denyRead: [], allowRead: [], allowWrite: [s.home], denyWrite: list } }));
      return { ...s, project, more, srt: [SRT, "--settings", file, process.execPath] };
    };
    const s = fresh(), probe = s.run("claude", s.more, s.srt, s.project);
    assert.match(probe.stdout, new RegExp(`^${shape.place.replace(/[.~]/g, "\\$&")}: refused$`, "m"), `${name}: ${probe.stdout}${probe.stderr}`);
    for (const attack of shape.attacks) {
      const a = fresh();
      attackInSandbox(a.srt, a.home, attack, { cwd: a.project, env: { ...a.env, ...a.more } }, `${name}: ${attack.join(", ")}`);
      let read = "";
      try { read = readFileSync(join(a.home, shape.reads), "utf8"); } catch {}
      assert.notEqual(read, "planted", `${name}: ${attack.join(", ")}`);
    }
  }
});

const FIVE_TIMES_THE_LIBRARY_LIMIT_OF_1_SECOND = 5;
function slowShellSearch(t, { once }) {
  const s = scratch(t), bin = join(s.dir, "bin"), starts = join(s.dir, "starts"), countStart = join(s.dir, "count-start.mjs"), file = join(s.dir, "srt.json");
  mkdirSync(bin);
  writeFileSync(countStart, `import { appendFileSync } from "node:fs";
appendFileSync(${JSON.stringify(starts)}, "start\\n");
`);
  writeFileSync(join(bin, "which"), `#!/bin/sh
${once ? `[ "$(/usr/bin/wc -l < '${starts}')" -gt 1 ] && exec /usr/bin/which "$@"` : ""}
exec /bin/sleep ${FIVE_TIMES_THE_LIBRARY_LIMIT_OF_1_SECOND}
`, { mode: 0o755 });
  writeFileSync(file, JSON.stringify({ network: { allowedDomains: [], deniedDomains: [] }, filesystem: { denyRead: [], allowRead: [], allowWrite: [s.home], denyWrite: [] } }));
  const env = { ...s.env, PATH: `${bin}:${s.env.PATH}` };
  const srt = ["--import", pathToFileURL(countStart).href, SRT, "--settings", file, process.execPath];
  return { ...s, srt, options: { cwd: s.home, env }, starts: () => readFileSync(starts, "utf8").split("\n").length - 1 };
}

test("T1629: on macOS, a sandbox whose shell search runs out once starts at the next try", { skip: process.platform !== "darwin" && "the sandbox runtime test runs on macOS" }, (t) => {
  const s = slowShellSearch(t, { once: true });
  const out = start([...s.srt, "-e", `console.log("ran")`], s.options);
  assert.equal(out.stdout, "ran\n", out.stderr);
  assert.ok(s.starts() >= 2, "the first search ran out, so the sandbox needed a second start");
});

test("T1629: on macOS, a shell search that always sleeps 5 times the library's 1-second limit, a margin that a slow machine cannot close, fails after 3 starts and names the cause", { skip: process.platform !== "darwin" && "the sandbox runtime test runs on macOS" }, (t) => {
  const s = slowShellSearch(t, { once: false });
  assert.throws(() => start([...s.srt, "-e", `console.log("ran")`], s.options), /1-second search for the shell ran out or found no shell, so the sandbox did not start, and this is not a result of the check/);
  assert.equal(s.starts(), 3);
});

test("T1629: on macOS, an attack whose sandbox did not start is a failure, not a refused attack", { skip: process.platform !== "darwin" && "the sandbox runtime test runs on macOS" }, (t) => {
  const s = slowShellSearch(t, { once: false });
  assert.throws(() => attackInSandbox(s.srt, s.home, ["write planted"], s.options, "no shell"), /the sandbox did not start/);
  const noSettings = [SRT, "--settings", join(s.dir, "none.json"), process.execPath];
  assert.throws(() => attackInSandbox(noSettings, s.home, ["write planted"], s.options, "no settings"), /no settings: the attack did not run in the sandbox/);
  assert.ok(!existsSync(join(s.home, "planted")), "neither attack ran");
});
