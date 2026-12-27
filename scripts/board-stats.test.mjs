import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { buildBoardModel } from "../packages/sage-core/board-model.mjs";
import { logbookBytes } from "../packages/sage-core/storage.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { boardOverview, taskPanel } from "../packages/sage-core/board-overview.mjs";
import { measureTotals } from "../packages/sage-core/usage.mjs";

process.env.TZ = "UTC";
const NOW = "2026-11-13T12:00:00.000Z";
const WEEKS_MONDAY_21_SEP_TO_9_NOV = ["2026-09-21", "2026-09-28", "2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09"];
const task = (id, state, extra = {}) => ({ id, title: `Sample ${id}`, size: "small", risk: "", route: "build,code-review,qa", state, branch: "", pr: "", round: "0", keys: "", ...extra });
const run = (id, taskId, started, ended, weighted = "", extra = {}) => ({ id, task: taskId, role: "implementer", round: "0", status: ended ? "done" : "running", tokens: "", spend_weighted: weighted, started, ended: ended ?? "", ...extra });
const merged = (taskId, at) => ({ at, task: taskId, decision: "state merged", why: "sample" });
const book = (label, name, display, tables, diagnostics = []) => ({ key: `${label}/${name}`, source: label, name, checkout: `/sample/${display}`, displayName: display, diagnostics, warnings: [], tables, observations: { version: 1, records: [] } });
const source = (label, projects, diagnostics = []) => ({ id: label, label, provider: null, config: {}, diagnostics, hooks: { present: false, slots: [], helpers: [], problem: null }, projects });
const table = (rows = {}) => ({ tasks: [], runs: [], findings: [], ledger: [], gates: [], decisions: [], milestones: [], ...rows });

const ALPHA = table({
  tasks: [task("T1", "merged", { pr: "11" }), task("T2", "merged", { pr: "12", round: "2" }), task("T3", "merged", { pr: "13", round: "1" }), task("T4", "framed"), task("T5", "building"), task("T6", "designing"), task("T7", "abandoned")],
  runs: [
    run("R1", "T1", "2026-11-10T08:00:00Z", "2026-11-10T10:00:00Z", "50000"),
    run("R2", "T1", "2026-11-10T10:00:00Z", "2026-11-10T10:30:00Z"),
    run("R3", "T2", "2026-10-01T00:00:00Z", "2026-10-01T01:00:00Z", "1000"),
    run("R4", "T3", "2026-08-01T00:00:00Z", "2026-08-01T05:00:00Z", "9000"),
    run("R5", "T5", "2026-11-13T11:00:00Z"),
    run("R6", "T7", "2026-09-20T20:00:00Z", "2026-09-20T23:59:59Z", "7000"),
  ],
  gates: [{ id: "G1", task: "T6", question: "Sample: design A or B?", options: "A|B", recommendation: "A", default: "A", answer: "", at: "2026-11-13T09:00:00Z" }],
  decisions: [merged("T1", "2026-11-10T11:00:00Z"), merged("T2", "2026-10-01T02:00:00Z"), merged("T3", "2026-08-01T06:00:00Z")],
});
const BETA = table({
  tasks: [task("T1", "merged", { pr: "4", round: "4" }), task("T2", "reviewing", { pr: "5" })],
  runs: [run("R1", "T1", "2026-11-12T00:00:00Z", "2026-11-12T03:00:00Z", "2000")],
  decisions: [merged("T1", "2026-11-12T04:00:00Z")],
});
const model = (...sources) => buildBoardModel(sources, { now: NOW });
const sample = () => model(source("claude", [book("claude", "alpha-aaaaaa", "alpha", ALPHA)]), source("codex", [book("codex", "beta-bbbbbb", "beta", BETA)]));
const spentIn = board => { const { weeks, spent } = boardOverview(board); return { weeks, spent: Object.fromEntries(spent.map(({ key, ...row }) => [key, row])) }; };
const wentIn = (tables, now = NOW) => boardOverview(buildBoardModel([source("claude", [book("claude", "alpha-aaaaaa", "alpha", table(tables))])], { now }));
const last = n => [0, 0, 0, 0, 0, 0, 0, n];

test("T1645: the stream gives each project's agent time and tokens in each of the last 8 weeks, by the end of each run", () => {
  const { weeks, spent } = spentIn(sample());
  assert.deepEqual(weeks.map(week => week.slice(0, 10)), WEEKS_MONDAY_21_SEP_TO_9_NOV);
  assert.deepEqual(spent, {
    "alpha-aaaaaa": { minutes: [0, 60, 0, 0, 0, 0, 0, 150], tokens: [0, 1000, 0, 0, 0, 0, 0, 50000], own: [], uncounted: last(1) },
    "beta-bbbbbb": { minutes: last(180), tokens: last(2000), own: [], uncounted: last(0) },
  }, "R4 is older than 8 weeks; R6 ended 1 s before the first week; R5 still runs; R2 has no token count");
});

test("T1645: a run that ends after the model's time does not count yet, and the board reads again at the start of the next week", () => {
  const ends = "2026-11-13T12:00:00.001Z", at = now => boardOverview(buildBoardModel([source("claude", [book("claude", "alpha-aaaaaa", "alpha", table({ tasks: [task("T1", "building")], runs: [run("R1", "T1", "2026-11-13T11:00:00Z", ends)] }))])], { now }));
  assert.deepEqual([at(NOW).spent.length, at(ends).spent[0].minutes.at(-1)], [0, 60]);
  assert.equal(at(NOW).next, Date.parse("2026-11-16T00:00:00.000Z"));
  assert.deepEqual(at("2026-11-16T00:00:00.000Z").spent[0].minutes, [0, 0, 0, 0, 0, 0, 60, 0]);
});

test("F-T1158-5: the runs of a task that moved to the shared logbook stay in its old logbook and count in agent time of the project", () => {
  const shared = { ...book("shared", "alpha-aaaaaa", "alpha", table({ tasks: [task("T5", "merged", { adoption: JSON.stringify({ version: 2, provider: "codex", task: "T1" }) })], decisions: [merged("T5", "2026-11-12T00:00:00Z")] })), shared: true, chiefs: [], notes: [] };
  const old = { ...book("shared", "alpha-aaaaaa", "alpha", table({ tasks: [task("T1", "reviewing")], runs: [run("R1", "T1", "2026-11-10T00:00:00Z", "2026-11-10T02:00:00Z", "1000")] })), key: "old-codex/alpha-aaaaaa", old: { provider: "codex", of: "shared/alpha-aaaaaa" } };
  assert.deepEqual(spentIn(model({ ...source("shared", [shared, old]), shared: true })).spent, { "alpha-aaaaaa": { minutes: last(120), tokens: last(1000), own: [], uncounted: last(0) } });
});

test("T1159 F-T1159-53: an open task that moved to the shared logbook counts once in the picker, not again for its old copy", () => {
  const shared = { ...book("shared", "alpha-aaaaaa", "alpha", table({ tasks: [task("T5", "building", { adoption: JSON.stringify({ version: 2, provider: "codex", task: "T1" }) })] })), shared: true, chiefs: [], notes: [] };
  const old = { ...book("shared", "alpha-aaaaaa", "alpha", table({ tasks: [task("T1", "building"), task("T2", "framed")] })), key: "old-codex/alpha-aaaaaa", old: { provider: "codex", of: "shared/alpha-aaaaaa" } };
  const board = model({ ...source("shared", [shared, old]), shared: true });
  assert.deepEqual(boardOverview(board).projects.map(project => project.open), [2], "T5, and the old T2 that did not move; the old T1 is T5");
});

test("T1193: the weeks count the weighted tokens of the transcripts, keep an old row's count as its peak context, and keep a provider's own count apart", () => {
  const at = "2026-11-12T10:00:00Z", done = "2026-11-12T11:00:00Z";
  const runs = [
    run("R1", "T1", at, done, "800000", { tokens: "190000" }),
    run("R2", "T1", at, done, "", { tokens: "310727" }),
    run("R3", "T1", at, done, "", { tokens: "52000", usage_provider: "codex" }),
    run("R4", "T1", at, done, "", { tokens: "", usage_provider: "codex" }),
  ];
  const built = model(source("claude", [book("claude", "gamma-cccccc", "gamma", table({ tasks: [task("T1", "building")], runs }))]));
  assert.deepEqual(spentIn(built).spent["gamma-cccccc"], { minutes: last(240), tokens: last(800000), own: [["codex", last(52000)]], uncounted: last(2) }, "a Codex count is not a weighted count, so the two stay apart; the peak context of an old row is no count");
  const panel = taskPanel(built, built.tasks[0].key);
  assert.deepEqual(panel.runs.map(r => [r.weighted, r.peak, r.provider, r.own]), [[800000, 190000, null, null], [null, 310727, null, null], [null, null, "codex", 52000], [null, null, "codex", null]]);
  assert.deepEqual([panel.cost.weighted, panel.cost.counted, panel.cost.peak, panel.cost.providers.codex.tokens], [800000, 1, 310727, 52000]);
});

test("T1376: logbookBytes counts every file of a logbook folder, with its kept briefs and reports", t => {
  const dir = tempDir("sage-disk-", t);
  assert.equal(logbookBytes(join(dir, "missing")), 0, "a folder that is not there takes no disk");
  writeFileSync(join(dir, "tasks.tsv"), "id\ttitle\n");
  const tables = logbookBytes(dir);
  mkdirSync(join(dir, "briefs")); mkdirSync(join(dir, "reports"));
  writeFileSync(join(dir, "briefs", "R1.md"), "b".repeat(100_000));
  writeFileSync(join(dir, "reports", "R1.md"), "r".repeat(50_000));
  const grown = logbookBytes(dir) - tables;
  assert.ok(grown >= 150_000 && grown < 150_000 + 64 * 1024, `the kept brief and report add their 150 kB, and only the disk blocks round it up: ${grown}`);
});

test("F-T1646-1: a provider with the name of an object's own property has its own count", () => {
  const { providers } = measureTotals([{ usage_provider: "constructor", tokens: "5" }, { usage_provider: "constructor" }]);
  assert.deepEqual(Object.entries(providers), [["constructor", { tokens: 5, counted: 1, uncounted: 1 }]]);
});

test("T1640: how the work went counts the tasks that ended in 30 days, the leads of each, the tokens of each provider apart, and the lead time with no helper", () => {
  const at = (day, hour) => new Date(Date.UTC(2026, 10, day, hour)).toISOString(), codex = tokens => ({ usage_provider: "codex", tokens });
  const tables = {
    tasks: [task("T1", "merged", { pr: "1" }), task("T2", "concluded"), task("T3", "abandoned"), task("T4", "building"), task("T5", "merged", { pr: "5" })],
    runs: [
      run("R1", "T1", at(10, 1), at(10, 5), "100", { role: "lead" }), run("R2", "T1", at(10, 2), at(10, 3), "600"), run("R3", "T1", at(10, 2), at(10, 4), "300", { role: "code-reviewer" }), run("R4", "T1", at(10, 6), at(10, 7), "", { role: "lead" }),
      run("R5", "T2", at(11, 1), at(11, 2), "", { role: "qa", ...codex("50") }), run("R6", "T2", at(11, 2), at(11, 3), "", codex("150")), run("R7", "T2", at(11, 3), "", "", { role: "qa", status: "queued" }),
      run("R8", "T3", at(11, 5), at(11, 4), "", { role: "lead" }),
      run("R9", "T4", at(12, 1), at(12, 2), "9999", { role: "qa" }), run("R10", "T5", at(1, 1), at(1, 2), "9999", { role: "qa" }),
    ],
    decisions: [merged("T1", at(10, 8)), { at: at(11, 4), task: "T2", decision: "state concluded", why: "sample" }, { at: at(11, 6), task: "T3", decision: "state abandoned", why: "sample" }, merged("T5", new Date(Date.parse(NOW) - 30 * 86_400_000).toISOString())],
  };
  const { went, next } = wentIn(tables);
  assert.deepEqual(went, [{ key: "alpha-aaaaaa", tasks: 3, led: 2, again: 1, newest: ["claude/alpha-aaaaaa/T1"], agents: 7, timed: 6, helped: 1, ms: 4 * 3_600_000, alone: 2 * 3_600_000,
    tokens: [["claude", { agents: 5, counted: 3, all: 1000, checks: 300, builds: 600 }], ["codex", { agents: 2, counted: 2, all: 200, checks: 50, builds: 150 }]] }], "T4 still runs, T5 ended 30 days ago, R7 did not start, R8 has a broken time");
  assert.equal(next, Date.parse("2026-11-16T00:00:00.000Z"));
  const edge = new Date(Date.parse(at(10, 8)) + 30 * 86_400_000), before = new Date(edge.getTime() - 1).toISOString();
  assert.deepEqual([wentIn(tables, before).next, wentIn(tables, before).went[0].tasks, wentIn(tables, edge.toISOString()).went[0].tasks], [edge.getTime(), 3, 2], "the board reads again when the oldest task leaves the 30 days");
});
