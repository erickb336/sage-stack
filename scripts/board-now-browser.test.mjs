import { gitRepo, tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { buildBoardModel } from "../packages/sage-core/board-model.mjs";
import { READ_LIMIT, readBoardSources } from "../packages/sage-core/board-reader.mjs";
import { headlineText } from "../packages/sage-core/board-render.mjs";
import { NEEDS } from "../packages/sage-core/state-words.mjs";
import { requireBrowser } from "./browser-prerequisite.mjs";
import { startLink } from "../plugins/sage/board/access.mjs";
import { createBoardServer, loadBoardApp } from "../plugins/sage/board/server.mjs";
import { largeFolder, writeLargeLogbooks } from "./fixtures/board-large.mjs";
import { PICK, writeNowState } from "./fixtures/board-now.mjs";
import { boardCommandPort } from "./fixtures/board-port.mjs";
import { measureContrast } from "./fixtures/contrast.mjs";
import { editTable } from "./fixtures/logbook-edit.mjs";
import { quietBoard } from "./fixtures/quiet-board.mjs";
import { countRowRenders } from "./fixtures/react-renders.mjs";

const chromium = requireBrowser();
const APP = loadBoardApp(new URL("../plugins/sage/board/app/", import.meta.url).pathname);
const SHOP = "sample-shop-5a0b1c", NOTES = "sample-notes-6b1c2d", MAPS = "sample-maps-7c2d3e", key = (project, id) => `shared/${project}/${id}`, q = encodeURIComponent;
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

const DAMAGED = "not a header\n", OVER_LIMIT = Buffer.alloc(READ_LIMIT.file + 1, "x");
async function board(t, state, { writes = true, damage, as = DAMAGED } = {}) {
  const dir = tempDir("sage-board-now-", t), logbooks = join(dir, "logbooks"), saved = process.env.SAGE_WORKTREES, now = new Date(new Date().setHours(12, 0, 0, 0));
  process.env.SAGE_WORKTREES = join(dir, "worktrees");
  const stateDir = join(dir, "state");
  state === "large" ? writeLargeLogbooks(logbooks, now.toISOString()) : writeNowState(logbooks, now.toISOString(), state);
  if (damage) writeFileSync(join(logbooks, damage), as);
  const server = quietBoard({ sources: [{ id: "shared", path: logbooks, label: "Shared" }], port: await boardCommandPort(), app: APP, clock: () => now.toISOString(), ...writes && { stateDir, pairCommand: "node /sample/board/cli.mjs board --pair" } }, { create: createBoardServer });
  const { port } = await server.start();
  await server.ready();
  t.after(async () => { await server.close(); if (saved === undefined) delete process.env.SAGE_WORKTREES; else process.env.SAGE_WORKTREES = saved; });
  return { origin: `http://127.0.0.1:${port}`, now, logbooks, server, stateDir };
}

async function open(t, { origin, now }, { hash = "", width = 1440, height = 900, theme = "dark", hold = false, seen = 0 } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: theme, reducedMotion: "reduce" });
  t.after(() => context.close());
  await context.route("**/*", route => /^http:\/\/127\.0\.0\.1:\d+\//.test(route.request().url()) ? route.continue() : route.abort());
  if (hold) await context.route(`${origin}/app/events`, () => {});
  await context.addInitScript(value => location.protocol === "http:" && localStorage.setItem("board-theme", value), theme);
  if (seen) await context.addInitScript(at => localStorage.setItem("board-seen", at), new Date(now - seen * 3_600_000).toISOString());
  await context.addInitScript(countRowRenders);
  await context.addInitScript(() => {
    const Stream = window.EventSource;
    window.boardFrames = [];
    window.EventSource = class extends Stream {
      constructor(...args) {
        super(...args);
        for (const type of ["model", "delta"]) this.addEventListener(type, event => { window.boardFrames.push(type); window.boardId = event.lastEventId; if (type === "model") window.boardModel = JSON.parse(event.data); });
        window.boardSend = set => { const [epoch, n] = window.boardId.split("."), at = Number(n); this.dispatchEvent(new MessageEvent("delta", { lastEventId: `${epoch}.${at + 1}`, data: JSON.stringify({ from: at, at: window.boardModel.at, set: {}, upsert: {}, remove: {}, order: {}, counts: {}, ...set }) })); };
      }
    };
  });
  const page = await context.newPage(), problems = [];
  page.on("pageerror", error => problems.push(String(error)));
  t.after(() => assert.deepEqual(problems, [], "no script error on the page"));
  await page.clock.setFixedTime(now);
  await page.goto(`${origin}/app/${hash}`);
  await page.locator("main").waitFor();
  return page;
}
const hero = page => page.locator("[data-part=needs]"), rowsOf = page => page.locator("[data-part=work] .nrow");
const lines = async locator => (await locator.allInnerTexts()).map(text => text.replace(/\s*\n\s*/g, " | "));
const hashOf = page => page.evaluate(() => location.hash);
const nextFrame = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));

test("T1631 Now: the question in full with its choices, then each task in the order of what needs you, the projects and what you got today", async t => {
  const page = await open(t, await board(t, "question"));
  await hero(page).waitFor();
  assert.deepEqual(await page.locator("main h2").allTextContents(), ["Needs you", "Your work now", "Projects", "What you got today"]);
  assert.equal(await hero(page).locator(".q").textContent(), "Can a viewer copy a shared list into their own lists?", "the oldest question comes first");
  assert.equal(await hero(page).locator(".pill").textContent(), "1 of 3 · asked 3 h ago");
  assert.deepEqual(await lines(rowsOf(page)), ["Shared lists | waits for you", "Crash reports | waits for you", "Start page | waits for you", "Slow uploads | in Build", "Search filters | in Build", "Checkout fix | in Review", "Tag colours | in Plan", "Map colours | in Review · no agent works on it now · last activity 3 days ago"].map(line => assertedStep(line)));
  assert.deepEqual(await lines(page.locator("[data-part=work] .counts > div")), ["Tasks moving | 5", "No agent | 6", "Not started | 2", "Done today | 3"]);
  assert.deepEqual(await lines(page.locator("[data-part=projects] li")), ["Sample maps | 1 moving, 3 with no agent, 0 done today | 1 question", "Sample notes | 2 moving, 1 with no agent, 1 done today | 1 question", "Sample shop | 2 moving, 2 with no agent, 2 done today | 1 question"]);
  assert.match((await lines(page.locator("[data-part=got] li")))[0], /^Order emails \| \d\d:\d\d \| Sample shop · Buyers get one email for each order\. Before, some got two\.$/);
  assert.match(await page.title(), /^\(3\) Now/);
});
const STEPS = { "waits for you": "Plan", "in Build": "Build", "in Review": "Review", "in Plan": "Plan" };
function assertedStep(line) { const [name, text] = line.split(" | "); return `${name} | ${text} | , now in ${STEPS[text.split(" · ")[0]]}`; }

test("T1631 states: calm, no agent at work, a stopped agent, an unread logbook, the first visit and each project archived", async t => {
  const page = async state => { const shown = await open(t, await board(t, state)); await shown.locator("[data-part]").first().waitFor(); return shown; };
  const calm = await page("calm");
  assert.match(await hero(calm).innerText(), /Nothing needs you\.\s+\d tasks move on their own\./);
  assert.equal(await calm.locator(".nav .ct").count(), 0);
  const still = await page("still");
  assert.match(await hero(still).innerText(), /But nothing moves: no agent works on your 11 started tasks\.\s+Copy a request for the chief/);
  assert.equal(await still.locator(".counts .big").textContent(), "0");
  const stopped = await page("stopped");
  assert.equal(await hero(stopped).locator(".q").textContent(), "Sample maps: Slow uploads stopped.");
  assert.match(await hero(stopped).innerText(), /Its agent failed at \d\d:\d\d, and nobody has started it again\.\s+Copy a request for the chief\s+Open the task/);
  assert.match((await lines(rowsOf(stopped)))[0], /^Slow uploads \| stopped \d\d:\d\d/);
  assert.equal(await stopped.locator(".nav .ct.bad").textContent(), "1 problem");
  const damaged = await page("damaged");
  assert.match(await damaged.locator(".banner").innerText(), /^The board cannot read all of Sample notes\. This page leaves out its agents\.\s+Copy a request for the chief$/);
  assert.equal(await hero(damaged).locator(".q").textContent(), "Nothing that the board can read needs you.");
  assert.deepEqual((await lines(rowsOf(damaged).filter({ hasText: "Crash reports" }))), ["Crash reports | in Build | , now in Build"]);
  assert.equal(await damaged.getByText(/cannot (?:read|say|see)/).count(), 1, "F-T1631-17: the page says it once");
  assert.equal(await damaged.locator(".nav .ct").count(), 0);
  assert.equal((await lines(damaged.locator("[data-part=projects] li")))[1], "Sample notes | 1 done today | a problem", "the board does not count tasks with no agent when it cannot read the agents");
  const first = await page("first");
  assert.equal(await first.locator("[data-part=start] .q").textContent(), "No project yet. Start one in a chat.");
  assert.deepEqual([await first.locator("[data-part=start] code").textContent(), await first.locator(".ex").count(), await first.locator(".scope").count()], ["sage mode", 2, 0]);
  const archived = await page("archived");
  assert.match(await archived.locator("[data-part=start] .q").textContent(), /^Every project is archived\./);
  await archived.getByRole("button", { name: "See the archived projects" }).click();
  assert.equal(await archived.getByRole("dialog", { name: "Projects" }).locator(`[data-project="${SHOP}"]`).count(), 1);
});

const ASK = { question: "Can a viewer copy a shared list?", options: "Yes|No", recommendation: "Yes" }, SENT = { ...ASK, answered: JSON.stringify({ via: "board", at: new Date().toISOString(), answer: "Yes" }) };
const alpha = { name: "Alpha", state: "building", agents: ["lead", "implementer"] }, beta = { name: "Beta", state: "building", last: 5 }, idle = { ...beta, name: "Alpha" };
const shopAnd = (tasks, more) => [{ id: SHOP, name: "Sample shop", tasks, ...more }, { id: NOTES, name: "Sample notes", tasks: [{ name: "Search filters", state: "building", agents: ["implementer"] }] }];
const MOVES = n => `Nothing needs you. | ${n} task${n === 1 ? " moves on its" : "s move on their"} own.`, STILL = n => `Nothing needs you. | But nothing moves: no agent works on your ${n} started task${n === 1 ? "" : "s"}.`;
const TRUTH = [
  ["an agent at work, and a task with none", [alpha, beta], [1, 1], MOVES(1)],
  ["no agent on each task", [idle, beta], [0, 2], STILL(2)],
  ["nothing started", [{ name: "Alpha", state: "framed" }], [0, 0], "Nothing needs you. | Nothing is started."],
  ["a question while agents work", [{ ...alpha, asks: ASK, asked: 1 }, beta], [1, 1], ASK.question],
  ["a question and no agent", [{ ...idle, asks: ASK, asked: 1 }], [0, 1], ASK.question],
  ["an answer that waits for the chief, while agents work", [{ ...alpha, asks: SENT, asked: 1 }, beta], [1, 1], MOVES(1)],
  ["an answer that waits for the chief, and no agent", [{ name: "Alpha", state: "awaiting-you", asks: SENT, asked: 1 }], [0, 1], STILL(1)],
  ["a merged task with a question", [{ name: "Alpha", state: "merged", last: 1, asks: ASK, asked: 0.5 }, beta], [0, 1, 1], ASK.question],
  ["a stopped agent", [{ ...idle, failed: 0.4 }, beta], [0, 2], "Sample shop: Alpha stopped.", { chief: "quiet" }],
  ["a new agent in place of a stopped one", [{ ...alpha, failed: 0.4 }, beta], [1, 1], MOVES(1), { chief: "quiet" }],
  ["on hold, with an agent and with none", [{ ...alpha, state: "held" }, { ...beta, state: "held" }], [1, 1], MOVES(1)],
  ["agents that the board cannot read", [{ ...alpha, asks: SENT, asked: 1 }, beta], null, "Nothing that the board can read needs you.", { damaged: true }],
];
test("F-T1631-56, F-T1631-63: for each mix of started tasks, the counts, the sentence, its request and the Projects card of Now are true, with all projects and with one, and agree with Agents and the chat board", { timeout: 120_000 }, async t => {
  for (const [mix, tasks, count, says, more] of TRUTH) {
    const f = await board(t, shopAnd(tasks, more)), [moving, still, done = 0] = count ?? [0, 0], agents = count ? tasks.reduce((n, task) => n + (task.agents?.length ?? 0), 0) : 0, page = await open(t, f, { hash: `#now?p=${SHOP}` });
    const card = async () => (await hero(page).locator("p").allInnerTexts()).join(" | "), counts = async () => (await lines(page.locator("[data-part=work] .counts > div"))).filter(line => /moving|No agent/.test(line));
    const counted = (n, none) => [`Tasks moving | ${count ? n : n ? `${n}+` : "?"}`, ...none ? [`No agent | ${none}`] : []];
    await hero(page).waitFor();
    assert.ok((await card()).startsWith(says.replace("Sample shop: ", "")), `${mix}: ${await card()}`);
    assert.deepEqual(await counts(), counted(moving, still), mix);
    const row = (await lines(page.locator(`[data-part=projects] [data-project="${SHOP}"]`)))[0];
    assert.ok(row.startsWith(`Sample shop | ${[moving && `${moving} moving`, still && `${still} with no agent`, `${done} done today`].filter(Boolean).join(", ")}`), `${mix}: ${row}`);
    const request = hero(page).getByRole("button", { name: "Copy a request for the chief" });
    if (says.includes("nothing moves")) {
      await page.evaluate(() => { navigator.clipboard.writeText = async text => { window.copied = text; }; });
      await request.click();
      assert.equal(await page.evaluate(() => window.copied), "No agent works on the started tasks. Go on with them, or tell me what stops them.", mix);
    } else if (!says.includes("stopped")) assert.equal(await request.count(), 0, mix);
    await page.locator(".scope [data-project=all]").click();
    await page.locator('.scope [data-project=all][aria-current]').waitFor();
    assert.deepEqual(await counts(), counted(moving + 1, still), `${mix}, all projects`);
    if (count && says.startsWith("Nothing needs you.")) {
      assert.ok((await card()).startsWith(MOVES(moving + 1)), `${mix}, all projects: ${await card()}`);
      const chat = headlineText(buildBoardModel(readBoardSources([{ id: "shared", path: f.logbooks, label: "Shared" }], { now: f.now.getTime() }), { now: f.now.toISOString() }));
      assert.equal(chat, `All is well: ${moving ? `Nothing needs you. ${agents + 1} agents work on ${moving + 1} tasks in 2 projects.` : "Sample notes: 1 agent works on Search filters. Nothing needs you."}`, mix);
    }
    await page.goto(`${f.origin}/app/#agents`);
    assert.equal(await page.locator("[data-count=agents] .n").textContent(), `${agents + 1}${count ? "" : "+"} of 40`, mix);
    await page.context().close();
  }
});

test("F-T1631-56, F-T1631-63: before an answer, just after it and after its Undo, Now says which tasks move", async t => {
  const works = { ...alpha, asks: ASK, asked: 1 };
  for (const [tasks, moving, after] of [[[works, beta], "1", MOVES(1)], [[works], "1", MOVES(1)], [[{ name: "Alpha", state: "awaiting-you", asks: ASK, asked: 1 }], "0", STILL(1)]]) {
    const f = await board(t, shopAnd(tasks)), project = gitRepo(join(f.logbooks, "..", "sample-shop")), root = execFileSync("git", ["-C", project, "rev-list", "--max-parents=0", "HEAD"], { encoding: "utf8" }).trim();
    writeFileSync(join(f.logbooks, "bindings.tsv"), `root\tfolder\tcommits\tat\n${project}\t${SHOP}\t${root}\t${f.now.toISOString()}\n`);
    const page = await open(t, f, { hash: `#pair=${startLink(f.stateDir)}` });
    await page.getByRole("button", { name: "Close" }).click();
    await page.locator(`.scope [data-project="${SHOP}"]`).click();
    await page.locator(`.scope [data-project="${SHOP}"][aria-current]`).waitFor();
    const card = hero(page).locator("p"), alphaRow = rowsOf(page).first(), big = page.locator(".counts .big");
    const asks = async () => { await card.filter({ hasText: ASK.question }).waitFor(); assert.deepEqual([await big.textContent(), (await lines(alphaRow))[0].split(" | ")[1]], [moving, "waits for you"]); };
    await asks();
    await hero(page).getByRole("button", { name: "Yes" }).click();
    await page.locator("[data-answered] button:enabled").waitFor();
    assert.deepEqual([(await card.allInnerTexts()).slice(0, 2).join(" | "), await big.textContent(), (await lines(alphaRow))[0].split(" | ")[1]], [after, moving, "answer sent"]);
    await page.getByRole("button", { name: "Undo" }).click();
    await asks();
  }
});

const LOOSE = `#milestone?project=${NOTES}`, FILTER = `?project=${NOTES}`, TASK = key(NOTES, "T1");
const ADDRESSES = { Now: `#now?p=${NOTES}`, "Needs you": `#needs${FILTER}`, Tasks: `#tasks${FILTER}`, "Pull requests": `#pull-requests${FILTER}`, Agents: `#agents${FILTER}`, Results: `#stats${FILTER}`, Task: `#task?key=${q(TASK)}`, Run: `#run?key=${q(TASK)}&run=R1`, Milestone: LOOSE };
const FALSE_WITHOUT = {
  decisions: /Nothing yet today|Sample notes\n[^\n]*done today|\b0\s+pull requests merged/i,
  runs: /No agent is running|No agent works|\b0 of \d+|This run is not in|No agent has run|(?:Artifacts|Log|Reports ·) 0|Brief · none|\b0 h\b|\b0 runs/i,
  gates: /Nothing needs you|No question was asked|Decisions 0|\b0\s+need you/i,
  findings: /\b0 open(?! PR)/i,
  ledger: /\b0 of \d+ clean|CI (?:passes|fails)|\b0 of \d+ review/i,
  milestones: /No milestone|not in a milestone|in no milestone/i,
  tasks: /No tasks yet|No pull request yet|Nothing moves|\b0 open|\b0\s+open tasks|not on the board|Sample notes\n[^\n]*done today/i,
};
const LEFT_OUT = { decisions: "the done times and decisions of its tasks", runs: "its agents", gates: "the questions", findings: "the findings", ledger: "the review results", milestones: "the milestones", tasks: "its tasks" };

for (const [how, as, tables] of [["damaged", DAMAGED, Object.keys(LEFT_OUT)], ["over the read limit", OVER_LIMIT, ["decisions", "runs", "tasks"]]]) test(`T1631 the note: with one table ${how}, each page says once which project and what it leaves out, and states no false fact`, { timeout: 120_000 }, async t => {
  const said = [];
  for (const table of tables) {
    const f = await board(t, "calm", { damage: join(NOTES, `${table}.tsv`), as }), page = await open(t, f);
    for (const [name, hash] of Object.entries(ADDRESSES)) {
      if (table === "tasks" && ["Task", "Run"].includes(name)) continue;
      const at = `${name} without ${table}`;
      await page.goto("about:blank");
      await page.goto(`${f.origin}/app/${hash}`);
      await page.locator(".banner").waitFor();
      await page.locator("[aria-busy], .loading, .about-skel").first().waitFor({ state: "detached" });
      assert.deepEqual(await page.locator(".banner p").allInnerTexts(), [`The board cannot read all of Sample notes. This page leaves out ${LEFT_OUT[table]}.`], at);
      assert.equal(await page.locator("[role=alert]").count(), 1, `${at}: one place`);
      const wrong = FALSE_WITHOUT[table].exec(await page.locator("main").innerText());
      if (wrong) said.push(`${at}: ${wrong[0]}`);
      assert.equal(await page.locator("header .live").textContent(), "live", `${at}: the page is current`);
    }
    await page.goto(`${f.origin}/app/#tasks?project=${SHOP}`);
    await page.locator("h2", { hasText: "No milestone" }).waitFor();
    assert.equal(await page.locator(".banner").count(), 0, "a page of another project has no note");
  }
  assert.deepEqual(said, []);
});

test("T1125: What you got says where you looked last in this browser; a first visit has no such line, and a visit that ends keeps its time here only", async t => {
  const f = await board(t, "question"), first = await open(t, f), posts = [];
  first.on("request", request => { if (request.method() === "POST") posts.push(request.url()); });
  await first.locator("[data-part=got] li").first().waitFor();
  assert.equal(await first.locator(".seen").count(), 0);
  await first.reload();
  await first.locator("[data-part=got] li").first().waitFor();
  assert.ok(await first.evaluate(() => localStorage.getItem("board-seen")));
  assert.deepEqual(posts, []);
  const later = await open(t, f, { seen: 0.6 });
  assert.deepEqual(await lines(later.locator("[data-part=got] li")).then(all => all.map(line => line.split(" | ")[0])), ["Order emails", "you looked here at 11:24", "Price labels", "Faster search"]);
});

test("T1631 loading: the board paints nothing for its first second, then says that it reads", async t => {
  const page = await open(t, await board(t, "question"), { hold: true }).catch(() => null);
  assert.ok(page);
  await page.getByText("The board reads your projects.", { exact: true }).waitFor();
  assert.match(await page.locator("header .live").textContent(), /^reading$/);
  assert.equal(await page.locator("main .q").count(), 1, "no invented task or count");
});

test("T1631 addresses: each old address of the board opens its page", async t => {
  const f = await board(t, "question"), page = await open(t, f), t1 = key(SHOP, "T1");
  const table = [
    ["", "#now", "now"], ["#overview", "#now", "now"], ["#project=sample-shop", "#now?p=sample-shop", "now"], [`#project?key=${SHOP}`, `#now?p=${SHOP}`, "now"], [`#overview?project=${SHOP}`, `#now?p=${SHOP}`, "now"],
    [`#tasks?task=${q(t1)}`, `#task?key=${q(t1)}`, "work"], [`#tasks?project=${SHOP}`, `#tasks?project=${SHOP}`, "work"], ["#pull-requests", "#pull-requests", "work"], ["#agents", "#agents", "agents"], [`#stats?show=${SHOP}`, `#stats?project=${SHOP}`, "results"],
    [`#question?key=${q(key(SHOP, "G1"))}`, `#question?key=${q(key(SHOP, "G1"))}`, "needs"], [`#task?key=${q(t1)}`, `#task?key=${q(t1)}`, "work"], [`#run?key=${q(t1)}&run=R1`, `#run?key=${q(t1)}&run=R1`, "work"], [`#milestone?project=${SHOP}`, `#milestone?project=${SHOP}`, "work"], ["#not-a-page", "#now", "now"], ["#constructor", "#now", "now"],
  ], got = [];
  for (const [from, , bar] of table) {
    await page.goto("about:blank");
    await page.goto(`${f.origin}/app/${from}`);
    await page.locator(`.nav [aria-current=page][data-bar="${bar}"]`).waitFor();
    got.push([from, await hashOf(page), bar]);
  }
  assert.deepEqual(got.map(([from, to, bar]) => [from, to === "" ? "#now" : to, bar]), table);
});

test("T1631 bar and filter: the filter follows you from page to page, Needs you opens the first question of the project, and with no question it says so", async t => {
  const page = await open(t, await board(t, "question"));
  await page.locator(`.scope [data-project="${NOTES}"]`).click();
  await page.waitForFunction(() => document.querySelector("[data-part=needs] .q")?.textContent.startsWith("Send crash reports"));
  assert.deepEqual((await lines(rowsOf(page))).map(line => line.split(" | ")[0]), ["Crash reports", "Search filters", "Tag colours"]);
  assert.equal(await page.locator(".nav [data-bar=needs]").getAttribute("href"), `#question?key=${q(key(NOTES, "G1"))}`);
  await page.locator(".nav [data-bar=work]").click();
  await page.locator(".pills [aria-current=page]", { hasText: "Tasks" }).waitFor();
  assert.equal(await hashOf(page), `#tasks?project=${NOTES}`);
  await page.locator(".pills a", { hasText: "Pull requests" }).click();
  await page.locator(".nav [data-bar=results]").click();
  await page.waitForFunction(project => location.hash === `#stats?project=${project}`, NOTES);
  await page.locator(".scope [data-project=all]").click();
  await page.waitForFunction(() => location.hash === "#stats");
  const calm = await open(t, await board(t, "calm"));
  await calm.locator(".nav [data-bar=needs]").click();
  await calm.waitForFunction(() => location.hash === "#needs");
  await calm.locator("h1", { hasText: "Needs you" }).waitFor();
  assert.deepEqual([await calm.locator("h1").textContent(), await hero(calm).locator(".q").textContent()], ["Needs you", "Nothing needs you."]);
});

test("T1631 filter with 10 projects and 112 open tasks: three names and the rest in a list with a search; on a phone one button opens the list", async t => {
  const f = await board(t, "large"), page = await open(t, f);
  await hero(page).waitFor();
  assert.deepEqual([await page.locator(".scope a").count(), await page.locator(".scope button:visible").textContent()], [4, "+7 more"]);
  assert.deepEqual([await rowsOf(page).count(), await page.locator("[data-part=projects] li").count(), await page.locator("[data-part=got] li").count()], [8, 4, 3]);
  await page.getByRole("button", { name: "+7 more" }).click();
  const list = page.getByRole("dialog", { name: "Projects" });
  assert.equal(await list.locator("[data-project]").count(), 10);
  await list.getByRole("searchbox", { name: "Find a project" }).fill("kit");
  await list.getByRole("link", { name: /Sample kitchen/ }).click();
  await list.waitFor({ state: "detached" });
  assert.equal(await hashOf(page), `#now?p=${largeFolder(9)}`);
  await page.locator(".scope [aria-current=true]", { hasText: "Sample kitchen" }).waitFor();
  const phone = await open(t, f, { width: 390, height: 844 });
  await phone.getByRole("button", { name: "Choose a project" }).click();
  await phone.getByRole("dialog", { name: "Projects" }).getByRole("link", { name: /Sample mail/ }).click();
  await phone.waitForFunction(project => location.hash === `#now?p=${project}`, largeFolder(3));
});

test("T1631 repaint: one changed task draws only its row, and a read with no change draws none, with 112 open tasks", async t => {
  const f = await board(t, "large"), page = await open(t, f), row = rowsOf(page).filter({ hasText: "waits for you" }).first();
  await row.waitFor();
  const task = await row.getAttribute("data-task"), [, folder, id] = task.split("/");
  await f.server.idle(); await nextFrame(page);
  const before = await page.evaluate(() => window.boardCommits.length);
  await page.evaluate(() => window.boardSend({}));
  await nextFrame(page);
  const since = from => page.evaluate(n => [...new Set(window.boardCommits.slice(n).flatMap(commit => commit.rendered))], from);
  assert.deepEqual(await since(before), [], "a delta with no change");
  await page.reload();
  await row.waitFor(); await f.server.idle(); await nextFrame(page);
  const start = await page.evaluate(() => window.boardCommits.length);
  editTable(join(f.logbooks, folder), "tasks", rows => { rows.find(item => item.id === id).name = "A new name"; return rows; });
  await page.locator(".nrow b", { hasText: "A new name" }).waitFor();
  await f.server.idle(); await nextFrame(page);
  assert.deepEqual(await since(start), [`task ${task}`]);
});

test("F-T1398-1: a merge question names its pull request, and says where to merge", async t => {
  const page = await open(t, await board(t, "calm"));
  await hero(page).waitFor();
  const task = key(SHOP, "T2");
  await page.evaluate(({ task, project }) => {
    const need = { key: `${task}/merge/0`, kind: "merge", question: "Autopilot is off.", more: [], recommendation: null, gate: null, task: { key: task, id: "T2", name: "Checkout fix" }, chief: null, project, askedAt: null };
    window.boardSend({ upsert: { needs: [need] }, counts: { needs: 1 } });
  }, { task, project: SHOP });
  await hero(page).locator(".q", { hasText: "Merge Checkout fix into main?" }).waitFor();
  assert.match(await hero(page).innerText(), /Its pull request is PR 21\.\s+Merge it in the chief's chat\.\s+See the checks first/);
  assert.equal(await hero(page).getByRole("link", { name: "See the checks first" }).getAttribute("href"), `#task?key=${q(task)}`);
});

test("F-T1631-1: Now says where to answer each question that the board cannot answer, also with no task and with no choices", async t => {
  const f = await board(t, "calm"), page = await open(t, f), q = hero(page).locator(".q"), move = { id: "G9", question: "move · plan 0a1b2c3d", options: "move|not now", recommendation: "move", at: f.now.toISOString() };
  editTable(join(f.logbooks, NOTES), "gates", rows => [...rows, move]);
  await q.filter({ hasText: "Move the project into one shared logbook?" }).waitFor();
  assert.match(await hero(page).innerText(), /Sample notes waits for this\.\s+Answer in the chief's chat\.$/);
  await f.server.idle();
  const cases = Object.keys(NEEDS).filter(kind => NEEDS[kind].rung === "question").flatMap(kind => kind === "gate" ? [[kind, "G5"]] : [[kind, null], [kind, null, true]]);
  for (const [kind, gate, loose] of cases) {
    const key = `shared/${SHOP}/${kind}-${loose ? "loose" : "task"}`, need = { key, kind, question: `Sample ${key}?`, more: [], recommendation: null, gate, options: gate ? [] : undefined, task: loose ? null : { key: `shared/${SHOP}/T2`, id: "T2", name: "Checkout fix" }, chief: null, project: SHOP, askedAt: null };
    const shows = await page.evaluate(need => { window.boardSend({ set: { needs: [need] } }); return new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(document.querySelector("[data-part=needs]").innerText)))); }, need);
    assert.match(shows, /in (?:the chief's|its) chat\./, key);
  }
});

test("F-T1631-40: each card of Now keeps the same space above its buttons, and its text never touches its title", async t => {
  const above = (page, selector) => page.locator(selector).evaluate(item => Math.round(item.getBoundingClientRect().top - item.previousElementSibling.getBoundingClientRect().bottom));
  for (const state of ["question", "stopped", "still"]) {
    const f = await board(t, state), page = await open(t, f, { hash: `#pair=${startLink(f.stateDir)}` });
    await hero(page).locator(".btns").waitFor();
    for (const width of [1440, 900, 390]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await above(page, "[data-part=needs] .btns"), 16, `${state}, ${width} px`);
    }
  }
  const page = await open(t, await board(t, "calm"), { hash: `#now?p=${MAPS}` });
  await page.getByText("Nothing yet today.").waitFor();
  assert.equal(await above(page, "[data-part=got] .nh + *"), 12, "an empty card");
});

test("F-T1631-12: with few tasks, the rows and the counts of Your work now stay together", async t => {
  const page = await open(t, await board(t, "question"), { hash: `#now?p=${NOTES}` });
  await rowsOf(page).first().waitFor();
  const at = await page.locator("[data-part=work] :is(.nrow, .counts)").evaluateAll(all => all.map(item => item.getBoundingClientRect()).map(({ top, bottom, height }) => ({ top, bottom, height })));
  assert.equal(at.length, 4);
  assert.ok(at.slice(0, 3).every(row => row.height <= 60), JSON.stringify(at));
  assert.ok(at.slice(1).every((row, i) => row.top - at[i].bottom <= 24), JSON.stringify(at));
});

test("F-T1631-13: on a first visit, the first screen of each page shows an example that is marked as one", async t => {
  const f = await board(t, "first");
  for (const [width, height] of [[390, 844], [1440, 900]]) for (const [bar, hash] of [["now", "#now"], ["needs", "#needs"], ["work", "#tasks"], ["work", "#pull-requests"], ["agents", "#agents"], ["results", "#stats"]]) {
    const page = await open(t, f, { hash, width, height }), example = page.locator(`[data-example=${bar === "now" ? "work" : bar}]`), at = `${hash}, ${width} px`;
    await page.locator("[data-part=start]").waitFor();
    const end = width === 390 ? (await page.locator(".nav").boundingBox()).y : height;
    for (const part of [example.locator(".ex", { hasText: "EXAMPLE" }), example.locator(".nrow, .q").first()]) { const { y, height: tall } = await part.boundingBox(); assert.ok(y + tall <= end, `${at}: ends at ${y + tall}, the screen ends at ${end}`); }
    await page.context().close();
  }
});

test("F-T1631-14: with all projects, each row of Work names its project", async t => {
  const f = await board(t, "question");
  for (const [name, row] of [["tasks", ".row"], ["pull-requests", ".prow"]]) {
    const all = await open(t, f, { hash: `#${name}` }), one = await open(t, f, { hash: `#${name}?project=${SHOP}` });
    for (const page of [all, one]) await page.locator(row).first().waitFor();
    assert.deepEqual((await lines(all.locator(row))).filter(line => !/Sample (?:shop|notes|maps)/.test(line)), [], name);
    assert.deepEqual((await lines(one.locator(row))).filter(line => /Sample shop/.test(line)), [], `${name}: one project needs no name`);
  }
});

test("F-T1631-15: with all projects, Agents says the one limit once, with the counts of all", async t => {
  const f = await board(t, "question");
  editTable(join(f.logbooks, SHOP), "runs", rows => [...rows, { ...rows[0], id: "R90", status: "queued", ended: "" }]);
  editTable(join(f.logbooks, NOTES), "runs", rows => [...rows, { ...rows[0], id: "R91", status: "queued", ended: "" }]);
  const agents = await open(t, f, { hash: "#agents" });
  await agents.locator(".book").nth(2).waitFor();
  assert.equal(await agents.locator(".seats").count(), 1);
  await agents.locator('[data-count=queued] .n', { hasText: "2" }).waitFor();
  assert.deepEqual(await agents.locator("[data-count=agents] .n").allTextContents(), ["6 of 40"]);
});

test("F-T1631-19: a new question looks off while it takes no answer yet", async t => {
  const f = await board(t, "question"), page = await open(t, f, { hash: `#pair=${startLink(f.stateDir)}` });
  await page.route("**/api/answer", route => route.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true,"text":"Sent"}' }));
  await page.getByRole("button", { name: "Close" }).click();
  await hero(page).locator("button[data-key]:enabled").first().waitFor();
  const looks = await page.evaluate(async () => {
    const buttons = () => [...document.querySelectorAll("[data-part=needs] button[data-key]")], first = buttons()[0].textContent;
    buttons()[0].click();
    while (buttons()[0].textContent === first) await new Promise(requestAnimationFrame);
    return buttons().map(button => [button.disabled, Number(getComputedStyle(button).opacity)]);
  });
  assert.deepEqual(looks, [[true, .42], [true, .42]]);
});

test("T1126 S14: on a phone the question and all its answers show on the first screen, above the bar", async t => {
  const at = await board(t, "question"), page = await open(t, at, { hash: `#pair=${startLink(at.stateDir)}`, width: 390, height: 844 }), answers = hero(page).locator("button[data-key]");
  await page.getByRole("button", { name: "Close" }).click();
  await answers.first().waitFor();
  const last = await answers.last().boundingBox(), bar = await page.locator(".nav").boundingBox();
  assert.ok(last.y + last.height <= bar.y, `the answers end at ${last.y + last.height} px, the bar starts at ${bar.y} px`);
});

test("T1631 widths and themes: nothing is wider than the screen, each text meets AA contrast, and on a phone each control is at least 44 px tall", async t => {
  for (const [state, paired] of [["question"], ["question", true], ["stopped"], ["damaged"], ["first"]]) {
    const f = await board(t, state);
    for (const theme of ["dark", "light"]) for (const width of [1440, 900, 390]) {
      const page = await open(t, f, { width, theme, ...paired && { hash: `#pair=${startLink(f.stateDir)}` } }), at = `${state}${paired ? ", paired" : ""}, ${width} px, ${theme}`;
      await page.locator(paired ? "[data-part=needs] button[data-key]:enabled" : "[data-part]").first().waitFor();
      if (paired) { await page.getByRole("button", { name: "Close" }).click(); await page.keyboard.press("j"); await page.locator(".b kbd:visible").first().waitFor(); }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= width, `${at}: no sideways scroll`);
      assert.deepEqual((await page.evaluate(measureContrast)).filter(item => item.ratio < item.need), [], `${at}: AA contrast`);
      if (width === 390) assert.deepEqual(await page.locator("a:visible, button:visible").evaluateAll(all => all.filter(item => !item.closest("p") && item.getBoundingClientRect().height < 43.5 && !item.closest(".skip") && !item.matches(".skip")).map(item => item.textContent)), [], `${at}: touch size`);
      await page.context().close();
    }
  }
});

test("T1631 menu: it holds the theme, the projects, the keys, the pairing and the stop; Esc closes it and gives the focus back; the first Tab goes to the page", async t => {
  const page = await open(t, await board(t, "question")), button = page.getByRole("button", { name: "Board menu" });
  await hero(page).waitFor();
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.textContent), "Go to the page");
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => document.activeElement.id), "main");
  await button.click();
  const menu = page.getByRole("dialog", { name: "Board" });
  assert.deepEqual((await lines(menu.locator(".mi"))).map(line => line.split(" | ")[0]), ["Light or dark", "Projects", "Keys", "This browser", "About this board", "Stop the board"]);
  await menu.getByRole("button", { name: /Light or dark/ }).click();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "light");
  await menu.getByRole("button", { name: /^About/ }).click();
  await page.getByRole("dialog", { name: "About this board" }).getByText(/sage runs AI agents on code projects/).waitFor();
  await page.getByRole("button", { name: "‹ Board" }).click();
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Board menu");
});

test("T1631 unpaired and read-only: Now shows the question with no button to answer, and says how to answer", async t => {
  const page = await open(t, await board(t, "question"));
  await hero(page).waitFor();
  assert.equal(await hero(page).getByRole("button", { name: PICK }).count(), 0);
  assert.match(await hero(page).innerText(), /This browser only reads\. Pair it once, then answer here\./);
  assert.equal(await hero(page).locator("code").textContent(), "show board");
  const reads = await open(t, await board(t, "question", { writes: false }));
  assert.match(await hero(reads).innerText(), /This board only reads\. Answer in the chief's chat\./);
});

test("T1631 lost link: the page keeps its last read, says its time, and never says that all is live", async t => {
  const f = await board(t, "question"), page = await open(t, f);
  await hero(page).waitFor();
  await f.server.close();
  await page.locator(".banner", { hasText: "The board lost its link to this Mac's server." }).waitFor();
  assert.match(await page.locator("header .live").textContent(), /^not updated since \d\d:\d\d$/);
  assert.equal(await rowsOf(page).count(), 8);
});

test("T1631: an answered question of a project shows on Now of that project only", async t => {
  const page = await open(t, await board(t, "question"), { hash: `#now?p=${MAPS}` });
  await hero(page).locator(".q", { hasText: "Approve the design of Start page?" }).waitFor();
  const item = { key: key(SHOP, "G1"), gateId: "G1", logbook: `shared/${SHOP}`, owner: "C1", question: "Can a viewer copy a shared list into their own lists?", answer: PICK, at: new Date().toISOString(), task: { key: key(SHOP, "T1"), name: "Shared lists" }, project: SHOP };
  await page.evaluate(item => window.boardSend({ upsert: { answered: [item] }, remove: { needs: [item.key] }, counts: { answered: 1, needs: 2 } }), item);
  await page.waitForFunction(() => document.querySelector(".nav .ct").textContent.startsWith("2"));
  assert.equal(await page.locator("[data-answered]").count(), 0);
  await page.locator(".scope [data-project=all]").click();
  await page.locator("[data-answered]", { hasText: `Sent: ${PICK} for Shared lists` }).waitFor();
});
