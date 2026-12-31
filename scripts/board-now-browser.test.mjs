import "./test-env.mjs";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { buildBoardModel } from "../packages/sage-core/board-model.mjs";
import { readBoardSources } from "../packages/sage-core/board-reader.mjs";
import { headlineText } from "../packages/sage-core/board-render.mjs";
import { NEEDS } from "../packages/sage-core/state-words.mjs";
import { startLink } from "../plugins/sage/board/access.mjs";
import { largeFolder } from "./fixtures/board-large.mjs";
import { NOW_STATES, PICK } from "./fixtures/board-now.mjs";
import { measureContrast } from "./fixtures/contrast.mjs";
import { editTable } from "./fixtures/logbook-edit.mjs";
import { DAMAGED, OVER_LIMIT, board, hashOf, minutesLater, nextFrame, open, openPaired, repainted } from "./fixtures/now-page.mjs";

const SHOP = "sample-shop-5a0b1c", NOTES = "sample-notes-6b1c2d", MAPS = "sample-maps-7c2d3e", key = (project, id) => `shared/${project}/${id}`, q = encodeURIComponent;
const hero = page => page.locator("[data-part=needs]"), rowsOf = page => page.locator("[data-part=work] .trow");
const lines = async locator => (await locator.allInnerTexts()).map(text => text.replace(/\s*\n\s*/g, " | "));

test("T1677 Now: each question with its project, what changed today, and only the tasks that move; what waits is a count that links to it", async t => {
  const page = await open(t, await board(t, "question")), others = hero(page).locator(".qrow"), link = name => page.locator("[data-part=work] .rest a", { hasText: name });
  await hero(page).waitFor();
  assert.deepEqual(await page.locator("main h2").allInnerTexts(), ["Needs you 3 questions", "Projects", "Today", "Your work now 5 tasks move"]);
  assert.equal(await hero(page).locator(".q").textContent(), "Can a viewer copy a shared list into their own lists?", "the oldest question comes first");
  assert.equal(await hero(page).getByText("Sample shop · Shared lists · asked 3 h ago").count(), 1);
  assert.deepEqual(await lines(others), ["Send crash reports on their own, or ask each time? | Sample notes · 42 min ago", "Approve the design of Start page? | Sample maps · 15 min ago"]);
  assert.equal(await others.first().getAttribute("href"), `#needs?q=${q(key(NOTES, "G1"))}`);
  assert.deepEqual((await lines(rowsOf(page))).map(line => line.split(" | ").slice(0, 3).join(" | ")), ["Price alerts | Sample shop | fixing a problem · in Build since 11:42", "Slow uploads | Sample maps | in Build since 11:42", "Search filters | Sample notes | in Build since 11:42", "Checkout fix | Sample shop | in Review since 11:42", "Tag colours | Sample notes | in Plan since 11:42"]);
  assert.match((await rowsOf(page).locator(".sr").allTextContents())[0], /^, now in Build\. Build since \d\d:\d\d, Lead since \d\d:\d\d$/);
  assert.deepEqual([await link("3 tasks wait for you").getAttribute("href"), await link("3 tasks stand still").getAttribute("href")], ["#work?view=list&q=asks", "#work?view=list&q=still"]);
  assert.deepEqual(await lines(page.locator("[data-part=projects] li")), ["Sample maps | 1 task moves, 2 with no agent | 1 question", "Sample notes | 2 tasks move, 1 done today | 1 question", "Sample shop | 2 tasks move, 1 with no agent, 2 done today | 1 question"]);
  assert.match((await lines(page.locator("[data-part=since] li")))[0], /^Order emails \| \d\d:\d\d \| Sample shop · Buyers get one email for each order\. Before, some got two\.$/);
  assert.match(await page.title(), /^\(3\) Now/);
});

test("T1631 states: calm, no agent at work, a stopped agent, an unread logbook, the first visit and each project archived", async t => {
  const page = async state => { const shown = await open(t, await board(t, state)); await shown.locator("[data-part]").first().waitFor(); return shown; };
  const calm = await page("calm");
  assert.match(await hero(calm).innerText(), /Nothing needs you\.\s+\d tasks move by themselves\./);
  assert.equal(await calm.locator(".nav .ct:visible").count(), 0);
  const still = await page("still");
  assert.match(await hero(still).innerText(), /^Nothing moves\.\s+No agent works on your 11 started tasks, and no question waits for you\.\s+Paste the request in the chat of each chief\.\s+No agent works on any started task\. Go on with the work, or tell me what stops it\.\s+Copy the request\s+See the 11 tasks/);
  assert.match((await lines(still.locator("[data-part=work]")))[0], /^Your work now no task moves \| See all on Work \| Price alerts \| Sample shop · no agent \| Map colours \| Sample maps · no agent for 3 days/);
  const stopped = await page("stopped");
  assert.equal(await hero(stopped).count(), 0, "a problem never stands beside the words that nothing needs you");
  assert.match(await stopped.locator("[data-part=problems]").innerText(), /^Slow uploads in Sample maps stands still\.\s+The chief gave its last sign at 10:00, so nobody may see it\. 1 task waits: Slow uploads\.\s+Paste the request in the chief's chat\. If that chat is gone, open a chat in the project's folder and paste the request\.\s+Copy the request\s+See the task$/);
  assert.equal(await stopped.locator(".nav .ct.bad").textContent(), "1 problem");
  const damaged = await page("damaged");
  assert.match(await damaged.locator(".banner").innerText(), /^The board cannot read all of Sample notes\. This page leaves out its agents\.\s+Copy the request$/);
  assert.equal(await hero(damaged).locator(".q").textContent(), "Nothing that the board can read needs you.");
  assert.deepEqual((await lines(rowsOf(damaged).filter({ hasText: "Crash reports" }))), []);
  assert.equal(await damaged.getByText(/cannot (?:read|say|see)/).count(), 1, "F-T1631-17: the page says it once");
  assert.equal(await damaged.locator(".nav .ct:visible").count(), 0);
  assert.equal((await lines(damaged.locator("[data-part=projects] li")))[0], "Sample notes | 1 task done today | a problem", "the board does not count tasks with no agent when it cannot read the agents");
  const first = await page("first");
  assert.equal(await first.locator("[data-part=start] .q").textContent(), "Start sage in a project, and its work shows here.");
  assert.deepEqual([await first.locator("[data-part=start] code").textContent(), await first.locator(".ex").count(), await first.locator(".scope").count()], ["sage mode", 2, 0]);
  const archived = await page("archived");
  assert.match(await archived.locator("[data-part=start] .q").textContent(), /^Every project is archived\./);
  await archived.getByRole("button", { name: "See the archived projects" }).click();
  assert.equal(await archived.getByRole("dialog", { name: "Projects" }).locator(`[data-project="${SHOP}"]`).count(), 1);
});

const ASK = { question: "Can a viewer copy a shared list?", options: "Yes|No", recommendation: "Yes" }, SENT = { ...ASK, answered: JSON.stringify({ via: "board", at: new Date().toISOString(), answer: "Yes" }) };
const alpha = { name: "Alpha", state: "building", agents: ["lead", "implementer"] }, beta = { name: "Beta", state: "building", last: 5 }, idle = { ...beta, name: "Alpha" };
const shopAnd = (tasks, more) => [{ id: SHOP, name: "Sample shop", tasks, ...more }, { id: NOTES, name: "Sample notes", tasks: [{ name: "Search filters", state: "building", agents: ["implementer"] }] }];
const MOVES = n => `Nothing needs you. | ${n} task${n === 1 ? " moves by itself" : "s move by themselves"}.`, STILL = n => `Nothing moves. | No agent works on your ${n === 1 ? "started task" : `${n} started tasks`}, and no question waits for you.`;
const CALM = "Nothing needs you.";
const TRUTH = [
  ["an agent at work, and a task with none", [alpha, beta], [1, 1], MOVES(1)],
  ["no agent on each task", [idle, beta], [0, 2], STILL(2)],
  ["nothing started", [{ name: "Alpha", state: "framed" }], [0, 0], "Nothing needs you. | No task moves now."],
  ["a question while agents work", [{ ...alpha, asks: ASK, asked: 1 }, beta], [0, 1], ASK.question],
  ["a question and no agent", [{ ...idle, asks: ASK, asked: 1 }], [0, 0], ASK.question],
  ["an answer that waits for the chief, while agents work", [{ ...alpha, asks: SENT, asked: 1 }, beta], [1, 1], CALM],
  ["an answer that waits for the chief, and no agent", [{ name: "Alpha", state: "awaiting-you", asks: SENT, asked: 1 }], [0, 0], CALM],
  ["a merged task with a question", [{ name: "Alpha", state: "merged", last: 1, asks: ASK, asked: 0.5 }, beta], [0, 1, 1], ASK.question],
  ["a stopped agent", [{ ...idle, failed: 0.4 }, beta], [0, 1], "Alpha in Sample shop stands still.", { chief: "quiet" }],
  ["a new agent in place of a stopped one", [{ ...alpha, failed: 0.4 }, beta], [1, 1], MOVES(1), { chief: "quiet" }],
  ["on hold, with an agent and with none", [{ ...alpha, state: "held" }, { ...beta, state: "held" }], [1, 1], MOVES(1)],
  ["agents that the board cannot read", [{ ...alpha, asks: SENT, asked: 1 }, beta], null, "Nothing that the board can read needs you.", { damaged: true }],
];
test("F-T1631-56, F-T1631-63: for each mix of started tasks, the counts, the sentence, its request and the Projects card of Now are true, with all projects and with one, and agree with Agents and the chat board", { timeout: 120_000 }, async t => {
  for (const [mix, tasks, count, says, more] of TRUTH) {
    const f = await board(t, shopAnd(tasks, more)), [moving, still, done = 0] = count ?? [0, 0], agents = count ? tasks.reduce((n, task) => n + (task.agents?.length ?? 0), 0) : 0, page = await open(t, f, { hash: `#now?p=${SHOP}` });
    const card = async () => (await page.locator(":is([data-part=needs], [data-part=problems]) :is(p:not(.sent), h2.rd)").allInnerTexts()).join(" | "), work = page.locator("[data-part=work]"), counts = async () => [await work.locator(".count").allTextContents(), await work.locator(".rest a", { hasText: "still" }).allTextContents()];
    const asksToo = mix === "a question while agents work", words = n => count ? n ? `${n} ${n === 1 ? "task moves" : "tasks move"}` : "no task moves" : n ? `${n}+ tasks move` : null;
    const counted = (n, none, all, stands = none + says.includes("stands still")) => [[words(n)].filter(text => text && (n || all || !asksToo)), stands && (n || !says.startsWith("Nothing moves.")) ? [`${stands} ${stands === 1 ? "task stands" : "tasks stand"} still`] : []];
    await page.locator("[data-part=since]").waitFor();
    assert.ok((await card()).startsWith(says), `${mix}: ${await card()}`);
    assert.deepEqual(await counts(), counted(moving, still), mix);
        const request = hero(page).getByRole("button", { name: "Copy the request" });
    if (says.startsWith("Nothing moves.")) {
      await page.evaluate(() => { navigator.clipboard.writeText = async text => { window.copied = text; }; });
      await request.click();
      assert.equal(await page.evaluate(() => window.copied), "No agent works on any started task. Go on with the work, or tell me what stops it.", mix);
    } else if (!says.includes("stands still")) assert.equal(await request.count(), 0, mix);
    await page.locator(".scope [data-project=all]").click();
    await page.locator('.scope [data-project=all][aria-current]').waitFor();
    assert.deepEqual(await counts(), counted(moving + 1, still), `${mix}, all projects`);
    const row = (await lines(page.locator(`[data-part=projects] [data-project="${SHOP}"]`)))[0], facts = [moving && `${moving} ${moving === 1 ? "task moves" : "tasks move"}`, still && `${still} ${moving ? "" : still === 1 ? "task " : "tasks "}with no agent`, done && `${done} done today`].filter(Boolean).join(", ");
    assert.ok(row.startsWith(["Sample shop", facts].filter(Boolean).join(" | ")), `${mix}: ${row}`);
    if (count && says.startsWith("Nothing ")) {
      assert.ok((await card()).startsWith(says === CALM ? CALM : MOVES(moving + 1)), `${mix}, all projects: ${await card()}`);
      const chat = headlineText(buildBoardModel(readBoardSources([{ id: "shared", path: f.logbooks, label: "Shared" }], { now: f.now.getTime() }), { now: f.now.toISOString() }));
      assert.equal(chat, `All is well: ${moving ? `Nothing needs you. ${agents + 1} agents work on ${moving + 1} tasks in 2 projects.` : "Sample notes: 1 agent works on Search filters. Nothing needs you."}`, mix);
    }
    await page.goto(`${f.origin}/app/#agents`);
    await page.locator(".agentspage").waitFor();
    assert.equal(await page.locator(".acards [data-run]:has(.lab:not(:empty))").filter({ hasNotText: "! failed" }).count(), agents + 1, mix);
    await page.context().close();
  }
});

test("F-T1677-41, F-T1677-46: each count under Your work now opens exactly the tasks that it counts, with all projects and with one; the page shows this filter, and clears it back to the owner's own", async t => {
  const moving = Array.from({ length: 9 }, (_, i) => `Sample part ${i + 1}`), shop = [...moving.map(name => ({ ...alpha, name })), { name: "Shared lists", state: "awaiting-you", asks: ASK, asked: 1 }, { name: "Start page", state: "awaiting-you", asks: SENT, asked: 1 }, { ...beta, name: "Gift wrap" }];
  const stopped = { id: MAPS, name: "Sample maps", chief: "stopped", tasks: [{ ...beta, name: "Map colours" }, { ...beta, name: "Map tiles" }] }, asks = ["1 task waits for you", ["Shared lists"]], started = ["1 more task is started", ["Start page"]];
  const page = await open(t, await board(t, [...shopAnd(shop), stopped]), { hash: "#work?view=list" }), counts = page.locator("[data-part=work] .rest a"), filter = page.locator("p.find"), own = page.locator(".find input");
  await own.fill("Gift");
  for (const [project, ...expected] of [
    ["all", ["See all 10 tasks that move", [...moving, "Search filters"], "10 tasks move"], asks, ["3 tasks stand still", ["Gift wrap", "Map colours", "Map tiles"]], started],
    [MAPS, ["2 tasks stand still", ["Map colours", "Map tiles"]]],
    [SHOP, ["See all 9 tasks that move", moving, "9 tasks move"], asks, ["1 task stands still", ["Gift wrap"]], started],
  ]) {
    await page.locator(".nav [data-bar=now]").click();
    await page.locator(`.scope [data-project="${project}"]`).click();
    await page.locator(`.scope [data-project="${project}"][aria-current]`).waitFor();
    assert.deepEqual(await counts.allTextContents(), expected.map(([text]) => text), project);
    for (const [text, names, says = text] of expected) {
      await counts.filter({ hasText: text }).click();
      await filter.waitFor();
      while (await page.locator(".wgroup .kmore").count()) await page.locator(".wgroup .kmore").first().click();
      assert.deepEqual([await filter.textContent(), (await page.locator(".wr b").allTextContents()).sort()], [`${says}Clear the filter`, names], `${project}: ${text}`);
      await page.goBack();
      await counts.first().waitFor();
    }
  }
  await counts.filter({ hasText: "stands still" }).click();
  await filter.getByRole("link", { name: "Clear the filter" }).click();
  await own.waitFor();
  assert.deepEqual([await own.inputValue(), await page.locator(".wr b").allTextContents(), await hashOf(page)], ["Gift", ["Gift wrap"], `#work?view=list&p=${SHOP}`], "the owner's own filter is back");
});

test("F-T1631-56, F-T1631-63: before an answer, just after it and after its Undo, Now says which tasks move", async t => {
  const works = { ...alpha, asks: ASK, asked: 1 };
  for (const [tasks, before, after] of [[[works, beta], [], "1 task moves"], [[works], [], "1 task moves"], [[{ name: "Alpha", state: "awaiting-you", asks: ASK, asked: 1 }], ["no task moves"], "no task moves"]]) {
    const f = await board(t, shopAnd(tasks)), page = await openPaired(t, f, SHOP);
    await page.locator(`.scope [data-project="${SHOP}"]`).click();
    await page.locator(`.scope [data-project="${SHOP}"][aria-current]`).waitFor();
    const card = hero(page).locator("p"), work = page.locator("[data-part=work]"), count = work.locator(".count"), asks = async () => { await card.filter({ hasText: ASK.question }).waitFor(); assert.deepEqual([await count.allTextContents(), await work.locator(".rest a", { hasText: "waits for you" }).count()], [before, 1]); };
    await asks();
    await hero(page).getByRole("button", { name: "Yes" }).click();
    await page.locator("[data-answered] button:enabled").waitFor();
    assert.deepEqual([await card.filter({ hasText: CALM }).count(), await count.allTextContents(), await work.locator(".hd, .rest").filter({ hasText: "waits for you" }).count()], [1, [after], 0], "the answered task does not wait for the owner");
    await page.getByRole("button", { name: "Undo" }).click();
    await asks();
  }
});

const FILTER = `?p=${NOTES}`, TASK = key(NOTES, "T1");
const ADDRESSES = { Now: `#now${FILTER}`, "Needs you": `#needs${FILTER}`, Work: `#work${FILTER}`, "The list": `#work?view=list&p=${NOTES}`, Agents: `#agents${FILTER}`, Results: `#results${FILTER}`, Task: `#work?p=${NOTES}&open=${q(TASK)}`, "Its design": `#work?p=${NOTES}&open=${q(`${TASK}/design`)}`, Agent: `#work?p=${NOTES}&open=${q(`${TASK}/R1`)}` };
const FALSE_WITHOUT = {
  decisions: /Nothing yet today|Sample notes\n[^\n]*done today|\b0\s+pull requests merged/i,
  runs: /No agent is running|No agent works|\b0 of \d+|has no agent|No agent has run|(?:Artifacts|Log|Reports ·) 0|Brief · none|\b0 h\b|\b0 runs/i,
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
      if (table === "tasks" && ["Task", "Its design", "Agent"].includes(name)) continue;
      const at = `${name} without ${table}`;
      await page.goto("about:blank");
      await page.goto(`${f.origin}/app/${hash}`);
      await page.locator(".banner").waitFor();
      await page.locator("[aria-busy], .loading, .sk").first().waitFor({ state: "detached" });
      assert.deepEqual(await page.locator(".banner p").allInnerTexts(), [`The board cannot read all of Sample notes. This page leaves out ${LEFT_OUT[table]}.`], at);
      assert.equal(await page.locator("[role=alert]").count(), 1, `${at}: one place`);
      const wrong = FALSE_WITHOUT[table].exec((await page.locator("main, .side").allInnerTexts()).join("\n"));
      if (wrong) said.push(`${at}: ${wrong[0]}`);
      assert.equal(await page.locator("header .live").textContent(), "live", `${at}: the page is current`);
    }
    await page.goto(`${f.origin}/app/#work?p=${SHOP}`);
    await page.locator(".kan").waitFor();
    assert.equal(await page.locator(".banner").count(), 0, "a page of another project has no note");
  }
  assert.deepEqual(said, []);
});

test("T1677, F-T1677-5: with one project, or with one chosen, Now has no card of projects and no project after a name; a due time is amber in the row of its question", async t => {
  const f = await board(t, "question", { edit: root => { const file = join(root, NOTES, "gates/G1.json"), gate = JSON.parse(readFileSync(file, "utf8")); gate.message.blocks.push({ t: "field", label: "Due", text: "before 20:00" }); writeFileSync(file, JSON.stringify(gate)); } }), page = await open(t, f);
  const due = hero(page).locator(".qrow", { hasText: "Send crash reports" }).locator(".am");
  assert.equal(await due.innerText(), "before 20:00");
  assert.equal(await page.locator("[data-part=projects]").count(), 1);
  const one = await board(t, [{ id: SHOP, name: "Sample shop", tasks: [{ name: "Alpha", state: "building", agents: ["implementer"] }, { name: "Beta", state: "awaiting-you", asks: ASK, asked: 1 }, { name: "Gamma", state: "merged", last: 1, got: "It works." }] }]);
  for (const [origin, hash] of [[f.origin, `#now?p=${SHOP}`], [one.origin, "#now"]]) {
    await page.goto(`${origin}/app/${hash}`);
    await rowsOf(page).first().waitFor();
    assert.deepEqual([await page.locator("[data-part=projects]").count(), await page.locator(".nowpage").getByText("Sample shop").count()], [0, 0], hash);
  }
});

const view = (page, on) => page.evaluate(on => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => on ? "visible" : "hidden" }); document.dispatchEvent(new Event("visibilitychange")); }, on);
const since = page => page.locator("#since-h").textContent(), markOf = page => page.evaluate(() => JSON.parse(localStorage.getItem("board-seen")).mark);
test("T1677: Since you looked starts after 30 minutes out of view, on each page and with two tabs; a reload and a shorter time leave it, and nothing goes to the board", async t => {
  const f = await board(t, "question"), page = await open(t, f), posts = [], at = f.now.getTime(), clock = async (minutes, ...pages) => { for (const one of pages) await one.clock.setFixedTime(new Date(at + minutes * 60_000)); };
  page.on("request", request => { if (request.method() === "POST") posts.push(request.url()); });
  await page.locator("[data-part=since] li").first().waitFor();
  assert.deepEqual([await since(page), await page.locator(".new").count()], ["Today", 0], "no earlier look");
  await view(page, false); await clock(29, page); await view(page, true);
  assert.equal(await markOf(page), null, "29 minutes");
  await page.locator(".nav [data-bar=work]").click();
  await view(page, false); await clock(60, page); await view(page, true);
  assert.equal(await markOf(page), at + 29 * 60_000, "31 minutes, on another page");
  await page.reload();
  await page.locator(".nav [data-bar=now]").click();
  assert.equal(await since(page), "Since you looked, 31 min ago", "after a reload");
  await page.getByText("Nothing new. These were the last three.").waitFor();
  assert.equal(await page.locator("[data-part=since] li").count(), 3);
  const tab = await page.context().newPage();
  await clock(61, tab); await tab.goto(`${f.origin}/app/`); await tab.locator("#since-h").waitFor();
  await view(page, false); await minutesLater(tab, f.now, 85); await clock(100, page); await view(page, true);
  assert.equal(await markOf(page), at + 29 * 60_000, "the other tab was in view");
  await view(tab, false); await view(page, false); await clock(140, page, tab); await view(tab, true); await view(page, true);
  assert.deepEqual([await markOf(page), await since(page), await since(tab)], [at + 100 * 60_000, "Since you looked, 40 min ago", "Since you looked, 40 min ago"]);
  assert.deepEqual(posts, []);
});

test("T1677: Since you looked counts the results, the questions and the stopped projects after the last look, each a link to them, and marks the new results also on Results", async t => {
  const f = await board(t, "question"), page = await open(t, f, { seen: 0.6 }), sum = page.locator(".sum a");
  await sum.first().waitFor();
  assert.deepEqual([await since(page), (await sum.allInnerTexts()).map(text => text.replace(/\s+/g, " "))], ["Since you looked, 36 min ago", ["1 task done", "1 new question"]]);
  assert.deepEqual(await sum.evaluateAll(all => all.map(link => link.getAttribute("href"))), ["#results", `#needs?q=${q(key(MAPS, "G1"))}`]);
  assert.deepEqual(await page.locator("[data-part=since] .new").allTextContents(), ["Order emails, new"]);
  await sum.first().click();
  await page.locator(".resultspage .new").waitFor();
  assert.deepEqual(await page.locator(".resultspage .new").allTextContents(), ["Order emails, new"]);
});

test("T1631 loading: the bar and the title show at once and say that the board reads, then gray shapes stand where the cards will be", async t => {
  const page = await open(t, await board(t, "question"), { hold: true }).catch(() => null);
  assert.ok(page);
  await page.locator("main .sk").first().waitFor();
  assert.equal(await page.locator("h1").textContent(), "Now");
  assert.match(await page.locator("header .live").textContent(), /^reading$/);
  assert.deepEqual([await page.locator("main .q, main .trow").count(), await page.locator(".nav .ct:visible").count()], [0, 0], "no invented task or count");
});

test("F-T1679-94 loading: when the data comes, the first box, the title and the pages in the bar stay where they are, and no control stands in the page before", { timeout: 120_000 }, async t => {
  const f = await board(t, "large"), all = [1024, 1440, 1920];
  const places = page => page.evaluate(() => ["main :is(.nc, .kcol)", "h1", ".nav [aria-current]"].map(name => { const { x, y } = document.querySelector(name).getBoundingClientRect(); return name.startsWith("main") ? y : [x, y]; }));
  for (const [hash, widths] of [["#now", [1440]], ["#needs", [1440]], ["#work", all], ["#work?view=list", all], ["#work?view=time", all], ["#work?view=order", all], ["#agents", all], ["#agents?view=guides", all], ["#results", [1440]]]) for (const width of widths) {
    const page = await open(t, f, { hash, width, hold: true }), where = `${hash}, ${width} px`;
    await page.locator("main .sk").first().waitFor();
    const before = await places(page);
    assert.equal(await page.locator("main :is(a, button, input)").count(), 0, where);
    await page.context().give();
    await page.locator("main:not([aria-busy]):not(:has(.sk))").waitFor();
    assert.deepEqual(await places(page), before, where);
    await page.context().close();
  }
});

test("T1631 addresses: each old address of the board opens its page", async t => {
  const f = await board(t, "question"), page = await open(t, f), t1 = key(SHOP, "T1");
  const table = [
    ["", "#now", "now"], ["#overview", "#now", "now"], ["#project=sample-shop", "#now?p=sample-shop", "now"], [`#project?key=${SHOP}`, `#now?p=${SHOP}`, "now"], [`#overview?project=${SHOP}`, `#now?p=${SHOP}`, "now"],
    [`#tasks?task=${q(t1)}`, `#work?view=list&open=${q(t1)}`, "work"], [`#tasks?project=${SHOP}`, `#work?view=list&p=${SHOP}`, "work"], ["#pull-requests", "#work?view=list", "work"], ["#agents", "#agents", "agents"], [`#stats?show=${SHOP}`, `#results?p=${SHOP}`, "results"], [`#stats?project=${SHOP}`, `#results?p=${SHOP}`, "results"], ["#stats", "#results", "results"], [`#agents?project=${SHOP}`, `#agents?p=${SHOP}`, "agents"],
    [`#question?key=${q(key(SHOP, "G1"))}`, `#needs?q=${q(key(SHOP, "G1"))}`, "needs"], [`#question?key=${q(key(SHOP, "G1"))}&open=${q("T1/plan.md")}`, `#needs?q=${q(key(SHOP, "G1"))}&open=${q(key(SHOP, "T1/plan.md"))}`, "needs"], [`#needs?p=${NOTES}&q=${q(key(NOTES, "G1"))}`, `#needs?p=${NOTES}&q=${q(key(NOTES, "G1"))}`, "needs"], [`#task?key=${q(t1)}`, `#work?open=${q(t1)}`, "work"], [`#run?key=${q(t1)}&run=R1`, `#work?open=${q(`${t1}/R1`)}`, "work"], [`#milestone?project=${SHOP}`, `#work?view=list&p=${SHOP}`, "work"], ["#not-a-page", "#now", "now"], ["#constructor", "#now", "now"],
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
  assert.deepEqual((await lines(rowsOf(page))).map(line => line.split(" | ")[0]), ["Search filters", "Tag colours"]);
  assert.equal(await page.locator(".nav [data-bar=needs]").getAttribute("href"), `#needs?p=${NOTES}`);
  await page.locator(".nav [data-bar=work]").click();
  await page.locator(".pills [aria-current=true]", { hasText: "Board" }).waitFor();
  assert.equal(await hashOf(page), `#work?p=${NOTES}`);
  await page.locator(".pills a", { hasText: "List" }).click();
  await page.waitForFunction(project => location.hash === `#work?view=list&p=${project}`, NOTES);
  await page.locator(".nav [data-bar=results]").click();
  await page.waitForFunction(project => location.hash === `#results?p=${project}`, NOTES);
  await page.locator(".scope [data-project=all]").click();
  await page.waitForFunction(() => location.hash === "#results");
  const calm = await open(t, await board(t, "calm"));
  await calm.locator(".nav [data-bar=needs]").click();
  await calm.waitForFunction(() => location.hash === "#needs");
  await calm.locator("h1", { hasText: "Needs you" }).waitFor();
  assert.deepEqual([await calm.locator("h1").textContent(), await calm.locator("#ask .q").textContent()], ["Needs you", "Nothing needs you."]);
});

test("T1631 filter with 10 projects and 112 open tasks: three names and the rest in a list with a search; on a phone one button opens the list", async t => {
  const f = await board(t, "large"), page = await open(t, f);
  await hero(page).waitFor();
  assert.deepEqual([await page.locator(".scope a").count(), await page.locator(".scope button:visible").textContent()], [4, "+7 more"]);
  assert.deepEqual([await rowsOf(page).count(), await page.locator("[data-part=projects] li").count(), await page.locator("[data-part=since] li").count()], [8, 6, 3]);
  const named = place => page.locator(`${place} [data-project]:not([data-project=all])`).evaluateAll(all => all.slice(0, 3).map(link => link.dataset.project));
  assert.deepEqual(await named(".scope"), await named("[data-part=projects]"), "F-T1648-14: one order of the projects");
  const marksOf = links => links.map(link => [link.dataset.project, link.querySelector("i")?.className ?? null, link.querySelector(".sr")?.textContent ?? null]);
  const bad = await page.evaluate(() => {
    const { projects, needs } = window.boardModel, project = projects.find(item => !needs.some(need => need.project === item.key)).key;
    window.boardSend({ set: { needs: [...needs.slice(1), { key: `${project}/M9/missing`, kind: "missing", question: "T1 names M9.", more: [], gate: null, task: null, project, askedAt: null }] } });
    return project;
  });
  await page.getByRole("button", { name: "+7 more" }).click();
  const list = page.getByRole("dialog", { name: "Projects" });
  const filter = await page.locator(".scope [data-project]:not([data-project=all])").evaluateAll(marksOf), all = await list.locator("[data-project]").evaluateAll(marksOf);
  assert.deepEqual([all.slice(0, 3), all.find(([project]) => project === bad)], [filter, [bad, "rdsq", ", has a problem"]], "F-T1648-215, F-T1648-227: the list has the order and the marks of the filter");
  assert.equal(await list.locator("[data-project]").count(), 10);
  await list.getByRole("searchbox", { name: "Find a project" }).fill("kit");
  await list.getByRole("link", { name: /Sample kitchen/ }).click();
  await list.waitFor({ state: "detached" });
  assert.equal(await hashOf(page), `#now?p=${largeFolder(9)}`);
  await page.locator(".scope [aria-current=true]", { hasText: "Sample kitchen" }).waitFor();
  assert.equal(await page.locator(".scope button:visible").textContent(), "+7 more", "F-T1648-1: the count holds with a chosen project of the list");
  const phone = await open(t, f, { width: 390, height: 844 });
  await phone.getByRole("button", { name: "Choose a project" }).click();
  await phone.getByRole("dialog", { name: "Projects" }).getByRole("link", { name: /Sample mail/ }).click();
  await phone.waitForFunction(project => location.hash === `#now?p=${project}`, largeFolder(3));
});

test("T1631 repaint: one changed task draws only its row, and a read with no change draws none, with 112 open tasks", async t => {
  const f = await board(t, "large"), page = await open(t, f), row = rowsOf(page).first();
  await row.waitFor();
  const task = await row.getAttribute("data-task"), [, folder, id] = task.split("/");
  await f.server.idle(); await nextFrame(page);
  const before = await page.evaluate(() => window.boardCommits.length);
  await page.evaluate(() => window.boardSend({}));
  await nextFrame(page);
  assert.deepEqual(await repainted(page, before), [], "a delta with no change");
  await page.reload();
  await row.waitFor(); await f.server.idle(); await nextFrame(page);
  const start = await page.evaluate(() => window.boardCommits.length);
  editTable(join(f.logbooks, folder), "tasks", rows => { rows.find(item => item.id === id).name = "A new name"; return rows; });
  await page.locator(".trow b", { hasText: "A new name" }).waitFor();
  await f.server.idle(); await nextFrame(page);
  assert.deepEqual(await repainted(page, start), [`task ${task}`]);
});

test("F-T1398-1: a merge question names its pull request, and says where to merge", async t => {
  const page = await open(t, await board(t, "calm"));
  await hero(page).waitFor();
  const task = key(SHOP, "T2");
  await page.evaluate(({ task, project }) => {
    const need = { key: `${task}/merge/0`, kind: "merge", question: "Autopilot is off.", more: [], recommendation: null, gate: null, task: { key: task, id: "T2", name: "Checkout fix" }, chief: null, project, askedAt: null, pr: "21" };
    window.boardSend({ upsert: { needs: [need] }, counts: { needs: 1 } });
  }, { task, project: SHOP });
  await hero(page).locator(".q", { hasText: "Merge PR 21, Checkout fix, into main?" }).waitFor();
  assert.match(await hero(page).innerText(), /Its pull request is PR 21\.\s+Merge it in the chief's chat\. The chief runs the merge check first\.\s+See the checks first/);
  assert.equal(await hero(page).getByRole("link", { name: "See the checks first" }).getAttribute("href"), `#work?open=${q(task)}`);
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
  for (const [state, part] of [["question", "needs"], ["stopped", "problems"], ["still", "needs"]]) {
    const f = await board(t, state), page = await open(t, f, { hash: `#pair=${startLink(f.stateDir)}` });
    await page.locator(`[data-part=${part}] .btns`).waitFor();
    for (const width of [1440, 900, 390]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await above(page, `[data-part=${part}] .btns`), 16, `${state}, ${width} px`);
    }
  }
  const page = await open(t, await board(t, "calm"), { hash: `#now?p=${MAPS}` });
  await page.getByText("Nothing yet today.").waitFor();
  assert.equal(await above(page, "[data-part=since] h2 + *"), 8, "an empty card");
});

test("F-T1631-12: with few tasks, the rows and the counts of Your work now stay together", async t => {
  const page = await open(t, await board(t, "question"), { hash: `#now?p=${NOTES}` });
  await rowsOf(page).first().waitFor();
  const at = await page.locator("[data-part=work] :is(.trow, .rest)").evaluateAll(all => all.map(item => item.getBoundingClientRect()).map(({ top, bottom, height }) => ({ top, bottom, height })));
  assert.equal(at.length, 3);
  assert.ok(at.slice(0, 2).every(row => row.height <= 80), JSON.stringify(at));
  assert.ok(at.slice(1).every((row, i) => row.top - at[i].bottom <= 72), JSON.stringify(at));
});

test("F-T1631-13, T1679: on a first visit each page shows three steps and, on the first screen, two examples that are marked and do nothing", async t => {
  const f = await board(t, "first");
  for (const hash of ["#now", "#needs", "#tasks", "#pull-requests", "#agents", "#stats"]) {
    const page = await open(t, f, { hash });
    assert.deepEqual(await page.locator(".start li > b").allTextContents(), ["Open a chat", "Turn sage on", "Ask for something"], hash);
    assert.deepEqual(await page.locator(".examples .ex").allTextContents(), ["Example", "Example"]);
    assert.deepEqual(await page.locator(".examples :is(a, button)").evaluateAll(all => all.map(item => item.disabled)), [true, true]);
    const { y, height } = await page.locator(".examples").boundingBox();
    assert.ok(y + height <= 900, `${hash}: the examples end at ${y + height} px`);
    await page.context().close();
  }
});

test("F-T1631-14, F-T1679-102, F-T1679-103: with all projects, each row of Work names its project; each project and milestone name shows in full, and no word of it breaks, on Now and in the list", { timeout: 120_000 }, async t => {
  const f = await board(t, "question");
  for (const [name, row] of [["work?", ".kc"], ["work?view=list&", ".wr[data-task]"]]) {
    const all = await open(t, f, { hash: `#${name}` }), one = await open(t, f, { hash: `#${name}p=${SHOP}` });
    for (const page of [all, one]) await page.locator(row).first().waitFor();
    assert.deepEqual((await lines(all.locator(row))).filter(line => !/Sample (?:shop|notes|maps)/.test(line)), [], name);
    assert.deepEqual((await lines(one.locator(row))).filter(line => /Sample shop/.test(line)), [], `${name}: one project needs no name`);
  }
  const NAMES = ["sage", "trip-planner (checkouts/trip-planner)", "trip-planner (checkouts/trip-planner-copy)"], GOALS = ["Fewer people leave the checkout before they pay", "Pages for warehousepayments/partnerpayments"];
  const [each] = NOW_STATES.each, books = [{ ...each, milestones: each.milestones.map((item, i) => ({ ...item, name: GOALS[i] })) }, ...NOW_STATES.question.slice(1)];
  const named = await board(t, books.map((book, i) => ({ ...book, name: NAMES[i] })));
  for (const width of [1024, 1440, 1920]) for (const [hash, cell, expected] of [["#now", ".trow .proj", NAMES], ["#work?view=list", ".wr[data-task] > :nth-child(2)", NAMES], [`#work?view=list&p=${SHOP}`, ".wr[data-task] > :nth-child(2)", ["", ...GOALS]]]) {
    const page = await open(t, named, { hash, width }), at = `${hash}, ${width} px`;
    await page.locator(cell).first().waitFor();
    const names = await page.locator(cell).evaluateAll(all => all.map(item => {
      const range = document.createRange(), walk = document.createTreeWalker(item, NodeFilter.SHOW_TEXT), letters = [];
      for (let text; (text = walk.nextNode());) for (let i = 0; i < text.length; i++) { range.setStart(text, i); range.setEnd(text, i + 1); letters.push([text.data[i], range.getBoundingClientRect().top]); }
      return { name: item.textContent, cut: item.scrollWidth > item.clientWidth, broken: letters.some(([letter, top], i) => i && /\w/.test(letter) && /\w/.test(letters[i - 1][0]) && top - letters[i - 1][1] > 4) };
    }));
    assert.deepEqual([...new Set(names.map(({ name }) => name))].sort(), expected.toSorted(), at);
    assert.deepEqual(names.filter(({ cut, broken }) => cut || broken), [], at);
    const columns = await page.locator(".wr").evaluateAll(all => all.map(row => [...row.children].map(item => Math.round(item.getBoundingClientRect().left)).join()));
    assert.ok(new Set(columns).size <= 1, `${at}: each column stands at one place in each group`);
    await page.context().close();
  }
});

test("F-T1635-16, F-T1635-17, F-T1635-18, F-T1635-19: with project names of 60 letters, no page scrolls sideways, the header fits and the name sage stays on one line, with and without a panel, also in a wider font", { timeout: 120_000 }, async t => {
  const NAMES = ["warehouse-label-printing-for-the-regional-distribution-teams", "internationalization-toolkit-for-each-sample-shop-and-market", "sample-planner (checkouts/clients/2026/sample-planner-copy2)"];
  const f = await board(t, NOW_STATES.question.map((book, i) => ({ ...book, name: NAMES[i] }))), wrong = [];
  for (const width of [1024, 1280, 1440]) {
    const page = await open(t, f, { width });
    for (const hash of ["now", "needs", "work", "work?view=list", "agents", "results", `work?open=${encodeURIComponent(`shared/${SHOP}/T2`)}`, `work?view=list&open=${encodeURIComponent(`shared/${SHOP}/T2`)}`]) {
      await page.goto(`${f.origin}/app/#${hash}`);
      await page.locator("main h1").waitFor();
      if (hash.includes("open=")) await page.locator(".side h2").waitFor();
      for (const wider of ["0em", "0.08em"]) {
        const { over, header, logo } = await page.evaluate(wider => {
          const range = document.createRange(), top = document.querySelector("header.top"), letters = new CSSStyleSheet();
          letters.replaceSync(`* { letter-spacing: ${wider} !important; }`);
          document.adoptedStyleSheets = [letters];
          range.selectNodeContents(document.querySelector(".logo").lastChild);
          return { over: document.documentElement.scrollWidth - document.documentElement.clientWidth, header: top.scrollWidth - top.clientWidth, logo: range.getClientRects().length };
        }, wider);
        if (over > 0 || header > 0 || logo !== 1) wrong.push({ width, hash: hash.slice(0, 20), wider, over, header, logo });
      }
    }
  }
  assert.deepEqual(wrong, []);
});

test("F-T1631-19, T1648: the next question looks ready as soon as it shows", async t => {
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
  assert.deepEqual(looks, [[false, 1], [false, 1]]);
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
      if (paired) { await page.getByRole("button", { name: "Close" }).click(); for (const key of "jk") await page.keyboard.press(key); await page.locator(".b kbd:visible").first().waitFor(); }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= width, `${at}: no sideways scroll`);
      assert.deepEqual((await page.evaluate(measureContrast)).filter(item => item.ratio < item.need), [], `${at}: AA contrast`);
      if (width === 390) assert.deepEqual(await page.locator("a:visible, button:visible").evaluateAll(all => all.filter(item => !item.closest("p") && item.getBoundingClientRect().height < 43.5 && !item.closest(".skip") && !item.matches(".skip")).map(item => item.textContent)), [], `${at}: touch size`);
      await page.context().close();
    }
  }
});

test("T1631 menu: it holds the theme, the projects, the keys, the pairing and the stop; Esc closes it and gives the focus back; the first Tab goes to the page", async t => {
  const page = await open(t, await board(t, "question")), button = page.getByRole("button", { name: "Menu" });
  await hero(page).waitFor();
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.textContent), "Go to the page");
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => document.activeElement.id), "main");
  await button.click();
  const menu = page.getByRole("dialog", { name: "Menu" });
  assert.deepEqual((await lines(menu.locator(".mi"))).map(line => line.split(" | ")[0]), ["Light or dark", "Tell me when a question comes", "Projects", "Keys", "This browser", "About this board", "Stop the board"]);
  const linesOf = () => menu.locator(".mi > .mono").evaluateAll(all => all.map(value => { const text = document.createRange(); text.selectNodeContents(value); return [value.textContent, text.getClientRects().length]; }));
  const inOneLine = async theme => { for (const width of [1024, 1440]) { await page.setViewportSize({ width, height: 900 }); assert.deepEqual(await linesOf(), [[theme, 1], ["off", 1]], `F-T1679-86: each value is in one line at ${width} px, ${theme}`); } };
  await inOneLine("dark");
  await menu.getByRole("button", { name: /Light or dark/ }).click();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "light");
  await inOneLine("light");
  await menu.getByRole("button", { name: /^About/ }).click();
  await page.getByRole("dialog", { name: "About this board" }).getByText(/sage runs AI agents on code projects/).waitFor();
  await page.getByRole("button", { name: "‹ Menu" }).click();
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Menu");
});

test("T1631 unpaired and read-only: Now shows the answers turned off, and says how to answer; a click on one sends nothing", async t => {
  const page = await open(t, await board(t, "question"));
  await hero(page).waitFor();
  assert.deepEqual(await hero(page).locator("button[data-key]").evaluateAll(all => all.map(button => button.disabled)), [true, true]);
  assert.match(await hero(page).innerText(), /This browser cannot answer yet\. Type show board in a chief's chat, and open the link that it gives you\./);
  await page.evaluate(() => { navigator.clipboard.writeText = async text => { window.copied = text; }; });
  await hero(page).getByRole("button", { name: /^Copy/ }).click();
  assert.equal(await page.evaluate(() => window.copied), "show board");
  const reads = await open(t, await board(t, "question", { writes: false }));
  assert.match(await hero(reads).innerText(), /This board only reads\. Answer in the chief's chat\./);
});

test("T1631 lost link: the page keeps its last read, says its time, and never says that all is live", async t => {
  const f = await board(t, "question"), page = await open(t, f);
  await hero(page).waitFor();
  await f.server.close();
  await page.locator(".banner", { hasText: "The board is not running." }).waitFor();
  assert.match(await page.locator("header .live").textContent(), /^not running$/);
  assert.match(await page.locator(".banner").innerText(), /You see it as it was at \d\d:\d\d\. To start it, type show board in a chief's chat\. Answers wait until then\./);
  assert.equal(await rowsOf(page).count(), 5);
  const widths = () => page.locator("[data-part=work] .tk i").evaluateAll(all => all.map(bar => bar.getBoundingClientRect().width)), before = await widths();
  await minutesLater(page, f.now, 60);
  assert.deepEqual([before.length > 0, await widths()], [true, before], "no bar grows while the board is not running");
});

test("T1631: an answered question of a project shows on Now of that project only", async t => {
  const page = await open(t, await board(t, "question"), { hash: `#now?p=${MAPS}` });
  await hero(page).locator(".q", { hasText: "Approve the design of Start page?" }).waitFor();
  const item = { key: key(SHOP, "G1"), gateId: "G1", logbook: `shared/${SHOP}`, owner: "C1", question: "Can a viewer copy a shared list into their own lists?", answer: PICK, at: new Date().toISOString(), task: { key: key(SHOP, "T1"), name: "Shared lists" }, project: SHOP };
  await page.evaluate(item => window.boardSend({ upsert: { answered: [item] }, remove: { needs: [item.key] }, counts: { answered: 1, needs: 2 } }), item);
  await page.waitForFunction(() => document.querySelector(".nav .ct").textContent.startsWith("2"));
  assert.equal(await page.locator("[data-answered]").count(), 0);
  await page.locator(".scope [data-project=all]").click();
  await page.locator("[data-answered]", { hasText: `Sent. Shared lists: you chose “${PICK}”.` }).waitFor();
});

test("F-T1678-42: nine questions of a real length show on Now with no scroll at 1440 by 900, each row after the first on at most two lines, and a click shows the whole text", async t => {
  const asked = "Shall the shop send the order email again when a buyer changes the address within ten minutes of the payment, or ask the buyer first and keep the old address?";
  const asks = i => ({ name: `Sample part ${i + 1}`, state: "awaiting-you", asked: 9 - i, asks: { question: `${i + 1}: ${asked}`, options: "Send it again|Ask first", recommendation: "Ask first" } });
  const page = await openPaired(t, await board(t, [{ id: SHOP, name: "Sample shop", tasks: [0, 1, 2, 3, 4].map(asks) }, { id: NOTES, name: "Sample notes", tasks: [5, 6, 7, 8].map(asks) }]), [SHOP, NOTES], "#now"), rows = hero(page).locator(".qrow");
  await rows.nth(7).waitFor();
  assert.equal(await rows.count(), 8);
  const { bottom, lines } = await hero(page).evaluate(card => ({ bottom: card.getBoundingClientRect().bottom, lines: [...card.querySelectorAll(".qrow > *")].map(part => Math.round(part.getBoundingClientRect().height / parseFloat(getComputedStyle(part).lineHeight))) }));
  assert.ok(bottom <= 900, `the last question ends at ${bottom} px`);
  assert.ok(lines.every(count => count <= 2), `lines of each part: ${lines}`);
  await rows.last().click();
  assert.equal(await page.locator("#ask .q").textContent(), `9: ${asked}`);
});
