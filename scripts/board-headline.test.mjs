import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { WATCH_ERROR } from "../packages/sage-board/server.mjs";
import { buildBoardModel } from "../packages/sage-core/board-model.mjs";
import { readBoardSources } from "../packages/sage-core/board-reader.mjs";
import { boardOverview, taskPanel } from "../packages/sage-core/board-overview.mjs";
import { applyDelta, headlineOf, missingOf, modelDelta, modelParts, nowOf } from "../packages/sage-core/board-page.mjs";
import { renderBoardText } from "../packages/sage-core/board-render.mjs";
import { textProblems } from "../packages/sage-core/message-checks.mjs";
import { TABLES } from "../packages/sage-core/logbook-fields.mjs";
import { PHRASES } from "../packages/sage-core/mode-policy.mjs";
import { NEXT } from "../packages/sage-core/routes.mjs";
import { HEADLINE_LABELS, NEEDS, START_PHRASE, needRow, nextStep, oldReadWords, questionText, taskWord } from "../packages/sage-core/state-words.mjs";
import { appTables } from "./fixtures/board-app.mjs";

const NOW = "2026-11-13T12:00:00.000Z", LOGBOOK = "claude/sample-app-abc123";
const at = hours => new Date(Date.parse(NOW) - hours * 3_600_000).toISOString();
const book = (tables, name = "sample-app-abc123", diagnostics = []) => ({ key: `claude/${name}`, source: "claude", name, checkout: `/sample/${name}`, displayName: name.replace(/-[0-9a-f]{6}$/, "").replace(/-/g, " "), diagnostics, warnings: [], tables, observations: { version: 1, records: [] } });
const source = projects => ({ id: "claude", label: "claude", provider: null, config: {}, diagnostics: [], hooks: { present: false, slots: [], helpers: [], problem: null }, projects });
function shown(projects, { chiefs = [], extra = {} } = {}) {
  const raw = buildBoardModel([source(projects)], { now: NOW });
  if (chiefs.length) raw.projects[0].chiefs = chiefs;
  return { ...boardOverview(raw), ...extra };
}
const ALL_IS_WELL = ["moving", "quiet"];
const clock = when => `clock ${when}`;
const rungOf = label => Object.entries(HEADLINE_LABELS).find(([, words]) => label.split(" · ")[0] === words)[0];
const headline = model => { const { label, say } = headlineOf(model, clock); return { rung: rungOf(label), label, say }; };
const page = (model, project = null) => nowOf(model, { project, now: Date.parse(model.at), clock });
const problem = model => page(model).problems[0];
const kindOf = (model, id) => page(model).rows.find(row => row.key.endsWith(`/${id}`))?.kind ?? null;
const hasProblem = model => page(model).projects[0].problem;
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

test("T1374 start, T1631: with no project, or with each project archived, the board says how to start, and the phrase to copy turns sage mode on", () => {
  const empty = shown([]), archived = shown([{ ...book(quiet()), archived: true }]);
  assert.deepEqual(headline(empty), { rung: "start", label: "Start", say: "No project yet. Start a chief in a project, and its work shows here." });
  assert.deepEqual([headline(archived).rung, headline(archived).say], ["start", "Every project is archived. Start a chief in a project, and its work shows here."]);
  assert.deepEqual([empty, archived, shown([book(calm())])].map(model => page(model).start), [true, true, false]);
  assert.equal(PHRASES[START_PHRASE]?.sage, true, "the copied text is the core phrase that turns sage mode on, so the two cannot drift apart");
});

test("T1374 question: a design approval and a merge name the task", () => {
  const design = shown([book(calm(tables => { tables.tasks = tables.tasks.map(task => task.id === "T30" ? { ...task, state: "awaiting-you" } : task); }))]);
  assert.equal(headline(design).say, "sample app asks: Approve the design of Sample crash reports?");
  const merge = { key: `${LOGBOOK}/T3/merge/0`, kind: "merge", question: "Autopilot is off, so it waits for your merge.", more: [], recommendation: null, gate: null, project: "sample-app-abc123", task: { key: `${LOGBOOK}/T3`, name: "Sample shared limits" }, askedAt: null };
  assert.equal(headline({ ...shown([book(calm())]), needs: [merge] }).say, "sample app asks: Merge Sample shared limits into main?");
});

test("T1374 problem: an unread logbook takes the headline and says that the board cannot tell", () => {
  const model = shown([book(calm(), "sample-app-abc123", ["gates: line 3 has 2 cells, not 9"])]);
  assert.deepEqual([headline(model).rung, headline(model).say], ["problem", "The board cannot say if sample app needs you."]);
});

test("T1374 all is well: with one project the headline names it, its agents and the task that moves; with more, it counts them", () => {
  assert.deepEqual(headline(shown([book(calm())])), { rung: "moving", label: "All is well", say: "sample app: 1 agent works on Sample shared limits. Nothing needs you." });
  assert.equal(headline(shown([book(calm()), book(calm(), "sample-shop-def456")])).say, "Nothing needs you. 2 agents work on 2 tasks in 2 projects.");
});

test("T1374 C6, F-T1374-19: an agent that stops while its chief is quiet, stopped or unknown is a problem; its request to copy has no mode or autopilot phrase", () => {
  for (const [session, who] of [["quiet", "nobody has started it again"], ["stopped", "nobody has started it again"], [null, "the board cannot tell if anyone starts it again"]]) {
    const model = shown([book(stoppedRun())], { chiefs: [chief(session)] }), { more, copy } = problem(model), [row] = page(model).rows;
    assert.deepEqual([headline(model).rung, headline(model).say], ["problem", "sample app: Sample chief records stopped."]);
    assert.equal(more, `Its agent failed at clock ${at(1)}, and ${who}.`);
    assert.match(copy, /^In sample app, the agent run R1 \(designer\) of task T2 "Sample chief records" stopped\./);
    for (const phrase of [...Object.keys(PHRASES), "sage mode", "autopilot"]) assert.ok(!copy.toLowerCase().includes(phrase), `the request names no phrase: ${phrase}`);
    assert.deepEqual([row.name, row.kind, row.text, hasProblem(model)], ["Sample chief records", "problem", `stopped clock ${at(1)}`, true], "the problem is the first row, with the time that the agent stopped");
  }
});

test("F-T1374-62: a repair whose chief is not live is a problem, like a stopped agent; a repair whose chief is live stays the chief's", () => {
  const repairIn = (session, holder = "C1") => {
    const model = shown([book(quiet())], { chiefs: [chief(session)] }), task = model.tasks.find(item => item.id === "T3");
    const held = { ...task, chief: holder && { id: holder, provider: "Claude", stopped: session === "stopped", waits: false }, repairs: [{ kind: "qa-fail", text: "QA failed." }] };
    return { ...model, tasks: model.tasks.map(item => item === task ? held : item) };
  };
  for (const kept of [repairIn("live"), repairIn("live", null)]) assert.deepEqual([headline(kept).rung, kindOf(kept, "T3"), hasProblem(kept)], ["quiet", "still", false]);
  assert.equal(headline(repairIn("stopped", null)).rung, "problem", "with no holder, the chiefs of its logbook decide, as for a stopped agent");
  for (const [session, who] of [["stopped", "nobody repairs it now"], ["quiet", "nobody repairs it now"], [null, "the board cannot tell if anyone repairs it"]]) {
    const model = repairIn(session), { more, copy } = problem(model);
    assert.deepEqual([headline(model).rung, headline(model).say], ["problem", "sample app: Sample shared limits waits for a repair."]);
    assert.equal(more, `Its last test failed, and ${who}.`);
    assert.equal(copy, `In sample app, task T3 "Sample shared limits" waits for a repair, and ${session === null ? "the board cannot tell if its chief is live" : "its chief is not live"}. Look at the task, then repair it, or tell me why it cannot go on.`, "F-T1395-5: the request claims no more than the board knows");
    assert.deepEqual([kindOf(model, "T3"), page(model).rows[0].text, hasProblem(model)], ["problem", "waits for a repair", true]);
  }
});

const REPAIRS = {
  "qa-fail": { state: "reviewing", ledger: ["checks-pass", "qa-fail"], words: "Its last test failed" },
  "checks-fail": { state: "reviewing", ledger: ["checks-fail"], words: "Its automatic checks failed" },
  "merge-refused": { state: "verified", ledger: ["checks-pass", "review-clean", "qa-pass"], words: "The merge check refused it", landing: () => ({ ok: false, reason: "T1 refused." }) },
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
  const model = boardOverview(raw);
  return { problems: raw.tasks[0].problems.map(item => item.kind), ...headline(model), model, marked: hasProblem(model) };
}

test("F-T1374-76/77: a failed check, QA or merge asks for a new start when no live chief holds the task", () => {
  for (const [kind, { words }] of Object.entries(REPAIRS)) for (const shared of [true, false]) {
    const stopped = repairBoard(kind, "stopped", shared), live = repairBoard(kind, "live", shared);
    assert.ok(stopped.problems.includes(kind));
    assert.deepEqual([stopped.rung, stopped.marked, live.rung, live.marked], ["problem", true, "quiet", false], kind);
    assert.equal(problem(stopped.model).more, `${words}, and nobody repairs it now.`);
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
      assert.deepEqual([board.rung, board.say, board.marked], ["quiet", "Nothing moves and nothing needs you.", false], `${name}, ${why}`);
    }
    const open = repairBoard(kind, session, shared, asked);
    assert.deepEqual([open.rung, open.say, open.marked], ["question", "sample app asks: T1 is held after 3 rounds. What now?", false], `held before the owner answers, ${why}: the gate is the one item`);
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
  const { ledger = [], runs = [], gates = [], decisions = [], landing, lead, stopped, repair } = ITEMS[kind] ?? kind, base = tempDir("sage-board-matrix-");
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
    const raw = buildBoardModel(read, { now: NOW, landing }), model = boardOverview(raw);
    const card = model.tasks.find(item => item.key === `${copy !== "own" ? `claude/${MATRIX_FOLDER}` : `shared/${MATRIX_FOLDER}`}/T1`);
    const shows = repair ? card.repairs.some(item => item.kind === kind) : model.agents.flatMap(item => item.runs).some(run => run.task.key === card.key && run.id === "R1" && run.look);
    return { model, raw, card, shows, ...headline(model), marked: hasProblem(model) };
  } finally { rmSync(base, { recursive: true, force: true }); }
}

const ENDED_STATES = ["merged", "concluded", "abandoned"];
const SHOWN = {
  "qa-fail": state => state !== "repairing", "checks-fail": state => state !== "repairing", "merge-refused": state => ["verified", "pr-ready"].includes(state),
  "failed run": (state, copy) => copy === "own" && !ENDED_STATES.includes(state), "stopped run": (state, copy) => copy === "own", "flagged run": (state, copy) => copy === "own",
};

test("F-T1374-84, F-T1374-88, owner G438, G439: every task state, kind of item, chief session and copy (its own task, or the old copy of a moved task), each written to disk and read by the board's reader: the card shows the item where the board's rules say, and the item is a problem of Now only when the chief may act on its task", () => {
  const failures = [];
  let cases = 0;
  for (const copy of ["own", "moved"]) for (const state of TASK_STATES) for (const session of ["live", "ended"]) for (const kind of Object.keys(ITEMS).filter(name => name !== "none")) {
    cases++;
    const board = matrixBoard(state, kind, session, copy), acts = copy === "own" && !CHIEF_MAY_NOT_ACT.includes(state), counted = SHOWN[kind](state, copy) && acts;
    const amber = kind === "flagged run" && session === "live", works = kind === "stopped run" || amber && counted;
    const asked = board.model.needs.some(need => needRow(need).rung === "question"), bad = counted && session === "ended" && !amber;
    const want = { rung: asked ? "question" : bad ? "problem" : works ? "moving" : "quiet", problems: bad ? 1 : 0, marked: bad, shows: SHOWN[kind](state, copy), acts, oldAsks: 0 };
    const got = { rung: board.rung, problems: page(board.model).problems.length, marked: board.marked, shows: board.shows, acts: board.card.chiefMayAct, oldAsks: copy === "moved" ? board.model.needs.length : 0 };
    if (JSON.stringify(got) !== JSON.stringify(want)) failures.push(`${copy} x ${state} x ${kind} x ${session}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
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
    const asks = liveState === "awaiting-you" ? 1 : 0, { model, raw, rung } = matrixBoard(state, cycle, session, "moved", liveState), chat = renderBoardText(raw);
    const old = raw.tasks.find(task => task.key === OLD), loop = [old.loop.now.text, old.loop.next, ...old.loop.steps.map(step => step.detail)].join(" ");
    const got = { needs: model.needs.map(need => need.task?.key), rows: raw.needsOwner.map(task => task.key), counts: [raw.counts.needsOwner, raw.projects[0].needsOwner, model.projects[0].needs], project: page(model).projects[0].questions,
      oldRow: model.tasks.find(task => task.key === OLD).needsYou, asked: rung === "question", merge: /merge check is not checked/.test(chat), design: chat.match(/design waits for your answer/g)?.length ?? 0,
      oldReasons: old.reasons.length, oldWord: model.tasks.find(task => task.key === OLD).word, oldNeedStep: old.loop.now.needs || old.loop.steps.some(step => step.status === "need"), oldAsksInLoop: /your answer|waits for you|question above/i.test(loop),
      liveWord: model.tasks.find(task => task.key === LIVE).word, oldTexts: Object.entries(ownerTextsAsTheAppReadsThem(model, raw, OLD)).filter(([, text]) => !toldMoved(text)) };
    const want = { needs: asks ? [LIVE] : [], rows: asks ? [LIVE] : [], counts: [asks, asks, asks], project: asks, oldRow: false, asked: !!asks, merge: false, design: asks,
      oldReasons: 0, oldWord: "in progress", oldNeedStep: false, oldAsksInLoop: false, liveWord: asks ? "needs you" : "in progress", oldTexts: [] };
    if (JSON.stringify(got) !== JSON.stringify(want)) failures.push(`old copy ${state}, chief ${session}, live copy ${liveState}: got ${JSON.stringify(got)}`);
  }
  assert.deepEqual(failures, [], `${failures.length} of ${STATES.length * 4} cases:\n${failures.join("\n")}`);
});

test("T1393, R1077: an open question on a task of a live logbook asks the owner as on main, also when the task is merged or concluded; an abandoned task's row is done, so it does not ask", () => {
  const gates = [{ id: "G1", task: "T1", question: "Ship the sample change?", options: "ship|wait", recommendation: "ship", default: "", answer: "", at: at(1) }];
  for (const state of [...ENDED_STATES, "building"]) {
    const { model, raw, rung, card } = matrixBoard(state, { gates, decisions: [{ at: at(0.5), task: "T1", decision: `state ${state}`, why: "" }] }, "live"), asks = state !== "abandoned";
    assert.ok(raw.tasks.find(task => task.key === card.key).visible, `${state}: the board shows the task, so a need on it would show too`);
    assert.deepEqual([model.needs.map(need => need.question), raw.counts.needsOwner, rung === "question"], [asks ? ["Ship the sample change?"] : [], asks ? 1 : 0, asks], state);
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

test("F-T1374-88, owner G439: a delta carries the task row's flag, so the page that applies it says the same as a full read", () => {
  const before = matrixBoard("building", "checks-fail", "ended").model, after = matrixBoard("held", "checks-fail", "ended").model;
  const applied = applyDelta(before, JSON.parse(modelDelta(modelParts(before), modelParts(after), { from: 1, at: after.at }).text));
  assert.deepEqual([headline(before).rung, headline(applied), page(applied)], ["problem", headline(after), page(after)]);
});

test("T1374 C2: no current read is never all is well: a stale read, an old read and an unread logbook each say what the board does not know", () => {
  const model = shown([book(calm())]);
  assert.ok(ALL_IS_WELL.includes(headline(model).rung), "the same model, live and read, is all is well");
  const stale = headline({ ...model, stale: true, problems: ["File watching is unavailable."], boardProblems: ["File watching is unavailable."] });
  assert.deepEqual([stale.rung, stale.say], ["problem", "The board cannot say for sure what needs you."], "F-T1374-20: the board still reads; it cannot watch");
  const old = headline({ ...model, stale: true, oldRead: { projects: ["sample app"], why: "read" } });
  assert.deepEqual([old.rung, old.say], ["behind", `Not updated since clock ${model.at}.`]);
  const unread = headline({ ...model, projects: model.projects.map(project => ({ ...project, unread: [{ logbook: "Claude", tables: ["runs"] }] })) });
  assert.deepEqual([unread.rung, unread.say], ["problem", "The board cannot say if sample app needs you."]);
});

test("T1374 C3: each kind of need that the board model makes has one row, with its rung", () => {
  const code = readFileSync(new URL("../packages/sage-core/board-model.mjs", import.meta.url), "utf8");
  const made = new Set([...code.matchAll(/\bkind: "([a-z-]+)"/g), ...code.matchAll(/\bitem\("([a-z-]+)"/g)].map(match => match[1]).filter(Boolean));
  for (const kind of ["merge-refused", "merge-check", "checks-fail", "qa-fail"]) made.add(kind);
  assert.ok(made.size >= 19, `the scan finds the model's kinds: ${[...made]}`);
  for (const kind of made) {
    assert.ok(NEEDS[kind], `the need kind ${kind} has a row`);
    assert.ok(["question", "problem", "chief"].includes(NEEDS[kind].rung), kind);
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
  return boardOverview(raw);
}

test("F-T1374-1: a running agent with an amber 'Look at it' flag is not a stopped agent; a red 'Stopped without a report' one is", () => {
  for (const session of [null, "live"]) {
    const model = seen(readAt(later(), "2026-11-14T13:00:00.000Z"), [chief(session)]);
    assert.deepEqual(model.agents.flatMap(item => item.runs).filter(run => run.look).map(run => [run.status, run.flag.level]), [["running", "amber"]], "the sample has one running run with an amber flag");
    assert.deepEqual([headline(model).rung, hasProblem(model)], ["moving", false], String(session));
  }
  const lost = redFlag(seen(readAt(later(), "2026-11-14T13:00:00.000Z"), [chief("stopped")]), ["R2"]);
  assert.deepEqual([headline(lost).rung, headline(lost).say], ["problem", "sample app: Sample shared limits stopped."]);
  assert.equal(problem(lost).more, "Its agent ended with no report, and nobody has started it again.");
});

const SHARED = "shared/sample-app-abc123";

function handoff(owner, sessions) {
  const tables = stoppedRun();
  tables.tasks.find(task => task.id === "T2").chief = owner;
  const project = { ...book(tables), key: SHARED, source: "shared", shared: true, chiefs: [{ id: "C1", provider: "claude" }, { id: "C2", provider: "codex" }] };
  const raw = buildBoardModel([{ ...source([project]), id: "shared", label: "shared", shared: true }], { now: NOW });
  return seen(raw, sessions.map(([id, session]) => ({ key: `${SHARED}/${id}`, id, provider: "claude", session, reason: session === "stopped" ? "ended" : null, tasks: 1, heartbeat: at(1), endedAt: at(0.5) })));
}

test("F-T1374-13: after a move to another chief, the chief that holds the task now decides if a live chief starts a stopped agent again", () => {
  const taken = handoff("C2", [["C1", "stopped"], ["C2", "live"]]);
  assert.equal(taken.tasks.find(task => task.id === "T2").chief.id, "C2", "C2 holds T2; the failed run R1 is C1's");
  assert.deepEqual([headline(taken).rung, hasProblem(taken), kindOf(taken, "T2")], ["moving", false, "still"]);
  const gone = handoff("C2", [["C1", "live"], ["C2", "stopped"]]);
  assert.equal(headline(gone).rung, "problem", "C1 is live, but C2 holds the task and C2 stopped");
  assert.match(problem(gone).more, /nobody has started it again\.$/);
  assert.equal(headline(handoff("", [["C1", "stopped"], ["C2", "live"]])).rung, "moving", "a task that no chief holds goes on with any live chief of its logbook");
});

test("F-T1374-12: a diagnostic of an archived project never makes a problem; the board's own read problem still does", () => {
  const damaged = book(calm(), "sample-old-aaa111", ["gates: line 3 has 2 cells, not 9"]), model = shown([book(calm()), { ...damaged, archived: true }]);
  assert.deepEqual(model.projects.map(project => [project.name, project.archived]), [["sample app", false], ["sample old", true]]);
  assert.equal(headline(model).rung, "moving");
  assert.equal(headline({ ...model, boardProblems: ["File watching is unavailable; the displayed board may be stale."] }).say, "The board cannot say for sure what needs you.");
  assert.equal(headline(shown([book(calm()), damaged])).say, "The board cannot say if sample old needs you.", "a live project's unread logbook names the project");
});

test("F-T1374-5, F-T1374-14: a diagnostic that leaves the logbook readable (artifact, observations, checkout) does not make the project unread", () => {
  for (const message of ["artifact A1: artifact digest does not match", "observations: EACCES", "checkout: EACCES"]) {
    const model = shown([book(calm(), "sample-app-abc123", [message])]);
    assert.equal(model.projects[0].problem !== null, true, "the project keeps its diagnostic");
    assert.deepEqual([headline(model).rung, hasProblem(model)], ["moving", false], message);
  }
});

test("F-T1374-15: an unreadable config file alone is not an unread logbook", () => {
  const model = boardOverview(buildBoardModel([{ ...source([book(calm())]), diagnostics: ["config: EACCES"] }], { now: NOW }));
  assert.deepEqual([model.problems, headline(model).rung], [["its config file has no read permission"], "moving"]);
});

test("T1374 start (found in round 1): a board with no project because its read failed says that it cannot read, never how to start", () => {
  const model = { ...shown([]), stale: true, problems: ["The board snapshot is unavailable."], boardProblems: ["The board snapshot is unavailable."] };
  assert.deepEqual([headline(model).rung, headline(model).say, page(model).start], ["problem", "The board cannot say what needs you.", false]);
});

test("F-T1374-10, F-T1395-25: the label counts the questions, and Now has them by age", () => {
  const tables = appTables(NOW);
  tables.gates.push({ ...tables.gates.find(gate => gate.id === "G4"), id: "G9", question: "A third question?", at: at(1) });
  const model = shown([book(tables)]);
  assert.equal(headline(model).label, "Needs you · 1 of 3");
  assert.deepEqual(page(model).questions.map(({ need }) => need.gate), ["G4", "G9", "G5"]);
  assert.equal(headline({ ...model, needs: model.needs.slice(0, 1) }).label, "Needs you", "F-T1374-30: one question has no 1 of 1");
});

test("F-T1374-18: a question with no text gives a fixed sentence that names the project", () => {
  for (const question of ["", undefined]) {
    const need = { key: "sample/x", kind: "gate", question, more: [], project: "sample-app-abc123", task: null };
    assert.equal(headline({ ...shown([book(calm())]), needs: [need] }).say, "sample app has a question for you.", String(question));
  }
});

const redFlag = (model, ids) => ({ ...model, agents: model.agents.map(item => ({ ...item, runs: item.runs.map(run => ids.includes(run.id) ? { ...run, look: true, flag: { level: "red", text: "Stopped without a report" } } : run) })) });

test("F-T1374-24, F-T1374-34: a running agent with the red flag 'Stopped without a report' is never an agent that works", () => {
  const read = session => redFlag(seen(readAt(later(), "2026-11-14T13:00:00.000Z"), [chief(session)]), ["R2"]), only = read("live");
  assert.deepEqual(only.agents.flatMap(item => item.runs).filter(run => run.status === "running").map(run => run.id), ["R2"], "R2 is the only running run");
  assert.deepEqual([headline(only).say, kindOf(only, "T3"), page(only).moving], ["Nothing moves and nothing needs you.", "still", 0]);
  assert.deepEqual([headline(read("stopped")).rung, kindOf(read("stopped"), "T3")], ["problem", "problem"]);
  const helped = redFlag(seen(readAt(later(edit => edit.runs.push(running("R60", "T3"))), "2026-11-14T13:00:00.000Z"), [chief("stopped")]), ["R2"]);
  assert.deepEqual([kindOf(helped, "T3"), page(helped).moving], ["problem", 1], "F-T1631-63: a task with a problem still moves while another agent works on it");
});

const running = (id, task) => ({ id, task, role: "implementer", round: "0", candidate: "", branch: "", status: "running", tokens: "", report: "", started: "2026-11-14T12:50:00.000Z", ended: "", chief: "C1" });

test("F-T1374-31: the sentence and the count of Now count only the tasks that have a working agent, so one agent never works on several tasks", () => {
  const model = seen(readAt(later(edit => edit.runs.push(running("R60", "T2"), running("R61", "T4"))), "2026-11-14T13:00:00.000Z"), [chief("live")]), one = redFlag(model, ["R2", "R61"]);
  assert.deepEqual([headline(model).say, page(model).moving], ["sample app: 3 agents work on Sample chief records and 2 more tasks. Nothing needs you.", 3]);
  assert.deepEqual([headline(one).say, page(one).moving], ["sample app: 1 agent works on Sample chief records. Nothing needs you.", 1]);
});

test("F-T1374-19: when a shared logbook's chiefs file cannot be read, the board says that it cannot tell if a chief starts a failed agent again", () => {
  const tables = calm(edit => { edit.tasks = edit.tasks.map(task => task.id === "T2" ? { ...task, chief: "C1" } : task); edit.runs = edit.runs.map(run => run.id === "R1" ? { ...run, status: "failed", chief: "C1" } : run); });
  const project = { ...book(tables, "sample-app-abc123", ["chiefs: EACCES"]), key: SHARED, source: "shared", shared: true, chiefs: null, chiefLive: {}, chiefNames: {} };
  const model = seen(buildBoardModel([{ ...source([project]), id: "shared", label: "shared", shared: true }], { now: NOW }));
  assert.deepEqual([model.chiefs, headline(model).say], [[], "sample app: Sample chief records stopped."]);
  assert.match(problem(model).more, /, and the board cannot tell if anyone starts it again\.$/);
});

test("F-T1374-28, F-T1374-29: a folder that cannot be read takes the headline; a logbook too large to read asks the chief to raise the limit", () => {
  const folder = { key: "claude/source", kind: "source", question: "The Claude logbooks cannot be read", more: ["Its folder has no read permission."], project: null, task: null, askedAt: null };
  assert.equal(headline({ ...shown([book(calm())]), needs: [folder] }).say, "The board cannot say what needs you.");
  const [{ copy }] = missingOf(shown([{ ...book(calm()), overLimit: [{ name: "proof.txt", size: 1048576 }] }]));
  assert.match(copy, /^The logbook of sample app is larger than the board's read limit/);
  assert.ok(!/Repair the logbook/.test(copy), copy);
});

test("F-T1374-42, F-T1395-16, F-T1374-41: an old read says why it is old and when the board tries again", () => {
  const raw = buildBoardModel([source([book(calm())])], { now: NOW }), old = diagnostics => oldReadWords(seen({ ...raw, stale: true, oldRead: true, diagnostics }).oldRead);
  assert.equal(old([WATCH_ERROR]), "The board cannot see changes of the logbooks now. A new question may not show yet. If this stays, stop the board and type show board in a chief's chat.",
    "the server keeps a watch error until a folder that it still watches changes, so the words never say that it tries again by itself");
  assert.match(old([{ source: "board", message: "The board snapshot is unavailable." }]), /^The board cannot read the logbooks now\./);
  assert.match(old([WATCH_ERROR, { source: "claude", project: LOGBOOK, message: "runs: line 3 has 2 cells, not 9" }]), /^The board cannot read sample app now\./);
  assert.equal(oldReadWords(seen({ ...raw, stale: false, oldRead: "changing", changing: [{ project: "sample app", at: raw.at }] }).oldRead), "sample app changed during each new read. A new question may not show yet. The board tries again by itself.");
});

test("F-T1374-47: a merge check, a review that waits and a chief that may have stopped name the task once, with no second label", () => {
  const model = shown([book(calm())]), task = { key: `${LOGBOOK}/T3`, name: "Sample shared limits" };
  const need = (kind, question) => ({ key: `${task.key}/${kind}/0`, kind, question, more: [], project: "sample-app-abc123", task, askedAt: null });
  const says = [
    ["merge-check", "The merge check is not checked on abc1234, because this board cannot run it.", "sample app: Merge Sample shared limits into main? The board has not checked it."],
    ["review-wait", "The PR has inferred provider work and waits for review.", "sample app: Sample shared limits needs your review of its pull request."],
    ["chief-unknown", "The owning chief, Claude · C1, may have stopped: R2 shows no change for over 24 h.", "sample app: Sample shared limits may have stopped."],
  ];
  for (const [kind, question, say] of says) assert.equal(headline({ ...model, needs: [need(kind, question)] }).say, say, kind);
  const unknown = problem({ ...model, needs: [need("chief-unknown", says[2][1])] });
  assert.equal(unknown.more, "Its agent shows no change for over a day.");
  assert.match(unknown.copy, /may have stopped\. The owning chief, Claude · C1, may have stopped: R2 shows no change/, "the request for the chief keeps the chief's name and the run");
});

test("F-T1395-7: a question or a running agent on a task id that tasks.tsv does not have is a problem of its project, never dropped", () => {
  const gate = { id: "G77", task: "T99", question: "Sample: keep the old list?", options: "A: yes|B: no", recommendation: "A: yes", default: "", answer: "", at: at(1) };
  const model = shown([book(calm(tables => { tables.gates.push(gate); tables.runs.push(running("R77", "T99")); }))]);
  assert.deepEqual(page(model).problems.map(({ need }) => need.question), ["The question G77 is on T99, which is not in the logbook", "The agent run R77 works on T99, which is not in the logbook"]);
  assert.deepEqual([headline(model).rung, headline(model).say, hasProblem(model)], ["problem", "sample app: A task is missing from the logbook.", true]);
  assert.match(page(model).problems[1].copy, /^In sample app: The agent run R77 works on T99, which is not in the logbook\. Repair the logbook/);
  assert.equal(problem(model).more, "Sample: keep the old list? The board cannot show it with its task. Answer it in the chief's chat, and ask the chief to repair the logbook.");
  assert.equal(page(shown([book(calm(tables => tables.gates.push({ ...gate, answer: "A: yes" })))])).problems.length, 0, "an answered question on an unknown task needs nothing");
});

const chatBoards = () => {
  const raw = projects => buildBoardModel([source(projects)], { now: NOW });
  const old = { ...raw([book(calm())]), stale: true, oldRead: true, diagnostics: [WATCH_ERROR] };
  return {
    behind: [old, /^Not updated: Not updated since \d\d:\d\d \S+\.$/],
    start: [raw([]), /^Start: No project yet\. Start a chief in a project, and its work shows here\.$/],
    question: [raw([book(appTables(NOW))]), /^Needs you · 1 of 2: sample app asks: Can a viewer copy a shared list into their own lists\?$/],
    problem: [raw([book(calm(), "sample-app-abc123", ["gates: line 3 has 2 cells, not 9"])]), /^Problem: The board cannot say if sample app needs you\.$/],
    moving: [raw([book(calm())]), /^All is well: sample app: 1 agent works on Sample shared limits\. Nothing needs you\.$/],
    quiet: [raw([book(quiet())]), /^All is quiet: Nothing moves and nothing needs you\.$/],
  };
};

test("T1396, F-T1396-11, F-T1398-7: the chat board's first line is the headline, for each rule; a pasted board, headline included, is never the chief's own text, and the chief's own line right before the board's name is", () => {
  const boards = chatBoards();
  assert.deepEqual(Object.keys(boards), Object.keys(HEADLINE_LABELS));
  for (const [rung, [raw, first]] of Object.entries(boards)) {
    const text = renderBoardText(raw), [line, blank, ...rest] = text.split("\n"), named = rest.join("\n");
    assert.match(line, first, rung);
    assert.deepEqual([blank, /^sage board · \d\d:\d\d /.test(rest[0]), headline(boardOverview(raw)).rung], ["", true, rung], `${rung}: the board's name and time follow the headline`);
    assert.deepEqual(textProblems(text), [], `${rung}: the message check reads the whole chat board as the board's, not the chief's`);
    assert.equal(textProblems(`${text}\n\nShall I merge it?`).length, 1, `${rung}: the chief's own words after the board are still checked`);
    assert.equal(textProblems(`Shall I merge it?\n\n${named}`).length, 1, `${rung}: only a headline before the board's name belongs to the board`);
  }
});

test("F-T1396-5, F-T1631-1: each question that the board cannot answer says where to answer, and one with its answers does not", () => {
  const model = shown([book(calm(tables => { tables.gates.push({ id: "G9", task: "", question: "move · plan 0a1b2c3d", options: "move|not now", recommendation: "move", default: "", answer: "", at: at(1) }); }))]);
  const { need } = page(model).questions.find(item => item.need.kind === "move");
  assert.deepEqual([need.question, need.more, nextStep(need)], ["Move the project into one shared logbook?", [], "Answer in the chief's chat."]);
  for (const [kind, { rung }] of Object.entries(NEEDS)) if (rung === "question") assert.match(nextStep({ kind, gate: null }), /in (?:the chief's|its) chat/, kind);
  assert.equal(nextStep({ kind: "gate", gate: "G1", options: [] }), "Answer in the chief's chat.");
  assert.equal(nextStep({ kind: "gate", gate: "G1", options: ["yes", "no"] }), null);
});

const LARGE = 40 * 1048576;
const unreadBook = (table, how, edit) => {
  const tables = calm(edit);
  if (how === "damaged") return book(tables, "sample-app-abc123", [`${table}: line 3 has 2 cells, not 9`]);
  delete tables[table];
  return { ...book(tables), overLimit: [{ name: `${table}.tsv`, size: LARGE }] };
};
const LEAVES_OUT = { tasks: "its tasks", runs: "its agents", findings: "the findings", ledger: "the review results", gates: "the questions", decisions: "the done times and decisions of its tasks", milestones: "the milestones" };

test("T1631 the note, F-T1631-17: for each table, damaged or over the read limit, one note names the project, what the page leaves out and the request for the chief, and Now says it nowhere else", () => {
  for (const [table, words] of Object.entries(LEAVES_OUT)) for (const how of ["damaged", "too large"]) {
    const model = shown([unreadBook(table, how), book(calm(), "sample-shop-def456")]), now = page(model), at = `${table}, ${how}`, [{ copy, ...note }, ...more] = missingOf(model);
    assert.deepEqual([note, more], [{ head: "The board cannot read all of sample app.", text: `This page leaves out ${words}.` }, []], at);
    assert.deepEqual(missingOf(model, model.projects.find(item => item.name === "sample shop")), [], `${at}: a page of another project has no note`);
    assert.match(copy, how === "damaged" ? /Repair the logbook/ : /raises the limit/, at);
    assert.deepEqual([now.problems.filter(item => item.kind !== "run"), now.blind], [[], table !== "decisions"], `${at}: Now never says that nothing needs you when it cannot know`);
    assert.doesNotMatch(now.rows.filter(row => row.kind !== "still").map(row => row.text).join(), /no agent|cannot see/, at);
  }
});

test("T1631 the note: a readable board has none, and it says when the board itself or a whole folder cannot be read", () => {
  const model = shown([book(calm())]), folder = { key: "source/claude", kind: "source", question: "The Claude logbooks cannot be read", more: [], project: null, task: null };
  assert.deepEqual(missingOf(model), []);
  assert.deepEqual(missingOf({ ...model, boardProblems: [WATCH_ERROR.message] }).map(({ head }) => head), ["The board may be out of date."]);
  assert.deepEqual(missingOf({ ...shown([]), boardProblems: ["The board snapshot is unavailable."] }).map(({ head }) => head), ["The board cannot read the logbooks."]);
  assert.deepEqual(missingOf({ ...model, needs: [folder] }), [{ head: "The Claude logbooks cannot be read.", text: "This page leaves out their projects. Check that the board can read the folder." }]);
  assert.deepEqual(missingOf(shown([book(calm(), "sample-app-abc123", ["chiefs: EACCES"])])), [{ head: "The board cannot read all of sample app.", text: "Its chiefs file has no read permission.", copy: "The board cannot read the logbook of sample app. Repair the logbook, then tell me what you changed." }]);
});

test("T1631 owner words: no kind of problem on Now names a role, a run, a live chief or a quiet one, and none says a fact twice", () => {
  const stoppedBy = session => shown([book(stoppedRun())], { chiefs: [chief(session)] }), task = { key: `${LOGBOOK}/T3`, id: "T3", name: "Sample shared limits" };
  const need = (kind, question, more = []) => ({ ...shown([book(calm())]), needs: [{ key: `sample/${kind}`, kind, question, more, project: "sample-app-abc123", task: kind === "chief-unknown" ? task : null }] });
  const orphans = shown([book(calm(tables => { tables.gates.push({ id: "G77", task: "T99", question: "Keep the old list?", options: "yes|no", recommendation: "yes", default: "", answer: "", at: at(1) }); tables.runs.push(running("R77", "T99")); }))]);
  const models = {
    failed: stoppedBy("quiet"), "failed, chief unknown": stoppedBy(null), "no report": redFlag(seen(readAt(later(), "2026-11-14T13:00:00.000Z"), [chief("stopped")]), ["R2"]),
    ...Object.fromEntries(Object.keys(REPAIRS).flatMap(kind => [true, false].map(shared => [`${kind}, ${shared}`, repairBoard(kind, "stopped", shared).model]))),
    orphans,
    "chief-unknown": need("chief-unknown", "The owning chief, Claude · C1, may have stopped: R2 shows no change for over 24 h."),
    lost: need("lost", "M3 names no breakdown gate", ["Ask the chief to repair the logbook, or to propose M3 again."]),
    stuck: need("stuck", "Milestone 3: Sharing is stuck", ["The pilot T1 was abandoned. Choose a new pilot, or drop the milestone."]),
    missing: need("missing", "The milestone M3 is not in the logbook", ["T1 names M3, so it cannot go on. Ask the chief to repair the logbook."]),
  };
  const kinds = Object.values(models).flatMap(model => page(model).problems.flatMap(item => [item.kind, item.need?.kind]));
  for (const kind of ["run", "repair", ...Object.keys(NEEDS).filter(kind => NEEDS[kind].rung === "problem" && !NEEDS[kind].unread)]) assert.ok(kinds.includes(kind), `the cases cover ${kind}`);
  const facts = text => text.toLowerCase().split(/[.,:] |\.$| and | so /).map(part => part.trim()).filter(Boolean);
  for (const [name, model] of Object.entries(models)) {
    assert.ok(page(model).problems.length, name);
    for (const { say, more } of page(model).problems) {
      const text = [say, more].filter(Boolean).join(" ");
      assert.doesNotMatch(text, /\bR\d+\b|\blive chief\b|\bquiet\b|\b(implementer|designer|code.reviewer|security.reviewer|ux.reviewer|lead|pe|qa|arena.judge|investigate|evidence.review)\b/i, `${name}: ${text}`);
      assert.deepEqual(facts(text), [...new Set(facts(text))], `${name}: ${text}`);
    }
  }
});

test("F-T1395-1: a running agent with no flag on a task whose chief may not act still works", () => {
  const held = shown([book(calm(tables => { tables.tasks = tables.tasks.map(task => task.id === "T3" ? { ...task, state: "held" } : task); }))]);
  assert.deepEqual([held.tasks.find(task => task.id === "T3").chiefMayAct, headline(held).say], [false, "sample app: 1 agent works on Sample shared limits. Nothing needs you."]);
});

test("F-T1395-8: an unread logbook takes the headline before the board's own problem, because it names what the board cannot see", () => {
  const model = shown([book(calm(), "sample-app-abc123", ["gates: line 3 has 2 cells, not 9"])]);
  assert.equal(headline({ ...model, boardProblems: [WATCH_ERROR.message] }).say, "The board cannot say if sample app needs you.");
  assert.equal(headline({ ...shown([book(calm())]), boardProblems: [WATCH_ERROR.message] }).say, "The board cannot say for sure what needs you.", "with no unread logbook, the board's own problem takes it");
});

test("F-T1395-13: only the board's own diagnostics are board problems; a source with the id board is a source like any other", () => {
  const damaged = book(calm(), "sample-app-abc123", ["gates: line 3 has 2 cells, not 9"]);
  const raw = buildBoardModel([{ ...source([damaged]), id: "board", label: "board" }], { now: NOW });
  assert.ok(raw.diagnostics.some(item => item.source === "board"), "the source's diagnostic carries its id");
  assert.deepEqual(boardOverview(raw).boardProblems, []);
  assert.deepEqual(boardOverview({ ...raw, diagnostics: [WATCH_ERROR] }).boardProblems, [WATCH_ERROR.message]);
});

test("T1631 Now: the order of the rows, the words of each, and the counts", () => {
  const model = shown([book(appTables(NOW))], { chiefs: [chief("quiet")] }), now = page(model);
  assert.deepEqual(now.rows.map(row => [row.name, row.kind, row.text, row.step]), [
    ["Sample chief records", "problem", `stopped clock ${at(1)}`, "Build"],
    ["Sample sync design", "asks", "waits for you", "Plan"],
    ["Sample crash reports", "asks", "waits for you", "Plan"],
    ["Sample shared limits", "moves", "in Review", "Review"],
  ]);
  assert.deepEqual([now.moving, now.still, now.next], [1, 3, 2], "a task counts by its agents, also with a question or a problem; one that waits for another and has no agent is not started");
});

test("T1631 Now: a started task with no agent comes last, says so, and names its last activity after one day", () => {
  const model = shown([book(quiet())]), later = nowOf(model, { now: Date.parse(NOW) + 49 * 3_600_000, clock });
  const textIn = ({ rows }, name) => rows.find(row => row.name === name).text;
  assert.deepEqual(page(model).rows.map(row => row.kind), ["still", "still", "still", "still"]);
  assert.equal(textIn(page(model), "Sample shared limits"), "in Review · no agent works on it now");
  assert.equal(textIn(later, "Sample shared limits"), "in Review · no agent works on it now · last activity 2 days ago");
  assert.equal(model.tasks.find(task => task.id === "T10").lastActivity, null);
  assert.equal(textIn(later, "Sample sync design"), "in Build · no agent works on it now", "a task with no recorded activity claims none");
});

test("T1631 Now: a project filter keeps the questions, problems, rows and results of that project, and the list of projects stays whole", () => {
  const model = shown([book(appTables(NOW)), book(quiet(), "sample-shop-def456")], { chiefs: [] }), all = page(model), shop = page(model, "sample-shop-def456");
  assert.deepEqual([all.questions.length, shop.questions.length, shop.rows.every(row => row.key.includes("shop")), shop.projects.length], [2, 0, true, 2]);
  assert.deepEqual(shop.projects.map(({ name, questions }) => [name, questions]), [["sample app", 2], ["sample shop", 0]]);
});

test("T1631 Now: done today starts at midnight, not 24 hours ago, and leaves out an abandoned task", () => {
  const midnight = new Date(2026, 10, 13).getTime(), hour = 3_600_000, when = hours => new Date(midnight + hours * hour).toISOString();
  const model = shown([book(quiet())]), done = { T1: when(-1), T20: when(1), T21: when(2) };
  const tasks = model.tasks.map(task => done[task.id] ? { ...task, doneAt: done[task.id], ...task.id === "T20" && { state: "abandoned" } } : task);
  assert.deepEqual(nowOf({ ...model, tasks }, { now: midnight + 5 * hour, clock }).done.map(task => task.id), ["T21"]);
});

test("T1631 Now: a sent answer leaves the questions and keeps its row, which says that the answer is sent", () => {
  const model = shown([book(appTables(NOW))]), [first, ...rest] = model.needs, sent = { ...model, needs: rest, answered: [{ key: first.key, task: first.task, project: first.project }] };
  assert.deepEqual([page(sent).questions.length, page(sent).rows.find(row => row.name === "Sample sync design").text], [1, "answer sent"]);
});

test("T1631: the words of a question on Now name the task of a merge and of a design", () => {
  assert.deepEqual([questionText({ kind: "merge", question: "" }, "Shared lists"), questionText({ kind: "gate", design: true, question: "x" }, "Start page"), questionText({ kind: "gate", question: "Which colour?" }, "Labels")],
    ["Merge Shared lists into main?", "Approve the design of Start page?", "Which colour?"]);
});
