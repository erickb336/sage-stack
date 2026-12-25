import { flowOf, pastBodies, readDelimiter, shellCommands, programsRun } from "./command-reader.mjs";
import { OUTPUT_TARGETS, curlTargets, ghTargets, given, gitOutputTargets, optionsOf } from "./output-writes.mjs";
import { GIT_VALUE, gitSubcommand, programName } from "./command-policy.mjs";
import { GIT_READ_MS, timeLeft } from "./host-limits.mjs";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";

const POWERSHELL_WRITES = ["set-content", "out-file", "add-content", "copy-item", "move-item", "remove-item", "rename-item", "new-item", "ni", "sc", "ac", "del"];
const AWKS = ["awk", "gawk", "mawk", "nawk"], SORTS = ["sort", "gsort"];
function toFile({ operator: op, target: to }) {
  if (op === "<" || op === "<&" || (op === ">&" && /^(?:\d+-?|-)$/.test(to))) return false;
  return !/^\/dev\/(?:null|stdout|stderr)$/.test(to);
}
const FIND_READS = /^(?:ls|cat|head|tail|wc|stat|grep|egrep|fgrep|echo|printf|jq|cut)$/;
function modeTargets(name, args) {
  const operands = [];
  let reference = false;
  for (let k = 0; k < args.length; k++) {
    const arg = args[k];
    if (arg.startsWith("-") && arg !== "-" && !(name === "chmod" && /^-[rwxXst]+$/.test(arg) && !operands.length && !reference)) {
      if (arg === "--") { operands.push(...args.slice(k + 1)); break; }
      if (/^--reference(?:=|$)/.test(arg)) { reference = true; if (!arg.includes("=")) k++; }
      continue;
    }
    operands.push(arg);
  }
  return reference ? operands : operands.slice(1);
}
const GIT_CHANGES = /^(?:checkout|switch|restore|reset|clean|apply|am|merge|pull|rebase|cherry-pick|revert|commit|add|rm|mv)$/;
const GIT_DRY = { clean: /^(?:-[a-zA-Z]*n[a-zA-Z]*|--dry-run)$/, add: /^(?:-[a-zA-Z]*n[a-zA-Z]*|--dry-run)$/, commit: /^--dry-run$/, apply: /^--(?:check|stat|numstat|summary)$/ };
const BRANCH_CHANGES = /^(?:-[a-zA-Z]*(?:[dDmMcCf][a-zA-Z]*|u.*)|--(?:delete|move|copy|force|set-upstream-to|unset-upstream|edit-description)(?:=.*)?)$/;
const BRANCH_VALUE = /^--(?:sort|format|contains|no-contains|merged|no-merged|points-at)$/;
const CONFIG_CHANGES = /^(?:--(?:unset|unset-all|add|replace-all|rename-section|remove-section|edit)|-e)$/;
const CONFIG_VALUE = /^(?:-f|--file|--blob|--type|--default|--comment|--value)$/;
const CONFIG_READS = /^--(?:get|get-all|get-regexp|get-urlmatch|get-color|get-colorbool|list|show-origin|show-scope|name-only|null)$|^-[lz]$/;
const CHECKOUT_BRANCH = /^(?:-[a-zA-Z]*[bBt]|--(?:orphan|track))/;
function gitDestroys(sub, rest, isFile) {
  const options = rest.slice(0, rest.includes("--") ? rest.indexOf("--") : undefined);
  if (sub === "reset") return options.includes("--hard");
  if (sub === "checkout") {
    if (rest.includes("--") || options.some((a) => a === "." || /^(?:-f|--force)$/.test(a))) return true;
    const names = options.filter((a) => !a.startsWith("-"));
    return !options.some((a) => CHECKOUT_BRANCH.test(a)) && (names.length > 1 || names.some(isFile));
  }
  if (sub === "rm") return !options.some((a) => GIT_DRY.add.test(a) || a === "--cached") && options.some((a) => /^(?:-[a-zA-Z]*f[a-zA-Z]*|--force)$/.test(a));
  if (sub === "switch") return options.some((a) => /^(?:-f|--force|--discard-changes)$/.test(a));
  if (sub === "clean") return !options.some((a) => GIT_DRY.clean.test(a)) && options.some((a) => /^(?:-[a-zA-Z]*f[a-zA-Z]*|--force)$/.test(a));
  if (sub !== "restore") return false;
  let staged = false, worktree = false;
  for (let i = 0; i < options.length; i++) {
    const a = options[i];
    if (a === "--staged") staged = true;
    else if (a === "--worktree") worktree = true;
    else if (a === "--source") i++;
    else if (/^-[^-]/.test(a)) {
      for (const c of a.slice(1)) {
        if (c === "S") staged = true;
        if (c === "W") worktree = true;
        if (c === "s") { if (a.endsWith("s") && a.indexOf("s") === a.length - 1) i++; break; }
      }
    }
  }
  return worktree || !staged;
}
const CLONE_VALUE = /^(?:-[obucj]|--(?:origin|branch|initial-branch|upload-pack|reference|reference-if-able|depth|shallow-since|shallow-exclude|config|template|jobs|filter|server-option|bundle-uri|ref-format|object-format|revision))$/;
const repoName = (url) => url && basename(url.replace(/\/+$/, "").replace(/\/\.git$/, "").replace(/^[^/]*:/, "")).replace(/\.(?:git|bundle)$/, "") || undefined;
function gitTargets(args, destroys) {
  let tree = ".", gitDir, k = 0;
  const from = (folder) => (isAbsolute(folder) || /^~(?:\/|$)/.test(folder) ? folder : MARK.test(tree) ? `${tree}/${folder}` : join(tree, folder));
  for (; args[k]?.startsWith("-"); k++) {
    const named = /^(-C|--git-dir|--work-tree)(?:=(.*))?$/.exec(args[k]), value = named?.[2] ?? (named && args[k + 1]);
    if (named?.[1] === "--git-dir") gitDir = value === undefined ? true : from(value);
    else if (named) tree = value === undefined ? true : from(value);
    if (GIT_VALUE.test(args[k])) k++;
  }
  if (tree === true || gitDir === true) return true;
  const places = [tree, ...(gitDir ? [gitDir] : [])];
  if (destroys && args[k] === "worktree" && args[k + 1] === "remove") {
    const words = args.slice(k + 2);
    return words.some((a) => /^(?:-f+|--force)$/.test(a)) ? gitTargets(words.every((a) => a.startsWith("-")) ? [...args, UNKNOWN] : args) : [];
  }
  if (destroys) return !gitDestroys(args[k] ?? "", args.slice(k + 1), (word) => destroys(tree, word)) ? [] : places;
  const sub = args[k] ?? "", rest = args.slice(k + 1);
  if (GIT_CHANGES.test(sub)) return Object.hasOwn(GIT_DRY, sub) && rest.some((a) => GIT_DRY[sub].test(a)) ? [] : places;
  if (sub === "branch") {
    for (let i = 0; i < rest.length; i++) {
      if (BRANCH_VALUE.test(rest[i])) i++;
      else if (BRANCH_CHANGES.test(rest[i])) return places;
    }
    return [];
  }
  const into = (paths) => paths.map(from);
  if (sub === "config") {
    const operands = [];
    let change = false, file = places;
    for (let i = 0; i < rest.length; i++) {
      const named = /^(?:-f|--file)(?:=(.*))?$/.exec(rest[i]);
      if (named) file = into([named[1] ?? rest[++i] ?? "."]);
      else if (rest[i] === "--global") file = ["~/.gitconfig"];
      else if (rest[i] === "--system") file = ["/etc/gitconfig"];
      else if (CONFIG_CHANGES.test(rest[i])) change = true;
      else if (CONFIG_READS.test(rest[i])) return [];
      else if (CONFIG_VALUE.test(rest[i])) i++;
      else if (!rest[i].startsWith("-")) operands.push(rest[i]);
    }
    change ||= /^(?:set|unset|rename-section|remove-section|edit)$/.test(operands[0] ?? "") || (operands.length > 1 && !/^(?:get|list)$/.test(operands[0]));
    return change ? file : [];
  }
  if (sub === "remote" || sub === "symbolic-ref") {
    const words = rest.filter((a) => !a.startsWith("-"));
    return (sub === "remote" ? words.length && !/^(?:show|get-url)$/.test(words[0]) : words.length > 1) ? places : [];
  }
  if (sub === "clone" || sub === "init") {
    const operands = [], gitDirs = [];
    for (let i = 0; i < rest.length; i++) {
      const separate = /^--separate-git-dir(?:=(.*))?$/.exec(rest[i]);
      if (rest[i] === "--") { operands.push(...rest.slice(i + 1)); break; }
      if (separate) gitDirs.push(separate[1] ?? rest[++i]);
      else if (CLONE_VALUE.test(rest[i])) i++;
      else if (!rest[i].startsWith("-")) operands.push(rest[i]);
    }
    const dir = sub === "init" ? operands[0] ?? "." : operands[1] ?? repoName(operands[0]);
    return dir === undefined || gitDirs.includes(undefined) ? true : into([dir, ...gitDirs]);
  }
  if (sub === "archive" || sub === "format-patch") {
    const option = sub === "archive" ? /^(?:-o|--output)(?:=(.*))?$/ : /^(?:-o|--output-directory|--output)(?:=(.*))?$/;
    for (let i = 0; i < rest.length && rest[i] !== "--"; i++) {
      const out = option.exec(rest[i]);
      if (out) return out[1] ?? rest[i + 1] ? into([out[1] ?? rest[i + 1]]) : true;
    }
    return sub === "format-patch" && !rest.includes("--stdout") ? [tree] : [];
  }
  if (sub === "bundle" && rest[0] === "create") {
    const file = rest.slice(1).find((a) => !a.startsWith("-"));
    return file === undefined ? true : file === "-" ? [] : into([file]);
  }
  if (sub === "worktree" && /^(?:add|move|remove)$/.test(rest[0] ?? "")) {
    const paths = [];
    for (let i = 1; i < rest.length; i++) {
      if (/^(?:-b|-B|--reason)$/.test(rest[i])) i++;
      else if (!rest[i].startsWith("-")) paths.push(rest[i]);
    }
    const changed = rest[0] === "move" ? paths.slice(0, 2) : paths.slice(0, 1);
    return changed.length ? into(changed) : true;
  }
  return [];
}
export const gitChanges = (args) => [gitTargets(args)].flat().length > 0;
let seenPaths;
const onePass = (work) => { const outer = seenPaths; seenPaths ??= new Map(); try { return work(); } finally { seenPaths = outer; } };
function realPath(path, links = 40) {
  if (!seenPaths) return walkPath(path, links);
  const key = `${links}:${path}`;
  if (!seenPaths.has(key)) seenPaths.set(key, walkPath(path, links));
  return seenPaths.get(key);
}
function walkPath(path, links) {
  try { return realpathSync.native(path); } catch {}
  let target;
  try { if (links && lstatSync(path).isSymbolicLink()) target = readlinkSync(path); } catch {}
  if (target !== undefined) return realPath(isAbsolute(target) ? target : `${realPath(dirname(path), links - 1)}/${target}`, links - 1);
  return dirname(path) === path ? path : join(realPath(dirname(path), links), basename(path));
}
const under = (path, folder) => path.startsWith(folder.endsWith(sep) ? folder : folder + sep);
const meets = (path, folder) => path === folder || under(path, folder) || under(folder, path);
export function pathsOf(word, dir, follow = true) {
  const written = isAbsolute(word) ? word : `${resolve(dir)}/${word}`;
  return [...new Set([resolve(written), written].flatMap((absolute) => [join(realPath(dirname(absolute)), basename(absolute)), ...(follow ? [realPath(absolute)] : [])]))];
}
export function scratchTarget(path, cwd, scratch) {
  if (/[$`*?[\]{}~!]/.test(path)) return false;
  const project = mainCheckout(realPath(resolve(cwd)));
  return pathsOf(path, cwd).every((at) => !meets(at, project) && scratch.some((folder) => under(at, realPath(resolve(folder)))));
}
const placesOf = (cwd, scratch, protect, project) => ({
  open: scratch.map((folder) => realPath(resolve(folder))),
  places: [...(project ? checkouts(cwd, scratch).map((path) => ({ path, name: "the project's checkout" })) : []), ...protect.flatMap((p) => [...new Set([resolve(p.path), ...pathsOf(p.path, "")])].map((path) => ({ ...p, path, prefix: p.prefix && join(realPath(dirname(resolve(p.path))), basename(p.path)) })))],
});
function protectedHit({ target, dir, uncertainDirectory, link = false }, cwd, scratch, { home, protect, holds = true, project = true, ready }) {
  const word = knownPart(target, home);
  if (word === undefined || (uncertainDirectory && !isAbsolute(word))) return undefined;
  const paths = pathsOf(word, dir ?? cwd, !(link && !/\/\.?$/.test(word)));
  const { open, places } = ready ?? placesOf(cwd, scratch, protect, project);
  const hits = ({ path: folder, prefix, inner }, path) => (path === folder || under(path, folder) || (holds && !inner && under(folder, path)) || (prefix && path.startsWith(prefix))) && !open.some((inner) => under(inner, folder) && under(path, inner));
  const name = paths.flatMap((path) => places.filter((p) => hits(p, path)))[0]?.name, owner = typeof home === "string" && realPath(resolve(home));
  return name && owner && paths.some((path) => path === owner || under(owner, path)) ? "the home folder" : name;
}
export const placeHit = (path, cwd, open, { home, protect, holds = false }) => protectedHit({ target: path }, cwd, open, { home, protect, holds, project: false });
function checkouts(cwd, scratch) {
  const main = mainCheckout(realPath(resolve(cwd))), list = join(main, ".git", "worktrees"), folders = [main];
  let names = [];
  try { names = readdirSync(list); } catch {}
  for (const name of names) {
    let gitdir;
    try { gitdir = readFileSync(join(list, name, "gitdir"), "utf8").trim(); } catch { continue; }
    const tree = realPath(dirname(resolve(list, name, gitdir)));
    if (!scratch.some((folder) => under(tree, realPath(resolve(folder))))) folders.push(tree);
  }
  return folders;
}
const WALK_MAX = 2000;
export function holdsWorkTree(path) {
  const folders = [path];
  for (let i = 0; i < folders.length; i++) {
    if (i === WALK_MAX) return true;
    let entries;
    try { entries = readdirSync(folders[i], { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (entry.name === ".git") return true;
      if (entry.isDirectory()) folders.push(join(folders[i], entry.name));
    }
  }
  return false;
}
export const projectCheckouts = (cwd, scratch = []) => checkouts(cwd, scratch).filter((dir) => existsSync(join(dir, ".git")));
export const projectCheckout = (cwd) => { const main = mainCheckout(realPath(resolve(cwd))); return existsSync(join(main, ".git")) ? main : undefined; };
function mainCheckout(folder) {
  for (let dir = folder; ; dir = dirname(dir)) {
    const marker = join(dir, ".git"), stat = statSync(marker, { throwIfNoEntry: false });
    if (stat?.isFile()) {
      const gitdir = /^gitdir: (.+)$/m.exec(readFileSync(marker, "utf8"))?.[1].trim(), worktrees = gitdir && dirname(resolve(dir, gitdir));
      return worktrees && basename(worktrees) === "worktrees" && basename(dirname(worktrees)) === ".git" ? realPath(dirname(dirname(worktrees))) : dir;
    }
    if (stat) return dir;
    if (dirname(dir) === dir) return folder;
  }
}
const inside = (dir, path) => (isAbsolute(path) || path.startsWith("~") ? path : join(dir, path));
const each = (short, long) => (args) => { const { operands } = optionsOf(args, short, long); return operands.length ? operands : true; };
const copies = (short, folders = false) => (args) => {
  const { operands, values } = optionsOf(args, short, ["target-directory", "suffix", "mode", "owner", "group"]), into = given(values.t, values["target-directory"]);
  if (into !== undefined) return [into];
  if (folders && (values.d === true || values.directory === true)) return operands.length ? operands : true;
  return operands.length > 1 ? operands.slice(-1) : true;
};
const option = (short, long, names) => (args) => { const { values } = optionsOf(args, short, long), file = given(...names.map((name) => values[name])); return file === undefined || file === "-" ? [] : [file]; };
function tarTargets(args) {
  const { values } = optionsOf(args[0] && !args[0].startsWith("-") ? [`-${args[0]}`, ...args.slice(1)] : args, "fCbTXI", ["file", "directory", "files-from", "exclude-from", "blocking-factor"]);
  if (values.x || values.extract || values.get) return [given(values.C, values.directory) ?? "."];
  const file = given(values.f, values.file);
  return file !== undefined && file !== "-" && (values.c || values.r || values.u || values.A || values.create || values.append || values.update || values.catenate || values.concatenate) ? [file] : [];
}
function unzipTargets(args) {
  const { values } = optionsOf(args, "dxP");
  return "lptvzZ".split("").some((flag) => values[flag]) ? [] : [given(values.d) ?? "."];
}
function patchTargets(args) {
  const { operands, values } = optionsOf(args, "pdioBDFrVYzg", ["strip", "directory", "input", "output", "prefix", "ifdef", "fuzz", "reject-file", "version-control", "basename-prefix", "suffix", "get"]);
  if (values["dry-run"] || values.check || values.C) return [];
  const output = given(values.o, values.output), dir = given(values.d, values.directory) ?? ".";
  return output !== undefined ? [output] : [operands.length ? inside(dir, operands[0]) : dir];
}
function findStarts(args) {
  let k = 0;
  while (/^-[HLPO]/.test(args[k] ?? "") || args[k] === "-D") k += args[k] === "-D" ? 2 : 1;
  const end = args.findIndex((arg, i) => i >= k && /^(?:-.|[(!])/.test(arg)), starts = args.slice(k, end < 0 ? undefined : end);
  return starts.length ? starts : ["."];
}
const FIND_RUNS = /^-(?:exec|execdir|ok|okdir)$/;
const findTargets = (args) => args.flatMap((arg, i) => /^-(?:fprint|fprint0|fprintf|fls)$/.test(arg) ? [args[i + 1] ?? "."]
  : arg === "-delete" || (FIND_RUNS.test(arg) && !FIND_READS.test(programName(args[i + 1] ?? ""))) ? findStarts(args) : []);
function inPlaceTargets(args) {
  let inPlace = false, code = false, k = 0;
  for (; k < args.length && args[k].startsWith("-") && args[k] !== "-"; k++) {
    if (args[k] === "--") { k++; break; }
    for (let j = 1; j < args[k].length; j++) {
      const flag = args[k][j], last = j === args[k].length - 1;
      if (flag === "i") { inPlace = true; break; }
      if ("eE".includes(flag)) { code = true; if (last) k++; break; }
      if ("0l".includes(flag)) { j += (flag === "0" ? /^(?:x[\da-f]+|[0-7]*)/i : /^[0-7]*/).exec(args[k].slice(j + 1))[0].length; continue; }
      if ("MmIrCxdDF".includes(flag)) { if (last && "MmIr".includes(flag)) k++; break; }
    }
  }
  const files = args.slice(k + (code ? 0 : 1));
  return inPlace ? files : [];
}
function awkTargets(args) {
  const { operands, values } = optionsOf(args, "fvFieE", ["file", "assign", "field-separator", "include", "source", "exec"]);
  const inPlace = values.i === "inplace" || values.include === "inplace";
  return inPlace ? operands.slice(values.f || values.file || values.e || values.source ? 0 : 1).filter((arg) => !/^\w+=/.test(arg)) : [];
}
function rsyncTargets(args) {
  const { operands } = optionsOf(args, "eBfTM", ["rsh", "filter", "exclude", "include", "exclude-from", "include-from", "files-from", "temp-dir", "partial-dir", "backup-dir", "suffix", "chmod", "log-file", "password-file", "compare-dest", "copy-dest", "link-dest", "rsync-path"]);
  const to = operands.length > 1 ? operands.at(-1) : undefined;
  return to === undefined || /^[^/]*:/.test(to) ? [] : [to];
}
const WRITES = {
  rm: each(), rmdir: each(), unlink: each(), tee: each(), sponge: each(), touch: each("rdtA", ["reference", "date"]), truncate: each("sr", ["size", "reference"]), shred: each("ns", ["iterations", "size", "random-source"]),
  mv: (args) => { const { operands, values } = optionsOf(args, "St", ["target-directory", "suffix"]), into = given(values.t, values["target-directory"]), all = [...operands, ...(into === undefined ? [] : [into])]; return all.length ? all : true; }, cp: copies("St"), ln: (args) => { const targets = copies("St")(args); return targets === true && optionsOf(args, "St").operands.length === 1 ? ["."] : targets; }, link: copies(""), install: copies("mogtSBfN", true),
  dd: (args) => args.filter((arg) => arg.startsWith("of=")).map((arg) => arg.slice(3)),
  ...Object.fromEntries(SORTS.map((name) => [name, option("okStT", ["output", "key", "field-separator", "buffer-size", "temporary-directory", "files0-from", "random-source", "compress-program", "parallel", "batch-size"], ["o", "output"])])),
  less: option("oObhjkpPtTxyz#", ["log-file", "LOG-FILE"], ["o", "O", "log-file", "LOG-FILE"]),
  uniq: (args) => optionsOf(args, "fsw", ["skip-fields", "skip-chars", "check-chars"]).operands.slice(1, 2),
  tar: tarTargets, unzip: unzipTargets, patch: patchTargets, find: findTargets, perl: inPlaceTargets, ruby: inPlaceTargets,
  ...Object.fromEntries(AWKS.map((name) => [name, awkTargets])), rsync: rsyncTargets,
  sed: (args) => sedTargets(args, true), gsed: (args) => sedTargets(args, false),
  chmod: (args) => modeTargets("chmod", args), chown: (args) => modeTargets("chown", args), chgrp: (args) => modeTargets("chgrp", args), chflags: (args) => modeTargets("chflags", args),
  ...Object.fromEntries(POWERSHELL_WRITES.map((name) => [name, name === "copy-item" ? copies("") : each()])),
  gh: ghTargets, curl: curlTargets, ...OUTPUT_TARGETS,
};
const GLOB = "\u0001", UNKNOWN = "\u0002", MARK = /[\u0001\u0002]/;
function marked(arg, literal) {
  if (literal === null || arg.startsWith("{}")) return UNKNOWN;
  if (literal) return arg.startsWith("~") ? `./${arg}` : arg;
  const cut = arg.search(/[*?[{$`]/);
  return cut < 0 ? arg : arg.slice(0, cut) + (/[$`]/.test(arg[cut]) ? UNKNOWN : GLOB);
}
function knownPart(target, home) {
  if (target.startsWith("~")) {
    if (!/^~(?:\/|$)/.test(target) || typeof home !== "string") return undefined;
    target = home + target.slice(1);
  }
  const cut = target.search(MARK);
  if (cut < 0) return target;
  return target.slice(0, target.lastIndexOf("/", cut) + 1) || (target[cut] === GLOB ? "." : undefined);
}
function namedTargets(entry) {
  const { word, args, literals } = entry.run, name = programName(word);
  const known = args.map((arg, i) => marked(arg, literals ? literals[i] : !/[*?[{$`~]/.test(arg)));
  if (name === "git") return [...[gitTargets(known)].flat().map((target) => (target === true ? "." : target)), ...gitOutputTargets(known)];
  const targets = Object.hasOwn(WRITES, name) ? WRITES[name](known) : [];
  return Array.isArray(targets) ? targets : [];
}
function evidenceOf(text, cwd, { home, known }) {
  if (HOME_SET.test(text)) home = null;
  try { return { ...programsRun(literalNames(text, known), cwd, undefined, { contextEvidence: true, home }), home }; } catch { return { redirects: [], programs: [], home }; }
}
const WHOLE_WRITES = (name, args) => /^(?:g?rm|rmdir|g?mv|shred|find)$/.test(name) || (/^ch(?:mod|own|grp|flags)$/.test(name) && args.some((a) => /^-[^-]*R|^--recursive$/.test(a))) ||
  (name === "rsync" && args.some((a) => /^--(?:del|delete|remove-source-files)/.test(a)));
export const protectedWrite = (text, cwd, open, options) => onePass(() => writeHit(text, cwd, open, options));
function writeHit(text, cwd, open, { protect, ...options }) {
  const { redirects, programs, home } = evidenceOf(text, cwd, options), ready = placesOf(cwd, open, protect, false);
  for (const redirect of redirects.filter(toFile)) {
    const place = protectedHit({ ...redirect, target: marked(redirect.target, redirect.literal) }, cwd, open, { home, holds: false, ready });
    if (place) return { part: `${redirect.operator} ${redirect.target}`, place };
  }
  for (const entry of programs) {
    const { word, args } = entry.run, name = programName(word), link = /^(?:rm|unlink|grm|gunlink)$/.test(name), whole = WHOLE_WRITES(name, args);
    const place = namedTargets(entry).map((target, i, all) => protectedHit({ ...at(entry, target), link }, cwd, open, { home, holds: whole && !(/^g?mv$/.test(name) && i === all.length - 1), ready })).find(Boolean);
    if (place) return { part: [word, ...args].join(" "), place };
  }
  return undefined;
}
const SED_FLAGS = new Set(["--quiet", "--silent", "--regexp-extended", "--separate", "--unbuffered", "--null-data", "--posix", "--debug", "--sandbox", "--follow-symlinks", "--binary"]);
function sedTargets(args, bsd) {
  let inPlace = false, script = false;
  const operands = [], suffixes = [];
  for (let k = 0; k < args.length; k++) {
    const arg = args[k];
    if (arg === "--") { operands.push(...args.slice(k + 1)); break; }
    if (arg.startsWith("--")) {
      const equals = arg.indexOf("="), name = equals < 0 ? arg : arg.slice(0, equals);
      if (name === "--in-place") inPlace = true;
      else if (name === "--expression" || name === "--file" || name === "--line-length") { script ||= name !== "--line-length"; if (equals < 0) k++; }
      else if (!SED_FLAGS.has(arg)) return true;
    } else if (arg.length > 1 && arg.startsWith("-")) {
      for (let j = 1; j < arg.length; j++) {
        const option = arg[j], last = j === arg.length - 1;
        if (option === "i" || option === "I") { inPlace = true; if (bsd && last && /^(?:|\.[\w.~-]*)$/.test(args[k + 1] ?? "-")) { k++; if (args[k]) suffixes.push(args[k]); } break; }
        if ("efl".includes(option)) { script ||= option !== "l"; if (last) k++; break; }
        if (!"nErsuz".includes(option)) return true;
      }
    } else operands.push(arg);
  }
  return !inPlace ? [] : [...suffixes, ...(script ? operands : operands.slice(1))];
}

const SAFE_VALUE = /^[\w./@%+,:=-]+$/, KEPT_NAMES = /^(?:HOME|CDPATH|PWD|OLDPWD|IFS|PATH|ENV|BASH_ENV|ZDOTDIR)$/;
const setsName = (name) => new RegExp(String.raw`(?<![\w$])${name}\+?=|\$\{${name}:?[=?]|\b(?:export|declare|typeset|local|readonly|read|unset|for|select|getopts|mapfile|readarray|printf|vared|zparseopts)\b[^;&|\n]*(?<![\w$])(?<!\$\{)${name}(?!\w)`);
const HOME_SET = setsName("HOME");
function scanNames(text) {
  const bare = new Map(), uses = [], bad = new Set(), add = (name, at) => bare.set(name, [...(bare.get(name) ?? []), at]);
  const states = ["plain"], heredocs = [];
  for (let i = 0; i < text.length;) {
    const c = text[i], state = states.at(-1);
    if (state === "single") { if (c === "'") states.pop(); }
    else if (c === "\\") { i += 2; continue; }
    else if (c === '"') { if (state === "double") states.pop(); else states.push("double"); }
    else if (state === "plain" && c === "'") states.push("single");
    else if (state === "plain" && c === "#" && (i === 0 || /[\s;&|()]/.test(text[i - 1]))) { while (i < text.length && text[i] !== "\n") i++; continue; }
    else if (state === "plain" && text.startsWith("<<<", i)) { i += 3; continue; }
    else if (state === "plain" && text.startsWith("<<", i)) { i = readDelimiter(text, i + 2, heredocs); continue; }
    else if (state === "plain" && c === "\n" && heredocs.length) { i = pastBodies(text, i + 1, heredocs); continue; }
    else if (text.startsWith("$(", i)) { states.push("plain"); i += 2; continue; }
    else if (state === "plain" && c === "(") states.push("plain");
    else if (state === "plain" && c === ")") { if (states.length > 1) states.pop(); }
    else if (state === "double" && c === "`") return undefined;
    else if (c === "$") {
      if (state === "plain" && text[i + 1] === "'") return undefined;
      const use = /^\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/.exec(text.slice(i));
      if (use) {
        const name = use[1] ?? use[2], end = i + use[0].length;
        if (use[2] && /[:[]/.test(text[end] ?? "")) bad.add(name);
        uses.push({ name, at: i, end });
        i = end;
        continue;
      }
      i += text[i + 1] === "$" ? 2 : 1;
      continue;
    }
    const word = /^[A-Za-z_]\w*/.exec(text.slice(i));
    if (word && !/\w/.test(text[i - 1] ?? "")) { if (word[0] === "case" && state === "plain" && states.length > 1) return undefined; add(word[0], i); i += word[0].length; continue; }
    i++;
  }
  return states.length === 1 ? { bare, uses, bad } : undefined;
}
export function literalNames(text, known = {}) {
  if (!text.includes("$")) return text;
  let scan;
  try { scan = scanNames(text); } catch {}
  if (!scan || scan.bare.has("IFS")) return text;
  const commands = shellCommands(text), nodes = flowOf(commands)?.nodes ?? [], values = new Map();
  nodes.forEach((node, k) => {
    const c = node.cmd, before = nodes[k - 1]?.after;
    if (!c || c.host || c.grouped || c.piped || /^(?:\||&)$/.test(node.after ?? "") || (k && !/^(?:;|&)?$/.test(before ?? ""))) return;
    const start = c.words[0] === "export" && !c.syntax[0].quoted ? 1 : 0;
    if (start === c.words.length || !c.syntax.slice(start).every((s) => s.assignment)) return;
    for (const word of c.words.slice(start)) {
      const name = word.slice(0, word.indexOf("=")), at = scan.bare.get(name), lead = /^(?:~|"?\$(?:(\w+)|\{(\w+)\}))(?=\/)/.exec(text.slice(at?.[0] + name.length + 1));
      const from = lead && (lead[1] ?? lead[2] ?? "HOME"), base = start && c.words.some((other) => other.startsWith(`${from}=`)) ? undefined : values.get(from)?.value ?? (!scan.bare.has(from) && known[from]);
      const value = lead && base ? base + word.slice(word.indexOf("/")) : word.slice(name.length + 1);
      values.set(name, at?.length === 1 && text[at[0] + name.length] === "=" && SAFE_VALUE.test(value) && !KEPT_NAMES.test(name) && !values.has(name) && !scan.bad.has(name) ? { value, at: at[0] } : null);
    }
  });
  for (const [name, value] of Object.entries(known)) {
    if (!values.has(name) && !scan.bare.has(name) && !scan.bad.has(name) && typeof value === "string" && isAbsolute(value) && SAFE_VALUE.test(value)) values.set(name, { value, at: -1 });
  }
  let out = text;
  for (const use of [...scan.uses].sort((a, b) => b.at - a.at)) {
    const known = values.get(use.name);
    if (known && scan.uses.every((other) => other.name !== use.name || other.at > known.at)) out = out.slice(0, use.at) + known.value + out.slice(use.end);
  }
  return out;
}
const at = ({ run, uncertainDirectory }, target) => ({ target, dir: run.dir, uncertainDirectory });
const REMOVES = {
  rm: (args) => { const { operands, values } = optionsOf(args); return values.r || values.R || values.recursive ? operands : []; },
  mv: (args) => { const { operands, values } = optionsOf(args, "St", ["target-directory", "suffix"]); return given(values.t, values["target-directory"]) === undefined ? operands.slice(0, -1) : operands; },
  find: (args) => args.some((arg, i) => arg === "-delete" || (FIND_RUNS.test(arg) && programName(args[i + 1] ?? "") === "rm")) ? findStarts(args) : [],
  git: (args, isFile) => [gitTargets(args, isFile)].flat().filter((target) => target !== true),
};
const isCommit = (folder, word) => spawnSync("git", ["-C", folder, "rev-parse", "--verify", "--quiet", `${word}^{commit}`], { timeout: timeLeft(GIT_READ_MS) || 1, killSignal: "SIGKILL", stdio: "ignore" }).status === 0;
function removedPaths(target, home, dir) {
  const known = knownPart(target, home), folder = known && resolve(dir, known), start = /([^/]+)\u0001$/.exec(target)?.[1];
  if (!start || !folder) return folder ? [folder] : [];
  try { return readdirSync(folder).filter((name) => name.startsWith(start)).map((name) => join(folder, name)); } catch { return []; }
}
export const destroyParts = (text, cwd, options) => onePass(() => {
  const { programs, home } = evidenceOf(text, cwd, options);
  return programs.filter(({ run, wrapper }) => !wrapper && Object.hasOwn(REMOVES, programName(run.word))).map((entry) => {
    const { word, args, literals } = entry.run, name = programName(word), known = args.map((arg, i) => marked(arg, literals ? literals[i] : !/[*?[{$`~]/.test(arg)));
    const sub = name === "git" ? gitSubcommand(args, 0) : "", dir = entry.run.dir ?? cwd, act = args.slice(args.indexOf(sub));
    const relative = (target) => !isAbsolute(knownPart(target, home) ?? "/") && entry.uncertainDirectory;
    const isUnread = (target) => MARK.test(target) || knownPart(target, home) === undefined || relative(target) === "unread";
    const isFile = (tree, file) => {
      const shown = args[known.lastIndexOf(file)];
      if (/^:|[*?[]/.test(shown.slice(0, file.length))) return true;
      if (isUnread(tree)) return !file.includes(UNKNOWN) && !isCommit(cwd, shown);
      const folder = resolve(dir, knownPart(tree, home)), path = resolve(folder, file.split(GLOB)[0]);
      return existsSync(path) && !(path !== folder && isCommit(folder, file));
    };
    const targets = REMOVES[name](known, isFile), unread = name === "git" && targets.some(isUnread);
    const paths = targets.flatMap((target) => name === "git" || !relative(target) ? removedPaths(target, home, dir)
      : (relative(target) === "unread" ? entry.folders : [dir]).flatMap((from) => removedPaths(target, home, from).filter((path) => path !== from && existsSync(path))));
    return { part: [word, ...args].join(" "), kind: /^(?:worktree|stash)$/.test(sub) ? sub : name === "find" ? "rm" : name, act, paths: [...new Set(paths)], unread };
  });
});
export const PATH_LIMIT = 4096;
const WHOLE_READS = (name, args) => /^(?:rg|ag|ack|tar|bsdtar|zip|rsync|ditto)$/.test(name) ||
  (name === "find" && args.some((a) => /^-(?:exec|execdir|ok|okdir)$/.test(a))) ||
  (/^(?:e|f)?grep$/.test(name) && args.some((a) => /^-[^-]*[rR]|^--(?:recursive|dereference-recursive|directories=recurse)$/.test(a))) ||
  (/^(?:cp|gcp|scp)$/.test(name) && args.some((a) => /^-[^-]*[rRa]|^--(?:recursive|archive)$/.test(a)));
const SEARCHES = /^(?:(?:e|f)?grep|rg)$/;
function textWords(name, args) {
  if (name === "git") return args.includes("commit") ? (i) => /^(?:-[a-zA-Z]*m|--message)$/.test(args[i - 1] ?? "") || args[i].startsWith("--message=") : () => false;
  if (!SEARCHES.test(name)) return () => false;
  const pattern = args.some((arg) => /^-[^-]*[ef]|^--(?:regexp|file)/.test(arg)) ? -1 : args.findIndex((arg) => !arg.startsWith("-"));
  return (i) => i === pattern || /^(?:-[^-]*e|--regexp)$/.test(args[i - 1] ?? "");
}
const CURL_FILE = /^(?:-[^-]*?([dFHTw])|--(data(?:-ascii|-binary|-urlencode)?|json|url-query|variable|form|header|proxy-header|write-out)(?:=|$))(.*)$/s;
function curlFiles(args, i) {
  const [own, before] = [args[i], args[i - 1] ?? ""].map((arg) => CURL_FILE.exec(arg)), [, short, long, joined] = own?.[3] ? own : before && !before[3] ? before : [], name = short ?? long, value = joined || args[i];
  if (!name) return [];
  if (name === "T") return [value];
  if (/^(?:F|form)$/.test(name)) return /^[^=]*=[@<](.*)$/s.exec(value)?.[1].split(/[,;]/).map((file) => file.replace(/^"|"$/g, "")) ?? [];
  return (/^(?:data-urlencode|url-query|variable)$/.test(name) ? /^[^=@]*@([^=]+)$/ : /^@(.+)$/s).exec(value)?.slice(1) ?? [];
}
export const protectedRead = (text, cwd, open, options) => onePass(() => readHit(text, cwd, open, options));
function readHit(text, cwd, open, { protect, skip, ...options }) {
  const { redirects, programs, home } = evidenceOf(text, cwd, options);
  const ready = placesOf(cwd, open, protect, false), seen = new Map();
  const hit = (target, holds) => {
    const key = JSON.stringify([target.target, target.dir, target.uncertainDirectory, holds]);
    if (!seen.has(key)) seen.set(key, protectedHit(target, cwd, open, { home, holds, ready }));
    return seen.get(key);
  };
  for (const redirect of redirects) {
    if (!/^(?:<|<>)$/.test(redirect.operator)) continue;
    const place = hit({ ...redirect, target: marked(redirect.target, redirect.literal) }, false);
    if (place) return { part: `${redirect.operator} ${redirect.target}`, place };
  }
  for (const entry of programs) {
    const { word, args, literals } = entry.run, name = programName(word);
    if (entry.wrapper || /^(?:echo|printf|rm|grm|unlink|gunlink|rmdir|test|\[|\[\[|ls|stat)$/.test(name)) continue;
    const whole = WHOLE_READS(name, args), written = new Set(whole ? namedTargets(entry) : []), isText = textWords(name, args);
    for (const [i, arg] of args.entries()) {
      if (isText(i) || skip?.(entry.run, i)) continue;
      for (const value of [/^--?[\w-]+=(.+)$/s.exec(arg)?.[1] ?? (arg.startsWith("-") ? undefined : arg), ...(name === "curl" ? curlFiles(args, i) : [])]) {
        if (value === undefined || value.length > PATH_LIMIT) continue;
        const target = marked(value, literals ? literals[i] : !/[*?[{$`~]/.test(value)), place = hit(at(entry, target), whole && !written.has(target));
        if (place) return { part: [word, ...args].join(" "), place };
      }
    }
  }
  return undefined;
}
