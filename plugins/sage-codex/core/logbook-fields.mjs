import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import { uptime } from "node:os";
import { basename, join } from "node:path";
import { readLocalGit } from "./local-git.mjs";

export { PRIORITIES } from "./state-words.mjs";
export const PRIORITY_SCALE = "A task needs a priority: P0 the owner's current focus and what blocks it; P1 next: function or safety bugs, work in flight, pre-pilot items; P2 later: polish, hardening lows, follow-ups; P3 parked but kept.";
export const TASK_KINDS = ["design", "ui", "orchestration", "optimization", "bug-fix", "logbook", "docs", "security", "providers", "checks", "eval"];
export const FINDING_CLASSES = ["state-edge", "speed", "copy", "layout", "security", "fragile-pattern", "other"];
export const NAME_MAX = 60;
export const TASK_ADDED = "task added";
const MOVE = /^(\S+) moved to (T[1-9]\d*) as (F-T[1-9]\d*-[1-9]\d*)(?::|$)/;
const MOVE_PART = /^the (?:follow-up|open) task(?: \(from (R[1-9]\d*(?:,R[1-9]\d*)*), (low|medium)\))?: /;
const OLD_MOVE_PART = / · (the (?:follow-up|open) task[ :].*)$/;
export function findingMoveOf({ decision, why }) {
  const [, was, to, key] = MOVE.exec(decision ?? "") ?? [];
  const head = was && MOVE_PART.exec(why ?? ""), tail = was && MOVE_PART.exec(OLD_MOVE_PART.exec(why ?? "")?.[1] ?? "");
  const place = head?.[1] ? head : tail?.[1] ? tail : head ?? tail;
  return place ? { was, to, key, from: place[1], severity: place[2] } : undefined;
}
export const HOLD_OPTIONS = ["merge as it is", "one more round", "keep held"];
export const HOLD_GATE = "hold";
export const heldByRound = (task) => task?.state === "held" && task.hold === "round";
export const asksHold = (g, task) => g.kind === HOLD_GATE && heldByRound(task) && g.task === task.id && !(task.approvals ?? "").split(",").includes(g.id);
export const jsonCell = text => { try { const value = JSON.parse(text || "null"); return value && typeof value === "object" && !Array.isArray(value) ? value : null; } catch { return null; } };
export const openGate = (gate, task) => !gate.answer && !boardAnswer(gate) && (gate.kind !== HOLD_GATE || asksHold(gate, task));
export function boardAnswer(gate) {
  if (!gate || gate.answer) return null;
  try {
    const a = JSON.parse(gate.answered || "null");
    return a && typeof a === "object" && a.via === "board" && typeof a.at === "string" && typeof a.answer === "string" && a.answer ? a : null;
  } catch { return null; }
}
const ASKERS = ["designer", "pe", "investigate"];
const runNumber = (run) => Number(String(run.id).slice(1));
export function askingRun(gate, runs) {
  if (gate?.run) return runs.find((run) => run.id === gate.run) ?? null;
  const asked = runs.filter((run) => run.task === gate?.task && gate.task && ASKERS.includes(run.role) && !(run.started > gate.at));
  return asked.sort((a, b) => runNumber(b) - runNumber(a))[0] ?? null;
}
export const optionsOf = (gate) => String(gate.options ?? "").split("|").map((option) => option.trim()).filter(Boolean);
export const gateDigest = (gate) => createHash("sha256").update(JSON.stringify([gate.id, gate.task, gate.question, gate.options])).digest("hex").slice(0, 16);

const NUMERIC = /^\s*[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?\s*$/i;
export function countOf(value, { floor = 1, limit = 50, up = false } = {}) {
  const n = typeof value === "number" || (typeof value === "string" && NUMERIC.test(value)) ? Number(value) : NaN;
  return Number.isFinite(n) ? Math.min(Math.max(up ? Math.ceil(n) : Math.floor(n), floor), limit) : undefined;
}
export const MAX_AGENTS = 40;
export const COUNT_KEYS = {
  max_agents: { value: MAX_AGENTS, floor: 1, top: 50, counts: "the sage agents that run at once on this Mac, for all projects: leads and helpers count, chiefs do not", zero: "no sage agent could start" },
  "cycles.small": { value: 1, floor: 1, top: 10, counts: "the clean cycles before a tiny, small or fix task merges", zero: "a tiny, small or fix task would merge with no review" },
  "cycles.large": { value: 2, floor: 2, top: 10, counts: "the clean cycles before a large task merges", zero: "a large task would merge with no review" },
  "cycles.risk": { value: 2, floor: 2, top: 10, counts: "the clean cycles before a task with a risk flag merges", zero: "a task with a risk flag would merge with no review" },
  max_rounds: { value: 3, floor: 1, top: 10, counts: "the repair rounds of a task before it is held", zero: "no repair round could start" },
  arena: { value: 3, floor: 1, top: 50, counts: "the candidates of an arena", zero: "an arena would have no candidates" },
};
export const ROUND_CEILING = 5;
export const maxAgents = config => countOf(config?.max_agents) ?? MAX_AGENTS;
export const CAPACITY_PHRASE = "Raise this project's Sage agent limit to";
export const capacityTarget = text => new RegExp(`^${CAPACITY_PHRASE.replace("'", "['’]")} ([1-9]|[1-4]\\d|50)$`).exec(text)?.[1];
const ASKED = /agents?\s+limit\s+to[\s:="'“”‘’(<*`]*0*([1-9]|[1-4]\d|50)(?!\p{L}|\s*%)\P{N}*$/iu;
export const capacityNumber = text => ASKED.exec(text)?.[1];
export function capacityFault(text) {
  if (capacityTarget(text)) return undefined;
  const [, before, words, gap, value, after] = /^(.*?)(raise\s+this\s+project\S?s\s+sage\s+agent\s+limit\s+to)(\s*)(\d*)(.*)$/is.exec(text) ?? [];
  if (!words) return "the owner's latest message is not this request";
  const plain = words.replace(/\s+/g, " ").replace(/(project)\S?(s)/i, "$1'$2"), top = COUNT_KEYS.max_agents.top;
  return `the owner's message has a wrong form: ${[
    before && "something comes before the first word",
    plain !== CAPACITY_PHRASE && "its capital and small letters differ",
    (words.replace("’", "'").toLowerCase() !== plain.toLowerCase() || (value && gap !== " ")) && "its spaces or its apostrophe differ",
    !value && "no number in digits comes after “to”",
    /^0\d/.test(value) && "the number starts with 0",
    value && (Number(value) < 1 || Number(value) > top) && `the number is not from 1 to ${top}`,
    value && after && "something comes after the number, such as a full stop or a new line",
  ].filter(Boolean).join(", and ")}`;
}
export const slug = name => String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "project";
export const logbookFolder = checkout => `${slug(basename(checkout))}-${createHash("sha1").update(checkout).digest("hex").slice(0, 6)}`;
export const ADMIT_LEASE_MS = 10 * 60_000;
export const LAPSED = `no agent started within ${ADMIT_LEASE_MS / 60_000} minutes of its admission`;
export function bootTime() {
  try {
    const up = uptime();
    return up > 0 ? Date.now() - up * 1000 : null;
  } catch {
    return null;
  }
}
const BOOTED = bootTime(), BOOT_MARGIN_MS = 60_000;
export const mayRun = (run, booted = BOOTED) => run.status === "running" && !(Date.parse(run.started) < booted - BOOT_MARGIN_MS);
export const queueOrder = runs => runs.filter(run => run.status === "queued").sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));

export const HIDDEN = /[\0-\x08\x0b-\x1f\x7f-\x9f\u061c\u200b\u200e\u200f\u2060\ufeff\ufe00-\ufe0e\u202a-\u202e\u2066-\u2069\u{e0000}-\u{e007f}\u{e0100}-\u{e01ef}]|(?<![\p{Extended_Pictographic}0-9#*])\ufe0f|(?<![\p{L}\p{M}](?=[\u200c\u200d]\p{L})|[\p{Extended_Pictographic}\p{Emoji_Modifier}]\ufe0f?(?=\u200d\p{Extended_Pictographic}))[\u200c\u200d]/gu;
export const LINE = "\u2028";
export const KEPT_TEXT_MAX = 1 << 20, KEPT_FILE_MAX = 6 * KEPT_TEXT_MAX + 4096;
export const BREAKS = /[\n\r\u0085\u2028\u2029]/g;
const FIRST_LINE = /^Approve (?:milestone (M[1-9]\d*)|program (PG[1-9]\d*))[ ?]/;
export const proposalOf = (gate, renamed) => {
  const [, id, old] = FIRST_LINE.exec(gate?.question ?? "") ?? [];
  return id ?? renamed?.get(old);
};
export const breakdownLine = (gate) => FIRST_LINE.test(gate?.question ?? "");
const BLANK = /[\u034f\u115f\u1160\u3164\uffa0\u2800\u2028\u2029]/u;
const MARKS_MAX = 3;

export function nameProblem(name, max = NAME_MAX) {
  if (typeof name !== "string") return "is not text";
  const length = [...name].length;
  if (!length || length > max) return `has ${length} characters: give 1 to ${max}`;
  if (name.normalize("NFC") !== name) return "is not in the composed Unicode form (NFC)";
  if (/^\s|\s$|\s\s/u.test(name)) return "has a space at its start or end, or two spaces together";
  if (name.replace(HIDDEN, "") !== name || /[\p{Cc}\p{Co}\p{Cn}]|(?![\u200c\u200d])\p{Cf}/u.test(name) || BLANK.test(name)) return "has a control, format or hidden character (such as a tab, a line break, a zero-width space or a right-to-left mark)";
  if (new RegExp(`\\p{M}{${MARKS_MAX + 1}}`, "u").test(name)) return `has more than ${MARKS_MAX} combining marks in a row`;
  if (!/[\p{L}\p{N}\p{P}\p{S}]/u.test(name)) return "has no visible character";
  return null;
}

export const TABLES = {
  tasks: ["id", "title", "size", "risk", "route", "state", "branch", "pr", "round", "keys", "hold", "extra", "priority", "kind", "waits", "milestone", "adoption", "approvals"],
  runs: ["id", "task", "role", "round", "candidate", "branch", "status", "tokens", "report", "started", "ended", "model", "usage_provider", "usage_interface", "usage_capability", "usage_binding", "usage_reason", "usage_basis", "usage_status", "usage_source", "usage_evidence"],
  findings: ["task", "key", "round", "source", "severity", "summary", "triage", "reason", "status", "run", "class"],
  ledger: ["task", "pr", "sha", "kind", "cycle", "run", "at"],
  gates: ["id", "task", "question", "options", "recommendation", "default", "answer", "at"],
  decisions: ["at", "task", "decision", "why"],
  milestones: ["id", "name", "goal", "pilot", "gate", "at"],
  releases: ["name", "goal", "at"],
};

export const START_SAGE_MODE = "sage-mode";

export function logbookSettings(config) {
  if (!config || typeof config !== "object" || Array.isArray(config)) return { name: null, archived: false, sageModeStart: false, warnings: ["config: config is not an object"] };
  const why = config.name === undefined ? null : nameProblem(config.name);
  const warnings = [
    ...(why ? [`config: the name ${why}`] : []),
    ...(config.archived !== undefined && typeof config.archived !== "boolean" ? ["config: archived is not true or false"] : []),
    ...(config.start !== undefined && config.start !== START_SAGE_MODE ? [`config: start is not "${START_SAGE_MODE}"`] : []),
  ];
  return { name: config.name === undefined || why ? null : config.name, archived: config.archived === true, sageModeStart: config.start === START_SAGE_MODE, warnings };
}

function logbookConfigFile(logbook, { strict = false } = {}) {
  let fd;
  try {
    fd = openSync(join(logbook, "config.json"), constants.O_RDONLY | constants.O_NONBLOCK);
    const info = fstatSync(fd);
    if (!info.isFile() || info.size > 64 * 1024) throw new Error(`${join(logbook, "config.json")} is not a regular file of 64 KiB or less`);
    const bytes = Buffer.alloc(info.size);
    const read = readSync(fd, bytes, 0, info.size, 0);
    return JSON.parse(bytes.toString("utf8", 0, read));
  } catch (e) {
    if (strict && e?.code !== "ENOENT") throw e;
    return undefined;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export function startsInSageMode(logbook) {
  const config = logbookConfigFile(logbook);
  return config !== undefined && logbookSettings(config).sageModeStart;
}

export const COMMIT_EMAIL = /^[^\s<>"'`$\\@]+@[^\s<>"'`$\\@]+$/;
export const COMMIT_NAME = /^[^\p{Cc}\p{Cf}'<>]{1,100}$/u;
export const stableOn = (logbook) => logbookConfigFile(logbook, { strict: true })?.stable === true;
export const testsOnMac = (logbook) => logbookConfigFile(logbook)?.tests === "mac";
export function commitIdentity(logbook) {
  const config = logbookConfigFile(logbook, { strict: true });
  const email = config?.commit_email, name = config?.commit_name;
  if (typeof email !== "string" || !COMMIT_EMAIL.test(email)) return undefined;
  return { email, name: typeof name === "string" && COMMIT_NAME.test(name.trim()) ? name.trim() : undefined };
}
export function setCommitIdentity(project, logbook) {
  const identity = commitIdentity(logbook);
  for (const [key, value] of [["user.email", identity?.email], ["user.name", identity?.name]].filter(([, value]) => value !== undefined)) {
    let now;
    try { now = readLocalGit(project, ["config", "--local", "--get", key]).toString().trim(); } catch {}
    if (now !== value) readLocalGit(project, ["config", "--local", key, value]);
  }
  return identity;
}
