import "./test-env.mjs";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { measureContrast } from "./fixtures/contrast.mjs";
import { board, hashOf, open } from "./fixtures/now-page.mjs";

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
  await page.keyboard.press("/");
  await box.fill("1.0");
  await page.getByRole("option", { name: /^◎ 1\.0/ }).waitFor();
  await page.keyboard.press("Enter");
  await shows(page, "1.0");
  await step(panel(page).getByRole("link", { name: /^Sharing/ }), "Sharing");
  assert.match(await page.locator("dialog .side-of").textContent(), /◎ 1\.0 › Milestone$/);
  await step(panel(page).getByRole("link", { name: /^Shared lists/ }), "Shared lists");
  await step(panel(page).getByRole("link", { name: /^Design/ }), "Design of Shared lists");
  await page.getByRole("button", { name: "‹ Shared lists" }).focus();
  await page.keyboard.press("Enter");
  await shows(page, /^Shared lists$/);
  await page.keyboard.press("Escape");
  await panel(page).waitFor({ state: "detached" });
  assert.deepEqual([await hashOf(page), await focused(page)], ["#agents", row]);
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
  await page.keyboard.press("/");
  await box.fill("plan");
  await box.fill("price");
  await page.getByRole("option", { name: /^Price alerts/ }).first().waitFor();
  assert.equal(await page.locator("#jump-list .lab", { hasText: "Files" }).count(), 0);
  release();
  await box.fill("plan.md");
  await page.getByRole("option", { name: /^plan\.md/ }).first().click();
  await shows(page, "plan.md");
  assert.ok((await hashOf(page)).startsWith("#work?open="));
});

test("T1631 findings 8, 9, 10: a refused merge says so in plain words, with what the tool wrote in a fold; an agent with no news for long says only that", async t => {
  const page = await open(t, await board(t, "each"), { hash: `#work?open=${q(key("T9"))}` });
  await panel(page).locator(".folds").waitFor();
  await page.evaluate(id => {
    const { tasks, agents } = window.boardModel, task = tasks.find(one => one.key === id), book = agents.find(one => one.runs.some(run => run.task.key === id)), [run] = book.runs.filter(one => one.task.key === id);
    const problem = { kind: "merge-refused", chief: null, live: true, said: null };
    window.boardSend({ upsert: { tasks: [{ ...task, refused: true, says: "The merge check refused it", merge: "The merge check refuses **PR 12**:\\n- F-1 is open (Git exit 128)", problem }], agents: [{ ...book, runs: book.runs.map(one => one === run ? { ...one, look: true, flag: { level: "amber", text: "no news" }, why: "no news since 25 Dec, so ask the chief to check it" } : one) }] }, counts: { tasks: tasks.length, agents: agents.length } });
  }, key("T9"));
  await panel(page).getByText("What the merge check said").waitFor();
  const first = (await panel(page).innerText()).split("What it is for")[0];
  assert.match(first, /The merge check refused it\./);
  assert.match(first, /No news since 25 Dec, so ask the chief to check it/);
  assert.doesNotMatch(first, /Checks passed|exit 128|\\n|\*\*|in progress/);
  await panel(page).getByText("What the merge check said").click();
  assert.deepEqual(await panel(page).locator("details[open] p").allTextContents(), ["The merge check refuses PR 12:", "F-1 is open (Git exit 128)"]);
});
