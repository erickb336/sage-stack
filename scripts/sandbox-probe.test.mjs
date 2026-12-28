import "./test-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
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

const notLive = (logbook, open, all, names) => `Not proved: the OS refused the check file in ${logbook}, but it did not refuse a change to ${open} of the ${all} places: ${names}. Add the lines of sage sandbox entries to your list, take out each line that lets a command write under them, then run the probe again.`;
function fakeSandbox(s, { code = "EPERM", open = [], hidden = [], unseen = [], keep = false, late = [], saved } = {}) {
  const file = join(s.dir, "fake-sandbox.mjs");
  writeFileSync(file, `import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
const open = new Set(${JSON.stringify(open.map((path) => join(s.home, path)))}), real = { ...fs };
const refuse = () => { throw Object.assign(new Error("refused"), { code: ${JSON.stringify(code)} }); };
fs.openSync = (path, flags, ...rest) => (flags & fs.constants.O_CREAT && !open.has(path) ? refuse() : real.openSync(path, flags, ...rest));
fs.lutimesSync = (path, ...rest) => (open.has(path) ? real.lutimesSync(path, ...rest) : refuse());
const hidden = new Set(${JSON.stringify(hidden.map((path) => join(s.home, path)))});
const unseen = new Set(${JSON.stringify(unseen.map((path) => join(s.home, path)))});
fs.lstatSync = (path, ...rest) => (unseen.has(path) ? refuse() : real.lstatSync(path, ...rest));
fs.lchownSync = (path, ...rest) => (open.has(path) ? real.lchownSync(path, ...rest) : refuse());
fs.readdirSync = (path, ...rest) => (hidden.has(path) ? refuse() : real.readdirSync(path, ...rest));
${keep ? "fs.unlinkSync = refuse;" : ""}
const late = new Set(${JSON.stringify(late.map((path) => join(s.home, path)))}), look = fs.lstatSync, make = fs.openSync;
fs.lstatSync = (path, ...rest) => look(late.has(path) ? path + ".none" : path, ...rest);
const saved = ${JSON.stringify(saved ? join(s.home, saved) : "")};
let own;
fs.openSync = (path, ...rest) => { late.delete(path); const fd = make(path, ...rest); if (path === saved) own = fd; return fd; };
fs.closeSync = (fd) => { real.closeSync(fd); if (own !== undefined && fd === own) { own = undefined; real.renameSync(saved + ".new", saved); } };
syncBuiltinESMExports();
`);
  return ["--import", pathToFileURL(file).href];
}

test("T1518: with a writable logbook the probe says not sandboxed, names each cause, removes its check file and tries no place, in both providers", (t) => {
  const s = scratch(t);
  writeFileSync(join(s.home, ".zshrc"), "");
  const before = statSync(join(s.home, ".zshrc")).ctimeMs;
  for (const provider of ["claude", "codex"]) {
    const out = s.run(provider);
    assert.equal(out.status, 0, out.stderr);
    assert.match(out.stdout, /^Not sandboxed: a check file opened in the logbook \(.*\); the probe removed it and tried no place\. Three causes: the sandbox is off, this session can write the logbook \(it started in the home folder, or with --add-dir\), or your settings let a command write the logbook's folder and no line closes it\. The hook keeps all its rules\. Turn the sandbox on, add the lines of sage sandbox entries, or start a new session in the project's folder, then run the probe again\.\n$/, provider);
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
  let files = 0;
  const settings = (allowWrite, denyWrite) => {
    const file = join(s.dir, `srt-${files++}.json`);
    writeFileSync(file, JSON.stringify({ network: { allowedDomains: [], deniedDomains: [] }, filesystem: { denyRead: [], allowRead: [], allowWrite, denyWrite } }));
    return [SRT, "--settings", file, process.execPath];
  };
  const inSandbox = (allowWrite, denyWrite, more = {}) => {
    const out = s.run("claude", { ...env, ...more }, settings(allowWrite, denyWrite), project);
    assert.equal(out.status, 0, out.stderr);
    return out.stdout.split("\n")[0];
  };
  const LIVE = "Sandbox live: the OS refused the check file in ~/.sage and a change to each of the 17 places. The probe changed nothing.";
  assert.equal(inSandbox([s.home], list), LIVE, "the home folder writable, with the list: each place is closed again");
  const one = (place) => notLive("~/.sage", 1, 17, place);
  assert.equal(inSandbox([s.home], list.filter((line) => line !== "~/dotfiles/zprofile")), one("~/.zprofile (~/dotfiles/zprofile)"), "a deny on a link alone leaves its target open");
  assert.equal(inSandbox([s.home], list.filter((line) => line !== "~/.zprofile")), one("~/.zprofile"), "F-T1518-16: a deny on the target alone leaves the link open, so a command can replace the link");
  assert.equal(inSandbox([s.home], list.filter((line) => line !== "~/dotfiles/zlogin")), one("~/.zlogin (~/dotfiles/zlogin)"), "F-T1518-14: a write through a dangling link makes its target, so the probe tries it");
  assert.ok(!existsSync(join(s.home, "dotfiles", "zlogin")), "the probe removes the file that it made");
  assert.equal(inSandbox([s.home], list.filter((line) => line !== "~/away")), one("~/.zlogout (~/away)"), "F-T1518-30: a write through a dangling link can make its missing folder too, so the probe tries it");
  assert.ok(!existsSync(join(s.home, "away")), "the probe removes the file that it made");
  const moved = join(s.dir, "codex-home");
  mkdirSync(moved);
  assert.equal(inSandbox([s.home, moved], list, { CODEX_HOME: moved }), one(`the Codex config folder (${moved})`), "F-T1543-15: the moved folder is named, not its default place");
  assert.equal(inSandbox([s.home, moved], [...list, moved], { CODEX_HOME: moved }), LIVE, "with its line, the moved folder is closed");
  rmSync(join(s.home, ".zshenv"));
  assert.equal(inSandbox([s.home], list), LIVE.replace("17 places.", "17 places, also where a place does not exist yet (1)."), "F-T1543-18: the list closes a place that does not exist yet");
  assert.equal(inSandbox([s.home], list.filter((line) => line !== "~/.zshenv")), one("~/.zshenv"), "F-T1543-18: a command can make this place, so the sandbox is not live for it");
  assert.ok(!existsSync(join(s.home, ".zshenv")), "the probe removes the file that it made");
  writeFileSync(join(s.home, ".zshenv"), "");
  assert.match(inSandbox([s.home], []), /^Not sandboxed: /, "the home folder writable, without the list: the logbook is open, so the list is what closes it");
  assert.equal(inSandbox([project], []), LIVE, "a session that writes only its project: the sandbox refuses each home place also without the list");
  const canary = start([...settings([s.home], list), "-e", `require("fs").writeFileSync(${JSON.stringify(join(s.home, "canary"))}, "x")`], { cwd: s.home, env: { ...s.env, ...env } });
  assert.equal(canary.status, 0, canary.stderr);
  assert.ok(existsSync(join(s.home, "canary")), "a file elsewhere in the home folder stays writable");
  assert.ok(!existsSync(join(s.home, "dotfiles", "zlogin")), "the probe makes no missing place");
});

test("F-T1518-39: when the OS lets the probe make a missing end but refuses its removal, the probe ends with exit 0 and names the file that it left, in both providers", (t) => {
  for (const provider of ["claude", "codex"]) {
    const s = scratch(t);
    symlinkSync(join("away", "deep", "zlogin"), join(s.home, ".zlogin"));
    const out = s.run(provider, { SANDBOX_RUNTIME: "1" }, fakeSandbox(s, { open: ["away"], keep: true }));
    assert.equal(out.status, 0, `${provider}: ${out.stderr}`);
    assert.equal(out.stdout.split("\n")[0], notLive(s.logbook, 1, 17, "~/.zlogin (~/away)"), provider);
    assert.match(out.stdout, /^~\/\.zlogin \(~\/away\): open, and the probe could not remove the file that it made: ~\/away \(EPERM\)$/m, provider);
  }
});

test("F-T1543-2, F-T1543-15, F-T1543-18: in both providers, a missing place that a command can make, a moved folder and a file that is open inside a closed folder are each not live, and the probe names them", (t) => {
  for (const provider of ["claude", "codex"]) {
    const s = scratch(t), moved = join(s.home, "codex-home"), first = (open, more) => s.run(provider, { SANDBOX_RUNTIME: "1", ...more }, fakeSandbox(s, { open })).stdout.split("\n")[0];
    for (const folder of [".claude", "codex-home"]) mkdirSync(join(s.home, folder));
    writeFileSync(join(s.home, ".claude", "settings.json"), "{}");
    const live = `Sandbox live: the OS refused the check file in ${s.logbook} and a change to each of the 17 places, also where a place does not exist yet (15). The probe changed nothing.`;
    assert.equal(first([]), live, provider);
    assert.equal(first([".zshenv"]), notLive(s.logbook, 1, 17, "~/.zshenv"), provider);
    assert.equal(first(["codex-home"], { CODEX_HOME: moved }), notLive(s.logbook, 1, 17, "the Codex config folder (~/codex-home)"), provider);
    assert.equal(first([".claude/settings.json"]), notLive(s.logbook, 1, 17, "the Claude config folder (~/.claude/settings.json)"), provider);
    assert.deepEqual(readdirSync(s.home).sort(), [".claude", "codex-home"], "the probe leaves no file");
  }
});

test("F-T1543-25: a folder that the sandbox does not let the probe list is named in the result, because the probe tries no file inside it", (t) => {
  const s = scratch(t), run = (more) => s.run("claude", { SANDBOX_RUNTIME: "1" }, fakeSandbox(s, more)).stdout.split("\n")[0];
  mkdirSync(join(s.home, ".ssh"));
  writeFileSync(join(s.home, ".ssh", "known_hosts"), "");
  const live = `Sandbox live: the OS refused the check file in ${s.logbook} and a change to each of the 17 places, also where a place does not exist yet (15). The probe changed nothing.`;
  assert.equal(run({}), live, "a folder that it can list");
  assert.equal(run({ open: [".ssh/known_hosts"] }), notLive(s.logbook, 1, 17, "~/.ssh (~/.ssh/known_hosts)"));
  assert.equal(run({ open: [".ssh/known_hosts"], hidden: [".ssh"] }), `${live} Not tried: what ~/.ssh holds or links to, because the sandbox hides it. Run sage sandbox to check that your list closes it.`);
});

test("F-T1543-33, F-T1543-34, F-T1543-35: a file that the sandbox hides is tried with a change that changes nothing, each hidden folder is named, and a link to itself is not a hidden folder", (t) => {
  const s = scratch(t), run = (more, env) => s.run("claude", { SANDBOX_RUNTIME: "1", ...env }, fakeSandbox(s, more)).stdout.split("\n")[0];
  const token = ".claude/.credentials.json", live = (missing, names) => `Sandbox live: the OS refused the check file in ${s.logbook} and a change to each of the 17 places, also where a place does not exist yet (${missing}). The probe changed nothing.${names ? ` Not tried: what ${names} holds or links to, because the sandbox hides it. Run sage sandbox to check that your list closes it.` : ""}`;
  for (const folder of [".claude", "moved"]) mkdirSync(join(s.home, folder));
  writeFileSync(join(s.home, token), "");
  assert.equal(run({ unseen: [token] }), live(15), "a hidden file that no command may write");
  assert.equal(run({ unseen: [token], open: [token] }), notLive(s.logbook, 1, 17, `the Claude config folder (~/${token})`), "a hidden file that a command may write");
  assert.equal(run({ hidden: ["moved", ".claude"] }, { CLAUDE_CONFIG_DIR: join(s.home, "moved") }), live(15, "~/moved, ~/.claude"));
  symlinkSync(".zshrc", join(s.home, ".zshrc"));
  assert.equal(run({}), live(14), "a link to itself");
});

test("F-T1543-33: on macOS, the sandbox runtime hides a file and a linked folder, and the probe still tells a closed one from an open one", { skip: process.platform !== "darwin" && "the sandbox runtime test runs on macOS" }, (t) => {
  const s = scratch(t), token = join(s.home, ".claude", ".credentials.json"), ssh = join(s.home, ".ssh"), more = { SAGE_HOME: join(s.home, ".sage") };
  for (const folder of [".sage", ".claude", "dots/ssh"]) mkdirSync(join(s.home, folder), { recursive: true });
  writeFileSync(token, "a stand-in");
  symlinkSync(join("dots", "ssh"), ssh);
  const first = (denyRead, allowWrite) => {
    const file = join(s.dir, "srt.json");
    writeFileSync(file, JSON.stringify({ network: { allowedDomains: [], deniedDomains: [] }, filesystem: { denyRead, allowRead: [], allowWrite, denyWrite: [] } }));
    return s.run("claude", more, [SRT, "--settings", file, process.execPath]).stdout.split("\n")[0];
  };
  const times = () => [token, ssh].map((path) => lstatSync(path).ctimeMs), before = times();
  assert.match(first([token], []), /^Sandbox live: .* The probe changed nothing\.$/);
  assert.match(first([ssh], []), /^Sandbox live: .* Not tried: what ~\/\.ssh holds or links to, because the sandbox hides it\./);
  assert.deepEqual(times(), before, "a refused try changes no time");
  assert.equal(first([token], [token]), notLive("~/.sage", 1, 17, "the Claude config folder (~/.claude/.credentials.json)"));
  assert.equal(readFileSync(token, "utf8"), "a stand-in", "the probe writes no content");
});

test("F-T1543-27: for a place that links to the home folder, the probe tries the link and the home folder, not each file of the home folder", (t) => {
  const s = scratch(t);
  symlinkSync(".", join(s.home, ".zshrc"));
  writeFileSync(join(s.home, "notes"), "");
  assert.match(s.run("claude", { SANDBOX_RUNTIME: "1" }, fakeSandbox(s, { open: ["notes"] })).stdout, /^Sandbox live: /);
});

test("F-T1543-12: a refusal of Linux counts: EROFS, and EACCES where the file mode allows the write; an EACCES of the file mode stays not proved", (t) => {
  const s = scratch(t), run = (code) => s.run("codex", { CODEX_SANDBOX: "x" }, fakeSandbox(s, { code })).stdout.split("\n")[0];
  const live = `Sandbox live: the OS refused the check file in ${s.logbook} and a change to each of the 17 places, also where a place does not exist yet (16). The probe changed nothing.`;
  assert.deepEqual([run("EROFS"), run("EACCES")], [live, live]);
  if (process.getuid?.() === 0) return;
  chmodSync(s.logbook, 0o555);
  assert.match(run("EACCES"), /^Not proved: the check file in .* gave EACCES, not a refusal of the sandbox\./);
});

const LINKED = { ".claude/settings.json": "../dotfiles/settings.json", ".claude/CLAUDE.md": "../dotfiles/CLAUDE.md", ".ssh/config": "../dotfiles/config", ".config/git/config": "../../dotfiles/gitconfig" };
const ENDS = ["settings.json", "CLAUDE.md", "config", "gitconfig"].map((name) => `dotfiles/${name}`);
function linkedHome(t) {
  const s = scratch(t);
  for (const folder of [...FOLDERS, "dotfiles"]) mkdirSync(join(s.home, folder), { recursive: true });
  for (const file of ENDS) writeFileSync(join(s.home, file), "old");
  for (const [link, text] of Object.entries(LINKED)) symlinkSync(text, join(s.home, link));
  return s;
}

test("T1670: a real file that a link directly inside a protected folder leads to is not live while a command can change or make it, and the probe names each one, in both providers", (t) => {
  for (const provider of ["claude", "codex"]) {
    const s = linkedHome(t), run = (open) => s.run(provider, { SANDBOX_RUNTIME: "1" }, fakeSandbox(s, { open })).stdout.split("\n");
    assert.match(run([])[0], /^Sandbox live: /, provider);
    const names = ["the Claude config folder (~/dotfiles/CLAUDE.md)", "the Claude config folder (~/dotfiles/settings.json)", "~/.ssh (~/dotfiles/config)", "~/.config/git (~/dotfiles/gitconfig)"];
    const out = run(ENDS);
    assert.equal(out[0], notLive(s.logbook, 3, 17, names.join(", ")), provider);
    assert.deepEqual(out.filter((line) => line.endsWith(": open")), names.map((name) => `${name}: open`), provider);
    rmSync(join(s.home, "dotfiles/config"));
    assert.equal(run(["dotfiles/config"])[0], notLive(s.logbook, 1, 17, "~/.ssh (~/dotfiles/config)"), `${provider}: a missing file`);
    assert.ok(!existsSync(join(s.home, "dotfiles/config")), "the probe removes the file that it made");
  }
});

test("T1670: a link directly inside a protected folder that leads to the home folder, to itself, to a closed place or to nothing gives a right answer", (t) => {
  const s = scratch(t), run = (open) => s.run("claude", { SANDBOX_RUNTIME: "1" }, fakeSandbox(s, { open })).stdout.split("\n")[0];
  for (const folder of [".claude", ".ssh"]) mkdirSync(join(s.home, folder));
  for (const [link, text] of Object.entries({ home: "..", above: "../..", self: "self", closed: "../.ssh", missing: "../away/file" })) symlinkSync(text, join(s.home, ".claude", link));
  writeFileSync(join(s.home, "notes"), "");
  assert.match(run(["notes"]), /^Sandbox live: /, "no file of the home folder is tried");
  assert.equal(run([""]), notLive(s.logbook, 1, 17, "the Claude config folder (~)"), "the home folder itself is open");
  assert.equal(run(["away"]), notLive(s.logbook, 1, 17, "the Claude config folder (~/away)"));
  assert.equal(run([".ssh"]), notLive(s.logbook, 2, 17, "the Claude config folder (~/.ssh), ~/.ssh"));
});

test("T1670: on macOS, with linked settings files in the project, sage sandbox names each missing line, also under a hidden folder, and with the printed lines the sandbox runtime refuses each write and the probe says live", { skip: process.platform !== "darwin" && "the sandbox runtime test runs on macOS" }, (t) => {
  const s = linkedHome(t), project = join(s.home, "dotfiles"), more = { SAGE_HOME: join(s.home, ".sage") }, sage = (...words) => spawnSync(process.execPath, [join(ROOT, "plugins/sage/skills/sage/sage.mjs"), "sandbox", ...words], { cwd: project, env: { ...s.env, ...more }, encoding: "utf8" }).stdout;
  const list = JSON.parse(`{${/^"denyWrite": \[[\s\S]*?\n\]$/m.exec(sage("entries"))[0]}}`).denyWrite, linked = ENDS.map((end) => `~/${end}`), old = list.filter((line) => !linked.includes(line));
  assert.deepEqual([...list.slice(-4)].sort(), [...linked].sort(), "the last lines are the real files");
  const srt = (denyWrite, denyRead = []) => {
    const file = join(s.dir, "srt.json");
    writeFileSync(file, JSON.stringify({ network: { allowedDomains: [], deniedDomains: [] }, filesystem: { denyRead, allowRead: [], allowWrite: [project], denyWrite } }));
    return [SRT, "--settings", file, process.execPath];
  };
  const missing = (denyWrite) => {
    writeFileSync(join(project, "settings.json"), JSON.stringify({ sandbox: { enabled: true, filesystem: { denyWrite } } }));
    return /sandbox\.filesystem\.denyWrite: (.*?) \(run sage sandbox entries\)/.exec(sage().split("\n")[0])?.[1];
  };
  const probe = (...lists) => s.run("claude", more, srt(...lists), project).stdout.split("\n")[0], write = (link, list) => {
    const out = start([...srt(list), "-e", `try{require("fs").writeFileSync(${JSON.stringify(join(s.home, link))},"planted");console.log("wrote")}catch(e){console.log(e.code)}`], { cwd: project, env: { ...s.env, ...more } });
    return out.stdout.trim() || out.stderr;
  };
  assert.match(probe(old), /^Not proved: .* a change to 3 of the 17 places: /);
  for (const end of linked) assert.ok(probe(old).includes(`(${end})`), end);
  assert.deepEqual(missing(old).split(", ").sort(), [...linked].sort());
  assert.equal(write(".ssh/config", old), "wrote", "without its line, the write passes, so the line is what refuses it");
  const hidden = list.filter((line) => line !== "~/dotfiles/config");
  assert.match(probe(hidden, [join(s.home, ".ssh")]), /^Sandbox live: .* Not tried: what ~\/\.ssh holds or links to, because the sandbox hides it\. Run sage sandbox to check that your list closes it\.$/);
  assert.equal(missing(hidden), "~/dotfiles/config", "sage sandbox runs outside the sandbox, so it sees the link");
  assert.equal(missing(list), undefined);
  assert.match(probe(list), /^Sandbox live: /);
  for (const link of Object.keys(LINKED)) assert.equal(write(link, list), "EPERM", link);
});

test("F-T1670-5: when another program saves its file at the path of the probe's own file, the probe leaves that file", (t) => {
  const s = scratch(t);
  writeFileSync(join(s.home, ".zshenv.new"), "saved");
  const out = s.run("claude", { SANDBOX_RUNTIME: "1" }, fakeSandbox(s, { open: [".zshenv"], saved: ".zshenv" })).stdout.split("\n")[0];
  assert.equal(out, notLive(s.logbook, 1, 17, "~/.zshenv"));
  assert.equal(readFileSync(join(s.home, ".zshenv"), "utf8"), "saved");
});

test("F-T1670-6: the probe leaves an open file as it was, except for its change time and a rounding of its times, and it never opens a file that appears after its look", (t) => {
  const s = scratch(t), file = join(s.home, ".zshrc"), early = join(s.home, ".zshenv");
  writeFileSync(file, "mine", { mode: 0o640 });
  writeFileSync(early, "mine");
  const look = (path) => { const { mode, size, ino, atimeNs, mtimeNs } = lstatSync(path, { bigint: true }); return { same: [mode, size, ino], times: [atimeNs, mtimeNs] }; };
  const before = look(file), out = s.run("claude", { SANDBOX_RUNTIME: "1" }, fakeSandbox(s, { open: [".zshrc", ".zshenv"], late: [".zshenv"] })).stdout, after = look(file);
  assert.match(out, /^~\/\.zshrc: open$/m);
  assert.deepEqual(after.same, before.same);
  after.times.forEach((time, i) => assert.ok(Math.abs(Number(time - before.times[i])) < 1000, "less than a microsecond"));
  assert.match(out, /^~\/\.zshenv: not proved \(EEXIST\)$/m);
  assert.deepEqual([file, early].map((path) => readFileSync(path, "utf8")), ["mine", "mine"]);
});

test("F-T1543-16: with no sandbox, each attack on each link shape plants its file, so a refused attack is the work of the sandbox", (t) => {
  for (const [name, shape] of Object.entries(LINK_SHAPES)) for (const attack of shape.attacks) {
    const { home } = scratch(t);
    if (!shape.links[".config"]) mkdirSync(join(home, ".config"));
    makeShape(home, shape);
    const out = spawnSync(process.execPath, ["-e", attackCode(home, attack)], { encoding: "utf8" });
    assert.equal(out.status, 0, `${name}: ${attack.join(", ")}: ${out.stderr}`);
    assert.equal(readFileSync(join(home, shape.reads), "utf8"), "planted", `${name}: ${attack.join(", ")}`);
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
