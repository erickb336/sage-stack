import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { requireBrowser } from "./browser-prerequisite.mjs";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadBoardApp } from "../packages/sage-board/server.mjs";
import { readerUrl } from "../packages/sage-board/reader.mjs";
import { HOSTILE_TEXT, UNICODE_TEXT, writeTasksLogbook } from "./fixtures/board-app.mjs";
import { measureContrast } from "./fixtures/contrast.mjs";
import { editTable } from "./fixtures/logbook-edit.mjs";
import { quietBoard } from "./fixtures/quiet-board.mjs";
import { boardCommandPort } from "./fixtures/board-port.mjs";

const chromium = requireBrowser();
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APP = loadBoardApp(join(ROOT, "plugins/sage/board/app"));
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function open(t, options = {}, path = "/app/#now") {
  const dir = tempDir("sage-board-tasks-browser-"), saved = process.env.SAGE_WORKTREES;
  process.env.SAGE_WORKTREES = join(dir, "worktrees");
  const { twin, source = { id: "shared", label: "Shared" }, ...fixture } = options, written = writeTasksLogbook(join(dir, "logbooks"), join(dir, "worktrees"), new Date().toISOString(), fixture);
  if (twin) cpSync(written, join(dir, "logbooks", "other-app-def456"), { recursive: true });
  if (twin === "one name") for (const book of [written, join(dir, "logbooks", "other-app-def456")]) {
    const config = join(book, "config.json");
    writeFileSync(config, JSON.stringify({ ...existsSync(config) && JSON.parse(readFileSync(config, "utf8")), name: "twin" }));
  }
  const server = quietBoard({ sources: [{ ...source, path: join(dir, "logbooks") }], port: await boardCommandPort(), app: APP });
  const { port } = await server.start();
  await server.ready();
  const base = `http://127.0.0.1:${port}`;
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: "dark" });
  t.after(async () => { await context.close(); await server.close(); if (saved === undefined) delete process.env.SAGE_WORKTREES; else process.env.SAGE_WORKTREES = saved; rmSync(dir, { recursive: true, force: true }); });
  const requests = [], problems = [];
  await context.route("**/*", route => { requests.push(route.request().url()); return route.request().url().startsWith(`${base}/`) ? route.continue() : route.abort(); });
  const page = await context.newPage();
  page.on("pageerror", error => problems.push(String(error)));
  page.on("console", message => { if (message.type() === "error" || /Content Security Policy|Refused to/.test(message.text())) problems.push(message.text()); });
  await page.goto(`${base}${path}`);
  await page.locator("main h1").waitFor();
  return { page, base, requests, problems, logbook: join(dir, "logbooks", "sample-app-abc123") };
}

const KEY = id => `shared/sample-app-abc123/${id}`;
const work = id => `/app/#work?open=${encodeURIComponent(KEY(id))}`, files = (id, tab = "artifacts") => `/app/#task?key=${encodeURIComponent(KEY(id))}&tab=${tab}`;
const panel = page => page.locator(".side"), shows = (page, name) => panel(page).locator("h2").filter({ hasText: name }).waitFor();
const filled = page => panel(page).locator(".folds").waitFor(), heading = (page, name) => page.locator(".taskpage h1").filter({ hasText: name }).waitFor();
const paths = async page => { await filled(page); return panel(page).locator(".paths li").allTextContents(); };

test("T1061, T1064, T1644: from Now a task is one click away and what its agents made is two; the question view is one click away and the full question two", async t => {
  const { page, base, requests, problems, logbook } = await open(t);
  mkdirSync(join(logbook, "gates"), { recursive: true });
  writeFileSync(join(logbook, "gates", "G4.json"), JSON.stringify({ gate: "G4", task: "T10", message: { kind: "question", title: "Can a viewer copy a shared list into their own lists?", blocks: [] } }));
  await page.locator(`[data-part=work] [data-task="${KEY("T3")}"]`).click();
  await shows(page, "Sample shared limits");
  await panel(page).getByRole("link", { name: "changes the same file" }).waitFor();
  assert.deepEqual([await paths(page), await panel(page).getByText("Only a note: the second one to merge may need one more step.").count()], [["src/shared.js"], 1], "one note, also with more than one task on the same file");
  await panel(page).getByRole("link", { name: /^Files and history/ }).click();
  await heading(page, "Sample shared limits");
  assert.deepEqual(await page.locator(".crumb").evaluate(crumb => [...crumb.children].map(part => part.firstChild.textContent)), ["Now", "sample-app", "Board redesign", "Sample shared limits", "Files and history"]);
  const made = await page.locator("#tab-panel .files a:not([data-run])").allTextContents();
  assert.deepEqual(made.filter(text => !/^(Brief|Report) of R\d+$/.test(text)), ["limits-design.html", "notes.md", "Limits design note", "R5 · code-reviewer · done"]);
  assert.equal(await page.getByRole("link", { name: "limits-design.html" }).getAttribute("href"), "/pages/sample-app-abc123/T3/limits-design.html");
  assert.match(await page.getByRole("link", { name: "notes.md" }).getAttribute("href"), /^\/read\/[\w-]+\/page\/notes\.md$/, "a Markdown page opens in the reader");
  assert.match(await page.locator("#tab-panel").textContent(), /R5 · code-reviewer · done.*CLEAN\. The limits change is correct\..*sage_qa_t3_r6\.json/);
  await page.keyboard.press("u");
  await shows(page, "Sample shared limits");

  await page.goto(`${base}/app/#now`);
  await page.locator(".nav [data-bar=needs]").click();
  await page.locator("#question-h").filter({ hasText: "Can a viewer copy a shared list into their own lists?" }).waitFor();
  await page.getByRole("link", { name: "Read the full question" }).click();
  await page.waitForURL(new RegExp(`/read/${Buffer.from(KEY("T10")).toString("base64url")}/question/G\\d+$`));
  await page.locator("main h1").filter({ hasText: "Can a viewer copy a shared list into their own lists?" }).waitFor();
  assert.match(await page.locator("main").textContent(), /Answers.*A: yes, as a new private list.*C1's pick.*B: no/s, "the chief's pick first");
  await page.getByRole("link", { name: /Back to the question/ }).click();
  await page.locator("#question-h").filter({ hasText: "Can a viewer copy a shared list into their own lists?" }).waitFor();
  assert.deepEqual(requests.filter(url => !url.startsWith(`${base}/`)), [], "no request outside 127.0.0.1");
  assert.deepEqual(problems, [], "no script error and no CSP refusal");
});

test("T1061, T1644: the files page moves between Files and History with the arrow keys, keeps the tab in the address, and its text meets AA contrast in both themes", async t => {
  const { page } = await open(t, {}, files("T3"));
  await heading(page, "Sample shared limits");
  const tab = name => page.getByRole("tab", { name });
  await tab("Files").focus();
  for (const [press, name, says] of [["ArrowRight", "History", /qa started/], ["ArrowRight", "Files", /limits-design\.html/], ["ArrowLeft", "History", /qa started/]]) {
    await page.keyboard.press(press);
    assert.deepEqual([await page.evaluate(() => document.activeElement.textContent), await tab(name).getAttribute("aria-selected")], [name, "true"]);
    assert.match(await page.locator("#tab-panel").textContent(), says);
  }
  assert.match(page.url(), /&tab=log$/);
  for (const theme of ["dark", "light"]) for (const name of ["Files", "History"]) {
    await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
    await tab(name).click();
    assert.deepEqual((await page.evaluate(measureContrast)).filter(item => item.ratio < item.need), [], `${theme}, ${name}`);
  }
});

test("T1061 (F-T1061-1): markup, quotes, newlines and javascript: links in agent text, paths and branch names show as text, never as page code", async t => {
  const { page, base, problems } = await open(t, { hostile: true }, "/app/#work");
  const injected = async () => assert.deepEqual(await page.evaluate(() => ({ hacked: window.hacked ?? null, markup: document.querySelectorAll("main img, main script, main [onerror], .side img, .side script, .side [onerror]").length, scripted: [...document.querySelectorAll("main a, .side a")].filter(a => !/^(?:#|\/|https:)/.test(a.getAttribute("href") ?? "")).length })), { hacked: null, markup: 0, scripted: 0 });
  const card = page.locator(`.kc[data-task="${KEY("T50")}"]`);
  assert.equal(await card.locator("b").textContent(), "<img src=x…", "the short name, from the title");
  await card.click();
  await shows(page, "<img src=x…");
  await filled(page);
  assert.ok((await panel(page).textContent()).includes(HOSTILE_TEXT.title), "with no goal, the panel shows the whole title");
  assert.deepEqual(await paths(page), ["<script>window.hacked=3</script>\\nsrc/evil\\u202egnp\\u009b.js", "src/a\\u061cb\\u2060c\\u00add\\u180ee\\u{e0001}f.js", "javascript:window.hacked=4", "src/shared.js"]);
  await panel(page).getByText("Your answers", { exact: true }).click();
  assert.match(await panel(page).textContent(), /Ship "it"\? <b>now<\/b>.*You answered: <script>window\.hacked=7<\/script>/);
  await injected();
  await page.goto(`${base}${files("T50")}`);
  await heading(page, "<img src=x…");
  assert.match(await page.locator("#tab-panel").textContent(), /<img src=x onerror="window\.hacked=6">label[\s\S]*sage_x_t50_r9 <img src=x onerror=window\.hacked=9>\.json/);
  await page.getByRole("tab", { name: "History" }).click();
  assert.match(await page.locator("#tab-panel").textContent(), /state building <a href="javascript:window\.hacked=5">click<\/a> · <i>why<\/i>/);
  await injected();
  assert.deepEqual(problems, []);
});

test("T1080 (F-T1080-8, F-T1080-9, F-T1080-12): invisible characters show as escapes in paths and in prose, while emoji, flags and joined words show whole", async t => {
  const { page, base } = await open(t, { unicode: true }, work("T40"));
  await shows(page, "T40");
  assert.deepEqual(await paths(page), ["src/a\\u034fb\\u115fc\\u3164d\\uffa0e\\u180bf\\u17b4g\\u200dh\\u200ci\\ufe0fj\\u{e0100}k.js", UNICODE_TEXT.emoji, UNICODE_TEXT.word, "src/shared.js"]);
  assert.match(await panel(page).textContent(), /Ship \\u2066now\\u2069\?/);
  assert.match(await panel(page).textContent(), /Sample \\u202eevil title/, "a title with such a character gives no name, so the panel shows the title in full");
  await page.goto(`${base}${files("T40", "log")}`);
  await heading(page, "T40");
  assert.match(await page.locator("#tab-panel").textContent(), /state building \\u202eevil/);
});

test("T1080 (F-T1080-24): only a whole subdivision flag keeps its tag characters; any other tag character shows as an escape", async t => {
  const tags = text => [...text].map(c => String.fromCodePoint(0xe0000 + c.codePointAt(0))).join("");
  const escaped = text => [...text].map(c => /[\u{e0000}-\u{e007f}]/u.test(c) ? `\\u{${c.codePointAt(0).toString(16)}}` : c).join("");
  const flag = "\u{1f3f4}", scotland = `docs/${flag}${tags("gbsct")}\u{e007f}.md`, long = `src/${flag}${tags("run rm -rf now")}\u{e007f}.js`, uncancelled = `src/${flag}${tags("gbsct")}.js`, bare = `src/a${tags("gb")}\u{e007f}.js`;
  const { page } = await open(t, { unicode: [scotland, long, uncancelled, bare] }, work("T40"));
  await shows(page, "T40");
  assert.deepEqual(await paths(page), [scotland, escaped(long), escaped(uncancelled), escaped(bare), "src/shared.js"]);
});

test("T1061, T1644: an open task and its files page read the task again when the logbook changes; they say so when the task leaves the board or the board cannot read it", async t => {
  const { page, base, logbook } = await open(t, {}, files("T3", "log"));
  const decide = text => appendFileSync(join(logbook, "decisions.tsv"), `${new Date().toISOString()}\tT3\t${text}\t\n`);
  await page.locator("#tab-panel").filter({ hasText: "qa started" }).waitFor();
  decide("sample decision one");
  await page.locator("#tab-panel .log li").first().filter({ hasText: "sample decision one" }).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.tagName), "H1", "a live update does not move the focus");
  await page.goto(`${base}${work("T3")}`);
  await filled(page);
  await page.route("**/app/task/**", route => route.fulfill({ status: 500, body: "" }));
  decide("sample decision two");
  await panel(page).getByText("The board could not refresh this task. It shows what it read last.").waitFor();
  assert.equal(await panel(page).getByText("What it is for").count(), 1, "the panel keeps what it read");
  await page.unroute("**/app/task/**");
  editTable(logbook, "tasks", rows => rows.filter(row => row.id !== "T3"));
  await shows(page, "This task is not on the board");
});

test("T1061 (F-T1061-12), T1083: a title of 3,000 characters with no space wraps in the panel, on its card and in the list, at 390 and 1440 px", async t => {
  const { page, base } = await open(t, { edge: true }, "/app/#work");
  for (const width of [390, 1440]) for (const path of ["/app/#work", "/app/#work?view=list", work("T60"), files("T60")]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${base}${path}`);
    const text = page.locator(path.includes("open=") ? ".side h2" : path.includes("tab=") ? ".taskpage h1" : `.main [data-task="${KEY("T60")}"] b`).filter({ hasText: "SampleSample" });
    await text.waitFor({ state: "attached" });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, `${path}, ${width} px: no sideways scroll`);
    assert.equal(await text.evaluate(element => element.scrollWidth - element.clientWidth), 0, `${path}, ${width} px: the title wraps inside its box`);
  }
});

test("T1083, T1644: a part with no data says why, never a blank", async t => {
  const { page, base } = await open(t, { about: true, agents: true, prs: true, chiefCases: true }, work("T40"));
  for (const [id, name, says] of [
    ["T40", "Sample crash fix", ["The logbook keeps no brief of R25: sage keeps briefs only for newer runs."]],
    ["T4", "Sample queue", ["No agent has run on this task yet, so there is no brief.", "Starts after Sample chief records"]],
    ["T1", "Sample pinned bundle", ["The logbook keeps no text of this change.", "No agent has run on this task yet, so there is no brief."]],
  ]) {
    await page.goto(`${base}${work(id)}`);
    await shows(page, name);
    await filled(page);
    const text = await panel(page).innerText();
    for (const line of says) assert.ok(text.includes(line), `${id}: ${line} in ${text}`);
    assert.equal(await panel(page).locator("section").evaluateAll(all => all.filter(part => part.textContent.trim() === part.querySelector("h3").textContent.trim()).length), 0, `${id}: no part is empty`);
  }
});

test("T1061 (F-T1061-26), T1644: a problem of a milestone on Now links to its milestone, which opens beside Now, also when no task is in it", async t => {
  const { page, base, logbook } = await open(t, { stuck: true });
  await page.locator("[data-part=needs]", { hasText: "Also: Milestone 3: Sign-in rework is stuck." }).waitFor();
  editTable(logbook, "gates", rows => rows.map(row => ({ ...row, answer: row.answer || "yes" })));
  await page.locator("[data-part=needs]", { hasText: "Milestone 3: Sign-in rework is stuck" }).getByRole("link", { name: "Open the milestone" }).click();
  await shows(page, "Sign-in rework");
  assert.equal(await page.locator("main h1").textContent(), "Now");
  await page.goto(`${base}/app/#milestone?key=${encodeURIComponent(KEY("M10"))}`);
  await shows(page, "Empty stuck");
});

test("T1099, T1135 (F-T1099-37, F-T1099-38): two logbooks with one display name read apart in the project filter", async t => {
  const { page } = await open(t, { twin: "one name" }, "/app/#work");
  assert.deepEqual(await page.locator(".scope a").allTextContents(), ["All", "twin (other-app-def456), needs you", "twin (sample-app-abc123), needs you"]);
});

test("T1098 (R4165-2), T1135: with two logbooks of one name and the same task ids, Work of one project shows only its own tasks, and Back returns", async t => {
  const { page } = await open(t, { twin: "one name" }, "/app/#work?p=sample-app-abc123");
  const books = () => page.locator(".main [data-task]").evaluateAll(all => [...new Set(all.map(card => card.dataset.task.split("/")[1]))].join(" "));
  const are = async folder => { await page.waitForFunction(name => [...document.querySelectorAll(".main [data-task]")].every(card => card.dataset.task.split("/")[1] === name) && document.querySelector(".main [data-task]"), folder); assert.equal(await books(), folder); };
  await are("sample-app-abc123");
  await page.locator('.scope a[data-project="other-app-def456"]').click();
  await are("other-app-def456");
  await page.goBack();
  await are("sample-app-abc123");
});

test("T1099 (F-T1099-47): no card, row or agent shows a bare dash: an absent value is blank, an unknown one says unknown", async t => {
  const { page, base } = await open(t, { agents: true, prs: true, chiefCases: true }, "/app/#work");
  for (const [hash, cells] of [["work", ".kc > *"], ["work?view=list", ".wr > *"], ["agents", ".acard-f, .tot, a.ag .num, .chief-box .cm"]]) {
    await page.goto(`${base}/app/#${hash}`);
    await page.locator(cells).first().waitFor();
    const texts = await page.locator(cells).allTextContents();
    assert.ok(texts.length > 3, `${hash}: the page has rows`);
    assert.deepEqual(texts.filter(text => /(^|[\s·])[–—]([\s·]|$)/.test(text.trim())), [], hash);
  }
});

test("T1099 (F-T1099-64): a task address with a bad percent key, then a good one, still shows the task", async t => {
  const { page, base, problems } = await open(t, {}, "/app/#work");
  await page.goto(`${base}/app/#task?key=%E0%A4%A`);
  await shows(page, "This task is not on the board");
  await page.evaluate(key => { location.hash = `#task?key=${encodeURIComponent(key)}`; }, KEY("T3"));
  await shows(page, "Sample shared limits");
  assert.deepEqual(problems, []);
});

test("T1064 (F-T1064-64, F-T1064-65, F-T1064-66): at 390 px each reader page shows one text column at nearly full width and scrolls only up and down; at 1280 px the side column stays", async t => {
  const { page, base, problems, logbook } = await open(t, { documents: true }, readerUrl(KEY("T3"), "brief", "R7"));
  const gate = join(logbook, "gates", "G4.json"), kept = JSON.parse(readFileSync(gate, "utf8"));
  kept.message.blocks.push({ t: "picture", title: "Where the work is", key: "The double box is the task that runs now.", frame: { box: "milestone", name: "Offline sync", state: "active", items: [{ box: "task", name: "T10 Share sheet", state: "building", here: true }] } });
  writeFileSync(gate, JSON.stringify(kept));
  const pages = { brief: [readerUrl(KEY("T3"), "brief", "R7"), "details[open] .body"], report: [readerUrl(KEY("T3"), "report", "R5"), ".result"], markdown: [readerUrl(KEY("T3"), "page", "retry-design.md"), ".doc .md"],
    compare: [readerUrl(KEY("T10"), "design", null, { view: "compare" }), ".pair .version"], question: [readerUrl(KEY("T10"), "question", "G4"), "main pre.md"] };
  const measure = text => page.evaluate(selector => ({ scroll: document.documentElement.scrollWidth, view: innerWidth, pre: document.querySelectorAll("main pre.md").length,
    text: [...document.querySelectorAll(selector)].map(e => { const s = getComputedStyle(e); return Math.round(e.getBoundingClientRect().width - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)); }) }), text);
  for (const [name, [path, text]] of Object.entries(pages)) {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto(`${base}${path}`);
    const narrow = await measure(text);
    assert.ok(narrow.scroll <= narrow.view, `${name} at 390 px scrolls sideways: ${narrow.scroll} px wide`);
    assert.ok(narrow.text.length > 0 && narrow.text.every(width => width >= 300), `${name} at 390 px: each text column is at least 300 px wide, saw ${narrow.text}`);
    if (name === "question") assert.ok(narrow.pre > 0, "the question shows its frame");
    if (name === "compare") assert.ok(await page.evaluate(() => { const [a, b] = document.querySelectorAll(".pair .version"); return b.getBoundingClientRect().top >= a.getBoundingClientRect().bottom; }), "the two versions stack");
    await page.setViewportSize({ width: 1280, height: 900 });
    const wide = await measure(text);
    assert.ok(wide.scroll <= wide.view, `${name} at 1280 px scrolls sideways`);
    if (name === "brief" || name === "report") assert.equal(await page.locator(".cols > .side").evaluate(e => Math.round(e.getBoundingClientRect().width)), 260, `${name}: the side column stays at 1280 px`);
    if (name === "compare") assert.ok(await page.evaluate(() => { const [a, b] = document.querySelectorAll(".pair .version"); return a.getBoundingClientRect().top === b.getBoundingClientRect().top; }), "the two versions stand side by side at 1280 px");
  }
  assert.deepEqual(problems, []);
});

const heights = page => page.locator("a.row").evaluateAll(rows => rows.map(row => Math.round(row.getBoundingClientRect().height)));

test("T1159 (F-T1159-46): a reader page of a task whose title is one long token scrolls only up and down, at 390 and 1440 px", async t => {
  const { page, base } = await open(t, { edge: true }, "/app/#work");
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${base}${readerUrl(KEY("T60"), "design")}`);
    await page.locator("h1").first().waitFor();
    assert.deepEqual(await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]), [width, width], `${width} px: no sideways scroll`);
  }
});
