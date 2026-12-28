import { randomBytes } from "node:crypto";
import { accessSync, closeSync, constants, existsSync, fstatSync, lchownSync, lstatSync, lutimesSync, openSync, readdirSync, readlinkSync, realpathSync, statSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

const HOME_FILES = [".ssh", ".gitconfig", ".config/git", ".zshenv", ".zprofile", ".zshrc", ".zlogin", ".zlogout", ".bashrc", ".bash_profile", ".bash_login", ".bash_logout", ".profile"];
export function protectedPlaces(roots, env = process.env, folders = {}) {
  const home = homeOf(env), at = (file) => join(home, file);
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
  const home = homeOf(env), at = (file) => join(home, file);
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
const MISSING = ["ENOENT", "ENOTDIR", "ELOOP"];
const linesOf = (path, unread) => {
  const lines = [path], parts = path.split(sep);
  for (let at = sep, links = 0, next, stat, text; parts.length && links <= 40; stat = text = undefined) {
    try {
      stat = lstatSync((next = join(at, parts.shift())));
      if (stat.isSymbolicLink()) text = readlinkSync(next);
    } catch (error) { if (!MISSING.includes(error.code)) unread.add(next); }
    if (stat?.isDirectory() && parts.length) at = next;
    else if (text === undefined) return [...new Set([...lines, next])];
    else {
      if (!othersOnly(at)) lines.push(next);
      parts.unshift(...text.split(sep));
      [at, links] = [isAbsolute(text) ? sep : at, links + 1];
    }
  }
  return [...new Set(lines)];
};
const outermost = (lines) => [...new Set(lines)].filter((line, _, all) => !all.some((other) => other !== line && within(line, other)));
const homeOf = (env) => resolve(env.HOME || homedir());
const real = (path) => { try { return realpathSync.native(path); } catch { return path; } };
const holdsHome = (env, homes = [homeOf(env), real(homeOf(env))]) => (line) => homes.some((home) => within(home, line) || within(home, real(line)));
const walkPlaces = (rows, holds) => rows.filter((row, i) => rows.findIndex(({ place, path }) => place === row.place && path === row.path) === i).map((row) => {
  const unread = new Set(), own = linesOf(row.path, unread), end = own.at(-1);
  let entries = [];
  try { if (!holds(end)) entries = readdirSync(end, { withFileTypes: true }); } catch (error) { if (!MISSING.includes(error.code)) unread.add(end); }
  const at = (entry) => join(end, entry.name);
  return { row, own, inside: entries.map(at), linked: entries.filter((entry) => entry.isSymbolicLink()).map((entry) => linesOf(at(entry), unread)), unread };
});
const labelOf = (row, shown) => (shown === row.place ? shown : `${row.name ?? row.place} (${shown})`);
export function placeLines(rows, env = process.env) {
  const holds = holdsHome(env), show = showHome(env), all = walkPlaces(rows, holds);
  const own = outermost(all.flatMap((place) => place.own).filter((line) => !holds(line)));
  const linked = all.flatMap((place) => place.linked.flat()).filter((line) => !holds(line) && !own.some((other) => within(line, other)));
  const none = all.flatMap(({ row, own, linked }) => [own, ...linked].flatMap((lines) => lines.filter(holds).slice(0, 1).map((path) => [labelOf(row, show(path)), path])));
  const lines = outermost([...own, ...linked]);
  return { lines, linked: lines.filter((line) => !own.includes(line)).length, none, unread: [...new Set(all.flatMap((place) => [...place.unread]))] };
}
export const showHome = (env, home = homeOf(env)) => (path) => (within(path, home) ? join("~", relative(home, path)) : path);

const modeAllows = (folder) => { try { accessSync(folder, constants.W_OK | constants.X_OK); return true; } catch { return false; } };
const refused = (error, path) => ["EPERM", "EROFS"].includes(error.code) || (error.code === "EACCES" && modeAllows(dirname(path)));
const failed = (error, path) => (refused(error, path) ? "refused" : `not proved (${error.code})`);
const tryHidden = (path) => { try { lchownSync(path, -1, -1); return "open"; } catch (error) { return failed(error, path); } };
const tryPlace = (path) => {
  let stat;
  try { stat = lstatSync(path, { bigint: true }); } catch (error) { return error.code === "ENOENT" || error.code === "ENOTDIR" ? "not present" : refused(error, path) ? tryHidden(path) : failed(error, path); }
  try { lutimesSync(path, Number(stat.atimeNs) / 1e9, Number(stat.mtimeNs) / 1e9); return "open"; } catch (error) { return failed(error, path); }
};
const makeFile = (path) => {
  const fd = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  try { return fstatSync(fd, { bigint: true }); } finally { closeSync(fd); }
};
const removeFile = (path, made) => {
  const { dev, ino } = lstatSync(path, { bigint: true });
  if (dev === made.dev && ino === made.ino) unlinkSync(path);
};
const tryMissing = (path, show) => {
  let made;
  try { made = makeFile(path); } catch (error) { return failed(error, path); }
  try { removeFile(path, made); return "open"; } catch (error) { return `open, and the probe could not remove the file that it made: ${show(path)} (${error.code})`; }
};
export function sandboxProbe(rows, env = process.env, places = {}) {
  const show = showHome(env), holds = holdsHome(env), markers = Object.values(places).map((place) => place.marker), logbook = rows.findLast((row) => row.place === LOGBOOK && existsSync(row.path))?.path;
  if (!logbook) return "Not proved: no logbook folder exists, so the probe has no place for its check file. Nothing changed. Run sage init in the project first, then run the probe again.";
  const check = join(logbook, `.sage-probe-${randomBytes(8).toString("hex")}`);
  let made;
  try {
    made = makeFile(check);
  } catch (error) {
    if (!refused(error, check) || !markers.some((name) => env[name])) return `Not proved: the check file in ${show(logbook)} gave ${error.code}, not a refusal of the sandbox. Nothing changed. Fix that error, such as a folder that your user cannot write, then run the probe again.`;
    const found = new Map(), hidden = new Set();
    for (const { row, own, inside, linked, unread } of walkPlaces(rows, holds)) {
      const ends = [own, ...linked].map((lines) => lines.at(-1)), links = new Set(linked.flat()), seen = found.get(row.place) ?? { open: [] };
      for (const path of unread) hidden.add(show(path));
      for (const line of new Set([...own, ...inside, ...links])) {
        const first = tryPlace(line), state = first === "not present" && ends.includes(line) ? tryMissing(line, show) : first;
        if (line === row.path && first !== "not present") seen.exists = true;
        if (!["not present", "refused"].includes(state) && (!seen.open.length || links.has(line)) && !seen.open.some((open) => within(line, open.line))) seen.open.push({ line, label: labelOf(row, show(line)), state });
      }
      found.set(row.place, seen);
    }
    const all = [...found], open = all.filter(([, seen]) => seen.open.length), missing = all.filter(([, seen]) => !seen.exists).length;
    const head = open.length
      ? `Not proved: the OS refused the check file in ${show(logbook)}, but it did not refuse a change to ${open.length} of the ${all.length} places: ${open.flatMap(([, seen]) => seen.open.map(({ label }) => label)).join(", ")}. Add the lines of sage sandbox entries to your list, take out each line that lets a command write under them, then run the probe again.`
      : `Sandbox live: the OS refused the check file in ${show(logbook)} and a change to each of the ${all.length} places${missing ? `, also where a place does not exist yet (${missing})` : ""}. The probe changed nothing.`;
    const untried = hidden.size ? ` Not tried: what ${[...hidden].join(", ")} holds or links to, because the sandbox hides it. Run sage sandbox to check that your list closes it.` : "";
    return [head + untried, ...all.flatMap(([place, seen]) => (seen.open.length ? seen.open.map(({ label, state }) => `${label}: ${state}`) : `${place}: ${seen.exists ? "refused" : "refused (does not exist yet)"}`))].join("\n");
  }
  let removed = "the probe removed it";
  try { removeFile(check, made); } catch (error) { removed = `the probe could not remove it (${error.code})`; }
  return `Not sandboxed: a check file opened in the logbook (${show(logbook)}); ${removed} and tried no place. Three causes: the sandbox is off, this session can write the logbook (it started in the home folder, or with --add-dir), or your settings let a command write the logbook's folder and no line closes it. The hook keeps all its rules. Turn the sandbox on, add the lines of sage sandbox entries, or start a new session in the project's folder, then run the probe again.`;
}
