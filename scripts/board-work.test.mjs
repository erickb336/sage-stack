import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { buildBoardModel } from "../packages/sage-core/board-model.mjs";
import { boardOverview } from "../packages/sage-core/board-overview.mjs";
import { boardFacts, neverHidden, nowOf } from "../packages/sage-core/board-page.mjs";
import { readBoardSources } from "../packages/sage-core/board-reader.mjs";
import { renderTaskText } from "../packages/sage-core/board-render.mjs";
import { questionText } from "../packages/sage-core/state-words.mjs";
import { writeMovedState, writeNowState } from "./fixtures/board-now.mjs";

const NOW = new Date(new Date().setHours(12, 0, 0, 0)), clock = () => "10:00";
function read(t, state) {
  const root = tempDir("sage-board-work-", t);
  writeNowState(root, NOW.toISOString(), state);
  return buildBoardModel(readBoardSources([{ id: "shared", path: root, label: "Shared" }], { now: NOW.getTime() }), { now: NOW.toISOString() });
}
const factsOf = raw => boardFacts(boardOverview(raw), { now: NOW.getTime(), clock });
const columns = ({ cards }) => Object.fromEntries(["Up next", "Plan", "Build", "Review", "Done"].map(step => [step, cards.filter(card => card.step === step).map(card => [card.task.name, card.tag, card.text, card.quiet].filter(Boolean).join(" | "))]));
const shop = tasks => [{ id: "sample-shop-5a0b1c", name: "Sample shop", tasks }];
const cardOf = (t, task, edit = () => {}) => { const raw = read(t, shop([task])); edit(raw.tasks[0]); return factsOf(raw).cards[0]; };

test("T1644: each state is in its column with its mark, and a column starts with what needs you, then a problem, a repair, what moves and what no agent works on", t => {
  const still = "no agent works on it now";
  assert.deepEqual(columns(factsOf(read(t, "each"))), {
    "Up next": ["Gift notes | Cannot start | because Badges was stopped", "Order history | after Checkout fix", "Trip notes | after Shared lists"],
    Plan: ["Shared lists | Needs you | waits for you", "Share by link | no estimate yet", `Tag colours | ${still} | last activity 2 days ago`],
    Build: ["Price alerts | Fixing a problem | no estimate yet", `Map legend | A problem to fix | ${still} | last activity 1 day ago`, "Slow uploads | no estimate yet", `Old map tiles | On hold by the chief | ${still} | last activity 2 days ago`, `Search filters | ${still}`, `Photo upload | ${still}`],
    Review: ["Offline maps | Needs you | waits for you", "Checkout fix | no estimate yet", `Map colours | ${still} | last activity 3 days ago`],
    Done: ["Order emails | done 10:00", "Badges | stopped by you", "Why uploads stop | done 10:00"],
  });
});

test("T1644: each open state, with an agent, with no agent and with a question: the column holds, the question comes first, and only a repair and a question have a tag", t => {
  const STEP = { framed: "Plan", designing: "Plan", replan: "Plan", briefed: "Build", building: "Build", repairing: "Build", held: "Build", reviewing: "Review", verifying: "Review" };
  const TAGS = { repairing: ["Fixing a problem", "A problem to fix"], held: ["On hold by the chief", "On hold by the chief"] };
  const asks = { question: "Two lists, or one?", options: "Two|One", recommendation: "Two" };
  for (const [state, step] of Object.entries(STEP)) {
    const task = { name: "Alpha", state }, [busy = null, idle = null] = TAGS[state] ?? [];
    const works = cardOf(t, { ...task, agents: ["implementer"] }), rests = cardOf(t, task), waits = cardOf(t, { ...task, agents: ["implementer"], asks, asked: 1 });
    assert.deepEqual([works.step, works.tag, works.text, works.task.agents], [step, busy, "no estimate yet", 1], `${state}, an agent works`);
    assert.deepEqual([rests.step, rests.tag, rests.text], state === "framed" ? ["Up next", null, "free to start"] : [step, idle, "no agent works on it now"], `${state}, no agent`);
    assert.deepEqual([waits.step, waits.tag, waits.text, waits.rank], [step, "Needs you", "waits for you", 0], `${state}, a question is open`);
  }
  const design = cardOf(t, { name: "Alpha", state: "awaiting-you" });
  assert.deepEqual([design.step, design.tag, design.rank], ["Plan", "Needs you", 0], "a design that waits for you needs you, also when the logbook has no question for it");
});

test("T1644: Ready to merge shows only when the merge check agrees; a check that did not run or that refuses says so", t => {
  const checked = mergeCheck => card => { card.reasons = []; card.needs = []; card.mergeCheck = mergeCheck; };
  const tagOf = (state, mergeCheck) => { const { step, tag, task } = cardOf(t, { name: "Alpha", state, agents: ["qa"] }, checked(mergeCheck)); return [step, tag, task.merge ?? null]; };
  for (const state of ["verified", "pr-ready"]) {
    assert.deepEqual(tagOf(state, { ok: true }), ["Review", "Ready to merge", null]);
    assert.deepEqual(tagOf(state, null), ["Review", "Checks passed", null]);
    assert.deepEqual(tagOf(state, { ok: false, text: "The merge check refuses this head." }), ["Review", "Checks passed", "The merge check refuses this head."]);
  }
  const merge = cardOf(t, { name: "Alpha", state: "verified" });
  assert.deepEqual([merge.tag, questionText(merge.question.need, merge.question.task)], ["Needs you", "Merge Alpha into main? The board has not checked it."], "with autopilot off, the merge waits for you");
});

test("T1644: a state that the board does not know goes to Up next and says so, and the other tasks keep their place", t => {
  const model = boardOverview(read(t, "each")), facts = boardFacts({ ...model, tasks: model.tasks.map(task => task.name === "Search filters" ? { ...task, state: "sideways" } : task) }, { now: NOW.getTime(), clock });
  const card = facts.cards.find(({ task }) => task.name === "Search filters");
  assert.deepEqual([card.step, card.text], ["Up next", "state not known"]);
});

test("T1644: in Up next the priority comes first, then the task that more tasks wait for", t => {
  const { cards } = factsOf(read(t, shop([{ name: "Later", state: "framed", priority: "P2" }, { name: "Alone", state: "framed" }, { name: "Base", state: "framed" }, { name: "First", state: "framed", waits: "T3", priority: "P0" }, { name: "Second", state: "framed", waits: "T3" }])));
  assert.deepEqual(cards.map(card => card.task.name), ["First", "Base", "Alone", "Second", "Later"]);
});

test("T1644: with 20 moving tasks before them in the logbook, the questions, the problems and the repairs are the ones that a column never hides", t => {
  const busy = Array.from({ length: 20 }, (_, i) => ({ name: `Busy ${i}`, state: "building", agents: ["implementer"] }));
  const { cards } = factsOf(read(t, shop([...busy, { name: "Repair", state: "repairing", agents: ["implementer"] }, { name: "Ask", state: "building", asks: { question: "Two?", options: "yes|no", recommendation: "yes" }, asked: 1 }])));
  assert.deepEqual(cards.filter(neverHidden).map(card => card.task.name), ["Ask", "Repair"]);
  assert.deepEqual(cards.slice(0, 2).map(card => card.task.name), ["Ask", "Repair"], "they come first, so a fold of the column cannot hold them");
});

test("F-T1644-18: the old copy of a moved task is never done: it counts in no number of Now and in no progress, it names its live task, and the chat says that it moved", t => {
  const dir = tempDir("sage-board-moved-", t), old = join(dir, "old"), root = join(dir, "logbooks"), book = "sample-shop-5a0b1c";
  writeMovedState(root, old, NOW.toISOString());
  const raw = buildBoardModel(readBoardSources([{ id: "claude", path: old, label: "Claude", provider: "claude" }, { id: "shared", path: root, label: "Shared" }], { now: NOW.getTime() }), { now: NOW.toISOString() });
  const facts = factsOf(raw), page = nowOf(facts), copies = facts.cards.filter(card => card.task.moved);
  assert.deepEqual(copies.map(card => [card.task.name, card.end, card.text, card.task.moved]), [["Price labels", "T4"], ["Checkout fix", "T1"], ["Gift notes", "T3"]].map(([name, live]) => [name, "moved", "moved to the shared logbook", `shared/${book}/${live}`]));
  assert.deepEqual(facts.cards.slice(-3), copies, "the live tasks come first");
  assert.deepEqual([page.rows.map(row => row.task.key), page.next, page.done.map(task => task.key)], [[`shared/${book}/T1`, `shared/${book}/T2`], 1, [`shared/${book}/T4`]]);
  assert.deepEqual(["shared", "claude"].map(from => { const { done, total, stopped, moved } = facts.progress(`${from}/${book}/M1`); return [done, total, stopped, moved]; }), [[1, 3, 0, 0], [1, 1, 0, 3]]);
  assert.doesNotMatch(renderTaskText(raw.tasks.find(task => task.key === `claude/${book}/T2`)), /did not take it/);
});
