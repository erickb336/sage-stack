import "./test-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { buildBoardModel, milestoneWord, releaseWord, renderBoardText, renderTaskText, taskWord } from "../packages/sage-core/index.mjs";
import { FLAGS, KINDS, MARKS as MARKS_TABLE, OBJECTS, STEPS, WORDS, chiefName, milestoneSentence, prName, runWord, shown, taskSentence } from "../packages/sage-core/state-words.mjs";
import * as words from "../packages/sage-core/state-words.mjs";
import { withAutopilot } from "./fixtures/board-chiefs.mjs";
import { readFileSync } from "node:fs";
import { NOW as MILESTONES_NOW, milestonesSource } from "./fixtures/board-milestones.mjs";

const now = "2026-10-08T20:00:00.000Z", head = "a".repeat(40);
const task = (id, state, extra = {}) => ({ id, title: "Sample", size: "small", risk: "", route: "build,code-review,qa", state, branch: "", pr: "", round: "0", keys: "", ...extra });
const observation = (kind, data) => ({ id: "O1", task: "T1", kind, source: "sample recorder", basis: "observed", observedAt: now, recordedAt: now, data });
const gate = (answer = "") => ({ id: "G1", task: "T1", question: "Sample: which layout?", recommendation: "the first", answer });
const clean = ["checks-pass", "review-clean", "qa-pass"].map(kind => ({ task: "T1", pr: "41", sha: head, kind, cycle: "1", at: now }));
const opened = [observation("pr", { number: 41, head, state: "open" })];
const failed = kind => [...clean, { task: "T1", pr: "41", sha: head, kind, cycle: "1", at: now }];
const passes = () => ({ ok: true, reason: "" });
const refuses = () => ({ ok: false, reason: "T1 has open findings: F-T1-1. Fix them." });
const model = ({ row, others = [], gates = [], ledger = [], records = [], landing = passes, autopilot }) =>
  buildBoardModel([(autopilot === undefined ? source => source : withAutopilot)({ id: "one", label: "one", diagnostics: [], config: {}, projects: [{ key: "one/sample-abcdef", name: "sample-abcdef", diagnostics: [], tables: { tasks: [row, ...others], gates, ledger, decisions: [] }, observations: { version: 1, records } }] }, autopilot, now)], { now, landing });

const CASES = [
  ["framed: no agent works on it", { row: task("T1", "framed") }, "not started"],
  ["framed with an unmet wait", { row: task("T1", "framed", { waits: "T2" }), others: [task("T2", "building")] }, "waiting"],
  ["framed with a wait that is never met: it cannot start", { row: task("T1", "framed", { waits: "T2" }), others: [task("T2", "abandoned")] }, "waiting"],
  ["designing", { row: task("T1", "designing") }, "in progress"],
  ["PE: designing with an unmet wait", { row: task("T1", "designing", { waits: "T2" }), others: [task("T2", "building")] }, "in progress"],
  ["awaiting-you with no gate", { row: task("T1", "awaiting-you") }, "needs you"],
  ["awaiting-you with an open gate", { row: task("T1", "awaiting-you"), gates: [gate()] }, "needs you"],
  ["F2: awaiting-you after the owner answered", { row: task("T1", "awaiting-you"), gates: [gate("the first")] }, "in progress"],
  ["briefed", { row: task("T1", "briefed") }, "in progress"],
  ["F3: briefed with an unmet wait", { row: task("T1", "briefed", { waits: "T2" }), others: [task("T2", "reviewing")] }, "waiting"],
  ["building", { row: task("T1", "building") }, "in progress"],
  ["F4: held by the chief, no open gate", { row: task("T1", "held") }, "in progress"],
  ["F4: held after repair rounds, no open gate yet", { row: task("T1", "held", { hold: "round", round: "3" }) }, "in progress"],
  ["F4: held after repair rounds, with an open gate", { row: task("T1", "held", { hold: "round", round: "3" }), gates: [gate()] }, "needs you"],
  ["reviewing", { row: task("T1", "reviewing", { pr: "41" }) }, "in progress"],
  ["repairing", { row: task("T1", "repairing", { pr: "41" }) }, "in progress"],
  ["replan with no open gate", { row: task("T1", "replan") }, "in progress"],
  ["replan with an open gate", { row: task("T1", "replan"), gates: [gate()] }, "needs you"],
  ["verifying", { row: task("T1", "verifying", { pr: "41" }) }, "in progress"],
  ["verified, autopilot on", { row: task("T1", "verified", { pr: "41" }), ledger: clean, records: opened, autopilot: true }, "in progress"],
  ["PE: verified, autopilot off", { row: task("T1", "verified", { pr: "41" }), ledger: clean, records: opened, autopilot: false }, "needs you"],
  ["PE: verified, autopilot unknown", { row: task("T1", "verified", { pr: "41" }), ledger: clean, records: opened }, "needs you"],
  ["pr-ready, autopilot on", { row: task("T1", "pr-ready", { pr: "41" }), ledger: clean, records: opened, autopilot: true }, "in progress"],
  ["PE: pr-ready, autopilot off", { row: task("T1", "pr-ready", { pr: "41" }), ledger: clean, records: opened, autopilot: false }, "needs you"],
  ["F5: verified, the merge check refuses the head", { row: task("T1", "verified", { pr: "41" }), ledger: clean, records: opened, autopilot: false, landing: refuses }, "in progress"],
  ["F5: pr-ready, the merge check refuses the head", { row: task("T1", "pr-ready", { pr: "41" }), ledger: clean, records: opened, autopilot: true, landing: refuses }, "in progress"],
  ["F5: verified, refused, QA failed, autopilot on", { row: task("T1", "verified", { pr: "41" }), ledger: failed("qa-fail"), records: opened, autopilot: true, landing: refuses }, "in progress"],
  ["F5: verified, refused, QA failed, autopilot off", { row: task("T1", "verified", { pr: "41" }), ledger: failed("qa-fail"), records: opened, autopilot: false, landing: refuses }, "in progress"],
  ["F5: pr-ready, refused, checks failed, autopilot on", { row: task("T1", "pr-ready", { pr: "41" }), ledger: failed("checks-fail"), records: opened, autopilot: true, landing: refuses }, "in progress"],
  ["F5: pr-ready, refused, checks failed, autopilot off", { row: task("T1", "pr-ready", { pr: "41" }), ledger: failed("checks-fail"), records: opened, autopilot: false, landing: refuses }, "in progress"],
  ["verified with no build: the chief concludes it", { row: task("T1", "verified", { route: "investigate,evidence-review" }) }, "in progress"],
  ["merged", { row: task("T1", "merged", { pr: "41" }) }, "done"],
  ["concluded", { row: task("T1", "concluded", { route: "investigate,evidence-review" }) }, "done"],
  ["abandoned", { row: task("T1", "abandoned") }, "stopped"],
  ["an open gate on any state that has not ended", { row: task("T1", "building"), gates: [gate()] }, "needs you"],
  ["a done task with an open gate keeps its word", { row: task("T1", "merged", { pr: "41" }), gates: [gate()], records: [observation("completion", { state: "merged", at: now })] }, "done"],
  ["a stopped task with an open gate keeps its word", { row: task("T1", "abandoned"), gates: [gate()] }, "stopped"],
];
const cardOf = fixture => model(fixture).tasks.find(card => card.id === "T1");

const SENTENCES = {
  "framed: no agent works on it": ["○", "not started"],
  "framed with an unmet wait": ["⧗", "waits for T2"],
  "framed with a wait that is never met: it cannot start": ["⊘", "cannot start, because T2 was stopped"],
  "designing": ["⧗", "in design"],
  "PE: designing with an unmet wait": ["⧗", "in design"],
  "awaiting-you with no gate": ["⧗", "waits for your answer"],
  "awaiting-you with an open gate": ["⧗", "waits for your answer"],
  "F2: awaiting-you after the owner answered": ["⧗", "you answered; the chief moves it on"],
  "briefed": ["⧗", "the build starts next"],
  "F3: briefed with an unmet wait": ["⧗", "waits for T2"],
  "building": ["⧗", "in the build"],
  "F4: held by the chief, no open gate": ["⧗", "held by the chief"],
  "F4: held after repair rounds, no open gate yet": ["⧗", "held by the chief"],
  "F4: held after repair rounds, with an open gate": ["⧗", "waits for your answer"],
  "reviewing": ["⧗", "built, in review"],
  "repairing": ["⧗", "built, in repair round 1 of 3"],
  "replan with no open gate": ["⧗", "the chief makes a new plan"],
  "replan with an open gate": ["⧗", "waits for your answer"],
  "verifying": ["⧗", "the last checks before the merge"],
  "verified, autopilot on": ["⧗", "ready to merge. It merges by itself"],
  "PE: verified, autopilot off": ["⧗", "ready to merge. Autopilot is off, so the merge waits for you"],
  "PE: verified, autopilot unknown": ["⧗", "ready to merge. The board cannot tell if autopilot is on, so the merge waits for you"],
  "pr-ready, autopilot on": ["⧗", "ready to merge. It merges by itself"],
  "PE: pr-ready, autopilot off": ["⧗", "ready to merge. Autopilot is off, so the merge waits for you"],
  "F5: verified, the merge check refuses the head": ["!", "the merge check refused it, so the chief repairs it"],
  "F5: pr-ready, the merge check refuses the head": ["!", "the merge check refused it, so the chief repairs it"],
  "F5: verified, refused, QA failed, autopilot on": ["!", "the merge check refused it, so the chief repairs it"],
  "F5: verified, refused, QA failed, autopilot off": ["!", "the merge check refused it, so the chief repairs it"],
  "F5: pr-ready, refused, checks failed, autopilot on": ["!", "the merge check refused it, so the chief repairs it"],
  "F5: pr-ready, refused, checks failed, autopilot off": ["!", "the merge check refused it, so the chief repairs it"],
  "verified with no build: the chief concludes it": ["⧗", "ready to conclude"],
  "merged": ["✓", "merged"],
  "concluded": ["✓", "concluded"],
  "abandoned": ["■", "stopped for good"],
  "an open gate on any state that has not ended": ["⧗", "waits for your answer"],
  "a done task with an open gate keeps its word": ["✓", `merged ${new Date(now).getDate()} Oct`],
  "a stopped task with an open gate keeps its word": ["■", "stopped for good"],
};
const sentenceOf = fixture => { const built = model(fixture), names = new Map(built.tasks.map(card => [card.id, card.name])), card = built.tasks.find(item => item.id === "T1"); return taskSentence(card, id => names.get(id) ?? id); };

test("T1257, T1002: each recorded state and edge case gives the design's word and reads as one phrase of the one table, with a mark", () => {
  assert.deepEqual(CASES.map(([name, fixture]) => { const said = sentenceOf(fixture); return [name, taskWord(cardOf(fixture)).word, [said.mark, said.says]]; }), CASES.map(([name, , word]) => [name, word, SENTENCES[name]]));
});

test("T1263: ▶ shows only while an agent works on the task; an open task with no agent at work waits; the At work row counts its agents, also for a framed task or one that waits", () => {
  const run = (role, status = "running") => ({ id: `R${role.length}`, task: "T1", role, round: "0", status, started: now, ...(status !== "running" && { ended: now }) });
  const said = (fixture, runs = []) => { const built = buildBoardModel([{ id: "one", label: "one", diagnostics: [], config: {}, projects: [{ key: "one/sample-abcdef", name: "sample-abcdef", diagnostics: [], tables: { tasks: [fixture.row, ...fixture.others ?? []], runs }, observations: { version: 1, records: [] } }] }], { now });
    const names = new Map(built.tasks.map(card => [card.id, card.name])), card = built.tasks.find(item => item.id === "T1"), { mark, says } = taskSentence(card, id => names.get(id) ?? id); return [mark, says]; };
  assert.deepEqual(said({ row: task("T1", "building") }, [run("implementer")]), ["▶", "in the build, 1 agent at work"]);
  assert.deepEqual(said({ row: task("T1", "building") }, [run("implementer", "done")]), ["⧗", "in the build"], "the agent ended: the task waits for its next step");
  assert.deepEqual(said({ row: task("T1", "reviewing") }), ["⧗", "built, in review"]);
  assert.deepEqual(said({ row: task("T1", "framed") }, [run("pe")]), ["▶", "in the plan, 1 agent at work"], "a framed task with a running agent is not 'not started'");
  assert.deepEqual(said({ row: task("T1", "framed", { waits: "T2" }), others: [task("T2", "building", { name: "Chief records" })] }, [run("designer")]), ["▶", "waits for Chief records, 1 agent at work"]);
  assert.deepEqual(said({ row: task("T1", "framed") }), ["○", "not started"]);
});

test("T1263: a route with only a design step has no evidence review, so in review it says neither built nor report written", () => {
  assert.equal(sentenceOf({ row: task("T1", "reviewing", { route: "design" }) }).says, "in review");
});

test("T1257: waits read by name; a loop, an odd cell, a missing task and an abandoned one cannot start; a state the board does not know says so", () => {
  const said = fixture => { const { mark, says } = sentenceOf(fixture); return [mark, says]; };
  assert.deepEqual(said({ row: task("T1", "framed", { waits: "T2,T3" }), others: [task("T2", "building", { name: "Chief records" }), task("T3", "reviewing", { name: "Shared limits" })] }), ["⧗", "waits for Chief records and Shared limits"]);
  assert.deepEqual(said({ row: task("T1", "framed", { waits: "T2" }), others: [task("T2", "framed", { waits: "T1", name: "Loop two" })] }), ["⊘", "cannot start, because its waits make a loop through Loop two"]);
  assert.deepEqual(said({ row: task("T1", "framed", { waits: "soon" }) }), ["⊘", "cannot start, because its waits cell is not a task id"]);
  assert.deepEqual(said({ row: task("T1", "briefed", { waits: "T9" }) }), ["⊘", "cannot start, because T9 is not in the logbook"]);
  assert.deepEqual(said({ row: task("T1", "half-done") }), ["◌", 'the board cannot read the state "half-done"']);
});

test("T1257: a route with no build step never says built or build; F-T1679-1: a build route says how many reviews passed, with no word about cycles", () => {
  const investigate = state => sentenceOf({ row: task("T1", state, { route: "investigate,evidence-review" }) }).says;
  assert.deepEqual(["briefed", "building", "reviewing", "repairing", "verifying", "verified"].map(investigate),
    ["the investigation starts next", "in the investigation", "report written, in the evidence review", "report written, in repair round 1 of 3", "the last checks before the conclusion", "ready to conclude"]);
  for (const state of ["framed", "designing", "briefed", "building", "held", "reviewing", "repairing", "replan", "verifying", "verified", "pr-ready", "concluded", "abandoned"]) assert.doesNotMatch(investigate(state), /\bbuil[dt]\b|merge/, state);
  const large = { row: task("T1", "reviewing", { pr: "41", size: "large" }), ledger: clean, records: opened };
  assert.equal(sentenceOf(large).says, "built, in review, and 1 of 2 reviews passed");
  const runs = ["implementer", "lead"].map((role, i) => ({ id: `R${i + 1}`, task: "T1", role, round: "0", status: "running", started: now }));
  const agents = buildBoardModel([{ id: "one", label: "one", diagnostics: [], config: {}, projects: [{ key: "one/sample-abcdef", name: "sample-abcdef", diagnostics: [], tables: { tasks: [task("T1", "building")], runs }, observations: { version: 1, records: [] } }] }], { now });
  assert.equal(taskSentence(agents.tasks[0]).says, "in the build, 2 agents at work");
  assert.equal(sentenceOf({ ...large, ledger: [] }).says, "built, in review", "no count when no review passed");
});

test("T1257: a milestone reads as its counts, and says if it needs you", () => {
  const base = { state: "active", merged: 1, total: 5, abandoned: [], moving: 2, waiting: 2, cannotStart: [] };
  assert.deepEqual(milestoneSentence(base), { says: "1 of 5 tasks merged, 2 at work, 2 waiting", needsYou: false });
  assert.deepEqual(milestoneSentence({ ...base, moving: 0, waiting: 1, cannotStart: ["T9"] }), { says: "1 of 5 tasks merged, 1 waiting, 1 cannot start", needsYou: false });
  assert.equal(milestoneSentence({ ...base, state: "done", merged: 2, total: 2, moving: 0, waiting: 0, doneAt: null }).says, "done, all 2 tasks merged");
  assert.equal(milestoneSentence({ ...base, state: "done", merged: 2, total: 3, abandoned: ["T3"], moving: 0, waiting: 0 }).says, "done, 2 of 3 tasks merged, 1 abandoned");
  assert.deepEqual(milestoneSentence({ ...base, state: "proposed", merged: 0, moving: 0, waiting: 0 }), { says: "0 of 5 tasks merged", needsYou: true });
  assert.equal(milestoneSentence({ ...base, state: "changing" }).says, "you asked for changes. The chief revises the breakdown");
  assert.deepEqual(milestoneSentence({ ...base, state: "stuck", merged: 0, total: 2, abandoned: ["T1", "T2"], moving: 0, waiting: 0 }), { says: "0 of 2 tasks merged", needsYou: true },
    "T1263: only the milestone's state says done; a stuck milestone whose tasks are all abandoned is not done");
});

test("T1002: the reason says what the owner answers, what the task waits for, or the refusal (F5)", () => {
  const reason = fixture => taskWord(cardOf(fixture)).reason;
  assert.equal(reason({ row: task("T1", "building"), gates: [gate()] }), "Sample: which layout?");
  assert.equal(reason({ row: task("T1", "verified", { pr: "41" }), ledger: clean, records: opened, autopilot: false }), "Autopilot is off, so the merge waits for you.");
  assert.equal(reason({ row: task("T1", "framed", { waits: "T2" }), others: [task("T2", "building")] }), "Waits for T2 (in progress).");
  assert.match(reason({ row: task("T1", "framed", { waits: "T2" }), others: [task("T2", "abandoned")] }), /cannot start/);
  assert.equal(reason({ row: task("T1", "verified", { pr: "41" }), ledger: clean, records: opened, autopilot: false, landing: refuses }), "The merge check refuses aaaaaaa. T1 has open findings: F-T1-1. Fix them.");
  assert.equal(reason({ row: task("T1", "verified", { pr: "41" }), ledger: failed("qa-fail"), records: opened, autopilot: true, landing: refuses }), "The merge check refuses aaaaaaa. T1 has open findings: F-T1-1. Fix them.");
});

test("T1002: a state that the state tool does not write has no word, also one named like an Object key", () => {
  assert.equal(taskWord(cardOf({ row: task("T1", "half-done") })).word, null);
  for (const state of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
    assert.equal(taskWord({ state, reasons: [] }).word, null, state);
    assert.deepEqual(milestoneWord({ state }, ["done"]), { word: "done", reason: "1 of 1 done." }, state);
  }
});

test("T1002: a missing card, reasons or words read as an unknown state or an empty list", () => {
  assert.equal(taskWord(null).word, null);
  assert.equal(taskWord().word, null);
  assert.deepEqual(taskWord({ state: "building", reasons: null }), { word: "in progress", reason: "In progress." });
  assert.deepEqual(milestoneWord({ state: "active" }), { word: "not started", reason: "Nothing is in it yet." });
  assert.deepEqual(releaseWord(), { word: "not started", reason: "Nothing is in it yet." });
});

test("T1002: 'needs you' agrees with the board's Needs you box, but for a done task; a refused merge is in neither (F-T1096-8)", () => {
  const changed = new Set(["a done task with an open gate keeps its word"]);
  const sample = MILESTONES_NOW, board = buildBoardModel([milestonesSource()], { now: sample });
  const cards = [...CASES.map(([name, fixture]) => [name, model(fixture)]).map(([name, built]) => [name, built.tasks.find(card => card.id === "T1"), built]),
    ...board.tasks.map(card => [`milestones fixture ${card.id}`, card, board])];
  const agree = cards.filter(([name]) => !changed.has(name)).map(([name, card, built]) => [name, taskWord(card).word === "needs you", built.needsOwner.includes(card)]);
  assert.deepEqual(agree.map(([name, word]) => [name, word]), agree.map(([name, , box]) => [name, box]));
  assert.ok(agree.filter(([, word]) => word).length >= 8, "the fixtures hold cards in the box, not only cards out of it");
  for (const name of changed) {
    const [, card, built] = cards.find(([n]) => n === name);
    assert.deepEqual([built.needsOwner.includes(card), taskWord(card).word === "needs you"], [true, false], name);
  }
});

test("T1002 F1: while a breakdown waits for the owner, only the pilot needs you; the milestone's other tasks wait", () => {
  const board = buildBoardModel([milestonesSource()], { now: MILESTONES_NOW });
  const word = id => taskWord(board.tasks.find(card => card.id === id)).word;
  assert.deepEqual(["T30", "T31", "T32"].map(word), ["needs you", "waiting", "waiting"]);
  assert.match(taskWord(board.tasks.find(card => card.id === "T31")).reason, /your approval of milestone 3/);
});

test("T1002, T997: each milestone's word, from its state and its tasks' words, is the board model's word", () => {
  const board = buildBoardModel([milestonesSource()], { now: MILESTONES_NOW });
  const byKey = new Map(board.tasks.map(card => [card.key, card]));
  const words = Object.fromEntries(board.milestones.map(milestone => [milestone.id, milestoneWord(milestone, milestone.tasks.map(key => taskWord(byKey.get(key)).word)).word]));
  const want = { M1: "in progress", M2: "needs you", M3: "needs you", M4: "in progress", M5: "done", M6: "stopped", M7: "needs you", M8: "in progress", M9: "in progress" };
  assert.deepEqual([words, Object.fromEntries(board.milestones.map(milestone => [milestone.id, milestone.word]))], [want, want]);
  for (const milestone of board.milestones) {
    const inBox = !!milestone.need || board.needsOwner.some(card => card.reasons.some(reason => reason.breakdown?.id === milestone.id));
    assert.equal(words[milestone.id] === "needs you", inBox, milestone.id);
  }
});

test("T1002: an active milestone with nothing started is not started; a stuck one whose tasks all stopped still needs you", () => {
  assert.deepEqual(milestoneWord({ state: "active" }, ["not started", "waiting", "waiting"]), { word: "not started", reason: "Nothing in it has started." });
  assert.equal(milestoneWord({ state: "active" }, ["waiting", "needs you"]).word, "in progress");
  assert.equal(milestoneWord({ state: "stuck" }, ["stopped", "stopped"]).word, "needs you");
});

test("T1002 F6: a release's word, from the words of its items", () => {
  const word = words => releaseWord(words).word;
  assert.deepEqual([
    word([]), word(["not started", "waiting"]), word(["done", "waiting"]), word(["needs you"]), word(["in progress", "done"]),
    word(["done", "stopped"]), word(["done"]), word(["stopped", "stopped"]),
  ], ["not started", "not started", "in progress", "in progress", "in progress", "done", "done", "stopped"]);
  assert.equal(releaseWord(["done", "stopped", "in progress", "not started"]).reason, "1 of 4 done.");
});

const SHOWN = { T1: "not started", T2: "waiting", T3: "in progress", T4: "needs you", T5: "done", T6: "stopped" };
const MARKS = { "not started": "○", waiting: "⧗", "needs you": "\\?", "in progress": "▶", done: "✓", stopped: "■" };
const sixBoard = () => model({
  row: task("T1", "framed"),
  others: [task("T2", "framed", { waits: "T3" }), task("T3", "building", { name: "Agenda import" }), task("T4", "framed", { name: "Layout pick" }), task("T5", "merged", { pr: "41", name: "Task board" }), task("T6", "abandoned"), task("T7", "framed", { waits: "T6" })],
  gates: [{ ...gate(), task: "T4" }],
  records: [{ ...observation("completion", { state: "merged", at: now }), task: "T5" }],
});

test("T997: the board model gives each card its word, one card for each of the six words", () => {
  const board = sixBoard();
  assert.deepEqual(Object.fromEntries(Object.keys(SHOWN).map(id => [id, board.tasks.find(card => card.id === id).word])), SHOWN);
});

test("T997, T1217: the chat digest puts a task that needs you, one in progress and one done in their parts, and leaves out the backlog's not started, waiting and stopped tasks", () => {
  const board = sixBoard(), text = renderBoardText(board);
  assert.ok(text.includes("### 🔴 Needs you\n- Layout pick. Sample: which layout?\n  Recommended: the first.\n\n### Moving now\n- ⧗ Agenda import: in the build.\n\n### Done since yesterday\n- ✓ Task board: merged at "), text);
  assert.equal(text.split("\n").filter(line => line.startsWith("- ")).length, 3, "T1, T2, T6 and T7 are not started, waiting or stopped: no line");
  assert.equal(renderTaskText(board.tasks.find(card => card.id === "T6")).split("\n")[1], "one · sample · stopped · small", "the chat lookup of one task");
});

test("T1096: each primary object has its label, and each tool state and step gives one of the six words and at most one flag", () => {
  assert.deepEqual(Object.keys(OBJECTS), ["project", "release", "milestone", "task", "agent", "question", "pull request", "chief"]);
  assert.deepEqual(Object.values(OBJECTS).map(object => object.label), ["Project", "Release", "Milestone", "Task", "Agent", "Question", "Pull request", "Chief"]);
  const pairs = [...Object.values(OBJECTS).flatMap(object => Object.entries(object.states)), ...Object.entries(STEPS)];
  for (const [state, [word, flag, ...rest]] of pairs) assert.ok(WORDS.includes(word) && (flag === undefined || FLAGS.includes(flag)) && !rest.length, state);
  assert.deepEqual(Object.entries(OBJECTS.task.states).filter(([state]) => taskWord({ state }).word !== OBJECTS.task.states[state][0]), [], "the task map agrees with taskWord");
  assert.deepEqual([runWord("running", { level: "amber", text: "Look at it" }), runWord("work", { level: "calm", text: "Codex: activity unknown" }), shown(OBJECTS.agent.states.failed), shown([])],
    [{ word: "in progress", flag: "Look at it", mark: "!", text: "in progress · Look at it" }, { word: "in progress", flag: "Codex: activity unknown", mark: "▶", text: "in progress · Codex: activity unknown" }, { word: "stopped", flag: "failed", mark: "!", text: "stopped · failed" }, { word: "unknown", flag: null, mark: "◌", text: "unknown" }]);
  assert.deepEqual(Object.keys(OBJECTS.agent.states).filter(state => !["queued", "running", "done", "question", "failed", "blocked", "work", "wait"].includes(state)), [], "T1224: a flag is not an agent state");
  assert.deepEqual([prName(44), chiefName("C1", "claude"), chiefName("C2", null), chiefName(null, "codex")], ["PR 44", "Claude · C1", "C2", "Codex"]);
});

test("T1096, F-T1182-4: the guide's mark key and Agents page key show the table's marks and words, and the guide names no offer line", () => {
  const guide = readFileSync(new URL("../docs/guide/board.md", import.meta.url), "utf8");
  for (const word of WORDS) assert.ok(guide.includes(`| ${word} | ${MARKS_TABLE[word]} |`), word);
  for (const run of [{ status: "queued" }, { status: "failed" }, ...["red", "amber"].map(level => ({ status: "running", flag: { level } }))]) { const [note] = words.agentNote(run); assert.ok(guide.includes(`| ${note} |`), note); }
  assert.ok(guide.includes(`\`${MARKS_TABLE.problem}\` is a problem: ${FLAGS.slice(0, -1).join(", ")} or ${FLAGS.at(-1)}.`) && guide.includes(`\`${MARKS_TABLE.unknown}\` is a state that the board does not know.`), "the two more marks");
  assert.doesNotMatch(guide, /offer line|⇄/, "F-T1182-4: the guide names no offer line: the board shows none");
  for (const mark of [MARKS_TABLE["cannot start"], "🔴"]) assert.match(guide, new RegExp(`^- \`?${mark}\`? `, "m"), `F-T1099-58: the guide's key explains ${mark}, which the boards show`);
});

test("F-T1096-1, F-T1096-12, F-T1099-49: the task page and the chat lookup show each run's word and flag from the table, never the tool's status; a run that ended on a question needs you", () => {
  const STATUSES = { failed: "stopped · failed", blocked: "stopped · blocked", done: "done", question: "needs you", queued: "waiting", running: "in progress" };
  const runs = Object.keys(STATUSES).map((status, i) => ({ id: `R${i + 1}`, task: "T1", role: "qa", round: "0", status, started: now, ended: status === "running" || status === "queued" ? "" : now, tokens: "1" }));
  const board = buildBoardModel([{ id: "one", label: "one", diagnostics: [], config: {}, projects: [{ key: "one/sample-abcdef", name: "sample-abcdef", diagnostics: [], tables: { tasks: [task("T1", "reviewing", { pr: "41" })], runs }, observations: { version: 1, records: [] } }] }], { now });
  const card = board.tasks[0], chat = renderTaskText(card);
  assert.deepEqual(chat.split("**Agent runs**\n")[1].split("\n\n")[0].split("\n").map(line => line.split(" · ")[2] === "stopped" ? line.split(" · ").slice(2, 4).join(" · ") : line.split(" · ")[2]), Object.values(STATUSES));
});

test("T1096, F-T1096-2: '?' is needs you, '!' is a problem flag, each of the six words has a mark, and no mark has two meanings, also across the kind tags", () => {
  assert.deepEqual([MARKS_TABLE["needs you"], MARKS_TABLE.problem], ["?", "!"]);
  assert.deepEqual(WORDS.filter(word => !MARKS_TABLE[word]), [], "each of the six words has a mark");
  const meanings = new Map();
  for (const [meaning, mark] of [...Object.entries(MARKS_TABLE), ...Object.entries(KINDS).map(([kind, [mark]]) => [`kind ${kind}`, mark])]) meanings.set(mark, [...meanings.get(mark) ?? [], meaning]);
  assert.deepEqual([...meanings].filter(([, list]) => list.length > 1), []);
  for (const [kind, [mark]] of Object.entries(KINDS)) assert.ok(!Object.values(MARKS_TABLE).includes(mark), kind);
});

test("F-T1096-4: a task whose state the board cannot read shows the word unknown in the chat lookup", () => {
  const board = model({ row: task("T1", "half-done") });
  assert.equal(renderTaskText(board.tasks[0]).split("\n")[1], "one · sample · unknown · small");
});

test("F-T1077-36: one rule says which row an answer names, for the board app and the reader: the whole text, the text after its code, the code alone, each code of a batch answer, and a design answer with words", () => {
  const names = (label, answer, batch) => words.answerNames(label, answer, batch);
  assert.deepEqual([names("A: yes", "A: yes"), names("A: yes", "yes"), names("A: yes", "a"), names("A: yes", "A · yes"), names("B: no", "A")], [true, true, true, true, false]);
  assert.deepEqual([names("1B: red", "1B, 2A", true), names("2A: small", "1B, 2A", true), names("2B: large", "1B, 2A", true), names("1B: red", "1B, 2A")], [true, true, false, false], "a list of codes names rows only in a batch question");
  assert.equal(names(words.DESIGN_OPTIONS[1], words.withWords("a wider sheet")), true);
  assert.equal(words.answerOption(["A: yes", "B: no"], "a"), -1, "the state tool's own rule stays exact");
});

test("F-T1077-34: a heading's id is the one that a link in GitHub's form names", () => {
  assert.equal(words.headingId("What's new?"), words.headingId("whats-new"));
  assert.equal(words.headingId("Step 2: run it"), words.headingId("step-2-run-it"));
  assert.equal(words.headingId("a_b c"), words.headingId("a_b-c"));
});

test("T1678 B8: the history has one sentence for each event that a person can use, and no raw record", () => {
  const said = (decision, why = "") => { const found = words.decisionWords({ decision, why }, id => ({ T9: "Checkout fix", T17: "Price labels" })[id] ?? id); return Array.isArray(found) ? [found[0], found[1](2)] : found; };
  for (const [decision, sentence] of [
    ["task added", "The task was added."],
    ["F-T1-3 closed", ["A problem was repaired.", "2 problems were repaired."]],
    ["F-T1-3 dismissed", ["A problem was set aside.", "2 problems were set aside."]],
    ["F-T1-3 moved to T9", ["A problem was moved to Checkout fix.", "2 problems were moved to Checkout fix."]],
    ["PR none → 41", "PR 41 was opened."],
    ["state building", "Its build started."],
    ["walked briefed → building → reviewing", "Its review started."],
    ["waits none → T9,T17", "It waits for Checkout fix and Price labels."],
    ["name Old name → New name", "The chief gave it the name “New name”."],
    ["Keep the old keys for one more month", "The chief decided: Keep the old keys for one more month"],
    [`page /sample/pages/T3/notes.md sha256 ${"cd".repeat(32)}`, null], ["F-T1-3 brief → polish list", null], ["state unknown-word", null], ["", null],
  ]) assert.deepEqual(said(decision), sentence, decision);
  assert.equal(said("layout → The first one", "owner answer"), "You answered “The first one”.");
  for (const kind of ["review-clean", "qa-fail", "checks-pass"]) assert.match(words.checkWords(kind), /^The .+ (?:passed|did not pass)\.$/);
  assert.equal(words.checkWords("sample-kind"), null);
});
