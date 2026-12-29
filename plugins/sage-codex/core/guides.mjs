import { readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { DAY } from "./board-page.mjs";
import { ROLE_PRINCIPLES } from "./roles.mjs";
import { GUIDES_ENOUGH, agentWord, cap } from "./state-words.mjs";

export function guideFiles(root) {
  const files = ["skills", join("core", "references")].flatMap(part => readdirSync(join(root, part), { recursive: true }).map(file => join(part, file)));
  return new Map(files.filter(file => file.endsWith(".md")).map(file => [file, basename(basename(file) === "SKILL.md" ? dirname(file) : file, ".md")]));
}

export const PRINCIPLE = "principle-";
const WINDOW = 30 * DAY, NEW_FOR = 14 * DAY, NEWEST_TASKS = 5;
const CHIEF = "chief-of-staff", CHIEF_OPENS = "Only the chief opens it.";
const AT_START = new Set(["report", "review-report", "dictionary", "writing-standard", "sage"]);
export const REASONS = {
  __proto__: null,
  "agent-ready-tools": "Only a task that adds a tool needs it.",
  "cloud-access": "Only work on a live cloud service needs it.",
  "cloud-work": "Only a task on a cloud needs it.",
  "lead-blocked-example": "Only a lead that ends blocked needs it.",
  "logbook-recovery": "Only a damaged or busy logbook needs it.",
  "project-log-skill": "Only a project with a live service needs it.",
  "readme-guide": "Only a README task needs it.",
  "remote-control": "Only the setup of a phone needs it.",
  ...Object.fromEntries(["arena", "big-goal", "blocked-report", "branch-lock", "checks-without-ci", "commands", "cycles-and-merges", "design", "investigation", "lead-note", "merge-check-and-config", "milestone", "milestones", "presentation", "preview", "round-hold", "sage-help", "shared-logbook", "taste-page"].map(name => [name, CHIEF_OPENS])),
};

const LINE = /^\{[^\n]{1,60000}\}$/gm;
const SETTLED = new Set(["used", "uncounted"]);

function lastLines(record) {
  const last = new Map();
  for (const [text] of record.matchAll(LINE)) {
    let line;
    try { line = JSON.parse(text); } catch { continue; }
    if (typeof line?.run === "string" && Array.isArray(line.starts) && Array.isArray(line.opened)) last.set(line.run, line);
  }
  return last;
}

const anAgent = role => role === CHIEF ? "the chief" : `${/^[aeiou]/.test(agentWord(role)) ? "an" : "a"} ${agentWord(role)}`;
function reasonOf({ name, notCounted }, roles, { ended, recorded, enough }) {
  const hidden = roles.filter(role => role === CHIEF || (ended.has(role) && !recorded.has(role)));
  if (notCounted) return ["uncounted", notCounted];
  if (AT_START.has(name)) return ["uncounted", null];
  if (roles.length === 1 && roles[0] === CHIEF) return ["uncounted", "Only the chief gets it."];
  if (REASONS[name] === CHIEF_OPENS) return ["uncounted", CHIEF_OPENS];
  if (name.startsWith(PRINCIPLE) && !roles.length) return ["norole", "No role gets it now."];
  if (recorded.size && hidden.length) return ["uncounted", `${cap(hidden.map(anAgent).join(" or "))} gets it at the start, and sage has no record of that.`];
  if (enough && roles.length && !roles.some(role => ended.has(role))) return ["rare", `Only ${roles.map(anAgent).join(" or ")} gets it, and none ended in this time.`];
  return REASONS[name] ? ["rare", REASONS[name]] : ["unknown", null];
}

export function guideUse({ guides, books, now, weeks, complete = true, starts = ROLE_PRINCIPLES }) {
  const ended = books.flatMap(({ runs, record }) => { const lines = lastLines(record); return runs.filter(run => run.ended <= now).map(run => ({ ...run, line: lines.get(run.id) })); }).sort((a, b) => b.ended - a.ended);
  const first = ended.findLast(run => run.line)?.ended ?? null, from = Math.max(now - WINDOW, first ?? 0), agents = ended.filter(run => run.ended >= from), counted = agents.filter(run => run.line?.read === true), rolesOf = list => new Set(list.map(run => run.role)), known = { ended: rolesOf(agents), recorded: rolesOf(counted) };
  const shown = first === null ? [] : weeks.filter((_, i) => !(weeks[i + 1] <= first)), enough = complete && counted.length >= GUIDES_ENOUGH;
  const newUse = () => ({ started: 0, opened: 0, used: 0, weeks: shown.map(() => 0), tasks: new Map() }), uses = new Map(guides.filter(guide => !guide.notCounted).map(({ name }) => [name, newUse()]));
  for (const run of ended) {
    if (run.line?.read !== true) continue;
    const started = new Set(run.line.starts), opened = new Set(run.line.opened.map(item => item?.[0])), week = shown.findLastIndex(start => start <= run.ended), recent = run.ended >= from;
    for (const name of new Set([...started, ...opened])) {
      const use = uses.get(name);
      if (!use) continue;
      if (week >= 0) use.weeks[week]++;
      if (!recent) continue;
      use.used++;
      if (started.has(name)) use.started++;
      if (opened.has(name)) use.opened++;
      use.tasks.set(run.task, (use.tasks.get(run.task) ?? 0) + 1);
    }
  }
  return {
    since: first > now - WINDOW ? new Date(first).toISOString() : null, ran: ended.length > 0, agents: agents.length, counted: counted.length, codex: agents.filter(run => run.line?.read !== true && run.codex).length,
    weeks: shown.map(start => new Date(start).toISOString()), enough, complete,
    guides: guides.map(guide => {
      const { name, kind, since = null } = guide, { tasks, ...use } = uses.get(name) ?? newUse(), roles = name.startsWith(PRINCIPLE) ? Object.keys(starts).filter(role => starts[role].includes(name.slice(PRINCIPLE.length))) : [];
      const later = since === null ? [] : ended.filter(run => run.ended >= since), after = later.filter(run => run.line?.read === true).length, isNew = since !== null && (now - since < NEW_FOR || after < GUIDES_ENOUGH);
      const [rule, why] = use.used ? ["used", null] : reasonOf(guide, roles, { ...known, enough }), state = SETTLED.has(rule) ? rule : isNew ? "new" : enough ? rule : "early";
      return { name, kind, state, why, roles, atStart: AT_START.has(name), ...(state === "new" && { since: new Date(since).toISOString(), after, later: later.length }), ...use, tasks: [...tasks].slice(0, NEWEST_TASKS), taskCount: tasks.size };
    }),
  };
}
