import "./test-env.mjs";
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { measureContrast } from "./fixtures/contrast.mjs";
import { editTable } from "./fixtures/logbook-edit.mjs";
import { board, minutesLater, nextFrame, open, repainted } from "./fixtures/now-page.mjs";

const SHOP = "sample-shop-5a0b1c", ONE = "T1", SEVEN = "T2", MANY = "T3", MOST = "T4", NONE = "T5", EACH = "T6";
const at = (id, thing = "/agents") => `#work?open=${encodeURIComponent(`shared/${SHOP}/${id}${thing}`)}`;
const panel = page => page.locator(".side"), rows = page => panel(page).locator("[data-lane]"), lanes = page => panel(page).locator("a.lane"), leads = page => panel(page).locator("button.lead");
const flat = texts => texts.map(text => text.replace(/\s*\n\s*/g, " | ").trim());
const said = async page => flat(await rows(page).locator(".hd").allInnerTexts());
const widths = page => panel(page).locator(".lt i").evaluateAll(all => all.map(bar => Math.round(bar.getBoundingClientRect().width)));
const focused = page => page.evaluate(() => document.activeElement.dataset.lane ?? document.activeElement.textContent);
const focusIs = (page, lane) => page.waitForFunction(id => document.activeElement.dataset.lane === id, lane);
const timeline = async (t, id, view = {}) => { const f = await board(t, "lanes"), page = await open(t, f, { hash: at(id), ...view }); await panel(page).locator(".lanes, h2 + p").first().waitFor(); return { f, page }; };

test("T1640: the panel of a task shows how many agents worked on it and when; a press opens one lane for each agent, and a repair round has its own line", async t => {
  const page = await open(t, await board(t, "lanes"), { hash: at(SEVEN, "") }), strip = panel(page).locator(".strip");
  await strip.waitFor();
  assert.deepEqual(flat([await strip.innerText()]), ["7 agents | 10:36 to now | See each agent"]);
  assert.equal(await panel(page).locator("details a[data-run], details a[href*='%2FR']").count(), 0, "the task lists its agents in one place");
  await strip.press("Enter");
  await panel(page).getByText("7 agents under 1 lead.").waitFor();
  assert.deepEqual([await focused(page), await page.locator("dialog .up").textContent()], ["Agents over time", "‹ Checkout fix"]);
  assert.deepEqual(await said(page), ["Lead | at work · 1 h 24", "Builder | 39 min", "Code reviewer | 9 min", "Tester | 6 min", "Builder | 6 min", "Code reviewer | at work · 12 min", "Tester | at work · 9 min"]);
  assert.deepEqual(await panel(page).locator("li > .lab").allTextContents(), ["Repair 1"]);
  assert.deepEqual(await panel(page).locator(".axis span").allTextContents(), ["10:36", "11:18", "now"]);
  assert.deepEqual(await panel(page).locator(".leg span").allTextContents(), ["Build", "Review", "Lead"], "each colour has its word");
  await page.getByRole("link", { name: "Builder 39 min from 10:48 to 11:27", exact: true }).waitFor();
  await page.getByRole("link", { name: "Builder 6 min from 11:39 to 11:45, in repair 1", exact: true }).waitFor();
});

test("T1640: a lane says when its agent failed, is blocked, asked a question, waits for a place, or has no end time; a second lead has its own number", async t => {
  const { page } = await timeline(t, EACH);
  assert.equal(await panel(page).locator(".panel-in > p, h2 + p").first().textContent(), "10 agents, 9 of them under 2 leads.");
  assert.deepEqual(await said(page), ["Engineering checker | 12 min", "Lead 1 | 2 h", "Builder | 54 min", "Builder | ! failed · 42 min", "Lead 2 | at work · 6 h", "Builder | blocked · 54 min", "Designer · candidate A | 30 min", "Tester | ended with a question · 12 min", "Security reviewer | end not recorded", "Code reviewer | waits for a free place"]);
  const bars = await lanes(page).evaluateAll(all => all.map(lane => lane.querySelectorAll(".lt i").length));
  assert.deepEqual(bars, [1, 1, 1, 1, 1, 1, 1, 1, 1, 0], "an agent that waits for a place has no time yet");
  assert.equal((await widths(page)).at(-1), 4, "with no end time, only the start has a mark");
});

test("T1640: an agent that stopped with no report says so in its lane, and only its start has a mark", async t => {
  const page = await open(t, await board(t, "flags"), { hash: `#work?open=${encodeURIComponent("shared/sample-notes-6b1c2d/T1/agents")}` });
  await panel(page).getByText("2 agents under 1 lead.").waitFor();
  assert.deepEqual(await said(page), ["Lead | ! stopped with no report", "Security reviewer | ! stopped with no report"]);
  assert.deepEqual([await widths(page), await panel(page).locator(".axis span").last().textContent()], [[4, 4], "01:00"], "the board knows only when each one started");
});

test("T1640 with the keyboard only: the lanes are one Tab stop, the arrow keys move, Enter opens the agent, Back returns to its lane, and Esc returns to the card", async t => {
  const page = await open(t, await board(t, "lanes"), { hash: "#work" }), card = page.locator(`.kan a[data-task$="${SEVEN}"]`);
  await card.press("Enter");
  await panel(page).locator(".strip").press("Enter");
  await rows(page).first().waitFor();
  const ids = await rows(page).evaluateAll(all => all.map(lane => lane.dataset.lane));
  assert.equal(await panel(page).locator("[data-lane][tabindex='0']").count(), 1);
  await page.keyboard.press("Tab");
  assert.equal(await focused(page), ids[0]);
  for (const key of ["ArrowUp", "ArrowRight", "ArrowLeft"]) await page.keyboard.press(key);
  assert.equal(await focused(page), ids[0], "the first lane is the first, and left and right have nothing to move to");
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowDown");
  assert.equal(await focused(page), ids[4]);
  assert.equal(await panel(page).locator("[data-lane][tabindex='0']").getAttribute("data-lane"), ids[4]);
  await page.keyboard.press("Enter");
  await panel(page).locator("h2", { hasText: "Builder" }).waitFor();
  assert.equal(await page.locator("dialog .up").textContent(), "‹ Agents over time");
  await page.goBack();
  await focusIs(page, ids[4]);
  await page.locator("dialog .up").click();
  await panel(page).locator("h2", { hasText: "Checkout fix" }).waitFor();
  await page.waitForFunction(() => document.activeElement.classList.contains("strip"));
  await page.keyboard.press("Escape");
  await panel(page).waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => document.activeElement.dataset.task), `shared/${SHOP}/${SEVEN}`);
});

test("T1640: a task with 34 agents has one line for each lead, with the newest open; the page keeps the open lead after Back and after a reload", async t => {
  const { page } = await timeline(t, MANY), states = () => leads(page).evaluateAll(all => all.map(lead => lead.getAttribute("aria-expanded")).join(" "));
  await panel(page).getByText("34 agents under 4 leads.").waitFor();
  assert.deepEqual((await said(page)).slice(0, 5), ["Lead 1 | 9 helpers · 4 h 24", "Lead 2 | 8 helpers · 4 h 24", "Lead 3 | ! failed · 7 helpers · 4 h 24", "Lead 4 | 6 helpers · 4 h 54", "Lead | 4 h 54"]);
  assert.deepEqual([await states(), await lanes(page).count()], ["false false false true", 7]);
  await leads(page).nth(1).press("Enter");
  assert.deepEqual([await states(), await lanes(page).count()], ["false true false false", 9]);
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("ArrowDown");
  const lane = await focused(page);
  await page.keyboard.press("Enter");
  await page.locator("dialog .up", { hasText: "Agents over time" }).waitFor();
  await page.goBack();
  await focusIs(page, lane);
  assert.equal(await states(), "false true false false");
  await page.reload();
  await leads(page).first().waitFor();
  assert.equal(await states(), "false true false false");
  await leads(page).nth(1).click();
  assert.deepEqual([await states(), await lanes(page).count()], ["false false false false", 0]);
});

test("T1640: a task with 239 agents shows 20 lanes of the open lead, and Show more moves the focus to the first new lane", async t => {
  const { page } = await timeline(t, MOST);
  await panel(page).getByText("239 agents under 7 leads.").waitFor();
  assert.deepEqual([await leads(page).count(), await lanes(page).count()], [7, 20]);
  const more = panel(page).locator(".lanes .kmore");
  assert.equal(await more.textContent(), "Show 21 more agents");
  await lanes(page).last().focus();
  await page.keyboard.press("ArrowDown");
  assert.equal(await focused(page), "more");
  await page.keyboard.press("Enter");
  await nextFrame(page);
  assert.deepEqual([await lanes(page).count(), await more.count()], [41, 0]);
  assert.equal(await focused(page), await lanes(page).nth(20).getAttribute("data-lane"));
});

const place = page => page.evaluate(() => { const lane = document.activeElement; return [lane.dataset.lane, Math.round(lane.getBoundingClientRect().top), lane.closest("dialog").scrollTop]; });
const runs = (f, change) => { const at = f.now.toISOString(); f.now.setMinutes(f.now.getMinutes() + 1); editTable(join(f.logbooks, SHOP), "runs", list => change(list, at)); };
const starts = (f, task, id, more) => runs(f, (list, started) => [...list, { ...list[0], id, task, role: "lead", status: "running", started, ended: "", ...more }]);

test("F-T1640-8: a new lead that starts while the agents are open gets a closed line; the open lead, the focus and the scroll place stay, also after Back", async t => {
  const { f, page } = await timeline(t, MOST), states = () => leads(page).evaluateAll(all => all.map(lead => lead.getAttribute("aria-expanded")).join(" "));
  await lanes(page).nth(15).focus();
  const before = await place(page);
  assert.ok(before[2] > 0, "the panel has a scroll place to lose");
  starts(f, MOST, "R9001");
  await panel(page).getByText("240 agents under 8 leads.").waitFor();
  assert.deepEqual([await states(), await lanes(page).count(), await place(page)], ["false false false false false false true false", 20, before]);
  await page.keyboard.press("Enter");
  await page.locator("dialog .up", { hasText: "Agents over time" }).waitFor();
  await page.goBack();
  await focusIs(page, before[0]);
  assert.equal(await states(), "false false false false false false true false");
});

for (const nth of [2, 7, 9]) test(`F-T1640-8: when 12 agents become 13, the focus on lane ${nth + 1}, the scroll place and each open lane stay`, async t => {
  const { f, page } = await timeline(t, EACH);
  for (const id of ["R9001", "R9002"]) starts(f, EACH, id, { role: "qa" });
  await panel(page).getByText("12 agents").waitFor();
  await page.reload();
  await panel(page).getByText("12 agents").waitFor();
  await lanes(page).nth(nth).focus();
  const before = await place(page);
  starts(f, EACH, "R9003", { role: "qa" });
  await panel(page).getByText("13 agents").waitFor();
  assert.deepEqual([(await place(page))[0], (await place(page))[2], await leads(page).count(), await lanes(page).count()], [before[0], before[2], 0, 13]);
  starts(f, EACH, "R9004");
  await panel(page).getByText("14 agents, 13 of them under 3 leads.").waitFor();
  assert.deepEqual([(await place(page))[0], (await place(page))[2], await lanes(page).count(), (await said(page)).at(-1)], [before[0], before[2], 13, "Lead 3 | at work · 0 helpers · under 1 min"]);
});

test("F-T1640-8: the focus stays on an agent that gets its place, also when its lane moves; under a new lead it goes to the closed line", async t => {
  const { f, page } = await timeline(t, EACH), id = await lanes(page).last().getAttribute("data-lane"), begins = () => runs(f, (list, started) => list.map(run => run.id === id ? { ...run, status: "running", started } : run));
  await lanes(page).last().focus();
  starts(f, EACH, "R9001", { role: "qa" });
  await panel(page).getByText("11 agents").waitFor();
  begins();
  await lanes(page).last().getByText("Code reviewer").waitFor();
  assert.equal(await focused(page), id);
  starts(f, EACH, "R9002");
  await leads(page).first().waitFor();
  assert.equal(await focused(page), id);
  begins();
  await leads(page).getByText("1 helper").waitFor();
  assert.equal(await focused(page), "lead R9002");
});

test("F-T1640-8: the first agents of a task show their lanes in an open panel", async t => {
  const { f, page } = await timeline(t, NONE);
  await panel(page).getByText("No agent has worked on this task yet.").waitFor();
  starts(f, NONE, "R9001");
  await panel(page).getByText("1 agent under 1 lead.").waitFor();
  starts(f, NONE, "R9002", { role: "qa" });
  await panel(page).getByText("2 agents under 1 lead.").waitFor();
  assert.deepEqual(await said(page), ["Lead | at work · under 1 min", "Tester | at work · under 1 min"]);
});

test("F-T1640-4: a helper that starts with its lead has its bar at the same place, under the time axis", async t => {
  const { f, page } = await timeline(t, ONE);
  runs(f, list => list.flatMap(run => run.task === ONE ? [{ ...run, role: "lead" }, { ...run, id: "R9001", role: "qa" }] : [run]));
  await panel(page).getByText("2 agents under 1 lead.").waitFor();
  const left = await panel(page).locator(".lt i, .axis").evaluateAll(all => all.map(bar => Math.round(bar.getBoundingClientRect().left)));
  assert.deepEqual(left, Array(3).fill(left[0]));
});

test("F-T1640-5: At work now and the lane of the same Codex agent say the same: its time, and nothing that the board cannot know", async t => {
  const f = await board(t, "question"), page = await open(t, f, { hash: `#work?open=${encodeURIComponent("shared/sample-notes-6b1c2d/T2")}` });
  await panel(page).locator(".strip").getByText("18 min").first().waitFor();
  assert.equal(await page.getByText("activity not known").count(), 0);
  await panel(page).locator(".strip").click();
  await lanes(page).first().waitFor();
  assert.deepEqual(await said(page), ["Builder | at work · 18 min"]);
});

test("F-T1640-9: after a reload inside an agent, Back returns to its lane", async t => {
  const { page } = await timeline(t, MANY), lane = await lanes(page).nth(4).getAttribute("data-lane");
  await lanes(page).nth(4).press("Enter");
  await page.locator("dialog .up", { hasText: "Agents over time" }).waitFor();
  await page.reload();
  await page.locator("dialog .up", { hasText: "Agents over time" }).waitFor();
  await page.goBack();
  await focusIs(page, lane);
});

test("T1640: a task with no agent has no picture of its agents, and the address of the page says so", async t => {
  const f = await board(t, "lanes"), page = await open(t, f, { hash: at(NONE, "") });
  await panel(page).getByText("What it is for").waitFor();
  assert.equal(await panel(page).locator(".strip").count(), 0);
  await page.goto(`${f.origin}/app/${at(NONE)}`);
  await panel(page).getByText("No agent has worked on this task yet.").waitFor();
});

test("T1640: a clock tick moves the bars and paints no lane again; one agent that ends paints its lane only", async t => {
  const { f, page } = await timeline(t, SEVEN), length = () => panel(page).locator(".lanes > div").evaluate(box => Number(box.style.getPropertyValue("--all")));
  const from = await page.evaluate(() => window.boardCommits.length), before = await length();
  await minutesLater(page, f.now, 5);
  assert.equal(Math.round(await length() - before), 5);
  assert.deepEqual(await repainted(page, from), []);
  assert.equal((await said(page))[0], "Lead | at work · 1 h 29");
  f.now.setMinutes(5);
  const next = await page.evaluate(() => window.boardCommits.length), run = await lanes(page).last().getAttribute("data-lane");
  assert.equal(await page.evaluate(() => [...window.boardRecords.keys()].filter(id => id.startsWith("run ")).length), 7, "the count sees each lane");
  editTable(join(f.logbooks, SHOP), "runs", list => list.map(item => item.id === run ? { ...item, status: "done", ended: f.now.toISOString() } : item));
  await lanes(page).last().getByText("from 11:51 to 12:05").waitFor({ state: "attached" });
  assert.deepEqual((await repainted(page, next)).filter(id => id.startsWith("run ")), [`run ${run}`]);
});

for (const theme of ["light", "dark"]) test(`T1640: on a phone in the ${theme} theme nothing goes off the side, each press has room, and the words have contrast`, async t => {
  for (const id of [ONE, SEVEN, MANY, MOST, EACH]) {
    const { page } = await timeline(t, id, { width: 390, theme });
    await rows(page).first().waitFor();
    assert.deepEqual(await page.evaluate(() => { const box = document.querySelector("dialog"); return [box.scrollWidth - box.clientWidth, document.documentElement.scrollWidth - innerWidth]; }), [0, 0], id);
    assert.ok((await rows(page).evaluateAll(all => Math.min(...all.map(lane => lane.getBoundingClientRect().height)))) >= 44, id);
    assert.deepEqual((await page.evaluate(measureContrast)).filter(({ ratio, need }) => ratio < need), [], id);
  }
});
