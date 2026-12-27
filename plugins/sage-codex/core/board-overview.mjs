import { LAPSED, LINE, boardAnswer } from "./logbook-fields.mjs";
import { milestoneName } from "./milestone-rules.mjs";
import { isOpen, rowState } from "./board-model.mjs";
import { isSilent, needsLook } from "./agent-flag.mjs";
import { STOP_STATES } from "./routes.mjs";
import { agentWord, cap, isKnown, milestoneSentence, runWord, taskSentence, waitText } from "./state-words.mjs";
import { measureTotals, runMeasure } from "./usage.mjs";
import { DAY, time } from "./board-page.mjs";
import { spentOf, wentOf } from "./board-stats.mjs";
import { timesOf } from "./board-time.mjs";

const ENDED = ["merged", "concluded", "abandoned"];
export const isMoving = task => { const row = rowState(task); return row === "work" || row === "waits" && task.state !== "framed" && isKnown(task.state); };
const iso = value => { const at = time(value); return at === null ? null : new Date(at).toISOString(); };
const title = text => text ? `${String(text).charAt(0).toUpperCase()}${String(text).slice(1)}` : text;
const number = id => Number(String(id).replace(/^\D+/, "")) || 0;

function everyAgent(agents) {
  const all = [], walk = agent => { all.push(agent); for (const child of agent.children ?? []) walk(child); };
  for (const project of agents?.projects ?? []) for (const agent of project.agents) walk(agent);
  return all;
}

function gateNeeds(task) {
  return task.reasons.map((reason, index) => {
    const [question, ...more] = String(reason.text ?? "").split(LINE).map(line => line.trim()).filter(Boolean);
    const gate = reason.gateId ? task.gates.find(row => row.id === reason.gateId) : null;
    return {
      key: reason.key ?? `${task.key}/${reason.kind}/${index}`,
      kind: reason.kind,
      question: question ?? "",
      more,
      recommendation: reason.recommendation ?? null,
      gate: reason.gateId ?? null,
      task: named(task),
      milestone: reason.breakdown?.key ?? null,
      chief: task.holder ?? title(task.sourceLabel) ?? null,
      ...(reason.gateId && { logbook: reason.logbook, options: reason.options, digest: reason.digest, owner: reason.owner, takeover: !!reason.replace, design: !!reason.design }),
      project: task.group,
      askedAt: gate && time(gate.at) !== null ? new Date(time(gate.at)).toISOString() : null,
    };
  });
}

const milestoneNeed = need => ({
  key: `${need.kind}/${need.key ?? ""}/${need.title}`,
  kind: need.kind,
  question: need.title,
  more: need.text ? [need.text] : [],
  recommendation: null,
  gate: null,
  task: null,
  milestone: need.milestone ? need.key : null,
  chief: null,
  project: need.group ?? null,
  askedAt: null,
});

const chiefTag = (task, chiefs, chief = task.owner && chiefs.find(item => item.key === `${task.project}/${task.owner.id}`)) => task.owner ? { id: task.owner.id, provider: title(task.owner.provider) || null, stopped: chief?.stopped ?? null, waits: !!chief?.waitsForOwner }
  : task.old ? { id: null, provider: title(task.old.provider), stopped: null, old: task.old.label } : task.shared ? null : { id: null, provider: title(task.providerStandIn), stopped: null };
const CI = { done: "pass", failed: "fail" };

function cyclesOf(task) {
  const reviews = task.cycles.some(cycle => cycle.steps.length > 0);
  const known = !task.cycles.some(cycle => cycle.steps.some(step => step.status === "unknown"));
  return { required: task.requiredCycles, clean: reviews && known ? task.cycles.filter(cycle => cycle.steps.every(step => step.status === "done")).length : null, reviews, ...(task.carriedFrom && { carriedFrom: task.carriedFrom }) };
}

const groupBy = (list, keyOf) => { const groups = new Map(); for (const item of list) (groups.get(keyOf(item)) ?? groups.set(keyOf(item), []).get(keyOf(item))).push(item); return groups; };
const namesOf = model => new Map(model.tasks.map(task => [task.key, task.name]));
function oldReadOf({ oldRead, projects = [], diagnostics = [], changing = [] }, names) {
  const why = oldRead === "changing" ? "changing" : diagnostics.length && diagnostics.every(item => item.watch) ? "watch" : "read";
  const shown = projects.filter(project => why === "changing" ? changing.some(item => item.project === project.name) : diagnostics.some(item => project.books?.includes(item.project)));
  return { projects: shown.map(project => names.get(project.key)), why };
}

function projectNames(model) {
  const projects = model.projects ?? [], count = name => projects.filter(project => project.name === name).length;
  return new Map(projects.map(project => [project.key, count(project.name) > 1 ? `${project.name} (${project.key})` : project.name]));
}

export function milestoneSays(milestone, own) {
  const lastDone = Math.max(-Infinity, ...own.map(task => time(task.completedAt)).filter(when => when !== null));
  return milestoneSentence({ state: milestone.state, merged: milestone.progress.merged, total: milestone.progress.total, abandoned: milestone.progress.abandoned, moving: own.filter(task => rowState(task) === "work").length, waiting: milestone.waiting, cannotStart: milestone.cannotStart, doneAt: lastDone });
}

const milestoneOf = milestone => milestone ? { key: milestone.key, id: milestone.id, title: milestoneName({ id: milestone.id, name: milestone.name ?? "" }), name: milestone.name || milestoneName({ id: milestone.id }) } : null;
const named = task => ({ key: task.key, id: task.id, title: task.title, name: task.name, named: task.named, milestone: milestoneOf(task.milestone) });
const nameIn = (task, names) => id => names.get(`${task.project}/${id}`) ?? id;

const PART_MARK = { __proto__: null, done: "done", fail: "failed", run: "now", stale: "now", lost: "now", need: "now" };
function partsOf({ loop: { steps } }) {
  const plan = steps.find(step => step.key === "plan")?.parts.slice(1, -1) ?? [], reviews = steps.filter(step => step.key !== "plan" && step.parts);
  const review = (reviews.find(step => step.status !== "done") ?? reviews.at(-1))?.parts ?? [];
  return [...plan.map(part => ["Plan", ...part]), ...review.map(part => ["Review", ...part])].map(([step, name, status]) => [step, cap(name), PART_MARK[status] ?? ""]);
}

const atWork = (task, mayAct) => task.agents.filter(({ id }) => { const run = task.runs.find(item => item.id === id); return !isSilent(task, run) && (mayAct || !needsLook(run.flag)); });

const rowsKept = new WeakMap();
function taskRow(task, chiefs, names) {
  const chief = chiefTag(task, chiefs), nameOf = nameIn(task, names), kept = rowsKept.get(task);
  if (kept && JSON.stringify(chief) === kept.chief && kept.names.every(([id, name]) => nameOf(id) === name)) return kept.row;
  const read = [], row = rowState(task), open = isOpen(task), nameRead = id => { const name = nameOf(id); read.push([id, name]); return name; };
  const chiefMayAct = open && !STOP_STATES.includes(task.state), agents = atWork(task, chiefMayAct), refused = open && task.problems?.some(({ kind }) => kind === "merge-refused") || undefined, { says } = taskSentence({ ...task, agents, refused }, nameRead);
  const value = {
    ...named(task), project: task.group, state: task.state, row, ended: !open, moved: task.moved || undefined, chiefMayAct, says,
    priority: task.priority || null, kind: task.kind || null, investigates: task.route.split(",").includes("investigate") || undefined, parts: open ? partsOf(task) : undefined, pr: task.pr || null,
    ready: open && task.mergeCheck?.ok || undefined, refused, merge: open && task.mergeCheck?.ok === false ? task.mergeCheck.text : undefined,
    chief, needsYou: row === "needs", waits: task.waitLine ? waitText(task.waitLine, nameRead) : null, cannotStart: !!task.waitLine?.never,
    waitsFor: task.waits.filter(wait => wait.id).map(wait => ({ key: `${task.project}/${wait.id}`, id: wait.id, met: wait.met })),
    repairs: (task.problems ?? []).map(({ kind, text }) => ({ kind, text })),
    conflicts: task.mayConflict.map(other => ({ key: other.key, id: other.id, chief: other.chief })),
    lastActivity: task.lastActivity, agents: agents.length, doneAt: iso(task.completedAt),
    prUrl: /^[1-9]\d*$/.test(task.pr) && task.repository ? `${task.repository}/pull/${task.pr}` : null, cycles: cyclesOf(task),
    ci: CI[task.cycles[0]?.steps.find(item => item.role === "checks")?.status] ?? null,
  };
  rowsKept.set(task, { chief: JSON.stringify(chief), names: read, row: value });
  return value;
}

const LIVE = ["running", "queued"];

const retried = (task, run) => task.runs.some(other => other.role === run.role && time(other.started) > time(run.started));
const failedDecision = (task, run) => (task.decisionRows ?? []).findLast(row => String(row.decision ?? "").startsWith(`${run.id} failed: `))?.decision.slice(`${run.id} failed: `.length) ?? null;
export function runFailure(task, run, reportResult = () => null) {
  if (run.failure) return { text: String(run.failure).slice(0, 300), from: "failure" };
  const result = reportResult(), decision = !result && failedDecision(task, run);
  return result ? { text: result, from: "report" } : decision ? { text: decision.slice(0, 300), from: "decision" } : null;
}

function agentsOf(model, recent, agents, chiefs) {
  const states = new Map(agents.filter(agent => agent.task?.key && agent.runId).map(agent => [`${agent.task.key.slice(0, agent.task.key.lastIndexOf("/"))}/${agent.runId}`, agent]));
  const looks = (task, run) => run.status === "failed" ? !task.archived && !ENDED.includes(task.state) && recent(run.ended) && !retried(task, run) : needsLook(run.flag);
  const byBook = groupBy(model.tasks, task => task.project);
  return (model.agents?.limits ?? []).map(book => {
    const known = new Set(chiefs.filter(chief => chief.logbook === book.key).map(chief => chief.id));
    const runs = (byBook.get(book.key) ?? []).flatMap(task => task.runs.filter(run => LIVE.includes(run.status) || looks(task, run)).map(run => {
      const failed = run.status === "failed", agent = run.status === "running" ? states.get(`${book.key}/${run.id}`) : null, flag = failed ? { level: "red", text: runWord("failed").flag } : run.flag;
      return {
        key: `${book.key}/${run.id}`, id: run.id, role: run.role, status: run.status, chief: known.has(run.chief) ? run.chief : null, candidate: run.candidate || null, task: { key: task.key, id: task.id, title: task.title, name: task.name, named: task.named },
        started: iso(run.started), ended: iso(run.ended), place: run.place ?? null, look: looks(task, run), state: run.status === "running" ? agent?.state ?? "work" : null, ...(flag && { flag: { level: flag.level, text: flag.text } }),
        why: failed ? runFailure(task, run)?.text ?? null : agent?.why || flag?.why || null,
      };
    })).sort((a, b) => (time(a.started) ?? 0) - (time(b.started) ?? 0) || number(a.id) - number(b.id));
    return { key: book.key, project: book.group, mac: book.mac, limit: book.limit, runs };
  });
}

export function boardOverview(model) {
  const at = time(model.at);
  const since = at - DAY;
  const recent = value => { const when = time(value); return when !== null && when > since && when <= at; };
  const tasks = model.tasks, names = projectNames(model), taskNames = namesOf(model);

  const needs = [...tasks.filter(task => task.visible && isKnown(task.state)).flatMap(gateNeeds), ...(model.milestoneNeeds ?? []).map(milestoneNeed)]
    .sort((a, b) => (time(a.askedAt) ?? -Infinity) - (time(b.askedAt) ?? -Infinity));

  const milestones = model.milestones.map(milestone => ({ key: milestone.key, id: milestone.id, name: milestone.name || milestoneName({ id: milestone.id }), goal: milestone.goal || null, project: milestone.group, need: milestone.need && milestoneNeed(milestone.need) }));

  const releases = (model.releases ?? []).flatMap(book => book.releases.map(({ name, goal, milestones, singles }) => ({ key: `${book.key}/${name}`, name, goal: goal || null, project: book.group, milestones, singles })));

  const chiefs = (model.projects ?? []).flatMap(project => (project.chiefs ?? []).map(chief => ({ ...chief, project: project.key, logbook: chief.key.slice(0, chief.key.lastIndexOf("/")) })));
  const agents = agentsOf(model, recent, everyAgent(model.agents), chiefs), { until, ...spent } = spentOf(tasks, at), { went, leaves } = wentOf(tasks, at);
  const changes = [until, leaves, ...agents.flatMap(book => book.runs.filter(run => run.status === "failed").map(run => time(run.ended) + DAY + 1)),
    ...chiefs.flatMap(chief => [time(chief.quietAt), time(chief.passOnAt)]).filter(when => when !== null)];

  const rows = tasks.map(task => taskRow(task, chiefs, taskNames)), { times, finishes } = timesOf(tasks, rows, at), needsOf = groupBy(needs, need => need.project), openOf = groupBy(tasks.filter(isOpen), task => task.group);
  return {
    at: model.at,
    stale: !!model.stale,
    problems: (model.diagnostics ?? []).map(item => item.message),
    boardProblems: (model.diagnostics ?? []).filter(item => item.board === true).map(item => item.message),
    oldRead: model.oldRead ? oldReadOf(model, names) : null,
    projects: (model.projects ?? []).map(project => ({ key: project.key, name: names.get(project.key), sub: project.sub, books: project.books, list: project.list, needs: needsOf.get(project.key)?.length ?? 0,
      agents: project.agents, open: openOf.get(project.key)?.length ?? 0, lastActivity: project.lastActivity, archived: project.archived, mixed: project.mixed ?? null, problem: project.problem ?? null, unread: project.unread ?? [],
      kept: { tasks: project.tasks, ...project.kept }, archivedAt: project.archivedAt ?? null })),
    chiefs,
    needs,
    answered: tasks.flatMap(task => task.boardAnswers.map(item => ({ ...item, task: named(task), project: task.group }))).sort((a, b) => (time(a.at) ?? 0) - (time(b.at) ?? 0)),
    tasks: rows,
    times,
    finishes,
    ...spent,
    went,
    milestones,
    releases,
    agents,
    next: Math.min(...changes),
  };
}

const LOG_MAX = 200;
const lines = text => String(text ?? "").split(LINE).map(line => line.trim()).filter(Boolean);
const firstLine = text => lines(text)[0] ?? "";

function logOf(task) {
  const events = [
    ...(task.decisionRows ?? []).map(row => ({ at: row.at, who: "chief", text: `${row.decision}${row.why ? ` · ${row.why}` : ""}` })),
    ...task.runs.flatMap(run => run.status === "queued" ? [{ at: run.started, who: run.id, text: `${cap(agentWord(run.role))} queued for an agent slot${run.place ? `, place ${run.place}` : ""}` }] : [
      { at: run.started, who: run.id, text: failedDecision(task, run) === LAPSED ? `${cap(agentWord(run.role))} admitted from the queue, but its agent did not start` : `${cap(agentWord(run.role))} started${run.admitted ? " after its place in the queue" : ""}` },
      ...(run.status === "running" ? [] : [{ at: run.ended, who: run.id, text: `${cap(agentWord(run.role))} ended: ${runWord(run.status).text}` }]),
    ]),
    ...task.ledger.map(row => ({ at: row.at, who: row.run || "CI", text: `${row.kind}${row.cycle ? ` · cycle ${row.cycle}` : ""}${row.sha ? ` on ${String(row.sha).slice(0, 7)}` : ""}` })),
  ].map(event => ({ ...event, at: iso(event.at) }));
  return events.sort((a, b) => (time(b.at) ?? -Infinity) - (time(a.at) ?? -Infinity));
}

export function taskPanel(model, key) {
  const task = model.tasks.find(item => item.key === key);
  if (!task) return null;
  const chiefs = (model.projects ?? []).flatMap(project => project.chiefs ?? []);
  const log = logOf(task), waiting = new Set(task.reasons.map(reason => reason.gateId)), agents = new Map(everyAgent(model.agents).filter(agent => agent.task?.key === key).map(agent => [agent.runId, agent]));
  return {
    ...taskRow(task, chiefs, namesOf(model)),
    at: model.at,
    risk: task.risk || null,
    logbook: task.project.slice(task.project.indexOf("/") + 1),
    conflicts: task.mayConflict.map(other => ({ key: other.key, id: other.id, chief: other.chief, paths: other.paths })),
    log: log.slice(0, LOG_MAX), logMore: Math.max(0, log.length - LOG_MAX),
    decisions: [...(task.gateRows ?? [])].reverse().map(gate => ({ id: gate.id, question: firstLine(gate.question), answer: gate.answer || null, pending: boardAnswer(gate)?.answer ?? null, recommendation: gate.recommendation || null, waits: waiting.has(gate.id), at: iso(gate.at) })),
    artifacts: task.artifacts.map(record => ({ id: record.id, type: record.data.type, label: record.data.label, run: record.data.run ?? null, at: iso(record.observedAt),
      url: /^https:\/\//.test(record.data.url ?? "") ? record.data.url : null, path: record.data.path ?? null, verified: !!record.content?.verified })),
    runs: task.runs.map(run => ({ id: run.id, role: run.role, round: Number(run.round) || 0, candidate: run.candidate || null, chief: run.chief || null, model: run.model || null, status: run.status, started: iso(run.started), ended: iso(run.ended), ...runMeasure(run), place: run.place ?? null, state: agents.get(run.id)?.state ?? null, flag: needsLook(run.flag) ? run.flag : null })),
    ...aboutOf(model, task),
  };
}

function aboutOf(model, task) {
  const at = time(model.at), spent = task.runs.filter(run => time(run.started) !== null).map(run => Math.max(0, (time(run.ended) ?? at) - time(run.started)));
  return {
    request: task.request || null,
    cost: { runs: task.runs.length, ms: spent.reduce((a, b) => a + b, 0), timed: spent.length, ...measureTotals(task.runs) },
  };
}
