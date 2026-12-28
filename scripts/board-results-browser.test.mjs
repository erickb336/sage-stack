import "./test-env.mjs";
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { NOW_STATES } from "./fixtures/board-now.mjs";
import { measureContrast } from "./fixtures/contrast.mjs";
import { editTable } from "./fixtures/logbook-edit.mjs";
import { board, nextFrame, open, repainted } from "./fixtures/now-page.mjs";

const SHOP = "sample-shop-5a0b1c", NOTES = "sample-notes-6b1c2d", MAPS = "sample-maps-7c2d3e";
const lines = async locator => (await locator.allInnerTexts()).map(text => text.replace(/\s*\n\s*/g, " | "));
const got = page => page.locator(".got li"), costs = page => page.locator(".costs tbody tr"), weeks = page => page.getByRole("group", { name: "Tasks done each week" }).getByRole("button");
const results = async (t, state, view = {}, more) => { const f = await board(t, state, more), page = await open(t, f, { hash: "#results", ...view }); await page.locator(".resultspage").waitFor(); return { f, page }; };
const names = async page => (await lines(got(page))).map(line => line.split(" | ")[0]);

test("T1645 Results: what you got, newest first, in the words of each change, with a line where you last looked", async t => {
  const { page } = await results(t, "question", { seen: 1 });
  assert.deepEqual(await lines(got(page)), ["Order emails | 11:36 | Sample shop · Buyers get one email for each order. Before, some got two.", "Price labels | 11:12 | Sample shop · Each price shows its currency.", "you looked here at 11:00", "Faster search | 10:48 | Sample notes · A search answers in 0.4 seconds. Before, it took 3."]);
  assert.equal(await got(page).first().locator("a").getAttribute("href"), `#work?open=${encodeURIComponent(`shared/${SHOP}/T6`)}`);
  assert.equal(await page.getByRole("link", { name: "Older tasks are in Work, List" }).getAttribute("href"), "#work?view=list");
});

test("T1645: the line keeps its place while you read Results, also after a reload and on Now, and moves when you leave Results", async t => {
  const { f, page } = await results(t, "question", { seen: 1 });
  await page.reload();
  await got(page).first().waitFor();
  assert.equal((await names(page))[2], "you looked here at 11:00");
  editTable(join(f.logbooks, NOTES), "tasks", rows => { rows.find(row => row.id === "T2").state = "merged"; return rows; });
  editTable(join(f.logbooks, NOTES), "decisions", rows => [...rows, { ...rows[0], at: f.now.toISOString(), task: "T2", decision: "state merged" }]);
  await got(page).filter({ hasText: "Search filters" }).waitFor();
  assert.equal((await names(page))[3], "you looked here at 11:00");
  await page.clock.setFixedTime(new Date(f.now.getTime() - 60_000));
  await page.locator(".nav [data-bar=now]").click();
  await page.locator("[data-part=got] li").first().waitFor();
  assert.deepEqual((await lines(page.locator("[data-part=got] li"))).map(line => line.split(" | ")[0]), ["Search filters", "you looked here at 11:59", "Order emails", "Price labels"]);
});

test("T1645: the weeks show the tasks, the agent time and the tokens; a press on a week shows its numbers; the tokens of Codex are a count of their own", async t => {
  const { page } = await results(t, "weeks"), small = async () => (await lines(page.locator(".wtwo > div"))).map(line => line.split(" | ")[1]);
  assert.equal(await weeks(page).count(), 8);
  assert.deepEqual((await page.locator(".got h3").allTextContents()).slice(0, 2), ["Today", "Yesterday"]);
  const labels = await weeks(page).evaluateAll(all => all.map(bar => bar.getAttribute("aria-label")));
  assert.ok(labels.every(label => /^Week of \w+ \d+: \d+ tasks?$/.test(label)), labels.join());
  assert.equal(await weeks(page).last().getAttribute("aria-pressed"), "true", "this week first");
  await weeks(page).nth(5).press("Enter");
  assert.equal(await weeks(page).nth(5).getAttribute("aria-pressed"), "true");
  const [time, tokens] = await small();
  assert.match(time, /^\d+ h$/);
  assert.match(tokens, /^[\d.]+ M and [\d.]+ M in Codex$/);
  const rows = await lines(costs(page));
  assert.deepEqual(rows.map(row => row.split(/\s*\|\s*|\t/)[0]), ["Sample shop", "Sample notes", "Sample maps"]);
  assert.match(rows[0], / M or more$/);
  assert.match(rows[1], / M in Codex or more$/);
  const one = await open(t, { origin: new URL(page.url()).origin, now: new Date(await page.evaluate(() => Date.now())) }, { hash: `#results?p=${NOTES}` });
  await one.locator(".costs").waitFor();
  assert.deepEqual([await costs(one).count(), await one.getByText("What this project got and cost, 8 weeks").count()], [1, 1]);
});

test("F-T1645-14: a token sum without the count of each run says or more, for the week, each project and Codex, and also in the cost of a task", async t => {
  const { f, page } = await results(t, "weeks"), week = async () => (await lines(page.locator(".wtwo > div"))).map(line => line.split(" | ")[1]), tokens = async i => (await costs(page).nth(i).locator("td").last().textContent()).trim();
  await weeks(page).nth(5).press("Enter");
  const [time] = await week();
  for (const folder of [SHOP, NOTES]) editTable(join(f.logbooks, folder), "runs", rows => rows.map((run, i) => i % 2 ? run : { ...run, spend_weighted: "", tokens: "" }));
  editTable(join(f.logbooks, MAPS), "runs", rows => rows.map(run => run.ended ? { ...run, spend_weighted: "40000" } : run));
  await page.locator(".wtwo").getByText("or more").waitFor();
  await costs(page).nth(2).getByText(/ M$/).waitFor();
  assert.deepEqual((await week())[0], time);
  assert.match((await week())[1], /^[\d.]+ M and [\d.]+ M in Codex or more$/);
  assert.match(await tokens(0), /^[\d.]+ M or more$/);
  assert.match(await tokens(1), /^[\d.]+ M in Codex or more$/);
  assert.match(await tokens(2), /^[\d.]+ M$/, "each run of this project has its count");
  await page.locator(".got a[data-task]", { hasText: "Sample change 8" }).filter({ hasText: "Sample shop" }).last().click();
  await page.locator(".side summary", { hasText: "Cost" }).click();
  assert.match(await page.locator(".side .kv").innerText(), /[\d.]+ (?:k|M) or more, weighted/);
});

test("T1645: with too little data the page says so, with no empty chart; what the board cannot read is not a 0", async t => {
  const inOneWeek = state => NOW_STATES[state].map(item => ({ ...item, tasks: item.tasks.map(task => task.last > 24 ? { ...task, last: 4 } : task) }));
  const few = (await results(t, inOneWeek("question"))).page;
  assert.match(await few.locator("main").innerText(), /Not enough weeks yet\.\s+3 tasks done, and \d+ h of agent time, so far\./);
  assert.equal(await few.locator(".wbars").count(), 0);
  assert.match((await lines(costs(few)))[0], /not counted$/);
  const damaged = (await results(t, inOneWeek("damaged"))).page;
  assert.match((await lines(costs(damaged))).find(row => row.startsWith("Sample notes")), /^Sample notes\D+1\D+\?\D+\?$/);
  assert.equal(await damaged.locator(".wbars").count(), 0);
  const calm = (await results(t, NOW_STATES.calm.map(item => ({ ...item, tasks: item.tasks.filter(task => task.state !== "merged") })))).page;
  assert.match(await calm.locator(".got").innerText(), /Nothing yet today\./);
});

test("F-T1645-1, F-T1645-3: Results and Agents show no second count of what needs you: the bar alone counts, by the rule of Now, without an archived project", async t => {
  const f = await board(t, NOW_STATES.question.map(item => item.id === MAPS ? { ...item, archived: true } : item));
  editTable(join(f.logbooks, NOTES), "runs", rows => rows.map(run => run.status === "running" ? { ...run, started: new Date(f.now - 30 * 3_600_000).toISOString() } : run));
  const page = await open(t, f), bar = page.locator(".nav [data-bar=needs]"), hero = page.locator("[data-part=needs] .pill");
  await hero.waitFor();
  const on = await bar.innerText();
  assert.match(await hero.textContent(), /^1 of 2/);
  for (const name of ["results", "agents"]) {
    await page.locator(`.nav [data-bar=${name}]`).click();
    await page.locator(`.${name}page`).waitFor();
    assert.equal(await bar.innerText(), on);
    assert.doesNotMatch(await page.locator("main").innerText(), /need you|a question for you|Sample maps/);
  }
});

test("F-T1645-6: a merged task that moved to the shared logbook counts once in Results", async t => {
  const { page } = await results(t, "moved");
  assert.deepEqual(await names(page), ["Price labels", "Order emails"]);
  assert.match((await lines(costs(page)))[0], /^Sample shop\D+2\D/);
});

test("T1645: a changed task draws its line of Results alone", async t => {
  const { f, page } = await results(t, "weeks"), task = `shared/${SHOP}/T6`;
  await f.server.idle(); await nextFrame(page);
  const before = await page.evaluate(() => window.boardCommits.length);
  editTable(join(f.logbooks, SHOP), "tasks", rows => { rows.find(row => row.id === "T6").name = "A new name"; return rows; });
  await got(page).filter({ hasText: "A new name" }).waitFor();
  await f.server.idle(); await nextFrame(page);
  assert.deepEqual(await repainted(page, before), [`task ${task}`]);
});

test("T1645: each text of Results and Agents meets AA contrast, in the dark and in the light", async t => {
  for (const [state, hash, ready] of [["weeks", "#results", ".costs"], ["flags", "#agents", ".acards section"]]) {
    const f = await board(t, state);
    for (const theme of ["dark", "light"]) {
      const page = await open(t, f, { hash, theme, seen: 1 });
      await page.locator(ready).first().waitFor();
      assert.deepEqual((await page.evaluate(measureContrast)).filter(item => item.ratio < item.need), [], `${hash}, ${theme}`);
    }
  }
});

const went = page => page.locator(".went"), findings = async page => lines(went(page).locator("li"));

test("T1640 Results: how the work went gives three findings, each with its number and what it counts; the two providers have their own shares", async t => {
  const { f, page } = await results(t, "went");
  assert.equal(await page.getByRole("region", { name: "How the work went" }).count(), 1);
  assert.deepEqual(await findings(page), [
    "Tasks that needed 2 or more leads | 4 of 26 | Counted from the 26 ended tasks that had a lead. | The newest 3 are: | Sample part 1 | Sample part 1 | Sample part 5",
    "Tokens that went to checks | 30 of 100 in Claude | 32 of 100 in Codex | Checks are reviews and tests. Builds used 46 in Claude and 48 in Codex. | Counted from 52 of 52 agents in Claude and 30 of 30 agents in Codex.",
    "Lead time with no helper at work | 30 min of 100 | Counted from the 26 leads that had a helper.",
  ]);
  await page.goto(`${f.origin}/app/#results?p=${SHOP}`);
  await went(page).getByText("30 of 100", { exact: true }).waitFor();
  assert.equal((await findings(page))[1], "Tokens that went to checks | 30 of 100 | Checks are reviews and tests. Builds used 46. | Counted from 39 of 39 agents.", "one provider needs no name");
  await went(page).getByRole("link", { name: "Sample part 5" }).press("Enter");
  await page.locator(".side h2", { hasText: "Sample part 5" }).waitFor();
  await page.goBack();
  await page.waitForFunction(() => document.activeElement.textContent === "Sample part 5");
});

test("T1640 Results: with too few tasks, too few leads or too few token counts the page says what is missing, and no number", async t => {
  const { f, page } = await results(t, "went");
  await page.goto(`${f.origin}/app/#results?p=${MAPS}`);
  await went(page).getByText("Not enough tasks yet.").waitFor();
  assert.deepEqual([await went(page).locator("li").count(), await went(page).locator("p").last().textContent()], [0, "4 tasks ended here in 30 days. A finding shows from 10 tasks."]);
  editTable(join(f.logbooks, NOTES), "runs", rows => rows.map((run, i) => ({ ...run, role: run.role === "lead" ? "implementer" : run.role, tokens: i < 14 ? run.tokens : "" })));
  await page.goto(`${f.origin}/app/#results?p=${NOTES}`);
  await went(page).getByText("0 of the 10 ended tasks had a lead. This shows from 10.").waitFor();
  assert.deepEqual(await findings(page), [
    "Tasks that needed 2 or more leads | Not enough records yet. | 0 of the 10 ended tasks had a lead. This shows from 10.",
    "Tokens that went to checks | Not enough records yet. | No share for Codex: 14 of 30 agents have a token count.",
    "Lead time with no helper at work | Not enough records yet. | 0 leads had a helper. This shows from 10.",
  ]);
});

test("F-T1640-2, F-T1640-3: a gap in the tokens that went to checks names its real reason: too few agents, no token used, or no agent", async t => {
  const { f, page } = await results(t, "went"), runs = change => editTable(join(f.logbooks, NOTES), "runs", change), checks = async () => (await findings(page))[1];
  runs(rows => rows.slice(0, 8));
  await page.goto(`${f.origin}/app/#results?p=${NOTES}`);
  await went(page).getByText("8 of 8 agents").waitFor();
  assert.equal(await checks(), "Tokens that went to checks | Not enough records yet. | No share for Codex: 8 of 8 agents have a token count. This shows from 10.");
  runs(() => []);
  await went(page).getByText("No agent worked on these tasks.").first().waitFor();
  assert.deepEqual((await findings(page)).slice(1), ["Tokens that went to checks | Not enough records yet. | No agent worked on these tasks.", "Lead time with no helper at work | Not enough records yet. | No agent worked on these tasks."]);
  editTable(join(f.logbooks, SHOP), "runs", rows => rows.map(run => ({ ...run, spend_weighted: "0" })));
  await page.goto(`${f.origin}/app/#results?p=${SHOP}`);
  await went(page).getByText("used 0 tokens").waitFor();
  assert.equal(await checks(), "Tokens that went to checks | Not enough records yet. | No share for Claude: its agents used 0 tokens.");
});

for (const theme of ["light", "dark"]) test(`T1640 Results: how the work went has contrast and stays inside a phone in the ${theme} theme`, async t => {
  const { page } = await results(t, "went", { width: 390, theme });
  await went(page).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  assert.deepEqual((await page.evaluate(measureContrast)).filter(({ ratio, need }) => ratio < need), []);
});

test("T1640 Results: a project that the board cannot read is not in the findings, and the page says so", async t => {
  const { page } = await results(t, "went", {}, { damage: `${NOTES}/runs.tsv` });
  await went(page).getByText("Not counted: Sample notes. The board cannot read all of it.").waitFor();
  assert.match((await findings(page))[0], /4 of 16/);
});
