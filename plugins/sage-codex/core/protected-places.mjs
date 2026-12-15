import { randomBytes } from "node:crypto";
import { closeSync, constants, openSync, realpathSync, statSync, unlinkSync, utimesSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

const HOME_FILES = [".ssh", ".gitconfig", ".config/git", ".zshenv", ".zprofile", ".zshrc", ".zlogin", ".zlogout", ".bashrc", ".bash_profile", ".bash_login", ".bash_logout", ".profile"];
export function protectedPlaces(roots, env = process.env, folders = {}) {
  const home = resolve(env.HOME || homedir()), at = (file) => join(home, file);
  const rows = (place, ...lines) => lines.filter((line) => line.path).map((line) => ({ place, ...line, path: resolve(line.path) }));
  return [
    ...rows("the logbook", ...roots.map((path) => ({ path }))),
    ...rows("~/.claude", { path: folders.claude, name: "the Claude config folder" }, { path: at(".claude") }),
    ...rows("~/.claude.json", { path: at(".claude.json"), prefix: true }, { path: at(".claude.json.backup") }),
    ...rows("~/.codex", { path: folders.codex, name: "the Codex config folder" }, { path: at(".codex") }),
    ...HOME_FILES.flatMap((file) => rows(`~/${file}`, { path: at(file) })),
  ];
}
export const settingsFolders = (places) => ({ claude: dirname(places.claude.user), codex: dirname(places.codex.user) });

const within = (path, root) => path === root || path.startsWith(root.endsWith(sep) ? root : root + sep);
function realOf(path) {
  try { return realpathSync(path); } catch { return dirname(path) === path ? path : join(realOf(dirname(path)), basename(path)); }
}
const linesOf = (row) => [...new Set([row.path, realOf(row.path)])];
const outermost = (lines) => [...new Set(lines)].filter((line, _, all) => !all.some((other) => other !== line && within(line, other)));
export const placeLines = (rows) => outermost(rows.flatMap(linesOf));
export const showHome = (env) => {
  const home = resolve(env.HOME || homedir());
  return (path) => (within(path, home) ? join("~", relative(home, path)) : path);
};

export function closedPlaces(rows, listed) {
  const covered = (line) => listed.some((path) => within(line, path)), places = new Map();
  for (const row of rows) places.set(row.place, (places.get(row.place) ?? true) && linesOf(row).every(covered));
  return { closed: [...places.values()].filter(Boolean).length, total: places.size, open: placeLines(rows).filter((line) => !covered(line)) };
}

const REFUSED = new Set(["EPERM", "EACCES", "EROFS"]);
const exists = (path) => { try { return !!statSync(path); } catch { return false; } };
const tryPlace = (path) => {
  let stat;
  try { stat = statSync(path, { bigint: true }); } catch (error) { return error.code === "ENOENT" || error.code === "ENOTDIR" ? "not present" : `not proved (${error.code})`; }
  try { utimesSync(path, Number(stat.atimeNs) / 1e9, Number(stat.mtimeNs) / 1e9); return "open"; } catch (error) { return REFUSED.has(error.code) ? "refused" : `not proved (${error.code})`; }
};
export function sandboxProbe(rows, env = process.env) {
  const show = showHome(env), logbook = rows.findLast((row) => row.place === "the logbook" && exists(row.path))?.path;
  if (!logbook) return "Not proved: no logbook folder exists, so the probe has no place for its check file. Nothing changed.";
  const check = join(logbook, `.sage-probe-${randomBytes(8).toString("hex")}`);
  try {
    closeSync(openSync(check, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600));
  } catch (error) {
    if (!REFUSED.has(error.code)) return `Not proved: the check file in ${show(logbook)} gave ${error.code}, not a refusal of the sandbox. Nothing changed.`;
    const states = new Map();
    for (const row of rows) states.set(row.place, [...(states.get(row.place) ?? []), tryPlace(row.path)]);
    const all = [...states].map(([place, list]) => [place, list.find((state) => state !== "not present" && state !== "refused") ?? (list.includes("refused") ? "refused" : "not present")]);
    const present = all.filter(([, state]) => state !== "not present"), open = present.filter(([, state]) => state !== "refused");
    const head = open.length
      ? `Sandbox live, but ${open.length} of the ${present.length} places that exist ${open.length === 1 ? "is" : "are"} not refused: ${open.map(([place]) => place).join(", ")}. Run sage sandbox: its count names the lines that your list misses.`
      : `Sandbox live: the OS refused the check file in ${show(logbook)} and each of the ${present.length} places that exist; ${all.length - present.length} do not exist. The probe changed nothing.`;
    return [head, ...all.map(([place, state]) => `${place}: ${state}`)].join("\n");
  }
  try { unlinkSync(check); } catch {}
  return `Not sandboxed: a check file opened in the logbook (${show(logbook)}); the probe removed it and tried no place. Two causes: the sandbox is off, or this session can write the logbook (it started in the home folder, or with --add-dir). The hook keeps all its rules. Turn the sandbox on, or start a new session in the project's folder, then run the probe again.`;
}
