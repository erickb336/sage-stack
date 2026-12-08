import "./test-env.mjs";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { requireBrowser } from "./browser-prerequisite.mjs";
import { createBoardServer, loadBoardApp } from "../plugins/sage/board/server.mjs";
import { writeFrontState } from "./fixtures/board-front.mjs";
import { boardCommandPort } from "./fixtures/board-port.mjs";
import { quietBoard } from "./fixtures/quiet-board.mjs";
import { countRowRenders } from "./fixtures/react-renders.mjs";

const chromium = requireBrowser();
const APP = loadBoardApp(new URL("../plugins/sage/board/app/", import.meta.url).pathname);
const SHOTS = process.env.BOARD_SHOTS_DIR ?? null;
const WHAT = "What is this? sage runs AI agents on code projects. In each project a chief (an AI session) plans the tasks, agents build and review them, and you answer questions and approve merges.";
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function board(t, state) {
  const dir = mkdtempSync(join(tmpdir(), "sage-board-front-")), logbooks = join(dir, "logbooks"), saved = process.env.SAGE_WORKTREES, now = new Date();
  process.env.SAGE_WORKTREES = join(dir, "worktrees");
  const books = writeFrontState(logbooks, now.toISOString(), state);
  const server = quietBoard({ sources: [{ id: "shared", path: logbooks, label: "Shared" }], port: await boardCommandPort(), app: APP }, { create: createBoardServer });
  const { port } = await server.start();
  await server.ready();
  t.after(async () => { await server.close(); if (saved === undefined) delete process.env.SAGE_WORKTREES; else process.env.SAGE_WORKTREES = saved; rmSync(dir, { recursive: true, force: true }); });
  return { origin: `http://127.0.0.1:${port}`, now, books, server };
}

async function open(t, origin, { width = 1440, theme = "dark", now, renders = false, hold = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: theme, reducedMotion: "reduce" });
  t.after(() => context.close());
  await context.route("**/*", route => /^http:\/\/127\.0\.0\.1:\d+\//.test(route.request().url()) ? route.continue() : route.abort());
  if (hold) await context.route(`${origin}/app/events`, () => {});
  await context.addInitScript(value => localStorage.setItem("board-theme", value), theme);
  if (renders) await context.addInitScript(countRowRenders);
  await context.addInitScript(() => {
    const Stream = window.EventSource;
    window.boardFrames = [];
    window.EventSource = class extends Stream {
      constructor(...args) {
        super(...args);
        for (const type of ["model", "delta"]) this.addEventListener(type, event => { window.boardFrames.push(type); window.boardId = event.lastEventId; });
        window.boardSend = (type, data) => {
          const [epoch, n] = window.boardId.split("."), at = Number(n);
          this.dispatchEvent(new MessageEvent(type, type === "delta" ? { lastEventId: `${epoch}.${at + 1}`, data: JSON.stringify({ from: at, at: new Date().toISOString(), ...data }) } : { data: JSON.stringify(data) }));
        };
      }
    };
  });
  const page = await context.newPage(), problems = [];
  page.on("pageerror", error => problems.push(String(error)));
  t.after(() => assert.deepEqual(problems, [], "no script error on the page"));
  if (now) await page.clock.setFixedTime(now);
  await page.goto(`${origin}/app/`);
  await page.locator(`main [data-level=all] [data-rung${hold ? "=reading" : ""}]`).waitFor();
  return page;
}

const front = page => page.locator("main [data-level=all]");
const said = async page => ({ rung: await front(page).locator("[data-rung]").getAttribute("data-rung"), label: await front(page).locator(".lbl2").textContent(), say: await front(page).locator("h1").textContent() });
const table = page => front(page).locator("[data-part=projects] > a.lv-prow").evaluateAll(rows => rows.map(row => [...row.children].slice(0, 4).map(cell => cell.innerText.replace(/\s+/g, " ").trim())));
const then = page => front(page).locator(".lv-then").textContent();

async function shots(t, origin, state, now, ready = async () => {}) {
  for (const theme of ["light", "dark"]) for (const width of [1440, 390]) {
    const page = await open(t, origin, { width, theme, now, hold: state === "loading" });
    await ready(page);
    const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(pageWidth <= width, `${state} at ${width} px in ${theme}: nothing is wider than the screen (${pageWidth} px)`);
    if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: join(SHOTS, `${state}-${theme}-${width}.png`), fullPage: true }); }
    await page.context().close();
  }
}

test("T1395 question: the oldest question takes the big sentence with its choices, the Then line counts the rest, and each project has one row in the four columns", async t => {
  const { origin, now } = await board(t, "question"), page = await open(t, origin, { now });
  assert.equal(await front(page).locator(".lv-what").textContent(), WHAT, "Q3: the What is this? line always shows");
  assert.deepEqual(await said(page), { rung: "question", label: "?Needs you · 1 of 2", say: "sample-shop asks: Can a viewer copy a shared list into their own lists?" });
  assert.match(await front(page).locator(".ctx").textContent(), /^The task Sample sync design waits for this answer\. The chief recommends A: yes, as a new private list\. Asked 3 h ago\.$/);
  assert.deepEqual(await front(page).locator("[data-part=needs] button[data-option]").allTextContents(), ["A: yes, as a new private list (recommended)", "B: no"], "the recommended choice first, as the one main button");
  assert.equal(await front(page).locator("[data-part=needs] .btn.primary").textContent(), "A: yes, as a new private list (recommended)");
  assert.equal(await front(page).locator("[data-part=needs] button[data-option]").first().isDisabled(), true, "an unpaired browser cannot answer");
  assert.match(await then(page), /^Then: 1 more · 1 agent stopped/, "the second question and the stopped agent of a live chief wait in the Then line (Q6)");
  assert.deepEqual(await front(page).locator(".lv-th").innerText().then(text => text.split(/\s*\n\s*/)), ["PROJECTS", "MOVES NOW", "NEEDS YOU", "DONE · 7 DAYS"]);
  const rows = await table(page);
  assert.deepEqual(rows.map(row => row[0].split(" ")[0]), ["sample-shop", "sample-api", "sample-docs"], "the project with a question first, then the one that moves, then the quiet one");
  assert.equal(rows[0][0], "sample-shop Claude · live", "F-T1395-10: each row names its own chief and whether it is live, and no chief of another project");
  assert.equal(rows[2][0], "sample-docs no chief", "a project with no chief on record says so");
  assert.match(rows[0][1], /^Sample (shared limits|chief records): (Review|Build), 1 agent/);
  assert.match(rows[0][1], /1 agent stopped/, "Q6: the stopped agent of a live chief shows in its project row");
  assert.equal(rows[0][2], "2 questions");
  assert.match(rows[0][3], /^3 done last: Sample pinned bundle$/, "the last 7 days, with the newest done task (Q4)");
  assert.match(rows[2][1], /^Nothing moves\./);
  assert.equal(rows[2][2], "nothing");
  await shots(t, origin, "question", now);
});

test("T1395 all is well: nothing needs you, the sentence counts the agents and the projects, and its action shows the done tasks", async t => {
  const { origin, now } = await board(t, "well"), page = await open(t, origin, { now });
  assert.deepEqual(await said(page), { rung: "moving", label: "▶All is well", say: "Nothing needs you. 2 agents work on 2 tasks in 2 projects." });
  assert.equal(await front(page).locator(".ctx").textContent(), "9 tasks done in the last 7 days. The last one is Sample pinned bundle.");
  const action = front(page).getByRole("button", { name: "See the 9 done tasks" });
  await action.click();
  assert.equal(await front(page).locator("[data-part=done] .lv-row").count(), 9, "the action lists the done tasks of every project");
  assert.equal(await front(page).locator(".lv-then").count(), 0, "nothing more to say");
  assert.deepEqual((await table(page)).map(row => row[2]), ["nothing", "nothing", "nothing"]);
  await shots(t, origin, "well", now);
});

test("T1395 one project: the sentence names the project and its one action opens it", async t => {
  const { origin, now } = await board(t, "one"), page = await open(t, origin, { now });
  assert.deepEqual(await said(page), { rung: "moving", label: "▶All is well", say: "sample-shop: 1 agent works on Sample shared limits. Nothing needs you." });
  assert.equal(await front(page).getByRole("link", { name: "Open sample-shop" }).getAttribute("href"), "#project?key=sample-shop-5a0b1c");
  await front(page).locator("[data-part=projects] a.lv-prow").click();
  await page.locator("main [data-level=project] h1", { hasText: "sample-shop" }).waitFor();
  assert.equal(await page.evaluate(() => location.hash), "#project?key=sample-shop-5a0b1c", "a row opens its project");
  await shots(t, origin, "one", now);
});

test("T1395 stopped agent: an agent that stopped while its chief is quiet takes the big sentence, and its action copies a restart request", async t => {
  const { origin, now } = await board(t, "stopped"), page = await open(t, origin, { now });
  const head = await said(page);
  assert.deepEqual([head.rung, head.label], ["problem", "!Problem"]);
  assert.match(head.say, /^sample-mobile: the code reviewer agent of Sample shared limits failed, and no live chief starts it again\.$/);
  assert.equal(await front(page).getByRole("button", { name: "Copy a restart request for the chief" }).count(), 1);
  assert.match(await then(page), /^Then: nothing else needs you · 2 agents work in 2 projects$/);
  const [first] = await table(page);
  assert.match(first[0], /^sample-mobile Claude · quiet/, "the problem row comes first, with its quiet chief");
  assert.match(first[1], /1 agent stopped/);
  await shots(t, origin, "stopped", now);
});

test("T1395 Q6: an agent that stopped while its chief is live shows only in its row and in the Then line, never in the big sentence", async t => {
  const { origin, now } = await board(t, "stopped-live"), page = await open(t, origin, { now });
  assert.notEqual((await said(page)).rung, "problem");
  assert.match(await then(page), /1 agent stopped; its chief starts it again/);
  assert.match((await table(page)).find(row => row[0].startsWith("sample-mobile"))[1], /1 agent stopped/);
});

test("T1395 failure: an unread logbook takes the big sentence, its row says that more may wait, and the other projects stay current", async t => {
  const { origin, now } = await board(t, "failure"), page = await open(t, origin, { now });
  assert.deepEqual(await said(page), { rung: "problem", label: "!Problem", say: "The board cannot read sample-api, so it cannot say if sample-api needs you." });
  assert.equal(await front(page).getByRole("button", { name: "Copy the repair request" }).count(), 1);
  const rows = await table(page);
  assert.match(rows[0][0], /^sample-api/, "the unread project comes first");
  assert.match(rows[0][1], /^Not read/);
  assert.equal(rows[0][2], "1 problem maybe more", "never 'nothing' for a logbook that the board cannot read: the unread logbook is the problem, and more may hide in it");
  assert.match(rows[0][3], /^3 done/, "its tasks table reads, so its done tasks still count");
  assert.deepEqual(rows.slice(1).map(row => row[2]), ["nothing", "nothing"]);
  await shots(t, origin, "failure", now);
});

test("T1395 loading: before the first read the board says that it reads, and names and counts nothing", async t => {
  const { origin, now } = await board(t, "one"), page = await open(t, origin, { now, hold: true });
  assert.deepEqual(await said(page), { rung: "reading", label: "◌Reading", say: "The board reads your projects." });
  assert.equal(await front(page).locator(".lv-what").textContent(), WHAT);
  assert.equal(await front(page).locator("[aria-busy=true] .skel").count() > 0, true, "the table shows its shape, with no name in it");
  assert.equal(await page.getByText("sample-shop").count(), 0);
  await shots(t, origin, "loading", now);
});

test("T1395 empty: with no project the board says how to start, with the phrase to copy and three steps", async t => {
  const { origin, now } = await board(t, "empty"), page = await open(t, origin, { now });
  assert.deepEqual(await said(page), { rung: "start", label: "○Start", say: "No project yet. Start a chief in a project, and its work shows here." });
  assert.equal(await front(page).locator(".pair-cmd code").textContent(), "sage mode");
  assert.deepEqual(await front(page).locator(".lv-steps b").allTextContents(), ["Type it as the whole message", "Ask for a change in your words", "Come back here"]);
  assert.equal(await front(page).locator("[data-part=projects]").count(), 0, "no empty table");
  await shots(t, origin, "empty", now);
});

test("T1395 quiet: nothing moves and nothing needs you, and the context line names the last done task", async t => {
  const { origin, now } = await board(t, "quiet"), page = await open(t, origin, { now });
  assert.deepEqual(await said(page), { rung: "quiet", label: "○All is quiet", say: "Nothing moves and nothing needs you." });
  assert.match(await front(page).locator(".ctx").textContent(), /^\d+ tasks done in the last 7 days\. The last one is Sample pinned bundle\.$/);
  assert.deepEqual((await table(page)).map(row => row[1].split(".")[0]), ["Nothing moves", "Nothing moves"]);
  await shots(t, origin, "quiet", now);
});

function editTable(dir, name, edit) {
  const file = join(dir, `${name}.tsv`), [header, ...lines] = readFileSync(file, "utf8").trimEnd().split("\n"), columns = header.split("\t");
  const rows = edit(lines.map(line => Object.fromEntries(line.split("\t").map((cell, i) => [columns[i], cell]))));
  writeFileSync(`${file}.next`, `${[header, ...rows.map(row => columns.map(column => row[column] ?? "").join("\t"))].join("\n")}\n`);
  renameSync(`${file}.next`, file);
}

test("T1395 delta path: a new question in one project reaches the page as a delta, turns the big sentence into the question, and draws again only that project's row", async t => {
  const { origin, now, books, server } = await board(t, "well"), page = await open(t, origin, { now, renders: true });
  await server.idle();
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  const before = await page.evaluate(() => window.boardCommits.length), rows = await page.evaluate(() => [...window.boardRecords.keys()].filter(id => id.startsWith("project-row ")));
  assert.deepEqual(rows.sort(), ["project-row sample-api-6b1c2d", "project-row sample-docs-7c2d3e", "project-row sample-shop-5a0b1c"], `the page shows one row per project: ${rows}`);
  await page.evaluate(() => { window.recordsBefore = window.boardRecords; });
  const frames = await page.evaluate(() => window.boardFrames.length);
  editTable(books[1], "gates", list => [...list, { id: "G9", task: "T3", question: "Sample: one limit for both providers?", options: "A: yes|B: no", recommendation: "A: yes", answer: "", at: new Date(now.getTime() - 60_000).toISOString() }]);
  await page.waitForFunction(count => window.boardFrames.length > count, frames);
  await front(page).locator("h1", { hasText: "sample-api asks: Sample: one limit for both providers?" }).waitFor();
  await server.idle();
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  assert.deepEqual(await page.evaluate(() => window.boardFrames), ["model", "delta"], "one whole model, then the change as a delta");
  const drawn = await page.evaluate(n => [...new Set(window.boardCommits.slice(n).flatMap(commit => commit.rendered))].filter(id => id.startsWith("project-row ")), before);
  assert.deepEqual(drawn, ["project-row sample-api-6b1c2d"], "the update drew again only the row of the project that changed");
  const kept = await page.evaluate(() => [...window.boardRecords].filter(([id, record]) => window.recordsBefore.get(id) === record).map(([id]) => id).filter(id => id.startsWith("project-row ")));
  assert.deepEqual(kept.sort(), ["project-row sample-docs-7c2d3e", "project-row sample-shop-5a0b1c"], "each other row keeps its record object");
});

test("T1395 delta path: a read with no change and a delta that changes no shown record draw no project row again, and each row keeps its record object", async t => {
  const { origin, now, server } = await board(t, "well"), page = await open(t, origin, { now, renders: true });
  await server.idle();
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  const before = await page.evaluate(() => window.boardCommits.length), rows = await page.evaluate(() => [...window.boardRecords.keys()].filter(id => id.startsWith("project-row ")));
  assert.equal(rows.length, 3);
  await page.evaluate(() => { window.recordsBefore = window.boardRecords; });
  const frames = await page.evaluate(() => window.boardFrames.length);
  await page.evaluate(() => window.boardSend("read", { at: new Date(Date.now() + 60_000).toISOString() }));
  await page.evaluate(() => window.boardSend("delta", { set: {}, upsert: {}, remove: {}, order: {}, counts: {} }));
  await page.waitForFunction(count => window.boardFrames.length > count, frames);
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  assert.deepEqual(await page.evaluate(n => window.boardCommits.slice(n).flatMap(commit => commit.rendered).filter(id => id.startsWith("project-row ")), before), [], "no project row drew again");
  assert.deepEqual(await page.evaluate(() => [...window.boardRecords].filter(([id, record]) => window.recordsBefore.get(id) === record).map(([id]) => id).filter(id => id.startsWith("project-row "))).then(ids => ids.sort()), rows.sort(), "each row keeps its record object");
});
