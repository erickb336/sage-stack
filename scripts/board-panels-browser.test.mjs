import "./test-env.mjs";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { measureContrast } from "./fixtures/contrast.mjs";
import { editTable } from "./fixtures/logbook-edit.mjs";
import { board, hashOf, open, openPaired } from "./fixtures/now-page.mjs";

const SHOP = "sample-shop-5a0b1c", key = id => `shared/${SHOP}/${id}`, q = encodeURIComponent;
const panel = page => page.locator(".side"), shows = (page, name) => panel(page).locator("h2").filter({ hasText: name }).waitFor();
const focused = page => page.evaluate(() => document.activeElement.getAttribute("href") ?? document.activeElement.textContent);
const PICTURE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"><rect width="320" height="200" fill="#dde4ee"/></svg>`;
function design(name, text) {
  const dir = join(process.env.SAGE_WORKTREES, SHOP, "pages", "T5", "designs", name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "version.json"), JSON.stringify({ about: text }));
  writeFileSync(join(dir, "index.html"), "<!doctype html><p>Sample prototype</p>");
  writeFileSync(join(dir, "screen.svg"), PICTURE);
}

test("T1645 with the keyboard only: a file inside an agent inside a task inside Now; each step back brings the same focus and the same scroll, and Esc returns to the row on Now", async t => {
  const page = await open(t, await board(t, "each"), { hash: "#now", height: 600 }), row = page.locator(`[data-part=work] [data-task="${key("T9")}"]`);
  await row.focus();
  const from = await focused(page), place = await page.evaluate(() => scrollY);
  await page.keyboard.press("Enter");
  await shows(page, "Checkout fix");
  assert.equal(await focused(page), "Checkout fix", "the focus goes to the name of what opened");
  const agent = panel(page).locator("a[data-run]").first(), run = await agent.getAttribute("href");
  await agent.focus();
  const down = await page.evaluate(() => document.querySelector("dialog").scrollTop);
  await page.keyboard.press("Enter");
  await panel(page).getByText("Its report comes here when it ends.").waitFor();
  assert.ok((await hashOf(page)).startsWith("#now?open="), "the page under the panel stays");
  const file = panel(page).locator("a.file").first(), brief = await file.getAttribute("href");
  await file.focus();
  await page.keyboard.press("Enter");
  await panel(page).locator("iframe").waitFor();
  await page.goBack();
  await page.waitForFunction(href => document.activeElement.getAttribute("href") === href, brief);
  await page.goBack();
  await page.waitForFunction(href => document.activeElement.getAttribute("href") === href, run);
  assert.equal(await page.evaluate(() => document.querySelector("dialog").scrollTop), down);
  await page.keyboard.press("Enter");
  await panel(page).getByText("Its report comes here when it ends.").waitFor();
  await page.keyboard.press("Escape");
  await panel(page).waitFor({ state: "detached" });
  assert.deepEqual([await focused(page), await page.evaluate(() => scrollY), await hashOf(page)], [from, place, "#now"]);
});

function release(logbooks) {
  const file = name => join(logbooks, SHOP, `${name}.tsv`);
  writeFileSync(file("releases"), "name\tgoal\tat\n1.0\tThe shop opens for everyone.\t2026-12-01T10:00:00.000Z\n");
  writeFileSync(file("milestones"), readFileSync(file("milestones"), "utf8").trimEnd().split("\n").map((line, i) => `${line}\t${i ? "1.0" : "release"}`).join("\n") + "\n");
}

test("T1645 with the keyboard only: a release opens its milestone, that opens a task, and that opens its design; the focus goes to each name, and Esc ends on the page where the owner was", async t => {
  const f = await board(t, "each", { edit: release }), page = await open(t, f, { hash: "#agents" });
  design("v1", "A list of sample rows.");
  const step = async (link, name) => { await link.focus(); await page.keyboard.press("Enter"); await shows(page, name); assert.equal(await focused(page), await panel(page).locator("h2").textContent()); };
  const box = page.getByRole("combobox"), from = page.locator(".acards a[data-task]").first();
  await from.focus();
  const row = await focused(page);
  await page.keyboard.press("ControlOrMeta+k");
  await box.fill("1.0");
  await page.getByRole("option", { name: /^◎ 1\.0/ }).waitFor();
  await page.keyboard.press("Enter");
  await shows(page, "1.0");
  await step(panel(page).getByRole("link", { name: /^Sharing/ }), "Sharing");
  assert.match(await page.locator("dialog .side-of").textContent(), /◎ 1\.0 › Milestone$/);
  await step(panel(page).getByRole("link", { name: /^Shared lists/ }), "Shared lists");
  await step(panel(page).getByRole("link", { name: "The design" }), "Design of Shared lists");
  await page.getByRole("button", { name: "‹ Shared lists" }).focus();
  await page.keyboard.press("Enter");
  await shows(page, /^Shared lists$/);
  await page.keyboard.press("Escape");
  await panel(page).waitFor({ state: "detached" });
  assert.deepEqual([await hashOf(page), await focused(page)], ["#agents", row]);
});

const jumpTo = async (page, words, name) => { await page.keyboard.press("ControlOrMeta+k"); await page.getByRole("combobox").fill(words); await page.getByRole("option", { name }).first().waitFor(); await page.keyboard.press("Enter"); await panel(page).waitFor(); };
const closed = page => panel(page).waitFor({ state: "detached" });
test("F-T1645-27, F-T1645-34: after the jump box opens a file, a task, an agent or a milestone, Esc and Back bring the focus to the place before it; when that row is gone, no other row gets it", async t => {
  const f = await board(t, "each"), pages = join(process.env.SAGE_WORKTREES, SHOP, "pages", "T9");
  mkdirSync(pages, { recursive: true });
  writeFileSync(join(pages, "notes.md"), "# Sample notes\n");
  for (const [hash, row] of [["#agents", `.acards a[href$="${q(`${key("T4")}/R1`)}"]`], ["#now", `[data-part=work] [data-task="${key("T8")}"]`]]) {
    const page = await open(t, f, { hash }), from = page.locator(row);
    for (const [words, name] of [["notes.md", /^notes\.md/], ["Checkout fix", /^Checkout fix/], ["Checkout fix lead", /^Lead/], ["M1", /^Checkout,/]]) for (const back of ["Esc", "Back"]) {
      await from.focus();
      const before = await focused(page);
      await jumpTo(page, words, name);
      if (back === "Esc") await page.keyboard.press("Escape"); else await page.goBack();
      await closed(page);
      assert.equal(await focused(page), before, `${hash}, ${words}, ${back}`);
    }
    await page.getByRole("button", { name: "Jump to anything" }).focus();
    await jumpTo(page, "Checkout fix", /^Checkout fix/);
    await page.keyboard.press("Escape");
    await closed(page);
    assert.match(await focused(page), /^Jump to anything/);
  }
  const page = await open(t, f, { hash: "#now" }), from = page.locator(`[data-part=work] [data-task="${key("T8")}"]`);
  await from.focus();
  await jumpTo(page, "Checkout fix", /^Checkout fix/);
  editTable(join(f.logbooks, SHOP), "tasks", rows => rows.map(task => task.id === "T8" ? { ...task, state: "abandoned" } : task));
  await from.waitFor({ state: "detached" });
  await page.keyboard.press("Escape");
  await closed(page);
  assert.equal(await page.evaluate(() => document.activeElement.id), "main");
});

const onNeeds = async page => { await page.goto(page.url().replace(/#.*/, "#now")); await page.locator(".nav [data-bar=needs]").click(); await page.locator("#ask h2").waitFor(); }, asksIn = place => place.locator(".askq").allTextContents();
function pagesOf(id, files) { for (const [name, text] of Object.entries(files)) { const file = join(process.env.SAGE_WORKTREES, SHOP, "pages", id, name); mkdirSync(join(file, ".."), { recursive: true }); writeFileSync(file, text); } }
test("F-T1645-49, F-T1645-53: on Needs you from the bar, with no question in the address, a link and each kind of jump open their panel; Esc, Back and a reload work as on the other pages", async t => {
  const f = await board(t, "each", { edit: release });
  pagesOf("T9", { "notes.md": "# Sample notes\n" });
  design("v1", "A list of sample rows.");
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const page = await open(t, f, { width, height }), link = page.locator("#ask .nh").getByRole("link", { name: "Shared lists" });
    await onNeeds(page);
    for (const back of ["Escape", "u", "Back"]) {
      await link.focus();
      await page.keyboard.press("Enter");
      await shows(page, "Shared lists");
      assert.equal(await hashOf(page), `#needs?open=${q(key("T5"))}`);
      if (back === "Back") await page.goBack(); else await page.keyboard.press(back);
      await closed(page);
      assert.deepEqual([await hashOf(page), await link.evaluate(one => one === document.activeElement)], ["#needs", true], `${width} px, ${back}`);
    }
    for (const [words, name, title] of [["Checkout fix", /^Checkout fix/, "Checkout fix"], ["Checkout fix lead", /^Lead/, "Lead"], ["M1", /^Checkout,/, "Checkout"], ["1.0", /^◎ 1\.0/, "1.0"], ["notes.md", /^notes\.md/, "Sample notes"], ["Shared lists design", /^Design/, "Design of Shared lists"]]) {
      await jumpTo(page, words, name);
      await shows(page, title);
      await page.reload();
      await shows(page, title);
      await page.keyboard.press("Escape");
      await closed(page);
      assert.equal(await hashOf(page), "#needs", `${width} px, ${words}`);
    }
  }
});

test("F-T1645-53: under a file on Needs you stand the answers of the question that waits for it, and of no other; a digit never answers the question behind a panel", async t => {
  const f = await board(t, "each"), asks = "Can a viewer copy a shared list into their own lists?", ofShared = `#needs?q=${q(key("G5"))}`;
  pagesOf("T5", { "plan.md": "# The plan\n" });
  pagesOf("T9", { "notes.md": "# Sample notes\n" });
  design("v1", "A list of sample rows.");
  const page = await openPaired(t, f, SHOP, ofShared), posts = [], go = async hash => { await page.evaluate(to => { location.hash = to; }, hash); await panel(page).locator("h2").waitFor(); };
  page.on("request", request => request.method() === "POST" && posts.push(request.url()));
  for (const [thing, title] of [["T5/plan.md", "The plan"], ["T5/designs/v1/screen.svg", "screen.svg"], ["design", "Design of Shared lists"]]) {
    await go(`${ofShared}&open=${thing === "design" ? thing : q(key(thing))}`);
    await shows(page, title);
    await panel(page).locator(".askq").waitFor();
    assert.deepEqual(await asksIn(panel(page)), [asks], thing);
  }
  await go(`#question?key=${q(key("G5"))}&open=${q("T9/notes.md")}`);
  await shows(page, "Sample notes");
  assert.deepEqual(await asksIn(panel(page)), []);
  await page.evaluate(to => { location.hash = to; }, ofShared);
  await closed(page);
  await jumpTo(page, "notes.md", /^notes\.md/);
  await shows(page, "Sample notes");
  assert.deepEqual(await asksIn(panel(page)), []);
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press("1");
  await page.keyboard.press("j");
  assert.equal(await hashOf(page), `${ofShared}&open=${q(key("T9/notes.md"))}`);
  assert.deepEqual(posts, []);
  await page.keyboard.press("Escape");
  await closed(page);
  assert.equal(await hashOf(page), ofShared);
  await go(`#needs?q=${q(key("G99"))}&open=${q(key("T9/notes.md"))}`);
  await shows(page, "Sample notes");
  await go(`#needs?q=${q(key("G99"))}&open=design`);
  await shows(page, "This task is not on the board");
});

test("F-T1645-53: with no project at work, the jump box opens a task on Needs you", async t => {
  const page = await open(t, await board(t, "archived"), { hash: "#needs" });
  await jumpTo(page, "Checkout fix", /^Checkout fix/);
  await shows(page, "Checkout fix");
  await page.keyboard.press("Escape");
  await closed(page);
  assert.equal(await hashOf(page), "#needs");
});

test("F-T1645-41, F-T1645-50: the jump box says that it looks for files until the board answers, and asks again by itself", async t => {
  const f = await board(t, "each"), page = await open(t, f, { hash: "#work" }), looking = page.locator("p.none-found", { hasText: "Looking for files…" }), nothing = page.getByText("Nothing matches.");
  pagesOf("T9", { "zebra.md": "# Sample\n" });
  let ready = false;
  await page.route("**/app/find?**", route => ready ? route.continue() : route.fulfill({ status: 503, body: "" }));
  await page.keyboard.press("ControlOrMeta+k");
  const refused = page.waitForResponse(answer => answer.status() === 503);
  await page.getByRole("combobox").fill("zebra");
  await refused;
  await looking.waitFor();
  assert.equal(await nothing.count(), 0);
  ready = true;
  await page.getByRole("option", { name: /^zebra\.md/ }).waitFor();
  await page.getByRole("combobox").fill("zebra crossing");
  await nothing.waitFor();
  assert.equal(await looking.count(), 0);
});

test("F-T1645-16, F-T1645-39, F-T1645-17: the back button names the release and the role of an ended agent, and an ended agent has its chief", async t => {
  const f = await board(t, "each", { edit: release }), page = await open(t, f, { hash: "#work" }), up = page.locator("dialog .up");
  await jumpTo(page, "1.0", /^◎ 1\.0/);
  await jumpTo(page, "Checkout fix lead", /^Lead/);
  await shows(page, "Lead");
  assert.equal(await up.textContent(), "‹ ◎ 1.0");
  await page.goto(`${f.origin}/app/#work?open=${q(key("T15"))}`);
  await panel(page).locator(".strip").click();
  await panel(page).locator("a.lane").first().click();
  await shows(page, "Builder");
  assert.match(await panel(page).locator(".side-facts").textContent(), /Claude · C1$/);
  assert.match(await panel(page).locator("h2 + p").textContent(), /^Done at .+\. It writes the change and its tests\.$/);
});

test("F-T1645-24, F-T1645-25, F-T1645-31: a design whose prototype runs says so one time; the prototype has its version's name in the panel, also for a screen reader", async t => {
  const f = await board(t, "each");
  design("v1", "A list of sample rows.");
  design("v2", "One sample row fills the page.");
  const note = page => panel(page).getByText("This page runs its own scripts in a sandbox."), page = await open(t, f, { hash: `#work?open=${q(`${key("T5")}/design`)}` });
  await page.locator(".ver img").first().waitFor();
  assert.equal(await note(page).count(), 0, "a picture runs nothing");
  for (const name of ["v1", "v2"]) rmSync(join(process.env.SAGE_WORKTREES, SHOP, "pages", "T5", "designs", name, "screen.svg"));
  await page.reload();
  await page.locator(".ver iframe").nth(1).waitFor();
  assert.equal(await note(page).count(), 1);
  const file = await open(t, f, { hash: `#work?open=${q(`${key("T5")}/designs/v2/index.html`)}` });
  await shows(file, "Version 2 prototype");
  assert.equal(await note(file).count(), 1);
  assert.equal(await file.locator("dialog .panel-top .sr").textContent(), "Version 2 prototype");
});

test("F-T1645-18: while the board reads the files for a longer text, or when that read fails, only names that match it show; a search keeps the questions that are read ahead", async t => {
  const f = await board(t, "each"), pages = join(process.env.SAGE_WORKTREES, SHOP, "pages", "T9");
  mkdirSync(pages, { recursive: true });
  for (const name of ["notes-one.md", "notes-two.md"]) writeFileSync(join(pages, name), "# Sample\n");
  const question = `#needs?q=${q(key("G5"))}`, page = await open(t, f, { hash: question }), text = page.getByText("Viewers can only read the list."), box = page.getByRole("combobox"), files = page.getByRole("option", { name: /^notes-/ });
  await text.waitFor();
  await page.route("**/app/find?q=notes-one*", route => route.abort());
  await page.keyboard.press("ControlOrMeta+k");
  await box.fill("notes");
  await files.nth(1).waitFor();
  await box.fill("notes-one");
  await page.waitForFunction(() => document.querySelectorAll("#jump-list [role=option]").length === 1);
  assert.match(await files.textContent(), /^notes-one\.md/);
  for (let i = 0; i < 61; i++) await Promise.all([page.waitForResponse(/find\?q=part/), box.fill(`part ${i}`)]);
  await page.keyboard.press("Escape");
  await page.route("**/app/gate/**", route => route.abort());
  await page.evaluate(() => { location.hash = "#work"; });
  await text.waitFor({ state: "detached" });
  await page.evaluate(hash => { location.hash = hash; }, question);
  await text.waitFor();
});

test("F-T1645-35: after an answer under a design in the panel of a task, the design says Sent and has Undo", async t => {
  const f = await board(t, "each", { edit: logbooks => editTable(join(logbooks, SHOP), "gates", rows => rows.map(gate => gate.id === "G5" ? { ...gate, kind: "design", question: "Approve the design of Shared lists?", options: "Approve|Approve with your words|New version", recommendation: "Approve" } : gate)) });
  design("v1", "A list of sample rows.");
  const page = await openPaired(t, f, SHOP, `#work?open=${q(`${key("T5")}/design`)}`);
  await panel(page).getByRole("button", { name: /^Choose: Approve$/ }).click();
  const sent = panel(page).locator(".sent");
  await sent.filter({ hasText: "Sent. Shared lists: you chose “Approve”." }).waitFor();
  await sent.getByRole("button", { name: "Undo" }).click();
  await panel(page).getByRole("button", { name: /^Choose: Approve$/ }).waitFor();
});

test("F-T1640-1: words typed for one design question do not go to the next design question of the task", async t => {
  const asks = { kind: "design", question: "Approve the design of Shared lists?", options: "Approve|Approve with your words|New version", recommendation: "Approve" };
  const f = await board(t, "each", { edit: logbooks => editTable(join(logbooks, SHOP), "gates", rows => rows.map(gate => gate.id === "G5" ? { ...gate, ...asks } : gate)) });
  design("v1", "A list of sample rows.");
  const page = await openPaired(t, f, SHOP, `#work?open=${q(`${key("T5")}/design`)}`), own = panel(page).getByRole("button", { name: /^Choose: Approve with your words$/ }), field = panel(page).locator("textarea");
  await own.click();
  await field.fill("Make the sample rows larger.");
  editTable(join(f.logbooks, SHOP), "gates", rows => rows.flatMap(gate => gate.id === "G5" ? [{ ...gate, answer: "New version" }, { ...gate, id: "G77", question: "Approve version 2 of Shared lists?" }] : gate));
  await field.waitFor({ state: "detached" });
  await own.click();
  assert.equal(await field.inputValue(), "");
});

test("T1645: two versions of a design stand side by side and under each other on a phone, one version alone has no choice, and nothing is wider than the screen", async t => {
  const f = await board(t, "each");
  design("v1", "A list of sample rows.");
  const first = await open(t, f, { hash: `#work?open=${q(`${key("T5")}/design`)}` });
  await first.locator(".ver img").waitFor();
  assert.equal(await first.locator(".side .pillopt").count(), 0);
  design("v2", "One sample row fills the page.");
  for (const [width, theme] of [[1440, "dark"], [900, "light"], [390, "dark"], [390, "light"]]) {
    const page = await open(t, f, { hash: `#work?open=${q(`${key("T5")}/design`)}`, width, theme }), at = `${width} px, ${theme}`;
    await page.locator(".ver").nth(1).locator("img").waitFor();
    assert.deepEqual(await page.locator(".ver figcaption b").allTextContents(), ["Version 1", "Version 2"], at);
    assert.match(await page.locator(".ver figcaption").nth(1).textContent(), /newest$/, at);
    const [a, b] = await page.locator(".ver").evaluateAll(all => all.map(one => { const { left, top } = one.getBoundingClientRect(); return { left, top }; }));
    assert.equal(width === 390 ? b.top > a.top && b.left === a.left : b.left > a.left && b.top === a.top, true, at);
    assert.equal(await page.evaluate(() => document.querySelector("dialog").scrollWidth <= document.querySelector("dialog").clientWidth), true, `${at}: no sideways scroll`);
    assert.deepEqual((await page.evaluate(measureContrast)).filter(one => one.ratio < one.need), [], at);
    if (width === 390) assert.deepEqual(await page.locator("dialog button, dialog .lnk").evaluateAll(all => all.filter(one => one.getBoundingClientRect().height < 43.5).map(one => one.textContent)), [], `${at}: each control is 44 px tall`);
    await page.getByRole("button", { name: "Version 2" }).click();
    assert.deepEqual(await page.locator(".ver figcaption b").allTextContents(), ["Version 2"], at);
    await page.context().close();
  }
});

test("T1645: with the link to the files slow, the jump box shows the names that the board holds at each letter, and the files come after them", async t => {
  const page = await open(t, await board(t, "each"), { hash: "#work" }), box = page.getByRole("combobox");
  let release;
  const held = new Promise(done => { release = done; });
  await page.route("**/app/find?**", async route => { await held; await route.continue(); });
  await page.keyboard.press("ControlOrMeta+k");
  await box.fill("plan");
  await box.fill("price");
  await page.getByRole("option", { name: /^Price alerts/ }).first().waitFor();
  assert.equal(await page.locator("#jump-list .lab", { hasText: "Files" }).count(), 0);
  release();
  await box.fill("plan.md");
  await page.getByRole("option", { name: /^plan\.md/ }).first().click();
  await shows(page, "The plan");
  assert.ok((await hashOf(page)).startsWith("#work?open="));
});

test("T1631 findings 8, 9, 10: a refused merge says so in plain words, with what the tool wrote in a fold; an agent with no news for long says only that", async t => {
  const page = await open(t, await board(t, "each"), { hash: `#work?open=${q(key("T9"))}` });
  await panel(page).locator(".folds").waitFor();
  await page.evaluate(id => {
    const { tasks, agents } = window.boardModel, task = tasks.find(one => one.key === id), book = agents.find(one => one.runs.some(run => run.task.key === id)), [run] = book.runs.filter(one => one.task.key === id);
    window.boardSend({ upsert: { tasks: [{ ...task, act: { case: "refused", who: "chief" }, repairs: [{ kind: "merge-refused" }], says: "the merge check refused it, so the chief repairs it", merge: "The merge check refuses **PR 12**:\\n- F-1 is open (Git exit 128)" }], agents: [{ ...book, runs: book.runs.map(one => one === run ? { ...one, look: true, flag: { level: "amber", text: "no news" }, why: "no news since 25 Dec, so ask the chief to check it" } : one) }] }, counts: { tasks: tasks.length, agents: agents.length } });
  }, key("T9"));
  await panel(page).getByText("What the merge check said").waitFor();
  const first = (await panel(page).innerText()).split("What it is for")[0];
  assert.match(first, /The merge check refused it, so the chief repairs it\./);
  assert.match(first, /No news since 25 Dec, so ask the chief to check it/);
  assert.doesNotMatch(first, /Checks passed|exit 128|\\n|\*\*|in progress/);
  await panel(page).getByText("What the merge check said").click();
  assert.deepEqual(await panel(page).locator("details[open] p").allTextContents(), ["The merge check refuses PR 12:", "F-1 is open (Git exit 128)"]);
});
