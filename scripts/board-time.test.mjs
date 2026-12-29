import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildBoardModel } from "../packages/sage-core/board-model.mjs";
import { boardOverview } from "../packages/sage-core/board-overview.mjs";
import { boardFacts, byLead, modelDelta, modelParts, nowOf } from "../packages/sage-core/board-page.mjs";
import { readBoardSources } from "../packages/sage-core/board-reader.mjs";
import { rangeWords } from "../packages/sage-core/state-words.mjs";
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
  assert.deepEqual([0, 7].map(count => cardOf(t, alpha(works), past(count)).text), ["no estimate yet", "no estimate yet"]);
  const card = cardOf(t, alpha(works), past(8));
  assert.deepEqual([card.text, card.finish.low, card.finish.high], ["35 min to 1.1 h left", 35, 65], "8 tasks took 60 to 102 min, and this one worked for 30");
  assert.equal(cardOf(t, alpha(works), past(8, { size: "large" })).text, "no estimate yet", "a task of another size does not count");
  assert.equal(cardOf(t, alpha(works), [], { more: [{ id: "sample-maps-7c2d3e", name: "Sample maps", tasks: past(8) }] }).text, "no estimate yet", "a task of another project does not count");
  assert.equal(cardOf(t, alpha([["implementer", 1.35, null]]), past(8)).text, "no estimate yet", "4 of 8 needed longer, too few for a range");
  assert.equal(cardOf(t, alpha([["implementer", 5, null]]), past(8)).text, "longer than usual");
});

test("F-T1646-11: a range never shows one number twice, and it is never narrower than the real one", () => {
  const words = [[25, 55], [55, 60], [55, 65], [60, 65], [75, 80], [120, 125], [2870, 2875], [2875, 2880], [6050, 6055], [6075, 6080]].map(([low, high]) => rangeWords({ low, high }));
  assert.deepEqual(words, ["25 to 55 min", "55 to 60 min", "55 min to 1.1 h", "1 to 1.1 h", "1.2 to 1.4 h", "2 to 2.1 h", "47.8 to 48 h", "47.9 h to 2 days", "4.2 to 4.3 days", "4.2 to 4.3 days"]);
  for (let low = 60; low < 9000; low += 5) assert.doesNotMatch(rangeWords({ low, high: low + 5 }), /^([\d.]+) to \1 /);
});

test("T1646: a break and a wait for you do not count as work, now and in the past", t => {
  const asks = { question: "Two?", options: "yes|no", answer: "yes", answered: JSON.stringify({ at: new Date(NOW - 0.5 * 3_600_000).toISOString() }) };
  assert.equal(cardOf(t, alpha([["implementer", 9, 8.75], ["implementer", 0.25, null]]), past(8)).text, "35 min to 1.1 h left", "a break of 8 hours is no work");
  assert.equal(cardOf(t, alpha([["implementer", 2.5, null]], { asks, asked: 2.5 }), past(8)).text, "35 min to 1.1 h left", "two hours of waiting are no work");
});

test("T1646: the other cases have no range, and each says its own words", t => {
  const asks = { question: "Two?", options: "yes|no" };
  const says = (runs, more) => { const { text, finish, gap } = cardOf(t, alpha(runs, more), past(8)); return [text, finish, gap]; };
  assert.deepEqual(says([["implementer", 1, 0.5]]), ["no agent works on it now", null, "None"]);
  assert.deepEqual(says([["implementer", 1, null]], { asks, asked: 0.5 }), ["waits for you", null, "Wait"]);
  assert.deepEqual(says([["lead", 0.5, null]]).slice(0, 2), ["35 min to 1.1 h left", { key: "shared/sample-shop-5a0b1c/T1", low: 35, high: 65 }], "a lead that builds alone has a likely finish");
});

test("T1646: the bars come from the runs and the questions, one bar for the work of one step without a break, and no step bar while a task waits for you", t => {
  const { bars } = cardOf(t, alpha([["lead", 5, 3], ["lead", 2, null], ["designer", 5, 4], ["implementer", 4, 3], ["implementer", 3.5, 2.5], ["code-reviewer", 1, null], ["toString", 1, 0.5]], { asks: { question: "Two?", options: "yes|no" }, asked: 0.5 }));
  assert.deepEqual(bars, [["Plan", minutes(5), minutes(4)], ["Build", minutes(4), minutes(2.5)], ["Review", minutes(1), minutes(0.5)], ["Lead", minutes(5), minutes(3)], ["Lead", minutes(2), null], ["Wait", minutes(0.5), null]]);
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

test("T1646: the stream has the bars of open tasks and of the last 7 days, and a pause of 5 minutes changes only the ranges", t => {
  const tasks = [alpha([["implementer", 0.5, null]]), ...past(8), { name: "Old", state: "merged", last: 24 * 8 }, { name: "Stopped", state: "abandoned", last: 5 }];
  const model = read(t, tasks), later = read(t, tasks, { at: new Date(NOW.getTime() + 5 * MINUTE) });
  assert.deepEqual(model.times.map(({ key }) => key.split("/T")[1]), ["1", "2", "3", "4", "5", "6", "7", "8", "9"]);
  const parts = ({ at, ...content }) => modelParts(content), delta = JSON.parse(modelDelta(parts(model), parts(later), { from: 1, at: later.at }).text);
  assert.deepEqual([Object.keys(delta.upsert), delta.upsert.finishes, delta.set], [["finishes"], [{ key: "shared/sample-shop-5a0b1c/T1", low: 25, high: 60 }], {}]);
});

test("T1646: moving tasks go by the nearest likely finish, on Now and in a column, and Next to finish starts with the first", t => {
  const facts = factsOf(read(t, [alpha([["implementer", 0.1, null]]), { name: "Beta", state: "building", runs: [["implementer", 0.6, null]] }, { name: "New size", state: "building", size: "large", runs: [["implementer", 0.1, null]] }, ...past(20)]));
  const page = nowOf(facts), names = list => list.map(card => card.task.name);
  assert.deepEqual([names(page.rows), names(page.soon), names(facts.cards).slice(0, 3)], [["Beta", "Alpha", "New size"], ["Beta", "Alpha"], ["Beta", "Alpha", "New size"]]);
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
