import { tempDir } from "./test-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs, { appendFileSync, chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadBoardApp } from "../packages/sage-board/server.mjs";
import { pageStream } from "./fixtures/board-stream.mjs";
import { controlledWatches, quietBoard } from "./fixtures/quiet-board.mjs";
import { boardCommandPort } from "./fixtures/board-port.mjs";

const HEADERS = {
  tasks: "id title size risk route state branch pr round keys",
  runs: "id task role round candidate branch status tokens report started ended",
  findings: "task key round source severity summary triage reason status",
  ledger: "task pr sha kind cycle run at",
  gates: "id task question options recommendation default answer at",
  decisions: "at task decision why",
};
const LOGBOOK = "sample/project-abcdef", KEY = Buffer.from(`${LOGBOOK}/T1`).toString("base64url"), GATE = Buffer.from(`${LOGBOOK}/G1`).toString("base64url");
const READING = "Reading the logbooks. The board answers when its first read ends.\n", READING_AGAIN = "The board is reading again. Try again in a moment.\n";
const APP = loadBoardApp(fileURLToPath(new URL("../plugins/sage/board/app", import.meta.url)));
const GUARD = 30_000;
const table = (name, rows = []) => `${HEADERS[name].replaceAll(" ", "\t")}\n${rows.map(row => `${row.join("\t")}\n`).join("")}`;
const tasks = title => table("tasks", [["T1", title, "small", "", "build", "framed", "codex/sample", "", "0", ""], ["T2", "Sample abandoned task", "small", "", "build", "abandoned", "", "", "0", ""]]);
const action = (i, run = "R1") => `${JSON.stringify({ v: 1, at: new Date(Date.UTC(2026, 10, 14, 12, 0, i)).toISOString(), run, tool: "Read", kind: "file", target: `src/sample-${i}.mjs`, call: i.toString(16).padStart(8, "0"), mark: "ok" })}\n`;
const has = (model, text) => JSON.stringify(model).includes(text);
const wait = ms => new Promise(wake => setTimeout(wake, ms));
const newHolds = () => new Int32Array(new SharedArrayBuffer(16));
const within = (promise, what) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(`${what} did not end`)), GUARD).unref())]);

function writeLogbook(root, { title = "Sample first task", running = false } = {}) {
  const project = join(root, "project-abcdef");
  mkdirSync(join(project, "actions"), { recursive: true });
  for (const name of Object.keys(HEADERS)) writeFileSync(join(project, `${name}.tsv`), table(name));
  writeFileSync(join(project, "tasks.tsv"), tasks(title));
  writeFileSync(join(project, "gates.tsv"), table("gates", [["G1", "T1", "Keep the sample format?", "keep|drop", "keep", "keep", "", "2026-11-14T10:00:00Z"]]));
  writeFileSync(join(project, "runs.tsv"), table("runs", [["R1", "T1", "qa", "0", "", "", running ? "running" : "done", "", "", running ? new Date(Date.now() - 60_000).toISOString() : "2026-11-14T10:00:00Z", running ? "" : "2026-11-14T11:00:00Z"]]));
  writeFileSync(join(project, "actions", "R1.jsonl"), action(1));
  if (running) {
    const slot = join(root, ".hooks", "slots", "slot-1");
    mkdirSync(slot, { recursive: true });
    for (const mark of ["project-project", "role-sage_qa", "run-R1", "ok"]) writeFileSync(join(slot, mark), "");
  }
  return project;
}

async function board(t, { ready = true, root, logbook, probe, ...options } = {}) {
  const dir = tempDir("sage-board-threads-");
  root ??= join(dir, "source");
  const project = writeLogbook(root, logbook);
  const server = quietBoard({ sources: [{ id: "sample", path: root, label: "Sample" }], port: await boardCommandPort(), app: APP, ...options }, { probe });
  t.after(async () => { for (const slot of options.holds?.keys() ?? []) { Atomics.store(options.holds, slot, 0); Atomics.notify(options.holds, slot); } await server.close(); rmSync(dir, { recursive: true, force: true }); });
  const { port } = await server.start();
  if (ready) await within(server.ready(), "the first read");
  return { dir, root, project, port, server };
}

async function boardWithTaskEvents(t, options) {
  const f = await controlledWatches(watch => board(t, { ...options, ...watch }));
  const file = join(f.project, "tasks.tsv");
  return { ...f, writeTasks(content = readFileSync(file)) {
    writeFileSync(file, content);
    f.notify(f.project, "change", "tasks.tsv");
  } };
}

function get(f, path, { method = "GET" } = {}) {
  return new Promise((accept, reject) => {
    const req = request({ host: "127.0.0.1", port: f.port, path, method, agent: false, headers: { Host: `127.0.0.1:${f.port}` } }, response => {
      const parts = [];
      response.on("data", part => parts.push(part));
      response.on("end", () => accept({ status: response.statusCode, headers: response.headers, body: Buffer.concat(parts).toString("utf8"), bytes: Buffer.concat(parts).length }));
      response.on("error", reject);
    });
    req.on("error", reject); req.setTimeout(GUARD, () => req.destroy(new Error(`${path} did not answer`))); req.end();
  });
}

function stream(f, headers = {}) {
  const frames = [], waiters = new Set(), controller = new AbortController();
  const check = () => { for (const waiter of waiters) { const found = frames.find(waiter.predicate); if (found) { waiters.delete(waiter); clearTimeout(waiter.timer); waiter.accept(found); } } };
  (async () => {
    const response = await fetch(`http://127.0.0.1:${f.port}/app/events`, { signal: controller.signal, headers });
    const reader = response.body.getReader(), decoder = new TextDecoder(), page = pageStream();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      frames.push(...page.push(decoder.decode(value, { stream: true })));
      check();
    }
  })().catch(() => {});
  return {
    frames,
    models: () => frames.filter(frame => frame.model).map(frame => frame.model),
    next(predicate = () => true) {
      const seen = frames.length;
      return this.find((frame, i) => i >= seen && predicate(frame));
    },
    find(predicate) {
      const found = frames.find(predicate);
      if (found) return Promise.resolve(found);
      return new Promise((accept, reject) => { const waiter = { predicate, accept, timer: setTimeout(() => { waiters.delete(waiter); reject(new Error("no matching board stream frame")); }, GUARD) }; waiters.add(waiter); });
    },
    model(predicate = () => true) { return this.find(frame => frame.model && predicate(frame.model)).then(frame => frame.model); },
    close() { controller.abort(); },
  };
}

async function readHeld(holds, count = 1) {
  for (let seen; (seen = Atomics.load(holds, 1)) < count;) {
    const { async, value } = Atomics.waitAsync(holds, 1, seen, GUARD);
    if (async && await value === "timed-out") assert.fail("no read reached the hold");
  }
}
const release = holds => { Atomics.store(holds, 0, 0); Atomics.notify(holds, 0); };
async function until(check, what) {
  for (let i = 0; i < 300; i++) { if (await check()) return; await wait(100); }
  assert.fail(`never: ${what}`);
}

test("T1215: a task page asked while a read runs answers at once from the last finished read; the read's end updates the page", async t => {
  const holds = newHolds(), f = await boardWithTaskEvents(t, { holds }), events = stream(f); t.after(() => events.close());
  await events.model(model => has(model, "Sample first task"));
  Atomics.store(holds, 0, 1);
  f.writeTasks(tasks("Sample title of the next read"));
  await readHeld(holds);
  const during = await get(f, `/app/task/${KEY}`);
  assert.deepEqual([during.status, JSON.parse(during.body).title], [200, "Sample first task"], "the read waits at its hold, so this answer did not wait for it");
  assert.equal((await get(f, "/app/stats")).status, 200, "stats answer from the bytes of the last read");
  assert.ok(!events.models().some(model => has(model, "Sample title of the next read")), "no page shows the read that has not ended");
  release(holds);
  await events.model(model => has(model, "Sample title of the next read"));
  assert.equal(JSON.parse((await get(f, `/app/task/${KEY}`)).body).title, "Sample title of the next read");
});

test("T1215 (C5): before its first read ends the board listens, its shell answers, model pages, stats and pages say Reading the logbooks, and ready() waits for the read", async t => {
  const holds = newHolds();
  Atomics.store(holds, 0, 1);
  const f = await board(t, { holds, ready: false }), events = stream(f); t.after(() => events.close());
  await readHeld(holds);
  let ready = false;
  f.server.ready().then(() => { ready = true; });
  assert.equal((await get(f, "/", { method: "HEAD" })).status, 200, "the chief's 1 s probe of the board answers at once");
  assert.equal((await get(f, "/app/")).status, 200);
  for (const path of [`/app/task/${KEY}`, `/app/gate/${GATE}`, "/app/stats", `/api/actions/R1?logbook=${LOGBOOK}`, `/read/${KEY}/brief/R1`, "/pages/project-abcdef/T1/"]) {
    const reply = await get(f, path);
    assert.deepEqual([reply.status, reply.body], [503, READING], path);
  }
  assert.equal((await get(f, "/app/task/YR")).status, 404, "a key that is not a key is refused at once, as before");
  assert.equal(ready, false);
  assert.equal(events.models().length, 0, "the stream sends no model before the first read ends");
  release(holds);
  await within(f.server.ready(), "the first read");
  await events.model(model => has(model, "Sample first task"));
  assert.equal(JSON.parse((await get(f, `/app/task/${KEY}`)).body).title, "Sample first task");
});

const PAIR = "node /sample/board/cli.mjs board --pair", READ_AT = "2026-11-14T12:00:00.000Z", RESTART_AT = "2026-11-14T15:00:00.000Z";
function savingBoards(t) {
  const dir = tempDir("sage-board-saved-", t), root = join(dir, "source"), stateDir = join(dir, "state");
  const saving = { root, stateDir, pairCommand: PAIR, clock: () => READ_AT };
  return {
    root, stateDir,
    async ran(label = "Sample") { const f = await board(t, { ...saving, sources: [{ id: "sample", path: root, label }] }); await f.server.close(); },
    async held({ label = "Sample", title = "Sample title after the restart", at = READ_AT } = {}) {
      const holds = newHolds();
      Atomics.store(holds, 0, 1);
      const f = await board(t, { ...saving, clock: () => at, holds, ready: false, logbook: { title }, sources: [{ id: "sample", path: root, label }] }), events = stream(f);
      t.after(() => { events.close(); release(holds); });
      await readHeld(holds);
      return { f, events, holds };
    },
  };
}

test("T1299: after a restart the stream shows the last saved read at once, marked as saved with its time, while the first read runs; model pages and stats still say Reading the logbooks; the read's end replaces it", async t => {
  const boards = savingBoards(t);
  await boards.ran();
  const { f, events, holds } = await boards.held();
  const shown = await events.model();
  assert.deepEqual([shown.saved, shown.at], [true, READ_AT], "the saved read says that it is old, and keeps the time of its own read");
  assert.ok(has(shown, "Sample first task") && !has(shown, "Sample title after the restart"), "it is the read from before the restart");
  for (const path of [`/app/task/${KEY}`, `/app/gate/${GATE}`, "/app/stats"]) {
    const reply = await get(f, path);
    assert.deepEqual([reply.status, reply.body], [503, READING], path);
  }
  release(holds);
  const live = await events.model(model => has(model, "Sample title after the restart"));
  assert.equal(live.saved, undefined, "the first read replaces the saved read");
  assert.equal(JSON.parse((await get(f, `/app/task/${KEY}`)).body).title, "Sample title after the restart");
});

test("T1299 (F-T1299-1): when the first read after a restart has the same content as the saved read, the page still gets a full live model with no saved mark, not only a read event", async t => {
  const boards = savingBoards(t);
  await boards.ran();
  const { events, holds } = await boards.held({ title: "Sample first task", at: RESTART_AT });
  assert.equal((await events.model()).saved, true);
  release(holds);
  const live = await events.model(model => model.saved === undefined);
  assert.deepEqual([has(live, "Sample first task"), live.at], [true, RESTART_AT], "the live model, with the time of the new read");
  assert.deepEqual(events.frames.map(frame => frame.event).filter(event => !["activity", "app"].includes(event)), ["model", "model"], "a read event alone would leave the saved mark over the old data");
});

test("F-T1310-5: a page that reconnects while the board shows its saved read gets the saved read again, not nothing", async t => {
  const boards = savingBoards(t);
  await boards.ran();
  const { f, events } = await boards.held();
  const saved = await events.find(frame => frame.event === "model");
  events.close();
  const again = stream(f, saved.id ? { "Last-Event-ID": saved.id } : {}); t.after(() => again.close());
  const shown = await again.model();
  assert.equal(shown.saved, true, "the browser sends the id of the last event that it read, and the page gets the saved read");
});

async function startsAsBeforeThenSaves(boards, label) {
  const { f, events, holds } = await boards.held({ label });
  await wait(300);
  assert.equal(events.models().length, 0, "no saved read: no model until the first read ends");
  release(holds);
  assert.equal((await events.model()).saved, undefined);
  await f.server.close();
  const next = await boards.held({ label, title: "Sample title of the next start" });
  assert.ok(has(await next.events.model(), "Sample title after the restart"), "the board saved its own read in place of the one that it did not show");
}

test("T1299: a saved read of another board config is not shown: the board starts as before, and saves its own read", async t => {
  const boards = savingBoards(t);
  await boards.ran();
  await startsAsBeforeThenSaves(boards, "Sample with another label");
});

for (const [what, spoil] of [
  ["broken", file => writeFileSync(file, '{"config":"cut off in the mid')],
  ["unreadable", file => chmodSync(file, 0)],
  ["a link", file => { renameSync(file, `${file}.kept`); symlinkSync(`${file}.kept`, file); }],
  ["not dated (F-T1299-6: its read time is not a date)", file => { if (!file.endsWith("last-read.json")) return; const kept = JSON.parse(readFileSync(file, "utf8")); if ("saved" in kept) kept.saved = "not a date"; kept.model.at = "not a date"; writeFileSync(file, JSON.stringify(kept)); }],
]) test(`T1299: a saved read that is ${what} is not shown: the board starts as before, and saves its own read`, { skip: what === "unreadable" && process.getuid?.() === 0 && "root reads any file" }, async t => {
  const boards = savingBoards(t);
  await boards.ran();
  for (const name of existsSync(boards.stateDir) ? readdirSync(boards.stateDir) : []) spoil(join(boards.stateDir, name));
  await startsAsBeforeThenSaves(boards);
});

test("T1215: a failed read keeps the newest good read, not an older one, marked as not updated; the next good read clears the mark", async t => {
  const f = await boardWithTaskEvents(t), events = stream(f); t.after(() => events.close());
  await events.model(model => has(model, "Sample first task"));
  f.writeTasks(tasks("Sample second title"));
  await events.model(model => !model.stale && has(model, "Sample second title"));
  f.writeTasks("incomplete header\nprivate partial data\n");
  const stale = await events.model(model => model.stale);
  assert.ok(has(stale, "Sample second title") && !has(stale, "Sample first task"), "the pages keep the newest good read, which the other thread holds");
  assert.ok(!has(stale, "private partial data"));
  assert.equal(JSON.parse((await get(f, `/app/task/${KEY}`)).body).title, "Sample second title");
  f.writeTasks(tasks("Sample repaired title"));
  const repaired = await events.model(model => !model.stale && has(model, "Sample repaired title"));
  assert.deepEqual(repaired.problems, []);
});

test("T1294: a read with the same content and a new time sends no second model, only a small read event; a new page gets the model with the current time at once", async t => {
  const T0 = "2026-11-29T10:00:00.000Z", T1 = "2026-11-29T10:07:00.000Z", T2 = "2026-11-29T10:09:00.000Z";
  let now = T0;
  const f = await boardWithTaskEvents(t, { clock: () => now }), events = stream(f); t.after(() => events.close());
  assert.equal((await events.model(model => has(model, "Sample first task"))).at, T0);
  now = T1;
  f.writeTasks();
  const read = await events.find(frame => frame.event === "read");
  assert.deepEqual(read.data, { at: T1 }, "the read event carries the time of the new read");
  assert.ok(read.bytes < 80, `the read event is small: ${read.bytes} bytes`);
  assert.equal(events.models().length, 1, "the read with the same content sent no second model");
  const fresh = stream(f); t.after(() => fresh.close());
  const first = await fresh.find(frame => frame.event !== "app");
  assert.deepEqual([first.event, first.data.at], ["model", T1], "a new page gets the model with the time of the last read, in one event");
  now = T2;
  f.writeTasks(tasks("Sample changed title"));
  const changed = await events.model(model => has(model, "Sample changed title"));
  assert.equal(changed.at, T2, "a new model carries its own read time");
  assert.deepEqual(events.frames.filter(frame => frame.event === "read").map(frame => frame.data.at), [T1], "no read event repeats the time that a model event carried");
});

test("T1294: a page that reads its stream slowly gets the newest model and read time when it catches up, not a read time for an older model", async t => {
  let now = "2026-11-29T10:00:00.000Z";
  const keptBlocked = "the server keeps the blocked page for 1 hour here, not 30 s: it stays paused while 9 reads end, which took 17 s to 76 s on a busy Mac (F-T1294-2, F-T1294-4), and the test's own 30 s guards end the test first";
  const f = await boardWithTaskEvents(t, { clock: () => now, blockedFor: 3_600_000 });
  const events = stream(f); t.after(() => events.close());
  await events.model(model => has(model, "Sample first task"));
  const slow = { page: pageStream() };
  const req = request({ host: "127.0.0.1", port: f.port, path: "/app/events", agent: false, headers: { Host: `127.0.0.1:${f.port}` } }, incoming => { slow.incoming = incoming; incoming.pause(); });
  req.on("error", () => {}); req.end(); t.after(() => req.destroy());
  await until(() => slow.incoming, "the slow page is connected");
  const wide = i => `Sample wide title ${i} ${"x".repeat(600_000)}`;
  for (let i = 1; i <= 8; i++) {
    now = `2026-11-29T10:0${i}:00.000Z`;
    f.writeTasks(tasks(wide(i)));
    await events.model(model => has(model, `Sample wide title ${i} `));
  }
  now = "2026-11-29T10:30:00.000Z";
  f.writeTasks();
  await events.find(frame => frame.event === "read" && frame.data.at === now);
  slow.incoming.setEncoding("utf8");
  slow.incoming.on("data", chunk => { slow.page.push(chunk); slow.model = slow.page.model; });
  slow.incoming.resume();
  await until(() => slow.model && has(slow.model, "Sample wide title 8 ") && slow.model.at === now, `the slow page holds the newest model with the newest read time (${keptBlocked})`);
});

test("T1215 (C7): when the answering thread stops, the request that it held gets 'reading again'; the pages answer after the next read, and a new thread reads the next change", async t => {
  const holds = newHolds(), f = await boardWithTaskEvents(t, { holds }), events = stream(f); t.after(() => events.close());
  await events.model(model => has(model, "Sample first task"));
  Atomics.store(holds, 2, 1);
  const stopped = await get(f, `/app/task/${KEY}`);
  assert.deepEqual([stopped.status, stopped.body], [503, READING_AGAIN]);
  await until(async () => (await get(f, `/app/task/${KEY}`)).status === 200, "the task page answers again");
  f.writeTasks(tasks("Sample title after the stop"));
  await events.model(model => has(model, "Sample title after the stop"));
  f.writeTasks(tasks("Sample second title after the stop"));
  await events.model(model => has(model, "Sample second title after the stop"));
  assert.equal(JSON.parse((await get(f, `/app/task/${KEY}`)).body).title, "Sample second title after the stop", "both threads answer and read again");
});

test("T1215: when the reading thread stops, the pages still answer from the last read, and a new thread reads the change", async t => {
  const holds = newHolds(), f = await boardWithTaskEvents(t, { holds }), events = stream(f); t.after(() => events.close());
  await events.model(model => has(model, "Sample first task"));
  Atomics.store(holds, 3, 1); Atomics.store(holds, 0, 1);
  f.writeTasks(tasks("Sample title after the reader stopped"));
  await readHeld(holds);
  assert.equal(Atomics.load(holds, 3), 0, "the reading thread stopped at the start of its read, and the new thread reads now");
  const during = await get(f, `/app/task/${KEY}`);
  assert.deepEqual([during.status, JSON.parse(during.body).title], [200, "Sample first task"]);
  release(holds);
  await events.model(model => has(model, "Sample title after the reader stopped"));
});

test("T1215 (C8): the threads in one thread and in worker threads give the same answers", async t => {
  const clock = () => "2026-11-14T12:00:00.000Z", dir = tempDir("sage-board-threads-same-", t), root = join(dir, "source");
  const paths = [`/app/task/${KEY}`, `/app/gate/${GATE}`, "/app/stats", "/app/stats?project=project-abcdef", `/api/actions/R1?logbook=${LOGBOOK}`, `/app/task/${Buffer.from(`${LOGBOOK}/T9`).toString("base64url")}`];
  const answers = async options => {
    const f = await board(t, { root, clock, ...options }), events = stream(f);
    try {
      const model = await events.model();
      return [model, ...await Promise.all(paths.map(async path => { const reply = await get(f, path); return [path, reply.status, reply.headers["content-type"], reply.body]; }))];
    } finally { events.close(); await f.server.close(); }
  };
  const workers = await answers({}), one = await answers({ duringRead: () => {} });
  assert.deepEqual(workers.slice(1).map(([path, status]) => [path, status]), paths.map((path, i) => [path, i === 5 ? 404 : 200]), "each kind of answer is there");
  assert.deepEqual(one, workers);
});

test("T1215 (C4): an answer from a thread is exactly its JSON, also a small one that Node would cut from its shared pool", async t => {
  const f = await board(t);
  for (const path of ["/app/stats?project=project-abcdef", `/api/actions/R1?logbook=${LOGBOOK}`, `/app/task/${KEY}`, `/app/gate/${GATE}`]) {
    const reply = await get(f, path);
    assert.equal(reply.status, 200, path);
    assert.equal(Number(reply.headers["content-length"]), reply.bytes, path);
    assert.equal(reply.bytes, Buffer.byteLength(JSON.stringify(JSON.parse(reply.body))), `${path}: the body is its JSON and nothing more`);
  }
});

test("T1215 (C2): the light thread alone keeps the activity map: light reads go on during a full read, and the read's end keeps the newer action, in order", async t => {
  const holds = newHolds(), f = await boardWithTaskEvents(t, { holds, lightEvery: 50, logbook: { running: true } }), events = stream(f); t.after(() => events.close());
  const file = join(f.project, "actions", "R1.jsonl"), run = `${LOGBOOK}/R1`, slot = join(f.root, ".hooks", "slots", "slot-1");
  const nowOf = () => events.frames.filter(frame => frame.event === "activity" && frame.data[run]).map(frame => frame.data[run].now?.call ?? null);
  await events.model(model => has(model, "Sample first task"));
  await events.find(frame => frame.event === "activity" && frame.data[run]?.now?.call === "00000001");
  Atomics.store(holds, 0, 1);
  f.writeTasks(tasks("Sample title of the held read"));
  await readHeld(holds);
  appendFileSync(file, action(2));
  f.notify(join(f.project, "actions"), "change", "R1.jsonl");
  const renewed = new Date(); utimesSync(slot, renewed, renewed);
  f.notify(join(f.root, ".hooks", "slots"), "change", "slot-1");
  await events.find(frame => frame.event === "activity" && frame.data[run]?.now?.call === "00000002");
  release(holds);
  await events.model(model => has(model, "Sample title of the held read"));
  appendFileSync(file, action(3));
  f.notify(join(f.project, "actions"), "change", "R1.jsonl");
  await events.find(frame => frame.event === "activity" && frame.data[run]?.now?.call === "00000003");
  const later = stream(f); t.after(() => later.close());
  await later.model();
  const seed = await later.find(frame => frame.event === "activity");
  assert.equal(seed.data[run].now.call, "00000003", "a new stream gets the newest action, not one from before the read");
  const calls = nowOf().filter(Boolean);
  assert.deepEqual(calls, [...calls].sort(), `the actions came in order: ${calls.join(", ")}`);
});

test("T1215 (C6, F-T1215-3, F-T1215-8): a light read runs on its own thread, so a task page answers while one waits; the watch plan of a light read that walks (for a new activity folder, T1322), older than the next read's, removes no watcher", async t => {
  const original = fs.watch, closed = [], watched = [];
  fs.watch = (path, ...rest) => {
    const watcher = original(path, ...rest), close = watcher.close.bind(watcher);
    watched.push(String(path)); watcher.close = () => { closed.push(String(path)); return close(); };
    return watcher;
  };
  syncBuiltinESMExports();
  t.after(() => { fs.watch = original; syncBuiltinESMExports(); });
  const holds = new Int32Array(new SharedArrayBuffer(20));
  const f = await controlledWatches(options => board(t, { ...options, holds, lightEvery: 50, logbook: { running: true } })), events = stream(f);
  t.after(() => { events.close(); Atomics.store(holds, 4, 0); Atomics.notify(holds, 4); });
  const run = `${LOGBOOK}/R1`, slot = join(f.root, ".hooks", "slots", "slot-1"), reports = join(f.project, "reports");
  await events.model(model => has(model, "Sample first task"));
  Atomics.store(holds, 4, 1);
  mkdirSync(join(f.root, ".hooks", "helpers"));
  const renewed = new Date(); utimesSync(slot, renewed, renewed);
  f.notify(join(f.root, ".hooks"), "rename", "helpers");
  f.notify(join(f.root, ".hooks", "slots"), "change", "slot-1");
  await readHeld(holds);
  const during = await get(f, `/app/task/${KEY}`);
  assert.deepEqual([during.status, JSON.parse(during.body).title], [200, "Sample first task"], "the light read waits after its folder walk, and the task page does not wait for it");
  mkdirSync(reports);
  f.notify(f.project, "rename", "reports");
  await until(() => watched.includes(reports), "the next read's plan, which has the new folder, sets its watcher");
  Atomics.store(holds, 4, 0); Atomics.notify(holds, 4);
  await events.find(frame => frame.event === "activity" && frame.data[run]?.activity === lstatSync(slot).mtimeMs);
  assert.deepEqual(closed.filter(path => path === reports), [], "the light read walked the folders first, so its plan is older, and the board keeps the newer one");
});

test("T1215 (F-T1215-12): after 3 stops in 5 minutes the stream gets the banner, and the task page still answers again after the next read", async t => {
  const holds = newHolds(), f = await board(t, { holds }), events = stream(f); t.after(() => events.close());
  await events.model(model => has(model, "Sample first task"));
  for (let stop = 1; stop <= 3; stop++) {
    Atomics.store(holds, 2, 1);
    assert.deepEqual((await get(f, `/app/task/${KEY}`)).body, READING_AGAIN, `stop ${stop}`);
    await until(async () => (await get(f, `/app/task/${KEY}`)).status === 200, `the task page answers again after stop ${stop}`);
  }
  const banner = await events.find(frame => frame.event === "notice");
  assert.equal(typeof banner.data.text, "string");
  assert.equal(JSON.parse((await get(f, `/app/task/${KEY}`)).body).title, "Sample first task", "the other thread read, and it answers while the stopped one waits 30 s");
});

test("T1537 (F-T1537-1), T1534 (F-T1534-5): close() frees the port at once while a full read and a light read are held in their threads; it cuts no thread off, and after the hold each thread stops with no further logbook read", async t => {
  const holds = new Int32Array(new SharedArrayBuffer(20));
  const f = await controlledWatches(options => board(t, { ...options, holds, lightEvery: 50, logbook: { running: true } })), events = stream(f); t.after(() => events.close());
  await events.model(model => has(model, "Sample first task"));
  const second = join(f.root, "second-abcdef");
  cpSync(f.project, second, { recursive: true });
  Atomics.store(holds, 0, 1);
  writeFileSync(join(f.project, "tasks.tsv"), tasks("Sample title of the held read"));
  f.notify(f.project, "change", "tasks.tsv");
  await readHeld(holds);
  Atomics.store(holds, 4, 1);
  mkdirSync(join(f.root, ".hooks", "helpers"));
  f.notify(join(f.root, ".hooks"), "rename", "helpers");
  await readHeld(holds, 2);
  let closed = false;
  const closing = f.server.close().then(() => { closed = true; });
  await assert.rejects(get(f, "/", { method: "HEAD" }), { code: "ECONNREFUSED" }, "the port is free while both reads are still held");
  const next = quietBoard({ sources: [{ id: "sample", path: f.root }], port: f.port, app: APP }, { probe: null });
  t.after(() => next.close());
  await next.start();
  assert.equal((await get(f, "/app/")).status, 200, "a new board serves the same port while the old one still ends");
  assert.equal(closed, false, "close() waits for the held threads: it cuts none off");
  assert.equal(Atomics.load(holds, 1), 2);
  await until(() => Atomics.notify(holds, 4) === 1, "the held light read wakes");
  await until(() => Atomics.notify(holds, 0) === 1, "the held read wakes with its hold still set");
  await within(closing, "close()");
  assert.equal(Atomics.load(holds, 1), 2, "the thread stopped before the second logbook: a read of it would reach the hold again");
  assert.equal((await get(f, "/app/")).status, 200, "the new board still answers after the old one ended");
});

test("T1215 (C5): close() stops the threads, so a process whose board closed ends by itself", t => {
  const dir = tempDir("sage-board-threads-close-", t), root = join(dir, "source");
  writeLogbook(root);
  const child = spawnSync(process.execPath, [fileURLToPath(new URL("./fixtures/board-close.mjs", import.meta.url)), root], { encoding: "utf8", timeout: 60_000, env: { ...process.env } });
  assert.deepEqual([child.status, child.signal, child.stdout], [0, null, "closed\n"], child.stderr);
});
