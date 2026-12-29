import "./test-env.mjs";
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { measureContrast } from "./fixtures/contrast.mjs";
import { editTable } from "./fixtures/logbook-edit.mjs";
import { board, doubleClickTime, hashOf, minutesLater, nextFrame, open, openPaired, repainted } from "./fixtures/now-page.mjs";

const SHOP = "sample-shop-5a0b1c", NOTES = "sample-notes-6b1c2d", key = (id, project = SHOP) => `shared/${project}/${id}`, q = encodeURIComponent;
const TIME = "#work?view=time", WEEK = "#work?view=week", ORDER = "#work?view=order";
const item = (page, id) => page.locator(`.main [data-task="${key(id)}"]`), panel = page => page.locator("dialog.panel");
const lines = async locator => (await locator.allInnerTexts()).map(text => text.replace(/\s*\n\s*/g, " | "));
const names = page => page.locator(".main .trow b").allTextContents(), section = (page, name) => page.getByRole("region", { name });
const says = locator => locator.locator(".hd > span").innerText();
const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const shop = (tasks, more) => [{ id: SHOP, name: "Sample shop", tasks, ...more }];
const CASES = [["T2", "15 to 50 min left"], ["T6", "no estimate yet"], ["T7", "longer than usual"], ["T9", "no agent works on it now"], ["T1", "waits for you"]];

test("T1646: each case of the likely finish says the same words on Now, on a card, in the panel and in Time", async t => {
  const f = await board(t, "time"), page = await open(t, f);
  await item(page, "T2").first().waitFor();
  for (const [id, words] of CASES) if (await item(page, id).count()) assert.match(await says(item(page, id).first()), new RegExp(`^${words}`), `Now, ${id}`);
  await page.goto(`${f.origin}/app/${TIME}`);
  for (const [id, words] of CASES) { await item(page, id).waitFor(); assert.match(await says(item(page, id)), new RegExp(`^${words}`), `Time, ${id}`); }
  await page.goto(`${f.origin}/app/#work`);
  for (const [id, words] of CASES) { await item(page, id).waitFor(); assert.match(await item(page, id).innerText(), new RegExp(id === "T1" ? "Needs you[^]*asked 3 h ago" : words), `a card, ${id}`); }
  for (const [id, words] of CASES.slice(0, 3)) {
    await page.goto(`${f.origin}/app/#work?open=${q(key(id))}`);
    await panel(page).locator(".ptime").filter({ hasText: words }).waitFor();
    assert.equal(await panel(page).getByText("From finished tasks of the same size in the same project.").count(), id === "T2" ? 1 : 0, `the panel says where a range comes from, ${id}`);
  }
});

test("T1646 Now: Next to finish names the range that ends first and the two after it, a screen reader hears each bar, and Now, Time and Order fit each width in both themes", async t => {
  const f = await board(t, "time");
  for (const theme of ["dark", "light"]) for (const [width, height] of [[390, 844], [900, 900], [1440, 900]]) {
    const page = await open(t, f, { theme, width, height }), next = page.locator("[data-part=next]"), at = `${theme}, ${width} px`;
    await next.locator("[data-task]").first().waitFor();
    assert.deepEqual(await next.locator("[data-task]").evaluateAll(all => all.map(link => link.dataset.task.split("/").at(-1))), ["T2", "T4", "T5"], at);
    assert.equal(await next.locator(".sr").textContent(), "15 to 50 min left: ");
    assert.deepEqual([(await next.innerText()).includes("From finished tasks"), await next.locator(".big").getAttribute("title")], [false, "From finished tasks of the same size in the same project."], "F-T1648-212: the basis of the range is its help text");
    assert.equal(await item(page, "T2").first().locator(".sr").textContent(), ", now in Review. Plan 15 min, Build 39 min, Review since 11:30, Lead since 10:36");
    for (const hash of ["#now", TIME, WEEK, ORDER]) {
      await page.goto(`${f.origin}/app/${hash}`);
      await item(page, "T2").first().waitFor();
      assert.ok(await fits(page), `${hash}, ${at}`);
      assert.deepEqual((await page.evaluate(measureContrast)).filter(({ ratio, need }) => ratio < need), [], `${hash}, ${at}: contrast`);
      if (width === 390) assert.deepEqual(await page.locator("a:visible, button:visible").evaluateAll(all => all.filter(one => !one.matches(".skip") && one.getBoundingClientRect().height < 43.5).map(one => one.textContent)), [], `${hash}, ${at}: touch size`);
    }
  }
});

test("F-T1646-9: when no task has a range, Next to finish says why with the same kinds as the rows, for each mix", async t => {
  const asks = { question: "Two?", options: "yes|no" }, sent = { ...asks, answered: JSON.stringify({ via: "board", at: new Date().toISOString(), answer: "yes" }) };
  const waits = { name: "Alpha", state: "awaiting-you", asks, asked: 1, last: 2 }, quiet = { name: "Beta", state: "building", last: 0.5 }, broken = { name: "Gamma", state: "building", failed: 0.4 }, new_ = { name: "Delta", state: "building", agents: ["implementer"] };
  const long = { name: "Long", state: "building", runs: [["implementer", 9, null]] }, past = Array.from({ length: 8 }, (_, i) => ({ name: `Past ${i}`, state: "merged", last: 30, runs: [["implementer", 31 + i / 10, 30]] }));
  const NONE = "No agent works now. So no task has a likely finish. ", NOT_YET = "No likely finish yet. ";
  const mixes = [
    [[waits], `${NONE}1 task waits for you. The last activity was 2 h ago.`],
    [[broken, { ...broken, name: "Two" }], `${NONE}2 tasks have a problem. The last activity was 24 min ago.`],
    [[quiet], `${NONE}1 task waits for an agent. The last activity was 30 min ago.`],
    [[waits, quiet, { ...quiet, name: "Three" }, broken], `${NONE}1 task has a problem, 1 waits for you and 2 wait for an agent. The last activity was 24 min ago.`],
    [[{ ...waits, asks: sent }], `${NONE}1 task has your answer. The last activity was 2 h ago.`],
    [[{ name: "Later", state: "framed" }], `${NOT_YET}It shows when an agent starts.`],
    [[{ ...waits, last: undefined, agents: ["lead"] }], `${NOT_YET}1 task waits for you.`],
    [[{ ...quiet, state: "held" }], `${NONE}1 task is on hold. The last activity was 30 min ago.`],
    [[{ ...quiet, state: "held" }, { ...quiet, state: "held" }, quiet, waits], `${NONE}1 task waits for you, 2 are on hold and 1 waits for an agent. The last activity was 30 min ago.`],
    [[new_, waits], `${NOT_YET}1 task waits for you and 1 has no estimate yet.`],
    [[long, { ...new_, size: "large" }, ...past], `${NOT_YET}1 task has no estimate yet and 1 takes longer than usual.`],
  ];
  const idOf = i => `sample-shop-${i.toString(16)}a0b1c`;
  const f = await board(t, mixes.map(([tasks], i) => ({ id: idOf(i), name: `Sample shop ${i}`, tasks, chief: "quiet" }))), page = await open(t, f), next = page.locator("[data-part=next]");
  for (const [i, [, words]] of mixes.entries()) {
    await page.goto(`${f.origin}/app/#now?p=${idOf(i)}`);
    await page.getByRole("link", { name: "See these tasks" }).or(next.getByText("It shows when an agent starts.")).waitFor();
    assert.equal((await lines(next))[0].replace(/^Next to finish \| /, "").replaceAll(" | ", " ").replace(" See these tasks", "").replace(/^(No [^.]+?) (So|\d|It)/, "$1 $2"), words, `mix ${i}`);
  }
  await page.goto(`${f.origin}/app/#now?p=sample-shop-2a0b1c`);
  await next.getByRole("link", { name: "See these tasks" }).click();
  assert.equal(await hashOf(page), "#work?view=list&p=sample-shop-2a0b1c");
});

test("T1646 Time: the started tasks on one line of 7 hours or 7 days; the address keeps the view for a reload and for Back; 7 days shows what is done", async t => {
  const page = await open(t, await board(t, "time"), { hash: TIME });
  await item(page, "T2").waitFor();
  assert.deepEqual(await names(page), ["Shared lists", "Checkout fix", "Price alerts", "Photo upload", "Slow uploads", "Offline maps", "Old import", "Map colours", "Gift notes"], "what waits for you, then the nearest likely finish, then what no agent works on");
  assert.deepEqual(await page.locator(".axis > *").allTextContents(), ["09:00", "14:00", "16:00", "now"]);
  assert.deepEqual(await page.locator(".leg > span").allTextContents(), ["Plan", "Build", "Review", "Waits for you", "Lead", "No agent", "Likely finish"]);
  await page.getByRole("link", { name: "7 days", exact: true }).click();
  await page.getByRole("button", { name: /^Show \d+ more$/ }).waitFor();
  assert.equal(await hashOf(page), WEEK);
  assert.equal((await names(page)).length, 20);
  assert.match(await says(item(page, "T15")), /^done \d\d:\d\d · took 2 h 6 min$/);
  await page.reload();
  await item(page, "T15").waitFor();
  assert.deepEqual([await page.getByRole("link", { name: "Time", exact: true }).getAttribute("aria-current"), await page.getByRole("link", { name: "7 days", exact: true }).getAttribute("aria-current")], ["true", "true"]);
  await page.goBack();
  await page.locator(".axis b").waitFor();
  assert.equal(await hashOf(page), TIME);
});

test("T1646: a task opens beside Time and Order; Esc closes it, and the focus and the place stay", async t => {
  const f = await board(t, "time");
  for (const [view, id, name] of [[TIME, "T9", "Gift notes"], [ORDER, "T12", "Order history"]]) {
    const page = await open(t, f, { hash: view, height: 500 });
    await item(page, id).waitFor();
    await item(page, id).focus();
    const place = await page.evaluate(() => scrollY);
    await page.keyboard.press("Enter");
    await panel(page).locator("h2").filter({ hasText: name }).waitFor();
    assert.equal(await hashOf(page), `${view}&open=${q(key(id))}`);
    await page.keyboard.press("Escape");
    await panel(page).waitFor({ state: "detached" });
    await nextFrame(page);
    assert.deepEqual([await hashOf(page), await page.evaluate(() => document.activeElement.dataset.task), await page.evaluate(() => scrollY)], [view, key(id), place]);
  }
});

test("T1646 Order: what is free to start comes first; each milestone shows what waits for what, and a wait outside it names its milestone", async t => {
  const f = await board(t, "time"), page = await open(t, f, { hash: ORDER });
  await section(page, "Free to start").waitFor();
  assert.deepEqual(await lines(section(page, "Free to start").locator("[data-task]")), ["A page for orders | Sample shop", "Login page | Sample shop"]);
  const steps = name => section(page, name).locator(".chain > ul").evaluateAll(all => all.map(step => [...step.querySelectorAll("b")].map(b => b.textContent)));
  assert.deepEqual([await steps("Checkout"), await steps("Sharing"), await steps("No milestone")], [[["Checkout fix"], ["Price alerts", "Order history"]], [["Shared lists"], ["Share by link", "Trip notes"]], [["Offline maps"]]]);
  assert.match(await item(page, "T11").innerText(), /Offline maps is in no milestone\s+after Offline maps and Shared lists/);
  assert.match(await item(page, "T6").innerText(), /Trip notes in Sharing waits for it/);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await fits(page), "390 px");
});

test("T1646 Order: a loop, a wait for a task that is gone, a long chain and a list of 40 tasks do not stop the page", async t => {
  const chain = Array.from({ length: 12 }, (_, i) => ({ name: `Step ${i + 1}`, state: "framed", ...i && { waits: `T${i}` } }));
  const tasks = [...chain, { name: "Loop A", state: "framed", waits: "T14" }, { name: "Loop B", state: "framed", waits: "T13" }, { name: "Gone", state: "framed", waits: "T999" }, ...Array.from({ length: 24 }, (_, i) => ({ name: `Late ${i + 1}`, state: "framed", waits: "T1" }))];
  const page = await open(t, await board(t, shop(tasks)), { hash: ORDER }), all = section(page, "No milestone");
  await item(page, "T1").waitFor();
  assert.match(await section(page, "Free to start").innerText(), /Free to start1\s+Each one starts a chain below/);
  assert.match(await item(page, "T1").innerText(), /^Free to start\s+Step 1$/);
  assert.equal(await all.locator(".chain > ul").count(), 12);
  assert.match(await item(page, "T13").innerText(), /because its waits make a loop through Loop B/);
  assert.match(await item(page, "T15").innerText(), /because T999 is not in the logbook/);
  assert.ok(await fits(page), "a long chain scrolls in its own card");
  assert.ok(await all.locator("[data-task]").count() < 39);
  await all.getByRole("button", { name: /^Show \d+ more$/ }).click();
  assert.equal(await all.locator("[data-task]").count(), 39);
});

test("F-T1646-10: Order shows each open task that did not start, that waits for anything or that another one waits for, and leaves out only a started task with no wait", async t => {
  const asks = { question: "Two?", options: "yes|no" }, sent = { ...asks, answered: JSON.stringify({ via: "board", at: new Date().toISOString(), answer: "yes" }) }, M = id => ({ id, name: `Milestone ${id}`, goal: "One tap pays." });
  const tasks = [
    { name: "Pilot", state: "framed", milestone: "M1" }, { name: "Approval", state: "framed", milestone: "M1" }, { name: "Approval and task", state: "framed", milestone: "M1", waits: "T1" },
    { name: "Changed", state: "framed", milestone: "M2" }, { name: "Dropped", state: "framed", milestone: "M3" },
    { name: "Free", state: "framed" }, { name: "Free and first", state: "framed" }, { name: "Second", state: "briefed", last: 1, waits: "T7" }, { name: "Gone", state: "framed", waits: "T99" },
    { name: "Asks", state: "framed", asks, asked: 1 }, { name: "Answered", state: "framed", asks: sent, asked: 1 }, { name: "Odd", state: "waits-for-moon" },
    { name: "Started and asks", state: "awaiting-you", asks, asked: 1 }, { name: "Started and first", state: "building", agents: ["implementer"] }, { name: "Last", state: "framed", waits: "T14" },
    { name: "Started", state: "building", agents: ["implementer"] }, { name: "Quiet", state: "building", last: 2 }, { name: "Done", state: "merged", last: 1 },
  ];
  const f = await board(t, shop(tasks, { milestones: [{ ...M("M1"), pilot: "T1" }, { ...M("M2"), pilot: "T4" }, { ...M("M3"), pilot: "T5" }] }), { edit: logbooks => editTable(join(logbooks, SHOP), "gates", rows => { for (const [id, answer] of [["G91", ""], ["G92", "change"], ["G93", "drop"]]) rows.find(row => row.id === id).answer = answer; return rows; }) });
  const page = await open(t, f, { hash: ORDER });
  await item(page, "T1").waitFor();
  for (const more of await page.locator(".kmore").all()) await more.click();
  const shown = (await page.locator(".order [data-task] b").allTextContents()).sort(), left = ["Started", "Quiet", "Done"];
  assert.deepEqual(shown, tasks.map(({ name }) => name).filter(name => !left.includes(name)).sort());
  assert.match(await section(page, "Free to start").innerText(), /^Free to start\s*2\s+1 of them starts a chain below/);
  assert.match(await item(page, "T1").innerText(), /Needs you[^]*Approve milestone M1\?/);
  for (const [id, words] of [["T2", "after your approval of the breakdown"], ["T8", "after Free and first"], ["T9", "because T99 is not in the logbook"], ["T11", "answer sent"], ["T12", "state not known"]]) assert.ok((await item(page, id).innerText()).includes(words), id);
});

test("F-T1646-14: a chain of 2,000 open tasks opens in Order, some steps at a time", async t => {
  const chain = Array.from({ length: 2000 }, (_, i) => ({ name: `Step ${i + 1}`, state: "framed", ...i < 1999 && { waits: `T${i + 2}` } }));
  const page = await open(t, await board(t, shop(chain)), { hash: ORDER });
  await item(page, "T2000").waitFor();
  assert.equal(await page.locator(".order [data-task]").count(), 12);
  await page.getByRole("button", { name: "Show 40 more" }).click();
  assert.deepEqual(await page.locator(".chain b").allTextContents(), chain.slice(-52).map(({ name }) => name).reverse());
});

test("F-T1646-22: Time and Order draw some rows for each click, the click after it draws no other row, and in Time a new filter starts with few rows", async t => {
  const free = Array.from({ length: 130 }, (_, i) => ({ name: `Free ${i + 1}`, state: "framed" })), done = Array.from({ length: 130 }, (_, i) => ({ name: `Done ${i + 1}`, state: "merged", last: 20 + i / 10, runs: [["implementer", 21 + i / 10, 20 + i / 10]] }));
  const f = await board(t, shop([...free, ...done])), page = await open(t, f, { hash: WEEK, width: 390, height: 844 }), rows = page.locator(".main [data-task]"), more = page.getByRole("button", { name: /^Show \d+ more$/ }), start = () => page.evaluate(() => window.boardCommits.length);
  for (const [hash, first, id] of [[WEEK, 20, "T140"], [ORDER, 6, "T3"]]) {
    await page.goto(`${f.origin}/app/${hash}`);
    await item(page, id).waitFor();
    assert.equal(await rows.count(), first, hash);
    for (let shown = first; shown < 130; shown = Math.min(130, shown + 40)) {
      const from = await start();
      await more.click();
      assert.equal(await rows.count(), Math.min(130, shown + 40), hash);
      assert.ok((await repainted(page, from)).length <= 40, `${hash}: only the new rows are drawn`);
    }
    assert.equal(await more.count(), 0);
    const from = await start();
    await item(page, id).click();
    await panel(page).locator("h2").waitFor();
    assert.deepEqual(await repainted(page, from), [`task ${key(id)}`], `${hash}: the open task draws only its own row`);
    await page.keyboard.press("Escape");
  }
  await page.goto(`${f.origin}/app/${WEEK}`);
  await item(page, "T140").waitFor();
  assert.equal(await rows.count(), 130, "the other view keeps its rows");
  const find = page.getByRole("searchbox", { name: "Filter" });
  await find.fill("done");
  assert.equal(await rows.count(), 20);
  await find.fill("");
  assert.equal(await rows.count(), 130, "the list from before the filter has its rows again");
});

test("F-T1646-35, F-T1646-24: in Time, the rows, the place and the focus stay after the agents in the panel, another page, another range and a reload", async t => {
  const done = Array.from({ length: 130 }, (_, i) => ({ name: `Done ${i + 1}${i % 3 ? "" : " internationalisation"}`, state: "merged", last: 20 + i / 10, runs: [["implementer", 21 + i / 10, 20 + i / 10]] })), f = await board(t, shop(done));
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const page = await open(t, f, { hash: WEEK, width, height }), rows = page.locator(".main .trow"), row = item(page, "T46"), agent = panel(page).locator(".strip");
    const top = () => row.evaluate(one => Math.round(one.getBoundingClientRect().top)), near = async (at, why) => { assert.equal(await rows.count(), 60, `${why}, ${width} px`); await nextFrame(page); assert.ok(Math.abs(await top() - at) <= 2, `${why}, ${width} px: ${await top()} and not ${at}`); };
    await page.getByRole("button", { name: "Show 40 more" }).click();
    await row.scrollIntoViewIfNeeded();
    await nextFrame(page);
    const at = await top();
    await row.click();
    await agent.waitFor();
    await nextFrame(page);
    const beside = await top();
    await agent.click();
    await page.locator(".up").filter({ hasText: "Done 46" }).waitFor();
    await page.goBack();
    await agent.waitFor();
    await near(beside, "after the agents");
    await page.keyboard.press("Escape");
    await panel(page).waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => document.activeElement.dataset.task), key("T46"));
    await near(at, "after Esc");
    await page.evaluate(() => document.querySelector(".nav [data-bar=now]").click());
    await page.locator("[data-part=work]").waitFor();
    await page.goBack();
    await row.waitFor();
    await near(at, "after Now");
    await page.evaluate(() => document.querySelector(".pillopt[href$='view=time']").click());
    await page.getByRole("heading", { name: "No task is started." }).waitFor();
    await page.goBack();
    await row.waitFor();
    await near(at, "after the 7 hours");
    await page.reload();
    await row.waitFor();
    await near(at, "after a reload");
  }
});

test("F-T1646-32: 60 tasks that each wait for all the later ones make 60 steps in Order", async t => {
  const tasks = Array.from({ length: 60 }, (_, i) => ({ name: `Step ${i + 1}`, state: "framed", waits: Array.from({ length: 59 - i }, (_, k) => `T${i + k + 2}`).join(",") }));
  const page = await open(t, await board(t, shop(tasks)), { hash: ORDER, width: 390 });
  await item(page, "T60").waitFor();
  for (const more = page.getByRole("button", { name: /^Show \d+ more$/ }); await more.count();) await more.click();
  assert.deepEqual(await page.locator(".chain > ul").evaluateAll(all => all.map(step => [...step.querySelectorAll("b")].map(b => b.textContent))), tasks.map(({ name }) => [name]).reverse());
});

test("F-T1646-37: a task on hold that also waits for another one says both in Time and in the list", async t => {
  const f = await board(t, shop([{ name: "Alpha", state: "held", last: 1, waits: "T2" }, { name: "Beta", state: "building", agents: ["implementer"] }]));
  const page = await open(t, f, { hash: TIME });
  await item(page, "T1").waitFor();
  assert.equal(await says(item(page, "T1")), "on hold by the chief · after Beta");
  await page.goto(`${f.origin}/app/#work?view=list`);
  await item(page, "T1").locator(".wsteps").waitFor();
  assert.match(await item(page, "T1").innerText(), /on hold by the chief[^]*after Beta/);
});

test("F-T1646-38: a name of 300 letters with no space scrolls no view of Work sideways", async t => {
  const long = "Q".repeat(300), f = await board(t, shop([{ name: long, state: "framed", milestone: "M1", waits: "T2" }, { name: "Beta", state: "building", agents: ["implementer"], milestone: "M1" }], { milestones: [{ id: "M1", name: long, goal: "One tap pays.", pilot: "T2" }] }));
  for (const width of [390, 900, 1440]) for (const hash of [ORDER, TIME, "#work", "#work?view=list", `${ORDER}&open=${q(`m.${key("M1")}`)}`]) {
    const page = await open(t, f, { hash, width });
    await item(page, "T2").waitFor();
    if (hash.endsWith("list")) await page.getByRole("button", { name: "Milestone", exact: true }).click();
    assert.ok(await fits(page), `${hash}, ${width} px`);
  }
});

test("T1646 and T1639: an answer has the same words on Now, on a card, in Order, in Time and in the panel, and the task keeps its place", async t => {
  const f = await board(t, "time"), page = await openPaired(t, f, SHOP);
  let give, asked = 0;
  await page.route("**/api/answer", route => { asked++; give = json => route.fulfill({ status: json.ok ? 200 : 409, json }); });
  for (const view of [ORDER, TIME, "#work"]) {
    await page.goto(`${f.origin}/app/${view}`);
    await item(page, "T1").click();
    await doubleClickTime(page);
    await panel(page).locator("button[data-key]:enabled").first().click();
    await item(page, "T1").filter({ hasText: "answer on its way" }).waitFor();
    await panel(page).getByText("Your answer is on its way.").waitFor();
    give({ ok: false, again: true, text: "The board did not get it." });
    await panel(page).getByText("Not sent").waitFor();
    await item(page, "T1").filter({ hasText: view === TIME ? "waits for you" : "Needs you" }).waitFor();
    await doubleClickTime(page);
    await panel(page).getByRole("button", { name: "Try again" }).click();
    await item(page, "T1").filter({ hasText: "answer on its way" }).waitFor();
    give({ ok: true });
    await item(page, "T1").filter({ hasText: "answer sent" }).waitFor();
    await page.keyboard.press("Escape");
    await panel(page).waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => document.activeElement.dataset.task), key("T1"), view);
    await page.reload();
  }
  assert.equal(asked, 6);
});

test("T1646 and T1639: the jump box opens a task over Time and Order, and Esc gives the view, the place and the focus back", async t => {
  const f = await board(t, "time"), page = await open(t, f, { hash: TIME, height: 500 });
  for (const view of [TIME, WEEK, ORDER]) {
    await page.goto(`${f.origin}/app/${view}`);
    await item(page, "T9").or(item(page, "T12")).first().waitFor();
    await page.keyboard.press("j"); await page.keyboard.press("j"); await page.keyboard.press("j");
    const before = await page.evaluate(() => [location.hash, scrollY, document.activeElement.dataset.task]);
    assert.ok(before[2], view);
    await page.keyboard.press("/");
    await page.keyboard.type("login");
    await page.keyboard.press("Enter");
    await panel(page).locator("h2").filter({ hasText: "Login page" }).waitFor();
    assert.equal(await hashOf(page), `${view}&open=${q(key("T14"))}`);
    await page.keyboard.press("Escape");
    await panel(page).waitFor({ state: "detached" });
    await nextFrame(page);
    assert.deepEqual(await page.evaluate(() => [location.hash, scrollY, document.activeElement.dataset.task]), before, view);
  }
});

test("F-T1646-17, F-T1646-23: Order says when no task waits, and Order, Time and Next to finish say what the board cannot tell", async t => {
  const works = [{ name: "Alpha", state: "building", agents: ["implementer"] }], page = await open(t, await board(t, shop(works)), { hash: ORDER }), free = view => section(view, "Free to start");
  await free(page).waitFor();
  assert.deepEqual(await free(page).locator("p").allTextContents(), ["No task is free to start now.", "No task waits for another one or for you."]);
  await page.getByRole("searchbox", { name: "Filter" }).fill("alpha");
  assert.equal(await free(page).count(), 0, "a filter says nothing about the other tasks");
  const f = await board(t, shop(works), { damage: `${SHOP}/tasks.tsv` }), blind = await open(t, f, { hash: ORDER });
  await free(blind).waitFor();
  assert.deepEqual([await free(blind).locator("h2").innerText().then(text => text.replace(/\s+/g, " ")), await free(blind).locator("p").allTextContents()], ["Free to start?", ["The board cannot tell."]]);
  await blind.goto(`${f.origin}/app/${TIME}`);
  await blind.getByRole("heading", { name: "The board cannot tell." }).waitFor();
  const noTimes = await open(t, await board(t, "time", { damage: `${SHOP}/decisions.tsv` }));
  await noTimes.locator("[data-part=next]").getByText("The board cannot tell.").waitFor();
  for (const hash of ["#now", TIME]) { await noTimes.goto(noTimes.url().split("#")[0] + hash); await item(noTimes, "T2").first().waitFor(); assert.equal(await says(item(noTimes, "T2").first()), "likely finish not known", hash); }
});

test("F-T1646-15: a hidden character in the name of a milestone shows in the title and in the name for a screen reader", async t => {
  const page = await open(t, await board(t, shop([{ name: "Alpha", state: "framed", milestone: "M1", waits: "T2" }, { name: "Beta", state: "framed", milestone: "M1" }], { milestones: [{ id: "M1", name: "Check\u202eout", goal: "One tap pays.", pilot: "T2" }] })), { hash: ORDER });
  await item(page, "T1").waitFor();
  assert.deepEqual(await page.locator(".order > section").evaluateAll(all => all.map(one => one.getAttribute("aria-label"))), ["Free to start", "Check\\u202eout"]);
});

test("F-T1646-18: a step that ran before and runs again says that the open run is not in its time", async t => {
  const page = await open(t, await board(t, "time"), { hash: TIME });
  await item(page, "T4").waitFor();
  assert.match(await item(page, "T4").locator(".sr").textContent(), /Build 1 h 6 min and again since 11:42/);
});

test("F-T1646-20: without colour, the bars of Plan, Build and Review look different, and the legend shows the same marks", async t => {
  const page = await open(t, await board(t, "time"), { hash: TIME });
  await item(page, "T2").waitFor();
  const shapes = place => page.evaluate(place => ["Plan", "Build", "Review"].map(name => getComputedStyle(document.querySelector(`${place} .${name}`)).backgroundImage.replace(/rgba?\([^)]*\)/g, colour => /, 0\)$/.test(colour) ? "clear" : "colour").replace(/color\([^)]*\)/g, "colour")), place);
  const bars = await shapes(".tk");
  assert.equal(new Set(bars).size, 3, bars.join(" / "));
  assert.deepEqual(await shapes(".leg"), bars);
});

test("F-T1646-26: a task on hold says so beside its range on Now, in Next to finish, in Time, on a card and in the panel, also at 390 px", async t => {
  const past = Array.from({ length: 9 }, (_, i) => ({ name: `Past ${i}`, state: "merged", last: 30, runs: [["implementer", 31 + i / 10, 30]] })), held = { state: "held", milestone: "M1", runs: [["implementer", 0.5, null]] };
  const f = await board(t, shop([{ ...held, name: "Alpha" }, { ...held, name: "Beta" }, { name: "Gamma", state: "repairing", runs: [["implementer", 0.2, null]] }, ...past], { milestones: [{ id: "M1", name: "Checkout", goal: "One tap pays.", pilot: "T1" }] }));
  for (const width of [390, 1440]) {
    const page = await open(t, f, { width, height: 844 }), next = page.locator("[data-part=next] [data-task]");
    await next.first().waitFor();
    assert.deepEqual((await lines(next)).map(text => /(on hold by the chief|fixing a problem)/.exec(text)?.[0]), ["on hold by the chief", "on hold by the chief", "fixing a problem"], `${width} px`);
    for (const hash of ["#now", TIME]) { await page.goto(`${f.origin}/app/${hash}`); for (const [id, words] of [["T1", "on hold by the chief"], ["T3", "fixing a problem"]]) assert.match(await says(page.locator(`.trow[data-task="${key(id)}"]`)), new RegExp(`^${words} · .* left$`), `${hash}, ${width} px`); assert.ok(await fits(page)); }
    await page.goto(`${f.origin}/app/#work?open=${q(key("T1"))}`);
    await panel(page).locator(".ptime").filter({ hasText: /on hold by the chief · .* left/ }).waitFor();
    await page.goto(`${f.origin}/app/#work?open=${q(`m.${key("M1")}`)}`);
    await panel(page).getByText(/on hold by the chief · .* left/).first().waitFor();
  }
});

test("T1646: a new minute moves one value of each time line and draws no row, no card and no panel again", async t => {
  const f = await board(t, "time");
  for (const hash of ["#now", TIME, WEEK, ORDER, "#work", `${TIME}&open=${q(key("T2"))}`]) {
    const page = await open(t, f, { hash });
    await item(page, "T2").first().waitFor();
    if (hash.includes("open")) await panel(page).locator(".side-facts").waitFor();
    await f.server.idle(); await nextFrame(page);
    const start = await page.evaluate(() => {
      window.changed = [];
      new MutationObserver(all => window.changed.push(...all.map(({ type, target, attributeName }) => type === "attributes" ? attributeName : `${type} ${target.nodeName}`))).observe(document.body, { subtree: true, attributes: true, childList: true, characterData: true });
      return window.boardCommits.length;
    });
    const left = () => page.locator("main [style*='--now']").evaluateAll(all => all.map(line => parseFloat(line.style.getPropertyValue("--now")))), before = await left();
    await minutesLater(page, f.now, 7);
    assert.deepEqual(await repainted(page, start), [], hash);
    const changed = await page.evaluate(() => window.changed);
    assert.deepEqual([...new Set(changed)].filter(kind => !["style", "characterData #text"].includes(kind)), [], hash);
    assert.ok(changed.length <= 5, `${hash}: ${changed.length} changes`);
    if (before.length) assert.ok((await left())[0] > before[0], `${hash}: the line of now moves`);
  }
});

test("T1645: a page that shows its tasks draws nothing more when nothing changes", async t => {
  const f = await board(t, "time"), page = await open(t, f, { hash: "#work" });
  await item(page, "T2").first().waitFor();
  await f.server.idle(); await nextFrame(page);
  const commits = () => page.evaluate(() => window.boardCommits.length), drawn = await commits();
  await page.waitForTimeout(1500);
  assert.equal(await commits(), drawn);
});

test("T1646: at a new hour the time line moves on, also past midnight", async t => {
  const f = await board(t, "time"), page = await open(t, f, { hash: TIME }), labels = () => page.locator(".axis span").allTextContents();
  await item(page, "T2").waitFor();
  await minutesLater(page, f.now, 61);
  assert.deepEqual(await labels(), ["10:00", "15:00", "17:00"]);
  await minutesLater(page, f.now, 13 * 60);
  assert.match((await labels()).join(" "), /^22:00 .*03:00 .*05:00$/);
  await page.getByRole("link", { name: "7 days", exact: true }).click();
  await page.locator(".week .axis").waitFor();
  assert.equal((await labels())[6], "today");
});

test("F-T1646-1, F-T1646-4: names such as constructor and a state that the board does not know change only their own card", async t => {
  const tasks = [
    { name: "Odd role", state: "building", runs: [["constructor", 1, null]], milestone: "M1" },
    { name: "Odd state", state: "constructor", last: 1 }, { name: "New state", state: "waits-for-moon", agents: ["implementer"] },
    { name: "Checkout fix", state: "building", agents: ["implementer"] },
  ];
  const f = await board(t, shop(tasks, { milestones: [{ id: "M1", name: "constructor", goal: "One tap pays.", pilot: "T1" }] }));
  for (const hash of ["#now", "#work", "#work?view=list", TIME, WEEK, ORDER, "#agents", "#results", `#work?open=${q(key("T1"))}`, `#work?open=${q(key("T2"))}`, `#run?key=${q(key("T1"))}&run=R1`]) {
    const page = await open(t, f, { hash });
    await page.locator("h1").first().waitFor();
    assert.equal(await page.getByText("cannot read").count(), hash === "#now" || hash.includes("T2") ? 1 : 0, hash);
    if (hash === "#work") {
      await item(page, "T4").waitFor();
      assert.deepEqual([await lines(item(page, "T2")), await lines(item(page, "T3"))], [["A problem | Odd state | Sample shop | state not known | PR 21"], ["A problem | New state | Sample shop | state not known | PR 22"]]);
    }
    if (hash === "#work?view=list") {
      await page.getByRole("button", { name: "Milestone", exact: true }).click();
      await section(page, "constructor").waitFor();
    }
  }
});

test("F-T1646-2, F-T1646-3: a very long filter is cut in the field and after a reload, and a filter of only signs is no filter", async t => {
  const f = await board(t, "each"), page = await open(t, f, { hash: "#work" }), find = page.getByRole("searchbox", { name: "Filter" }), status = page.locator(".tools [role=status]");
  await item(page, "T9").waitFor();
  const count = await status.textContent(), cards = await page.locator(".main [data-task]").count();
  await find.fill("· ,.!?");
  assert.deepEqual([await status.textContent(), await page.locator(".main [data-task]").count()], [count, cards]);
  await find.fill("zebra a ".repeat(20_000));
  await page.getByRole("heading", { name: "No task matches." }).waitFor();
  assert.equal((await find.inputValue()).length, 80);
  await page.evaluate(() => sessionStorage.setItem("board-work-filter", JSON.stringify("zebra a ".repeat(20_000))));
  await page.reload();
  await page.getByRole("heading", { name: "No task matches." }).waitFor();
  assert.equal((await find.inputValue()).length, 80);
});

test("F-T1646-7, F-T1646-8: a task merged before today with an open question is on the board; a started task that waits for another one is never called not started", async t => {
  const tasks = [{ name: "Old page", state: "merged", last: 40, asks: { question: "Remove the old page too?", options: "Yes|No", recommendation: "Yes" }, asked: 39 }, { name: "Alpha", state: "building", agents: ["implementer"] }, { name: "Beta", state: "briefed", last: 3, waits: "T2" }, { name: "Gamma", state: "framed", waits: "T3" }];
  const f = await board(t, shop(tasks)), page = await open(t, f, { hash: "#work" });
  await item(page, "T1").waitFor();
  assert.match(await item(page, "T1").innerText(), /^Needs you\nOld page\nSample shop\nRemove the old page too\?/);
  assert.equal(await page.locator("[data-column=Done] header").innerText().then(text => text.replace(/\s+/g, " ")), "Done today 1 for you · 0");
  await page.goto(`${f.origin}/app/#work?view=list`);
  assert.deepEqual(await section(page, "Up next").locator("b").allTextContents(), ["Beta", "Gamma"]);
  await page.goto(`${f.origin}/app/#work?open=${q(key("T4"))}`);
  assert.match(await panel(page).getByRole("link", { name: /after Beta/ }).innerText(), /waits$/);
  await page.goto(`${f.origin}/app/#work?open=${q(key("T3"))}`);
  assert.match(await panel(page).getByRole("link", { name: /Gamma waits for it/ }).innerText(), /Gamma waits for it/);
  assert.equal(await page.getByText("not started").count(), 0);
});

test("T1646 repaint: in Time and in Order, one changed task draws only its own row and the cards that name it", async t => {
  const f = await board(t, "time");
  for (const hash of [TIME, ORDER]) {
    const page = await open(t, f, { hash });
    await item(page, "T6").waitFor();
    await f.server.idle(); await nextFrame(page);
    const start = await page.evaluate(() => window.boardCommits.length), name = `New name ${hash.slice(-4)}`;
    editTable(join(f.logbooks, SHOP), "tasks", rows => { rows.find(row => row.id === "T2").name = name; return rows; });
    await item(page, "T2").filter({ hasText: name }).waitFor();
    await f.server.idle(); await nextFrame(page);
    const names = { [TIME]: ["T2"], [ORDER]: ["T2", "T4", "T12"] }[hash].map(id => `task ${key(id)}`);
    assert.deepEqual((await repainted(page, start)).filter(drawn => !names.includes(drawn)), [], hash);
  }
});
