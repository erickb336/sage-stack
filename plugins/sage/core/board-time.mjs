import { isSilent } from "./agent-flag.mjs";
import { jsonCell, openGate } from "./logbook-fields.mjs";
import { DONE_MS, time } from "./board-page.mjs";
import { STEP_OF_ROLE, stepOf } from "./state-words.mjs";

const MINUTE = 60_000, EACH = 5, PAST_MIN = 8, LOW = 0.2, HIGH = 0.8, NEWEST_FIRST = ["Review", "Build", "Plan"], KINDS = ["Plan", "Build", "Review", "Lead", "Wait"];

function union(spans) {
  const joined = [];
  for (const [from, to] of [...spans].sort((a, b) => a[0] - b[0])) {
    const last = joined.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to); else joined.push([from, to]);
  }
  return joined;
}
const without = (spans, gaps) => gaps.reduce((left, [from, to]) => left.flatMap(([a, b]) => [[a, Math.min(b, from)], [Math.max(a, to), b]].filter(([x, y]) => y > x)), spans);
const lengthOf = (spans, from, to) => spans.reduce((sum, [a, b]) => sum + Math.max(0, Math.min(b, to) - Math.max(a, from)), 0);

function spansOf(task, at) {
  const last = task.completedAt ?? at, spans = new Map(KINDS.map(kind => [kind, []])), other = [];
  const add = (list, begin, end) => { const from = Math.min(begin, last); list.push([from, end === Infinity && task.completedAt === null ? end : Math.max(from, Math.min(end, last))]); };
  for (const run of task.runs) {
    const from = time(run.started);
    if (from === null || run.status === "queued") continue;
    const kind = run.candidate ? "Plan" : run.role === "lead" ? "Lead" : STEP_OF_ROLE[run.role];
    add(spans.get(kind) ?? other, from, run.status !== "running" ? time(run.ended) ?? from : isSilent(task, run) ? time(task.lastActivity) : Infinity);
  }
  for (const gate of task.gateRows) {
    const from = time(gate.at), to = time(jsonCell(gate.answered)?.at) ?? time(jsonCell(gate.picked)?.at) ?? (openGate(gate, task) ? Infinity : null);
    if (from !== null && to !== null) add(spans.get("Wait"), from, to);
  }
  return { spans, other };
}

function workOf(task, at) {
  const { spans, other } = spansOf(task, at), steps = NEWEST_FIRST.filter(step => spans.get(step).length), lead = spans.get("Lead");
  const worked = without(union([...steps.flatMap(step => spans.get(step)), ...lead, ...other]), union(spans.get("Wait")));
  const from = steps.length ? steps.map(step => [step, spans.get(step)]) : lead.length ? [["Build", lead]] : [];
  return new Map(from.map(([step, own]) => [step, lengthOf(worked, Math.min(...own.map(([start]) => start)), at)]));
}

export function likelyFinish(totals, worked) {
  const left = totals.filter(total => total > worked).map(total => total - worked), minutes = share => Math.max(EACH, Math.round(left[Math.ceil(left.length * share) - 1] / MINUTE / EACH) * EACH);
  if (totals.length >= PAST_MIN && !left.length) return { longer: true };
  return left.length < PAST_MIN ? null : { low: minutes(LOW), high: Math.max(minutes(LOW) + EACH, minutes(HIGH)) };
}

const pastKept = new WeakMap();
const pastOf = task => pastKept.get(task) ?? pastKept.set(task, workOf(task, task.completedAt)).get(task);
const likeOf = (task, step) => `${task.group}\n${task.size}\n${step}`;
function totalsOf(tasks) {
  const totals = new Map();
  for (const task of tasks) for (const [step, total] of pastOf(task)) (totals.get(likeOf(task, step)) ?? totals.set(likeOf(task, step), []).get(likeOf(task, step))).push(total);
  for (const list of totals.values()) list.sort((a, b) => a - b);
  return totals;
}

function barsOf(task, at) {
  const { spans } = spansOf(task, at), minute = when => when === Infinity ? null : Math.round(when / MINUTE);
  const waits = union(spans.get("Wait"));
  return KINDS.flatMap(kind => (NEWEST_FIRST.includes(kind) ? without(union(spans.get(kind)), waits) : union(spans.get(kind))).map(([from, to]) => [kind, minute(from), minute(to)]));
}

export function timesOf(tasks, rows, at) {
  const done = tasks.filter((task, i) => rows[i].ended && !task.moved && task.state !== "abandoned" && task.completedAt !== null), working = rows.filter(row => row.agents > 0 && !row.ended);
  const totals = working.length ? totalsOf(done) : new Map(), byKey = new Map(tasks.map(task => [task.key, task]));
  const finishes = working.map(row => {
    const task = byKey.get(row.key), work = workOf(task, at), step = [stepOf(row), ...NEWEST_FIRST].find(name => work.has(name)), finish = likelyFinish(totals.get(likeOf(task, step)) ?? [], work.get(step));
    return finish && { key: row.key, ...finish };
  }).filter(Boolean);
  const times = [...tasks.filter((task, i) => !rows[i].ended), ...done.filter(task => task.completedAt > at - DONE_MS)].map(task => ({ key: task.key, bars: barsOf(task, at) })).filter(({ bars }) => bars.length);
  return { times, finishes, next: finishes.length ? (Math.floor(at / MINUTE / EACH) + 1) * EACH * MINUTE : null };
}
