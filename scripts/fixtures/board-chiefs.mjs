import { boardFacts, nowOf } from "../../packages/sage-core/board-page.mjs";
import { boardOverview } from "../../packages/sage-core/board-overview.mjs";
import { buildBoardModel } from "../../packages/sage-core/board-model.mjs";

export const NOW = "2026-11-13T12:00:00.000Z", BOOK = "shared/sample-maps-abc123", HEAD = "7".repeat(40);
export const at = hours => new Date(Date.parse(NOW) - hours * 3_600_000).toISOString();
export const live = (rest = {}) => ({ checkout: "/sample/sample-maps", sageMode: true, autopilot: true, at: Date.parse(at(0.1)), ended: null, endedAt: null, ...rest });
export const quiet = rest => live({ at: Date.parse(at(1)), ...rest });
export const ended = rest => live({ at: Date.parse(at(5)), ended: "other", endedAt: Date.parse(at(4)), ...rest });
export const task = (id, state, rest = {}) => ({ id, title: `Sample ${id}`, size: "small", risk: "", route: "build,code-review,qa", state, branch: "", pr: "", round: "0", keys: "", chief: "C1", ...rest });
export const run = (id, of, status = "running", rest = {}) => ({ id, task: of, role: "implementer", round: "0", status, started: at(2), ended: status === "running" ? "" : at(1), chief: "C1", ...rest });
export const gate = (id, of, rest = {}) => ({ id, task: of, question: `Sample question ${id}?`, options: "yes|no", recommendation: "yes", default: "", answer: "", at: at(1), ...rest });
export const told = (of, decision = "wait until the maps are done") => ({ at: at(3), task: of, decision, why: "", handover: JSON.stringify({ owner: "yes" }) });
export function verified(id, rest = {}) {
  return { task: task(id, "verified", { pr: "30", ...rest }), ledger: ["checks-pass", "review-clean", "qa-pass"].map(kind => ({ task: id, pr: "30", sha: HEAD, kind, cycle: "1", run: "", at: at(1) })) };
}
export const book = ({ chiefs = { C1: live() }, key = BOOK, name = "sample-maps-abc123", names = {}, provider = () => "claude", dues, ...tables }) => ({ key, source: "shared", shared: true, name, displayName: "Sample maps", checkout: "/sample/sample-maps", diagnostics: [], warnings: [], dues,
  chiefs: Object.keys(chiefs).map(id => ({ id, provider: provider(id), native: `session-${id}`, at: at(9) })), chiefLive: chiefs, chiefNames: names, observations: { version: 1, records: [] },
  tables: { tasks: [], runs: [], ledger: [], gates: [], decisions: [], findings: [], milestones: [], releases: [], ...tables } });
export const clock = when => new Date(when).toISOString().slice(11, 16);
export function board(projects, { now = NOW, landing = () => ({ ok: true }), cards } = {}) {
  const raw = buildBoardModel([{ id: "shared", label: "shared", provider: null, shared: true, config: {}, diagnostics: [], hooks: { present: false, slots: [], helpers: [], problem: null }, projects: [projects].flat() }], { now, landing, cards }), model = boardOverview(raw);
  const facts = boardFacts(model, { now: Date.parse(now), clock });
  return { raw, model, facts, page: nowOf(facts), card: id => facts.cards.find(card => card.task.id === id) };
}
export const withAutopilot = (source, autopilot, now) => ({ ...source, projects: source.projects.map(project => ({ ...project, shared: true, chiefs: [{ id: "C1", provider: "claude" }], chiefLive: { C1: live({ checkout: null, autopilot, at: Date.parse(now) }) },
  tables: { ...project.tables, tasks: project.tables.tasks.map(task => ({ ...task, chief: task.chief || "C1" })) } })) });
