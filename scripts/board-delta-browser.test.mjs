import "./test-env.mjs";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { requireBrowser } from "./browser-prerequisite.mjs";
import { createBoardServer, loadBoardApp } from "../plugins/sage/board/server.mjs";
import { writeTasksLogbook } from "./fixtures/board-app.mjs";
import { boardCommandPort } from "./fixtures/board-port.mjs";
import { quietBoard } from "./fixtures/quiet-board.mjs";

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

async function openPage(t, origin, now) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "dark", reducedMotion: "reduce" });
  t.after(() => context.close());
  await context.route("**/*", route => /^http:\/\/127\.0\.0\.1:\d+\//.test(route.request().url()) ? route.continue() : route.abort());
  await context.addInitScript(() => {
    const Stream = window.EventSource;
    window.boardFrames = [];
    window.EventSource = class extends Stream {
      constructor(...args) { super(...args); for (const type of ["model", "delta"]) this.addEventListener(type, () => window.boardFrames.push(type)); }
    };
  });
  const page = await context.newPage(), problems = [];
  page.on("pageerror", error => problems.push(String(error)));
  t.after(() => assert.deepEqual(problems, [], "no script error on the page"));
  await page.clock.setFixedTime(now);
  await page.goto(`${origin}/app/`);
  await page.locator("main h1", { hasText: "All projects" }).waitFor();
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

test("T1296: a page that applies the board's deltas ends with the same screen as a page that loads the whole model", async t => {
  const dir = mkdtempSync(join(tmpdir(), "sage-board-delta-browser-")), logbooks = join(dir, "logbooks"), saved = process.env.SAGE_WORKTREES, now = new Date();
  process.env.SAGE_WORKTREES = join(dir, "worktrees");
  mkdirSync(logbooks, { recursive: true });
  writeTasksLogbook(logbooks, join(dir, "worktrees"), now.toISOString(), { agents: true, about: true });
  const project = join(logbooks, "sample-app-abc123");
  const server = quietBoard({ sources: [{ id: "shared", path: logbooks, label: "Shared" }], port: await boardCommandPort(), app: APP }, { create: createBoardServer });
  const { port } = await server.start();
  await server.ready();
  t.after(async () => { await server.close(); if (saved === undefined) delete process.env.SAGE_WORKTREES; else process.env.SAGE_WORKTREES = saved; rmSync(dir, { recursive: true, force: true }); });
  const origin = `http://127.0.0.1:${port}`, live = await openPage(t, origin, now);
  const changes = [
    ["Sample chief records, renamed", "#tasks", () => editTable(project, "tasks", rows => rows.map(row => row.id === "T2" ? { ...row, title: "Sample chief records, renamed" } : row))],
    ["Sample task added later", "#tasks", () => editTable(project, "tasks", rows => [...rows, { ...rows.find(row => row.id === "T30"), id: "T77", title: "Sample task added later", priority: "P0" }])],
    ["Sample question asked later?", "", () => editTable(project, "gates", rows => [...rows, { ...rows.find(row => row.id === "G5"), id: "G77", task: "T77", question: "Sample question asked later?", answer: "", at: new Date(now - 60_000).toISOString() }])],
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
