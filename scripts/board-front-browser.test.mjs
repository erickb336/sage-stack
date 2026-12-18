import "./test-env.mjs";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { requireBrowser } from "./browser-prerequisite.mjs";
import { createBoardServer, loadBoardApp } from "../plugins/sage/board/server.mjs";
import { STOPPED_HOURS, writeFrontState } from "./fixtures/board-front.mjs";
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

async function board(t, state, { writes = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "sage-board-front-")), logbooks = join(dir, "logbooks"), saved = process.env.SAGE_WORKTREES, now = new Date();
  process.env.SAGE_WORKTREES = join(dir, "worktrees");
  const books = writeFrontState(logbooks, now.toISOString(), state);
  const server = quietBoard({ sources: [{ id: "shared", path: logbooks, label: "Shared" }], port: await boardCommandPort(), app: APP, ...writes && { stateDir: join(dir, "state"), pairCommand: "node /sample/board/cli.mjs board --pair" } }, { create: createBoardServer });
  const { port } = await server.start();
  await server.ready();
  t.after(async () => { await server.close(); if (saved === undefined) delete process.env.SAGE_WORKTREES; else process.env.SAGE_WORKTREES = saved; rmSync(dir, { recursive: true, force: true }); });
  return { origin: `http://127.0.0.1:${port}`, now, books, server };
}

async function open(t, origin, { width = 1440, theme = "dark", now, renders = false, hold = false, at = "" } = {}) {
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
  await page.goto(`${origin}/app/${at}`);
  await page.locator(at ? hold ? "main [aria-busy=true]" : "main [data-level=project] h1" : `main [data-level=all] [data-rung${hold ? "=reading" : ""}]`).waitFor();
  return page;
}

const front = page => page.locator("main [data-level=all]");
const said = async page => ({ rung: await front(page).locator("[data-rung]").getAttribute("data-rung"), label: await front(page).locator(".lbl2").textContent(), say: await front(page).locator("h1").textContent() });
const table = page => front(page).locator("[data-part=projects] > a.lv-prow").evaluateAll(rows => rows.map(row => [...row.children].slice(0, 4).map(cell => cell.innerText.replace(/\s+/g, " ").trim())));
const then = page => front(page).locator(".lv-then").textContent();

async function shots(t, origin, state, now, ready = async () => {}, at = "") {
  for (const theme of ["light", "dark"]) for (const width of [1440, 390]) {
    const page = await open(t, origin, { width, theme, now, hold: state.endsWith("loading"), at });
    await ready(page);
    const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(pageWidth <= width, `${state} at ${width} px in ${theme}: nothing is wider than the screen (${pageWidth} px)`);
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      await page.evaluate(() => { const label = document.createElement("div"); label.textContent = "SAMPLE DATA: every project, task and agent in this picture is invented."; label.style.cssText = "padding:6px 12px;font:600 13px system-ui,sans-serif;text-align:center;background:#b3261e;color:#fff"; document.body.prepend(label); });
      await page.screenshot({ path: join(SHOTS, `${state}-${theme}-${width}.png`), fullPage: true });
    }
    await page.context().close();
  }
}

test("T1395 question: the oldest question takes the big sentence with its choices, the Then line counts the rest, and each project has one row in the four columns", async t => {
  const { origin, now } = await board(t, "question"), page = await open(t, origin, { now });
  assert.equal(await front(page).locator(".lv-what").textContent(), WHAT, "Q3: the What is this? line always shows");
  assert.deepEqual(await said(page), { rung: "question", label: "?Needs you · 1 of 2", say: "sample-shop asks: Can a viewer copy a shared list into their own lists?" });
  assert.match(await front(page).locator(".ctx").textContent(), /^The task Sample sync design waits for this answer\. The chief recommends A: yes, as a new private list\. Asked 3 h ago\.$/);
  assert.deepEqual(await front(page).locator("[data-part=needs] button[data-key]").allTextContents(), ["A: yes, as a new private list (recommended)", "B: no"], "the recommended choice first, as the one main button");
  assert.equal(await front(page).locator("[data-part=needs] .btn.primary").textContent(), "A: yes, as a new private list (recommended)");
  assert.equal(await front(page).locator("[data-part=needs] button[data-key]").first().isDisabled(), true, "an unpaired browser cannot answer");
  const question = front(page).getByRole("link", { name: "Open the question", exact: true });
  assert.ok((await question.boundingBox()).height >= 44, `F-T1395-24: the link that opens the question is a finger's height: ${JSON.stringify(await question.boundingBox())}`);
  assert.equal(await front(page).getByText(/answer in the chief's chat/i).count(), 1, "F-T1395-24: this board only reads, and the note under the choices says it once");
  assert.equal(await then(page), "Then: 1 more · sample-shop asks: Crash reports: send them on their own, or ask each time? · 1 agent stopped, and its chief starts it again", "F-T1395-25: the Then line names the next question; the stopped agent of a live chief waits there too (Q6)");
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
  assert.match(await front(page).getByRole("link", { name: "Open Sample shared limits" }).getAttribute("href"), /^#task\?key=.*sample-mobile-8d3e4f.*T3$/, "F-T1395-26: the task of the stopped agent opens beside the copy action");
  assert.match(await then(page), /^Then: nothing else needs you · 2 agents work in 2 projects$/);
  const [first] = await table(page);
  assert.equal(first[0], "sample-mobile Claude · quiet 2 h ago", "the problem row comes first, with its quiet chief and the time of its last action (F-T1395-26)");
  const ended = new Date(now.getTime() - STOPPED_HOURS * 3_600_000), otherDay = ended.toDateString() === now.toDateString() ? "" : "[A-Z][a-z]{2} \\d{1,2} ";
  assert.match(first[1], new RegExp(`^Sample shared limits: failed in Review ended ${otherDay}\\d\\d:\\d\\d$`), "F-T1395-26: with nothing at work, Moves now names the stopped task in red, its stage and its end, with its date when it ended on another day than now");
  assert.equal(await front(page).locator("[data-project-row=sample-mobile-8d3e4f] .mv b.bad").count(), 1);
  await shots(t, origin, "stopped", now);
});

test("T1395 Q6: an agent that stopped while its chief is live shows only in its row and in the Then line, never in the big sentence", async t => {
  const { origin, now } = await board(t, "stopped-live"), page = await open(t, origin, { now });
  assert.notEqual((await said(page)).rung, "problem");
  assert.match(await then(page), /1 agent stopped, and its chief starts it again/);
  assert.match((await table(page)).find(row => row[0].startsWith("sample-mobile"))[1], /^Sample shared limits: failed in Review/, "its row names the stopped task in red (F-T1395-26)");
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
  assert.match(await page.locator("header.top [role=status]").textContent(), /^Live · read \d\d:\d\d$/, "F-T1395-19, F-T1395-28: the read is current, so the top bar never says 'Not updated' beside a problem about one project");
  assert.equal(await page.locator(".side nav .count").count(), 0, "F-T1395-19: the side bar of All projects counts nothing for one project of many");
  await shots(t, origin, "failure", now);
});

test("T1395 loading: before the first read the board says that it reads, and names and counts nothing", async t => {
  const { origin, now } = await board(t, "one"), page = await open(t, origin, { now, hold: true });
  assert.deepEqual(await said(page), { rung: "reading", label: "◌Reading", say: "The board reads your projects." });
  assert.equal(await front(page).locator(".lv-what").textContent(), WHAT);
  assert.equal(await front(page).locator("[aria-busy=true] .skel").count() > 0, true, "the table shows its shape, with no name in it");
  assert.deepEqual(await front(page).locator("[aria-busy=true] .lv-th").innerText().then(text => text.split(/\s*\n\s*/)), ["PROJECTS", "MOVES NOW", "NEEDS YOU", "DONE · 7 DAYS"], "F-T1395-27: the skeleton has the four column names");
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

test("F-T1395-21, F-T1395-29: the recommended choice comes first and is the main button, also when it is not the first option, and the keys number the buttons as they show", async t => {
  const { origin, now, books } = await board(t, "question");
  editTable(books[0], "gates", list => list.map(gate => gate.id === "G4" ? { ...gate, recommendation: "B: no" } : gate));
  const page = await open(t, origin, { now });
  const choices = front(page).locator("[data-part=needs] button[data-key]");
  await front(page).locator("[data-part=needs] button[data-key].primary", { hasText: "B: no" }).waitFor();
  assert.deepEqual(await choices.allTextContents(), ["B: no (recommended)", "A: yes, as a new private list"]);
  assert.deepEqual(await choices.evaluateAll(items => items.map(item => item.dataset.key)), ["1", "2"], "key 1 is the first button that the owner sees");
  assert.deepEqual(await choices.evaluateAll(items => items.map(item => [item.disabled, getComputedStyle(item, "::before").display])), [[true, "none"], [true, "none"]], "F-T1396-3: this browser is not paired, so no key answers, and no button shows a key number (a paired browser shows them: board-levels-browser.test.mjs)");
});

test("F-T1395-17: at 390 px a long choice wraps inside the screen, and each button shows its whole text", async t => {
  const { origin, now, books } = await board(t, "question");
  const A = "A: ship the narrow fix now and file the rest as follow-ups", B = "B: wait for the full design review first";
  editTable(books[0], "gates", list => list.map(gate => gate.id === "G4" ? { ...gate, options: `${A}|${B}`, recommendation: A } : gate));
  for (const width of [390, 1440]) {
    const page = await open(t, origin, { width, now });
    await front(page).locator("[data-part=needs] button[data-key]", { hasText: B }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= width, `nothing is wider than the screen at ${width} px`);
    const buttons = await front(page).locator("[data-part=needs] button[data-key]").evaluateAll(items => items.map(item => ({ text: item.innerText, fits: item.scrollWidth <= item.clientWidth && item.getBoundingClientRect().right <= innerWidth })));
    assert.deepEqual(buttons, [{ text: `${A} (recommended)`, fits: true }, { text: B, fits: true }], `at ${width} px`);
    await page.context().close();
  }
});

test("F-T1395-20: when every project is archived, the page lists them in their fold, as its Then line says", async t => {
  const { origin, now } = await board(t, "archived"), page = await open(t, origin, { now });
  assert.deepEqual(await said(page), { rung: "start", label: "○Start", say: "Every project is archived. Start a chief in a project, and its work shows here." });
  assert.equal(await then(page), "Then: 1 archived project in the list below; open it to restore it");
  assert.deepEqual([await front(page).locator("[data-part=projects] .lv-th").count(), await front(page).locator("[data-part=projects] a.lv-prow").count()], [0, 0], "no column names over no row");
  await front(page).locator("[data-part=projects] summary", { hasText: "1 archived project" }).click();
  assert.equal(await front(page).locator("[data-part=projects] a[data-project=sample-shop-5a0b1c]").getAttribute("href"), "#project?key=sample-shop-5a0b1c");
  await shots(t, origin, "archived", now);
});

test("F-T1395-23: on a phone, the phone bar's need button selects a problem in the big sentence", async t => {
  const { origin, now } = await board(t, "failure"), page = await open(t, origin, { width: 390, now });
  assert.equal((await said(page)).rung, "problem");
  assert.equal(await page.locator(".pbar button.fail").textContent(), "!Problem", "F-T1396-18: the bar says the big sentence's answer");
  await page.locator(".pbar button.fail").click();
  assert.equal(await page.evaluate(() => document.activeElement?.matches("[data-part=needs][data-rung=problem] .lv-hd")), true, "the focus moves to the problem");
});

test("F-T1395-29: on a phone the choice buttons show no key number, as no key list shows there", async t => {
  const { origin, now } = await board(t, "question"), page = await open(t, origin, { width: 390, now });
  assert.deepEqual(await front(page).locator("[data-part=needs] button[data-key]").evaluateAll(items => items.map(item => getComputedStyle(item, "::before").display)), ["none", "none"]);
});

test("F-T1395-31: at 390 px the Copy button of the start phrase, the archived fold and the archived project in it are each at least 44 px tall and wide", async t => {
  for (const state of ["archived", "empty"]) {
    const { origin, now } = await board(t, state), page = await open(t, origin, { width: 390, now });
    const fold = front(page).locator("[data-part=projects] summary", { hasText: "1 archived project" });
    if (state === "archived") await fold.click();
    const targets = [front(page).getByRole("button", { name: "Copy", exact: true }), ...state === "archived" ? [fold, front(page).locator("[data-part=projects] a[data-project]")] : []];
    assert.equal(targets.length, state === "archived" ? 3 : 1);
    for (const target of targets) {
      const box = await target.boundingBox();
      assert.ok(box.height >= 44 && box.width >= 44, `${state}: ${await target.textContent()} is ${box.width}x${box.height} px`);
    }
    await page.context().close();
  }
});

test("F-T1395-32: on a phone the phone bar agrees with the big sentence: it names a problem, and says that nothing needs you only when nothing does", async t => {
  const stopped = await board(t, "stopped"), page = await open(t, stopped.origin, { width: 390, now: stopped.now });
  assert.deepEqual(await said(page).then(({ rung, label }) => [rung, label]), ["problem", "!Problem"]);
  const bar = page.locator(".pbar > button:not([disabled])").first();
  assert.equal(await bar.textContent(), "!Problem", "the bar uses the big sentence's own label and mark");
  await bar.click();
  assert.equal(await page.evaluate(() => document.activeElement?.matches("[data-part=needs][data-rung=problem] .lv-hd")), true, "the bar's button selects the problem");
  const quiet = await board(t, "quiet"), calm = await open(t, quiet.origin, { width: 390, now: quiet.now });
  assert.equal((await said(calm)).rung, "quiet");
  assert.equal(await calm.locator(".pbar > button:not([disabled])").first().textContent(), "Nothing needs you");
});

const PROJECT = key => `#project?key=${key}`;
const level = page => page.locator("main [data-level=project]");
const headOf = async page => ({ rung: await level(page).locator("[data-rung]").getAttribute("data-rung"), label: await level(page).locator(".lv-head .lbl2").textContent(), say: await level(page).locator(".lv-head h2").textContent() });
const pageHead = async page => { const head = await said(page); return { rung: head.rung, label: head.label, say: head.say }; };

test("T1396 project level, question: the project's oldest question takes its big sentence with the same words and choices as All projects; Needs you lists only the rest", async t => {
  const { origin, now } = await board(t, "question"), all = await pageHead(await open(t, origin, { now }));
  const page = await open(t, origin, { now, at: PROJECT("sample-shop-5a0b1c") });
  assert.equal(await level(page).locator("h1").textContent(), "sample-shop", "the project's name stays the page's title");
  assert.deepEqual(await headOf(page), all, "the same answer as All projects gives, for the project whose question it is");
  assert.deepEqual(await level(page).locator(".lv-head button[data-key]").allTextContents(), ["A: yes, as a new private list (recommended)", "B: no"]);
  assert.match(await level(page).locator(".lv-then").textContent(), /^Then: 1 more · sample-shop asks: Crash reports/);
  const listed = await level(page).locator(".lv-part[data-part=needs] [data-need]").evaluateAll(rows => rows.map(row => row.dataset.need));
  assert.equal(listed.length, 1, `Needs you lists the one other question, not the one in the big sentence: ${listed}`);
  assert.equal(await level(page).locator("[data-part=work]").count(), 1, "the project's work follows");
  assert.equal(await page.locator("main h1").count(), 1, "one page title: the big sentence is its heading under it");
  await shots(t, origin, "project-question", now, async () => {}, PROJECT("sample-shop-5a0b1c"));
});

test("T1396 project level, all is well, quiet and empty: the big sentence says the project's own state, and its one action goes to the project's done tasks", async t => {
  const well = await board(t, "well"), page = await open(t, well.origin, { now: well.now, at: PROJECT("sample-shop-5a0b1c") });
  assert.deepEqual(await headOf(page), { rung: "moving", label: "▶All is well", say: "sample-shop: 1 agent works on Sample shared limits. Nothing needs you." });
  assert.equal(await level(page).locator(".lv-head .ctx").textContent(), "3 tasks done in the last 7 days. The last one is Sample pinned bundle.", "its own done tasks, not those of every project");
  assert.equal(await level(page).getByRole("link", { name: "Open sample-shop" }).count(), 0, "a project's page never offers to open itself");
  await level(page).getByRole("button", { name: "See the 3 done tasks" }).click();
  assert.equal(await page.evaluate(() => !!document.activeElement?.closest("[data-part=done]")), true, "the action selects the first of the project's done tasks");
  assert.equal(await level(page).locator("[data-part=done]").count(), 1, "one list of done tasks");
  await shots(t, well.origin, "project-well", well.now, async () => {}, PROJECT("sample-shop-5a0b1c"));
  const quiet = await board(t, "quiet"), calm = await open(t, quiet.origin, { now: quiet.now, at: PROJECT("sample-docs-7c2d3e") });
  assert.deepEqual(await headOf(calm), { rung: "quiet", label: "○All is quiet", say: "Nothing moves and nothing needs you." });
  await shots(t, quiet.origin, "project-quiet", quiet.now, async () => {}, PROJECT("sample-docs-7c2d3e"));
});

test("T1396 project level, stopped agent and failure: a problem of the project takes its big sentence with its one action; another project's problem stays out", async t => {
  const stopped = await board(t, "stopped"), page = await open(t, stopped.origin, { now: stopped.now, at: PROJECT("sample-mobile-8d3e4f") });
  const head = await headOf(page);
  assert.deepEqual([head.rung, head.say], ["problem", "sample-mobile: the code reviewer agent of Sample shared limits failed, and no live chief starts it again."]);
  assert.match(await level(page).locator(".lv-head .ctx").textContent(), /^Its code reviewer agent R2 shows/, "F-T1396-8: one spelling of the role");
  assert.equal(await level(page).getByRole("button", { name: "Copy a restart request for the chief" }).count(), 1);
  await shots(t, stopped.origin, "project-stopped", stopped.now, async () => {}, PROJECT("sample-mobile-8d3e4f"));
  const other = await open(t, stopped.origin, { now: stopped.now, at: PROJECT("sample-shop-5a0b1c") });
  assert.equal((await headOf(other)).rung, "moving", "the stopped agent of sample-mobile is not sample-shop's problem");
  const failure = await board(t, "failure"), bad = await open(t, failure.origin, { now: failure.now, at: PROJECT("sample-api-6b1c2d") });
  assert.deepEqual(await headOf(bad), { rung: "problem", label: "!Problem", say: "The board cannot read sample-api, so it cannot say if sample-api needs you." });
  assert.equal(await level(bad).getByRole("button", { name: "Copy the repair request" }).count(), 1);
  await shots(t, failure.origin, "project-failure", failure.now, async () => {}, PROJECT("sample-api-6b1c2d"));
});

test("T1396 project level, empty: a project with no task yet says that nothing moves and nothing needs you, with no action, and its page says what it does not have", async t => {
  const { origin, now } = await board(t, "fresh"), page = await open(t, origin, { now, at: PROJECT("sample-new-9e4f5a") });
  assert.deepEqual(await headOf(page), { rung: "quiet", label: "○All is quiet", say: "Nothing moves and nothing needs you." });
  assert.equal(await level(page).locator(".lv-head .ctx").textContent(), "No task is done in the last 7 days.");
  assert.equal(await level(page).locator(".lv-head .lv-acts").count(), 0, "no action when there is nothing to show");
  assert.match(await level(page).locator("[data-part=fold]").textContent(), /^Here: no agent at work · no milestone · nothing waits · nothing done in the last 7 days\.$/);
  await shots(t, origin, "project-empty", now, async () => {}, PROJECT("sample-new-9e4f5a"));
});

test("T1396 project level, loading: before the first read the project page names nothing", async t => {
  const { origin, now } = await board(t, "one"), page = await open(t, origin, { now, hold: true, at: PROJECT("sample-shop-5a0b1c") });
  assert.equal(await page.locator("main h1").textContent(), "The board is reading the logbooks");
  assert.equal(await page.getByText("sample-shop").count(), 0);
  await shots(t, origin, "project-loading", now, async () => {}, PROJECT("sample-shop-5a0b1c"));
});

test("F-T1396-6: Enter and o on the selected big sentence open its one action; a key on a selected design question opens the design", async t => {
  const { origin, now } = await board(t, "stopped"), page = await open(t, origin, { now });
  await front(page).locator(".lv-hd").focus();
  await page.keyboard.press("o");
  await page.waitForURL(url => /^#task\?key=.*T3$/.test(new URL(url).hash));
  const asks = await board(t, "question"), shop = await open(t, asks.origin, { now: asks.now });
  await front(shop).locator(".lv-hd").focus();
  await shop.keyboard.press("Enter");
  await shop.waitForURL(url => new URL(url).hash.startsWith("#question?key="));
  const design = await board(t, "one");
  editTable(design.books[0], "tasks", list => list.map(task => task.id === "T30" ? { ...task, state: "awaiting-you" } : task));
  const asked = await open(t, design.origin, { now: design.now });
  await front(asked).locator(".lv-hd[data-design]").waitFor();
  assert.equal(await front(asked).locator("h1").textContent(), "sample-shop asks: approve the design of Sample crash reports?");
  await front(asked).locator(".lv-hd").focus();
  await asked.keyboard.press("1");
  await asked.waitForURL(url => /^#task\?key=.*T30$/.test(new URL(url).hash));
});

test("F-T1396-2, F-T1396-9: when the board loses its server, the phone bar says Not updated as the big sentence does, and the table says that its rows are old", async t => {
  const { origin, now, server } = await board(t, "quiet"), page = await open(t, origin, { width: 390, now });
  assert.equal(await page.locator(".pbar > button:not([disabled])").first().textContent(), "Nothing needs you");
  assert.equal(await page.locator(".pbar > button:not([disabled])").first().evaluate(button => button.getClientRects().length === 1 && button.scrollHeight <= 48), true, "F-T1396-4: one line at 390 px");
  await server.close();
  await front(page).locator("[data-rung=behind]").waitFor();
  assert.equal(await page.locator(".pbar > button:not([disabled])").first().textContent(), "◌Not updated", "the bar never says that nothing needs you while the board cannot read");
  assert.match(await front(page).locator(".lv-stale").textContent(), /^Not updated since .+ These rows show the board's last read\.$/);
  const mark = await front(page).locator(".lv-head .m").evaluate(item => { const style = getComputedStyle(item), label = getComputedStyle(item.parentElement); return { ring: [style.borderTopStyle, style.borderTopWidth, style.borderTopColor === label.color], width: item.getBoundingClientRect().width }; });
  assert.deepEqual(mark, { ring: ["dotted", "2px", true], width: 20 }, "the mark is a 20 px dotted ring in the label's colour, never a faint glyph on a dark fill");
  for (const theme of ["light", "dark"]) for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
    if (SHOTS) {
      await page.evaluate(() => { if (!document.querySelector("#sample-label")) { const label = document.createElement("div"); label.id = "sample-label"; label.textContent = "SAMPLE DATA: every project, task and agent in this picture is invented."; label.style.cssText = "padding:6px 12px;font:600 13px system-ui,sans-serif;text-align:center;background:#b3261e;color:#fff"; document.body.prepend(label); } });
      await page.screenshot({ path: join(SHOTS, `lost-${theme}-${width}.png`), fullPage: true });
    }
  }
});

test("F-T1396-7: an archived project on the start screen shows that its row opens", async t => {
  const { origin, now } = await board(t, "archived"), page = await open(t, origin, { now });
  await front(page).locator("[data-part=projects] summary", { hasText: "1 archived project" }).click();
  assert.equal(await front(page).locator("[data-part=projects] a[data-project] .chev").textContent(), "›");
});

const bar = page => page.locator(".pbar > button:not([disabled])").first();
const picture = async (page, name) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.evaluate(() => { if (!document.querySelector("#sample-label")) { const label = document.createElement("div"); label.id = "sample-label"; label.textContent = "SAMPLE DATA: every project, task and agent in this picture is invented."; label.style.cssText = "padding:6px 12px;font:600 13px system-ui,sans-serif;text-align:center;background:#b3261e;color:#fff"; document.body.prepend(label); } });
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
};

test("F-T1396-18: on a project's page the phone bar says that project's answer, the same as its big sentence; a click selects it on the page", async t => {
  const asks = await board(t, "question"), calm = await open(t, asks.origin, { width: 390, now: asks.now, at: PROJECT("sample-api-6b1c2d") });
  assert.deepEqual([(await headOf(calm)).rung, await bar(calm).textContent()], ["moving", "Nothing needs you"], "the questions of sample-shop are not sample-api's");
  await picture(calm, "f18-project-calm-bar-390");
  const shop = await open(t, asks.origin, { width: 390, now: asks.now, at: PROJECT("sample-shop-5a0b1c") });
  assert.deepEqual([(await headOf(shop)).label, await bar(shop).textContent()], ["?Needs you · 1 of 2", "2 need you"]);
  await bar(shop).click();
  assert.equal(await shop.evaluate(() => [location.hash, document.activeElement?.matches("[data-level=project] [data-part=needs][data-rung=question] .lv-hd")].join(" ")), "#project?key=sample-shop-5a0b1c true", "it stays on the project and selects its question");
  const stopped = await board(t, "stopped"), fine = await open(t, stopped.origin, { width: 390, now: stopped.now, at: PROJECT("sample-shop-5a0b1c") });
  assert.deepEqual([(await headOf(fine)).rung, await bar(fine).textContent()], ["moving", "Nothing needs you"], "another project's stopped agent is not this project's problem");
  const mobile = await open(t, stopped.origin, { width: 390, now: stopped.now, at: PROJECT("sample-mobile-8d3e4f") });
  assert.deepEqual([(await headOf(mobile)).rung, await bar(mobile).textContent()], ["problem", "!Problem"]);
  await picture(fine, "f18-project-fine-bar-390");
});

test("F-T1396-19: with a question open and the link lost, the phone bar says Not updated, as the big sentence does, on All projects and on a project's page", async t => {
  const { origin, now, server } = await board(t, "question"), page = await open(t, origin, { width: 390, now }), shop = await open(t, origin, { width: 390, now, at: PROJECT("sample-shop-5a0b1c") });
  assert.deepEqual([await bar(page).textContent(), await bar(shop).textContent()], ["2 need you", "2 need you"]);
  await server.close();
  await front(page).locator("[data-rung=behind]").waitFor();
  await level(shop).locator("[data-rung=behind]").waitFor();
  assert.deepEqual([await bar(page).textContent(), await bar(shop).textContent()], ["◌Not updated", "◌Not updated"], "never the count of the last read");
  await picture(shop, "f19-lost-question-bar-390");
});

test("F-T1396-20: the What is this? line shows on a project's page too, first, as on All projects", async t => {
  const { origin, now } = await board(t, "question");
  for (const width of [1440, 390]) {
    const page = await open(t, origin, { width, now, at: PROJECT("sample-shop-5a0b1c") });
    assert.equal(await level(page).locator(":scope > :first-child").evaluate(item => [item.className, item.textContent].join(" | ")), `lv-what | ${WHAT}`, `${width} px`);
    await picture(page, `f20-project-what-${width}`);
  }
});

test("F-T1396-12: a design question in a project's big sentence and a question with choices under Needs you: the page shows one pair box, or the note of a board that only reads", async t => {
  for (const writes of [false, true]) {
    const { origin, now, books } = await board(t, "question", { writes });
    editTable(books[0], "gates", list => list.filter(gate => gate.id !== "G5"));
    const page = await open(t, origin, { now, at: PROJECT("sample-shop-5a0b1c") });
    await level(page).locator(".lv-hd[data-design]").waitFor();
    assert.equal(await level(page).locator(".lv-part[data-part=needs] button[data-key]").count() > 0, true, "Needs you lists a question with choices");
    if (writes) assert.equal(await level(page).locator("form.pair").count(), 1, "an unpaired browser: one pair box");
    else assert.equal(await level(page).getByText("This board only reads. Answer in the chief's chat.").count(), 1, "a board that only reads: one note");
    await picture(page, `f12-project-design-${writes ? "unpaired" : "reads"}-1440`);
  }
});

test("F-T1396-14: the list of keys says that 1, 2 and 3 answer only in a paired browser, when this browser only reads", async t => {
  const keys = async page => { await page.keyboard.press("?"); const list = page.getByRole("dialog", { name: "Keys" }); await list.waitFor(); return list.locator("div:has(> dt kbd:text-is('1')) > dd").textContent(); };
  const off = await board(t, "question"), reads = await open(t, off.origin, { now: off.now });
  assert.match(await keys(reads), /^They answer a question only in a paired browser\. This browser only reads/, "a board that only reads");
  await picture(reads, "f14-keys-reads-1440");
  const on = await board(t, "question", { writes: true }), unpaired = await open(t, on.origin, { now: on.now });
  assert.match(await keys(unpaired), /^They answer a question only in a paired browser\./, "a browser that is not paired");
  await unpaired.evaluate(() => localStorage.setItem("board-token", "sample-token"));
  await unpaired.reload();
  await front(unpaired).locator("[data-rung=question]").waitFor();
  assert.equal(await keys(unpaired), "Answer the selected question with that choice. A design question opens its page.", "a paired browser");
});
