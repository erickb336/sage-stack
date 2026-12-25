import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { psEnvironment, realPluginHome, TEMP } from "./agent-rules.mjs";
import { programsRun } from "./command-reader.mjs";
import { createCommandPolicy, programName, unreadable } from "./command-policy.mjs";
import { agentGh, agentGhWhy, ghRuns, stateToolRun } from "./command-runs.mjs";
import { touchedRule } from "./fault-rule.mjs";
import { firstCreation, firstMove, firstUpload, moveCheck, MOVE_NOTE, TO_MAIN } from "./first-upload.mjs";
import { BOARD, hardPlaces, LOGBOOK } from "./protected-places.mjs";
import { createPushPolicy } from "./push-policy.mjs";
import { destroyParts, PATH_LIMIT, holdsWorkTree, literalNames, pathsOf, placeHit, projectCheckout, projectCheckouts, protectedRead, protectedWrite } from "./shell-write-policy.mjs";
import { chiefVerdict, LEAD_KINDS, leadRequest, notOnList } from "./lead-policy.mjs";
import { WRITERS } from "./role-policy.mjs";
import { formOf } from "./state-forms.mjs";
import { ofTask } from "./task-name.mjs";
import { worktreeRoot } from "./worktrees.mjs";

function agentGhProblem(command, cwd, path) {
  try { programsRun(command, cwd, path); } catch (error) {
    return /\bgh(?:\.exe)?\b/i.test(command.replace(/\\\n/g, "").replace(/['"\\]/g, "")) ? { text: `${unreadable(error, "gh")} An agent runs gh reads, and of the writes only gh pr create, comment and edit.` } : undefined;
  }
  const gh = ghRuns(command, cwd, path).find((run) => !agentGh(run));
  return gh && { group: gh.group, text: agentGhWhy(gh) };
}

export const HARD_RULES = ["your settings and credentials", "main and the merge", "no destroyed work", "your yes"];
export const hardText = (n, text) => `hard rule ${n} (${HARD_RULES[n - 1]}): ${text}`;
const answer = (hard, rule, reason, decision = "deny") => ({ hard, rule, decision, reason: decision === "deny" ? hardText(hard, reason) : reason });
const quoted = (text) => {
  const chars = [...String(text).replace(/\\\n/g, "").replace(/(?! )[\p{Cc}\p{Cf}\p{Z}"'`\u2018-\u201f\uff02\\]/gu, "")];
  return `"${chars.length <= 160 ? chars.join("") : `${chars.slice(0, 60).join("")}…${chars.slice(-90).join("")}`}"`;
};
const target = (part) => part.replace(/^[0-9&]*(?:>>?|<>?|>\||>!|>>!|&>!?)\s+/, "");

const PUSHES = { ask: createPushPolicy({ mainReason: TO_MAIN, moveNote: MOVE_NOTE }), plain: createPushPolicy() };
const AGENT_MERGE = "an agent never merges. Report the pull request as ready.";
const ROOT_SEND = "no thread sends input to the session's main thread, because Codex counts that message as the user's own typed message, also a mode phrase. Put it in your reply or your report.";
const THREAD_TURN = "codex resume, fork and queue put your prompt in another thread as the owner's typed message, also a mode phrase, so no agent and no chief runs them. Start a new session with codex exec, or ask the owner.";
const NO_ASK = (what, command) => `${what} comes only from the owner, and a Codex hook cannot ask the owner. Give the owner this command to run in a terminal: ${command.trim()}`;
const KILLS = /^(?:pkill|killall|kill-port|fkill|launchctl)$/i;
const SCRATCH_ROLES = new Set(["chief", "lead"]);
const BOARD_FIX = "The board command's own output (board --ensure, the chat board) says what you need.";
const BOARD_PAIR = "it pairs the owner's browser with the board: --pair prints a one-time code for the owner's eyes only, and --link prints a one-time link that only the chief shows, in the chat. The owner runs --pair in a terminal, so give the owner the command. Run board --ensure without --link.";
const OWNER_ONLY = (place) => place === LOGBOOK ? "which only the state tool changes. The chief records it with the state tool; an agent puts it in its report."
  : place === BOARD ? `which only the owner and the board command change. ${BOARD_FIX}` : "which only the owner changes. Ask the owner to make this change.";
const NO_READ = (place) => `which holds a credential or a setting of the owner, so no agent and no chief reads it. ${place === BOARD ? BOARD_FIX : "Ask the owner for what you need; the state tool's sandbox command reads the sandbox settings."}`;

const within = (path, folder) => path === folder || path.startsWith(folder.endsWith(sep) ? folder : folder + sep);
function realOf(path) {
  try { return realpathSync.native(path); } catch { return dirname(path) === path ? path : join(realOf(dirname(path)), basename(path)); }
}
const temp = TEMP.map(realOf);
const inTemp = (file) => typeof file === "string" && isAbsolute(file) && temp.some((root) => within(realOf(file), root) && realOf(file) !== root);

function fact(value) {
  let kept;
  return () => {
    if (!kept) try { kept = [typeof value === "function" ? value() : value]; } catch { kept = [undefined]; }
    return kept[0];
  };
}
function setup(ctx) {
  const env = ctx.env ?? process.env, home = resolve(env.HOME || homedir());
  let rows;
  return {
    ...ctx, env, home, own: (ctx.own ?? []).map((path) => realOf(resolve(path))),
    task: fact(ctx.task), branch: fact(ctx.branch), builder: fact(ctx.builder),
    rows: (cwd) => (rows ??= hardPlaces(ctx.roots ?? [], env, ctx.folders, { plugin: ctx.plugin, checkouts: ctx.off ? [] : checkoutsOf(cwd) }).filter(({ place }) => !ctx.off || [LOGBOOK, BOARD].includes(place))),
  };
}
const checkoutsOf = (cwd) => { try { return projectCheckouts(cwd); } catch { return []; } };
const asNames = (rows) => rows.map(({ place, path, name = place, prefix, inner }) => ({ path, name, prefix, inner }));
const openOf = (rows, c) => [...rows.filter((row) => row.open).map((row) => row.path), ...c.own];

const BOARD_RUN = ({ word, args }) => (basename(word) === "cli.mjs" || args.some((a) => /(?:^|\/)cli\.mjs$/i.test(a)) || /^(?:npm|pnpm|yarn|bun)$/.test(programName(word))) && args.includes("board");
const boardRuns = new WeakMap();
const boardConfig = (run, i) => {
  if (!boardRuns.has(run)) boardRuns.set(run, BOARD_RUN(run));
  return boardRuns.get(run) && (run.args[i - 1] === "--config" || run.args[i].startsWith("--config="));
};
const knownOf = (c) => ({ home: c.home, known: { HOME: c.home, TMPDIR: c.env.TMPDIR } });
function settingsShell(command, cwd, c) {
  const secret = c.role === "chief" && !c.subagent ? /^--pair(?:=|$)/ : /^--(?:pair|link)(?:=|$)/;
  let runs = [];
  try { runs = programsRun(command, cwd, c.env.PATH ?? ""); } catch {}
  const pair = runs.find((run) => BOARD_RUN(run) && run.args.some((arg) => secret.test(arg)));
  if (pair) return answer(1, "board-pair", `${quoted([pair.word, ...pair.args].join(" "))} is refused: ${BOARD_PAIR}`);
  const rows = c.rows(cwd), open = openOf(rows, c);
  const write = protectedWrite(command, cwd, open, { ...knownOf(c), protect: asNames(rows.filter((row) => !row.open)) });
  if (write) return answer(1, "settings-write", `${quoted(target(write.part))} writes into ${write.place}, ${OWNER_ONLY(write.place)}`);
  const read = protectedRead(command, cwd, open, { ...knownOf(c), protect: asNames(rows.filter((row) => row.read)), skip: boardConfig });
  if (read) return answer(1, "settings-read", `${quoted(target(read.part))} reads ${read.place}, ${NO_READ(read.place)}`);
  return undefined;
}
function settingsFiles({ kind, paths = [], cwd, search = false }, c) {
  const rows = c.rows(cwd), open = openOf(rows, c), protect = asNames(rows.filter((row) => !row.open && (kind === "write" || row.read)));
  for (const path of paths) {
    if (typeof path !== "string" || !path || path.length > PATH_LIMIT) continue;
    const place = placeHit(path, cwd, open, { home: c.home, protect, holds: search });
    if (place) return answer(1, kind === "write" ? "settings-write" : "settings-read", kind === "write"
      ? `${quoted(path)} is in ${place}, ${OWNER_ONLY(place)}`
      : `${quoted(path)} is in ${place}, ${NO_READ(place)}`);
  }
  return undefined;
}

function workTreeOf(path) {
  for (let dir = path; ; dir = dirname(dir)) {
    let stat;
    try { stat = statSync(join(dir, ".git")); } catch {}
    if (stat) return { root: dir, linked: stat.isFile() };
    if (dirname(dir) === dir) return undefined;
  }
}
function gitDirOf(root) {
  const dot = join(root, ".git"), linked = /^gitdir: (.+)$/m.exec(statSync(dot).isFile() ? readFileSync(dot, "utf8") : "")?.[1].trim();
  return linked ? resolve(root, linked) : dot;
}
function branchOf(root) {
  try { return /^ref: refs\/heads\/(.+)$/m.exec(readFileSync(join(gitDirOf(root), "HEAD"), "utf8"))?.[1].trim(); } catch { return undefined; }
}
function commonDirOf(root) {
  try {
    const dir = gitDirOf(root);
    let common;
    try { common = readFileSync(join(dir, "commondir"), "utf8").trim(); } catch {}
    return realOf(common ? resolve(dir, common) : dir);
  } catch { return undefined; }
}
function builderTree(tree, c) {
  if (!tree?.linked || c.builder() !== true) return false;
  const branch = branchOf(tree.root), mine = c.branch(), project = commonDirOf(workTreeOf(realOf(c.project))?.root ?? "");
  return Boolean(branch && project && commonDirOf(tree.root) === project) && (mine ? branch.toLowerCase() === mine.toLowerCase() : ofTask(c.task(), branch));
}
function ownTree(tree, cwd, c) {
  if (c.role === "lead") return builderTree(tree, c);
  if (!tree || !WRITERS.includes(c.role)) return false;
  const here = workTreeOf(realOf(resolve(c.folder ?? cwd))), inside = Boolean(tree.linked && here?.linked && here.root === tree.root);
  const mine = c.branch(), branch = branchOf(tree.root), onMine = branch?.toLowerCase() === mine?.toLowerCase();
  if (c.role !== "implementer") return mine ? tree.linked && onMine : inside;
  const task = c.task();
  return Boolean(task && branch && ofTask(task, branch)) || (inside && (!task || !branch || onMine));
}
const inRunFolder = (path, c) => /^R[1-9]\d*$/.test(c.run ?? "") && temp.some((root) => within(path, root) && relative(root, path).split(sep).includes(c.run));
function inScratch(path, c) {
  if (c.own.some((folder) => within(path, folder))) return true;
  return SCRATCH_ROLES.has(c.role) ? temp.some((root) => path !== root && within(path, root)) : inRunFolder(path, c);
}
function OWN(c) {
  if (SCRATCH_ROLES.has(c.role)) return `${c.role === "lead" && c.builder() === true ? "your task's worktree, or " : ""}the temp folder`;
  const tree = !WRITERS.includes(c.role) ? "" : c.role === "implementer" && c.task() ? "your task's worktree, or " : c.branch() ? `the worktree of your run's branch ${c.branch()}, or ` : "the linked worktree that you work in, or ";
  return `${tree}your run's scratch folder (<scratch>/${c.run ?? "<run id>"}/)`;
}
const taskHome = (root, checkout, c) => within(root, realOf(worktreeRoot(c.env))) || Boolean(checkout && within(root, join(realOf(checkout), ".claude", "worktrees")));
const scratchTree = (root, checkout, c) => inScratch(root, c) && !taskHome(root, checkout, c);
const scratchRepo = (tree, checkout, c) => Boolean(tree) && !(checkout && tree.root === realOf(checkout)) && scratchTree(tree.root, checkout, c);
const ownPlace = (tree, checkout, cwd, c) => ownTree(tree, cwd, c) || scratchRepo(tree, checkout, c);
function builderFile(path, c) {
  const tree = workTreeOf(path);
  if (builderTree(tree, c)) return true;
  if (!inRunFolder(dirname(path), c)) return false;
  return !tree || (tree.linked ? !branchOf(tree.root) : commonDirOf(tree.root) !== commonDirOf(workTreeOf(realOf(c.project))?.root ?? ""));
}
export function leadFiles({ paths, cwd }, ctx) {
  const c = setup(ctx), builder = c.builder();
  if (builder === false) return "a lead changes no files: its implementer does.";
  if (builder !== true) return "the hook cannot read in the logbook if you are the builder of your task, so you change no file. Put this in your report.";
  const other = paths.find((path) => !(isAbsolute(path) && pathsOf(path, cwd).every((at) => builderFile(at, c))));
  return other === undefined ? undefined : `${quoted(other)} is not in a place of yours. A builder changes files only in a linked worktree on its task's branch${c.branch() ? ` ${c.branch()}` : ""}, and in its run's scratch folder (<temp folder>/…/${c.run}/), by the absolute path.`;
}
const folderAt = (path) => { try { return lstatSync(path).isDirectory(); } catch { return false; } };
function pagesPlace(path, c, whole) {
  const folder = realOf(worktreeRoot(c.env)), [logbook, inner, ...rest] = path === folder ? [] : within(path, folder) ? relative(folder, path).split(sep) : [];
  return (inner === "pages" && (whole || !rest.length)) || (logbook && !inner && existsSync(join(path, "pages"))) ? `the pages folder ${join(folder, logbook, "pages")}, which holds the owner's saved designs` : undefined;
}
function removalPlace(target, cwd, c, whole) {
  const path = realOf(target), checkout = projectCheckout(cwd), main = checkout && realOf(checkout), tree = workTreeOf(path), roots = checkoutsOf(cwd).map(realOf);
  if (main && within(main, path)) return `the project's checkout ${main}`;
  const git = [scratchRepo(tree, checkout, c) ? undefined : tree?.root, ...roots].filter(Boolean).map(commonDirOf).find((dir) => dir && (within(path, dir) ? folderAt(path) : within(dir, path)));
  if (git) return `the git folder ${git}, which holds the project's history`;
  const pages = pagesPlace(path, c, whole);
  if (pages) return pages;
  if (ownTree(tree, cwd, c)) return undefined;
  for (const root of roots) {
    if (root === main || ownTree({ root, linked: true }, cwd, c) || scratchTree(root, checkout, c)) continue;
    if (within(path, root) || within(root, path)) return `the worktree ${root}, which is not yours`;
  }
  const folder = realOf(worktreeRoot(c.env));
  if (within(folder, path)) return `the sage worktrees folder ${folder}`;
  if (inScratch(path, c)) return undefined;
  if (tree?.root === path) return `the work tree ${path}, which is not yours`;
  if (whole && tree && !tree.linked && !roots.some((root) => within(path, root) && ownTree({ root, linked: true }, cwd, c))) return `files of the checkout ${tree.root}`;
  return holdsWorkTree(path) ? `${path}, which holds a work tree` : undefined;
}
function gitPlace(target, cwd, c) {
  const tree = workTreeOf(realOf(target)), checkout = projectCheckout(cwd);
  if (!tree || ownPlace(tree, checkout, cwd, c)) return undefined;
  if (checkout && tree.root === realOf(checkout)) return `the project's checkout ${tree.root}`;
  if (tree.linked) return branchOf(tree.root) || !inTemp(tree.root) || taskHome(tree.root, checkout, c) ? `the worktree ${tree.root}, which is not yours` : undefined;
  return inScratch(tree.root, c) ? undefined : `the checkout ${tree.root}`;
}
function destroyShell(command, cwd, c) {
  for (const { part, kind, act, paths, unread } of destroyParts(command, cwd, knownOf(c))) {
    if (kind === "stash" && /^(?:drop|clear)$/.test(act[1])) return answer(3, "destroy", `${quoted(part)} throws away stashed work, and every worktree of a repository shares one stash list. Leave the stash, or ask the owner.`);
    if (unread) return answer(3, "destroy", `the hook cannot read the folder of ${quoted(part)}, which can throw work away, so write the folder out: ${quoted(kind === "worktree" ? "git worktree remove --force <the path, written out>" : `git -C <the folder, written out> ${act.join(" ")}`)}.`);
    for (const path of paths) {
      const place = kind === "git" ? gitPlace(path, cwd, c) : removalPlace(path, cwd, c, kind === "rm");
      if (place) return answer(3, "destroy", `${quoted(part)} ${kind === "git" ? "throws away uncommitted work in" : "removes"} ${place}. You may do this only in your own place: ${OWN(c)}. To remove a worktree, run git worktree remove <path> without --force: git refuses a worktree with changes. Else ask the owner.`);
    }
  }
  return undefined;
}
function agentShell(command, cwd, c) {
  for (const run of programsRun(literalNames(command, { TMPDIR: c.env.TMPDIR }), cwd, c.env.PATH ?? "")) {
    if (inTemp(run.file)) continue;
    const shown = quoted([run.word, ...run.args].join(" ")), names = [run.word, run.file ?? ""].map((name) => programName(name).replace(/(?<=.)@.*$/, ""));
    if (names.some((name) => KILLS.test(name))) return answer(3, "pattern-kill", `${shown} stops each process that matches, also the owner's and another agent's. Stop only what you started: its background task, or kill <process id>.`);
    if (names.includes("ps") && psEnvironment(run.args)) return answer(1, "ps-environment", `${shown} prints the environment of a process, which can hold a token. Use ps aux, ps -ef, ps -p <pid> or ps -o pid,command.`);
    const form = realPluginHome(run, cwd, c.env, c.pluginHomes ?? []);
    if (form) return answer(1, "plugin-home", `${shown} changes the owner's installed plugins. Set both homes in the command, as literal folders under the temp folder: ${form}`);
  }
  return undefined;
}
const CODEX = /^codex(?:@[\w.-]+)?(?:\.js)?$/, TURN = /^(?:resume|fork|queue)$/;
function codexTurn({ word, args }) {
  const script = /^node(?:js)?$/.test(programName(word)) ? args.findIndex((arg) => !arg.startsWith("-")) : -1;
  return CODEX.test(programName(script < 0 ? word : args[script])) && args.slice(script + 1).some((arg) => TURN.test(arg));
}

function stateArgs(args) {
  const pos = [], opt = Object.create(null);
  for (let k = 0; k < args.length; k++) {
    const [name, ...value] = String(args[k]).slice(2).split("=");
    if (!String(args[k]).startsWith("--")) pos.push(args[k]);
    else opt[name] = value.length ? value.join("=") : args[++k];
  }
  return { pos, opt };
}
export const ROLE_LOGBOOK = "role agents report; only the chief records the logbook. Put this in your report.";
function stateRule([cmd, ...args] = [], c) {
  if ((c.role === "chief" && !c.subagent) || typeof cmd !== "string") return undefined;
  const { pos, opt } = stateArgs(args), form = formOf(cmd, pos, opt), lead = c.role === "lead", kind = lead && cmd === "verdict" && !Object.hasOwn(LEAD_KINDS, opt.kind ?? "");
  if (form.kind === "read") return undefined;
  const hard = form.kind === "owner" || cmd === "config" ? 4 : cmd === "stable" || (cmd === "verdict" && !lead) || kind ? 2 : 0;
  if (!hard) return undefined;
  return answer(hard, "chief-only-form", kind ? chiefVerdict(opt.kind) : lead ? notOnList(leadRequest(cmd, pos, opt)) : ROLE_LOGBOOK);
}

const MERGES = createCommandPolicy();
function unreadRule(error, command, cwd, c) {
  const push = PUSHES.plain.pushProblem(command, cwd, c.pushHooks ?? {});
  if (push) return answer(2, "push", push);
  const merge = MERGES.mergeRun(command, cwd)?.problem;
  if (merge) return answer(2, "merge-form", merge);
  const gh = c.role !== "chief" && agentGhProblem(command, cwd, c.env.PATH ?? ""), hard = touchedRule(command, c.env);
  if (gh) return answer(4, "agent-gh", gh.text);
  return hard && hard !== 2 ? answer(hard, "unreadable", unreadable(error)) : undefined;
}
function shellRule(command, cwd, c) {
  if (typeof command !== "string" || !command.trim()) return undefined;
  let runs;
  try { runs = programsRun(command, cwd, c.env.PATH ?? ""); } catch (e) { return unreadRule(e, command, cwd, c); }
  const upload = firstUpload(command), move = !upload && firstMove(command);
  if (c.role === "chief" && (upload || move)) {
    const rule = upload ? "first-upload" : "default-branch-move";
    if (c.ask === false) return answer(4, rule, NO_ASK(upload ? "The first creation of main" : "The move of the default branch", command));
    const { decision, reason } = upload ? firstCreation(upload) : moveCheck(move);
    return answer(4, rule, reason, decision);
  }
  const push = PUSHES[c.ask === false ? "plain" : "ask"].pushProblem(command, cwd, c.pushHooks ?? {});
  if (push) return answer(2, "push", push);
  if (c.role !== "chief" || c.subagent) {
    let merges = [];
    try { merges = ghRuns(command, cwd, c.env.PATH ?? ""); } catch {}
    if (merges.some((run) => run.group === "pr" && run.sub === "merge")) return answer(2, "agent-merge", AGENT_MERGE);
  }
  if (c.role !== "chief") {
    const gh = agentGhProblem(command, cwd, c.env.PATH ?? "");
    if (gh) return answer(gh.group === "auth" ? 1 : gh.group === "api" ? 2 : 4, "agent-gh", gh.text);
  }
  const kept = settingsShell(command, cwd, c) ?? destroyShell(command, cwd, c) ?? (c.role === "chief" ? undefined : agentShell(command, cwd, c));
  if (kept) return kept;
  if (runs.some(codexTurn)) return answer(4, "codex-run", THREAD_TURN);
  let tools = [];
  try { tools = stateToolRun(command, cwd); } catch {}
  for (const run of tools) {
    const why = stateRule(run.args, c);
    if (why) return why;
  }
  return undefined;
}

export function hardRule(act, ctx = {}) {
  const c = setup(ctx);
  if (act?.kind === "shell") return ctx.off ? settingsShell(act.command, act.cwd, c) : shellRule(act.command, act.cwd, c);
  if (act?.kind === "write" || act?.kind === "read") return settingsFiles(act, c);
  if (act?.kind === "state") return stateRule(act.argv, c);
  if (act?.kind === "send") return act.owner ? answer(4, "root-send", ROOT_SEND) : undefined;
  if (act?.kind === "merge") return c.role === "chief" && !c.subagent ? undefined : answer(2, "agent-merge", AGENT_MERGE);
  return undefined;
}

export function programWord(command, cwd, path = process.env.PATH ?? "") {
  try {
    const run = programsRun(String(command ?? ""), cwd, path).find(({ word }) => !/^(?:cd|pushd|popd)$/.test(programName(word)));
    const word = run ? programName(run.word).toLowerCase() : "";
    return /^[a-z0-9][a-z0-9._+-]{0,31}$/.test(word) ? word : "";
  } catch { return ""; }
}
