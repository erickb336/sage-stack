import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { chmodSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { requireBrowser } from "./browser-prerequisite.mjs";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadBoardApp } from "../packages/sage-board/server.mjs";
import { writeAppLogbook } from "./fixtures/board-app.mjs";
import { TABLES } from "../packages/sage-core/logbook-fields.mjs";
import { measureContrast } from "./fixtures/contrast.mjs";
import { quietBoard } from "./fixtures/quiet-board.mjs";
import { boardCommandPort } from "./fixtures/board-port.mjs";

const chromium = requireBrowser();
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APP = loadBoardApp(join(ROOT, "plugins/sage/board/app"));
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function open(t, { viewport = { width: 1440, height: 1000 }, clock = false, edit, path = "/app/#now", boardClock, init } = {}) {
  const dir = tempDir("sage-board-app-browser-"), root = join(dir, "logbooks");
  const project = writeAppLogbook(root, new Date().toISOString());
  edit?.(project, root);
  const server = quietBoard({ sources: [{ id: "sample", path: root, label: "Sample" }], port: await boardCommandPort(), app: APP, ...(boardClock && { clock: boardClock }) });
  const { port } = await server.start();
  await server.ready();
  const base = `http://127.0.0.1:${port}`;
  const context = await browser.newContext({ viewport, colorScheme: "dark" });
  t.after(async () => { await context.close(); await server.close(); rmSync(dir, { recursive: true, force: true }); });
  const requests = [], problems = [];
  await context.route("**/*", route => { requests.push(route.request().url()); return route.request().url().startsWith(`${base}/`) ? route.continue() : route.abort(); });
  const page = await context.newPage();
  page.on("pageerror", error => problems.push(String(error)));
  page.on("console", message => { if (message.type() === "error" || /Content Security Policy|Refused to/.test(message.text())) problems.push(message.text()); });
  if (clock) await page.clock.install();
  if (init) await page.addInitScript(init);
  await page.goto(`${base}${path}`);
  await page.locator("main h1").first().waitFor();
  return { page, base, project, server, requests, problems };
}

const texts = locator => locator.allTextContents();

test("T1054: Now and Agents make no request outside the board and give no script error; a logbook with no chief records shows its runs all the same", async t => {
  const { page, base, requests, problems } = await open(t);
  await page.locator("[data-part=needs] .q").waitFor();
  await page.locator(".nav [data-bar=agents]").click();
  await page.locator("main h1", { hasText: "Agents" }).waitFor();
  assert.deepEqual(await texts(page.locator(".chief-box h2")), ["No chief recorded"]);
  assert.ok(requests.length >= 4);
  assert.deepEqual(requests.filter(url => !url.startsWith(`${base}/`)), [], "no request outside 127.0.0.1");
  assert.deepEqual(problems, [], "no script error and no CSP refusal");
});

test("T1294: a read with the same content reaches the page through the small read event, with no new model", async t => {
  const start = Date.now();
  let now = new Date(start).toISOString();
  const count = () => {
    window.boardEvents = { model: 0, read: 0 };
    const Real = window.EventSource;
    window.EventSource = class extends Real { constructor(...args) { super(...args); for (const kind of ["model", "read"]) this.addEventListener(kind, () => window.boardEvents[kind]++); } };
  };
  const { page, project, problems } = await open(t, { boardClock: () => now, init: count });
  const before = await page.evaluate(() => ({ ...window.boardEvents }));
  now = new Date(start + 60_000).toISOString();
  writeFileSync(join(project, "tasks.tsv"), readFileSync(join(project, "tasks.tsv")));
  await page.waitForFunction(reads => window.boardEvents.read > reads, before.read);
  assert.deepEqual(await page.evaluate(() => window.boardEvents), { model: before.model, read: before.read + 1 }, "the new time came in a read event, and no model came again");
  assert.deepEqual(problems, []);
});

const holdsOf = () => new Int32Array(new SharedArrayBuffer(16));
const free = holds => { Atomics.store(holds, 0, 0); Atomics.notify(holds, 0); };
async function heldRead(holds) {
  for (let seen; (seen = Atomics.load(holds, 1)) < 1;) {
    const { async, value } = Atomics.waitAsync(holds, 1, seen, 30_000);
    if (async && await value === "timed-out") assert.fail("no read reached the hold");
  }
}
const SAVED_READ_AT = "2026-11-14T09:30:00.000Z";
const watchPage = () => {
  window.boardSources = []; window.boardHeadings = []; window.boardTaskAnswers = [];
  const realFetch = window.fetch;
  window.fetch = (...args) => realFetch(...args).then(response => { if (String(args[0]).startsWith("/app/task/")) window.boardTaskAnswers.push(response.status); return response; });
  const Real = window.EventSource;
  window.EventSource = class extends Real { constructor(...args) { super(...args); window.boardSources.push(this); } };
  new MutationObserver(() => { const text = document.querySelector("main h1")?.textContent; if (text && window.boardHeadings.at(-1) !== text) window.boardHeadings.push(text); }).observe(document, { subtree: true, childList: true, characterData: true });
};

async function restarted(t, { saved = true, clock = false, path } = {}) {
  const dir = tempDir("sage-board-app-saved-"), root = join(dir, "logbooks");
  writeAppLogbook(root, new Date().toISOString());
  const options = { sources: [{ id: "sample", path: root, label: "Sample" }], app: APP, stateDir: join(dir, "state"), pairCommand: "node /sample/board/cli.mjs board --pair" };
  if (saved) {
    let now = SAVED_READ_AT;
    const holds = holdsOf(); Atomics.store(holds, 0, 1);
    const first = quietBoard({ ...options, port: await boardCommandPort(), clock: () => now, holds });
    try { await first.start(); await heldRead(holds); now = new Date().toISOString(); free(holds); await first.ready(); } finally { free(holds); await first.close(); }
  }
  const holds = holdsOf(); Atomics.store(holds, 0, 1);
  const server = quietBoard({ ...options, port: await boardCommandPort(), holds });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: "dark" });
  t.after(async () => { await context.close(); free(holds); await server.close(); rmSync(dir, { recursive: true, force: true }); });
  const { port } = await server.start();
  await heldRead(holds);
  const page = await context.newPage(), problems = [];
  page.on("pageerror", error => problems.push(String(error)));
  if (clock) await page.clock.install();
  await page.addInitScript(watchPage);
  await page.goto(`http://127.0.0.1:${port}${path}`);
  const shown = at => page.evaluate(at => new Date(at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).replace(",", ""), at);
  return { page, holds, problems, shown };
}

test("T1299 (F-T1299-3, -4, -2, -5): after a restart the top bar names the saved read with the time of its read, also when the link drops; a task link shows Reading the task until the first read ends, then fills in", async t => {
  const { page, holds, problems, shown } = await restarted(t, { path: `/app/#task?key=${encodeURIComponent("sample/sample-app-abc123/T3")}` });
  const top = page.locator("header .live"), heading = page.locator("main h1");
  await top.filter({ hasText: "updates now" }).waitFor();
  assert.equal(await top.textContent(), `from ${await shown(SAVED_READ_AT)}, updates now`, "F-T1299-3, -4: the saved read, named by the time of its own read");
  await page.waitForFunction(() => window.boardTaskAnswers.includes(503));
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  assert.equal(await heading.textContent(), "Reading the task", "F-T1299-5: the first read still runs, so the task page waits, as on a first start");
  assert.equal(await page.locator(".about-skel").count(), 1, "with its skeleton");
  await page.evaluate(() => window.boardSources.at(-1).dispatchEvent(new Event("error")));
  await top.filter({ hasText: "not updated since" }).waitFor();
  assert.equal(await top.textContent(), `not updated since ${await shown(SAVED_READ_AT)}`, `F-T1299-2: a lost link over the saved read names the time of that read, not the time the link dropped: ${await top.textContent()}`);
  free(holds);
  await heading.filter({ hasText: "Sample shared limits" }).waitFor();
  await top.filter({ hasText: /^live$/ }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.boardHeadings), ["Reading the task", "Sample shared limits T3"], "F-T1299-5: the page fills in by itself, with no error heading on the way");
  assert.match((await page.evaluate(() => window.boardTaskAnswers)).join(" "), /^(503 )+200( 200)*$/, "the task page asked during the first read, and again when it ended");
  assert.deepEqual(problems, []);
});

test("T1299 (F-T1299-3): with no saved read, the app paints nothing for its first second while the first model comes, then says that it reads", async t => {
  const { page, holds, problems } = await restarted(t, { saved: false, clock: true, path: "/app/#now" });
  for (let i = 0; !(await page.evaluate(() => window.boardSources?.length)); i++) { assert.ok(i < 300, "the app opened its stream"); await new Promise(wake => setTimeout(wake, 100)); }
  assert.deepEqual(await page.evaluate(() => [document.getElementById("root").childElementCount, document.querySelector("header .live")]), [0, null], "the app has rendered and opened its stream, and shows nothing yet");
  await page.clock.runFor(1000);
  await page.locator("header .live", { hasText: "reading" }).waitFor();
  free(holds);
  await page.locator("header .live", { hasText: /^live$/ }).waitFor();
  assert.deepEqual(problems, []);
});

test("T1054: text and controls meet AA contrast in the dark and the light theme, and the theme in the menu keeps the choice", async t => {
  const { page } = await open(t);
  for (const theme of ["dark", "light"]) {
    if (theme === "light") { await page.getByRole("button", { name: "Board menu" }).click(); await page.getByRole("button", { name: /Light or dark/ }).click(); await page.keyboard.press("Escape"); }
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), theme);
    const low = (await page.evaluate(measureContrast)).filter(item => item.ratio < item.need);
    assert.deepEqual(low, [], `${theme}: every text meets AA`);
  }
  await page.reload();
  await page.locator("[data-part=needs]").waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "light");
});

test("test oracle: the contrast helper fails grey #777 on white (4.48:1) and passes black on white (21:1)", async t => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage();
  await page.setContent('<p id="low" style="color:#777">Sample</p><p id="high" style="color:#000">Sample</p>');
  assert.deepEqual((await page.evaluate(measureContrast, [["low", "#low"], ["high", "#high"]])).flat().map(({ ratio, need }) => [ratio, need]), [[4.48, 4.5], [21, 4.5]]);
});

test("T1054: the keyboard reaches the skip link, each page link, the menu, the filter and the question in order, with a visible focus ring", async t => {
  const { page } = await open(t);
  const reached = [];
  for (let i = 0; i < 11; i++) {
    await page.keyboard.press("Tab");
    reached.push(await page.evaluate(() => {
      const element = document.activeElement, style = getComputedStyle(element);
      return { name: element.getAttribute("aria-label") ?? element.textContent.trim(), ring: `${style.outlineStyle} ${style.outlineWidth}` };
    }));
  }
  assert.deepEqual(reached.map(item => item.name), ["Go to the page", "sage, go to Now", "Now", "Needs you2 questions", "Work", "Agents", "Results", "Board menu", "All", "sample-app, needs you", "Read the full question"]);
  for (const item of reached) assert.equal(item.ring, "solid 2px", item.name);
});

test("F-T1065-5, -8, -11, T1054: ages count from the time now, not from the last logbook read, and a lost link keeps the last data and says its time", async t => {
  const { page, server } = await open(t, { clock: true }), asked = page.locator("[data-part=needs] .pill");
  assert.match(await asked.textContent(), /asked 3 h ago/);
  await page.clock.fastForward("02:00:00");
  await asked.filter({ hasText: "asked 5 h ago" }).waitFor();
  await server.close();
  await page.locator(".banner", { hasText: /You see the last read, from .*\d\d:\d\d\. It tries again by itself\./ }).waitFor();
  assert.match(await page.locator("header .live").textContent(), /^not updated since .*\d\d:\d\d$/);
  assert.equal(await page.locator(".nrow").count(), 4, "the last data stays");
});

test("F-T1065-10: a question and a task name with a word of 400 characters wrap inside their cards", async t => {
  const long = `https://example.test/${"x".repeat(400)}`;
  const { page } = await open(t, { edit: project => { for (const [file, from] of [["gates.tsv", "Can a viewer copy a shared list into their own lists?"], ["tasks.tsv", "Sample shared limits"]]) writeFileSync(join(project, file), readFileSync(join(project, file), "utf8").replace(from, long)); } });
  await page.locator("[data-part=needs] .q", { hasText: "example.test" }).waitFor();
  for (const width of [1440, 900, 390]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= width, `${width} px: the page does not get wider`);
    assert.deepEqual(await page.locator(".nc").evaluateAll(cards => cards.filter(card => card.scrollWidth > card.clientWidth).map(card => card.dataset.part)), [], `${width} px: the word stays in its card`);
  }
});

test("F-T1065-19: at 200% zoom of a 1280 px window, the content gets the whole width and the page links keep their names", async t => {
  const { page } = await open(t, { viewport: { width: 640, height: 900 } });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 640);
  assert.ok((await page.locator(".main").boundingBox()).width >= 600);
  assert.equal(await page.getByRole("link", { name: "Work", exact: true }).isVisible(), true);
});

const DAY = 86_400_000;
function fourProjects(sample, root) {
  const copy = (folder, config) => { cpSync(sample, join(root, folder), { recursive: true }); writeFileSync(join(root, folder, "config.json"), JSON.stringify(config)); };
  copy("garden-log-aaaaaa", { name: "garden-log" });
  copy("put-away-cccccc", { name: "put-away", archived: true });
  const old = join(root, "old-notes-bbbbbb"), at = new Date(Date.now() - 40 * DAY).toISOString();
  mkdirSync(old);
  writeFileSync(join(old, "config.json"), JSON.stringify({ name: "old-notes" }));
  const rows = { tasks: [{ id: "T1", title: "Sample old note", size: "small", route: "build,code-review,qa", state: "framed", round: "0" }], decisions: [{ at, task: "T1", decision: "sample", why: "sample" }] };
  for (const [name, columns] of Object.entries(TABLES)) writeFileSync(join(old, `${name}.tsv`), [columns, ...(rows[name] ?? []).map(row => columns.map(column => row[column] ?? ""))].map(cells => cells.join("\t")).join("\n") + "\n");
}
const hash = page => page.evaluate(() => location.hash);
const chosen = page => page.locator(".scope [aria-current=true]").textContent();
const bookOf = key => key.slice(0, key.lastIndexOf("/"));
const taskBooks = async page => [...new Set((await page.locator("a.row[data-task]").evaluateAll(rows => rows.map(row => row.dataset.task))).map(bookOf))];
async function until(read, expected) {
  let last;
  for (const end = Date.now() + 30_000; Date.now() < end; await new Promise(accept => setTimeout(accept, 25))) { last = await read(); if (JSON.stringify(last) === JSON.stringify(expected)) return; }
  assert.deepEqual(last, expected);
}

test("T1135: a link's project opens first and each page shows that project only; the list of projects holds the archived ones apart; Back returns", async t => {
  const { page, problems } = await open(t, { edit: fourProjects, path: "/app/#overview?project=garden-log-aaaaaa" });
  await until(() => chosen(page), "garden-log, needs you");
  assert.equal(await hash(page), "#now?p=garden-log-aaaaaa");
  await page.locator(".nav [data-bar=work]").click();
  await until(() => hash(page), "#tasks?project=garden-log-aaaaaa");
  await until(() => taskBooks(page), ["sample/garden-log-aaaaaa"]);
  await page.getByRole("button", { name: "Board menu" }).click();
  const list = page.getByRole("dialog");
  await list.getByRole("button", { name: /^Projects/ }).click();
  assert.deepEqual(await list.locator(".mlist").evaluateAll(lists => lists.map(items => [...items.querySelectorAll("[data-project]")].map(item => item.dataset.project))), [["garden-log-aaaaaa", "sample-app-abc123", "old-notes-bbbbbb"], ["put-away-cccccc"]]);
  await list.locator('[data-project="put-away-cccccc"]').click();
  await until(() => chosen(page), "put-away");
  await until(() => taskBooks(page), ["sample/put-away-cccccc"], "an archived project's page opens with its rows");
  await page.goBack();
  await until(() => chosen(page), "garden-log, needs you");
  await until(() => taskBooks(page), ["sample/garden-log-aaaaaa"]);
  assert.deepEqual(problems, []);
});

test("T1135 R2: the board link keeps a valid project in the address and drops the pairing key; a name that is not a logbook folder shows all projects", async t => {
  const { page, base } = await open(t, { edit: fourProjects, path: "/app/#pair=sample-code&project=old-notes-bbbbbb" });
  await until(() => hash(page), "#now?p=old-notes-bbbbbb");
  await until(() => chosen(page), "old-notes");
  for (const name of ["..%2Fevil", "OLD-NOTES-BBBBBB", "old-notes", "javascript:alert(1)"]) {
    await page.goto(`${base}/app/#tasks?project=${name}`);
    await until(() => chosen(page), "All");
  }
  await page.goto("about:blank");
  await page.goto(`${base}/app/#pair=sample-code&project=../evil`);
  await until(() => chosen(page), "All");
  assert.doesNotMatch(await hash(page), /pair|evil/);
});

test("T1135 F-T1135-12: a link to a project that the board does not show says so and shows all projects; the next page has no notice", async t => {
  const { page } = await open(t, { edit: fourProjects, path: "/app/#pair=sample-code&project=gone-away-dddddd" });
  const notice = page.locator("main .banner", { hasText: "This board shows no project gone-away-dddddd, so it shows all projects." });
  await notice.waitFor();
  await page.locator(".nav [data-bar=agents]").click();
  await page.locator("main h1", { hasText: "Agents" }).waitFor();
  assert.equal(await notice.count(), 0);
});

test("T1138: Results shows all projects or one, with a table for each chart, in AA contrast, and changes no other page", async t => {
  const { page, problems } = await open(t, { edit: fourProjects });
  await page.locator(".nav [data-bar=results]").click();
  await page.locator(".chart").first().waitFor();
  const tiles = async () => Object.fromEntries((await page.locator(".stat-tiles .kpi").evaluateAll(items => items.map(item => [item.querySelector(".l").textContent, item.querySelector(".n").textContent]))));
  const all = await tiles();
  assert.equal(all["open tasks"], "19", "6 open tasks in each of 3 copies of the sample, and 1 in old-notes");
  assert.deepEqual([all["money spent"], all["your own time"]], ["not recorded yet", "not recorded yet"]);
  assert.equal(await page.locator(".chart").count(), 9, "T1376: with the chart of logbook disk use by project");
  assert.match(await page.locator("table.sr").first().textContent(), /^Merged pull requests per week\. .*week of /, "a screen reader gets each chart as a table");
  await page.locator(".scope a", { hasText: "old-notes" }).click();
  await until(() => hash(page), "#stats?project=old-notes-bbbbbb");
  await until(() => tiles().then(item => item["open tasks"]), "1");
  assert.equal(await page.locator(".chart").count(), 5, "one project has no by-project charts");
  for (const theme of ["dark", "light"]) {
    await page.evaluate(name => { document.documentElement.dataset.theme = name; }, theme);
    assert.deepEqual((await page.evaluate(measureContrast)).filter(item => item.ratio < item.need), [], `${theme}: every text meets AA`);
  }
  await page.locator(".nav [data-bar=work]").click();
  await until(() => page.locator(".stat-tiles").count(), 0);
  assert.deepEqual(problems, []);
});

function eightProjects(sample, root) {
  const at = hours => new Date(Date.now() - DAY - hours * 3_600_000).toISOString(), end = new Date(Date.now() - DAY).toISOString();
  for (const [i, hours] of [5, 5, 5, 5, 5, 0.1, 0.2].entries()) {
    const folder = join(root, `busy-${i}-${"a".repeat(6)}`);
    mkdirSync(folder);
    const rows = { tasks: [{ id: "T1", title: "Sample busy task", size: "small", route: "build", state: "building", round: "0" }], runs: [{ id: "R1", task: "T1", role: "implementer", round: "0", status: "done", tokens: "1000", started: at(hours), ended: end }] };
    for (const [name, columns] of Object.entries(TABLES)) writeFileSync(join(folder, `${name}.tsv`), [columns, ...(rows[name] ?? []).map(row => columns.map(column => row[column] ?? ""))].map(cells => cells.join("\t")).join("\n") + "\n");
  }
}

const statsPage = async (t, options) => {
  const opened = await open(t, options);
  await opened.page.locator(".nav [data-bar=results]").click();
  await opened.page.locator(".chart").first().waitFor();
  return opened;
};

test("F-T1158-4: the Others row of agent time by project is in tenths of an hour, like the other rows", async t => {
  const { page, problems } = await statsPage(t, { edit: eightProjects });
  const hours = page.locator(".chart", { hasText: "Agent time and tokens by project" }).locator(".hbars > div");
  assert.equal(await hours.count(), 7, "6 projects and one Others row of 0.1 h and 0.2 h");
  assert.match(await hours.last().locator(".n").textContent(), /^\d others$/);
  for (const value of await hours.locator(".v").allTextContents()) assert.match(value, /^\d+(\.\d)? h · /, `in tenths of an hour: ${value}`);
  assert.deepEqual(problems, []);
});

test("F-T1158-8: each column chart has a title on both axes, and each week tick has its day and its month, also at 390 px", async t => {
  const { page, problems } = await statsPage(t);
  const merges = page.locator(".chart", { hasText: "Merged pull requests per week" });
  assert.deepEqual(await merges.locator(".u").allTextContents(), ["Pull requests", "Week that starts on Monday (UTC)"]);
  assert.deepEqual(await page.locator(".chart", { hasText: "Repair rounds per merged pull request" }).locator(".u").allTextContents(), ["Pull requests", "Repair rounds"]);
  const ticks = await merges.locator(".xs span").allTextContents();
  assert.equal(ticks.length, 8);
  for (const tick of ticks) assert.match(tick, /^(\d{1,2} [A-Z][a-z]{2}|[A-Z][a-z]{2} \d{1,2})$/, `each tick has its day and its month: ${tick}`);
  await page.setViewportSize({ width: 390, height: 900 });
  assert.ok((await merges.locator(".xs span").evaluateAll(items => items.map(item => item.scrollWidth <= item.clientWidth + 1))).every(Boolean), "the ticks fit at 390 px");
  assert.deepEqual(problems, []);
});

test("F-T1291-2: in the chart of weighted tokens, a week whose runs have no measure shows a dash and no bar, and a week with no run shows 0", async t => {
  const { page, problems } = await statsPage(t, { edit: fourProjects });
  const chart = page.locator(".chart", { hasText: "Weighted tokens per week" });
  const read = async () => ({
    columns: [...new Set(await chart.locator(".cols > div").evaluateAll(items => items.map(item => `${item.textContent}, ${item.querySelector("i") ? "bar" : "no bar"}, hover ${item.title.split(": ")[1]}`)))].sort(),
    table: [...new Set(await chart.locator("td").allTextContents())].sort(),
    line: /weighted by price\.(.*)$/.exec(await chart.locator(".ax").textContent())[1],
  });
  await until(read, { columns: ["0, bar, hover 0", "–, no bar, hover not measured"], table: ["0", "not measured"], line: " A dash (–) means not measured: no run of that week has a weighted count." });
  await page.locator(".scope a", { hasText: "old-notes" }).click();
  await until(read, { columns: ["0, bar, hover 0"], table: ["0"], line: "" });
  assert.deepEqual(problems, []);
});

test("F-T1158-7 and F-T1158-3: when a logbook cannot be read, Stats shows one banner that says what it leaves out, and fetches again on each read", async t => {
  const { page, project, problems } = await statsPage(t);
  const openTasks = () => page.locator(".stat-tiles .kpi", { hasText: "open tasks" }).locator(".n").textContent();
  const before = Number(await openTasks());
  const addTask = id => writeFileSync(join(project, "tasks.tsv"), readFileSync(join(project, "tasks.tsv"), "utf8") + TABLES.tasks.map(column => ({ id, title: "Sample new task", size: "small", route: "build", state: "framed", round: "0" })[column] ?? "").join("\t") + "\n");
  chmodSync(join(project, "runs.tsv"), 0);
  addTask("T90");
  await page.getByText("The numbers below are not complete.").waitFor();
  assert.equal(await page.locator(".banner").count(), 1, "the board's stale banner does not show beside it");
  assert.deepEqual(await page.locator(".banner li").allTextContents(), ["the agent time and tokens of sample-app (Sample logbook)"]);
  await until(() => openTasks().then(Number), before + 1);
  addTask("T91");
  await until(() => openTasks().then(Number), before + 2);
  assert.match(await page.locator("header.top").textContent(), /not updated since/, "the top bar still says that the board shows its last good copy");
  chmodSync(join(project, "runs.tsv"), 0o644);
  assert.deepEqual(problems, []);
});

test("F-T1168-8: a board that only reads says so once on Now", async t => {
  const { page } = await open(t, { viewport: { width: 390, height: 900 } });
  const body = await page.locator("body").innerText(), count = pattern => body.match(pattern)?.length ?? 0;
  assert.equal(count(/only reads/g), 1, "one read-only note");
  assert.equal(count(/the chief's chat/g), 1, "one place to answer: the chief's chat");
  assert.equal(count(/Pair/g), 0, "no pairing advice on a board that cannot pair");
});

test("F-T1186-3, F-T1186-5, F-T1186-4: the Agents page says at each chief what it picked up, with the lost runs, and where its work went, with a date for an older pick-up", async t => {
  const dir = tempDir("sage-board-app-pickups-", t), shared = join(dir, "shared"), checkout = join(dir, "app"), now = Date.now(), at = h => new Date(now - h * 3_600_000).toISOString();
  mkdirSync(join(checkout, ".git"), { recursive: true });
  const project = writeAppLogbook(shared, new Date(now).toISOString()), picked = at(30);
  writeFileSync(join(shared, "bindings.tsv"), `root\tfolder\tcommits\tat\n${checkout}\tsample-app-abc123\t${"a".repeat(40)}\t2026-10-01T00:00:00Z\n`);
  writeFileSync(join(project, "chiefs.tsv"), `id\tprovider\tnative\tat\nC1\tclaude\tsession-a\t${at(48)}\nC3\tclaude\tsession-c\t${at(48)}\n`);
  mkdirSync(join(project, "live"));
  writeFileSync(join(project, "live", "C1.json"), JSON.stringify({ provider: "claude", at: at(31), sageMode: true, ended: { at: at(31), reason: "prompt_input_exit" } }));
  const handover = { from: "C1", to: "C3", fromProvider: "claude", toProvider: "claude", reason: "ended", since: at(31), tasks: ["T2", "T3"], lost: ["R2"], queued: [], gates: ["G5"] };
  const decisions = join(project, "decisions.tsv"), [head, ...lines] = readFileSync(decisions, "utf8").trim().split("\n");
  writeFileSync(decisions, [`${head}\thandover`, ...lines.map(line => `${line}\t`), [picked, "", "pick-up from C1 to C3", "pick-up", JSON.stringify(handover)].join("\t")].join("\n") + "\n");
  const server = quietBoard({ sources: [{ id: "shared", path: shared, label: "Shared" }], port: await boardCommandPort(), app: APP });
  const { port } = await server.start(), context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await server.ready();
  t.after(async () => { await context.close(); await server.close(); });
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${port}/app/#agents`);
  await page.locator(".chief-box").first().waitFor();
  const text = async id => page.locator(".chief-box", { has: page.locator("h2", { hasText: id }) }).textContent();
  assert.match(await text("C3"), /picked up 2 tasks and 1 question at [^·]*[A-Z][a-z]{2}[^·]*\d{2}:\d{2}, 1 run lost/);
  assert.match(await text("C1"), /passed on to C3 at [^·]*[A-Z][a-z]{2}[^·]*\d{2}:\d{2}/);
  assert.doesNotMatch(await text("C1"), /[Aa]ny free session can take its tasks/);
});
