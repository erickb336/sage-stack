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
  assert.deepEqual(headline.action, { kind: "answer", label: "A: yes, as a new private list", option: 0, key: `${LOGBOOK}/G4` });
  assert.equal(headline.at, at(3), "the page writes 'asked 3 h ago' from this time");
  assert.equal(headline.then, "Then: 1 more · 1 problem", "R1 failed with no chief on record: a problem, but the question keeps the big sentence");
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
  assert.deepEqual(headline.action, { kind: "open", label: "Open", key: merge.key }, "F-T1374-8: a merge is not a question, so its action is Open");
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
    assert.equal(headline.say, "sample app: the designer agent of Sample chief records failed, and no live chief starts it again.", "F-T1374-9: the agent stopped, not the task");
    assert.ok(headline.more.endsWith(line), headline.more);
    assert.equal(headline.action.label, "Copy a restart request for the chief");
    assert.match(headline.action.text, /^In sample app, the agent run R1 \(designer\) of task T2 "Sample chief records" stopped\./);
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
  const stale = headlineOf({ ...model, stale: true, problems: ["File watching is unavailable."], boardProblems: ["File watching is unavailable."] });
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

const later = (edit = () => {}) => {
  const tables = appTables(NOW);
  tables.gates = tables.gates.filter(gate => !["G4", "G5"].includes(gate.id));
  tables.tasks = tables.tasks.map(task => ["T10", "T30"].includes(task.id) ? { ...task, state: "building" } : task);
  tables.runs = tables.runs.map(run => ({ ...run, chief: "C1" }));
  edit(tables);
  return tables;
};
const readAt = (tables, now) => buildBoardModel([source([book(tables)])], { now });
function seen(raw, chiefs = []) {
  if (chiefs.length) raw.projects[0].chiefs = chiefs;
  const overview = boardOverview(raw);
  return { ...overview, ...pageLists(overview) };
}

test("F-T1374-1: a running agent with an amber 'Look at it' flag is not a stopped agent; a red 'Stopped without a report' one is", () => {
  for (const session of [null, "live"]) {
    const model = seen(readAt(later(), "2026-11-14T13:00:00.000Z"), [chief(session)]);
    const flagged = model.agents.flatMap(item => item.runs).filter(run => run.look);
    assert.deepEqual(flagged.map(run => [run.status, run.flag.level]), [["running", "amber"]], "the fixture has one running run with an amber flag");
    const headline = headlineOf(model);
    assert.equal(headline.rung, "moving", String(session));
    assert.ok(!/stopped/.test(`${headline.say} ${headline.then}`), `${headline.say} ${headline.then}`);
    assert.deepEqual([projectRows(model)[0].stopped, projectRows(model)[0].problem], [0, false]);
  }
  const model = seen(readAt(later(), "2026-11-14T13:00:00.000Z"), [chief(null)]);
  model.agents = model.agents.map(item => ({ ...item, runs: item.runs.map(run => run.look ? { ...run, flag: { level: "red", text: "Stopped without a report" } } : run) }));
  const lost = headlineOf(model);
  assert.equal(lost.rung, "problem");
  assert.equal(lost.say, "sample app: the code reviewer agent of Sample shared limits stopped without a report, and no live chief starts it again.");
});

const SHARED = "shared/sample-app-abc123";
function handoff(owner, sessions) {
  const tables = calm(edit => { edit.tasks = edit.tasks.map(task => task.id === "T2" ? { ...task, chief: owner } : task); edit.runs = edit.runs.map(run => run.id === "R1" ? { ...run, status: "failed", chief: "C1" } : run); });
  const project = { ...book(tables), key: SHARED, source: "shared", shared: true, chiefs: [{ id: "C1", provider: "claude" }, { id: "C2", provider: "codex" }] };
  const raw = buildBoardModel([{ ...source([project]), id: "shared", label: "shared", shared: true }], { now: NOW });
  return seen(raw, sessions.map(([id, session]) => ({ key: `${SHARED}/${id}`, id, provider: "claude", session, reason: session === "stopped" ? "ended" : null, tasks: 1, heartbeat: at(1), endedAt: at(0.5) })));
}

test("F-T1374-13: after a handoff, the chief that holds the task now decides if a live chief starts a stopped agent again", () => {
  const taken = handoff("C2", [["C1", "stopped"], ["C2", "live"]]), headline = headlineOf(taken);
  assert.equal(taken.tasks.find(task => task.id === "T2").chief.id, "C2", "C2 holds T2; the failed run R1 is C1's");
  assert.equal(headline.rung, "moving");
  assert.equal(headline.then, "Then: 1 agent stopped; its chief starts it again");
  const gone = headlineOf(handoff("C2", [["C1", "live"], ["C2", "stopped"]]));
  assert.equal(gone.rung, "problem", "C1 is live, but C2 holds the task and C2 stopped");
  assert.match(gone.more, /Its chief ended\.$/);
  const free = headlineOf(handoff("", [["C1", "stopped"], ["C2", "live"]]));
  assert.equal(free.rung, "moving", "a task that no chief holds goes on with any live chief of its logbook");
});

test("F-T1374-12: a diagnostic of an archived project never makes a problem; the board's own read problem still does", () => {
  const old = { ...book(calm(), "sample-old-aaa111", ["gates: line 3 has 2 cells, not 9"]), archived: true };
  const model = shown([book(calm()), old]);
  assert.deepEqual(model.projects.map(project => [project.name, project.archived]), [["sample app", false], ["sample old", true]]);
  assert.equal(model.problems.length, 1, "the model keeps the archived project's diagnostic for its own page");
  const headline = headlineOf(model);
  assert.equal(headline.rung, "moving", headline.say);
  const board = headlineOf({ ...model, boardProblems: ["File watching is unavailable; the displayed board may be stale."] });
  assert.deepEqual([board.rung, board.say], ["problem", "The board cannot read the logbooks, so it cannot say what needs you."]);
  const live = headlineOf(shown([book(calm()), book(calm(), "sample-old-aaa111", ["gates: line 3 has 2 cells, not 9"])]));
  assert.equal(live.say, "The board cannot read sample old, so it cannot say if sample old needs you.", "a live project's unread logbook names the project");
});

test("F-T1374-5, F-T1374-14: a diagnostic that leaves the logbook readable (artifact, observations, checkout) does not make the project unread", () => {
  for (const message of ["artifact A1: artifact digest does not match", "observations: EACCES", "checkout: EACCES"]) {
    const model = shown([book(calm(), "sample-app-abc123", [message])]);
    assert.equal(model.projects[0].problem !== null, true, "the project keeps its diagnostic");
    const headline = headlineOf(model);
    assert.equal(headline.rung, "moving", `${message}: ${headline.say}`);
    assert.equal(projectRows(model)[0].problem, false, message);
  }
});

test("F-T1374-15: an unreadable config file alone is not an unread logbook", () => {
  const raw = buildBoardModel([{ ...source([book(calm())]), diagnostics: ["config: EACCES"] }], { now: NOW }), overview = boardOverview(raw), model = { ...overview, ...pageLists(overview) };
  assert.deepEqual(model.problems, ["its config file has no read permission"]);
  const headline = headlineOf(model);
  assert.ok(!/cannot read/.test(headline.say), headline.say);
  assert.equal(headline.rung, "moving");
});

test("T1374 start (found in round 1): a board with no project because its read failed says that it cannot read, never how to start", () => {
  const headline = headlineOf({ ...shown([]), stale: true, problems: ["The board snapshot is unavailable."], boardProblems: ["The board snapshot is unavailable."] });
  assert.deepEqual([headline.rung, headline.say], ["problem", "The board cannot read the logbooks, so it cannot say what needs you."]);
});

const gateNeed = (options, recommendation) => ({ key: `${LOGBOOK}/G9`, kind: "gate", question: "Which color?", more: [], options, recommendation, gate: "G9", project: "sample-app-abc123", task: { key: `${LOGBOOK}/T2`, name: "Sample chief records" }, askedAt: null });

test("F-T1374-7: a question with choices but no recommendation opens the question; it never answers the first choice", () => {
  for (const recommendation of [null, ""]) {
    const headline = headlineOf({ ...shown([book(calm())]), needs: [gateNeed(["A: red", "B: blue"], recommendation)] });
    assert.deepEqual(headline.action, { kind: "open", label: "Open the question", key: `${LOGBOOK}/G9` }, String(recommendation));
  }
});

test("F-T1374-3: the one-click answer is the option that equals the recommendation, with its index; a recommendation that is no option opens the question", () => {
  const model = shown([book(calm())]);
  const takeover = headlineOf({ ...model, needs: [gateNeed(["Hand it to C2", "Keep it"], "Hand it to C2, because C1 stopped")] });
  assert.deepEqual(takeover.action, { kind: "open", label: "Open the question", key: `${LOGBOOK}/G9` }, "the takeover gate's recommendation is an option and its reason");
  assert.deepEqual(headlineOf({ ...model, needs: [gateNeed(["A: red", "B: blue"], "B: blue")] }).action, { kind: "answer", label: "B: blue", option: 1, key: `${LOGBOOK}/G9` });
});

test("F-T1374-10: the Then line of a question counts the other questions and names none of them", () => {
  const tables = appTables(NOW);
  tables.gates.push({ ...tables.gates.find(gate => gate.id === "G4"), id: "G9", question: "A third question?", at: at(1) });
  const headline = headlineOf(shown([book(tables)]));
  assert.equal(headline.label, "Needs you · 1 of 3");
  assert.equal(headline.then, "Then: 2 more · 1 problem");
});

test("F-T1374-16: a model with no needs and no levels gives a headline and project rows", () => {
  const { needs, levels, chiefs, agents, ...rest } = shown([book(calm())]);
  assert.equal(headlineOf(rest).rung, "moving");
  assert.equal(projectRows(rest).length, 1);
});

test("F-T1374-18: a question with no text gives a fixed sentence that names the project", () => {
  for (const question of ["", undefined]) {
    const need = { key: "sample/x", kind: "gate", question, more: [], project: "sample-app-abc123", task: null };
    assert.equal(headlineOf({ ...shown([book(calm())]), needs: [need] }).say, "sample app has a question for you.", String(question));
  }
});
