import { createHash } from "node:crypto";
import { CHIEF } from "./chiefs.mjs";
import { ENDED, unmetWaits } from "./milestone-rules.mjs";
import { STOPPED_MS, runningRuns, sessionState } from "./chief-live.mjs";
import { HOLD_OPTIONS, PRIORITIES, asksHold, boardAnswer, mayRun, openGate } from "./logbook-fields.mjs";
import { NEXT } from "./routes.mjs";
import { taskSentence } from "./state-words.mjs";

export const PICKUP_TABLES = ["tasks", "runs", "gates", "decisions"];
export const FRESH_MS = 2 * 60_000;
const cap = (word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`;
const utc = (ms) => `${new Date(ms).toISOString().slice(11, 16)} UTC`;

export function stoppedState({ id, rows, record, nowMs, probe }) {
  if (record && !record.ended && nowMs - record.at < FRESH_MS) return undefined;
  const running = runningRuns(rows.runs, id).length, gates = rows.gates.filter((g) => g.chief === id && !g.answer).length;
  const state = sessionState(record, { running, gates }, nowMs, probe());
  return state.state === "stopped" ? state : undefined;
}

export const SIDES = ["claude", "codex"];
const lastMove = (id, { runs, ledger, decisions, gates }) => [...runs, ...ledger, ...gates, ...decisions].filter((r) => r.task === id && !CHIEF.test(r.by ?? ""))
  .flatMap((r) => [r.started, r.ended, r.at, boardAnswer(r)?.at]).reduce((last, at) => Math.max(last, Date.parse(at) || 0), 0);
export const OWNER_NOTE = JSON.stringify({ owner: "yes" }), ownerDone = (wait) => JSON.stringify({ owner: "done", wait });
export function toldTo(task, decisions) {
  if (ENDED.includes(task.state)) return [];
  const codes = new Set();
  let open = [];
  for (const d of decisions) {
    if (d.task !== task.id || !d.handover) continue;
    if (d.handover === OWNER_NOTE) {
      let code, twin = 0;
      do code = createHash("sha256").update(JSON.stringify([d.at, d.by, d.decision, d.why, twin++])).digest("hex").slice(0, 8); while (codes.has(code));
      codes.add(code);
      open.push({ ...d, code });
    } else open = d.handover === ownerDone() ? [] : open.filter((w) => d.handover !== ownerDone(w.code));
  }
  return open;
}
const WORDS_SHOWN = 300, quoted = (words, chars = [...words]) => `"${chars.slice(0, WORDS_SHOWN).join("")}${chars.length > WORDS_SHOWN ? "…" : ""}"`;
const saidTo = (g) => g.answer || boardAnswer(g)?.answer;
export function keptHold(task, gates) {
  const last = gates.findLast((g) => asksHold(g, task) && saidTo(g));
  return last && saidTo(last) === HOLD_OPTIONS[2] ? last : null;
}

const HELD = [
  { live: true, why: ({ runs }) => runs.length && `${runs.map((r) => `${r.id} (${r.role}${r.status === "queued" ? ", waits for a place" : ""})`).join(" and ")} ${runs.length === 1 ? "works" : "work"} on it, and it is free 30 minutes after ${runs.length === 1 ? "that run ends" : "those runs end"}` },
  { live: true, why: ({ asked }) => asked.length && `it waits for the owner's answer to ${asked.map((g) => g.id).join(" and ")}` },
  { why: ({ told }) => told.length && `the owner said ${told.map((d) => `${quoted(d.decision)} on ${d.at.slice(0, 10)} UTC`).join(" and ")}, so it waits for the owner's word` },
  { why: ({ task, stop, kept }) => task.state === "held" && (kept ? `the owner keeps it on hold (${kept.id}: ${HOLD_OPTIONS[2]}), so it waits for the owner's word` : !stop && `${task.chief} keeps it on hold, so it waits for ${task.chief} or for the owner's word`) },
  { why: ({ task, provider }) => SIDES.includes(task.offer) && task.offer !== provider && `the owner gave it to ${cap(task.offer)}` },
  { why: ({ task, record }) => ["verified", "pr-ready"].includes(task.state) && record?.autopilot !== true && "it waits for the owner's merge, because autopilot is off in its session" },
  { live: true, why: ({ moved, nowMs }) => nowMs < moved + STOPPED_MS && `its last change was at ${utc(moved)}, so it is free at ${utc(moved + STOPPED_MS)} at the earliest` },
];
export function factsOf(task, { rows, session, provider, nowMs }) {
  const { record, stop } = task.chief ? session(task.chief) : { stop: {} }, mine = (r) => r.task === task.id;
  const facts = { task, record, stop, kept: keptHold(task, rows.gates), provider, nowMs, moved: lastMove(task.id, rows), told: toldTo(task, rows.decisions), runs: rows.runs.filter((r) => mine(r) && (r.status === "queued" || mayRun(r))), asked: rows.gates.filter((g) => mine(g) && openGate(g, task)) };
  return { ...facts, busy: !stop && facts.runs.length > 0, held: HELD.filter((row) => !(row.live && stop)).map((row) => row.why(facts)).filter(Boolean).join("; ") };
}

const STEPS = new Map([["merged", 0]]);
for (const [to, steps] of STEPS) for (const [state, next] of Object.entries(NEXT)) if (next.includes(to) && !STEPS.has(state)) STEPS.set(state, steps + 1);
const rank = (t) => [t.state === "framed" ? 1 : 0, STEPS.get(t.state) ?? 99, PRIORITIES.indexOf(t.priority) + 1 || 9, Number(t.id.slice(1))];
const nearest = (a, b) => rank(a).map((n, i) => n - rank(b)[i]).find(Boolean) ?? 0;
export const stateText = (task) => taskSentence({ state: task.state, loop: { build: task.route.split(",").includes("build") } }).says;
const LISTED = 10;
export function workList({ rows, graph, label, holder, ...world }) {
  const ready = rows.tasks.filter((t) => !ENDED.includes(t.state) && !unmetWaits(t, graph).length).map((t) => factsOf(t, { rows, ...world })).filter((f) => !f.busy && !f.asked.length);
  const parked = ready.filter(({ task, told }) => !told.length && task.state === "framed" && !["P0", "P1"].includes(task.priority));
  const next = ready.filter((f) => !parked.includes(f)).sort((a, b) => !!a.held - !!b.held || nearest(a.task, b.task)), shown = next.slice(0, LISTED);
  const line = ({ task, held }) => `${label(task)}${task.priority ? ` · ${task.priority}` : ""}${task.pr ? ` · PR ${task.pr}` : ""} · ${task.chief ? `last with ${holder(task.chief)}` : "no session worked on it yet"}${held ? ` · ${held}` : ""}`;
  const free = shown.filter((f) => !f.held), later = shown.filter((f) => f.held), more = next.length - shown.length;
  const rest = [more && `${more} more ready ${more === 1 ? "task" : "tasks"}`, parked.length && `${parked.length} ${parked.length === 1 ? "task" : "tasks"} of P2 or P3 that did not start and ${parked.length === 1 ? "waits" : "wait"} for the owner's word`].filter(Boolean);
  return [free.length ? "Free tasks, the nearest to its merge first. Take one with sage pickup <T>." : "No task is free now.", ...free.map((f, i) => `${i + 1}. ${line(f)}`),
    ...(later.length ? ["Not free yet:", ...later.map((f) => `- ${line(f)}`)] : []), ...(rest.length ? [`Not in this list: ${rest.join(", and ")}.`] : [])].join("\n");
}

export const handoverOf = (decision) => {
  try {
    const h = JSON.parse(decision.handover || "null");
    return h && typeof h.to === "string" && typeof h.from === "string" ? { fromProvider: "", toProvider: "", ...h, tasks: Array.isArray(h.tasks) ? h.tasks : [] } : undefined;
  } catch { return undefined; }
};
export function takeText({ to, groups: [g] }) {
  const parts = [g.lost.length && `${g.lost.join(", ")} ended as failed`, g.queued.length && `${g.queued.join(", ")} came with it, queued`, g.gates.length && `${g.gates.join(", ")} came with it, open`, g.said && `the owner said: ${g.said}`].filter(Boolean);
  return `${g.tasks[0]} taken by ${to} (${g.toProvider})${g.from ? ` from ${g.from} (${g.fromProvider})` : ""}${parts.map((part) => `; ${part}`).join("")}`;
}
export const takeWords = (d) => {
  const [, by, said] = (d.handover && /^\S+ taken by (\S+) .*?; the owner said: (.*)$/s.exec(d.decision)) || [];
  return said ? [[d.at, `The owner said "${said}" in the chat of ${by} at ${d.at}`]] : [];
};

export function takeDelta({ reference }, rows) {
  const { to, at, groups: [g] } = reference, [id] = g.tasks, task = rows.tasks.find((t) => t.id === id);
  if (!task || (task.chief ?? "") !== g.from) return false;
  Object.assign(task, { chief: to, ...(task.offer && task.offer !== g.toProvider && { offer: "" }) });
  for (const run of rows.runs) {
    if (g.lost.includes(run.id)) Object.assign(run, { status: "failed", ended: at, failure: g.said ? `ended when the owner gave ${id} to ${to}` : `lost: it did not run any more when ${to} took ${id}` });
    if (g.queued.includes(run.id)) run.chief = to;
  }
  for (const gate of rows.gates) if (g.gates.includes(gate.id)) gate.chief = to;
  const { said, ...moved } = g;
  rows.decisions.push({ at, task: id, decision: takeText(reference), why: "pick-up", handover: JSON.stringify({ ...moved, to }) });
  return true;
}
