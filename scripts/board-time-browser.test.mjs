import "./test-env.mjs";
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { measureContrast } from "./fixtures/contrast.mjs";
import { editTable } from "./fixtures/logbook-edit.mjs";
import { board, hashOf, minutesLater, nextFrame, open, repainted } from "./fixtures/now-page.mjs";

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

test("T1646 Now: with no agent at work, Next to finish says so and opens these tasks", async t => {
  const page = await open(t, await board(t, "still"), { hash: `#now?p=${NOTES}` }), next = page.locator("[data-part=next]");
  await next.getByText("No agent works now.").waitFor();
  assert.match(await next.innerText(), /So no task has a likely finish\. \d started tasks? waits? for an agent\. The last activity was \d+ min ago\./);
  await next.getByRole("link", { name: "See these tasks" }).click();
  assert.equal(await hashOf(page), `#work?view=list&p=${NOTES}`);
});

test("T1646 Time: the started tasks on one line of 7 hours or 7 days; the address keeps the view for a reload and for Back; 7 days shows what is done", async t => {
  const page = await open(t, await board(t, "time"), { hash: TIME });
  await item(page, "T2").waitFor();
  assert.deepEqual(await names(page), ["Shared lists", "Checkout fix", "Price alerts", "Photo upload", "Slow uploads", "Offline maps", "Old import", "Map colours", "Gift notes"], "what waits for you, then the nearest likely finish, then what no agent works on");
  assert.deepEqual(await page.locator(".axis > *").allTextContents(), ["09:00", "14:00", "16:00", "now"]);
  assert.deepEqual(await page.locator(".leg > span").allTextContents(), ["Plan", "Build", "Review", "Waits for you", "Lead", "No agent", "Likely finish"]);
  await page.getByRole("link", { name: "7 days", exact: true }).click();
  await page.getByRole("button", { name: /^Show all \d+$/ }).waitFor();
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

test("T1646: a new minute moves one value of each time line and draws no row, no card and no panel again", async t => {
  const f = await board(t, "time");
  for (const hash of ["#now", TIME, WEEK, ORDER, "#work", `${TIME}&open=${q(key("T2"))}`]) {
    const page = await open(t, f, { hash });
    await item(page, "T2").first().waitFor();
    if (hash.includes("open")) await panel(page).locator(".ptime").waitFor();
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
  for (const hash of ["#now", "#work", "#work?view=list", TIME, WEEK, ORDER, "#agents", "#stats", `#work?open=${q(key("T1"))}`, `#work?open=${q(key("T2"))}`, `#run?key=${q(key("T1"))}&run=R1`]) {
    const page = await open(t, f, { hash });
    await page.locator("h1").first().waitFor();
    assert.equal(await page.getByText("cannot read").count(), hash.includes("T2") ? 1 : 0, hash);
    if (hash === "#work") {
      await item(page, "T4").waitFor();
      assert.deepEqual([await lines(item(page, "T2")), await lines(item(page, "T3"))], [["Odd state | Sample shop | state not known | PR 21"], ["New state | Sample shop | state not known | PR 22"]]);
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
  assert.match(await panel(page).getByRole("link", { name: /Gamma waits for it/ }).innerText().catch(() => panel(page).innerText()), /Gamma waits for it/);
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
