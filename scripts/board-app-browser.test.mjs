import "./test-env.mjs";
import assert from "node:assert/strict";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { requireBrowser } from "./browser-prerequisite.mjs";
import { tmpdir } from "node:os";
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

async function open(t, { viewport = { width: 1440, height: 1000 }, clock = false, edit, path = "/app/#overview", boardClock, init } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "sage-board-app-browser-")), root = join(dir, "logbooks");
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

test("T1054: the Overview answers J1 and J2 with no click, from the logbook, and makes no request outside the board", async t => {
  const { page, base, requests, problems } = await open(t);
  assert.deepEqual(await texts(page.locator(".needs .q")), ["Can a viewer copy a shared list into their own lists?", "Crash reports: send them on their own, or ask each time?"], "J1: what needs the owner, oldest first");
  assert.match(await page.locator(".needs li").first().textContent(), /Recommended: A: yes, as a new private list.*G4.*T10 · Sample sync design.*asked 3 h ago/);
  assert.deepEqual(await texts(page.locator(".ms .name")), ["Milestone 2: Offline syncP0in progress", "Milestone 1: Board redesignP1in progress", "Milestone 3: Sign-in reworkdone"], "J2: milestones by priority");
  assert.deepEqual(await texts(page.locator(".ms .of")), ["0 of 2 merged", "1 of 4 merged", "2 of 2 merged"]);
  assert.deepEqual(await texts(page.locator(".kpi .n")), ["1", "1", "unknown"]);
  assert.equal(await page.locator('.kpi[data-count="stuck"] .l').textContent(), "With a problem flag", "T1120 S2: the Agents page's label for the same runs");
  assert.equal(await page.locator(".counts h2").textContent(), "In the last 24 hours");
  assert.equal(await page.locator("header.top a.limit").first().textContent(), "Agents 1 of 10 · no chief 1", "a logbook with no limit in its config has the default limit");
  await page.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: /^Agents/ }).click();
  await page.locator("main h1", { hasText: "Agents" }).waitFor();
  assert.deepEqual(await texts(page.locator(".chief-box h2")), ["No chief recorded"], "a logbook with no chief records shows its runs all the same");
  assert.equal(await page.locator(".needs").count(), 0, "the Agents page shows no questions");
  await page.getByRole("link", { name: /^Overview/ }).click();
  await page.getByRole("heading", { name: "Milestones" }).waitFor();
  assert.ok(requests.length >= 4);
  assert.deepEqual(requests.filter(url => !url.startsWith(`${base}/`)), [], "no request outside 127.0.0.1");
  assert.deepEqual(problems, [], "no script error and no CSP refusal");
});

test("T1054: the Overview updates live, keeps its data when the link breaks, and says how old it is", async t => {
  const { page, project, server, problems } = await open(t);
  const gates = join(project, "gates.tsv");
  writeFileSync(gates, readFileSync(gates, "utf8").replace("Crash reports: send them on their own, or ask each time?", "Crash reports: <b>send</b> them?"));
  await page.getByText("Crash reports: <b>send</b> them?", { exact: true }).waitFor();
  assert.match(await page.getByRole("status").textContent(), /^Live · read \d\d:\d\d/);
  await server.close();
  await page.getByText("The board lost its link to the server on this Mac.").waitFor();
  assert.match(await page.getByRole("status").textContent(), /^Not updated since .*\d\d:\d\d · trying again$/, "F-T1395-30: a link lost under a minute ago shows only its clock, never \"just now\"");
  assert.equal(await page.locator(".needs li").count(), 2, "the last data stays");
  assert.ok(problems.every(text => /Failed to load resource|ERR_CONNECTION_REFUSED|EventSource/.test(text)), problems.join("\n"));
});

test("T1294: a read with the same content moves the page's read time through the small read event, with no new model", async t => {
  const start = Date.now();
  let now = new Date(start).toISOString();
  const count = () => {
    window.boardEvents = { model: 0, read: 0 };
    const Real = window.EventSource;
    window.EventSource = class extends Real { constructor(...args) { super(...args); for (const kind of ["model", "read"]) this.addEventListener(kind, () => window.boardEvents[kind]++); } };
  };
  const { page, project, problems } = await open(t, { boardClock: () => now, init: count });
  const shown = at => page.evaluate(at => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }), at);
  assert.equal(await page.getByRole("status").textContent(), `Live · read ${await shown(now)}`);
  const before = await page.evaluate(() => ({ ...window.boardEvents }));
  now = new Date(start + 60_000).toISOString();
  writeFileSync(join(project, "tasks.tsv"), readFileSync(join(project, "tasks.tsv")));
  await page.getByRole("status").filter({ hasText: `Live · read ${await shown(now)}` }).waitFor();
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
  const dir = mkdtempSync(join(tmpdir(), "sage-board-app-saved-")), root = join(dir, "logbooks");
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
  const shown = at => page.evaluate(at => new Date(at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }), at);
  return { page, holds, problems, shown };
}

test("T1299 (F-T1299-3, -4, -2, -5): after a restart the top bar names the saved read with the time of its read, also when the link drops; a task link shows Reading the task until the first read ends, then fills in", async t => {
  const { page, holds, problems, shown } = await restarted(t, { path: `/app/#task?key=${encodeURIComponent("sample/sample-app-abc123/T3")}` });
  const top = page.locator("header .live"), heading = page.locator("main h1");
  await top.filter({ hasText: "Saved read" }).waitFor();
  assert.equal(await top.textContent(), `Saved read from ${await shown(SAVED_READ_AT)} · reading the logbooks`, "F-T1299-3, -4: the saved read, named by the time of its own read");
  await page.waitForFunction(() => window.boardTaskAnswers.includes(503));
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  assert.equal(await heading.textContent(), "Reading the task", "F-T1299-5: the first read still runs, so the task page waits, as on a first start");
  assert.equal(await page.locator(".about-skel").count(), 1, "with its skeleton");
  await page.evaluate(() => window.boardSources.at(-1).dispatchEvent(new Event("error")));
  await top.filter({ hasText: "Not updated since" }).waitFor();
  assert.ok((await top.textContent()).startsWith(`Not updated since ${await shown(SAVED_READ_AT)}, `), `F-T1299-2: a lost link over the saved read names the time of that read, not the time the link dropped: ${await top.textContent()}`);
  free(holds);
  await heading.filter({ hasText: "Sample shared limits" }).waitFor();
  await top.filter({ hasText: /^Live · read / }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.boardHeadings), ["Reading the task", "Sample shared limits T3"], "F-T1299-5: the page fills in by itself, with no error heading on the way");
  assert.match((await page.evaluate(() => window.boardTaskAnswers)).join(" "), /^(503 )+200( 200)*$/, "the task page asked during the first read, and again when it ended");
  assert.deepEqual(problems, []);
});

test("T1299 (F-T1299-3): with no saved read, the app paints nothing for its first second while the first model comes, then says Reading the logbooks", async t => {
  const { page, holds, problems } = await restarted(t, { saved: false, clock: true, path: "/app/#overview" });
  for (let i = 0; !(await page.evaluate(() => window.boardSources?.length)); i++) { assert.ok(i < 300, "the app opened its stream"); await new Promise(wake => setTimeout(wake, 100)); }
  assert.deepEqual(await page.evaluate(() => [document.getElementById("root").childElementCount, document.querySelector("header .live")]), [0, null], "the app has rendered and opened its stream, and shows nothing yet");
  await page.clock.runFor(1000);
  await page.locator("header .live", { hasText: "Reading the logbooks" }).waitFor();
  free(holds);
  await page.locator("header .live", { hasText: /^Live · read / }).waitFor();
  assert.deepEqual(problems, []);
});

test("T1054: a logbook that the board cannot read shows the last data with a warning, not an empty board", async t => {
  const { page, project } = await open(t);
  writeFileSync(join(project, "tasks.tsv"), "not\ta\ttasks\ttable\n");
  await page.getByText("The board cannot read the logbook.").waitFor();
  assert.match(await page.getByRole("status").textContent(), /^Not updated since/);
  assert.equal(await page.locator(".ms > li").count(), 3);
});

test("T1054: text and controls meet AA contrast in the dark and the light theme, and the theme switch keeps the choice", async t => {
  const { page } = await open(t);
  for (const theme of ["dark", "light"]) {
    if (theme === "light") await page.getByRole("button", { name: "Switch to the light theme" }).click();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), theme);
    const low = (await page.evaluate(measureContrast)).filter(item => item.ratio < item.need);
    assert.deepEqual(low, [], `${theme}: every text meets AA`);
  }
  await page.reload();
  await page.getByRole("heading", { name: "Needs you" }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "light");
});

test("T1054: the keyboard reaches each page link and the theme switch in order, with a visible focus ring", async t => {
  const { page } = await open(t);
  const reached = [];
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    reached.push(await page.evaluate(() => {
      const element = document.activeElement, style = getComputedStyle(element);
      return { name: element.getAttribute("aria-label") ?? element.textContent.trim(), ring: `${style.outlineStyle} ${style.outlineWidth}` };
    }));
  }
  assert.deepEqual(reached.map(item => item.name), ["All projects", "sample-app2 need you", "Overview2", "Tasks6", "Agents1", "Pull requests1", "Stats", "sample-app ▾", "Agents 1 of 10 · no chief 1", "Leads 0 of 5", "? Keys", "Switch to the light theme"]);
  for (const item of reached) assert.equal(item.ring, "solid 2px", item.name);
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "light", "Enter on the theme switch flips it");
});

test("F-T1065-5, -8, -11: ages count from the time now, not from the last logbook read, and a lost link says how old its data is", async t => {
  const { page, server } = await open(t, { clock: true });
  const first = page.locator(".needs li").first();
  assert.match(await first.textContent(), /asked 3 h ago/);
  await page.clock.fastForward("02:00:00");
  await page.getByText("asked 5 h ago").waitFor();
  await server.close();
  await page.getByText("The board lost its link to the server on this Mac.").waitFor();
  await page.clock.fastForward("10:00");
  await page.getByText(/^Not updated since .*\d\d:\d\d, 10 min ago · trying again$/).waitFor();
  assert.match(await page.locator(".banner").textContent(), /The data below is from .*\d\d:\d\d, 10 min ago\./);
});

test("F-T1065-6, -7, -1, -9: Needs you comes first and names each chief; a milestone names its abandoned tasks and keeps its badges on its name line", async t => {
  const { page, project } = await open(t);
  const top = async id => (await page.locator(`#${id}`).boundingBox()).y;
  assert.ok(await top("needs-h") < await top("counts-h"), "Needs you is above the counts");
  assert.match(await page.locator(".needs li").first().locator(".meta").textContent(), /^chief Sample/);
  for (const name of await page.locator(".ms .name").all()) {
    const [link, badge] = [await name.locator("a").boundingBox(), await name.locator(".badge").last().boundingBox()];
    assert.ok(Math.abs(link.y - badge.y) < 6, "the badges sit on the first line of the name");
  }
  const tasks = join(project, "tasks.tsv");
  writeFileSync(tasks, readFileSync(tasks, "utf8").replace(/^(T3\t.*?\t)reviewing\t/m, "$1abandoned\t"));
  await page.getByText("T3 abandoned", { exact: true }).waitFor();
});

test("F-T1065-10, -18: a long word wraps inside its card, and the Milestones card shows 6 milestones until the owner asks for all", async t => {
  const { page, project } = await open(t);
  const gates = join(project, "gates.tsv"), milestones = join(project, "milestones.tsv");
  writeFileSync(gates, readFileSync(gates, "utf8").replace("Crash reports: send them on their own, or ask each time?", `https://example.test/${"x".repeat(400)}`));
  const extra = Array.from({ length: 7 }, (_, i) => [`M${i + 4}`, `Sample extra ${i + 4}`, "Sample goal", `T${i + 90}`, `G${i + 90}`, new Date().toISOString()].join("\t"));
  writeFileSync(milestones, `${readFileSync(milestones, "utf8")}${extra.join("\n")}\n`);
  await page.getByRole("button", { name: "Show 4 more milestones" }).waitFor();
  assert.equal(await page.locator(".ms > li").count(), 6);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 1440, "the page does not get wider");
  assert.ok(await page.locator(".needs").evaluate(list => list.scrollWidth <= list.clientWidth), "the long word stays in the Needs you card");
  await page.getByRole("button", { name: "Show 4 more milestones" }).click();
  assert.equal(await page.locator(".ms > li").count(), 10);
  await page.getByRole("button", { name: "Show the first 6 only" }).click();
  assert.equal(await page.locator(".ms > li").count(), 6);
});

test("F-T1065-19: at 200% zoom of a 1280 px window, the pages bar goes above the content, which gets the whole width", async t => {
  const { page } = await open(t, { viewport: { width: 640, height: 900 } });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 640);
  const [side, main] = [await page.locator(".side").boundingBox(), await page.locator(".main").boundingBox()];
  assert.equal(side.width, 640);
  assert.ok(main.y >= side.y + side.height && main.width === 640, JSON.stringify({ side, main }));
  assert.equal(await page.getByRole("link", { name: /^Tasks/ }).isVisible(), true, "the page links keep their names");
});

test("R1349: the contrast helper's edge measure takes the better of a control's fill and its border", async t => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage();
  await page.setContent('<div id="tray"><span id="flat">Sample</span><span id="edged">Sample</span><span id="filled">Sample</span></div>');
  await page.addStyleTag({ content: "#tray{background:#f0f0f1}span{background:#fff;border:1px solid transparent}#edged{border-color:#87878d}#filled{background:#555;border:0}" });
  const [[flat], [edged], [filled]] = await page.evaluate(measureContrast, [["flat", "#flat", "edge"], ["edged", "#edged", "edge"], ["filled", "#filled", "edge"]]);
  assert.ok(flat.ratio < 1.2, `white on the tray with no edge: ${flat.ratio}`);
  assert.ok(edged.ratio >= 3 && edged.ratio < 3.3, `the edge colour: ${edged.ratio}`);
  assert.ok(filled.ratio > 6, `a dark fill with no border: ${filled.ratio}`);
});

test("T349: the contrast helper takes the worst stop of a gradient, and refuses an image", async t => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage();
  await page.setContent('<p id="even">Sample</p><p id="half">Sample</p><p id="image">Sample</p>');
  await page.addStyleTag({ content: "p{color:#000}#even{background:linear-gradient(#fff,#eee)}#half{background:linear-gradient(90deg,#fff,#555)}#image{background:url(data:image/gif;base64,R0lGODlhAQABAAAAACw=)}" });
  const [[even], [half]] = await page.evaluate(measureContrast, [["even", "#even"], ["half", "#half"]]);
  assert.ok(even.ratio >= 17, `black on a light gradient: ${even.ratio}`);
  assert.ok(half.ratio < 4.5, `black on a gradient that ends dark grey fails: ${half.ratio}`);
  await assert.rejects(page.evaluate(measureContrast, [["image", "#image"]]), /An image needs a separate contrast check/);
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
const picker = page => page.locator("header.top button.picker");
const bookOf = key => key.slice(0, key.lastIndexOf("/"));
const taskBooks = async page => [...new Set((await page.locator("a.row[data-task]").evaluateAll(rows => rows.map(row => row.dataset.task))).map(bookOf))];
async function until(read, expected) {
  let last;
  for (const end = Date.now() + 30_000; Date.now() < end; await new Promise(accept => setTimeout(accept, 25))) { last = await read(); if (JSON.stringify(last) === JSON.stringify(expected)) return; }
  assert.deepEqual(last, expected);
}

test("T1135: the link's project opens first; each page shows that project only; the picker folds Older and Archived; the signal opens the other project; Back returns", async t => {
  const { page, problems } = await open(t, { edit: fourProjects, path: "/app/#overview?project=garden-log-aaaaaa" });
  await until(() => picker(page).textContent(), "garden-log ▾");
  await until(() => hash(page), "#overview?project=garden-log-aaaaaa");
  assert.match(await page.locator("header.top").textContent(), /Leads 0 of 53 in progress in all projects/, "R8: this project's agents against its own limit, and the running agents of every project");
  assert.equal(await page.locator("button.signal").textContent(), "1 other project needs you", "sample-app asks too; the archived and the older project never count");
  await page.locator("a[href='#tasks']").click();
  await until(() => hash(page), "#tasks?project=garden-log-aaaaaa");
  await until(() => taskBooks(page), ["sample/garden-log-aaaaaa"]);
  await picker(page).click();
  assert.deepEqual(await page.locator(".pick-menu > ul a b").allTextContents(), ["garden-log", "sample-app"], "projects that need you first; the folded lists are apart");
  assert.deepEqual(await page.locator(".pick-menu summary").allTextContents(), ["Older · 1 project no work for 30 days", "Archived · 1 project put away by you"]);
  await page.locator(".pick-menu summary", { hasText: "Older" }).click();
  assert.match(await page.locator('.pick-menu a[data-project="old-notes-bbbbbb"]').textContent(), /^old-notes40 days ago · 1 open$/);
  await page.locator(".pick-menu summary", { hasText: "Archived" }).click();
  await page.locator('.pick-menu a[data-project="put-away-cccccc"]').click();
  await until(() => picker(page).textContent(), "put-awayarchived ▾");
  await until(() => taskBooks(page), ["sample/put-away-cccccc"], "an archived project's page opens with its rows");
  await page.goBack();
  await until(() => picker(page).textContent(), "garden-log ▾");
  await until(() => taskBooks(page), ["sample/garden-log-aaaaaa"]);
  await page.locator("button.signal").click();
  await page.locator('.pick-menu a[data-project="sample-app-abc123"]').click();
  await until(() => hash(page), "#overview?project=sample-app-abc123");
  await until(() => picker(page).textContent(), "sample-app ▾");
  assert.equal(await page.locator("button.signal").textContent(), "1 other project needs you", "now garden-log is the other one");
  assert.deepEqual(problems, []);
});

test("T1135 R2: the board link keeps a valid project in the address and drops the pairing key; a name that is not a logbook folder opens the last project", async t => {
  const { page, base } = await open(t, { edit: fourProjects, path: "/app/#pair=sample-code&project=old-notes-bbbbbb" });
  await until(() => hash(page), "#?project=old-notes-bbbbbb");
  await page.locator("main h1", { hasText: "old-notes" }).waitFor();
  await page.locator("a[href='#tasks']").click();
  await until(() => picker(page).textContent(), "old-notes ▾");
  for (const name of ["..%2Fevil", "OLD-NOTES-BBBBBB", "old-notes", "javascript:alert(1)"]) {
    await page.goto(`${base}/app/#tasks?project=${name}`);
    await until(() => hash(page), "#tasks?project=old-notes-bbbbbb");
    await until(() => picker(page).textContent(), "old-notes ▾");
  }
  await page.goto("about:blank");
  await page.goto(`${base}/app/#pair=sample-code&project=../evil`);
  await until(() => hash(page), "");
  await page.locator("main [data-level=all] [data-rung]").waitFor();
  await page.locator("a[href='#tasks']").click();
  await until(() => picker(page).textContent(), "old-notes ▾");
});

test("T1135 F-T1135-12: a link to a project that the board does not show opens another project with a short notice; the next page has no notice", async t => {
  const { page, base } = await open(t, { edit: fourProjects, path: "/app/#overview?project=garden-log-aaaaaa" });
  await until(() => picker(page).textContent(), "garden-log ▾");
  const notice = page.locator("main .banner[role=status]");
  assert.equal(await notice.count(), 0, "a known project gives no notice");
  await page.goto("about:blank");
  await page.goto(`${base}/app/#pair=sample-code&project=gone-away-dddddd`);
  await until(() => hash(page), "#?project=gone-away-dddddd");
  await page.locator("main h1", { hasText: "This project is not on the board" }).waitFor();
  await page.goto(`${base}/app/#tasks?project=gone-away-dddddd`);
  await until(() => notice.textContent(), "This board shows no project gone-away-dddddd, so it opened garden-log.");
  await page.locator("a[href='#agents']").first().click();
  await until(() => hash(page), "#agents?project=garden-log-aaaaaa");
  assert.equal(await notice.count(), 0);
});

test("T1135 F-T1135-6: Esc closes the project picker and the signal, and the focus goes back to the button that opened it", async t => {
  const { page } = await open(t, { edit: fourProjects, path: "/app/#overview?project=garden-log-aaaaaa" });
  await until(() => picker(page).textContent(), "garden-log ▾");
  for (const button of [picker(page), page.locator("button.signal")]) {
    await button.click();
    await page.locator(".pick-menu a").first().focus();
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".pick-menu").count(), 0);
    assert.equal(await button.evaluate(element => element === document.activeElement), true, await button.textContent());
  }
});

test("T1138: Stats in the left column shows all projects or one, with a table for each chart, in AA contrast, and changes no other page", async t => {
  const { page, problems } = await open(t, { edit: fourProjects });
  await page.locator(".nav a", { hasText: "Stats" }).click();
  await page.locator(".chart").first().waitFor();
  const pick = page.getByLabel("Show");
  assert.deepEqual(await pick.locator("option").allTextContents(), ["All projects", "garden-log", "sample-app", "old-notes", "put-away (archived)"], "every project in the picker's order, archived ones marked");
  const tiles = async () => Object.fromEntries((await page.locator(".stat-tiles .kpi").evaluateAll(items => items.map(item => [item.querySelector(".l").textContent, item.querySelector(".n").textContent]))));
  const all = await tiles();
  assert.equal(all["open tasks"], "19", "6 open tasks in each of 3 copies of the sample, and 1 in old-notes");
  assert.deepEqual([all["money spent"], all["your own time"]], ["not recorded yet", "not recorded yet"]);
  assert.equal(await page.locator(".chart").count(), 9, "T1376: with the chart of logbook disk use by project");
  assert.match(await page.locator("table.sr").first().textContent(), /^Merged pull requests per week\. .*week of /, "a screen reader gets each chart as a table");
  await pick.selectOption({ label: "old-notes" });
  await until(() => hash(page).then(text => new URLSearchParams(text.split("?")[1]).get("show")), "old-notes-bbbbbb");
  await until(() => tiles().then(item => item["open tasks"]), "1");
  assert.equal(await page.locator(".chart").count(), 5, "one project has no by-project charts");
  for (const theme of ["dark", "light"]) {
    if (theme === "light") await page.getByRole("button", { name: "Switch to the light theme" }).click();
    assert.deepEqual((await page.evaluate(measureContrast)).filter(item => item.ratio < item.need), [], `${theme}: every text meets AA`);
  }
  await page.locator(".nav a", { hasText: "Tasks" }).click();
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
  await opened.page.locator(".nav a", { hasText: "Stats" }).click();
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
  assert.match(await page.locator("header.top").textContent(), /Not updated since/, "the top bar still says that the board shows its last good copy");
  chmodSync(join(project, "runs.tsv"), 0o644);
  assert.deepEqual(problems, []);
});

test("F-T1168-8: a board that only reads says so once on the Overview, and gives each piece of advice once", async t => {
  const { page } = await open(t, { viewport: { width: 390, height: 900 } });
  const body = await page.locator("body").innerText(), count = pattern => body.match(pattern)?.length ?? 0;
  assert.equal(count(/only reads/g), 1, "one read-only note");
  assert.equal(count(/stop (?:this|the) board/gi), 1, "one way to stop the board: ask the chief");
  assert.equal(count(/the chief's chat/g), 1, "one place to answer: the chief's chat");
  assert.equal(await page.locator(`section[aria-labelledby="needs-h"] .card-h .hint`).textContent(), "Oldest first", "no pairing advice on a board that cannot pair");
});

test("F-T1186-3, F-T1186-5, F-T1186-4: the Overview renders its Pick-ups list; the stopped chief's card and Sessions row say where its work went, with a date for an older pick-up", async t => {
  const dir = mkdtempSync(join(tmpdir(), "sage-board-app-pickups-")), shared = join(dir, "shared"), checkout = join(dir, "app"), now = Date.now(), at = h => new Date(now - h * 3_600_000).toISOString();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(checkout, ".git"), { recursive: true });
  const project = writeAppLogbook(shared, new Date(now).toISOString()), picked = at(13);
  writeFileSync(join(shared, "bindings.tsv"), `root\tfolder\tcommits\tat\n${checkout}\tsample-app-abc123\t${"a".repeat(40)}\t2026-10-01T00:00:00Z\n`);
  writeFileSync(join(project, "chiefs.tsv"), `id\tprovider\tnative\tat\nC1\tclaude\tsession-a\t${at(48)}\nC3\tclaude\tsession-c\t${at(48)}\n`);
  mkdirSync(join(project, "live"));
  writeFileSync(join(project, "live", "C1.json"), JSON.stringify({ provider: "claude", at: at(14), sageMode: true, ended: { at: at(14), reason: "prompt_input_exit" } }));
  const handover = { from: "C1", to: "C3", fromProvider: "claude", toProvider: "claude", reason: "ended", since: at(14), tasks: ["T2", "T3"], lost: ["R2"], queued: [], gates: ["G5"] };
  const decisions = join(project, "decisions.tsv"), [head, ...lines] = readFileSync(decisions, "utf8").trim().split("\n");
  writeFileSync(decisions, [`${head}\thandover`, ...lines.map(line => `${line}\t`), [picked, "", "pick-up from C1 to C3", "pick-up", JSON.stringify(handover)].join("\t")].join("\n") + "\n");
  const server = quietBoard({ sources: [{ id: "shared", path: shared, label: "Shared" }], port: await boardCommandPort(), app: APP });
  const { port } = await server.start(), context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await server.ready();
  t.after(async () => { await context.close(); await server.close(); });
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${port}/app/#overview`);
  await page.getByRole("heading", { name: "Pick-ups" }).waitFor();
  const list = await texts(page.locator(".counts [data-pickup]"));
  assert.equal(list.length, 1, "F-T1186-3: one pick-up, one row");
  assert.match(list[0], / · Claude · C3 picked up 2 tasks and 1 question: 2 tasks and 1 question from Claude · C1 · 1 run lost: R2$/, "F-T1186-3");
  const card = await page.locator('[data-stopped] .meta').first().textContent();
  assert.doesNotMatch(card, /nothing moves on its own/, "F-T1186-5");
  assert.match(card, /its work passed on to C3 at /, "F-T1186-5");
  const row = await page.locator(".sessions li", { hasText: "C1" }).first().textContent();
  assert.match(row, /passed on to C3 at [^·]*[A-Z][a-z]{2}[^·]*\d{2}:\d{2}/, `F-T1186-4: a pick-up 13 h old shows its date: ${row}`);
});
