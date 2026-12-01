import "./test-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs, { mkdtempSync, mkdirSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, sep } from "node:path";
import { quietBoard } from "./fixtures/quiet-board.mjs";
import { boardCommandPort } from "./fixtures/board-port.mjs";

const TABLES = {
  tasks: "id title size risk route state branch pr round keys",
  runs: "id task role round candidate branch status tokens report started ended",
  findings: "task key round source severity summary triage reason status",
  ledger: "task pr sha kind cycle run at",
  gates: "id task question options recommendation default answer at",
  decisions: "at task decision why",
};
const sheet = (columns, ...rows) => `${[columns.split(" "), ...rows].map(cells => cells.join("\t")).join("\n")}\n`;

function logbook(path, { now }) {
  mkdirSync(path, { recursive: true });
  for (const [name, columns] of Object.entries(TABLES)) writeFileSync(join(path, `${name}.tsv`), sheet(columns));
  writeFileSync(join(path, "tasks.tsv"), sheet(TABLES.tasks, ["T1", "Sample watched task", "small", "", "build", "building", "", "", "0", ""]));
  writeFileSync(join(path, "runs.tsv"), sheet(TABLES.runs,
    ["R1", "T1", "implementer", "0", "", "", "failed", "", "", now, now],
    ["R2", "T1", "arena-judge", "0", "", "", "done", "", "", now, now]));
  writeFileSync(join(path, "chiefs.tsv"), sheet("id provider native at", ["C1", "claude", "sample-native", now]));
  mkdirSync(join(path, "live")); writeFileSync(join(path, "live", "C1.json"), JSON.stringify({ at: now }));
  writeFileSync(join(path, "chief-names.json"), "{}");
  writeFileSync(join(path, "observations.json"), JSON.stringify({ version: 1, records: [] }));
  writeFileSync(join(path, "config.json"), "{}");
  mkdirSync(join(path, "kept")); writeFileSync(join(path, "kept", "R1.json"), JSON.stringify({ task: "T1", run: "R1", text: "STATUS done\nRESULT FAIL sample\n" }));
  mkdirSync(join(path, "reports")); writeFileSync(join(path, "reports", "R2.md"), "STATUS done\nRESULT sample\n");
  mkdirSync(join(path, "briefs")); mkdirSync(join(path, ".lock"));
}

test("T1293: a change to each file that the board reader reads starts a refresh; lock, temporary, status.md and other files beside the roots do not", async t => {
  const dir = mkdtempSync(join(tmpdir(), "sage-board-watch-")), now = new Date().toISOString();
  const root = join(dir, "source"), book = join(root, "project-abcdef"), shared = join(dir, "shared"), sharedBook = join(shared, "shared-abcdef");
  logbook(book, { now }); logbook(sharedBook, { now });
  writeFileSync(join(root, "config.json"), "{}"); mkdirSync(join(shared, "moves"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const real = { watch: fs.watch, openSync: fs.openSync, readFileSync: fs.readFileSync }, callbacks = new Map(), opened = new Set();
  fs.watch = (path, callback) => { callbacks.set(String(path), callback); return Object.assign(new EventEmitter(), { close() {} }); };
  fs.openSync = (path, ...rest) => { opened.add(String(path)); return real.openSync(path, ...rest); };
  fs.readFileSync = (path, ...rest) => { if (typeof path === "string") opened.add(path); return real.readFileSync(path, ...rest); };
  syncBuiltinESMExports();
  t.after(() => { Object.assign(fs, real); syncBuiltinESMExports(); });

  let reads = 0;
  const server = quietBoard({ sources: [{ id: "sample", path: root }, { id: "shared", path: shared }], port: await boardCommandPort(), duringRead: () => { reads++; } }, { probe: null });
  t.after(() => server.close());
  await server.start();
  await server.ready();
  const refreshes = async (file, event) => {
    const callback = callbacks.get(dirname(file));
    if (!callback) return false;
    const before = reads;
    callback(event, basename(file));
    await server.idle();
    return reads > before;
  };
  const refreshed = async files => { const found = []; for (const file of files) for (const event of ["change", "rename"]) if (await refreshes(file, event)) { found.push(`${event} ${file.slice(dir.length + 1)}`); break; } return found; };
  const missed = async files => { const found = []; for (const file of files) for (const event of ["change", "rename"]) if (!await refreshes(file, event)) found.push(`${event} ${file.slice(dir.length + 1)}`); return found; };

  const inside = path => path.startsWith(dir + sep), seen = [...opened].filter(inside);
  for (const file of ["tasks.tsv", "chiefs.tsv", join("live", "C1.json"), "chief-names.json", join("kept", "R1.json"), join("reports", "R2.md")]) assert.ok(seen.includes(join(book, file)), `the board read ${file} of the sample logbook`);
  assert.ok(seen.includes(join(shared, "bindings.tsv")) && seen.includes(join(sharedBook, "sources.tsv")), "the board read the shared root's bindings and a shared logbook's sources");
  const listed = [
    join(root, "config.json"), join(shared, "config.json"), join(shared, "bindings.tsv"), join(shared, "moves", "shared-abcdef.json"), book, sharedBook,
    ...["tasks", "runs", "findings", "ledger", "gates", "decisions", "milestones", "releases", "programs", "chiefs", "sources"].map(name => join(book, `${name}.tsv`)),
    ...["observations.json", "checkout.txt", "config.json", "chief-names.json", "moved.json", "designs", "live", "kept", "reports"].map(name => join(book, name)),
    join(book, "live", "C1.json"), join(book, "kept", "R1.json"), join(book, "reports", "R2.md"),
  ];
  assert.deepEqual(await missed([...new Set([...listed, ...seen])]), [], "each file that the reader opens or lists, and each name that it checks, starts a refresh");

  const noise = [
    ...[".lock", ".lock.7cabcde7-cd37-49c2-b2ff-06b322997962", "tasks.tsv.75921", "findings.tsv.39679", "status.md", "status.md.75921", "review-pending.json"].map(name => join(book, name)),
    join(book, ".lock", "35770c73-c9f4-4ba2-954c-9f3cb724a7b0.json"), join(book, "briefs", "R1.md"), join(book, "briefs", ".R1-31c666c2-106d-4207-9ff4-2495f328a53d.tmp"),
    join(book, "kept", "R1.usage.json"), join(book, "kept", ".kept-31c666c2-106d-4207-9ff4-2495f328a53d"), join(book, "live", ".C1.json.tmp"),
    join(root, "board.json"), join(root, "projects.made"), join(dir, ".claude.json"), join(dir, ".claude.json.lock"), join(dir, ".claude.json.tmp.26027.38156ec386b3"), join(dir, "state_5.sqlite-wal"),
  ];
  assert.deepEqual(await refreshed(noise), [], "a lock, a temporary file, status.md, a brief and a file beside the roots start no refresh");
  assert.deepEqual(await missed([root, shared]), [], "a change of a root's own name in its parent folder still starts a refresh");
});

test("T1322: a hook note, an action line or a slot renewal walks no folder; a folder that comes, goes, moves or is replaced is watched, also when the new folder has the old inode number (Linux reuses it at once); the 60 s build heals a missed event, also of a folder that kept its inode number", async t => {
  const dir = mkdtempSync(join(tmpdir(), "sage-board-walk-")), now = new Date().toISOString();
  const root = join(dir, "source"), book = join(root, "project-abcdef"), actions = join(book, "actions"), slots = join(root, ".hooks", "slots");
  logbook(book, { now });
  mkdirSync(actions); writeFileSync(join(actions, "R1.jsonl"), "");
  mkdirSync(join(slots, "slot-1"), { recursive: true });
  for (const mark of ["project-project", "role-sage_qa", "run-R1", "ok"]) writeFileSync(join(slots, "slot-1", mark), "");
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const real = { watch: fs.watch, readdirSync: fs.readdirSync, openSync: fs.openSync, lstatSync: fs.lstatSync }, callbacks = new Map(), listed = new Map(), opened = new Set(), oldInodeOnThisThread = new Map();
  fs.watch = (path, callback) => { const key = String(path), watcher = Object.assign(new EventEmitter(), { close() { if (callbacks.get(key) === callback) callbacks.delete(key); } }); callbacks.set(key, callback); return watcher; };
  fs.readdirSync = (path, ...rest) => { listed.set(String(path), (listed.get(String(path)) ?? 0) + 1); return real.readdirSync(path, ...rest); };
  fs.openSync = (path, ...rest) => { opened.add(String(path)); return real.openSync(path, ...rest); };
  fs.lstatSync = (path, ...rest) => { const stat = real.lstatSync(path, ...rest); return stat && oldInodeOnThisThread.has(String(path)) ? Object.assign(stat, oldInodeOnThisThread.get(String(path))) : stat; };
  syncBuiltinESMExports();
  t.after(() => { Object.assign(fs, real); syncBuiltinESMExports(); });

  const until = async (what, holds) => { for (const end = Date.now() + 10_000; !holds();) { if (Date.now() > end) assert.fail(`${what} did not happen`); await new Promise(wake => setTimeout(wake, 10)); } };
  const walksSeenAsActionsListings = () => listed.get(actions) ?? 0, lightReads = () => listed.get(slots) ?? 0;
  const tell = (folder, event, name) => { const callback = callbacks.get(folder); assert.ok(callback, `the board watches ${folder.slice(dir.length + 1)}`); callback(event, name); };
  const start = async options => {
    const server = quietBoard({ sources: [{ id: "sample", path: root }], port: await boardCommandPort(), duringRead: () => {}, lightEvery: 20, ...options }, { probe: null });
    t.after(() => server.close());
    await server.start(); await server.ready();
    return server;
  };
  let server = await start();
  for (const folder of [root, book, actions, join(root, ".hooks"), slots, join(slots, "slot-1")]) assert.ok(callbacks.has(folder), `the first walk watches ${folder.slice(dir.length + 1)}`);

  let walked = walksSeenAsActionsListings(), read = lightReads();
  for (const [folder, name] of [[join(slots, "slot-1"), "ok"], [join(slots, "slot-1"), "run-R1"], [actions, "R1.jsonl"]]) {
    writeFileSync(join(folder, name), "");
    for (const event of ["change", "rename"]) tell(folder, event, name);
  }
  await until("the light read of the hook notes", () => lightReads() > read);
  await server.idle();
  assert.equal(walksSeenAsActionsListings(), walked, "a hook note or an action line starts no walk of the folders");

  const slot = join(slots, "slot-1"), slotWatch = callbacks.get(slot);
  read = lightReads();
  for (let renewal = 0; renewal < 3; renewal++) {
    const at = new Date(); utimesSync(slot, at, at);
    tell(slots, "rename", "slot-1"); callbacks.get(slot)?.("change", "slot-1");
  }
  await until("the light read of the renewed slot", () => lightReads() > read);
  await server.idle();
  assert.equal(walksSeenAsActionsListings(), walked, "a slot renewal (the hook's utimes on each tool call, a rename event on macOS) starts no walk of the folders");
  assert.equal(callbacks.get(slot), slotWatch, "a slot renewal keeps the slot's watcher");

  const hooks = join(root, ".hooks"), lock = join(hooks, "slots.lock"), events = join(hooks, "slot-events", "sample-session");
  for (const [folder, name, change] of [[hooks, "slots.lock", () => mkdirSync(lock)], [hooks, "slot-events", () => mkdirSync(events, { recursive: true })], [hooks, "sample-session.json", () => writeFileSync(join(hooks, "sample-session.json"), "{}")]]) {
    change();
    for (const event of ["change", "rename"]) tell(folder, event, name);
  }
  read = lightReads();
  writeFileSync(join(slots, "slot-1", "ok"), "");
  tell(join(slots, "slot-1"), "change", "ok");
  await until("the next light read, which would carry a walk that these events asked for", () => lightReads() > read);
  await server.idle();
  assert.equal(walksSeenAsActionsListings(), walked, "the hook's lock, its slot events and its session files are not hook notes: they start no walk");
  assert.deepEqual([lock, join(hooks, "slot-events"), events].filter(path => callbacks.has(path)), [], "the board does not watch the hook's folders that it does not read");

  const folderEvent = async (what, change, folder, names, watched, gone = []) => {
    const before = new Map(callbacks);
    walked = walksSeenAsActionsListings();
    change();
    for (const name of names) tell(folder, "rename", name);
    await until(`${what}, with a walk of the folders,`, () => walksSeenAsActionsListings() > walked && watched.every(path => callbacks.has(path) && callbacks.get(path) !== before.get(path)) && gone.every(path => !callbacks.has(path)));
    await server.idle();
  };
  await folderEvent("a new agent slot", () => mkdirSync(join(slots, "slot-2")), slots, ["slot-2"], [join(slots, "slot-2")]);
  await folderEvent("a removed agent slot", () => rmSync(join(slots, "slot-2"), { recursive: true }), slots, ["slot-2"], [], [join(slots, "slot-2")]);
  await folderEvent("a renamed agent slot", () => renameSync(join(slots, "slot-1"), join(slots, "slot-3")), slots, ["slot-1", "slot-3"], [join(slots, "slot-3")], [join(slots, "slot-1")]);
  const helpers = join(root, ".hooks", "helpers");
  await folderEvent("a new helpers folder", () => mkdirSync(helpers), join(root, ".hooks"), ["helpers"], [helpers]);
  const replaceAsLinuxDoes = path => () => { const { dev, ino } = real.lstatSync(path); rmSync(path, { recursive: true }); mkdirSync(path); oldInodeOnThisThread.set(path, { dev, ino }); };
  await folderEvent("a replaced actions folder", replaceAsLinuxDoes(actions), book, ["actions"], [actions]);
  await folderEvent("a replaced reports folder", replaceAsLinuxDoes(join(book, "reports")), book, ["reports"], [join(book, "reports")]);
  oldInodeOnThisThread.clear();

  const added = join(root, "project-fedcba");
  await folderEvent("a new logbook", () => { logbook(added, { now }); mkdirSync(join(added, "actions")); }, root, ["project-fedcba"], [added, join(added, "actions")]);
  assert.ok(opened.has(join(added, "tasks.tsv")), "the board read the new logbook's tasks");
  const moved = join(root, "project-a1b2c3");
  await folderEvent("a moved logbook", () => renameSync(added, moved), root, ["project-fedcba", "project-a1b2c3"], [moved, join(moved, "actions")], [added, join(added, "actions")]);
  await folderEvent("a removed logbook", () => rmSync(moved, { recursive: true }), root, ["project-a1b2c3"], [], [moved, join(moved, "actions")]);

  await server.close();
  server = await start({ timeEvery: 200 });
  const missedEvent = join(slots, "slot-4"), actionsWatch = callbacks.get(actions);
  mkdirSync(missedEvent);
  replaceAsLinuxDoes(actions)();
  await until("the safety walk of the full build, at timeEvery, of a folder with no event", () => callbacks.has(missedEvent));
  await until("the safety walk of a folder replaced with its old inode number and no event", () => callbacks.has(actions) && callbacks.get(actions) !== actionsWatch);
});
