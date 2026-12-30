import "./test-env.mjs";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { NOW_STATES } from "./fixtures/board-now.mjs";
import { editTable } from "./fixtures/logbook-edit.mjs";
import { board, hashOf, minutesLater, nextFrame, open, openPaired, repainted } from "./fixtures/now-page.mjs";

const SHOP = "sample-shop-5a0b1c", NOTES = "sample-notes-6b1c2d", MAPS = "sample-maps-7c2d3e", TASK = `shared/${SHOP}/T1`, q = encodeURIComponent;
const cards = page => page.locator(".acards > section"), chiefs = page => page.locator(".chiefs li");
const lines = async locator => (await locator.allInnerTexts()).map(text => text.replace(/\s*\n\s*/g, " | "));
const agents = async (t, state, view = {}, more) => { const f = await board(t, state, more), page = await open(t, f, { hash: "#agents", ...view }); await page.locator("main h1").waitFor(); return { f, page }; };
const addRuns = (f, folder, runs) => editTable(join(f.logbooks, folder), "runs", rows => [...rows, ...runs.map(run => ({ ...rows[0], ended: "", ...run }))]);

test("T1645 Agents: each task has one card with its agents in the owner's words; a problem comes first, then a question for you", async t => {
  const { page } = await agents(t, "flags");
  await cards(page).first().waitFor();
  assert.deepEqual((await lines(cards(page))).map(line => line.replace(/Donau\S+/, "Long name")), [
    "Checkout fix | Build | Sample shop · in Build | Lead | 2 h | Builder | 11:42 | ! failed",
    "Shared lists | Plan | Sample shop · waits for you | Lead | 3 h",
    "Long name | Build | Sample shop · in Build | Lead | 26 h | Tester | 1 min",
    "Slow uploads | Plan | Sample shop · in Plan since 11:36 | Designer · candidate A | 24 min | Designer · candidate B | 24 min",
  ]);
  const first = cards(page).filter({ hasText: "Checkout fix" });
  assert.equal(await first.locator("a").first().getAttribute("href"), `#work?open=${q(TASK)}`);
  await first.locator("a", { hasText: "Lead" }).click();
  await page.getByRole("dialog", { name: "Lead" }).waitFor();
  assert.equal(await hashOf(page), `#agents?open=${q(`${TASK}/R1`)}`, "the agent opens over the page");
  assert.equal(await page.locator(".side h2 + p").textContent(), "At work for 2 h. It runs the task and its checks.");
  await page.goBack();
  await first.locator("a", { hasText: "failed" }).click();
  await page.getByRole("dialog", { name: "Builder" }).waitFor();
  assert.match(await page.locator(".side h2 + p").textContent(), /^It stopped at 11:42, after 1 h\. It left no reason\. It writes the change and its tests\.$/);
});

test("T1679 Agents: the stopped chief comes first with the name of its project, one red card names the tasks that wait, and its link opens what to do", async t => {
  const { page } = await agents(t, "flags"), stop = page.getByRole("region", { name: "The chief of sample-notes stopped at 09:00." });
  await stop.waitFor();
  assert.deepEqual(await lines(chiefs(page)), ["sample-notes | ■ stopped | Codex · 2 tasks wait", "Sample shop | ● live | Claude · 4 tasks"]);
  assert.equal(await stop.locator("p").innerText(), "2 tasks wait: Price alerts, Old import.");
  assert.equal(await cards(page).filter({ hasText: "Price alerts" }).count(), 0, "the red card is the one place of its tasks");
  await page.locator(".tools", { hasText: "6 agents on 4 tasks. Merges are automatic." }).waitFor();
  await stop.getByRole("link", { name: "What to do" }).click();
  await page.locator("#ask", { hasText: "The chief of sample-notes stopped at 09:00." }).waitFor();
});

test("F-T1635-10: the line about merges stands only when the board knows it for each chief that works", async t => {
  const said = page => page.locator(".tools > .muted"), [shop, notes, maps] = NOW_STATES.question, with3 = (...on) => [shop, notes, maps].map((book, i) => ({ ...book, autopilot: on[i] }));
  for (const [on, text] of [[[true, true, true], " Merges are automatic."], [[true, true, null], ""], [[false, false, null], ""], [[true, false, true], " Merges are automatic, but not in Sample notes."]]) {
    const { page } = await agents(t, with3(...on));
    await cards(page).first().waitFor();
    assert.equal(await said(page).innerText(), `6 agents on 5 tasks.${text}`, on.join());
  }
});

test("F-T1635-12: the count of agents leaves out an agent that stopped with no report", async t => {
  const { page } = await agents(t, "question"), count = page.locator(".tools > .muted");
  await count.filter({ hasText: "6 agents on 5 tasks." }).waitFor();
  await page.evaluate(() => { const agents = structuredClone(window.boardModel.agents); agents.flatMap(book => book.runs).find(run => run.status === "running").flag = { level: "red", text: "Stopped without a report" }; window.boardSend({ set: { agents } }); });
  await page.locator(".acards", { hasText: "stopped" }).waitFor();
  assert.match(await count.innerText(), /^5 agents on [45] tasks\./);
});

test("F-T1677-14, F-T1677-20: an agent whose chief stopped has no time that still grows", async t => {
  const { page } = await agents(t, "flags", { hash: `#work?open=${q(`shared/${NOTES}/T1`)}` });
  await page.locator(".side a[data-run]", { hasText: "started 00:00" }).first().waitFor();
  assert.doesNotMatch(await page.locator(".side").innerText(), /12 h/);
});

test("T1645, T1679 chiefs: a click on a chief opens its facts, and one press there shows only its tasks", async t => {
  const { page } = await agents(t, "question"), names = () => cards(page).locator("h2").allTextContents();
  await cards(page).first().waitFor();
  const codex = page.locator(`[data-chief="shared/${NOTES}/C1"]`), panel = page.getByRole("dialog", { name: "Sample notes" }), all = await names();
  await codex.press("Enter");
  assert.match(await panel.innerText(), /● live[\s\S]*Codex · C1[\s\S]*Pair this browser to rename the chief\./);
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "detached" });
  assert.equal(await codex.evaluate(button => button === document.activeElement), true, "the focus goes back to the chief");
  await codex.click();
  await panel.getByRole("button", { name: "Show only its tasks" }).press("Enter");
  assert.deepEqual([await panel.count(), await names()], [0, ["Search filters", "Tag colours"]]);
  await page.reload();
  await page.getByText("Only the tasks of the chief of Sample notes.").waitFor();
  assert.deepEqual(await names(), ["Search filters", "Tag colours"], "a reload keeps the choice");
  await page.getByRole("button", { name: "Show all tasks" }).press("Enter");
  assert.deepEqual((await names()).sort(), all.sort());
  assert.notEqual(await page.evaluate(() => document.activeElement.tagName), "BODY", "the button went away, and the focus is on the page's next control");
});

test("T1645 rename: a paired browser gives a chief a name, and an empty name brings the default back", async t => {
  const f = await board(t, "calm"), page = await openPaired(t, f, [SHOP, NOTES], "#agents"), item = chiefs(page).filter({ hasText: "Sample shop" });
  const rename = async name => { await item.getByRole("button").click(); const panel = page.getByRole("dialog"); await panel.getByLabel("Name").fill(name); await panel.getByRole("button", { name: "Rename" }).click(); await panel.locator(".done").waitFor(); await page.keyboard.press("Escape"); };
  await rename("Shop chief");
  await item.filter({ hasText: "Shop chief · Claude" }).waitFor();
  await rename("");
  await item.filter({ hasText: "Shop chief" }).waitFor({ state: "detached" });
});

test("F-T1679-53: when an agent starts or ends, no other card moves, and the card of an agent that ended stays at its place", async t => {
  const { f, page } = await agents(t, "question"), places = () => cards(page).evaluateAll(all => Object.fromEntries(all.map(card => { const { left, top } = card.getBoundingClientRect(); return [card.getAttribute("aria-label"), [left, top]]; })));
  await cards(page).first().waitFor();
  const before = await places(), names = Object.keys(before), third = names[2];
  editTable(join(f.logbooks, SHOP), "runs", rows => [...rows, { ...rows[0], id: "R90", task: "T4", role: "implementer", status: "running", started: new Date(f.now - 60_000).toISOString(), ended: "" }]);
  await cards(page).filter({ hasText: "Order history" }).waitFor();
  const { "Order history": last, ...others } = await places();
  assert.deepEqual(others, before);
  assert.ok(last[1] >= Math.max(...Object.values(before).map(([, top]) => top)), "the new card comes last");
  const folder = { "Slow uploads": MAPS, "Search filters": NOTES, "Tag colours": NOTES, "Checkout fix": SHOP, "Price alerts": SHOP }[names[0]];
  editTable(join(f.logbooks, folder), "runs", rows => rows.map(run => run.status === "running" ? { ...run, status: "done", ended: f.now.toISOString() } : run));
  await cards(page).first().filter({ hasText: "no agent" }).waitFor();
  assert.deepEqual([(await places())[names[0]], (await places())[third]], [before[names[0]], before[third]]);
});

test("F-T1631-15, T1645: only when each place is taken, one line says how many tasks wait for a free agent", async t => {
  const { f, page } = await agents(t, "question");
  await cards(page).first().waitFor();
  addRuns(f, SHOP, [{ id: "R90", task: "T4", status: "queued" }]);
  addRuns(f, NOTES, [{ id: "R91", task: "T1", status: "queued" }, { id: "R92", task: "T2", role: "qa", status: "queued" }]);
  const waits = cards(page).locator("a", { hasText: "waits for a free place" });
  await waits.waitFor();
  assert.deepEqual([await page.locator(".banner").count(), await cards(page).filter({ hasText: "Order history" }).count()], [0, 0], "6 of 40 agents work, so no line; a task with no agent at work has no card");
  writeFileSync(join(f.logbooks, "config.json"), JSON.stringify({ max_agents: 6 }));
  const full = await open(t, f, { hash: "#agents" });
  await full.locator(".banner").waitFor();
  assert.equal(await full.locator(".banner").innerText(), "2 tasks wait for a free agent, because 6 agents is the most that you allow at once, in all projects together. Each one starts by itself.");
});

test("T1645: with 239 agents, each card shows 6 and says how many more; a changed agent draws its row alone, and a minute draws no row and no card", async t => {
  const { f, page } = await agents(t, "crowd"), rows = cards(page).locator("[data-run]"), from = () => page.evaluate(() => window.boardCommits.length);
  await cards(page).first().waitFor();
  assert.deepEqual([await cards(page).count(), await rows.count()], [8, 48]);
  const last = cards(page).filter({ hasText: "Sample part 8" });
  await last.getByRole("button", { name: "Show 34 more agents" }).click();
  assert.equal(await last.locator("[data-run]").count(), 40);
  await f.server.idle(); await nextFrame(page);
  const before = await from();
  editTable(join(f.logbooks, SHOP), "runs", all => { all.find(run => run.id === "R3").role = "designer"; return all; });
  await cards(page).first().locator("a", { hasText: "Designer" }).waitFor();
  await f.server.idle(); await nextFrame(page);
  assert.deepEqual(await repainted(page, before), ["run R3"]);
  const time = rows.first().locator(".lab"), start = await from();
  assert.equal(await time.textContent(), "5 h");
  await minutesLater(page, f.now, 1);
  assert.deepEqual([await time.textContent(), await repainted(page, start)], ["5 h 01", []]);
});

test("T1645: with 112 open tasks, Agents draws 12 cards and says how many more; one project shows its own agents alone", async t => {
  const { page } = await agents(t, "large");
  await cards(page).first().waitFor();
  const more = page.getByRole("button", { name: /^Show \d+ more tasks?$/ }), hidden = Number((await more.textContent()).match(/\d+/)[0]);
  assert.equal(await cards(page).count(), 12);
  await more.click();
  assert.equal(await cards(page).count(), 12 + hidden);
  const one = await open(t, await board(t, "question"), { hash: `#agents?p=${NOTES}` });
  await cards(one).first().waitFor();
  assert.deepEqual([await cards(one).locator("h2").allTextContents(), await chiefs(one).count()], [["Search filters", "Tag colours"], 1]);
});

test("T1645 states: no agent at work, a logbook that the board cannot read, an archived project and the first visit each say so in plain words", async t => {
  const main = async (state, hash = "#agents") => { const { page } = await agents(t, state, { hash }); await page.locator(".nc").first().waitFor(); return page.locator("main").innerText(); };
  assert.match(await main("still"), /No agent works here now\.\s+11 started tasks wait for an agent\.\s+See your work/);
  assert.match(await main("damaged", `#agents?p=${NOTES}`), /This page leaves out its agents\.[\s\S]*The board cannot tell\./);
  assert.match(await main("archived", `#agents?p=${SHOP}`), /Archived\.[\s\S]*No agent works here now\./);
  const first = await main("first");
  assert.match(first, /Start sage in a project, and its work shows here\./, "F-T1645-2");
  assert.doesNotMatch(first, /implementer|code-reviewer/);
});

test("F-T1645-4: an agent whose role is the name of an object's own property has its row, with that name", async t => {
  const state = NOW_STATES.calm.map(item => item.id === SHOP ? { ...item, tasks: [{ name: "Checkout fix", state: "building", runs: [["__proto__", 1, null], ["constructor", 0.5, null]] }] } : item);
  const { page } = await agents(t, state);
  await cards(page).filter({ hasText: "Checkout fix" }).waitFor();
  assert.deepEqual(await cards(page).filter({ hasText: "Checkout fix" }).locator("[data-run] > span:first-child").allTextContents(), ["__proto__", "Constructor"]);
});
