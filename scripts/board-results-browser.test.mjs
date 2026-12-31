import "./test-env.mjs";
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { NOW_STATES } from "./fixtures/board-now.mjs";
import { measureContrast } from "./fixtures/contrast.mjs";
import { editTable } from "./fixtures/logbook-edit.mjs";
import { board, nextFrame, open, repainted } from "./fixtures/now-page.mjs";

const SHOP = "sample-shop-5a0b1c", NOTES = "sample-notes-6b1c2d", MAPS = "sample-maps-7c2d3e";
const lines = async locator => (await locator.allInnerTexts()).map(text => text.replace(/\s*\n\s*/g, " | ").replaceAll("\u00a0", " "));
const got = page => page.locator(".got li"), costs = page => page.locator(".costs tbody tr"), totals = async page => (await lines(page.locator(".three > div"))).map(line => line.split(" | ").reverse()), weeks = page => page.getByRole("group", { name: "Tasks done each week" }).getByRole("button");
const results = async (t, state, view = {}, more) => { const f = await board(t, state, more), page = await open(t, f, { hash: "#results", ...view }); await page.locator(".resultspage").waitFor(); return { f, page }; };
const names = async page => (await lines(got(page))).map(line => line.split(" | ")[0]);

test("T1645 Results: what you got, newest first, in the words of each change, and each result after your last look is new", async t => {
  const { page } = await results(t, "question", { seen: 1 });
  assert.deepEqual(await lines(got(page)), ["Order emails | , new | 11:36 | Sample shop · Buyers get one email for each order. Before, some got two.", "Price labels | , new | 11:12 | Sample shop · Each price shows its currency.", "Faster search | 10:48 | Sample notes · A search answers in 0.4 seconds. Before, it took 3."]);
  assert.equal(await got(page).first().locator("a").getAttribute("href"), `#work?open=${encodeURIComponent(`shared/${SHOP}/T6`)}`);
  assert.equal(await page.getByRole("link", { name: "Older tasks" }).getAttribute("href"), "#work?view=list");
});

const cells = async page => (await costs(page).evaluateAll(rows => rows.map(row => [...row.children].map(cell => cell.textContent.replaceAll("\u00a0", " ")))));
const amount = text => Number(text.replace(/[^\d.]/g, "")) * (text.includes("k") ? 1e3 : text.includes("M") ? 1e6 : 1), minutesOf = text => { const [, h = 0, m = 0] = text.match(/^(?:(\d+) h)? ?(\d+)?/); return h * 60 + Number(m); }, sum = numbers => numbers.reduce((a, b) => a + b, 0);

test("T1679: each week has its number, the week that runs says so far, and a click on last week changes the totals and the table; the table's sums are the totals", async t => {
  const { page } = await results(t, "weeks");
  assert.deepEqual(await weeks(page).locator("span").allTextContents(), (await weeks(page).evaluateAll(all => all.map(bar => bar.getAttribute("aria-label").match(/: (\d+) tasks?/)[1]))));
  assert.match(await weeks(page).last().getAttribute("aria-label"), /, so far$/);
  assert.equal(await page.locator(".wdays span").last().textContent(), "so far");
  assert.equal(await page.getByText("How the work went").count(), 0, "F-T1679-1: no count of the machine's own work");
  const now = await totals(page), last = weeks(page).nth(6);
  await page.getByRole("heading", { name: "This week, so far" }).waitFor();
  await last.press("Enter");
  assert.equal(await last.getAttribute("aria-pressed"), "true");
  await page.getByRole("heading", { name: /^Week of / }).waitFor();
  const [tasks, time, tokens] = await totals(page), rows = await cells(page), claude = rows.filter(row => !row[3].includes("Codex")), codex = rows.filter(row => row[3].includes("Codex"));
  assert.notDeepEqual([tasks, time, tokens], now);
  assert.deepEqual([tasks[1], time[1], tokens[1]], ["tasks done", "agent time", `tokens, and ${codex[0][3]}`]);
  assert.equal(tasks[0], await last.locator("span").textContent());
  assert.deepEqual([sum(rows.map(row => amount(row[1]))), sum(rows.map(row => minutesOf(row[2])))], [amount(tasks[0]), minutesOf(time[0])]);
  assert.equal(sum(claude.map(row => amount(row[3]))).toPrecision(3), amount(tokens[0]).toPrecision(3));
  await page.locator(".scope a", { hasText: "Sample notes" }).click();
  await costs(page).first().waitFor({ state: "detached" });
  assert.equal(await last.getAttribute("aria-pressed"), "true", "the chosen week stays when the project changes");
  assert.equal((await totals(page))[0][0], rows.find(row => row[0] === "Sample notes")[1]);
});

test("F-T1645-14: when some agents have no count of tokens, one line says that the real number is higher; a project with no count says so", async t => {
  const { f, page } = await results(t, "weeks"), higher = page.getByText("Some agents do not report tokens, so the real number is higher.");
  for (const folder of [SHOP, NOTES, MAPS]) editTable(join(f.logbooks, folder), "runs", rows => rows.map(run => run.ended ? { ...run, ...folder === NOTES ? { usage_provider: "codex", tokens: "40000" } : { spend_weighted: "40000" } } : run));
  await higher.waitFor({ state: "detached" });
  editTable(join(f.logbooks, SHOP), "runs", rows => rows.map(run => ({ ...run, spend_weighted: "", tokens: "" })));
  await higher.waitFor();
  assert.equal((await cells(page)).find(row => row[0] === "Sample shop")[3], "not counted");
});

test("F-T1635-13: tokens of agents that worked for less than a minute count in the week, also when their project finished no task", async t => {
  const brief = { id: "sample-notes-6b1c2d", name: "Sample notes", tasks: [{ name: "Search filters", state: "building", runs: [["implementer", 0.2, 0.2, { spend_weighted: "3000000" }]] }] };
  const { page } = await results(t, [NOW_STATES.question[0], brief]);
  assert.deepEqual((await cells(page)).find(([name]) => name === "Sample notes"), ["Sample notes", "0", "under 1 min", "3 M"]);
});

test("T1645: with too little data each week still has its number, and what the board cannot read is not a 0", async t => {
  const inOneWeek = state => NOW_STATES[state].map(item => ({ ...item, tasks: item.tasks.map(task => task.last > 24 ? { ...task, last: 4 } : task) }));
  const few = (await results(t, inOneWeek("question"))).page;
  assert.equal(sum((await weeks(few).locator("span").allTextContents()).map(Number)), 3);
  const damaged = (await results(t, inOneWeek("damaged"))).page;
  assert.deepEqual((await cells(damaged)).find(row => row[0] === "Sample notes").slice(1), ["1", "?", "?"]);
  const calm = (await results(t, NOW_STATES.calm.map(item => ({ ...item, tasks: item.tasks.filter(task => task.state !== "merged") })))).page;
  assert.match(await calm.locator(".got").innerText(), /Nothing yet today\./);
});

test("F-T1645-1, F-T1645-3: Results and Agents show no second count of what needs you: the bar alone counts, by the rule of Now, without an archived project", async t => {
  const f = await board(t, NOW_STATES.question.map(item => item.id === MAPS ? { ...item, archived: true } : item));
  editTable(join(f.logbooks, NOTES), "runs", rows => rows.map(run => run.status === "running" ? { ...run, started: new Date(f.now - 30 * 3_600_000).toISOString() } : run));
  const page = await open(t, f), bar = page.locator(".nav [data-bar=needs]"), hero = page.locator("[data-part=needs] .count");
  await hero.waitFor();
  const on = await bar.innerText();
  assert.equal(await hero.textContent(), "2 questions");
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
  assert.equal((await totals(page))[0][0], "2");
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
