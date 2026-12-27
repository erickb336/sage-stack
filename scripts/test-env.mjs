const LEAKS = /^(?:SAGE_|GIT_|GH_(?!CONFIG_DIR$)|GITHUB_|CLAUDE_|AGENT_KIT_|FAKE_GH_|CODEX_HOME$|XDG_CONFIG_HOME$)/;
for (const name of Object.keys(process.env)) if (LEAKS.test(name)) delete process.env[name];
import { mkdtempSync, realpathSync, rmSync, statSync } from "node:fs";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
process.env.TMPDIR = realpathSync(tmpdir());
const startHome = process.env.HOME;
if (startHome && !process.env.PLAYWRIGHT_BROWSERS_PATH && process.platform !== "win32") process.env.PLAYWRIGHT_BROWSERS_PATH = join(process.platform === "darwin" ? join(startHome, "Library", "Caches") : process.env.XDG_CACHE_HOME || join(startHome, ".cache"), "ms-playwright");
const scratchHome = mkdtempSync(join(tmpdir(), "sage-test-home-"));
process.env.HOME = scratchHome;
process.on("exit", () => rmSync(scratchHome, { recursive: true, force: true }));
process.env.SAGE_SHARED_HOME = join(tmpdir(), `sage-test-shared-${process.pid}`);
process.on("exit", () => rmSync(process.env.SAGE_SHARED_HOME, { recursive: true, force: true }));
process.env.GIT_CONFIG_GLOBAL = "/dev/null";
process.env.PATH = `${join(import.meta.dirname, "fixtures", "fake-gh")}:${process.env.PATH}`;
process.env.GIT_CONFIG_NOSYSTEM = "1";
process.env.GIT_ALLOW_PROTOCOL = "file";

process.env.SAGE_TEST_MACHINE_ID = "test-machine";
const { LOG, withGuard } = createRequire(import.meta.url)("./fixtures/owner-board-guard.mjs");
process.env.NODE_OPTIONS = withGuard(process.env.NODE_OPTIONS);

import os from "node:os";
import childProcess from "node:child_process";
const homedir = os.homedir, stat = statSync, reached = [];
const account = (() => { try { return os.userInfo().homedir; } catch { return undefined; } })();
const folderId = (path) => {
  try { const { dev, ino } = stat(path, { bigint: true }); return `${dev}:${ino}`; } catch {
    const full = resolve(path), parent = dirname(full);
    return parent === full ? full : join(folderId(parent), basename(full));
  }
};
const isRealHome = (path) => [startHome, account].some((home) => home && folderId(home) === folderId(path));
const callerOf = (stack) => (stack.split("\n")[2] ?? "").trim();
const refuse = (what, caller) => {
  reached.push(caller);
  throw new Error(`a test reached the real home folder: ${what} ${caller}. Give that env a scratch HOME.`);
};
os.homedir = () => {
  const home = homedir(), caller = callerOf(new Error().stack);
  return isRealHome(home) && !caller.includes("/node_modules/") ? refuse("os.homedir()", caller) : home;
};
for (const name of ["spawn", "spawnSync", "execFile", "execFileSync", "exec", "execSync", "fork"]) {
  const call = childProcess[name];
  childProcess[name] = function (...args) {
    const options = args.find((arg) => arg && typeof arg === "object" && !Array.isArray(arg)), caller = callerOf(new Error().stack);
    if (options?.env && !caller.includes("/node_modules/")) {
      if (!options.env.HOME) refuse(`${name}() with an env that has no HOME`, caller);
      if (isRealHome(options.env.HOME)) refuse(`${name}() with an env whose HOME is the real home`, caller);
    }
    if (options?.env) { options.env.NODE_OPTIONS = withGuard(options.env.NODE_OPTIONS ?? ""); options.env[LOG] ??= process.env[LOG]; }
    if (options?.env && !["NODE_TEST_CONTEXT", "SAGE_TEST_PIDS", "SAGE_TEST_MACHINE_ID"].some((mark) => Object.hasOwn(options.env, mark))) options.env.SAGE_TEST_PIDS = "{}";
    return call.apply(this, args);
  };
}
syncBuiltinESMExports();
process.on("exit", () => {
  if (!reached.length) return;
  console.error(`A test reached the real home folder (T944, T969). Give each env a scratch HOME:\n${reached.join("\n")}`);
  process.exitCode = 1;
});

const temps = [];
process.on("exit", () => { for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });
export function tempDir(prefix, t) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  if (t) t.after(() => rmSync(dir, { recursive: true, force: true }));
  else temps.push(dir);
  return dir;
}
export const gitEnv = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
export function gitRepo(path, { commit = true } = {}) {
  childProcess.execFileSync("git", ["init", "-q", "-b", "main", path]);
  if (commit) childProcess.execFileSync("git", ["-C", path, "commit", "-q", "--allow-empty", "-m", "first"], { env: gitEnv });
  return path;
}
export function homeEnv(base, more = {}) {
  const env = { ...process.env, HOME: join(base, "home"), CLAUDE_CONFIG_DIR: join(base, "claude"), CODEX_HOME: join(base, "codex"), SAGE_SHARED_HOME: join(base, "shared"), SAGE_TEST_PIDS: "{}" };
  delete env.SAGE_HOME;
  return Object.assign(env, more);
}
