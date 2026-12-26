import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { MessageChannel } from "node:worker_threads";
import { loadBoardApp } from "../plugins/sage/board/server.mjs";
import { serve } from "../plugins/sage/board/thread.mjs";
import { applyDelta, applyParts, headlineOf, modelDelta, modelParts, modelText } from "../packages/sage-core/board-page.mjs";
import { stepOf } from "../packages/sage-core/state-words.mjs";
import { buildBoardModel } from "../packages/sage-core/board-model.mjs";
import { boardOverview } from "../packages/sage-core/board-overview.mjs";
import { readBoardSources } from "../packages/sage-core/board-reader.mjs";
import { TABLES } from "../packages/sage-core/logbook-fields.mjs";
import { appTables } from "./fixtures/board-app.mjs";
import { largeFolder, writeLargeLogbooks } from "./fixtures/board-large.mjs";
import { pageStream } from "./fixtures/board-stream.mjs";
import { boardCommandPort } from "./fixtures/board-port.mjs";
import { editTable } from "./fixtures/logbook-edit.mjs";
import { controlledWatches, quietBoard } from "./fixtures/quiet-board.mjs";

const APP = loadBoardApp(fileURLToPath(new URL("../plugins/sage/board/app", import.meta.url)));
const GUARD = 30_000;
const BRIEF_GOAL = "Sample brief goal that only the task card shows";
const ARTIFACT = "artifacts/sample-artifact-image-only-on-the-card.png";
const ID = /^([0-9a-f]{16})\.(\d+)$/;

function writeTables(project, tables, notify) {
  for (const [name, rows] of Object.entries(tables)) {
    const columns = TABLES[name], next = join(project, `${name}.next`);
    writeFileSync(next, [columns.join("\t"), ...rows.map(row => columns.map(column => row[column] ?? "").join("\t"))].join("\n") + "\n");
    renameSync(next, join(project, `${name}.tsv`));
    notify?.(project, "rename", `${name}.tsv`);
  }
}

function logbook() {
  const dir = tempDir("sage-board-delta-"), root = join(dir, "logbooks"), project = join(root, "sample-app-abc123");
  mkdirSync(join(project, "briefs"), { recursive: true });
  const tables = appTables(new Date().toISOString());
  writeTables(project, tables);
  writeFileSync(join(project, "briefs", "R1.md"), `Run R1 · task T2 (designer)\nGOAL        ${BRIEF_GOAL}\nSCOPE       T2 only.\n`);
  writeFileSync(join(project, "observations.json"), JSON.stringify({ version: 1, records: [{ id: "O1", task: "T2", kind: "artifact", source: "chief", basis: "reported", observedAt: new Date().toISOString(), recordedAt: new Date().toISOString(), data: { type: "artifact", label: "Sample screen", path: ARTIFACT, sha256: "a".repeat(64), run: "R1" } }] }));
  return { dir, root, project, tables, sources: [{ id: "sample", path: root, label: "Sample" }] };
}

async function start(t, options, probe) {
  const { dir, root, project, tables, sources } = logbook();
  const server = quietBoard({ sources, port: await boardCommandPort(), app: APP, ...options }, { probe });
  t.after(async () => { if (options.holds) for (const slot of [0, 6].filter(slot => slot < options.holds.length)) { Atomics.store(options.holds, slot, 0); Atomics.notify(options.holds, slot); } await server.close(); rmSync(dir, { recursive: true, force: true }); });
  const { port } = await server.start();
  await server.ready();
  return { dir, root, port, server, project, tables };
}

async function board(t, options = {}) {
  const f = await controlledWatches(({ probe }) => start(t, options, probe));
  const watch = connect(f); t.after(() => watch.close());
  await watch.until(frame => frame.model, "the board's first model");
  f.change = async (edit, seen) => {
    const from = watch.frames.length;
    edit(f.tables); writeTables(f.project, f.tables, f.notify);
    if (seen) await watch.until((frame, i) => i >= from && frame.model && seen(frame.model), "the change on a page");
    await f.server.idle();
  };
  return f;
}

function connect(f, { headers = {}, page = pageStream() } = {}) {
  const frames = [], waiters = new Set();
  let req, response;
  const check = () => { for (const waiter of waiters) { const found = frames.find(waiter.predicate); if (found) { waiters.delete(waiter); clearTimeout(waiter.timer); waiter.accept(found); } } };
  req = request({ host: "127.0.0.1", port: f.port, path: "/app/events", agent: false, headers: { Host: `127.0.0.1:${f.port}`, ...headers } }, incoming => {
    response = incoming; incoming.setEncoding("utf8");
    incoming.on("data", chunk => { frames.push(...page.push(chunk)); check(); });
  });
  req.on("error", () => {}); req.end();
  return {
    frames, page,
    get response() { return response; },
    until(predicate, what) {
      const found = frames.find(predicate);
      if (found) return Promise.resolve(found);
      return new Promise((accept, reject) => { const waiter = { predicate, accept, timer: setTimeout(() => { waiters.delete(waiter); reject(new Error(`no frame: ${what}`)); }, GUARD) }; waiters.add(waiter); });
    },
    kinds: () => frames.map(frame => frame.event).filter(event => !["activity", "app"].includes(event)),
    close() { req.destroy(); response?.destroy(); },
  };
}

const titled = (title, id = "T2") => [tables => { tables.tasks.find(task => task.id === id).title = title; }, model => model.tasks.some(task => task.id === id && task.title === title)];
const has = (model, text) => JSON.stringify(model).includes(text);
const fresh = async f => { const page = connect(f); try { return (await page.until(frame => frame.event === "model", "a new page's model")); } finally { page.close(); } };
const dataOf = frame => frame.text.split("\n").find(line => line.startsWith("data: ")).slice(6);
async function same(f, page) {
  await f.server.idle();
  const whole = await fresh(f);
  await page.until(() => page.page.id === whole.id && page.page.model.at === whole.data.at, "the page reaches the new page's model");
  assert.equal(JSON.stringify(page.page.model), dataOf(whole), "the page that applied deltas holds the same bytes as a new page's whole model");
}

test("T1296: modelDelta and applyDelta: an upsert keeps its place, a new key goes last, a removal drops its key, a new order comes only when needed, and the result has the same bytes", () => {
  const item = (key, n) => ({ key, n });
  const cases = [
    [{ list: [item("a", 1), item("b", 1), item("c", 1)], flag: false }, { list: [item("a", 1), item("b", 2), item("c", 1)], flag: false }],
    [{ list: [item("a", 1), item("b", 1)], flag: false }, { list: [item("a", 1), item("b", 1), item("d", 1)], flag: true }],
    [{ list: [item("a", 1), item("b", 1), item("c", 1)], flag: false }, { list: [item("a", 1), item("c", 1)], flag: false }],
    [{ list: [item("a", 1), item("b", 1), item("c", 1)], flag: false }, { list: [item("c", 1), item("a", 1), item("b", 1)], flag: false }],
    [{ list: [], flag: false }, { list: [item("a", 1)], flag: false }],
    [{ list: [item("a", 1), item("a", 2)], flag: false }, { list: [item("a", 1), item("a", 3)], flag: false }],
    [{ list: [item("a", 1)], flag: false, more: [1, 2] }, { list: [item("a", 1)], flag: false, more: [2, 1] }],
  ];
  for (const [before, after] of cases) {
    const held = modelParts(before), parts = modelParts(after), change = modelDelta(held, parts, { from: 4, at: "2026-11-29T10:00:00.000Z" });
    assert.equal(change.kind, "delta", JSON.stringify(after));
    const delta = JSON.parse(change.text);
    assert.equal(delta.from, 4);
    assert.equal(JSON.stringify(applyDelta({ at: "2026-11-29T09:00:00.000Z", ...before }, delta)), JSON.stringify({ at: "2026-11-29T10:00:00.000Z", ...after }));
    assert.equal(modelText(applyParts(held, delta)), modelText(parts), "the board thread's copy gives the same bytes");
    assert.equal(modelText(parts), JSON.stringify(after));
  }
  const [reorder] = [cases[3]].map(([before, after]) => JSON.parse(modelDelta(modelParts(before), modelParts(after), { from: 1, at: "" }).text));
  assert.deepEqual([reorder.upsert, reorder.order], [{}, { list: ["c", "a", "b"] }], "a new order alone sends only the keys");
  const added = JSON.parse(modelDelta(modelParts(cases[1][0]), modelParts(cases[1][1]), { from: 1, at: "" }).text);
  assert.deepEqual([added.upsert, added.order, added.set, added.counts], [{ list: [item("d", 1)] }, {}, { flag: true }, { list: 3 }], "a new key last needs no order");
  assert.equal(modelDelta(modelParts(cases[0][0]), modelParts(cases[0][0]), { from: 1, at: "" }).kind, "same");
  assert.equal(modelDelta(modelParts({ list: [] }), modelParts({ other: [] }), { from: 1, at: "" }).kind, "full", "other fields need the whole model");
  const delta = JSON.parse(modelDelta(modelParts(cases[2][0]), modelParts(cases[2][1]), { from: 1, at: "" }).text);
  assert.equal(applyDelta({ at: "", ...cases[2][0], list: [item("a", 1)] }, delta), null, "counts that do not fit give null, so the page asks for the whole model");
});

test("T1296: after the first model a page gets each change as a delta, and the deltas it applies give the same bytes as the whole model of a new page", async t => {
  const f = await board(t), page = connect(f); t.after(() => page.close());
  const first = await page.until(frame => frame.event === "model", "the first model");
  await f.change(...titled("Sample chief records, renamed"));
  await f.change(tables => tables.tasks.push({ ...tables.tasks.find(task => task.id === "T30"), id: "T31", title: "Sample added task" }), model => has(model, "Sample added task"));
  await f.change(tables => { tables.tasks = tables.tasks.filter(task => task.id !== "T4"); }, model => !has(model, "Sample queue"));
  await f.change(tables => tables.gates.push({ ...tables.gates.find(gate => gate.id === "G5"), id: "G7", task: "T31", question: "Sample new question?" }), model => has(model, "Sample new question?"));
  await f.change(tables => { tables.runs.find(run => run.id === "R2").status = "done"; tables.runs.find(run => run.id === "R2").ended = new Date().toISOString(); }, model => model.agents.every(book => !book.runs.some(run => run.id === "R2" && run.status === "running")));
  await same(f, page);
  assert.ok(has(page.page.model, "Sample new question?") && !has(page.page.model, "Sample queue"), "the page shows each change");
  const kinds = page.kinds().filter(kind => kind !== "read");
  assert.deepEqual([kinds[0], kinds.filter(kind => kind === "model").length], ["model", 1], "one model, the first frame");
  assert.ok(kinds.filter(kind => kind === "delta").length >= 4, `each change is a delta: ${kinds}`);
  const deltas = page.frames.filter(frame => frame.event === "delta");
  assert.ok(Math.max(...deltas.map(frame => frame.bytes)) * 3 < first.bytes, `each delta is a small part of the model: ${deltas.map(frame => frame.bytes)} of ${first.bytes} bytes`);
});

test("T1374: a task's step reaches a page in a delta, and the page's copy matches a new page's model", async t => {
  const f = await board(t), page = connect(f); t.after(() => page.close());
  await page.until(frame => frame.event === "model", "the first model");
  const step = model => stepOf(model.tasks.find(task => task.id === "T4"));
  assert.equal(step(page.page.model), "Up next");
  await f.change(tables => { Object.assign(tables.tasks.find(task => task.id === "T4"), { state: "building", waits: "" }); }, model => step(model) === "Build");
  await same(f, page);
  assert.equal(step(page.page.model), "Build");
  assert.equal(page.kinds().filter(kind => kind === "model").length, 1, "the change came as a delta, not a second model");
});

test("F-T1374-76: a task's repair reaches a page in a delta, so the page's headline names the repair, as a new page's model does", async t => {
  const f = await board(t), page = connect(f); t.after(() => page.close());
  await page.until(frame => frame.event === "model", "the first model");
  const repairsOf = model => model.tasks.find(task => task.id === "T3")?.repairs.map(repair => repair.kind);
  assert.deepEqual(repairsOf(page.page.model), []);
  await f.change(tables => {
    tables.gates = tables.gates.filter(gate => !["G4", "G5"].includes(gate.id));
    for (const task of tables.tasks.filter(task => ["T10", "T30"].includes(task.id))) task.state = "building";
    for (const run of tables.runs) Object.assign(run, { status: "done", ended: new Date().toISOString() });
    tables.ledger.push({ task: "T3", pr: "12", sha: "a".repeat(40), kind: "qa-fail", cycle: "1", run: "R2", at: new Date().toISOString() });
  }, model => repairsOf(model)?.includes("qa-fail"));
  await same(f, page);
  assert.equal(page.kinds().filter(kind => kind === "model").length, 1, "the repair came as a delta, not a second model");
  assert.equal(headlineOf(page.page.model, String).say, "sample-app: Sample shared limits waits for a repair.");
  await f.change(tables => { tables.gates.push({ id: "G9", task: "T3", question: "Sample: one limit for both providers?", options: "A: yes|B: no", recommendation: "A: yes", answer: "", at: new Date().toISOString() }); }, model => model.needs.some(need => need.gate === "G9"));
  await same(f, page);
  assert.equal(headlineOf(page.page.model, String).say, "sample-app asks: Sample: one limit for both providers?", "T1396: a new question turns the headline");
});

const gotOf = page => id => page.page.model.got.find(item => item.key.endsWith(`/${id}`))?.text;
function forUsers(f, text) {
  mkdirSync(join(f.project, "for-users"), { recursive: true });
  writeFileSync(join(f.project, "for-users", "T1.md"), text);
  f.notify(f.project, "rename", "for-users");
}
function conclude(f, result) {
  mkdirSync(join(f.project, "reports"), { recursive: true });
  writeFileSync(join(f.project, "reports", "R9.md"), `STATUS      done\nRESULT      ${result}\nEVIDENCE    none\n`);
  return f.change(tables => {
    Object.assign(tables.tasks.find(task => task.id === "T2"), { state: "concluded", route: "investigate" });
    tables.runs.push({ ...tables.runs[0], id: "R9", task: "T2", role: "investigate", status: "done", report: "reports/R9.md", started: new Date().toISOString(), ended: new Date().toISOString() });
    tables.decisions.push({ at: new Date().toISOString(), task: "T2", decision: "state concluded", why: "sample" });
  }, model => model.got.some(item => item.key.endsWith("/T2")));
}

test("T1631 what you got: a merged task has the first line of its text for users, a concluded one the first line of its result, and a text that comes later reaches the page", async t => {
  const f = await board(t), page = connect(f), got = gotOf(page); t.after(() => page.close());
  await page.until(frame => frame.event === "model", "the first model");
  assert.deepEqual([got("T1"), got("T20")], ["", undefined], "T1 merged 2 hours ago with no text; T20 merged 50 hours ago");
  forUsers(f, "\n- Each install gets the **same** files, see [the guide](docs/guide.md).\n- A second line.\n");
  await page.until(frame => frame.model && got("T1") === "Each install gets the same files, see the guide.", "the text for users");
  await conclude(f, "The upload waits for a lock.\n            More detail.");
  await same(f, page);
  assert.equal(got("T2"), "The upload waits for a lock.");
});

test("F-T1631-5 what you got: an introduction that ends in a colon gives way to the first line that says what changed; alone, it stays", async t => {
  const f = await board(t), page = connect(f), got = gotOf(page); t.after(() => page.close());
  await page.until(frame => frame.event === "model", "the first model");
  forUsers(f, "The new page shows:\n");
  await page.until(frame => frame.model && got("T1") === "The new page shows:", "the introduction alone");
  forUsers(f, "**When you open a list:**\n\n- On a phone:\n  - The list fits the screen.\n");
  await page.until(frame => frame.model && got("T1") === "The list fits the screen.", "the line that says what changed");
});

test("F-T1631-8 what you got: a line of 900,000 brackets shows short, and a change after it still reaches the page", async t => {
  const f = await board(t), page = connect(f); t.after(() => page.close());
  await page.until(frame => frame.event === "model", "the first model");
  await conclude(f, `The upload waits for ${"[".repeat(900_000)}`);
  await f.change(...titled("Sample title after the long line", "T3"));
  await same(f, page);
  assert.equal(gotOf(page)("T2"), "The upload waits for…");
});

test("T1631: the model of 1,500 tasks stays under 1,100 bytes a task, and the change of one task under 5,000 bytes", t => {
  const root = tempDir("sage-board-bytes-", t), now = new Date().toISOString();
  writeLargeLogbooks(root, now, { tasks: 1500 });
  const read = () => boardOverview(buildBoardModel(readBoardSources([{ id: "shared", path: root, label: "Shared" }], { now: Date.parse(now) }), { now }));
  const before = read(), parts = modelParts(before);
  assert.equal(before.tasks.length, 1500);
  assert.ok(modelText(parts).length < 1500 * 1100, `${modelText(parts).length} bytes`);
  editTable(join(root, largeFolder(0)), "tasks", rows => { rows.find(row => row.state === "building").name = "Sample new name"; return rows; });
  const change = modelDelta(parts, modelParts(read()), { from: 1, at: now });
  assert.ok(JSON.parse(change.text).upsert.tasks.some(task => task.name === "Sample new name"));
  assert.ok(change.text.length < 5000, `${change.text.length} bytes`);
});

test("T1296: a page that reconnects with its Last-Event-ID gets only the deltas it missed", async t => {
  const f = await board(t), first = connect(f);
  await first.until(frame => frame.event === "model", "the first model");
  first.close();
  await f.change(...titled("Sample title while the page was away"));
  await f.change(...titled("Sample second title while the page was away", "T3"));
  const again = connect(f, { headers: { "Last-Event-ID": first.page.id }, page: first.page }); t.after(() => again.close());
  await again.until(frame => frame.model && has(frame.model, "Sample second title while the page was away"), "the missed deltas");
  assert.deepEqual(again.kinds().filter(kind => kind !== "read"), ["delta", "delta"], "two missed deltas, and no whole model");
  await same(f, again);
});

test("T1296: a gap: a page whose missed deltas left the ring gets the whole model; a page one delta behind gets that delta", async t => {
  const f = await board(t), live = connect(f); t.after(() => live.close());
  const first = await live.until(frame => frame.event === "model", "the first model");
  const wide = letter => letter.repeat(first.bytes * 3);
  await f.change(...titled(`Sample wide ${wide("x")}`));
  const one = await live.until(frame => frame.event === "delta", "the first wide delta");
  await f.change(...titled(`Sample wide ${wide("y")}`));
  await live.until(frame => frame.event === "delta" && frame !== one, "the second wide delta");
  const behind = connect(f, { headers: { "Last-Event-ID": first.id } }); t.after(() => behind.close());
  const whole = await behind.until(frame => frame.event === "model", "a whole model for the page whose deltas left the ring");
  assert.ok(has(whole.data, wide("y")));
  const near = pageStream(); near.push(`${first.text}\n\n`); near.push(`${one.text}\n\n`);
  const close = connect(f, { headers: { "Last-Event-ID": one.id }, page: near }); t.after(() => close.close());
  await close.until(frame => frame.model && has(frame.model, wide("y")), "the delta that the ring still holds");
  assert.deepEqual(close.kinds().filter(kind => kind !== "read"), ["delta"]);
});

test("T1296: a slow page gets the deltas it missed from the ring when it reads again, not a second model", async t => {
  const f = await board(t, { blockedFor: 3_600_000 });
  await f.change(...titled(`Sample large title ${"z".repeat(4_000_000)}`, "T30"));
  const slow = { page: pageStream(), frames: [] };
  const req = request({ host: "127.0.0.1", port: f.port, path: "/app/events", agent: false, headers: { Host: `127.0.0.1:${f.port}` } }, incoming => { slow.incoming = incoming; incoming.pause(); });
  req.on("error", () => {}); req.end(); t.after(() => req.destroy());
  for (let i = 0; i < 300 && !slow.incoming; i++) await new Promise(wake => setTimeout(wake, 100));
  await new Promise(wake => setTimeout(wake, 500));
  for (let i = 1; i <= 3; i++) await f.change(...titled(`Sample small change ${i}`));
  slow.incoming.setEncoding("utf8");
  slow.incoming.on("data", chunk => slow.frames.push(...slow.page.push(chunk)));
  slow.incoming.resume();
  for (let i = 0; i < 300 && !(slow.page.model && has(slow.page.model, "Sample small change 3")); i++) await new Promise(wake => setTimeout(wake, 100));
  const kinds = slow.frames.map(frame => frame.event).filter(event => !["activity", "app", "read"].includes(event));
  assert.equal(kinds[0], "model");
  assert.deepEqual(kinds.slice(1), ["delta", "delta", "delta"], `the missed deltas, not a second model: ${kinds}`);
  const whole = await fresh(f);
  assert.equal(JSON.stringify({ ...slow.page.model, at: whole.data.at }), dataOf(whole));
});

test("T1296: a board thread that restarts sends a whole model in a new epoch; an id of the old epoch gets a whole model; then the changes are deltas again", async t => {
  const holds = new Int32Array(new SharedArrayBuffer(16)), f = await board(t, { holds }), page = connect(f); t.after(() => page.close());
  const first = await page.until(frame => frame.event === "model", "the first model");
  Atomics.store(holds, 3, 1);
  await f.change(...titled("Sample title after a thread restart"));
  const restarted = await page.until(frame => frame.event === "model" && frame !== first, "a whole model after the restart");
  assert.equal(Atomics.load(holds, 3), 0, "a board thread stopped at the start of its read");
  assert.ok(has(restarted.data, "Sample title after a thread restart"));
  assert.notEqual(ID.exec(restarted.id)[1], ID.exec(first.id)[1], "a new epoch");
  const old = connect(f, { headers: { "Last-Event-ID": first.id } }); t.after(() => old.close());
  assert.equal((await old.until(frame => frame.model, "the old page's first frame")).event, "model");
  await f.change(...titled("Sample title after the restart, changed again"));
  await f.change(...titled("Sample title after the restart, changed a third time"));
  await page.until(frame => frame.model && has(frame.model, "changed a third time"), "the later changes");
  assert.equal(page.frames.filter(frame => frame.event === "model").length, 2, "both threads hold the sent model again, so the later changes are deltas");
  await same(f, page);
});

test("T1296: a Last-Event-ID that is bad, repeated or of another epoch gets the whole model", async t => {
  const f = await board(t), live = connect(f); t.after(() => live.close());
  const first = await live.until(frame => frame.event === "model", "the first model");
  const [, epoch, seq] = ID.exec(first.id);
  const bad = ["", "garbage", `${epoch}`, `${epoch}.`, `${epoch}.0${seq}`, `${epoch}.-1`, `${epoch}.${seq}.1`, `${epoch.toUpperCase()}.${seq}`, `${"0".repeat(16)}.${seq}`, `${epoch}.99999999999999999999`, `${epoch} ${seq}`];
  for (const id of bad) {
    const page = connect(f, { headers: { "Last-Event-ID": id } });
    try { assert.equal((await page.until(frame => frame.model, id)).event, "model", JSON.stringify(id)); } finally { page.close(); }
  }
  const twice = connect(f, { headers: { "Last-Event-ID": [first.id, first.id] } });
  try { assert.equal((await twice.until(frame => frame.model, "two ids")).event, "model"); } finally { twice.close(); }
});

test("T1296: while the model is over the size limit the board sends no delta; when it fits again the page gets the whole model", async t => {
  const measure = await board(t), size = (await fresh(measure)).bytes;
  const f = await board(t, { maxModel: size + 4000 }), page = connect(f); t.after(() => page.close());
  await page.until(frame => frame.event === "model", "the first model");
  await f.change(...titled("Sample title that fits"));
  await f.change(titled(`Sample over the limit ${"w".repeat(8000)}`)[0], null);
  await page.until(frame => frame.event === "notice" && frame.data.text, "the over-limit notice");
  await f.change(...titled("Sample short title"));
  const back = await page.until(frame => frame.model && has(frame.model, "Sample short title"), "the model that fits");
  assert.equal(back.event, "model", "a whole model, as the deltas over the limit left the ring");
  assert.deepEqual(page.kinds().filter(kind => ["model", "delta"].includes(kind)), ["model", "delta", "model"], "a delta while the model fits, none while it was over the limit");
  await same(f, page);
});

test("T1296: a delta carries only fields of the overview, never card content such as a brief or an artifact", async t => {
  const f = await board(t), page = connect(f); t.after(() => page.close());
  await page.until(frame => frame.event === "model", "the first model");
  const panel = await new Promise((accept, reject) => {
    const key = Buffer.from("sample/sample-app-abc123/T2").toString("base64url");
    request({ host: "127.0.0.1", port: f.port, path: `/app/task/${key}`, agent: false, headers: { Host: `127.0.0.1:${f.port}` } }, response => { let body = ""; response.on("data", part => { body += part; }); response.on("end", () => accept(JSON.parse(body))); }).on("error", reject).end();
  });
  assert.equal(panel.brief.goal, BRIEF_GOAL, "the card has the brief");
  assert.ok(JSON.stringify(panel.artifacts).includes(ARTIFACT), "the card has the artifact");
  await f.change(...titled("Sample card title change"));
  await f.change(tables => tables.runs.push({ id: "R3", task: "T2", role: "designer", round: "0", status: "running", started: new Date().toISOString() }), model => model.agents.some(book => book.runs.some(run => run.id === "R3")));
  await same(f, page);
  const whole = await fresh(f), deltas = page.frames.filter(frame => frame.event === "delta");
  assert.ok(deltas.length >= 2);
  for (const frame of deltas) {
    for (const text of [BRIEF_GOAL, ARTIFACT]) assert.ok(!frame.text.includes(text), `no ${text} in a delta`);
    for (const part of ["set", "upsert", "remove", "order", "counts"]) for (const name of Object.keys(frame.data[part])) assert.ok(Object.hasOwn(whole.data, name), `${part} ${name} is a field of the model`);
    for (const [name, records] of Object.entries(frame.data.upsert)) for (const record of records) {
      const shown = whole.data[name].find(item => item.key === record.key) ?? whole.data[name][0];
      assert.deepEqual(Object.keys(record).filter(field => !Object.hasOwn(shown, field)), [], `a ${name} record has only the model's fields`);
    }
  }
});

async function held(holds, count) {
  for (let seen; (seen = Atomics.load(holds, 1)) < count;) {
    const { async, value } = Atomics.waitAsync(holds, 1, seen, GUARD);
    if (async && await value === "timed-out") assert.fail("no board thread reached the hold");
  }
}

test("F-T1310-1: a board thread makes its next change from the model that the board sent; a change from a model that the thread does not hold makes it send the whole model", async t => {
  const book = logbook(), { port1, port2 } = new MessageChannel(), inbox = [], waiters = [];
  t.after(() => { port1.close(); port2.close(); rmSync(book.dir, { recursive: true, force: true }); });
  port1.on("message", message => { inbox.push(message); for (const waiter of waiters.splice(0)) waiter(); });
  serve(port2, { configured: book.sources, walks: new Int32Array(new SharedArrayBuffer(4)) });
  const reply = async (message, type) => {
    const from = inbox.length;
    port1.postMessage(message);
    for (let found; !(found = inbox.slice(from).find(item => item.type === type));) await new Promise(wake => waiters.push(wake));
    return inbox.slice(from).find(item => item.type === type);
  };
  const build = async () => { await reply({ type: "build" }, "plan"); await reply({ type: "read", now: null }, "built"); };
  const publish = seq => reply({ type: "publish", seq, diagnostics: [], changing: [], own: true, stats: "" }, "published");
  await build();
  assert.equal((await publish(1)).kind, "full", "a thread that holds no sent model sends the whole model");
  port1.postMessage({ type: "sent", seq: 1 });
  book.tables.tasks.find(task => task.id === "T2").title = "Sample title of model 2";
  writeTables(book.project, book.tables);
  await build();
  const second = await publish(2);
  assert.deepEqual([second.kind, second.from], ["delta", 1], "the change from model 1, which the board sent");
  port1.postMessage({ type: "sent", seq: 3, delta: second.delta });
  assert.equal((await publish(4)).kind, "same", "the other thread's change from model 1 brings this thread to the model that it built");
  port1.postMessage({ type: "sent", seq: 5, delta: second.delta });
  const whole = await publish(6);
  assert.deepEqual([whole.kind, whole.from], ["full", null], "a change from model 1 while the thread holds model 3: the thread no longer knows the sent model, so it sends the whole model");
});

test("F-T1374-41: a board thread that keeps its old read because each new read changed publishes an old read, so the headline says Not updated", async t => {
  const book = logbook(), { port1, port2 } = new MessageChannel(), inbox = [], waiters = [];
  t.after(() => { port1.close(); port2.close(); rmSync(book.dir, { recursive: true, force: true }); });
  port1.on("message", message => { inbox.push(message); for (const waiter of waiters.splice(0)) waiter(); });
  serve(port2, { configured: book.sources, walks: new Int32Array(new SharedArrayBuffer(4)) });
  const reply = async (message, type) => {
    const from = inbox.length;
    port1.postMessage(message);
    for (let found; !(found = inbox.slice(from).find(item => item.type === type));) await new Promise(wake => waiters.push(wake));
    return inbox.slice(from).find(item => item.type === type);
  };
  const modelOf = message => JSON.parse(new TextDecoder().decode(message.event));
  await reply({ type: "build" }, "plan"); await reply({ type: "read", now: null }, "built");
  const own = modelOf(await reply({ type: "publish", seq: 1, diagnostics: [], changing: [], own: true, stats: "" }, "published"));
  assert.equal(own.oldRead, null, "the thread's own read is current");
  const name = own.projects[0].name;
  const kept = modelOf(await reply({ type: "publish", seq: 2, diagnostics: [], changing: [{ project: name, at: new Date().toISOString() }], own: false, stats: "" }, "published"));
  assert.deepEqual([kept.stale, kept.oldRead], [false, { projects: [name], why: "changing" }]);
  assert.match(headlineOf(kept, String).say, /^Not updated since /);
});

test("F-T1310-1: a change that a board thread made from a model that the board replaced meanwhile never reaches a page; the thread makes it again from the new model", async t => {
  const holds = new Int32Array(new SharedArrayBuffer(32)), f = await board(t, { holds }), page = connect(f); t.after(() => page.close());
  await page.until(frame => frame.event === "model", "the first model");
  const base = Atomics.load(holds, 1);
  Atomics.store(holds, 6, 1);
  const [edit, seen] = titled("Sample title while both threads wait");
  edit(f.tables); writeTables(f.project, f.tables, f.notify);
  await held(holds, base + 1);
  const copy = join(f.dir, "second-app-abc124");
  cpSync(f.project, copy, { recursive: true });
  renameSync(copy, join(f.root, "second-app-abc124"));
  f.notify(f.root, "rename", "second-app-abc124");
  await held(holds, base + 2);
  Atomics.notify(holds, 6, 1);
  await page.until(frame => frame.event === "delta" && seen(frame.model), "the first thread's change");
  Atomics.store(holds, 6, 0);
  Atomics.notify(holds, 6, 1);
  await page.until(frame => frame.model?.projects.some(project => project.key.endsWith("second-app-abc124")), "the second thread's change, made again");
  assert.deepEqual(page.kinds().filter(kind => kind !== "read"), ["model", "delta", "delta"], "the page applied each delta from the model that it held");
  await same(f, page);
});
