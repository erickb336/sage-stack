import "./test-env.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildBoardModel } from "../packages/sage-core/board-model.mjs";
import { boardOverview } from "../packages/sage-core/board-overview.mjs";
import { HEADLINE_RULES, headlineOf, pageLists, projectRows } from "../packages/sage-core/board-page.mjs";
import { PHRASES } from "../packages/sage-core/mode-policy.mjs";
import { COLUMN_WORDS, NEEDS } from "../packages/sage-core/state-words.mjs";
import { appTables } from "./fixtures/board-app.mjs";

const NOW = "2026-11-13T12:00:00.000Z", LOGBOOK = "claude/sample-app-abc123";
const at = hours => new Date(Date.parse(NOW) - hours * 3_600_000).toISOString();
const book = (tables, name = "sample-app-abc123", diagnostics = []) => ({ key: `claude/${name}`, source: "claude", name, checkout: `/sample/${name}`, displayName: name.replace(/-[0-9a-f]{6}$/, "").replace(/-/g, " "), diagnostics, warnings: [], tables, observations: { version: 1, records: [] } });
const source = projects => ({ id: "claude", label: "claude", provider: null, config: {}, diagnostics: [], hooks: { present: false, slots: [], helpers: [], problem: null }, projects });
function shown(projects, { chiefs = [], extra = {} } = {}) {
  const raw = buildBoardModel([source(projects)], { now: NOW });
  if (chiefs.length) raw.projects[0].chiefs = chiefs;
  const overview = { ...boardOverview(raw), ...extra };
  return { ...overview, ...pageLists(overview) };
}
function calm(edit = () => {}) {
  const tables = appTables(NOW);
  tables.gates = tables.gates.filter(gate => !["G4", "G5"].includes(gate.id));
  tables.tasks = tables.tasks.map(task => ["T10", "T30"].includes(task.id) ? { ...task, state: "building" } : task);
  tables.runs = tables.runs.map(run => run.id === "R1" ? { ...run, status: "done" } : run);
  edit(tables);
  return tables;
}
const quiet = () => calm(tables => { tables.runs = tables.runs.map(run => ({ ...run, status: "done", ended: at(0.2) })); });
const chief = session => ({ key: `${LOGBOOK}/C1`, id: "C1", provider: "claude", session, reason: session === "stopped" ? "ended" : null, tasks: 1, heartbeat: at(1), endedAt: session === "stopped" ? at(0.5) : null });
const stoppedRun = () => calm(tables => { tables.runs = tables.runs.map(run => run.id === "R1" ? { ...run, status: "failed", chief: "C1" } : run); });
const ALL_IS_WELL = ["moving", "quiet"];

test("T1374: the rules run in one fixed order: behind, reading, start, question, problem, moving, quiet", () => {
  assert.deepEqual(HEADLINE_RULES.map(rule => rule.rung), ["behind", "reading", "start", "question", "problem", "moving", "quiet"]);
});

test("T1374 reading: before the first read the board names nothing and counts nothing", () => {
  const headline = headlineOf(null, { link: "connecting" });
  assert.deepEqual([headline.rung, headline.label, headline.say, headline.action, headline.then], ["reading", "Reading", "The board reads your projects.", null, null]);
});

test("T1374 start: with no project the board says how to start, and its one action starts a chief", () => {
  const headline = headlineOf(shown([]));
  assert.equal(headline.rung, "start");
  assert.equal(headline.say, "No project yet. Start a chief in a project, and its work shows here.");
  assert.equal(headline.action.kind, "start");
  assert.equal(headline.then, null);
});

test("T1374 question: the oldest question takes the big sentence, its one action is the recommended choice, and the Then line counts the rest and the problems (Q2)", () => {
  const headline = headlineOf(shown([book(appTables(NOW))]));
  assert.equal(headline.rung, "question");
  assert.equal(headline.label, "Needs you · 1 of 2");
  assert.equal(headline.say, "sample app asks: Can a viewer copy a shared list into their own lists?");
  assert.deepEqual(headline.action, { kind: "answer", label: "A: yes, as a new private list", key: `${LOGBOOK}/G4` });
  assert.equal(headline.at, at(3), "the page writes 'asked 3 h ago' from this time");
  assert.equal(headline.then, "Then: 1 more · sample app: Crash reports: send them on their own, or ask each time? · 1 problem",
    "R1 failed with no chief on record: a problem, but the question keeps the big sentence");
});

test("T1374 question: a design approval opens the design, and a merge asks to merge the task by name", () => {
  const design = headlineOf(shown([book(calm(tables => { tables.tasks = tables.tasks.map(task => task.id === "T30" ? { ...task, state: "awaiting-you" } : task); }))]));
  assert.equal(design.say, "sample app asks: approve the design of Sample crash reports?");
  assert.deepEqual(design.action, { kind: "open-design", label: "Open the design", key: `${LOGBOOK}/T30/design/0` });
  const model = shown([book(calm())]);
  const merge = { key: `${LOGBOOK}/T3/merge/0`, kind: "merge", question: "Autopilot is off, so it waits for your merge.", more: [], recommendation: null, gate: null, project: "sample-app-abc123", task: { key: `${LOGBOOK}/T3`, name: "Sample shared limits" }, askedAt: null };
  const headline = headlineOf({ ...model, needs: [merge] });
  assert.equal(headline.say, "sample app asks: merge Sample shared limits into main?");
  assert.equal(headline.more, "Autopilot is off, so it waits for your merge.");
  assert.deepEqual(headline.action, { kind: "open", label: "Open the question", key: merge.key }, "a need with no choices opens its question");
});

test("T1374 problem: an unread logbook takes the big sentence, says that the board cannot tell, and its action copies a repair request", () => {
  const headline = headlineOf(shown([book(calm(), "sample-app-abc123", ["gates: line 3 has 2 cells, not 9"])]));
  assert.equal(headline.rung, "problem");
  assert.equal(headline.say, "The board cannot read sample app, so it cannot say if sample app needs you.");
  assert.equal(headline.action.label, "Copy the repair request");
  assert.match(headline.action.text, /The board cannot read the logbook of sample app\. Repair the logbook/);
  assert.equal(headline.then, "Then: nothing else needs you · 1 agent works in 1 project");
});

test("T1374 all is well, one project: the big sentence names the project, its agents and the task that moves; the one action opens the project", () => {
  const headline = headlineOf(shown([book(calm())]));
  assert.equal(headline.rung, "moving");
  assert.equal(headline.label, "All is well");
  assert.equal(headline.say, "sample app: 1 agent works on Sample shared limits. Nothing needs you.");
  assert.deepEqual(headline.action, { kind: "open-project", label: "Open sample app", key: "sample-app-abc123" });
  assert.equal(headline.then, null);
});

test("T1374 all is well, several projects: the big sentence counts the agents, tasks and projects; the one action shows what is done", () => {
  const headline = headlineOf(shown([book(calm()), book(calm(), "sample-shop-def456")]));
  assert.equal(headline.say, "Nothing needs you. 2 agents work on 2 tasks in 2 projects.");
  assert.deepEqual(headline.action, { kind: "done", label: "See the 6 done tasks" });
});

test("T1374 all is quiet: nothing moves; the context counts the merged and concluded tasks of 7 days and names the newest, never an abandoned one (C7)", () => {
  const headline = headlineOf(shown([book(quiet(), "sample-app-abc123")]));
  assert.equal(headline.rung, "quiet");
  assert.equal(headline.say, "Nothing moves and nothing needs you.");
  assert.equal(headline.more, "3 tasks done in the last 7 days. The last one is Sample pinned bundle.");
  assert.deepEqual(headline.action, { kind: "done", label: "See the 3 done tasks" });
  const tables = quiet();
  tables.tasks.push({ ...tables.tasks[0], id: "T60", title: "Sample dropped idea", state: "abandoned", milestone: "" });
  tables.decisions.push({ at: at(0.1), task: "T60", decision: "state abandoned", why: "sample" });
  const abandoned = headlineOf(shown([book(tables)]));
  assert.equal(abandoned.more, "3 tasks done in the last 7 days. The last one is Sample pinned bundle.", "an abandoned task is not done work");
});

test("T1374 Q6: an agent that stops while its chief is live never takes the big sentence; it shows in the Then line and in its project row", () => {
  const model = shown([book(stoppedRun())], { chiefs: [chief("live")] }), headline = headlineOf(model);
  assert.equal(headline.rung, "moving");
  assert.equal(headline.then, "Then: 1 agent stopped; its chief starts it again");
  const [row] = projectRows(model);
  assert.deepEqual([row.stopped, row.problem], [1, false]);
});

test("T1374 C6: an agent that stops while its chief is quiet, stopped or unknown is a problem; its action copies a restart request with no mode or autopilot phrase", () => {
  for (const [session, line] of [["quiet", "Its chief is quiet."], ["stopped", "Its chief ended."], [null, "The board has no record of its chief."]]) {
    const model = shown([book(stoppedRun())], { chiefs: [chief(session)] }), headline = headlineOf(model);
    assert.equal(headline.rung, "problem", String(session));
    assert.equal(headline.say, "sample app: Sample chief records stopped, and no chief is live to start it again.");
    assert.ok(headline.more.endsWith(line), headline.more);
    assert.equal(headline.action.label, "Copy a restart request for the chief");
    assert.match(headline.action.text, /^In sample app, the agent run R1 \(designer\) of task T2, Sample chief records, stopped\./);
    for (const phrase of [...Object.keys(PHRASES), "sage mode", "autopilot"]) assert.ok(!headline.action.text.toLowerCase().includes(phrase), `the request names no phrase: ${phrase}`);
    assert.equal(projectRows(model)[0].problem, true);
  }
});

test("T1374 C2: no current read is never all is well: a lost link, a saved read, a stale read and an unread logbook each say what the board does not know", () => {
  const model = shown([book(calm())]);
  assert.ok(ALL_IS_WELL.includes(headlineOf(model).rung), "the same model, live and read, is all is well");
  const lost = headlineOf(model, { link: "lost", lostAt: at(0.5) });
  assert.deepEqual([lost.rung, lost.say], ["behind", "Not updated since 11:30 UTC."]);
  const saved = headlineOf({ ...model, saved: true }, { link: "live", clock: when => `clock ${when}` });
  assert.deepEqual([saved.rung, saved.say], ["behind", `Not updated since clock ${model.at}.`]);
  assert.equal(headlineOf(null, { link: "lost" }).say, "The board cannot reach its server.");
  const stale = headlineOf({ ...model, stale: true, problems: ["File watching is unavailable."] });
  assert.deepEqual([stale.rung, stale.say, stale.more], ["problem", "The board cannot read the logbooks, so it cannot say what needs you.", "File watching is unavailable."]);
  const unread = headlineOf({ ...model, projects: model.projects.map(project => ({ ...project, unread: [{ logbook: "Claude", tables: ["runs"] }] })) });
  assert.deepEqual([unread.rung, unread.say], ["problem", "The board cannot read sample app, so it cannot say if sample app needs you."]);
  for (const headline of [lost, saved, stale, unread]) assert.ok(!ALL_IS_WELL.includes(headline.rung) && !/Nothing needs you/.test(headline.say), headline.say);
});

test("T1374 C4, C5: a project row names the first task that moves with its column word and the count of the rest, and shows its live, quiet and holding chiefs", () => {
  const tables = calm(tables => { tables.runs.push({ id: "R50", task: "T2", role: "implementer", round: "0", candidate: "", branch: "", status: "running", tokens: "", report: "", started: at(0.1), ended: "" }); });
  const ended = { ...chief("stopped"), key: `${LOGBOOK}/C2`, id: "C2", tasks: 0 };
  const [row] = projectRows(shown([book(tables)], { chiefs: [chief("live"), ended] }));
  assert.deepEqual(row.moves, { key: `${LOGBOOK}/T2`, name: "Sample chief records", column: "Build", agents: 1 }, "T2 is P1, so it comes before T3");
  assert.equal(row.more, 1);
  assert.deepEqual(row.chiefs.map(item => [item.id, item.mark]), [["C1", "live"]]);
  assert.equal(row.folded, 1, "an ended chief that holds no task folds");
  assert.deepEqual(row.done, { count: 3, last: { key: `${LOGBOOK}/T1`, name: "Sample pinned bundle", at: at(2) } });
  assert.deepEqual(projectRows(shown([book(appTables(NOW))]))[0].needs, [{ word: "question", count: 2 }]);
});

test("T1374 C1: each task row of the overview carries its board column, and each column of the model has a word", () => {
  const raw = buildBoardModel([source([book(appTables(NOW))])], { now: NOW }), rows = boardOverview(raw).tasks;
  assert.deepEqual(Object.fromEntries(rows.map(row => [row.id, row.column])), { T1: "done", T2: "building", T3: "review", T4: "backlog", T10: "design", T11: "backlog", T20: "done", T21: "done", T30: "design" });
  for (const { key } of raw.columns) assert.ok(Object.hasOwn(COLUMN_WORDS, key), `the column ${key} has a word`);
  assert.deepEqual(Object.keys(COLUMN_WORDS), raw.columns.map(column => column.key), "one word for each column, and no other");
});

test("T1374 C3: each kind of need that the board model makes has one row, with its rung and its word", () => {
  const code = readFileSync(new URL("../packages/sage-core/board-model.mjs", import.meta.url), "utf8");
  const made = new Set([...code.matchAll(/\bkind: "([a-z-]+)"/g), ...code.matchAll(/\bitem\("([a-z-]+)"/g)].map(match => match[1]).filter(Boolean));
  for (const kind of ["merge-refused", "merge-check", "checks-fail", "qa-fail"]) made.add(kind);
  assert.ok(made.size >= 19, `the scan finds the model's kinds: ${[...made]}`);
  for (const kind of made) {
    assert.ok(NEEDS[kind], `the need kind ${kind} has a row`);
    assert.ok(["question", "problem", "chief"].includes(NEEDS[kind].rung) && NEEDS[kind].word, kind);
  }
  assert.deepEqual(["chief-unknown", "lost", "stuck"].map(kind => NEEDS[kind].rung), ["problem", "problem", "problem"]);
  assert.deepEqual(["gate", "design", "merge", "merge-check", "review-wait"].map(kind => NEEDS[kind].rung), ["question", "question", "question", "question", "question"]);
});
