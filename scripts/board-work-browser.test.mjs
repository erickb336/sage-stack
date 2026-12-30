import "./test-env.mjs";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { NEEDS } from "../packages/sage-core/state-words.mjs";
import { largeFolder } from "./fixtures/board-large.mjs";
import { PICK } from "./fixtures/board-now.mjs";
import { bindCheckout } from "./fixtures/board-pr-checkout.mjs";
import { measureContrast } from "./fixtures/contrast.mjs";
import { editTable } from "./fixtures/logbook-edit.mjs";
import { board, hashOf, nextFrame, open, openPaired, repainted } from "./fixtures/now-page.mjs";

const SHOP = "sample-shop-5a0b1c", NOTES = "sample-notes-6b1c2d", key = (id, project = SHOP) => `shared/${project}/${id}`, q = encodeURIComponent;
const WORK = "#work", LIST = "#work?view=list", opened = (id, project) => `open=${q(key(id, project))}`, M1 = `m.${key("M1")}`;
const column = (page, name) => page.locator(`[data-column="${name}"]`);
const names = locator => locator.locator("b").allTextContents();
const cardsIn = (page, name) => names(column(page, name).locator("[data-task]"));
const item = (page, id, project) => page.locator(`.main [data-task="${key(id, project)}"]`);
const panel = page => page.locator("dialog.panel"), title = page => panel(page).locator("h2");
const shows = (page, name) => title(page).filter({ hasText: name }).waitFor();
const closed = page => panel(page).waitFor({ state: "detached" });
const focused = page => page.evaluate(() => document.activeElement.dataset.task ?? document.activeElement.textContent);
const find = page => page.getByRole("searchbox", { name: "Filter" });
const groups = page => page.locator(".wgroup h2").evaluateAll(all => all.map(h2 => h2.firstChild.textContent));
const visible = locator => locator.innerText().then(text => text.replace(/\s+/g, " ").trim());
const until = async (read, expected, message) => {
  let last;
  for (let i = 0; i < 100; i++) { last = await read(); if (JSON.stringify(last) === JSON.stringify(expected)) return; await new Promise(done => setTimeout(done, 50)); }
  assert.deepEqual(last, expected, message);
};

test("T1644 board: five columns with their counts; what needs you comes first; the first card of a column that you see says why it waits", async t => {
  const page = await open(t, await board(t, "each"), { hash: WORK });
  await column(page, "Plan").waitFor();
  assert.deepEqual(await page.locator("[data-column] header").allInnerTexts().then(all => all.map(text => text.replace(/\s+/g, " ").trim())), ["Up next 3", "Plan 1 for you · 3", "Build 6", "Review 1 for you · 3", "Done today 1"]);
  assert.deepEqual(await cardsIn(page, "Build"), ["Price alerts", "Map legend", "Slow uploads", "Old map tiles", "Search filters", "Photo upload"]);
  assert.deepEqual(await cardsIn(page, "Done"), ["Order emails"], "the board shows only what is done today");
  assert.match(await item(page, "T5").innerText(), /^Needs you\nShared lists\nSample shop · Sharing\nCan a viewer copy a shared list into their own lists\?\nasked 3 h ago$/);
  assert.match(await item(page, "T13").innerText(), /no agent for 3 days/);
  assert.equal(await item(page, "T13").evaluate(card => getComputedStyle(card).borderTopStyle), "dashed", "a card with no agent also differs without its words");
  assert.match(await item(page, "T8").innerText(), /looks for the cause/);
  assert.equal(await page.locator(".tools [role=status]").textContent(), "15 open");
});

test("T1644 board: no card that needs you, has a problem or is in repair is behind Show more, and Show more says what it hides", async t => {
  const page = await open(t, await board(t, "large"), { hash: WORK });
  await column(page, "Build").waitFor();
  const more = page.getByRole("button", { name: /^Show \d+ more/ });
  assert.ok(await more.count() > 0, "the large sample folds a column");
  const seen = async () => (await page.locator(".kc.asks, .kc.bad").count());
  const before = await seen();
  for (const step of ["Up next", "Plan", "Build", "Review"]) {
    const button = column(page, step).getByRole("button", { name: /^Show \d+ more/ });
    if (!await button.count()) continue;
    const cards = column(page, step).locator("[data-task]"), shown = await cards.count(), hidden = Number(/\d+/.exec(await button.textContent())[0]);
    await button.click();
    assert.equal(await cards.count(), shown + hidden, `${step}: the count on the button is the count that it shows`);
    assert.equal(await column(page, step).getByRole("button", { name: "Show fewer" }).count(), 1);
  }
  assert.equal(await seen(), before, "a longer column shows no new card that needs you or has a problem");
});

test("T1644 panel: a card opens its task beside the board; Esc, Close, u and Back close it, the focus goes back to the card and the page does not move", async t => {
  const page = await open(t, await board(t, "each"), { hash: WORK, height: 500 }), card = item(page, "T13");
  await card.scrollIntoViewIfNeeded();
  const place = await page.evaluate(() => scrollY);
  assert.ok(place > 0, "the card is down the page");
  for (const [how, close] of [["Esc", () => page.keyboard.press("Escape")], ["Close", () => panel(page).getByRole("button", { name: "Close" }).click()], ["u", () => page.keyboard.press("u")], ["Back", () => page.goBack()]]) {
    await card.click();
    await shows(page, "Map colours");
    assert.equal(await hashOf(page), `${WORK}?${opened("T13")}`);
    assert.equal(await focused(page), "Map colours", "a screen reader starts at the name of the task");
    await close();
    await closed(page);
    assert.deepEqual([await hashOf(page), await focused(page), await page.evaluate(() => scrollY)], [WORK, key("T13"), place], how);
  }
});

test("T1644 panel: it shows the state, the steps, the purpose with the checked criteria, the milestone and the cost, and the request to go on when no agent works", async t => {
  const page = await open(t, await board(t, "each"), { hash: `${WORK}?${opened("T9")}` });
  await shows(page, "Checkout fix");
  await panel(page).locator(".folds").waitFor();
  assert.deepEqual(await panel(page).locator("section h3").allTextContents(), ["At work now", "What it is for", "Agents over time", "Before and after it"]);
  assert.deepEqual(await panel(page).locator(".crit li").allTextContents(), ["The first tap pays once, not checked yet", "A second tap does nothing, not checked yet"]);
  assert.match(await panel(page).innerText(), /The Pay button works on the first tap\.[\s\S]*Order history waits for it/);
  await panel(page).getByText("Cost", { exact: true }).click();
  assert.match(await panel(page).locator("dl.kv").innerText(), /Agent time\s+\d+ min of 2 h/);
  await panel(page).getByText("All files and history", { exact: true }).click();
  assert.match(await panel(page).locator(".all").innerText(), /History/);
  await item(page, "T13").click();
  await shows(page, "Map colours");
  await page.evaluate(() => { navigator.clipboard.writeText = async text => { window.copied = text; }; });
  await panel(page).getByRole("button", { name: "Copy the request" }).click();
  assert.equal(await page.evaluate(() => window.copied), 'No agent worked on task T13 "Map colours" in Sample shop for 3 days. Go on with it, or tell me what stops it.');
  await page.goto(page.url().replace("T13", "T17"));
  await shows(page, "Badges");
  assert.equal(await panel(page).getByText("Review", { exact: true }).count(), 0, "a task that stopped shows no steps as done");
});

test("T1644 panel: a click on another card changes the task, the arrows and j and k go through the cards on screen, and one Back leaves the panel", async t => {
  const page = await open(t, await board(t, "each"), { hash: WORK });
  await item(page, "T10").click();
  await shows(page, "Price alerts");
  await item(page, "T8").click();
  await shows(page, "Slow uploads");
  await page.keyboard.press("j");
  await shows(page, "Old map tiles");
  await page.keyboard.press("k");
  await shows(page, "Slow uploads");
  const next = panel(page).getByRole("button", { name: "Next task" });
  await next.click();
  await shows(page, "Old map tiles");
  assert.equal(await next.evaluate(button => button === document.activeElement), true, "the button keeps the focus, so a second press goes on");
  await page.goBack();
  await closed(page);
  assert.equal(await focused(page), key("T12"), "the focus is on the last task that you saw");
});

test("T1644 milestone: it opens from a task and from the list, shows its goal, its count and its tasks, and a task of it opens in the same panel", async t => {
  const page = await open(t, await board(t, "each"), { hash: LIST });
  await item(page, "T9").click();
  await shows(page, "Checkout fix");
  await panel(page).getByRole("link", { name: "Checkout", exact: true }).click();
  await shows(page, /^Checkout$/);
  assert.match(await panel(page).innerText(), /Fewer people leave before they pay\.\s+1 done, 3 open/);
  assert.deepEqual(await names(panel(page).locator("ul")), []);
  assert.deepEqual(await panel(page).locator("section li a > span:first-child").allTextContents(), ["Price alerts", "Checkout fix", "Order history", "Order emails"]);
  await panel(page).getByRole("link", { name: /^Order history/ }).click();
  await shows(page, "Order history");
  await page.keyboard.press("Escape");
  await closed(page);
  assert.equal(await hashOf(page), LIST);
  await page.getByRole("button", { name: "Milestone" }).click();
  await page.getByRole("link", { name: "1 done, 3 open" }).click();
  await shows(page, /^Checkout$/);
});

test("T1644 list: the groups in the order of what you do first; each group shows 6 rows, then 100 more at a time; the group and the lengths hold after a reload", async t => {
  const page = await open(t, await board(t, "each"), { hash: LIST });
  await until(() => groups(page), ["Needs you", "Problems", "Fixing a problem", "Review", "Build", "Plan", "No agent", "Up next", "Done today", "Done earlier", "Stopped by you"]);
  assert.match(await item(page, "T9").innerText(), /Checkout fix\s+Sample shop\s+Review\s+P0\s+PR 28\s+in Review since 11:42/);
  for (const [by, first] of [["Priority", "P0"], ["Chief", "Claude · C1"], ["Milestone", "Sharing"]]) {
    await page.getByRole("button", { name: by, exact: true }).click();
    assert.equal((await groups(page))[0], first);
  }
  const large = await open(t, await board(t, "large"), { hash: LIST }), earlier = large.getByRole("region", { name: "Done earlier" }), rows = earlier.locator("[data-task]");
  await earlier.waitFor();
  assert.ok((await large.locator(".wgroup").evaluateAll(all => all.map(group => group.querySelectorAll("[data-task]").length))).every(count => count <= 6));
  await earlier.getByRole("button", { name: "Show 100 more" }).click();
  assert.equal(await rows.count(), 106);
  await large.reload();
  await until(() => rows.count(), 106, "a reload keeps the length");
});

test("T1644 filter: it finds a task by its name, number, milestone, pull request, priority, kind, chief, provider and state; each more word narrows; no match has one way out", async t => {
  const page = await open(t, await board(t, "each"), { hash: WORK }), all = () => names(page.locator(".main [data-task]"));
  await item(page, "T9").waitFor();
  for (const [text, found] of [["map colours", ["Map colours"]], ["T9", ["Checkout fix"]], ["sharing", ["Trip notes", "Shared lists", "Share by link"]], ["pr 28", ["Checkout fix"]], ["p0", ["Checkout fix"]], ["bug-fix", ["Slow uploads", "Checkout fix"]], ["needs you", ["Shared lists", "Offline maps"]], ["plan sharing", ["Shared lists", "Share by link"]], ["no agent review", ["Map colours"]]]) {
    await find(page).fill(text);
    assert.deepEqual(await all(), found, text);
  }
  await find(page).fill("c1 claude");
  assert.equal(await visible(page.locator(".tools [role=status]")), "15 open, 2 more in the list");
  await find(page).fill("zebra");
  await page.getByRole("heading", { name: "No task matches." }).waitFor();
  await page.getByRole("button", { name: "Clear the filter" }).click();
  assert.equal((await all()).length, 16);
  await find(page).fill("sharing");
  await page.getByRole("link", { name: "List", exact: true }).click();
  await page.locator(".main .wr").first().waitFor();
  assert.deepEqual(await names(page.locator(".main .wr")), ["Shared lists", "Share by link", "Trip notes"], "the filter goes with you to the list");
  const projects = await open(t, await board(t, "question"), { hash: WORK });
  await item(projects, "T1").waitFor();
  await find(projects).fill("codex");
  assert.deepEqual([...new Set(await projects.locator(".main [data-task]").evaluateAll(all => all.map(card => card.dataset.task.split("/")[1])))], [NOTES]);
});

test("F-T1635-11: the filter says that no task matches only after the search of the results ends", async t => {
  const page = await open(t, await board(t, "each"), { hash: WORK });
  await item(page, "T9").waitFor();
  let end;
  const ended = new Promise(done => { end = done; });
  await page.route("**/app/got?q=zebra", async route => { await ended; await route.continue(); });
  await find(page).fill("zebra");
  await page.getByRole("heading", { name: "Looking in the results…" }).waitFor();
  assert.equal(await page.getByRole("heading", { name: "No task matches." }).count(), 0);
  end();
  await page.getByRole("heading", { name: "No task matches." }).waitFor();
});

test("T1644 filter: the panel stays open and the page does not move while you type, and a reload keeps the words", async t => {
  const page = await open(t, await board(t, "each"), { hash: `${WORK}?${opened("T9")}` });
  await shows(page, "Checkout fix");
  await find(page).fill("map");
  assert.deepEqual([await title(page).textContent(), await item(page, "T9").count()], ["Checkout fix", 0]);
  await page.keyboard.press("j");
  assert.equal(await title(page).textContent(), "Checkout fix", "a letter in the filter is not a key of the board");
  await page.reload();
  await shows(page, "Checkout fix");
  assert.equal(await find(page).inputValue(), "mapj");
});

test("T1644 addresses: each old address opens the right place, and a reload keeps it", async t => {
  const f = await board(t, "each"), page = await open(t, f, { hash: WORK }), T9 = q(key("T9")), m1 = q(key("M1"));
  for (const [from, to, name] of [
    ["#tasks", LIST], [`#tasks?project=${SHOP}`, `${LIST}&p=${SHOP}`], [`#tasks?task=${T9}`, `${LIST}&${opened("T9")}`, "Checkout fix"], [`#tasks?milestone=${m1}`, `${LIST}&open=${q(M1)}`, "Checkout"],
    ["#pull-requests", LIST], [`#pull-requests?project=${SHOP}`, `${LIST}&p=${SHOP}`], [`#task?key=${T9}`, `${WORK}?${opened("T9")}`, "Checkout fix"],
    [`#milestone?key=${m1}`, `${WORK}?open=${q(M1)}`, "Checkout"], [`#milestone?project=${SHOP}`, `${LIST}&p=${SHOP}`],
  ]) {
    for (const [how, go] of [["link", () => page.goto(`${f.origin}/app/${from}`)], ["reload", () => page.reload()]]) {
      await go();
      await page.locator("main h1", { hasText: "Work" }).waitFor();
      await until(() => hashOf(page), to, `${from}, ${how}`);
      if (name) await shows(page, name); else assert.equal(await panel(page).count(), 0, `${from}, ${how}`);
    }
  }
  await page.goto(`${f.origin}/app/#work?open=${q(key("T99"))}`);
  await shows(page, "This task is not on the board");
});

test("T1644 from Now: a task opens beside Now's own place, Back closes it there, and its crumb and its milestone stay in the panel", async t => {
  const page = await open(t, await board(t, "each"), { hash: "#now", height: 600 }), row = page.locator(`[data-part=work] [data-task="${key("T8")}"]`);
  await row.scrollIntoViewIfNeeded();
  const place = await page.evaluate(() => scrollY);
  await row.click();
  await shows(page, "Slow uploads");
  assert.equal(await page.locator("main h1").textContent(), "Now");
  await page.goBack();
  await closed(page);
  assert.deepEqual([await focused(page), await page.evaluate(() => scrollY)], [key("T8"), place]);
});

test("T1644 keyboard: the board is one Tab stop, the arrow keys move between cards and columns, and Enter opens the card", async t => {
  const page = await open(t, await board(t, "each"), { hash: WORK });
  await find(page).focus();
  await page.keyboard.press("Tab");
  assert.equal(await focused(page), key("T5"), "the first card of the column with something for you");
  for (const [press, id] of [["ArrowDown", "T4"], ["ArrowLeft", "T1"], ["ArrowUp", "T2"], ["ArrowUp", "T2"], ["ArrowLeft", "T2"], ["ArrowRight", "T5"], ["ArrowRight", "T10"]]) {
    await page.keyboard.press(press);
    assert.equal(await focused(page), key(id), press);
  }
  assert.equal(await page.locator(".kan [data-task][tabindex='0']").getAttribute("data-task"), key("T10"));
  await page.keyboard.press("Tab");
  assert.equal(await focused(page), "Earlier results", "one Tab leaves the cards");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await shows(page, "Price alerts");
  assert.deepEqual(await page.locator("[data-column]").evaluateAll(all => all.map(one => document.getElementById(one.getAttribute("aria-labelledby")).textContent)), ["Up next", "Plan", "Build", "Review", "Done today"]);
});

test("T1644 answer: a question in the panel takes your answer, the card goes on, and Undo opens the question again", async t => {
  const f = await board(t, "each"), page = await openPaired(t, f, SHOP, `${WORK}?${opened("T5")}`), ask = panel(page).locator("[data-need]");
  await shows(page, "Shared lists");
  await ask.getByRole("button", { name: PICK }).click();
  await panel(page).getByText(`Sent. Shared lists: you chose “${PICK}”.`).waitFor();
  assert.deepEqual([await ask.count(), await focused(page), await panel(page).getByText("Your answer is sent. The chief goes on when it picks it up.").count()], [0, "Shared lists", 1]);
  await item(page, "T5").filter({ hasText: "answer sent" }).waitFor();
  assert.equal(await column(page, "Plan").locator(".lab .am").count(), 0, "the column has no question for you now");
  await panel(page).getByRole("button", { name: "Undo" }).click();
  await ask.getByRole("button", { name: PICK }).waitFor();
  assert.match(await item(page, "T5").innerText(), /^Needs you/);
});

test("T1644 answer: an answer that the logbook refuses stays in the panel with its words, and a browser that is not paired reads the question and sees how to pair", async t => {
  const f = await board(t, "each"), page = await openPaired(t, f, SHOP, `${WORK}?${opened("T5")}`);
  await shows(page, "Shared lists");
  await page.route("**/api/answer", route => route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "This project is busy now. Try again in a moment.", again: true }) }));
  await panel(page).getByRole("button", { name: "No" }).click();
  await panel(page).getByText("Not sent: No.").waitFor();
  assert.equal(await panel(page).getByRole("button", { name: "Try again" }).count(), 1);
  assert.match(await item(page, "T5").innerText(), /^Needs you/);
  const reader = await open(t, f, { hash: `${WORK}?${opened("T5")}` });
  await shows(reader, "Shared lists");
  assert.equal(await panel(reader).getByText("Can a viewer copy a shared list into their own lists?").count() > 0, true);
  assert.deepEqual([await panel(reader).getByRole("button", { name: PICK }).isDisabled(), await panel(reader).getByText("This browser cannot answer yet.").count()], [true, 1]);
});

test("T1644 repaint: one changed task draws one card on the board and one row in the list, and the change is small", async t => {
  const f = await board(t, "large"), folder = largeFolder(0);
  for (const [hash, item] of [[WORK, ".kc"], [LIST, ".wr[data-task]"]]) {
    const page = await open(t, f, { hash }), one = page.locator(`${item}[data-task*="/${folder}/"]`).first();
    await one.waitFor();
    const task = await one.getAttribute("data-task"), id = task.split("/").at(-1), name = `A new name ${item}`;
    await f.server.idle(); await nextFrame(page);
    const start = await page.evaluate(() => window.boardCommits.length);
    editTable(join(f.logbooks, folder), "tasks", rows => rows.map(row => row.id === id ? { ...row, name } : row));
    await page.locator(`${item} b`, { hasText: name }).waitFor();
    await f.server.idle(); await nextFrame(page);
    assert.deepEqual((await repainted(page, start)).filter(drawn => drawn !== `task ${task}`), [], hash);
    assert.equal(await page.evaluate(() => window.boardFrames.at(-1)), "delta");
    const bytes = await page.evaluate(() => window.boardBytes);
    assert.ok(bytes < 8000, `${bytes} bytes for one changed task`);
    await page.context().close();
  }
});

test("F-T1644-4, F-T1644-5, F-T1644-13: a reload keeps the project with a panel open, and the place in the list; the menu says that the board reads before it has the projects", async t => {
  const f = await board(t, "large"), page = await open(t, f, { hash: `${LIST}&p=${largeFolder(0)}` });
  await page.locator(".wr[data-task]").first().waitFor();
  await page.evaluate(() => scrollTo(0, 300));
  await page.waitForFunction(() => scrollY === 300);
  await page.reload();
  await page.locator(".wr[data-task]").first().waitFor();
  await until(() => page.evaluate(() => scrollY), 300, "the same place after a reload");
  await page.locator(".wr[data-task]").first().click();
  await panel(page).getByText("All files and history", { exact: true }).click();
  await panel(page).locator(".all").waitFor();
  await page.reload();
  await panel(page).locator(".folds").waitFor();
  await page.locator(".nav [data-bar=work]").click();
  await until(() => hashOf(page), `${WORK}?p=${largeFolder(0)}`, "the project stays after a reload with a panel open");
  const early = await open(t, f, { hash: WORK, hold: true });
  await early.keyboard.press("g"); await early.keyboard.press("p");
  await early.getByRole("dialog", { name: "Projects" }).getByText("The board reads your projects.").waitFor();
});

test("T1644 widths and themes: nothing is wider than the screen, each text meets AA, a phone shows one column with five tabs, and each control there is 44 px tall", { timeout: 120_000 }, async t => {
  const f = await board(t, "each");
  for (const theme of ["dark", "light"]) for (const width of [390, 900, 1440]) for (const hash of [WORK, LIST, `${WORK}?${opened("T5")}`, `${WORK}?open=${q(M1)}`]) {
    const page = await open(t, f, { hash, width, height: 844, theme }), where = `${hash}, ${width}, ${theme}`;
    await (hash.includes("open") ? title(page) : item(page, "T9").or(item(page, "T5")).first()).waitFor();
    if (hash.includes(opened("T5"))) await panel(page).locator(".folds").waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, `${where}: no sideways scroll`);
    assert.deepEqual((await page.evaluate(measureContrast)).filter(one => one.ratio < one.need), [], where);
    if (width === 390) {
      const low = await page.locator("main button, main a[data-task], main .pillopt, dialog button, dialog summary, dialog a").evaluateAll(all => all.filter(one => one.getClientRects().length && one.getBoundingClientRect().height < 43.5).map(one => one.textContent || one.ariaLabel));
      assert.deepEqual(low, [], where);
      if (hash === WORK) {
        assert.deepEqual(await page.locator(".ktabs button").allInnerTexts().then(all => all.map(text => text.replace(/\s+/g, " ").trim())), ["3 Next", "3 Plan", "6 Build", "3 Review", "1 Done"]);
        assert.equal(await page.locator("[data-column]:visible").getAttribute("data-column"), "Plan", "the first column with something for you");
        await page.getByRole("button", { name: /^Build, 6 tasks/ }).click();
        assert.equal(await page.locator("[data-column]:visible").getAttribute("data-column"), "Build");
        await item(page, "T8").click();
        await shows(page, "Slow uploads");
        await panel(page).getByRole("button", { name: "Close" }).click();
        await closed(page);
        assert.deepEqual([await page.locator("[data-column]:visible").getAttribute("data-column"), await focused(page)], ["Build", key("T8")]);
      }
    }
    await page.context().close();
  }
});

test("T1644 states: a lost link keeps the panel and stops its answers; a project with an unread table says what it cannot tell; an archived project asks to be restored", async t => {
  const f = await board(t, "each"), page = await openPaired(t, f, SHOP, `${WORK}?${opened("T5")}`);
  await panel(page).locator(".folds").waitFor();
  await f.server.close();
  await panel(page).getByText("You can answer again when the link is back.").waitFor();
  assert.equal(await panel(page).getByRole("button", { name: PICK }).isDisabled(), true);
  const blind = await open(t, await board(t, "damaged"), { hash: `${WORK}?${opened("T2", NOTES)}` });
  await panel(blind).locator(".folds").waitFor();
  assert.equal(await panel(blind).getByText("The board cannot tell").count() > 0, true);
  assert.equal(await panel(blind).getByRole("button", { name: "Copy the request" }).count(), 0, "with no list of agents, the panel does not say that no agent works");
  const put = await open(t, await board(t, "archived"), { hash: `${WORK}?p=${SHOP}&${opened("T1")}` });
  await panel(put).getByText("This project is archived, so its work waits.").waitFor();
  const reading = await open(t, await board(t, "each"), { hash: WORK, hold: true });
  await reading.locator(".kan .sk").first().waitFor();
});

test("F-T1644-18: the old copy of a moved task says that it moved, never that it is done: the filter and each group give the live task first, and the copy's panel leads to it", async t => {
  const page = await open(t, await board(t, "moved"), { hash: LIST }), copy = page.locator(`.main [data-task="claude/${SHOP}/T2"]`), order = () => page.locator(".main .wr[data-task]").evaluateAll(all => all.map(row => row.dataset.task));
  await copy.waitFor();
  assert.deepEqual(await groups(page), ["Build", "Up next", "Done today", "Done earlier", "Moved to the shared logbook"]);
  assert.equal(await visible(copy), "Gift notes Sample shop P1 moved to the shared logbook");
  await find(page).fill("gift notes");
  assert.deepEqual(await order(), [key("T3"), `claude/${SHOP}/T2`]);
  await find(page).fill("done");
  assert.deepEqual(await order(), [key("T4"), `claude/${SHOP}/T3`], "only the tasks that are done, each one time");
  await find(page).fill("");
  await copy.click();
  await shows(page, "Gift notes");
  await panel(page).locator(".folds").waitFor();
  assert.match(await visible(panel(page).locator(".side")), /^Gift notes The task moved to the shared logbook, and its work goes on there\. This old copy is read-only\. Open the live task What it is for/);
  assert.equal(await panel(page).locator(".bars").count(), 0, "no step shows as passed");
  await panel(page).getByRole("link", { name: "Checkout", exact: true }).click();
  await shows(page, /^Checkout$/);
  assert.match(await visible(panel(page).locator(".side")), /1 done, 0 open, 3 moved to the shared logbook .*Checkout fix moved moved to the shared logbook/);
  await panel(page).getByRole("link", { name: /^Gift notes/ }).click();
  await panel(page).getByRole("link", { name: "Open the live task" }).click();
  await panel(page).getByText("Waits for Checkout fix.").waitFor();
  assert.equal(await hashOf(page), `${LIST}&${opened("T3")}`);
});

test("F-T1644-25: the filter of the board says how many matches are only in the list, and its link opens the list with the same filter", async t => {
  const page = await open(t, await board(t, "each"), { hash: WORK }), main = page.locator("main"), toList = main.getByRole("link", { name: "Open the list" });
  await item(page, "T9").waitFor();
  for (const [text, board, says, list] of [["why uploads", [], "0 open, 1 more in the list", ["Why uploads stop"]], ["badges", ["Gift notes"], "1 open, 1 more in the list", ["Gift notes", "Badges"]], ["T1", null, "7 open, 2 more in the list", null]]) {
    await find(page).fill(text);
    await main.getByText(says).waitFor();
    if (board) assert.deepEqual(await names(page.locator(".kan [data-task]")), board, text);
    assert.equal(await main.getByText("No task matches.").count(), 0, text);
    await toList.click();
    await page.locator(".main .wr").first().waitFor();
    assert.deepEqual([await hashOf(page), await find(page).inputValue(), await toList.count()], [LIST, text, 0]);
    if (list) assert.deepEqual(await names(page.locator(".main .wr")), list, text);
    await page.getByRole("link", { name: "Board", exact: true }).click();
    await page.locator(".kan, .none-found").first().waitFor();
  }
  await find(page).fill("map");
  assert.equal(await toList.count(), 0, "each match is on the board");
});

test("F-T1644-33: each text on a card, on a row and in the title of a group finds its task; the words of a state count together, and each more word narrows", async t => {
  const page = await open(t, await board(t, "each"), { hash: WORK }), found = () => page.locator(".main [data-task]").evaluateAll(all => all.map(one => one.dataset.task));
  await item(page, "T9").waitFor();
  const texts = selector => page.locator(selector).evaluateAll(all => all.flatMap(one => {
    const walk = document.createTreeWalker(one, NodeFilter.SHOW_ELEMENT, node => [...node.childNodes].some(child => child.nodeType === 3) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP), own = [];
    while (walk.nextNode()) own.push(walk.currentNode.innerText);
    const title = one.closest(".wgroup, .kcol").querySelector("h2").firstChild.textContent;
    return [...own, title].map(text => [text, one.dataset.task]);
  }));
  const each = async selector => {
    await page.locator(selector).first().waitFor();
    const pairs = await texts(selector), missed = [];
    assert.ok(pairs.length > 30, "the page shows its tasks");
    for (const text of new Set(pairs.map(([text]) => text))) {
      await find(page).fill(text);
      const got = await found();
      missed.push(...pairs.filter(([own, task]) => own === text && !got.includes(task)));
    }
    await find(page).fill("");
    assert.deepEqual(missed, [], selector);
  };
  await each(".kc");
  await page.getByRole("link", { name: "List", exact: true }).click();
  for (const by of ["Step", "Milestone", "Priority", "Chief"]) { await page.getByRole("button", { name: by, exact: true }).click(); await each(".wr[data-task]"); }
  await page.getByRole("button", { name: "Step", exact: true }).click();
  for (const [text, tasks] of [["up next", ["Order history", "Gift notes", "Trip notes"]], ["build", ["Price alerts", "Map legend", "Slow uploads", "Old map tiles", "Search filters", "Photo upload"]], ["free to start", []], ["since 11", ["Price alerts", "Checkout fix", "Slow uploads", "Share by link"]],
    ["in review", ["Checkout fix", "Map colours", "Offline maps"]], ["in revi", ["Checkout fix", "Map colours", "Offline maps"]], ["in review checkout", ["Checkout fix"]], ["checkout in review", ["Checkout fix"]], ["#28", ["Checkout fix"]], ["pr28", ["Checkout fix"]], ["PR 28", ["Checkout fix"]], ["fix checkout", ["Order history", "Checkout fix", "Price alerts"]]]) {
    await find(page).fill(text);
    assert.deepEqual((await names(page.locator(".main .wr"))).sort(), [...tasks].sort(), text);
  }
});

const asksAgain = logbooks => editTable(join(logbooks, SHOP), "gates", rows => rows.map(row => row.id === "G92" ? { ...row, answer: "" } : row));
const stuck = logbooks => editTable(join(logbooks, SHOP), "tasks", rows => rows.map(row => row.id === "T5" ? { ...row, state: "abandoned" } : row.id === "T14" ? { ...row, state: "building" } : row));
const archive = logbooks => writeFileSync(join(logbooks, SHOP, "config.json"), JSON.stringify({ name: "Sample shop", archived: true }));
const M2 = `${WORK}?open=${q(`m.${key("M2")}`)}`, STUCK = /Milestone 2: Sharing is stuck\. The pilot T5 was abandoned\. Choose a new pilot, or drop the milestone\. Answer in the chief's chat\./;

test("F-T1644-34: a milestone's panel shows its problem, also when you open it from Now, and in an archived project", async t => {
  const page = await open(t, await board(t, "each", { edit: logbooks => { editTable(join(logbooks, SHOP), "gates", rows => rows.filter(row => row.id !== "G5")); stuck(logbooks); } }), { hash: "#now" });
  await page.locator("[data-part=problems]", { hasText: "Milestone 2: Sharing is stuck." }).getByRole("link", { name: "See what to do" }).click();
  await page.locator("#ask .nh").getByRole("link", { name: "Sharing" }).click();
  await shows(page, "Sharing");
  assert.match(await visible(panel(page).locator(".askbox.bad")), STUCK);
  const put = await open(t, await board(t, "each", { edit: logbooks => { stuck(logbooks); archive(logbooks); } }), { hash: M2 });
  await shows(put, "Sharing");
  assert.match(await visible(panel(put).locator(".askbox.bad")), STUCK);
  await panel(put).getByText("This project is archived, so its work waits.").waitFor();
  const gone = await open(t, await board(t, "each", { edit: logbooks => editTable(join(logbooks, SHOP), "milestones", rows => rows.filter(row => row.id !== "M2")) }), { hash: M2 });
  assert.match(await visible(panel(gone).locator(".askbox.bad")), /^A milestone is missing from the logbook\. T\d.* name M2, so they cannot go on\..*Copy the request$/);
});

test("F-T1644-34: a milestone that waits for your approval asks in its panel: you answer there, Undo asks again, also after a reload; a browser that is not paired and an archived project say what to do first", async t => {
  const f = await board(t, "each", { edit: asksAgain }), page = await openPaired(t, f, SHOP, M2), ask = panel(page).locator("[data-need]");
  await ask.getByText("Approve milestone M2?").waitFor();
  await ask.getByRole("button", { name: "approve" }).click();
  await panel(page).getByText("Sent. Sharing: you chose “approve”.").waitFor();
  assert.deepEqual([await ask.count(), await focused(page)], [0, "Sharing"]);
  await f.server.idle();
  await page.reload();
  await panel(page).getByText("Sent. Sharing: you chose “approve”.").waitFor();
  await panel(page).getByRole("button", { name: "Undo" }).click();
  await ask.getByRole("button", { name: "approve" }).waitFor();
  const reader = await open(t, f, { hash: M2 });
  await panel(reader).getByText("Approve milestone M2?").waitFor();
  assert.deepEqual([await panel(reader).getByRole("button", { name: "approve" }).isDisabled(), await panel(reader).getByText("This browser cannot answer yet.").count()], [true, 1]);
  const put = await openPaired(t, await board(t, "each", { edit: logbooks => { asksAgain(logbooks); archive(logbooks); } }), SHOP, M2);
  await panel(put).getByText("Restore the project to answer.").waitFor();
  assert.equal(await panel(put).getByRole("button", { name: "approve" }).isDisabled(), true);
});

const asks = (question, more) => ({ asks: { question, options: "yes|no", recommendation: "yes", ...more }, asked: 1 }), SILENT = { state: "building", agents: ["implementer"], chief: "C3" };
const COPY = "Copy the request", IN_CHAT = "Merge it in the chief's chat.", PASTE = `Paste the request in the chief's chat. If that chat is gone, open a chat in the folder sample-shop and paste the request. ${COPY}`, QUIET = `, and its chief is quiet.`, THREE = `3 tasks of Sample shop wait for its chief. ${PASTE}`;
const HANDOVER = "Hand T7 from C1 (claude) to C2 (codex)? Runs that end as failed: none. Approve: C2 owns T7. Decline: C1 stays the owning chief. Ref: T7 · C1 (claude) → C2 (codex) · runs none · fresh";
const TASK_NEEDS = [
  ["gate", { name: "Shared lists", state: "building", ...asks("Two lists, or one?") }, "Two lists, or one?"],
  ["gate", { name: "Start page", state: "awaiting-you", ...asks("Which page?", { kind: "design" }) }, "Approve the design of Start page? asked 1 h ago Open the design to answer"],
  ["design", { name: "Help page", state: "awaiting-you" }, "Approve the design of Help page? Answer in the chief's chat."],
  ["merge", { name: "Price labels", state: "verified", verdicts: ["checks-pass", "review-clean"] }, "Merge PR 23, Price labels, into main? asked 1 h ago", IN_CHAT],
  ["merge", { name: "Order emails", state: "verified" }, `Merge PR 24, Order emails, into main? The board has not checked it. ${IN_CHAT} The chief runs the merge check first.`],
  ["none", { name: "Login page", state: "reviewing", chief: "C2" }, "No agent. Copy the request"],
  ["gate", { name: "Tag colours", state: "building", ...asks(HANDOVER, { options: "approve|decline", kind: "replace", chief: "C2" }) }, "An older sage asked to move this task to another chief. An answer only closes the question and moves nothing."],
  ["none", { name: "Slow uploads", ...SILENT }, "Stopped in Build, and the board cannot tell if its chief works.", `1 task of Sample shop waits for its chief. ${PASTE}`],
  ["gate", { name: "Search filters", ...SILENT, ...asks("Keep the old filter?") }, "Keep the old filter?"],
  ["none", { name: "Photo upload", state: "building", failed: 1 }, `Stopped in Build${QUIET}`, THREE],
  ["none", { name: "Map colours", state: "reviewing", verdicts: ["checks-fail"] }, `Stopped in Review${QUIET}`, THREE],
  ["none", { name: "Dark mode", state: "reviewing", verdicts: ["checks-pass", "qa-fail"] }, `Stopped in Review${QUIET}`, THREE],
  ["none", { name: "Crash reports", state: "verified", verdicts: ["checks-pass"] }, "The merge check refused it, so the chief repairs it."],
];
const MILESTONE_NEEDS = [
  ["stuck", "M1", "Sharing", "Milestone 1: Sharing is stuck. The pilot T14 was abandoned. Choose a new pilot, or drop the milestone. Answer in the chief's chat."],
  ["lost", "M2", "Checkout", `The approval of a milestone is lost. Ask the chief to repair the logbook, or to propose M2 again. ${COPY}`],
  ["missing", "M3", "Milestone 3", `A milestone is missing from the logbook. T16 names M3, so it cannot go on. Ask the chief to repair the logbook, or to take the task out of the milestone. ${COPY}`],
  ["gate", "M4", "Trips", "Approve milestone M4?"],
  ["unread", "M1", "Sharing", `Milestone 1: Sharing: its state cannot be read. The board cannot read gates.tsv. Ask the chief to repair the logbook. ${COPY}`],
];
const NO_TASK_OR_MILESTONE = ["move", "orphan", "logbook", "milestones", "releases", "limit", "source"];
const PILOTS = [{ name: "Share links", state: "abandoned", milestone: "M1", last: 5 }, { name: "Checkout fix", state: "framed", milestone: "M2" }, { name: "Gift notes", state: "framed", milestone: "M3" }, { name: "Trip notes", state: "framed", milestone: "M4" }];
const MILESTONES = [{ id: "M1", name: "Sharing", pilot: "T14" }, { id: "M2", name: "Checkout", pilot: "T15" }, { id: "M4", name: "Trips", pilot: "T17" }];
const everyNeed = [{ id: SHOP, name: "Sample shop", chief: "quiet", tasks: [...TASK_NEEDS.map(([, { verdicts, ...task }]) => task), ...PILOTS], milestones: MILESTONES }];
function writeEveryNeed(logbooks) {
  const dir = join(logbooks, SHOP), noon = new Date().setHours(12, 0, 0, 0), at = hours => new Date(noon - hours * 3_600_000).toISOString(), merges = bindCheckout(logbooks, join(logbooks, "..", "sample-shop"), SHOP, at(48));
  editTable(dir, "runs", rows => rows.map(row => row.status === "running" ? { ...row, chief: "C3", started: at(40) } : row));
  editTable(dir, "gates", rows => rows.filter(row => row.id !== "G92").map(row => row.id === "G93" ? { ...row, answer: "" } : row));
  editTable(dir, "ledger", () => TASK_NEEDS.flatMap(([kind, { verdicts = [] }], i) => verdicts.map(verdict => ({ task: `T${i + 1}`, pr: String(20 + i), sha: kind === "merge" ? merges : `${20 + i}`.repeat(20), kind: verdict, cycle: "1", at: at(1) }))));
  writeFileSync(join(dir, "chiefs.tsv"), `id\tprovider\tnative\tat\nC1\tclaude\tsession-a\t${at(48)}\nC2\tcodex\tsession-b\t${at(48)}\nC3\tcodex\tsession-c\t${at(48)}\n`);
  writeFileSync(join(dir, "observations.json"), JSON.stringify({ version: 1, records: [{ id: "O1", task: "T6", kind: "pr", source: "sample recorder", basis: "observed", observedAt: at(48), recordedAt: at(48), data: { repository: "https://github.com/sample-owner/sample-shop", number: 25, state: "open", head: "25".repeat(20) } }] }));
  writeFileSync(join(logbooks, "projects.tsv"), `logbook\tat\thow\n${SHOP}\t${at(48)}\tinit\n`);
}

test("F-T1644-52: each kind of problem and question that the board makes for a task or a milestone shows in its panel, with its words and its next step", async t => {
  const kinds = [...TASK_NEEDS, ...MILESTONE_NEEDS].map(([kind]) => kind).filter(kind => kind !== "none"), made = [], missed = [];
  assert.deepEqual([...new Set([...kinds, ...NO_TASK_OR_MILESTONE])].sort(), Object.keys(NEEDS).sort(), "a new kind needs its panel here");
  const look = async (cases, options) => {
    const page = await open(t, await board(t, everyNeed, options), { hash: WORK });
    await item(page, "T1").waitFor();
    const { needs, milestones } = await page.evaluate(() => window.boardModel);
    made.push(...[...needs, ...milestones.flatMap(({ need }) => need ?? [])].map(({ kind }) => kind));
    for (const [kind, opens, name, ...words] of cases) {
      await page.evaluate(hash => { location.hash = hash; }, `${WORK}?open=${q(opens)}`);
      await shows(page, name);
      const said = await visible(panel(page).locator(".side"));
      missed.push(...words.filter(text => !said.includes(text)).map(text => `${kind}, ${name}: no "${text}" in "${said.slice(0, 300)}"`));
    }
  };
  const milestone = ([kind, id, ...rest]) => [kind, `m.${key(id)}`, ...rest], [unread, ...read] = MILESTONE_NEEDS.toReversed();
  await look([...TASK_NEEDS.map(([kind, { name }, ...words], i) => [kind, key(`T${i + 1}`), name, ...words]), ...read.map(milestone)], { edit: writeEveryNeed });
  await look([milestone(unread)], { damage: join(SHOP, "gates.tsv") });
  assert.deepEqual(kinds.filter(kind => !made.includes(kind)), [], "the board makes each kind from the logbook");
  assert.deepEqual(missed, []);
});

test("F-T1644-52, T1648: a stopped chief is one problem on Now, in Needs you and in the panel of its task: each shows the folder and copies the same text, and F-T1677-40: Now shows the text that it copied and links to the tasks", async t => {
  const tasks = [{ name: "Slow uploads", state: "building", last: 5 }, { name: "Map colours", state: "reviewing", last: 6 }, { name: "Gift notes", state: "framed" }], quote = "Take up the work of Sample shop. The chief stopped at 09:00. These tasks wait: Slow uploads, Map colours. Go on with each one, or tell me what stops it.";
  const page = await open(t, await board(t, [{ id: SHOP, name: "Sample shop", chief: "stopped", tasks }], { edit: logbooks => bindCheckout(logbooks, join(logbooks, "..", "sample-shop"), SHOP, new Date().toISOString()) }), { hash: "#now" }), hero = page.locator(".hero"), side = panel(page).locator(".side");
  await page.evaluate(() => { navigator.clipboard.writeText = async text => { window.copied = text; }; });
  const read = async box => {
    await box.getByRole("button", { name: COPY }).click();
    assert.match(await visible(box), /Open a chat in the folder sample-shop and paste the request/i);
    return page.evaluate(() => { const { copied } = window; delete window.copied; return copied; });
  };
  assert.match(await visible(hero), /^The chief of Sample shop stopped at 09:00\. .* Open a chat in the folder sample-shop and paste the request\. That chat takes up the 2 tasks\. Copy the request See the 2 tasks$/);
  assert.equal(await read(hero), quote);
  assert.deepEqual([await hero.getByRole("button").textContent(), await hero.locator(".req").textContent()], ["Copied", quote]);
  await hero.getByRole("link", { name: "See the 2 tasks" }).click();
  await page.getByText(quote).waitFor();
  assert.equal(await read(page.locator("#ask")), quote);
  assert.deepEqual([await page.locator("#ask .stops a").allTextContents(), await page.locator(".nav .ct.bad").textContent()], [["Slow uploads", "Map colours"], "1 problem"]);
  await page.evaluate(hash => { location.hash = hash; }, `${WORK}?${opened("T2")}`);
  await shows(page, "Map colours");
  assert.match(await visible(side), /Stopped in Review at 09:00, because the chief of Sample shop stopped\./);
  assert.equal(await read(side), quote);
  assert.equal(await cardsIn(page, "Up next").then(all => all.join()), "Gift notes");
});

test("F-T1648-217, F-T1648-229: a question of a stopped chief shows one chat to open: a merge says to merge it there, and an answer will be saved", async t => {
  const bind = logbooks => bindCheckout(logbooks, join(logbooks, "..", "sample-shop"), SHOP, new Date().toISOString()), hero = page => page.locator(".hero");
  const asks = { question: "Send a daily email?", options: "yes|no" }, first = await open(t, await board(t, [{ id: SHOP, name: "Sample shop", chief: "stopped", tasks: [{ name: "Daily email", state: "awaiting-you", asks, asked: 6 }] }], { edit: bind }), { hash: "#now" });
  assert.equal(await hero(first).locator(".warnline").textContent(), "The chief of Sample shop stopped at 09:00. Your answer will be saved, but nothing starts until you open a chat in the folder sample-shop.");
  assert.equal(await hero(first).locator("h2").innerText(), "Needs you 1 question");
  await first.evaluate(({ task, project }) => window.boardSend({ set: { needs: [{ key: `${task}/merge/0`, kind: "merge", question: "Autopilot is off.", more: [], gate: null, task: { key: task, id: "T1", name: "Daily email" }, project, askedAt: null, pr: "20" }] } }), { task: key("T1"), project: SHOP });
  await hero(first).locator(".q", { hasText: "Merge PR 20, Daily email, into main?" }).waitFor();
  assert.equal(await hero(first).locator(".warnline").textContent(), "The chief of Sample shop stopped at 09:00.");
  assert.equal(await hero(first).locator(".btns b").textContent(), "Open a chat in the folder sample-shop, and say there to merge it.");
  assert.equal(await hero(first).locator(".q + .muted").textContent(), "Daily email", "a question with no time shows none");
});

test("F-T1644-55: the hint of the filter is whole on the board and in the list, at each width, with and without an open task", async t => {
  const page = await open(t, await board(t, "each"), { hash: WORK }), cut = [];
  for (const width of [390, 641, 900, 1240, 1440]) for (const hash of [WORK, LIST, `${WORK}?${opened("T9")}`, `${LIST}&${opened("T9")}`]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(to => { location.hash = to; }, hash);
    await (hash.includes("open=") ? shows(page, "Checkout fix") : closed(page));
    await nextFrame(page);
    const [needs, gets] = await page.locator(".find input").evaluate(field => {
      const hint = document.createElement("span");
      hint.style.cssText = "position: absolute; white-space: nowrap";
      hint.textContent = field.placeholder;
      field.after(hint);
      const { width } = hint.getBoundingClientRect();
      hint.remove();
      return [width, field.clientWidth];
    });
    if (needs > gets) cut.push(`${width} px, ${hash.replace(/&?open=.*/, " and a task")}: ${Math.ceil(needs)} px of text in ${gets} px`);
  }
  assert.deepEqual(cut, []);
});
