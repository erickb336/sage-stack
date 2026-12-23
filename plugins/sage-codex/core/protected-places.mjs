import { randomBytes } from "node:crypto";
import { closeSync, constants, existsSync, lstatSync, lutimesSync, openSync, readlinkSync, statSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

const HOME_FILES = [".ssh", ".gitconfig", ".config/git", ".zshenv", ".zprofile", ".zshrc", ".zlogin", ".zlogout", ".bashrc", ".bash_profile", ".bash_login", ".bash_logout", ".profile"];
export function protectedPlaces(roots, env = process.env, folders = {}) {
  const home = resolve(env.HOME || homedir()), at = (file) => join(home, file);
  const rows = (place, ...lines) => lines.filter((line) => line.path).map((line) => ({ place, ...line, path: resolve(line.path) }));
  return [
    ...rows(LOGBOOK, ...roots.map((path) => ({ path }))),
    ...rows("~/.claude", { path: folders.claude, name: "the Claude config folder" }, { path: at(".claude") }),
    ...rows("~/.claude.json", { path: at(".claude.json"), prefix: true }, { path: at(".claude.json.backup") }),
    ...rows("~/.codex", { path: folders.codex, name: "the Codex config folder" }, { path: at(".codex") }),
    ...HOME_FILES.flatMap((file) => rows(`~/${file}`, { path: at(file) })),
  ];
}

export const LOGBOOK = "the logbook", BOARD = "the board's state (~/.config/sage-board)";
const CREDENTIALS = [".aws", ".netrc", ".npmrc", ".docker/config.json", ".gnupg", ".git-credentials", ".kube/config"];
export function hardPlaces(roots, env = process.env, folders = {}, { plugin, checkouts = [] } = {}) {
  const home = resolve(env.HOME || homedir()), at = (file) => join(home, file);
  const each = (folder, dot) => [...new Set([folders[folder], at(dot)].filter(Boolean).map((path) => resolve(path)))];
  const line = (place, path, more = {}) => ({ place, path: resolve(path), ...more });
  const sandbox = protectedPlaces(roots, env, folders).map((row) => ({ ...row, ...(["~/.ssh", "~/.claude.json"].includes(row.place) ? { read: true } : {}) }));
  return [
    ...sandbox,
    ...CREDENTIALS.map((file) => line(`~/${file}`, at(file), { read: true })),
    line("~/.config/gh", at(".config/gh")),
    line("~/.config/gh/hosts.yml", at(".config/gh/hosts.yml"), { read: true }),
    line(BOARD, at(".config/sage-board")),
    ...["board.json", "state"].map((file) => line(BOARD, at(`.config/sage-board/${file}`), { read: true })),
    line(BOARD, at(".config/sage-board/.board-"), { read: true, prefix: true }),
    ...each("claude", ".claude").flatMap((dir) => [line("~/.claude.json", join(dir, ".claude.json"), { read: true }), line("~/.claude/.credentials.json", join(dir, ".credentials.json"), { read: true }), line("~/.claude/settings*.json", join(dir, "settings"), { read: true, prefix: true })]),
    ...each("codex", ".codex").flatMap((dir) => [line("~/.codex/auth.json", join(dir, "auth.json"), { read: true }), line("~/.codex/config.toml", join(dir, "config.toml"), { read: true }), line("Codex's work trees", join(dir, "worktrees"), { open: true })]),
    ...(plugin ? [line("the sage plugin's folder", plugin)] : []),
    ...checkouts.flatMap((dir) => [".codex", ".claude/settings.json", ".claude/settings.local.json"].map((file) => line(file === ".codex" ? "the project's .codex folder" : "the project's Claude settings", join(dir, file), { inner: true }))),
  ];
}

const within = (path, root) => path === root || path.startsWith(root.endsWith(sep) ? root : root + sep);
const othersOnly = (folder) => { const { uid, mode } = statSync(folder); return uid !== process.getuid?.() && !(mode & 0o022); };
const linesOf = (row) => {
  const lines = [row.path], parts = row.path.split(sep);
  for (let at = sep, links = 0, next, stat; parts.length && links <= 40; stat = undefined) {
    try { stat = lstatSync((next = join(at, parts.shift()))); } catch {}
    if (stat?.isDirectory() && parts.length) at = next;
    else if (!stat?.isSymbolicLink()) return [...new Set([...lines, next])];
    else {
      const text = readlinkSync(next);
      if (!othersOnly(at)) lines.push(next);
      parts.unshift(...text.split(sep));
      [at, links] = [isAbsolute(text) ? sep : at, links + 1];
    }
  }
  return [...new Set(lines)];
};
const outermost = (lines) => [...new Set(lines)].filter((line, _, all) => !all.some((other) => other !== line && within(line, other)));
export const placeLines = (rows) => outermost(rows.flatMap(linesOf));
export const showHome = (env, home = resolve(env.HOME || homedir())) => (path) => (within(path, home) ? join("~", relative(home, path)) : path);

const REFUSED = new Set(["EPERM", "EROFS"]);
const tryPlace = (path) => {
  let stat;
  try { stat = lstatSync(path, { bigint: true }); } catch (error) { return error.code === "ENOENT" || error.code === "ENOTDIR" ? "not present" : `not proved (${error.code})`; }
  try { lutimesSync(path, Number(stat.atimeNs) / 1e9, Number(stat.mtimeNs) / 1e9); return "open"; } catch (error) { return REFUSED.has(error.code) ? "refused" : `not proved (${error.code})`; }
};
const makeFile = (path) => closeSync(openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600));
const tryMissing = (path, show) => {
  try { makeFile(path); } catch (error) { return REFUSED.has(error.code) ? "refused" : `not proved (${error.code})`; }
  try { unlinkSync(path); return "open"; } catch (error) { return `open, and the probe could not remove the file that it made: ${show(path)} (${error.code})`; }
};
export function sandboxProbe(rows, env = process.env, places = {}) {
  const show = showHome(env), markers = Object.values(places).map((place) => place.marker), logbook = rows.findLast((row) => row.place === "the logbook" && existsSync(row.path))?.path;
  if (!logbook) return "Not proved: no logbook folder exists, so the probe has no place for its check file. Nothing changed. Run sage init in the project first, then run the probe again.";
  const check = join(logbook, `.sage-probe-${randomBytes(8).toString("hex")}`);
  try {
    makeFile(check);
  } catch (error) {
    if (!REFUSED.has(error.code) || !markers.some((name) => env[name])) return `Not proved: the check file in ${show(logbook)} gave ${error.code}, not a refusal of the sandbox. Nothing changed. Fix that error, such as a folder that your user cannot write, then run the probe again.`;
    const states = new Map();
    for (const row of rows) {
      const lines = linesOf(row), found = lines.map(tryPlace);
      if (found[0] !== "not present" && found.at(-1) === "not present") found.push(tryMissing(lines.at(-1), show));
      states.set(row.place, [...(states.get(row.place) ?? []), ...found]);
    }
    const all = [...states].map(([place, list]) => [place, list.find((state) => state !== "not present" && state !== "refused") ?? (list.includes("refused") ? "refused" : "not present")]);
    const present = all.filter(([, state]) => state !== "not present"), open = present.filter(([, state]) => state !== "refused");
    const head = open.length
      ? `Sandbox live, but ${open.length} of the ${present.length} places that exist ${open.length === 1 ? "is" : "are"} not refused: ${open.map(([place]) => place).join(", ")}. Add the lines of sage sandbox entries to your list, then run the probe again.`
      : `Sandbox live: the OS refused the check file in ${show(logbook)} and each of the ${present.length} places that exist; ${all.length - present.length} ${all.length - present.length === 1 ? "does" : "do"} not exist. The probe changed nothing.`;
    return [head, ...all.map(([place, state]) => `${place}: ${state}`)].join("\n");
  }
  let removed = "the probe removed it";
  try { unlinkSync(check); } catch (error) { removed = `the probe could not remove it (${error.code})`; }
  return `Not sandboxed: a check file opened in the logbook (${show(logbook)}); ${removed} and tried no place. Two causes: the sandbox is off, or this session can write the logbook (it started in the home folder, or with --add-dir). The hook keeps all its rules. Turn the sandbox on, or start a new session in the project's folder, then run the probe again.`;
}
