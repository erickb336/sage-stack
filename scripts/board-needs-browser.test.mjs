import "./test-env.mjs";
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { PICK } from "./fixtures/board-now.mjs";
import { measureContrast } from "./fixtures/contrast.mjs";
import { editTable } from "./fixtures/logbook-edit.mjs";
import { board, hashOf, nextFrame, open, openPaired } from "./fixtures/now-page.mjs";

const SHOP = "sample-shop-5a0b1c", NOTES = "sample-notes-6b1c2d", MAPS = "sample-maps-7c2d3e", ALL = [SHOP, NOTES, MAPS], key = (project, id) => `shared/${project}/${id}`, q = encodeURIComponent;
const LISTS = "Can a viewer copy a shared list into their own lists?", CRASH = "Send crash reports on their own, or ask each time?", DESIGN = "Approve the design of Start page?";
const ask = page => page.locator("#ask"), list = page => page.locator(".qlist"), side = page => page.locator(".side"), hero = page => page.locator("[data-part=needs]");
const shows = (page, text) => ask(page).locator(".q", { hasText: text }).waitFor();
const ready = page => page.locator("#ask button[data-key]:enabled").first().waitFor();
const focus = page => page.evaluate(() => document.activeElement.id || document.activeElement.getAttribute("aria-label") || document.activeElement.textContent);
const groups = page => list(page).evaluate(place => [...place.querySelectorAll("h2")].map(head => [head.textContent, ...[...head.nextElementSibling.querySelectorAll("b")].map(item => item.textContent)]));
const answerOf = (f, project, id) => { let answer; editTable(join(f.logbooks, project), "gates", rows => { answer = rows.find(row => row.id === id).answered; return rows; }); return answer ? JSON.parse(answer).answer : null; };
function inChat(f, project, id, answer) {
  let task;
  editTable(join(f.logbooks, project), "gates", rows => { const row = rows.find(item => item.id === id); row.answer = answer; task = row.task; return rows; });
  editTable(join(f.logbooks, project), "tasks", rows => { rows.find(row => row.id === task).state = "briefed"; return rows; });
}
async function holdAnswers(page) {
  let release;
  const held = new Promise(done => { release = done; });
  await page.route("**/api/answer", async route => { await held; await route.continue(); });
  return release;
}

test("T1639 Needs you: every open question in the order of Now, the chief's pick first with what each answer leads to and costs, what waits for it, and what to look at", async t => {
  const f = await board(t, "question"), page = await open(t, f, { hash: "#needs" });
  await page.locator("#ask dl").first().waitFor();
  assert.deepEqual(await groups(page), [["Questions, oldest first", LISTS, CRASH, DESIGN]]);
  assert.deepEqual((await ask(page).locator(".opts li").allInnerTexts()).map(text => text.split("\n").filter(Boolean)), [
    [PICK, "the chief's pick", "Next", "The plan adds a \"Copy to my lists\" button.", "Cost", "1 to 2 h more agent time"], ["No", "Next", "Viewers can only read the list.", "Cost", "No extra time"]]);
  await ask(page).getByText("Shared lists waits for this.").waitFor();
  assert.deepEqual(await page.locator(".mat li").allInnerTexts(), ["The plan", "Prototype", "The task: Shared lists"]);
  assert.equal(await ask(page).locator("button[data-key]").count(), 0, "a browser that is not paired reads");
  await ask(page).getByText(/^This browser only reads\. Pair it once, then answer here\./).waitFor();
  await list(page).getByRole("link", { name: CRASH }).click();
  await shows(page, CRASH);
  assert.equal(await hashOf(page), `#needs?q=${q(key(NOTES, "G1"))}`);
  await page.reload();
  await shows(page, CRASH);
  await page.goBack();
  await shows(page, LISTS);
});

test("T1639 Needs you: a problem says what happened and gives a request for the chief; with nothing to answer the page says so once; with a filter it counts the questions of the other projects", async t => {
  const page = await open(t, await board(t, "stopped"), { hash: "#needs" });
  await shows(page, "Slow uploads stopped.");
  assert.deepEqual(await groups(page), [["Problems", "Slow uploads stopped."]]);
  await ask(page).getByRole("button", { name: "Copy the request" }).waitFor();
  const calm = await open(t, await board(t, "calm"), { hash: "#needs" });
  await shows(calm, "Nothing needs you.");
  assert.deepEqual([await list(calm).count(), await calm.locator("main h1, main h2, main .q").allInnerTexts()], [0, ["Needs you", "Nothing needs you."]]);
  const f = await board(t, "question", { edit: logbooks => inChat({ logbooks }, NOTES, "G1", "Ask each time") });
  const notes = await open(t, f, { hash: `#needs?p=${NOTES}` });
  await shows(notes, "Nothing needs you.");
  await notes.getByRole("link", { name: "2 questions wait in other projects" }).click();
  await shows(notes, LISTS);
});

test("T1639 keyboard only: each answer brings the focus to the next question, a design takes words, the last one leaves the focus on the page, and Undo brings the question back", async t => {
  const f = await board(t, "question"), page = await openPaired(t, f, ALL, "#needs");
  await ready(page);
  await page.keyboard.press("j");
  await shows(page, CRASH);
  await page.keyboard.press("k");
  await shows(page, LISTS);
  await ready(page);
  await page.keyboard.press("1");
  await shows(page, CRASH);
  assert.equal(await focus(page), "ask");
  await ready(page);
  await page.keyboard.press("2");
  await shows(page, DESIGN);
  await ready(page);
  await page.keyboard.press("2");
  await page.keyboard.type("1 / j, with a bigger map.");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await shows(page, "Nothing needs you.");
  assert.equal(await focus(page), "ask");
  await list(page).getByText("Sent: Approve with your words: 1 / j, with a bigger map. for Start page").waitFor();
  assert.deepEqual([answerOf(f, SHOP, "G1"), answerOf(f, NOTES, "G1"), answerOf(f, MAPS, "G1")], [PICK, "On their own", "Approve with your words: 1 / j, with a bigger map."]);
  const undo = list(page).locator("li", { hasText: "Crash reports" }).getByRole("button", { name: "Undo" });
  await undo.focus();
  await page.keyboard.press("Enter");
  await shows(page, CRASH);
  assert.equal(await focus(page), "ask", "the question that came back has the focus");
  assert.equal(answerOf(f, NOTES, "G1"), null);
  await page.goto(`${f.origin}/app/#needs?q=${q(key(MAPS, "G1"))}`);
  await ask(page).getByText("1 / j, with a bigger map. The chief picks it up at its next step.").waitFor();
});

test("T1639 on a phone: a thumb answers each question from the first screen, and the next one starts at the top", async t => {
  const f = await board(t, "question"), page = await openPaired(t, f, ALL, "#needs");
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [question, answer, next] of [[LISTS, PICK, CRASH], [CRASH, "Ask each time", DESIGN], [DESIGN, "Approve", "Nothing needs you."]]) {
    await shows(page, question);
    await ready(page);
    const button = ask(page).getByRole("button", { name: `Choose: ${answer}`, exact: true }), box = await button.boundingBox();
    assert.ok(box.height >= 44 && box.width >= 250, `${question}: a wide button, ${JSON.stringify(box)}`);
    await button.click();
    await shows(page, next);
    const { y } = await ask(page).boundingBox();
    assert.ok(y >= 0 && y < 200, `${next}: the card starts on the screen, at ${y} px`);
  }
});

test("T1639, F-T1639-6, -7, -8: an answer is on its way until the server has it, then sent, with the same words on Needs you, on Now, in both panels and in Work; the answer of a milestone names the milestone, and a panel that still has a question says that it waits", async t => {
  const f = await board(t, "each", { edit: root => {
    editTable(join(root, SHOP), "gates", rows => { rows.find(row => row.id === "G92").answer = ""; return rows; });
  } }), page = await openPaired(t, f, SHOP, "#needs"), task = `#work?open=${q(key(SHOP, "T5"))}`, milestone = `#work?open=${q(`m.${key(SHOP, "M2")}`)}`;
  const release = await holdAnswers(page), said = place => place.locator("[data-answered]").allInnerTexts().then(all => all.map(text => text.replace(/\s*\n\s*/g, " ")));
  await ask(page).getByText("Merge it in the chief's chat.").waitFor();
  assert.equal(await ask(page).locator("button[data-key]").count(), 0, "the board does not merge");
  await page.keyboard.press("j");
  await shows(page, "Approve milestone M2?");
  await ready(page);
  await page.keyboard.press("1");
  await shows(page, LISTS);
  assert.deepEqual(await said(page), ["On its way: approve for Sharing Undo"]);
  assert.equal(await list(page).getByRole("button", { name: "Undo" }).isDisabled(), true);
  await page.goto(`${f.origin}/app/${task}`);
  await side(page).locator(".askq", { hasText: LISTS }).waitFor();
  assert.deepEqual([await said(side(page)), await side(page).getByText(/Your answer is/).count()], [["On its way: approve for Sharing Undo"], 0], "the panel of the task has one more question, so its top line does not speak of an answer");
  await side(page).getByRole("button", { name: PICK }).click();
  await side(page).getByText("Your answer is on its way.").waitFor();
  assert.equal(await side(page).getByText(/is sent/).count(), 0, "not sent before the server has it");
  assert.match(await page.locator(`.kc[data-task="${key(SHOP, "T5")}"]`).innerText(), /answer on its way/);
  release();
  await side(page).getByText("Your answer is sent. The chief goes on when it picks it up.").waitFor();
  assert.match(await page.locator(`.kc[data-task="${key(SHOP, "T5")}"]`).innerText(), /answer sent/);
  await side(page).locator("[data-answered]", { hasText: "On its way" }).waitFor({ state: "detached" });
  const both = ["Sent: approve for Sharing Undo", `Sent: ${PICK} for Shared lists Undo`].sort();
  assert.deepEqual((await said(side(page))).sort(), both);
  await page.goto(`${f.origin}/app/${milestone}`);
  await side(page).locator("[data-answered]").first().waitFor();
  assert.deepEqual(await said(side(page)), ["Sent: approve for Sharing Undo"]);
  for (const hash of ["#now", "#needs"]) {
    await page.goto(`${f.origin}/app/${hash}`);
    await page.locator("main [data-answered]").nth(1).waitFor();
    assert.deepEqual((await said(page)).sort(), both, hash);
  }
});

test("T1639 what happened to an answer: refused and lost come back with Try again, which sends the same answer; an answer given first in the chat shows it, and the question stays until the owner goes on", async t => {
  const f = await board(t, "question"), page = await openPaired(t, f, ALL, "#needs");
  let reply = route => route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ ok: false, again: true, text: "This project is busy now. Try again in a moment." }) });
  await page.route("**/api/answer", route => reply(route));
  await ready(page);
  await page.keyboard.press("2");
  await ask(page).getByRole("alert").filter({ hasText: /^Not sent: No\. This project is busy now\. Try again in a moment\./ }).waitFor();
  await shows(page, LISTS);
  assert.equal(await focus(page), "ask");
  reply = route => route.abort();
  await ask(page).getByRole("button", { name: "Try again" }).click();
  await ask(page).getByRole("alert").filter({ hasText: /^Maybe not sent: No\. The board could not reach your Mac\./ }).waitFor();
  assert.equal(answerOf(f, SHOP, "G1"), null);
  reply = route => route.continue();
  await ask(page).getByRole("button", { name: "Try again" }).click();
  await list(page).getByText("Sent: No for Shared lists").waitFor();
  assert.equal(answerOf(f, SHOP, "G1"), "No");

  await shows(page, CRASH);
  await ask(page).focus();
  inChat(f, NOTES, "G1", "On their own");
  await ask(page).getByText(/^Answered first in a place that sage did not record at .*: On their own\. The first answer wins\./).waitFor();
  assert.equal(await focus(page), "ask", "F-T1639-5: the focus stays on the card");
  await ask(page).getByRole("link", { name: "Go to the next question" }).click();
  await shows(page, DESIGN);
});

test("F-T1639-5: the focus never goes to the page's body: after an Undo in a panel, after Clear the filter, and when the chat answers the open question of a panel", async t => {
  const f = await board(t, "question"), page = await openPaired(t, f, ALL, `#work?open=${q(key(SHOP, "T1"))}`), at = () => page.evaluate(() => [document.activeElement === document.body, !!document.activeElement.closest(".side")]);
  await side(page).locator("button[data-key]:enabled").first().focus();
  await page.keyboard.press("1");
  const undo = side(page).getByRole("button", { name: "Undo" });
  await undo.click();
  await side(page).locator("button[data-key]:enabled").first().waitFor();
  assert.deepEqual(await at(), [false, true], "after the Undo");
  await side(page).locator("button[data-key]").first().focus();
  inChat(f, SHOP, "G1", "No");
  await side(page).locator("button[data-key]").first().waitFor({ state: "detached" });
  assert.deepEqual(await at(), [false, true], "after an answer in the chat");
  await page.keyboard.press("Escape");
  await page.locator(".find input").fill("zzzz");
  await page.getByRole("button", { name: /Clear/ }).focus();
  await page.keyboard.press("Enter");
  await page.locator(".kc").first().waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.matches(".find input")), true, "after Clear the filter");
});

test("F-T1639-1: on Now, Tab, j and the screen have one order at 390, 900 and 1440 px: the question first where it shows first", async t => {
  const f = await board(t, "question");
  for (const width of [390, 900, 1440]) {
    const page = await open(t, f, { width });
    await hero(page).locator(".q").waitFor();
    const parts = await page.locator("main [data-part]").evaluateAll(all => all.map(part => ({ part: part.dataset.part, top: part.getBoundingClientRect().top, left: part.getBoundingClientRect().left })));
    if (width < 1000) assert.deepEqual(parts.map(({ part }) => part), [...parts].sort((a, b) => a.top - b.top || a.left - b.left).map(({ part }) => part), `${width} px: the order of Tab is the order on the screen`);
    await page.keyboard.press("j");
    assert.equal(await hero(page).locator(":focus").count(), 1, `${width} px: j goes to the question first`);
    await page.keyboard.press("j");
    assert.match(await page.evaluate(() => document.activeElement.className), /nrow/, `${width} px: then to the tasks`);
    await page.context().close();
  }
});

test("F-T1639-2, -3, -4: with a filter, Needs you opens and keeps the questions of that project, also after an answer and in its links", async t => {
  const f = await board(t, "question"), page = await openPaired(t, f, ALL, `#work?p=${NOTES}`), chosen = () => page.locator(".scope [aria-current=true]").evaluate(link => link.dataset.project);
  await page.locator(".nav [data-bar=needs]").click();
  await shows(page, CRASH);
  assert.deepEqual([await groups(page), await chosen()], [[["Questions, oldest first", CRASH]], NOTES]);
  await ready(page);
  await page.keyboard.press("1");
  await shows(page, "Nothing needs you.");
  assert.deepEqual([await hashOf(page), await chosen()], [`#needs?p=${NOTES}`, NOTES]);
  await page.locator(".nav [data-bar=now]").click();
  await page.waitForFunction(project => location.hash === `#now?p=${project}`, NOTES);
  await page.locator(".nav [data-bar=needs]").click();
  await list(page).getByText("Sent: Ask each time for Crash reports").waitFor();
  assert.equal(await chosen(), NOTES);
});

test("T1639 a new question takes no click and no key for 0.5 s", async t => {
  const f = await board(t, "question"), page = await openPaired(t, f, ALL, "#needs");
  await ready(page);
  await page.clock.install({ time: f.now });
  await page.clock.pauseAt(new Date(f.now.getTime() + 60_000));
  await page.keyboard.press("1");
  await shows(page, CRASH);
  await page.clock.runFor(400);
  await page.keyboard.press("1");
  assert.equal(await ask(page).locator("button[data-key]:enabled").count(), 0);
  await page.clock.runFor(200);
  await ready(page);
  await page.keyboard.press("1");
  await shows(page, DESIGN);
  assert.equal(answerOf(f, MAPS, "G1"), null);
});

test("T1639 jump box: from each page one key finds a task by its number, its pull request or a part of its name, a milestone and an agent at work; Esc brings the focus back", async t => {
  const f = await board(t, "each"), page = await open(t, f, { hash: "#now" }), box = page.getByRole("combobox"), found = () => page.getByRole("option").evaluateAll(all => all.map(row => row.firstChild.textContent));
  const PAGES = ["#now", "#needs", "#work", "#work?view=list", "#agents", "#stats", `#work?open=${q(key(SHOP, "T9"))}`, `#task?key=${q(key(SHOP, "T9"))}&tab=log`, `#run?key=${q(key(SHOP, "T9"))}&run=R1`];
  for (const hash of PAGES) {
    await page.goto(`${f.origin}/app/${hash}`);
    const from = page.locator(".nav [data-bar=work]");
    await from.focus();
    await page.keyboard.press("ControlOrMeta+k");
    await box.waitFor();
    await page.keyboard.press("Escape");
    await box.waitFor({ state: "detached" });
    assert.equal(await from.evaluate(link => link === document.activeElement), true, `${hash}: Esc gives the focus back`);
  }
  const go = async (text, first, at) => {
    await page.goto(`${f.origin}/app/#now`);
    await page.locator("main h1", { hasText: "Now" }).waitFor();
    await page.locator("body").press("/");
    await box.pressSequentially(text);
    assert.equal((await found())[0], first, text);
    await page.keyboard.press("Enter");
    await page.waitForFunction(hash => location.hash.includes(hash), at);
  };
  for (const text of ["T9", "9", "#9", "t 9", "28", "PR 28", "check fix", "CHECKOUT F"]) await go(text, "Checkout fix", `open=${q(key(SHOP, "T9"))}`);
  assert.match(await side(page).locator("h2").first().innerText(), /Checkout fix/);
  await go("shari", "Sharing", `open=${q(`m.${key(SHOP, "M2")}`)}`);
  await go("lead check", "Lead, Checkout fix", `#run?key=${q(key(SHOP, "T9"))}&run=`);
});

test("T1639 jump box: the field keeps the focus and names the chosen row; the arrows go round; nothing found says what to try; a moved copy is not in the list", async t => {
  const page = await open(t, await board(t, "each"), { hash: "#work" }), box = page.getByRole("combobox"), chosen = () => page.evaluate(() => { const row = document.getElementById(document.activeElement.getAttribute("aria-activedescendant")); return [row?.firstChild.textContent, row?.getAttribute("aria-selected")]; });
  await page.getByRole("button", { name: "Jump to anything" }).click();
  await box.fill("check");
  assert.deepEqual(await page.getByRole("option").evaluateAll(all => all.map(row => row.getAttribute("aria-label"))), ["Checkout fix, Sample shop · 2 agents at work", "Checkout, Sample shop", "Lead, Checkout fix, Sample shop", "Code reviewer, Checkout fix, Sample shop"]);
  assert.deepEqual(await page.locator("#jump-list .lab").allInnerTexts(), ["Tasks", "Milestones", "Agents"], "and no empty place for files");
  const seen = [await chosen()];
  for (const press of ["ArrowDown", "ArrowUp", "ArrowUp"]) { await page.keyboard.press(press); seen.push(await chosen()); }
  assert.deepEqual(seen, [["Checkout fix", "true"], ["Checkout", "true"], ["Checkout fix", "true"], ["Code reviewer, Checkout fix", "true"]]);
  assert.equal(await page.getByRole("status").filter({ hasText: "4 results" }).count(), 1);
  await box.fill("zzzz");
  await page.getByText("Nothing matches. Try a name, or a number like 32.").waitFor();
  assert.deepEqual([await box.getAttribute("aria-expanded"), await box.getAttribute("aria-activedescendant")], ["false", null]);
  const moved = await open(t, await board(t, "moved"), { hash: "#work" });
  await moved.keyboard.press("/");
  await moved.getByRole("combobox").fill("Checkout fix");
  assert.equal(await moved.getByRole("option").filter({ hasText: /^Checkout fix/ }).count(), 1);
});

test("T1639 jump box with 1,600 tasks: it draws 9 rows at most, bounds a long pasted text, and a change of the board while it is open keeps the text and the focus", async t => {
  const f = await board(t, "large"), page = await open(t, f), box = page.getByRole("combobox"), rows = page.getByRole("option");
  await hero(page).locator(".q").waitFor();
  await page.keyboard.press("/");
  for (const [text, most] of [["s", 9], ["se", 9], ["work", 9]]) { await box.fill(text); assert.equal(await rows.count(), most, text); }
  await box.fill("");
  await box.evaluate(field => { field.focus(); document.execCommand("insertText", false, "search ".repeat(20_000)); });
  assert.ok((await box.inputValue()).length <= 120);
  await box.fill("search");
  await f.server.idle(); await nextFrame(page);
  const before = await rows.allInnerTexts();
  await page.evaluate(() => window.boardSend({}));
  await nextFrame(page);
  assert.deepEqual([await box.inputValue(), await box.evaluate(field => field === document.activeElement), await rows.allInnerTexts()], ["search", true, before]);
});

test("T1639 keys: g with n, i, w, a or r opens each page; the switch in Keys turns the single characters off, also after a reload, and Cmd or Ctrl with K, Enter and Esc still work", async t => {
  const page = await open(t, await board(t, "question"), { hash: "#stats" }), at = bar => page.locator(`.nav [data-bar=${bar}][aria-current=page]`).waitFor();
  for (const [letter, bar] of [["n", "now"], ["i", "needs"], ["w", "work"], ["a", "agents"], ["r", "results"]]) { await page.keyboard.press("g"); await page.keyboard.press(letter); await at(bar); }
  await page.keyboard.press("?");
  const letters = page.getByRole("switch", { name: /^Single-letter keys/ });
  assert.equal(await letters.isChecked(), true);
  await letters.focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("Escape");
  for (const reload of [false, true]) {
    if (reload) { await page.reload(); await at("results"); }
    for (const one of ["/", "?", "g", "n", "j", "1"]) await page.keyboard.press(one);
    await nextFrame(page);
    assert.deepEqual([await page.locator("dialog").count(), await hashOf(page)], [0, "#stats"], "no single character acts");
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("combobox").waitFor();
    await page.keyboard.press("Escape");
    await page.locator("dialog").waitFor({ state: "detached" });
  }
  await page.getByRole("button", { name: "Board menu" }).click();
  await page.getByRole("button", { name: /^Keys/ }).click();
  await letters.click();
  await page.keyboard.press("Escape");
  await page.locator("dialog").waitFor({ state: "detached" });
  await page.keyboard.press("/");
  await page.getByRole("combobox").waitFor();
});

test("T1639 repaint: a change in another task touches nothing on Needs you, and its message is small", async t => {
  const f = await board(t, "large"), page = await open(t, f, { hash: "#needs" });
  await page.locator("#ask .opts li").first().waitFor();
  await f.server.idle(); await nextFrame(page);
  const task = await page.evaluate(() => { const { tasks } = window.boardModel, one = tasks.find(item => item.state === "building"); return one.key; }), [, folder, id] = task.split("/");
  await page.evaluate(() => { window.touched = []; new MutationObserver(all => window.touched.push(...all.map(item => item.target.className || item.target.nodeName))).observe(document.querySelector(".inbox"), { subtree: true, childList: true, characterData: true, attributes: true }); });
  const frames = await page.evaluate(() => window.boardFrames.length);
  editTable(join(f.logbooks, folder), "tasks", rows => { rows.find(item => item.id === id).name = "A new name"; return rows; });
  await page.waitForFunction(n => window.boardFrames.length > n, frames);
  await f.server.idle(); await nextFrame(page);
  assert.deepEqual(await page.evaluate(() => window.touched), []);
  assert.ok(await page.evaluate(() => window.boardBytes) < 8_000, "one changed task is a small message");
});

test("T1639 widths and themes: Needs you and the jump box are never wider than the screen, each text meets AA contrast, and on a phone each control is 44 px tall", async t => {
  for (const [state, paired] of [["question", true], ["question"], ["stopped"], ["calm"]]) {
    const f = await board(t, state);
    for (const theme of ["dark", "light"]) for (const width of [1440, 900, 390]) {
      const page = paired ? await openPaired(t, f, ALL, "#needs") : await open(t, f, { hash: "#needs", width, theme }), at = `${state}${paired ? ", paired" : ""}, ${width} px, ${theme}`;
      if (paired) { await page.setViewportSize({ width, height: 900 }); await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme); await ready(page); }
      await ask(page).locator(".q").waitFor();
      const check = async part => {
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= width, `${at}, ${part}: no sideways scroll`);
        assert.deepEqual((await page.evaluate(measureContrast)).filter(item => item.ratio < item.need), [], `${at}, ${part}: AA contrast`);
        if (width === 390) assert.deepEqual(await page.locator("a:visible, button:visible").evaluateAll(all => all.filter(item => !item.closest("p") && item.getBoundingClientRect().height < 43.5 && !item.matches(".skip")).map(item => item.textContent)), [], `${at}, ${part}: touch size`);
      };
      await check("page");
      await page.getByRole("button", { name: "Jump to anything" }).click();
      await page.getByRole("combobox").fill("s");
      await check("jump box");
      await page.context().close();
    }
  }
});
