import "./test-env.mjs";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { requireBrowser } from "./browser-prerequisite.mjs";
import { createBoardServer, loadBoardApp } from "../plugins/sage/board/server.mjs";
import { writeTasksLogbook } from "./fixtures/board-app.mjs";
import { boardCommandPort } from "./fixtures/board-port.mjs";
import { quietBoard } from "./fixtures/quiet-board.mjs";
import { countRowRenders } from "./fixtures/react-renders.mjs";

const chromium = requireBrowser();
const APP = loadBoardApp(new URL("../plugins/sage/board/app/", import.meta.url).pathname);
const KEY = id => encodeURIComponent(`shared/sample-app-abc123/${id}`);
const SHOTS = process.env.BOARD_SHOTS_DIR ?? null;
const VIEWS = ["", "#project?key=sample-app-abc123", `#milestone?key=${KEY("M1")}`, "#tasks", "#pull-requests"];
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

function editTable(project, name, edit) {
  const file = join(project, `${name}.tsv`), [header, ...lines] = readFileSync(file, "utf8").trimEnd().split("\n"), columns = header.split("\t");
  const rows = edit(lines.map(line => Object.fromEntries(line.split("\t").map((cell, i) => [columns[i], cell]))));
  writeFileSync(`${file}.next`, `${[header, ...rows.map(row => columns.map(column => row[column] ?? "").join("\t"))].join("\n")}\n`);
  renameSync(`${file}.next`, file);
}

async function openPage(t, origin, now, { renders = false, hash = "" } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "dark", reducedMotion: "reduce" });
  t.after(() => context.close());
  await context.route("**/*", route => /^http:\/\/127\.0\.0\.1:\d+\//.test(route.request().url()) ? route.continue() : route.abort());
  if (renders) await context.addInitScript(countRowRenders);
  await context.addInitScript(() => {
    const Stream = window.EventSource;
    window.boardFrames = []; window.boardStreams = []; window.boardFrameCommits = [];
    window.EventSource = class extends Stream {
      constructor(...args) {
        super(...args); window.boardStreams.push(this);
        for (const type of ["model", "delta"]) this.addEventListener(type, event => { window.boardFrames.push(type); window.boardFrameCommits.push(window.boardCommits?.length); window.boardId = event.lastEventId; });
      }
    };
  });
  const page = await context.newPage(), problems = [];
  page.on("pageerror", error => problems.push(String(error)));
  t.after(() => assert.deepEqual(problems, [], "no script error on the page"));
  await page.clock.setFixedTime(now);
  await page.goto(`${origin}/app/${hash}`);
  if (!hash) await page.locator("main [data-level=all] [data-rung]").waitFor();
  return page;
}

const shownText = page => page.evaluate(() => document.body.innerText);
async function sameScreen(a, b, view) {
  for (const page of [a, b]) await page.evaluate(hash => { location.hash = hash; }, view);
  let left, right;
  for (let i = 0; i < 100; i++) {
    [left, right] = [await shownText(a), await shownText(b)];
    if (left === right) break;
    await a.waitForTimeout(100);
  }
  assert.equal(left, right, `the page that applied deltas shows the same screen as a new page at ${view || "all projects"}`);
  if (SHOTS) for (const [page, name] of [[a, "deltas"], [b, "whole"]]) await page.screenshot({ path: join(SHOTS, `${name}-${view.replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "") || "all"}.png`), fullPage: true });
}

async function sampleBoard(t, { port = 0, app = APP } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "sage-board-delta-browser-")), logbooks = join(dir, "logbooks"), saved = process.env.SAGE_WORKTREES, now = new Date();
  process.env.SAGE_WORKTREES = join(dir, "worktrees");
  mkdirSync(logbooks, { recursive: true });
  writeTasksLogbook(logbooks, join(dir, "worktrees"), now.toISOString(), { agents: true, about: true });
  const server = quietBoard({ sources: [{ id: "shared", path: logbooks, label: "Shared" }], port: port || await boardCommandPort(), app }, { create: createBoardServer });
  const address = await server.start();
  await server.ready();
  let closing;
  const close = () => closing ??= server.close().then(() => { if (saved === undefined) delete process.env.SAGE_WORKTREES; else process.env.SAGE_WORKTREES = saved; rmSync(dir, { recursive: true, force: true }); });
  t.after(close);
  return { origin: `http://127.0.0.1:${address.port}`, port: address.port, now, project: join(logbooks, "sample-app-abc123"), server, close };
}

const shownProjects = page => page.locator("main [data-level=all] [data-rung]").waitFor();

test("F-T1310-7, F-T1310-1: a delta that fails after queued deltas leaves the page on its screen, and the page then gets the whole model; no blank page", async t => {
  const board = await sampleBoard(t), page = await openPage(t, board.origin, board.now);
  await page.waitForFunction(() => window.boardId);
  await page.evaluate(start => {
    const stream = window.boardStreams.at(-1), [epoch, n] = window.boardId.split("."), at = Number(n);
    const send = (from, id, minutes) => stream.dispatchEvent(new MessageEvent("delta", { lastEventId: `${epoch}.${id}`,
      data: JSON.stringify({ from, at: new Date(start + minutes * 60_000).toISOString(), set: {}, upsert: {}, remove: {}, order: {}, counts: {} }) }));
    send(at, at + 1, 1);
    send(at + 1, at + 2, 2);
    send(at + 9, at + 10, 3);
  }, board.now.getTime());
  await page.waitForFunction(() => window.boardFrames.filter(type => type === "model").length === 2);
  await shownProjects(page);
  assert.equal(await page.evaluate(() => window.boardStreams.length), 2, "the page opened one new stream, which sent the whole model");
});

test("F-T1310-3: a page that is open across a board update, with an app build that is not the board's, loads the board's page again and shows the board", async t => {
  const first = await sampleBoard(t), page = await openPage(t, first.origin, first.now);
  const dir = mkdtempSync(join(tmpdir(), "sage-board-newer-app-")), newer = "app-SAMPLE01.js";
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const built = new URL("../plugins/sage/board/app/", import.meta.url).pathname, manifest = JSON.parse(readFileSync(join(built, "manifest.json"), "utf8"));
  cpSync(built, dir, { recursive: true });
  renameSync(join(dir, manifest.script), join(dir, newer));
  writeFileSync(join(dir, "manifest.json"), JSON.stringify({ ...manifest, script: newer }));
  await first.close();
  const second = await sampleBoard(t, { port: first.port, app: loadBoardApp(dir) });
  assert.equal(second.origin, first.origin, "the updated board has the same address");
  await page.waitForFunction(name => document.querySelector('script[type="module"]')?.getAttribute("src") === `/app/${name}`, newer, { timeout: 30_000 });
  await shownProjects(page);
});

test("F-T1310-3: a stream that names no app build, as an older board's stream, makes the page load the board's page again", async t => {
  const board = await sampleBoard(t), page = await openPage(t, board.origin, board.now);
  await page.waitForFunction(() => window.boardId);
  await page.evaluate(() => {
    window.beforeReload = true;
    const stream = window.boardStreams.at(-1);
    stream.dispatchEvent(new Event("open"));
    stream.dispatchEvent(new MessageEvent("model", { data: JSON.stringify({ at: new Date().toISOString() }), lastEventId: "" }));
  });
  await page.waitForFunction(() => window.beforeReload === undefined && window.boardId);
  await shownProjects(page);
});

test("T1296: a page that applies the board's deltas ends with the same screen as a page that loads the whole model", async t => {
  const { origin, now, project, server } = await sampleBoard(t), live = await openPage(t, origin, now);
  const changes = [
    ["Sample chief records, renamed", "#tasks", () => editTable(project, "tasks", rows => rows.map(row => row.id === "T2" ? { ...row, title: "Sample chief records, renamed" } : row))],
    ["Sample task added later", "#tasks", () => editTable(project, "tasks", rows => [...rows, { ...rows.find(row => row.id === "T30"), id: "T77", title: "Sample task added later", priority: "P0" }])],
    ["Sample question asked later?", "#project?key=sample-app-abc123", () => editTable(project, "gates", rows => [...rows, { ...rows.find(row => row.id === "G5"), id: "G77", task: "T77", question: "Sample question asked later?", answer: "", at: new Date(now - 60_000).toISOString() }])],
    [null, "#tasks", () => editTable(project, "tasks", rows => rows.map(row => row.id === "T40" ? { ...row, state: "merged" } : row))],
  ];
  for (const [text, view, change] of changes) {
    await live.evaluate(hash => { location.hash = hash; }, view);
    const seen = await live.evaluate(() => window.boardFrames.length);
    change();
    await live.waitForFunction(count => window.boardFrames.length > count, seen);
    if (text) await live.getByText(text).first().waitFor();
  }
  await server.idle();
  const loaded = await openPage(t, origin, now);
  for (const view of VIEWS) await sameScreen(live, loaded, view);
  const frames = await live.evaluate(() => window.boardFrames);
  assert.deepEqual([frames[0], frames.filter(type => type === "model").length], ["model", 1], `one whole model, then deltas: ${frames}`);
  assert.ok(frames.filter(type => type === "delta").length >= changes.length, `each change reached the page as a delta: ${frames}`);
});

const commits = page => page.evaluate(() => window.boardCommits.length);
const renderedSince = (page, from) => page.evaluate(n => window.boardCommits.slice(n).flatMap(commit => commit.rendered), from);
const sameRecords = page => page.evaluate(() => { window.recordsBefore = window.boardRecords; });
const keptRecords = page => page.evaluate(() => [...window.boardRecords].filter(([id, record]) => window.recordsBefore.get(id) === record).map(([id]) => id));
const nextFrame = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));

test("T1298: a change of one task draws again only that task's row, and every other row keeps its record object", async t => {
  const { origin, now, project, server } = await sampleBoard(t), page = await openPage(t, origin, now, { renders: true });
  for (const [view, id, title] of [["#project?key=sample-app-abc123", "T4", "Renamed queue two"], ["#tasks", "T4", "Renamed queue three"]]) {
    const where = view, changed = `task shared/sample-app-abc123/${id}`;
    await page.evaluate(hash => { location.hash = hash; }, view);
    await page.locator(`[data-task="shared/sample-app-abc123/${id}"]`).first().waitFor();
    await server.idle(); await nextFrame(page);
    const before = await commits(page), rows = await page.evaluate(() => [...window.boardRecords.keys()]), frames = await page.evaluate(() => window.boardFrames.length);
    assert.ok(rows.includes(changed) && rows.length > 5, `${where} shows ${id} among its rows: ${rows}`);
    await sameRecords(page);
    editTable(project, "tasks", list => list.map(row => row.id === id ? { ...row, title } : row));
    await page.waitForFunction(count => window.boardFrames.length > count, frames);
    await page.getByText(title).first().waitFor();
    await server.idle(); await nextFrame(page);
    assert.deepEqual([...new Set(await renderedSince(page, before))], [changed], `at ${where}, the update drew again ${id}'s row alone`);
    assert.deepEqual(await keptRecords(page), rows.filter(row => row !== changed), `at ${where}, each row but ${id}'s shows the same record object`);
  }
});

test("T1298: a read with no change, a delta that changes no shown record, and a whole model after a bad delta draw no row again, and each row keeps its record object", async t => {
  const { origin, now } = await sampleBoard(t), page = await openPage(t, origin, now, { renders: true, hash: "#project?key=sample-app-abc123" });
  await page.waitForFunction(() => window.boardId);
  await nextFrame(page);
  const before = await commits(page), rows = await page.evaluate(() => [...window.boardRecords.keys()]);
  assert.ok(rows.length > 5, `the page shows rows: ${rows}`);
  await sameRecords(page);
  await page.evaluate(start => {
    const stream = window.boardStreams.at(-1), [epoch, n] = window.boardId.split("."), at = Number(n);
    const delta = (from, id, minutes) => stream.dispatchEvent(new MessageEvent("delta", { lastEventId: `${epoch}.${id}`,
      data: JSON.stringify({ from, at: new Date(start + minutes * 60_000).toISOString(), set: {}, upsert: {}, remove: {}, order: {}, counts: {} }) }));
    stream.dispatchEvent(new MessageEvent("read", { data: JSON.stringify({ at: new Date(start + 60_000).toISOString() }) }));
    delta(at, at + 1, 2);
    delta(at + 9, at + 10, 3);
  }, now.getTime());
  await page.waitForFunction(() => window.boardFrames.filter(type => type === "model").length === 2);
  await page.waitForFunction(() => window.boardCommits.length > window.boardFrameCommits.at(-1));
  await page.locator("main [data-level=project]").waitFor(); await nextFrame(page);
  assert.equal(await page.evaluate(() => window.boardStreams.length), 2, "the bad delta made the page open a new stream, which sent the whole model");
  assert.deepEqual(await renderedSince(page, before), [], "no row drew again");
  assert.deepEqual(await keptRecords(page), rows, "each row shows the same record object, also after the whole model");
});
