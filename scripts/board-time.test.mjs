import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildBoardModel } from "../packages/sage-core/board-model.mjs";
import { boardOverview } from "../packages/sage-core/board-overview.mjs";
import { boardFacts, byLead, modelParts, nowOf } from "../packages/sage-core/board-page.mjs";
import { readBoardSources } from "../packages/sage-core/board-reader.mjs";
import { finishWords, spentWords } from "../packages/sage-core/state-words.mjs";
import { writeNowState } from "./fixtures/board-now.mjs";

const NOW = new Date(new Date().setHours(12, 0, 0, 0)), MINUTE = 60_000, minutes = hours => Math.round(NOW.getTime() / MINUTE - hours * 60);
function read(t, tasks, { edit = () => {}, at = NOW, more = [] } = {}) {
  const root = tempDir("sage-board-time-", t);
  writeNowState(root, NOW.toISOString(), [{ id: "sample-shop-5a0b1c", name: "Sample shop", tasks }, ...more]);
  const raw = buildBoardModel(readBoardSources([{ id: "shared", path: root, label: "Shared" }], { now: at.getTime() }), { now: at.toISOString() });
  edit(raw);
  return boardOverview(raw);
}
const factsOf = model => boardFacts(model, { now: NOW.getTime(), clock: () => "10:00" });
const cardOf = (t, task, past = [], options) => factsOf(read(t, [task, ...past], options)).cards.find(card => card.task.name === "Alpha");
const past = (count, more = {}) => Array.from({ length: count }, (_, i) => ({ name: `Past ${i}`, state: "merged", last: 30 + i, runs: [["implementer", 31 + i + i / 10, 30 + i]], ...more }));
const alpha = (runs, more) => ({ name: "Alpha", state: "building", runs, ...more });

test("T1646: the likely finish is a range from at least 8 finished tasks of the same project and size that worked as long in this step", t => {
  const works = [["implementer", 0.5, null]];
  assert.deepEqual([0, 7].map(count => cardOf(t, alpha(works), past(count)).text), ["in Build since 10:00", "in Build since 10:00"]);
  const card = cardOf(t, alpha(works), past(8));
  assert.deepEqual([card.text, card.finish.low, card.finish.high], ["35 min to 1 h 05 left", 35, 65], "8 tasks took 60 to 102 min, and this one worked for 30");
  assert.equal(cardOf(t, alpha(works), past(8, { size: "large" })).text, "in Build since 10:00", "a task of another size does not count");
  assert.equal(cardOf(t, alpha(works), [], { more: [{ id: "sample-maps-7c2d3e", name: "Sample maps", tasks: past(8) }] }).text, "in Build since 10:00", "a task of another project does not count");
  assert.equal(cardOf(t, alpha([["implementer", 5, null]]), past(8)).text, "longer than usual");
});

test("F-T1677-19, F-T1646-11: a time has one form on each page, and a range never shows one time twice and is never narrower than the real one", () => {
  assert.deepEqual([0, 0.4, 1, 59, 60, 65, 150, 599, 600, 725, 2880].map(minutes => spentWords(minutes)), ["under 1 min", "under 1 min", "1 min", "59 min", "1 h", "1 h 05", "2 h 30", "9 h 59", "10 h", "12 h", "48 h"]);
  const words = [[5, 5], [20, 45], [20, 150], [60, 65], [120, 180], [595, 605], [620, 625]].map(([low, high]) => finishWords({ low, high }));
  assert.deepEqual(words, ["5 min left", "20 to 45 min left", "20 min to 2 h 30 left", "1 h to 1 h 05 left", "2 h to 3 h left", "9 h 55 to 11 h left", "10 h to 11 h left"]);
});

test("F-T1677-15, F-T1677-18: while a task works, its likely finish never moves away, and time alone changes no part of the stream", t => {
  const tasks = [alpha([["implementer", 0.5, null]]), ...past(8)], model = read(t, tasks), left = from => { const { finish } = boardFacts(model, { now: NOW.getTime() + from * MINUTE, clock: () => "" }).cards.find(card => card.task.name === "Alpha"); return finish.longer ? "longer" : [finish.low, finish.high]; };
  assert.deepEqual([0, 4, 5, 20, 45, 60, 65].map(left), [[35, 65], [35, 65], [30, 60], [15, 45], [5, 20], [5, 5], "longer"]);
  for (const from of [5, 20, 45, 60]) assert.deepEqual(read(t, tasks, { at: new Date(NOW.getTime() + from * MINUTE) }).finishes, model.finishes);
});

test("T1646: a break and a wait for you do not count as work, now and in the past", t => {
  const asks = { question: "Two?", options: "yes|no", answer: "yes", answered: JSON.stringify({ at: new Date(NOW - 0.5 * 3_600_000).toISOString() }) };
  assert.equal(cardOf(t, alpha([["implementer", 9, 8.75], ["implementer", 0.25, null]]), past(8)).text, "35 min to 1 h 05 left", "a break of 8 hours is no work");
  assert.equal(cardOf(t, alpha([["implementer", 2.5, null]], { asks, asked: 2.5 }), past(8)).text, "35 min to 1 h 05 left", "two hours of waiting are no work");
});

test("T1646: the other cases have no range, and each says its own words", t => {
  const asks = { question: "Two?", options: "yes|no" };
  const says = (runs, more) => { const { text, finish, gap } = cardOf(t, alpha(runs, more), past(8)); return [text, finish, gap]; };
  assert.deepEqual(says([["implementer", 1, 0.5]]), ["no agent", null, "None"]);
  assert.deepEqual(says([["implementer", 1, null]], { asks, asked: 0.5 }), ["waits for you", null, "Wait"]);
  assert.deepEqual(says([["lead", 0.5, null]]).slice(0, 2), ["35 min to 1 h 05 left", { low: 35, high: 65, by: minutes(-65 / 60) * MINUTE }], "a lead that builds alone has a likely finish");
});

test("T1646: the bars come from the runs and the questions, one bar for the work of one step without a break, and no step bar while a task waits for you", t => {
  const { bars } = cardOf(t, alpha([["lead", 5, 3], ["lead", 2, null], ["designer", 5, 4], ["implementer", 4, 3], ["implementer", 3.5, 2.5], ["code-reviewer", 1, null], ["toString", 1, 0.5]], { asks: { question: "Two?", options: "yes|no" }, asked: 0.5 }));
  assert.deepEqual(bars, [["Plan", minutes(5), minutes(4)], ["Build", minutes(4), minutes(2.5)], ["Review", minutes(1), minutes(0.5)], ["Lead", minutes(5), minutes(3)], ["Lead", minutes(2), null], ["Wait", minutes(0.5), null]]);
});

test("F-T1677-13: an open question of a merged task waits from the time that it was asked, and an answered one ends with the answer", t => {
  const waits = more => read(t, [{ name: "Alpha", state: "merged", last: 2, asks: { question: "Two?", options: "yes|no", ...more }, asked: 3 }]).times[0].bars.filter(([kind]) => kind === "Wait");
  assert.deepEqual(waits(), [["Wait", minutes(3), null]]);
  assert.deepEqual(waits({ answer: "yes", answered: JSON.stringify({ at: new Date(NOW - 2.5 * 3_600_000).toISOString() }) }), [["Wait", minutes(3), minutes(2.5)]]);
});

test("T1646: a start in the future, an end before the start, no end and a broken time give no wrong bar and no error", t => {
  const odd = edits => { const model = read(t, [alpha([["implementer", 2, 1], ["code-reviewer", 0.5, null]])], { edit: raw => Object.assign(raw.tasks[0].runs[0], edits) }); return factsOf(model).cards[0].bars.find(([kind]) => kind === "Build"); };
  const at = hours => new Date(NOW - hours * 3_600_000).toISOString();
  assert.deepEqual(odd({ started: at(-5), ended: at(-6) }), ["Build", minutes(0), minutes(0)]);
  assert.deepEqual(odd({ ended: at(3) }), ["Build", minutes(2), minutes(2)]);
  assert.deepEqual(odd({ ended: "" }), ["Build", minutes(2), minutes(2)]);
  assert.equal(odd({ started: "soon" }), undefined);
});

test("F-T1646-31: a time that is no text and no number in the answer of a question is no time, and the board reads the rest", t => {
  for (const cell of ["answered", "picked"]) for (const at of [{ toString: 1 }, ["2026-01-01"], true, {}]) {
    const card = cardOf(t, alpha([["implementer", 1, null]], { asks: { question: "Two?", options: "yes|no", answer: "yes" }, asked: 0.5 }), [], { edit: raw => { raw.tasks[0].gateRows[0][cell] = JSON.stringify({ at }); } });
    assert.deepEqual(card.bars, [["Build", minutes(1), null]], `${cell}: ${JSON.stringify(at)}`);
  }
});

test("T1646: the stream has the bars of open tasks and of the last 7 days, and a pause of 5 minutes changes nothing", t => {
  const tasks = [alpha([["implementer", 0.5, null]]), ...past(8), { name: "Old", state: "merged", last: 24 * 8 }, { name: "Stopped", state: "abandoned", last: 5 }];
  const model = read(t, tasks), later = read(t, tasks, { at: new Date(NOW.getTime() + 5 * MINUTE) });
  assert.deepEqual(model.times.map(({ key }) => key.split("/T")[1]), ["1", "2", "3", "4", "5", "6", "7", "8", "9"]);
  const parts = ({ at, ...content }) => modelParts(content);
  assert.deepEqual(parts(later), parts(model));
});

test("T1646: moving tasks go by the nearest likely finish, on Now and in a column", t => {
  const facts = factsOf(read(t, [alpha([["implementer", 0.1, null]]), { name: "Beta", state: "building", runs: [["implementer", 0.6, null]] }, { name: "New size", state: "building", size: "large", runs: [["implementer", 0.1, null]] }, ...past(20)]));
  const page = nowOf(facts), names = list => list.map(card => card.task.name);
  assert.deepEqual([names(page.rows), names(facts.cards).slice(0, 3)], [["Beta", "Alpha", "New size"], ["Beta", "Alpha", "New size"]]);
});

test("F-T1646-5, F-T1646-6: a task that may have stopped is not counted as moving; a merged task never may have stopped", t => {
  const at = new Date(NOW.getTime() + 30 * 3_600_000);
  const model = read(t, [alpha([["implementer", 0.5, null]]), { name: "Merged one", state: "merged", last: 2, runs: [["implementer", 3, null]] }], { at }), page = nowOf(factsOf(model));
  assert.deepEqual(page.problems.map(({ say }) => say), ["Alpha in Sample shop stands still."]);
  assert.deepEqual([page.moving, page.projects[0].moving], [0, 0]);
  const card = page.rows.find(({ task }) => task.name === "Alpha");
  assert.doesNotMatch(card.task.says, /at work/);
  assert.deepEqual([card.gap, card.bars], ["Stopped", [["Build", minutes(0.5), minutes(0.5)]]]);
});

test("T1640: a helper stands under the newest lead that was at work when it started, and an agent that no lead started stands alone", () => {
  const at = hour => hour === null ? "" : new Date(Date.UTC(2026, 11, 26) + hour * 60 * MINUTE).toISOString(), run = (id, role, from, to) => ({ id, role, started: at(from), ended: at(to) });
  const grouped = runs => byLead(runs).map(({ lead, runs }) => [lead?.id ?? null, runs.map(({ id }) => id).join(" ")]);
  assert.deepEqual(grouped([run("R9", "qa", 9, null), run("R1", "pe", 1, 2), run("R2", "lead", 3, 6), run("R3", "implementer", 3, 4), run("R4", "lead", 5, 8), run("R5", "qa", 5, 6), run("R6", "qa", 7, 8), run("R7", "qa", 8.5, 9), run("R8", "lead", 9, null), run("R10", "qa", null, null)]),
    [[null, "R1"], ["R2", "R2 R3"], ["R4", "R4 R5 R6"], [null, "R7"], ["R8", "R8 R9"], [null, "R10"]]);
  assert.deepEqual([grouped([]), grouped([run("R1", "qa", null, null)])], [[], [[null, "R1"]]]);
});
