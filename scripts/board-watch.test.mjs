import "./test-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs, { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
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
