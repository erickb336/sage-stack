#!/usr/bin/env node
import { SPEND_FIELDS, USAGE_FIELDS, measureTotals, spendText, tokenCount, usageText, usageRegistry, usageSnapshot, validUsageSnapshot, usageSummary } from "./usage.mjs";
import { gitPaths, readLocalGit } from "./local-git.mjs";
import { PENDING, recordedWrites, assertNoPendingWrite, hasPendingWrite, pendingRequest, pendingNames, settlePendingWrite, verifyPendingWrite, RecordedWriteError } from "./recorded-write.mjs";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, closeSync, constants, existsSync, fchmodSync, fstatSync, linkSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { hostname, platform, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { boardView, sessionRoots, sessionSources } from "./board-view.mjs";
import { projectName as shownName } from "./board-model.mjs";
import { ADMIT_LEASE_MS, COUNT_KEYS, KEPT_FILE_MAX, KEPT_TEXT_MAX, LAPSED, bootTime, mayRun, queueOrder, slug, stableOn, testsOnMac } from "./logbook-fields.mjs";
import { READ_LIMIT, checkoutFact, logbookIdentity } from "./board-reader.mjs";
import { approvalWait } from "./github-review.mjs";
import { EVALS_FOLDER, PR, USERS_FOLDER, USERS_TITLE, evalPagePull, githubReads, lateMerge, mainOverlap, pullMerge, pullRequestBody, pullRequestHead, usersPart } from "./pull-request.mjs";
import { SlowRead, timeLeft } from "./host-limits.mjs";
import { cachedMachine, cachedRoot } from "./start-cache.mjs";
import { BACKS, REPORT_FIELDS } from "./report.mjs";
import { RESULT_WORDS, branchCommits, fieldsOf, fixResults, notRun, proofResults, readReport, unreadFix, validProof } from "./report-reader.mjs";
import { ROLES, ROLE_PRINCIPLES } from "./roles.mjs";
import { guideFiles } from "./guides.mjs";
import { CANDIDATES, TEAM, WRITERS, article } from "./role-policy.mjs";
import { BREAKS, COMMIT_EMAIL, COMMIT_NAME, FINDING_CLASSES, HIDDEN, HOLD_GATE, HOLD_OPTIONS, LINE, MAX_AGENTS, PRIORITIES, PRIORITY_SCALE, ROUND_CEILING, START_SAGE_MODE, TABLES as PLAIN_TABLES, TASK_ADDED, TASK_KINDS, asksHold, boardAnswer, breakdownLine, countOf, findingMoveOf, gateDigest, heldByRound, nameProblem, optionsOf, proposalOf } from "./logbook-fields.mjs";
import { BREAKDOWN, ENDED, GATE_ID, MET, MILESTONE_ID, OUTSIDE_MERGE, TASK_ID, breakdownGate, renameRows, renamedIds, byIds, dead, droppedBy, endedByMerge, gateLines, lostClause, milestoneState, milestoneWordOf, progressOf, progressText, releaseKey, releaseNameProblem, releasesOf, shownGraph, shownMilestoneState, shownWaits, unmetWaits, waitGraph, waitWords, waitsOf, waitsWithState } from "./milestone-rules.mjs";
import { FILES_MAX, FILE_PATH_MAX_BYTES, OBSERVATIONS_MAX_BYTES, OBSERVATION_DATA_MAX_BYTES, validateObservation, validateObservations } from "./observations.mjs";
import { pushedBranches } from "./push-policy.mjs";
import { MOVES, PLAN_MAX, checkoutGone, checkoutLine, createSharedRoot, githubRemote, sharedRoot, unreadableFolder } from "./shared-root.mjs";
import { changedText, countsOf, endText, gateQuestion, gateText, localTime, mapHtml, mismatchText, previewText, providersOf, reconciliationText, startText, stepText, stoppedText, title } from "./move-text.mjs";
import { pagesFolder, worktreeRoot, worktrees } from "./worktrees.mjs";
import { priorArtCommand } from "./prior-art-index.mjs";
import { placeLines, protectedPlaces, showHome } from "./protected-places.mjs";
import { namesPlugin, sandboxStatus } from "./sandbox-state.mjs";
import { storageClean, storagePlan, storageView } from "./storage.mjs";
import { STABLE, STABLE_OFF, stableMove, stableView } from "./stable.mjs";
import { CHIEF, createChiefs, crossed } from "./chiefs.mjs";
import { formOf, namesNoChief, writerClass } from "./state-forms.mjs";
import { preview } from "./preview.mjs";
import { NAMES_FILE, boardChiefs, chiefNames, readLiveRecord } from "./chief-live.mjs";
import { missesText } from "./message-misses.mjs";
import { OWNER_NOTE, PICKUP_TABLES, SIDES, factsOf, handoverOf, ownerDone, stateText, stoppedState, takeDelta, takeWords, toldTo, workList } from "./pickup.mjs";
import { LEAD_COMMANDS, leadProblem as leadPolicy, leadRequest } from "./lead-policy.mjs";
import { renderMessage } from "./message-checks.mjs";
import { isCiFailure, joinedRound, takesCiFailure } from "./lead-policy.mjs";
import { KINDS as MESSAGE_KINDS, MAX_SECTIONS, PAGE_DEPTH, PAGE_MAX, PAGE_TYPES, pageType, pageUrl, pickFirst } from "./message.mjs";
import { boardPort, pageFile, pageTaskFolder } from "./page-files.mjs";
import { DESIGN_GATE, copyDesign, designFiles, designPathOk } from "./design-copy.mjs";
import { LOOKS_PAGE, keepLook } from "./looks.mjs";
import { boardAnswers, boardDownLine } from "./board-probe.mjs";
import { DESIGN_OPTIONS, WORDS_MAX, answerOption, taskWord, withWords } from "./state-words.mjs";
import { AST_GREP_VERSION, LINT_CONFIG, LINT_KINDS, toolsAstGrep, lintBase, lintChange } from "./lint.mjs";
import { adoptBrief, languageList, placeToolFiles, projectLanguages } from "./lint-offer.mjs";
import { DOCS_RULE, docsNote, docsPathsProblem, globsOf } from "./docs-only.mjs";
import { BRANCH, ofTask, TASK_NAME_MAX, taskNameProblem, taskNameTwin, taskNames } from "./task-name.mjs";
import { BUILD_SIZES, BUILD_SIZE_LIST, NEXT, SIZES, STOP_STATES } from "./routes.mjs";
import { armOf, armRow, ARM_ROW, covers, coverText, decide, failedBranches, inBuilderTrial, resultLine, trialData } from "./scorecard.mjs";
import { updateLine } from "./plugin-update.mjs";

export const STUCK_WRITE = 'This command changed nothing. This project cannot save changes; other projects work. Tell the owner. There are two ways out. With a backup: the owner restores the folder that `sage logbook` prints; rows newer than the backup are lost. With no backup: after the owner accepts the loss of this saved change, the chief runs `sage logbook repair --accept-change-loss yes --project <the project>`, or the owner runs it in a terminal when the chief cannot; it keeps the file, and a half-published update keeps mixed tables. Do not remove review-pending.json by hand.';

const MODEL_ROLES = ["pe", "designer", "implementer", "code-reviewer", "security-reviewer", "ux-reviewer", "qa", "arena-judge"];

export const balancedModels = (strong, light) => ({
  ...Object.fromEntries(MODEL_ROLES.map((role) => [`model.${role}`, role === "ux-reviewer" ? light : strong])),
  "model.implementer.tiny": light, "model.code-reviewer.tiny": light, "model.qa.tiny": light, "model.qa.small": light,
});

export function createStateTool({ defaultRoot, legacyRoots: namedRoots = () => [], provider, models = ["inherit"], modelDefaults = {}, spawnFields = (model) => (model ? { model } : {}), usageInterfaces = [], takeoverCycle, queueWait = () => "", autopilot = () => false, sandboxPlaces, sandboxPlugin, updatePlaces = () => undefined }) {
if (typeof defaultRoot !== "function") throw new TypeError("defaultRoot must be a function");
if (typeof namedRoots !== "function") throw new TypeError("legacyRoots must be a function");
const rootsOf = (env) => namedRoots(env).map((root) => {
  if (typeof root === "string") return { provider: null, path: root };
  if (typeof root?.path !== "string") refuse(`The plugin's legacyRoots gave ${JSON.stringify(root) ?? String(root)}, but each root must be a path or { provider, path } with a path. Nothing changed. Update the sage plugin.`);
  return { provider: root.provider ?? null, path: root.path };
});
const legacyRoots = (env) => rootsOf(env).map((root) => root.path);
const MODELS = [...models];
const USAGE_INTERFACES = usageRegistry(usageInterfaces);

const BLOCKS = ["design", "arena", "pe", "build", "code-review", "security-review", "ux-review", "qa", "investigate", "evidence-review"];
const ARENA_KINDS = ["ui", "design"];
const RISKS = ["auth", "data", "schema", "money", "secrets", "input"];
const VERDICT = { build: "checks-pass", "code-review": "review-clean", "security-review": "security-clean", "ux-review": "ux-clean", qa: "qa-pass", "evidence-review": "evidence-clean" };
const FOUND = ["findings", "qa-fail"];
const NOT_CLEAN = ["checks-fail", ...FOUND];
const CLEAN = Object.values(VERDICT).filter((k) => k !== "checks-pass");
const REVIEWED = [...CLEAN, ...FOUND];
const KINDS = [...Object.values(VERDICT), ...NOT_CLEAN];
const RUN_ROLES = [...ROLES];
const CHECKERS = ["code-reviewer", "security-reviewer", "ux-reviewer", "qa", "evidence-review"];
const STATES = Object.keys(NEXT);
const SIDE = ["held", "repairing", "replan"];
const earlier = (a, b) => STATES.indexOf(a) < STATES.indexOf(b);
function pathOf(task, to) {
  const from = task.state;
  if ((NEXT[from] ?? []).includes(to)) return [from, to];
  if (SIDE.includes(from)) return [];
  const prev = new Map([[from, ""]]), queue = [from];
  for (const at of queue) for (const next of NEXT[at] ?? []) {
    if (prev.has(next) || earlier(next, at) || SIDE.includes(next) || (next === "pr-ready" && to !== next)) continue;
    prev.set(next, at);
    queue.push(next);
  }
  if (!prev.has(to)) return [];
  const path = [to];
  while (path[0] !== from) path.unshift(prev.get(path[0]));
  return path;
}
const DEFAULTS = { ...Object.fromEntries(Object.entries(COUNT_KEYS).map(([key, count]) => [key, count.value])), arena_models: "inherit,inherit,inherit", ...modelDefaults };
const floor = (key) => COUNT_KEYS[key]?.floor ?? 1;
const limit = (key) => COUNT_KEYS[key]?.top ?? 50;
const COUNTS = Object.fromEntries(Object.entries(COUNT_KEYS).map(([key, count]) => [key, count.zero]));
const MODEL = new RegExp(`^model\\.(${MODEL_ROLES.join("|")})(\\.(${[...Object.keys(SIZES), "risk"].join("|")}))?$`);
const KEYS = "max_agents, cycles.small, cycles.large, cycles.risk, max_rounds and arena as key=number, model.<role>.<size>=<model>, model.<role>.risk=<model> or model.<role>=<model> for an agent role's model";
const FILLED = { runs: ["model", ...USAGE_FIELDS], tasks: ["hold", "extra", "priority", "kind", "waits", "milestone", "adoption", "approvals"], findings: ["run", "class"] };
const CHIEF_COLUMN = "chief";
const CHECKOUT_COLUMN = "checkout";
const ADMITTED_COLUMN = "admitted";
const RELEASE_COLUMN = "release";
const SPARSE = { tasks: ["name", CHIEF_COLUMN, "offer", RELEASE_COLUMN, "request", "cause", "fault"], runs: [CHIEF_COLUMN, CHECKOUT_COLUMN, ADMITTED_COLUMN, "failure", ...SPEND_FIELDS, "result", "result_sha"], gates: ["kind", CHIEF_COLUMN, "answered", "picked", "run"], milestones: [RELEASE_COLUMN], decisions: ["handover", "by"], findings: ["by", "again"] };
const TABLES = { ...PLAIN_TABLES, ...Object.fromEntries(Object.entries(SPARSE).map(([t, cols]) => [t, [...PLAIN_TABLES[t], ...cols]])) };
const ADDED = { ...FILLED, ...Object.fromEntries(Object.entries(SPARSE).map(([t, cols]) => [t, [...(FILLED[t] ?? []), ...cols]])) };
const FAULT_AGAIN_MS = 60 * 24 * 3600 * 1000;
const RUN_ENDS = ["done", "blocked", "question", "failed"];
const GONE = ["claim", "offer", "cancel", "accept", "unclaim", "gate replace", "gate give"];
const COMMANDS = ["init", "logbook", "standing", "pages", "message", "task", "task-adopt", "milestone", "release", "round", "run", "finding", "verdict", "lint", "gate", "log", "status", "stats", "merge-check", "config", "projects", "board", "observe", "link", "pickup", "move", "worktrees", "storage", "chief", "prior-art", "sandbox", "misses", "trial", "scorecard", "stable", "preview"];
const OPTIONS = {
  preview: ["json"],
  "logbook repair": ["accept-loss", "accept-change-loss"],
  link: ["to", "separate"],
  move: ["preview", "plan", "gate"],
  "projects rebuild": ["accept-listing"],
  "task add": ["title", "name", "size", "risk", "add", "no-arena", "why", "priority", "kind", "waits", "milestone"],
  "task names": ["file"],
  task: ["why"],
  round: ["why"],
  "task-adopt": ["source-logbook", "source-provider", "source-task", "pr", "branch"],
  "milestone propose": ["name", "goal", "pilot", "tasks"],
  "release add": ["name", "goal"],
  "run add": ["role", "branch", "candidate", "usage-interface"],
  observe: ["kind", "source", "basis", "observed-at", "data-hex"],
  "run done": ["status", "tokens", "report", "usage", "usage-source", "usage-evidence", "why"],
  "run usage": ["tokens", "usage-source", "usage-evidence"],
  "finding add": ["source", "severity", "summary", "key", "run", "class"],
  "finding triage": ["reason", "proof", "gate"],
  "finding move": ["to", "into", "size", "why", "gate"],
  verdict: ["sha", "kind", "cycle", "pr", "run"],
  lint: ["sha"],
  "gate add": ["question", "options", "recommend", "default", "message", "run", "design", "hold"],
  "gate answer": ["option", "other-hex", "via", "seen", "confirm"],
  log: ["why", "owner"],
  pickup: ["why"],
  "merge-check": ["sha", "pr", "cycles", "head", "ready"],
  board: ["name-hex", "view"],
  stats: ["task"],
  pages: ["run", "text"],
  message: ["file", "json"],
  "worktrees prune": ["yes"],
  "stable move": ["sha"],
  "prior-art": ["file", "rows"],
  standing: ["all", "role"],
  "standing add": ["for"],
  "standing retire": ["why"],
  "standing chief": [],
  "trial start": ["sizes", "risk"],
  "trial stop": ["why"],
};
const prNumber = (pr) => (/^\d+$/.test(pr ?? "") ? String(BigInt(pr)) : pr);
const STANDING = `# Standing orders

Every agent reads these orders before it starts; a brief points to them. Add a line when you notice that you repeat an instruction.

1. Work only in your own worktree and branch. Never merge, never force-push, never push to main.
2. Stop at a product question: report it with your recommendation. Do not guess.
3. Every claim in your report has its evidence: the command and its output, or a screenshot.
4. Reviewers and QA report only correctness, requirements and security problems, and no matter of taste. One exception: the agent that answers the look check (core/references/look-check.md in the sage plugin's folder) also reports each "no" of it.
`;

class Refusal extends Error {
  constructor(message, why) { super(message); this.why = why; }
}
const refuse = (message, why) => {
  throw new Refusal(message, why);
};

function sageRoot(env = process.env) {
  return env.SAGE_HOME || defaultRoot(env);
}

const GIT_OUTPUT_MIB = 256;

function git(args, env = process.env, input) {
  const neutral = { ...env, GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file:https:ssh", GIT_TERMINAL_PROMPT: "0" };
  try {
    return execFileSync("git", ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", ...args], { encoding: "utf8", env: neutral, input, maxBuffer: GIT_OUTPUT_MIB * 2 ** 20, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"] });
  } catch (e) {
    if (e.code === "ENOBUFS") e.message = `git printed more than ${GIT_OUTPUT_MIB} MiB, the most that sage reads from one git command (ENOBUFS)`;
    throw e;
  }
}

const realPath = (path) => {
  try { return realpathSync(path); } catch { return resolve(path); }
};
function projectRoot(path) {
  return cachedRoot(path, () => {
    try {
      const [common, gitDir, top] = gitPaths(path, ["rev-parse", "--path-format=absolute", "--git-common-dir", "--absolute-git-dir", "--show-toplevel"]);
      const [realCommon, realGit, realTop] = [common, gitDir, top].map((p) => realpathSync(p));
      const main = realGit === realCommon && dirname(realCommon) === realTop;
      const linked = dirname(realGit) === join(realCommon, "worktrees") && realpathSync(resolve(realGit, readFileSync(join(realGit, "gitdir"), "utf8").trim())) === join(realTop, ".git");
      return main || linked ? { root: dirname(realCommon), top: realTop, common: realCommon, gitDir: realGit } : { root: realPath(path) };
    } catch (e) {
      if (e instanceof SlowRead) throw e;
      return { root: realPath(path) };
    }
  });
}

const unhex = (hex) => {
  try {
    return /^(?:[0-9a-f]{2})+$/.test(hex) ? new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(hex, "hex")) : undefined;
  } catch {}
};
const looks = (s) => String(s).normalize("NFKC").replace(/[\p{Cc}\p{Cf}]/gu, "").replace(/\s+/g, " ").trim().toLowerCase();
const checkout = (dir, project, env) => {
  const file = join(dir, "checkout.txt");
  if (isShared(dir, env) || lstatSync(file, { throwIfNoEntry: false })) return;
  const temporary = `${file}.${randomUUID()}`;
  writeFileSync(temporary, `${projectRoot(resolve(project))}\n`, { flag: "wx" });
  try { linkSync(temporary, file); } catch (e) { if (e.code !== "EEXIST") throw e; } finally { unlinkSync(temporary); }
};


const pagesRoot = (project, env = process.env) => pagesFolder(basename(storeDir(project, env)), env);
const pagesDir = (project, task, env) => join(pagesRoot(project, env), task);
const MESSAGE_MAX = 1024 * 1024;
const FAILURE_MAX = 200;

const sameBranch = (a, b) => typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase();
const isCandidate = (run) => !!run.candidate && !!run.branch && CANDIDATES.includes(run.role);
const arenaOpen = (task, runs) => task.state !== "abandoned"
  && (list(task.route).includes("arena") || runs.some((r) => r.task === task.id && isCandidate(r)))
  && !runs.some((r) => r.task === task.id && r.role === "arena-judge" && r.status === "done");
const ARENA_STEP = "its route has the arena block or it has a candidate run, and no arena-judge run of it ended done";
const arenaExits = (id) => `Finish a judge: sage run add ${id} --role arena-judge --branch sage/${id.toLowerCase()}-judge, then sage run done <R> --status done. A task that needs no arena: sage task ${id} set state=abandoned, then frame it again with sage task add, on a new branch.`;
const openBar = (task, runs) => (arenaOpen(task, runs) ? `${task.id}'s arena step is open: ${ARENA_STEP}, so ${task.id} has no final version yet. ${arenaExits(task.id)}` : "");
const candidateBar = (task, landing, candidates, runs) => {
  const { id } = task, entry = landing && candidates.find((r) => sameBranch(r.branch, landing));
  if (entry) return `${id} would land ${landing}, the branch of arena candidate ${entry.candidate} (${entry.id}), and a candidate's branch never merges. Open the pull request from the judge's or the build's branch, then run sage task ${id} set branch=<that branch>. With no such branch yet, start a judge: sage run add ${id} --role arena-judge --branch sage/${id.toLowerCase()}-judge.`;
  const open = openBar(task, runs);
  if (open) return open;
  if (!landing && candidates.some((r) => r.task === id)) return `${id} has arena candidate runs and no branch=, so nothing says what would land, and a candidate's branch never merges. Run sage task ${id} set branch=<the judge's or the build's branch>, then try again.`;
  return "";
};
const landingBar = (task, runs) => candidateBar(task, task.branch, runs.filter(isCandidate), runs);
const moveBar = (state, task, runs) => (state === "verified" ? landingBar(task, runs) : state === "concluded" ? openBar(task, runs) : "");
const whyBar = (id) => `--why gives the reason of an abandon, of a dropped step, of a move back that is not a step of the table of moves, of a merge record whose pull request comes from no branch of the task, of an added step, of a larger size, or of a skip of the design step: for example sage task ${id} set state=abandoned --why "<reason>". Nothing changed.`;
const candidateOf = (value) => {
  const k = cell(value);
  return /^[1-9]\d*$/.test(k) ? k : refuse(`--candidate is a whole number from 1, not ${JSON.stringify(visible(String(value)))}. Nothing changed.`);
};
const adoptionBase = (a, version) => a?.version === version && /^[a-z][a-z0-9-]*$/.test(a.provider ?? "") && TASK_ID.test(a.task ?? "")
  && isAbsolute(a.logbook ?? "") && isAbsolute(a.project ?? "") && Number.isSafeInteger(a.round) && a.round >= 0
  && (a.cycles === undefined || (Number.isInteger(a.cycles) && a.cycles >= 1)) && /^[a-f0-9]{64}$/.test(a.digest ?? "");
const adoptionV1 = (a) => adoptionBase(a, 1) && PR.test(a.pr ?? "") && ofTask(a.task, a.branch);
const adoptionV2 = (a) => adoptionBase(a, 2) && (a.from === undefined || adoptionV1(a.from)) && (a.pr === undefined || PR.test(a.pr))
  && (a.branch === undefined || ofTask(a.task, a.branch) || a.branch === a.from?.branch);
const adoptionOf = task => {
  if (!task.adoption) return null;
  let a;
  try { a = JSON.parse(task.adoption); } catch {}
  if (adoptionV1(a)) return a;
  if (!adoptionV2(a)) refuse(`${task.id} has a damaged adoption record.`);
  return { ...a, pr: a.pr ?? a.from?.pr, branch: a.branch ?? a.from?.branch, cycles: a.cycles ?? a.from?.cycles };
};
const branchOfTask = (task, name) => ofTask(task.id, name) || adoptionOf(task)?.branch === name;
const mayName = (tasks, task, name) => branchOfTask(task, name) || tasks.some((other) => other.id !== task.id && sameBranch(other.branch, name));
const branchOf = (name) => (BRANCH.test(name) ? name : refuse(`${JSON.stringify(name)} is not a task branch: use letters, digits and . _ / - (for example sage/t12 or tool/t12-short-name), not main, master or HEAD in any case, not under refs/, heads/, remotes/ or origin/, and not a name that starts with - or holds .., @{ or a space.`));

function projectName(path) {
  return slug(basename(projectRoot(resolve(path))));
}

function storeDir(project, env = process.env) {
  return locate(project, env).dir;
}

const isShared = (dir, env) => !!dir && dirname(dir) === sharedRoot(env);

function valid(key, value) {
  if (key === "arena_models") {
    const models = typeof value === "string" ? list(value) : [];
    return models.length && models.every((m) => MODELS.includes(m)) ? models.join(",") : undefined;
  }
  if (MODEL.test(key)) return MODELS.includes(value) ? value : undefined;
  if (!Object.hasOwn(COUNTS, key)) return undefined;
  const cycles = key.startsWith("cycles.");
  return countOf(value, { floor: floor(key), limit: cycles ? Infinity : limit(key), up: cycles });
}

const typed = (key, text) => (/^[1-9]\d*$/.test(text) && Number(text) >= floor(key) && Number(text) <= limit(key) ? Number(text) : undefined);

const notRegular = (path) => new Refusal(`${path} is not a regular file. Ask the user to fix or remove it.`);

function readRegular(path, { link = true, max = Infinity, encoding = "utf8" } = {}) {
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK | (link ? 0 : constants.O_NOFOLLOW));
  } catch (e) {
    if (e.code === "ENOENT") return undefined;
    if (e.code === "ELOOP") throw notRegular(path);
    throw e;
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw notRegular(path);
    if (max === Infinity) return readFileSync(fd, encoding);
    const tooBig = () => new Refusal(`${path} is over ${max} bytes.`);
    if (st.size > max) throw tooBig();
    const buf = Buffer.alloc(max + 1);
    let n = 0;
    for (let r; n < buf.length && (r = readSync(fd, buf, n, buf.length - n, null)) > 0; ) n += r;
    if (n > max) throw tooBig();
    return encoding ? buf.toString(encoding, 0, n) : buf.subarray(0, n);
  } catch (e) {
    e.path ??= path;
    throw e;
  } finally {
    closeSync(fd);
  }
}

function savedIn(root) {
  return jsonObject(join(root, "config.json")) ?? {};
}
const SHARED_KEYS = ["max_agents", "cycles.small", "cycles.large", "cycles.risk", "max_rounds"];
const pick = (object, keys) => Object.fromEntries(Object.entries(object).filter(([k]) => keys.includes(k)));
const commonKeys = (dir, env) => (isShared(dir, env) ? SHARED_KEYS : ["max_agents"]);
function saved(env, dir) {
  const keys = commonKeys(dir, env), drop = keys === SHARED_KEYS ? [...keys, "autopilot_cycles"] : keys;
  const rest = Object.fromEntries(Object.entries(savedIn(sageRoot(env))).filter(([k]) => !drop.includes(k)));
  return { ...rest, ...pick(savedIn(sharedRoot(env)), keys) };
}

function config(env = process.env, dir) {
  let c = { ...DEFAULTS };
  try {
    const s = saved(env, dir);
    if (!Object.hasOwn(s, "cycles.large") && Object.hasOwn(s, "autopilot_cycles")) s["cycles.large"] = s.autopilot_cycles;
    const extra = Object.keys(s).filter((k) => MODEL.test(k) && !Object.hasOwn(DEFAULTS, k)).map((k) => [k, valid(k, s[k])]).filter(([, v]) => v !== undefined);
    c = Object.fromEntries([...Object.entries(DEFAULTS).map(([k, d]) => [k, valid(k, s[k]) ?? (k.startsWith("cycles.") && Object.hasOwn(s, k) ? "invalid" : d)]), ...extra]);
  } catch {}
  return c;
}

function cyclesFor(task, c) {
  return Math.max(adoptionOf(task)?.cycles ?? 0, ...cycleKeys(task).map((k) => c[k]));
}

const cycleKeys = (task) => ["cycles.small", task.size === "large" && "cycles.large", task.risk && "cycles.risk"].filter(Boolean);

function modelFor(role, size, candidate, c, risk = "") {
  const arena = /^[1-9]\d*$/.test(candidate) ? list(c.arena_models)[(Number(candidate) - 1) % list(c.arena_models).length] : undefined;
  if (arena !== undefined) return arena === "inherit" ? "" : arena;
  return [risk && c[`model.${role}.risk`], c[`model.${role}.${size}`], c[`model.${role}`]].find((m) => m && m !== "inherit") ?? "";
}

function target(file) {
  let real = file;
  try {
    real = realpathSync(file);
  } catch {}
  if (lstatSync(real, { throwIfNoEntry: false })?.isFile() === false) throw notRegular(file);
  return real;
}

function put(file, text) {
  const real = target(file);
  writeFileSync(`${real}.${process.pid}`, text);
  renameSync(`${real}.${process.pid}`, real);
}

function swap(file, text) {
  const temp = `${file}.${randomUUID()}`;
  const was = lstatSync(file, { throwIfNoEntry: false });
  const fd = openSync(temp, "wx");
  try {
    try {
      if (was?.isFile()) fchmodSync(fd, was.mode & 0o7777);
      writeFileSync(fd, text);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, file);
  } catch (e) {
    rmSync(temp, { force: true });
    throw e;
  }
}

const cell = (v) => String(v ?? "").replace(/[\t\r\n]+/g, " ").replace(HIDDEN, "").trim();
const visible = (s) => String(s).replace(new RegExp(`[\\t\\n\\u2028\\u2029]|${HIDDEN.source}`, "gu"), (c) => (c.codePointAt(0) < 0x100 ? `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}` : `\\u{${c.codePointAt(0).toString(16)}}`));
const escapeUnit = unit => "\\u" + unit.charCodeAt(0).toString(16).padStart(4, "0");
const visibleJSON = value => JSON.stringify(value).replace(new RegExp(`[\\u2028\\u2029]|${HIDDEN.source}`, "gu"),
  c => c.split("").map(escapeUnit).join(""));

const fixIt = (at, why, root) => `Ask the user to ${["EACCES", "EPERM"].includes(why) ? "fix the permissions of " : at === root || basename(at) === PENDING ? "fix " : "fix or remove "}${visible(at)}.`;

const lost = (dir, table, what, also = []) => {
  const fault = `${join(dir, `${table}.tsv`)} ${what}, but every table of a logbook has at least its header line, so its rows are lost.`;
  return Object.assign(new Refusal(`${fault} Ask the user to restore it from a copy. If the user accepts the loss, run: sage logbook repair --accept-loss ${[...also, table].join(",")} --project <the project>. If no project uses ${dir}, ask the user to remove it.`), { fault });
};

function sheet(dir, table, also = [], max = Infinity) {
  if (!RENAMED_TABLES.includes(table)) return fileSheet(dir, table, also, max);
  const file = table === "tasks" ? fileSheet(dir, table, also, max) : undefined;
  return lstatSync(join(dir, "programs.tsv"), { throwIfNoEntry: false }) || file?.cols.includes("program") ? renamedSheet(dir, table, also, max) : (file ?? fileSheet(dir, table, also, max));
}
const RENAMED_TABLES = ["decisions", "milestones", "tasks", "gates"];
const OLD_TABLES = { programs: PLAIN_TABLES.milestones };
const tableCols = (table) => TABLES[table] ?? OLD_TABLES[table];
function renamedSheet(dir, table, also = [], max = Infinity) {
  const exists = (t) => lstatSync(join(dir, `${t}.tsv`), { throwIfNoEntry: false });
  const own = (t) => (exists(t) || !["milestones", "programs"].includes(t) ? fileSheet(dir, t, also, max) : undefined);
  const other = (t) => {
    try { return own(t); } catch (e) { if (e instanceof Refusal) return undefined; throw e; }
  };
  const mine = (t) => t === table || (table === "milestones" && t === "programs" && !also.includes(t));
  const sheets = Object.fromEntries([...RENAMED_TABLES, "programs"].map((t) => [t, mine(t) ? own(t) : other(t)]));
  const rows = (t) => (sheets[t] ? rowsOf(sheets[t]) : ["milestones", "programs"].includes(t) ? undefined : []);
  const out = renameRows({ tasks: rows("tasks"), decisions: rows("decisions"), gates: rows("gates"), milestones: rows("milestones"), programs: rows("programs") }, now())[table];
  const cols = (sheets[table]?.cols ?? PLAIN_TABLES.milestones).filter((c) => c !== "program");
  if (table === "tasks" && !cols.includes("milestone")) cols.push("milestone");
  return { cols, lines: out.map((row) => cols.map((c) => row[c] ?? "").join("\t")) };
}
function renameLogbook(dir, skip) {
  const programs = join(dir, "programs.tsv"), old = lstatSync(programs, { throwIfNoEntry: false });
  if (skip.length || (!old && !programColumn(dir))) return;
  const tables = RENAMED_TABLES.filter((t) => old || t !== "milestones").map((t) => [t, rowsIn(t, renamedSheet(dir, t))]);
  for (const [table, rows] of tables) write(dir, table, rows);
  if (old) unlinkSync(programs);
}
function programColumn(dir) {
  try { return sheetText(readRegular(join(dir, "tasks.tsv")) ?? "").cols.includes("program"); } catch { return false; }
}
let batch;
function fileSheet(dir, table, also = [], max = Infinity) {
  const file = join(dir, `${table}.tsv`);
  let text;
  try {
    text = batch?.get(file) ?? readRegular(file, { max });
  } catch (e) {
    if (e instanceof Refusal || !e.code) throw e;
    refuse(`${file} cannot be read (${e.code}). ${fixIt(file, e.code)}`);
  }
  if (text === undefined && Object.hasOwn(NAMED_BY, table) && !namedBy(dir, table, max)) return { cols: PLAIN_TABLES[table], lines: [] };
  if (text === undefined) throw lost(dir, table, "is missing or is a link to nothing", also);
  const { cols, lines } = sheetText(text);
  if (!cols.length) throw lost(dir, table, text ? "has only blank lines" : "is empty (0 bytes)", also);
  if (!tableCols(table).every((c) => cols.includes(c) || ADDED[table]?.includes(c))) refuse(`the header of ${file} is damaged: its first line must be the column names ${(PLAIN_TABLES[table] ?? OLD_TABLES[table]).join(", ")}, separated by tabs. Ask the user to fix or add that line.`);
  return { cols, lines };
}

const NAMED_BY = { milestones: ["milestone", ["tasks"]], releases: [RELEASE_COLUMN, ["tasks", "milestones"]] };
function namedBy(dir, table, max) {
  const [column, tables] = NAMED_BY[table];
  return tables.some((t) => {
    try {
      return rowsOf(sheet(dir, t, [], max)).some((row) => row[column]);
    } catch {
      return false;
    }
  });
}

function sheetText(text) {
  const [head, ...lines] = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean);
  return { cols: head?.split("\t") ?? [], lines };
}

const rowsOf = ({ cols, lines }) =>
  lines.map((line) => {
    const v = line.split("\t");
    return Object.fromEntries(cols.map((c, i) => [c, v[i] ?? ""]));
  });
const rowsIn = (table, text) => rowsOf(text).map((row) => ({ ...row, ...Object.fromEntries((FILLED[table] ?? []).filter((c) => !Object.hasOwn(row, c)).map((c) => [c, ""])) }));
const read = (dir, table) => rowsIn(table, sheet(dir, table));

const check = (dir, skip = [], max = Infinity) => {
  const receipts = () => pickupWrites.readVersion(dir);
  const version = receipts();
  const tables = Object.fromEntries(Object.keys(TABLES).filter((t) => !skip.includes(t)).map((t) => [t, sheet(dir, t, skip, max)]));
  const seen = new Set();
  const twice = (tables.milestones ? rowsOf(tables.milestones) : []).find(({ id }) => seen.has(id) || !seen.add(id))?.id;
  if (twice !== undefined) refuse(`${join(dir, "milestones.tsv")} has two rows for ${visible(twice)}, but a milestone's id is on one row. Ask the user to fix the file: keep one row of ${visible(twice)}.`);
  const names = new Set();
  const same = (tables.releases ? rowsOf(tables.releases) : []).find(({ name }) => names.has(releaseKey(name)) || !names.add(releaseKey(name)));
  if (same) refuse(`${join(dir, "releases.tsv")} has two rows for the release ${visible(same.name)} (case and width do not count), but a release's name is on one row. Ask the user to fix the file: keep one row of it.`);
  if (receipts() !== version) refuse("A session took a task while this logbook was read. Retry the read.");
  return tables;
};

const hasRows = (dir, max = Infinity) => Object.keys(TABLES).some((t) => (readRegular(join(dir, `${t}.tsv`), { max }) ?? "").trim().split(/\r?\n/).length > 1);

function ready(dir, env, skip = []) {
  if (lstatSync(join(dir, "moved.json"), { throwIfNoEntry: false })) refuse(`this logbook moved to the shared root (${join(dir, "moved.json")}), so sage writes no more to it. Nothing changed. Run the command again: it then finds the shared logbook.`);
  if (env) for (const { file, plan } of movePlans(rootOf(env))) if (!plan || plan.sources?.some((s) => sameDir(s?.dir, dir))) refuse(stoppedText(plan, file));
  settle(dir);
  renameLogbook(dir, skip);
  for (const file of ["status.md", "standing.md"]) target(join(dir, file));
  if (!skip.includes("tasks") && !lstatSync(join(dir, "tasks.tsv"), { throwIfNoEntry: false })) {
    if (skip.length || hasRows(dir)) throw lost(dir, "tasks", "is missing", skip);
    return;
  }
  for (const [table, { cols }] of Object.entries(check(dir, skip))) knownColumns(dir, table, cols);
  const due = env && !skip.length ? dueRuns(dir) : undefined;
  return due && Object.fromEntries([...new Set([...due.filter((run) => dueOf(dir, run).rows), ...due])].map((run) => [run, recordDue(dir, env, run)]));
}
function knownColumns(dir, table, cols) {
  const extra = cols.filter((c) => c && !TABLES[table].includes(c));
  if (extra.length) refuse(`${join(dir, `${table}.tsv`)} has columns that this version of sage does not know (${extra.join(", ")}): a newer sage wrote this logbook, and a write of this version would lose them. Update the sage plugin and restart this session. Nothing changed; status, logbook, standing and merge-check still work.`);
}

const updateKeys = (value, keys) => value && typeof value === "object" && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
function savedWriteColumns(tables, deny) {
  return Object.fromEntries(Object.entries(tables).map(([table, pair]) => {
    const before = sheetText(pair.before).cols, after = sheetText(pair.after).cols;
    for (const cols of [before, after]) {
      if (!TABLES[table].every(key => cols.includes(key) || ADDED[table]?.includes(key))
        || cols.some(key => !TABLES[table].includes(key)) || new Set(cols).size !== cols.length) deny();
    }
    if (before.some(key => !after.includes(key))) deny();
    return [table, after];
  }));
}

function runFrame(dir, project, task, role, branch, candidate, env) {
  if (!RUN_ROLES.includes(role)) refuse(`${JSON.stringify(role)} is not a role of a run. Roles: ${RUN_ROLES.join(", ")}.`);
  if (WAIT_ROLES.includes(role)) waitsMet(task, graphOf(dir), `${role} run`);
  const tip = Object.hasOwn(BACKS, role) && builds(task) && task.branch ? branchTip(project, task.branch, env) : "";
  if (tip && read(dir, "ledger").some((r) => r.task === task.id && r.kind === "checks-fail" && r.sha === tip)) refuse(`${task.id}'s head ${tip.slice(0, 7)} has checks-fail in the ledger, which blocks that SHA for good, so ${article(role)} run on it is refused: repair it first (a CI repair round), then review the new head. Nothing changed.`);
  if (role === "lead") {
    if (["merged", "abandoned", "concluded"].includes(task.state)) refuse(`${task.id} is ${task.state}, so it takes no lead run: the task has ended.`);
    if (!builds(task)) refuse(`${task.id} is an investigation: it has no build and no pull request, so it takes no lead run. The chief runs its steps.`);
    const same = read(dir, "runs").find((r) => r.task === task.id && r.role === "lead" && LIVE.includes(r.status));
    if (same) refuse(`${same.id} is the ${same.status} lead run of ${task.id}, and a task has one running lead. Finish ${same.id} first (sage run done ${same.id} --status done, blocked, question or failed).`);
  }
  const pagesOnly = role === "designer" && !branch && !candidate && !arenaOpen(task, read(dir, "runs"));
  if (WRITERS.includes(role) && !pagesOnly) {
    if (!branch) refuse(`the ${role} run needs --branch${role === "designer" ? `: ${candidate ? "an arena candidate" : `${task.id}'s arena step is open, so each designer is a candidate (--candidate <k>) that`} writes on its own branch. A designer outside an arena needs no branch: it writes only into the pages folder` : ""}`);
    const runs = read(dir, "runs"), there = runs.filter(row => sameBranch(row.branch, branch));
    const judge = role === "arena-judge", seat = !judge && candidate;
    const clash = there.find(row => (seat && row.role === "arena-judge") || (isCandidate(row) && !(row.task === task.id && row.role === role && row.candidate === candidate)));
    if (clash) refuse(`${clash.id} (${clash.role}${isCandidate(clash) ? `, candidate ${clash.candidate}` : ""}) is on ${branch}, and ${judge || !isCandidate(clash) ? "an arena's judge never shares a branch with a candidate" : seat ? "each candidate of an arena has its own branch" : "a candidate's branch stays as it is"}. Give this run a new branch. Nothing changed.`);
    const owner = seat && (read(dir, "tasks").find(row => row.id !== task.id && sameBranch(row.branch, branch))?.id ?? there.find(row => row.task !== task.id && WRITERS.includes(row.role))?.task);
    if (owner) refuse(`${branch} belongs to ${owner}, and a candidate run there would bar ${owner} from its own branch. Give this run another branch. Nothing changed.`);
    if (CANDIDATES.includes(role) && !candidate && arenaOpen(task, runs)) refuse(`${task.id}'s arena step is open: ${ARENA_STEP}. So this ${role} run needs --candidate <k>, on its own branch. ${arenaExits(task.id)} Nothing changed.`);
    if (role === "implementer" && candidate && task.size === "large" && ["framed", "designing", "awaiting-you"].includes(task.state)) refuse(`${task.id} is large and ${task.state}, so its arena is a design arena, and an implementer is no candidate of it: use --role designer. A build arena runs on a tiny or small task, or on a briefed task whose design may go ahead. Nothing changed.`);
    if (CANDIDATES.includes(role) && candidate && builds(task) && !list(task.route).includes("code-review")) refuse(`${task.id}'s route has no code review, so it takes no arena candidate: a judge's graft is new code that nobody read. Abandon ${task.id}: sage task ${task.id} set state=abandoned. Then frame it again on a new branch with sage task add --add arena, which adds the code review. Nothing changed.`);
    const other = there.find(row => LIVE.includes(row.status) && WRITERS.includes(row.role));
    if (other) refuse(`${other.id} (${other.role}) still writes ${branch}, and a branch has one writer. Finish that run first (sage run done ${other.id} --status done, blocked, question or failed), or give this run another branch.`);
  }
  return { id: nextId(dir, "R"), task: task.id, role, round: task.round, candidate, branch,
    status: "running", started: now(), model: modelFor(role, task.size, candidate, config(env), task.risk) };
}

const LIVE = ["running", "queued"];
const runningOf = (runs) => runs.filter((r) => mayRun(r));
const agentCap = (dir, env) => (archivedIn(dir) ? 0 : config(env, dir).max_agents);
const placesOf = (book, runs, live) => ({ name: basename(book), live, idle: runs.filter((r) => r.status === "running").length - live });
const logbookRoots = (env) => [...new Set([sharedRoot(env), sageRoot(env), ...legacyRoots(env)].map((root) => resolve(root)))];
const otherBook = (dir, book) => book !== resolve(dir) && !lstatSync(join(book, "moved.json"), NO);
function liveIn(book) {
  const runs = read(book, "runs"), live = runningOf(runs).length;
  return placesOf(book, runs, live && archivedIn(book) ? 0 : live);
}
function otherRunning(dir, env) {
  return logbookRoots(env).flatMap(folders).flatMap((book) => {
    if (!otherBook(dir, book) || !lstatSync(join(book, "runs.tsv"), NO)) return [];
    try { return [liveIn(book)]; } catch { return []; }
  });
}
function countRunning(dir, env) {
  let unread = false;
  const tryRead = (get, none) => { try { return get(); } catch { unread = true; return none; } };
  const isLogbook = (book) => ["runs.tsv", "tasks.tsv"].some((file) => lstatSync(join(book, file), NO));
  const own = tryRead(() => (isLogbook(dir) ? runningOf(read(dir, "runs")).length : 0), 0);
  const books = logbookRoots(env).flatMap((root) => tryRead(() => (statSync(root, NO) ? folders(root) : []), []));
  const running = books.reduce((n, book) => n + tryRead(() => (otherBook(dir, book) && isLogbook(book) ? liveIn(book).live : 0), 0), own);
  return { running, unread };
}
const updateOf = (dir, env) => { try { return updateLine(updatePlaces(env), () => countRunning(dir, env)); } catch { return undefined; } };
const macRunning = (dir, env, runs) => otherRunning(dir, env).reduce((n, book) => n + book.live, runningOf(runs).length);
const heldElsewhere = (dir, env) => {
  const others = otherRunning(dir, env), runs = read(dir, "runs");
  const named = (books, key) => books.filter((book) => book[key]).sort((a, b) => b[key] - a[key]).map((book) => `${book.name} ${book[key]}`).join(", ");
  const live = named(others, "live"), idle = named([...others, placesOf(dir, runs, runningOf(runs).length)], "idle");
  return `${live && `; ${others.reduce((n, book) => n + book.live, 0)} of them in other projects: ${live}`}${idle && `; runs that do not count (from before this Mac's last start, or in an archived project): ${idle}`}`;
};
const startMark = (dir, id) => join(dir, "kept", `${id}.start.json`);
const started = (dir, run) => !!lstatSync(startMark(dir, run.id), { throwIfNoEntry: false });
const awaiting = (dir, run) => run.status === "running" && !!run.admitted && !started(dir, run);
const leaseEnd = (run) => Date.parse(run.admitted) + ADMIT_LEASE_MS;
const SWEEP_GRACE_MS = 60_000;
const utc = (at) => `${at.slice(11, 16)} UTC`;
const lapsedOf = (dir, runs, at) => runs.filter((r) => awaiting(dir, r) && leaseEnd(r) + SWEEP_GRACE_MS <= at);
const archivedIn = (dir) => savedIn(dir).archived === true;
const ARCHIVE_FAILURE = "the project was archived";
const RESTORE = "If this is new work that the owner asked for in this chat after the archive, restore the project first with sage config archived=no, tell the owner in one line that you restored it";
const archivedBar = (what, then) => `this project is archived, so it takes no ${what}: an archived project starts no agent and merges nothing. ${RESTORE}, then ${then}. A lead does not restore a project: report blocked to your chief. Nothing changed.`;
const ARCHIVED_OWNER = "This project is archived, so it takes no answer and no other owner write. Restore it first, on the board or with sage config archived=no in its own chat when the owner asks for it, then try again. Nothing changed.";
const shutByArchive = (dir, cmd, pos) => writerClass(cmd, pos).kind === "owner" && cmd !== "config" && cmd !== "logbook" && archivedIn(dir);
function admit(dir, env, runs) {
  const stamp = now(), notes = [], lapsed = lapsedOf(dir, runs, Date.parse(stamp));
  for (const r of lapsed) {
    Object.assign(r, { status: "failed", ended: stamp, failure: `its agent did not start within ${ADMIT_LEASE_MS / 60_000} minutes` });
    notes.push(`${r.id} failed: admitted at ${utc(r.admitted)}, its agent did not start within ${ADMIT_LEASE_MS / 60_000} minutes`);
  }
  if (lapsed.length) write(dir, "decisions", [...read(dir, "decisions"), ...lapsed.map((r) => ({ at: stamp, task: r.task, decision: `${r.id} failed: ${LAPSED}`, why: "an admitted run keeps its place for 10 minutes; the next queued run takes it" }))]);
  let count = macRunning(dir, env, runs);
  const cap = agentCap(dir, env);
  for (const r of queueOrder(runs)) {
    if (count++ >= cap) break;
    Object.assign(r, { status: "running", admitted: stamp, started: stamp });
    notes.push(`${r.id} admitted · ${r.role} on ${r.task}${r.chief ? ` · chief ${r.chief}` : ""}: start its agent within ${ADMIT_LEASE_MS / 60_000} minutes, or the run ends as failed`);
  }
  return notes;
}
function queueOf(project, env = process.env) {
  const dir = storeDir(project, env), at = Date.now();
  const runs = ["tasks", "runs"].some((t) => lstatSync(join(dir, `${t}.tsv`), { throwIfNoEntry: false })) ? read(dir, "runs") : [];
  const lead = (r) => (TEAM.has(r.role) && runs.find((l) => l.task === r.task && l.role === "lead" && l.status === "running")?.id) || "";
  const brief = (r) => ({ id: r.id, task: r.task, role: r.role, chief: r.chief ?? "", lead: lead(r) });
  return { dir, running: macRunning(dir, env, runs), limit: agentCap(dir, env),
    queued: queueOrder(runs).map((r, i) => ({ ...brief(r), place: i + 1 })),
    admitted: runs.filter((r) => awaiting(dir, r) && leaseEnd(r) > at).map((r) => ({ ...brief(r), admitted: r.admitted, until: utc(new Date(leaseEnd(r)).toISOString()) })),
    lapsed: runs.filter((r) => r.admitted && !started(dir, r) && (r.status === "failed" || (r.status === "running" && leaseEnd(r) <= at))).map((r) => ({ ...brief(r), admitted: r.admitted, ended: r.status === "failed" })) };
}
function sessionsHere(project, native, env = process.env) {
  const { dir, shared } = locate(project, env);
  if (!shared || !existsSync(join(dir, "tasks.tsv"))) return null;
  const rows = chiefs(dir), me = rowOf(dir, native)?.id ?? null, tasks = read(dir, "tasks"), runs = read(dir, "runs");
  const live = Object.fromEntries(rows.map((r) => [r.id, readLiveRecord(dir, r.id)]).filter(([, record]) => record));
  const waits = read(dir, "gates").filter((g) => !g.answer).map((g) => gateChief(dir, g, tasks)).filter(Boolean);
  const owners = tasks.filter((t) => !ENDED.includes(t.state) && t.chief).map((t) => t.chief);
  const others = boardChiefs({ rows, live, runs, waits, owners, now: Date.now() }).filter((c) => c.id !== me && c.session === "live");
  return { me, others, running: macRunning(dir, env, runs), limit: agentCap(dir, env) };
}
function sweepQueue(project, env = process.env) {
  const dir = storeDir(project, env);
  if (!lstatSync(join(dir, "runs.tsv"), { throwIfNoEntry: false })) return [];
  const runs = read(dir, "runs"), sweepDue = lapsedOf(dir, runs, Date.now()).length || (queueOrder(runs).length && macRunning(dir, env, runs) < agentCap(dir, env));
  if (!sweepDue) return [];
  return withLock(dir, () => {
    ready(dir, env);
    const runs = read(dir, "runs"), notes = admit(dir, env, runs);
    if (notes.length) {
      write(dir, "runs", runs);
      status(dir, true);
    }
    return notes;
  });
}
function chiefQueue(project, native, env = process.env) {
  const q = queueOf(project, env), id = isShared(q.dir, env) ? rowOf(q.dir, native)?.id : "";
  const mine = (r) => id !== undefined && (!id || r.chief === id);
  return { ...q, queued: q.queued.filter(mine), admitted: q.admitted.filter(mine) };
}
function queueProblem(project, id, env = process.env) {
  const q = queueOf(project, env), waiting = q.queued.find((r) => r.id === id), lapsed = q.lapsed.find((r) => r.id === id);
  if (archivedIn(q.dir)) return `this project is archived, so no agent starts, also not for ${id}. ${RESTORE}, then add a new run.`;
  if (waiting) return `${id} is queued, place ${waiting.place} of ${q.queued.length}: this Mac runs ${q.running} of its ${q.limit} sage agents (max_agents, for all projects), so its agent does not start yet. A run that ends admits the oldest queued run.`;
  if (lapsed) return `${id} (${lapsed.role} on ${lapsed.task}) was admitted at ${utc(lapsed.admitted)}, and no agent started within ${ADMIT_LEASE_MS / 60_000} minutes, so it ${lapsed.ended ? "ended as failed and lost its place" : "lost its place and ends as failed"}. Add a new run for this agent.`;
  return undefined;
}
function pendingRun(project, task, role, env = process.env) {
  const dir = storeDir(project, env), live = read(dir, "runs").filter((r) => r.task === task && r.role === role && LIVE.includes(r.status));
  return live.length === 1 && (live[0].status === "queued" || awaiting(dir, live[0])) ? live[0].id : undefined;
}
function markStart(project, id, env = process.env) {
  const dir = storeDir(project, env), run = read(dir, "runs").find((r) => r.id === id);
  if (!run || !awaiting(dir, run) || archivedIn(dir)) return false;
  mkdirSync(join(dir, "kept"), { recursive: true, mode: 0o700 });
  try { writeFileSync(startMark(dir, id), JSON.stringify({ run: id, at: now() }), { flag: "wx", mode: 0o600 }); } catch (e) { if (e.code !== "EEXIST") throw e; }
  return true;
}

const usageReference = (run, opt) => ({ run, tokens: opt.tokens, source: opt["usage-source"], evidence: opt["usage-evidence"] });
function validateUsageWrite({ reference, result }, tables) {
  const deny = () => refuse("The saved usage update is damaged. Nothing changed.");
  if (!reference || Object.keys(reference).sort().join() !== "evidence,run,source,tokens" || !/^R[1-9]\d*$/.test(reference.run)
    || !tokenCount(reference.tokens) || !usageText(reference.source) || !usageText(reference.evidence)
    || !result || Object.keys(result).sort().join() !== "at,task" || !/^T[1-9]\d*$/.test(result.task)
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(result.at) || !Number.isFinite(Date.parse(result.at)) || new Date(result.at).toISOString().replace(".000Z", "Z") !== result.at) deny();
  if (!tables) return;
  const decode = (table, text) => {
    const sheet = sheetText(text);
    if (!TABLES[table].every(c => sheet.cols.includes(c) || ADDED[table]?.includes(c))
      || sheet.cols.some(c => !TABLES[table].includes(c)) || new Set(sheet.cols).size !== sheet.cols.length) deny();
    return rowsOf(sheet);
  };
  const runs = decode("runs", tables.runs.before), decisions = decode("decisions", tables.decisions.before);
  const matches = runs.filter(r => r.id === reference.run), run = matches[0];
  if (matches.length !== 1 || run.task !== result.task || run.status === "running" || run.tokens
    || !["", "unavailable"].includes(run.usage_status ?? "")) deny();
  Object.assign(run, { tokens: reference.tokens, usage_status: "measured", usage_source: reference.source, usage_evidence: reference.evidence });
  decisions.push({ at: result.at, task: result.task, decision: `${reference.run} usage measured`, why: JSON.stringify(reference) });
  if (tables.runs.after !== tableText("runs", runs) || tables.decisions.after !== tableText("decisions", decisions)) deny();
}
const usageWrites = recordedWrites({ schema: 7, tables: ["runs", "decisions"], folder: "usage-requests",
  name: /^[0-9a-f]{64}\.json$/, receiptName: reference => createHash("sha256").update(JSON.stringify(reference)).digest("hex") + ".json", validate: validateUsageWrite });
function enrichUsage(dir, id, opt) {
  const reference = usageReference(id, opt);
  const runs = read(dir, "runs"), matches = runs.filter(r => r.id === id), run = matches[0];
  if (matches.length !== 1 || run.status === "running") refuse("Usage enrichment needs one ended run. Nothing changed.");
  const result = { task: run.task, at: now() };
  validateUsageWrite({ reference, result });
  const prior = usageWrites.readReceipt(dir, reference);
  if (prior) {
    if (run.tokens !== reference.tokens || run.usage_status !== "measured" || run.usage_source !== reference.source || run.usage_evidence !== reference.evidence) refuse("The usage receipt differs from the run. Nothing changed.");
    return `${id} usage measured (already recorded)`;
  }
  if (run.tokens || !["", "unavailable"].includes(run.usage_status)) refuse("A measured count never changes. Nothing changed.");
  const decisions = read(dir, "decisions");
  Object.assign(run, { tokens: reference.tokens, usage_status: "measured", usage_source: reference.source, usage_evidence: reference.evidence });
  decisions.push({ at: result.at, task: run.task, decision: `${id} usage measured`, why: JSON.stringify(reference) });
  usageWrites.commit(dir, { reference, result }, { runs: tableText("runs", runs), decisions: tableText("decisions", decisions) });
  return `${id} usage measured`;
}

const keptFile = (dir, run) => join(dir, "kept", `${run}.json`);
const recordedRef = (run) => `kept/${run}.json`;
const dueFile = (dir, run) => join(dir, "due", `${run}.json`);
const dueRuns = (dir) => (existsSync(join(dir, "due")) ? readdirSync(join(dir, "due")) : []).flatMap((name) => /^(R[1-9]\d*)\.json$/.exec(name)?.[1] ?? []);
const tableRows = (parts) => Array.isArray(parts) && parts.every((part) => Object.hasOwn(TABLES, part?.[0]) && Array.isArray(part[1]) && part[1].every((row) => row && typeof row === "object"));
const dueOf = (dir, run, due = jsonObject(dueFile(dir, run)) ?? {}) => (tableRows(due.rows) ? due : { ...due, rows: undefined });
const dueLine = (dir, run) => `${run}'s report is kept, but not recorded yet: ${dueOf(dir, run).problem ?? "the next write of any session records it"}`;
const IN_CYCLE = ["reviewing", "repairing", "verifying", "verified", "pr-ready"];

function reviewedHead(dir, project, id, tip, text, env) {
  const { sha: named } = reportHead({ text });
  if (!tip || !named || named === tip) return tip;
  try {
    const checkout = branchCheckout(dir, project, taskOf(dir, id).task.branch, env);
    return typeof carryFact(checkout, named, tip, read(dir, "ledger").filter((r) => r.task === id), undefined, checkoutFact) === "string" ? tip : named;
  } catch { return tip; }
}
const linkOnce = (from, to) => { try { linkSync(from, to); } catch (e) { if (e.code !== "EEXIST") throw e; } };
function keepReport(project, { task, run, role, sha = "", text, record } = {}, env = process.env) {
  const dir = storeDir(project, env);
  if (!existsSync(join(dir, "tasks.tsv"))) refuse(`no logbook for the project ${visible(project)}, so no report is kept.`);
  if (lstatSync(join(dir, "moved.json"), { throwIfNoEntry: false })) refuse(`this logbook moved to the shared root (${join(dir, "moved.json")}), so no report is kept.`);
  if (!/^R[1-9]\d*$/.test(String(run)) || typeof text !== "string" || Buffer.byteLength(text) > KEPT_TEXT_MAX || !/^(?:[0-9a-f]{40})?$/.test(String(sha))) {
    refuse("a kept report needs its run id, its text (at most 1 MiB) and the full SHA of its commit or none. No report is kept.");
  }
  const row = read(dir, "runs").find((r) => r.id === run);
  if (row?.task !== task || row.role !== role) refuse(`${run} is not ${article(role)} run of ${task}, so no report is kept.`);
  if (!["running", "blocked", "failed"].includes(row.status) && row.report !== recordedRef(run)) refuse(`${run} ended as ${row.status} before this stop, so no report is kept.`);
  const file = keptFile(dir, run), temporary = join(dir, "kept", `.kept-${randomUUID()}`);
  for (const folder of [file, dueFile(dir, run)].map(dirname)) mkdirSync(folder, { recursive: true, mode: 0o700 });
  writeFileSync(temporary, JSON.stringify({ task, run, role, sha: reviewedHead(dir, project, task, sha, text, env), text, at: now(), decisions: read(dir, "decisions").length }), { flag: "wx", mode: 0o600 });
  try { for (const to of record && !existsSync(file) ? [dueFile(dir, run), file] : [file]) linkOnce(temporary, to); } finally { unlinkSync(temporary); }
  if (keptOf(dir, run)?.text !== text) refuse(`${run} already has a kept report, and a report is kept once: this other report of ${run} is not kept. Start a new run for it: sage run add ${task} --role ${role}${row.branch ? ` --branch ${row.branch}` : ""}.`);
  return file;
}

function addObservation(dir, task, make) {
  const file = join(dir, "observations.json"), captured = Date.now();
  let records, record;
  try {
    const bytes = readRegular(file, { link: false, max: OBSERVATIONS_MAX_BYTES, encoding: null });
    ({ records } = bytes === undefined ? { records: [] } : validateObservations(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)), { now: captured }));
    const fields = make(captured), at = fields.kind === "files" ? records.findIndex((r) => r.kind === "files" && r.task === task.id) : -1;
    record = validateObservation({ id: at < 0 ? `O${records.length + 1}` : records[at].id, task: task.id, ...fields, recordedAt: new Date(captured).toISOString() }, { now: captured });
    records = at < 0 ? [...records, record] : records.with(at, record);
  } catch (error) {
    if (error instanceof Refusal) throw error;
    refuse(`the observation cannot be recorded: ${error.message}. Nothing changed.`);
  }
  if (record.data.run !== undefined) {
    const run = read(dir, "runs").find(row => row.id === record.data.run) ?? missing(`run ${record.data.run}`, read(dir, "runs").map(row => row.id));
    if (run.task !== task.id) refuse(`${run.id} belongs to ${run.task}, not ${task.id}. Nothing changed.`);
  }
  if (record.kind === "completion" && record.data.state !== task.state) refuse(`${task.id} is ${task.state}, not ${record.data.state}. Nothing changed.`);
  const text = JSON.stringify({ version: 1, records }, null, 2) + "\n";
  if (Buffer.byteLength(text) > OBSERVATIONS_MAX_BYTES) refuse("the observation file would exceed 4 MiB. Nothing changed.");
  swap(file, text);
  return `${record.id} observed ${record.kind} for ${task.id}`;
}

const filesBranch = (dir, task) => task.branch || read(dir, "runs").filter((r) => r.task === task.id && WRITERS.includes(r.role) && r.branch).sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1))).at(-1)?.branch;
function observeFiles(dir, project, task, env) {
  const branch = filesBranch(dir, task);
  if (!branch || !BRANCH.test(branch)) refuse(`${task.id} has no task branch to compare with origin/main: set one with sage task ${task.id} set branch=<its branch>. Nothing changed.`);
  const folder = branchCheckout(dir, project, branch, env), head = branchTip(project, branch, env);
  if (!head) refuse(`sage cannot read the branch ${branch} of ${task.id}. Nothing changed.`);
  let out;
  try { out = readLocalGit(folder, ["diff", "--name-only", "-z", "--no-renames", "--no-ext-diff", "--no-relative", `refs/remotes/origin/main...${head}`, "--"]).toString(); }
  catch { refuse(`sage cannot compare ${branch} with origin/main in ${visible(folder)}. Nothing changed.`); }
  const all = out.split("\0").filter(Boolean), paths = [];
  let size = 200;
  for (const path of all.filter((p) => Buffer.byteLength(p) <= FILE_PATH_MAX_BYTES)) {
    size += Buffer.byteLength(JSON.stringify(path)) + 1;
    if (paths.length === FILES_MAX || size > OBSERVATION_DATA_MAX_BYTES) break;
    paths.push(path);
  }
  keepReplacedHead(dir, folder, task, head);
  return addObservation(dir, task, (captured) => ({ kind: "files", source: "git diff origin/main", basis: "observed", observedAt: new Date(captured).toISOString(), data: { head, paths, truncated: paths.length < all.length } }));
}

const HEADS_FILE = "heads.jsonl";
function keepReplacedHead(dir, folder, task, head) {
  const ledger = read(dir, "ledger").filter((r) => r.task === task.id && r.sha), from = ledger.filter((r) => REVIEWED.includes(r.kind)).at(-1)?.sha;
  if (!from || from === head) return;
  const file = join(dir, HEADS_FILE), kept = (readRegular(file, { link: false }) ?? "").split("\n").some((line) => {
    try { const row = JSON.parse(line); return row.task === task.id && row.from === from; } catch { return false; }
  });
  if (kept) return;
  const asks = (args) => { try { return readLocalGit(folder, args).toString().trim(); } catch { return null; } };
  const known = asks(["cat-file", "-e", `${from}^{commit}`]) !== null;
  const ancestor = known ? asks(["merge-base", "--is-ancestor", from, head]) !== null : null, merges = known ? asks(["rev-list", "--merges", `${from}..${head}`]) : null;
  const fixing = { high: 0, medium: 0, low: 0 };
  for (const f of read(dir, "findings")) if (f.task === task.id && f.status === "open" && f.triage === "fix" && Object.hasOwn(fixing, f.severity)) fixing[f.severity]++;
  const verdicts = [...new Set(ledger.filter((r) => r.sha === from).map((r) => r.kind))], ciFailed = verdicts.includes("checks-fail");
  const cause = ancestor === false ? "rewrite" : fixing.high + fixing.medium ? "fix of medium or high findings" : merges ? "main merge" : ciFailed ? "ci repair" : fixing.low ? "fix of low findings only" : "not recorded";
  appendFileSync(file, `${JSON.stringify({ at: now(), task: task.id, pr: task.pr ?? "", from, to: head, cause, verdicts, round: task.round, state: task.state, fixing, merges: merges === null ? null : merges ? merges.split("\n").length : 0, ancestor })}\n`, { mode: 0o600 });
}

function observePush(command, cwd, env = process.env) {
  const out = [];
  for (const { dir: folder, branch } of pushedBranches(command, cwd)) {
    try {
      if (!BRANCH.test(branch)) continue;
      const project = realpathSync.native(folder), place = locate(project, env);
      if (!existsSync(join(place.dir, "tasks.tsv")) || lstatSync(join(place.dir, "moved.json"), { throwIfNoEntry: false })) continue;
      const view = logbookView(project, env);
      for (const id of view.branchTasks(branch)) if (view.task(id) && !ENDED.includes(view.task(id).state)) out.push(change("observe", [id, "files"], {}, place.dir, env, [], project, false));
    } catch (error) { out.push(`${branch}: ${error.message}`); }
  }
  return out;
}

const usageFile = (dir, run) => join(dir, "kept", `${run}.usage.json`);
function keepUsage(project, { task, run, role, tokens, source, evidence } = {}, env = process.env) {
  const dir = storeDir(project, env);
  if (!existsSync(join(dir, "tasks.tsv")) || lstatSync(join(dir, "moved.json"), { throwIfNoEntry: false })) refuse(`no logbook takes usage for the project ${visible(project)}.`);
  if (!/^R[1-9]\d*$/.test(String(run)) || !(tokens === undefined || tokenCount(tokens)) || !usageText(source) || !usageText(evidence)) refuse("kept usage needs its run id, a source, evidence and tokens of 1 to 12 digits or none. No usage is kept.");
  const row = read(dir, "runs").find((r) => r.id === run);
  if (row?.task !== task || row.role !== role || row.status !== "running") refuse(`${run} is not a running ${role} run of ${task}, so no usage is kept.`);
  if (tokens === undefined && keptUsage(dir, row)?.tokens) return usageFile(dir, run);
  const folder = join(dir, "kept"), temporary = join(folder, `.usage-${randomUUID()}`);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  writeFileSync(temporary, JSON.stringify({ task, run, role, ...(tokens === undefined ? {} : { tokens }), source, evidence, at: now() }), { flag: "wx", mode: 0o600 });
  renameSync(temporary, usageFile(dir, run));
  return usageFile(dir, run);
}
function keepSpend(project, { run, spend } = {}, env = process.env) {
  const dir = storeDir(project, env);
  if (!existsSync(join(dir, "tasks.tsv")) || lstatSync(join(dir, "moved.json"), { throwIfNoEntry: false })) refuse(`no logbook takes spend for the project ${visible(project)}.`);
  const values = SPEND_FIELDS.map((c) => spend?.[c.slice(6)]);
  if (!/^R[1-9]\d*$/.test(String(run)) || !values.every((v) => Number.isSafeInteger(v) && v >= 0 && v < 1e15)) refuse("kept spend needs its run id and a whole number of 0 or more for each of input, cache_write, cache_read, output and weighted. No spend is kept.");
  return withLock(dir, () => {
    ready(dir, env);
    const runs = read(dir, "runs"), row = runs.find((r) => r.id === run);
    if (!row) refuse(`no run ${run}, so no spend is kept.`);
    SPEND_FIELDS.forEach((c, i) => { row[c] = String(values[i]); });
    write(dir, "runs", runs);
    return run;
  });
}
const REFUSAL_FIELDS = { provider: /^[a-z][a-z0-9-]{0,31}$/, event: /^[A-Za-z]{1,32}$/, tool: /^(?:[A-Za-z_][\w-]{0,63})?$/, rule: /^[a-z][a-z0-9-]{0,47}$/, hard: /^[1-4]?$/, program: /^(?:[a-z0-9][a-z0-9._+-]{0,31})?$/, role: /^(?:[a-z][a-z-]{0,31})?$/, task: /^(?:T[1-9]\d*)?$/, run: /^(?:R[1-9]\d*)?$/ };
function keepRefusal(project, fields = {}, env = process.env) {
  const dir = storeDir(project, env);
  if (!existsSync(join(dir, "tasks.tsv")) || lstatSync(join(dir, "moved.json"), { throwIfNoEntry: false })) return undefined;
  const row = Object.fromEntries(Object.keys(REFUSAL_FIELDS).map((key) => [key, String(fields[key] ?? "")]));
  const bad = Object.keys(REFUSAL_FIELDS).find((key) => !REFUSAL_FIELDS[key].test(row[key]));
  if (bad) refuse(`a kept refusal has fixed words only, and its ${bad} is not one. No refusal is kept.`);
  appendFileSync(join(dir, "refusals.jsonl"), `${JSON.stringify({ at: now(), ...row })}\n`, { mode: 0o600 });
  return join(dir, "refusals.jsonl");
}
const INSTALLED = join(sep, "cache", "sage", "sage");
function keepGuides(project, { run, role, root, opened } = {}, env = process.env) {
  const dir = storeDir(project, env);
  if (!existsSync(join(dir, "tasks.tsv")) || lstatSync(join(dir, "moved.json"), { throwIfNoEntry: false }) || !/^R[1-9]\d*$/.test(String(run))) return undefined;
  const plugin = realpathSync.native(root), versions = dirname(plugin);
  const guides = guideFiles(plugin), fileNames = new Set([...guides.keys()].map((file) => basename(file))), found = new Map();
  const guideAt = (path) => {
    if (!isAbsolute(path) || !fileNames.has(basename(path))) return undefined;
    let file;
    try { file = realpathSync.native(path); } catch { return undefined; }
    const version = versions.endsWith(INSTALLED) ? join(versions, relative(versions, file).split(sep)[0]) : plugin;
    return guides.get(relative(version, file));
  };
  const skill = (name) => guides.get(join("skills", name, "SKILL.md")), first = new Map();
  for (const { path, name, time } of opened ?? []) {
    if (typeof time !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(time)) continue;
    if (path !== undefined && !found.has(path)) found.set(path, guideAt(path));
    const guide = path === undefined ? skill(name) : found.get(path);
    if (guide && !first.has(guide)) first.set(guide, `${time.slice(0, 19)}Z`);
  }
  const starts = (Object.hasOwn(ROLE_PRINCIPLES, role) ? ROLE_PRINCIPLES[role] : []).map((name) => skill(`principle-${name}`)).filter(Boolean);
  const file = join(dir, "guides.jsonl");
  appendFileSync(file, `${JSON.stringify({ run, at: now(), read: !!opened, starts, opened: [...first] })}\n`, { mode: 0o600 });
  return file;
}
function keptUsage(dir, run) {
  try {
    const kept = JSON.parse(readRegular(usageFile(dir, run.id), { link: false, max: 16384 }) ?? "null");
    if (kept?.run !== run.id || kept.task !== run.task || kept.role !== run.role || !usageText(kept.source) || !usageText(kept.evidence)
      || !(kept.tokens === undefined || tokenCount(kept.tokens))) return undefined;
    return { tokens: kept.tokens ?? "", usage_status: kept.tokens ? "measured" : "unavailable", usage_source: kept.source, usage_evidence: kept.evidence };
  } catch { return undefined; }
}

function keptResult(dir, run) {
  const kept = keptOf(dir, run);
  if (!kept || kept.damaged) return {};
  const { unreadable, severities } = readReport(kept.text), worst = ["high", "medium", "low"].find((level) => severities.includes(level));
  return { result: unreadable ? "unreadable" : worst ?? "clean", result_sha: kept.sha };
}
function keptOf(dir, run) {
  const text = readRegular(keptFile(dir, run), { link: false, max: KEPT_FILE_MAX });
  if (text === undefined) return undefined;
  try {
    const kept = JSON.parse(text);
    if (kept && typeof kept.text === "string" && kept.run === run && /^(?:[0-9a-f]{40})?$/.test(kept.sha)) return kept;
  } catch {}
  return { damaged: true };
}

const keptLines = (dir, task) => read(dir, "runs").filter((r) => r.task === task && ["blocked", "failed"].includes(r.status) && keptOf(dir, r.id)?.at)
  .map((r) => `\n${r.id} ${r.status} · report kept ${keptOf(dir, r.id).at} · backs no verdict · ${keptFile(dir, r.id)}`).join("");

const PAGE_REASON = "the chief recorded a page";
const pageDecision = (file, sha) => `page ${file} sha256 ${sha}`;

function recordPage(dir, task, file, sha, decisions, recorded = false) {
  if (!recorded) write(dir, "decisions", [...decisions, { at: now(), task, decision: pageDecision(file, sha), why: PAGE_REASON }]);
  return `page ${file} · sha256 ${sha}`;
}

function inlinePage(dir, run, env) {
  const book = basename(dir), folder = join(pagesFolder(book, env), run.task);
  const safe = pageTaskFolder(book, run.task, env);
  if (!safe && lstatSync(folder, { throwIfNoEntry: false })) return { page: "damaged" };
  const file = join(safe ?? folder, `${run.id}-report.md`);
  const decisions = read(dir, "decisions");
  const digests = decisions.flatMap(row => {
    if (row.task !== run.task || row.why !== PAGE_REASON) return [];
    const digest = row.decision.slice(-64);
    return row.decision === pageDecision(file, digest) ? [digest] : [];
  });
  let bytes;
  try { bytes = readRegular(file, { link: false, max: PAGE_MAX, encoding: null }); }
  catch (error) {
    if (error instanceof Refusal) return { page: "damaged" };
    throw error;
  }
  const sha = bytes && hash(bytes);
  const page = digests.length ? (digests.every(digest => digest === sha) ? "recorded" : "damaged") : bytes ? "unrecorded" : "missing";
  return { file, decisions, digests, sha, page };
}

function saveReportPage(dir, run, text, env) {
  const { file, decisions, digests, sha } = inlinePage(dir, run, env);
  if (!file || cell(file) !== file || /\p{Cc}/u.test(file)) refuse(`The report page of ${run.id} needs a regular file in its task folder. Nothing changed.`);
  const expected = hash(text);
  if ((sha && sha !== expected) || digests.some(digest => digest !== expected))
    refuse(`${file} already holds another report of ${run.id}, and a report is saved once. Nothing changed.`);
  if (!sha) {
    const temporary = join(dirname(file), `${TEMPORARY}${randomUUID()}`);
    writeFileSync(temporary, text, { flag: "wx", mode: 0o600 });
    try { linkSync(temporary, file); } finally { unlinkSync(temporary); }
  } else dropTemporaryNames(file);
  if (!pageFile(dirname(file), basename(file))) refuse(`The board opens a page only as a plain file with one name, and ${file} is not one. Nothing recorded.`);
  return recordPage(dir, run.task, file, expected, decisions, digests.length > 0);
}

const TEMPORARY = ".report-";
function dropTemporaryNames(file) {
  const page = lstatSync(file, { bigint: true });
  if (page.nlink === 1n) return;
  for (const name of readdirSync(dirname(file)).filter(name => name.startsWith(TEMPORARY))) {
    const temporary = join(dirname(file), name), same = lstatSync(temporary, { bigint: true, throwIfNoEntry: false });
    if (same?.dev === page.dev && same.ino === page.ino) unlinkSync(temporary);
  }
}

function compareRetainedReport(input, env = process.env) {
  const inspect = updateKeys(input, ["project", "task", "run"]);
  if ((!inspect && !updateKeys(input, ["project", "task", "run", "sha256"]))
    || typeof input.project !== "string" || !isAbsolute(input.project)
    || typeof input.task !== "string" || !/^T[1-9]\d*$/.test(input.task)
    || typeof input.run !== "string" || !/^R[1-9]\d*$/.test(input.run)
    || (!inspect && (typeof input.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(input.sha256)))) refuse("Invalid retained report comparison input.");
  try {
    const project = projectRoot(input.project), dir = storeDir(project, env);
    if (realpathSync(dir) !== resolve(dir)
      || (!isShared(dir, env) && readRegular(join(dir, "checkout.txt"), { link: false, max: 65536 }) !== `${project}\n`))
      refuse("Invalid retained report comparison project.");
    const tasks = read(dir, "tasks").filter(row => row.id === input.task);
    const runs = read(dir, "runs").filter(row => row.id === input.run);
    if (tasks.length !== 1 || runs.length !== 1 || runs[0].task !== input.task || !RUN_ROLES.includes(runs[0].role))
      refuse("Invalid retained report comparison task or run association.");
    const result = (status, digest) => {
      if (!inspect) return { status: digest ? (digest === input.sha256 ? "match" : "mismatch") : status };
      assertNoPendingWrite(dir);
      const [run] = runs, { page, sha } = inlinePage(dir, run, env);
      const runStatus = ["queued", "running", ...RUN_ENDS].includes(run.status) ? run.status : "unknown";
      const comparison = digest && sha ? (digest === sha ? "match" : "mismatch") : "unavailable";
      return { runStatus, retained: status, page, comparison, reportAttached: !!run.report };
    };
    const folder = join(dir, "kept"), folderStat = lstatSync(folder, { throwIfNoEntry: false });
    if (!folderStat) return result("missing");
    if (!folderStat.isDirectory()) return result("damaged");
    let bytes;
    try { bytes = readRegular(keptFile(dir, input.run), { link: false, max: KEPT_FILE_MAX, encoding: null }); }
    catch (error) {
      if (error instanceof Refusal || ["ELOOP", "ENOTDIR"].includes(error.code)) return result("damaged");
      throw error;
    }
    if (bytes === undefined) return result("missing");
    let kept;
    try { kept = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
    catch { return result("damaged"); }
    if (!(updateKeys(kept, ["task", "run", "role", "sha", "text", "at"]) || (updateKeys(kept, ["task", "run", "role", "sha", "text", "at", "decisions"]) && Number.isSafeInteger(kept.decisions) && kept.decisions >= 0))
      || kept.task !== input.task || kept.run !== input.run || kept.role !== runs[0].role
      || typeof kept.sha !== "string" || !/^(?:[0-9a-f]{40})?$/.test(kept.sha)
      || typeof kept.at !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(kept.at)
      || !Number.isFinite(Date.parse(kept.at)) || new Date(kept.at).toISOString() !== kept.at.replace("Z", ".000Z")
      || typeof kept.text !== "string" || Buffer.byteLength(kept.text, "utf8") > KEPT_TEXT_MAX
      || Buffer.from(kept.text, "utf8").toString("utf8") !== kept.text) return result("damaged");
    return result("present", hash(kept.text));
  } catch (error) {
    if (error instanceof Refusal && /^Invalid retained report comparison/.test(error.message)) throw error;
    refuse("Retained report comparison cannot read the project or report; check access and permissions.");
  }
}

const blockingOf = (findings, id) => findings.filter((f) => f.task === id && f.status === "open" && f.severity !== "low");
const fixUnlessLow = (f) => (f.severity === "low" ? "" : "fix");
const joinsBrief = (task, source) => builds(task) && earlier(task.state, "building") && TEAM.has(source) && Object.hasOwn(BACKS, source);
const briefItem = (task, f) => `${f.key} (${f.severity}, ${f.source}${list(task.route).some((b) => VERDICT[b] === BACKS[f.source]?.[0]) ? "" : ", not on the route: add it to the first cycle"})`;
const briefText = (findings, task, head = " · in the brief:") => ((items) => (items.length ? `${head} ${items.map((f) => briefItem(task, f)).join(", ")}` : ""))(findings.filter((f) => f.task === task.id && f.status === "open" && f.triage === "brief"));
const higher = (a, b) => (LEVEL[b] > LEVEL[a] ? b : a);
const ofRun = (f, run) => f.run === run || f.key.startsWith(`${run}-`) || list(f.again).includes(run);
const reportersOf = (f) => [...new Set([f.run || /^(R[1-9]\d*)-/.exec(f.key)?.[1], ...list(f.again)].filter(Boolean))];
function movedOf(decisions, task, run, dismissalOf = () => undefined) {
  const last = new Map();
  for (const d of decisions) {
    const out = d.task === task.id && (findingMoveOf(d) ?? dismissalOf(d));
    if (!out || !list(out.from).includes(run)) continue;
    last.set(out.was, { key: out.was, severity: higher(out.severity, last.get(out.was)?.severity), by: out.proof ?? d.by ?? "", moved: !!out.to });
  }
  return [...last.values()];
}
const DISMISSAL = /^(\S+) dismiss(?: --proof (R[1-9]\d*))?$/, DISMISSED_FROM = / \(from (R[1-9]\d*(?:,R[1-9]\d*)*), (low|medium|high)\)$/;
const heldOf = (findings, decisions, task, run, rated = (f) => f) => [...findings.filter((f) => f.task === task.id && ofRun(f, run)), ...movedOf(decisions, task, run)].map(rated).filter((f) => f.severity !== "low");

function unheld(held, reported) {
  const level = { medium: 2, high: 3 }, down = (a, b) => b - a, have = held.map((f) => level[f.severity]).sort(down);
  let k = 0;
  return reported.filter((f) => f.severity !== "low").sort((a, b) => down(level[a.severity], level[b.severity])).filter((f) => !(have[k] >= level[f.severity] && ++k));
}

function ownerAnswer(gates, id, key, action, by) {
  const g = gates.find((x) => x.id === by);
  if (!g) return `${by ? visible(String(by)) : "no gate"} is not a gate of this logbook`;
  if (g.task !== id) return `${g.id} is a gate of ${g.task || "no task"}, not of ${id}`;
  if (!g.question.split(/[^\w-]+/).includes(key)) return `${g.id}'s question does not name ${key}`;
  if (String(g.answer ?? "").trim().toLowerCase() !== action) return g.answer ? `the owner chose ${JSON.stringify(g.answer)} in ${g.id}, not ${action}` : `${g.id} has no answer yet`;
  return "";
}
const PROOF_RUN = /^R[1-9]\d*$/;
function ownerGate(dir, id, key, action, by) {
  if (!action) refuse(`--gate names the owner's answer behind a dismissal or a move, so finding triage takes it only with dismiss and without --proof. Nothing changed.`);
  const wrong = ownerAnswer(read(dir, "gates"), id, key, action, by);
  if (wrong) refuse(`${wrong}: --gate names an answered gate of ${id} whose question names ${key} and whose chosen option is ${action}, for example sage gate add ${id} --question "${action === "move" ? "Move" : "Dismiss"} ${key}? <why>" --options "${action}|${action === "move" ? "keep" : "fix"}" --recommend <option> --message <the question message file>. Nothing changed.`);
}

const LOWERED = /^(.+) (medium|high) → (?:medium|low)$/;
function ratedSince(task, decisions, since) {
  const top = new Map();
  for (const d of decisions) {
    const [, key, was] = (d.task === task.id && d.at >= since && LOWERED.exec(d.decision)) || [];
    if (key) top.set(key, higher(was, top.get(key)));
  }
  return (f) => (PROOF_RUN.test(f.by ?? "") ? f : { ...f, severity: higher(f.severity, top.get(f.key)), low: f.severity === "low" });
}

function clearedBy(verdict, task, findings, decisions, gates = [], runs = []) {
  const found = FOUND.includes(verdict.kind);
  if (!verdict.run || !(found || CLEAN.includes(verdict.kind))) return {};
  const since = runs.find((r) => r.id === verdict.run)?.started ?? "", rated = ratedSince(task, decisions, since);
  const past = movedOf(decisions, task, verdict.run, (d) => {
    const [, was, proof] = DISMISSAL.exec(d.decision) ?? [], f = was && findings.find((x) => x.task === task.id && x.key === was);
    const [, from, severity = f?.severity] = DISMISSED_FROM.exec(d.why ?? "") ?? [];
    return was && { was, proof, severity, from: f && ofRun(f, verdict.run) && d.at >= since ? verdict.run : from };
  }).map(rated);
  const keys = past.map((p) => p.key);
  const stayed = findings.filter((f) => f.task === task.id && (ofRun(f, verdict.run) || keys.includes(f.key))).map(rated).filter((f) => !(f.status === "open" && f.severity === "low"));
  const moved = past.filter((p) => p.moved);
  if (found && (!stayed.every((f) => f.status === "dismissed" && f.triage === "dismiss" && f.severity !== "high") || moved.some((p) => p.severity === "high") || !(stayed.length || moved.length))) return {};
  const dismissed = stayed.filter((f) => f.severity !== "low" && (f.status === "dismissed" || f.low));
  const decided = [...dismissed, ...past.filter((p) => !dismissed.some((f) => f.key === p.key))].filter((f) => f.severity !== "low" && !PROOF_RUN.test(f.by ?? ""));
  if (!found && !decided.length) return {};
  const owner = decided.every((f) => f.severity !== "high" && !ownerAnswer(gates, task.id, f.key, f.moved ? "move" : "dismiss", f.by));
  return { by: owner ? "owner" : "chief", lowered: decided.filter((f) => f.low) };
}

function reportHead(kept, run) {
  const { named, heads: [afterHead] } = branchCommits(kept.text);
  const head = named.length < 2 ? named[0] : afterHead ?? named.find((s) => s === kept.sha);
  if (named.length > 1 && !head) return { problem: `${run}'s report names ${named.length} commits in BRANCH and none as its head (the word head before it)` };
  if (kept.sha && head && kept.sha !== head) return { problem: `${run}'s report names ${head.slice(0, 7)} as its head, and the hook saw it review ${kept.sha.slice(0, 7)}: the report and the hook disagree` };
  return { sha: kept.sha || head };
}

const LEDGER_PROOF = { checks: "checks-fail" };

function proofOf(dir, f, decision, id, head) {
  if (id === undefined) {
    const kind = LEDGER_PROOF[f.source], sha = kind && decision === "fix" ? head() : "";
    return sha && read(dir, "ledger").some((r) => r.task === f.task && r.kind === kind && r.sha === sha) ? { outcome: kind, sha } : undefined;
  }
  const run = read(dir, "runs").find((r) => r.id === id), how = "A proof check is the done qa run that reran the finding's proof on its head (the proof-check reference).";
  const no = (why) => refuse(`${why}. ${how} Nothing changed.`);
  if (decision === "ask") no("--proof goes with fix or dismiss, not with ask");
  if (!run) no(`${visible(id)} is not a run in this logbook`);
  if (run.task !== f.task) no(`${run.id} is a run of ${run.task}, not of ${f.task}`);
  if (run.role !== "qa") no(`${run.id} is ${article(run.role)} run, not a qa run`);
  if (run.status !== "done") no(`${run.id} ${run.status === "running" ? "still runs" : `ended as ${run.status}`}, and only a done proof check backs a triage`);
  const kept = keptOf(dir, run.id), results = kept && !kept.damaged ? proofCheck(dir, run, kept.text) : undefined;
  if (results?.size && !validProof(kept.text, results)) no("The proof check needs one outcome per key, RESULT INCOMPLETE for any proof that could not run and PASS otherwise");
  const outcome = results?.get(f.key);
  if (!outcome) no(`${run.id}'s kept report does not list ${f.key}: its EVIDENCE gives a line "- ${f.key} reproduced", "- ${f.key} not reproduced" or "- ${f.key} could not run"`);
  const from = f.run || /^(R[1-9]\d*)-/.exec(f.key)?.[1], source = from && keptOf(dir, from);
  const found = source && !source.damaged ? reportHead(source, from) : {}, checked = reportHead(kept, run.id);
  if (!found.sha) no(found.problem ?? `${f.key} names no run with a kept report whose head reads, so no proof check backs its triage: ask your chief`);
  if (checked.sha !== found.sha) no(checked.problem ?? `${run.id} checked ${checked.sha ? checked.sha.slice(0, 7) : "no head that its report names"}, and ${f.key}'s report (${from}) is on ${found.sha.slice(0, 7)}: a proof check reruns the proof on that head`);
  if ((decision === "dismiss") !== (outcome === "not reproduced")) no(`${run.id} says ${f.key} ${outcome}, so ${decision === "dismiss" ? "it is not dismissed: triage it fix" : "triage it dismiss"}`);
  return { outcome, sha: found.sha };
}

const confirmedBy = (dir, task, f, run, sha, ledger, runs) => ledger.some((r) => {
  const by = r.task === task.id && r.run && (!sha || r.sha !== sha) && Number(r.run.slice(1)) > Number(run.id.slice(1)) && runs.find((x) => x.id === r.run);
  return by && [f.source, run.role].includes(by.role) && (r.kind === BACKS[by.role]?.[0] || fixResults(keptOf(dir, by.id)?.text ?? "").get(f.key) === "fixed");
});
const unrepairedOf = (dir, task, rows, run, sha, ledger = read(dir, "ledger"), runs = read(dir, "runs")) => rows.filter((f) => f.status === "closed" && f.severity !== "low" && !confirmedBy(dir, task, f, run, sha, ledger, runs));
function reportedOn(dir, run, ledger) {
  const verdict = ledger.find((r) => r.run === run.id && REVIEWED.includes(r.kind)), kept = !verdict && Object.hasOwn(BACKS, run.role ?? "") && keptOf(dir, run.id);
  return verdict ? verdict.sha : (kept && !kept.damaged && reportHead(kept, run.id).sha) || undefined;
}
function decideVerdict(dir, task, run, kept, report, sha) {
  const all = read(dir, "findings"), decisions = read(dir, "decisions"), held = heldOf(all, decisions, task, run.id), repeat = namedAgain(dir, task, all, kept, report, decisions, all);
  const rows = all.filter((f) => held.includes(f) || report.findings.some((said) => holds(dir, f, said, decisions, task, kept)));
  const open = all.filter((f) => f === repeat || (f.status === "open" && rows.includes(f))), unrepaired = unrepairedOf(dir, task, rows, run, sha);
  const kind = BACKS[run.role][open.length || unrepaired.length ? 1 : 0], skipped = run.role === "qa" && CLEAN.includes(kind) && notRun(kept.text);
  const unfinished = unfinishedReport(kept.text, report) || (skipped && `says that ${skipped} could not run`);
  return { kind, unfinished, missing: unheld(held, onRecord(dir, report.findings, all, decisions, task, kept)), held, open, unrepaired };
}

function backingProblem(dir, task, kind, opt) {
  const roles = Object.keys(BACKS).filter((role) => BACKS[role].includes(kind));
  if (!roles.length || !builds(task)) return undefined;
  const who = roles.length === 1 ? roles[0] : `${roles.slice(0, -1).join(", ")} or ${roles.at(-1)}`;
  const again = `Run the review again under a new run (sage run add ${task.id} --role ${roles.length === 1 ? roles[0] : "<role>"}), whose helper's brief starts with "Run <R> · task ${task.id}" (or whose task name carries the run), and record its verdict with --run after it ends.`;
  if (opt.run === undefined) return `${kind} is a review or QA verdict, so it names the run whose kept report backs it: add --run with the ${who} run of ${task.id} whose helper ended with its report.`;
  const run = read(dir, "runs").find((r) => r.id === opt.run);
  if (!run) return `${opt.run} is not a run in this logbook: name the ${who} run of ${task.id} whose report backs this verdict.`;
  if (run.task !== task.id) return `${run.id} is a run of ${run.task}, not of ${task.id}: name the ${who} run of ${task.id} whose report backs this verdict.`;
  if (!roles.includes(run.role)) return `${run.id} is ${article(run.role)} run, so it backs no ${kind} verdict: only ${article(who)} run does.`;
  if (run.status === "running") return `${run.id} still runs: end it after its helper's report (sage run done ${run.id} --status done), then record its verdict.`;
  if (run.status !== "done") return `${run.id} ended as ${run.status}, so it backs no verdict. ${again}`;
  const kept = keptOf(dir, run.id);
  if (!kept) return `${run.id} has no kept report: sage keeps a helper's report at its stop only when it knows the helper's run, by the first line of its brief, "Run ${run.id} · task ${task.id}", or by its task name with the run (sage_<role>_t<n>_r<n>). ${again}`;
  if (kept.damaged || kept.task !== task.id || kept.role !== run.role) return `${run.id}'s kept report is damaged, so it backs no verdict. ${again}`;
  if (proofCheck(dir, run, kept.text).size) return `${run.id}'s report is a proof check (its EVIDENCE lists findings as reproduced or not), so it backs no verdict: name it in the triage of each finding with --proof ${run.id}, and record the verdict from the report of the run that found it.`;
  const report = readReport(kept.text, { requireComplete: true });
  if (report.unreadable) return `${run.id}'s kept report cannot be read (${report.problem}), so it backs no verdict: read it yourself. ${again}`;
  const { sha: seen, problem } = reportHead(kept, run.id), sha = String(opt.sha ?? "").toLowerCase();
  if (problem) return `${problem}, so it backs no verdict. ${again}`;
  if (!seen) return `${run.id}'s report names no full 40-character head SHA in BRANCH, and the hook saw none, so it backs no verdict: it may be of an older head. ${again} Its brief asks for the full head SHA in BRANCH.`;
  if (seen !== sha) return `${run.id}'s report is on ${seen.slice(0, 7)}, not on ${sha.slice(0, 7)}: a verdict names the commit that its helper reviewed. Record it on ${seen}, or review ${sha.slice(0, 7)} under a new run.`;
  const { kind: backs, unfinished, missing, held, open, unrepaired } = decideVerdict(dir, task, run, kept, report, sha);
  if (unfinished) return `${run.id}'s report ${unfinished}, so it backs no verdict. ${again}`;
  const said = `RESULT ${report.result}${report.severities.length ? ` with ${report.severities.join(", ")} findings` : ""}`;
  const [cleanKind, problemKind] = BACKS[run.role], found = FOUND.includes(kind), needed = report.severities.filter((s) => s !== "low");
  const named = (rows) => `${rows.map((f) => `${f.key} (${f.severity})`).join(", ")} ${rows.length === 1 ? "is" : "are"}`, keys = unrepaired.map((f) => f.key).join(", ");
  if (open.length && !found) return `${run.id}'s report has findings (${said}), and ${named(open)} still open: so it backs ${problemKind}, or ${cleanKind} after each one is dismissed with a reason, moved or closed by a review of a newer commit that confirmed its repair.`;
  if (unrepaired.length && !found) return `${run.id}'s report has findings (${said}), and ${named(unrepaired)} closed, but no later review of a newer commit confirmed a repair: so it backs ${problemKind}. Record ${problemKind}: it opens ${keys} again, for ${repairIn(["verified", "pr-ready"].includes(task.state) ? { ...task, state: "reviewing" } : task, unrepaired)} or a dismissal with a reason.`;
  if (!missing.length) return kind === backs ? undefined : `${run.id}'s report ${needed.length ? "has no finding that still counts" : "is clean"} (${said}), so it backs only ${cleanKind}.`;
  const tally = ["high", "medium"].map((s) => [held.filter((f) => f.severity === s).length, s]).filter(([n]) => n).map(([n, s]) => `${n} ${s}`).join(" and ") || "none";
  const record = `record each one first (sage finding add ${task.id} --source ${run.role} --run ${run.id} --key ${run.id}-<its key> --class <class> --severity <its severity> --summary "<the problem>")`;
  return `${run.id}'s report has ${needed.length} medium or high finding${needed.length === 1 ? "" : "s"} (${said}), and ${task.id} holds ${tally} of ${run.id}, but each one needs a row at its severity or above: ${found ? `${record}, then record ${kind}.` : `so it backs ${problemKind}. For ${cleanKind}, ${record}, then dismiss it with a reason or move it.`}`;
}

const LEVEL = { low: 1, medium: 2, high: 3 };
const statusOf = (text) => ((f) => (f ? [f.rest, ...f.lines] : []).map((line) => line.trim()).find(Boolean) ?? "")(fieldsOf(text, REPORT_FIELDS).find((f) => f.name === "STATUS")), saysDone = (text) => /^\W*done\b/i.test(statusOf(text));
function unfinishedReport(text, report) {
  if (!saysDone(text)) return `says STATUS ${visible(statusOf(text).split(/\s+/)[0] || "none")}, not done`;
  return RESULT_WORDS.includes(report.result) ? "" : `says RESULT ${visible(report.result || "none")}: a check that could not run`;
}
const afterReport = (d, i, kept) => (Number.isSafeInteger(kept.decisions) ? i >= kept.decisions : d.at > kept.at);
const owesRecheck = (g, task, kept) => g.source === kept.role && (roundKeys(task).includes(g.key) || g.triage === "brief") && fixResults(kept.text).get(g.key) !== "fixed";
function refersTo(dir, g, f, task, kept, decisions) {
  if (g.task !== task.id || g.key !== f.key || g.severity === "low" || ofRun(g, kept.run)) return false;
  if (f.severity !== "low" && (!g.key.startsWith(`F-${task.id}-`) || owesRecheck(g, task, kept))) return true;
  return sameProblem(dir, g, f, decisions);
}
function sourceRun(decisions, key) {
  const i = decisions.findLastIndex((d) => findingMoveOf(d)?.key === key), move = i < 0 ? undefined : findingMoveOf(decisions[i]);
  return move && (sourceRun(decisions.slice(0, i), move.was) || list(move.from)[0]);
}
function sameProblem(dir, g, f, decisions) {
  const from = f.proof && (g.run || sourceRun(decisions, g.key)), source = from && keptOf(dir, from);
  if (!source || source.damaged) return false;
  const all = readReport(source.text).findings.filter((old) => old.severity !== "low"), own = all.filter((old) => (cell(old.summary) || old.key) === g.summary);
  return (own.length ? own : all).some((old) => old.proof === f.proof && old.saw === f.saw && old.steps === f.steps);
}
function disproved(all, task, run, f) {
  const rows = all.filter((g) => g.task === task.id && g.run === run), own = rows.filter((g) => g.key === `${run}-${f.key}` || g.summary === (cell(f.summary) || f.key));
  const named = own.length ? own : rows.filter((g) => g.severity !== "low");
  return named.length > 0 && named.every((g) => g.status === "dismissed" && PROOF_RUN.test(g.by ?? ""));
}
const namedAgain = (dir, task, findings, kept, report, decisions, all) => findings.find((g) => g.task === task.id && g.status === "open" && g.severity !== "low"
  && report.findings.some((f) => (f.key === g.key ? owesRecheck(g, task, kept) || ofRun(g, kept.run) || refersTo(dir, g, f, task, kept, decisions) : ["fix", "brief"].includes(g.triage) && fixResults(kept.text).get(g.key) !== "fixed" && sameProblem(dir, g, f, decisions) && !disproved(all, task, kept.run, f))));
const holds = (dir, g, f, decisions, task, kept) => LEVEL[g.severity] >= LEVEL[f.severity] && refersTo(dir, g, f, task, kept, decisions)
  && (g.status === "open" || decisions.some((d, i) => d.task === task.id && afterReport(d, i, kept) && [`${g.key} closed`, `${g.key} dismiss`].includes(d.decision.split(" --proof ")[0])));
const onRecord = (dir, reported, findings, decisions, task, kept) => reported.filter((f) => !findings.some((g) => holds(dir, g, f, decisions, task, kept)));
function linkReported(dir, task, run, all) {
  const kept = keptOf(dir, run), report = kept && !kept.damaged ? readReport(kept.text) : undefined, decisions = report ? read(dir, "decisions") : [];
  const rows = all.filter((g) => report?.findings.some((f) => holds(dir, g, f, decisions, task, kept)));
  for (const g of rows) g.again = g.again ? `${g.again},${run}` : run;
  return rows;
}
function proofCheck(dir, run, text) {
  const results = run.role === "qa" ? proofResults(text) : new Map(), report = results.size ? readReport(text, { requireComplete: true }) : undefined;
  return report && !report.unreadable && !report.findings.length && read(dir, "findings").some((f) => f.task === run.task && f.severity !== "low" && results.has(f.key)) ? results : new Map();
}

function confirmFixes(dir, task, all, { kind, sha, run, role }, decided, late) {
  const keys = roundKeys(task), found = FOUND.includes(kind);
  const readableKept = (id) => { const k = id && keptOf(dir, id); return k && !k.damaged ? k : undefined; };
  const headOf = (id) => { const k = readableKept(id); return k && reportHead(k, id).sha; };
  const runs = run ? read(dir, "runs") : [], ownRound = runs.some((r) => r.id === run && String(r.round) === String(task.round));
  const due = !ownRound ? [] : all.filter((f) => f.task === task.id && f.status === "open" && f.triage === "fix" && f.source === role && keys.includes(f.key)
    && (late ? late === f.key : Number(f.round) < Number(task.round)) && BACKS[role]?.includes(kind) && !(sha && headOf(f.run) === sha));
  const namedAgainOnHead = new Map(), disprovedOnHead = new Set(), decisions = due.length ? read(dir, "decisions") : [];
  for (const r of due.length ? runs : []) {
    if (r.task !== task.id || (r.id !== run && (!sha || headOf(r.id) !== sha))) continue;
    const kept = readableKept(r.id), report = kept && readReport(kept.text);
    for (const g of kept ? due : []) {
      if (!namedAgainOnHead.has(g.key) && (fixResults(kept.text).get(g.key) === "not fixed" || namedAgain(dir, task, [g], kept, report, decisions, all))) namedAgainOnHead.set(g.key, r.id);
      if (report.findings.some((f) => sameProblem(dir, g, f, decisions) && disproved(all, task, r.id, f))) disprovedOnHead.add(g.key);
    }
  }
  const said = fixResults(readableKept(run)?.text ?? "");
  for (const f of due) {
    const by = namedAgainOnHead.get(f.key), fixed = !by && (!found || said.get(f.key) === "fixed" || disprovedOnHead.has(f.key));
    const unread = fixed || said.has(f.key) ? undefined : unreadFix(readableKept(run)?.text ?? "", f.key);
    if (fixed) f.status = "closed";
    else if (late) continue;
    else f.round = task.round;
    decided.push({ at: now(), task: task.id, decision: `${f.key} ${fixed ? "closed" : "not confirmed"}`, why: `${run}'s ${kind} verdict on ${sha.slice(0, 7) || "its task"}, the first ${role} verdict after round ${task.round}, ${fixed ? "confirmed the fix" : `did not confirm the fix${by && by !== run ? ` (${by}'s report on this head names it again)` : ""}${unread ? ` (the report's line ${visibleJSON(unread)} is not in the form - ${f.key} fixed)` : ""}: it joins the next round`}` });
  }
  return due;
}

function confirmLate(dir, id) {
  const { task } = taskOf(dir, id), all = read(dir, "findings"), decisions = read(dir, "decisions"), ledger = read(dir, "ledger"), decided = [];
  for (const { key } of all.filter((f) => f.task === id && f.status === "open")) {
    const last = decisions.findLast((d) => d.task === id && d.decision === `${key} not confirmed`), run = /^(R\d+)'s \S+ verdict on /.exec(last?.why ?? "")?.[1];
    const verdict = run && ledger.find((r) => r.task === id && r.run === run), role = verdict && read(dir, "runs").find((r) => r.id === run)?.role;
    if (role) confirmFixes(dir, task, all, { ...verdict, role }, decided, key);
  }
  if (!decided.length) return "";
  write(dir, "findings", all);
  write(dir, "decisions", [...decisions, ...decided]);
  return ` · fixed: ${decided.map((d) => d.decision).join(", ")}`;
}

function addVerdict(dir, tasks, task, { kind, sha, cycle, run }, decided) {
  const before = task.state, back = ["verified", "pr-ready"].includes(before) && NOT_CLEAN.includes(kind);
  if (back) {
    move(task, "reviewing");
    decided.push({ at: now(), task: task.id, decision: `${before} → reviewing`, why: `${kind} verdict on ${sha}` });
  }
  const by = run ? read(dir, "runs").find((r) => r.id === run) : undefined, role = by?.role, all = read(dir, "findings"), found = FOUND.includes(kind);
  const checked = all.filter((f) => f.task === task.id && f.status === "open" && f.triage === "brief" && f.source === role && BACKS[role]?.includes(kind));
  for (const f of checked) {
    if (found) f.triage = fixUnlessLow(f);
    else f.status = "closed";
    decided.push({ at: now(), task: task.id, decision: `${f.key} ${found ? `brief → ${f.triage || "no triage"}` : "closed"}`, why: `${run}'s ${kind} verdict on ${sha.slice(0, 7)}, the first ${role} verdict after the build, ${found ? "did not confirm" : "confirmed"} the moved-in fix` });
  }
  const fixes = confirmFixes(dir, task, all, { kind, sha, run, role }, decided), linked = run && BACKS[role]?.includes(kind) ? linkReported(dir, task, run, all) : [];
  for (const f of found && by ? unrepairedOf(dir, task, all.filter((f) => f.task === task.id && ofRun(f, run) && !fixes.includes(f)), by, sha) : []) {
    f.status = "open";
    fixes.push(f);
    decided.push({ at: now(), task: task.id, decision: `${f.key} not confirmed`, why: `${run}'s ${kind} verdict on ${sha.slice(0, 7) || "its task"}: it was closed, but no later review of a newer commit confirmed a repair` });
  }
  if (checked.length || fixes.length || linked.length) write(dir, "findings", all);
  if (decided.length) write(dir, "decisions", [...read(dir, "decisions"), ...decided]);
  write(dir, "tasks", tasks);
  write(dir, "ledger", [...read(dir, "ledger"), { task: task.id, pr: task.pr, sha, kind, cycle, run, at: now() }]);
  const closed = fixes.filter((f) => f.status === "closed"), kept = fixes.filter((f) => f.status !== "closed"), keys = (rows) => rows.map((f) => f.key).join(", ");
  const first = blockingOf(all, task.id).filter((f) => !f.triage);
  const brief = (rows, end) => (rows.length ? ` · ${keys(rows)} moved in before the build${end(rows.length === 1)}` : "");
  return `${back ? " · reviewing" : ""}${!found ? brief(checked, () => ": closed, confirmed fixed")
    : brief(checked.filter((f) => f.triage === "fix"), (one) => ` and ${one ? "is" : "are"} not confirmed: a fix now, for ${repairIn(task, checked)}`)
      + brief(checked.filter((f) => f.triage !== "fix"), (one) => ` and ${one ? "is" : "are"} not confirmed: low, so ${one ? "it stays" : "they stay"} open`)}`
    + `${closed.length ? ` · fixed: ${keys(closed)} closed` : ""}${kept.length ? ` · not confirmed: ${keys(kept)}, for ${repairIn(task, kept, { next: "the next" })}${first.length ? `, after the triage of ${keys(first)}` : ""}` : ""}`;
}

function reportVerdict(dir, tasks, task, run) {
  const ledger = read(dir, "ledger");
  if (!Object.hasOwn(BACKS, run.role) || run.status !== "done" || run.report !== recordedRef(run.id) || ledger.some((r) => r.task === task.id && r.run === run.id && !r.kind.startsWith("checks-"))) return "";
  const kept = keptOf(dir, run.id);
  if (!kept || kept.damaged || kept.task !== task.id || kept.role !== run.role || proofCheck(dir, run, kept.text).size) return "";
  const report = readReport(kept.text, { requireComplete: true });
  if (report.unreadable || (adoptionOf(task) && (run.round !== task.round || (run.branch && run.branch !== task.branch)))) return "";
  const head = builds(task) ? reportHead(kept, run.id) : { sha: "" };
  if (!head.sha && builds(task)) return `no verdict: ${head.problem ?? `${run.id}'s report names no full head SHA in BRANCH, and the hook saw none`}. Run the review again under a new run.`;
  const { kind, unfinished, missing, open } = decideVerdict(dir, task, run, kept, report, head.sha), runs = read(dir, "runs");
  if (unfinished) return `no verdict: ${run.id}'s report ${unfinished}. Run the check again under a new run.`;
  if (missing.length) return "";
  const waiting = open.filter((f) => !f.triage);
  if (waiting.length) return `verdict waits for the triage of ${waiting.map((f) => `${f.key} (${f.severity})`).join(", ")}, after the proof check`;
  const cycle = String(1 + ledger.filter((r) => r.task === task.id && r.sha === head.sha && r.run && runs.find((x) => x.id === r.run)?.role === run.role).length);
  return `verdict ${kind}${head.sha ? ` on ${head.sha.slice(0, 7)}` : ""}, cycle ${cycle}${addVerdict(dir, tasks, task, { kind, sha: head.sha, cycle, run: run.id }, [])}`;
}

function settled(dir, id, runIds) {
  return runIds.map((runId) => {
    const run = read(dir, "runs").find((r) => r.id === runId);
    const { tasks, task } = taskOf(dir, id), out = run ? reportVerdict(dir, tasks, task, run) : "";
    return out && ` · ${run.id}'s ${out}`;
  }).join("");
}

const takesRecord = (task) => (builds(task) ? IN_CYCLE.includes(task.state) : !["held", "replan", ...ENDED].includes(task.state));
function finishRecord(dir, run) {
  const { task } = taskOf(dir, run.task), kind = BACKS[run.role]?.[0], kept = keptOf(dir, run.id), late = takesRecord(task) ? settled(dir, task.id, [run.id]) : "";
  if (late || !kind || read(dir, "ledger").some((r) => r.run === run.id && !r.kind.startsWith("checks-"))) return late;
  const why = takesRecord(task) && backingProblem(dir, task, kind, { run: run.id, sha: kept?.text && reportHead(kept, run.id).sha });
  return ` · no verdict: ${why || `${run.id}'s report backs none while ${task.id} is ${task.state} in round ${task.round}. If ${task.id} still needs it, run the check again under a new run.`}`;
}

function recordStop(dir, env, id) {
  const runs = read(dir, "runs"), run = runs.find((r) => r.id === id), tasks = read(dir, "tasks"), task = tasks.find((t) => t.id === run?.task);
  if (!run || run.status !== "running" || !Object.hasOwn(BACKS, run.role) || !task || !takesRecord(task)) return "";
  const kept = keptOf(dir, run.id), text = kept && !kept.damaged && kept.task === task.id && kept.role === run.role ? kept.text : undefined;
  if (text === undefined) return "";
  const report = readReport(text, { requireComplete: true }), proof = proofCheck(dir, run, text);
  if (report.unreadable || !saysDone(text)) return "";
  Object.assign(run, keptUsage(dir, run) ?? {}, { status: "done", report: run.report || recordedRef(run.id), ended: now() }, keptResult(dir, run.id));
  const admitted = admit(dir, env, runs);
  write(dir, "runs", runs);
  if (proof.size) return [`${run.id} done · a proof check: ${[...proof].map(([k, v]) => `${k} ${v}`).join(", ")}`, ...admitted].join("\n");
  const findings = read(dir, "findings"), decisions = read(dir, "decisions"), prefix = `F-${task.id}-`, added = [], again = [], reopened = [];
  const notFixed = (g) => g.status === "closed" && g.triage === "fix" && roundKeys(task).includes(g.key) && String(run.round) === String(task.round);
  let n = BigInt(nextId(dir, prefix).slice(prefix.length));
  for (const f of report.findings) {
    const known = findings.find((g) => refersTo(dir, g, f, task, kept, decisions) && (g.status === "open" || notFixed(g)));
    if (known?.status === "closed") {
      Object.assign(known, { status: "open", round: task.round });
      reopened.push({ at: now(), task: task.id, decision: `${known.key} not confirmed`, why: `${run.id}'s report in round ${task.round} names it again after a verdict closed it: it joins the next round` });
    }
    if (known) {
      if (LEVEL[f.severity] > LEVEL[known.severity]) known.severity = f.severity;
      if (!ofRun(known, run.id)) known.again = known.again ? `${known.again},${run.id}` : run.id;
      again.push(known);
    } else added.push({ task: task.id, key: `${prefix}${n++}`, round: task.round, source: run.role, severity: f.severity, summary: cell(f.summary) || f.key, status: "open", run: run.id, class: "other" });
  }
  if (added.length || again.length) write(dir, "findings", [...findings, ...added]);
  if (reopened.length) write(dir, "decisions", [...read(dir, "decisions"), ...reopened]);
  const list = (rows) => rows.map((f) => `${f.key} (${f.severity})`).join(", ");
  return [`${run.id} done · recorded from its report: ${added.length ? `findings ${list(added)}` : "no new finding"}${again.length ? ` · reported again: ${list(again)}` : ""}${((v) => (v ? ` · ${v}` : ""))(reportVerdict(dir, tasks, task, run))}`, ...admitted].join("\n");
}

const ROW_KEYS = { tasks: ["id"], runs: ["id"], findings: ["task", "key"] };
const sameCells = (was, row, cols = Object.keys(row)) => cols.every((c) => (was?.[c] ?? "") === row[c]);
const putRow = (all, row, cols, at = all.findIndex((was) => sameCells(was, row, cols))) => (at < 0 ? [...all, row] : all.with(at, row));
function recordRows(dir, env, run) {
  const texts = (batch = new Map());
  let out;
  try { out = recordStop(dir, env, run); } finally { batch = undefined; }
  const changed = (table, text, before = read(dir, table)) => [table, rowsIn(table, sheetText(text)).filter((row, i) => !sameCells(before[i], row))];
  return { out, rows: [...texts].map(([file, text]) => changed(basename(file, ".tsv"), text)).sort(([a], [b]) => (a === "runs") - (b === "runs")) };
}
function recordDue(dir, env, run) {
  const file = dueFile(dir, run);
  let due = dueOf(dir, run);
  if (!due.rows) {
    try {
      if (typeof due.text === "string") linkOnce(file, keptFile(dir, run));
      if (typeof due.text !== "string" || keptOf(dir, run)?.text !== due.text) refuse(`${file} does not hold the kept report of ${run}. Ask the user to move this file away, then end ${run} by hand`);
      due = recordRows(dir, env, run);
    } catch (error) { due.problem = error.message; }
    swap(file, JSON.stringify(due));
  }
  if (!due.rows) return undefined;
  for (const [table, rows] of due.rows) write(dir, table, rows.reduce((all, row) => putRow(all, row, ROW_KEYS[table]), read(dir, table)));
  unlinkSync(file);
  return due.out;
}
function recordReport(project, { run } = {}, env = process.env) {
  const dir = storeDir(project, env);
  return dueRuns(dir).length ? withLock(dir, () => {
    const out = ready(dir, env)?.[run];
    status(dir, true);
    return dueRuns(dir).includes(run) ? refuse(dueOf(dir, run).problem) : out ?? "";
  }) : "";
}
function stopReport(project, report, env = process.env, release = () => {}) {
  let line = "";
  const tried = (how, step) => { try { step(project, report, env); } catch (error) { line = `sage: ${report.run}'s report is ${how}: ${error?.message ?? error}`; } };
  tried("not kept", keepReport);
  release(line);
  if (!line && report.record) tried("kept, but not recorded yet (the next write of any session records it)", recordReport);
  return line;
}

function recordedFrom(dir, run, findings) {
  if (run.report !== recordedRef(run.id)) return "";
  const own = findings.filter((f) => f.task === run.task && ofRun(f, run.id));
  return own.length ? own.map((f) => `${f.key} (${f.severity})`).join(", ") : "no finding";
}

function validatePickupWrite(receipt, tables) {
  const deny = () => refuse("The saved pick-up is damaged. No table changed.");
  const { reference, result } = receipt, ids = (value) => Array.isArray(value) && value.every((id) => typeof id === "string");
  if (!CHIEF.test(reference?.to ?? "") || typeof reference.at !== "string" || result?.at !== reference.at || reference.groups?.length !== 1 || !Array.isArray(reference.offers)
    || !reference.groups.every((g) => ["from", "fromProvider", "toProvider", "reason", "since"].every((k) => typeof g?.[k] === "string") && ["tasks", "lost", "queued", "gates"].every((k) => ids(g[k])))) deny();
  if (!tables) return;
  const columns = savedWriteColumns(tables, deny);
  const rows = Object.fromEntries(Object.entries(tables).map(([table, { before }]) => [table, rowsOf(sheetText(before))]));
  if (!takeDelta(receipt, rows) || Object.keys(tables).some((table) => tables[table].after !== tableText(table, rows[table], columns[table]))) deny();
}
const pickupWrites = recordedWrites({ schema: 10, tables: PICKUP_TABLES, folder: "pickup-requests",
  name: /^[0-9a-f]{64}\.json$/, receiptName: reference => createHash("sha256").update(JSON.stringify(reference)).digest("hex") + ".json", validate: validatePickupWrite });

const SAVED = { 7: usageWrites, 10: pickupWrites };
function settle(dir) {
  let settled;
  try { settled = settlePendingWrite(dir, SAVED); }
  catch (error) { throw settleFailure(dir, error); }
  if (settled) status(dir, true);
}
const savedRequest = (dir) => {
  const request = pendingRequest(dir);
  return new RegExp(`^(?:R[1-9]\\d{0,9}|${UUID})$`).test(request) ? ` (request ${visible(request)})` : "";
};
function settleFailure(dir, error) {
  if (!error.code) return Object.assign(new RecordedWriteError(STUCK_WRITE), { code: "stuck-write" });
  return Object.assign(new RecordedWriteError(`A saved change${savedRequest(dir)} did not finish because of a file error (${error.code}). The saved change stays. Run the command again. If it repeats, check the logbook folder permissions.`), { code: error.code });
}
function stuckChange(dir, skip, env) {
  if (!hasPendingWrite(dir)) refuse("This logbook has no saved change, so there is nothing to repair. Nothing changed.");
  const real = realpathSync(dir);
  if (real !== resolve(dir)) refuse(`This logbook is reached through a link, so its saved change may finish from the real folder ${visible(real)}. Nothing changed. Run sage on a path with no link. When ${visible(dir)} is the link itself, move the real folder there, in place of the link. When a folder above it is the link, set ${isShared(dir, env) ? "SAGE_SHARED_HOME" : "SAGE_HOME"} to ${visible(realpathSync(dirname(dir)))}. Then any write finishes the change or says what to do.`);
  try { verifyPendingWrite(dir, SAVED); }
  catch (error) {
    const failure = settleFailure(dir, error);
    if (failure.code !== "stuck-write") throw failure;
    const newest = Math.max(...Object.keys(SAVED));
    if (Number.isSafeInteger(error.schema) && error.schema > newest) refuse(`This saved change has schema ${error.schema}, and this version of sage knows schemas up to ${newest}: a newer sage wrote it and may finish it. Nothing changed. Update the sage plugin and restart this session. Then any write finishes the change or says what to do.`);
    for (const table of Object.keys(TABLES)) {
      let cols = [];
      try { ({ cols } = sheet(dir, table)); }
      catch (damaged) {
        if (!(damaged instanceof Refusal)) throw damaged;
        if (table === "decisions" && !skip.includes(table)) refuse(`The repair records its decision first, and decisions.tsv fails the logbook check: ${damaged.fault ?? damaged.message} Nothing changed. If the owner accepts the loss of those rows too, run: sage logbook repair --accept-change-loss yes --accept-loss decisions --project <the project>.`);
      }
      knownColumns(dir, table, cols);
    }
    const marker = join(dir, PENDING);
    return { request: savedRequest(dir), marker, aside: lostName(marker) };
  }
  refuse("This saved change can finish, so it needs no repair: any write in this project finishes it. Nothing changed.");
}

const gitIn = (folder, env) => (args) => git(["-C", folder, ...args], Object.fromEntries(Object.entries(env).filter(([key]) => !key.startsWith("GIT_"))));

function branchCheckout(dir, project, branch, env) {
  const writer = read(dir, "runs").filter((r) => WRITERS.includes(r.role) && sameBranch(r.branch, branch))
    .sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1))).at(-1);
  if (!writer?.checkout) return project;
  const row = bindings(dirname(dir)).find((r) => r.folder === basename(dir) && r.root === writer.checkout);
  if (!row) refuse(`The checkout of ${writer.id} is not a checkout of this logbook in bindings.tsv, so sage cannot read ${branch}. Nothing changed.`);
  if (checkoutGone(row)) refuse(`The checkout of ${writer.id} (${visible(basename(row.root))}) is gone, so sage cannot read ${branch}. Nothing changed.`);
  return row.root;
}
function branchTip(project, branch, env = process.env) {
  try {
    const run = gitIn(branchCheckout(storeDir(project, env), project, branch, env), env);
    const tip = (ref) => run(["rev-parse", "--verify", `${ref}^{commit}`]).trim();
    const read = (ref) => { try { return tip(ref); } catch { return ""; } };
    const local = read(`refs/heads/${branch}`), origin = read(`refs/remotes/origin/${branch}`);
    if (!local || !origin) return local || origin;
    try {
      run(["merge-base", "--is-ancestor", local, origin]);
      return origin;
    } catch {
      return local;
    }
  } catch {
    return "";
  }
}

const columnsOf = (table, rows) => tableCols(table).filter((c) => !SPARSE[table]?.includes(c) || rows.some((r) => Object.hasOwn(r, c)));
function tableText(table, rows, cols = columnsOf(table, rows)) {
  return [cols.join("\t"), ...rows.map((r) => cols.map((c) => cell(r[c])).join("\t"))].join("\n") + "\n";
}
function write(dir, table, rows) {
  const file = join(dir, `${table}.tsv`), text = tableText(table, rows);
  return batch ? batch.set(file, text) : put(file, text);
}

const now = () => new Date().toISOString().slice(0, 19) + "Z";
const IDS = { tasks: ["id", "keys", "waits", "milestone"], runs: ["id", "task"], findings: ["task", "key", "run"], ledger: ["task", "run"], gates: ["id", "task"], decisions: ["task"], milestones: ["id", "pilot", "gate"] };
const subjects = (row) => { const move = findingMoveOf(row); return move ? [move.was, move.to, move.key] : [row.decision]; };
function nextId(dir, prefix) {
  let max = 0n;
  const take = (text, re) => {
    for (const [, n] of text.matchAll(re)) if (BigInt(n) > max) max = BigInt(n);
  };
  for (const [table, cols] of Object.entries(IDS)) {
    for (const row of read(dir, table)) {
      for (const c of cols) take(row[c], new RegExp(`(?<![A-Za-z0-9])${prefix}(\\d+)`, "g"));
      if (table === "decisions") for (const word of subjects(row)) take(word, new RegExp(`^${prefix}(\\d+)(?![A-Za-z0-9])`, "g"));
    }
  }
  return `${prefix}${max + 1n}`;
}
const FLOORS = { T: "task", R: "run", G: "gate", M: "milestone" };
function writeIdFloors(dir, sources) {
  const floors = idFloors(sources);
  if (floors.length) write(dir, "decisions", [...read(dir, "decisions"), ...floors]);
  return floors;
}
function idFloors(sources) {
  const from = [...new Set(sources.map((s) => s.provider ?? s.dir))].join(" and "), at = now();
  return Object.entries(FLOORS).map(([prefix, noun]) => {
    const top = sources.map((s) => BigInt(nextId(s.dir, prefix).slice(prefix.length)) - 1n).reduce((a, b) => (b > a ? b : a), 0n);
    return top > 0n && { at, task: "", decision: `${prefix}${top} is the ${noun} floor of the move from ${from}`, why: "the move keeps every new id above the ids of the old logbooks" };
  }).filter(Boolean);
}
function keyFloors(dir) {
  let tasks = [], findings = [];
  try { tasks = read(dir, "tasks"); findings = read(dir, "findings"); } catch {}
  const have = new Set(findings.map((f) => `${f.task} ${f.key}`)), at = now();
  const carried = (t) => { try { const k = JSON.parse(t.adoption || "{}").carried; return Array.isArray(k) ? k.filter((x) => typeof x === "string" && x.startsWith(`F-${t.id}-`) && /^F-T[1-9]\d*-[1-9]\d*$/.test(x)): []; } catch { return []; } };
  return tasks.flatMap((t) => [...new Set([...roundKeys(t), ...carried(t)])].filter((k) => !have.has(`${t.id} ${k}`)).map((k) => ({ at, task: t.id, decision: `${k} is a round key of ${t.id} with no finding`, why: "the repair keeps the round's keys, and no new finding takes this key" })));
}
function movedFrom(dir) {
  try {
    const text = readRegular(join(dir, "sources.tsv"), { link: false, max: 65536 });
    return text ? rowsOf(sheetText(text)).filter((r) => isAbsolute(r.path ?? "") && existsSync(join(r.path, "tasks.tsv"))).map((r) => ({ provider: r.provider || null, dir: r.path })) : [];
  } catch {
    return [];
  }
}

const NO = { throwIfNoEntry: false };
const hash = (text) => createHash("sha256").update(text).digest("hex");
const PLAN_CONTENT = ["version", "folder", "checkout", "sources", "checkouts", "floors", "next", "rows", "standing", "config", "marks", "map"];
const planDigest = (plan) => hash(JSON.stringify(Object.fromEntries(PLAN_CONTENT.map((k) => [k, plan[k]]))));
const idNumber = (id) => BigInt(String(id).replace(/^\D+/, ""));
const byIdNumber = (a, b) => (idNumber(a.id) < idNumber(b.id) ? -1 : idNumber(a.id) > idNumber(b.id) ? 1 : 0);
const WRITE_REFUSED = { EACCES: "no write permission", EPERM: "a sandbox or the system does not permit it", EROFS: "the disk is read-only" };
const BACK = ["verifying", "verified", "pr-ready"];
const MOVE_HEAD = /^move · plan ([0-9a-f]{8})$/;
const UNUSED = /^move, and record ([a-z][a-z0-9-]*) as unused$/i;
const moveOf = (gate) => MOVE_HEAD.exec(String(gate?.question ?? "").split(LINE)[0])?.[1];
const movesOn = (g) => !!g.answer && (g.answer === optionsOf(g)[0] || (optionsOf(g).includes(g.answer) && UNUSED.test(g.answer)));
const planFile = (shared, folder) => join(shared, MOVES, `${folder}.json`);
const askedFile = (shared, folder, gate) => join(shared, MOVES, `${folder}.${gate}.asked.json`);
const RAW = [...Object.keys(TABLES).map((t) => `${t}.tsv`), "standing.md", "config.json", "checkout.txt", PENDING];
const rawDigest = (dir) => hash(JSON.stringify(RAW.map((f) => readRegular(join(dir, f)) ?? null)));
const enroll = (root, folder, make) => known(root, folder, make, false, true);
const withLocks = (dirs, fn) => (dirs.length ? withLock(dirs[0], () => withLocks(dirs.slice(1), fn)) : fn());
const testStop = (env, step) => {
  if (process.env.NODE_TEST_CONTEXT && env.SAGE_TEST_MOVE_STOP === String(step)) throw new Error(`test stop after step ${step}`);
};
const shownPath = (env) => (path) => (env.HOME && path.startsWith(`${env.HOME}/`) ? `~${path.slice(env.HOME.length)}` : path);
const DAY = "\u0000day";
const MOVED_HEADING = /\n(?=## From the [^\n]+ logbook \(moved [^\n;]+; the old [A-Z][a-z]* number in brackets\)\n)/;
const keepColumns = (table, row) => Object.fromEntries(TABLES[table].filter((c) => Object.hasOwn(row, c) && !(SPARSE[table]?.includes(c) && !row[c])).map((c) => [c, row[c]]));

function moveScope(project, env) {
  const { checkout, folder } = ownFolder(project, env), shared = rootOf(env);
  if (lstatSync(shared, NO)?.isSymbolicLink()) refuse(`refused: the shared root ${visible(shared)} is a link, and the board reads no project there. Nothing changed. Ask the owner to set SAGE_SHARED_HOME to the folder itself.`);
  const rows = bindings(shared), { sources, checkouts, gone, forks } = repositoryLogbooks(project, env), key = checkouts[0].root;
  for (const { file, plan } of movePlans(shared)) if (!plan || plan.folder === folder || plan.sources?.some((s) => sources.some((o) => sameDir(s?.dir, o.dir)))) refuse(stoppedText(plan, file));
  const linked = rows.find((r) => checkouts.some((c) => c.root === r.root));
  if (linked) refuse(linked.root === key ? `refused: this project already uses the shared logbook ${linked.folder}, so nothing moves. Nothing changed.` : `refused: the checkout ${visible(linked.root)} of this repository already uses the shared logbook ${linked.folder}, and a checkout has one logbook. Nothing changed. Ask the owner which project it belongs to.`);
  if (!sources.length) refuse("refused: this project has no logbook in the Claude or the Codex root, so nothing moves. Nothing changed.");
  if (lstatSync(join(shared, folder), NO)) refuse(`refused: the folder ${visible(join(shared, folder))} is already in the shared root, so the new logbook has no place. Nothing changed. Ask the owner to rename or remove it.`);
  return { checkout, key, shared, folder, sources, checkouts, gone, forks, own: join(sageRoot(env), folder) };
}

function pluginRefusal(waiting, env) {
  const rows = pluginRows(env), [first] = waiting;
  const head = !first.provider ? `refused: the logbook root ${visible(first.path)} has no provider name; the move needs each root's provider`
    : first.contract === null ? `refused: the ${title(first.provider)} plugin has no row in plugins.tsv; the move needs contract ${2}` : `refused: the ${title(first.provider)} plugin is at contract ${visible(first.contract)}; the move needs 2`;
  const line = (name) => {
    const row = rows.find((r) => r.provider === name);
    return `  ${title(name).padEnd(8)}${row ? `contract ${visible(row.contract).padEnd(4)}written ${localTime(row.at).date} ${localTime(row.at).clock}` : name === provider ? "contract 2   this session" : "no row"}`;
  };
  return [head, ...[...new Set([provider, ...rootsOf(env).map((r) => r.provider), ...rows.map((r) => r.provider)].filter(Boolean))].map(line), "Nothing changed."].join("\n");
}

function movePlan(scope, env, gate) {
  const { folder, sources, key } = scope, shown = shownPath(env);
  const books = sources.map((s, i) => {
    if (lstatSync(join(s.dir, "moved.json"), NO)) refuse(`refused: the logbook ${visible(s.dir)} has a moved marker (moved.json), but no move of it runs. Nothing changed. Ask the owner to check that folder.`);
    for (const [table, { cols }] of Object.entries(check(s.dir))) knownColumns(s.dir, table, cols);
    return { ...s, i, rows: Object.fromEntries(Object.keys(TABLES).map((t) => [t, read(s.dir, t)])) };
  });
  const named = (b, id) => `${title(b.provider)} ${id}`;
  const chief = (b) => `the ${title(b.provider)} chief runs it`;
  const damaged = (b, t) => refuse(`refused: ${visible(join(b.dir, "tasks.tsv"))} has a damaged adoption cell in the row of ${visible(t.id)}, so the move cannot keep the task's record. Nothing changed. Ask the owner to fix that row.`);
  const running = books.flatMap((b) => b.rows.runs.filter((r) => !RUN_ENDS.includes(r.status)).map((r) => ({ b, r })));
  if (running.length) refuse([`refused: ${running.length === 1 ? "1 run is" : `${running.length} runs are`} running in this project`, ...running.map(({ b, r }) => `  ${title(b.provider).padEnd(8)}${visible(r.id).padEnd(7)}${visible(r.task).padEnd(6)}${visible(r.role).padEnd(11)}started ${localTime(r.started).clock}`), "The move needs zero running runs. Nothing changed."].join("\n"));
  const waiting = waitingPlugins(env).filter((w) => w.provider !== provider), norow = waiting.filter((w) => w.provider && w.contract === null).map((w) => w.provider);
  const blocked = waiting.filter((w) => !norow.includes(w.provider));
  if (blocked.length) refuse(pluginRefusal(blocked, env));
  let base = scope.shared;
  while (!existsSync(base) && dirname(base) !== base) base = dirname(base);
  const tried = [...books.map((b) => [`${title(b.provider)} logbook folder`, b.dir]), ["shared root", base]].map(([what, dir]) => {
    const file = join(dir, `.sage-move-test-${randomUUID()}`);
    try {
      writeFileSync(file, "", { flag: "wx" });
      unlinkSync(file);
      return { what, dir, why: "" };
    } catch (e) {
      return { what, dir, why: WRITE_REFUSED[e.code] ?? e.code ?? e.message };
    }
  });
  const unwritable = tried.filter((t) => t.why);
  if (unwritable.length) refuse([`refused: cannot write the ${unwritable.map((t) => t.what).join(" and the ")}`, ...tried.map((t) => `  ${shown(t.dir).padEnd(27)}  ${t.why ? `test write refused (${t.why})` : "ok"}`), "Nothing changed. Ask the other provider's chief to move the project."].join("\n"));

  const real = (dir) => { try { return realpathSync(dir); } catch { return dir; } };
  const adopted = new Map();
  for (const b of books) {
    const ids = new Set();
    for (const t of b.rows.tasks) {
      if (!TASK_ID.test(t.id) || ids.has(t.id)) refuse(`refused: ${visible(join(b.dir, "tasks.tsv"))} has ${ids.has(t.id) ? `two rows for ${t.id}` : `a row whose id is not a task id (${visible(t.id)})`}, so the move cannot number its tasks. Nothing changed. Ask the owner to fix that row.`);
      ids.add(t.id);
    }
    for (const t of b.rows.tasks.filter((t) => !ENDED.includes(t.state) && t.adoption)) {
      let a;
      try { a = adoptionOf(t); } catch (e) { if (e instanceof Refusal) damaged(b, t); throw e; }
      if (a.version !== 1) refuse(`refused: ${named(b, t.id)} has an adoption record of version ${a.version}, which only a move writes. Nothing changed. Ask the owner to check ${visible(b.dir)}.`);
      const from = books.find((o) => o !== b && o.provider === a.provider && real(o.dir) === a.logbook);
      if (from) adopted.set(`${from.i} ${a.task}`, `${b.i} ${t.id}`);
    }
  }
  const top = (prefix) => books.reduce((m, b) => { const n = idNumber(nextId(b.dir, prefix)) - 1n; return n > m ? n : m; }, prefix === "G" && gate && books.some((b) => b.dir === gate.dir) ? idNumber(gate.id) : 0n);
  const floors = Object.fromEntries(Object.keys(FLOORS).map((p) => [p, top(p)])), counter = { ...floors };
  const next = (p) => `${p}${(counter[p] += 1n)}`;
  const adopter = (k, seen = []) => {
    if (!adopted.has(k)) return k;
    if (seen.includes(k)) { const [i, id] = k.split(" "); refuse(`refused: ${named(books[i], id)} is in a loop of adoptions, so no task of the loop moves. Nothing changed. Ask the owner to fix their adoption records.`); }
    return adopter(adopted.get(k), [...seen, k]);
  };
  const going = (b, t) => !ENDED.includes(t.state) || adopted.has(`${b.i} ${t.id}`);
  const whole = new Set(books.flatMap((b) => b.rows.tasks.filter((t) => t.milestone && going(b, t)).map((t) => `${b.i} ${t.milestone}`)));
  const moves = (b, t) => (going(b, t) || whole.has(`${b.i} ${t.milestone}`)) && !adopted.has(`${b.i} ${t.id}`);
  const ids = new Map(), moving = [];
  for (const b of books) for (const t of b.rows.tasks.filter((t) => moves(b, t)).sort(byIdNumber)) {
    ids.set(`${b.i} ${t.id}`, next("T"));
    moving.push({ b, t });
  }
  for (const from of adopted.keys()) ids.set(from, ids.get(adopter(from)));
  const rowOf = (k) => { const [i, id] = k.split(" "); return { b: books[i], t: books[i].rows.tasks.find((t) => t.id === id) }; };
  const milestoneIds = new Map();
  for (const b of books) for (const p of b.rows.milestones.filter((p) => [...ids.keys()].some((k) => rowOf(k).b === b && rowOf(k).t.milestone === p.id)).sort(byIdNumber)) milestoneIds.set(`${b.i} ${p.id}`, next("M"));
  for (const k of ids.keys()) { const { b, t } = rowOf(k); if (t.milestone && !milestoneIds.has(`${b.i} ${t.milestone}`)) refuse(`refused: ${named(b, t.id)} names the milestone ${visible(t.milestone)}, which its logbook lacks, so the move cannot map it. Nothing changed. Ask the owner to fix its milestone cell.`); }
  for (const [k] of milestoneIds) {
    const [i, id] = k.split(" "), b = books[i], p = b.rows.milestones.find((x) => x.id === id);
    const state = b.rows.tasks.find((t) => t.id === p.pilot)?.state;
    if (!ids.has(`${i} ${p.pilot}`)) refuse(`refused: ${named(b, id)}'s pilot ${visible(p.pilot)} ${state ? `is ${state}, but not a task of ${id}` : "is not in the logbook"}, so ${id} would lose its pilot. Nothing changed. Ask the owner to fix the pilot's milestone cell, or take the open tasks out of ${id} (sage task <T> set milestone=none; ${chief(b)}), then run the preview again.`);
  }
  const stranded = books.flatMap((b) => b.rows.gates.filter((g) => !g.answer && g.task && !moveOf(g) && !ids.has(`${b.i} ${g.task}`)).map((g) => ({ b, g, state: b.rows.tasks.find((t) => t.id === g.task)?.state })));
  const whose = [...new Set(stranded.map(({ b }) => title(b.provider)))].map((p) => `the ${p} chief for a ${p} gate`);
  if (stranded.length) refuse([`refused: ${stranded.length === 1 ? "1 open gate is" : `${stranded.length} open gates are`} of a finished task, and a finished task does not move, so no one could answer ${stranded.length === 1 ? "it" : "them"} after the move`, ...stranded.map(({ b, g, state }) => `  ${title(b.provider).padEnd(8)}${visible(g.id).padEnd(7)}${visible(g.task).padEnd(6)}${(state ? visible(state) : "not in the logbook").padEnd(11)}${visible(g.question)} (options: ${optionsOf(g).map((o, i) => `${i + 1} ${visible(o)}`).join(", ")})`), `Nothing changed. Ask the owner to answer ${stranded.length === 1 ? "it" : "each one"} first. The chief of the gate's provider records the answer (sage gate answer <G> --option <n>): ${whose.join(", ")}. Then run the preview again.`].join("\n"));
  const gatesOf = (b) => b.rows.gates.filter((g) => !moveOf(g) && !(gate && b.dir === gate.dir && g.id === gate.id) && (g.task ? ids.has(`${b.i} ${g.task}`) : !g.answer));
  const gateIds = new Map(), gateRows = [];
  for (const open of [true, false]) for (const b of books) for (const g of gatesOf(b).filter((g) => !g.answer === open).sort(byIdNumber)) {
    gateIds.set(`${b.i} ${g.id}`, next("G"));
    gateRows.push({ b, g, open });
  }
  const keys = new Map(), findingRows = [], seq = new Map();
  const newKey = (id) => `F-${id}-${seq.set(id, (seq.get(id) ?? 0) + 1).get(id)}`;
  for (const [k, id] of ids) {
    const { b, t } = rowOf(k);
    for (const f of b.rows.findings.filter((f) => f.task === t.id && f.status === "open")) {
      const key = newKey(id);
      keys.set(`${b.i} ${t.id} ${f.key}`, key);
      findingRows.push({ b, f, key });
    }
  }
  const keyTasks = books.map((b) => b.rows.findings.reduce((m, f) => m.set(f.key, [...(m.get(f.key) ?? []), f.task]), new Map()));
  const keyOf = (b, task, word) => {
    const tasks = keyTasks[b.i].get(word), owner = tasks?.includes(task) ? task : tasks?.length === 1 ? tasks[0] : "";
    return tasks && (keys.get(`${b.i} ${owner} ${word}`) ?? word);
  };
  const renumber = (b, task, text) => String(text).replace(/[\w-]+/g, (word) => keyOf(b, task, word)
    || word.replace(/\b(?:M|T)[1-9]\d*\b/g, (id) => (id.startsWith("M") ? milestoneIds : ids).get(`${b.i} ${id}`) ?? id));
  const adoptedMilestone = (b, t) => [...adopted.keys()].filter((from) => adopter(from) === `${b.i} ${t.id}`).map(rowOf).find(({ t: o }) => o.milestone);
  const met = [], back = [], was = [], waits = {};
  const tasks = moving.map(({ b, t }) => {
    const id = ids.get(`${b.i} ${t.id}`), on = [], metHere = [], { ids: wanted, odd } = waitsOf(t);
    if (odd) refuse(`refused: ${named(b, t.id)} has text in its waits cell that is not a task id, so the move cannot map it. Nothing changed. Set its waits again first: sage task ${t.id} set waits=<task ids> (${chief(b)}).`);
    for (const w of wanted) {
      const to = ids.get(`${b.i} ${w}`), state = b.rows.tasks.find((x) => x.id === w)?.state;
      if (to) on.push(to);
      else if (MET.includes(state) || ENDED.includes(t.state)) metHere.push(`${w} (${state ?? "not in the logbook"})`);
      else refuse(`refused: ${named(b, t.id)} waits for ${w}, which ${state ? "was abandoned" : "is not in the logbook"}, so it can never start. Nothing changed. Change its waits first (sage task ${t.id} set waits=<task ids>; ${chief(b)}), then run the preview again.`);
    }
    met.push(...metHere);
    waits[b.provider] = (waits[b.provider] ?? 0) + on.length;
    let from;
    try { from = t.adoption ? JSON.parse(t.adoption) : undefined; } catch { damaged(b, t); }
    const record = { version: 2, provider: b.provider, task: t.id, logbook: real(b.dir), project: b.checkout, round: Number(t.round), digest: hash(JSON.stringify(t)) };
    const cycles = cyclesFor(t, config({ ...env, SAGE_HOME: dirname(b.dir) }));
    if (Number.isSafeInteger(cycles) && cycles >= 1) record.cycles = cycles;
    if (PR.test(prNumber(t.pr) ?? "")) record.pr = prNumber(t.pr);
    if (t.branch && (ofTask(t.id, t.branch) || t.branch === from?.branch)) record.branch = t.branch;
    if (from) record.from = from;
    if (peOpen(t, b.rows.decisions, b.rows.runs)) record.pe = "open";
    if (!adoptionV2(record)) refuse(`refused: ${named(b, t.id)} has a round, PR or branch cell that the move cannot keep (round ${JSON.stringify(visible(t.round))}). Nothing changed. Ask the owner to fix its row first.`);
    if (BACK.includes(t.state)) back.push(t.state);
    const closed = [], round = roundKeys(t).map((k) => {
      const key = keys.get(`${b.i} ${t.id} ${k}`);
      if (key) return key;
      const fresh = newKey(id);
      closed.push({ at: "", task: id, decision: `${fresh} was the round key ${k} of ${named(b, t.id)}, whose finding closed before the move`, why: "the move keeps the round's keys, and no new finding takes this key" });
      return fresh;
    });
    if (closed.length) record.carried = closed.map((c) => c.decision.split(" ")[0]);
    was.push({ at: "", task: id, decision: `${id} was ${named(b, t.id)}`, why: [`the move from the ${title(b.provider)} logbook ${basename(b.dir)}`, `its pages stay in ${basename(b.dir)}/pages/${t.id} of the worktree root`, metHere.length && `waits met before the move: ${metHere.join(", ")}`, BACK.includes(t.state) && `${t.state} → reviewing, because its verdicts stay in the old logbook`].filter(Boolean).join("; ") }, ...closed);
    const via = !t.milestone && adoptedMilestone(b, t);
    return keepColumns("tasks", { ...t, id, state: BACK.includes(t.state) ? "reviewing" : t.state, keys: round.join(","), waits: on.join(","), milestone: t.milestone ? milestoneIds.get(`${b.i} ${t.milestone}`) : via ? milestoneIds.get(`${via.b.i} ${via.t.milestone}`) : "", approvals: list(t.approvals).map((g) => gateIds.get(`${b.i} ${g}`)).filter(Boolean).join(","), adoption: JSON.stringify(record), chief: "", offer: "" });
  });
  const findings = findingRows.map(({ b, f, key: k }) => keepColumns("findings", { ...f, task: ids.get(`${b.i} ${f.task}`), key: k, run: "", again: "", summary: `${f.summary} (was ${named(b, f.key)})` }));
  const gates = gateRows.map(({ b, g }) => keepColumns("gates", { ...g, id: gateIds.get(`${b.i} ${g.id}`), task: g.task ? ids.get(`${b.i} ${g.task}`) : "", question: renumber(b, g.task, g.question) }));
  const milestones = [...milestoneIds].map(([k, id]) => {
    const [i, old] = k.split(" "), p = books[i].rows.milestones.find((x) => x.id === old);
    return keepColumns("milestones", { ...p, id, pilot: ids.get(`${i} ${p.pilot}`), gate: gateIds.get(`${i} ${p.gate}`) ?? next("G") });
  });
  const decisions = [...moving.flatMap(({ b, t }) => b.rows.decisions.filter((d) => d.task === t.id).flatMap((d) => (/^PR (\S+) → (\S+)$/.test(d.decision) || designSettled(d) ? [d] : addedRow(d, (step) => step !== "pe" || !peRan(t, b.rows.runs)))).map((d) => ({ ...d, task: ids.get(`${b.i} ${t.id}`), why: renumber(b, t.id, d.why) }))), ...was];
  const texts = books.map((b) => readRegular(join(b.dir, "standing.md")) ?? "");
  let count = (texts[0].match(/^\d+\./gm) ?? []).length, standing = texts[0].trimEnd() || "# Standing orders";
  const parts = [{ provider: books[0].provider, count, first: count ? 1 : 0, last: count, base: true }];
  const [head, , intro] = STANDING.split("\n");
  const intros = [head, intro, "Every brief carries these lines word for word. Add a line when you notice that you repeat an instruction."];
  for (const [i, b] of books.entries()) if (i) {
    const kept = [], first = count + 1;
    let orders = 0, notes = 0;
    for (const line of texts[i].split(/\r?\n/)) {
      const order = /^(\d+)\.\s*(.*)$/.exec(line);
      if (order) kept.push(`${count + ++orders}. ${order[2]} (${title(b.provider)} ${order[1]})`);
      else if (!line.trim()) { if (kept.length && kept.at(-1) !== "") kept.push(""); }
      else if (orders || !intros.includes(line.trim())) { kept.push(line); notes++; }
    }
    while (kept.at(-1) === "") kept.pop();
    count += orders;
    parts.push({ provider: b.provider, count: orders, first, last: count, ...(notes && { notes }) });
    if (!kept.length) continue;
    const label = `${title(b.provider)}${books.filter((o) => o.provider === b.provider).length > 1 ? ` (${basename(b.dir)})` : ""}`;
    standing += `\n\n## From the ${label} logbook (moved ${DAY}; the old ${title(b.provider)} number in brackets)\n\n${kept.join("\n")}`;
  }
  const settings = books.map((b) => {
    const text = readRegular(join(b.dir, "config.json"));
    let parsed;
    try { parsed = text === undefined ? {} : JSON.parse(text); } catch {}
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) refuse(`refused: ${visible(join(b.dir, "config.json"))} is not a JSON object, so the move cannot keep the logbook's settings. Nothing changed. Ask the owner to fix or remove it.`);
    return parsed;
  });
  const merged = Object.assign({}, ...[...settings].reverse());
  const marks = books.map((b) => Object.fromEntries([...ids].filter(([k]) => k.startsWith(`${b.i} `)).map(([k, v]) => [k.slice(String(b.i).length + 1), v])));
  const finished = {};
  for (const b of books) finished[b.provider] = (finished[b.provider] ?? 0) + b.rows.tasks.filter((t) => ENDED.includes(t.state) && !ids.has(`${b.i} ${t.id}`)).length;
  const done = moving.filter(({ t }) => ENDED.includes(t.state));
  const map = {
    tasks: [...ids].map(([k, id]) => { const [i, old] = k.split(" "), t = books[i].rows.tasks.find((x) => x.id === old); return { provider: books[i].provider, old, new: id, title: oneLine(t.title), adopted: adopted.has(k), ...(!adopted.has(k) && ENDED.includes(t.state) && { finished: true }) }; }),
    findings: findingRows.map(({ b, f, key: k }) => ({ provider: b.provider, task: f.task, old: f.key, new: k })),
    gates: gateRows.map(({ b, g, open }) => ({ provider: b.provider, old: g.id, new: gateIds.get(`${b.i} ${g.id}`), open })),
    milestones: [...milestoneIds].map(([k, id]) => ({ provider: books[k.split(" ")[0]].provider, old: k.split(" ")[1], new: id })),
    standing: parts, waits, finished,
  };
  const releases = [];
  for (const b of books) for (const r of b.rows.releases) if (!releases.some((o) => releaseKey(o.name) === releaseKey(r.name))) releases.push(keepColumns("releases", r));
  const rows = { tasks, findings, gates, milestones, decisions, releases };
  const sizes = Object.entries(rows).map(([t, r]) => [t, Buffer.byteLength(tableText(t, r))]);
  const old = books.reduce((n, b) => n + RAW.reduce((m, f) => m + (statSync(join(b.dir, f), NO)?.size ?? 0), 0), 0);
  const total = sizes.reduce((n, [, s]) => n + s, old) + Buffer.byteLength(standing);
  const large = sizes.find(([, s]) => s > READ_LIMIT.file);
  if (large || total > READ_LIMIT.logbook) refuse(`refused: the board could not read the moved project: ${large ? `its ${large[0]}.tsv would be ${(large[1] / 1048576).toFixed(1)} MiB, and the board reads at most ${READ_LIMIT.file / 1048576} MiB a file` : `it and its old logbooks hold ${(total / 1048576).toFixed(1)} MiB, and the board reads at most ${READ_LIMIT.logbook / 1048576} MiB`}. Nothing changed. Ask the owner to abandon finished work in an old logbook first.`);
  const content = {
    version: 1, folder, checkout: key, sources: books.map(({ provider: p, dir, checkout }) => ({ provider: p, dir, checkout })), checkouts: scope.checkouts,
    floors: Object.fromEntries(Object.entries(floors).map(([k, v]) => [k, String(v)])), next: { T: `T${counter.T + 1n}`, R: `R${counter.R + 1n}`, G: `G${counter.G + 1n}`, M: `M${counter.M + 1n}` },
    rows, standing: `${standing}\n`, config: Object.keys(merged).length ? merged : null, marks, map,
  };
  const plan = { ...content, digest: planDigest(content) };
  const pending = books.filter((b) => hasPendingWrite(b.dir));
  const either = books.length === 1 ? "the logbook" : books.length === 2 ? "either logbook" : "any logbook";
  const linked = new Set(scope.checkouts.map((c) => c.root));
  const others = (p) => [...new Set(books.filter((b) => b.provider === p && b.checkout !== key && linked.has(b.checkout)).map((b) => b.checkout))];
  const branches = new Map();
  for (const { b, t } of moving) if (t.branch && !ENDED.includes(t.state)) branches.set(t.branch.toLowerCase(), [...(branches.get(t.branch.toLowerCase()) ?? []), { b, t }]);
  const checks = [
    ["ok", "no running runs"],
    pending.length ? ["warn", `a saved change waits in the ${pending.map((b) => title(b.provider)).join(" and the ")} logbook: the move finishes it first`] : ["ok", `no saved change in ${either}`],
    ["ok", `every wait resolves${met.length ? ` (${met.length === 1 ? "1 wait on a finished task counts" : `${met.length} waits on finished tasks count`} as met)` : ""}`],
    ["ok", `${tried.length} folders can be written: ${books.map((b) => `${title(b.provider)}${books.filter((o) => o.provider === b.provider).length > 1 ? ` (${basename(b.dir)})` : ""}`).join(", ")}, shared`],
    ...[...new Set([provider, ...rootsOf(env).map((r) => r.provider)].filter(Boolean))].map((p) => {
      const row = pluginRows(env).find((r) => r.provider === p);
      return norow.includes(p) ? ["warn", `${title(p)} plugin: no row in plugins.tsv, so the gate asks whether you use ${title(p)} here`] : ["ok", `${title(p)} plugin: ${p === provider ? `contract ${2}` : row.contract === "unused" ? "unused" : `contract ${visible(row.contract)}`}`];
    }),
    ...[...new Set(books.map((b) => b.provider))].filter((p) => others(p).length).map((p) => { const n = others(p).length; return ["warn", `${n} other ${title(p)} ${n === 1 ? "checkout" : "checkouts"} of this repository:`, `the move links ${n === 1 ? "it" : "them"} to the new logbook:`, ...others(p).map((c) => visible(shown(c)))]; }),
    ...scope.gone.map((p) => ["note", `${visible(shown(p))} is gone or has no first commit in common, so it gets no link`]),
    ...scope.forks.map((f) => ["note", `${visible(shown(f.root))} is a fork: its GitHub remote is ${visible(f.remote)}, not ${visible(f.of)}.`, "It keeps its own logbook, and the move leaves it out."]),
    ...(back.length ? [["note", `${back.length === 1 ? "1 task" : `${back.length} tasks`} in ${BACK.filter((s) => back.includes(s)).join(" or ")} ${back.length === 1 ? "goes" : "go"} back to reviewing`]] : []),
    ...[...branches.values()].filter((g) => g.length > 1).map((g) => ["note", `${[...new Set(g.map(({ b }) => b.provider))].map((p) => `${title(p)} ${g.filter(({ b }) => b.provider === p).map(({ t }) => t.id).join(" and ")}`).join(" and ")} share one branch: ${g.length === 2 ? "two" : g.length} tasks`]),
    ...[...adopted].map(([from, to]) => ["note", `${named(books[from.split(" ")[0]], from.split(" ")[1])} is adopted by ${named(books[to.split(" ")[0]], to.split(" ")[1])}, so it moves with it`]),
    ...(done.length ? [["note", `${done.length === 1 ? "1 finished task moves" : `${done.length} finished tasks move`} with ${done.length === 1 ? "its milestone" : "their milestones"}, as ${done.length === 1 ? "it is" : "they are"}: ${done.map(({ b, t }) => `${named(b, t.id)} (${t.state})`).join(", ")}`]] : []),
  ];
  return { plan, checks, norow, finished: Object.values(finished).reduce((n, k) => n + k, 0) };
}

function moveCommand(project, opt, env) {
  const given = ["preview", "plan", "gate"].filter((o) => opt[o] !== undefined);
  if (given.length !== 1 || (opt.preview !== undefined && opt.preview !== true)) refuse("move takes one of --preview, --plan <plan> (the 8 hex that the preview printed) or --gate <G> (the answered move gate); --preview takes no value. Nothing changed.");
  if (opt.preview) {
    const scope = moveScope(project, env), own = scope.sources.find((s) => s.dir === scope.own);
    const { plan, checks } = movePlan(scope, env, own && { dir: own.dir, id: moveGateId(scope.sources) });
    return previewText(plan, checks);
  }
  return opt.plan !== undefined ? askMove(project, opt.plan, env) : runMove(project, opt.gate, env);
}

function askMove(project, shown, env) {
  if (!/^[0-9a-f]{8}$/.test(shown)) refuse("--plan takes the 8 hex of the plan that the preview printed, for example --plan 7c41e09a. Nothing changed.");
  const scope = moveScope(project, env);
  if (!scope.sources.some((s) => s.dir === scope.own)) refuse(`refused: this ${title(provider)} session has no logbook of this project, so it cannot hold the move gate. Nothing changed. Ask the chief of the other provider to run the move.`);
  notePlugin(env);
  mkdirSync(scope.shared, { recursive: true });
  return withLock(scope.shared, () => withLocks(scope.sources.map((s) => s.dir).sort(), () => {
    for (const s of scope.sources) ready(s.dir, env);
    for (const g of read(scope.own, "gates").filter((g) => !g.answer && moveOf(g) === shown)) {
      const again = movePlan(scope, env, { dir: scope.own, id: g.id });
      if (again.plan.digest.slice(0, 8) === shown) return gateText(g, g.question.split(LINE), moveAdvice(scope, again.norow));
    }
    const id = moveGateId(scope.sources), { plan, norow, finished } = movePlan(scope, env, { dir: scope.own, id });
    if (plan.digest.slice(0, 8) !== shown) refuse(changedText(null, plan, shown));
    if (norow.length > 1) refuse(pluginRefusal(norow.map((p) => ({ provider: p, contract: null })), env));
    const advice = moveAdvice(scope, norow), { unused, recommendation } = advice;
    const path = shownPath(env), others = plan.checkouts.filter((c) => c.root !== plan.checkout).map((c) => `${[...new Set(plan.sources.filter((s) => s.checkout === c.root).map((s) => title(s.provider)))].join(" and ")} ${visible(path(c.root))}`);
    const lines = gateQuestion(plan, finished, others, scope.forks.map((f) => visible(path(f.root))));
    const g = { id, task: "", question: lines.join(LINE), options: unused ? `move, and record ${title(unused)} as unused|keep` : "move|keep", recommendation, default: "keep", at: now() };
    write(scope.own, "gates", [...read(scope.own, "gates"), g]);
    status(scope.own, true);
    mkdirSync(join(scope.shared, MOVES), { recursive: true });
    swap(askedFile(scope.shared, scope.folder, id), JSON.stringify(plan));
    return gateText(g, lines, advice);
  }));
}

function moveAdvice(scope, norow) {
  const [unused] = norow, used = unused && scope.sources.some((s) => s.provider === unused);
  const recommendation = !unused ? "move" : used ? "keep" : `move, and record ${title(unused)} as unused`;
  const why = !unused ? ", because both plugins are ready and no run is running." : used ? `. This repository has ${title(unused)} checkouts, so you likely use ${title(unused)} here: update sage in ${title(unused)} first, then ask again. Choose 1 only if you never use ${title(unused)} on this project.` : `, because no ${title(unused)} logbook of this repository exists.`;
  return { unused, recommendation, why };
}
const moveGateId = (sources) => `G${sources.reduce((m, s) => { const n = idNumber(nextId(s.dir, "G")); return n > m ? n : m; }, 1n)}`;

function runMove(project, gateId, env) {
  if (!GATE_ID.test(gateId ?? "")) refuse("--gate takes the move gate's id, for example --gate G104. Nothing changed.");
  const shared = rootOf(env);
  notePlugin(env);
  const [stoppedMove] = projectMoves(project, env);
  if (stoppedMove) return finishMove(stoppedMove.file, gateId, project, env);
  let scope = moveScope(project, env);
  const holder = scope.sources.find((s) => read(s.dir, "gates").some((g) => g.id === gateId && moveOf(g)));
  if (holder && holder.checkout !== scope.key) scope = moveScope(holder.checkout, env);
  const { folder } = scope, file = planFile(shared, folder);
  mkdirSync(shared, { recursive: true });
  return withLock(shared, () => {
    if (lstatSync(file, NO)) refuse("refused: another move of this project started just now. Nothing changed. Run the same command again.");
    return withLocks(scope.sources.map((s) => s.dir).sort(), () => {
      for (const s of scope.sources) ready(s.dir, env);
      const found = scope.sources.flatMap((s) => read(s.dir, "gates").filter((g) => g.id === gateId && moveOf(g)).map((g) => ({ dir: s.dir, g })));
      if (found.length !== 1) refuse(`refused: ${gateId} is ${found.length ? "a move gate in more than one old logbook" : "not a move gate of this project's logbooks"}. Nothing changed. Run sage move --preview, then open the gate with sage move --plan <plan>.`);
      const [{ dir, g }] = found;
      if (!g.answer) refuse(`refused: ${g.id} has no answer yet, so nothing moves. Nothing changed. The owner answers it first.`);
      if (!movesOn(g)) refuse(`refused: the owner answered ${g.id} with "${visible(g.answer)}", so nothing moves. Nothing changed. To move later, run the preview again.`);
      if (read(dir, "decisions").some((d) => d.decision.startsWith(`${g.id} ${MOVED_BY} `)) || lstatSync(join(shared, `.${folder}.restored-${moveOf(g)}`), NO)) refuse(`refused: ${g.id} moved this project once already, and a move gate moves once: after a restore by hand, the owner answers a new gate. Nothing changed. Run sage move --preview, then open a new gate with sage move --plan <plan>.`);
      const { plan, norow } = movePlan(scope, env, { dir, id: g.id });
      if (plan.digest.slice(0, 8) !== moveOf(g)) {
        const newer = scope.sources.flatMap((s) => read(s.dir, "gates").filter((o) => moveOf(o) && idNumber(o.id) > idNumber(g.id))).sort(byIdNumber).at(-1);
        if (newer) refuse(`refused: ${g.id} is an older move gate: ${newer.id} asks about plan ${moveOf(newer)}, of a later preview. Nothing changed. ${newer.answer ? `Run sage move --gate ${newer.id}.` : `Ask the owner to answer ${newer.id}, then run sage move --gate ${newer.id}.`}`);
        const file = askedFile(shared, folder, g.id);
        let asked = null;
        try { asked = JSON.parse(readRegular(file, { link: false, max: PLAN_MAX })); } catch {}
        rmSync(file, { force: true });
        refuse(changedText(asked, plan, moveOf(g), g.id));
      }
      const unused = UNUSED.exec(g.answer)?.[1].toLowerCase(), left = norow.filter((p) => p !== unused);
      if (left.length) refuse(pluginRefusal(left.map((p) => ({ provider: p, contract: null })), env));
      if (unused) writePlugin(shared, unused, "unused");
      const at = now(), saved = { ...plan, gate: { id: g.id, dir }, saved: at, at, step: 1, raw: Object.fromEntries(scope.sources.map((s) => [s.dir, rawDigest(s.dir)])) };
      mkdirSync(join(shared, MOVES), { recursive: true });
      swap(file, JSON.stringify(saved));
      testStop(env, 1);
      return moveSteps(saved, file, env, false);
    });
  });
}

function finishMove(file, gateId, project, env) {
  const shared = dirname(dirname(file)), shown = shownPath(env);
  return withLock(shared, () => {
    let plan;
    try { plan = JSON.parse(readRegular(file, { link: false, max: PLAN_MAX }) ?? "null"); } catch { plan = undefined; }
    if (plan === null) refuse("refused: the move of this project finished just now, in another session. Nothing changed. Run the command that you need again.");
    if (!plan?.gate?.id || !Number.isInteger(plan.step) || !Array.isArray(plan.sources) || !Array.isArray(plan.checkouts)) refuse(stoppedText(plan, file));
    if (plan.gate.id !== gateId) refuse(stoppedText(plan, file));
    const { sources, checkouts, gone } = repositoryLogbooks(project, env, { moved: true });
    const dirs = sources.map((s) => s.dir), roots = [...checkouts.map((c) => c.root), ...gone];
    const check = "Nothing changed. Ask the owner to check that file: sage never guesses a move.";
    if (plan.folder !== basename(file).slice(0, -5)) refuse(`refused: the plan ${file} names ${visible(String(plan.folder))}, which is not the folder of its file name. ${check}`);
    const strange = [...plan.sources.map((s) => s?.dir).filter((d) => !dirs.some((o) => sameDir(d, o))), ...plan.checkouts.map((c) => c?.root).filter((r) => !roots.some((o) => sameDir(r, o)))];
    if (strange.length) refuse(`refused: the plan ${file} names ${visible(String(strange[0]))}, which is not a logbook or a checkout of this repository now. ${check}`);
    const holder = plan.sources.find((s) => s.dir === plan.gate.dir && basename(s.dir) === plan.folder);
    const asked = holder && read(holder.dir, "gates").find((g) => g.id === gateId && moveOf(g) === String(plan.digest).slice(0, 8));
    if (!holder || !asked || !movesOn(asked)) refuse(`refused: the plan ${file} names no old logbook of this repository that holds its answered move gate ${gateId}. ${check}`);
    if (planDigest(plan) !== plan.digest) refuse(`refused: the plan ${file} does not match its own fingerprint, so its rows are not the rows that the owner's answer covers. ${check}`);
    return finishPlan(plan, file, env, shared, shown);
  });
}
function finishPlan(plan, file, env, shared, shown) {
  return withLocks(plan.sources.map((s) => s.dir).sort(), () => {
    const marked = plan.sources.filter((s) => lstatSync(join(s.dir, "moved.json"), NO));
    const changed = plan.sources.filter((s) => !marked.includes(s) && rawDigest(s.dir) !== plan.raw?.[s.dir]);
    if (changed.length) {
      const which = changed.map((s) => `  ${title(s.provider)} logbook ${shown(s.dir)}`);
      if (marked.length) refuse([`refused: the move of project ${plan.folder.slice(0, -7)} cannot finish: an old logbook changed after the plan was saved, before the move marked it`, ...which, `Nothing more changed. The plan stays, so every command of this project refuses. Ask the owner to compare that logbook with the plan ${shown(file)}.`].join("\n"));
      const dir = join(shared, plan.folder), aside = join(shared, `.${plan.folder}.stale-${Date.now()}`);
      if (lstatSync(dir, NO)) renameSync(dir, aside);
      rmSync(join(shared, `.${plan.folder}.moving`), { recursive: true, force: true });
      unlinkSync(file);
      refuse([`refused: the logbooks changed after plan ${plan.digest.slice(0, 8)}, and the move had not marked them yet`, ...which, `Nothing moved: the plan is removed${lstatSync(aside, NO) ? `, and the logbook it built is set aside in ${shown(aside)}` : ""}. Run the preview again.`].join("\n"));
    }
    return moveSteps(plan, file, env, true);
  });
}

function moveSteps(plan, file, env, resumed) {
  const shared = dirname(dirname(file)), dir = join(shared, plan.folder), shown = shownPath(env), from = plan.step;
  const lines = [...startText(plan, resumed)];
  const backups = plan.sources.map((s) => shown(join(s.dir, "tasks.before-move.tsv")));
  const others = plan.checkouts.filter((c) => c.root !== plan.checkout).map((c) => ({ provider: plan.sources.find((s) => s.checkout === c.root)?.provider }));
  const step = (n, work) => {
    if (plan.step < n) {
      work();
      Object.assign(plan, { step: n, at: now() });
      swap(file, JSON.stringify(plan));
      testStop(env, n);
    }
    if (n > from) lines.push(stepText(plan, n, resumed ? null : others));
  };
  if (!resumed) lines.push(stepText(plan, 1, others));
  step(2, () => {
    raiseCounts(shared, env);
    if (!lstatSync(dir, NO)) {
      const temp = join(shared, `.${plan.folder}.moving`), at = plan.saved, stamp = (rows) => rows.map((r) => (r.at === "" ? { ...r, at } : r));
      rmSync(temp, { recursive: true, force: true });
      mkdirSync(join(temp, "briefs"), { recursive: true });
      mkdirSync(join(temp, "reports"));
      for (const t of ["runs", "ledger", "findings", "gates", "milestones", "releases"]) write(temp, t, plan.rows[t] ?? []);
      write(temp, "decisions", stamp(plan.rows.decisions));
      writeIdFloors(temp, plan.sources);
      put(join(temp, "standing.md"), plan.standing.replaceAll(DAY, localTime(at).day));
      if (plan.config) swap(join(temp, "config.json"), JSON.stringify(plan.config, null, 2) + "\n");
      swap(join(temp, "sources.tsv"), ["provider\tpath\tat", ...plan.sources.map((s) => `${s.provider}\t${s.dir}\t${at}`)].join("\n") + "\n");
      swap(join(temp, "move-map.html"), mapHtml(plan, { at, backups, shown: (f) => shown(join(shared, f)) }));
      write(temp, "tasks", plan.rows.tasks);
      renameSync(temp, dir);
    }
    enroll(shared, plan.folder, () => {});
  });
  step(3, () => {
    for (const [i, s] of plan.sources.entries()) {
      const marker = join(s.dir, "moved.json"), tasks = join(s.dir, "tasks.tsv");
      if (!lstatSync(marker, NO)) {
        swap(join(s.dir, "tasks.before-move.tsv"), readRegular(tasks));
        swap(marker, `${JSON.stringify({ folder: plan.folder, shared, gate: plan.gate.id, at: plan.saved })}\n`);
      }
      const have = read(s.dir, "decisions"), more = movedRows(plan, s.dir).filter((r) => !have.some((d) => d.decision === r.decision));
      if (more.length) write(s.dir, "decisions", [...have, ...more]);
      const { cols, lines: rows } = sheetText(readRegular(tasks));
      if (!cols.includes("moved")) put(tasks, [[...cols, "moved"].join("\t"), ...rowsOf({ cols, lines: rows }).map((r) => [...cols.map((c) => r[c]), plan.marks[i][r.id] ?? ""].join("\t"))].join("\n") + "\n");
    }
  });
  step(4, () => {
    const rows = bindings(shared), have = new Set(rows.map((r) => r.root));
    const add = plan.checkouts.filter((c) => !have.has(c.root)).map((c) => ({ root: c.root, folder: plan.folder, commits: c.commits, at: plan.saved }));
    if (add.length) writeBindings(shared, [...rows, ...add]);
  });
  const { found, missing } = recount(plan, dir);
  const match = !missing.length && providersOf(plan).every((p) => Object.entries(countsOf(plan, p)).every(([k, v]) => found[p][k] === v));
  const recon = reconciliationText(plan, found, missing);
  if (!match) {
    Object.assign(plan, { mismatch: missing, at: now() });
    swap(file, JSON.stringify(plan));
    const [head, ...rest] = mismatchText({ project: plan.folder.slice(0, -7), file: shown(file), dir: shown(dir), missing, counted: true });
    refuse([head, ...lines, "6/6 new logbook read again and counted", "", recon, "", ...rest].join("\n"));
  }
  unlinkSync(file);
  rmSync(askedFile(shared, plan.folder, plan.gate.id), { force: true });
  lines.push(stepText(plan, 5, null), stepText(plan, 6, null));
  return [...lines, "", recon, "", endText(plan, shown(join(dir, "move-map.html")), backups, (f) => shown(join(shared, f)))].join("\n");
}

function movedRows(plan, dir) {
  const at = plan.saved, why = "a restore by hand keeps this row";
  const floors = Object.entries(FLOORS).map(([p, noun]) => [p, noun, BigInt(plan.next[p].slice(p.length)) - 1n]).filter(([p, , top]) => top > BigInt(plan.floors[p]));
  return [
    ...(dir === plan.gate.dir ? [{ at, task: "", decision: `${plan.gate.id} ${MOVED_BY} ${plan.folder} with plan ${plan.digest.slice(0, 8)}`, why }] : []),
    ...floors.map(([p, noun, top]) => ({ at, task: "", decision: `${p}${top} is the ${noun} floor of the move to the shared logbook ${plan.folder}`, why })),
  ];
}
const MOVED_BY = "moved this project to the shared logbook";

function recount(plan, dir) {
  const tasks = read(dir, "tasks"), providerOf = new Map(tasks.map((t) => [t.id, adoptionOf(t)?.provider]));
  const from = (rows) => new Map(rows.map((m) => [m.new, m.provider]));
  const findingOf = from(plan.map.findings), gateOf = from(plan.map.gates), milestoneOf = from(plan.map.milestones);
  const found = Object.fromEntries(providersOf(plan).map((p) => [p, { tasks: 0, findings: 0, gates: 0, milestones: 0, standing: 0, notes: 0, waits: 0, marked: 0 }]));
  const add = (p, k, n = 1) => { if (found[p]) found[p][k] += n; };
  for (const t of tasks) { if (!ENDED.includes(t.state)) add(providerOf.get(t.id), "tasks"); add(providerOf.get(t.id), "waits", waitsOf(t).ids.length); }
  for (const f of read(dir, "findings")) if (f.status === "open") add(findingOf.get(f.key), "findings");
  for (const g of read(dir, "gates")) if (!g.answer) add(gateOf.get(g.id), "gates");
  for (const p of read(dir, "milestones")) add(milestoneOf.get(p.id), "milestones");
  const parts = plan.map.standing.filter((s) => s.base || s.count || s.notes);
  (readRegular(join(dir, "standing.md")) ?? "").split(MOVED_HEADING).forEach((text, k) => {
    add(parts[k]?.provider, "standing", (text.match(/^\d+\./gm) ?? []).length);
    if (k) add(parts[k]?.provider, "notes", text.split("\n").slice(1).filter((line) => line.trim() && !/^\d+\./.test(line)).length);
  });
  for (const s of plan.sources) add(s.provider, "marked", rowsOf(sheetText(readRegular(join(s.dir, "tasks.tsv")) ?? "")).filter((r) => r.moved).length);
  const lacking = (table, maps, key = "id") => {
    const have = new Set(read(dir, table).map((r) => r[key]));
    return maps.filter((m) => !have.has(m.new)).map((m) => visible(`${m.new} (was ${title(m.provider)} ${m.old})`));
  };
  const missing = [...lacking("tasks", plan.map.tasks.filter((m) => !m.adopted)), ...lacking("findings", plan.map.findings, "key"), ...lacking("gates", plan.map.gates), ...lacking("milestones", plan.map.milestones)];
  return { found, missing };
}
const lostName = (file) => {
  let n = 1;
  while (lstatSync(`${file}.lost-${n}`, { throwIfNoEntry: false })) n++;
  return `${file}.lost-${n}`;
};
const list = (s) => (s ? s.split(",").map((x) => x.trim()).filter(Boolean) : []);
const builds = (task) => list(task.route).includes("build");

const TESTS_ON_MAC = "This project's full tests run on the Mac, not on GitHub (the owner's setting). There, a saved full pass of the exact commit stands for CI.";
const ORDER = /^(\d+)\. /, RETIRED = /^\d+\. \[retired /, CHIEF_ONLY = /^\d+\. (?:\[retired [^\]]*\] )?\[chief only\] /;
const FOR = /^\d+\. (?:\[retired [^\]]*\] )?\[(?:chief only|for: ([a-z, -]+))\] /;
const ORDER_ROLES = ["chief", ...ROLES];
const readersOf = (line) => { const m = FOR.exec(line); return m && (m[1] ? m[1].split(", ") : ["chief"]); };
const orderRoles = (text) => {
  const roles = list(text);
  const odd = roles.filter((r) => !ORDER_ROLES.includes(r));
  if (!roles.length || odd.length) refuse(`--for takes the roles that the order is for, comma separated, from: ${ORDER_ROLES.join(", ")}${odd.length ? `; not ${odd.map(visible).join(", ")}` : ""}. Nothing changed.`);
  return [...new Set(roles)];
};

function ordersFor(text, chief, role) {
  if (role !== undefined && !ORDER_ROLES.includes(role)) refuse(`--role takes one role, from: ${ORDER_ROLES.join(", ")}. Nothing changed.`);
  const reader = chief ? "chief" : role;
  let hide = false, gap = [], retired = 0, chiefs = 0, others = 0;
  const kept = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) { gap.push(line); continue; }
    if (ORDER.test(line)) {
      const old = RETIRED.test(line), readers = old ? null : readersOf(line);
      const onlyChief = readers?.length === 1 && readers[0] === "chief";
      const mine = !readers || chief || (reader === undefined ? !onlyChief : readers.includes(reader));
      hide = old || !mine;
      retired += old;
      chiefs += !old && !mine && onlyChief;
      others += !old && !mine && !onlyChief;
    } else if (line.startsWith("#") || (gap.length && !/^\s/.test(line))) hide = false;
    else if (hide) gap = [];
    if (!hide) kept.push(...gap.splice(0), line);
  }
  const hidden = [retired && `${retired} retired`, chiefs && `${chiefs} for the chief only`, others && `${others} for other roles`].filter(Boolean);
  return hidden.length ? `${kept.join("\n").trimEnd()}\n\nNot shown: ${hidden.join(" and ")} (sage standing --all prints every order).` : text;
}

function markOrder(dir, text, sub, n, more, why) {
  if (more.length || !/^[1-9]\d*$/.test(n ?? "")) refuse(`standing ${sub} takes one order number, for example: sage standing ${sub} 12${sub === "retire" ? ' --why "<reason>"' : ""}. Nothing changed.`);
  const lines = text.split("\n"), at = lines.findIndex((line) => line.match(ORDER)?.[1] === n);
  if (at < 0) refuse(`the standing orders have no order ${n}. Nothing changed.`);
  if (RETIRED.test(lines[at])) refuse(`standing order ${n} is retired already: ${lines[at].slice(0, lines[at].indexOf("]") + 1).replace(ORDER, "")}. Nothing changed.`);
  if (sub === "chief" && CHIEF_ONLY.test(lines[at])) return `standing order ${n} is for the chief only already. Nothing changed.`;
  const mark = sub === "retire" ? `[retired ${localTime(now()).date}: ${need(cell(why), '--why "<reason>"').replaceAll("]", ")")}]` : "[chief only]";
  lines[at] = lines[at].replace(ORDER, () => `${n}. ${mark} `);
  put(join(dir, "standing.md"), `${lines.join("\n")}\n`);
  return sub === "retire" ? `standing order ${n} retired: agents and the chief no longer read it; sage standing --all prints it with its reason` : `standing order ${n} is for the chief only: sage standing --chief <your C id> prints it, and the agents' read does not`;
}

function parse(cmd, args) {
  const gone = GONE.find((name) => name === cmd || name === `${cmd} ${args[0]}`);
  if (gone) refuse(`${gone} is gone: a session that is free takes a free task with sage pickup <T>, and any task on the owner's word with sage pickup <T> --why "<the owner's words>". Nothing changed.`);
  const pos = [];
  const opt = Object.create(null);
  const spaced = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a.startsWith("--")) pos.push(a);
    else {
      const eq = a.includes("=");
      const o = a.slice(2, eq ? a.indexOf("=") : undefined);
      const flag = !eq && ((cmd === "link" && o === "separate") || (cmd === "move" && o === "preview") || (cmd === "worktrees" && o === "yes") || (cmd === "standing" && o === "all") || (cmd === "merge-check" && o === "ready") || (cmd === "gate" && o === "hold"));
      const v = flag ? true : eq ? a.slice(a.indexOf("=") + 1) : args[++i];
      if (!eq && !flag) spaced.push(o);
      if (o in opt) refuse(`--${o} is given twice. Give it once${o === "accept-loss" ? `, with the tables joined by a comma: --accept-loss ${opt[o]},${v}` : ""}.`);
      opt[o] = v;
    }
  }
  const name = OPTIONS[`${cmd} ${pos[0]}`] ? `${cmd} ${pos[0]}` : cmd;
  const takes = [...(OPTIONS[name] ?? []), "project"], actor = ["chief", "lead"];
  for (const o of Object.keys(opt)) if (![...takes, ...actor].includes(o)) refuse(`${name} takes no --${o}. Its options: ${takes.map((t) => `--${t}`).join(", ")}.`);
  for (const o of spaced) {
    const v = opt[o];
    if (v === undefined || (v.startsWith("--") && [...takes, ...actor].includes(v.slice(2).split("=")[0]))) refuse(`--${o} needs a value. A value that starts with -- goes after =: --${o}=<value>.`);
  }
  return { pos, opt };
}

const HELP = ["help", "--help"];
function stateForm([cmd, ...args]) {
  if (HELP.includes(cmd)) return formOf(cmd);
  if (!COMMANDS.includes(cmd)) return undefined;
  try {
    const { pos, opt } = parse(cmd, args);
    return { ...formOf(cmd, pos, opt), opt };
  } catch { return undefined; }
}
const readsOnly = (argv) => stateForm(argv)?.kind === "read";

const need = (value, what) => value || refuse(`missing ${what}`);
const shell = (word) => (/^[\w./-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`);

const notHeld = (task, what) => task.state === "held" && refuse(`${task.id} is held, so it takes no ${what}: only the sage moves a held task (sage task ${task.id} set state=building or briefed), then ${what} again.`);

const WAIT_ROLES = ["lead", "implementer", "investigate", "arena-judge"];
const WAITS_MAX = 20;
const flat = (text) => cell(String(text ?? "").replace(BREAKS, " ")).replace(/ {2,}/g, " ");
const oneLine = (text) => flat(text) || "(no title)";
const readsAsBreakdown = (question) => /^approve (?:milestone|program)\b/.test(looks(question).replace(/^[^\p{L}\p{N}]+/u, ""));
const PROPOSE = "milestone propose";
const unanswered = (milestone) => ["proposed", "changing"].includes(milestone?.state);
const graphOf = (dir) => waitGraph(...["tasks", "milestones", "gates", "decisions"].map((t) => read(dir, t)));
const ODD = "the waits cell has text that is not a task id";
const breakdownOf = (milestone) => `the breakdown of ${milestone.id} (${{ proposed: `open, gate ${milestone.gate}`, changing: `changes asked, gate ${milestone.gate}`, dropped: `dropped, gate ${milestone.gate}` }[milestone.state] ?? lostClause(milestone)})`;
const waitList = (open) => open.map(({ id, state, odd, pilot, milestone, loop }) => (odd ? ODD : milestone ? breakdownOf(milestone) : `${id} (${state ?? "not in the logbook"}${pilot ? `, the pilot of ${pilot}` : ""}${loop ? ", in a loop of waits, never met" : dead(state) ? ", never met" : ""})`)).join(", ");
const until = (open) => {
  const milestone = open.find((w) => w.milestone)?.milestone;
  return [open.some((w) => !w.milestone) && `each ${milestone ? "task" : "of them"} is merged or concluded`, unanswered(milestone) && `the owner approves the breakdown of ${milestone.id}`].filter(Boolean).join(", and ");
};
const waitFix = (task, open) => {
  const gone = open.filter(({ state, odd, pilot, milestone }) => !odd && !pilot && !milestone && dead(state)).map(({ id }) => id);
  const pilot = open.find(({ state, pilot }) => pilot && dead(state));
  const milestone = open.find((w) => w.milestone)?.milestone;
  const how = `sage task ${task.id} set waits=<ids>, or waits= to clear it`;
  const out = `take ${task.id} out of it (sage task ${task.id} set milestone=none), or ask the owner.`;
  return [
    gone.length ? ` ${gone.join(", ")} ${gone.length === 1 ? "is" : "are"} abandoned or not in the logbook, so ${gone.length === 1 ? "that wait is" : "those waits are"} never met: remove or change the wait (${how}), or ask the owner.` : "",
    pilot ? ` ${pilot.id}, the pilot of ${pilot.pilot}, is abandoned or not in the logbook, so no other task of ${pilot.pilot} builds: propose a new pilot (sage milestone propose ${pilot.pilot} --pilot <T>), or ${out}` : "",
    !milestone ? "" : {
      proposed: ` No task of ${milestone.id} builds before the owner approves its breakdown: ask the owner to answer gate ${milestone.gate}.`,
      changing: ` The owner asked for changes to the breakdown of ${milestone.id}: propose it again (sage milestone propose ${milestone.id}, with --name, --goal or --pilot when they change), and the owner answers the new gate.`,
      dropped: ` The owner dropped ${milestone.id}, so its breakdown is never approved: ${out}`,
    }[milestone.state] ?? ` The breakdown of ${milestone.id} is never approved: ${milestone.pilot === task.id ? `propose it again (sage milestone propose ${milestone.id}), or ask the owner.` : out}`,
    open.some(({ odd }) => odd) ? ` A hand edit put that text there: set the waits again (${how}).` : "",
  ].join("");
};
const waitsMet = (task, graph, what) => {
  const open = unmetWaits(task, graph);
  if (!open.length) return;
  const end = { "move to merged": "merged", "move to concluded": "concluded" }[what], when = until(open);
  const after = `${when ? `: ${end ? `it moves to ${end}` : "it starts"} after ${when}.` : "."}${end ? "" : " Its design and PE may run."}`;
  refuse(`${task.id} waits for ${waitList(open)}, so it takes no ${what}${after}${waitFix(task, open)}`);
};
const shownOf = (dir, tasks) => {
  const gates = read(dir, "gates");
  return shownGraph(waitGraph(tasks, read(dir, "milestones"), gates, read(dir, "decisions")), gates);
};
const shownOpen = (task, graph) => shownWaits(task, graph).filter(({ state }) => !MET.includes(state));
const waitsText = (task, graph) => {
  const all = shownWaits(task, graph), open = shownOpen(task, graph);
  if (!all.length) return "";
  return ` · waits ${waitList(all)} · ${open.length ? `unmet ${open.map(({ id, odd, milestone }) => (odd ? "the odd text" : milestone ? `the breakdown of ${milestone.id}` : id)).join(", ")}` : "all met"}`;
};
function waitsValue(task, value, tasks) {
  const ids = value === "none" ? [] : waitWords(value);
  const nothing = " Nothing changed.";
  const odd = ids.find((id) => !TASK_ID.test(id));
  if (odd !== undefined) refuse(`waits takes task ids such as T7, separated by commas or spaces, or none to clear it; not "${visible(odd)}".${nothing}`);
  const twice = ids.find((id, i) => ids.indexOf(id) !== i);
  if (twice) refuse(`waits names ${twice} twice: give each task once.${nothing}`);
  if (ids.includes(task.id)) refuse(`${task.id} cannot wait for itself.${nothing}`);
  if (ids.length > WAITS_MAX) refuse(`waits names ${ids.length} tasks, more than the ${WAITS_MAX} that a task may wait for. Split the task, or wait for fewer.${nothing}`);
  const known = byIds(tasks);
  const lost = ids.find((id) => !known.has(id));
  if (lost) refuse(`no task ${lost} in this logbook: a task waits only for a task of its own logbook.${nothing}`);
  return ids.join(",");
}
const edgesOf = (task, milestones) => {
  const pilot = milestones.get(task?.milestone)?.pilot;
  return [...waitsOf(task).ids, ...(pilot && pilot !== task.id ? [pilot] : [])];
};
function noLoop(task, { byId, milestones }, { own = false, oldPilot } = {}) {
  const of = (id) => (id === task.id ? task : byId.get(id));
  const seen = new Set();
  const back = (id, path) => {
    if (id === task.id) return path;
    if (seen.has(id)) return undefined;
    seen.add(id);
    for (const n of edgesOf(of(id), milestones)) {
      const found = back(n, [...path, n]);
      if (found) return found;
    }
    return undefined;
  };
  for (const id of edgesOf(task, milestones)) {
    const loop = back(id, [task.id, id]);
    if (!loop) continue;
    const [from, to] = loop.slice(1).map((b, i) => [loop[i], b]).find(([a, b]) => !waitsOf(of(a)).ids.includes(b)) ?? [];
    const pilot = from ? ` ${from} waits for ${to} as the pilot of ${of(from).milestone}: each task of a milestone waits for its pilot.` : "";
    const written = loop.slice(1).map((b, i) => [loop[i], b]).filter(([a, b]) => !(own && a === task.id) && waitsOf(of(a)).ids.includes(b));
    const clear = ([a, b]) => `${a} waits for ${b === oldPilot ? `the old pilot ${b}` : b}: clear that wait first (sage task ${a} set waits=${waitsOf(of(a)).ids.filter((x) => x !== b).join(",") || "none"})`;
    const fix = written.length ? ` ${written.map(clear).join("; or ")}.` : ` Give ${task.id} other waits.`;
    refuse(`these waits make a loop: ${loop.join(", ")}.${pilot} A loop never ends, so sage refuses it.${fix} Nothing changed.`);
  }
}
const waitsDecision = (task, was, at, why) => {
  if (was === (task.waits ?? "")) return [];
  const { ids, odd } = waitsOf({ waits: was });
  return [{ at, task: task.id, decision: `waits ${[...ids, ...(odd ? ["(text that is not a task id)"] : [])].join(",") || "none"} → ${task.waits || "none"}`, why }];
};
const notStarted = (task, pid, runs, when = "the owner approves its breakdown") => {
  const run = runs.find((r) => r.task === task.id && LIVE.includes(r.status) && WAIT_ROLES.includes(r.role));
  if (run || !["framed", "briefed"].includes(task.state)) refuse(`${task.id} ${run ? `has ${run.id} (${run.role}) ${run.status}` : `is ${task.state}`}, so it joins ${pid} only after ${when}: before that, a task joins only while it is framed or briefed, with no lead, implementer, investigate or arena-judge run that runs. Nothing changed.`);
};
function milestoneValue(task, value, { milestones, byId, renamed }, runs = []) {
  const id = value === "none" ? "" : (renamed.get(value) ?? value);
  const nothing = " Nothing changed.";
  if (id === (task.milestone ?? "")) return id;
  if (ENDED.includes(task.state)) refuse(`${task.id} is ${task.state}: an ended task joins no milestone and leaves none, so its milestone keeps it in its count.${nothing}`);
  const was = milestones.get(task.milestone);
  if (was?.pilot === task.id && was.state !== "dropped") refuse(`${task.id} is the pilot of ${was.id}, so it stays in ${was.id}: propose a new pilot first (sage milestone propose ${was.id} --pilot <T>).${nothing}`);
  if (unanswered(was)) refuse(`${task.id} is in ${was.id}, and the owner has not approved or dropped its breakdown (gate ${was.gate}), so ${task.id} stays in it. To leave ${task.id} out, propose ${was.id} again after a change answer, with --tasks that do not name it.${nothing}`);
  if (!id) return "";
  if (!MILESTONE_ID.test(id)) refuse(`milestone takes a milestone id such as M1, or none to take the task out; not "${visible(id)}".${nothing}`);
  const milestone = milestones.get(id) ?? missing(`milestone ${id}`, [...milestones.keys()]);
  if (milestone.state === "dropped") refuse(`the owner dropped ${id} (gate ${milestone.gate}), so it takes no task. Propose a new milestone (sage milestone propose --name <name> --goal <goal> --pilot <T> --tasks <T,T>).${nothing}`);
  if (milestone.state === "proposed") refuse(`the breakdown gate ${milestone.gate} of ${id} is open, and its question does not name ${task.id}, so no task joins ${id} before the owner answers it. Ask the owner to answer change, then propose ${id} again with --tasks that name ${task.id}.${nothing}`);
  if (milestone.state !== "active") notStarted(task, id, runs);
  else if (!MET.includes(byId.get(milestone.pilot)?.state)) notStarted(task, id, runs, `its pilot ${milestone.pilot} is merged or concluded`);
  return id;
}
const milestoneDecision = (task, was, at, why, { milestones }) => {
  if (was === (task.milestone ?? "")) return { rows: [], note: "" };
  const after = [[was, "leaves"], [task.milestone, "joins"]].filter(([p]) => p && milestones.get(p)?.state === "active").map(([p, verb]) => ` · ${verb} ${p} after the owner approved its breakdown: no new gate, so tell the owner`).join("");
  return { rows: [{ at, task: task.id, decision: `milestone ${was || "none"} → ${task.milestone || "none"}`, why: `${why}${after ? "; after the breakdown approval" : ""}` }], note: after };
};

const keptRelease = (task, m, at) => {
  const was = task.release ?? "", to = m?.release ?? "";
  if (!m || to === was) return [];
  task.release = to;
  return [{ at, task: task.id, decision: `release ${was || "none"} → ${to || "none"}`, why: `${task.id} left milestone ${m.id}, and keeps its release` }];
};

function releaseValue(value, releases, who) {
  if (value === "" || releaseKey(value) === "none") return "";
  if (value.includes(",")) refuse(`${who} is in at most one release: name one release, not ${visible(value)}. Nothing changed.`);
  const release = releases.find((r) => releaseKey(r.name) === releaseKey(value));
  return release?.name ?? refuse(`no release ${visible(value)}. ${releases.length ? `The releases: ${releases.map((r) => visible(r.name)).join(", ")}.` : "There is none yet."} To add a release: sage release add --name "<name>". Nothing changed.`);
}

const autopilotOf = (dir, chief, env, turn) => {
  const row = chief === undefined ? undefined : chiefs(dir).find((r) => r.id === chief);
  return row?.provider === provider && autopilot(row.native, env, turn) === true;
};
const extraOf = (task) => (/^\d+$/.test(task.extra ?? "") && Number.isSafeInteger(Number(task.extra)) ? Number(task.extra) : 0);

const holdLimit = (task, max) => ({ spent: Number(task.round), limit: max + extraOf(task) });
const holdQuestion = (task, max, { spent, limit } = holdLimit(task, max)) => `${task.id} is held after ${spent} repair round${spent === 1 ? "" : "s"} (limit ${limit}). What next?`;
const holdAsk = (task) => `sage gate add ${task.id} --hold --recommend <n> --message <file>`;
const spendHolds = (task, gates) => {
  task.approvals = [...new Set([...(task.approvals ?? "").split(","), ...gates.filter((g) => g.kind === HOLD_GATE && g.task === task.id).map((g) => g.id)].filter(Boolean))].join(",");
};

function repairApproval(task, approval, facts) {
  const max = facts.maxRounds, { spent, limit } = holdLimit(task, max);
  const gates = facts.gates.filter(g => g.id === approval);
  if (!/^G[1-9]\d*$/.test(approval ?? "") || gates.length !== 1 || !asksHold(gates[0], task) || gates[0].answer !== HOLD_OPTIONS[1]
    || !Number.isSafeInteger(max) || max < 1 || max > 10
    || !Number.isSafeInteger(spent) || spent < 0 || !Number.isSafeInteger(Math.max(spent, limit) + 1)) {
    refuse(`${task.id} needs the owner's answer "${HOLD_OPTIONS[1]}" to its hold question: ${holdAsk(task)}. After that answer, resume with state=building or state=briefed and approval=<G>. The answer "${HOLD_OPTIONS[0]}" moves ${task.id} by itself, and "${HOLD_OPTIONS[2]}" keeps it held. Nothing changed.`);
  }
  return Math.max(spent, limit) + 1 - max;
}

function holdGate(dir, id, opt, env) {
  if (![true, "true"].includes(opt.hold)) refuse("--hold takes no value. Nothing changed.");
  if (opt.question !== undefined || opt.options !== undefined || opt.design !== undefined) refuse("--hold asks the hold question of a round hold, so the state tool writes its question and its options: give no --question, --options or --design. Nothing changed.");
  const { task } = taskOf(dir, need(id, "the task id"));
  if (!heldByRound(task)) refuse(`${task.id} is ${task.state}${task.state === "held" ? " by the chief" : ""}, not held by its repair rounds, so it has no hold question. Nothing changed.`);
  return holdQuestion(task, config(env, dir).max_rounds);
}

function holdOutcome(dir, gates, g, answer, project, env) {
  if (g.kind !== HOLD_GATE || answer !== HOLD_OPTIONS[0]) return undefined;
  const tasks = read(dir, "tasks"), task = tasks.find((t) => t.id === g.task);
  if (!asksHold(g, task)) return `${g.task} stays ${task?.state ?? "unknown"}: ${g.id} is not the question of its round hold now`;
  const tip = task.branch && branchTip(project, task.branch, env);
  const to = tip && !blockingOf(read(dir, "findings"), task.id).length && logbookView(project, env).cleanCycles(task.id, tip) !== 0 ? "verifying" : "reviewing";
  Object.assign(task, { state: to, hold: "" });
  spendHolds(task, gates);
  write(dir, "tasks", tasks);
  return `${task.id} held → ${to}: no repair round`;
}

const missing = (what, ids) => refuse(`no ${what}. ${ids.length ? `The latest: ${ids.slice(-10).join(", ")}.` : "There is none yet."}`);

const LOW_ENDS = "A low finding ends with its task: it stays open as a record and never blocks a merge.";
const roundKeys = (task) => String(task.keys ?? "").split(",").filter(Boolean);
const inThisRound = (task, f) => roundKeys(task).includes(f.key) && (Number(f.round) < Number(task.round) || joinedRound(task, f));
function repairIn(task, mine, { all = mine, next = "a" } = {}) {
  if (ENDED.includes(task.state)) return `a task that has not ended (${task.id} is ${task.state}: push a new commit, and record its verdicts only there)`;
  const toReviewing = `sage task ${task.id} set state=reviewing`, cycle = "run the next cycle on that commit";
  const start = {
    reviewing: [], verifying: [], building: [`run ${toReviewing}`],
    repairing: [`commit the repair of round ${task.round}`, "wait for CI to pass on that commit", `run ${toReviewing}`, cycle],
    verified: [`the chief runs ${toReviewing}`], "pr-ready": [`the chief runs ${toReviewing}`],
  }[task.state] ?? [`the chief brings ${task.id} from ${task.state} to reviewing`];
  const waits = task.state !== "repairing" && all.some((f) => inThisRound(task, f)) ? [`commit the repair of round ${task.round} if the branch does not have it`, cycle] : [];
  const now = mine.every((f) => inThisRound(task, f)), byHand = mine.filter((f) => inThisRound(task, f) && !Object.hasOwn(BACKS, f.source)).map((f) => `sage finding close ${task.id} ${f.key}`);
  return `${now ? "this" : next} round (${[...start, ...waits, ...byHand, ...(now ? [] : [`sage round ${task.id}`])].join(", then ")})`;
}

function unseenRepair(view, task, all, added, tip) {
  const open = all.filter((f) => roundKeys(task).includes(f.key) && f.status === "open" && f.severity !== "low"), rows = view.verdicts(task.id).filter((r) => r.sha && !LINT_KINDS.includes(r.kind));
  if (!tip || !open.length || !rows.some((r) => r.sha !== tip) || added.some((f) => task.state === "repairing" || isCiFailure(view, f))) return "";
  const reviewed = open.filter((f) => f.source !== "checks"), confirms = reviewed.map((f) => BACKS[f.source]?.[0]);
  const looked = (r) => (REVIEWED.includes(r.kind) ? !CLEAN.includes(r.kind) || !confirms.length || confirms.includes(undefined) || confirms.includes(r.kind) : r.kind === "checks-fail");
  if (rows.some((r) => looked(r) && (r.sha === tip || String(view.row(r.run)?.round) === String(task.round)))) return "";
  const waits = blockingOf(all, task.id).filter((f) => !f.triage).map((f) => f.key), roles = [...new Set(reviewed.map((f) => f.source))].sort();
  const steps = ["wait for CI to pass on this head", ...open.filter((f) => f.source === "checks").map((f) => `sage finding close ${task.id} ${f.key}`), ...(task.state === "repairing" ? [`sage task ${task.id} set state=reviewing`] : []),
    ...(waits.length ? [`triage ${waits.join(", ")}`] : []), `run the cycle on this head${roles.length ? `, with ${roles.join(",")} in it` : ""}`];
  return `the repair of round ${task.round} is on ${task.id}'s branch (${tip.slice(0, 7)}), and no review has looked at it for ${open.map((f) => f.key).join(",")} yet, so it needs no new round. Next: ${steps.join(", then ")}. Nothing changed.`;
}

const NAME_RULE = `A task's name is 1 to 4 words of at most ${TASK_NAME_MAX} characters, such as "Board names", and no other open task has it.`;
function taskNameOf(value, tasks, self) {
  if (value === undefined) refuse(`task add needs --name "<name>". ${NAME_RULE} Nothing changed.`);
  const name = String(value).normalize("NFC"), why = taskNameProblem(name), twin = !why && taskNameTwin(name, tasks, self);
  if (why || twin) refuse(`the name "${visible(name)}" ${why ?? `is the name of ${twin.id} already (case and width do not count): give each open task its own name`}. ${NAME_RULE} Nothing changed.`);
  return name;
}

function nameTasks(dir, file, chief, env) {
  let text;
  const path = resolve(file);
  try { text = readRegular(path, { link: false, max: 1 << 20 }); } catch { text = undefined; }
  if (text === undefined) refuse(`${visible(path)} is not a text file of at most 1 MiB that sage can read${isAbsolute(file) ? "" : ` (sage looked for ${visible(file)} in the folder ${visible(process.cwd())}): give the file's absolute path`}. Nothing changed.`);
  const tasks = read(dir, "tasks"), byId = new Map(tasks.map((t) => [t.id, t])), lines = new Map(), bad = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim(), at = `line ${i + 1}`, [, id, given] = /^(\S+)\s+(.+)$/u.exec(line) ?? [];
    if (!line) return;
    if (!id) return bad.push(`${at}: give a task id, a space and its name, such as T12 Board names`);
    const task = byId.get(id), name = given.normalize("NFC"), why = task && taskNameProblem(name), bar = task && chief !== undefined && ownerBar(dir, task, chief, env);
    if (!task) bad.push(`${at}: this logbook has no task ${visible(id)}`);
    else if (lines.has(id)) bad.push(`${at}: ${id} is on ${lines.get(id).at} too: give each task once`);
    else if (why || bar) bad.push(`${at}: ${why ? `the name "${visible(name)}" of ${id} ${why}` : bar}`);
    else lines.set(id, { at, name });
  });
  if (!bad.length && !lines.size) refuse(`${visible(file)} names no task: give one task id and its name on each line, such as T12 Board names. Nothing changed.`);
  const after = tasks.map((t) => (lines.has(t.id) ? { ...t, name: lines.get(t.id).name } : t));
  for (const [id, { at, name }] of lines) {
    const twin = taskNameTwin(name, after, id);
    if (twin) bad.push(`${at}: the name "${visible(name)}" of ${id} is the name of ${twin.id}${lines.has(twin.id) ? ` on ${lines.get(twin.id).at}` : ""} too: give each open task its own name`);
  }
  if (bad.length) refuse(`${visible(file)} has ${bad.length} bad line${bad.length === 1 ? "" : "s"}, so no task changed:\n${bad.map((b) => `  ${b}`).join("\n")}\n${NAME_RULE} Fix the file and run it again.`);
  const renamed = [...lines].filter(([id, { name }]) => byId.get(id).name !== name), same = lines.size - renamed.length;
  if (!renamed.length) return `nothing changed: each of the ${lines.size} task${lines.size === 1 ? "" : "s"} in ${visible(file)} has that name already.`;
  const at = now();
  write(dir, "tasks", after);
  write(dir, "decisions", [...read(dir, "decisions"), ...renamed.map(([id, { name }]) => ({ at, task: id, decision: `name ${byId.get(id).name || "none"} → ${name}`, why: "task names" }))]);
  return `${renamed.length} task${renamed.length === 1 ? "" : "s"} named: ${renamed.map(([id]) => id).join(", ")}${same ? ` · ${same} had that name already` : ""}. Each change has a decision row.`;
}

function taskOf(dir, id) {
  const tasks = read(dir, "tasks");
  const task = tasks.find((t) => t.id === id) ?? missing(`task ${id}`, tasks.map((t) => t.id));
  return { tasks, task };
}

const rebriefEnd = run => `${run.id} blocked: ${run.task} went back to briefed`;

function planTaskChanges(before, id, changes, at, facts) {
  const { tasks, runs, decisions } = structuredClone(before);
  const matches = tasks.filter(row => row.id === id);
  if (matches.length !== 1) refuse("The task is missing or ambiguous.");
  let note = "";
  const task = matches[0], stateNow = task.state, decided = [], graph = waitGraph(tasks, facts.milestones, facts.gates, decisions), had = prsOf(task, decisions, facts.ledger);
  const approvals = changes.filter(kv => kv.startsWith("approval="));
  const states = changes.filter(kv => kv.startsWith("state="));
  if (states.length > 1) refuse(`${task.id} takes one state= in each command: name the state that it should reach, and the state tool walks the steps on the way. Nothing changed.`);
  const resume = task.state === "held" && task.hold === "round" && states.some(kv => kv !== "state=abandoned" && kv !== "state=held");
  let same = false, skipped = false, walked = [], reasoned = changes.some((kv) => kv === "state=abandoned" || ROUTE_CHANGE.test(kv));
  const step = (was, v) => {
    task.state = v;
    const late = was === "briefed" && v === "building" && lateDesign(task, [...decisions, ...decided], facts.gates);
    if (late || (was === "framed" && v === "briefed" && list(task.route).includes("design"))) {
      if (!facts.reason) refuse(`${task.id}'s route has a design step, and ${was} → ${v} skips it. Give the reason: sage task ${task.id} set state=${states[0].slice(6)} --why "<reason>", or ${late ? `run the design first: sage task ${task.id} set state=designing --why "<reason>"` : `walk to the owner's design approval: sage task ${task.id} set state=awaiting-you`}. Nothing changed.`);
      skipped = true;
    }
    if (was === "awaiting-you" && v === "briefed" && !designApproved(facts.gates, task.id)) refuse(`${task.id} moves from awaiting-you to briefed only on the owner's approval of its design. Ask it with a design question: sage gate add ${task.id} --design <the design's page or folder in the task's pages folder> --question "<q>" --recommend 1 --message <file>. The owner's Approve, or Approve with your words, moves ${task.id} to briefed; New version moves it to designing. Nothing changed.`);
    if (["building", "merged", "concluded"].includes(v)) waitsMet(task, graph, `move to ${v}`);
    if (was === "held" && task.hold === "round" && v !== "abandoned") {
      task.extra = String(allowance);
      const approval = approvals[0].slice(9);
      spendHolds(task, facts.gates);
      const decision = `held → ${v}: one more repair round (${approval})`;
      if (!decisions.some(row => row.task === task.id && row.decision === decision)) decided.push({ at, task: task.id, decision, why: "owner approval" });
    }
    if (was === "held" || v === "held") task.hold = "";
    if (was === "replan") task.keys = "";
    if (v === "briefed" && earlier(v, was)) {
      for (const r of runs.filter((r) => r.task === task.id && r.role === "lead" && LIVE.includes(r.status))) {
        Object.assign(r, { status: "blocked", ended: at });
        decided.push({ at, task: task.id, decision: rebriefEnd(r), why: "a re-plan: a new lead starts with the new brief" });
      }
    }
    const build = builds(task);
    if (v === "concluded" && task.size === "fix" && task.pr) refuse(`${task.id} has PR ${task.pr}, so it ends at verified. A fix ends at concluded only with no pull request: when no change of the code is the answer and PR ${task.pr} is closed, clear it first with sage task ${task.id} set pr=. Nothing changed.`);
    if ((v === "verified" && !build) || (v === "concluded" && build && task.size !== "fix")) refuse(`${task.id} ${build ? "has a build block, so it ends at verified" : "has no build block, so it ends at concluded"}`);
    if (v === "verifying" || v === "concluded") {
      const open = blockingOf(facts.findings, task.id);
      if (open.length) refuse(`${task.id} has open findings: ${open.map((f) => `${f.key} (${f.triage || "not triaged"})`).join(", ")}. Close or dismiss each one first.`);
    }
    if (v === "concluded" && facts.ledger.filter((r) => r.task === task.id).at(-1)?.kind !== "evidence-clean") {
      refuse(`${task.id} needs a clean evidence review as its latest verdict: sage verdict ${task.id} --kind evidence-clean --run <R>${build ? " --sha <the full SHA of the commit that it checked>" : ""}`);
    }
    if (v === "verified") {
      const rows = facts.ledger.filter((r) => r.task === task.id);
      const tip = task.branch && branchTip(facts.project, task.branch, facts.env);
      const head = tip || rows.at(-1)?.sha || refuse(`${task.id} has no verdicts yet`);
      const dir = storeDir(facts.project, facts.env), checkout = tip ? branchCheckout(dir, facts.project, task.branch, facts.env) : undefined;
      const carry = carryOver(checkout, task, head, rows);
      const r = judge(dir, { ...task, state: stateNow }, facts.findings, [...decisions, ...decided], task.id, carry.rows, 1, { from: carry.from, docs: docsOf(dir, checkout, head), runs, gates: facts.gates, ledger: facts.ledger });
      if (!r.ok) refuse(`${task.id} is not verified on ${head.slice(0, 7)}: ${r.reason}${carry.why ? ` ${carry.why}` : ""}`);
    }
    if (["merged", "concluded", "abandoned"].includes(v)) decided.push({ at: at, task: task.id, decision: `state ${v}`, why: (v === "abandoned" && facts.why) || "task set" });
  };
  let allowance;
  if (resume || approvals.length) {
    if (approvals.length !== 1 || states.length !== 1 || !["state=building", "state=briefed"].includes(states[0])
      || task.state !== "held" || task.hold !== "round") refuse(`${task.id} needs one approval=<G> with a move from a round hold to building or briefed. Nothing changed.`);
    allowance = repairApproval(task, approvals[0].slice(9), facts);
  }
  const ofKind = (kv) => kv.startsWith("kind="), ordered = changes.some((kv) => kv.startsWith("size=")) ? [...changes.filter(ofKind), ...changes.filter((kv) => !ofKind(kv))] : changes;
  for (const kv of ordered) {
    const [k, v] = [kv.slice(0, kv.indexOf("=")), kv.slice(kv.indexOf("=") + 1)];
    if (k === "approval" || k === "page") continue;
    const adoption = adoptionOf(task);
    if (adoption && ((k === "branch" && adoption.branch !== undefined && v !== adoption.branch) || (k === "pr" && adoption.pr !== undefined && v !== adoption.pr))) refuse(`${task.id}'s adoption keeps ${[adoption.pr && `PR ${adoption.pr}`, adoption.branch && `branch ${adoption.branch}`].filter(Boolean).join(" and ")}. Nothing changed.`);
    if (k === "state") {
      if (v === "repairing") refuse("start a repair with: sage round <task>");
      if (v === task.state) { same = true; continue; }
      const { path, back } = walkOf(task, v, facts), mark = decided.length;
      for (let i = 1; i < path.length; i++) {
        try { step(path[i - 1], path[i]); } catch (error) { throw walkRefusal(error, task, path, i); }
      }
      const skip = skipped ? SKIPPED : "", route = path.join(" → ");
      const row = back ? [`back ${route}`, facts.reason] : path.length > 2 ? [`walked ${route}`, skip ? `${skip}: ${facts.reason}` : "task set"] : skip ? [skip, facts.reason] : undefined;
      if (row) decided.splice(mark, 0, { at, task: task.id, decision: row[0], why: row[1] });
      note += `${back ? ` · back from ${path[0]}` : path.length > 2 ? ` · walked ${route}` : ""}${skip ? ` · ${skip}` : ""}`;
      reasoned ||= back || skipped;
      walked = path;
    } else if (k === "pr") {
      if (!facts.merge) notHeld(task, "pr=");
      decided.push(...setPr(task, v, "task set", at));
      if (v) apartFromPilot(task, graph, [...decisions, ...decided], facts.ledger, "pr", had);
    }
    else if (k === "branch") notHeld(task, "branch="), task.branch = v && (mayName(tasks, task, branchOf(v)) ? v : refuse(`${JSON.stringify(v)} is not a branch of ${task.id}: use [<prefix>/]${task.id.toLowerCase()}[-<words>], for example sage task ${task.id} set branch=sage/${task.id.toLowerCase()}, or the branch of another task of this logbook, to share its pull request`));
    else if (k === "title") task.title = v;
    else if (k === "name") {
      const was = task.name ?? "", to = taskNameOf(v, tasks, task.id);
      if (to !== was) decided.push({ at, task: task.id, decision: `name ${was || "none"} → ${(task.name = to)}`, why: "task set" });
    }
    else if (k === "request") task.request = v === "none" ? "" : v;
    else if (k === "cause") {
      const [, id, pr] = /^(?:(T[1-9]\d*)|PR ?([1-9]\d*)|unknown|none)$/.exec(v) ?? refuse(`cause= names the merged task or pull request that let in the bug that ${task.id} fixes: T<n>, PR <n> or unknown; none clears it. Not ${JSON.stringify(v)}. Nothing changed.`);
      task.cause = id ?? (pr ? `PR ${pr}` : v === "none" ? "" : v);
    }
    else if (k === "fault") {
      const to = v === "none" ? "" : cell(v), bare = (text) => looks(text ?? "").replaceAll(" ", ""), same = (text) => bare(text) === bare(to), changed = !same(task.fault);
      task.fault = to;
      const again = changed && to && decisions.findLast((d) => d.task !== task.id && bare(d.decision) === bare(`fault ${to}`) && Date.parse(at) - Date.parse(d.at) <= FAULT_AGAIN_MS && same(tasks.find((t) => t.id === d.task)?.fault));
      if (changed) decided.push({ at, task: task.id, decision: `fault ${to || "none"}`, why: again ? `came back: ${again.task}` : "task set" });
      if (again) note += ` · came back: ${again.task} had the same fault on ${again.at.slice(0, 10)}`;
    }
    else if (k === "priority") task.priority = priorityOf(v, task);
    else if (k === "kind") {
      task.kind = tag(k, v);
      if (task.kind === "eval" && builds(task)) refuse(EVAL_BUILDS(task.id));
      if (task.size === "large" && ARENA_KINDS.includes(task.kind) && !list(task.route).includes("ux-review")) refuse(`${task.id} is large and its route has no ux-review, and a large task of kind ${task.kind} keeps its ux-review. Nothing changed.`);
    } else if (k === "drop") {
      const bar = v !== "ux-review" ? `${visible(v)} is not ux-review` : task.size !== "large" ? `${task.id} is ${task.size}` : ARENA_KINDS.includes(task.kind) ? `${task.id} is of kind ${task.kind}`
        : !list(task.route).includes("ux-review") ? `${task.id}'s route has no ux-review` : ENDED.includes(task.state) ? `${task.id} is ${task.state}` : !facts.reason ? "it has no --why" : "";
      if (bar) refuse(`drop= takes only ux-review, from a large task whose kind is not ${ARENA_KINDS.join(" or ")}, with the reason: sage task ${task.id} set drop=ux-review --why "<reason>". The size, the clean cycles and every other step stay. Here ${bar}. Nothing changed.`);
      task.route = list(task.route).filter((b) => b !== "ux-review").join(",");
      decided.push({ at, task: task.id, decision: "dropped ux-review", why: facts.reason });
    } else if (k === "add") {
      const steps = stepsToAdd(task, v, facts.reason);
      task.route = routeWith(task, task.size, steps);
      decided.push({ at, task: task.id, decision: `added ${steps.join(",")} at ${task.state}`, why: byChief(facts) });
    } else if (k === "size") {
      largerSize(task, v, facts.reason);
      const arena = arenaByDefault(v, task.kind, list(task.route));
      decided.push({ at, task: task.id, decision: `size ${task.size} → ${v}`, why: byChief(facts) }, ...(arena ? [arenaRow(at, task, facts.arena)] : []));
      Object.assign(task, { route: routeWith(task, v, arena ? ["arena"] : []), size: v });
      if (arena) note += ` · arena of ${facts.arena} by default for a large ${task.kind} task (one designer instead: abandon ${task.id}, and frame it again with --no-arena "<reason>")`;
    } else if (k === "waits") {
      const was = task.waits ?? "";
      task.waits = waitsValue(task, v, tasks);
      const milestone = graph.milestones.get(task.milestone);
      if (milestone?.state === "proposed" && task.waits !== was) refuse(`${task.id} is in ${milestone.id}, and the question of its breakdown gate ${milestone.gate} shows the waits of each task, so they do not change while the gate is open. ${milestone.id} has an open breakdown gate: ask the owner to answer change, then propose again. Nothing changed.`);
      if (task.waits && ENDED.includes(task.state)) refuse(`${task.id} is ${task.state}: an ended task waits for nothing, so it takes no new wait. waits= clears a wait. Nothing changed.`);
      noLoop(task, graph, { own: true });
      decided.push(...waitsDecision(task, was, at, "task set"));
    } else if (k === "milestone") {
      const was = task.milestone ?? "";
      task.milestone = milestoneValue(task, v, graph, runs);
      noLoop(task, graph);
      apartFromPilot(task, graph, [...decisions, ...decided], facts.ledger, "join");
      const { rows, note: joined } = milestoneDecision(task, was, at, "task set", graph);
      decided.push(...rows);
      note += joined;
      if (task.milestone && task.release) {
        decided.push({ at, task: task.id, decision: `release ${task.release} → none`, why: `${task.id} joins ${task.milestone}, and a task of a milestone is in its milestone's release` });
        note += ` · leaves the release ${oneLine(task.release)}: a task of ${task.milestone} is in the release of ${task.milestone}`;
        task.release = "";
      }
      const kept = was && !task.milestone ? keptRelease(task, graph.milestones.get(was), at) : [];
      decided.push(...kept);
      if (kept.length && task.release) note += ` · keeps the release ${oneLine(task.release)} of ${was}`;
    } else if (k === "release") {
      if (task.milestone) refuse(`${task.id} is in ${task.milestone}, and a task of a milestone is in its milestone's release. Set the release of ${task.milestone} (sage milestone ${task.milestone} set release=<name>), or take ${task.id} out of ${task.milestone} first (sage task ${task.id} set milestone=none). Nothing changed.`);
      const was = task.release ?? "", to = releaseValue(v, facts.releases, task.id);
      if (to !== was) {
        task.release = to;
        decided.push({ at, task: task.id, decision: `release ${was || "none"} → ${to || "none"}`, why: "task set" });
      }
    } else if (k === "offer") {
      const was = task.offer ?? "", to = v === "none" ? "" : v;
      if (to && !SIDES.includes(to)) refuse(`offer= names the one side that takes ${task.id}, when the owner says so: ${SIDES.join(" or ")}; none clears it. Not "${visible(v)}". Nothing changed.`);
      if (to !== was) {
        task.offer = to;
        decided.push({ at, task: task.id, decision: `offer ${was || "none"} → ${to || "none"}`, why: "task set" });
      }
    } else refuse(`task set takes state=, branch=, pr=, title=, name=, request=, cause=, fault=, priority=, kind=, waits=, milestone=, release=, offer=, add=, size=, drop=, approval= or page=`);
  }
  for (let i = 1; i < walked.length; i++) {
    const bar = moveBar(walked[i], task, runs);
    if (bar) throw walkRefusal(new Refusal(bar), task, walked, i);
  }
  if (facts.reason && !reasoned && !facts.merge) refuse(whyBar(task.id));
  return { task, tasks, runs, decisions: [...decisions, ...decided], note, same, walked, reasoned };
}

const unchecked = (why) => `${OUTSIDE_MERGE}${why} Sage did not check this merge.`;
function mergeFacts(dir, project, was, pr, pull, reads, env) {
  const { id, branch, state } = was;
  let checkout = project;
  try { checkout = branchCheckout(dir, project, branch, env); } catch (error) { if (!(error instanceof Refusal)) throw error; }
  let main;
  try { if (pull.commit !== pull.head) main = git(["-C", checkout, "rev-parse", "--verify", "--quiet", "--end-of-options", `${pull.commit}^1`], env).trim(); } catch {}
  const view = logbookView(project, env), n = view.cleanCycles(id, pull.head, checkout, main);
  const checked = view.prTasks(pr).has(id) && assessMerge(pull.head, env, { pr, head: pull.ref, project: checkout, readOnly: true, mergedInto: main, mergedAt: pull.merged, reads }).ok;
  const why = `PR ${pr} was merged on GitHub by ${pull.by ? cell(pull.by) : "an account that GitHub does not name"} at ${pull.merged}, as merge commit ${pull.commit} of head ${pull.head}. ${id} was ${state}, and ${n === null ? "its route needs no review of that head" : `sage has ${n} clean cycle${n === 1 ? "" : "s"} for that head`}.`;
  return { checked, why };
}
function tellMerge(plan, row, text, facts) {
  row.why = text;
  const { task } = plan, asked = facts.gates.filter((g) => g.task === task.id && !g.answer && !pendingOf(g) && endedByMerge(g, task, [row])).map((g) => g.id);
  const open = blockingOf(facts.findings, task.id), medium = open.find((f) => f.severity === "medium");
  plan.note += ` · ${text}${asked.length ? ` · no longer asked, and kept as not answered: ${asked.join(", ")}` : ""}${open.length ? ` · still open: ${open.map((f) => `${f.key} (${f.severity})`).join(", ")}` : ""}`
    + `${medium ? `. Move a medium one into another task: sage finding move ${task.id} ${medium.key} --into <T>` : ""}${open.some((f) => f.severity === "high") ? `. A high one does not move: frame its fix as a new task` : ""}`;
}
function usualMerge(dir, project, was, plan, gh, facts, env) {
  const { pr } = plan.task;
  let pull, unread = false;
  const reads = (...args) => { try { return gh(...args); } catch (error) { unread = true; throw error; } };
  try { pull = pr && pullMerge(reads, pr); } catch {}
  if (!pull?.merged) return plan;
  const { checked, why } = mergeFacts(dir, project, was, pr, pull, reads, env);
  if (checked || !unread) tellMerge(plan, plan.decisions.findLast((d) => d.task === was.id && d.decision === "state merged"), checked ? `Sage checked this merge: ${why}` : unchecked(why), facts);
  return plan;
}

function githubMerge(dir, project, before, id, changes, facts, env) {
  const repository = prRepository(project);
  const rest = changes.filter((kv) => kv !== "state=merged"), was = before.tasks.find((t) => t.id === id), from = was.state, late = from === "merged";
  const renumbered = rest.some((kv) => kv.startsWith("pr=") && !["pr=", `pr=${was.pr}`].includes(kv));
  const usual = !renumbered && !late && NEXT[from].includes("merged") && !unmetWaits(was, waitGraph(before.tasks, facts.milestones, facts.gates, before.decisions)).length;
  if ((late && !renumbered) || (!late && rest.length === changes.length)) return undefined;
  if (rest.some((kv) => kv.startsWith("state=")) || !builds(was) || !repository) return undefined;
  const gh = githubReads(project, env, repository);
  if (usual) return usualMerge(dir, project, was, planTaskChanges(before, id, changes, now(), facts), gh, facts, env);
  const plan = planTaskChanges(before, id, rest, now(), { ...facts, merge: true }), { task } = plan, again = `sage task ${id} set state=merged`;
  const same = `sage task ${id} set ${changes.map((kv) => kv.replace(/=(.*)$/s, (_, value) => `=${value && shell(value)}`)).join(" ")}${facts.reason ? ` --why ${shell(facts.reason)}` : ""}`;
  const no = (why, next) => refuse(`${id} stays ${from}: ${why}. ${next} Nothing changed.`);
  if (!task.pr) no(`it has no pull request, so GitHub cannot show its merge`, `Give the number in the same command: ${again} pr=<n>.`);
  let pull;
  try { pull = pullMerge(gh, task.pr); }
  catch (error) { no(`sage cannot read PR ${task.pr} of ${repository} from GitHub (${visible(error.message)})`, `Check the number (${again} pr=<n> sets another one), gh (gh auth status) and the network, then run it again: ${same}.`); }
  if (!pull.merged && pull.state === "open") no(`GitHub shows PR ${task.pr} as open`, "Record the merge after GitHub shows it.");
  if (!pull.merged) no(`GitHub shows PR ${task.pr} as closed without a merge`, `If another pull request brought the change in, give its number: ${again} pr=<n>.`);
  if (pull.base !== pull.main) no(`GitHub shows PR ${task.pr} as merged into ${visible(pull.base)}, not into the default branch ${visible(pull.main)}`, `When another pull request brings the change into ${visible(pull.main)}, give its number: ${again} pr=<n>.`);
  const own = task.pr === was.pr || branchOfTask(was, pull.ref) || sameBranch(was.branch, pull.ref), ref = visible(pull.ref ?? "?");
  const others = before.tasks.filter((t) => t.id !== id && t.pr === task.pr).map((t) => t.id);
  if (!own && !facts.reason) no(`PR ${task.pr} comes from the branch ${ref}, which is not a branch of ${id}${others.length ? `, and it is the pull request of ${others.join(" and ")}` : ""}`, `Check the number. If it is right, say why: ${again} pr=${task.pr} --why "<how this pull request brought the change of ${id} in>".`);
  if (own && facts.reason && !plan.reasoned) refuse(whyBar(id));
  const live = plan.runs.filter((r) => r.task === id && LIVE.includes(r.status)).map((r) => `${r.id} (${r.role}${r.status === "queued" ? ", queued" : ""})`);
  if (live.length) no(`${live.join(" and ")} still ${live.length === 1 ? "works" : "work"} on it`, `Wait for the end of ${live.length === 1 ? "that run" : "those runs"}, then run it again: ${same}.`);
  const { checked, why } = mergeFacts(dir, project, was, task.pr, pull, gh, env);
  const text = `${checked ? why : unchecked(why)}${own ? "" : ` The branch ${ref} is not a branch of ${id}. Why PR ${task.pr} counts for ${id}: ${facts.reason}`}`;
  const row = late ? plan.decisions.findLast((d) => d.task === id && d.decision.startsWith("PR ")) : { at: now(), task: id, decision: "state merged" };
  if (!late) {
    Object.assign(task, { state: "merged", hold: "", keys: "" });
    if (before.decisions.findLast((d) => d.task === id && d.decision.startsWith("state "))?.why !== text) plan.decisions.push(row);
  }
  tellMerge(plan, row, text, facts);
  return { ...plan, pull };
}

const SKIPPED = "skipped the design step";
const designSettled = (d) => d.decision === SKIPPED || d.why.startsWith(`${SKIPPED}: `) || d.decision.startsWith("back briefed ");
function lateDesign(task, decisions, gates) {
  if (!list(task.route).includes("design") || designApproved(gates, task.id)) return false;
  const rows = decisions.filter((d) => d.task === task.id), added = rows.findLastIndex((d) => d.decision.endsWith(" at briefed") && addedIn(d).includes("design"));
  return added > rows.findLastIndex(designSettled);
}

function walkOf(task, to, { gates, reason }) {
  const from = task.state, path = to === "abandoned" ? [from, to] : pathOf(task, to), nothing = " Nothing changed.";
  if (!STATES.includes(to) || to === "abandoned" || !earlier(to, from)) return path.length ? { path, back: false } : noMove(task, to);
  if (ENDED.includes(from)) refuse(`${task.id} is ${from}, and an ended task does not move.${nothing}`);
  if (!path.length && (SIDE.includes(from) || SIDE.includes(to))) noMove(task, to);
  const asked = ["framed", "designing"].includes(to) && gates.find((g) => g.kind === DESIGN_GATE && g.task === task.id && !g.answer);
  if (asked) refuse(`${task.id} has an open design question ${asked.id}, so it cannot move back to ${to}: an answer to it would count for a later design. Close the question or wait for the owner's answer. To close it, ask the owner for New version, then record it: sage gate answer ${asked.id} --option 3. That moves ${task.id} to designing.${nothing}`);
  if (earlier(to, "briefed") && designApproved(gates, task.id)) refuse(`${task.id} has the owner's approval of its design, so it does not move back before briefed. A new design is a new task: abandon this one with --why, then frame it again.${nothing}`);
  if (path.length) return { path, back: false };
  if (!reason) refuse(`${task.id} moves back from ${from} to ${to} only with the reason: sage task ${task.id} set state=${to} --why "<reason>".${nothing}`);
  return { path: [from, to], back: true };
}
const walkRefusal = (error, task, path, i) => (!(error instanceof Refusal) || path.length < 3 ? error
  : new Refusal(`${task.id} walks ${path[0]} → ${path.at(-1)} and stops at ${path[i - 1]} → ${path[i]}: ${error.message.replace(/(\.? Nothing changed)?\.$/, "")}. Nothing changed.`));

const tag = (key, value) => value === "none" ? "" : TASK_KINDS.includes(value) ? value
  : refuse(`${key} is one of ${TASK_KINDS.join(", ")}, or none to clear it; not "${visible(String(value ?? ""))}". Nothing changed.`);
const priorityOf = (value, task) => {
  if (PRIORITIES.includes(value)) return value;
  if (value === "none" && task && ENDED.includes(task.state)) return "";
  const why = value === undefined ? "Give it with --priority."
    : task && ["none", ""].includes(value) && !ENDED.includes(task.state) ? `${task.id} is ${task.state}, so its priority does not clear: set another one.`
    : `"${visible(String(value))}" is not one of them.`;
  return refuse(`${PRIORITY_SCALE} ${why} Nothing changed.`);
};

const inOrder = (blocks) => BLOCKS.filter((b) => blocks.includes(b));
const blocksOf = (size, risk, add) => inOrder([...SIZES[size], ...(risk.length && size !== "investigate" ? ["security-review"] : []), ...(size === "tiny" && add.includes("arena") ? ["code-review"] : []), ...add]);
const arenaByDefault = (size, kind, blocks) => size === "large" && ARENA_KINDS.includes(kind) && !blocks.includes("arena");
const arenaRow = (at, task, count) => ({ at, task: task.id, decision: `added arena · ${count} candidates`, why: `by default: a large ${task.kind} task` });
function taskFrame(id, title, size, risk, add) {
  return { id, title, size, risk: risk.join(","), route: blocksOf(size, risk, add).join(","), state: "framed", round: 0 };
}

const ROUTE_CHANGE = /^(?:add|size|drop)=/;
const CHECK_STEPS = ["code-review", "security-review", "ux-review", "qa"], PLAN_STEPS = ["design", "pe", "arena"];
const LARGER = { tiny: ["small", "large"], fix: ["small", "large"], small: ["large"], large: [] };
const byChief = ({ reason, chief }) => `${reason}${chief ? ` · by ${chief}` : ""}`;
function routeWith(task, size, steps) {
  const had = list(task.route), risk = list(task.risk), before = blocksOf(task.size, risk, had);
  return inOrder([...had, ...steps, ...blocksOf(size, risk, [...had, ...steps]).filter((b) => !before.includes(b))]).join(",");
}
function stepsToAdd(task, value, reason) {
  const { id, state } = task, steps = [...new Set(list(value))], no = (why) => refuse(`${why} Nothing changed.`);
  const form = `sage task ${id} set add=${steps.join(",") || "ux-review"} --why "<reason>"`, own = "frame that work as its own task: sage task add";
  const odd = steps.filter((b) => ![...CHECK_STEPS, ...PLAN_STEPS].includes(b)), had = steps.filter((b) => list(task.route).includes(b)), plan = steps.filter((b) => PLAN_STEPS.includes(b));
  if (!steps.length || odd.length) no(`add= takes ${CHECK_STEPS.join(", ")}, ${PLAN_STEPS.slice(0, -1).join(", ")} or ${PLAN_STEPS.at(-1)}, joined by a comma${odd.length ? `, not ${visible(odd.join(", "))}` : ""}. For a build or an investigation, ${own}.`);
  if (ENDED.includes(state)) no(`${id} is ${state}, and an ended task takes no step: ${own}.`);
  if (["verified", "pr-ready"].includes(state)) no(`${id} is ${state}, so its checks are over. Move it back first: sage task ${id} set state=reviewing. Then add the step: ${form}.`);
  if (had.length) no(`${id}'s route has ${had.join(" and ")} already: leave ${had.length === 1 ? "it" : "them"} out. Its route: ${task.route}.`);
  if (plan.length && !["framed", "briefed"].includes(state)) no(`${plan.join(" and ")} ${plan.length === 1 ? "joins" : "join"} a route only while the task is framed or briefed, and ${id} is ${state}. For a new design in the middle of the work, ${own}.`);
  if (!builds(task) && plan.length < steps.length) no(`${id} is an investigation: it has no pull request, so no merge check would hold the step. Its evidence review checks it. For a change to review, ${own}.`);
  if (!reason) no(`an added step needs the reason: ${form}.`);
  return steps;
}
function largerSize(task, size, reason) {
  const { id } = task, up = LARGER[task.size] ?? [], no = (why) => refuse(`${why} Nothing changed.`), form = (to) => `sage task ${id} set size=${to} --why "<reason>"`;
  if (!Object.hasOwn(SIZES, size)) no(`size is one of ${Object.keys(SIZES).join(", ")}, not ${JSON.stringify(visible(size))}.`);
  if ([task.size, size].includes("investigate")) no(`${id} is ${task.size === "investigate" ? "an investigation" : task.size}, and no task changes to or from investigate: frame ${task.size === "investigate" ? "the build" : "the investigation"} as its own task: sage task add --size ${task.size === "investigate" ? BUILD_SIZE_LIST : "investigate"}.`);
  if (ENDED.includes(task.state)) no(`${id} is ${task.state}, and an ended task keeps its size: frame the rest of the work as its own task: sage task add.`);
  if (task.state !== "framed") no(`${id} is ${task.state}, and a size changes only while the task is framed. To hold ${id} to one more check, add the step: sage task ${id} set add=<step> --why "<reason>". For more work, frame it as its own task: sage task add.`);
  if (!up.includes(size)) no(`${id} is ${task.size}, and a size only goes up${up.length ? `: ${id} can become ${up.join(" or ")}, not ${size} (${form(up[0])})` : `, and large is the largest: it stays large`}. For a smaller task, abandon ${id} with the reason and frame it again: sage task add.`);
  if (!reason) no(`a larger size needs the reason: ${form(size)}.`);
}
function frame(dir, title, size, risk, add, tags = {}) {
  if (archivedIn(dir)) refuse(archivedBar("new task", "give the same command again"));
  const task = { ...taskFrame(nextId(dir, "T"), title, size, risk, add), ...tags }, trials = trialsIn(dir);
  const at = now(), arms = trials.filter((t) => !t.ended && covers(t, task)).map((t) => ({ at, task: task.id, decision: armRow(t.task, armOf(t.task, task.id)), why: "the split of the task id, at framing" }));
  write(dir, "tasks", [...read(dir, "tasks"), task]);
  write(dir, "decisions", [...read(dir, "decisions"), { at, task: task.id, decision: TASK_ADDED, why: "framed" }, ...arms]);
  return task;
}

const TRIALS_FILE = "trials.json";
function trialsIn(dir) {
  const file = join(dir, TRIALS_FILE), text = readRegular(file, { link: false, max: 1 << 20 });
  if (text === undefined) return [];
  try { const { trials } = JSON.parse(text); if (Array.isArray(trials)) return trials; } catch {}
  return refuse(`${file} is damaged, so sage cannot read the trials. Nothing changed. Ask the owner to fix or remove it.`);
}
const trialName = (tasks, id) => { const t = tasks.find((x) => x.id === id); return oneLine(t?.name || t?.title); };
function trialCommand(dir, [sub, id, ...more], opt) {
  const trials = trialsIn(dir), tasks = read(dir, "tasks"), save = (list) => swap(join(dir, TRIALS_FILE), `${JSON.stringify({ version: 1, trials: list }, null, 2)}\n`);
  const counts = (t) => { const n = { base: 0, trial: 0 }; for (const d of read(dir, "decisions")) { const m = ARM_ROW.exec(d.decision); if (m?.[1] === t.task) n[m[2]]++; } return n; };
  if (sub === "list" && id === undefined) return trials.map((t) => { const n = counts(t);
    return `${t.task} ${trialName(tasks, t.task)} · started ${t.started} · ${coverText(t)} · tasks in each arm: base ${n.base}, trial ${n.trial} · ${t.ended ? `ended ${t.ended}: ${t.why}` : "running"}`; }).join("\n") || "no trials";
  if (!["start", "stop"].includes(sub) || !TASK_ID.test(id ?? "") || more.length) refuse("trial takes: trial start <T> [--sizes small,tiny] [--risk any|none], trial stop <T> --why <reason>, or trial list. <T> is the task of the speed change. Nothing changed.");
  const task = taskOf(dir, id).task, had = trials.find((t) => t.task === task.id);
  if (sub === "stop") {
    if (!had || had.ended) refuse(`${task.id} has no running trial. Nothing changed.`);
    had.ended = now(); had.why = cell(need(opt.why, "--why with the reason"));
    save(trials);
    return `trial ${task.id} ended · new tasks get no arm of it; its arms stay on the scorecard`;
  }
  if (had) refuse(`${task.id} had its trial already (started ${had.started}): a trial runs once. Nothing changed.`);
  const sizes = list(opt.sizes ?? "small,tiny"), risk = opt.risk ?? "any";
  if (!sizes.length || sizes.some((s) => !BUILD_SIZES.includes(s))) refuse(`--sizes takes ${BUILD_SIZE_LIST}, joined by a comma. Nothing changed.`);
  if (!["any", "none"].includes(risk)) refuse("--risk takes any (tasks with or without a risk flag) or none (only tasks with no risk flag). Nothing changed.");
  const trial = { task: task.id, sizes, risk, started: now() };
  save([...trials, trial]);
  return `trial ${task.id} started · it ${coverText(trial)}: each one framed from now on gets its arm at framing; a task framed before now is in neither arm`;
}
function scorecard(dir, project, env) {
  const trials = trialsIn(dir);
  if (!trials.length) return "no trials";
  const tables = Object.fromEntries(["tasks", "decisions", "ledger", "runs"].map((t) => [t, read(dir, t)]));
  const inArms = new Set(tables.decisions.filter((d) => ARM_ROW.test(d.decision)).map((d) => d.task));
  const needed = tables.tasks.some((t) => inArms.has(t.id) && t.state === "merged");
  let failed = null, reverts = new Set();
  if (needed) {
    const since = trials.map((t) => t.started).sort()[0].slice(0, 10);
    try { failed = failedBranches(githubReads(project, env)(["api", `repos/{owner}/{repo}/actions/runs?event=pull_request&status=failure&created=${encodeURIComponent(`>=${since}`)}&per_page=100`, "--paginate", "--jq", "{total: .total_count, branches: [.workflow_runs[].head_branch]} | @json"])); } catch {}
    try { reverts = new Set(readLocalGit(project, ["log", "--format=%s", "-i", "--grep=^revert", "origin/main"]).toString().split("\n").map((subject) => /\(#(\d+)\)/.exec(subject)?.[1]).filter(Boolean)); } catch {}
  }
  return trials.map((t) => { const data = trialData(tables, t, { failed, reverts }); return resultLine(t, trialName(tables.tasks, t.task), data, decide(data)); }).join("\n");
}
const tagsOf = (task) => `${task.priority ? ` · ${task.priority}` : ""}${SIDES.includes(task.offer) ? ` · only for ${title(task.offer)}` : ""}${task.kind ? ` · kind ${task.kind}` : ""}${task.milestone ? ` · milestone ${task.milestone}` : task.release ? ` · release ${oneLine(task.release)}` : ""}${task.chief ? ` · chief ${task.chief}` : ""}`;
const armNote = (dir, id) => read(dir, "decisions").filter((d) => d.task === id && ARM_ROW.test(d.decision)).map((d) => { const [, trial, arm] = ARM_ROW.exec(d.decision);
  return ` · trial ${trial}: ${arm} arm, so brief it ${arm === "trial" ? "with" : "without"} the change of ${trial}`; }).join("");
const framed = (dir, task) => `${task.id} framed · ${task.size}${task.risk ? ` · risk ${task.risk}` : ""} · route ${task.route}${tagsOf(task)}${task.waits ? ` · waits ${task.waits.replaceAll(",", ", ")}` : ""}${armNote(dir, task.id)}`;

const noMove = (task, to) => refuse(`${task.id} cannot go from ${task.state} to ${to}. Next: ${(NEXT[task.state] ?? []).join(", ") || "none"}`);
function move(task, to) {
  if (to !== "abandoned" && !(NEXT[task.state] ?? []).includes(to)) noMove(task, to);
  task.state = to;
}

const noPrFor = (task) => !builds(task) ? `${task.id} is an investigation: it changes no code, so it has no pull request. A build is its own task: sage task add --size ${BUILD_SIZE_LIST}, then give that task the PR.`
  : task.state === "concluded" ? `${task.id} ended at concluded, which takes no pull request. A change is its own task: sage task add --size ${BUILD_SIZE_LIST}, then give that task the PR. Nothing changed.` : "";

function setPr(task, pr, why, at = now()) {
  const adoption = adoptionOf(task);
  if (adoption?.pr !== undefined && pr !== adoption.pr) refuse(`${task.id}'s adoption keeps PR ${adoption.pr}. Nothing changed.`);
  if (pr && noPrFor(task)) refuse(noPrFor(task));
  if (pr && !PR.test(pr)) refuse(`${JSON.stringify(pr)} is not a pull request number. Give only its digits, with no leading zero, for example pr=5 or --pr 5.`);
  const was = task.pr;
  task.pr = pr;
  return was === pr || !builds(task) ? [] : [{ at, task: task.id, decision: `PR ${was || "none"} → ${pr || "none"}`, why }];
}
const prsOf = (task, decisions, ledger) =>
  new Set([task.pr, ...decisions.filter((d) => d.task === task.id).flatMap((d) => /^PR (\S+) → (\S+)$/.exec(d.decision)?.slice(1) ?? []), ...ledger.filter((r) => r.task === task.id && r.sha).map((r) => r.pr)].map(prNumber).filter((n) => PR.test(n ?? "")));
function apartFromPilot(task, { byId, milestones }, decisions, ledger, how, had) {
  const milestone = milestones.get(task.milestone);
  const pilot = milestone && (milestone.pilot === task.id ? task : byId.get(milestone.pilot));
  if (!pilot || milestone.state === "dropped" || MET.includes(pilot.state)) return;
  const pilotPrs = prsOf(pilot, decisions, ledger);
  const members = pilot === task ? [...byId.values()].filter((t) => t.milestone === milestone.id && t.id !== pilot.id) : [task];
  for (const m of members) {
    const n = [...prsOf(m, decisions, ledger)].find((n) => pilotPrs.has(n));
    if (n === undefined) continue;
    const out = unanswered(milestone) ? `propose ${milestone.id} again after a change answer, with --tasks that do not name ${m.id}` : `sage task ${m.id} set milestone=none`;
    const pr = !had?.has(n) ? `Give ${task.id} another PR, or take ${m.id} out of ${milestone.id} (${out}).` : `${task.id} had PR ${n} before, and that stays, so another PR does not help: take ${m.id} out of ${milestone.id} (${out}).`;
    const way = { pr, join: `${m.id} joins ${milestone.id} only after ${pilot.id} is merged or concluded.`, propose: `Leave ${m.id} out of --tasks, or name another pilot with --pilot.` }[how];
    refuse(`${m.id} and ${pilot.id}, the pilot of ${milestone.id}, have or had PR ${n}, and ${m.id} builds only after ${pilot.id} is merged or concluded. A task that was ever on a PR stays in its merge check, so PR ${n} could never merge. ${way} Nothing changed.`);
  }
}
const prHistory = (pr, tasks, decisions, ledger) =>
  new Set([
    ...tasks.filter((t) => prNumber(t.pr) === pr).map((t) => t.id),
    ...decisions.filter((d) => /^PR (\S+) → (\S+)$/.exec(d.decision)?.slice(1).map(prNumber).includes(pr)).map((d) => d.task),
    ...ledger.filter((r) => prNumber(r.pr) === pr && r.sha).map((r) => r.task),
  ]);

const notFull = (sha) => (/^[0-9a-f]{40}$/i.test(sha) ? "" : `${JSON.stringify(sha)} is not a full commit SHA: a short one can match another commit. Give all 40 characters: git rev-parse <branch>.`);

const CHIEF_STEP = "chief's step";
const gapResult = (id, gaps) => {
  const sorted = [...gaps.filter((g) => !g.chief), ...gaps.filter((g) => g.chief)];
  return { ok: false, gaps: sorted, onlyChiefStep: sorted.every((g) => g.chief), reason: sorted.length === 1 ? sorted[0].text : `${id} has ${sorted.length} gaps on this SHA:\n${sorted.map((g) => `- ${g.text}`).join("\n")}` };
};
const refusedBy = (text) => gapResult("", [{ text }]);

function judge(dir, task, findings, decisions, id, rows, cycles, { repaired, cfg, pr, from, lint, docs, runs = [], gates = [], ledger = rows } = {}) {
  if (!task) return refusedBy(`${id} is in ${join(dir, "ledger.tsv")} but not in its tasks.tsv: ${repaired ? `tasks.tsv was started again without rows (see decisions.tsv), so the verdicts of ${id} are on a lost task. Push a new commit, and record its verdicts under a task that the logbook has.` : `a stray or damaged logbook. If no project uses it, ask the user to remove ${dir}.`}`);
  const who = task.state === "abandoned" ? `${task.id} (abandoned)` : task.id;
  if (!rows.length && !builds(task)) return refusedBy(`${who} is an investigation, so it has no pull request, but it has PR ${task.pr}: clear its PR (sage task ${task.id} set pr=).`);
  if (!rows.length && prNumber(task.pr) !== pr) return refusedBy(`${who} was a task of PR ${pr} but has no verdicts on this SHA. Every task that was ever on PR ${pr} counts for its merge, also after its pr= changed (see decisions.tsv): record its verdicts on this SHA, or the user merges.`);
  const gaps = [];
  const open = blockingOf(findings, task.id);
  if (open.length) gaps.push({ text: `${who} has open findings: ${open.map((f) => f.key).join(", ")}. Triage each one, and repair each fix in ${repairIn(task, open)}.${briefText(open, task, " In the brief, each closed by the first verdict of its role:")}` });
  const cleared = rows.map((r) => clearedBy(r, task, findings, decisions, gates, runs)), by = cleared.map((c) => c.by);
  const heads = new Set(rows.map((r) => r.sha));
  const unrepaired = findings.filter((f) => f.task === task.id && f.status === "closed" && f.severity !== "low" && reportersOf(f).some((id) => {
    const run = runs.find((r) => r.id === id) ?? { id }, sha = reportedOn(dir, run, ledger);
    return heads.has(sha) && unrepairedOf(dir, task, [f], run, sha, ledger, runs).length;
  }));
  if (unrepaired.length) {
    const [one, keys] = [unrepaired.length === 1, unrepaired.map((f) => `${f.key} (${f.severity})`).join(", ")];
    gaps.push({ text: `${who}: ${keys} ${one ? "is" : "are"} closed, but no later review of a newer commit confirmed a repair, so this SHA does not merge. ${unrepaired.every((f) => f.triage === "fix") ? "Open" : "The chief opens"} ${one ? "it" : "each one"} again (sage finding triage ${task.id} ${one ? unrepaired[0].key : "<K>"} fix), then repair it in ${repairIn(task, unrepaired, { all: [...open, ...unrepaired] })}: the next review of its commit closes it. If it needs no repair, the chief dismisses it with a reason after you open it again.` });
  }
  const bad = rows.find((r, i) => NOT_CLEAN.includes(r.kind) && !by[i]);
  if (bad) gaps.push({ text: `${who}: cycle ${bad.cycle} found problems on this SHA (${bad.kind}). Repair, then review the new SHA.` });
  if (!rows.some((r) => r.kind === "checks-pass")) gaps.push({ chief: true, text: `${who}: ${CHIEF_STEP}: checks-pass (no checks-pass on this SHA). The chief runs the checks on it and records checks-pass.` });
  const linted = rows.filter((r) => LINT_KINDS.includes(r.kind)).at(-1)?.kind;
  if (lint && linted !== "lint-pass") gaps.push({ text: lint.error
    ? `${who}: the merge check cannot read the git checkout of the project (${lint.error}), so it cannot tell if the default branch of origin has a root ${LINT_CONFIG}. Run it with --project set to the project's git checkout.`
    : !lint.main ? `${who}: ${visible(lint.top)} has a root ${LINT_CONFIG} but no origin/main and no origin/HEAD, and lint reads its rules only from the tip of origin's default branch, so no SHA here can get lint-pass. lint needs a remote named origin with a branch named main, or an origin/HEAD (git remote set-head origin --auto).`
    : `${who}: ${linted ? "lint-fail" : "no lint-pass"} on this SHA, and ${lint.name} ${lint.main.slice(0, 7)} has a root ${LINT_CONFIG}. ${linted ? "Fix the lines that lint named in a new commit, then lint that commit" : `Run sage lint ${task.id} --sha <sha> on it`}.` });
  const perCycle = kindsOf(task, docs, decisions);
  const want = perCycle.length ? cycles : 1;
  const full = perCycle.length ? cleanCycles(task, rows.filter((r, i) => !by[i]), docs, decisions) : 1;
  const role = (r) => BACKS[runs.find((x) => x.id === r.run)?.role];
  const asClean = rows.flatMap((r, i) => (by[i] === "owner" ? [{ ...r, kind: role(r)?.includes(r.kind) ? role(r)[0] : r.kind }] : by[i] ? [] : [r]));
  const extra = perCycle.length ? cleanCycles(task, asClean, docs, decisions) - full : 0;
  const credit = full && !task.risk ? Math.min(1, extra) : 0, clean = full + credit;
  if (clean < want) {
    const missing = perCycle.filter((k) => !rows.some((r) => r.kind === k));
    const high = want > limit("cycles.small") && cycleKeys(task).find((k) => cfg[k] === want);
    const unused = extra && !credit ? `, and ${extra} cleared cycle${extra === 1 ? "" : "s"}: ${task.risk ? "a task with a risk flag counts only fully clean cycles" : "a cleared cycle counts only next to one fully clean cycle"}` : "";
    const chief = [...new Set(rows.filter((r, i) => by[i] === "chief").map((r) => Number(r.cycle)))].sort((a, b) => a - b);
    const lowered = [...new Set(cleared.flatMap((c) => (c.by === "chief" ? c.lowered.map((f) => `${f.key} is low now and was ${f.severity}`) : [])))];
    const alone = chief.length && !task.risk ? `; ${chief.length === 1 ? `cycle ${chief[0]} does` : `cycles ${chief.join(", ")} do`} not count: a move or dismissal above low of its runs has no owner's answer on its record (finding triage or finding move with --gate G<n>)${lowered.length ? `. The highest severity counts: ${lowered.join(", ")}` : ""}` : "";
    gaps.push({ text: `${who}: ${clean} of ${want} clean cycles on this SHA${unused}${alone}${high ? ` (${high} is ${want} in config.json; the config command takes 1 to 10)` : ""}${missing.length ? `; never recorded: ${missing.join(", ")}` : ""}. ${from ? `The carried cycles of ${from} and the cycles of this SHA never add up: run the missing cycles on ${from}, or all ${want} on this SHA.` : "Run the next cycle of its reviews on this SHA and record each verdict."}` });
  }
  if (gaps.length) return gapResult(who, gaps);
  return { ok: true, gaps: [], reason: `${task.id} may merge: ${docs?.only && !perCycle.length ? docsNote(docs) : `${full} clean cycle${full === 1 ? "" : "s"}${credit ? " and 1 cleared cycle" : ""} on this SHA`}` };
}

const cleanKinds = (steps) => steps.map((b) => VERDICT[b]).filter((k) => k && k !== "checks-pass");
const ADDED_STEP = /^added (.*?)( at \S+)?$/;
const addedIn = (d) => {
  const steps = list(ADDED_STEP.exec(d.decision)?.[1]);
  return steps.some((step) => /\s/.test(step)) ? [] : steps.filter((b) => BLOCKS.includes(b));
};
const addedRow = (d, keeps) => {
  const kept = addedIn(d).filter(keeps);
  return kept.length ? [{ ...d, decision: d.decision.replace(ADDED_STEP, (row, steps, at = "") => `added ${kept.join(",")}${at}`) }] : [];
};
const addedSteps = (task, decisions) => list(task.route).filter((b) => decisions.some((d) => d.task === task.id && addedIn(d).includes(b)));
const kindsOf = (task, docs, decisions) => cleanKinds(docs?.only ? addedSteps(task, decisions) : list(task.route));
const cleanCycles = (task, rows, docs, decisions) => [...new Set(rows.map((r) => r.cycle))].filter((c) => kindsOf(task, docs, decisions).every((k) => rows.some((r) => r.cycle === c && r.kind === k))).length;
const docsOf = (dir, checkout, sha, mergedInto, fact = checkoutFact) => (checkout === undefined ? null : fact("docs", [checkout, sha, jsonObject(join(dir, "config.json"))?.docs_paths, mergedInto], null));

function carryFact(checkout, from, head, rows, mergedInto, fact) {
  const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
  const ends = (r) => FOUND.includes(r.kind);
  if (rows.some((r) => same(r.sha, head) && ends(r))) return "it has a findings or qa-fail verdict of its own, so only its own cycles count";
  const between = new Set(rows.filter((r) => ends(r) && /^[0-9a-f]{40}$/.test(r.sha) && !same(r.sha, from) && !same(r.sha, head)).map((r) => r.sha));
  return fact("carry", [checkout, from, head, [...between], mergedInto], "the board has not read the checkout yet");
}

function carryOver(checkout, task, head, all, mergedInto, fact = checkoutFact) {
  const own = all.filter((r) => String(r.sha).toLowerCase() === String(head).toLowerCase());
  if (!task || checkout === undefined) return { rows: own };
  const earlier = new Map();
  for (const r of all) if (r.sha !== head && /^[0-9a-f]{40}$/.test(r.sha) && REVIEWED.includes(r.kind)) (earlier.get(r.sha) ?? earlier.set(r.sha, []).get(r.sha)).push(r);
  const [best] = [...earlier].reverse().map(([sha, rows]) => ({ sha, rows, n: cleanCycles(task, rows) })).filter((c) => c.n).sort((a, b) => b.n - a.n);
  if (!best || cleanCycles(task, own) >= best.n) return { rows: own };
  const found = carryFact(checkout, best.sha, head, all, mergedInto, fact);
  return typeof found === "string" ? { rows: own, why: `The cycles of ${best.sha} do not carry to this SHA: ${found}.` } : { rows: [...own.filter((r) => !REVIEWED.includes(r.kind)), ...best.rows], from: best.sha, nearby: found.nearby };
}

function takenAt(decisions, id) {
  return decisions.findLast((d) => ((h) => h && crossed(h) && (d.task === id || h.tasks.includes(id)))(handoverOf(d)))?.at ?? "";
}
const wrote = (list) => list.map((d) => visible(`${d.by} wrote "${d.decision}" (${d.why}) at ${d.at}`)).join("; ");
function openNotes(task, decisions) {
  const rows = ENDED.includes(task.state) ? [] : decisions.filter((d) => d.task === task.id), answered = rows.findLastIndex((d) => d.by === `own ${task.chief}`);
  return { waits: toldTo(task, rows), notes: wrote(rows.slice(answered + 1).filter((d) => CHIEF.test(d.by ?? "") && d.handover !== OWNER_NOTE)) };
}
const endWait = (id, code) => `sage log ${id} "<why the wait ends>" --why "<reason>" --owner done${code ? `:${code}` : ""}`;
const endEach = (id, waits) => waits.map((d) => `${wrote([d])}: ${endWait(id, d.code)}`).join("; ");
const endOpen = (id, waits) => (waits.length > 1 ? endEach(id, waits) : endWait(id));
const answerNotes = (id, { waits, notes }) => [notes && `answer each open note on ${id}. ${notes}. Read it, do what it asks, then write your answer: sage log ${id} "<answer>" --why "<reason>".`,
  waits.length > 1 ? `end each "wait" of the owner on ${id} with its own line, only when its own condition is met or the owner agrees. ${endEach(id, waits)}.`
    : waits.length && `end the owner's "wait" on ${id}. ${wrote(waits)}. Do this only when its condition is met or the owner agrees: ${endWait(id)}.`].filter(Boolean).join(" Also ");
const olderThan = (since, runs) => (r) => !(Date.parse(r.at) > Date.parse(since)) || (!!r.run && !(Date.parse(runs.find((x) => x.id === r.run)?.started) > Date.parse(since)));

const group = (rows) => rows.reduce((m, r) => (m.has(r.task) ? m.get(r.task).push(r) : m.set(r.task, [r]), m), new Map());

const folders = (root) => (existsSync(root) ? readdirSync(root).map((name) => join(root, name)).filter((path) => statSync(path, { throwIfNoEntry: false })?.isDirectory()).sort() : []);

const PROJECTS = ["logbook", "at", "how"];
const REBUILD = "sage projects rebuild --accept-listing yes";
const logbooks = (root) => folders(root).filter((dir) => ["tasks.tsv", "ledger.tsv"].some((f) => {
  try {
    return lstatSync(join(dir, f), { throwIfNoEntry: false });
  } catch (e) {
    refuse(unreadableFolder(visible(dir), e));
  }
})).map((dir) => basename(dir));

function enlist(root, rows) {
  const made = join(root, "projects.made");
  if (!lstatSync(made, { throwIfNoEntry: false })) swap(made, `${now()}\n`);
  swap(join(root, "projects.tsv"), [PROJECTS.join("\t"), ...rows.map((r) => PROJECTS.map((c) => cell(r[c])).join("\t"))].join("\n") + "\n");
}

const madeBefore = (root) => lstatSync(join(root, "projects.made"), { throwIfNoEntry: false })
  && refuse(`${join(root, "projects.tsv")}, the known project list, is missing, but sage made it before (${join(root, "projects.made")}). Every merge and every init refuses until it is back, because a list made again without the user could take in a forged logbook. Ask the user to restore it from a copy, or to run ${REBUILD} and check each folder that it prints.`);
function known(root, add, make, readOnly, fresh) {
  const file = join(root, "projects.tsv");
  const names = () => {
    let text;
    try {
      text = readRegular(file, { link: false });
    } catch (e) {
      if (e instanceof Refusal) refuse(`${file}, the known project list, is not a regular file. Ask the user to remove it, then to run ${REBUILD}, which lists the logbook folders that are there now.`);
      throw e;
    }
    if (text === undefined) return undefined;
    const [head, ...lines] = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean);
    if (!PROJECTS.every((c) => head?.split("\t").includes(c))) refuse(`the header of ${file}, the known project list, is damaged: its first line must be the column names ${PROJECTS.join(", ")}, separated by tabs. Ask the user to fix that line, or to run ${REBUILD}, which lists the logbook folders that are there now. Each line after the header names one logbook folder that init made.`);
    return rowsOf({ cols: head.split("\t"), lines });
  };
  if (!add && !statSync(root, { throwIfNoEntry: false })?.isDirectory()) return new Set();
  const list = !add && names();
  if (list) return new Set(list.map((r) => r.logbook));
  if (readOnly) return undefined;
  if (add) mkdirSync(root, { recursive: true });
  const change = () => {
    const was = names();
    if (!was) madeBefore(root);
    const rows = was ?? (fresh ? [] : logbooks(root).filter((name) => name !== add).map((logbook) => ({ at: now(), logbook, how: "migration" })));
    make?.();
    const more = add && !rows.some((r) => r.logbook === add);
    if (more) rows.push({ at: now(), logbook: add, how: "init" });
    if (!was || more) enlist(root, rows);
    return new Set(rows.map((r) => r.logbook));
  };
  return fresh ? change() : withLock(root, change);
}

function rebuild(root) {
  mkdirSync(root, { recursive: true });
  return withLock(root, () => {
    const names = logbooks(root);
    const file = join(root, "projects.tsv");
    try {
      enlist(root, names.map((logbook) => ({ at: now(), logbook, how: "rebuild" })));
    } catch (e) {
      if (lstatSync(file, { throwIfNoEntry: false })?.isDirectory()) refuse(`${file} is a folder, so the rebuild wrote nothing. Ask the user to remove it, then run the command again.`);
      throw e;
    }
    return [
      `${file}, the known project list, now names the ${names.length} logbook folder${names.length === 1 ? "" : "s"} of ${root}:`,
      ...names.map((n) => `  ${visible(n)}`),
      "Show this listing to the user. A folder that no project of the user's uses may be forged: ask the user to remove it, then run the rebuild again.",
    ].join("\n");
  });
}

const LINT_GATE = "lint";
const OFFER_OPTIONS = ["add the rules", "not now", "never for this project"];
const OFFER_AGAIN_MS = 30 * 24 * 3600 * 1000;
const toolsDir = (dir) => join(dirname(dir), "tools");
const installCommand = (tools) => `npm ci --ignore-scripts --prefix ${shell(placeToolFiles(tools))}`;

function lintOffer(dir, at, tools, opt) {
  const offers = read(dir, "gates").filter((g) => g.kind === LINT_GATE), open = offers.find((g) => !g.answer);
  if (open) return ` Nothing changed. The offer of sage's lint rules waits in ${open.id} for the owner.`;
  if (savedIn(dir).lint_offer === "never" || offers.some((g) => Date.now() - Date.parse(g.at) < OFFER_AGAIN_MS)) return " Nothing changed.";
  const languages = projectLanguages(at.top, at.main);
  if (!languages.length) return " Nothing changed.";
  const install = toolsAstGrep(tools) ? "" : ` The same yes installs ast-grep ${AST_GREP_VERSION} in sage's tools folder, from the lockfile that sage pins.`;
  const g = { id: nextId(dir, "G"), task: "", question: `Add sage's no-comments lint rules to this project, for ${languageList(languages)}? A yes frames one small task that adds them through a pull request, and then the merge check needs lint-pass.${install}`, options: OFFER_OPTIONS.join("|"), recommendation: OFFER_OPTIONS[0], default: OFFER_OPTIONS[1], at: now(), kind: LINT_GATE, ...chiefTag(opt) };
  write(dir, "gates", [...read(dir, "gates"), g]);
  return `\n${g.id} open · ${g.question}\nAsk the owner to answer ${g.id}: ${OFFER_OPTIONS.join(", ")}.`;
}

function adoptTask(dir, g, opt, project, env) {
  let at;
  try { at = lintBase(project); } catch (e) { refuse(`the lint offer cannot read the git checkout ${visible(project)} (${e?.message ?? e}). Give --project the project's git checkout. Nothing changed.`); }
  if (!at.main) refuse(`${visible(at.top)} has no origin/main and no origin/HEAD, and sage reads the project's languages from origin's default branch. Fetch origin, then answer ${g.id} again. Nothing changed.`);
  if (at.config) return ` · ${at.name} ${at.main.slice(0, 7)} has a root ${LINT_CONFIG} now, so sage frames no task.`;
  const languages = projectLanguages(at.top, at.main), tools = toolsDir(dir), own = toolsAstGrep(tools);
  const task = frame(dir, `Add the no-comments lint rules for ${languageList(languages) || "the project"}`, "small", [], [], { priority: "P2", ...chiefTag(opt) });
  const folder = pagesDir(project, task.id, env), page = join(folder, "brief.md");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  writeFileSync(page, adoptBrief({ task: task.id, gate: g.id, top: at.top, main: at.main, languages, binary: own ?? join(tools, "node_modules", ".bin", "ast-grep"), standing: `sage standing --project ${shell(at.top)}` }), { mode: 0o600 });
  return `\n${framed(dir, task)} · its brief: ${page}${own ? "" : `\nThe owner's yes covers the install of ast-grep ${AST_GREP_VERSION} in sage's tools folder, from the lockfile that sage pins. Run it before the build: ${installCommand(tools)}`}`;
}

const lintNeed = (checkout, mergedInto) => (checkout === undefined ? null : checkoutFact("lint", [checkout, mergedInto], null));

const LIST_WRITE = "sage init";
function mergeCheck(sha, env = process.env, options = {}) {
  return assessMerge(sha, env, options);
}

function mergeAnswer(sha, env, { pr, project, session }) {
  let head;
  try { head = pullRequestHead(pr, project, env); } catch (e) {
    return { ok: false, reason: e instanceof SlowRead ? lateMerge(e) : `it cannot read the head branch of PR ${pr} from GitHub (${e?.message ?? e}), so it refuses the merge. Nothing merged. Try again, or tell the user.` };
  }
  return assessMerge(sha, env, { pr, head, project, session });
}

function boardLandingCheck(sha, env, logbook, pr, checkout) {
  if (!/^[a-z0-9-]+-[0-9a-f]{6}$/.test(logbook)) throw new TypeError("invalid logbook folder");
  return assessMerge(sha, env, { pr, readOnly: true, checkout }, logbook);
}

const checkoutTop = (path) => {
  try { return gitPaths(path, ["rev-parse", "--show-toplevel"])[0]; } catch (e) { if (typeof e?.status !== "number") throw e; return path; }
};

function assessMerge(sha, env, options, logbook = null) {
  const skipped = [], seen = {}, { onlyChiefStep, ...judged } = judgeMerge(sha, env, options, logbook, skipped, seen);
  const overlap = judged.ok && options.pr && seen.project !== undefined && mainOverlap(options.pr, String(sha).toLowerCase(), seen.project, env, seen.gh, undefined, options.mergedAt);
  const wait = judged.ok && !overlap && seen.review ? approvalWait(options.pr, String(sha), seen.gh, options.mergedAt) : null;
  const refused = overlap ? { ok: false, reason: overlap } : !wait ? judged : wait.ok ? { ...judged, reason: `${judged.reason}; ${wait.reason}` } : wait;
  const ready = !judged.ok && onlyChiefStep === true && { ready: true };
  const landed = options.pr && seen.gh && !options.mergedAt ? mergedAlready(options.pr, seen, env) : "";
  const verdict = { ...(!refused.ok && seen.docs?.only ? { ...refused, reason: `${refused.reason} ${docsNote(seen.docs, seen.late)}` } : refused), ...ready };
  if (landed) verdict.reason = `${verdict.reason.replace(/[^.!?]$/, "$&.")} ${landed}`;
  return skipped.length ? { ...verdict, reason: `${verdict.reason} Skipped ${skipped.map(visible).join(", ")}: a saved change is incomplete there, and it has no row for this commit. Any write there finishes it or says what to do.` } : verdict;
}

function mergedAlready(pr, { project }, env) {
  try {
    const repository = prRepository(project), view = repository && pullMerge(githubReads(project, env, repository), pr);
    if (!view?.merged || view.base !== view.main) return "";
    const tasks = read(storeDir(project, env), "tasks").filter((t) => prNumber(t.pr) === prNumber(pr)), open = tasks.filter((t) => t.state !== "merged");
    if (tasks.length && !open.length) return "";
    return `GitHub shows PR ${pr} as merged into ${visible(view.main)} already. Record that in the logbook: ${open.map((t) => `sage task ${t.id} set state=merged`).join(", then ") || `sage task <T> set state=merged pr=${pr}`}.`;
  } catch { return ""; }
}

const taskBranch = (ids, pr) => `the branch to a task name (for example sage/${ids[0].toLowerCase()}-<words>; GitHub then closes PR ${pr}, so open a new pull request and set its number as the pr= of ${ids.join(" and ")})`;
const ownersOf = (tasks) => tasks.map((t) => `${t.name} (${t.how})`).join(", ");
const commandsOf = (steps) => {
  for (const [{ id, trySet }, change] of steps) {
    const why = trySet(id, change);
    if (why) return { bar: `${id} does not take ${change} now: ${why.replaceAll(" Nothing changed.", "")}` };
  }
  return { commands: steps.map(([{ id }, change]) => `sage task ${id} set ${change}`).join(", then ") };
};

function beforeMerge(mergedAt, tables) {
  if (!mergedAt) return tables;
  const late = (at) => Date.parse(at) >= Date.parse(mergedAt), after = tables.decisions.filter((d) => late(d.at));
  return {
    decisions: tables.decisions.filter((d) => !late(d.at)),
    tasks: tables.tasks.map((task) => after.filter((d) => d.task === task.id).reverse().reduce((t, { decision }) => {
      const [, field, was] = /^(waits|milestone) (.+) → /.exec(decision) ?? [];
      return field ? { ...t, [field]: was === "none" ? "" : was } : decision.startsWith("state ") ? { ...t, state: "reviewing" } : t;
    }, task)),
    findings: [...tables.findings, ...after.flatMap((d) => {
      const move = findingMoveOf(d), row = tables.findings.find((f) => (move ? f.key === move.key : f.task === d.task && d.decision.startsWith(`${f.key} `)));
      const severity = /^\S+ (low|medium|high) → /.exec(d.decision)?.[1] ?? move?.severity ?? row?.severity ?? "high";
      return move || row ? [{ task: d.task, key: move?.was ?? row.key, severity, status: "open", triage: "" }] : [];
    })],
    runs: tables.runs.filter((r) => !late(r.started)).map((r) => (late(r.ended) ? { ...r, status: "running" } : r)),
    gates: tables.gates.map((g) => (late(pickedOf(g)?.at) ? { ...g, answer: "" } : g)),
  };
}

function judgeMerge(sha, env, { cycles, pr, readOnly, head, project: folder, locked, session, chief: merger, checkout, mergedInto, mergedAt, reads }, logbook, skipped, seen) {
  let root = sageRoot(env);
  try {
    const project = seen.project = folder === undefined ? undefined : checkoutTop(folder);
    const gh = seen.gh = project === undefined ? null : reads ?? githubReads(project, env);
    if (notFull(sha)) return { ok: false, reason: notFull(sha) };
    if (head !== undefined && !pr) return { ok: false, reason: "--head needs --pr: the head branch is the pull request's." };
    if (head === "") return { ok: false, reason: "--head is empty: give the pull request's head branch (F-T273-10)." };
    const home = project === undefined ? undefined : storeDir(project, env), mine = home && basename(home);
    if (home) root = dirname(home);
    const gitOf = (dir) => (basename(dir) === mine ? project : readOnly && mine === undefined && checkout?.logbook === basename(dir) ? checkout.root : undefined);
    if (mine !== undefined && !readOnly && hasPendingWrite(home)) {
      if (locked) settle(home);
      else withLock(home, () => settle(home));
    }
    sha = String(sha).toLowerCase();
    pr &&= prNumber(String(pr));
    const facts = new Map(), factOnce = (kind, args, fallback) => {
      const key = JSON.stringify([kind, args]);
      return (facts.has(key) ? facts : facts.set(key, checkoutFact(kind, args, fallback))).get(key);
    };
    const docsAt = (dir) => docsOf(dir, gitOf(dir), sha, mergedInto, factOnce);
    seen.docs = home ? docsAt(home) : logbook !== null ? docsAt(join(root, logbook)) : null;
    const cfg = config(env, home);
    const broken = Object.keys(cfg).find((k) => cfg[k] === "invalid");
    if (broken) return { ok: false, reason: `the merge check refuses every merge, because ${broken} in ${join(root, "config.json")} is not a number. Set it with sage config ${broken}=<n> (a whole number from ${floor(broken)} to 10), or remove the key.` };
    const [listed, strangers, owners, unreadable] = [known(root, undefined, undefined, readOnly), [], [], []];
    if (!listed) madeBefore(root);
    if (!listed) return { ok: false, reason: `the known project list is missing, and a read does not make it. A write of the state tool in a logbook of this root, such as ${LIST_WRITE}, makes ${join(root, "projects.tsv")} or says how to get it back.` };
    const each = (logbook === null ? folders(root) : [join(root, logbook)]).flatMap((dir) => {
      if (hasPendingWrite(dir)) {
        if (!readRegular(join(dir, "ledger.tsv"))?.includes(sha) && !pendingNames(dir, sha)) return skipped.push(basename(dir)), [];
        throw new RecordedWriteError(`Project ${visible(basename(dir))} holds an incomplete saved change, and its ledger or that change names ${sha.slice(0, 7)}. Any write in that project finishes it or says what to do. Then check again.`);
      }
      const book = lstatSync(join(dir, "tasks.tsv"), { throwIfNoEntry: false }) && check(dir);
      if (!book && !readRegular(join(dir, "ledger.tsv"))?.trim()) return [];
      const ledger = rowsOf(book ? book.ledger : sheet(dir, "ledger")).filter((r) => !mergedAt || Date.parse(r.at) < Date.parse(mergedAt));
      const rows = ledger.filter((r) => r.sha === sha);
      if (!rows.length && !(pr && basename(dir) === mine)) return [];
      if (!listed.has(basename(dir))) return rows.length ? (strangers.push(dir), []) : [];
      const own = jsonObject(join(dir, "config.json"));
      if (!own) return unreadable.push(join(dir, "config.json")), [];
      if (own.team_review === true) seen.review = true;
      const { tasks, findings, decisions, runs, gates } = beforeMerge(mergedAt, Object.fromEntries(["tasks", "findings", "decisions", "runs", "gates"].map((name) => [name, book ? rowsOf(book[name]) : []])));
      const repaired = decisions.some((d) => d.decision.startsWith("tasks.tsv started again without rows"));
      const ofPr = pr && (mine === undefined || basename(dir) === mine) ? prHistory(pr, tasks, decisions, ledger) : new Set();
      const [byId, findingsOf, runsOf, decisionsOf, ledgerOf] = [new Map(tasks.map((t) => [t.id, t])), group(findings), group(runs), group(decisions), group(ledger)];
      const candidates = runs.filter(isCandidate);
      const ranOn = new Map();
      for (const r of runs) if (sameBranch(r.branch, head) && !ranOn.has(r.task)) ranOn.set(r.task, r.id);
      const adopter = head === undefined ? undefined : tasks.find((t) => sameBranch(adoptionOf(t)?.branch, head));
      const named = (id) => ofTask(id, String(head)) && (!adopter || adopter.id === id);
      const how = (id) => (named(id) ? "by its name" : ranOn.has(id) ? `by run ${ranOn.get(id)} on it` : sameBranch(byId.get(id)?.branch, head) ? "by its branch=" : "");
      const owns = (id) => how(id) !== "";
      const sharer = head !== undefined && (tasks.find((t) => sameBranch(t.branch, head)) ?? tasks.find((t) => ofTask(t.id, String(head))));
      const back = (id) => sharer && [...(sameBranch(sharer.branch, head) ? [] : [sharer.id]), id];
      let planned = { tasks, runs, decisions };
      const trySet = (id, change, keep = true) => {
        const bar = chief !== undefined && ownerBar(dir, byId.get(id), chief, env);
        if (bar) return bar;
        try {
          const next = planTaskChanges(planned, id, [change], now(), { findings, ledger, gates, milestones: rowsOf(book.milestones), releases: [] });
          if (keep) planned = next;
          return "";
        } catch (e) { if (e instanceof Refusal) return e.message; throw e; }
      };
      const noWork = (t) => noPrFor(t) !== "" && !ranOn.has(t.id) && !trySet(t.id, "branch=", false);
      if (head !== undefined && ofPr.size) owners.push(...tasks.filter((t) => owns(t.id)).map((t) => ({ id: t.id, trySet, ofPr: ofPr.has(t.id), noWork: () => noWork(t), name: `${visible(dir)} ${t.id}`, how: how(t.id) })));
      const graph = waitGraph(tasks, book ? rowsOf(book.milestones) : [], gates, decisions);
      const chief = basename(dir) !== mine ? undefined : merger ?? (session !== undefined ? chiefFor(project, session, env) : undefined);
      const checkoutRoot = gitOf(dir);
      const lint = lintNeed(checkoutRoot, mergedAt && mergedInto), shut = archivedIn(dir), docs = docsAt(dir);
      const checked =[...new Set([...rows.map((r) => r.task), ...ofPr])].map((id) => {
        const task = byId.get(id), carry = carryOver(gitOf(dir), task, sha, ledgerOf.get(id) ?? [], mergedAt && mergedInto, factOnce), own = carry.rows;
        const held = task?.state === "held" && { ok: false, reason: `${id} is held: only the sage moves a held task, and it does not merge until then.` };
        const judged = judge(dir, task, findingsOf.get(id) ?? [], decisionsOf.get(id) ?? [], id, own, task ? Math.max(cycles ?? 0, cyclesFor(task, cfg)) : cycles, { repaired, cfg, pr, from: carry.from, lint, docs, runs: runsOf.get(id) ?? [], gates, ledger: ledgerOf.get(id) ?? [] });
        if (task && docs?.only) seen.late = [...new Set([...(seen.late ?? []), ...addedSteps(task, decisionsOf.get(id) ?? []).filter((b) => cleanKinds([b]).length)])];
        const nearby = carry.nearby ? "; main changed lines next to the PR's change, so a review can check that its meaning holds" : "";
        const note = carry.from ? (own.some((r) => r.kind === "checks-pass") ? `cycles carried from ${carry.from}: same PR diff, clean remerge, CI passed${nearby}` : `cycles of ${carry.from} carry once CI passes: same PR diff, clean remerge${nearby}`) : carry.why;
        const done = note && judged.ok && carry.from ? judged.reason.replace(/ on this SHA$/, `, ${note}`) : judged.reason;
        const tail = note && !judged.ok ? ` ${carry.from ? `(${note})` : note}` : "";
        const near = judged.gaps.every((g) => g.chief);
        const live = (runsOf.get(id) ?? []).filter((r) => LIVE.includes(r.status) && CHECKERS.includes(r.role)).map((r) => `${r.id} (${r.role}${r.status === "queued" ? ", queued" : ""})`);
        const busy = near && live.length > 0 && { ok: false, reason: `${id} has a review or QA run that still runs: ${live.join(", ")}. End it with its report's findings recorded, then check again.` };
        const bar = candidateBar(task ?? { id }, head ?? task?.branch, candidates, runsOf.get(id) ?? []), arena = bar && { ok: false, reason: bar };
        const since = near && task && takenAt(decisions, id), older = since && olderThan(since, runsOf.get(id) ?? []);
        const fresh = since && !cleanCycles(task, own.filter((r) => !older(r)), docs, decisionsOf.get(id) ?? []) && { ok: false, reason: `${id} came from a session of another provider (${since}), so the cycles before that do not merge it alone: ${takeoverCycle ? takeoverCycle(id) : "its owning chief runs one cycle of its reviews and QA on this SHA, and records each verdict"}.` };
        const notOwn = chief && task && liveBar(dir, task, chief, env), owner = notOwn && { ok: false, reason: notOwn };
        const notes = task && answerNotes(id, openNotes(task, decisionsOf.get(id) ?? [])), noted = notes && { chief: true, reason: `${id}: ${CHIEF_STEP}: ${notes}` };
        const archived = shut && { ok: false, reason: mine !== undefined && basename(dir) !== mine
          ? `${id} is in the logbook ${visible(basename(dir))}, and that project is archived, so ${id} does not merge: an archived project merges nothing. A chat restores only its own project, so do not restore that one from here. To merge the change, push a new commit, and record its verdicts only under this project's tasks. If the owner wants that project back, the owner restores it on the board or in that project's own chat.`
          : `${id} is in an archived project, so it does not merge: an archived project merges nothing. ${RESTORE}, then check again.` };
        const gaps = [...judged.gaps.map((g, i) => (i ? g : { ...g, text: g.text + tail })), ...[fresh, busy, arena, held, owner, noted, archived].filter(Boolean).map((g) => ({ chief: g.chief, text: g.reason }))];
        return { dir, id, ofPr: ofPr.has(id), owns: owns(id), back: !owns(id) && back(id), trySet, own: own.length, done, gaps };
      });
      const finish = (row) => (row.gaps.length ? { ...row, ...gapResult(row.id, row.gaps) } : { ...row, ok: true, onlyChiefStep: true, reason: row.done });
      const settled = checked.map(finish);
      const here = new Map(settled.map((r) => [r.id, r]));
      const samePr = (a, b) => (pr ? !!(here.get(a.id)?.ofPr && here.get(b.id)?.ofPr) : !!a.pr && prNumber(a.pr) === prNumber(b.pr));
      const answers = new Map();
      const clear = (task) => {
        if (answers.has(task.id)) return answers.get(task.id);
        answers.set(task.id, false);
        const ok = here.get(task.id)?.onlyChiefStep === true && !unmetWaits(task, graph, (u) => passes(task, u)).length;
        answers.set(task.id, ok);
        return ok;
      };
      const passes = (waiter, id) => {
        const up = byId.get(id);
        return !!up && !dead(up.state) && samePr(waiter, up) && clear(up);
      };
      const prOf = (up) => (pr ? (here.get(up.id)?.ofPr ? pr : "") : here.has(up.id) && PR.test(prNumber(up.pr)) ? prNumber(up.pr) : "");
      const offPr = (task, open) => {
        const by = new Map();
        for (const { id, pilot } of open) {
          const up = id && !pilot && byId.get(id), n = up && !dead(up.state) && !samePr(task, up) && prOf(up);
          if (n) by.set(n, [...(by.get(n) ?? []), id]);
        }
        return [...by].map(([n, ids]) => ` ${task.id} is not on PR ${n}, so its wait on ${ids.join(", ")} cannot pass in this merge: run sage task ${task.id} set pr=${n}, and record its verdicts with --pr ${n}.`).join("");
      };
      return settled.map((r) => {
        const task = byId.get(r.id), open = task ? unmetWaits(task, graph, (u) => passes(task, u)) : [];
        if (shut || !open.length || task.state === "held") return r;
        const milestone = open.some((w) => w.milestone), same = open.some((w) => !w.milestone && !w.pilot);
        const when = milestone ? until(open) : `${open.length === 1 ? "that task is" : "each of them is"} merged or concluded`;
        const after = when && `: it merges after ${when}${same ? `, or ${milestone ? "each such task passes" : "passes"} in this same merge on the same PR` : ""}`;
        return finish({ ...r, gaps: [...r.gaps, { text: `${r.id} waits for ${waitList(open)}${after}.${waitFix(task, open)}${offPr(task, open)}` }] });
      });
    });
    const one = strangers.length === 1;
    if (strangers.length) return { ok: false, reason: `${strangers.map(visible).join(" and ")} ${one ? "has" : "have"} verdicts on ${sha.slice(0, 7)} but ${one ? "is" : "are"} not in the known project list (${join(root, "projects.tsv")}), so the merge check refuses: a logbook that init did not make may be forged. init adds only a project's own logbook folder, so it does not help here. If ${one ? "it is" : "one is"} a project's logbook under another name (a renamed folder or a link), ask the user to give the folder back its own name, or to run ${REBUILD} and check each folder that it prints. If no project uses ${one ? "it" : "one"}, ask the user to remove it.` };
    if (unreadable.length) return { ok: false, reason: `the merge check holds the merge, because ${unreadable.map(visible).join(" and ")} is not a JSON object, so it cannot tell if team_review is on. Ask the user to fix or remove the file; then check again.` };
    if (!each.length) return { ok: false, reason: `no verdicts recorded for ${sha}. ${seen.docs?.only ? "Record checks-pass on it." : "Record the reviews and QA with sage verdict first."}` };
    if (pr && !each.some((r) => r.ofPr)) return { ok: false, reason: `no task of PR ${pr}${mine === undefined ? "" : ` in this project's logbook (${visible(mine)})`} has verdicts on ${sha.slice(0, 7)}: only ${each.map((r) => `${visible(r.dir)} ${r.id}`).join(", ")} ${each.length === 1 ? "has" : "have"}. Record PR ${pr}'s verdicts under its own task (sage verdict <T> --sha <sha> --pr ${pr}), or set its PR: sage task <T> set pr=${pr}.` };
    const strays = head === undefined ? [] : each.filter((r) => r.ofPr && !r.owns);
    const absent = owners.filter((o) => !o.ofPr), onPr = each.filter((r) => r.ofPr).map((r) => r.id), others = onPr.length > 1 ? owners : absent;
    const barred = (bar, move = "") => `${bar} Clear that and check again${others.every((o) => o.noWork()) ? `${move}, or rename ${taskBranch(onPr, pr)}` : ""}`;
    if (strays.length && each.every((r) => r.ok)) {
      const back = strays.every((r) => r.back) && new Map(strays.flatMap((r) => r.back.map((id) => [`${r.dir} ${id}`, { id, trySet: r.trySet }])));
      const plan = commandsOf([...absent.map((a) => [a, `pr=${pr}`]), ...(back ? [...back.values()].map((b) => [b, `branch=${head}`]) : [])]);
      const nameless = !back && owners.length > 0 && !plan.bar;
      const fix = !owners.length ? `Rename ${taskBranch(onPr, pr)}` : plan.bar ? `It is the branch of another task, but ${barred(plan.bar)}` : nameless ? `It is the branch of ${ownersOf(owners)}, and no branch= can name it`
        : absent.length ? `It is the branch of another task, and ${ownersOf(absent)} ${absent.length === 1 ? "is" : "are"} not on PR ${pr}. Run in this order: ${plan.commands}. Then record the verdicts of ${absent.map((a) => a.id).join(" and ")} on this SHA with --pr ${pr}, because each task of a shared branch must pass on its own verdicts`
        : `It is the branch of another task, so set the branch= back to it: ${plan.commands}`;
      return { ok: false, reason: `PR ${pr}'s head branch ${JSON.stringify(head)} is not a branch of ${strays.map((r) => `${visible(r.dir)} ${r.id}`).join(", ")}, so the merge check refuses: each task that is or was on a pull request must own its head branch, a branch named for the task. ${fix}, ${nameless ? "so" : "or"} the user lands this pull request.` };
    }
    if (absent.length && each.every((r) => r.ok)) {
      const one = absent.length === 1, { bar } = commandsOf(absent.map((a) => [a, `pr=${pr}`]));
      const movable = absent.filter((a) => a.how === "by its branch=" && !a.trySet(a.id, "branch=", false)).map((a) => a.name);
      const move = !movable.length ? "" : `, or move ${movable.length < absent.length ? movable.join(", ") : one ? "it" : "them"} to another branch`;
      const fix = bar ? `But ${barred(bar, move)}, or the user lands this pull request`
        : `Set ${one ? "its" : "the"} pr=${pr}${one ? "" : " of each"} and record its verdicts with --pr ${pr}${move}`;
      return { ok: false, reason: `PR ${pr}'s head branch ${JSON.stringify(head)} also belongs to ${ownersOf(absent)}, which ${one ? "is" : "are"} not on PR ${pr}, so the merge check refuses: each task of a shared branch must be on its pull request and pass on its own verdicts. ${fix}.` };
    }
    if (each.length === 1) return { ok: each[0].ok, onlyChiefStep: each[0].onlyChiefStep, reason: each[0].reason };
    const all = `${each.length} tasks have verdicts on ${sha.slice(0, 7)}${pr ? ` or belong to PR ${pr}` : ""}, and each must pass`;
    const bad = each.filter((r) => !r.ok);
    if (!bad.length) return { ok: true, reason: `${all}: ${each.map((r) => `${visible(r.dir)} ${r.reason}`).join("; ")}` };
    const out = bad.some((r) => r.own) ? ", or push a new commit and record its verdicts under the live tasks only" : "";
    return { ok: false, onlyChiefStep: bad.every((r) => r.onlyChiefStep), reason: `${all}; ${bad.length} fail${bad.length === 1 ? "s" : ""}. ${bad.map((r) => `${visible(r.dir)} ${r.reason}`).join(" ")} To merge, make each one pass${out}.` };
  } catch (e) {
    if (e instanceof RecordedWriteError) return { ok: false, reason: `the merge check refuses this merge: ${e.message}` };
    if (e instanceof Refusal) return { ok: false, reason: `the merge check refuses every merge, because ${e.message}` };
    if (e instanceof SlowRead) return { ok: false, reason: lateMerge(e) };
    const [at, why] = [e?.path, e?.code ?? e?.message ?? e];
    if (at === undefined) return { ok: false, reason: `the merge check failed (${why}), so it refuses every merge.` };
    return { ok: false, reason: `the merge check cannot read ${visible(at)} (${why}), so it refuses every merge. ${fixIt(at, why, root)}` };
  }
}

function milestonesLine(graph, wordOf) {
  const { byId, milestones, byMilestone } = graph;
  return [...milestones.values()].map((p) => {
    const own = byMilestone.get(p.id) ?? [], text = progressText(progressOf(own));
    const open = own.filter((t) => !ENDED.includes(t.state)).length;
    const state = shownMilestoneState(p, graph), pilot = byId.get(p.pilot)?.state;
    const why = { proposed: ` · breakdown waits for you (${p.gate})`, changing: ` · you asked for changes (${p.gate}): the chief revises the breakdown`, lost: ` · ${lostClause(p)}` }[p.state] ?? "";
    const line = state === "dropped" ? `dropped${open ? `: ${open} ${open === 1 ? "task" : "tasks"} still in it, take each out with milestone=none` : ""}`
      : state === "done" ? text
      : state === "stuck" ? `${text} · pilot ${p.pilot} ${pilot ?? "not in the logbook"}: choose a new pilot, or drop the milestone`
      : `pilot ${p.pilot}: ${text}${why}`;
    return `milestone ${p.id}${p.release ? ` · release ${oneLine(p.release)}` : ""} · ${milestoneWordOf(p, graph, wordOf).word} · ${line} · name: ${oneLine(p.name)}`;
  });
}

const releaseLine = (r) => `release ${oneLine(r.name)} · ${r.missing ? "not in the logbook: add it with release add, or set the release of each milestone and single task again" : r.state} · ${r.done} of ${r.total} ${r.total === 1 ? "task" : "tasks"} done${r.stopped ? ` · ${r.stopped} stopped` : ""}`
  + `${r.milestones.length ? ` · milestones ${r.milestones.map((m) => m.id).join(", ")}` : ""}${r.singles.length ? ` · single tasks ${r.singles.map((t) => t.id).join(", ")}` : ""}${r.goal ? ` · goal: ${oneLine(r.goal)}` : ""}`;

const gateShort = (g, { milestones, renamed }) => {
  const [first, ...rest] = gateLines(g, milestones, renamed);
  const n = rest.filter((l) => l.startsWith("  ")).length;
  if (g.kind === "replace") return `An older sage asked to move ${g.task} to another chief. An answer moves nothing.`;
  if (moveOf(g)) return String(g.question).split(LINE).slice(0, 2).join(" · ");
  return breakdownGate(g, milestones, renamed) ? `${first} (breakdown, ${n} ${n === 1 ? "task" : "tasks"})` : first;
};
const statusWords = (gates, graph) => {
  const asked = new Set(gates.map((g) => g.task));
  return (t) => taskWord({ state: t.state, reasons: asked.has(t.id) ? [{ kind: "gate", text: "" }] : [], waitLine: shownOpen(t, graph).length ? { text: "" } : null }).word;
};
function status(dir, save) {
  assertNoPendingWrite(dir);
  const tasks = read(dir, "tasks");
  const runs = read(dir, "runs");
  const all = read(dir, "gates"), decisions = read(dir, "decisions"), gates = all.filter((g) => !g.answer && !pendingOf(g) && !endedByMerge(g, tasks.find((t) => t.id === g.task), decisions)), board = all.filter(pendingOf);
  const graph = shownGraph(waitGraph(tasks, read(dir, "milestones"), all, decisions), all);
  const count = {};
  for (const t of tasks) count[t.state] = (count[t.state] ?? 0) + 1;
  const lines = [
    `sage · ${shownName({ name: basename(dir), ...logbookIdentity(dir) })} · ${now().slice(11, 16)} UTC`,
    `tasks   ${tasks.length}${Object.entries(count).map(([s, n]) => ` · ${s} ${n}`).join("")}`,
    `gates   ${gates.length} open${gates.map((g) => ` · ${g.id} ${gateShort(g, graph)} (default: ${g.default || "none"})`).join("")}${board.length ? ` · ${board.length} answered on the board, not picked up yet${board.map((g) => ` · ${g.id} ${gateShort(g, graph)} (board answer: ${visible(pendingOf(g).answer)})`).join("")}` : ""}`,
    `agents  ${runs.length} runs · ${runs.filter((r) => r.status === "running").length} running${queueOrder(runs).length ? ` · ${queueOrder(runs).length} queued` : ""} · ${spendText(runs, (n) => `about ${Math.round(n / 1000)}k`, " weighted tokens")} · ${usageSummary(runs)}`,
  ];
  lines.push(...dueRuns(dir).map((run) => `report  ${dueLine(dir, run)}`));
  const waiting = tasks.filter((t) => !ENDED.includes(t.state)).map((t) => [t, shownOpen(t, graph)]).filter(([, open]) => open.length);
  if (waiting.length) lines.push(`waits   ${waiting.length} waiting${waiting.map(([t, open]) => ` · ${t.id} for ${waitList(open)}`).join("")}`);
  const none = tasks.filter((t) => !ENDED.includes(t.state) && !t.priority).map((t) => t.id);
  if (none.length) lines.push(`priority ${none.length} open task${none.length === 1 ? " has" : "s have"} none: ${none.slice(0, 10).join(", ")}${none.length > 10 ? `, and ${none.length - 10} more` : ""} · set them with task <T> set priority=<P0 to P3>`);
  const names = taskNames(tasks), unnamed = tasks.filter((t) => !ENDED.includes(t.state) && !names.get(t.id).given).map((t) => `${t.id} "${visible(names.get(t.id).name)}"`);
  if (unnamed.length) lines.push(`names   ${unnamed.length} open task${unnamed.length === 1 ? " has" : "s have"} no name and show${unnamed.length === 1 ? "s" : ""} one from the title: ${unnamed.slice(0, 10).join(", ")}${unnamed.length > 10 ? `, and ${unnamed.length - 10} more` : ""} · name one with task <T> set name=<name>, or many with task names --file <file>`);
  const wordOf = statusWords(gates, graph);
  lines.push(...releasesOf(read(dir, "releases"), graph, wordOf).map(releaseLine), ...milestonesLine(graph, wordOf));
  const runsOf = new Map();
  for (const r of runs) (runsOf.get(r.task) ?? runsOf.set(r.task, []).get(r.task)).push(r);
  lines.push(...tasks.map(t => {
    const own = runsOf.get(t.id) ?? [];
    return `usage ${t.id} · ${spendText(own, String, " weighted tokens")} · ${usageSummary(own)}`;
  }));
  const nameCell = ({ name, given }) => { const text = name.replace(/[\\|*_<>`]/g, "\\$&"); return given ? text : `*${text}*`; };
  const table = ["", "| Task | Name | State | Size | Round | PR | Title |", "| --- | --- | --- | --- | --- | --- | --- |", ...tasks.map((t) => `| ${t.id} | ${nameCell(names.get(t.id))} | ${t.state} | ${t.size} | ${t.round} | ${t.pr} | ${t.title} |`)];
  if (save) put(join(dir, "status.md"), [`# ${lines[0]}`, "", ...lines.slice(1).map((l) => `    ${l}`), ...table].join("\n") + "\n");
  return lines.join("\n");
}

const TOP = 50;

function stats(dir, only) {
  assertNoPendingWrite(dir);
  const group = (rows, key) => rows.reduce((m, r) => (m.get(r[key])?.push(r) ?? m.set(r[key], [r]), m), new Map());
  const tasks = read(dir, "tasks").filter((t) => !only || t.id === only);
  const runs = group(read(dir, "runs").filter((r) => CHECKERS.includes(r.role)), "task"), findings = group(read(dir, "findings"), "task");
  const cycles = new Map();
  for (const l of read(dir, "ledger")) if (l.run && !cycles.has(`${l.task}\t${l.run}`)) cycles.set(`${l.task}\t${l.run}`, l.cycle);
  const whole = (v) => (/^(0|[1-9]\d*)$/.test(v ?? "") ? Number(v) : undefined);
  const measured = (rs) => measureTotals(rs.filter((r) => r.status === "done"));
  const k = (n) => `${Math.round(n / 1000)}k`;
  const esc = (v) => String(v).replace(/\|/g, "\\|");
  const later = (rs) => spendText(rs.filter((r) => whole(r.round) >= 1), k);
  const counts = (values) => [...values.reduce((m, v) => m.set(v, (m.get(v) ?? 0) + 1), new Map())].sort(([a], [b]) => (a < b ? -1 : 1)).map(([v, n]) => `${esc(v)}: ${n}`).join(" · ") || "none";
  const rows = tasks.map((t) => {
    const own = runs.get(t.id) ?? [], found = findings.get(t.id) ?? [];
    const cycle = (f) => { const c = f.run && cycles.get(`${t.id}\t${f.run}`); return c ? `cycle ${c}` : "none"; };
    return { t, own, found, m: measured(own), round: whole(t.round || "0"), cycle };
  }).sort((a, b) => b.m.weighted - a.m.weighted);
  const sum = (f) => rows.reduce((n, r) => n + f(r), 0);
  if (!sum((r) => r.own.length + r.found.length)) return "No review runs yet.\nData starts when a review or QA run ends, and its findings name it with finding add --run <R>.";
  const more = rows.length - TOP, each = rows.flatMap((r) => r.own), all = measured(each), peak = (m) => (m.peak === null ? "none" : k(m.peak));
  return [
    "Tokens in thousands (k), of done runs only. Weighted is the run's summed usage over all its API calls, weighted by price, from its transcript; a run without one is not measured. Peak context is the count that an agent typed for an older run (the largest context of one API call), never a measure. A provider's own count is its own measure, never added to weighted. A round is one repair of findings; after round 0 counts the runs of round 1 and later. A cycle is one set of reviews and QA on one head commit.",
    `total · ${rows.length} tasks · ${each.length} review runs (${all.uncounted} done without a weighted count) · ${spendText(each, k, " weighted")} · after round 0: ${later(each)} · peak context ${peak(all)} · ${sum((r) => r.round ?? 0)} rounds · ${sum((r) => r.found.length)} findings`,
    "",
    "| Task | Review runs | Weighted | After round 0 | Peak context | Rounds | Findings by role | Findings by cycle | Usage |", "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows.slice(0, TOP).map((r) => `| ${esc(r.t.id)} | ${r.own.length} | ${spendText(r.own, k)} | ${later(r.own)} | ${peak(r.m)} | ${r.round ?? "invalid"} | ${counts(r.found.map((f) => f.source))} | ${counts(r.found.map(r.cycle))} | ${usageSummary(r.own)} |`),
    "", `usage total · ${usageSummary(each)}`,
    ...(rows.some(r => usageSummary(r.own).startsWith("partial")) ? ["Partial totals do not establish which task cost less."] : []),
    ...(more > 0 ? ["", `${more} more tasks not shown; use --task <T>`] : []),
  ].join("\n");
}

function logbookView(project, env = process.env, { max = Infinity } = {}) {
  const dir = storeDir(project, env);
  const none = !lstatSync(join(dir, "tasks.tsv"), { throwIfNoEntry: false }) && !hasRows(dir, max);
  const tables = Object.fromEntries(Object.entries(none ? {} : check(dir, [], max)).map(([t, sheet]) => [t, rowsOf(sheet)]));
  const rows = (table) => tables[table] ?? [];
  const one = (found) => (found.length === 1 ? found[0] : undefined);
  return {
    dir,
    task: (id) => one(rows("tasks").filter((t) => t.id === id)),
    row(id) {
      const [table, col] = /^R[1-9]\d*$/.test(id) ? ["runs", "id"] : /^F-T[1-9]\d*-[1-9]\d*$/.test(id) ? ["findings", "key"] : [];
      return table ? one(rows(table).filter((r) => r[col] === id)) : undefined;
    },
    shared: isShared(dir, env),
    leadRun: (task) => one(rows("runs").filter((r) => r.task === task && r.role === "lead" && r.status === "running")),
    builder: (task) => inBuilderTrial(rows("decisions"), task),
    findings: (task) => rows("findings").filter((f) => f.task === task),
    runs: (task) => rows("runs").filter((r) => r.task === task),
    failedHeads: (key) => rows("decisions").filter((d) => d.decision === `${key} fix` && d.why.startsWith(`${LEDGER_PROOF.checks} on `)).map((d) => d.why.split(" ").at(-1)),
    unrecorded(id) {
      const task = one(rows("tasks").filter((t) => t.id === id));
      return !task ? [] : rows("runs").filter((r) => r.task === id && Object.hasOwn(BACKS, r.role)).flatMap((run) => {
        const kept = keptOf(dir, run.id);
        if (!kept || kept.damaged || kept.task !== id || kept.role !== run.role || dueRuns(dir).includes(run.id)) return [];
        const report = readReport(kept.text), held = heldOf(rows("findings"), rows("decisions"), task, run.id, ratedSince(task, rows("decisions"), run.started)), missing = report.unreadable ? [] : unheld(held, onRecord(dir, report.findings, rows("findings"), rows("decisions"), task, kept));
        if (report.unreadable) return run.status === "running" ? [{ run: run.id, role: run.role, problem: report.problem }] : [];
        const low = rows("findings").filter((f) => f.task === id && ofRun(f, run.id) && f.severity === "low");
        return missing.length ? [{ run: run.id, role: run.role, missing, held, low }] : [];
      });
    },
    lateDesign: (task) => lateDesign(task, rows("decisions"), rows("gates")),
    shas: (task) => new Set(rows("ledger").filter((r) => r.task === task && r.sha && !LINT_KINDS.includes(r.kind)).map((r) => r.sha)),
    verdicts: (task) => rows("ledger").filter((r) => r.task === task),
    due: (run) => (dueRuns(dir).includes(run) ? dueLine(dir, run) : ""),
    recordedAtStop: (run) => rows("runs").some((r) => r.id === run && r.report === recordedRef(run)),
    fixes: (task, run) => rows("decisions").filter((d) => d.task === task && d.why.startsWith(`${run}'s `)).map((d) => /^(F-T\d+-\d+) (closed|not confirmed)$/.exec(d.decision)).filter(Boolean).reduce((last, [, key, outcome]) => [...last.filter((f) => f.key !== key), { key, closed: outcome === "closed" }], []),
    cleanCycles: (id, sha, from, mergedInto) => {
      const task = one(rows("tasks").filter((t) => t.id === id));
      if (!task) return 0;
      const checkout = from ?? branchCheckout(dir, project, task.branch, env), docs = docsOf(dir, checkout, sha, mergedInto);
      const carry = carryOver(checkout, task, sha, rows("ledger").filter((r) => r.task === id), mergedInto);
      if (carry.from && !judge(dir, task, rows("findings"), rows("decisions"), id, carry.rows, 1, { docs, runs: rows("runs"), gates: rows("gates"), ledger: rows("ledger") }).ok) return 0;
      return kindsOf(task, docs, rows("decisions")).length ? cleanCycles(task, carry.rows, docs, rows("decisions")) : null;
    },
    endedLeadRuns: () => rows("runs").filter((r) => r.role === "lead" && RUN_ENDS.includes(r.status)),
    prTasks: (pr) => prHistory(prNumber(pr), rows("tasks"), rows("decisions"), rows("ledger")),
    branchTasks: (name) => new Set([...rows("tasks").filter((t) => sameBranch(t.branch, name)).map((t) => t.id), ...rows("runs").filter((r) => sameBranch(r.branch, name)).map((r) => r.task)]),
  };
}

function fileOrNone(file) {
  const st = lstatSync(file, { throwIfNoEntry: false });
  if (st && !st.isFile()) refuse(`${file} is ${st.isSymbolicLink() ? "a link" : st.isDirectory() ? "a folder" : st.isFIFO() ? "a named pipe" : st.isSocket() ? "a socket" : "a device"}, not a regular file, so config writes nothing. Replace it with a regular file.`);
}
const ownKey = (kv) => /^(name|archived|start|lint_offer|commit_email|commit_name|docs_paths|team_review|stable|tests)(=|$)/.test(kv);

function jsonObject(file) {
  try {
    const value = JSON.parse(readRegular(file) ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : undefined;
  } catch {
    return undefined;
  }
}
function logbookJson(dir) {
  const file = join(dir, "config.json");
  fileOrNone(file);
  return jsonObject(file) ?? refuse(`${file} is not a JSON object, so config writes nothing. Ask the user to fix or remove it.`);
}

const capacityWrite = ([cmd, ...args]) => cmd === "config" && args.some(word => /^max_agents=/.test(word));

function capacityPlace(cwd, project, env) {
  const { dir, checkout, shared, row } = locate(cwd, env);
  if (!shared || !existsSync(join(dir, "tasks.tsv"))) refuse("This project has no shared logbook, and a raise from Codex needs one. Ask the chief to give this project a shared logbook, then send the request again.");
  let common, gitDir, top;
  try {
    [common, gitDir, top] = gitPaths(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir", "--absolute-git-dir", "--show-toplevel"]);
  } catch { refuse("sage cannot read the Git data of this folder. Open the session in the project's checkout, then send the request again."); }
  if (dirname(realpathSync(common)) !== checkout) refuse("This folder is not a normal checkout or worktree of its repository. Open the session in one, then send the request again.");
  if (typeof project !== "string" || !isAbsolute(project) || realPath(project) !== realpathSync(top)) refuse(`The call names another folder than the checkout of this session. Call config again with the project ${visible(top)}.`);
  const stamp = [top, common, gitDir, dir].map(path => {
    const real = realpathSync(path), st = lstatSync(real, { bigint: true });
    return [real, String(st.dev), String(st.ino)];
  });
  return { dir, identity: JSON.stringify([stamp, row]) };
}

function raiseCapacity(argv, { project, native, capacity, verifyCapacity, leadTask }, env) {
  const { cwd, session, turn, target, identity } = capacity ?? {};
  const { pos, opt } = parse("config", argv.slice(1));
  if (argv[0] !== "config" || !session || session !== native || !turn || leadTask || !identity || !verifyCapacity
    || opt.project !== project || pos.length !== 1 || !typed("max_agents", target) || pos[0] !== `max_agents=${target}`) {
    refuse("A raise needs one verified owner request for this project's exact agent limit.");
  }
  const { dir, identity: current } = capacityPlace(cwd, project, env);
  if (current !== identity) refuse("The checkout or shared logbook changed.");
  return withLock(dir, () => {
    if (!verifyCapacity()) refuse("The direct owner request is no longer current. Nothing changed.");
    if (capacityPlace(cwd, project, env).identity !== identity) refuse("The checkout or shared logbook changed.");
    ready(dir, env);
    const root = sharedRoot(env), file = join(root, "config.json");
    const receipt = withLock(root, () => {
      const held = logbookJson(root), before = held.max_agents ?? MAX_AGENTS;
      const receipts = held.capacity_requests === undefined ? [] : held.capacity_requests;
      const validLimit = n => Number.isInteger(n) && typed("max_agents", n) === n;
      if (archivedIn(dir) || !validLimit(before) || !Array.isArray(receipts)
        || !receipts.every(r => typeof r?.id === "string" && /^[a-f0-9]{64}$/.test(r.id)
          && validLimit(r.before) && validLimit(r.after) && r.before < r.after && Number.isFinite(Date.parse(r.at)))) {
        refuse("This project is archived or the saved agent limit is invalid. Nothing changed.");
      }
      const id = createHash("sha256").update(JSON.stringify([provider, session, turn])).digest("hex");
      const previous = receipts.find(r => r.id === id);
      if (previous && previous.after !== Number(target)) refuse("The owner already used this turn for another limit.");
      if (previous) return { ...previous, saved: before, again: true };
      if (Number(target) <= before) refuse(`The requested limit ${target} is not higher than the saved limit ${before}, and Codex can only raise it. Nothing changed. To lower the limit, the owner asks a chief in Claude Code.`);
      const fresh = { id, at: now(), before, after: Number(target) };
      const next = JSON.stringify({ ...held, max_agents: fresh.after, capacity_requests: [...receipts, fresh] }, null, 2) + "\n";
      if (Buffer.byteLength(next) > 64 * 1024) refuse("This change would exceed the logbook settings size limit.");
      swap(file, next);
      return { ...fresh, saved: fresh.after };
    });
    const runs = read(dir, "runs"), decisions = read(dir, "decisions");
    if (!decisions.some(d => d.why === `owner request ${receipt.id}`)) write(dir, "decisions", [...decisions, {
      at: receipt.at, task: "", decision: `raised max_agents from ${receipt.before} to ${receipt.after}`, why: `owner request ${receipt.id}`,
    }]);
    return { code: 0, saved: receipt.saved, text: `${receipt.again ? "Already applied. " : ""}Requested ${target}. Saved max_agents=${receipt.saved} for all projects on this Mac. ${macRunning(dir, env, runs)} running, ${queueOrder(runs).length} queued here. Chiefs do not count. The next admission check takes the oldest run first.` };
  });
}

function logbookConfig(dir, pairs) {
  const set = {};
  for (const kv of pairs) {
    const at = kv.indexOf("="), k = at < 0 ? kv : kv.slice(0, at), v = at < 0 ? undefined : kv.slice(at + 1);
    if (!ownKey(kv)) refuse(`"${visible(k)}" is a key for all projects, and name=, archived=, start=, lint_offer=, commit_email=, commit_name=, docs_paths=, team_review=, stable= and tests= are keys of one logbook: set them in a config command of their own.`);
    if (v === undefined) refuse(`${k} needs a value: write ${k}=<value>`);
    if (k === "name") {
      const name = v.normalize("NFC"), why = name && nameProblem(name);
      if (why) refuse(`the name "${visible(name)}" ${why}. Nothing changed.`);
      set.name = name || undefined;
    } else if (k === "lint_offer") set.lint_offer = v === "never" ? v : v === "ask" ? undefined : refuse(`lint_offer is never or ask, not "${visible(v)}". Nothing changed.`);
    else if (k === "tests") set.tests = v === "mac" ? v : v === "github" ? undefined : refuse(`tests is mac or github, not "${visible(v)}". Nothing changed.`);
    else if (k === "commit_email") set.commit_email = !v ? undefined : COMMIT_EMAIL.test(v) ? v : refuse(`commit_email is one email address with no space, quote or $, such as 12345+name@users.noreply.github.com, not "${visible(v)}". Nothing changed.`);
    else if (k === "commit_name") set.commit_name = !v.trim() ? undefined : COMMIT_NAME.test(v.trim()) ? v.trim() : refuse(`commit_name is 1 to 100 characters with no control character, single quote, < or >, not "${visible(v)}". Nothing changed.`);
    else if (k === "docs_paths") {
      const globs = globsOf(v).join(","), why = docsPathsProblem(globs);
      set.docs_paths = why ? refuse(`docs_paths only adds to the documentation files (${DOCS_RULE}), and ${why}. Nothing changed.`) : globs || undefined;
    } else if (k === "team_review" || k === "stable") set[k] = v === "yes" ? true : v === "no" ? undefined : refuse(`${k} is yes or no, not "${visible(v)}". Nothing changed.`);
    else if (k === "start") set.start = v === START_SAGE_MODE ? v : v === "normal" ? undefined : refuse(`start is ${START_SAGE_MODE} or normal, not "${visible(v)}". Nothing changed.`);
    else set.archived = v === "yes" ? true : v === "no" ? undefined : refuse(`archived is yes or no, not "${visible(v)}". Nothing changed.`);
  }
  const was = logbookJson(dir), next = { ...was, ...set };
  for (const k of Object.keys(set)) if (set[k] === undefined) delete next[k];
  swap(join(dir, "config.json"), JSON.stringify(next, null, 2) + "\n");
  const line = `name=${visible(typeof next.name === "string" ? next.name : "")} archived=${next.archived === true ? "yes" : "no"} start=${next.start === START_SAGE_MODE ? START_SAGE_MODE : "normal"}${next.lint_offer === "never" ? " lint_offer=never" : ""}${next.commit_email ? ` commit_email=${visible(next.commit_email)}` : ""}${next.commit_name ? ` commit_name=${visible(next.commit_name)}` : ""}${next.docs_paths ? ` docs_paths=${visible(next.docs_paths)}` : ""}${next.team_review === true ? " team_review=yes" : ""}${next.stable === true ? " stable=yes" : ""}${next.tests === "mac" ? " tests=mac" : ""}`;
  return [line, Object.hasOwn(set, "tests") && testsNote(set.tests === "mac"), Object.hasOwn(set, "archived") && archiveChange(dir, was.archived === true, set.archived === true)].filter(Boolean).join("\n");
}
const testsNote = (mac) => `From the next push or cycle, this project's full tests run on ${mac ? "the Mac" : "GitHub, or on the Mac when it has no CI"}. A result that a commit has stays valid. This changes nothing on GitHub by itself. Only after the owner said so in this chat, turn the repository's test workflows ${mac ? "off" : "on"} with gh workflow ${mac ? "disable" : "enable"} <workflow>. The money: GitHub runs the tests of a public project for free, and a private project has a free amount each month.`;
function archiveChange(dir, was, archiving) {
  if (was === archiving) return `The project ${was ? "is archived already" : "is not archived"}, so archived=${was ? "yes" : "no"} changes nothing.`;
  const at = now(), runs = read(dir, "runs"), ended = archiving ? runs.filter((r) => r.status === "queued" || awaiting(dir, r)) : [];
  for (const r of ended) Object.assign(r, { status: "failed", ended: at, failure: ARCHIVE_FAILURE });
  if (ended.length) write(dir, "runs", runs);
  const named = ended.map((r) => `${r.id} (${r.role} on ${r.task})`).join(", ");
  write(dir, "decisions", [...read(dir, "decisions"), { at, task: "", decision: `project ${archiving ? "archived" : "restored"}`, why: `config archived=${archiving ? "yes" : "no"}${ended.length ? `; ended as failed: ${ended.map((r) => r.id).join(", ")}` : ""}` }]);
  if (!archiving) return "Restored: the project takes new tasks and runs, and the merge check judges its commits again.";
  return `Archived: the project starts no agent and merges nothing; agents that run now finish, and their reports, findings and verdicts still record.${ended.length ? ` Ended as failed, because ${ARCHIVE_FAILURE}: ${named}.` : ""} To restore it: sage config archived=no.`;
}


function folderHere() {
  try {
    return process.cwd();
  } catch (e) {
    if (e.code === "ENOENT") refuse("the current folder is gone: it was moved or removed. Nothing changed. Go to the project's folder, or give --project with its path.");
    throw e;
  }
}

function sage(argv, env = process.env) {
  const [cmd, ...rest] = argv, old = [], newCmd = cmd === "program" ? "milestone" : undefined;
  const words = [newCmd ? (old.push(`${cmd} is ${newCmd} now`), newCmd) : cmd, ...rest.map((word, i) => {
    if (/^--program(?:=|$)/.test(word)) return old.push("--program is --milestone now"), word.replace("--program", "--milestone");
    if (cmd === "task" && rest[1] === "set" && i > 1 && word.startsWith("program=")) return old.push("program= is milestone= now"), `milestone=${word.slice(8)}`;
    return word;
  })];
  const out = sageCommand(words, env);
  return old.length ? `${out}\nnote: ${old.join("; ")}. The old words work for one more version.` : out;
}
const sandboxRows = (env) => {
  const { claude, codex } = sandboxPlaces(env);
  return protectedPlaces([sageRoot(env), sharedRoot(env)], env, { claude: dirname(claude.user), codex: dirname(codex.user) });
};
function sageCommand(argv, env) {
  const [cmd, ...rest] = argv;
  if (HELP.includes(cmd)) return `Commands: ${COMMANDS.join(", ")}. The sage skill's references/commands.md gives the rules of each command.`;
  if (!COMMANDS.includes(cmd) && !GONE.includes(cmd)) refuse(`unknown command "${cmd ?? ""}". Commands: ${COMMANDS.join(", ")}`);
  const { pos, opt } = parse(cmd, rest);
  if (cmd === "prior-art") return priorArtCommand(pos, opt, env, refuse);
  const kind = formOf(cmd, pos, opt).kind, readMode = kind === "read";
  const root = sageRoot(env), project = resolve(opt.project ?? env.SAGE_PROJECT ?? folderHere());
  if (kind === "artifact") {
    const { shared, dir, checkout } = locate(project, env);
    const chief = shared && chiefs(dir).find(row => row.id === opt.chief && row.provider === provider);
    if (!chief || opt.lead !== undefined) refuse("A preview needs an existing chief of this shared project.");
    if (pos.length || !opt.json) refuse("Use preview --json <request>.");
    return visibleJSON(preview(opt.json, { root: worktreeRoot(env), dir, checkout, project, chief, withLock, readRegular, refuse }));
  }
  if (cmd === "sandbox") {
    if (pos.length > 1 || (pos.length && pos[0] !== "entries")) refuse("sandbox takes no words, or the word entries. sandbox prints one line for Claude Code and one for Codex: the sandbox state, the folders that a command may write, the network and what is missing. sandbox entries prints the lines to paste for this machine: Claude Code's excludedCommands and denyWrite lists, and Codex's [permissions.sage.filesystem] rows. Both read only and change nothing.");
    if (!sandboxPlaces) refuse("this plugin names no settings files for the sandbox, so sandbox cannot read them. Update the sage plugin.");
    const { linked, ...found } = placeLines(sandboxRows(env), env), { none, unread } = found;
    if (!pos.length) return sandboxStatus({ env, cwd: project, places: sandboxPlaces(env), plugin: sandboxPlugin, ...found });
    const lines = found.lines.map(showHome(env)), json = (list) => list.map((line) => `  ${JSON.stringify(line)}`).join(",\n");
    const excluded = !sandboxPlugin ? [] : ["Claude Code, sandbox.excludedCommands:", ...(namesPlugin(sandboxPlugin)
      ? [json(["gh *", `node ${join(sandboxPlugin, "skills/sage/sage.mjs")} *`, `node ${join(sandboxPlugin, "board/cli.mjs")} board *`])]
      : [json(["gh *"]), "", "No line for the state tool and the board start: the path of the plugin's folder has a space or a special character, so no line can name it exactly. With the sandbox on, both then run inside it and cannot write the logbook. For these two lines, install the plugin in a folder with a plain path."]), ""];
    return [...excluded, `Claude Code, sandbox.filesystem (${lines.length} lines):`, `"denyWrite": [\n${json(lines)}\n]`, "", "Codex, [permissions.sage.filesystem]:", ...lines.map((line) => `${JSON.stringify(line)} = "read"`),
      ...(linked ? ["", `From links inside a protected folder: the last ${linked === 1 ? "line" : `${linked} lines`}. This also closes the real files that the links lead to, so in a session in their folder, edit them by hand or outside the sandbox.`] : []),
      ...(unread.length ? ["", `Not read: ${unread.map(showHome(env)).join(", ")}. A link there can need a line that is not in this list. Run sage sandbox entries outside the sandbox.`] : []),
      ...(none.length ? ["", `No line for ${none.map(([label]) => label).join(", ")}: it is the home folder or a folder above it, or a link to one, so a line would close the whole home folder. A command may change this place when the sandbox lets it write there. Point the link or the setting at a folder of its own, then run sage sandbox entries again.`] : [])].join("\n");
  }
  if (cmd === "misses") {
    if (pos.length) refuse("misses takes no words. It counts, by reason, the messages to the owner that the message check caught, from the hook folders of each sage root. It reads only the reason names and changes nothing.");
    return missesText([...new Set([sageRoot(env), ...legacyRoots(env)])], env.SAGE_HOOKS_STATE ? [resolve(env.SAGE_HOOKS_STATE)] : []);
  }
  if ((opt.chief !== undefined || opt.lead !== undefined || cmd === "pickup") && !locate(project, env).shared) refuse(cmd === "pickup" ? `${visible(project)} has no shared logbook, so its sessions share no work list. Nothing changed.` : `${visible(project)} has no shared logbook, and only a shared logbook has chiefs: leave out --chief and --lead. Nothing changed.`);
  if (cmd === "board") {
    const hex = opt["name-hex"];
    if (pos.length > 1 || (hex !== undefined && unhex(hex) === undefined))
      refuse("board takes one scope or task id: this, all or a project's name, or --name-hex with the name's UTF-8 bytes in lower-case hex");
    const scope = hex !== undefined ? unhex(hex) : /^T[1-9]\d*$/.test(pos[0] ?? "") ? "this" : pos[0] ?? "this";
    let sources;
    try {
      if (env.SAGE_BOARD_ROOTS && Buffer.byteLength(env.SAGE_BOARD_ROOTS) > 65536) throw new Error("root configuration is too large");
      sources = env.SAGE_BOARD_ROOTS ? JSON.parse(env.SAGE_BOARD_ROOTS) : sessionSources(root, sharedRoot(env), provider);
      const folder = opt.project ?? env.PWD;
      const located = () => { try { return storeDir(folder, env); } catch (e) { if (readMode) throw e; return null; } };
      const dir = !env.SAGE_BOARD_ROOTS && folder ? located() : null, key = dir && `${isShared(dir, env) ? "shared" : "current"}/${basename(dir)}`;
      const taskId = /^T[1-9]\d*$/.test(pos[0] ?? "") ? pos[0] : null;
      const view = boardView({ sources, scope, project: folder, logbookKey: readMode ? key : null, here: key?.startsWith("shared/") ? key : null, providerRoots: sessionRoots(root, legacyRoots(env), provider), taskId, format: opt.view ?? "chat", port: boardPort(env) });
      return [view, opt.view === "status" && !taskId && dir && updateOf(dir, env)].filter(Boolean).join("\n");
    } catch (error) { refuse(error.message); }
  }
  if (!readMode && statSync(root, { throwIfNoEntry: false })?.isDirectory() && ["projects.tsv", "projects.made"].every((f) => !lstatSync(join(root, f), { throwIfNoEntry: false }))) known(root);
  if (cmd === "projects" && isShared(storeDir(project, env), env)) guard(storeDir(project, env), cmd, pos, opt, project, env);
  if (cmd === "projects") return pos.join(" ") === "rebuild" && opt["accept-listing"] === "yes" ? rebuild(dirname(storeDir(project, env))) : refuse(`projects takes only: ${REBUILD.slice(5)}. It lists each logbook folder that is in ${root} now as a known project, so that its verdicts count in the merge check. Run it only when the user asks for it, and show the user the folders that it prints.`);
  if (cmd === "link") {
    if (pos.length) refuse("link takes one of --to <folder> or --separate, and no other words.");
    return link(project, opt, env);
  }
  if (cmd === "move") return pos.length ? refuse("move takes one of --preview, --plan <plan> or --gate <G>, and no other words. Nothing changed.") : moveCommand(project, opt, env);
  if (cmd === "merge-check") {
    const cycles = opt.cycles === undefined ? undefined : (typed("cycles.small", opt.cycles) ?? refuse("--cycles is a whole number from 1 to 10"));
    if (opt.pr !== undefined && !PR.test(opt.pr)) refuse("--pr is the pull request's number, with no leading zero, for example --pr 5");
    const r = mergeCheck(opt.sha ?? refuse("merge-check needs --sha with the full 40-character SHA of the head commit: git rev-parse <branch>"), env, { cycles, pr: opt.pr, head: opt.head, project, chief: opt.chief, readOnly: readMode });
    if (opt.ready !== undefined && r.ready) return `Ready for the chief: every gap left is the ${CHIEF_STEP}.\n${r.reason}`;
    return r.ok ? r.reason : refuse(r.reason);
  }
  if (cmd === "config" && !pos.some(ownKey)) {
    const home = storeDir(project, env), set = {};
    for (const kv of pos) {
      const [k, v = "", ...more] = kv.split("=");
      if (more.length) refuse(`${JSON.stringify(k)} has more than one "=": write key=value`);
      const count = Object.hasOwn(COUNTS, k);
      if (count && /^[1-9]\d*$/.test(v) && Number(v) > limit(k)) refuse(`${k} must be ${limit(k)} or less: ${v} is above the limit, which keeps a typo from blocking every merge or starting too many agents`);
      if (count && typed(k, v) === undefined) refuse(`${k} must be a whole number of ${floor(k)} or more${/^0+$/.test(v) ? `: with 0, ${COUNTS[k] ?? "no sage agent could start for that project"}` : /^[1-9]\d*$/.test(v) ? `: ${v} is below the floor of ${floor(k)}, which only a code change lowers` : `, not ${JSON.stringify(v)}`}`);
      if (MODEL.test(k) && valid(k, v) === undefined) refuse(`${k} is ${MODELS.length < 2 ? MODELS[0] : `${MODELS.slice(0, -1).join(", ")}, or ${MODELS.at(-1)}`} for the agent's own model; not ${JSON.stringify(v)}`);
      set[k] = (count ? typed(k, v) : valid(k, v)) ?? refuse(`config takes ${KEYS}, and arena_models as a list of ${MODELS.join(", ")}`);
    }
    if (pos.length) {
      const shared = isShared(home, env);
      if (shared) guard(home, cmd, pos, opt, project, env);
      notePlugin(env);
      const common = pick(set, commonKeys(home, env)), own = Object.fromEntries(Object.entries(set).filter(([k]) => !Object.hasOwn(common, k)));
      if (Object.keys(common).length) writeConfig(sharedRoot(env), common);
      if (Object.keys(own).length) writeConfig(sageRoot(env), own);
    }
    const c = { ...config(env, home), ...set };
    const models = Object.keys(c).filter((k) => MODEL.test(k));
    return [...Object.keys(c).filter((k) => !models.includes(k)), ...models].map((k) => `${k}=${c[k]}`).join(" ");
  }
  const place = locate(project, env), { dir } = place;
  const repair = cmd === "logbook" && pos[0] === "repair";
  const skip = repair ? [...new Set(list(opt["accept-loss"]))] : [];
  const odd = skip.filter((t) => !Object.hasOwn(TABLES, t) && !(Object.hasOwn(OLD_TABLES, t) && lstatSync(join(dir, `${t}.tsv`), { throwIfNoEntry: false })));
  const changeLoss = repair && opt["accept-change-loss"] !== undefined;
  if (changeLoss && opt["accept-change-loss"] !== "yes") refuse("--accept-change-loss takes only yes. Run it only after the owner accepts the loss of the saved change.");
  if (repair && (odd.length || (!skip.length && !changeLoss))) refuse(`logbook repair needs --accept-loss with the tables whose rows the user accepts to lose, joined by a comma: ${Object.keys(TABLES).join(", ")}.${odd.length ? ` Not ${odd.join(", ")}.` : ""}`);
  if (!place.shared && !place.legacy && !existsSync(dir)) refuseNewLogbook(place.checkout, env);
  if (cmd !== "init" && !(repair && existsSync(dir)) && !existsSync(join(dir, "tasks.tsv"))) {
    const printed = visible(project);
    refuse(`no logbook for the project ${printed}. ${printed === project ? `Run: sage init --project ${shell(project)}` : "Its path has control characters, so no command is printed to paste. Rename the folder, or run sage init from inside it."}`);
  }
  if (namesNoChief(writerClass(cmd, pos, opt).kind)) return act(cmd, pos, opt, dir, env, [], project);
  notePlugin(env);
  if (place.row && !place.row.commits && fillCommits(place.checkout, env)) locate(project, env);
  const run = () => change(cmd, pos, opt, dir, env, skip, project, place.shared);
  if (cmd !== "init") return run();
  if (place.shared) guard(dir, cmd, pos, opt, project, env);
  else if (!existsSync(dir) && !place.legacy && startsShared(place.checkout, env)) return `${link(project, { separate: true }, env)}. Every plugin is ready, so the project starts there.`;
  let out;
  known(dirname(dir), basename(dir), () => {
    out = makeLogbook(dir, project, env);
  });
  return out;
}

function startsShared(checkout, env) {
  try {
    const named = rootsOf(env);
    if (!named.length || !named.every((root) => root.provider)) return false;
    let shallow;
    try { shallow = readLocalGit(checkout, ["rev-parse", "--is-shallow-repository"]).toString().trim(); } catch { return false; }
    const logbooks = shallow === "false" && !waitingPlugins(env).length && repositoryLogbooks(checkout, env);
    if (!logbooks || logbooks.sources.length || logbooks.forks.length) return false;
    const shared = rootOf(env), test = join(shared, `.sage-init-test-${randomUUID()}`);
    mkdirSync(shared, { recursive: true });
    writeFileSync(test, "", { flag: "wx" });
    unlinkSync(test);
    return true;
  } catch (e) {
    if (e instanceof Refusal || /^E[A-Z]+$/.test(e.code ?? "")) return false;
    throw e;
  }
}

function lostChangeLine(dir, { request, aside }) {
  const loss = `The saved change${request} is lost: ${PENDING} moved to ${aside}, and the decision is in decisions.tsv. A half-published update can leave mixed tables, where some tables hold the change and others do not. Sage does not repair them, so read the rows of the last work.`;
  try {
    ready(dir);
    status(dir, true);
    return `${loss} The logbook check passes, and writes work again. The check reads each table alone, so it cannot show that the tables agree.`;
  } catch (error) {
    if (!(error instanceof Refusal || error instanceof RecordedWriteError)) throw error;
    return `${loss} The logbook check fails, so writes still stop: ${error.message}`;
  }
}

function sessionsIn(dir, env, rows) {
  const nowMs = Date.now(), seen = new Map();
  let probe;
  return (id) => {
    if (!seen.has(id)) {
      const record = readLiveRecord(dir, id);
      seen.set(id, { record, stop: stoppedState({ id, rows, record, nowMs, probe: () => (probe ??= sessionProbe(dir, env)) }) });
    }
    return seen.get(id);
  };
}
function sweepStopped(dir, me, env) {
  if (!chiefs(dir).some((r) => r.id === me)) return "";
  const rows = { runs: read(dir, "runs"), gates: read(dir, "gates") }, session = sessionsIn(dir, env, rows), at = now(), due = dueRuns(dir);
  const left = (r) => r.chief && r.chief !== me && session(r.chief).stop;
  const lost = rows.runs.filter((r) => r.status === "running" && !due.includes(r.id) && left(r)), asked = rows.gates.filter((g) => !g.task && !g.answer && left(g));
  for (const r of lost) Object.assign(r, { status: "failed", ended: at, failure: `lost: its session stopped at ${stamp(session(r.chief).record.at) || at}` });
  for (const g of asked) g.chief = "";
  if (lost.length) write(dir, "runs", rows.runs);
  if (asked.length) write(dir, "gates", rows.gates);
  return lost.length ? `sage: ${lost.map((r) => `${r.id} (${r.role} of ${r.task}, ${chiefLabel(dir, r.chief)})`).join(", ")} ended as lost, because the session of ${lost.length === 1 ? "that run" : "those runs"} stopped.` : "";
}
const stamp = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 19) + "Z" : "");
const taskLabel = (task) => `${task.id} "${task.name || oneLine(task.title)}" (${stateText(task)})`;
function workFacts(dir, env) {
  const rows = Object.fromEntries(["tasks", "runs", "gates", "decisions", "ledger"].map((t) => [t, read(dir, t)]));
  return { rows, session: sessionsIn(dir, env, rows), provider, nowMs: Date.now() };
}
function wordsOn({ id, request }, { gates, decisions }, max = 2 * WORDS_MAX) {
  const words = [...(request ? [["", `The request: "${request}"`]] : []),
    ...gates.filter((g) => g.task === id && g.answer).map((g) => [answeredOf(g)?.at ?? "", `${g.id}: the owner answered "${g.answer}" ${placeOf(answeredOf(g))}, to "${g.question}"`]),
    ...decisions.filter((d) => d.task === id).flatMap(takeWords)].sort(([a], [b]) => (a > b) - (a < b)).map(([, text]) => [...visible(`- ${text}`)]);
  return [...(words.length ? [`The owner's words on ${id} before this take still hold, and a later word counts before an earlier one. Read them before you go on:`] : []),
    ...words.map((line) => `${line.slice(0, max).join("")}${line.length > max ? "…" : ""}`), `Read sage log ${id} too: it has each decision in full, and the notes of the other sessions.`];
}
function take(dir, id, to, said, project, env) {
  const { task } = taskOf(dir, id), from = task.chief ?? "", line = () => act("task", [id], {}, dir, env, [], project);
  if (from === to) return `${taskLabel(task)} is yours already.\n${line()}`;
  const facts = workFacts(dir, env), runs = facts.rows.runs.filter((r) => r.task === id), due = dueRuns(dir), ids = (rows) => rows.map((r) => r.id);
  const providerOf = (chief) => chiefs(dir).find((r) => r.id === chief)?.provider, { record, stop, held } = factsOf(task, facts), moves = (r) => stop && r.status === "queued";
  if (held && !said) refuse(ownerBar(dir, task, to, env));
  const group = { from, fromProvider: providerOf(from || runs.findLast((r) => r.chief)?.chief) ?? adoptionOf(task)?.provider ?? "", toProvider: providerOf(to), reason: stop?.reason ?? "free", since: stop ? stamp(record?.at) : "",
    tasks: [id], lost: ids(runs.filter((r) => LIVE.includes(r.status) && !due.includes(r.id) && !moves(r))), queued: ids(runs.filter(moves)), gates: ids(facts.rows.gates.filter((g) => g.task === id && !g.answer)), ...(said && { said }) };
  const reference = { to, at: now(), groups: [group], offers: [] }, rows = Object.fromEntries(PICKUP_TABLES.map((t) => [t, read(dir, t)]));
  const notes = answerNotes(id, openNotes({ ...task, chief: to }, facts.rows.decisions));
  takeDelta({ reference }, rows);
  pickupWrites.commit(dir, { reference, result: { at: reference.at } }, Object.fromEntries(PICKUP_TABLES.map((t) => [t, tableText(t, rows[t])])));
  return [`${rows.decisions.at(-1).decision}.`, line(), ...wordsOn(task, facts.rows), said && `The words of this take start no wait. When they also say to wait with the merge of ${id}, write them again: sage log ${id} "<the owner's words>" --why "<reason>" --owner yes.`, notes && `Before ${id} merges, ${notes}`, crossed(group) ? `It comes from ${title(group.fromProvider) || "another provider"}, so it needs one fresh cycle of reviews and QA before it merges.` : ""].filter(Boolean).join("\n") + branchHeld(project, task.branch, to, env);
}

function stoppedSessions(project, env = process.env) {
  const { dir, shared } = locate(project, env);
  if (!shared) return [];
  const session = sessionsIn(dir, env, { runs: read(dir, "runs"), gates: read(dir, "gates") });
  return chiefs(dir).filter((r) => r.provider === provider && session(r.id).stop).map((r) => r.native);
}

function change(cmd, pos, opt, dir, env, skip, project, guarded) {
  const changeLoss = opt["accept-change-loss"] !== undefined;
  return withLock(dir, () => {
    const late = !changeLoss && ready(dir, env, skip)?.[pos[1]];
    const swept = guarded && !changeLoss && !skip.length && opt.lead === undefined ? sweepStopped(dir, opt.chief, env) : "";
    try {
      if (guarded) opt.chief = guard(dir, cmd, pos, opt, project, env);
      if (shutByArchive(dir, cmd, pos)) refuse(ARCHIVED_OWNER, { kind: "archived" });
      const out = act(cmd, pos, opt, dir, env, skip, project);
      checkout(dir, project, env);
      if (!changeLoss) status(dir, true);
      return [out, swept, late].filter(Boolean).join("\n");
    } catch (error) {
      if (swept && error instanceof Refusal) error.message = `${error.message}\n${swept}`;
      throw error;
    }
  });
}

function chiefLabel(dir, id) {
  const row = chiefs(dir).find((r) => r.id === id);
  return row ? `${id} (${row.provider})` : id;
}
const ownerLine = (dir, task, chief) => (task.chief ? `${task.id} belongs to chief ${chiefLabel(dir, task.chief)}, not to ${chief}.` : `${task.id} has no chief.`);
function ownerBar(dir, task, chief, env, lead = false) {
  if (task.chief === chief) return "";
  const owner = ownerLine(dir, task, chief);
  if (lead) return `${owner} Nothing changed. Report this to your chief: a lead writes only while its chief owns the task.`;
  const { held } = factsOf(task, workFacts(dir, env));
  return held ? `${owner} Nothing changed. ${taskLabel(task)} is not free: ${held}. When the owner says in your chat to take it now: sage pickup ${task.id} --why "<the owner's words>". To pass on the owner's words: sage log ${task.id} "<the words>" --why "<reason>". Add --owner yes only when the words say to wait with ${task.id} or its merge.`
    : `${task.id} is free: take it with sage pickup ${task.id}. Nothing changed. It is ${taskLabel(task)}, ${task.chief ? `last with chief ${chiefLabel(dir, task.chief)}` : "with no chief"}.`;
}
const liveBar = (dir, task, chief, env) => (ENDED.includes(task.state) ? "" : ownerBar(dir, task, chief, env));
function branchBar(project, branch, native, env = process.env) {
  if (!locate(project, env).shared) return "";
  const view = logbookView(project, env), tasks = [...view.branchTasks(branch)].map(view.task).filter(Boolean);
  if (!tasks.length) return "";
  const chief = chiefFor(project, native, env);
  for (const task of tasks) {
    const bar = liveBar(view.dir, task, chief, env);
    if (bar) return `${branch} is a branch of ${task.id}, so only its owning chief pushes it. ${bar}`;
  }
  return "";
}

const VIA = { board: "the board", "claude-card": "a Claude card", "codex-card": "a Codex card", chat: "the chat" };
const jsonCell = (text) => {
  try {
    const value = JSON.parse(text || "null");
    return value && typeof value === "object" && !Array.isArray(value) ? value : undefined;
  } catch {
    return undefined;
  }
};
const answeredOf = (g) => ((a) => (a && typeof a.at === "string" && Object.hasOwn(VIA, a.via) ? a : undefined))(jsonCell(g.answered));
const pickedOf = (g) => ((p) => (p && typeof p.at === "string" ? p : undefined))(jsonCell(g.picked));
const pendingOf = (g) => boardAnswer(g) ?? undefined;
const gateChief = (dir, g, tasks, task = tasks.find((t) => t.id === g.task)) => (g.kind === "replace" && g.chief) || task?.chief || g.chief || "";
const placeOf = (a) => (a ? `from ${VIA[a.via]} at ${a.at}` : "from a place and at a time that sage did not record");
function pickerOf(dir, gates, env) {
  const tasks = read(dir, "tasks"), session = sessionsIn(dir, env, { runs: gates.some(pendingOf) ? read(dir, "runs") : [], gates });
  return (g, chief = gateChief(dir, g, tasks)) => (chief && pendingOf(g) && session(chief).stop ? "" : chief);
}
function pickerText(dir, g, gates, env) {
  const chief = pickerOf(dir, gates, env)(g), row = chief && chiefs(dir).find((r) => r.id === chief);
  if (!chief) return "the next chief of this logbook picks it up";
  return row?.provider === "codex" ? `${chief} (codex) picks it up at its next turn: a message in its chat, or its next tool call` : `${chief}${row ? ` (${row.provider})` : ""} picks it up at its next step`;
}
function firstAnswer(g) {
  const pending = pendingOf(g), answer = g.answer || pending?.answer;
  if (!answer) return undefined;
  const after = pending ? ` No chief has picked it up yet, so the owner can take it back first: sage gate undo ${g.id}.` : moveOf(g) ? " To move later, run the preview again: sage move --preview."
    : breakdownLine(g) ? ` ${g.id} is a breakdown gate, and a breakdown gate answers once: for a change of mind, the chief proposes the milestone again (sage milestone propose <M>) and the owner answers the new gate. A dropped milestone does not come back: propose a new one.` : "";
  return `${g.id} has the answer "${visible(answer)}" already, ${placeOf(answeredOf(g))}: the first answer wins, so this answer is not recorded.${after} Nothing changed.`;
}
function latestStops(runs) {
  const last = new Map(), lead = new Map();
  for (const r of runs) {
    if (!last.has(r.task) || r.ended > last.get(r.task)) last.set(r.task, r.ended);
    if (r.role === "lead") lead.set(r.task, r);
  }
  return runs.filter(r => r.status !== "done" &&
    (r.role === "lead" ? r === lead.get(r.task) : r.ended === last.get(r.task)));
}
function applyAnswer(dir, gates, g, answer, { answered, picked }, opt, project, env) {
  if (g.task && !g.run && (!g.kind || g.kind === DESIGN_GATE)) {
    const stops = latestStops(read(dir, "runs").filter(r => r.task === g.task));
    const question = stops.findLast(r => r.status === "question");
    if (question && g.at >= question.ended) picked.question = question.id;
  }
  const handover = g.kind === "replace";
  Object.assign(g, { answer, answered: JSON.stringify(answered), picked: JSON.stringify(picked) });
  const adopted = g.kind === LINT_GATE && answer === OFFER_OPTIONS[0] ? adoptTask(dir, g, opt, project, env) : "";
  if (g.kind === LINT_GATE && answer === OFFER_OPTIONS[2]) logbookConfig(dir, ["lint_offer=never"]);
  const designed = g.kind === DESIGN_GATE ? designOutcome(dir, g, answer, picked.at, env) : undefined, lifted = holdOutcome(dir, gates, g, answer, project, env);
  write(dir, "gates", gates);
  const own = answer.startsWith("other: ") || answerOption(DESIGN_OPTIONS, answer) === 1;
  write(dir, "decisions", [...read(dir, "decisions"), { at: picked.at, task: g.task, decision: `${g.question} → ${answer}${handover ? " · nothing moved" : ""}`, why: own ? "the user's own words" : "the user's answer" }, ...(designed ? [{ at: picked.at, task: g.task, decision: `${g.id} design: ${designed}`, why: "the user's answer to a design question" }] : []),
    ...(lifted ? [{ at: picked.at, task: g.task, decision: `${g.id} hold: ${lifted}`, why: "the user's answer to a hold question" }] : [])]);
  if (handover) return `${g.id} answered · ${answer} · nothing moved: this question is of an older sage.${answer === "decline" ? "" : ` To take ${g.task} as the owner says, run sage pickup ${g.task} --why "<the owner's words>".`}`;
  return `${g.id} answered · ${answer}${adopted}${designed ? ` · ${designed}` : ""}${lifted ? ` · ${lifted}` : ""}`;
}
const lastDesignGate = (gates, task) => gates.filter((g) => g.kind === DESIGN_GATE && g.task === task).at(-1);
const peRan = (task, runs) => runs.some((r) => r.task === task.id && r.role === "pe" && r.status === "done");
const peOpen = (task, decisions, runs) => list(task.route).includes("pe") && !peRan(task, runs)
  && (!task.adoption || task.adoption.includes('"pe":"open"') || decisions.some((d) => d.task === task.id && addedIn(d).includes("pe")));
const designApproved = (gates, task) => [0, 1].includes(answerOption(DESIGN_OPTIONS, lastDesignGate(gates, task)?.answer));
function designGate(dir, project, id, opt, env) {
  if (id === undefined) refuse(`a design question belongs to its task: sage gate add <T> --design <the design's page or folder> --question "<q>" --recommend 1 --message <file>. Nothing changed.`);
  if (opt.options !== undefined) refuse(`a design question has three fixed choices (${DESIGN_OPTIONS.join(", ")}), so it takes no --options. Nothing changed.`);
  const task = taskOf(dir, id).task.id, design = String(opt.design);
  if (!designPathOk(design)) refuse(`--design names the design's page or folder in ${task}'s pages folder, for example designs/final or R12-final.html: 1 to ${PAGE_DEPTH} parts of letters, digits and . _ - (none that starts with a dot or holds ..), a page ending in .${Object.keys(PAGE_TYPES).join(", .")}. Nothing changed.`);
  const { problem } = designFiles(basename(dir), task, design, env);
  if (problem) refuse(`--design ${visible(design)} cannot be copied when the owner approves it: ${problem}. Save the design in the pages folder that sage pages ${task} prints, then ask again. Nothing changed.`);
  return design;
}
function designAnswerText(g, option, words) {
  const n = /^[1-3]$/.test(String(option ?? "")) ? Number(option) : 0;
  if (!n || (n === 2) !== (words !== undefined)) refuse(`${g.id} is a design question, so its answer is one of its three choices: --option 1 (${DESIGN_OPTIONS[0]}), --option 2 with --other-hex <the owner's words, as the hex of their UTF-8 bytes> (${DESIGN_OPTIONS[1]}), or --option 3 (${DESIGN_OPTIONS[2]}). Words go only with choice 2: after choice 2, ask the owner for the words. Nothing changed.`);
  return n === 2 ? withWords(need(words, "the owner's words: --other-hex gives only spaces")) : DESIGN_OPTIONS[n - 1];
}
function designOutcome(dir, g, answer, at, env) {
  const choice = answerOption(DESIGN_OPTIONS, answer), tasks = read(dir, "tasks"), task = tasks.find((t) => t.id === g.task), to = choice === 2 ? "designing" : "briefed";
  const moved = task?.state === "awaiting-you" ? (task.state = to, write(dir, "tasks", tasks), `${task.id} awaiting-you → ${to}`) : `${g.task} stays ${task?.state ?? "unknown"}`;
  if (choice === 2) return `${moved} · nothing copied: the owner asked for a new version`;
  let design;
  try { design = jsonCell(readRegular(gateMessageFile(dir, g.id), { link: false, max: KEPT_FILE_MAX }) ?? "")?.design; } catch {}
  return `${moved} · ${typeof design === "string" ? copyDesign({ dir, task: g.task, gate: g.id, design, answer, at }, env) : `not copied: sage cannot read the design that ${g.id} names in gates/${g.id}.json`}`;
}
function undoAnswer(dir, gates, g) {
  const pending = pendingOf(g), picked = pickedOf(g), answered = answeredOf(g);
  if (pending) {
    g.answered = "";
    write(dir, "gates", gates);
    write(dir, "decisions", [...read(dir, "decisions"), { at: now(), task: g.task, decision: `${g.id} board answer undone: ${pending.answer}`, why: "the user's undo, before any chief picked it up" }]);
    return `${g.id} undone · the board answer "${visible(pending.answer)}" is gone, and ${g.id} is open again.`;
  }
  if (!g.answer) refuse(`${g.id} has no answer, so there is nothing to undo. Nothing changed.`);
  if (answered?.via === "board" && picked) refuse(`${g.id} has the board answer "${visible(g.answer)}", and ${picked.chief || "the chief"} picked it up at ${picked.at}, so it acted already: an undo works only before the pickup. Nothing changed.`);
  refuse(`${g.id} has the answer "${visible(g.answer)}" ${placeOf(answered)}. An answer acts at once unless it comes from the board, so only a board answer that no chief picked up yet has an undo. Nothing changed.`);
}
function openOf(dir, me, env) {
  const all = read(dir, "gates"), tasks = read(dir, "tasks"), decisions = read(dir, "decisions"), gates = all.filter((g) => !g.answer && (pendingOf(g) || !endedByMerge(g, tasks.find((t) => t.id === g.task), decisions))), picker = gates.length ? pickerOf(dir, all, env) : undefined;
  return gates.filter((g) => [me, ""].includes(picker(g)));
}
function ownGates(project, { native, chief } = {}, env = process.env) {
  const place = locate(project, env), { dir } = place;
  const me = !place.shared ? "" : chief !== undefined ? (CHIEF.test(chief) ? chief : undefined) : rowOf(dir, native)?.id;
  const gates = me === undefined || !existsSync(join(dir, "tasks.tsv")) ? [] : openOf(dir, me, env);
  return { dir, me, gates, open: gates.filter((g) => !pendingOf(g)).map((g) => g.id), pending: pickable(dir, gates).map((g) => ({ id: g.id, task: g.task, ...pendingOf(g) })),
    said: (id) => read(dir, "gates").filter((g) => g.id === id && g.answer).map((g) => `${id}${g.task ? ` (${g.task})` : ""} has the owner's answer "${visible(g.answer)}" ${placeOf(answeredOf(g))}.`)[0] };
}
const pickable = (dir, gates) => (archivedIn(dir) ? [] : gates.filter(pendingOf));

function pickupAnswers(project, native, env = process.env) {
  const { dir, me, pending } = ownGates(project, { native }, env);
  if (!pending.length) return [];
  return withLock(dir, () => {
    ready(dir, env);
    const lines = pickable(dir, openOf(dir, me, env)).map((g) => pickOne(dir, g.id, me, project, env));
    status(dir, true);
    return lines;
  });
}
function pickOne(dir, id, me, project, env) {
  const gates = read(dir, "gates"), g = gates.find((x) => x.id === id), { at: asked, answer } = pendingOf(g), at = now();
  const before = gateChief(dir, g, read(dir, "tasks")), left = () => {
    const facts = workFacts(dir, env), task = before && before !== me && facts.rows.tasks.find((t) => t.id === g.task), held = task && factsOf(task, facts).held;
    return task ? ` · ${g.task} was with ${before}, whose session stopped: ${held ? `it is not free: ${held}. When the owner says in your chat to take it: sage pickup ${g.task} --why "<the owner's words>"` : `to go on with it, run sage pickup ${g.task}`}` : "";
  };
  const head = `${g.id}${g.task ? ` (${g.task})` : ""}: the owner answered "${visible(answer)}" on the board at ${asked}`;
  try {
    return `${head}. Picked up at ${at}, so it has no undo now: ${applyAnswer(dir, gates, g, answer, { answered: { at: asked, via: "board" }, picked: { chief: me, at } }, me ? { chief: me } : {}, project, env)}${left()}`;
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    const fresh = read(dir, "gates");
    fresh.find((x) => x.id === id).answered = "";
    write(dir, "gates", fresh);
    write(dir, "decisions", [...read(dir, "decisions"), { at, task: g.task, decision: `${g.id} board answer not applied: ${answer}`, why: oneLine(error.message) }]);
    return `${head}, and it cannot act: ${error.message.replace(/ Nothing changed\.?/g, "")} So sage cleared that answer, and ${g.id} is open again: tell the owner why, and ask again.`;
  }
}
const RUN_TEXT_MAX = 1 << 20;
function keepRunText(project, { kind, run, task, text }, env = process.env) {
  if (!["briefs", "reports"].includes(kind) || !/^R[1-9]\d*$/.test(String(run)) || typeof text !== "string" || !text.trim() || Buffer.byteLength(text) > RUN_TEXT_MAX) refuse("a kept brief or report needs its kind (briefs or reports), its run id and its text (at most 1 MiB). Nothing kept.");
  const dir = storeDir(project, env), row = read(dir, "runs").find((r) => r.id === run);
  if (!row || (task !== undefined && row.task !== task)) refuse(`${run} is not a run${task === undefined ? "" : ` of ${task}`} in this logbook, so its text is not kept.`);
  const folder = join(dir, kind), file = join(folder, `${run}.md`), temp = join(folder, `.${run}-${randomUUID()}.tmp`);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  writeFileSync(temp, text, { mode: 0o600, flag: "wx" });
  renameSync(temp, file);
  return file;
}
function prRepository(project) {
  try { return githubRemote(readLocalGit(projectRoot(resolve(project)), ["config", "--get", "remote.origin.url"]).toString().trim()); } catch { return undefined; }
}
function usersPartBar(project, task, env) {
  const repository = prRepository(project);
  if (!repository || !task.pr) return;
  const again = `then move ${task.id} to verified again. Nothing changed.`;
  let text;
  try { text = usersPart(pullRequestBody(task.pr, repository, project, env)); }
  catch (error) { refuse(`${task.id} reaches verified only when the description of PR ${task.pr} has its "${USERS_TITLE}" part, and sage cannot read the description: ${error.message}. Check gh (gh auth status), ${again}`); }
  if (!text) refuse(`PR ${task.pr} of ${task.id} has no "${USERS_TITLE}" part (at most 64 KiB) in its description, so the board would have no text for this change. Add the heading "## ${USERS_TITLE}" with what the user can now see or do (or one line that says that nothing changes for users): gh pr edit ${task.pr} --body-file <file>, ${again}`);
}
const EVAL_BUILDS = (who) => `${who} has a build block, and the kind eval is for an investigation: it measures sage and ends at concluded, when a pull request changes its page under ${EVALS_FOLDER}. Frame the build as its own task with another kind. Nothing changed.`;
function evalPageBar(project, { task, walked }, changes, env) {
  const given = changes.filter((kv) => kv.startsWith("page=")).map((kv) => kv.slice(5)), concludes = walked.slice(1).includes("concluded");
  if (given.length > 1) refuse(`give page= once: the number of the one pull request that changes the eval's page. Nothing changed.`);
  if (given.length && (!concludes || task.kind !== "eval")) refuse(`page= names the pull request of an eval's page, only with the move to concluded of a task of kind eval: sage task <T> set state=concluded page=<PR>. ${task.id} ${task.kind === "eval" ? "does not move to concluded here" : "is not of kind eval"}. Nothing changed.`);
  if (!concludes || task.kind !== "eval") return undefined;
  const pr = given[0], rule = `${task.id} is of kind eval, so its result counts only when a pull request that adds or changes its page under ${EVALS_FOLDER} is open or merged and names ${task.id} in its title or body`;
  const again = `then run again: sage task ${task.id} set state=concluded page=${pr ?? "<PR>"}. Nothing changed.`;
  if (pr === undefined) refuse(`${rule}. Open that pull request (docs/evals/README.md gives the rules of the pages), ${again}`);
  if (!PR.test(pr)) refuse(`page= takes a pull request number, with only its digits and no leading zero, for example page=5; not ${JSON.stringify(pr)}. Nothing changed.`);
  if (!prRepository(project)) refuse(`${rule}, and this project has no GitHub remote origin, so sage cannot read PR ${pr}. Add the remote (git remote add origin <the GitHub URL>), ${again}`);
  let pull;
  try { pull = evalPagePull(pr, project, env); }
  catch (error) { refuse(`${rule}, and sage cannot read PR ${pr} from GitHub: ${error.message}. Check gh (gh auth status) and the network, ${again}`); }
  if (pull.state === "closed") refuse(`${rule}, and PR ${pr} is closed without a merge. Reopen it or open a new one, ${again}`);
  if (!pull.pages.length) refuse(`${rule}, and PR ${pr} changes no file under ${EVALS_FOLDER}. Add the page or its change to PR ${pr}, ${again}`);
  if (!new RegExp(`(^|[^A-Za-z0-9_])${task.id}(?![0-9])`).test(pull.text)) refuse(`${rule}, and PR ${pr} does not name ${task.id}. Add ${task.id} to its title or body (gh pr edit ${pr} --body-file <file>), ${again}`);
  return { pr, ...pull };
}
function keepUsersText(dir, project, task, env) {
  const repository = prRepository(project);
  if (!repository || !task.pr) return "";
  const what = `PR ${task.pr}'s "${USERS_TITLE}"`;
  let text;
  try { text = usersPart(pullRequestBody(task.pr, repository, project, env)); }
  catch (error) { return ` · ${what} is not kept: ${error.message}`; }
  if (!text) return ` · PR ${task.pr} has no "${USERS_TITLE}" part (at most 64 KiB), so the board has no text for this change`;
  const folder = join(dir, USERS_FOLDER), temp = join(folder, `.${task.id}-${randomUUID()}.tmp`);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  writeFileSync(temp, `${text}\n`, { mode: 0o600, flag: "wx" });
  renameSync(temp, join(folder, `${task.id}.md`));
  return ` · kept ${what} for the board`;
}
const gateMessageFile = (dir, id) => join(dir, "gates", `${id}.json`);
function readMessage(file, json, project, env) {
  let text = json;
  if (file !== undefined) {
    try { text = readRegular(resolve(file), { link: false, max: MESSAGE_MAX, encoding: "utf8" }); } catch { text = undefined; }
    if (text === undefined) refuse(`${file} is not a JSON file of at most 1 MiB that sage can read. Nothing written.`);
  }
  if (Buffer.byteLength(text) > MESSAGE_MAX) refuse("the message's JSON is over 1 MiB. Nothing written.");
  let input;
  try { input = JSON.parse(text); } catch (e) { refuse(`the message is not JSON: ${e.message}. Nothing written.`); }
  if (/#pair=/i.test(text.replace(/\\u([0-9a-f]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16))))) refuse("the message holds #pair=, the mark of a board pairing link. A pairing link opens the board for one browser, so it goes in the chat text only, never in a message or its page. Take it out. Nothing written.");
  const logbook = basename(storeDir(project, env)), named = [];
  const pages = (blocks, depth = 0) => (Array.isArray(blocks) ? blocks : []).forEach((b) => {
    if (b?.t === "section" && depth < MAX_SECTIONS) pages(b.body, depth + 1);
    if (b?.t !== "page") return;
    named.push(b);
    if (!TASK_ID.test(String(b.task)) || typeof b.file !== "string" || !pageType(b.file))
      refuse(`a page block names its page as { t: page, title, task, file }: a task id and a file in that task's pages folder that the board serves: 1 to ${PAGE_DEPTH} parts of letters, digits and . _ - (none that starts with a dot or holds ..), ending in .${Object.keys(PAGE_TYPES).join(", .")}; not ${JSON.stringify({ task: b.task, file: b.file })}. Nothing written.`);
    b.path = join(pagesDir(project, b.task, env), b.file);
    b.url = pageUrl(logbook, b.task, b.file, boardPort(env));
    let there;
    try { there = lstatSync(b.path); } catch {}
    if (!there) refuse(`the page block "${b.title}" names ${b.path}, and it does not exist. Save the page there first. Nothing written.`);
    const folder = pageTaskFolder(logbook, b.task, env);
    if (!folder || !pageFile(folder, b.file)) refuse(`the page block "${b.title}" names ${b.path}, and the board serves only a regular file with one name that it can read, of at most 16 MiB, with no link in its path or in the pages folders. Save the page itself there. Nothing written.`);
  });
  pages(input?.blocks);
  return { input, logbook, named };
}
function writeMessage(project, taskId, { input, logbook }, shape, env) {
  const folder = taskId && pagesDir(project, taskId, env);
  const port = boardPort(env), down = () => (boardAnswers(env) ? undefined : boardDownLine());
  const out = renderMessage(input, folder ? { pagePath: (name) => join(folder, name), pageUrl: (name) => pageUrl(logbook, taskId, name, port), down } : { down });
  if (out.problems) refuse(`the message is not in its kind's shape, so ${shape}. Nothing written.\n${out.problems.map((p) => `- ${p}`).join("\n")}`);
  if (!out.page) return out.text;
  if (!folder) refuse("the message has a long form, a picture or a toggle, so it needs a page, and a page lives in a task's pages folder: give the gate its task. Nothing written.");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  if (!pageTaskFolder(logbook, taskId, env)) refuse(`the pages folder ${folder} is a link, or the pages folder or the logbook folder above it is one, and the board serves no page through a link. Make each a real folder. Nothing written.`);
  const temp = `${out.page.path}.${randomUUID()}.tmp`;
  writeFileSync(temp, out.page.html, { mode: 0o600, flag: "wx" });
  renameSync(temp, out.page.path);
  return out.text;
}
const MESSAGE_PAGE = new RegExp(`^(?:${Object.keys(MESSAGE_KINDS).map((k) => k.replace(/ /g, "-")).join("|")})-[0-9a-f]{8}\\.html$`);
const workPages = (folder) => {
  try { return readdirSync(folder, { recursive: true }).filter((f) => pageType(f) && !MESSAGE_PAGE.test(f) && f !== LOOKS_PAGE).sort(); } catch (e) { if (e.code === "ENOENT") return []; throw e; }
};
const PAGE_FORM = '{ "t": "page", "title": "<what to look at>", "task": "<T>", "file": "<file in that task\'s pages folder>" }';
function questionMessage(file, project, taskId, env) {
  if (file === undefined) refuse(`a question to the owner names what to look at: give --message <the JSON file of a question message> ({ kind: "question", title, blocks }), with a Page block ${PAGE_FORM} for the main page when the task has pages. Nothing changed.`);
  const given = readMessage(file, undefined, project, env);
  if (given.input?.kind !== "question") refuse(`--message is the file of a question message ({ kind: "question", title, blocks }), not of ${JSON.stringify(given.input?.kind ?? null)}. Nothing written.`);
  const pages = taskId && !given.named.length ? workPages(pagesDir(project, taskId, env)) : [];
  if (pages.length) refuse(`${taskId}'s pages folder holds ${pages.length === 1 ? "a page" : `${pages.length} pages`} (${pages.slice(0, 5).join(", ")}${pages.length > 5 ? ", …" : ""}), so the question names the main one: add a Page block ${PAGE_FORM.replace("<T>", taskId)} to the message's blocks; it may name another task's page. Nothing written.`);
  return given;
}
function holdAnswers(input) {
  const tables = (Array.isArray(input?.blocks) ? input.blocks : []).filter((b) => b?.t === "table" && Array.isArray(b.rows) && b.rows.every(Array.isArray));
  const said = tables.length === 1 ? pickFirst(tables[0]).rows.map((r) => String(r[0] ?? "").replace(/\(my\s+pick\)/i, "")) : [];
  const answers = said.map((a) => HOLD_OPTIONS.find((o) => looks(o) === looks(a)));
  if (answers.length === HOLD_OPTIONS.length && new Set(answers).size === answers.length && !answers.includes(undefined)) return answers;
  refuse(`a hold question has three fixed answers: ${HOLD_OPTIONS.map((o) => `"${o}"`).join(", ")}. So its message has one table, and its Answer column holds each of them once, word for word, and nothing else; the gate numbers them in the order that the owner reads them (the pick first), so the owner's answer n is --option n. ${tables.length === 1 ? `The message's answers are ${said.map((a) => `"${visible(a.trim())}"`).join(", ")}.` : `The message has ${tables.length} tables.`} Put the details of each answer, such as what one more round fixes, in its Next cell. Nothing changed.`);
}
function keepGateMessage(dir, g, { message, text, design }) {
  const folder = join(dir, "gates"), file = gateMessageFile(dir, g.id), temp = join(folder, `.${g.id}-${randomUUID()}.tmp`);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  writeFileSync(temp, `${JSON.stringify({ gate: g.id, task: g.task, at: g.at, message, text, ...(design ? { design } : {}) })}\n`, { mode: 0o600, flag: "wx" });
  renameSync(temp, file);
}

function branchHeld(project, branch, to, env) {
  if (!branch) return "";
  let list = "";
  try { list = git(["-C", project, "worktree", "list", "--porcelain", "-z"], env); } catch { return ""; }
  const holder = list.split("\0\0").map((record) => record.split("\0")).find((lines) => lines.includes(`branch refs/heads/${branch}`))?.find((line) => line.startsWith("worktree "))?.slice("worktree ".length);
  if (!holder) return "";
  const count = (...args) => { try { return git(["-C", holder, ...args], env).split("\n").filter(Boolean).length; } catch { return 0; } };
  const files = count("status", "--porcelain"), commits = count("rev-list", "HEAD", "--not", "--remotes");
  const work = [files && `${files} uncommitted ${files === 1 ? "file" : "files"}`, commits && `${commits} ${commits === 1 ? "commit that is" : "commits that are"} not pushed`].filter(Boolean).join(" and ");
  const then = `Then ${to} checks out ${branch} in its own worktree.`;
  if (/[\x00-\x1f\x7f]/.test(holder)) return `\n${branch} is checked out in another worktree, and git checks out a branch in one worktree only. That worktree's path has a control character, so sage prints no command for it: find it with git worktree list, and run git switch --detach in it, which keeps its files. ${then}`;
  return `\n${branch} is checked out in the worktree ${holder}${work && `, with ${work}`}, and git checks out a branch in one worktree only. To free it, with its files kept, run this command:\ngit -C '${holder.replaceAll("'", "'\\''")}' switch --detach\n${then}`;
}
function leadProblem(view, lead, request, project, env = process.env) {
  const head = () => { const branch = view.task(lead.task)?.branch; return branch ? branchTip(project, branch, env) : ""; };
  return leadPolicy(request, { lead, view, ofTask, branchOfTask, head, proof: (finding) => proofOf(view.dir, finding, "fix", undefined, head) });
}

const askedMilestone = (id, renamed) => (id === undefined ? undefined : (renamed.get(id) ?? id));

function guard(dir, cmd, pos, opt, project, env) {
  const need = writerClass(cmd, pos, opt);
  if (namesNoChief(need.kind)) return undefined;
  const known = (chief) => chiefs(dir).some((r) => r.id === chief) || refuse(`${visible(chief)} is not a chief of this logbook (${join(dir, "chiefs.tsv")}). Nothing changed.`);
  if (need.kind === "owner" && opt.lead === undefined) return opt.chief !== undefined && known(opt.chief) ? opt.chief : undefined;
  const name = [cmd, ...pos.slice(0, 1)].join(" ");
  if (opt.chief !== undefined && opt.lead !== undefined) refuse(`${name} takes --chief or --lead, not both. Nothing changed.`);
  const lead = opt.lead === undefined ? undefined : read(dir, "runs").find((r) => r.id === opt.lead && r.role === "lead" && r.status === "running")
    ?? refuse(`${visible(opt.lead)} is not a running lead run, so this lead writes nothing. Report to your chief. Nothing changed.`);
  const why = lead && leadProblem(logbookView(project, env), lead, leadRequest(cmd, pos, opt), project, env);
  if (why) refuse(`${why} Nothing changed.`);
  const chief = lead?.chief ?? opt.chief ?? refuse(`this logbook is shared, and a command with no chief only reads: add --chief <your C id> to ${name}. Nothing changed. Only a chief's session writes here. A Codex chief writes through the sage tools, which add its id. A terminal with no chief session only reads. In a Claude session, run this write again as one command of its own, with the tool's full path and not a variable, and the hook adds your id. If a lead's write in that form is still refused, its run is not linked to it any more: the lead ends with STATUS blocked, and its chief starts a new lead run.`);
  if (!lead) known(chief);
  const id = need.kind === "task" && (need.task ?? read(dir, "runs").find((r) => r.id === need.run)?.task), task = id && read(dir, "tasks").find((t) => t.id === id);
  const bar = task && ownerBar(dir, task, chief, env, !!lead);
  if (bar) throw Object.assign(new Refusal(bar), { code: "other-chief" });
  if (lead && !mayRun(lead)) write(dir, "runs", read(dir, "runs").map((r) => (r.id === lead.id ? { ...r, started: now() } : r)));
  return chief;
}

function chiefFor(project, native, env = process.env, known = false) {
  const { dir, shared } = locate(project, env);
  if (!shared) return undefined;
  return rowOf(dir, native)?.id ?? (known ? undefined : withLock(dir, () => chiefRow(dir, native).id));
}

function chiefLink(project, native, chief, from, env = process.env) {
  const { dir, shared } = locate(project, env);
  return shared && CHIEF.test(chief ?? "") && typeof from === "string" ? withLock(dir, () => chiefRow(dir, native, chief, from)?.id) : undefined;
}

function actorOptions(project, [cmd, ...rest], { native, leadTask }, env = process.env) {
  const { pos, opt } = parse(cmd, rest);
  if (cmd === "merge-check") return locate(project, env).shared ? [`--chief=${chiefFor(project, native, env)}`] : [];
  const kind = writerClass(cmd, pos, opt).kind, answers = cmd === "gate" && pos[0] === "answer" && !leadTask;
  if (kind === "artifact") {
    const me = !leadTask && opt.project === project && chiefFor(project, native, env);
    if (!me) refuse("A preview needs a chief session of this shared project.");
    return [`--chief=${me}`];
  }
  if (namesNoChief(kind) || (kind === "owner" && !answers) || !locate(project, env).shared) return [];
  if (answers) return ((me) => (me ? [`--chief=${me}`] : []))(chiefFor(project, native, env, true));
  if (!leadTask) return [`--chief=${chiefFor(project, native, env)}`];
  const run = logbookView(project, env).leadRun(leadTask) ?? refuse(`${leadTask} has no running lead run, so this lead writes nothing. Report to your chief. Nothing changed.`);
  return [`--lead=${run.id}`];
}

function makeLogbook(dir, project, env) {
  mkdirSync(join(dir, "briefs"), { recursive: true });
  mkdirSync(join(dir, "reports"), { recursive: true });
  return change("init", [], Object.create(null), dir, env, [], project);
}

function writeConfig(root, values) {
  const file = join(root, "config.json");
  mkdirSync(root, { recursive: true });
  withLock(root, () => {
    fileOrNone(file);
    swap(file, JSON.stringify({ ...savedIn(root), ...values }, null, 2) + "\n");
  });
}

function raiseCounts(shared, env) {
  const file = join(shared, "config.json"), held = savedIn(shared), roots = [...new Set([sageRoot(env), ...legacyRoots(env)])], raised = SHARED_KEYS.filter((key) => key !== "max_agents");
  if (raised.some((key) => Object.hasOwn(held, key))) return;
  const next = Object.fromEntries(raised.map((key) => {
    const values = roots.map((root) => [root, config({ ...env, SAGE_HOME: root })[key]]);
    const bad = values.find(([, value]) => value === "invalid");
    if (bad) refuse(`${key} in ${join(bad[0], "config.json")} is not a number, so sage cannot take the largest count for the shared root. Nothing changed. Set it to a whole number first.`);
    return [key, Math.max(...values.map(([, value]) => value))];
  }));
  fileOrNone(file);
  swap(file, JSON.stringify({ ...held, ...next }, null, 2) + "\n");
}

const chiefTag = (opt) => (opt.chief === undefined ? {} : { chief: opt.chief });
const checkoutTag = (dir, project, env) => (isShared(dir, env) ? { checkout: locate(project, env).row.root } : {});

function milestoneSet(dir, asked, changes) {
  const [milestones, decisions] = ["milestones", "decisions"].map((t) => read(dir, t));
  const id = askedMilestone(asked, renamedIds(decisions)), m = milestones.find((p) => p.id === id) ?? missing(`milestone ${visible(asked)}`, milestones.map((p) => p.id));
  if (!changes.length || changes.some((kv) => !kv.startsWith("release="))) refuse(`milestone <M> set takes release=<name>, or release=none to take the milestone out of its release. Nothing changed.`);
  if (changes.length > 1) refuse(`${m.id} is in at most one release: give release= once. Nothing changed.`);
  const was = m.release ?? "", to = releaseValue(changes[0].slice("release=".length), read(dir, "releases"), m.id);
  if (to !== was) {
    write(dir, "milestones", milestones.map((p) => (p === m ? { ...p, release: to } : p)));
    write(dir, "decisions", [...decisions, { at: now(), task: "", decision: `${m.id} release ${was || "none"} → ${to || "none"}`, why: "milestone set" }]);
  }
  return `${m.id} · release ${to || "none"} · name: ${oneLine(m.name)}`;
}

function act(cmd, pos, opt, dir, env, skip, project) {
  const [sub, id, ...more] = pos;
  switch (cmd) {
    case "task-adopt": {
      if (pos.length !== 1) refuse("task-adopt takes one destination task id.");
      if (isShared(dir, env)) refuse(`this logbook is shared, so task-adopt takes in no task: the other provider's tasks are in it already. A session takes a free task with sage pickup <T>. Nothing changed.`);
      const { tasks, task } = taskOf(dir, need(sub, "the destination task id"));
      const provider = need(opt["source-provider"], "--source-provider"), sourceTask = need(opt["source-task"], "--source-task");
      const path = need(opt["source-logbook"], "--source-logbook"), pr = need(opt.pr, "--pr"), branch = branchOf(need(opt.branch, "--branch"));
      if (!/^[a-z][a-z0-9-]*$/.test(provider) || !TASK_ID.test(sourceTask) || !isAbsolute(path) || !PR.test(pr)) refuse("adoption needs a provider name, source task id, absolute source logbook and PR number. Nothing changed.");
      let source;
      try { source = realpathSync(path); } catch { refuse("the source logbook does not exist. Nothing changed."); }
      const identity = { provider, task: sourceTask, logbook: source, project: projectRoot(project), pr, branch };
      if (source === realpathSync(dir) || basename(source) !== basename(dir)
        || checkoutLine(readRegular(join(source, "checkout.txt"))) !== identity.project) refuse("the source logbook must belong to this project under another provider root. Nothing changed.");
      const prior = adoptionOf(task);
      if (prior) {
        if (Object.entries(identity).some(([key, value]) => prior[key] !== value)) refuse(`${task.id} already has a conflicting adoption. Nothing changed.`);
        return `${task.id} adopted (already recorded) · ${provider} ${sourceTask} · PR ${pr} · ${branch} · round ${task.round}`;
      }
      if (existsSync(join(source, ".lock"))) refuse("the source logbook is busy. Nothing changed.");
      const book = check(source), sourceRows = rowsOf(book.tasks), matches = sourceRows.filter(t => t.id === sourceTask);
      if (matches.length !== 1) refuse("the source task is missing or ambiguous. Nothing changed.");
      const old = matches[0];
      if (old.adoption || !ofTask(sourceTask, branch) || (old.branch && old.branch !== branch) || prNumber(old.pr) !== pr
        || !builds(old) || ENDED.includes(old.state) || !/^\d+$/.test(old.round) || !Number.isSafeInteger(Number(old.round))) refuse("the source task, PR or branch does not match this adoption. Nothing changed.");
      const sourceEnv = { ...env, SAGE_HOME: dirname(source) }, sourceConfig = config(sourceEnv);
      const broken = Object.keys(sourceConfig).find(k => sourceConfig[k] === "invalid");
      if (broken) refuse(`the source ${broken} is not a number. Nothing changed.`);
      const decisions = read(dir, "decisions"), ledger = read(dir, "ledger"), runs = read(dir, "runs");
      const claims = (t, decisions, ledger, runs) => prsOf(t, decisions, ledger).has(pr) || sameBranch(t.branch, branch)
        || runs.some(r => r.task === t.id && sameBranch(r.branch, branch));
      const claimed = tasks.find(t => t.id !== task.id && claims(t, decisions, ledger, runs));
      if (claimed) refuse(`${claimed.id} already claimed this PR or branch. Nothing changed.`);
      const sourceClaim = sourceRows.find(t => t.id !== sourceTask && claims(t, rowsOf(book.decisions), rowsOf(book.ledger), rowsOf(book.runs)));
      if (sourceClaim) refuse(`${sourceClaim.id} also claims the source PR or branch. Adopt shared work only after the owner resolves its task mapping. Nothing changed.`);
      if (!["framed", "briefed"].includes(task.state) || !builds(task) || (task.branch && task.branch !== branch) || (task.pr && task.pr !== pr)
        || [...prsOf(task, decisions, ledger)].some(n => n !== pr) || runs.some(r => r.task === task.id && (!r.ended || !["blocked", "failed"].includes(r.status)))
        || ledger.some(r => r.task === task.id) || read(dir, "findings").some(f => f.task === task.id)) refuse("adoption needs a framed or briefed destination with only ended blocked or failed runs, no findings or verdicts, and no conflicting PR/branch history. Nothing changed.");
      if (list(old.risk).some(r => !RISKS.includes(r)) || list(old.route).some(b => !BLOCKS.includes(b))) refuse("the source route or risk flags are unknown. Nothing changed.");
      let head;
      try { head = pullRequestHead(pr, project, env); } catch (error) { refuse(`adoption cannot check the PR: ${error.message}. Nothing changed.`); }
      if (head !== branch) refuse("the PR head branch does not match this adoption. Nothing changed.");
      const graph = graphOf(dir);
      const adopted = { ...task, pr, branch, round: Math.max(Number(task.round), Number(old.round)),
        risk: RISKS.filter(r => list(task.risk).includes(r) || list(old.risk).includes(r)).join(","),
        route: BLOCKS.filter(b => list(task.route).includes(b) || list(old.route).includes(b)).join(","),
        adoption: JSON.stringify({ version: 1, ...identity, round: Number(old.round), cycles: cyclesFor(old, sourceConfig), digest: createHash("sha256").update(JSON.stringify(old)).digest("hex"), at: now() }) };
      if (old.size === "large") adopted.size = "large";
      apartFromPilot(adopted, graph, decisions, ledger, "pr", prsOf(task, decisions, ledger));
      if (existsSync(join(source, ".lock")) || JSON.stringify(check(source)) !== JSON.stringify(book)
        || JSON.stringify(config(sourceEnv)) !== JSON.stringify(sourceConfig)) refuse("the source changed during adoption. Nothing changed.");
      const added = rowsOf(book.decisions).filter((d) => d.task === sourceTask).flatMap((d) => addedRow(d, (b) => VERDICT[b])).map(({ at, decision, why }) => ({ at, task: task.id, decision, why }));
      Object.assign(task, adopted);
      if (added.length) write(dir, "decisions", [...decisions, ...added]);
      write(dir, "tasks", tasks);
      return `${task.id} adopted · ${provider} ${sourceTask} · PR ${pr} · ${branch} · round ${task.round}; fresh destination reviews and QA required`;
    }
    case "config":
      return logbookConfig(dir, pos);
    case "pickup": {
      if (sub !== undefined) return take(dir, taskOf(dir, sub).task.id, opt.chief, cell(opt.why), project, env);
      return workList({ ...workFacts(dir, env), graph: graphOf(dir), label: taskLabel, holder: (chief) => chiefLabel(dir, chief) });
    }
    case "init":
      for (const t of Object.keys(TABLES).reverse()) if (!existsSync(join(dir, `${t}.tsv`))) write(dir, t, []);
      if (!existsSync(join(dir, "standing.md"))) put(join(dir, "standing.md"), STANDING);
      return `logbook ${dir}`;
    case "logbook": {
      if (sub !== "repair") return dir;
      const change = opt["accept-change-loss"] ? stuckChange(dir, skip, env) : undefined;
      const tables = skip.map((table) => {
        const file = join(dir, `${table}.tsv`);
        try {
          sheet(dir, table);
        } catch {
          const aside = lstatSync(file, { throwIfNoEntry: false }) ? lostName(file) : "";
          return { table, file, aside, was: aside ? `; its old file is ${aside}` : "" };
        }
        return refuse(`${file} passes the logbook check, so it has nothing to repair. Nothing changed.`);
      });
      const decided = tables.map(({ table, was }) => ({ at: now(), task: "", decision: `${table}.tsv started again without rows${was}`, why: "the user accepts the loss of its rows" }));
      if (change) decided.push({ at: now(), task: "", decision: `saved change${change.request} moved aside to ${change.aside}`, why: "the owner accepts the loss of this saved change" });
      const trail = tables.find((t) => t.table === "decisions");
      if (trail?.aside) renameSync(trail.file, trail.aside);
      let floors = [];
      try { floors = trail ? idFloors(movedFrom(dir)) : []; } catch {}
      const keys = trail ? keyFloors(dir) : [];
      write(dir, "decisions", [...(trail ? [] : read(dir, "decisions")), ...decided, ...floors, ...keys]);
      if (change) renameSync(change.marker, change.aside);
      for (const { table, file, aside } of tables.filter((t) => t !== trail)) {
        if (aside) renameSync(file, aside);
        write(dir, table, []);
      }
      const kept = tables.filter((t) => t.aside);
      const old = kept.length === 1 ? (tables.length === 1 ? `; its old file is ${kept[0].aside}` : `; the old file of ${kept[0].table}.tsv is ${kept[0].aside}`) : kept.length ? `; the old files are ${kept.map((t) => t.aside).join(" and ")}` : "";
      const restarted = tables.length ? `${tables.map((t) => `${t.table}.tsv`).join(" and ")} started again without rows${old}. The decision${tables.length === 1 ? " is" : "s are"} in decisions.tsv.${floors.length ? " The move's id floors are in it again, from the old logbooks." : ""}` : "";
      return change ? [restarted, lostChangeLine(dir, change)].filter(Boolean).join(" ") : restarted;
    }
    case "chief": {
      if (sub !== "name" || !CHIEF.test(id ?? "")) refuse(`chief takes: chief name C<n> <name>. With no name, it clears the name, and the board shows the default name. Nothing changed.`);
      if (!isShared(dir, env)) refuse(`${visible(project)} has no shared logbook, and only a shared logbook has chiefs. Nothing changed.`);
      if (!chiefs(dir).some((r) => r.id === id)) refuse(`${id} is not a chief of this logbook (${join(dir, "chiefs.tsv")}). Nothing changed.`);
      const name = more.join(" ").normalize("NFC"), why = name && nameProblem(name), file = join(dir, NAMES_FILE);
      if (why) refuse(`the name "${visible(name)}" ${why}. Nothing changed.`);
      let names;
      try {
        const read = chiefNames(JSON.parse(readRegular(file, { link: false, max: 1 << 20 }) ?? "{}"));
        if (read.bad.length) throw new Error(read.bad.join("; "));
        names = read.names;
      }
      catch (error) { refuse(`${file} is damaged (${error.message}), so sage cannot change a name. Nothing changed. Ask the owner to fix or remove it.`); }
      const rest = Object.fromEntries(Object.entries(names).filter(([key]) => key !== id));
      swap(file, `${JSON.stringify(name ? { ...rest, [id]: name } : rest, null, 2)}\n`);
      return name ? `${id} is named "${name}" now.` : `${id} has no name now, so the board shows its default name.`;
    }
    case "observe": {
      const { task } = taskOf(dir, need(sub, "the task id"));
      if (pos.length === 2 && pos[1] === "files") return observeFiles(dir, project, task, env);
      if (pos.length !== 1) refuse("observe takes one task id and explicit observation options, or a task id and the word files");
      return addObservation(dir, task, (captured) => {
        const encoded = need(opt["data-hex"], "--data-hex");
        if (encoded.length > OBSERVATION_DATA_MAX_BYTES * 2) refuse("observation data exceeds 64 KiB");
        const decoded = unhex(encoded);
        if (decoded === undefined) refuse("--data-hex must be the hex of UTF-8 JSON");
        return { kind: opt.kind, source: opt.source, basis: opt.basis, observedAt: opt["observed-at"], data: JSON.parse(decoded) };
      });
    }
    case "standing": {
      const text = (readRegular(join(dir, "standing.md")) ?? "").trimEnd();
      if (sub === "add") {
        const n = (text.match(/^\d+\./gm) ?? []).length + 1, roles = opt.for === undefined ? null : orderRoles(opt.for);
        const mark = !roles ? "" : roles.length === 1 && roles[0] === "chief" ? "[chief only] " : `[for: ${roles.join(", ")}] `;
        put(join(dir, "standing.md"), `${text}\n${n}. ${mark}${cell(need([id, ...more].join(" "), "the order's text"))}\n`);
        return `standing order ${n} added${roles ? ` for ${roles.join(", ")}` : ""}`;
      }
      if (sub === "retire" || sub === "chief") return markOrder(dir, text, sub, id, more, opt.why);
      if (sub !== undefined) refuse(`standing takes add, retire or chief, not ${visible(sub)}. To read the orders, run sage standing with no word after it.`);
      return [testsOnMac(dir) && TESTS_ON_MAC, opt.all === undefined ? ordersFor(text, opt.chief !== undefined, opt.role) : text].filter(Boolean).join("\n\n");
    }
    case "task": {
      if (sub === "add") {
        const size = need(opt.size, "--size");
        if (!SIZES[size]) refuse(`size is one of ${Object.keys(SIZES).join(", ")}`);
        const risk = list(opt.risk);
        const odd = [...risk.filter((r) => !RISKS.includes(r)), ...list(opt.add).filter((b) => !BLOCKS.includes(b))];
        if (odd.length) refuse(`unknown: ${odd.join(", ")}. Risks: ${RISKS.join(", ")}. Blocks: ${BLOCKS.join(", ")}`);
        if (size === "investigate" && list(opt.add).includes("build")) refuse(`an investigation changes no code, so it takes no build block. Frame the build as its own task: sage task add --size ${BUILD_SIZE_LIST}`);
        const why = opt.add ? need(opt.why, "--why for the added blocks") : "";
        const graph = graphOf(dir), next = { id: nextId(dir, "T"), state: "framed" };
        const tags = { priority: priorityOf(opt.priority), name: taskNameOf(opt.name, [...graph.byId.values()]), ...(opt.kind !== undefined ? { kind: tag("kind", opt.kind) } : {}), ...chiefTag(opt) };
        if (opt.waits !== undefined) tags.waits = waitsValue(next, opt.waits, [...graph.byId.values()]);
        if (opt.milestone !== undefined) tags.milestone = milestoneValue(next, opt.milestone, graph);
        if (tags.kind === "eval" && size !== "investigate") refuse(EVAL_BUILDS("an eval task"));
        const byDefault = arenaByDefault(size, tags.kind, list(opt.add));
        const noArena = opt["no-arena"] === undefined ? undefined : cell(opt["no-arena"]);
        if (noArena !== undefined && !byDefault) refuse(`--no-arena takes the arena out of a large task of kind ${ARENA_KINDS.join(" or ")}, which gets it by default, and this task ${list(opt.add).includes("arena") ? "adds it with --add arena" : "has no arena by default"}. Nothing changed.`);
        if (noArena === "") refuse(`--no-arena needs the reason: --no-arena "<reason>". Nothing changed.`);
        const arena = byDefault && noArena === undefined;
        const task = frame(dir, need(opt.title, "--title"), size, risk, [...list(opt.add), ...(arena ? ["arena"] : [])], tags);
        const at = now(), joined = milestoneDecision(task, "", at, "task add", graph), count = config(env, dir).arena;
        const steps = [...new Set(list(opt.add))];
        const decided = [...(steps.length ? [{ at, task: task.id, decision: `added ${steps.join(",")}`, why }] : []),
          ...(arena ? [arenaRow(at, task, count)] : []),
          ...(noArena ? [{ at, task: task.id, decision: "no arena", why: noArena }] : []),
          ...waitsDecision(task, "", at, "task add"), ...joined.rows];
        if (decided.length) write(dir, "decisions", [...read(dir, "decisions"), ...decided]);
        const arenaNote = arena ? ` · arena of ${count} by default for a large ${tags.kind} task (one designer instead: frame it with --no-arena "<reason>")` : "";
        const causeNote = task.kind === "bug-fix" ? ` · if the bug came in with a merged task, record it: sage task ${task.id} set cause=<T>, cause="PR <n>" or cause=unknown` : "";
        const faultNote = size === "fix" ? ` · when the cause is known, record its kind and place: sage task ${task.id} set fault="timing: board browser tests"` : "";
        return `${framed(dir, task)}${arenaNote}${joined.note}${causeNote}${faultNote}`;
      }
      if (sub === "names") {
        if (id !== undefined || opt.file === undefined) refuse(`task names takes --file <a file with one task id and its name on each line, such as T12 Board names>. Nothing changed.`);
        return nameTasks(dir, opt.file, opt.chief, env);
      }
      const { tasks, task } = taskOf(dir, need(sub, "the task id"));
      let note = "";
      const changesRoute = id === "set" && more.some((kv) => ROUTE_CHANGE.test(kv));
      if (opt.why !== undefined && !changesRoute && (id !== "set" || !more.some((kv) => kv.startsWith("state=")) || !cell(opt.why))) refuse(whyBar(task.id));
      const why = opt.why === undefined ? undefined : [cell(opt.why), opt.chief && `abandoned by ${opt.chief}`].filter(Boolean).join(" · ");
      if (id === "set") {
        const before = { tasks, runs: read(dir, "runs"), decisions: read(dir, "decisions") };
        const facts = { ...Object.fromEntries(["findings", "ledger", "gates", "milestones", "releases"].map((t) => [t, read(dir, t)])), maxRounds: config(env, dir).max_rounds, arena: config(env, dir).arena, why, reason: cell(opt.why ?? ""), chief: opt.chief, project, env };
        const planned = githubMerge(dir, project, before, task.id, more, facts, env) ?? planTaskChanges(before, task.id, more, now(), facts);
        if (planned.same && ["tasks", "runs", "decisions"].every((t) => JSON.stringify(planned[t]) === JSON.stringify(before[t]))) return `${task.id} is ${task.state} already. Nothing changed.`;
        const merging = task.state !== "merged" && planned.task.state === "merged";
        if ((!planned.pull && planned.walked.slice(1).includes("verified")) || (planned.task.state === "verified" && planned.task.pr !== task.pr)) usersPartBar(project, planned.task, env);
        const page = evalPageBar(project, planned, more, env);
        if (page) planned.decisions.push({ at: now(), task: task.id, decision: `eval page PR ${page.pr}`, why: "task set" });
        if (JSON.stringify(planned.decisions) !== JSON.stringify(before.decisions)) write(dir, "decisions", planned.decisions);
        if (JSON.stringify(planned.runs) !== JSON.stringify(before.runs)) write(dir, "runs", planned.runs);
        write(dir, "tasks", planned.tasks);
        Object.assign(task, planned.task);
        note = planned.note + (page ? ` · eval page: PR ${page.pr} (${page.state}) changes ${page.pages.join(", ")}` : "") + (merging ? keepUsersText(dir, project, task, env) : "");
      }
      return `${task.id} ${task.state} · ${task.size} · round ${task.round} · route ${task.route}${task.branch ? ` · ${task.branch}` : ""}${task.pr ? ` · PR ${task.pr}` : ""}${tagsOf(task)}${waitsText(task, shownOf(dir, tasks))}${briefText(read(dir, "findings"), task)}${note}${keptLines(dir, task.id)}`;
    }
    case "milestone": {
      if (id === "set" && sub !== "propose") return milestoneSet(dir, sub, more);
      if (sub !== "propose" || more.length) refuse("milestone takes: propose --name <name> --goal <goal> --pilot <T> --tasks <T,T>, or propose <M> with --name, --goal, --pilot or --tasks to propose it again, or <M> set release=<name> (release=none takes it out)");
      const [tasks, milestones, gates, runs, decisions] = ["tasks", "milestones", "gates", "runs", "decisions"].map((t) => read(dir, t));
      const nothing = " Nothing changed.";
      const renamed = renamedIds(decisions), asked = askedMilestone(id, renamed);
      const unfinished = id === undefined && opt.name !== undefined ? milestones.find((p) => looks(p.name) === looks(opt.name) && !gates.some((g) => g.id === p.gate)) : undefined;
      const old = unfinished ?? (asked === undefined ? undefined : (milestones.find((p) => p.id === asked) ?? missing(`milestone ${asked}`, milestones.map((p) => p.id))));
      const stopped = old && !gates.some((g) => g.id === old.gate);
      const state = old && milestoneState(gates.find((g) => g.id === old.gate), old, droppedBy(decisions));
      if (state === "proposed") refuse(`the breakdown gate ${old.gate} of ${old.id} is still open: the owner answers it first. To change the breakdown, the owner answers change, then propose it again.${nothing}`);
      if (state === "dropped") refuse(`the owner dropped ${old.id}${stopped ? "" : ` (gate ${old.gate})`}, and a dropped milestone does not come back. Propose a new milestone.${nothing}`);
      const name = opt.name ?? old?.name ?? need(undefined, "--name");
      const goal = opt.goal ?? old?.goal ?? need(undefined, "--goal");
      const pid = old?.id ?? nextId(dir, "M");
      const nameWhy = nameProblem(name), goalWhy = nameProblem(goal, 300);
      if (nameWhy) refuse(`the milestone's name ${nameWhy}.${nothing}`);
      if (goalWhy) refuse(`the milestone's goal ${goalWhy}.${nothing}`);
      if (/^m\d+$/.test(looks(name))) refuse(`the milestone's name looks like a milestone id (${visible(name)}), so a line could name the wrong milestone: give it a name of words, such as Codex support.${nothing}`);
      const twin = milestones.find((p) => p.id !== pid && looks(p.name) === looks(name));
      if (twin) refuse(`${twin.id} has that name already: give each milestone its own name.${nothing}`);
      const byId = byIds(tasks);
      const pilot = byId.get(opt.pilot ?? old?.pilot ?? need(undefined, "--pilot")) ?? missing(`task ${visible(opt.pilot ?? old.pilot)}`, tasks.map((t) => t.id));
      if (ENDED.includes(pilot.state)) refuse(`${pilot.id} is ${pilot.state}: an ended task is no pilot, as it runs nothing more. Name a task that has not ended with --pilot${old ? ` (sage milestone propose ${old.id} --pilot <T>)` : ""}.${nothing}`);
      const words = opt.tasks === undefined ? undefined : opt.tasks === "none" ? [] : waitWords(opt.tasks);
      const odd = words?.find((w) => !TASK_ID.test(w));
      if (odd !== undefined) refuse(`--tasks takes task ids such as T7, separated by commas or spaces, or none; not "${visible(odd)}".${nothing}`);
      const twice = words?.find((w, i) => words.indexOf(w) !== i);
      if (twice) refuse(`--tasks names ${twice} twice: give each task once.${nothing}`);
      if (words?.includes(pilot.id)) refuse(`${pilot.id} is the pilot: --tasks names the other tasks of the milestone.${nothing}`);
      const named = words && new Set(words.map((w) => byId.get(w) ?? missing(`task ${w}`, tasks.map((t) => t.id))));
      const others = tasks.filter((t) => t !== pilot && (named?.has(t) || (t.milestone === pid && (!named || ENDED.includes(t.state)))));
      for (const t of [pilot, ...others].filter((t) => t.milestone !== pid)) {
        if (ENDED.includes(t.state)) refuse(`${t.id} is ${t.state}: an ended task joins no milestone. Leave it out of --tasks.${nothing}`);
        if (t.milestone) refuse(`${t.id} is in ${t.milestone}, and a task is in one milestone: take it out first (sage task ${t.id} set milestone=none)${t === pilot ? ", or give another pilot" : ", or leave it out of --tasks"}.${nothing}`);
        notStarted(t, pid, runs);
      }
      const at = now();
      const round = gates.filter((g) => proposalOf(g, renamed) === pid).length + 1;
      const members = new Set([pilot.id, ...others.map((t) => t.id)]);
      const toOf = (t) => (members.has(t.id) ? pid : t.milestone === pid ? "" : (t.milestone ?? ""));
      const moved = tasks.map((t) => ({ t, to: toOf(t) })).filter(({ t, to }) => to !== (t.milestone ?? ""));
      const wait = (w, state = byId.get(w)?.state) => (dead(state) ? `${w} (${state ?? "not in the logbook"}, never met)` : w);
      const tag = (t, waits = waitsOf(t).ids.filter((w) => w !== pilot.id)) => (ENDED.includes(t.state) ? t.state : waits.length ? `waits for ${waits.map((w) => wait(w)).join(", ")}` : "");
      const item = (t) => `  ${t.id}${tag(t) ? ` [${tag(t)}]` : ""}: ${oneLine(t.title)}`;
      const question = [`Approve milestone ${pid}${round > 1 ? ` (round ${round})` : ""}? No task builds before you approve.`, `Name: ${oneLine(name)}`, `Goal: ${oneLine(goal)}`,
        "Pilot, runs first:", item(pilot), ...(others.length ? [`Then, each after ${pilot.id}:`, ...others.map(item)] : [])].join(LINE);
      const g = { id: nextId(dir, "G"), task: pilot.id, question, options: BREAKDOWN, recommendation: "approve", default: "", at, ...chiefTag(opt) };
      const row = { ...old, id: pid, name, goal, pilot: pilot.id, gate: g.id, at: old?.at ?? at };
      const after = old ? milestones.map((p) => (p.id === pid ? row : p)) : [...milestones, row];
      const logged = new Map();
      for (const d of decisions) {
        const to = /^(?:milestone|program) \S+ → (\S+)$/.exec(d.decision)?.[1] ?? ([PROPOSE, "program propose"].includes(d.why) ? /^((?:M|PG)[1-9]\d*) proposed /.exec(d.decision)?.[1] : undefined);
        if (to) logged.set(d.task, to === "none" ? "" : (renamed.get(to) ?? to));
      }
      const moves = tasks.filter((t) => t !== pilot).map((t) => [t, stopped ? (logged.get(t.id) ?? "") : (t.milestone ?? ""), toOf(t)])
        .filter(([, from, to]) => from !== to && (from === pid || to === pid));
      const rowsOfMoves = moves.map(([t, from, to]) => ({ at, task: t.id, decision: `milestone ${from || "none"} → ${to || "none"}`, why: PROPOSE }));
      for (const { t, to } of moved) t.milestone = to;
      const unreleased = tasks.filter((t) => t.milestone === pid && t.release).map((t) => ({ at, task: t.id, decision: `release ${t.release} → none`, why: `${t.id} joins ${pid}, and a task of a milestone is in its milestone's release` }));
      for (const t of tasks) if (t.milestone === pid && t.release) t.release = "";
      const kept = moves.filter(([, from]) => from === pid).flatMap(([t]) => keptRelease(t, old, at));
      const graph = waitGraph(tasks, after, gates, decisions);
      noLoop(pilot, graph, { oldPilot: old?.pilot });
      apartFromPilot(pilot, graph, decisions, read(dir, "ledger"), "propose");
      const decision = round > 1 ? `${pid} proposed again with gate ${g.id}, round ${round}` : `${pid} proposed with gate ${g.id}, pilot ${pilot.id}, tasks ${others.map((t) => t.id).join(",") || "none"}, name: ${oneLine(name)}`;
      write(dir, "milestones", after);
      write(dir, "tasks", tasks);
      write(dir, "gates", [...gates, g]);
      write(dir, "decisions", [...decisions, ...rowsOfMoves, ...unreleased, ...kept, { at, task: pilot.id, decision, why: PROPOSE }]);
      return `${pid} proposed${round > 1 ? ` (round ${round})` : ""} · pilot ${pilot.id} · ${others.length ? `tasks ${others.map((t) => t.id).join(", ")}` : "no other task"}\n${g.id} open · ask the owner to approve, change or drop it. To say what to change, the owner may answer in own words. Until the owner approves, no task of ${pid} builds.`;
    }
    case "release": {
      if (sub !== "add" || id !== undefined) refuse(`release takes: add --name "<name>" [--goal "<goal>"]. A milestone goes into a release with sage milestone <M> set release=<name>, and a task outside a milestone with sage task <T> set release=<name>.`);
      const releases = read(dir, "releases"), name = need(opt.name, "--name"), goal = opt.goal ?? "";
      const why = nameProblem(name) ?? releaseNameProblem(name, releases);
      if (why) refuse(`the release's name ${why}. Nothing changed.`);
      const goalWhy = opt.goal === undefined ? null : nameProblem(goal, 300);
      if (goalWhy) refuse(`the release's goal ${goalWhy}. Nothing changed.`);
      write(dir, "releases", [...releases, { name, goal, at: now() }]);
      return `release ${name} added${goal ? ` · goal: ${goal}` : ""}. Put a milestone in it with sage milestone <M> set release=<name>, and a task outside a milestone with sage task <T> set release=<name>.`;
    }
    case "round": {
      const { tasks, task } = taskOf(dir, need(sub, "the task id"));
      const why = cell(opt.why), held = task.state === "held" && task.hold === "round";
      if (opt.why !== undefined && opt.lead !== undefined) refuse(`only the chief gives an extra repair round, so a lead runs round ${task.id} with no --why. Nothing changed.`);
      if (!["reviewing", "verifying", "repairing"].includes(task.state) && !(held && why)) refuse(`${task.id} is ${task.state}. A repair starts from reviewing, verifying or repairing${held ? `, or from this round hold with round ${task.id} --why "<reason>" while autopilot is on` : ""}.`);
      const all = read(dir, "findings").filter((f) => f.task === task.id), last = roundKeys(task);
      const fix = all.filter((f) => f.status === "open" && f.triage === "fix" && f.severity !== "low");
      const keys = fix.map((f) => f.key).sort().join(",");
      if (!keys) refuse(`${task.id} has no open findings marked fix that a round takes: a round takes only medium and high findings. ${LOW_ENDS}`);
      const round = Number(task.round) + 1, view = logbookView(project, env);
      let limit = config(env, dir).max_rounds + extraOf(task), given;
      const added = fix.filter((f) => !last.includes(f.key)), head = () => (task.branch ? branchTip(project, task.branch, env) : "");
      const owed = extraOf(task) > 0 && round === limit && added.some((f) => isCiFailure(view, f));
      if (added.length && takesCiFailure(view, task) && added.every((f) => Number(f.round) === Number(task.round) && proofOf(dir, f, "fix", undefined, head))) {
        const joins = added.map((f) => f.key).join(","), roles = [...new Set(all.filter((f) => last.includes(f.key)).map((f) => f.source))].sort().join(",");
        task.keys = [...last, ...added.map((f) => f.key)].sort().join(",");
        write(dir, "tasks", tasks);
        return `${task.id} repairing · round ${task.round} of ${limit} · the CI failure ${joins} joined round ${task.round} · fix ${joins} · when CI passes on the repair's commit, close ${joins}, then move ${task.id} to reviewing: the next cycle, with ${roles}, confirms ${last.join(",")}`;
      }
      const unseen = held ? "" : unseenRepair(view, task, all, added, head());
      if (unseen) refuse(unseen);
      if (round > limit) {
        const granted = why && round <= ROUND_CEILING && autopilotOf(dir, opt.chief, env);
        if (!granted && held) refuse(`${task.id} stays held: ${round > ROUND_CEILING ? `round ${round} is past the ${ROUND_CEILING} rounds that the chief may give` : "autopilot is off for this chief's session"}, so only the owner's gate gives round ${round}. Nothing changed.`);
        if (!granted) {
          Object.assign(task, { state: "held", hold: "round" });
          write(dir, "tasks", tasks);
          return `${task.id} held: ${round - 1} repair round${round - 1 === 1 ? "" : "s"} did not make it clean. Stop and ask the user the hold question: ${holdAsk(task)}.`;
        }
        Object.assign(task, { extra: String(extraOf(task) + 1), hold: "" });
        spendHolds(task, read(dir, "gates"));
        limit += 1;
        given = { at: now(), task: task.id, decision: `round ${round} given by ${opt.chief} on autopilot`, why };
      }
      const save = () => (write(dir, "tasks", tasks), given && write(dir, "decisions", [...read(dir, "decisions"), given]));
      const cycled = last.filter((k) => !all.some((f) => f.key === k && joinedRound(task, f)));
      if (last.length && !owed && (cycled.length ? cycled : last).every((k) => keys.split(",").includes(k))) {
        task.state = "replan";
        save();
        return `${task.id} replan: round ${round - 1} did not fix ${last.filter((k) => keys.split(",").includes(k)).join(",")}. Attack the premise (read skills/principle-attack-the-premise/SKILL.md in the sage plugin's folder), then brief again.`;
      }
      Object.assign(task, { state: "repairing", round, keys });
      save();
      const roles = [...new Set(fix.map((f) => f.source))].sort().join(",");
      return `${task.id} repairing · round ${round} of ${limit} · fix ${keys} · after the repair's commit and its CI, move ${task.id} to reviewing: the next cycle confirms each fix, with ${roles} in it`;
    }
    case "run": {
      const runs = read(dir, "runs");
      if (sub === "add") {
        if (archivedIn(dir)) refuse(archivedBar("new run", "add the run again"));
        const { task } = taskOf(dir, need(id, "the task id"));
        notHeld(task, "run add");
        const role = cell(need(opt.role, "--role")).toLowerCase();
        const branch = opt.branch === undefined ? "" : branchOf(opt.branch);
        const candidate = opt.candidate === undefined ? "" : candidateOf(opt.candidate);
        const run = { ...runFrame(dir, project, task, role, branch, candidate, env), ...chiefTag(opt), ...checkoutTag(dir, project, env) };
        const fields = spawnFields(run.model);
        run.model = fields.model ?? "";
        if (opt["usage-interface"] !== undefined) {
          const entry = USAGE_INTERFACES.get(opt["usage-interface"]);
          if (!entry) refuse("Unknown usage interface. Nothing changed.");
          Object.assign(run, usageSnapshot(entry));
        }
        const admitted = admit(dir, env, runs);
        if (macRunning(dir, env, runs) >= agentCap(dir, env) || queueOrder(runs).length) Object.assign(run, { status: "queued", admitted: "" });
        write(dir, "runs", [...runs, run]);
        const upstream = role !== "lead" ? [] : waitsWithState(task, graphOf(dir)).filter((w) => w.id).map(({ id: up }) => {
          const last = runs.filter((r) => r.task === up && ["lead", "investigate"].includes(r.role)).at(-1);
          return `${up} ${last?.report ? `${last.id} ${resolve(dir, last.report)}` : "no report recorded"}`;
        });
        const line = `${role} on ${task.id}${branch ? ` · ${branch}` : ""}${candidate ? ` · candidate ${candidate}` : ""}${Object.entries(fields).map(([k, v]) => ` · ${k} ${v}`).join("")}${upstream.length ? ` · upstream reports: ${upstream.join(", ")}` : ""}`;
        if (run.status === "running") return [`${run.id} running · ${line}`, ...admitted].join("\n");
        const q = queueOf(project, env);
        return [`${run.id} is queued, place ${q.queued.length} · ${line} · this Mac runs ${q.running} of its ${q.limit} sage agents (max_agents, for all projects${heldElsewhere(dir, env)}). Start its agent only after its admission: a run that ends admits the oldest queued run, and its agent must then start within ${ADMIT_LEASE_MS / 60_000} minutes.${queueWait(run.id) ? ` ${queueWait(run.id)}` : ""}`, ...admitted].join("\n");
      }
      if (sub === "usage") return enrichUsage(dir, id, opt);
      if (sub === "done") {
        const run = runs.find((r) => r.id === id) ?? missing(`run ${id}`, runs.map((r) => r.id));
        const st = need(opt.status, "--status");
        if (!RUN_ENDS.includes(st)) refuse("status is done, blocked, question or failed");
        if (opt.why !== undefined && st !== "failed") refuse(`--why gives the reason of a failed run, so it goes only with --status failed. Nothing changed.`);
        const whyProblem = opt.why === undefined ? undefined : nameProblem(opt.why, FAILURE_MAX);
        if (whyProblem) refuse(`--why is one line of at most ${FAILURE_MAX} characters, the reason why ${run.id} failed; it ${whyProblem}. Nothing changed.`);
        if (opt.tokens !== undefined && !/^[1-9]\d{0,11}$/.test(opt.tokens)) refuse(`--tokens is a whole number from 1 to 12 digits, for example --tokens 52000; not ${JSON.stringify(opt.tokens)}. Nothing changed.`);
        if (run.report === recordedRef(run.id) && st === run.status) {
          const late = finishRecord(dir, run), counts = opt.tokens !== undefined && !run.tokens;
          if (counts) write(dir, "runs", (Object.assign(run, { tokens: opt.tokens, usage_status: "measured" }), runs));
          return `${run.id} ${st} · the state tool recorded it at its stop, from its report${late}${counts ? " · added tokens" : late ? "" : ". Nothing changed."}`;
        }
        const unavailable = opt.usage === "unavailable";
        if (opt.tokens !== undefined && run.usage_interface && (!usageText(opt["usage-source"]) || !usageText(opt["usage-evidence"]))) refuse("A declared interface needs its measured source and evidence. Nothing changed.");
        if (opt.usage !== undefined && !unavailable) refuse("--usage is unavailable. Nothing changed.");
        if (unavailable) {
          const declared = st === "done" && validUsageSnapshot(run) && run.usage_capability === "unavailable";
          const lead = run.role === "lead" && !run.usage_interface && st !== "failed";
          if (opt.tokens !== undefined || run.status !== "running" || !(declared || lead) || !usageText(opt["usage-source"]) || !usageText(opt["usage-evidence"])
            || !usageText(opt.report)) refuse("Unavailable usage needs a running run, its unsupported interface snapshot (or a lead run with a report), a report, source and evidence, without tokens. Nothing changed.");
        } else if (opt["usage-source"] !== undefined || opt["usage-evidence"] !== undefined) {
          if (!tokenCount(opt.tokens) || !usageText(opt["usage-source"]) || !usageText(opt["usage-evidence"])) refuse("Measured usage needs tokens, source and evidence. Nothing changed.");
        }
        if (RUN_ENDS.includes(run.status)) {
          if ((run.usage_status === "unavailable" && opt.tokens !== undefined) || opt["usage-source"] !== undefined || opt["usage-evidence"] !== undefined) refuse("Use run usage to audit a later measured count. Nothing changed.");
          const LATER = { tokens: ["tokens", "tokens"], report: ["report", "report"], failure: ["why", "reason"] }, flag = (col) => `--${LATER[col][0]}`, named = (cols) => cols.map((col) => `its ${LATER[col][1]}`);
          const cols = ["tokens", "report", ...(run.status === "failed" ? ["failure"] : [])], lacks = cols.filter((col) => !run[col]);
          const kept = cols.find((col) => opt[LATER[col][0]] !== undefined && run[col]);
          if (kept) refuse(`${run.id} already ended as ${run.status} with ${named([kept])}, and ${flag(kept)} never replaces it. Nothing changed.`);
          const adds = lacks.filter((col) => opt[LATER[col][0]]), has = named(cols);
          if (st !== run.status || !adds.length) refuse(`${run.id} already ended as ${run.status}: a run ends once. A later run done --status ${run.status} may only add ${lacks.length ? lacks.map(flag).join(" or ") + ", which it lacks" : `nothing, as it has ${has.slice(0, -1).join(", ")} and ${has.at(-1)}`}. Nothing changed.`);
          for (const c of adds) run[c] = opt[LATER[c][0]];
          write(dir, "runs", runs);
          return `${run.id} ${st} · added ${adds.map((c) => LATER[c][1]).join(" and ")}`;
        }
        if (st === "failed" && opt.why === undefined) refuse(`run done --status failed needs --why "<the reason>": one line of at most ${FAILURE_MAX} characters that says why ${run.id} failed, for example --why "its agent stopped with no report". The board shows it to the owner. Nothing changed.`);
        const kept = keptUsage(dir, run);
        if (kept?.tokens || kept && opt.tokens === undefined) Object.assign(run, kept);
        else if (unavailable) Object.assign(run, { usage_status: "unavailable", usage_source: opt["usage-source"], usage_evidence: opt["usage-evidence"] });
        else if (opt.tokens !== undefined) Object.assign(run, { tokens: opt.tokens, usage_status: "measured", usage_source: opt["usage-source"] ?? "", usage_evidence: opt["usage-evidence"] ?? "" });
        Object.assign(run, { status: st, report: opt.report ?? run.report, ended: now(), ...(opt.why !== undefined && { failure: opt.why }) });
        if (CHECKERS.includes(run.role)) Object.assign(run, keptResult(dir, run.id));
        const admitted = admit(dir, env, runs);
        write(dir, "runs", runs);
        return [`${run.id} ${st}`, ...admitted].join("\n");
      }
      refuse("run add or run done");
    }
    case "finding": {
      const findings = read(dir, "findings");
      if (sub === "show") {
        const key = need(more[0], "the finding's key"), f = findings.find((x) => x.task === id && x.key === key) ?? missing(`finding ${key} on ${id}`, findings.filter((x) => x.task === id).map((x) => x.key));
        const tags = [f.run, f.class, f.triage && `triage ${f.triage}`].filter(Boolean).map((tag) => ` · ${tag}`).join("");
        return `${f.key} ${f.status} · ${f.severity} · ${f.task} · round ${f.round} · from ${f.source}${tags}\n${f.summary}${f.reason ? `\nreason: ${f.reason}` : ""}`;
      }
      if (sub === "add") {
        const { task } = taskOf(dir, need(id, "the task id"));
        notHeld(task, "finding add");
        const severity = need(opt.severity, "--severity");
        if (!["high", "medium", "low"].includes(severity)) refuse("severity is high, medium or low");
        if (opt.run !== undefined) {
          const run = read(dir, "runs").find((r) => r.id === opt.run) ?? missing(`run ${opt.run}`, read(dir, "runs").filter((r) => r.task === task.id).map((r) => r.id));
          if (run.task !== task.id) refuse(`--run ${run.id} is a run of ${run.task}, not of ${task.id}: give the run whose report holds the finding. Nothing changed.`);
          const on = opt.key === undefined && recordedFrom(dir, run, findings);
          if (on) return `${run.id}'s findings are on record already: the state tool recorded them from its report at its stop: ${on}. Nothing changed.`;
        }
        if (opt.class !== undefined && !FINDING_CLASSES.includes(opt.class)) refuse(`--class is one of ${FINDING_CLASSES.join(", ")}; not ${JSON.stringify(opt.class)}. Nothing changed.`);
        const tags = { ...(opt.run !== undefined && { run: opt.run }), ...(opt.class !== undefined && { class: opt.class }) };
        const key = cell(opt.key) || nextId(dir, `F-${task.id}-`);
        const again = findings.find((f) => f.task === task.id && f.key === key);
        const summary = opt.summary === undefined ? again?.summary : cell(opt.summary) || refuse(`${key} on ${task.id}: --summary is empty. Give the finding in a few words${again ? ", or leave out --summary to keep its summary" : ""}.`);
        const source = opt.source ?? again?.source;
        const lacks = CHECKERS.includes(source) ? ["run", "class"].filter((c) => !(opt[c] ?? again?.[c])) : [];
        if (lacks.length) refuse(`${source} is a review or QA role, so finding add needs --run with the run whose report holds the finding and --class with one of ${FINDING_CLASSES.join(", ")}; it lacks ${lacks.map((c) => `--${c}`).join(" and ")}. Nothing changed.`);
        if (again && summary !== again.summary) write(dir, "decisions", [...read(dir, "decisions"), { at: now(), task: task.id, decision: `${key} opened again: ${summary}`, why: `the summary before: ${again.summary}` }]);
        if (again && LEVEL[severity] < LEVEL[again.severity]) write(dir, "decisions", [...read(dir, "decisions"), { at: now(), task: task.id, decision: `${key} ${again.severity} → ${severity}`, why: "a lower rating: the highest severity still counts for the owner's answer" }]);
        if (again) delete Object.assign(again, { status: "open", triage: "", round: task.round, severity, source, summary, ...tags }).by;
        else findings.push({ task: task.id, key, round: task.round, source: need(opt.source, "--source"), severity, summary: need(summary, "--summary"), status: "open", ...tags });
        write(dir, "findings", findings);
        return `${key} open${again ? " again" : ""} · ${severity} · ${task.id}`;
      }
      const f = findings.find((x) => x.task === id && x.key === more[0]) ?? missing(`finding ${more[0]} on ${id}`, findings.filter((x) => x.task === id).map((x) => x.key));
      if (sub === "close" || (sub === "triage" && more[1] === "fix")) notHeld(taskOf(dir, id).task, sub === "close" ? "finding close" : "fix triage");
      if (sub === "triage") {
        const t = need(more[1], "fix, dismiss or ask");
        if (!["fix", "dismiss", "ask"].includes(t)) refuse("triage is fix, dismiss or ask");
        if (t === "dismiss" && f.status === "closed") refuse(`${f.key} is closed: a closed finding is a fix, so it is not dismissed. A new head confirms it.`);
        if (t === "fix" && f.severity === "low") refuse(`${f.key} is low, and a low finding never joins a repair round. ${LOW_ENDS} To repair it in a round, the chief raises it first (sage finding add ${id} --key ${f.key} --severity medium), then triages it fix. Nothing changed.`);
        if (opt.gate !== undefined) ownerGate(dir, id, f.key, t === "dismiss" && opt.proof === undefined ? "dismiss" : "", opt.gate);
        const proof = proofOf(dir, f, t, opt.proof, () => { const branch = taskOf(dir, id).task.branch; return branch ? branchTip(project, branch, env) : ""; });
        const reason = proof && proof.outcome === "not reproduced" ? `not reproduced in ${opt.proof}${opt.reason ? `: ${opt.reason}` : ""}` : opt.reason;
        const from = reportersOf(f);
        if (t === "dismiss") Object.assign(f, { reason: need(reason, "--reason for a dismissal"), status: "dismissed" });
        else f.status = "open";
        if (proof || t === "dismiss") write(dir, "decisions", [...read(dir, "decisions"), { at: now(), task: id, decision: `${f.key} ${t}${opt.proof ? ` --proof ${opt.proof}` : ""}`, why: `${proof ? `${opt.proof ? `${opt.proof} ` : ""}${proof.outcome} on ${proof.sha}` : f.reason}${t === "dismiss" && from.length ? ` (from ${from.join(",")}, ${f.severity})` : ""}`, ...(t === "dismiss" && opt.gate !== undefined && { by: opt.gate }) }]);
        const by = t === "dismiss" ? opt.gate ?? (proof ? opt.proof : "") : "";
        if (by) Object.assign(f, { triage: t, by });
        else delete Object.assign(f, { triage: t }).by;
      } else if (sub === "close") {
        if (f.triage === "brief") refuse(`${f.key} is in the brief of ${id}: the first ${f.source} verdict on its build closes it when clean, or ${f.severity === "low" ? "leaves it open" : "makes it a fix"}. Nothing changed.`);
        if (f.triage !== "fix" && f.triage !== "ask") refuse(`${f.key} is not triaged as fix or ask`);
        f.status = "closed";
        write(dir, "decisions", [...read(dir, "decisions"), { at: now(), task: id, decision: `${f.key} closed`, why: `finding close of a ${f.triage} finding` }]);
      } else if (sub === "move") {
        const into = opt.into === undefined ? undefined : cell(opt.into).toUpperCase();
        if (into !== undefined && (opt.to !== undefined || opt.size !== undefined)) refuse(`--into moves ${f.key} into an open task, so it takes no --to and no --size. Nothing changed.`);
        if (/^T\d+$/i.test(cell(opt.to))) refuse(`--to takes the title of a new follow-up task, and ${JSON.stringify(cell(opt.to))} is a task id. To move ${f.key} into that open task, use --into ${cell(opt.to).toUpperCase()}. Nothing changed.`);
        if (f.status !== "open") refuse(`${f.key} is ${f.status}: only an open finding moves.`);
        if (f.severity === "high") refuse(`${f.key} is high, so it blocks ${id} until it is fixed: a high finding never moves to a follow-up task.`);
        const reason = cell(opt.why ?? "");
        if (opt.why !== undefined && !reason) refuse(`--why needs the reason: --why "<reason>". Nothing changed.`);
        if (opt.gate !== undefined) ownerGate(dir, id, f.key, "move", opt.gate);
        if (roundKeys(taskOf(dir, id).task).includes(f.key) && f.severity !== "low" && opt.gate === undefined) {
          refuse(`${f.key} is a fix of ${id}'s current round, so it stays on ${id}: it is fixed in a round, or dismissed with a reason. It moves to a follow-up task only after the owner chose move in a gate of ${id} whose question names ${f.key}, and the move names that gate: sage gate add ${id} --question "Move ${f.key} to a follow-up task?" --options "move|keep" --recommend <move or keep> --message <the question message file>, then sage finding move ${id} ${f.key} --to "<title>" --gate G<n>.`);
        }
        let to, tasks;
        if (into === undefined) {
          const size = opt.size ?? "small";
          const title = need(cell(opt.to), '--to "<the follow-up task\'s title>", or --into <an open task>');
          if (!BUILD_SIZES.includes(size)) refuse(`--size is ${BUILD_SIZE_LIST}`);
          to = frame(dir, title, size, [], [], { priority: "P2", ...chiefTag(opt) });
        } else {
          ({ task: to, tasks } = taskOf(dir, into));
          if (to.id === id) refuse(`${f.key} is on ${id} already: --into names another open task. Nothing changed.`);
          if (ENDED.includes(to.state)) refuse(`${to.id} is ${to.state}: a finding moves only into an open task. Nothing changed.`);
          const bar = opt.chief === undefined ? "" : ownerBar(dir, to, opt.chief, env);
          if (bar) throw Object.assign(new Refusal(bar), { code: "other-chief" });
        }
        const was = f.key, from = reportersOf(f);
        delete Object.assign(f, { task: to.id, key: nextId(dir, `F-${to.id}-`), round: to.round, triage: joinsBrief(to, f.source) ? "brief" : fixUnlessLow(f), reason: `moved from ${was}`, run: "" }).again;
        write(dir, "findings", findings);
        const reopened = into !== undefined && ["verified", "pr-ready"].includes(to.state) ? to.state : "";
        write(dir, "decisions", [...read(dir, "decisions"), { at: now(), task: id, decision: `${was} moved to ${to.id} as ${f.key}: ${f.summary}`, why: `${into === undefined ? "the follow-up task" : "the open task"}${from.length ? ` (from ${from.join(",")}, ${f.severity})` : ""}: ${to.title}${reason ? ` · ${reason}` : ""}`, ...(opt.gate !== undefined && { by: opt.gate }) }, ...(reopened ? [{ at: now(), task: to.id, decision: `${reopened} → reviewing`, why: `${f.key} moved in from ${id}` }] : [])]);
        if (reopened) {
          move(to, "reviewing");
          write(dir, "tasks", tasks);
        }
        return `${was} moved to ${to.id} as ${f.key} · ${into === undefined ? framed(dir, to) : reopened ? `${to.id} was ${reopened}, now ${to.state}` : `${to.id} ${to.state}`}${f.triage === "brief" ? ` · in the brief: ${briefItem(to, f)}` : ""}${settled(dir, id, from)}`;
      } else refuse("finding add, triage, close or move");
      write(dir, "findings", findings);
      return `${f.key} ${f.status} · ${f.triage}${sub === "triage" ? settled(dir, id, reportersOf(f)) : ""}${sub === "triage" && PROOF_RUN.test(f.by ?? "") ? confirmLate(dir, id) : ""}`;
    }
    case "verdict": {
      const { tasks, task } = taskOf(dir, need(sub, "the task id"));
      notHeld(task, "verdict");
      const kind = need(opt.kind, "--kind");
      if (LINT_KINDS.includes(kind)) refuse(`${kind} comes only from the lint command, which scans the lines that the commit adds: sage lint ${task.id} --sha <sha>. Nothing changed.`);
      if (!KINDS.includes(kind)) refuse(`kind is one of ${KINDS.join(", ")}`);
      if (adoptionOf(task) && CLEAN.includes(kind)) {
        const role = { "review-clean": "code-reviewer", "security-clean": "security-reviewer", "ux-clean": "ux-reviewer", "qa-pass": "qa", "evidence-clean": "evidence-review" }[kind];
        const matches = read(dir, "runs").filter(r => r.id === opt.run);
        const run = matches[0];
        if (matches.length !== 1 || run.task !== task.id || run.role !== role || run.status !== "done" || !run.ended
          || run.round !== task.round || (run.branch && run.branch !== task.branch)) refuse(`${task.id}'s adoption needs a fresh done ${role} run on its current branch and round for ${kind}. Nothing changed.`);
      }
      const findings = read(dir, "findings").filter((f) => f.task === task.id && (f.status === "open" || (f.status === "closed" && opt.run && builds(task))));
      if (FOUND.includes(kind) && findings.every((f) => f.severity === "low")) {
        const reviews = CLEAN.filter((k) => k !== "qa-pass");
        const fits = kind === "qa-fail" ? ["qa-pass"] : reviews.filter((k) => list(task.route).some((b) => VERDICT[b] === k));
        const clean = fits.length === 1 ? fits[0] : `this review's clean verdict (${(fits.length ? fits : reviews).join(", ")})`;
        refuse(`${task.id} has no open medium or high finding, so ${kind} is refused. If this review found a medium or high problem, record it first: sage finding add ${task.id} --source <role> --severity <medium or high> --summary "<the problem>", then ${kind} again. If it found only low ones, its cycle is clean: record ${clean}. An open low finding never blocks a merge.`);
      }
      if (builds(task) && !opt.sha) refuse(`${task.id} has a build block, so each verdict names its commit: add --sha with the full 40-character SHA (git rev-parse <branch>)`);
      if (!builds(task) && opt.sha) refuse(`${task.id} has no build block, so its verdicts name no commit: leave out --sha`);
      if (opt.sha && notFull(opt.sha)) refuse(notFull(opt.sha));
      const check = (k) => k.startsWith("checks-");
      const backed = opt.run && !check(kind) && read(dir, "ledger").find((r) => r.task === task.id && r.run === opt.run && !check(r.kind));
      const sha = opt.sha?.toLowerCase() ?? "";
      const recorded = backed && read(dir, "runs").find((r) => r.id === opt.run)?.report === recordedRef(opt.run);
      if (recorded && backed.kind === kind && backed.sha === sha) return `${task.id} ${kind} · ${opt.run} backs it already${sha ? ` on ${sha.slice(0, 7)}` : ""}, cycle ${backed.cycle}: the state tool recorded it from the run's report. Nothing changed.`;
      if (backed) refuse(`${opt.run} already backs the ${backed.kind} verdict of ${task.id} on ${backed.sha.slice(0, 7) || "its task"}${recorded ? ", which the state tool recorded from its report" : ""}: one run backs one review or QA verdict. Run the review again under a new run.`);
      const had = prsOf(task, read(dir, "decisions"), read(dir, "ledger"));
      const decided = opt.pr ? setPr(task, opt.pr, "verdict --pr") : [];
      if (opt.pr) apartFromPilot(task, graphOf(dir), read(dir, "decisions"), read(dir, "ledger"), "pr", had);
      const unbacked = backingProblem(dir, task, kind, opt);
      if (unbacked) refuse(`${unbacked} Nothing changed.`);
      const added = addVerdict(dir, tasks, task, { kind, sha, cycle: opt.cycle ?? "1", run: opt.run ?? "" }, decided);
      const open = NOT_CLEAN.includes(kind) ? [] : read(dir, "findings").filter((f) => f.task === task.id && f.status === "open" && f.triage === "fix");
      return `${task.id} ${kind}${sha ? ` · ${sha.slice(0, 7)}` : ""} · cycle ${opt.cycle ?? "1"}${added}${open.length ? ` · still open: ${open.map((f) => f.key).join(", ")}` : ""}`;
    }
    case "lint": {
      if (pos.length !== 1) refuse("lint takes one task id and --sha: sage lint <T> --sha <sha>. Nothing changed.");
      const { task } = taskOf(dir, sub);
      notHeld(task, "lint");
      if (!builds(task)) refuse(`${task.id} has no build block, so it has no commit to lint. Nothing changed.`);
      const sha = need(opt.sha, "--sha with the full 40-character SHA of the head commit (git rev-parse <branch>)").toLowerCase();
      if (notFull(sha)) refuse(notFull(sha));
      let at, result;
      try { at = lintBase(project); } catch (e) { refuse(`lint cannot read the git checkout ${visible(project)} (${e?.message ?? e}). Give --project the project's git checkout. Nothing changed.`); }
      if (!at.main && at.local) refuse(`${visible(at.top)} has a root ${LINT_CONFIG} but no origin/main and no origin/HEAD, and lint reads its rules only from the tip of origin's default branch, so it cannot lint ${sha.slice(0, 7)}. lint needs a remote named origin with a branch named main, or an origin/HEAD (git remote set-head origin --auto). Nothing changed.`);
      const tools = toolsDir(dir);
      if (!at.config) return `${task.id} · ${sha.slice(0, 7)}: ${at.main ? `${at.name} ${at.main.slice(0, 7)} has` : `${visible(at.top)} has no origin/main and`} no ${LINT_CONFIG} at its root, so there is nothing to lint, and the merge check needs no lint verdict.${at.main ? lintOffer(dir, at, tools, opt) : " Nothing changed."}`;
      const binary = toolsAstGrep(tools);
      if (!binary) refuse(`ast-grep ${AST_GREP_VERSION} is not in sage's tools folder ${visible(tools)}, so lint cannot run, and it writes no verdict. With the owner's yes, install it in the tools folder from the lockfile that sage pins: ${installCommand(tools)}`);
      try { result = lintChange(project, sha, binary, at); } catch (e) { refuse(`lint could not check ${sha.slice(0, 7)}: ${visible(String(e?.message ?? e))}. ${e?.fix ?? "lint has no known fix for this error: tell the owner, with this message."} Nothing changed.`); }
      const short = `${sha.slice(0, 7)} · rules ${result.main.slice(0, 7)} · diff from ${result.base.slice(0, 7)}`;
      const kind = result.problems.length ? "lint-fail" : "lint-pass";
      write(dir, "ledger", [...read(dir, "ledger"), { task: task.id, pr: task.pr, sha, kind, cycle: "1", run: "", at: now() }]);
      return [
        `${task.id} ${kind} · ${short} · ${result.checked} ${result.checked === 1 ? "file" : "files"} checked${result.problems.length ? ` · ${result.problems.length} ${result.problems.length === 1 ? "problem" : "problems"}` : ""}`,
        ...result.problems.map((p) => `  ${visible(p.file)}${p.line ? `:${p.line}` : ""}: ${visible(p.text)}`),
        ...(result.notChecked.length ? [`  not checked: ${result.notChecked.map((n) => `${visible(n.file)} (${n.why})`).join(", ")}`] : []),
      ].join("\n");
    }
    case "gate": {
      const gates = read(dir, "gates");
      if (sub === "add") {
        const design = opt.design === undefined ? undefined : designGate(dir, project, id, opt, env);
        const hold = opt.hold === undefined ? undefined : holdGate(dir, id, opt, env);
        const ask = () => questionMessage(opt.message, project, id === undefined ? "" : taskOf(dir, id).task.id, env);
        const held = hold && ask();
        const flatOptions = design ? DESIGN_OPTIONS.join("|") : hold ? holdAnswers(held.input).join("|") : flat(need(opt.options, "--options"));
        const options = optionsOf({ options: flatOptions });
        const twin = options.find((o, i) => options.findIndex((x) => looks(x) === looks(o)) !== i);
        if (twin !== undefined) refuse(`two options look the same: ${JSON.stringify(twin)} and ${JSON.stringify(options.find((x) => looks(x) === looks(twin)))}. Make them differ in more than case.`);
        if (options.some((o) => /^other ?:/.test(looks(o)))) refuse(`an option may not start with "other:": it marks an answer in the owner's own words.`);
        const pick = (raw, what, v = flat(raw)) => options.find((o) => o === v) ?? options.find((o) => looks(o) === looks(v)) ?? (/^[1-9]\d*$/.test(v) ? options[Number(v) - 1] : undefined) ?? refuse(`${what} is one of the options, by its text or its number (1 to ${options.length}): ${options.map((o) => JSON.stringify(o)).join(", ")}.`);
        const recommendation = pick(need(opt.recommend, "--recommend"), "--recommend");
        if (hold && recommendation !== options[0]) refuse(`--recommend names "${recommendation}", but the message's pick, its answer 1, is "${options[0]}": the board and the message must recommend the same answer. Give --recommend 1, or make "${recommendation}" the message's pick. Nothing changed.`);
        const question = hold ?? flat(need(opt.question, "--question"));
        if (readsAsBreakdown(question)) refuse(`a question that starts with "Approve milestone" or "Approve program" is a breakdown gate, and only milestone propose opens one. Ask it in other words.`);
        if (looks(question).startsWith("move · plan")) refuse(`a question that starts with "move · plan" is a move gate, and only sage move --plan opens one. Ask it in other words.`);
        const g = { id: nextId(dir, "G"), task: id === undefined ? "" : taskOf(dir, id).task.id, question: need(question, "--question"), options: flatOptions, recommendation, default: opt.default === undefined ? "" : pick(opt.default, "--default"), at: now(), ...(design ? { kind: DESIGN_GATE } : hold ? { kind: HOLD_GATE } : {}), ...chiefTag(opt) };
        if (opt.run !== undefined) {
          if (!g.task) refuse("--run names the run that asked this question, and a run belongs to a task: give the gate its task (sage gate add <T> ... --run R<n>). Nothing changed.");
          const runs = read(dir, "runs"), run = runs.find((r) => r.id === opt.run) ?? missing(`run ${opt.run}`, runs.filter((r) => r.task === g.task).map((r) => r.id));
          if (run.task !== g.task) refuse(`--run ${run.id} is a run of ${run.task}, not of ${g.task}: name the run of ${g.task} that asked this question. Nothing changed.`);
          g.run = run.id;
        }
        const asked = held || ask();
        keepGateMessage(dir, g, { message: asked.input, text: writeMessage(project, g.task, asked, "the gate keeps no message in another shape", env), design });
        write(dir, "gates", [...gates, g]);
        return `${g.id} open · ${g.question}`;
      }
      if (sub === "answer" || sub === "undo") {
        const g = gates.find((x) => x.id === id) ?? missing(`gate ${id}`, gates.map((x) => x.id));
        if (sub === "undo") {
          if (more.length) refuse(`gate undo takes one gate id: sage gate undo ${g.id}. Nothing changed.`);
          return undoAnswer(dir, gates, g);
        }
        const own = opt["other-hex"], via = opt.via ?? "chat";
        if (!Object.hasOwn(VIA, via)) refuse(`--via is the place of the owner's answer: ${Object.keys(VIA).join(", ")}. Nothing changed.`);
        const first = firstAnswer(g);
        if (first) refuse(first, { kind: "answered", answer: g.answer || pendingOf(g).answer, ...answeredOf(g) });
        if (opt.seen !== undefined && opt.seen !== gateDigest(g)) refuse(`${g.id} changed after the owner read it: its question or its options are not the ones that --seen ${visible(String(opt.seen))} names. Read ${g.id} again, and answer what it asks now. Nothing changed.`, { kind: "changed" });
        const options = optionsOf(g);
        const how = `gate answer ${g.id} takes --option <n>, the number of one of its options (1 to ${options.length}), or --other-hex <hex>, the owner's own words as the hex of their UTF-8 bytes (0-9 and a-f). Nothing changed.`;
        const words = own === undefined ? undefined : cell(unhex(own) ?? refuse(how));
        if (more.length) refuse(how);
        if (words !== undefined && [...words].length > WORDS_MAX) refuse(`the owner's words have ${[...words].length} characters, and an answer keeps at most ${WORDS_MAX}. Ask the owner for shorter words. Nothing changed.`);
        const answer = g.kind === DESIGN_GATE ? designAnswerText(g, opt.option, words)
          : (opt.option === undefined) === (own === undefined) ? refuse(how)
          : own !== undefined ? `other: ${need(words, "the owner's own words: --other-hex gives only spaces")}` : (/^[1-9]\d*$/.test(opt.option) && options[Number(opt.option) - 1]) || refuse(how);
        if (opt.confirm !== undefined && looks(opt.confirm) !== looks(answer)) refuse(`--confirm "${visible(String(opt.confirm))}" is not the answer that ${g.id} would record: "${visible(answer)}". Check the owner's answer against the options of ${g.id} (${options.map((o, i) => `${i + 1} ${o}`).join(", ")}). Nothing changed.`);
        if (opt.confirm === undefined && via !== "board" && g.kind === HOLD_GATE && answer === HOLD_OPTIONS[0]) refuse(`${g.id} option ${opt.option} is "${answer}": it moves ${g.task} on to its merge with no repair round, so the answer names it too: --confirm "${answer}". Check first that the owner chose "${answer}", not only the number. Nothing changed.`);
        const at = now();
        if (via === "board") {
          g.answered = JSON.stringify({ at, via, answer });
          write(dir, "gates", gates);
          return `${g.id} recorded · ${answer} · from the board, at ${at}. It acts when ${pickerText(dir, g, gates, env)}; until then, sage gate undo ${g.id} takes it back.`;
        }
        return applyAnswer(dir, gates, g, answer, { answered: { at, via }, picked: { chief: opt.chief ?? "", at } }, opt, project, env);
      }
      refuse("gate add, gate answer or gate undo");
    }
    case "log": {
      const named = sub === "-" ? undefined : taskOf(dir, need(sub, "the task id, or - for the decisions with no task")).task, on = named?.id ?? "", rows = read(dir, "decisions");
      if (id === undefined && opt.why === undefined && opt.owner === undefined) {
        const lines = rows.filter((d) => d.task === on).map((d) => `${d.at} · ${d.decision}${d.why ? ` · ${d.why}` : ""}`);
        return lines.join("\n") || `no decisions ${on ? `on ${on}` : "with no task"}`;
      }
      const task = opt.chief !== undefined && named, own = task && task.chief === opt.chief && opt.owner !== "yes", { waits, notes } = task ? openNotes(task, rows) : {}, [done, code] = /^done(?::(.*))?$/s.exec(opt.owner ?? "") ?? [];
      if (opt.owner !== undefined && ((opt.owner !== "yes" && !done) || !task)) refuse(`--owner takes only yes or done, on a task of a shared logbook. Use yes only when the owner says to wait: then the task and its merge wait, until the session that has the task writes a line with done.${named && !task ? ` This logbook is not shared. Keep the owner's words with sage log ${on} "<the words>" --why "<reason>": that line holds no merge. In building, sage task ${on} set state=held holds it. In a later state nothing holds it, so do not merge before the owner agrees.` : ""} Leave --owner out for each other line: it starts no wait. Nothing changed.`);
      if (done && !waits.length) refuse(`${on} has no open "wait" of the owner, so there is nothing to end. Nothing changed.`);
      if (done && !own) refuse(`${ownerLine(dir, task, opt.chief)} Nothing changed. Only the session that has ${on} ends the owner's "wait". When the owner says in your chat to take it: sage pickup ${on} --why "<the owner's words>". Then end ${waits.length > 1 ? "only the one that is over" : "the wait"}: ${endOpen(on, waits)}. To pass on the owner's words and take nothing: sage log ${on} "<the words>" --why "<reason>".`);
      const ends = done ? waits.filter((d) => (code === undefined ? waits.length === 1 : d.code === code)) : [];
      if (done && !ends.length) refuse(`${on} has ${code === undefined ? `${waits.length} open waits of the owner, and one line ends one of them` : `no open "wait" with the code "${visible(code)}"`}. Nothing changed. End only one whose own condition is met, or that the owner agrees to end: ${endEach(on, waits)}.`);
      const text = need(flat(id), "the decision"), look = text.startsWith("Look:"), why = need(opt.why, "--why");
      if (look && !named) refuse("a pair of pictures belongs to its screen task: give the task id, not -. Nothing changed.");
      const decision = look ? keepLook({ dir, pages: pagesRoot(project, env), task: on, decision: text, save: swap, refuse }) : id;
      write(dir, "decisions", [...rows, { at: now(), task: on, decision, why, ...(task && { by: `${own ? "own " : ""}${opt.chief}`, ...(opt.owner && { handover: done ? ownerDone(code) : OWNER_NOTE }) }) }]);
      if (!task || ENDED.includes(task.state)) return "logged";
      const left = toldTo(task, read(dir, "decisions")), [who, holder] = task.chief ? ["the session that has", `chief ${chiefLabel(dir, task.chief)}`] : ["the session that takes", "no session has it now"];
      const says = [done && `The owner's "wait" on ${on} ends: ${wrote(ends)}.`, done && left.length && `${on} still waits for other words of the owner. End each one only when its own condition is met or the owner agrees: ${endEach(on, left)}.`, own && notes && `It counts as your answer to this: ${notes}. Do what it asks before ${on} merges.`,
        !own && !opt.owner && `The merge of ${on} now waits until ${who} it answers this note (${holder}).`,
        opt.owner === "yes" && `The merge of ${on} now waits, and no ${task.chief ? "other " : ""}session takes it without the owner's words, until ${who} it (${holder}) ends ${left.length > 1 ? "each wait" : "the wait"}: ${endOpen(on, left)}.`,
        !opt.owner && left.length && `${left.length > 1 ? `Each "wait" of the owner` : `The owner's "wait"`} on ${on} stays. When its condition is met or the owner agrees, ${who} ${on} ends it: ${endOpen(on, left)}.`].filter(Boolean);
      return says.length ? `logged. ${says.join(" ")}` : "logged";
    }
    case "status":
      return [status(dir), updateOf(dir, env)].filter(Boolean).join("\n");
    case "trial":
      return trialCommand(dir, pos, opt);
    case "scorecard":
      if (pos.length) refuse("scorecard takes no words: sage scorecard");
      assertNoPendingWrite(dir);
      return scorecard(dir, projectRoot(project), env);
    case "stats":
      if (pos.length) refuse("stats takes no words: sage stats [--task <T>]");
      return stats(dir, opt.task === undefined ? undefined : taskOf(dir, opt.task).task.id);
    case "worktrees": {
      const prune = sub === "prune";
      if (pos.length > (prune ? 1 : 0)) refuse("worktrees takes no words, or prune --yes: sage worktrees, then sage worktrees prune --yes.");
      if (prune && opt.yes !== true) refuse("worktrees prune removes worktrees, so it needs --yes: run sage worktrees first, show its list, then run sage worktrees prune --yes. Nothing changed.");
      assertNoPendingWrite(dir);
      const root = projectRoot(project);
      try { git(["-C", root, "rev-parse", "--git-dir"], env); } catch { refuse(`${visible(root)} is not a git repository, so it has no worktrees. Nothing changed.`); }
      return worktrees({ git: (args) => git(args, env), root, tasks: read(dir, "tasks"), runs: read(dir, "runs"), ledger: read(dir, "ledger"), here: [folderHere(), project], prune });
    }
    case "stable": {
      if (!(sub === undefined || (sub === "move" && id === undefined))) refuse("stable takes no words, or move --sha <sha>: sage stable prints the target, then the chief runs sage stable move --sha <the target>.");
      if (!stableOn(dir)) return sub === "move" ? refuse(`${STABLE_OFF} Nothing changed.`) : `Nothing to do: ${STABLE_OFF}`;
      const root = projectRoot(project), repo = prRepository(root) ?? refuse(`origin of ${visible(root)} is not a GitHub repository (https://github.com/<owner>/<name>), so GitHub cannot say which pull request each commit of main came from, and ${STABLE} stays. Nothing changed.`);
      const clean = (head, pr, mergedInto) => judgeMerge(head, env, { pr, readOnly: true, project: root, mergedInto }, null, [], {});
      const input = { git: (args, input) => git(["-C", root, ...args], env, input), gh: githubReads(root, env), repo, clean, refuse };
      return sub === "move" ? stableMove({ ...input, sha: opt.sha?.toLowerCase() }) : stableView(input);
    }
    case "storage": {
      if (!(sub === undefined || (sub === "plan" && id === undefined) || (sub === "clean" && more.length === 0))) refuse("storage takes no words, plan, or clean <token>: sage storage, then sage storage plan, then, after the owner's yes, sage storage clean <the plan's token>.");
      assertNoPendingWrite(dir);
      const root = projectRoot(project);
      try { git(["-C", root, "rev-parse", "--git-dir"], env); } catch { refuse(`${visible(root)} is not a git repository, so it has no worktrees. Nothing changed.`); }
      const input = { git: (args) => git(args, env), root, dir, folder: dirname(pagesRoot(project, env)), tasks: read(dir, "tasks"), runs: read(dir, "runs"), ledger: read(dir, "ledger"), here: [folderHere(), project] };
      if (sub === undefined) return storageView(input);
      if (sub === "plan") return storagePlan(input);
      return storageClean(input, id, { refuse, record: (row) => write(dir, "decisions", [...read(dir, "decisions"), { at: now(), ...row }]) });
    }
    case "message": {
      const taskId = taskOf(dir, need(sub, "the task id")).task.id;
      if (id !== undefined || (opt.file === undefined) === (opt.json === undefined)) refuse("message takes <task> and one of --file <the message's JSON file> or --json <the message's JSON>. Nothing written.");
      return writeMessage(project, taskId, readMessage(opt.file, opt.json, project, env), "nothing reaches the owner in another shape", env);
    }
    case "pages": {
      const taskId = taskOf(dir, need(sub, "the task id")).task.id, folder = pagesDir(project, taskId, env);
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      const saves = opt.run !== undefined || opt.text !== undefined;
      if (id === undefined && !saves) return folder;
      if (id !== "record" || more.length !== (saves ? 0 : 1)) refuse(`pages takes <task>, <task> record <file>, or <task> record --run <R> --text <report>`);
      if (saves) {
        const run = read(dir, "runs").find((r) => r.id === opt.run);
        if (!run || run.task !== taskId || !/^R[1-9]\d*$/.test(run.id)) refuse(`--run is a run of ${taskId}, for example R7; not ${JSON.stringify(opt.run ?? "")}. Nothing changed.`);
        if (!opt.text?.trim()) refuse("--text is the run's whole report, and it is empty. Nothing changed.");
        if (!opt.text.isWellFormed()) refuse("--text must be a valid UTF-8 report. Nothing changed.");
        if (Buffer.byteLength(opt.text) > PAGE_MAX) refuse("--text is the run's whole report, at most 16 MiB. Nothing changed.");
        return saveReportPage(dir, run, opt.text, env);
      }
      if (/\p{Cc}/u.test(more[0])) refuse(`${JSON.stringify(more[0])} has a control character (a tab, a line break or another): give the page a name without one.`);
      const path = resolve(more[0]);
      const file = existsSync(dirname(path)) ? join(realpathSync(dirname(path)), basename(path)) : path;
      if (![folder, realpathSync(folder)].some((f) => file.startsWith(`${f}/`))) refuse(`${file} is not a file in ${folder}. Save the page there first.`);
      let bytes;
      try {
        bytes = readRegular(file, { link: false, max: PAGE_MAX, encoding: null });
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        refuse(`${file} is not a page that pages record takes: it takes only a regular file of at most 16 MiB, not a link, a named pipe, a folder or a device. Save the page itself in ${folder}.`);
      }
      if (bytes === undefined) refuse(`${file} does not exist. Save the page in ${folder} first.`);
      return recordPage(dir, taskId, file, hash(bytes), read(dir, "decisions"));
    }
  }
}

const LOCK_WAIT_MS = 3000;
const START = Date.now() - process.uptime() * 1000;
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function holder(folder) {
  try {
    const names = lstatSync(folder).isDirectory() ? readdirSync(folder) : [];
    if (names.length !== 1 || !new RegExp(`^${UUID}\\.json$`).test(names[0])) return undefined;
    return { ...JSON.parse(readRegular(join(folder, names[0]))), file: names[0] };
  } catch {
    return undefined;
  }
}

const realProbe = {
  alive(pid) {
    try {
      return process.kill(pid, 0);
    } catch (e) {
      return e.code !== "ESRCH";
    }
  },
  started(pid) {
    try {
      return Date.parse(execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", env: { ...process.env, LC_ALL: "C" }, maxBuffer: 2 ** 20, stdio: ["ignore", "pipe", "ignore"] }).trim());
    } catch {
      return NaN;
    }
  },
};

function probeFor(dir) {
  const pids = process.env.SAGE_TEST_PIDS;
  if (!pids || !process.env.NODE_TEST_CONTEXT) return realProbe;
  try {
    if (!realpathSync(dir).startsWith(realpathSync(tmpdir()) + sep)) return realProbe;
  } catch {
    return realProbe;
  }
  let map;
  try {
    map = JSON.parse(pids);
  } catch {}
  if (!map || typeof map !== "object" || Array.isArray(map)) refuse(`SAGE_TEST_PIDS is not a JSON object of pid to start time or null: ${pids}`);
  return { alive: (pid) => map[pid] !== null, started: (pid) => map[pid] ?? NaN };
}

function sessionProbe(dir, given = process.env) {
  const marks = ["NODE_TEST_CONTEXT", "SAGE_TEST_PIDS", "SAGE_TEST_MACHINE_ID"], env = marks.some((name) => Object.hasOwn(given, name)) ? given : process.env;
  if (!marks.some((name) => Object.hasOwn(env, name))) return { ...realProbe, machine: machineIdentity(dir), boot: bootTime() };
  let map;
  try { map = JSON.parse(env.SAGE_TEST_PIDS ?? "null"); } catch {}
  if (!map || typeof map !== "object" || Array.isArray(map)) return null;
  const machine = /^[A-Za-z0-9-]{1,128}$/.test(env.SAGE_TEST_MACHINE_ID ?? "") ? env.SAGE_TEST_MACHINE_ID : null;
  return { alive: (pid) => map[pid] !== null, started: (pid) => map[pid] ?? NaN, machine, boot: Number.isFinite(Number(env.SAGE_TEST_BOOT)) && env.SAGE_TEST_BOOT ? Number(env.SAGE_TEST_BOOT) : bootTime() };
}

function gone(h, boot, checkStart, probe, machineId) {
  if (Object.hasOwn(h, "machineId")) {
    if (!machineId || h.machineId !== machineId) return false;
  } else if (h.host !== hostname()) return false;
  if (Number.isFinite(h.boot) && Number.isFinite(boot) && Math.abs(h.boot - boot) > 60_000) return true;
  if (!probe.alive(h.pid)) return true;
  return checkStart && probe.started(h.pid) > h.start + 2000;
}

function clear(folder, file) {
  try {
    unlinkSync(join(folder, file));
    rmdirSync(folder);
    return true;
  } catch {
    return false;
  }
}

function machineIdentity(dir) {
  if (process.env.NODE_TEST_CONTEXT) {
    try {
      if (!realpathSync(dir).startsWith(realpathSync(tmpdir()) + sep)) return null;
    } catch { return null; }
    return /^[A-Za-z0-9-]{1,128}$/.test(process.env.SAGE_TEST_MACHINE_ID ?? "") ? process.env.SAGE_TEST_MACHINE_ID : null;
  }
  if (Object.hasOwn(process.env, "SAGE_TEST_MACHINE_ID")) return null;
  return cachedMachine(bootTime(), machineRead);
}

function machineRead() {
  try {
    if (platform() === "linux") {
      const id = readFileSync("/etc/machine-id", "utf8").trim();
      return /^[a-fA-F0-9]{32}$/.test(id) ? id.toLowerCase() : null;
    }
    if (platform() === "darwin") {
      const text = execFileSync("/usr/sbin/ioreg", ["-rd1", "-c", "IOPlatformExpertDevice"], {
        encoding: "utf8", timeout: 5000, maxBuffer: 1024 * 1024, stdio: ["ignore", "pipe", "ignore"],
      });
      return /"IOPlatformUUID"\s*=\s*"([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})"/.exec(text)?.[1]?.toLowerCase() ?? null;
    }
  } catch {}
  return null;
}

function withLock(dir, fn) {
  const probe = probeFor(dir);
  const boot = bootTime();
  const machineId = machineIdentity(dir);
  const lock = join(dir, ".lock");
  const token = randomUUID();
  const tmp = `${lock}.${token}`;
  mkdirSync(tmp);
  writeFileSync(join(tmp, `${token}.json`), JSON.stringify({ pid: process.pid, host: hostname(), machineId, ...(boot === null ? {} : { boot }), start: START, at: Date.now() }));
  const t0 = Date.now(), most = timeLeft(LOCK_WAIT_MS);
  for (let checked = ""; ; ) {
    try {
      renameSync(tmp, lock);
      break;
    } catch (e) {
      if (!["ENOTEMPTY", "EEXIST", "ENOTDIR"].includes(e.code)) {
        rmSync(tmp, { recursive: true, force: true });
        throw e;
      }
    }
    const h = holder(lock);
    const waited = Date.now() - t0;
    const checkStart = h && waited > 500 && checked !== h.file;
    if (checkStart) checked = h.file;
    if (h && gone(h, boot, checkStart, probe, machineId) && clear(lock, h.file)) continue;
    if (waited >= most) {
      rmSync(tmp, { recursive: true, force: true });
      const who = h ? `pid ${cell(h.pid)} on ${cell(h.host)} has held ${lock}${Number.isFinite(h.at) ? ` for ${((Date.now() - h.at) / 1000).toFixed(1)} s` : ""}` : `${lock} has no valid owner file`;
      refuse(`the logbook is busy: ${who}. Nothing changed. Run the command again; if no sage command runs${h ? ` on ${cell(h.host)}` : ""}, remove ${lock} first.`, { kind: "busy" });
    }
    pause(5 + Math.floor(Math.random() * 20));
  }
  try {
    for (const name of readdirSync(dir).filter((n) => new RegExp(`^\\.lock\\.${UUID}$`).test(n))) {
      const h = holder(join(dir, name));
      if (h && gone(h, boot, false, probe, machineId)) clear(join(dir, name), h.file);
    }
    return fn();
  } finally {
    clear(lock, `${token}.json`);
  }
}

const shown = (text) => text.split("\n").map(visible).join("\n");
const orders = (text) => text.replace(/\r\n?/g, "\n").replace(HIDDEN, "");

function command(argv, env = process.env, actor) {
  try {
    if (actor && (capacityWrite(argv) || actor.capacity)) return raiseCapacity(argv, actor, env);
    return { code: 0, text: (argv[0] === "standing" ? orders : shown)(sage(actor ? [...argv, ...actorOptions(actor.project, argv, actor, env)] : argv, env)) };
  } catch (err) {
    if (["EPERM", "EACCES"].includes(err?.code) && typeof err.path === "string" && [sageRoot(env), sharedRoot(env)].some((root) => resolve(err.path).startsWith(resolve(root) + sep)))
      return { code: 2, text: `sage: the sandbox or the file permissions refused a write to the logbook (${err.code}, ${visible(err.path)}). Part of the command may have landed.${sandboxPlugin ? ` Run the state tool as one bare command, node ${join(sandboxPlugin, "skills/sage/sage.mjs")} <command> ..., with no variable, cd, pipe, ';' or '&&': only that form matches the sandbox's excludedCommands line.` : ""} With no sandbox on, ask the user to fix the permissions of the logbook folder.` };
    const said = err instanceof Refusal || err instanceof RecordedWriteError;
    return { code: said ? 1 : 2, text: `sage: ${shown(said ? err.message : err.stack)}`, ...(err.why && { why: err.why }) };
  }
}

function runCli(argv = process.argv.slice(2)) {
  const { code, text } = command(argv);
  if (code) {
    console.error(text);
    process.exit(code);
  }
  console.log(text);
}

const { bindings, fillCommits, link, locate, movePlans, notePlugin, ownFolder, pluginRows, projectMoves, refuseNewLogbook, repositoryLogbooks, rootOf, sameDir, waitingPlugins, writeBindings, writePlugin } = createSharedRoot({ Refusal, refuse, legacyRoots: rootsOf, makeLogbook, now, projectRoot, provider, raiseCounts, readRegular, rowsOf, sageRoot, sheetText, swap, visible, withLock,
  listed: (root) => known(root, undefined, undefined, true),
  enroll });
const { chiefs, chiefRow, rowOf } = createChiefs({ now, provider, readRegular, refuse, rowsOf, sheetText, swap });
return { capacityWrite, capacityPlace, sandboxRows, SIZES, BLOCKS, RISKS, KINDS, STATES, DEFAULTS, PR, LEAD_COMMANDS, leadProblem, leadRequest, sageRoot, locate, chiefFor, chiefLink, sessionProbe, sessionsHere, stoppedSessions, branchBar, actorOptions, git, projectRoot, readsOnly, stateForm, optionsOf, slug, worktreeRoot, pagesRoot, BRANCH, ofTask, branchOfTask, branchTip, projectName, storeDir, config, cyclesFor, modelFor, read, mergeCheck, mergeAnswer, boardLandingCheck, carryOver, lateDesign, peOpen, logbookView, sage, keepReport, recordReport, stopReport, keepRunText, keepSpend, keepUsage, keepRefusal, keepGuides, observePush, compareRetainedReport, ownGates, pickupAnswers, queueOf, chiefQueue, queueProblem, pendingRun, markStart, sweepQueue, withLock, command, runCli, waitingPlugins, writeIdFloors };
}
