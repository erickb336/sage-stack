import "./test-env.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { WATCH_ERROR, loadBoardApp } from "../packages/sage-board/server.mjs";
import { buildBoardModel } from "../packages/sage-core/board-model.mjs";
import { readBoardSources } from "../packages/sage-core/board-reader.mjs";
import { liveRecord } from "../packages/sage-core/chief-live.mjs";
import { boardOverview, taskPanel } from "../packages/sage-core/board-overview.mjs";
import { HEADLINE_RULES, applyDelta, headlineOf, modelDelta, modelParts, pageLists, projectRows } from "../packages/sage-core/board-page.mjs";
import { renderBoardText } from "../packages/sage-core/board-render.mjs";
import { textProblems } from "../packages/sage-core/message-checks.mjs";
import { localTime } from "../packages/sage-core/move-text.mjs";
import { TABLES } from "../packages/sage-core/logbook-fields.mjs";
import { PHRASES } from "../packages/sage-core/mode-policy.mjs";
import { NEXT } from "../packages/sage-core/routes.mjs";
import { COLUMN_WORDS, NEEDS, needRow, taskWord } from "../packages/sage-core/state-words.mjs";
import { appTables } from "./fixtures/board-app.mjs";
import { boardCommandPort } from "./fixtures/board-port.mjs";
import { pageStream } from "./fixtures/board-stream.mjs";
import { controlledWatches, quietBoard } from "./fixtures/quiet-board.mjs";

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

test("T1374 start, F-T1374-27: with no project the board says how to start: its one action copies the phrase that turns sage mode on, and three steps follow", () => {
  const headline = headlineOf(shown([]));
  assert.equal(headline.rung, "start");
  assert.equal(headline.say, "No project yet. Start a chief in a project, and its work shows here.");
  assert.equal(headline.action.kind, "copy");
  assert.equal(PHRASES[headline.action.text]?.sage, true, "the copied text is the core phrase that turns sage mode on, so the two cannot drift apart");
  assert.deepEqual(headline.steps.map(step => step.title), ["Type it as the whole message", "Ask for a change in your words", "Come back here"]);
  assert.ok(headline.steps.every(step => step.text.length > 0));
  assert.equal(headline.then, null);
});

test("T1374 question: the oldest question takes the big sentence, its one action is the recommended choice, and the Then line counts the rest, names the next and counts the problems (Q2)", () => {
  const headline = headlineOf(shown([book(appTables(NOW))]));
  assert.equal(headline.rung, "question");
  assert.equal(headline.label, "Needs you · 1 of 2");
  assert.equal(headline.say, "sample app asks: Can a viewer copy a shared list into their own lists?");
  assert.deepEqual(headline.action, { kind: "answer", label: "A: yes, as a new private list", option: 1, key: `${LOGBOOK}/G4` }, "F-T1374-21: option counts from 1, as POST /api answer does");
  assert.equal(headline.at, at(3), "the page writes 'asked 3 h ago' from this time");
  assert.equal(headline.then, "Then: 1 more · sample app asks: Crash reports: send them on their own, or ask each time? · 1 problem", "R1 failed with no chief on record: a problem, but the question keeps the big sentence");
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
  assert.equal(headline.then, "Then: 1 agent works in 1 project", "F-T1374-46: the board cannot see this project, so it never says that nothing else needs you");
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
  assert.equal(headline.then, "Then: 1 agent stopped, and its chief starts it again");
  const [row] = projectRows(model);
  assert.deepEqual([row.stopped, row.problem], [1, false]);
});

test("T1374 C6, F-T1374-19: an agent that stops while its chief is quiet, stopped or unknown is a problem; its action copies a restart request with no mode or autopilot phrase", () => {
  const none = "no live chief starts it again", unknown = "the board cannot tell if a chief starts it again";
  for (const [session, line, who] of [["quiet", "Its chief is quiet.", none], ["stopped", "Its chief ended.", none], [null, "The board has no record of its chief.", unknown]]) {
    const model = shown([book(stoppedRun())], { chiefs: [chief(session)] }), headline = headlineOf(model);
    assert.equal(headline.rung, "problem", String(session));
    assert.equal(headline.say, `sample app: the designer agent of Sample chief records failed, and ${who}.`, "F-T1374-9: the agent stopped, not the task");
    assert.ok(headline.more.endsWith(line), headline.more);
    assert.equal(headline.action.label, "Copy a restart request for the chief");
    assert.match(headline.action.text, /^In sample app, the agent run R1 \(designer\) of task T2 "Sample chief records" stopped\./);
    for (const phrase of [...Object.keys(PHRASES), "sage mode", "autopilot"]) assert.ok(!headline.action.text.toLowerCase().includes(phrase), `the request names no phrase: ${phrase}`);
    assert.equal(projectRows(model)[0].problem, true);
  }
});

test("F-T1374-62: a repair whose chief is not live is a problem with the restart action, like a stopped agent; a repair whose chief is live stays the chief's", () => {
  const repairIn = (session, holder = "C1") => {
    const model = shown([book(quiet())], { chiefs: [chief(session)] }), task = model.tasks.find(item => item.id === "T3");
    const held = { ...task, chief: holder && { id: holder, provider: "Claude", stopped: session === "stopped", waits: false }, repairs: [{ kind: "qa-fail", text: "QA failed." }] };
    const repaired = { ...model, tasks: model.tasks.map(item => item === task ? held : item) };
    return { headline: headlineOf(repaired), row: projectRows(repaired)[0] };
  };
  for (const kept of [repairIn("live"), repairIn("live", null)]) assert.deepEqual([kept.headline.rung, kept.headline.then, kept.row.problem], ["quiet", "Then: 1 task in repair by its chief", false]);
  assert.deepEqual([repairIn("stopped", null).headline.rung, repairIn("stopped", null).headline.then], ["problem", "Then: nothing else needs you"], "with no holder, the chiefs of its logbook decide, as for a stopped agent");
  const none = "no live chief repairs it", unknown = "the board cannot tell if a chief repairs it";
  for (const [session, line, who] of [["stopped", "Its chief ended.", none], ["quiet", "Its chief is quiet.", none], [null, "The board has no record of its chief.", unknown]]) {
    const { headline, row } = repairIn(session);
    assert.equal(headline.rung, "problem", `a repair with a ${session} chief, never all is quiet`);
    assert.equal(headline.say, `sample app: Sample shared limits waits for a repair, and ${who}.`);
    assert.equal(headline.more, `QA failed. ${line}`);
    assert.equal(headline.action.label, "Copy a restart request for the chief");
    assert.equal(headline.action.text, `In sample app, task T3 "Sample shared limits" waits for a repair, and ${session === null ? "the board cannot tell if its chief is live" : "its chief is not live"}. Look at the task, then repair it, or tell me why it cannot go on.`, "F-T1395-5: the request claims no more than the board knows");
    for (const phrase of [...Object.keys(PHRASES), "sage mode", "autopilot"]) assert.ok(!headline.action.text.toLowerCase().includes(phrase), `the request names no phrase: ${phrase}`);
    assert.equal(headline.then, "Then: nothing else needs you", "never the line that its chief repairs it");
    assert.equal(row.problem, true, "the project row shows the same problem");
  }
});

const REPAIRS = {
  "qa-fail": { state: "reviewing", ledger: ["checks-pass", "qa-fail"], text: "QA failed on the recorded PR head; the chief repairs it." },
  "checks-fail": { state: "reviewing", ledger: ["checks-fail"], text: "Checks failed on the recorded PR head; the chief repairs it." },
  "merge-refused": { state: "verified", ledger: ["checks-pass", "review-clean", "qa-pass"], text: "The merge check refuses 7777777. T1 refused.", landing: () => ({ ok: false, reason: "T1 refused." }) },
};
function repairBoard(kind, session, shared = true, { gates = [], ...task } = {}) {
  const { state, ledger, landing } = REPAIRS[kind], head = "7".repeat(40), key = shared ? "shared/sample-app-abc123" : LOGBOOK;
  const tables = { ...Object.fromEntries(Object.keys(TABLES).map(name => [name, []])),
    tasks: [{ id: "T1", title: "Sample repair", size: "small", risk: "", route: "build,code-review,qa", state, branch: "", pr: "30", round: "0", keys: "", chief: "C1", ...task }],
    runs: [{ id: "R1", task: "T1", role: "qa", round: "0", status: "done", started: at(2), ended: at(1.5), chief: "C1" }],
    ledger: ledger.map(verdict => ({ task: "T1", pr: "30", sha: head, kind: verdict, cycle: "1", run: verdict === "qa-fail" ? "R1" : "", at: at(1) })), gates };
  const records = [{ id: "O1", task: "T1", kind: "pr", source: "sample recorder", basis: "observed", observedAt: NOW, recordedAt: NOW, data: { number: 30, head, state: "open" } }];
  const project = { ...book(tables), observations: { version: 1, records }, ...shared && { key, source: "shared", shared: true, chiefs: [{ id: "C1", provider: "claude" }] } };
  const raw = buildBoardModel([{ ...source([project]), ...shared && { id: "shared", label: "shared", shared: true } }], { now: NOW, landing });
  raw.projects[0].chiefs = [{ ...chief(session), key: `${key}/C1` }];
  const overview = boardOverview(raw), model = { ...overview, ...pageLists(overview) };
  return { problems: raw.tasks[0].problems.map(problem => problem.kind), headline: headlineOf(model), row: projectRows(model)[0] };
}

test("F-T1374-76, F-T1374-77: a real ledger row of each repair kind, read by the board model, is a problem with the restart action when its chief ended, and the chief's repair when its chief is live", () => {
  for (const [kind, { text }] of Object.entries(REPAIRS)) {
    const ended = repairBoard(kind, "stopped");
    assert.ok(ended.problems.includes(kind), `the board model keeps ${kind} as the chief's problem: ${ended.problems}`);
    assert.deepEqual([ended.headline.rung, ended.headline.say, ended.headline.action?.label, ended.headline.then, ended.row.problem],
      ["problem", "sample app: Sample repair waits for a repair, and no live chief repairs it.", "Copy a restart request for the chief", "Then: nothing else needs you", true], kind);
    assert.ok(ended.headline.more.startsWith(text) && ended.headline.more.endsWith("Its chief ended."), ended.headline.more);
    const loose = repairBoard(kind, "stopped", false);
    assert.deepEqual([loose.headline.rung, loose.headline.action?.label, loose.row.problem], ["problem", "Copy a restart request for the chief", true], "in a logbook of one provider, where no chief holds the task, its chiefs decide");
    for (const shared of [true, false]) {
      const live = repairBoard(kind, "live", shared);
      assert.deepEqual([live.headline.rung, live.headline.say, live.headline.then, live.row.problem], ["quiet", "Nothing moves and nothing needs you.", "Then: 1 task in repair by its chief", false], kind);
    }
  }
});

test("F-T1374-81: a held task or a task in replan, with a real repair on its head, is never a repair in the headline: the owner or its chief decides first", () => {
  const hold = answer => ({ id: "G1", task: "T1", question: "T1 is held after 3 rounds. What now?", options: "merge as it is|one more round|keep held", recommendation: "keep held", default: "", answer, at: at(0.5) });
  const kept = { state: "held", round: "3", hold: "round", gates: [hold("keep held")] }, asked = { ...kept, gates: [hold("")] }, replan = { state: "replan", round: "3", keys: "F1" };
  for (const kind of ["qa-fail", "checks-fail"]) for (const session of ["stopped", "live"]) for (const shared of [true, false]) {
    const why = `${kind}, chief ${session}, ${shared ? "shared" : "one provider"}`;
    for (const [name, task] of [["kept held by the owner", kept], ["in replan", replan]]) {
      const board = repairBoard(kind, session, shared, task);
      assert.ok(board.problems.includes(kind), `the card still shows ${kind}: ${board.problems}`);
      assert.deepEqual([board.headline.rung, board.headline.say, board.headline.action, board.headline.then, board.row.problem],
        ["quiet", "Nothing moves and nothing needs you.", null, null, false], `${name}, ${why}`);
    }
    const open = repairBoard(kind, session, shared, asked);
    assert.deepEqual([open.headline.rung, open.headline.say, open.headline.action?.label, open.headline.then, open.row.problem],
      ["question", "sample app asks: T1 is held after 3 rounds. What now?", "keep held", null, false], `held before the owner answers, ${why}: the gate is the one item`);
  }
});

const TASK_STATES = Object.keys(NEXT);
const CHIEF_MAY_NOT_ACT = ["held", "replan", "merged", "concluded", "abandoned"];
const MATRIX_FOLDER = "sample-app-abc123", MATRIX_HEAD = "7".repeat(40);
const matrixRun = (id, task, role, status, chief = "C1") => ({ id, task, role, round: "0", status, started: at(2), ended: status === "running" ? "" : at(1), chief });
const ITEMS = {
  "qa-fail": { repair: true, ledger: ["checks-pass", "qa-fail"], runs: [matrixRun("R1", "T1", "qa", "done")] },
  "checks-fail": { repair: true, ledger: ["checks-fail"] },
  "merge-refused": { repair: true, ledger: ["checks-pass", "review-clean", "qa-pass"], landing: () => ({ ok: false, reason: "T1 refused." }) },
  "failed run": { runs: [matrixRun("R1", "T1", "implementer", "failed")] },
  "stopped run": { runs: [matrixRun("R2", "T2", "lead", "running", "C2"), matrixRun("R1", "T1", "implementer", "running")], lead: "R2", stopped: "R1" },
  "flagged run": { runs: [matrixRun("R1", "T1", "implementer", "running")] },
  none: {},
};
const hashOf = text => createHash("sha256").update(text).digest("hex");
function matrixLogbook(dir, tables, files = {}) {
  mkdirSync(join(dir, "live"), { recursive: true });
  for (const name of Object.keys(TABLES)) {
    const rows = tables[name] ?? [], cols = [...new Set([...TABLES[name], ...rows.flatMap(Object.keys)])];
    writeFileSync(join(dir, `${name}.tsv`), `${[cols, ...rows.map(row => cols.map(col => row[col] ?? ""))].map(cells => cells.join("\t")).join("\n")}\n`);
  }
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
}
function matrixBoard(state, kind, session, copy = "own", liveState = "building") {
  const { ledger = [], runs = [], gates = [], decisions = [], landing, lead, stopped, repair } = ITEMS[kind] ?? kind, base = realpathSync(mkdtempSync(join(tmpdir(), "sage-board-matrix-")));
  try {
    const claude = join(base, "claude"), shared = join(base, "shared"), checkout = join(base, "sample-app"), own = join(shared, MATRIX_FOLDER), old = join(claude, MATRIX_FOLDER), items = copy !== "own" ? old : own;
    const task = (id, title, taskState) => ({ id, title, size: "small", risk: "", route: "build,code-review,qa", state: taskState, branch: "", pr: id === "T1" ? "30" : "", round: "0", keys: "", chief: "C1" });
    const tables = { tasks: [task("T1", "Sample repair", state), task("T2", "Other work", "building")], runs, gates, decisions,
      ledger: ledger.map(verdict => ({ task: "T1", pr: "30", sha: MATRIX_HEAD, kind: verdict, cycle: "1", run: verdict === "qa-fail" ? "R1" : "", at: at(1) })) };
    const observations = `${JSON.stringify({ version: 1, records: [{ id: "O1", task: "T1", kind: "pr", source: "sample recorder", basis: "observed", observedAt: NOW, recordedAt: NOW, data: { repository: "https://github.com/sample-owner/sample-app", number: 30, head: MATRIX_HEAD, state: "open" } }] })}\n`;
    mkdirSync(join(checkout, ".git"), { recursive: true });
    writeFileSync(join(checkout, ".git", "config"), '[remote "origin"]\n\turl = git@github.com:sample-owner/sample-app.git\n');
    mkdirSync(shared, { recursive: true });
    writeFileSync(join(shared, "bindings.tsv"), `root\tfolder\tcommits\tat\n${checkout}\t${MATRIX_FOLDER}\t${"a".repeat(40)}\t${at(48)}\n`);
    const moved = { ...task("T1", "Sample repair", liveState), pr: "", ...copy === "moved" && { adoption: JSON.stringify({ version: 2, provider: "claude", task: "T1" }) } };
    matrixLogbook(own, copy !== "own" ? { tasks: [moved, task("T2", "Other work", "building")] } : tables, {
      "chiefs.tsv": `id\tprovider\tnative\tat\nC1\tclaude\tsession-a\t${at(5)}\nC2\tclaude\tsession-b\t${at(5)}\n`,
      [join("live", "C1.json")]: JSON.stringify({ at: session === "live" ? at(0.05) : at(1), ...session === "ended" && { ended: { reason: "other", at: at(0.5) } } }),
      ...copy !== "own" ? { "sources.tsv": `provider\tpath\tat\nclaude\t${old}\t${at(24)}\n` } : { "observations.json": observations },
    });
    if (copy !== "own") matrixLogbook(old, tables, { "observations.json": observations, "moved.json": "{}\n", "checkout.txt": `${checkout}\n` });
    const hooks = join(claude, ".hooks"), slot = join(hooks, "slots", "slot-1");
    mkdirSync(slot, { recursive: true });
    mkdirSync(join(hooks, "helpers"), { recursive: true });
    if (lead) {
      for (const mark of ["ok", "project-sample-app", `run-${lead}`, "role-sage_lead"]) writeFileSync(join(slot, mark), "");
      utimesSync(slot, new Date(at(0.02)), new Date(at(0.02)));
    }
    if (stopped) {
      const note = join(hooks, "helpers", `stopped-${hashOf(`${hashOf(items)}:${lead}`)}.${stopped}`);
      writeFileSync(note, "");
      utimesSync(note, new Date(at(0.5)), new Date(at(0.5)));
    }
    const read = readBoardSources([{ id: "claude", label: "claude", provider: "claude", path: claude }, { id: "shared", label: "shared", path: shared }], { now: Date.parse(NOW) });
    const raw = buildBoardModel(read, { now: NOW, landing }), overview = boardOverview(raw), model = { ...overview, ...pageLists(overview) };
    const card = model.tasks.find(item => item.key === `${copy !== "own" ? `claude/${MATRIX_FOLDER}` : `shared/${MATRIX_FOLDER}`}/T1`);
    const shows = repair ? card.repairs.some(item => item.kind === kind) : model.agents.flatMap(item => item.runs).some(run => run.task.key === card.key && run.id === "R1" && run.look);
    return { model, raw, card, shows, headline: headlineOf(model), row: projectRows(model)[0] };
  } finally { rmSync(base, { recursive: true, force: true }); }
}

const ENDED_STATES = ["merged", "concluded", "abandoned"];
const SHOWN = {
  "qa-fail": state => state !== "repairing", "checks-fail": state => state !== "repairing", "merge-refused": state => ["verified", "pr-ready"].includes(state),
  "failed run": (state, copy) => copy === "own" && !ENDED_STATES.includes(state), "stopped run": (state, copy) => copy === "own", "flagged run": (state, copy) => copy === "own",
};

test("F-T1374-84, F-T1374-88, owner G438, G439: every task state, kind of item, chief session and copy (its own task, or the old copy of a moved task), each written to disk and read by the board's reader: the card shows the item where the board's rules say (an old logbook has no agent list, so a moved copy shows its repairs only), and the item reaches the headline, its Then line or a restart action only when the chief may act on its task", () => {
  const failures = [];
  let cases = 0;
  for (const copy of ["own", "moved"]) for (const state of TASK_STATES) for (const session of ["live", "ended"]) {
    const clean = matrixBoard(state, "none", session, copy).headline;
    for (const kind of Object.keys(ITEMS).filter(name => name !== "none")) {
      cases++;
      const { model, card, shows, headline, row } = matrixBoard(state, kind, session, copy), acts = copy === "own" && !CHIEF_MAY_NOT_ACT.includes(state), counted = SHOWN[kind](state, copy) && acts;
      const amber = kind === "flagged run" && session === "live", works = kind === "stopped run" || (amber && counted) ? 1 : 0;
      const kept = counted && session === "live" && (ITEMS[kind].repair ? "1 task in repair by its chief" : !amber && "1 agent stopped, and its chief starts it again");
      const asked = model.needs.some(need => needRow(need).rung === "question"), problem = counted && session === "ended" && !amber;
      const [rung, action, then] = asked ? ["question", clean.action?.label ?? null, [problem && "1 problem", kept]]
        : problem ? ["problem", "Copy a restart request for the chief", ["nothing else needs you", works && "1 agent works in 1 project"]]
        : [works ? "moving" : "quiet", works ? "Open sample-app" : null, [kept]];
      const expected = { rung, action, then: then.some(Boolean) ? `Then: ${then.filter(Boolean).join(" · ")}` : null };
      const got = { rung: headline.rung, action: headline.action?.label ?? null, then: headline.then };
      const name = `${copy} x ${state} x ${kind} x ${session}`;
      if (shows !== SHOWN[kind](state, copy)) failures.push(`${name}: the card ${shows ? "shows" : "does not show"} the item`);
      if (card.chiefMayAct !== acts) failures.push(`${name}: chiefMayAct is ${card.chiefMayAct}`);
      if (copy === "moved" && model.needs.length) failures.push(`${name}: the old copy of a moved task asks ${model.needs.map(need => need.question).join(" · ")}`);
      if (JSON.stringify(got) !== JSON.stringify(expected) || row.problem !== problem) failures.push(`${name}: got ${JSON.stringify({ ...got, rowProblem: row.problem })}, want ${JSON.stringify({ ...expected, rowProblem: problem })}`);
    }
  }
  assert.equal(cases, TASK_STATES.length * 6 * 2 * 2);
  assert.deepEqual(failures, [], `${failures.length} of ${cases} cases:\n${failures.join("\n")}`);
});

function ownerTextsAsTheAppReadsThem(model, raw, key) {
  const panel = taskPanel(raw, key);
  return { row: model.tasks.find(task => task.key === key).says, subtitle: [panel.says, panel.need].filter(Boolean).join(" "), status: panel.ended ? taskWord(panel).reason : null };
}
const toldMoved = text => /moved to the shared logbook/.test(text ?? "") && /read-only/.test(text) && !/answer|ready|merge|needs you|waits for/i.test(text);

test("T1393, F-T1393-2, F-T1393-4, F-T1393-6, F-T1393-7: the read-only old copy of a moved task asks the owner nothing, also with an open question: no need, no Needs you row or count, no headline ask, no chat board line, no \"needs you\" word and no ask in its step line, with or without a live chief; its row, task page subtitle and Status say that it moved and is read-only; its live copy's real ask still shows", () => {
  const gates = [{ id: "G1", task: "T1", question: "Old copy question?", options: "ship|wait", recommendation: "ship", default: "", answer: "", at: at(1) }];
  const cycle = { ledger: ["checks-pass", "review-clean", "qa-pass"], gates }, OLD = `claude/${MATRIX_FOLDER}/T1`, LIVE = `shared/${MATRIX_FOLDER}/T1`, STATES = ["awaiting-you", "building", "held", "verified", "pr-ready"], failures = [];
  for (const state of STATES) for (const session of ["live", "ended"]) for (const liveState of ["building", "awaiting-you"]) {
    const asks = liveState === "awaiting-you" ? 1 : 0, { model, raw, headline, row } = matrixBoard(state, cycle, session, "moved", liveState), chat = renderBoardText(raw);
    const old = raw.tasks.find(task => task.key === OLD), loop = [old.loop.now.text, old.loop.next, ...old.loop.steps.map(step => step.detail)].join(" ");
    const got = { needs: model.needs.map(need => need.task?.key), rows: raw.needsOwner.map(task => task.key), counts: [raw.counts.needsOwner, raw.projects[0].needsOwner, model.projects[0].needs], project: row.needs.map(need => need.count),
      oldRow: model.tasks.find(task => task.key === OLD).needsYou, asked: headline.rung === "question", merge: /merge check is not checked/.test(chat), design: chat.match(/design waits for your answer/g)?.length ?? 0,
      oldReasons: old.reasons.length, oldWord: model.tasks.find(task => task.key === OLD).word, oldNeedStep: old.loop.now.needs || old.loop.steps.some(step => step.status === "need"), oldAsksInLoop: /your answer|waits for you|question above/i.test(loop),
      liveWord: model.tasks.find(task => task.key === LIVE).word, oldTexts: Object.entries(ownerTextsAsTheAppReadsThem(model, raw, OLD)).filter(([, text]) => !toldMoved(text)) };
    const want = { needs: asks ? [LIVE] : [], rows: asks ? [LIVE] : [], counts: [asks, asks, asks], project: asks ? [1] : [], oldRow: false, asked: !!asks, merge: false, design: asks,
      oldReasons: 0, oldWord: "in progress", oldNeedStep: false, oldAsksInLoop: false, liveWord: asks ? "needs you" : "in progress", oldTexts: [] };
    if (JSON.stringify(got) !== JSON.stringify(want)) failures.push(`old copy ${state}, chief ${session}, live copy ${liveState}: got ${JSON.stringify(got)}`);
  }
  assert.deepEqual(failures, [], `${failures.length} of ${STATES.length * 4} cases:\n${failures.join("\n")}`);
});

test("T1393, R1077: an open question on a task of a live logbook asks the owner as on main, also when the task is merged or concluded; an abandoned task's row is done, so it does not ask", () => {
  const gates = [{ id: "G1", task: "T1", question: "Ship the sample change?", options: "ship|wait", recommendation: "ship", default: "", answer: "", at: at(1) }];
  for (const state of [...ENDED_STATES, "building"]) {
    const { model, raw, headline, card } = matrixBoard(state, { gates, decisions: [{ at: at(0.5), task: "T1", decision: `state ${state}`, why: "" }] }, "live"), asks = state !== "abandoned";
    assert.ok(raw.tasks.find(task => task.key === card.key).visible, `${state}: the board shows the task, so a need on it would show too`);
    assert.deepEqual([model.needs.map(need => need.question), raw.counts.needsOwner, headline.rung === "question"], [asks ? ["Ship the sample change?"] : [], asks ? 1 : 0, asks], state);
  }
});

test("T1393, F-T1393-6, F-T1393-7: the moved text is only for a moved copy: a live task in awaiting-you keeps its phrase, unanswered or answered, and an ended old task that never moved keeps its phrase", () => {
  const gates = answer => [{ id: "G1", task: "T1", question: "Ship the sample change?", options: "ship|wait", recommendation: "ship", default: "", answer, at: at(1) }];
  for (const [answer, says] of [["", "in design"], ["ship", "you answered; the chief moves it on"]]) {
    const { model, raw, card } = matrixBoard("awaiting-you", { gates: gates(answer) }, "live");
    assert.deepEqual(ownerTextsAsTheAppReadsThem(model, raw, card.key), { row: says, subtitle: answer ? says : `${says} Needs your answer.`, status: null }, answer ? "answered" : "not answered");
  }
  const ENDED_TEXT = { merged: [/^merged \d+ \w+$/, "Merged."], concluded: [/^closed with no merge \d+ \w+$/, "Concluded."], abandoned: [/^stopped for good$/, "Stopped for good."] };
  for (const state of ENDED_STATES) {
    const { model, raw, card } = matrixBoard(state, { decisions: [{ at: at(0.5), task: "T1", decision: `state ${state}`, why: "" }] }, "live", "old"), told = ownerTextsAsTheAppReadsThem(model, raw, card.key);
    assert.ok(raw.tasks.find(task => task.key === card.key).old && !raw.tasks.find(task => task.key === card.key).moved, `${state}: an old task that never moved`);
    assert.match(told.row, ENDED_TEXT[state][0], state);
    assert.deepEqual([told.subtitle, told.status], [told.row, ENDED_TEXT[state][1]], state);
  }
});

test("F-T1374-88, owner G439: a delta carries the task row's flag, so the page that applies it gives the same headline as a full read", () => {
  const before = matrixBoard("building", "checks-fail", "ended").model, after = matrixBoard("held", "checks-fail", "ended").model;
  const content = ({ levels: _levels, ...rest }) => rest, delta = modelDelta(modelParts(content(before)), modelParts(content(after)), { from: 1, at: after.at });
  const applied = applyDelta(content(before), JSON.parse(delta.text)), page = { ...applied, ...pageLists(applied) };
  assert.deepEqual([headlineOf(before).rung, page.tasks.find(task => task.id === "T1").chiefMayAct, headlineOf(page)], ["problem", false, headlineOf(after)]);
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
  assert.deepEqual([stale.rung, stale.say], ["problem", "The board may be out of date, so it cannot say for sure what needs you."], "F-T1374-20: the board still reads; it cannot watch");
  const old = headlineOf({ ...model, stale: true, oldRead: { projects: ["sample app"], why: "read" } }, { clock: when => `clock ${when}` });
  assert.deepEqual([old.rung, old.say, old.action.label], ["behind", `Not updated since clock ${model.at}.`, "What the board saw"]);
  assert.match(old.more, /^The board cannot read sample app now, so it shows its last good read/);
  const unread = headlineOf({ ...model, projects: model.projects.map(project => ({ ...project, unread: [{ logbook: "Claude", tables: ["runs"] }] })) });
  assert.deepEqual([unread.rung, unread.say], ["problem", "The board cannot read sample app, so it cannot say if sample app needs you."]);
  for (const headline of [lost, saved, stale, old, unread]) assert.ok(!ALL_IS_WELL.includes(headline.rung) && !/Nothing needs you/.test(headline.say), headline.say);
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
  const model = seen(readAt(later(), "2026-11-14T13:00:00.000Z"), [chief("stopped")]);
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
  assert.equal(headline.then, "Then: 1 agent stopped, and its chief starts it again");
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
  assert.deepEqual([board.rung, board.say], ["problem", "The board may be out of date, so it cannot say for sure what needs you."]);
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
  assert.deepEqual(headlineOf({ ...model, needs: [gateNeed(["A: red", "B: blue"], "B: blue")] }).action, { kind: "answer", label: "B: blue", option: 2, key: `${LOGBOOK}/G9` });
});

test("F-T1374-10, F-T1395-25: the Then line of a question counts the other questions and names only the next one", () => {
  const tables = appTables(NOW);
  tables.gates.push({ ...tables.gates.find(gate => gate.id === "G4"), id: "G9", question: "A third question?", at: at(1) });
  const headline = headlineOf(shown([book(tables)]));
  assert.equal(headline.label, "Needs you · 1 of 3");
  assert.equal(headline.then, "Then: 2 more · sample app asks: A third question? · 1 problem", "the next question by age, G9, and not G5 after it");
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

test("F-T1374-22: a question with no text never gets a one-click answer, also with a recommendation that is an option", () => {
  for (const question of ["", undefined]) {
    const headline = headlineOf({ ...shown([book(calm())]), needs: [{ ...gateNeed(["A: red", "B: blue"], "B: blue"), question }] });
    assert.deepEqual(headline.action, { kind: "open", label: "Open the question", key: `${LOGBOOK}/G9` }, String(question));
  }
});

const edited = (model, edit) => { const { levels: _levels, ...rest } = model, next = edit(rest); return { ...next, ...pageLists(next) }; };
const redFlag = (model, ids) => ({ ...model, agents: model.agents.map(item => ({ ...item, runs: item.runs.map(run => ids.includes(run.id) ? { ...run, look: true, flag: { level: "red", text: "Stopped without a report" } } : run) })) });

test("F-T1374-24, F-T1374-34: a running agent with the red flag 'Stopped without a report' is a stopped agent only, never an agent that works", () => {
  const only = edited(seen(readAt(later(), "2026-11-14T13:00:00.000Z"), [chief("live")]), model => redFlag(model, ["R2"]));
  assert.deepEqual(only.agents.flatMap(item => item.runs).filter(run => run.status === "running").map(run => run.id), ["R2"], "R2 is the only running run");
  const headline = headlineOf(only);
  assert.deepEqual([headline.rung, headline.say, headline.then], ["quiet", "Nothing moves and nothing needs you.", "Then: 1 agent stopped, and its chief starts it again"]);
  const [row] = projectRows(only);
  assert.deepEqual([row.moves, row.stopped], [null, 1], "the project row names no task that moves");
  const lost = headlineOf(edited(seen(readAt(later(), "2026-11-14T13:00:00.000Z"), [chief("stopped")]), model => redFlag(model, ["R2"])));
  assert.deepEqual([lost.rung, lost.then], ["problem", "Then: nothing else needs you"], "the Then line counts no agent that works");
});

test("F-T1374-25: an agent that works on a task that needs you (here a repair by its chief) counts as an agent that works", () => {
  const model = shown([book(calm())], { chiefs: [chief("live")] }), task = model.tasks.find(item => item.id === "T3");
  assert.deepEqual([task.row, task.agents, headlineOf(model).rung], ["work", 1, "moving"]);
  const repair = { kind: "checks-fail", text: "Checks failed on the recorded PR head; the chief repairs it." };
  const repaired = edited(model, rest => ({ ...rest, tasks: rest.tasks.map(item => item.key === task.key ? { ...item, row: "needs", repairs: [repair] } : item) }));
  const headline = headlineOf(repaired);
  assert.deepEqual([headline.rung, headline.say], ["moving", "sample app: 1 agent works on Sample shared limits. Nothing needs you."]);
  assert.deepEqual(projectRows(repaired)[0].moves, { key: task.key, name: task.name, column: "Review", agents: 1 });
});

const running = (id, task) => ({ id, task, role: "implementer", round: "0", candidate: "", branch: "", status: "running", tokens: "", report: "", started: "2026-11-14T12:50:00.000Z", ended: "", chief: "C1" });

test("F-T1374-31: the moving sentence counts only the tasks that have a working agent, so one agent never works on several tasks", () => {
  const model = seen(readAt(later(edit => edit.runs.push(running("R60", "T2"), running("R61", "T4"))), "2026-11-14T13:00:00.000Z"), [chief("live")]);
  assert.equal(model.levels.projects["sample-app-abc123"].work.length, 3);
  assert.equal(headlineOf(model).say, "sample app: 3 agents work on Sample chief records and 2 more tasks. Nothing needs you.");
  const one = edited(model, rest => redFlag(rest, ["R2", "R61"]));
  assert.equal(headlineOf(one).say, "sample app: 1 agent works on Sample chief records. Nothing needs you.");
});

test("F-T1374-19: when a shared logbook's chiefs file cannot be read, the board says that it cannot tell if a chief starts a failed agent again", () => {
  const tables = calm(edit => { edit.tasks = edit.tasks.map(task => task.id === "T2" ? { ...task, chief: "C1" } : task); edit.runs = edit.runs.map(run => run.id === "R1" ? { ...run, status: "failed", chief: "C1" } : run); });
  const project = { ...book(tables, "sample-app-abc123", ["chiefs: EACCES"]), key: SHARED, source: "shared", shared: true, chiefs: null, chiefLive: {}, chiefNames: {} };
  const model = seen(buildBoardModel([{ ...source([project]), id: "shared", label: "shared", shared: true }], { now: NOW }));
  assert.deepEqual(model.chiefs, [], "the board has no chief of this logbook");
  const headline = headlineOf(model);
  assert.deepEqual([headline.rung, headline.say], ["problem", "sample app: the designer agent of Sample chief records failed, and the board cannot tell if a chief starts it again."]);
});

test("F-T1374-28, F-T1374-29: a problem with no project shows what the board saw; a logbook too large to read asks the chief to raise the limit", () => {
  const folder = { key: "claude/source", kind: "source", question: "The Claude logbooks cannot be read", more: ["Its folder has no read permission."], project: null, task: null, askedAt: null };
  const none = headlineOf({ ...shown([book(calm())]), needs: [folder] });
  assert.deepEqual([none.rung, none.say, none.action], ["problem", "The Claude logbooks cannot be read, so the board cannot say what needs you.", { kind: "problems", label: "What the board saw" }]);
  const big = headlineOf(shown([{ ...book(calm()), overLimit: 4 * 1048576 }]));
  assert.equal(big.rung, "problem", big.say);
  assert.equal(big.action.label, "Copy the request for the chief");
  assert.match(big.action.text, /^The logbook of sample app is larger than the board's read limit/);
  assert.ok(!/Repair the logbook/.test(big.action.text), big.action.text);
});

test("F-T1374-32, F-T1374-37, F-T1395-20: when every project is archived, the board says so, gives the first step, and points to the archived projects in the list under it", () => {
  const model = shown([{ ...book(quiet()), archived: true }]);
  assert.deepEqual(model.projects.map(project => project.archived), [true]);
  const headline = headlineOf(model);
  assert.deepEqual([headline.rung, headline.say], ["start", "Every project is archived. Start a chief in a project, and its work shows here."]);
  assert.equal(PHRASES[headline.action.text]?.sage, true);
  assert.equal(headline.steps.length, 3);
  assert.equal(headline.then, "Then: 1 archived project in the list below; open it to restore it");
  assert.deepEqual(projectRows(model), [], "no row: the page shows the archived projects in their fold");
});

test("F-T1374-36, F-T1374-30: a merge check or a review that waits says what the task waits for, never 'this answer'; one question has no '1 of 1'", () => {
  const model = shown([book(calm())]), task = { key: `${LOGBOOK}/T3`, name: "Sample shared limits" };
  const need = kind => ({ key: `${task.key}/${kind}/0`, kind, question: "Needs you.", more: [], project: "sample-app-abc123", task, askedAt: null });
  assert.equal(headlineOf({ ...model, needs: [need("merge-check")] }).more, "The task Sample shared limits waits for its merge check.");
  assert.equal(headlineOf({ ...model, needs: [need("review-wait")] }).more, "The task Sample shared limits waits for your review of its pull request.");
  assert.equal(headlineOf({ ...model, needs: [need("merge-check")] }).label, "Needs you");
});

function writeTables(folder, tables) {
  for (const [name, rows] of Object.entries(tables)) {
    const columns = TABLES[name], next = join(folder, `${name}.next`);
    writeFileSync(next, [columns.join("\t"), ...rows.map(row => columns.map(column => row[column] ?? "").join("\t"))].join("\n") + "\n");
    renameSync(next, join(folder, `${name}.tsv`));
  }
}
async function modelsUntil(url, done, change) {
  const controller = new AbortController(), page = pageStream(), models = [];
  const response = await fetch(url, { signal: controller.signal }), reader = response.body.getReader(), decoder = new TextDecoder();
  const guard = setTimeout(() => controller.abort(), 30_000);
  try {
    for (;;) {
      const { value, done: ended } = await reader.read().catch(() => ({ done: true }));
      if (ended) return models;
      for (const frame of page.push(decoder.decode(value, { stream: true }))) if (frame.model) {
        models.push(frame.model);
        if (done(frame.model)) return models;
        if (models.length === 1) change();
      }
    }
  } finally { clearTimeout(guard); controller.abort(); }
}

test("F-T1374-23: on the real board, a table that turns unreadable after a good read gives 'Not updated', never all is well", async t => {
  const dir = mkdtempSync(join(tmpdir(), "sage-board-headline-")), root = join(dir, "logbooks"), folder = join(root, "sample-app-abc123");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(folder, { recursive: true });
  const now = new Date().toISOString(), tables = appTables(now);
  tables.gates = tables.gates.filter(gate => !["G4", "G5"].includes(gate.id));
  tables.tasks = tables.tasks.map(task => ["T10", "T30"].includes(task.id) ? { ...task, state: "building" } : task);
  tables.runs = tables.runs.map(run => run.id === "R1" ? { ...run, status: "done" } : run);
  writeTables(folder, tables);
  const app = loadBoardApp(fileURLToPath(new URL("../plugins/sage/board/app", import.meta.url)));
  const { port, notify } = await controlledWatches(async options => {
    const server = quietBoard({ sources: [{ id: "sample", path: root, label: "Sample" }], port: await boardCommandPort(), app }, options);
    t.after(() => server.close());
    const { port } = await server.start();
    await server.ready();
    return { port };
  });
  const models = await modelsUntil(`http://127.0.0.1:${port}/app/events`, model => model.stale, () => {
    appendFileSync(join(folder, "runs.tsv"), "R99\tbroken\n");
    writeTables(folder, { gates: [...tables.gates, { id: "G20", task: "T4", question: "Ship the new sample plan now?", options: "A: yes|B: no", recommendation: "A: yes", default: "", answer: "", at: now }] });
    notify(folder, "change", "runs.tsv");
    notify(folder, "rename", "gates.tsv");
  });
  const [first, last] = [models[0], models.at(-1)].map(model => ({ ...model, ...pageLists(model) }));
  assert.equal(headlineOf(first).rung, "moving", "the good read is all is well");
  assert.deepEqual([last.stale, last.boardProblems, last.projects[0].unread, last.needs], [true, [], [], []], "the board shows its last good read: no unread table, and not the new question");
  const headline = headlineOf(last);
  assert.equal(headline.rung, "behind", headline.say);
  assert.match(headline.more, /^The board cannot read sample[- ]app now, so it shows its last good read/);
  assert.ok(!/Nothing needs you/.test(headline.say), headline.say);
});

test("F-T1374-46: when the board cannot see a project or the logbooks, the Then line never says that nothing else needs you", () => {
  const model = shown([book(calm())]), blind = headline => !/nothing else/.test(headline.then ?? "");
  const board = headlineOf({ ...model, boardProblems: ["The board snapshot is unavailable."] });
  assert.deepEqual([board.rung, board.then], ["problem", "Then: 1 agent works in 1 project"]);
  const unread = headlineOf(shown([book(calm(), "sample-app-abc123", ["gates: line 3 has 2 cells, not 9"])]));
  assert.equal(unread.say, "The board cannot read sample app, so it cannot say if sample app needs you.");
  const folder = headlineOf({ ...model, needs: [{ key: "claude/source", kind: "source", question: "The Claude logbooks cannot be read", more: [], project: null, task: null, askedAt: null }] });
  for (const headline of [board, unread, folder]) assert.ok(blind(headline), `${headline.say} | ${headline.then}`);
  const task = { key: `${LOGBOOK}/T3`, name: "Sample shared limits" };
  const seenAll = headlineOf({ ...model, needs: [{ key: `${task.key}/chief-unknown/0`, kind: "chief-unknown", question: "The owning chief, Claude · C1, may have stopped.", more: [], project: "sample-app-abc123", task, askedAt: null }] });
  assert.equal(seenAll.then, "Then: nothing else needs you · 1 agent works in 1 project", "a problem that the board sees in full keeps the clause");
});

test("F-T1374-42, F-T1395-16: an old read whose only new problem is the file watch says that the board cannot watch, never that it cannot read, and says when the board tries again", () => {
  const raw = buildBoardModel([source([book(calm())])], { now: NOW }), old = diagnostics => headlineOf(seen({ ...raw, stale: true, oldRead: true, diagnostics }));
  const watch = old([WATCH_ERROR]);
  assert.deepEqual([watch.rung, watch.more], ["behind", "The board cannot watch the logbooks for changes now, so it shows its last good read, and a new question may wait. It tries again when a logbook folder that it still watches changes. If this stays, stop the board and type show board in a chief's chat."],
    "the server keeps a watch error until a folder that it still watches changes (board-server.test.mjs: 'board watcher errors publish a stale diagnostic and recover on an observed root change'), so the words never say that it tries again by itself");
  assert.match(old([{ source: "board", message: "The board snapshot is unavailable." }]).more, /^The board cannot read the logbooks now, so/);
  assert.match(old([WATCH_ERROR, { source: "claude", project: LOGBOOK, message: "runs: line 3 has 2 cells, not 9" }]).more, /^The board cannot read sample app now, so/);
});

test("F-T1374-41: an old read that the server keeps because each new read changed says Not updated and names the project", () => {
  const raw = buildBoardModel([source([book(calm())])], { now: NOW });
  const headline = headlineOf(seen({ ...raw, stale: false, oldRead: "changing", changing: [{ project: "sample app", at: raw.at }] }), { clock: when => `clock ${when}` });
  assert.deepEqual([headline.rung, headline.say, headline.action], ["behind", `Not updated since clock ${raw.at}.`, null]);
  assert.equal(headline.more, "The board saw sample app change during each new read, so it shows its last good read, and a new question may wait. It tries again by itself.");
});

test("F-T1374-43, F-T1395-6: a running agent with the red flag is not in the level counts of agents that work, which the At work header of a project shows", () => {
  const base = seen(readAt(later(), "2026-11-14T13:00:00.000Z"), [chief("live")]), only = edited(base, model => redFlag(model, ["R2"]));
  assert.deepEqual([base.levels.all.agents, base.levels.projects["sample-app-abc123"].agents], [1, 1], "the same run without the red flag works");
  assert.deepEqual([only.levels.all.agents, only.levels.projects["sample-app-abc123"].agents], [0, 0]);
});

test("F-T1374-44: Done counts the tasks in the board's Done column", () => {
  const model = shown([book(quiet())]);
  assert.equal(headlineOf(model).more, "3 tasks done in the last 7 days. The last one is Sample pinned bundle.");
  const moved = edited(model, rest => ({ ...rest, tasks: rest.tasks.map(task => task.id === "T1" ? { ...task, column: "review" } : task) }));
  assert.match(headlineOf(moved).more, /^2 tasks done in the last 7 days\. /);
  assert.equal(projectRows(moved)[0].done.count, 2);
});

test("F-T1374-47: a merge check, a review that waits and a chief that may have stopped name the task once, with no second label", () => {
  const model = shown([book(calm())]), task = { key: `${LOGBOOK}/T3`, name: "Sample shared limits" };
  const need = (kind, question) => ({ key: `${task.key}/${kind}/0`, kind, question, more: [], project: "sample-app-abc123", task, askedAt: null });
  const says = [
    ["merge-check", "The merge check is not checked on abc1234, because this board cannot run it.", "sample app: the merge check of Sample shared limits is not checked."],
    ["review-wait", "The PR has inferred provider work and waits for review.", "sample app: Sample shared limits needs your review of its pull request."],
    ["chief-unknown", "The owning chief, Claude · C1, may have stopped: R2 shows no change for over 24 h.", "sample app: the chief of Sample shared limits may have stopped."],
  ];
  for (const [kind, question, say] of says) {
    const headline = headlineOf({ ...model, needs: [need(kind, question)] });
    assert.equal(headline.say, say, kind);
    assert.ok(!/Needs you/.test(headline.say), headline.say);
  }
  assert.equal(headlineOf({ ...model, needs: [need("chief-unknown", says[2][1])] }).more, says[2][1], "the context line keeps the chief's name and the run");
});

test("F-T1374-48: the file-watch context line ends each text with a full stop", () => {
  const headline = headlineOf({ ...shown([book(calm())]), boardProblems: ["The file watch failed: EMFILE"] });
  assert.equal(headline.more, "The file watch failed: EMFILE. The board still reads the logbooks again from time to time.");
});

test("F-T1374-53: a read time or a lost time that is not a valid time gives a sentence with no time, never an error", () => {
  const model = shown([book(calm())]);
  for (const [headline, label] of [
    [() => headlineOf({ ...model, at: "not a time", saved: true }), "saved read"],
    [() => headlineOf({ ...model, at: "not a time", stale: true, oldRead: { projects: [], why: "read" } }), "old read"],
    [() => headlineOf(model, { link: "lost", lostAt: "not a time" }), "lost link"],
    [() => headlineOf(model, { link: "lost", lostAt: Number.NaN }), "lost link, NaN"],
  ]) assert.deepEqual([headline().rung, headline().say], ["behind", "Not updated."], label);
  assert.equal(headlineOf(null, { link: "lost" }).say, "The board cannot reach its server.");
});

test("F-T1395-7: a question or a running agent on a task id that tasks.tsv does not have is a problem of its project, never dropped", () => {
  const orphans = calm(tables => {
    tables.gates.push({ id: "G77", task: "T99", question: "Sample: keep the old list?", options: "A: yes|B: no", recommendation: "A: yes", default: "", answer: "", at: at(1) });
    tables.runs.push(running("R77", "T99"));
  });
  const model = shown([book(orphans)]), problems = model.needs.filter(need => needRow(need).rung === "problem");
  assert.deepEqual(problems.map(need => need.question), ["The question G77 is on T99, which is not in the logbook", "The agent run R77 works on T99, which is not in the logbook"]);
  assert.deepEqual(projectRows(model)[0].needs, [{ word: "problem", count: 2 }], "the project row counts them in Needs you");
  const headline = headlineOf(model);
  assert.deepEqual([headline.rung, headline.say], ["problem", "sample app: The question G77 is on T99, which is not in the logbook"], "never 'Nothing needs you'");
  assert.equal(headline.more, "Sample: keep the old list? The board cannot show it with its task. Answer it in the chief's chat, and ask the chief to repair the logbook.");
  const calmModel = shown([book(calm())]);
  assert.deepEqual([calmModel.needs.filter(need => needRow(need).rung === "problem").length, headlineOf(calmModel).rung], [0, "moving"], "the same logbook without the two rows has no problem");
  const answered = shown([book(calm(tables => { tables.gates.push({ id: "G77", task: "T99", question: "Sample: keep the old list?", options: "A: yes|B: no", recommendation: "A: yes", default: "", answer: "A: yes", at: at(1) }); }))]);
  assert.equal(answered.needs.filter(need => needRow(need).rung === "problem").length, 0, "an answered question on an unknown task needs nothing");
});

test("F-T1395-26: a stopped agent's row names its task, stage and end time, a quiet chief has the time of its last action, and the big sentence also opens the task", () => {
  const raw = buildBoardModel([source([book(stoppedRun())])], { now: NOW });
  raw.projects[0].chiefs = [{ ...chief("quiet"), heartbeat: at(0.5) }];
  const overview = boardOverview(raw), model = { ...overview, ...pageLists(overview) }, [row] = projectRows(model), task = model.tasks.find(item => item.id === "T2");
  assert.deepEqual(row.halt, { key: task.key, name: "Sample chief records", column: "Build", failed: true, at: at(1) }, "R1 of T2 failed one hour ago");
  assert.deepEqual(row.chiefs.map(item => [item.mark, item.quietSince]), [["quiet", at(0.5)]]);
  const headline = headlineOf(model);
  assert.deepEqual([headline.rung, headline.action.kind, headline.open], ["problem", "copy", { label: "Open Sample chief records", key: task.key }]);
  const live = buildBoardModel([source([book(calm())])], { now: NOW });
  live.projects[0].chiefs = [chief("live")];
  const calmOverview = boardOverview(live), [calmRow] = projectRows({ ...calmOverview, ...pageLists(calmOverview) });
  assert.deepEqual([calmRow.halt, calmRow.chiefs.map(item => item.quietSince)], [null, [null]], "no stopped agent and a live chief: no halt and no quiet time");
});

const chatBoards = () => {
  const raw = projects => buildBoardModel([source(projects)], { now: NOW });
  const old = { ...raw([book(calm())]), stale: true, oldRead: true, diagnostics: [WATCH_ERROR] };
  return {
    behind: [old, /^Not updated: Not updated since \d\d:\d\d \S+\.$/],
    start: [raw([]), "Start: No project yet. Start a chief in a project, and its work shows here."],
    question: [raw([book(appTables(NOW))]), "Needs you · 1 of 2: sample app asks: Can a viewer copy a shared list into their own lists?"],
    problem: [raw([book(calm(), "sample-app-abc123", ["gates: line 3 has 2 cells, not 9"])]), "Problem: The board cannot read sample app, so it cannot say if sample app needs you."],
    moving: [raw([book(calm())]), "All is well: sample app: 1 agent works on Sample shared limits. Nothing needs you."],
    quiet: [raw([book(quiet())]), "All is quiet: Nothing moves and nothing needs you."],
  };
};

test("T1396: the chat board's first line is the page's headline, from the one core function, for each rule that a read model can reach; a pasted board, headline included, is never the chief's own text", () => {
  const boards = chatBoards();
  assert.deepEqual(HEADLINE_RULES.map(rule => rule.rung).filter(rung => !boards[rung]), ["reading"], "only 'reading' has no chat board: the chat board always prints a model that it read");
  for (const [rung, [raw, first]] of Object.entries(boards)) {
    const text = renderBoardText(raw), [line, blank, title] = text.split("\n");
    if (typeof first === "string") assert.equal(line, first, rung); else assert.match(line, first, rung);
    assert.deepEqual([blank, /^sage board · \d\d:\d\d /.test(title)], ["", true], `${rung}: the board's name and time follow the headline`);
    const overview = boardOverview(raw), page = headlineOf({ ...overview, ...pageLists(overview) }, { clock: at => localTime(at).clock });
    assert.equal(page.rung, rung);
    assert.equal(line, `${page.label}: ${page.say}`, `${rung}: the page and the chat board say the same`);
    assert.deepEqual(textProblems(text), [], `${rung}: the message check reads the whole chat board as the board's, not the chief's`);
    assert.deepEqual(textProblems(`${text}\n\nShall I merge it?`).length, 1, `${rung}: the chief's own words after the board are still checked`);
    assert.deepEqual(textProblems(`Shall I merge it?\n\n${text}`).length, 1, `${rung}: F-T1396-11: the chief's own line right before the board is still checked`);
  }
});

test("T1396 project level: the headline of one project reads only that project: its question, problem, work and done tasks, and never Start, also when it is archived", () => {
  const shop = "sample-shop-def456", app = "sample-app-abc123";
  const model = shown([book(appTables(NOW)), book(quiet(), shop)]), all = headlineOf(model);
  assert.equal(all.rung, "question");
  const own = headlineOf(model, { project: shop });
  assert.deepEqual([own.rung, own.label, own.say, own.action, own.then], ["quiet", "All is quiet", "Nothing moves and nothing needs you.", { kind: "done", label: "See the 3 done tasks" }, null], "the question of the other project is not this project's");
  assert.equal(own.more, "3 tasks done in the last 7 days. The last one is Sample pinned bundle.", "its own done tasks of 7 days");
  const asks = headlineOf(model, { project: app });
  assert.deepEqual([asks.rung, asks.say, asks.then], ["question", all.say, all.then], "the project with the question says what All projects says");
  const moving = headlineOf(shown([book(calm()), book(quiet(), shop)]), { project: app });
  assert.deepEqual([moving.rung, moving.say, moving.action], ["moving", "sample app: 1 agent works on Sample shared limits. Nothing needs you.", { kind: "done", label: "See the 3 done tasks" }], "on its own page a project's one action is never to open itself");
  const unread = headlineOf(shown([book(calm(), app, ["gates: line 3 has 2 cells, not 9"]), book(quiet(), shop)]), { project: shop });
  assert.equal(unread.rung, "quiet", "an unread logbook of another project is not this project's problem");
  const archived = headlineOf(shown([{ ...book(quiet(), shop), archived: true }]), { project: shop });
  assert.equal(archived.rung, "quiet", "an archived project's own page reads its own work, never the start steps");
  const stopped = shown([book(stoppedRun())], { chiefs: [chief("quiet")] });
  assert.deepEqual([headlineOf(stopped, { project: app }).rung, headlineOf(stopped, { project: app }).say], [headlineOf(stopped).rung, headlineOf(stopped).say], "a stopped agent of a quiet chief is the project's problem too");
});

test("F-T1396-5: a question with no page, such as a move gate, says where to answer and offers no button that does nothing", () => {
  const model = shown([book(quiet())]);
  const move = { key: "sample-app-abc123/G9", kind: "move", question: "The move gate G9 waits for your answer", more: ["Move the project into one shared logbook? Answer the gate in the chat: the chief puts it to you word for word, with its options and its recommendation."], recommendation: null, gate: null, task: null, milestone: null, project: "sample-app-abc123", askedAt: null };
  const headline = headlineOf({ ...model, needs: [move] });
  assert.deepEqual([headline.rung, headline.say, headline.action], ["question", "sample app: The move gate G9 waits for your answer", null]);
  assert.match(headline.more, /Answer the gate in the chat/);
});

test("F-T1396-8: the stopped headline spells the agent's role one way in the sentence and in its context line", () => {
  const model = shown([book(calm(tables => { tables.runs = tables.runs.map(run => run.id === "R2" ? { ...run, status: "failed", ended: at(0.4) } : run); }))], { chiefs: [chief("quiet")] });
  const headline = headlineOf(model);
  assert.match(headline.say, /the code reviewer agent of/);
  assert.match(headline.more, /^Its code reviewer agent R2 shows/);
});

test("F-T1395-1: a running agent with no flag on a task whose chief may not act still works; only a flagged one leaves the count", () => {
  const held = shown([book(calm(tables => { tables.tasks = tables.tasks.map(task => task.id === "T3" ? { ...task, state: "held" } : task); }))]);
  assert.equal(held.tasks.find(task => task.id === "T3").chiefMayAct, false);
  const headline = headlineOf(held);
  assert.deepEqual([headline.rung, headline.say], ["moving", "sample app: 1 agent works on Sample shared limits. Nothing needs you."]);
});

test("F-T1395-8: an unread logbook takes the big sentence before the board's own problem, because it names what the board cannot see", () => {
  const model = shown([book(calm(), "sample-app-abc123", ["gates: line 3 has 2 cells, not 9"])]);
  const headline = headlineOf({ ...model, boardProblems: [WATCH_ERROR.message] });
  assert.deepEqual([headline.rung, headline.say], ["problem", "The board cannot read sample app, so it cannot say if sample app needs you."]);
  const board = headlineOf({ ...shown([book(calm())]), boardProblems: [WATCH_ERROR.message] });
  assert.deepEqual([board.rung, board.say], ["problem", "The board may be out of date, so it cannot say for sure what needs you."], "with no unread logbook, the board's own problem takes it");
});

test("F-T1395-11: a project row keeps a quiet chief and an ended chief that still holds a task, and folds an ended chief that holds none", () => {
  const rowOf = chiefs => projectRows(shown([book(calm())], { chiefs }))[0];
  const ended = { ...chief("stopped"), key: `${LOGBOOK}/C2`, id: "C2" }, done = { ...ended, key: `${LOGBOOK}/C3`, id: "C3", tasks: 0 };
  const row = rowOf([chief("quiet"), ended, done]);
  assert.deepEqual(row.chiefs.map(item => [item.id, item.mark, item.tasks]), [["C1", "quiet", 1], ["C2", "ended", 1]]);
  assert.equal(row.folded, 1);
});

test("F-T1395-13: only the board's own diagnostics are board problems; a source with the id board is a source like any other", () => {
  const damaged = book(calm(), "sample-app-abc123", ["gates: line 3 has 2 cells, not 9"]);
  const raw = buildBoardModel([{ ...source([damaged]), id: "board", label: "board" }], { now: NOW });
  assert.ok(raw.diagnostics.some(item => item.source === "board"), "the source's diagnostic carries its id");
  assert.deepEqual(boardOverview(raw).boardProblems, []);
  assert.deepEqual(boardOverview({ ...raw, diagnostics: [WATCH_ERROR] }).boardProblems, [WATCH_ERROR.message]);
});
