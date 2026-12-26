import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { requireBrowser } from "./browser-prerequisite.mjs";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { startLink } from "../packages/sage-board/access.mjs";
import { loadBoardApp } from "../packages/sage-board/server.mjs";
import { writeTasksLogbook } from "./fixtures/board-app.mjs";
import { quietBoard } from "./fixtures/quiet-board.mjs";
import { boardCommandPort } from "./fixtures/board-port.mjs";

const chromium = requireBrowser();
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APP = loadBoardApp(join(ROOT, "plugins/sage/board/app"));
const SHOTS = process.env.BOARD_SHOTS_DIR ?? null;
const KEY = id => `shared/sample-app-abc123/${id}`;
const taskPage = id => `/app/#task?key=${encodeURIComponent(KEY(id))}`;
const HOUR = 3_600_000;
const toNoon = 12 - new Date().getUTCHours(), ZONE_AT_NOON = `Etc/GMT${toNoon > 0 ? "-" : "+"}${Math.abs(toNoon)}`;
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

function addRows(dir, table, rows) {
  const columns = readFileSync(join(dir, `${table}.tsv`), "utf8").split("\n")[0].split("\t");
  appendFileSync(join(dir, `${table}.tsv`), rows.map(row => columns.map(column => row[column] ?? "").join("\t")).join("\n") + "\n");
}

async function board(t, { empty = false, judge = null } = {}) {
  const dir = tempDir("sage-board-walkthrough-"), saved = process.env.SAGE_WORKTREES, now = new Date().toISOString();
  const at = hours => new Date(Date.parse(now) - hours * HOUR).toISOString();
  process.env.SAGE_WORKTREES = join(dir, "worktrees");
  mkdirSync(join(dir, "logbooks"), { recursive: true });
  let logbook = null;
  if (!empty) {
    logbook = writeTasksLogbook(join(dir, "logbooks"), join(dir, "worktrees"), now, { agents: true, about: true, prs: true, documents: true });
    addRows(logbook, "tasks", [{ id: "T90", title: "Sample stopped task", size: "small", route: "build,code-review,qa", state: "abandoned", priority: "P2", chief: "C1" }]);
    addRows(logbook, "runs", [
      { id: "R90", task: "T90", role: "implementer", round: "0", status: "done", started: at(30), ended: at(29), chief: "C1" },
      { id: "R91", task: "T90", role: "code-reviewer", round: "0", status: "running", started: at(28), chief: "C1" },
      { id: "R92", task: "T20", role: "lead", round: "0", status: "done", started: at(60), ended: at(51), chief: "C1" },
    ]);
    addRows(logbook, "decisions", [{ at: at(20), task: "T90", decision: "state abandoned", why: "sample" }]);
    mkdirSync(join(logbook, "for-users"));
    writeFileSync(join(logbook, "for-users", "T1.md"), "- Each install gets the same files.\n- The lock file stays as it is.\n");
    writeFileSync(join(logbook, "reports", "R92.md"), "STATUS done\nRESULT ready. Sign-in shows one clear message when a session ends.\n");
    if (judge) addRows(logbook, "runs", [{ id: "R52", task: "T11", role: "arena-judge", round: "0", status: "done", started: at(2), ended: at(1), chief: "C2" }]);
    if (judge === "report") writeFileSync(join(logbook, "reports", "R52.md"), "STATUS done\nRESULT base A, with one graft from B.\n");
  }
  const stateDir = join(dir, "state"), stops = [];
  mkdirSync(stateDir);
  const server = quietBoard({ sources: [{ id: "shared", path: join(dir, "logbooks"), label: "Shared" }], port: await boardCommandPort(), app: APP, stateDir, pairCommand: "node /sample/board/cli.mjs board --pair", onStop: () => { stops.push(Date.now()); } });
  const { port } = await server.start();
  await server.ready();
  t.after(async () => { await server.close(); if (saved === undefined) delete process.env.SAGE_WORKTREES; else process.env.SAGE_WORKTREES = saved; rmSync(dir, { recursive: true, force: true }); });
  return { base: `http://127.0.0.1:${port}`, stateDir, stops, logbook };
}

async function open(t, w, path, { width = 1440, height = 900 } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: "dark", timezoneId: ZONE_AT_NOON, reducedMotion: "reduce" });
  t.after(() => context.close());
  const problems = [];
  await context.route("**/*", route => route.request().url().startsWith(`${w.base}/`) ? route.continue() : route.abort());
  const page = await context.newPage();
  page.on("pageerror", error => problems.push(String(error)));
  await page.goto(`${w.base}${path}`);
  await page.locator("main h1").first().waitFor();
  return { page, problems };
}
const shoot = async (page, name) => { if (!SHOTS) return; mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: join(SHOTS, name) }); };
const rowIds = page => page.locator("a.row[data-task]").evaluateAll(list => list.map(row => row.dataset.task.split("/").pop()));

test("T1126 S5: a saved link to the tasks merged since a time shows only them, newest first", async t => {
  const w = await board(t), { page, problems } = await open(t, w, `/app/#tasks?since=${encodeURIComponent(new Date(Date.now() - 24 * HOUR).toISOString())}&sort=newest`);
  await page.locator(".focus-note").waitFor();
  assert.deepEqual(await rowIds(page), ["T1", "T9"], "T1 merged 2 h ago and T9 3 h ago; T21 (30 h) and T20 (50 h) are older than the last 24 hours");
  assert.match(await page.locator(".focus-note").textContent(), /^Merged since .+ 2 tasks · newest first Show all tasks$/);
  assert.equal(await page.getByRole("button", { name: "Newest first" }).getAttribute("aria-pressed"), "true");
  await page.getByRole("link", { name: "Show all tasks" }).click();
  await page.waitForFunction(() => !document.querySelector(".focus-note"));
  const all = await rowIds(page);
  assert.ok(all.length > 2 && !all.includes("T1"), `every open task shows again, and the ended ones fold: ${all.join(" ")}`);
  await page.getByRole("button", { name: "Priority first" }).click();
  await page.waitForFunction(() => !location.hash.includes("sort="));
  assert.deepEqual(problems, []);
});

test("T1126 S17, S18: Work opens at its top; a saved link to a milestone's tasks shows only its tasks, and Show all tasks shows the rest again", async t => {
  const w = await board(t), { page, problems } = await open(t, w, "/app/#agents", { height: 500 });
  await page.locator(".acard").first().waitFor();
  await page.evaluate(() => scrollTo(0, 400));
  await page.locator(".nav a[data-bar=work]").click();
  await page.locator("section.group").first().waitFor();
  assert.equal(await page.evaluate(() => scrollY), 0, "S18: a new page opens at its top");
  const groups = await page.locator("section.group").count();
  assert.ok(groups > 1, "Work shows every group");
  await page.goto(`${w.base}/app/#tasks?milestone=${encodeURIComponent(KEY("M1"))}`);
  await page.locator(".focus-note").waitFor();
  assert.deepEqual(await page.locator("section.group h2").allTextContents(), ["Milestone 1: Board redesign"], "S17: only the milestone's own tasks");
  await page.getByRole("link", { name: "Show all tasks" }).click();
  await page.waitForFunction(count => document.querySelectorAll("section.group").length === count, groups);
  assert.deepEqual(problems, []);
});

test("T1126 S15, S12: the tabs sit under the title with About first; a merged task shows what changed for you, from its source", async t => {
  const w = await board(t);
  for (const width of [1440, 390]) {
    const { page, problems } = await open(t, w, taskPage("T3"), { width, height: 844 });
    await page.locator(".about-card").waitFor();
    assert.deepEqual(await page.getByRole("tab").allTextContents(), ["About", "Artifacts 14", "Log 14", "Decisions 1"]);
    assert.equal(await page.getByRole("tab", { name: "About" }).getAttribute("aria-selected"), "true");
    const tabs = (await page.locator('[role="tablist"]').boundingBox()).y;
    assert.ok(tabs < (width < 760 ? 700 : 422), `${width} px: the tabs start at ${tabs} px, before About's parts`);
    assert.equal(await page.locator(".about-s h3", { hasText: "What changed for you" }).count(), 0, "an open task has no What changed part");
    await shoot(page, `S15-task-${width}.png`);
    assert.deepEqual(problems, []);
  }
  const parts = async (id, title) => {
    const { page } = await open(t, w, taskPage(id));
    await page.locator(".taskpage h1", { hasText: title }).waitFor();
    const part = page.locator(".about-s").first();
    assert.equal(await part.locator("h3").textContent(), "What changed for you", `${id}: the first part of About`);
    return { page, items: await part.locator("li").allTextContents(), from: await part.locator("p.faint").textContent() };
  };
  const pr = await parts("T1", "Sample pinned bundle");
  assert.deepEqual(pr.items, ["Each install gets the same files.", "The lock file stays as it is."]);
  assert.equal(pr.from, `From its pull request's description, part "What changes for users".`);
  await shoot(pr.page, "S12-merged-pr-1440.png");
  const lead = await parts("T20", "Sample sign-in screen");
  assert.deepEqual(lead.items, ["ready. Sign-in shows one clear message when a session ends."]);
  assert.equal(lead.from, `From the lead's report (RESULT of R92). The logbook kept no "What changes for users" part of its pull request.`);
  const none = await parts("T21", "Sample passkeys");
  assert.deepEqual(none.items, []);
  assert.equal(none.from, `The board has no text for this change: the logbook kept no "What changes for users" part of its pull request, and the lead kept no report.`);
});

test("T1126 S21: a stopped task shows no step as now", async t => {
  const w = await board(t), { page, problems } = await open(t, w, taskPage("T90"));
  await page.locator(".trail").waitFor();
  assert.deepEqual(await page.locator(".trail li").evaluateAll(list => list.map(step => step.textContent)), ["build (not started)", "reviews (not started)", "QA (not started)"]);
  assert.match(await page.locator(".about-s p.now").first().textContent(), /^Stopped:/);
  assert.deepEqual(problems, []);
});

test("T1126 S22: the pairing line under the answers covers no answer", async t => {
  const w = await board(t);
  for (const [width, height] of [[1440, 700], [390, 844]]) {
    const { page, problems } = await open(t, w, `/app/#question?key=${encodeURIComponent(KEY("G4"))}`, { width, height });
    await page.locator(".send .pair").waitFor();
    for (const y of [0, 300, 600]) {
      await page.evaluate(y => scrollTo(0, y), y);
      const covered = await page.evaluate(() => {
        const send = document.querySelector(".send").getBoundingClientRect();
        return [...document.querySelectorAll(".answer")].filter(answer => { const box = answer.getBoundingClientRect(); return box.bottom > send.top && box.top < send.bottom && box.top < innerHeight; }).length;
      });
      assert.equal(covered, 0, `${width} px, scrolled ${y} px: no answer under the pairing line`);
    }
    await page.evaluate(() => scrollTo(0, 0));
    await shoot(page, `S22-question-${width}.png`);
    assert.deepEqual(problems, []);
  }
});

test("T1376: on Results the stop question draws above every card, in light and dark, and the tiles show the logbook disk use and the repair share", async t => {
  const w = await board(t);
  for (const theme of ["dark", "light"]) {
    const { page, problems } = await open(t, w, `/app/#pair=${startLink(w.stateDir)}`), dialog = page.getByRole("dialog");
    await page.getByText(/^This browser is paired\./).waitFor();
    await page.goto(`${w.base}/app/#stats`);
    await page.locator(".stat-tiles").waitFor();
    const tile = label => page.locator(".stat-tiles .kpi", { has: page.locator(".l", { hasText: new RegExp(`^${label}$`) }) });
    assert.match(await tile("logbook disk use").locator(".n").textContent(), /^\d+(\.\d)? (kB|MB)$/, "the sample logbook takes some disk");
    assert.match(await tile("logbook disk use").locator(".h").textContent(), /^1 logbook on this Mac, /);
    assert.match(await tile("needed a repair").locator(".h").textContent(), /A round is one repair of review or QA findings/);
    await page.getByRole("button", { name: "Board menu" }).click();
    if (theme === "light") await page.getByRole("button", { name: /^Light or dark/ }).click();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), theme);
    await page.getByRole("button", { name: /^Stop the board/ }).click();
    await page.getByRole("heading", { name: "Stop the board?" }).waitFor();
    await shoot(page, `T1376-stop-over-stats-${theme}.png`);
    const hits = await page.evaluate(() => [...document.querySelectorAll("main .kpi, main .chart")].map(card => {
      const box = card.getBoundingClientRect(), x = box.x + box.width / 2, y = box.y + 8;
      return y < innerHeight ? card.contains(document.elementFromPoint(x, y)) : null;
    }).filter(hit => hit !== null));
    assert.ok(hits.length >= 6, `the cards in view: ${hits.length}`);
    assert.deepEqual(hits.filter(Boolean), [], `${theme}: no card draws over the question and its backdrop`);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert.deepEqual(w.stops, []);
    assert.deepEqual(problems, []);
  }
});

test("T1126 F-T1126-9, F-T1126-6: on a phone a paired browser can stop the board from the menu, and the question fits the screen; a browser that only reads is told to ask the chief", async t => {
  const w = await board(t), phone = { width: 390, height: 844 };
  const ask = async page => { await page.getByRole("button", { name: "Board menu" }).click(); await page.getByRole("button", { name: /^Stop the board/ }).click(); };
  const reader = await open(t, w, "/app/", phone);
  await ask(reader.page);
  assert.equal(await reader.page.getByText("Ask the chief to stop the board.").isVisible(), true);
  const { page, problems } = await open(t, w, `/app/#pair=${startLink(w.stateDir)}`, phone), dialog = page.getByRole("dialog", { name: "Stop the board?" });
  await page.getByText(/^This browser is paired\./).waitFor();
  await ask(page);
  const box = await dialog.boundingBox();
  assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= phone.width && box.y + box.height <= phone.height, `the question fits the screen: ${JSON.stringify(box)}`);
  await shoot(page, "F9-confirm-390.png");
  await dialog.getByRole("button", { name: "Keep it open" }).click();
  await dialog.waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Board menu", "F-T1126-6: the focus returns to the button that opened the menu");
  assert.deepEqual(w.stops, []);
  await ask(page);
  await dialog.getByRole("button", { name: "Stop the board" }).click();
  await page.locator("h1", { hasText: "The board stopped" }).waitFor();
  assert.match(await page.locator(".stopped-page").textContent(), /^The board stoppedYou stopped it at \d\d:\d\d\. The chiefs and their agents keep working\.To open it again, type show board in a chief's chat\. You can close this tab\.$/);
  assert.equal(w.stops.length, 1, "the server got one stop");
  assert.deepEqual(problems, []);
});

test("T1126 F-T1126-13: one long word in a lead's RESULT wraps, and the task page does not scroll sideways", async t => {
  const w = await board(t);
  writeFileSync(join(w.logbook, "reports", "R92.md"), `STATUS done\nRESULT ${"x".repeat(6000)}\n`);
  for (const width of [1440, 390]) {
    const { page, problems } = await open(t, w, taskPage("T20"), { width, height: 844 });
    await page.locator(".changed li").waitFor();
    assert.equal((await page.locator(".changed li").textContent()).length, 6000);
    const [scroll, view] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    assert.ok(scroll <= view, `${width} px: the page is ${scroll} px wide in a ${view} px window`);
    assert.deepEqual(problems, []);
  }
});

test("T1126 F-T1126-10: the arena card links the judge's report only when the logbook keeps it", async t => {
  for (const [judge, kept] of [["none", false], ["report", true]]) {
    const w = await board(t, { judge }), { page, problems } = await open(t, w, "/app/#agents");
    const said = page.locator('section.acard.arena[aria-label="Arena of Sample sync build, T11"] .ar-res');
    await said.waitFor();
    assert.equal(await said.getByRole("link", { name: "the judge's report R52" }).count(), kept ? 1 : 0);
    assert.equal(/No report of R52/.test(await said.textContent()), !kept);
    assert.deepEqual(problems, []);
  }
});

test("T1159 F-T1159-45, F-T1159-44: a browser can pair before the first task, and a Copy that the browser blocks says so and shows the text", async t => {
  const w = await board(t, { empty: true }), { page, problems } = await open(t, w, "/app/");
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error("sample: blocked")); });
  const start = page.locator("[data-part=start]");
  await start.getByRole("button", { name: "Copy" }).click();
  assert.equal(await start.getByRole("alert").textContent(), "This browser did not let the board copy. Select this text and copy it: sage mode");
  await page.getByRole("button", { name: "Board menu" }).click();
  await page.getByRole("button", { name: /^This browser/ }).click();
  await page.getByLabel("Pairing code").waitFor();
  assert.deepEqual(problems, []);
});

test("T1159 F-T1159-13: a damaged board-seen value in the browser shows no line of an earlier visit, never Invalid Date", async t => {
  const w = await board(t), context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "dark", timezoneId: ZONE_AT_NOON });
  t.after(() => context.close());
  await context.addInitScript(() => { localStorage.setItem("board-seen", "sample garbage"); sessionStorage.setItem("board-seen", "not a time"); });
  await context.route("**/*", route => route.request().url().startsWith(`${w.base}/`) ? route.continue() : route.abort());
  const page = await context.newPage();
  await page.goto(`${w.base}/app/`);
  await page.locator("[data-part=got] li").first().waitFor();
  assert.equal(await page.locator(".seen").count(), 0);
  assert.doesNotMatch(await page.locator("main").innerText(), /Invalid|NaN/);
});

test("T1159 F-T1159-41, F-T1159-43: Back to Now from a page that a link or the bar opened returns to the same scroll place", async t => {
  const w = await board(t), { page } = await open(t, w, "/app/#now", { width: 1440, height: 420 });
  await page.locator("[data-part=got] li").first().waitFor();
  for (const [selector, opened] of [["[data-part=got] a[data-task]", ".taskpage h1"], [".nav a[data-bar=work]", "section.group"]]) {
    await page.evaluate(() => scrollTo(0, 160));
    await page.locator(selector).first().evaluate(link => link.click());
    await page.locator(opened).first().waitFor();
    assert.equal(await page.evaluate(() => scrollY), 0, "the new page opens at its top");
    await page.goBack();
    await page.locator("[data-part=got] li").first().waitFor();
    await page.waitForFunction(() => Math.abs(scrollY - 160) < 2);
  }
});

test("F-T1084-1: the walkthrough recorder stops at a frame with local text and writes no GIF; a clean run writes the GIF where it is told", async t => {
  const dir = tempDir("sage-walk-record-"), fake = join(dir, "ffmpeg"), calls = join(dir, "ffmpeg.log");
  writeFileSync(fake, `#!/usr/bin/env node\nconst fs = require("fs"), a = process.argv.slice(2);\nif (a.includes("-version")) { console.log("ffmpeg version 7.1 sample"); process.exit(0); }\nfs.appendFileSync(${JSON.stringify(calls)}, a.join(" ") + "\\n");\nfs.writeFileSync(a[a.length - 1], "GIF89a sample");\n`, { mode: 0o755 });
  const saved = Object.fromEntries(["FFMPEG", "HOME", "USER", "LOGNAME"].map(name => [name, process.env[name]]));
  t.after(() => { for (const [name, value] of Object.entries(saved)) if (value === undefined) delete process.env[name]; else process.env[name] = value; rmSync(dir, { recursive: true, force: true }); });
  Object.assign(process.env, { FFMPEG: fake, HOME: join(dir, "home"), LOGNAME: "zz" });
  const { record } = await import("./board-walkthrough.mjs");

  process.env.USER = "Sample";
  const refused = join(dir, "refused.gif");
  await assert.rejects(record({ theme: "light", out: refused, framesDir: join(dir, "refused-frames") }), /a frame shows the local text "Sample"/);
  assert.equal(existsSync(refused), false, "no GIF after the guard stops the run");
  assert.equal(existsSync(calls), false, "ffmpeg never encoded");

  process.env.USER = "nobody-on-the-board";
  const out = join(dir, "walk.gif"), frames = join(dir, "frames");
  const done = await record({ theme: "light", out, framesDir: frames });
  assert.equal(readFileSync(out, "utf8"), "GIF89a sample", "the GIF is at the out path");
  assert.equal(done.bytes, Buffer.byteLength("GIF89a sample"));
  assert.equal(done.frames, readdirSync(frames).filter(name => name.endsWith(".png")).length, "the count is the frames kept");
  assert.ok(done.frames > 100, `${done.frames} frames`);
  assert.equal(readFileSync(calls, "utf8").trim().split("\n").length, 1, "one encode");
});

test("T1185: the tour shows every board page under its own caption, with sample data, and writes the video where it is told (at 2 fps, so CI stays fast)", async t => {
  const dir = tempDir("sage-walk-tour-"), fake = join(dir, "ffmpeg"), calls = join(dir, "ffmpeg.log");
  writeFileSync(fake, `#!/usr/bin/env node\nconst fs = require("fs"), a = process.argv.slice(2);\nif (a.includes("-version")) { console.log("ffmpeg version 7.1 sample"); process.exit(0); }\nfs.appendFileSync(${JSON.stringify(calls)}, a.join(" ") + "\\n");\nfs.writeFileSync(a[a.length - 1], "sample video");\n`, { mode: 0o755 });
  const saved = Object.fromEntries(["FFMPEG", "HOME", "USER", "LOGNAME"].map(name => [name, process.env[name]]));
  t.after(() => { for (const [name, value] of Object.entries(saved)) if (value === undefined) delete process.env[name]; else process.env[name] = value; rmSync(dir, { recursive: true, force: true }); });
  Object.assign(process.env, { FFMPEG: fake, HOME: join(dir, "home"), USER: "nobody-on-the-board", LOGNAME: "zz" });
  const { record } = await import("./board-walkthrough.mjs");

  const out = join(dir, "tour.mp4"), done = await record({ tour: true, fps: 2, out, framesDir: join(dir, "frames") });
  assert.equal(readFileSync(out, "utf8"), "sample video", "the video is at the out path");
  assert.equal(readFileSync(calls, "utf8").trim().split("\n").length, 1, "one encode");
  const pages = { Now: "Now", "Needs you": "Now", Work: "Work", "A task": "", Agents: "Agents", "Pull requests": "Work", Results: "Results", Archive: "Results" };
  assert.deepEqual([...new Set(done.scenes.map(scene => scene.caption))], Object.keys(pages), "each page has its caption, in the order of the tour");
  for (const [caption, heading] of Object.entries(pages)) assert.ok(done.scenes.some(scene => scene.caption === caption && scene.heading.startsWith(heading)), `${caption}: the page ${heading} shows under its caption`);
  assert.ok(done.scenes.some(scene => scene.caption === "Archive" && /^Sample notes/.test(scene.project)), "Archive: the tour opens the archived sample project");
  assert.ok(done.seconds >= 30, `${done.seconds} s: a full tour, longer than the short GIF`);
});
