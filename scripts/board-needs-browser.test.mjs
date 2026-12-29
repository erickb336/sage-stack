import "./test-env.mjs";
import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { NOW_STATES, PICK } from "./fixtures/board-now.mjs";
import { measureContrast } from "./fixtures/contrast.mjs";
import { editTable } from "./fixtures/logbook-edit.mjs";
import { board, doubleClickTime, hashOf, nextFrame, open, openPaired } from "./fixtures/now-page.mjs";

const SHOP = "sample-shop-5a0b1c", NOTES = "sample-notes-6b1c2d", MAPS = "sample-maps-7c2d3e", ALL = [SHOP, NOTES, MAPS], key = (project, id) => `shared/${project}/${id}`, q = encodeURIComponent;
const LISTS = "Can a viewer copy a shared list into their own lists?", CRASH = "Send crash reports on their own, or ask each time?", DESIGN = "Approve the design of Start page?";
const ask = page => page.locator("#ask"), list = page => page.locator(".qlist"), side = page => page.locator(".side"), hero = page => page.locator("[data-part=needs]");
const shows = (page, text) => ask(page).locator(".q", { hasText: text }).waitFor();
const ready = async page => { await page.locator("#ask button[data-key]:enabled").first().waitFor(); await doubleClickTime(page); };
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
const BUSY = { status: 409, contentType: "application/json", body: JSON.stringify({ ok: false, again: true, text: "This project is busy now. Try again in a moment." }) };
async function refuseFirstLate(page) {
  const posts = [];
  let release;
  const held = new Promise(done => { release = done; });
  await page.route("**/api/answer", async route => {
    const { logbook, option } = route.request().postDataJSON();
    if (posts.push(`${logbook.split("/")[1]} ${option}`) > 1) return route.continue();
    await held;
    await route.fulfill(BUSY);
  });
  return { posts, release };
}
const words = place => place.locator("textarea").evaluateAll(all => all.map(field => field.value)), anAlert = page => page.locator("[role=alert]").first().waitFor(), openFile = page => page.getByRole("dialog"), late = page => page.locator(".last [role=alert]");
async function toTheDesign(page) {
  await ready(page);
  await page.keyboard.press("1");
  await shows(page, CRASH);
  await ready(page);
  await page.keyboard.press("2");
  await shows(page, DESIGN);
  await ready(page);
  await doubleClickTime(page);
}

test("T1639 Needs you: every open question in the order of Now, the chief's pick first with what each answer leads to and costs, what waits for it, and what to look at", async t => {
  const f = await board(t, "question"), page = await open(t, f, { hash: "#needs" });
  await page.locator("#ask dl").first().waitFor();
  assert.deepEqual(await groups(page), [["Questions", LISTS, CRASH, DESIGN]]);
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
  await shows(page, "Slow uploads in Sample maps stands still.");
  assert.deepEqual(await groups(page), [["Problems", "Work stands still"]]);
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
  await list(page).getByText("Sent. Start page: you chose “Approve with your words: 1 / j, with a bigger map”.").waitFor();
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
    const line = page.locator("[data-answered]", { hasText: answer }).filter({ visible: true }), place = await line.boundingBox();
    assert.ok(place.y > 0 && place.y + place.height <= 844 - 70, `F-T1639-17: the last answer is on the screen, above the bar, at ${place.y} px`);
    assert.equal(await line.getByRole("button", { name: "Undo" }).count(), 1, "one line, with Undo");
    if (await ask(page).locator("button[data-key]").count()) assert.ok((await ask(page).locator("button[data-key]").first().boundingBox()).y + 44 < place.y, "and it covers no first answer");
  }
});

test("T1639, F-T1639-6, -7, -8: an answer is on its way until the server has it, then sent, with the same words on Needs you, on Now, in both panels and in Work; the answer of a milestone names the milestone, and a panel that still has a question says that it waits", async t => {
  const f = await board(t, "each", { edit: root => {
    editTable(join(root, SHOP), "gates", rows => { rows.find(row => row.id === "G92").answer = ""; return rows; });
  } }), page = await openPaired(t, f, SHOP, "#needs"), task = `#work?open=${q(key(SHOP, "T5"))}`, milestone = `#work?open=${q(`m.${key(SHOP, "M2")}`)}`;
  const release = await holdAnswers(page), said = place => place.locator("[data-answered]").allInnerTexts().then(all => all.map(text => text.replace(/\s*\n\s*/g, " ")));
  await shows(page, "Approve milestone M2?");
  await page.keyboard.press("j");
  await shows(page, LISTS);
  await page.keyboard.press("j");
  await ask(page).getByText("Merge it in the chief's chat.").waitFor();
  assert.equal(await ask(page).locator("button[data-key]").count(), 0, "the board does not merge, and its question comes after each question with answers");
  await page.keyboard.press("k");
  await shows(page, LISTS);
  await page.keyboard.press("k");
  await shows(page, "Approve milestone M2?");
  await ready(page);
  await page.keyboard.press("1");
  await shows(page, LISTS);
  assert.deepEqual(await said(page), ["On its way. Sharing: you chose “approve”. Undo"]);
  assert.equal(await list(page).getByRole("button", { name: "Undo" }).isDisabled(), true);
  await page.goto(`${f.origin}/app/${task}`);
  await side(page).locator(".askq", { hasText: LISTS }).waitFor();
  assert.deepEqual([await said(side(page)), await side(page).getByText(/Your answer is/).count()], [["On its way. Sharing: you chose “approve”. Undo"], 0], "the panel of the task has one more question, so its top line does not speak of an answer");
  await doubleClickTime(page);
  await side(page).getByRole("button", { name: PICK }).click();
  await side(page).getByText("Your answer is on its way.").waitFor();
  assert.equal(await side(page).getByText(/is sent/).count(), 0, "not sent before the server has it");
  await page.locator(`.kc[data-task="${key(SHOP, "T5")}"]`, { hasText: /answer on its way/ }).waitFor();
  release();
  await side(page).getByText("Your answer is sent. The chief goes on when it picks it up.").waitFor();
  await page.locator(`.kc[data-task="${key(SHOP, "T5")}"]`, { hasText: /answer sent/ }).waitFor();
  await side(page).locator("[data-answered]", { hasText: "On its way" }).waitFor({ state: "detached" });
  const both = ["Sent. Sharing: you chose “approve”. Undo", `Sent. Shared lists: you chose “${PICK}”. Undo`].sort();
  assert.deepEqual((await said(side(page))).sort(), both);
  await page.goto(`${f.origin}/app/${milestone}`);
  await side(page).locator("[data-answered]").first().waitFor();
  assert.deepEqual(await said(side(page)), ["Sent. Sharing: you chose “approve”. Undo"]);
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
  await doubleClickTime(page);
  await ask(page).getByRole("button", { name: "Try again" }).click();
  await ask(page).getByRole("alert").filter({ hasText: /^Maybe not sent: No\. The board could not reach your Mac\./ }).waitFor();
  assert.equal(answerOf(f, SHOP, "G1"), null);
  reply = route => route.continue();
  await doubleClickTime(page);
  await ask(page).getByRole("button", { name: "Try again" }).click();
  await list(page).getByText("Sent. Shared lists: you chose “No”.").waitFor();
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
    assert.match(await page.evaluate(() => document.activeElement.className), /qrow/, `${width} px: then to the next question`);
    await page.context().close();
  }
});

test("F-T1639-2, -3, -4: with a filter, Needs you opens and keeps the questions of that project, also after an answer and in its links", async t => {
  const f = await board(t, "question"), page = await openPaired(t, f, ALL, `#work?p=${NOTES}`), chosen = () => page.locator(".scope [aria-current=true]").evaluate(link => link.dataset.project);
  await page.locator(".nav [data-bar=needs]").click();
  await shows(page, CRASH);
  assert.deepEqual([await groups(page), await chosen()], [[["Questions", CRASH]], NOTES]);
  await ready(page);
  await page.keyboard.press("1");
  await shows(page, "Nothing needs you.");
  assert.deepEqual([await hashOf(page), await chosen()], [`#needs?p=${NOTES}`, NOTES]);
  await page.locator(".nav [data-bar=now]").click();
  await page.waitForFunction(project => location.hash === `#now?p=${project}`, NOTES);
  await page.locator(".nav [data-bar=needs]").click();
  await list(page).getByText("Sent. Crash reports: you chose “Ask each time”.").waitFor();
  assert.equal(await chosen(), NOTES);
});

test("T1648: a new question takes its first answer at once; after an answer, a second click or key within 0.5 s answers nothing", { timeout: 60_000 }, async t => {
  const f = await board(t, "question"), page = await openPaired(t, f, ALL, "#needs"), choices = ask(page).locator("button[data-key]:enabled");
  await ready(page);
  await page.evaluate(() => { let frozen = Math.ceil(performance.now()); performance.now = () => frozen; window.passes = ms => { frozen += ms; }; });
  await page.keyboard.press("1");
  await shows(page, CRASH);
  assert.equal(await choices.count(), 2, "the buttons of the next question look ready");
  await page.evaluate(() => window.passes(499));
  await page.keyboard.press("1");
  await choices.first().click();
  await nextFrame(page);
  await shows(page, CRASH);
  await page.evaluate(() => window.passes(1));
  await choices.first().click();
  await shows(page, DESIGN);
  await list(page).getByText("Sent. Crash reports: you chose “Ask each time”.").waitFor();
  assert.deepEqual([answerOf(f, SHOP, "G1"), answerOf(f, NOTES, "G1"), answerOf(f, MAPS, "G1")], [PICK, "Ask each time", null]);
});

test("F-T1677-33: the second click of a double click on a link that opens a question answers nothing", async t => {
  const f = await board(t, "question"), page = await openPaired(t, f, ALL, "#needs"), choice = ask(page).locator("button[data-key]:enabled").first(), click = async clickCount => { await page.mouse.down({ clickCount }); await page.mouse.up({ clickCount }); await nextFrame(page); };
  await list(page).getByText(CRASH).click();
  await shows(page, CRASH);
  await choice.hover();
  await click(2);
  await shows(page, CRASH);
  await click(1);
  await shows(page, DESIGN);
  await page.locator("[data-answered] button:enabled").waitFor();
  assert.equal(answerOf(f, NOTES, "G1"), "Ask each time");
});

const ASKS = (question, asked) => ({ asks: { question, options: "yes|no", recommendation: "yes" }, asked });
const THREE_AND_A_PROBLEM = [{ id: SHOP, name: "Sample shop", chief: "quiet", tasks: [{ name: "Alpha", state: "building", ...ASKS("One?", 3) }, { name: "Beta", state: "building", ...ASKS("Two?", 2) }, { name: "Gamma", state: "building", ...ASKS("Three?", 1) }, { name: "Delta", state: "building", failed: 1 }] }];
test("F-T1677-23: after the answer to the last question of the list, an older open question comes before a problem", async t => {
  const f = await board(t, THREE_AND_A_PROBLEM), page = await openPaired(t, f, SHOP, `#needs?q=${q(key(SHOP, "G3"))}`);
  assert.deepEqual((await groups(page)).map(([name, ...items]) => [name, items.length]), [["Questions", 3], ["Problems", 1]]);
  for (const [question, next] of [["Three?", "One?"], ["One?", "Two?"], ["Two?", "Delta in Sample shop stands still."]]) {
    await shows(page, question);
    await ready(page);
    await ask(page).locator("button[data-key]").first().click();
    await shows(page, next);
  }
});

test("F-T1677-25: Undo leaves the question that you opened after the answer, and brings its own question back when you opened none", async t => {
  const f = await board(t, THREE_AND_A_PROBLEM), page = await openPaired(t, f, SHOP, "#needs"), undo = () => list(page).getByRole("button", { name: "Undo" }).click(), open = () => list(page).getByRole("link", { name: "One?" }).waitFor();
  for (const [opens, stays] of [["Three?", "Three?"], [null, "One?"]]) {
    await list(page).getByRole("link", { name: "One?" }).click();
    await shows(page, "One?");
    await ready(page);
    await ask(page).locator("button[data-key]").first().click();
    await shows(page, "Two?");
    if (opens) { await list(page).getByRole("link", { name: opens }).click(); await shows(page, opens); }
    await undo();
    await open();
    await nextFrame(page);
    assert.equal(await ask(page).locator(".q").innerText(), stays);
  }
});

test("T1639 jump box: from each page one key finds a task by its number, its pull request or a part of its name, a milestone and an agent at work; Esc brings the focus back", async t => {
  const f = await board(t, "each"), page = await open(t, f, { hash: "#now" }), box = page.getByRole("combobox"), found = () => page.getByRole("option").evaluateAll(all => all.map(row => row.firstChild.textContent));
  const PAGES = ["#now", "#needs", "#work", "#work?view=list", "#agents", "#results", `#work?open=${q(key(SHOP, "T9"))}`, `#run?key=${q(key(SHOP, "T9"))}&run=R1`];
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
  await go("lead check", "Lead, Checkout fix", `open=${q(`${key(SHOP, "T9")}/R`)}`);
});

test("T1639 jump box: the field keeps the focus and names the chosen row; the arrows go round; nothing found says what to try; a moved copy is not in the list", async t => {
  const page = await open(t, await board(t, "each"), { hash: "#work" }), box = page.getByRole("combobox"), chosen = () => page.evaluate(() => { const row = document.getElementById(document.activeElement.getAttribute("aria-activedescendant")); return [row?.firstChild.textContent, row?.getAttribute("aria-selected")]; });
  await page.getByRole("button", { name: "Jump to anything" }).click();
  await box.fill("check");
  assert.deepEqual(await page.getByRole("option").evaluateAll(all => all.map(row => row.getAttribute("aria-label"))), ["Checkout fix, Sample shop · no estimate yet", "Checkout, Sample shop", "Lead, Checkout fix, Sample shop", "Code reviewer, Checkout fix, Sample shop"]);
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
  const f = await board(t, "large"), page = await open(t, f), box = page.getByRole("combobox"), rows = page.getByRole("option"), FOUND = "**/app/find?**";
  await hero(page).locator(".q").waitFor();
  await page.route(FOUND, route => route.abort());
  await page.keyboard.press("/");
  for (const [text, most] of [["s", 9], ["se", 9], ["work", 9]]) { await box.fill(text); assert.equal(await rows.count(), most, text); }
  await box.fill("");
  await box.evaluate(field => { field.focus(); document.execCommand("insertText", false, "search ".repeat(20_000)); });
  assert.ok((await box.inputValue()).length <= 120);
  await page.unroute(FOUND);
  await box.fill("search");
  await page.getByRole("option", { name: /^Code reviewer, R432/ }).first().waitFor();
  const before = await rows.allInnerTexts();
  await page.evaluate(() => window.boardSend({}));
  await nextFrame(page);
  assert.deepEqual([await box.inputValue(), await box.evaluate(field => field === document.activeElement), await rows.allInnerTexts()], ["search", true, before]);
});

test("T1639 keys: g with n, i, w, a or r opens each page; the switch in Keys turns the single characters off, also after a reload, and Cmd or Ctrl with K, Enter and Esc still work", async t => {
  const page = await open(t, await board(t, "question"), { hash: "#results" }), at = bar => page.locator(`.nav [data-bar=${bar}][aria-current=page]`).waitFor();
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
    assert.deepEqual([await page.locator("dialog").count(), await hashOf(page)], [0, "#results"], "no single character acts");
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
  await page.locator(".inbox h2").filter({ hasText: /^(?:To read first|Look closer)$/ }).waitFor();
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

test("F-T1639-9: while the owner types words, a late refusal changes nothing in the card; the refused answer shows under it, and comes up when the field is closed", async t => {
  const f = await board(t, "question"), page = await openPaired(t, f, ALL, "#needs"), { posts, release } = await refuseFirstLate(page);
  await toTheDesign(page);
  await page.keyboard.press("2");
  await page.keyboard.type("bigger map. ");
  release();
  await anAlert(page);
  await page.keyboard.type("The list has 1 column", { delay: 60 });
  assert.deepEqual([await words(ask(page)), posts], [["bigger map. The list has 1 column"], [`${SHOP} 1`, `${NOTES} 2`]], "the words stay, and no digit answers another question");
  await late(page).filter({ hasText: /^Not sent: Yes, as a private list for Shared lists\. This project is busy now\./ }).waitFor();
  await ask(page).getByRole("link", { name: "Open the design" }).click();
  assert.deepEqual(await words(openFile(page)), ["bigger map. The list has 1 column"], "the file has the same words");
  await page.keyboard.press("Escape");
  await openFile(page).waitFor({ state: "detached" });
  await shows(page, DESIGN);
  await ask(page).getByRole("button", { name: "Back", exact: true }).click();
  await shows(page, LISTS);
  await ask(page).getByRole("alert").filter({ hasText: /^Not sent: Yes, as a private list\./ }).waitFor();
  assert.equal(await late(page).count(), 0, "one line for one answer");
});

test("F-T1639-9: while a file is open, a late refusal does not close it or change its question; the refused answer comes up after the file", async t => {
  const f = await board(t, "question"), page = await openPaired(t, f, ALL, "#needs"), { posts, release } = await refuseFirstLate(page);
  await toTheDesign(page);
  await ask(page).getByRole("link", { name: "Open the design" }).click();
  await openFile(page).locator("button[data-key]:enabled").first().waitFor();
  await doubleClickTime(page);
  release();
  await anAlert(page);
  assert.deepEqual(await openFile(page).locator(".askq").allTextContents(), [DESIGN]);
  await page.keyboard.press("1");
  await openFile(page).waitFor({ state: "detached" });
  await shows(page, LISTS);
  assert.deepEqual(posts, [`${SHOP} 1`, `${NOTES} 2`, `${MAPS} 1`], "the digit answers the question of the file");
});

test("F-T1639-9: another browser answers while the owner types: the words and the question stay, the card says who was first, and a send says that it did not count", async t => {
  const f = await board(t, "question"), at = `#needs?q=${q(key(MAPS, "G1"))}`, page = await openPaired(t, f, ALL, at), other = await openPaired(t, f, ALL, at), posts = [];
  page.on("request", request => request.url().endsWith("/api/answer") && posts.push(request.postDataJSON()));
  await ready(page);
  await page.keyboard.press("2");
  await page.keyboard.type("bigger map. ");
  await ready(other);
  await other.keyboard.press("3");
  await list(page).getByText("Sent. Start page: you chose “New version”.").waitFor();
  await page.keyboard.type("The list has 1 column", { delay: 60 });
  assert.deepEqual([await words(ask(page)), posts], [["bigger map. The list has 1 column"], []]);
  await ask(page).getByText(/^You answered on the board at .*: New version\./).waitFor();
  await ask(page).getByRole("button", { name: "Send" }).click();
  await late(page).filter({ hasText: /^Not sent: Approve with your words: bigger map\. The list has 1 column for Start page\. Another answer came first/ }).waitFor();
  await shows(page, LISTS);
  assert.equal(answerOf(f, MAPS, "G1"), "New version");
});

test("F-T1639-10: with a file open, no key reaches the question behind the jump box or the list of keys; a digit still answers in the file", async t => {
  const f = await board(t, "question"), page = await openPaired(t, f, ALL, "#needs"), posts = [];
  page.on("request", request => request.url().endsWith("/api/answer") && posts.push(request.postDataJSON().logbook));
  await ready(page);
  await page.getByRole("link", { name: "The plan", exact: true }).click();
  await openFile(page).locator("button[data-key]:enabled").first().waitFor();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("combobox").waitFor();
  await page.keyboard.press("Tab");
  for (const one of ["1", "2", "j", "o", "u", "g", "n"]) await page.keyboard.press(one);
  await nextFrame(page);
  assert.deepEqual([posts, await page.locator("dialog").count()], [[], 2], "nothing acts behind the jump box");
  await page.keyboard.press("Escape");
  await page.getByRole("combobox").waitFor({ state: "detached" });
  await page.keyboard.press("1");
  await shows(page, CRASH);
  assert.deepEqual(posts, [`shared/${SHOP}`]);
});

test("F-T1639-20: on Now an answer by click or tap leaves a clean card: no box, no bar, no ring and no numbers; a selection by key has the ring and the numbers, and no box", async t => {
  const look = page => hero(page).evaluate(card => { const part = card.querySelector("[data-nav]"), { backgroundColor, boxShadow, outlineStyle } = getComputedStyle(part); return { box: [backgroundColor, boxShadow, outlineStyle], ring: getComputedStyle(card).outlineStyle, numbers: getComputedStyle(card.querySelector("kbd")).visibility }; });
  const clean = { box: ["rgba(0, 0, 0, 0)", "none", "none"], ring: "none", numbers: "hidden" };
  for (const [width, theme] of [[1440, "dark"], [390, "light"]]) {
    const f = await board(t, "question"), page = await openPaired(t, f, ALL, "#now");
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
    await hero(page).locator("button[data-key]:enabled").first().click();
    await hero(page).locator(".q", { hasText: CRASH }).waitFor();
    await hero(page).locator("button[data-key]:enabled").first().waitFor();
    assert.deepEqual(await look(page), clean, `${width} px, ${theme}, after a click`);
    await page.keyboard.press("j");
    await page.keyboard.press("k");
    await hero(page).locator("[data-nav]:focus").waitFor();
    assert.deepEqual(await look(page), { ...clean, ring: "solid", numbers: "visible" }, `${width} px, ${theme}, after k`);
  }
});

test("F-T1639-11: the links of a question and of an answer keep the project filter", async t => {
  const withDrawing = root => { const file = join(root, NOTES, "gates/G1.json"), gate = JSON.parse(readFileSync(file, "utf8")); gate.message.blocks.push({ t: "page", title: "The box", task: "T1", file: "box.html", answer: "Ask each time" }); writeFileSync(file, JSON.stringify(gate)); };
  const f = await board(t, "question", { edit: withDrawing }), page = await openPaired(t, f, ALL, `#work?p=${NOTES}&open=${q(key(NOTES, "T1"))}`), kept = async hash => assert.equal(await hashOf(page), hash), at = `#needs?p=${NOTES}&q=${q(key(NOTES, "G1"))}`;
  await side(page).getByRole("link", { name: "Read it first" }).click();
  await ready(page);
  await kept(at);
  assert.match(await ask(page).getByRole("link", { name: "See it in The box" }).getAttribute("href"), new RegExp(`^${at.replace(/[?.]/g, "\\$&")}&open=${q(`${key(NOTES, "T1")}/box.html`)}$`));
  await page.route("**/api/answer", async route => { inChat(f, NOTES, "G1", "On their own"); await route.continue(); });
  await page.keyboard.press("1");
  await late(page).getByRole("link", { name: "See the answer" }).click();
  await kept(at);
});

test("F-T1639-12: each text of a logbook in the question part shows a hidden character as a mark", async t => {
  const SLY = "Yes\u202E on", f = await board(t, "question", { edit: root => {
    editTable(join(root, SHOP), "gates", rows => { rows[0].options = `${SLY}|No`; rows[0].recommendation = SLY; return rows; });
    writeFileSync(join(root, SHOP, "gates/G1.json"), JSON.stringify({ message: { kind: "question", title: LISTS, blocks: [{ t: "table", head: ["Answer", "Next\u202E"], rows: [[SLY, "Go"]] }, { t: "field", label: "Choice\u202E", text: "One" }, { t: "table", head: ["Part\u202E"], rows: [["a"]] }, { t: "code", lines: ["run\u202E it"] }] } }));
  } }), page = await openPaired(t, f, ALL, "#needs"), hidden = place => place.evaluate(part => [part.textContent, ...[...part.querySelectorAll("[aria-label]")].map(item => item.getAttribute("aria-label"))].filter(text => text.includes("\u202E")));
  await page.route("**/api/answer", route => route.fulfill(BUSY));
  await ready(page);
  await ask(page).getByText("run\\u202e it").waitFor();
  await page.keyboard.press("1");
  await ask(page).getByRole("alert").waitFor();
  assert.deepEqual(await hidden(ask(page)), []);
  await page.goto(`${f.origin}/app/#now`);
  await hero(page).locator("button[data-key]").first().waitFor();
  assert.deepEqual(await hidden(hero(page)), []);
});

test("F-T1639-13: a held Enter answers once and opens nothing of the next question", async t => {
  const f = await board(t, "question"), page = await openPaired(t, f, ALL, "#needs"), posts = [];
  page.on("request", request => request.url().endsWith("/api/answer") && posts.push(request.postDataJSON().logbook));
  await ready(page);
  await ask(page).locator("button[data-key]").first().focus();
  await page.keyboard.down("Enter");
  await shows(page, CRASH);
  await ready(page);
  await ask(page).getByRole("link", { name: "Read the full question" }).waitFor();
  for (let i = 0; i < 3; i++) await page.keyboard.down("Enter");
  await nextFrame(page);
  assert.deepEqual([new URL(page.url()).pathname, posts], ["/app/", [`shared/${SHOP}`]]);
  await page.keyboard.up("Enter");
});

test("F-T1639-14: the open jump box makes its index again when a name changes, and not at a read with no change", async t => {
  const f = await board(t, "large"), page = await open(t, f), split = () => page.evaluate(() => window.splits);
  await hero(page).locator(".q").waitFor();
  await f.server.idle(); await nextFrame(page);
  await page.evaluate(() => { window.splits = 0; const { split } = String.prototype; String.prototype.split = function (...args) { window.splits++; return split.apply(this, args); }; });
  await page.keyboard.press("/");
  await page.getByRole("option").first().waitFor();
  const whole = await split();
  assert.ok(whole > 1600, `the first index reads each name, ${whole}`);
  await page.evaluate(() => { window.splits = 0; window.boardModel.at = new Date(Date.parse(window.boardModel.at) + 60_000).toISOString(); window.boardSend({}); });
  await nextFrame(page);
  assert.ok(await split() < 100, `a read with no change: ${await split()} of ${whole}`);
  const [, folder, id] = await page.evaluate(() => window.boardModel.tasks.find(item => item.state === "building").key.split("/"));
  editTable(join(f.logbooks, folder), "tasks", rows => { rows.find(item => item.id === id).name = "Zebra"; return rows; });
  await page.getByRole("combobox").fill("zebra");
  await page.getByRole("option", { name: /^Zebra/ }).waitFor();
});

test("F-T1639-15: a question with no kept message has no link to the reader, and the link of the others follows the theme", async t => {
  const f = await board(t, "question", { edit: root => rmSync(join(root, SHOP, "gates/G1.json")) }), page = await open(t, f, { hash: "#needs" }), full = ask(page).getByRole("link", { name: "Read the full question" });
  await page.locator(".mat").waitFor();
  await ask(page).locator(".sk").first().waitFor({ state: "detached" });
  assert.equal(await full.count(), 0);
  await page.keyboard.press("j");
  await shows(page, CRASH);
  for (const [flips, theme] of [[1, "light"], [2, null]]) {
    await page.getByRole("button", { name: "Board menu" }).click();
    for (let i = 0; i < flips; i++) await page.getByRole("button", { name: /^Light or dark/ }).click();
    await page.keyboard.press("Escape");
    await full.click();
    await page.waitForURL("**/read/**");
    assert.equal(new URL(page.url()).searchParams.get("theme"), theme);
    await page.goBack();
    await shows(page, CRASH);
  }
});

test("F-T1639-16, -19: the jump box finds a milestone by its number, and says how many matches it leaves out", async t => {
  const page = await open(t, await board(t, "each"), { hash: "#work" }), box = page.getByRole("combobox"), said = () => page.locator(".jump [role=status]");
  await page.keyboard.press("/");
  await box.fill("M2");
  assert.deepEqual(await page.getByRole("option").evaluateAll(all => all.map(row => row.firstChild.textContent)), ["Sharing"]);
  await box.fill("sample shop");
  await page.locator("#jump-list .lab", { hasText: /^(Files|Earlier agents)$/ }).first().waitFor();
  const [line, names] = await page.locator(".jump").evaluate(jump => {
    let group, names = 0;
    for (const row of jump.querySelectorAll("[role=option]")) {
      group = row.parentElement.querySelector(".lab")?.textContent ?? group;
      if (group !== "Files" && group !== "Earlier agents") names++;
    }
    return [jump.querySelector("[role=status]").textContent, names];
  });
  const [, shown, all] = /^(\d+) of (\d+) results\. Type more to find the others\.$/.exec(line);
  assert.ok(Number(shown) === names && Number(all) > 9);
  await box.fill("");
  assert.equal(await said().evaluate(line => line.classList.contains("sr")), true, "no words about matches before a search");
});

test("T1639 on Now: a refused answer shows also when its question is not the first one", async t => {
  const f = await board(t, "question"), page = await openPaired(t, f, ALL, "#now"), { release } = await refuseFirstLate(page);
  editTable(join(f.logbooks, SHOP), "gates", rows => { rows[0].at = f.now.toISOString(); return rows; });
  await hero(page).locator(".q", { hasText: CRASH }).waitFor();
  await hero(page).getByRole("button", { name: "Ask each time" }).click();
  await hero(page).locator(".q", { hasText: DESIGN }).waitFor();
  editTable(join(f.logbooks, MAPS), "gates", rows => { rows[0].at = new Date(f.now - 9 * 3_600_000).toISOString(); return rows; });
  release();
  await hero(page).getByRole("alert").filter({ hasText: /^Not sent: Ask each time for Crash reports\./ }).waitFor();
  await hero(page).locator(".q", { hasText: DESIGN }).waitFor();
});

test("F-T1646-41: a refused answer to a design says so on Now and in the open task, with the words and Try again of Needs you", async t => {
  const f = await board(t, NOW_STATES.question.filter(({ id }) => id === MAPS)), page = await openPaired(t, f, MAPS, "#needs"), posts = [], panel = page.locator("dialog.panel");
  let refuse;
  await page.route("**/api/answer", route => { if (posts.push(route.request().postDataJSON()) > 1) return route.continue(); refuse = () => route.fulfill(BUSY); });
  const once = async place => {
    await place.getByRole("alert").filter({ hasText: /^Not sent: Approve with your words: bigger map\. This project is busy now\. Try again in a moment\.Try again$/ }).waitFor();
    assert.equal(await place.getByRole("alert").count(), 1, "one line for one answer");
  };
  await ready(page);
  await page.keyboard.press("2");
  await page.keyboard.type("bigger map");
  await ask(page).getByRole("button", { name: "Send" }).click();
  await page.goto(`${f.origin}/app/#now`);
  await hero(page).getByText("On its way. Start page: you chose “Approve with your words: bigger map”.").waitFor();
  refuse();
  await hero(page).getByRole("link", { name: "Open the design to answer" }).waitFor();
  await once(hero(page));
  await page.goto(`${f.origin}/app/#work?open=${q(key(MAPS, "T1"))}`);
  await panel.getByRole("link", { name: "Open the design to answer" }).waitFor();
  await once(panel);
  await doubleClickTime(page);
  await panel.getByRole("button", { name: "Try again" }).click();
  await panel.getByText("Sent. Start page: you chose “Approve with your words: bigger map”.").waitFor();
  assert.deepEqual([posts.length, posts[1], await panel.getByRole("alert").count()], [2, posts[0], 0], "the same answer goes again");
  assert.equal(answerOf(f, MAPS, "G1"), "Approve with your words: bigger map");
});

test("F-T1646-40: in the jump box a whole word or number goes before a part of one, also when the project's name has a number", async t => {
  const tasks = names => names.map(name => ({ name, state: "building", agents: ["implementer"] }));
  const f = await board(t, [
    { id: "sample-garden-5a0b1c", name: "Sample garden", tasks: tasks(["Search history 132", "History 32", "Address history 32", "Checkout 25", "Address history 3"]) },
    { id: "sample-shop-2-6b1c2d", name: "Sample shop 2", tasks: tasks(["Checkout 12", "Checkout 32", "Checkout 2", "Login 132", "Login 32"]) }]);
  const page = await open(t, f, { hash: "#now" }), box = page.getByRole("combobox");
  await page.keyboard.press("/");
  for (const [text, first] of [["garden address 32", "Address history 32, Sample garden"], ["garden 32", "History 32, Sample garden"], ["history 3", "Address history 3, Sample garden"], ["checkout 2", "Checkout 2, Sample shop 2"], ["shop 2 login 32", "Login 32, Sample shop 2"], ["shop 2 4", "Login 132, Sample shop 2"], ["histo", "History 32, Sample garden"]]) {
    await box.fill(text);
    assert.ok((await page.getByRole("option").first().getAttribute("aria-label")).startsWith(first), `${text}: ${await page.getByRole("option").first().getAttribute("aria-label")}`);
  }
  await box.fill("garden 32");
  await page.keyboard.press("Enter");
  await page.waitForFunction(at => location.hash.includes(at), `open=${q(key("sample-garden-5a0b1c", "T2"))}`);
});
