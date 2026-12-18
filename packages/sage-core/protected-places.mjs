import { randomBytes } from "node:crypto";
import { closeSync, constants, existsSync, lstatSync, lutimesSync, openSync, readlinkSync, statSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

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

export const within = (path, root) => path === root || path.startsWith(root.endsWith(sep) ? root : root + sep);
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

export function closedPlaces(rows, closes) {
  const lines = placeLines(rows), shut = lines.filter(closes), places = new Map();
  for (const row of rows) places.set(row.place, (places.get(row.place) ?? true) && linesOf(row).every((line) => shut.some((top) => within(line, top))));
  return { closed: [...places.values()].filter(Boolean).length, total: places.size, open: lines.filter((line) => !shut.includes(line)) };
}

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
      ? `Sandbox live, but ${open.length} of the ${present.length} places that exist ${open.length === 1 ? "is" : "are"} not refused: ${open.map(([place]) => place).join(", ")}. Run sage sandbox: its count names the lines that your list misses.`
      : `Sandbox live: the OS refused the check file in ${show(logbook)} and each of the ${present.length} places that exist; ${all.length - present.length} ${all.length - present.length === 1 ? "does" : "do"} not exist. The probe changed nothing.`;
    return [head, ...all.map(([place, state]) => `${place}: ${state}`)].join("\n");
  }
  let removed = "the probe removed it";
  try { unlinkSync(check); } catch (error) { removed = `the probe could not remove it (${error.code})`; }
  return `Not sandboxed: a check file opened in the logbook (${show(logbook)}); ${removed} and tried no place. Two causes: the sandbox is off, or this session can write the logbook (it started in the home folder, or with --add-dir). The hook keeps all its rules. Turn the sandbox on, or start a new session in the project's folder, then run the probe again.`;
}
