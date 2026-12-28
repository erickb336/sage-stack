import { tempDir } from "./test-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs, { appendFileSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join, relative, sep } from "node:path";
import * as reader from "../packages/sage-core/board-reader.mjs";
import { buildBoardModel, cardCache } from "../packages/sage-core/board-model.mjs";
import { boardOverview } from "../packages/sage-core/board-overview.mjs";
import { logbookBytes } from "../packages/sage-core/storage.mjs";
import { fileURLToPath } from "node:url";
import { loadBoardApp } from "../packages/sage-board/server.mjs";
import { serve } from "../packages/sage-board/thread.mjs";
import { controlledWatches, quietBoard } from "./fixtures/quiet-board.mjs";
import { boardCommandPort } from "./fixtures/board-port.mjs";
import { pageStream } from "./fixtures/board-stream.mjs";

process.env.TZ = "UTC";
const T0 = Date.parse("2026-11-29T10:00:00.000Z"), MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const WINDOW = Date.parse("2026-10-05T00:00:00.000Z");
const weekEnd = ms => { const day = new Date(ms); day.setUTCHours(0, 0, 0, 0); return day.getTime() + ((8 - day.getUTCDay()) % 7 || 7) * DAY; };
const iso = ms => new Date(ms).toISOString();
const SHARED = "lantern-4be1a2", OLD = "lantern-4be1a2", HARBOR = "harbor-90c1de";
const COLS = {
  tasks: "id title size risk route state branch pr round keys priority kind chief milestone waits",
  runs: "id task role round candidate branch status tokens report started ended chief",
  findings: "task key round source severity summary triage reason status",
  ledger: "task pr sha kind cycle run at",
  gates: "id task question options recommendation default answer at",
  decisions: "at task decision why",
  milestones: "id name goal pilot gate at",
};
const line = (columns, row) => columns.split(" ").map(column => row[column] ?? "").join("\t");
const sheet = (columns, rows = []) => `${[columns.split(" ").join("\t"), ...rows.map(row => line(columns, row))].join("\n")}\n`;
const task = (id, title, state, fields = {}) => ({ id, title, size: "small", route: "build,code-review,qa", state, branch: `sage/${id.toLowerCase()}`, round: "0", priority: "P2", ...fields });
const run = (id, taskId, role, status, started, fields = {}) => ({ id, task: taskId, role, round: "0", status, started: iso(started), ...fields });
const live = at => `${JSON.stringify({ provider: "claude", checkout: "/sample/lantern", sageMode: true, autopilot: false, at: iso(at), onAt: iso(T0 - HOUR) })}\n`;

function logbook(dir, rows, files = {}) {
  mkdirSync(dir, { recursive: true });
  for (const [name, columns] of Object.entries(COLS)) writeFileSync(join(dir, `${name}.tsv`), sheet(columns, rows[name]));
  for (const [name, text] of Object.entries(files)) { mkdirSync(join(dir, name, ".."), { recursive: true }); writeFileSync(join(dir, name), text); }
}

function world({ more = false } = {}) {
  const base = tempDir("sage-board-cache-");
  const shared = join(base, "shared"), claude = join(base, "claude", "sage"), checkout = join(base, "lantern");
  mkdirSync(join(checkout, ".git"), { recursive: true });
  writeFileSync(join(checkout, ".git", "config"), `[remote "origin"]\n\turl = git@github.com:sample-owner/lantern.git\n`);
  mkdirSync(shared, { recursive: true });
  writeFileSync(join(shared, "bindings.tsv"), `root\tfolder\tcommits\tat\n${checkout}\t${SHARED}\t${"a".repeat(40)}\t2026-10-01T00:00:00Z\n`);
  const book = join(shared, SHARED), old = join(claude, OLD), harbor = join(claude, HARBOR);
  logbook(book, {
    tasks: [task("T1", "Sample task in review", "building", { chief: "C1", pr: "12", milestone: "M1" }), task("T2", "Sample merged task", "merged", { chief: "C2" }), task("T3", "Sample framed task", "framed", { milestone: "M1", waits: "T1" }),
      ...more ? [task("T6", "Sample verified task", "verified", { chief: "C1", pr: "14" }), task("T8", "Sample asking task", "framed"), task("T9", "Sample repairing task", "repairing", { chief: "C1", round: "1" }), task("T10", "Sample task that waits for a repair", "framed", { waits: "T9" }),
      task("T11", "Sample task merged in the oldest of the 8 weeks", "merged", { chief: "C2", round: "2" })] : []],
    runs: [run("R1", "T1", "implementer", "running", T0 - 20 * MIN, { chief: "C1" }), run("R2", "T2", "implementer", "done", T0 - 3 * HOUR, { chief: "C2", ended: iso(T0 - 2 * HOUR) }),
      ...more ? [run("R7", "T11", "implementer", "done", WINDOW, { chief: "C2", ended: iso(WINDOW + HOUR), tokens: "3000" }), run("R8", "T2", "qa", "done", T0 - 50 * MIN, { chief: "C2", ended: iso(T0 + 10 * MIN), tokens: "500" })] : []],
    decisions: [{ at: iso(T0 - 2 * HOUR), task: "T2", decision: "state merged", why: "sample" }, { at: iso(T0 - HOUR), task: "T2", decision: "F-T2-1 moved to T3 as F-T3-1: Sample moved finding", why: "the follow-up task (from R2, low): Sample follow-up" },
      ...more ? [{ at: iso(WINDOW + 2 * HOUR), task: "T11", decision: "state merged", why: "sample" }] : []],
    milestones: [{ id: "M1", name: "Sample milestone", goal: "sample", pilot: "T1", gate: "G2", at: iso(T0 - DAY) }, ...more ? [{ id: "M2", name: "Sample lost milestone", goal: "sample", pilot: "T8", gate: "G3", at: iso(T0 - DAY) }] : []],
    gates: [{ id: "G2", task: "T1", question: "Approve milestone M1 (Sample milestone)?", options: "approve|change|drop", recommendation: "approve", default: "approve", at: iso(T0 - DAY) },
      ...more ? [{ id: "G3", task: "T8", question: "Sample question?", options: "yes|no", recommendation: "yes", default: "yes", at: iso(T0 - DAY) }] : []],
    findings: [{ task: "T3", key: "F-T3-1", round: "0", source: "R2", severity: "low", summary: "Sample moved finding", triage: "fix", status: "open" }],
  }, {
    "chiefs.tsv": "id\tprovider\tnative\tat\nC1\tclaude\tsample-a\t2026-11-01T00:00:00Z\nC2\tcodex\tsample-b\t2026-11-01T00:00:00Z\n",
    "live/C1.json": live(T0 - MIN), "live/C2.json": live(T0 - 2 * MIN), "chief-names.json": `{"C1":"Sample chief"}\n`,
    "sources.tsv": `provider\tpath\tat\nclaude\t${old}\t${iso(T0 - 2 * DAY)}\n`, "config.json": "{}\n",
    "observations.json": `${JSON.stringify({ version: 1, records: [{ id: "O1", task: "T1", kind: "artifact", source: "fixture", basis: "observed", observedAt: iso(T0 - HOUR), recordedAt: iso(T0 - HOUR), data: { type: "proof", label: "Sample proof", path: "artifacts/proof.txt", sha256: createHash("sha256").update("sample\n").digest("hex") } },
      ...more ? [{ id: "O2", task: "T6", kind: "pr", source: "fixture", basis: "observed", observedAt: iso(T0 - HOUR), recordedAt: iso(T0 - HOUR), data: { repository: "https://github.com/sample-owner/lantern", number: 14, state: "open", head: "b".repeat(40) } }] : []] })}\n`,
    "artifacts/proof.txt": "sample\n",
    "designs/T3/G1/manifest.json": `${JSON.stringify({ task: "T3", gate: "G1", design: "sample.html", answer: "approve", at: iso(T0 - DAY), files: ["sample.html"] })}\n`,
  });
  logbook(old, { tasks: [task("T7", "Sample old task", "merged")], decisions: [{ at: iso(T0 - 2 * DAY), task: "T7", decision: "state merged", why: "sample" }] }, {
    "checkout.txt": `${checkout}\n`,
    "observations.json": `${JSON.stringify({ version: 1, records: [{ id: "O2", task: "T7", kind: "pr", source: "fixture", basis: "observed", observedAt: iso(T0 + 20 * MIN), recordedAt: iso(T0 + 20 * MIN), data: { repository: "https://github.com/sample-owner/lantern", number: 9, state: "merged", head: "c".repeat(40) } }] })}\n`,
  });
  logbook(harbor, {
    tasks: [task("T4", "Sample harbor task", "building"), task("T5", "Sample done harbor task", "merged")],
    runs: [run("R4", "T4", "qa", "running", T0 - 5 * MIN), run("R5", "T5", "implementer", "done", T0 - 3 * DAY, { ended: iso(T0 - 3 * DAY + HOUR) }), run("R6", "T4", "code-reviewer", "queued", T0 - 4 * MIN)],
    decisions: [{ at: iso(T0 - 3 * DAY + HOUR), task: "T5", decision: "state merged", why: "sample" }],
  }, { "checkout.txt": `${join(base, "harbor")}\n` });
  const slot = (name, marks, at) => { const dir = join(claude, ".hooks", "slots", name); mkdirSync(dir, { recursive: true }); for (const mark of marks) writeFileSync(join(dir, mark), ""); utimesSync(dir, new Date(at), new Date(at)); };
  slot("slot-1", ["ok", "project-harbor", "role-sage_qa", "run-R4"], T0 - MIN);
  const sources = [{ id: "claude", label: "Claude", provider: "claude", path: claude }, { id: "shared", label: "Shared", path: shared }];
  const w = { base, shared, claude, book, old, harbor, checkout, slot, sources, providerRoots: [{ path: claude, provider: "claude" }], answer: true };
  w.landing = () => ({ ok: w.answer, scope: "all", reason: w.answer ? "sample pass" : "Sample refusal. More text." });
  return w;
}

const plain = value => JSON.parse(JSON.stringify(value));
const views = model => ({ model: plain(model), overview: plain(boardOverview(model)) });

function steps(w) {
  let runs = 10, ended = false, title = false, state = "building", damaged = false, over = false, moved = false, recorded = false, linked = false, archived = false, slot2 = false, queued = false, renamed = false, summary = false, lost = false, rounds = false, asked = false, approved = false;
  const toggle = (file, a, b, on) => writeFileSync(file, readFileSync(file, "utf8").replace(on ? a : b, on ? b : a));
  const tasks = join(w.harbor, "tasks.tsv"), harborTasks = readFileSync(tasks, "utf8");
  return [
    { name: "an added run", expect: "cards", cards: 1, change: () => appendFileSync(join(w.harbor, "runs.tsv"), `${line(COLS.runs, run(`R${++runs}`, "T4", "code-reviewer", "done", w.now - MIN, { ended: iso(w.now) }))}\n`) },
    { name: "a run that ends now, on a merged task", expect: "cards", cards: 1, change: () => { ended = !ended; if (ended) appendFileSync(join(w.harbor, "runs.tsv"), `${line(COLS.runs, run("R9", "T5", "qa", "done", w.now - MIN, { ended: iso(w.now) }))}\n`); else toggle(join(w.harbor, "runs.tsv"), /\nR9\t[^\n]*/, "", true); } },
    { name: "a clock step back 1 ms, as when the Mac's clock is set back, which takes the two runs that ended now out of the weeks", expect: "same", time: -1 },
    { name: "a state change of a task that another task waits for", expect: "cards", cards: 2, change: () => { state = state === "building" ? "reviewing" : "building"; const file = join(w.book, "tasks.tsv"); writeFileSync(file, readFileSync(file, "utf8").replace(/\t(building|reviewing)\t/, `\t${state}\t`)); } },
    { name: "a heartbeat", expect: "live", change: () => { const file = join(w.book, "live", "C1.json"), temp = `${file}.tmp`; writeFileSync(temp, live(w.now)); renameSync(temp, file); } },
    { name: "a write with the same bytes", expect: "same", change: () => writeFileSync(join(w.book, "decisions.tsv"), readFileSync(join(w.book, "decisions.tsv"))) },
    { name: "a damaged header", expect: "cards", change: () => { damaged = !damaged; writeFileSync(tasks, damaged ? `id\ttitle\n${harborTasks}` : harborTasks); } },
    { name: "a logbook with a file over the read limit", expect: "cards", change: () => {
      over = !over;
      const file = join(w.harbor, "findings.tsv");
      if (over) truncateSync(file, reader.READ_LIMIT.file + 1); else writeFileSync(file, sheet(COLS.findings));
    } },
    { name: "a new moved.json", expect: "cards", change: () => { moved = !moved; if (moved) writeFileSync(join(w.old, "moved.json"), "{}\n"); else rmSync(join(w.old, "moved.json")); } },
    { name: "a move record of the shared root", expect: () => moved ? "cards" : "same", change: () => {
      const file = join(w.shared, "moves", `${SHARED}.json`); recorded = !recorded;
      if (recorded) { mkdirSync(join(w.shared, "moves"), { recursive: true }); writeFileSync(file, "{}\n"); } else rmSync(file);
    } },
    { name: "a link swap", expect: "cards", change: () => {
      linked = !linked;
      const file = join(w.harbor, "checkout.txt"), copy = join(w.base, "checkout-copy.txt");
      if (linked) { writeFileSync(copy, readFileSync(file)); rmSync(file); symlinkSync(copy, file); } else { rmSync(file); writeFileSync(file, readFileSync(copy)); }
    } },
    { name: "the archived setting", expect: "cards", change: () => { archived = !archived; writeFileSync(join(w.book, "config.json"), `${JSON.stringify({ archived })}\n`); } },
    { name: "a hook slot that comes or goes", expect: "cards", change: () => { slot2 = !slot2; if (slot2) w.slot("slot-2", ["ok", "project-lantern", "role-sage_implementer", "run-R1"], w.now); else rmSync(join(w.claude, ".hooks", "slots", "slot-2"), { recursive: true }); } },
    { name: "a hook slot's new time", expect: "live", change: () => utimesSync(join(w.claude, ".hooks", "slots", "slot-1"), new Date(w.now), new Date(w.now)) },
    { name: "a run that joins the queue ahead of another run", expect: "cards", cards: 2, change: () => { queued = !queued; if (queued) appendFileSync(join(w.harbor, "runs.tsv"), `${line(COLS.runs, run("R3", "T5", "qa", "queued", w.now))}\n`); else toggle(join(w.harbor, "runs.tsv"), /\nR3\t[^\n]*/, "", true); } },
    { name: "a new name of a milestone with an open breakdown gate", expect: "cards", cards: 2, change: () => { renamed = !renamed; toggle(join(w.book, "milestones.tsv"), "\tSample milestone\t", "\tSample renamed milestone\t", renamed); } },
    { name: "a new title of a task that another task waits for", expect: "cards", cards: 1, change: () => { title = !title; toggle(join(w.book, "tasks.tsv"), "\tSample repairing task\t", "\tSample renamed repairing task\t", title); } },
    { name: "a new summary of a finding that moved to another task", expect: "cards", cards: 2, change: () => { summary = !summary; toggle(join(w.book, "findings.tsv"), "\tSample moved finding\t", "\tSample changed finding\t", summary); } },
    { name: "a lost milestone that names another gate, which changes only the wait graph of a task with an open gate", expect: "cards", cards: 1, change: () => { lost = !lost; toggle(join(w.book, "milestones.tsv"), "\tT8\tG3\t", "\tT8\tG4\t", lost); } },
    { name: "a new max_rounds setting of the shared root, which only the step line of a repairing task reads", expect: "cards", change: () => { rounds = !rounds; writeFileSync(join(w.shared, "config.json"), `${JSON.stringify(rounds ? { max_rounds: 5 } : {})}\n`); } },
    { name: "an open gate on a task that another task waits for, which changes only the word of the wait on the waiting task", expect: "cards", cards: 1, change: () => {
      asked = !asked;
      if (asked) appendFileSync(join(w.book, "gates.tsv"), `${line(COLS.gates, { id: "G5", task: "T9", question: "Sample repair question?", options: "yes|no", recommendation: "yes", default: "yes", at: iso(w.now) })}\n`); else toggle(join(w.book, "gates.tsv"), /\nG5\t[^\n]*/, "", true);
    } },
    { name: "an approved design of a task, which changes no input of its card", expect: "cards", cards: 0, change: () => {
      approved = !approved; const folder = join(w.book, "designs", "T10");
      if (approved) { mkdirSync(join(folder, "G6"), { recursive: true }); writeFileSync(join(folder, "G6", "manifest.json"), `${JSON.stringify({ task: "T10", gate: "G6", design: "sample.html", answer: "approve", at: iso(w.now), files: ["sample.html"] })}\n`); } else rmSync(folder, { recursive: true });
    } },
    { name: "a new merge check answer, then the 60 s time refresh", expect: "same", time: 61_000, change: () => { w.answer = !w.answer; } },
    { name: "a clock step over the chief's 30 min quiet time, when the old logbook's observations become valid", expect: "cards", time: 31 * MIN },
    { name: "a clock step to the last millisecond of the week, when the oldest of the 8 weeks still counts its run", expect: "same", time: () => weekEnd(w.now) - 1 - w.now },
    { name: "a clock step of 1 ms over the start of a new week, when the oldest week leaves the page", expect: "same", time: 1 },
    { name: "a clock step over 24 h, when a run's clock goes stale", expect: "same", time: DAY + MIN },
    { name: "a clock step over 7 days, when a done task leaves the board", expect: "same", time: 7 * DAY + MIN },
  ];
}

const statesOf = ({ at, chiefs }) => new Map(chiefs.map(chief => [chief.key, JSON.stringify([chief.session, chief.autopilot, Date.parse(at) - Date.parse(chief.heartbeat) > 30 * MIN])]));
function tasksOfChanged(before, after, tasks) {
  const changed = new Set([...after.keys()].filter(key => before.get(key) !== after.get(key)));
  return tasks.filter(task => task.chief ? changed.has(`${task.project}/${task.chief}`) : changed.size).length;
}
function replay(w, list, t) {
  const cache = reader.readCache(), cards = cardCache();
  let known = new Map();
  const read = (full = true) => {
    const [found, wanted] = reader.outsideRound(known, () => reader.readBoardSources(w.sources, { cache, now: w.now, providerRoots: w.providerRoots }));
    if (!full) return found;
    const values = new Map([...wanted].map(([key, kind]) => [key, reader.readOutside(kind, key)]));
    if (JSON.stringify([...values]) === JSON.stringify([...known])) return found;
    known = values;
    return read();
  };
  const build = (from, now, kept) => buildBoardModel(from, { now, landing: w.landing, ...(kept && { cards }) });
  let before = read(), model = build(before, iso(w.now), true), first = boardOverview(model), rows = first.tasks, states = statesOf(first);
  const kinds = [];
  for (const step of list) {
    w.now += typeof step.time === "function" ? step.time() : step.time ?? 0;
    step.change?.();
    const checked = read(false), change = reader.readChange(cache, before, checked);
    const cached = step.time || change === "cards" ? read() : checked, fresh = reader.readBoardSources(w.sources, { now: w.now, providerRoots: w.providerRoots });
    assert.deepEqual(plain(cached), plain(fresh), `${step.name}: the cached read is the read with no cache`);
    const kept = model;
    model = step.time || change === "cards" ? build(cached, iso(w.now), true) : change === "live" ? build(cached, model.at, true) : model;
    if (change !== "same") before = cached;
    const full = build(fresh, model.at);
    assert.deepEqual(views(model), views(full), `${step.name}: the model and the overview are those of a full build at ${model.at}`);
    const was = new Map(kept.tasks.map(card => [card.key, card])), text = card => JSON.stringify(card);
    const wrong = model.tasks.filter(card => was.has(card.key) && (text(card) === text(was.get(card.key))) !== (card === was.get(card.key))).map(card => card.key);
    assert.deepEqual(wrong, [], `${step.name}: each card with the same content is the object of the model before, and each changed card is a new object`);
    const page = boardOverview(model), shown = page.tasks, held = new Map(rows.map(row => [row.key, row])), cardOf = new Map(model.tasks.map(card => [card.key, card]));
    const redone = shown.filter(row => held.has(row.key) && (text(row) === text(held.get(row.key)) && cardOf.get(row.key) === was.get(row.key) ? row !== held.get(row.key) : row === held.get(row.key))).map(row => row.key);
    assert.deepEqual(redone, [], `${step.name}: the overview keeps the row object of each kept card whose row did not change, and makes a new row for each change`);
    rows = shown;
    const statesNow = statesOf(page), mayBuild = tasksOfChanged(states, statesNow, model.tasks);
    states = statesNow;
    if (change === "live" && !step.time) assert.ok(cards.built <= mayBuild, `${step.name}: a change of live parts only built ${cards.built} cards, not at most the ${mayBuild} tasks of a chief whose state changed`);
    if (step.cards !== undefined && model !== kept) assert.ok(cards.built <= step.cards, `${step.name}: the build made ${cards.built} cards, not at most ${step.cards}`);
    kinds.push([step.name, change, typeof step.expect === "function" ? step.expect() : step.expect]);
    t?.(step, { cache, change, kept, model, mayBuild });
  }
  return kinds;
}

test("T1295: the read cache and the kept cards give the same read, model and overview as a full build after each replayed change, and find the right kind of change", t => {
  const w = world({ more: true }); w.now = T0;
  const list = steps(w), counted = [], totals = [];
  const kinds = replay(w, [...list, ...list.filter(step => !step.time)], (step, { cache, change, kept, model, mayBuild }) => {
    if (step.name === "a heartbeat") counted.push({ reads: cache.reads, change, changed: mayBuild > 0, cards: model.tasks.length > 0, kept: model.tasks.length === kept.tasks.length && model.tasks.every((card, i) => card === kept.tasks[i]) });
    totals.push([step.name.split(",")[0], boardOverview(model).spent.flatMap(({ minutes }) => minutes).reduce((sum, n) => sum + n, 0)]);
  });
  const moves = totals.slice(1).map(([name, minutes], i) => [name, minutes - totals[i][1]]).filter(([name]) => name.startsWith("a clock step"));
  assert.deepEqual(moves, [
    ["a clock step back 1 ms", -2],
    ["a clock step over the chief's 30 min quiet time", 60],
    ["a clock step to the last millisecond of the week", 0],
    ["a clock step of 1 ms over the start of a new week", -60],
    ["a clock step over 24 h", 0],
    ["a clock step over 7 days", 0],
  ], "the weeks leave out a run that ends after now and count it once the time reaches it, and drop the oldest week at the start of a new week");
  assert.deepEqual(kinds.map(([name, change]) => [name, change]), kinds.map(([name, , expect]) => [name, expect]), "each change is found as the kind that it is");
  assert.deepEqual(counted, [{ reads: 1, change: "live", changed: false, cards: true, kept: true }, { reads: 1, change: "live", changed: true, cards: true, kept: false }], "a heartbeat reads one small file again and builds no card, but for the tasks of a chief that a week of silence had stopped");
});

test("T1295: the replay in a random order from a fixed seed gives a full build's read, model and overview after each change", t => {
  const w = world({ more: true }); w.now = T0;
  let seed = 1295;
  const random = () => { seed = (seed + 0x6D2B79F5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  const list = steps(w), order = Array.from({ length: 60 }, () => list[Math.floor(random() * list.length)]);
  const kinds = replay(w, order);
  assert.ok(kinds.some(([, change]) => change === "live") && kinds.some(([, change]) => change === "same") && kinds.some(([, change]) => change === "cards"), "the random order has each kind of change");
});

test("T1295 (F-T1295-1): each file that the reader reads is a part of the one table: a change to it starts a read, and a change during a read starts the read again", t => {
  const w = world(); w.now = T0;
  const real = fs.openSync, opened = new Set();
  t.after(() => { fs.openSync = real; syncBuiltinESMExports(); rmSync(w.base, { recursive: true, force: true }); });
  fs.openSync = (path, ...rest) => { opened.add(String(path)); return real(path, ...rest); };
  syncBuiltinESMExports();
  reader.readBoardSources(w.sources, { now: w.now, providerRoots: w.providerRoots });
  fs.openSync = real; syncBuiltinESMExports();
  const books = new Map([[w.book, `shared/${SHARED}`], [w.harbor, `claude/${HARBOR}`]]), ofBook = path => [...books.keys()].find(book => path.startsWith(book + sep));
  const files = [...opened].filter(path => ofBook(path) && fs.existsSync(path) && !path.includes(`${sep}artifacts${sep}`) && !path.includes(`${sep}designs${sep}`));
  assert.deepEqual(files.map(path => relative(w.base, path)).sort(), [
    ...["chief-names.json", "chiefs.tsv", "config.json", "decisions.tsv", "findings.tsv", "gates.tsv", "ledger.tsv", "live/C1.json", "live/C2.json", "milestones.tsv", "observations.json", "runs.tsv", "sources.tsv", "tasks.tsv"].map(name => `shared/${SHARED}/${name}`),
    ...["checkout.txt", "decisions.tsv", "findings.tsv", "gates.tsv", "ledger.tsv", "milestones.tsv", "runs.tsv", "tasks.tsv"].map(name => `claude/sage/${HARBOR}/${name}`),
  ].sort(), "the files of the sample logbooks that the reader opens");
  const unwatched = files.filter(path => !reader.boardRead(relative(join(ofBook(path), ".."), path).split(sep)));
  assert.deepEqual(unwatched, [], "a change to each file that the reader reads starts a read");
  const missed = files.filter(path => {
    let attempts = 0;
    reader.readBoardSources(w.sources, { now: w.now, providerRoots: w.providerRoots, duringRead: (key, attempt) => {
      if (key !== books.get(ofBook(path))) return;
      attempts = Math.max(attempts, attempt);
      if (attempt === 1) { const later = new Date(Date.now() + 5000); writeFileSync(path, readFileSync(path)); utimesSync(path, later, later); }
    } });
    return attempts < 2;
  }).map(path => relative(w.base, path));
  assert.deepEqual(missed, [], "a write in place to each file during the read (the same folder, a new change time) is seen, and the read starts again");
});

const app = loadBoardApp(fileURLToPath(new URL("../plugins/sage/board/app", import.meta.url)));
function models(port) {
  const frames = [], controller = new AbortController();
  (async () => {
    const response = await fetch(`http://127.0.0.1:${port}/app/events`, { signal: controller.signal }), reader = response.body.getReader(), decoder = new TextDecoder(), page = pageStream();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      for (const frame of page.push(decoder.decode(value, { stream: true }))) if (frame.model) frames.push(frame.model);
    }
  })().catch(() => {});
  const until = async (check, what) => { for (let i = 0; i < 200; i++) { const found = frames.findLast(check); if (found) return found; await new Promise(wake => setTimeout(wake, 50)); } assert.fail(`no model: ${what}`); };
  return { frames, until, close: () => controller.abort() };
}

test("T1295 (F-T1295-2): a chief's heartbeat reads one small file again, and the next model shows the new heartbeat", async t => {
  const w = world(); w.now = T0;
  const real = { openSync: fs.openSync, readSync: fs.readSync }, paths = new Map(), read = [];
  fs.openSync = (path, ...rest) => { const fd = real.openSync(path, ...rest); paths.set(fd, String(path)); return fd; };
  fs.readSync = (fd, ...rest) => { read.push(paths.get(fd)); return real.readSync(fd, ...rest); };
  syncBuiltinESMExports();
  const { board, port, notify } = await controlledWatches(async options => {
    const board = quietBoard({ sources: w.sources, providerRoots: w.providerRoots, port: await boardCommandPort(), clock: () => iso(w.now), duringRead: () => {}, app }, options);
    t.after(async () => { await board.close(); Object.assign(fs, real); syncBuiltinESMExports(); rmSync(w.base, { recursive: true, force: true }); });
    const { port } = await board.start();
    await board.ready();
    return { board, port };
  });
  const stream = models(port); t.after(() => stream.close());
  await stream.until(model => model.chiefs.some(chief => chief.id === "C1"), "the first model");
  read.length = 0;
  w.now = T0 + 2 * MIN;
  const folder = join(w.book, "live"), file = join(folder, "C1.json"), beat = iso(T0 + 2 * MIN);
  writeFileSync(`${file}.tmp`, live(T0 + 2 * MIN)); renameSync(`${file}.tmp`, file);
  notify(folder, "rename", "C1.json");
  await stream.until(model => model.chiefs.find(chief => chief.id === "C1")?.heartbeat === beat, "the model with the new heartbeat");
  await board.idle();
  assert.deepEqual([...new Set(read)].map(path => relative(w.base, path)), [`shared/${SHARED}/live/C1.json`], "the board read only the changed live record again");
});

test("T1295: with no file change, the board builds again at least once a minute (here every 0.3 s), so a limit of time shows", async t => {
  const dir = tempDir("sage-board-cache-time-", t), root = join(dir, "source"), start = Date.parse("2030-01-01T10:00:00.000Z");
  logbook(join(root, "quiet-abcdef"), { tasks: [task("T1", "Sample quiet task", "framed")], decisions: [{ at: iso(start - 14 * DAY + 10 * MIN), task: "T1", decision: "state framed", why: "sample" }] });
  let now = start;
  const board = quietBoard({ sources: [{ id: "sample", path: root }], port: await boardCommandPort(), clock: () => iso(now), timeEvery: 300, app }, { probe: null });
  t.after(() => board.close());
  const { port } = await board.start();
  await board.ready();
  const stream = models(port); t.after(() => stream.close());
  assert.equal((await stream.until(model => model.projects.length, "the first model")).projects[0].list, "active", "its last activity is 13 days and 23 h 50 min ago");
  now = start + 20 * MIN;
  assert.equal((await stream.until(model => model.projects[0]?.list === "quiet", "the model after 14 days")).projects[0].list, "quiet");
});

function boardThread(w, options = {}) {
  const sent = [], port = { closed: false };
  let take;
  const board = serve({ postMessage: message => sent.push(message), on: (type, handler) => { take = handler; }, close: () => { port.closed = true; } }, { configured: w.sources, providerRoots: w.providerRoots, duringRead: () => {}, walks: new Int32Array(new SharedArrayBuffer(4)), ...options });
  return { ...board, sent, port, post: message => take(message) };
}
const beat = (w, at) => { const file = join(w.book, "live", "C1.json"); writeFileSync(`${file}.tmp`, live(at)); renameSync(`${file}.tmp`, file); };

test("T1537: a read whose stop flag is set opens no further file, and the disk count of a logbook looks at no further file", t => {
  const w = world(); w.now = T0;
  t.after(() => rmSync(w.base, { recursive: true, force: true }));
  const real = { openSync: fs.openSync, lstatSync: fs.lstatSync }, opened = [], counted = [];
  t.after(() => { Object.assign(fs, real); syncBuiltinESMExports(); });
  const reads = ended => { opened.length = 0; reader.readBoardSources(w.sources, { now: w.now, providerRoots: w.providerRoots, cache: reader.readCache(), ended }); return opened.length; };
  fs.openSync = (path, ...rest) => { opened.push(String(path)); return real.openSync(path, ...rest); };
  syncBuiltinESMExports();
  const all = reads(null);
  assert.ok(all > 10, `the sample logbooks have ${all} files to read`);
  assert.equal(reads(() => opened.length >= 3), 3, "the flag was set at the third file, and the read opened no fourth one");
  fs.openSync = real.openSync;
  fs.lstatSync = (path, ...rest) => { counted.push(String(path)); return real.lstatSync(path, ...rest); };
  syncBuiltinESMExports();
  logbookBytes(w.book, () => counted.length >= 2);
  assert.equal(counted.length, 2);
});

test("T1537: a board thread whose stop flag is set during a read builds and posts nothing, and closes its port at its next message, whatever waits in its queue", t => {
  const w = world(); w.now = T0;
  t.after(() => rmSync(w.base, { recursive: true, force: true }));
  for (const type of ["read", "check"]) {
    const closing = new Int32Array(new SharedArrayBuffer(4));
    let stopNow = false;
    const thread = boardThread(w, { closing, duringRead: () => { if (stopNow) Atomics.store(closing, 0, 1); } });
    if (type === "check") thread.post({ type: "read", now: iso(T0) });
    const posted = thread.sent.length;
    stopNow = true;
    thread.post({ type, now: iso(T0 + MIN) });
    assert.equal(thread.sent.length, posted, `${type}: no built model leaves the thread`);
    assert.equal(thread.port.closed, false);
    thread.post({ type: "build" });
    assert.deepEqual([thread.port.closed, thread.sent.length], [true, posted], `${type}: the waiting message starts no work`);
  }
});

test("T1303 (F-T1303-1): on the board's thread, a heartbeat builds no card and keeps each card object, and a change to one task builds that card only", t => {
  const w = world(); w.now = T0;
  const board = boardThread(w);
  board.post({ type: "read", now: iso(T0) });
  const first = board.model(), key = `shared/${SHARED}/T3`;
  assert.equal(first.tasks.length, 6, "the sample logbooks have six tasks");
  assert.ok(first.tasks.find(card => card.key === `shared/${SHARED}/T3`).waits.length, "T3 waits for T1");
  beat(w, T0 + MIN);
  board.post({ type: "check", now: iso(T0 + MIN) });
  const after = board.model();
  assert.equal(board.sent.at(-1).kind, "live", "the check found a heartbeat only");
  assert.equal(after.projects.flatMap(project => project.chiefs).find(chief => chief.id === "C1").heartbeat, iso(T0 + MIN), "the model shows the new heartbeat");
  assert.equal(board.cards.built, 0, "a heartbeat builds no card");
  assert.deepEqual(after.tasks.filter((card, i) => card !== first.tasks[i]).map(card => card.key), [], "each card is the object of the model before");
  const file = join(w.book, "tasks.tsv");
  writeFileSync(file, readFileSync(file, "utf8").replace("Sample framed task", "Sample renamed task"));
  board.post({ type: "read", now: iso(T0) });
  const changed = board.model();
  assert.equal(changed.tasks.find(card => card.key === key).title, "Sample renamed task");
  assert.equal(board.cards.built, 1, "the full build made only the changed task's card");
  assert.deepEqual(changed.tasks.filter((card, i) => card !== after.tasks[i]).map(card => card.key), [key], "every other card is the object of the model before");
});

test("T1303 (F-T1303-2), T1321: the board's threads read no path outside the logbook roots: a full read and a check use the values of the outside reader, and a path with no value reads as unknown", t => {
  const w = world(); w.now = T0;
  const names = ["lstatSync", "statSync", "openSync", "readdirSync", "readFileSync", "existsSync", "realpathSync"], real = Object.fromEntries(names.map(name => [name, fs[name]]));
  const paths = [];
  t.after(() => { Object.assign(fs, real); syncBuiltinESMExports(); rmSync(w.base, { recursive: true, force: true }); });
  for (const name of names) fs[name] = (path, ...rest) => { paths.push(String(path)); return real[name](path, ...rest); };
  syncBuiltinESMExports();
  const roots = [w.shared, w.claude], beyond = () => [...new Set(paths)].filter(path => !roots.some(root => path === root || path.startsWith(root + sep))).map(path => relative(w.base, path)).sort();
  const remote = () => board.model().projects.find(project => project.books.includes(`shared/${SHARED}`))?.sub.split(" · ")[0];
  const board = boardThread(w);
  paths.length = 0;
  board.post({ type: "read", now: iso(T0) });
  assert.deepEqual(beyond(), [], "the full read read no path outside the roots");
  const wanted = board.sent.findLast(message => message.type === "built").outside;
  assert.deepEqual(wanted.map(([path, kind]) => [relative(w.base, path), kind]).sort(), [["harbor/.git/config", "remotes"], ["lantern", "gone"], ["lantern/.git", "gone"], ["lantern/.git/config", "remotes"]],
    "the build names the paths for the outside reader: the bound checkout, its .git folder and the remotes of each checkout");
  assert.notEqual(remote(), "sample-owner/lantern", "with no value from the outside reader, the remote is unknown");
  board.post({ type: "outside", values: wanted.map(([path, kind]) => [path, reader.readOutside(kind, path)]) });
  paths.length = 0;
  board.post({ type: "read", now: iso(T0) });
  assert.deepEqual(beyond(), [], "the next full read read no path outside the roots");
  assert.equal(remote(), "sample-owner/lantern", "the model shows the remote that the outside reader gave");
  beat(w, T0 + MIN);
  paths.length = 0;
  board.post({ type: "check", now: iso(T0 + MIN) });
  assert.equal(board.sent.at(-1).kind, "live", "the check found the heartbeat");
  assert.ok(paths.some(path => path.endsWith(join("live", "C1.json"))), "the check read the logbook");
  assert.deepEqual(beyond(), [], "the check read no path outside the roots");
  assert.equal(remote(), "sample-owner/lantern", "the model keeps the remote");
});

test("T1303 (F-T1303-7): the card cache keeps nothing of a logbook that left the board", () => {
  const book = name => ({ key: `sample/${name}`, name, tables: { tasks: [task("T1", "Sample task", "framed")] }, observations: { version: 1, records: [] }, diagnostics: [], warnings: [] });
  const sources = names => [{ id: "sample", label: "Sample", provider: "claude", config: {}, diagnostics: [], projects: names.map(book) }];
  const cards = cardCache();
  buildBoardModel(sources(["first-abcdef", "second-abcdef"]), { now: iso(T0), cards });
  assert.deepEqual([...cards.contexts.keys()], ["sample/first-abcdef", "sample/second-abcdef"], "the cache keeps the context of each logbook of the build");
  buildBoardModel(sources(["second-abcdef"]), { now: iso(T0), cards });
  assert.deepEqual({ contexts: [...cards.contexts.keys()], cards: [...cards.entries.keys()] }, { contexts: ["sample/second-abcdef"], cards: ["sample/second-abcdef/T1"] }, "after the first logbook left, the cache keeps only the second logbook");
});

test("T1393 (F-T1393-5): when a task moves to the shared logbook, or its adoption row goes away, the kept cards give a full build's model, and the old copy's word and step line follow the move", t => {
  const w = world(); w.now = T0;
  logbook(w.old, { tasks: [task("T7", "Sample old task", "merged"), task("T12", "Sample moving task", "awaiting-you")], decisions: [{ at: iso(T0 - 2 * DAY), task: "T7", decision: "state merged", why: "sample" }],
    gates: [{ id: "G9", task: "T12", question: "Sample old question?", options: "yes|no", recommendation: "yes", default: "yes", at: iso(T0 - DAY) }] }, { "moved.json": "{}\n" });
  const file = join(w.book, "tasks.tsv"), [head, ...body] = readFileSync(file, "utf8").trimEnd().split("\n");
  const stay = `${[`${head}\tadoption`, ...body.map(row => `${row}\t`)].join("\n")}\n`;
  const moved = `${stay}${line(COLS.tasks, task("T12", "Sample moving task", "building", { chief: "C1" }))}\t${JSON.stringify({ version: 2, provider: "claude", task: "T12" })}\n`;
  writeFileSync(file, stay);
  let on = false;
  const step = { name: "an adoption row in the shared logbook", expect: "cards", change: () => { on = !on; writeFileSync(file, on ? moved : stay); } }, seen = [];
  replay(w, [step, step], (_, { model }) => {
    const old = model.tasks.find(card => card.old && card.id === "T12");
    seen.push({ moved: !!old.moved, word: old.word, asks: old.reasons.length, need: old.loop.now.needs || old.loop.steps.some(item => item.status === "need") });
  });
  assert.deepEqual(seen, [{ moved: true, word: "in progress", asks: 0, need: false }, { moved: false, word: "needs you", asks: 1, need: true }]);
});
