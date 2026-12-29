import "./test-env.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { cardCache } from "../packages/sage-core/board-model.mjs";
import { boardFacts, headlineOf, nowOf, sinceOf, stoppedFor } from "../packages/sage-core/board-page.mjs";
import { renderTaskText } from "../packages/sage-core/board-render.mjs";
import { chiefMark, nextStep, questionText } from "../packages/sage-core/state-words.mjs";
import { BOOK, NOW, at, board, book, clock, ended, gate, live, quiet, run, task, told, verified } from "./fixtures/board-chiefs.mjs";

const one = (id, rest, options) => { const shown = board(book(rest), options); return { ...shown, ...shown.card(id) }; };
const says = ({ task, tag, tone, text, page }) => [task.act.case, tag, tone, text, page.questions.length, page.problems.length];
const checked = (rest = {}) => { const { task, ledger } = verified("T1", rest.task); return { ...rest, tasks: [task], ledger }; };
const YOU = ["Needs you", "am", "waits for you"];

test("row 1: an ended task asks nobody, and its open question still asks the owner", () => {
  assert.deepEqual(says(one("T1", { tasks: [task("T1", "merged")] })).slice(0, 3), ["ended", null, ""]);
  assert.equal(one("T1", { tasks: [task("T1", "merged")], gates: [gate("G1", "T1")] }).task.act.case, "asked");
});

test("row 2: an open question is the owner's with a live, a quiet and a stopped chief, and before the owner's wait", () => {
  for (const [name, record] of Object.entries({ live: live(), quiet: quiet(), ended: ended() })) {
    const shown = one("T1", { chiefs: { C1: record }, tasks: [task("T1", "building")], gates: [gate("G1", "T1")] });
    assert.deepEqual(says(shown), ["asked", ...YOU, 1, 0], name);
    assert.equal(shown.says, "waits for your answer", name);
  }
  assert.deepEqual(says(one("T1", { tasks: [task("T1", "building")], gates: [gate("G1", "T1")], decisions: [told("T1")] })), ["asked", ...YOU, 1, 0]);
});

test("row 3: the owner's wait shows the owner's words and asks nobody, also when the task is verified, has an agent, or the chief stopped", () => {
  const words = "you said “wait until the maps are done”";
  for (const rest of [{ tasks: [task("T1", "framed")] }, checked(), { ...checked(), chiefs: { C1: live({ autopilot: false }) } }, { ...checked(), chiefs: { C1: ended() } }, { tasks: [task("T1", "building")], runs: [run("R1", "T1")] }]) {
    const shown = one("T1", { ...rest, decisions: [told("T1")] });
    assert.deepEqual([...says(shown), shown.page.moving], ["held", "On hold", "", words, 0, 0, 0]);
    assert.match(shown.says, /^on hold: you said “wait until the maps are done”/);
  }
  const kept = one("T1", { tasks: [task("T1", "held", { round: "3", hold: "round" })], gates: [gate("G1", "T1", { question: "T1 is held after 3 rounds. What now?", options: "merge as it is|one more round|keep held", answer: "keep held", kind: "hold" }), gate("G2", "T1", { answer: "yes" })] });
  assert.deepEqual(says(kept).slice(0, 4), ["held", "On hold", "", "you said “keep held”"], "F-T1648-223: also after a later answer, as sage pickup reads it");
  assert.equal(kept.raw.tasks[0].loop.next, "It waits for you.");
  const long = one("T1", { tasks: [task("T1", "framed")], decisions: [told("T1", `wait\n${"very ".repeat(90)}long`)] }).task.act.words;
  assert.ok([...long].length === 160 && long.endsWith("…") && !long.includes("\n"), "long words are cut to one line");
});

test("row 4: an unmet wait waits; a wait that can never end is red in front, also with an agent, and its panel has the next step", () => {
  const waits = one("T1", { tasks: [task("T1", "framed", { waits: "T2" }), task("T2", "building")], runs: [run("R1", "T2")] });
  assert.deepEqual(says(waits), ["waits", null, "", "after Sample T2", 0, 0]);
  for (const runs of [[], [run("R1", "T1")]]) {
    const shown = one("T1", { tasks: [task("T1", "briefed", { waits: "T2" }), task("T2", "abandoned")], runs }), [problem] = shown.facts.problemsOf(`${BOOK}/T1`);
    assert.deepEqual([shown.task.act.case, shown.tag, shown.tone, shown.rank], ["never", "Cannot start", "rd", 1]);
    assert.equal(problem.kind, "task");
  }
});

test("F-T1679-76: a verified task that waits for another one says so on each page and in the chat board, and never that it is ready to merge", () => {
  const { task: ready, ledger } = verified("T1", { waits: "T2" }), shown = one("T1", { tasks: [ready, task("T2", "building")], ledger });
  assert.deepEqual(says(shown), ["waits", null, "", "after Sample T2", 0, 0]);
  for (const said of [shown.says, shown.raw.tasks[0].loop.now.text, renderTaskText(shown.raw.tasks[0])]) assert.doesNotMatch(said, /ready to merge/i);
  assert.match(renderTaskText(shown.raw.tasks[0]), /Merges when T2 merges/);
});

test("row 5: a refused merge is the chief's with a live or a quiet chief, and a part of the chief's problem when it stopped", () => {
  const landing = () => ({ ok: false, reason: "T1 refused." });
  for (const record of [live(), quiet(), live({ autopilot: false })]) assert.deepEqual(says(one("T1", { ...checked(), chiefs: { C1: record } }, { landing })), ["refused", "A problem to fix", "", "the merge check refused it", 0, 0]);
  const gone = one("T1", { ...checked(), chiefs: { C1: ended({ autopilot: false }) } }, { landing });
  assert.deepEqual(says(gone), ["left", "Stopped", "rd", "chief stopped 08:00", 0, 1]);
  assert.equal(gone.page.problems[0].rows[0].said, "the merge check refused it");
});

test("row 6: a teammate's missing review asks no question, also when autopilot is off or the chief stopped", () => {
  for (const record of [live(), live({ autopilot: false }), ended()]) assert.deepEqual(says(one("T1", { ...checked(), chiefs: { C1: record } }, { landing: () => ({ ok: false, review: true, reason: "needs a review" }) })), ["review", "Waits for review", "", "a teammate approves it on GitHub", 0, 0]);
});

test("row 7: with autopilot off, the merge is one question with a live, a quiet and a stopped chief, and stands in the order of the time that it became ready", () => {
  for (const record of [live(), quiet(), live({ at: Date.parse(at(9)) }), ended()]) {
    const shown = one("T1", { ...checked(), chiefs: { C1: { ...record, autopilot: false } } }), [{ need }] = shown.page.questions;
    assert.deepEqual(says(shown), ["merge", ...YOU, 1, 0]);
    assert.deepEqual([questionText(need, "Sample T1"), need.question], ["Merge PR 30, Sample T1, into main?", "Autopilot is off, so the merge waits for you."]);
  }
  const { task: ready, ledger } = verified("T1"), order = asked => board(book({ chiefs: { C1: live({ autopilot: false }) }, tasks: [ready, task("T2", "building")], ledger, gates: [gate("G1", "T2", { at: at(asked) })] })).page.questions.map(({ need }) => [need.kind, need.askedAt]);
  assert.deepEqual([order(0.1), order(2)], [[["merge", at(1)], ["gate", at(0.1)]], [["gate", at(2)], ["merge", at(1)]]]);
});

test("F-T1648-217, F-T1648-230: the merge question of a stopped or a missing chief has one step, in the chat that the owner opens; a chief with a chat keeps its own", () => {
  const step = chiefs => { const { model, page: { questions: [{ need }] } } = one("T1", { ...checked(chiefs ? {} : { task: { chief: "" } }), chiefs: chiefs ?? {} }); return nextStep(need, stoppedFor(model, need)); };
  for (const C1 of [ended({ autopilot: false }), live({ autopilot: false, at: Date.parse(at(9)) })]) assert.equal(step({ C1 }), "Open a chat in the folder sample-maps, and say there to merge it.");
  assert.equal(step(null), "Open a chat in the folder sample-maps, and say there to merge it.");
  for (const C1 of [live({ autopilot: false }), quiet({ autopilot: false })]) assert.equal(step({ C1 }), "Merge it in the chief's chat. The chief runs the merge check first.");
  assert.equal(nextStep({ kind: "move", gate: "G9" }, { folder: "sample-maps" }), "Open a chat in the folder sample-maps, and answer there.");
  assert.equal(nextStep({ kind: "gate", gate: "G1", options: ["yes", "no"] }, { folder: "sample-maps" }), null, "the board takes the answer");
});

test("row 8: with autopilot on, nobody asks for the merge; a quiet chat is named, and a stopped chief takes the task into its problem", () => {
  assert.deepEqual(says(one("T1", checked())), ["merges", "Ready to merge", "gd", "Merges by itself", 0, 0]);
  const blind = one("T1", checked(), { landing: null });
  assert.deepEqual([blind.tag, blind.tone, blind.text, blind.says], [null, "gd", "Merges by itself", "not checked by the board. It merges by itself"], "a check that the board cannot run is not ready to merge");
  assert.deepEqual(says(one("T1", { ...checked(), chiefs: { C1: quiet() } })), ["merges", "Ready to merge", "gd", "Merges by itself, its chat is quiet", 0, 0]);
  assert.deepEqual(says(one("T1", { ...checked(), chiefs: { C1: ended() } })), ["left", "Stopped", "rd", "chief stopped 08:00", 0, 1]);
});

test("F-T1648-207: a chief with no sign of life for 8 hours promises no merge, also when an agent row still runs or a question waits", () => {
  const rest = checked(), busy = { tasks: [...rest.tasks, task("T2", "building")], ledger: rest.ledger }, agent = { ...busy, runs: [run("R1", "T2")] }, question = { ...busy, gates: [gate("G1", "T2")] };
  const shown = (tables, hours, autopilot = true, more) => one("T1", { ...tables, chiefs: { C1: live({ at: Date.parse(at(hours)), autopilot, ...more }) } }), card = ({ task, tag, tone, text }) => [task.act.case, tag, tone, text];
  assert.equal(shown(agent, 8.1, true, { ended: "off", endedAt: Date.parse(at(8)) }).task.act.case, "stuck", "also when sage mode went off and the agent goes on");
  for (const [why, tables] of Object.entries({ agent, question })) {
    assert.deepEqual(card(shown(tables, 7.9)), ["merges", "Ready to merge", "gd", "Merges by itself, its chat is quiet"], why);
    const late = shown(tables, 8.1), [problem] = late.page.problems;
    assert.deepEqual([...card(late), late.says], ["stuck", "Stopped", "rd", "its chief is quiet", "stopped in Review, and its chief is quiet"], why);
    assert.deepEqual([problem.say, problem.more, problem.count, late.page.problems.length], ["Sample T1 in Sample maps stands still.", "The chief gave its last sign at 03:54, so nobody may see it. Only the merge is left.", 1, 1], why);
    assert.equal(late.raw.tasks[0].loop.now.text, "Verified.", why);
    assert.deepEqual([shown(tables, 8.1, false).task.act.case, shown(tables, 8.1, null).task.act.case], ["merge", "unsure"], why);
    assert.notEqual(late.model.chiefs[0].session, "stopped", "the pages that show the chief do not change");
  }
});

test("F-T1677-29 to -32, -24: a chief silent for 8 hours is one problem in each row that waits for the chief, and Agents says the same", () => {
  const rest = checked(), other = [task("T2", "building")], agent = run("R2", "T2"), refused = { landing: () => ({ ok: false, reason: "T1 refused." }) };
  const shown = (tables, hours, options) => one("T1", { ledger: rest.ledger, ...tables, chiefs: { C1: live({ at: Date.parse(at(hours)) }) } }, options);
  for (const [why, before, tables, options] of [
    ["its own agent row still runs", "merges", { tasks: rest.tasks, runs: [run("R1", "T1")] }],
    ["the merge check refused it", "refused", { tasks: [...rest.tasks, ...other], runs: [agent] }, refused],
    ["its agent failed", "idle", { tasks: [task("T1", "building"), ...other], runs: [run("R1", "T1", "failed"), agent] }],
    ["no agent works on it", "idle", { tasks: [task("T1", "building"), ...other], runs: [agent] }],
  ]) {
    assert.equal(shown(tables, 7.9, options).task.act.case, before, why);
    const late = shown(tables, 8.1, options), [chief] = late.model.chiefs;
    assert.deepEqual([late.task.act.case, late.tag, late.tone, late.text, late.page.problems.length, late.page.problems[0].count], ["stuck", "Stopped", "rd", "its chief is quiet", 1, 1], why);
    assert.doesNotMatch(late.says, /chief repairs/, why);
    assert.match(late.page.problems[0].more, /^The chief gave its last sign at 03:54, so nobody may see it\./, why);
    assert.equal(chiefMark(chief), "quiet", why);
  }
  const merge = shown({ tasks: rest.tasks, runs: [run("R1", "T1")] }, 8.1).page.problems[0];
  assert.match(merge.more, /Only the merge is left\.$/);
  assert.equal(merge.rows[0].said, "only the merge is left");
  assert.equal(shown({ tasks: [task("T1", "building")], runs: [run("R1", "T1")] }, 8.1).task.act.case, "works", "a working agent moves its task");
  const { model } = board(book({ chiefs: { C1: live({ at: Date.parse(at(7)) }) }, tasks: other, runs: [agent] }));
  assert.equal(model.next, Date.parse(at(-1)), "the board reads again when the 8 hours end");
});

test("row 9: with autopilot not known, the owner is asked, and the text says that the board cannot tell", () => {
  const shown = one("T1", { ...checked(), chiefs: { C1: live({ autopilot: null }) } });
  assert.deepEqual([...says(shown), shown.page.questions[0].need.question], ["unsure", ...YOU, 1, 0, "The board cannot tell if autopilot is on, so the merge waits for you."]);
  const undated = one("T1", { ...checked(), chiefs: { C1: live({ at: null }) } });
  assert.deepEqual([undated.task.act.case, undated.model.chiefs[0].autopilot], ["unsure", null], "F-T1648-211: a live file with no valid time does not tell autopilot");
});

test("rows 7 to 9: a merge check that the board still reads asks for no merge; one that it cannot run says so in the question", () => {
  const reading = { landing: () => ({ ok: false, unread: true, reading: true, reason: "the board is still reading" }) };
  assert.deepEqual(says(one("T1", { ...checked(), chiefs: { C1: live({ autopilot: false }) } }, reading)), ["checks", "Checks run", "", "the checks before the merge run", 0, 0]);
  const blind = one("T1", { ...checked(), chiefs: { C1: live({ autopilot: false }) } }, { landing: null });
  assert.match(blind.page.questions[0].need.question, /^Autopilot is off, so the merge waits for you\. The merge check is not checked on 7777777/);
});

test("row 10: a task with a working agent moves, and nothing is asked", () => {
  const shown = one("T1", { tasks: [task("T1", "building")], runs: [run("R1", "T1")] });
  assert.deepEqual([shown.task.act.case, shown.kind, shown.page.moving, shown.page.questions.length, shown.page.problems.length], ["works", "moves", 1, 0, 0]);
});

test("row 11: a started task with no agent is the live chief's, a quiet chief's problem only after a failure, and a stopped or missing chief's problem at once", () => {
  const failed = [run("R1", "T1", "failed")], tasks = [task("T1", "building")];
  for (const runs of [[], failed]) assert.deepEqual(says(one("T1", { tasks, runs })), ["idle", null, "", "no agent", 0, 0], "a live chief acts");
  assert.equal(one("T1", { tasks, chiefs: { C1: quiet() } }).task.act.case, "idle");
  assert.deepEqual(says(one("T1", { tasks, runs: failed, chiefs: { C1: quiet() } })), ["stuck", "Stopped", "rd", "its chief is quiet", 0, 1]);
  const gone = one("T1", { tasks, chiefs: { C1: ended() } });
  assert.deepEqual([...says(gone), gone.says], ["left", "Stopped", "rd", "chief stopped 08:00", 0, 1, "stopped in Build at 08:00, because the chief of Sample maps stopped"]);
  const free = one("T1", { tasks: [task("T1", "building", { chief: "" })], chiefs: { C1: ended() } });
  assert.deepEqual([...says(free), free.page.problems[0].say], ["left", "Stopped", "rd", "no chat works as its chief", 0, 1, "Sample maps has no chief."]);
  assert.equal(one("T1", { tasks: [task("T1", "building", { chief: "" })], chiefs: { C1: ended(), C2: live() } }).task.act.case, "idle", "any live chief of the project may take a free task");
});

test("row 12: a framed task is up next and never a problem, also when its chief stopped", () => {
  for (const chief of ["C1", ""]) assert.deepEqual(says(one("T1", { tasks: [task("T1", "framed", { chief })], chiefs: { C1: ended() } })), ["next", null, "", "free to start", 0, 0]);
});

test("a task offered to the other provider waits for its chat, and is no problem when its chief stopped", () => {
  for (const record of [live(), ended()]) assert.deepEqual(says(one("T1", { tasks: [task("T1", "building", { offer: "codex" })], chiefs: { C1: record } })), ["offered", null, "", "waits for a Codex chat", 0, 0]);
  assert.equal(one("T1", { tasks: [task("T1", "building", { offer: "codex" })], provider: () => "codex" }).task.act.case, "idle", "an offer to its own provider changes nothing");
});

test("F-T1648-106: a task in a state that the board does not know is a problem, never up next or moving", () => {
  const shown = one("T1", { tasks: [task("T1", "dreaming")], runs: [run("R1", "T1")] });
  assert.deepEqual([shown.task.act.case, shown.kind, shown.page.moving, shown.page.problems.length], ["odd", "problem", 0, 1]);
  assert.equal(headlineOf(shown.model, clock).label, "Problem");
});

const maps = record => book({ chiefs: { C1: record }, names: { C1: "Map room" }, tasks: [task("T1", "reviewing"), task("T2", "building"), task("T3", "building"), task("T4", "repairing"), task("T5", "replan"), task("T6", "framed"), task("T7", "framed")],
  runs: [run("R1", "T1", "running", { role: "code-reviewer" }), run("R2", "T2"), run("R3", "T3", "failed")] });

test("one stopped chief is one problem with its name, its time, its five started tasks, one request and the folder; its framed tasks are not in it", () => {
  const { page, facts } = board(maps(ended())), [problem, ...more] = page.problems;
  assert.deepEqual([more, problem.chief.name, problem.say, problem.more, problem.short, problem.count], [[], "Map room", "The chief of Sample maps stopped at 08:00.", "Its chat is no longer the chief, so nobody moves these tasks.", "The chief stopped", 5]);
  assert.deepEqual(problem.rows.map(({ name, said }) => [name, said]), [["Sample T1", "stopped in Review, 08:00"], ["Sample T2", "stopped in Build, 08:00"], ["Sample T3", "failed in Build, 11:00"], ["Sample T4", "a problem to fix"], ["Sample T5", "stopped in Plan, 08:00"]]);
  assert.equal(problem.next, "Open a chat in the folder sample-maps and paste the request. That chat takes up the 5 tasks.");
  assert.equal(problem.copy, "Take up the work of Sample maps. The chief stopped at 08:00. These tasks wait: Sample T1, Sample T2, Sample T3, Sample T4, Sample T5. Go on with each one, or tell me what stops it.");
  for (const id of ["T1", "T5"]) assert.deepEqual(facts.problemsOf(`${BOOK}/${id}`).map(({ key }) => key), [problem.key]);
  assert.deepEqual(facts.problemsOf(`${BOOK}/T6`), []);
});

test("two chiefs of one project, one stopped: one problem, only with the tasks of the stopped one, that names the chat that can take them", () => {
  const { page } = board(book({ chiefs: { C1: ended(), C2: live() }, names: { C2: "Second room" }, tasks: [task("T1", "building"), task("T2", "building", { chief: "C2" })] }));
  assert.deepEqual(page.problems.map(({ rows }) => rows.map(({ name }) => name)), [["Sample T1"]]);
  assert.match(page.problems[0].next, /^Paste the request in the chat of Second room, or open a chat in the folder sample-maps/);
});

test("autopilot comes from the live file of the task's own chief: a change of the file changes the card", () => {
  const { task: ready, ledger } = verified("T1"), other = { ...verified("T2").task, chief: "C2" }, cards = cardCache();
  const read = autopilot => board(book({ chiefs: { C1: live({ autopilot }), C2: live({ autopilot: true }) }, tasks: [ready, other], ledger: [...ledger, ...verified("T2").ledger] }), { cards });
  assert.deepEqual([read(false).card("T1").task.act.case, read(true).card("T1").task.act.case, read(false).card("T2").task.act.case], ["merge", "merges", "merges"]);
});

test("one sign of life of a chief rebuilds no card, and a chief that stops rebuilds only its own", () => {
  const cards = cardCache(), read = (one, now = NOW) => { board(book({ chiefs: { C1: one, C2: live() }, tasks: [task("T1", "building"), task("T2", "building", { chief: "C2" }), task("T3", "building", { chief: "C2" })] }), { cards, now, landing: null }); return cards.built; };
  assert.deepEqual([read(live()), read(live({ at: Date.parse(at(0.01)) })), read(live({ at: Date.parse(at(0)) })), read(ended())], [3, 0, 0, 1]);
});

test("a silent agent of a live chief does not move its task, and no count says that it does", () => {
  const shown = one("T1", { tasks: [task("T1", "building")], runs: [run("R1", "T1", "running", { started: at(60) })] });
  assert.deepEqual([shown.page.moving, shown.kind, headlineOf(shown.model, clock).label], [0, "still", "All is quiet"]);
});

test("the projects are in one order: questions, problems, work that moves, the rest", () => {
  const project = (name, rest) => ({ ...book({ ...rest, key: `shared/${name}-abc123`, name: `${name}-abc123` }), displayName: name, checkout: `/sample/${name}` });
  const { page } = board([project("a-rest", { tasks: [] }), project("b-moves", { tasks: [task("T1", "building")], runs: [run("R1", "T1")] }), project("c-stops", { tasks: [task("T1", "building")], chiefs: { C1: ended() } }), project("d-asks", { tasks: [task("T1", "building")], gates: [gate("G1", "T1")] })]);
  assert.deepEqual(page.projects.map(({ name }) => name), ["d-asks", "c-stops", "b-moves", "a-rest"]);
});

test("failed checks or a failed test are the live chief's, and a problem with a chief that is quiet or that the board cannot see", () => {
  for (const kind of ["checks-fail", "qa-fail"]) {
    const { ledger } = verified("T1"), rest = { tasks: [task("T1", "reviewing", { pr: "30" })], ledger: ledger.map(row => row.kind === kind.replace("fail", "pass") ? { ...row, kind } : row) };
    assert.deepEqual([live(), quiet(), null].map(record => one("T1", { ...rest, chiefs: { C1: record } }).task.act.case), ["idle", "stuck", "stuck"], kind);
  }
});

test("the due time of an open question shows with the question, and never after the answer", () => {
  const read = answer => one("T1", { tasks: [task("T1", "building")], gates: [gate("G1", "T1", { answer })], dues: { G1: "20:00 today" } });
  assert.deepEqual(read("").page.questions.map(({ need }) => need.due), ["20:00 today"]);
  assert.deepEqual(read("yes").page.questions, []);
  const cards = cardCache(), dueOf = due => one("T1", { tasks: [task("T1", "building")], gates: [gate("G1", "T1")], dues: { G1: due } }, { cards }).page.questions[0].need.due;
  assert.deepEqual([dueOf("20:00 today"), dueOf("21:00 today")], ["20:00 today", "21:00 today"], "F-T1648-222: a changed due time changes the kept card");
});

test("T1677: since your last look counts the done tasks, the questions, merges too, and the chiefs that stopped after it, and nothing from before", () => {
  const { task: ready, ledger } = verified("T1"), end = (of, hours) => ({ at: at(hours), task: of, decision: "state merged", why: "" }), other = { key: "shared/sample-notes-def456", name: "sample-notes-def456" };
  const { page } = board([
    book({ chiefs: { C1: live({ autopilot: false }) }, tasks: [ready, task("T2", "building"), task("T3", "merged"), task("T4", "merged")], ledger, gates: [gate("G1", "T2", { at: at(6) })], decisions: [end("T3", 0.5), end("T4", 7)] }),
    { ...book({ chiefs: { C1: ended() }, tasks: [task("T1", "building")] }), ...other },
  ]);
  const since = hours => { const { done, questions, stopped } = sinceOf(page, Date.parse(at(hours))); return [done.map(task => task.id), questions.map(({ need }) => need.kind), stopped.map(({ say }) => say)]; };
  assert.deepEqual([8, 5, 3, 0.75, 0.25].map(since).map(([done, asks, stops]) => [done, asks, stops.length]), [[["T3", "T4"], ["gate", "merge"], 1], [["T3"], ["merge"], 1], [["T3"], ["merge"], 0], [["T3"], [], 0], [[], [], 0]]);
  assert.match(since(8)[2][0], /stopped at 08:00\.$/);
});

test("F-T1677-44: a chief that went silent counts as a stopped project from the time when it became silent, 8 hours after its last sign, as its problem card says", () => {
  const stops = (hours, look) => sinceOf(one("T1", { tasks: [task("T1", "reviewing"), task("T2", "building")], runs: [run("R1", "T2")], chiefs: { C1: live({ at: Date.parse(at(hours)) }) } }).page, Date.parse(at(look))).stopped.map(({ say }) => say);
  assert.deepEqual([stops(9, 1.5), stops(9, 0.5), stops(7.9, 12)], [["Sample T1 in Sample maps stands still."], [], []]);
});

test("F-T1677-3, F-T1677-28: after your answer the task no longer waits for you: it moves when an agent works, else it says that the answer is sent, also with a stopped chief", () => {
  const after = (record, runs = []) => {
    const { model } = board(book({ chiefs: { C1: record }, tasks: [task("T1", "building")], runs, gates: [gate("G1", "T1")] })), [need] = model.needs;
    const facts = boardFacts({ ...model, needs: [], answered: [{ key: need.key, gateId: need.gate, logbook: need.logbook, task: need.task, project: need.project, owner: need.owner, answer: "yes", at: NOW }] }, { now: Date.parse(NOW), clock }), [card] = facts.cards;
    return [card.kind, card.tag, card.tone, card.text, nowOf(facts).questions.length];
  };
  assert.deepEqual(after(live()), ["rests", null, "", "answer sent", 0]);
  assert.deepEqual(after(ended()), ["rests", null, "", "answer sent", 0]);
  assert.deepEqual(after(live(), [run("R1", "T1")]), ["moves", null, "", "in Build", 0]);
});

test("F-T1677-8, F-T1677-26: a task that did not start is in Up next with each reason, and never in Your work now", () => {
  for (const [why, rest] of Object.entries({ "you told it to wait": { tasks: [task("T1", "framed")], decisions: [told("T1")] }, "offered to the other provider": { tasks: [task("T1", "framed", { offer: "codex" })] }, "waits for another task": { tasks: [task("T1", "building", { waits: "T2" }), task("T2", "framed")] } })) {
    const { step, kind, page } = one("T1", rest);
    assert.deepEqual([step, kind, page.rows.length], ["Up next", "next", 0], why);
  }
});

test("T1677: a task that the chief put on hold moves only while an agent works on it, and then each text says that the agent works", () => {
  const held = runs => one("T1", { tasks: [task("T1", "held")], runs }), works = held([run("R1", "T1")]), rests = held([]);
  assert.deepEqual([works.kind, works.more, works.tag, works.says, works.page.moving, works.page.still], ["moves", "an agent works", "An agent works", "goes on hold when the work ends, 1 agent at work", 1, 0]);
  assert.deepEqual([works.raw.tasks[0].loop.now.text, works.raw.tasks[0].loop.steps[1].detail], ["The builder is at work on the build.", "The builder (run R1) is at work. It started 2 h ago."]);
  assert.deepEqual([rests.kind, rests.more, rests.tag, rests.says, rests.page.moving, rests.page.still], ["still", "on hold by the chief", "On hold by the chief", "held by the chief", 0, 1]);
  assert.equal(rests.raw.tasks[0].loop.now.text, "Held by the chief.");
});

test("F-T1677-21, F-T1677-27: a task on hold whose agent still works is no work that moves, in the headline and on Now", () => {
  const { page, model } = one("T1", { tasks: [task("T1", "building")], runs: [run("R1", "T1")], decisions: [told("T1")] });
  assert.deepEqual([page.moving, page.projects[0].moving, headlineOf(model, clock).label], [0, 0, "All is quiet"]);
});
