import { gitRepo, tempDir } from "./test-env.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { appendFileSync, chmodSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { requireBrowser } from "./browser-prerequisite.mjs";
import { basename, join } from "node:path";
import { after, before, test } from "node:test";
import * as claude from "../plugins/sage/skills/sage/sage.mjs";
import { runBoardCli } from "../plugins/sage/board/cli.mjs";
import { createBoardServer, loadBoardApp } from "../plugins/sage/board/server.mjs";
import { TABLES } from "../packages/sage-core/logbook-fields.mjs";
import { boardOverview, buildBoardModel, readBoardSources } from "../packages/sage-core/index.mjs";
import { writeSampleLogbooks } from "./board-sample.mjs";
import { writeTasksLogbook } from "./fixtures/board-app.mjs";
import { QUESTION, pageQuestion } from "./fixtures/question-message.mjs";
import { quietBoard } from "./fixtures/quiet-board.mjs";
import { boardCommandPort } from "./fixtures/board-port.mjs";

const chromium = requireBrowser();
const APP = loadBoardApp(new URL("../plugins/sage/board/app/", import.meta.url).pathname);
const SHOTS = process.env.BOARD_SHOTS_DIR ?? null;
const WIDTHS = [1440, 390];
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function newPage(t, width) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: "dark", reducedMotion: "reduce" });
  t.after(() => context.close());
  await context.route("**/*", route => /^http:\/\/127\.0\.0\.1:\d+\//.test(route.request().url()) ? route.continue() : route.abort());
  const page = await context.newPage(), problems = [];
  page.on("pageerror", error => problems.push(String(error)));
  t.after(() => assert.deepEqual(problems, [], "no script error on the page"));
  return { page, context };
}
const shot = async (page, name) => { if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true }); } };

async function answering(t, { crashRecommend = "yes", design = true, more = 0 } = {}) {
  const base = tempDir("sage-board-levels-"), saved = { ...process.env }, fakes = join(base, "fakes");
  mkdirSync(fakes);
  for (const name of ["gh", "ps", "kill"]) { writeFileSync(join(fakes, name), `#!/bin/sh\necho fake-${name} >&2\nexit 1\n`); chmodSync(join(fakes, name), 0o755); }
  const env = { PATH: `${fakes}:/usr/bin:/bin`, HOME: join(base, "home"), CLAUDE_CONFIG_DIR: join(base, "claude"), CODEX_HOME: join(base, "codex"), SAGE_SHARED_HOME: join(base, "shared"),
    SAGE_HOOKS_STATE: join(base, "hook-state"), SAGE_WORKTREES: join(base, "worktrees"), SAGE_TEST_PIDS: "{}", SAGE_TEST_MACHINE_ID: "test-machine", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  Object.assign(process.env, env);
  const project = gitRepo(join(base, "sample-app"));
  claude.sage(["link", "--separate", "--project", project], env);
  const dir = claude.storeDir(project, env), chief = claude.chiefFor(project, "s-a", env);
  const as = (...args) => claude.sage([...args, "--project", project, "--chief", chief], env);
  for (const title of ["Sample shared list permissions", "Receipt mail", "Sample crash report screen"]) as("task", "add", "--name", tname(), "--title", title, "--size", "small", "--priority", "P1");
  as("gate", "add", "--message", QUESTION, "T1", "--question", "Can a viewer copy a shared list?", "--options", "yes|no", "--recommend", "yes");
  if (design) {
    as("task", "T2", "set", "state=designing");
    const pages = as("pages", "T2");
    mkdirSync(join(pages, "designs", "final"), { recursive: true });
    writeFileSync(join(pages, "designs", "final", "index.html"), "<h1>Receipt mail, SAMPLE</h1>\n");
    as("task", "T2", "set", "state=awaiting-you");
    as("gate", "add", "T2", "--design", "designs/final", "--question", "Approve design v1 of the receipt mail?", "--recommend", "1", "--message", pageQuestion("T2", "designs/final/index.html"));
  }
  as("gate", "add", "--message", QUESTION, "T3", "--question", "Send crash reports on their own?", "--options", "yes|no", "--recommend", crashRecommend);
  for (let i = 1; i <= more; i++) as("gate", "add", "--message", QUESTION, "T1", "--question", `Sample question number ${i}?`, "--options", "yes|no", "--recommend", "yes");
  const config = join(base, "home", ".config", "sage-board", "board.json"), stateDir = join(base, "home", ".config", "sage-board", "state");
  let refusing = false;
  const { writeInWorker } = await import("../plugins/sage/board/writes.mjs");
  const write = job => refusing ? { code: 1, again: true, text: "This project is busy now. Try again in a moment." } : writeInWorker(job);
  const server = quietBoard({ write, sources: [{ id: "shared", label: "Shared", path: env.SAGE_SHARED_HOME }], port: await boardCommandPort(), app: APP, stateDir, pairCommand: "node /sample/board/cli.mjs board --pair" }, { create: createBoardServer });
  const { port } = await server.start();
  await server.ready();
  await runBoardCli(["board", "--setup", "--config", config, "--port", String(port), "--sources", JSON.stringify([{ id: "shared", path: env.SAGE_SHARED_HOME }])], { output: () => {}, env });
  t.after(async () => {
    await server.close();
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
    rmSync(base, { recursive: true, force: true });
  });
  const pair = async page => {
    const lines = [];
    await runBoardCli(["board", "--pair", "--config", config], { output: line => lines.push(line), env, input: { isTTY: true } });
    await page.getByRole("button", { name: "Board menu" }).click();
    await page.getByRole("button", { name: /^This browser/ }).click();
    await page.getByLabel("Pairing code").fill(/Pairing code: (\S+)/.exec(lines.join("\n"))[1]);
    await page.getByRole("button", { name: "Pair", exact: true }).click();
    await page.getByText("This browser is paired.").waitFor();
    await page.keyboard.press("Escape");
    await page.locator("dialog").waitFor({ state: "detached" });
  };
  const answered = id => JSON.parse(claude.read(dir, "gates").find(row => row.id === id).answered || "null");
  const key = id => `shared/${basename(dir)}/${id}`;
  return { origin: `http://127.0.0.1:${port}`, pair, answered, key, inChat: (id, option) => as("gate", "answer", id, "--option", option), stop: () => server.close(), refuse: on => { refusing = on; } };
}

const hero = page => page.locator("[data-part=needs]"), choices = page => page.locator("button[data-key]:not([disabled])");
const until = async (page, check) => { for (let i = 0; i < 50 && !check(); i++) await page.waitForTimeout(100); return check(); };

test("T1216 J1, T1631: one click on a choice on Now answers the question, with Undo, the next question takes its place, and the answer is the same record as on the question page", async t => {
  const w = await answering(t), { page } = await newPage(t, 1440);
  await page.goto(`${w.origin}/app/`);
  await hero(page).locator(".q", { hasText: "Can a viewer copy a shared list?" }).waitFor();
  assert.equal(await choices(page).count(), 0, "an unpaired browser has no answer to click");
  await w.pair(page);
  let clicks = 0;
  clicks++; await choices(page).first().click();
  const sent = page.locator(`[data-answered="${w.key("G1")}"]`);
  await sent.waitFor();
  assert.equal((await until(page, () => w.answered("G1")))?.answer, "yes");
  assert.equal(clicks, 1, "J1: one click answers a question with fixed choices");
  const onNow = w.answered("G1");
  assert.equal(onNow.via, "board");
  assert.match(await hero(page).locator(".q").textContent(), /^Approve the design of /, "the next question takes the place");
  assert.match(await sent.textContent(), /^Sent: yes for .+Undo$/);
  await shot(page, "answered-1440");
  await sent.getByRole("button", { name: "Undo" }).click();
  assert.equal(await until(page, () => !w.answered("G1")), true, "Undo takes the answer back");
  await hero(page).locator(".q", { hasText: "Can a viewer copy a shared list?" }).waitFor();

  await page.goto(`${w.origin}/app/#question?key=${encodeURIComponent(w.key("G3"))}`);
  await page.getByRole("radio", { name: /^yes/ }).check();
  await page.getByRole("button", { name: "Send answer" }).click();
  await page.locator("#said").waitFor();
  const onPage = w.answered("G3");
  assert.deepEqual(Object.keys(onNow).sort(), Object.keys(onPage).sort(), "Now writes the same record as the question page");
  assert.deepEqual([onPage.via, onPage.answer], [onNow.via, onNow.answer]);
});

test("T1631: an answer that the logbook refuses stays on Now with its words, says why, and Try again sends it; nothing is lost", async t => {
  const w = await answering(t, { design: false }), { page } = await newPage(t, 1440);
  await page.goto(`${w.origin}/app/`);
  await w.pair(page);
  w.refuse(true);
  await choices(page).first().click();
  const unsent = hero(page).locator(".unsent");
  await unsent.waitFor();
  assert.match(await unsent.textContent(), /^Not sent: yes\. This project is busy now\. Try again in a moment\.Try again$/);
  assert.equal(await hero(page).locator(".q").textContent(), "Can a viewer copy a shared list?", "the question stays");
  assert.equal(w.answered("G1"), null);
  w.refuse(false);
  await unsent.getByRole("button", { name: "Try again" }).click();
  assert.equal((await until(page, () => w.answered("G1")))?.answer, "yes");
  await unsent.waitFor({ state: "detached" });
});

test("F-T1631-29: when the chat answered first, the refused answer stays on Now and on the task page with the answer that counts, until you close it", async t => {
  const w = await answering(t, { design: false }), { page } = await newPage(t, 1440);
  await page.goto(`${w.origin}/app/`);
  await w.pair(page);
  let release;
  const held = new Promise(done => { release = done; });
  await page.route("**/api/answer", async route => { await held; await route.continue(); });
  await choices(page).first().click();
  await page.locator(`[data-answered="${w.key("G1")}"]`).waitFor();
  w.inChat("G1", "2");
  await page.locator(`[data-answered="${w.key("G1")}"]`).waitFor({ state: "detached" });
  release();
  const unsent = page.locator(".unsent");
  await unsent.waitFor();
  assert.match(await unsent.innerText(), /^Not sent: yes for .+\. Another answer came first, in the chat at \d\d:\d\d: "no"\. The first answer counts\.\s+See the answer\s+Close$/);
  assert.equal(await hero(page).locator(".q").textContent(), "Send crash reports on their own?", "the next question is there too");
  await shot(page, "answered-in-chat-1440");
  await page.goto(`${w.origin}/app/#task?key=${encodeURIComponent(w.key("T1"))}`);
  assert.match(await unsent.innerText(), /^Not sent: yes for /);
  await unsent.getByRole("link", { name: "See the answer" }).click();
  await page.getByText(/^Answered first in .+'s chat at .+no/).waitFor();
  await page.goto(`${w.origin}/app/#now`);
  await unsent.getByRole("button", { name: "Close" }).click();
  await unsent.waitFor({ state: "detached" });
});

test("F-T1631-16: when the reply of a saved answer is lost, the answer shows as sent, and no second one is recorded", async t => {
  const w = await answering(t, { design: false }), { page } = await newPage(t, 1440);
  await page.goto(`${w.origin}/app/`);
  await w.pair(page);
  await page.route("**/api/answer", route => route.abort());
  await choices(page).first().click();
  const unsent = page.locator(".unsent");
  assert.equal(await unsent.locator("p").textContent(), "Maybe not sent: yes. The board could not reach your Mac.");
  let tries = 0;
  await page.unroute("**/api/answer");
  await page.route("**/api/answer", async route => { tries++; await route.fetch({ headers: { ...await route.request().allHeaders(), "sec-fetch-site": "same-origin" } }); await route.abort(); });
  await unsent.getByRole("button", { name: "Try again" }).click();
  assert.equal((await until(page, () => w.answered("G1")))?.answer, "yes");
  await page.locator(`[data-answered="${w.key("G1")}"]`, { hasText: "Sent: yes for" }).locator("button:enabled").waitFor();
  assert.deepEqual([tries, await unsent.count()], [1, 0]);
  await page.unroute("**/api/answer");
  await page.route("**/api/answer", route => route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ ok: false, first: "yes", text: "Another answer came first: \"yes\". The first answer counts." }) }));
  await choices(page).first().click();
  await page.locator(`[data-answered="${w.key("G2")}"] button:enabled`).waitFor();
  assert.equal(await unsent.count(), 0, "the same answer is there already, so nothing was refused");
});

test("F-T1398-10: when the link to the server is lost, no answer can be clicked on Now or on the task page, and the page says why", async t => {
  const w = await answering(t, { design: false }), { page, context } = await newPage(t, 1440), task = await context.newPage();
  await page.goto(`${w.origin}/app/`);
  await w.pair(page);
  await task.goto(`${w.origin}/app/#task?key=${encodeURIComponent(w.key("T3"))}`);
  for (const at of [page, task]) await choices(at).first().waitFor();
  await w.stop();
  for (const at of [page, task]) {
    await at.getByText("You can answer again when the link is back.").waitFor();
    assert.deepEqual([await choices(at).count(), await at.locator("button[data-key]").count()], [0, 2], "the choices stay to read, and none takes a click");
    await at.keyboard.press("1");
    assert.equal(await at.locator(".unsent, [data-answered]").count(), 0);
  }
});

for (const width of WIDTHS) {
  test(`T1216 J1 at ${width} px: a design question has no choice on Now; its row opens the task, where the decision comes first and one more click approves`, async t => {
    const w = await answering(t), { page } = await newPage(t, width);
    await page.goto(`${w.origin}/app/`);
    await w.pair(page);
    await choices(page).first().click();
    await hero(page).locator(".q", { hasText: "Approve the design of" }).waitFor();
    assert.equal(await choices(page).count(), 0, "no answer on Now for a design question");
    let clicks = 0;
    clicks++; await hero(page).getByRole("link", { name: "Open the design to answer" }).click();
    const decide = page.locator(`.lv-decide[data-decide="${w.key("G2")}"]`);
    await decide.getByRole("heading", { name: "Approve design v1 of the receipt mail?" }).waitFor();
    assert.deepEqual(await decide.getByRole("button").allTextContents(), ["Approve", "Approve with your words", "New version"]);
    assert.ok(await page.locator(".taskpage h1").boundingBox().then(box => box.y) < (await decide.boundingBox()).y, "the decision comes right under the title and the steps");
    const preview = decide.locator(".viewer");
    await preview.locator("iframe").waitFor();
    assert.equal(await preview.locator("h2").textContent(), "Design · 1 version", "F-T1216-16: the decision shows the task's design");
    assert.equal(await decide.evaluate(block => !!(block.querySelector(".viewer").compareDocumentPosition([...block.querySelectorAll("button")].find(button => button.textContent.startsWith("Approve"))) & Node.DOCUMENT_POSITION_FOLLOWING)), true, "F-T1216-16: the design comes before Approve");
    const [seen, approve] = [await preview.boundingBox(), await decide.getByRole("button", { name: "Approve", exact: true }).boundingBox()];
    assert.ok(width < 760 ? seen.y + seen.height <= approve.y : seen.x + seen.width <= approve.x, "the design is above the choices on a phone, and on their left on a wide screen");
    await shot(page, `design-ask-${width}`);
    await decide.getByRole("button", { name: "Approve with your words" }).click();
    await decide.getByRole("textbox").waitFor();
    await decide.getByRole("button", { name: "Back" }).click();
    clicks++; await decide.getByRole("button", { name: "Approve", exact: true }).click();
    await decide.locator("[data-answered]", { hasText: "Sent: Approve for" }).waitFor();
    await until(page, () => w.answered("G2"));
    assert.equal(clicks, 2, "J1: a design question takes two clicks");
    assert.deepEqual([w.answered("G2").via, w.answered("G2").answer], ["board", "Approve"]);
    assert.equal(await decide.getByRole("button", { name: "Undo" }).count(), 1);
    await decide.locator(".viewer iframe").waitFor();
    assert.equal(await decide.getByRole("link", { name: "Open the design and the full question" }).getAttribute("href"), `#question?key=${encodeURIComponent(w.key("G2"))}`, "F-T1216-29: the answered decision keeps the design and its link");
    await shot(page, `design-${width}`);
  });
}

async function fixture(t, { maxModel, empty = false, damaged = false } = {}) {
  const dir = tempDir("sage-board-levels-fx-"), saved = process.env.SAGE_WORKTREES, logbooks = join(dir, "logbooks");
  process.env.SAGE_WORKTREES = join(dir, "worktrees");
  mkdirSync(logbooks, { recursive: true });
  if (!empty) {
    writeTasksLogbook(logbooks, join(dir, "worktrees"), new Date().toISOString(), { agents: true, about: true });
    const quiet = join(logbooks, "quiet-app-def456");
    mkdirSync(quiet);
    for (const [name, columns] of Object.entries(TABLES)) writeFileSync(join(quiet, `${name}.tsv`), `${columns.join("\t")}\n`);
    if (damaged) writeFileSync(join(logbooks, "sample-app-abc123", "runs.tsv"), "not a header\n");
  }
  const server = quietBoard({ sources: [{ id: "shared", path: logbooks, label: "Shared" }], port: await boardCommandPort(), app: APP, ...(maxModel && { maxModel }) });
  const { port } = await server.start();
  await server.ready();
  t.after(async () => { await server.close(); if (saved === undefined) delete process.env.SAGE_WORKTREES; else process.env.SAGE_WORKTREES = saved; rmSync(dir, { recursive: true, force: true }); });
  return `http://127.0.0.1:${port}`;
}
const KEY = id => encodeURIComponent(`shared/sample-app-abc123/${id}`);
const LEVELS = { l0: "", l2: `#milestone?key=${KEY("M1")}`, l3: `#task?key=${KEY("T3")}`, l4: `#run?key=${KEY("T3")}&run=R30` };

test("T1216: each level shows its loading state while the board reads", async t => {
  const origin = await fixture(t), { page, context } = await newPage(t, 1440);
  await context.route(`${origin}/app/events`, () => {});
  await context.route(`${origin}/app/task/**`, () => {});
  for (const [level, hash] of Object.entries(LEVELS)) {
    await page.goto(`${origin}/app/${hash}`);
    await page.locator("main", { hasText: { l3: "Reading the task", l4: "Reading the run" }[level] ?? "The board reads your projects." }).waitFor();
    await shot(page, `${level}-loading-1440`);
  }
});

test("T1216: each level shows its empty state in one line, not empty cards", async t => {
  const origin = await fixture(t), { page } = await newPage(t, 1440);
  await page.goto(`${origin}/app/#project?key=quiet-app-def456`);
  await hero(page).locator(".q", { hasText: "Nothing needs you." }).waitFor();
  assert.deepEqual([await hero(page).locator(".muted").textContent(), await page.locator("[data-part=work] .nrows").textContent(), await page.locator("[data-part=got] p").textContent()], ["Nothing is started.", "Nothing moves in this project.", "Nothing yet today."]);
  await shot(page, "l1-empty-1440");
  await page.goto(`${origin}/app/#milestone?key=${KEY("M3")}`);
  await page.locator("main h1", { hasText: "Sign-in rework" }).waitFor();
  assert.equal(await page.locator("[data-part=lines] .lv-row").count(), 2, "both merged tasks stay on the milestone page");
  await shot(page, "l2-empty-1440");
  await page.goto(`${origin}/app/#task?key=${KEY("T4")}`);
  await page.getByText("No agent works on this task now.").waitFor();
  await shot(page, "l3-empty-1440");
  await page.goto(`${origin}/app/${LEVELS.l4}`);
  await page.getByText("The log shows here when the agent writes its first note.").waitFor();
  await shot(page, "l4-empty-1440");
});

test("T1216: each level shows its failure and keeps the rest of the page", async t => {
  const origin = await fixture(t, { damaged: true }), { page, context } = await newPage(t, 1440);
  await page.goto(`${origin}/app/${LEVELS.l2}`);
  await page.locator(".banner", { hasText: "This page leaves out its agents." }).waitFor();
  assert.equal(await page.locator("[data-part=lines]").count(), 1, "the milestone keeps its tasks");
  await shot(page, "l2-failure-1440");
  await context.route(`${origin}/app/task/**`, route => route.fulfill({ status: 503, contentType: "text/plain", body: "The board is reading again. Try again in a moment.\n" }));
  await page.goto(`${origin}/app/${LEVELS.l3}`);
  await page.locator("main h1", { hasText: "The board cannot read this task now" }).waitFor();
  await shot(page, "l3-failure-1440");
  const healthy = await fixture(t);
  await context.route(`${healthy}/api/actions/**`, route => route.fulfill({ status: 503, contentType: "text/plain", body: "The board cannot read this run's actions now. Try again.\n" }));
  await page.goto(`${healthy}/app/${LEVELS.l4}`);
  await page.locator("[data-part=failure]", { hasText: "The board cannot read this run's log now." }).waitFor();
  assert.equal(await page.locator("[data-part=facts]").count(), 1, "the run still says what happened");
  await shot(page, "l4-failure-1440");
});

test("T1216: when the model is too big to send, each level shows the red note and no endless loading", async t => {
  const origin = await fixture(t, { maxModel: 2000 }), { page } = await newPage(t, 1440);
  for (const [level, hash] of Object.entries(LEVELS)) {
    await page.goto(`${origin}/app/${hash}`);
    const note = page.locator(".banner.fail", { hasText: /^The board could not send its newest read/ });
    await note.waitFor();
    assert.match(await note.textContent(), /No read fit since this page opened, so the page has nothing to show yet\./, "F-T1216-34: no earlier read, so the note does not promise one");
    assert.equal(await page.getByText("The board reads your projects.").count(), 0, `${level}: no loading state under the note`);
    assert.equal(await page.locator("header .live").textContent(), "no read to show", "F-T1216-34: the top bar does not say that it reads for ever");
    await shot(page, `${level}-big-1440`);
  }
});

test("F-T1216-24, F-T1216-33: a task page that a link opened names its milestone in the line above; a page that led to it gets a back link", async t => {
  const origin = await fixture(t), { page } = await newPage(t, 1440);
  await page.goto(`${origin}/app/${LEVELS.l3}`);
  const up = page.locator(".crumb a").last(), back = page.locator(".taskpage a.back");
  await page.locator(".taskpage h1", { hasText: "T3" }).waitFor();
  assert.deepEqual([await up.textContent(), await up.getAttribute("href"), await back.count()], ["Board redesign", `#milestone?key=${KEY("M1")}`, 0]);
  await up.click();
  await page.locator("main h1", { hasText: "Board redesign" }).waitFor();
  await page.locator(`[data-part=lines] a[data-task$="/T3"]`).click();
  await back.click();
  await page.locator("main h1", { hasText: "Board redesign" }).waitFor();
  await page.goto("about:blank");
  await page.goto(`${origin}/app/#task?key=${KEY("T30")}`);
  await page.locator(".taskpage h1", { hasText: "T30" }).waitFor();
  assert.deepEqual([await up.textContent(), await up.getAttribute("href")], ["No milestone", "#milestone?project=sample-app-abc123"]);
  await up.click();
  await page.locator("main h1", { hasText: "No milestone" }).waitFor();
  assert.equal(await page.locator('.lv-part a[data-task$="/T30"]').count(), 1);
});

test("F-T1216-31, F-T1216-32: a run link says when the board cannot read the runs table, and a link with no run says so", async t => {
  const origin = await fixture(t, { damaged: true }), { page } = await newPage(t, 1440);
  await page.goto(`${origin}/app/${LEVELS.l4}`);
  await page.locator("main h1", { hasText: "The board cannot read this run now" }).waitFor();
  assert.match(await page.locator(".banner").textContent(), /This page leaves out its agents\./);
  assert.equal(await page.getByText("This run is not in the logbook").count(), 0, "the run is not called missing");
  await shot(page, "run-unread-1440");
  const healthy = await fixture(t);
  await page.goto(`${healthy}/app/#run?key=${KEY("T3")}`);
  await page.locator("main h1", { hasText: "The link names no run" }).waitFor();
  assert.equal(await page.locator("main").getByRole("link", { name: "Open the task" }).getAttribute("href"), `#task?key=${KEY("T3")}`);
  assert.equal(await page.locator(".crumb [aria-current=page]").textContent(), "Run");
  await shot(page, "run-no-id-1440");
});

async function sample(t, { archivedGate = false } = {}) {
  const dir = tempDir("sage-board-levels-sample-"), now = new Date().toISOString();
  const sources = writeSampleLogbooks(join(dir, "sample"), { now }).map(({ id, label, path }) => ({ id, label, path }));
  if (archivedGate) {
    const book = join(dir, "sample", "codex", readdirSync(join(dir, "sample", "codex")).find(name => name.startsWith("old-site-")));
    appendFileSync(join(book, "gates.tsv"), `${TABLES.gates.map(column => ({ id: "G1", task: "T3", question: "Sample: keep the old site up?", options: "yes|no", recommendation: "yes", at: new Date(Date.parse(now) - 60_000).toISOString() })[column] ?? "").join("\t")}\n`);
  }
  const server = quietBoard({ sources, port: await boardCommandPort(), app: APP });
  const { port } = await server.start();
  await server.ready();
  t.after(async () => { await server.close(); rmSync(dir, { recursive: true, force: true }); });
  const view = boardOverview(buildBoardModel(readBoardSources(sources, { now: Date.parse(now) }), { now }));
  const key = (id, project = "claude/sage-") => view.tasks.find(task => task.id === id && task.key.startsWith(project)).key;
  return { origin: `http://127.0.0.1:${port}`, view, key, now };
}

test("F-T1216-21: a stopped or failed run with no report says that it stopped; only a run at work says it is at work", async t => {
  const { origin, key } = await sample(t), { page } = await newPage(t, 1440);
  const report = async (task, run) => {
    await page.goto(`${origin}/app/#run?key=${encodeURIComponent(key(task))}&run=${run}`);
    await page.locator("main h1", { hasText: run }).waitFor();
    return page.locator("[data-part=report] p").first().textContent();
  };
  assert.equal(await report("T301", "R242"), "No report. The run stopped.", "R242 is running in the logbook, but its agent stopped with no report");
  assert.equal(await page.locator("[data-part=facts] .big2").textContent(), "Stopped without a report");
  await shot(page, "run-stopped-1440");
  assert.equal(await report("T210", "R254"), "No report. The run stopped.", "R254 failed");
  await shot(page, "run-failed-1440");
  assert.equal(await report("T301", "R241"), "No report yet: the run is at work.");
});

test("F-T1216-22: a merge that waits for its check names its pull request, its next step and no ask time", async t => {
  const { origin, key, view } = await sample(t), { page } = await newPage(t, 1440), task = key("T12", "claude/order-chaser-");
  await page.goto(`${origin}/app/#now?p=${encodeURIComponent(view.tasks.find(item => item.key === task).project)}`);
  await hero(page).locator(".q", { hasText: /^Merge .+ into main\? The board has not checked it\.$/ }).waitFor();
  const text = await hero(page).innerText();
  assert.match(text, /waits for this\. Its pull request is PR 41\./);
  assert.match(text, /Merge it in the chief's chat\. The chief runs the merge check first/);
  assert.doesNotMatch(text, /asked/, "no ask time for a row that is not a question");
  assert.equal(await hero(page).getByRole("link", { name: "See the checks first" }).getAttribute("href"), `#task?key=${encodeURIComponent(task)}`);
  await shot(page, "merge-row-1440");
});

test("F-T1216-18, F-T1395-9: Now leaves out an archived project's question: not in its text, its counts or its projects", async t => {
  const { origin, view } = await sample(t, { archivedGate: true }), { page } = await newPage(t, 1440), without = await sample(t);
  const archived = view.projects.filter(project => project.archived);
  assert.ok(view.needs.some(need => archived.some(project => project.key === need.project) && need.question === "Sample: keep the old site up?"), "the archived project has a question, so the test can tell");
  const front = async at => {
    await page.goto(`${at}/app/`);
    await hero(page).waitFor();
    return page.evaluate(() => [document.querySelector(".nav .ct").textContent, document.querySelector("[data-part=needs] .q").textContent, ...[...document.querySelectorAll("[data-part=projects] a")].map(row => row.innerText.replace(/-[0-9a-f]{6}\)/g, ")")).sort()]);
  };
  assert.deepEqual(await front(origin), await front(without.origin), "the question of an archived project changes no count and no word");
  assert.equal(await page.locator(`[data-part=projects] [data-project="${archived[0].key}"]`).count(), 0);
  await shot(page, "archived-1440");
});

async function named(t) {
  const dir = tempDir("sage-board-levels-names-"), saved = process.env.SAGE_WORKTREES, logbooks = join(dir, "logbooks"), book = join(logbooks, "sample-app-abc123");
  process.env.SAGE_WORKTREES = join(dir, "worktrees");
  writeTasksLogbook(logbooks, join(dir, "worktrees"), new Date().toISOString(), {});
  const row = (table, values) => { const file = join(book, `${table}.tsv`); appendFileSync(file, `${readFileSync(file, "utf8").split("\n")[0].split("\t").map(column => values[column] ?? "").join("\t")}\n`); };
  row("tasks", { id: "T15", title: "Sample lone task of a milestone with a long name", size: "small", route: "build,code-review,qa", state: "building", round: "0", milestone: "M4" });
  row("gates", { id: "G9", task: "T15", question: "Approve milestone M4? No task builds before you approve.", options: "approve|change|drop", recommendation: "approve", answer: "approve", at: new Date(Date.now() - 3_600_000).toISOString() });
  row("milestones", { id: "M4", name: "A milestone whose name runs on and on past the width of a phone", goal: "Sample goal.", pilot: "T15", gate: "G9", at: new Date(Date.now() - 3_600_000).toISOString() });
  const server = quietBoard({ sources: [{ id: "shared", path: logbooks, label: "Shared" }], port: await boardCommandPort(), app: APP });
  const { port } = await server.start();
  await server.ready();
  t.after(async () => { await server.close(); if (saved === undefined) delete process.env.SAGE_WORKTREES; else process.env.SAGE_WORKTREES = saved; rmSync(dir, { recursive: true, force: true }); });
  return `http://127.0.0.1:${port}`;
}

for (const width of WIDTHS) {
  test(`T1257 at ${width} px: rows read "name: where it stands", a milestone lists its tasks in waits-for lines and a task page names its milestone`, async t => {
    const origin = await named(t), { page } = await newPage(t, width);
    await page.goto(`${origin}/app/${LEVELS.l2}`);
    await page.locator("main h1", { hasText: "Board redesign" }).waitFor();
    const lines = page.locator("[data-part=lines]");
    assert.deepEqual(await lines.locator(".lv-line .ln").allTextContents(), ["First", "Then", "Last"]);
    assert.deepEqual(await lines.locator(".lv-line").evaluateAll(list => list.map(line => [...line.querySelectorAll("[data-task]")].map(row => row.dataset.task.split("/").at(-1)))), [["T1"], ["T2", "T3"], ["T4"]]);
    assert.equal(await lines.locator(`[data-task$="/T4"] .tt`).textContent(), "Sample queue: waits for Sample chief records.");
    assert.equal(await lines.locator(`[data-task$="/T4"] .tn.fb`).evaluate(name => getComputedStyle(name).fontStyle), "italic", "a name from the title shows in italics");
    await page.goto(`${origin}/app/#milestone?key=${KEY("M4")}`);
    await page.locator("main h1", { hasText: "A milestone whose name" }).waitFor();
    assert.equal(await page.locator("[data-part=lines] .ln").count(), 0, "a milestone with one line has no First, Then or Last");
    await page.goto(`${origin}/app/${LEVELS.l3}`);
    await page.locator(".tp-head .kind", { hasText: "Task in" }).waitFor();
    assert.match(await page.locator(".tp-head .kind").textContent(), /^Task in . Board redesign name from the title$/);
    assert.match(await page.locator(".taskpage h1").textContent(), /^Sample shared limits T3$/);
    assert.equal(await page.locator(".tp-head .tp-what").textContent(), "What it is: Sample shared limits");
    await shot(page, `names-task-${width}`);
  });
}

const selected = page => page.evaluate(() => { const row = document.activeElement?.closest(".main [data-nav]"); return row && (row.dataset.need ?? row.dataset.answered ?? row.dataset.decide ?? row.getAttribute("href")); });
test("T1250 keys: j and k move the selection, the question on Now first, and no key acts in a text field or with Ctrl, Cmd or Alt held", async t => {
  const w = await answering(t), { page } = await newPage(t, 1440);
  await page.goto(`${w.origin}/app/`);
  await hero(page).waitFor();
  await page.getByRole("button", { name: "Board menu" }).click();
  await page.getByRole("button", { name: /^This browser/ }).click();
  const code = page.getByLabel("Pairing code");
  await code.focus();
  await page.keyboard.type("jk1");
  assert.equal(await code.inputValue(), "jk1", "the text field gets the letters");
  await page.keyboard.press("Escape");
  await w.pair(page);
  await page.evaluate(() => document.activeElement?.blur());
  const places = await page.locator(".main a[data-nav]").evaluateAll(rows => rows.map(item => item.getAttribute("href")));
  await page.keyboard.press("j");
  assert.equal(await hero(page).locator("[data-nav]:focus").count(), 1, "j selects the question");
  await choices(page).first().waitFor();
  for (const key of ["Control+2", "Meta+2", "Alt+2"]) await page.keyboard.press(key);
  await page.keyboard.press("j");
  assert.equal(await selected(page), places[0], "then the first task");
  for (let i = 0; i < places.length + 2; i++) await page.keyboard.press("j");
  assert.equal(await selected(page), places.at(-1), "j stops at the last row");
  await page.keyboard.press("k");
  assert.equal(await selected(page), places.at(-2), "k moves up");
  for (const key of ["Control+j", "Meta+j", "Alt+j"]) await page.keyboard.press(key);
  assert.equal(await selected(page), places.at(-2), "no key acts with Ctrl, Cmd or Alt held");
  await page.waitForTimeout(300);
  assert.equal(w.answered("G1"), null, "Ctrl, Cmd or Alt with a number answers nothing");
});

const hints = page => page.locator(".b kbd:visible").allTextContents();
async function keyboard(t, options) {
  const w = await answering(t, options), { page } = await newPage(t, 1440), sent = [];
  page.on("request", request => request.url().endsWith("/api/answer") && sent.push(request.postDataJSON().gate));
  await page.goto(`${w.origin}/app/`);
  await w.pair(page);
  await page.evaluate(() => document.activeElement.blur());
  const quiet = async why => {
    const before = sent.length;
    assert.deepEqual(await hints(page), [], `${why}: no number shows`);
    for (const key of ["1", "2", "3"]) await page.keyboard.press(key);
    await page.evaluate(() => new Promise(requestAnimationFrame));
    assert.deepEqual(sent.slice(before), [], `${why}: no key answers`);
  };
  return { w, page, quiet };
}

test("F-T1631-9 Now: 1, 2 and 3 answer only the question that is selected or has the focus; the numbers show exactly then, and nothing moves", async t => {
  const { w, page, quiet } = await keyboard(t, { design: false, more: 1 }), places = () => hero(page).locator(".btns > *").evaluateAll(all => all.map(item => JSON.stringify(item.getBoundingClientRect())));
  const question = hero(page).locator(".q"), gates = { "Send crash reports on their own?": "G2", "Sample question number 1?": "G3" };
  const next = async was => { await hero(page).locator(".q", { hasNotText: was }).waitFor(); await choices(page).first().waitFor(); return question.textContent(); };
  await choices(page).first().waitFor();
  const before = await places();
  await quiet("nothing selected");
  await page.locator("[data-part=work] .nrow").nth(1).focus();
  await quiet("another task selected");
  await hero(page).getByRole("link", { name: "See the costs first" }).focus();
  assert.deepEqual(await hints(page), ["1", "2"], "the focus is in the card");
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press("j");
  assert.deepEqual([await hints(page), await places()], [["1", "2"], before], "j selects the question, and no answer moves");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.deepEqual(await hints(page), ["1", "2"], "also in a narrow window");
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.keyboard.press("?");
  await page.getByRole("dialog", { name: "Keys" }).waitFor();
  await quiet("a dialog open");
  await page.keyboard.press("Escape");
  await page.locator("dialog").waitFor({ state: "detached" });
  assert.deepEqual(await hints(page), ["1", "2"], "the selection comes back");

  w.inChat("G1", "1");
  const second = await next("Can a viewer copy a shared list?");
  await quiet("another question took the place of the selected one");
  await page.keyboard.press("j");
  await page.keyboard.press("2");
  assert.equal((await until(page, () => w.answered(gates[second])))?.answer, "no");
  const third = await next(second);
  await quiet("the next question after an answer");
  await page.getByRole("link", { name: "See the costs first" }).focus();
  await page.keyboard.press("1");
  assert.equal((await until(page, () => w.answered(gates[third])))?.answer, "yes", "1 answers from a link in the card");
});

test("F-T1631-9 Archive: while the confirm works and when it closes, 1, 2 and 3 answer nothing on the page behind it", async t => {
  const { page, quiet } = await keyboard(t, { design: false });
  await choices(page).first().waitFor();
  let release;
  const held = new Promise(done => { release = done; });
  await page.route("**/api/archive", async route => { await held; await route.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true,"text":"Archived"}' }); });
  await page.keyboard.press("j");
  await page.keyboard.press("g"); await page.keyboard.press("p");
  await page.getByRole("button", { name: /^Archive / }).click();
  await page.getByRole("button", { name: "Archive", exact: true }).click();
  await page.getByText(/^Archiving /).waitFor();
  await quiet("the confirm lost its button that had the focus");
  release();
  await page.locator("dialog").waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Undo" }).waitFor();
  await quiet("the confirm closed");
});

test("F-T1631-9, F-T1631-32 task page and question page: the keys and their numbers wait until the question is selected; a design question and the question page take no key", async t => {
  const { w, page, quiet } = await keyboard(t), show = (path, id) => page.goto(`${w.origin}/app/#${path}?key=${encodeURIComponent(w.key(id))}`);
  await show("task", "T3");
  await choices(page).first().waitFor();
  await quiet("a task page with nothing selected");
  await page.keyboard.press("j");
  assert.deepEqual(await hints(page), ["1", "2"]);
  await page.keyboard.press("1");
  assert.equal((await until(page, () => w.answered("G3")))?.answer, "yes");

  await show("question", "G1");
  const answer = page.getByRole("radio", { name: /^yes/ });
  await answer.focus();
  await quiet("the question page");
  assert.equal(await answer.isChecked(), false);

  await show("task", "T2");
  await page.getByRole("button", { name: "Approve", exact: true }).and(page.locator(":enabled")).waitFor();
  await page.keyboard.press("j");
  await quiet("a selected design question on its task page");
  w.inChat("G1", "1");
  await page.goto(`${w.origin}/app/#now`);
  await hero(page).getByRole("link", { name: "Open the design to answer" }).waitFor();
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press("j");
  await quiet("a selected design question on Now");
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "Approve design v1 of the receipt mail?" }).waitFor();
});

test("F-T1398-18, F-T1398-19, T1397: a double click or a double press of 1 answers only the question on screen at the first press, on Now and on the task page, also when the next question takes its place before the second press (the page clock stands still, so the gap is exact in the page's time); a held 1 answers once", async t => {
  const PRESSES = [["click", 60], ["click", 300], ["key", 60], ["key", 300]], LONGER_THAN_ANY_SETTLE = 2000, seen = [], wanted = [];
  for (const level of ["now", "task"]) {
    const w = await answering(t, { design: false, more: PRESSES.length + 2 }), { page } = await newPage(t, 1440), gates = Array.from({ length: PRESSES.length + 4 }, (_, i) => `G${i + 1}`);
    await page.addInitScript(() => {
      const send = window.fetch;
      window.answersWithoutReply = 0;
      window.fetch = (url, ...rest) => String(url).endsWith("/api/answer") ? (window.answersWithoutReply++, send(url, ...rest).finally(() => window.answersWithoutReply--)) : send(url, ...rest);
    });
    const replied = async () => { for (let i = 0; i < 50 && await page.evaluate(() => window.answersWithoutReply); i++) await page.waitForTimeout(100); return page.evaluate(() => window.answersWithoutReply === 0); };
    const ids = () => gates.filter(id => w.answered(id)), added = before => ids().filter(id => !before.includes(id)).join(" and ");
    await page.clock.install();
    await page.goto(`${w.origin}/app/${level === "task" ? `#task?key=${encodeURIComponent(w.key("T1"))}` : ""}`);
    await w.pair(page);
    await page.clock.pauseAt(Date.now() + LONGER_THAN_ANY_SETTLE);
    const question = level === "now" ? hero(page) : page.locator(".lv-decide[data-need]").first(), choice = question.locator("button[data-key]:not([disabled])").first();
    const select = async () => { await page.evaluate(() => document.activeElement.blur()); await page.keyboard.press("j"); };
    const words = () => question.locator(level === "now" ? ".q" : "h2").textContent();
    const next = async shown => { for (let i = 0; i < 50 && await words() === shown; i++) await page.waitForTimeout(100); };
    const settle = async () => { for (let i = 0; i < 50 && !await choice.count(); i++) { await page.clock.runFor(LONGER_THAN_ANY_SETTLE); await page.waitForTimeout(100); } await choice.waitFor(); };
    const gateOf = text => text === "Can a viewer copy a shared list?" ? "G1" : text === "Send crash reports on their own?" ? "G2" : `G${Number(/number (\d+)/.exec(text)[1]) + 2}`;
    for (const [how, gap] of PRESSES) {
      await settle();
      const shown = await words(), before = ids(), box = await choice.boundingBox();
      if (how === "key") await select();
      const press = () => how === "click" ? page.mouse.click(box.x + box.width / 2, box.y + box.height / 2) : page.keyboard.press("1");
      await press();
      await next(shown);
      await page.clock.runFor(gap);
      await press();
      assert.equal(await until(page, () => ids().length > before.length), true, `${how} at ${level}: the first press answers`);
      assert.equal(await replied(), true, "every answer that the page sent has its reply");
      seen.push(`${level}: double ${how} ${gap} ms apart answers ${added(before)}`);
      wanted.push(`${level}: double ${how} ${gap} ms apart answers ${gateOf(shown)}`);
    }
    await settle();
    const held = await words(), before = ids();
    await select();
    await page.keyboard.down("1");
    await next(held);
    await settle();
    await page.keyboard.down("1");
    await page.keyboard.up("1");
    assert.equal(await replied(), true, "every answer that the page sent has its reply");
    seen.push(`${level}: a held 1 that repeats after the next question settled answers ${added(before)}`);
    wanted.push(`${level}: a held 1 that repeats after the next question settled answers ${gateOf(held)}`);
  }
  assert.deepEqual(seen, wanted, "each double press answers only the question on screen at its first press");
});

test("F-T1395-29 keys: when the recommended choice is not first in the logbook, it shows first on Now and on the task page, key 1 records it and key 2 the other choice", async t => {
  const w = await answering(t, { crashRecommend: "no", design: false }), { page } = await newPage(t, 1440);
  await page.goto(`${w.origin}/app/`);
  await w.pair(page);
  await choices(page).first().click();
  await hero(page).locator(".q", { hasText: "Send crash reports on their own?" }).waitFor();
  await choices(page).first().waitFor();
  assert.deepEqual(await choices(page).allTextContents(), ["no1", "yes2"], "Now: the recommended choice first, each with its key");
  await page.keyboard.press("j");
  await page.keyboard.press("1");
  assert.equal((await until(page, () => w.answered("G2")))?.answer, "no", "1 records the first button that shows: option 2 in the logbook");
  await page.locator(`[data-answered="${w.key("G2")}"]`).getByRole("button", { name: "Undo" }).click();
  assert.equal(await until(page, () => w.answered("G2") === null), true, "Undo takes the answer back");
  await page.goto(`${w.origin}/app/#task?key=${encodeURIComponent(w.key("T3"))}`);
  await choices(page).first().waitFor();
  assert.deepEqual(await choices(page).allTextContents(), ["no1", "yes2"], "the task page shows the same order");
  await page.keyboard.press("j");
  await page.keyboard.press("2");
  assert.equal((await until(page, () => w.answered("G2")))?.answer, "yes", "2 records the second button that shows: option 1 in the logbook");
});

test("T1250 keys: ? lists the keys and Esc closes the list; o opens the row; u goes up and marks the row; g then i opens what needs you; g then p opens the projects", async t => {
  const origin = await fixture(t), { page } = await newPage(t, 1440);
  await page.goto(`${origin}/app/#now`);
  await hero(page).waitFor();
  await page.keyboard.press("?");
  const list = page.getByRole("dialog", { name: "Keys" });
  await list.waitFor();
  assert.deepEqual(await list.locator("dt").allTextContents(), ["123", "jk", "Entero", "u", "g then i", "g then p", "?", "Esc"]);
  await shot(page, "keys-list-1440");
  await page.keyboard.press("Escape");
  await page.locator("dialog").waitFor({ state: "detached" });

  await page.keyboard.press("j"); await page.keyboard.press("j");
  const first = await selected(page);
  await page.keyboard.press("o");
  await page.waitForFunction(hash => location.hash === hash, first);
  await page.goBack();
  await hero(page).waitFor();

  await page.goto(`${origin}/app/${LEVELS.l2}`);
  const t3 = page.locator('[data-part=lines] a[data-task$="/T3"]');
  await t3.focus();
  await page.keyboard.press("Enter");
  await page.locator(".taskpage h1", { hasText: "T3" }).waitFor();
  await page.keyboard.press("u");
  await page.locator("main h1", { hasText: "Board redesign" }).waitFor();
  assert.equal(await selected(page), LEVELS.l3, "u returns to the milestone and selects the task you came from");
  assert.equal(await t3.evaluate(row => row.classList.contains("came")), true, "and marks it");

  await page.keyboard.press("g"); await page.keyboard.press("i");
  await page.locator("#question-h").waitFor();
  await page.keyboard.press("g"); await page.keyboard.press("p");
  await page.getByRole("dialog", { name: "Projects" }).locator("[data-project]", { hasText: "sample-app" }).waitFor();
});

test("T1250 keep place: Back and u return to the same scroll place and mark the row you came from", async t => {
  const origin = await fixture(t), { page } = await newPage(t, 1440);
  await page.setViewportSize({ width: 1440, height: 420 });
  await page.goto(`${origin}/app/${LEVELS.l2}`);
  await page.locator("main h1", { hasText: "Board redesign" }).waitFor();
  const row = page.locator("[data-part=lines] a[data-task]").last();
  for (const [name, back] of [["Back", () => page.goBack()], ["u", () => page.keyboard.press("u")]]) {
    await row.evaluate(item => item.scrollIntoView({ block: "center" }));
    const y = await page.evaluate(() => scrollY), href = await row.getAttribute("href");
    assert.ok(y > 0, `the page scrolls: ${y}`);
    await row.click();
    await page.locator(".taskpage h1").waitFor();
    await back();
    await page.locator("main h1", { hasText: "Board redesign" }).waitFor();
    await page.waitForFunction(at => scrollY === at, y);
    assert.equal(await selected(page), href, `${name} selects the row you opened`);
    assert.equal(await row.evaluate(item => item.classList.contains("came")), true, "and marks it");
  }
});
