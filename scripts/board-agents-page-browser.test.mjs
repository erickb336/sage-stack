import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { requireBrowser } from "./browser-prerequisite.mjs";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadBoardApp } from "../packages/sage-board/server.mjs";
import { writeTasksLogbook } from "./fixtures/board-app.mjs";
import { quietBoard } from "./fixtures/quiet-board.mjs";
import { boardCommandPort } from "./fixtures/board-port.mjs";

const chromium = requireBrowser();
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APP = loadBoardApp(join(ROOT, "plugins/sage/board/app"));
const SHOTS = process.env.BOARD_SHOTS_DIR ?? null;
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function open(t, options = {}, { path = "/app/#overview", theme = "dark", width = 1440, failed = [], twin = false, limits = null, motion = "reduce" } = {}) {
  const dir = tempDir("sage-board-agents-page-"), saved = process.env.SAGE_WORKTREES, now = Date.now();
  process.env.SAGE_WORKTREES = join(dir, "worktrees");
  const logbook = writeTasksLogbook(join(dir, "logbooks"), join(dir, "worktrees"), new Date(now).toISOString(), { agents: true, chiefCases: true, ...options });
  const at = minutes => new Date(now - minutes * 60_000).toISOString(), columns = readFileSync(join(logbook, "runs.tsv"), "utf8").split("\n")[0].split("\t");
  appendFileSync(join(logbook, "runs.tsv"), failed.map(([id, task, role, chief, started, ended]) => {
    const row = { id, task, role, chief, round: "0", status: "failed", started: at(started), ended: at(ended) };
    return `${columns.map(column => row[column] ?? "").join("\t")}\n`;
  }).join(""));
  if (existsSync(join(logbook, "config.json"))) writeFileSync(join(logbook, "..", "config.json"), JSON.stringify({ max_agents: JSON.parse(readFileSync(join(logbook, "config.json"), "utf8")).max_agents, ...limits }));
  if (twin) {
    const other = join(dir, "logbooks", "other-app-def456");
    cpSync(writeTasksLogbook(join(dir, "other"), join(dir, "worktrees2"), new Date(now).toISOString(), { agents: true, chiefCases: true }), other, { recursive: true });
    writeFileSync(join(other, "tasks.tsv"), readFileSync(join(other, "tasks.tsv"), "utf8").replace("Sample stopped chief", "Task of the other logbook"));
    for (const book of [logbook, other]) writeFileSync(join(book, "config.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(book, "config.json"), "utf8")), name: "twin" }));
  }
  const server = quietBoard({ sources: [{ id: "shared", path: join(dir, "logbooks"), label: "Shared" }], port: await boardCommandPort(), app: APP });
  const { port } = await server.start();
  await server.ready();
  const base = `http://127.0.0.1:${port}`;
  const context = await browser.newContext({ viewport: { width, height: 1000 }, colorScheme: theme, reducedMotion: motion });
  t.after(async () => { await context.close(); await server.close(); if (saved === undefined) delete process.env.SAGE_WORKTREES; else process.env.SAGE_WORKTREES = saved; rmSync(dir, { recursive: true, force: true }); });
  const requests = [], problems = [];
  await context.route("**/*", route => { requests.push(route.request().url()); return route.request().url().startsWith(`${base}/`) ? route.continue() : route.abort(); });
  const page = await context.newPage();
  page.on("pageerror", error => problems.push(String(error)));
  page.on("console", message => { if (message.type() === "error" || /Content Security Policy|Refused to/.test(message.text())) problems.push(message.text()); });
  if (theme === "light") await page.addInitScript(() => localStorage.setItem("board-theme", "light"));
  await page.goto(`${base}${path}`);
  await page.locator("main h1").waitFor();
  return { page, base, requests, problems };
}

const KEY = id => `shared/sample-app-abc123/${id}`;
const shoot = async (page, name) => { if (!SHOTS) return; mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: join(SHOTS, name), fullPage: true }); };
const box = (page, chief) => page.locator(`section.chief-box[data-chief="${KEY(chief)}"]`);

test("T1062: J4 is one click from Now: Agents in the bar opens the Agents page, with each chief, its leads and helpers, and the queue", async t => {
  const { page, base, requests, problems } = await open(t);
  await page.locator(".nav [data-bar=agents]").click();
  await page.locator("main h1", { hasText: "Agents" }).waitFor();
  assert.deepEqual(await page.locator(".agents-kpis .kpi").allTextContents(), ["agents in progress on this Mac7 of 20", "waiting3", "! with a problem flag2"], "T1224: the 2 failed runs; the Codex runs R30 and R6 say Codex: activity unknown, which is not a problem");
  assert.deepEqual(await page.locator("section.chief-box h2").allTextContents(), ["Claude · C1", "Codex · C2", "Claude · C3"], "every chief, Claude and Codex alike");
  assert.deepEqual(await box(page, "C1").locator(".acard-h .sub .mono").allTextContents(), ["lead · R25", "lead · R20"], "the oldest lead first");
  const r20 = box(page, "C1").locator("section.acard", { has: page.locator('[data-run="R20"]') });
  assert.deepEqual(await r20.locator("a.ag .r1").allTextContents(), ["code-reviewerR22", "security-reviewerR23"], "a lead's running helpers; the ended one is collapsed");
  assert.match(await r20.locator(".acard-f").textContent(), /^Lead's own work: 1 h 1\d min · opus2 in progress · 1 waiting · 4 helpers$/);
  assert.match(await r20.locator(".acard-h").textContent(), /^Sample chief recordslead · R20 in progress · Build1 h 1\d min2\.4 M weighted · with helpersAbout ›$/, "the tokens of the lead and its helpers: R21 has 2.4 M weighted");
  assert.equal(await r20.locator("button.more-ended").textContent(), "Show 1 ended helper");
  await r20.getByRole("button", { name: "Show 1 ended helper" }).click();
  assert.match(await r20.locator("a.ag.ended").textContent(), /^✓implementerR21done38 min · 2\.4 M weightedsonnet$/);
  assert.deepEqual(await box(page, "C2").locator(".acard.own a.ag .r1").allTextContents(), ["designerR31"], "a chief's own run with no lead");
  assert.deepEqual(await box(page, "C1").locator(".queue a.ag").evaluateAll(rows => rows.map(row => row.dataset.run + " " + row.querySelector(".mdl").textContent.split(" · ")[1])), ["R24 1st in line", "R33 3rd in line"]);
  assert.match(await box(page, "C2").locator(".queue a.ag").textContent(), /^leadT30 · R32waiting · 2nd in the queuewaits 1 minT30 · Sample crash reportsqueued \d\d:\d\d · 2nd in line$/);
  assert.match(await box(page, "C3").textContent(), /stopped0 leads · 0 in progressNo agent is running\. Last event \d\d:\d\d: the heartbeat stopped\. Any free session can take its tasks\.It owns T70 · Sample stopped chief\./, "a stopped chief shows as stopped, with its tasks");
  assert.equal(await box(page, "C3").getByRole("button").count(), 0, "the page only reads: no write action");
  assert.equal(await page.locator(".timeline .lane-group").count(), 2, "a lane group for each chief with agents");
  assert.deepEqual(await page.locator(".timeline .lane-group").first().locator(".lane-l").evaluateAll(lanes => lanes.map(lane => lane.textContent)),
    ["lead R25", "implementer R26", "ux-reviewer R27", "lead R20", "implementer R21", "code-reviewer R22", "security-reviewer R23", "qa R24", "implementer R33"]);
  assert.equal(await page.locator(".timeline .lbar.queued").count() - 1, 3, "a dashed bar for each queued run, and one in the legend");
  assert.deepEqual(await page.locator(".timeline .legend li").allTextContents(), ["in progress", "done", "needs you, or in progress · Look at it", "stopped · failed, or in progress · Stopped without a report", "waiting"], "F-T1096-7, T1224: the legend uses the table's words and the flag's colours");
  await shoot(page, "agents-dark.png");
  assert.deepEqual(requests.filter(url => !url.startsWith(`${base}/`)), [], "no request outside 127.0.0.1");
  assert.deepEqual(problems, [], "no script error and no CSP refusal");
});

test("T1083: a click on an agent opens its task beside the page, and Back returns to the agent", async t => {
  const { page, problems } = await open(t, {}, { path: "/app/#agents" });
  await page.locator('a.ag[data-run="R31"]').click();
  await page.locator(".side h2", { hasText: "Sample sync build" }).waitFor();
  assert.match(page.url(), /#agents\?open=shared%2Fsample-app-abc123%2FT11$/);
  await page.goBack();
  await page.locator(".side").waitFor({ state: "detached" });
  await page.waitForFunction(() => document.activeElement?.dataset.run === "R31");
  assert.deepEqual(problems, []);
});

test("T1099 (F-T1099-27): a count over its limit says over the limit, not at the limit", async t => {
  const { page, problems } = await open(t, {}, { path: "/app/#agents", limits: { max_agents: 5 } });
  assert.deepEqual(await page.locator(".agents-kpis .kpi.full .l").allTextContents(), ["agents in progress on this Mac · over the limit", "waiting"]);
  assert.deepEqual(problems, []);
});

test("T1062: at the limit the counts turn amber, and the chief filter hides other chiefs' agents but keeps the counts whole", async t => {
  const { page, problems } = await open(t, { atLimit: true }, { path: "/app/#agents?project=sample-app-abc123" });
  assert.deepEqual(await page.locator(".agents-kpis .kpi.full .l").allTextContents(), ["agents in progress on this Mac · at the limit", "waiting"]);
  await shoot(page, "agents-at-limit-dark.png");
  await page.locator('button.chip[data-chief="shared/sample-app-abc123/C2"]').click();
  assert.deepEqual(await page.locator("section.chief-box h2").allTextContents(), ["Codex · C2"]);
  assert.equal(await page.locator(".agents-kpis .kpi").first().textContent(), "agents in progress on this Mac · at the limit7 of 7", "the limit is shared, so the counts stay whole");
  assert.deepEqual(problems, []);
});

test("T1592: with a limit above 30 seats, the Seats bar paints the share of the seats in use", async t => {
  for (const theme of ["dark", "light"]) {
    const { page } = await open(t, {}, { path: "/app/#agents", theme, limits: { max_agents: 40 } });
    const bar = page.locator(".seat-bar"), painted = await bar.screenshot();
    await bar.locator("span").evaluate(fill => { fill.style.visibility = "hidden"; });
    assert.ok(!painted.equals(await bar.screenshot()), `the ${theme} fill shows on the card`);
  }
});

test("T1062: the keyboard reaches each row of the Agents page in order", async t => {
  const { page } = await open(t, {}, { path: "/app/#agents", width: 1024 });
  await page.locator(".nav [data-bar=agents]").focus();
  const seen = [];
  for (let i = 0; i < 60 && seen.length < 4; i++) {
    await page.keyboard.press("Tab");
    const run = await page.evaluate(() => document.activeElement?.dataset.run ?? null);
    if (run) seen.push(run);
  }
  assert.deepEqual(seen, ["R25", "R27", "R20", "R22"], "Tab moves through the lead cards and their rows in reading order");
  assert.equal(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), "solid", "the focus ring shows");
});

test("T1062 F-T1062-8, F-T1062-14, F-T1062-17, F-T1062-18, F-T1062-19: every counted agent is a row, the queue text never overlaps, and the long lists say what they hide", async t => {
  for (const [theme, width] of [["dark", 1440], ["light", 1440], ["dark", 1024]]) {
    const { page, problems } = await open(t, { agentEdges: true }, { path: "/app/#agents", theme, width });
    await page.locator(".chief-box").first().waitFor();
    const r20 = box(page, "C1").locator("section.acard", { has: page.locator('[data-run="R20"]') });
    assert.equal(await r20.locator('a.ag[data-run="R36"]').count(), 1, "a running helper with no chief shows under its lead");
    const rows = await page.locator("main [data-run]").evaluateAll(links => links.map(link => link.dataset.run));
    const running = await page.locator("main [data-run]").evaluateAll(links => links.filter(link => /\b(running|look)\b/.test((link.closest(".acard-h") ?? link).querySelector(".badge").className)).map(link => link.dataset.run));
    assert.equal(new Set(running).size, Number((await page.locator('.agents-kpis .kpi[data-count="agents"] .n').textContent()).split(" ")[0]), "each running agent that the counts name is a row");
    assert.ok(["R34", "R35"].every(id => rows.includes(id)), "a pe run and a run of the lead's second show as the chief's own runs");
    assert.match(await r20.locator("button.more-ended").textContent(), /^Show the last 20 of 1,300 ended helpers$/);
    assert.match(await page.locator('a.ag[data-run="R38"]').textContent(), /^!qaR38stopped · failed.*no agent started within 10 minutes of its admission/, "a failed run shows its reason");
    assert.match(await box(page, "C3").locator(".stopped-note").textContent(), /^No run of this chief shows activity, although the logbook lists the runs below\. Last event/, "a stopped chief with listed runs does not say it has none");
    const overlaps = await page.locator(".queue").evaluateAll(queues => queues.flatMap(queue => {
      const edge = queue.getBoundingClientRect();
      return [...queue.querySelectorAll("a.ag")].flatMap(row => {
        const parts = [...row.children].map(part => { const text = document.createRange(); text.selectNodeContents(part); return text.getBoundingClientRect(); });
        return parts.flatMap((a, i) => [
          ...(a.left < edge.left || a.right > edge.right - 8 ? [`${row.dataset.run} part ${i} leaves the queue box`] : []),
          ...parts.slice(i + 1).filter(b => a.right > b.left && b.right > a.left && a.bottom > b.top && b.bottom > a.top).map(() => `${row.dataset.run} part ${i} overlaps`),
        ]);
      });
    }));
    assert.deepEqual(overlaps, [], `${theme} ${width}: queued rows keep their text apart and inside the queue`);
    assert.match(await page.locator('.queue a.ag[data-run="R37"]').textContent(), /waits 8 h 45 min/);
    if (width === 1440) await shoot(page, `agents-round1-${theme}.png`);
    assert.deepEqual(problems, []);
  }
});

test("F-T1062-42, T1098 (R4165-1), T1135: two logbooks with one display name and the same chief ids: a stopped chief lists only its own logbook's tasks, on its project's Agents page", async t => {
  const { page, problems } = await open(t, {}, { path: "/app/#agents?project=sample-app-abc123", twin: true });
  const owns = chief => page.locator(`section.chief-box.stopped[data-chief="${chief}"] .stopped-note a`).evaluateAll(links => links.map(link => `${link.textContent} ${link.dataset.task}`));
  await page.locator(`section.chief-box.stopped[data-chief="${KEY("C3")}"]`).waitFor();
  assert.deepEqual(await owns(KEY("C3")), [`T70 · Sample stopped chief ${KEY("T70")}`], "C3 of the first logbook owns only its own T70");
  assert.equal(await page.locator('section.chief-box[data-chief^="shared/other-app-def456/"]').count(), 0, "the other project's chiefs are not on this page");
  await page.goto(page.url().replace(/#.*$/, "#agents?project=other-app-def456"));
  await page.locator('section.chief-box.stopped[data-chief="shared/other-app-def456/C3"]').waitFor();
  assert.deepEqual(await owns("shared/other-app-def456/C3"), ["T70 · Task of the other… shared/other-app-def456/T70"], "C3 of the second logbook owns only its own T70");
  assert.deepEqual(problems, []);
});

test("F-T1062-44: a chief with no agent says that no agent is running", async t => {
  const { page, problems } = await open(t, { agents: false }, { path: "/app/#agents" });
  await box(page, "C1").waitFor();
  assert.equal(await box(page, "C1").locator("p.empty").textContent(), "No agent is running now.");
  assert.match(await box(page, "C3").locator(".stopped-note").textContent(), /^No agent is running\. Last event/);
  assert.deepEqual(problems, []);
});

test("F-T1062-22, F-T1062-24, F-T1062-32: only what the count counts has the look colour; long lists of failed runs say how many more", async t => {
  const failed = Array.from({ length: 30 }, (_, i) => [`R${3000 + i}`, "T2", "qa", "C1", 60 - i, 10]);
  const { page, problems } = await open(t, { agentEdges: true }, { path: "/app/#agents", failed });
  await page.locator(".chief-box").first().waitFor();
  const r20 = box(page, "C1").locator("section.acard", { has: page.locator('[data-run="R20"]') });
  assert.equal(await r20.locator(".acard-h .badge.look").count(), 0, "T1120 S3: each of the 30 failed qa helpers has a later qa run (R24), so none has a problem flag");
  assert.equal(await r20.locator("p.more-done").count(), 0, "no failed helper hides behind 'more'");
  assert.deepEqual(await box(page, "C1").locator("section.acard", { has: page.locator('[data-run="R25"]') }).locator(".acard-h .badge.look").allTextContents(), ["! 2 helpers with a problem flag"], "R25's failed helpers R27 and R38 mark their lead");
  const long = page.locator('a.ag[data-run="R22"] .badge');
  assert.deepEqual([await long.textContent(), await long.getAttribute("class")], ["in progress", "badge running"], "T1224: R22 runs past its usual length, but the board has no hook note of it, so it has no flag");
  assert.equal(await page.locator('a.ag[data-run="R22"] .awhy').count(), 0, "and no note");
  const codex = box(page, "C2").locator("section.acard", { has: page.locator('[data-run="R30"]') }).locator(".acard-h .sub .badge").first();
  assert.deepEqual([await codex.textContent(), await codex.getAttribute("class")], ["in progress · Codex: activity unknown", "badge running"], "T1224: the Codex lead says that its activity is unknown, with no problem colour");
  const looks = await page.locator('.agents-kpis .kpi[data-count="look"] .n').textContent();
  assert.equal(Number(looks), 2 + 1, "the base 2 and R38; T1120 S3: not the 30 failed helpers that ran again");
  const marked = await page.locator("main [data-run]").evaluateAll(list => list.filter(mark => /\b(look|failed)\b/.test((mark.closest(".acard-h") ?? mark).querySelector(".badge").className)).length);
  assert.equal(marked, Number(looks), "each counted row, and nothing else, has the look colour");
  await shoot(page, "agents-round2-dark.png");
  assert.deepEqual(problems, []);
});

test("T1159 (F-T1159-1): a screen reader names each lead card by its task's words first, then the ids", async t => {
  const { page } = await open(t, {}, { path: "/app/#agents" });
  await page.locator("section.acard").first().waitFor();
  const names = await page.locator("section.acard:not(.own):not(.arena)").evaluateAll(cards => cards.map(card => card.getAttribute("aria-label")));
  assert.ok(names.length > 0);
  for (const name of names) assert.match(name, /^Sample [^:]+: lead R\d+ on T\d+$/, `words before ids: ${name}`);
});

test("T1083: only a running agent's outline moves, and reduced motion stops it", async t => {
  const moving = page => page.locator(".av .ar").evaluateAll(list => list.filter(ring => getComputedStyle(ring).animationName !== "none").map(ring => ring.closest(".av").className));
  const { page } = await open(t, {}, { path: "/app/#agents", motion: "no-preference" });
  await page.locator(".chief-box").first().waitFor();
  const moves = await moving(page);
  assert.ok(moves.length > 0 && moves.every(name => /\bs-run\b/.test(name)), `only running outlines move, saw ${[...new Set(moves)]}`);
  const still = await open(t, {}, { path: "/app/#agents", motion: "reduce" });
  await still.page.locator(".chief-box").first().waitFor();
  assert.deepEqual(await moving(still.page), [], "with reduced motion, no outline moves");
});

test("T1083: the arena card shows the candidates, then the judge, and says when its scores come", async t => {
  const { page } = await open(t, { about: true, prs: true }, { path: "/app/#agents" });
  const arena = page.locator(`section.acard.arena[aria-label="Arena of Sample sync build, T11"]`);
  await arena.waitFor();
  assert.deepEqual(await arena.locator(".squad > *").evaluateAll(list => list.map(item => item.dataset.run ?? item.className)), ["R50", "R51", "ar-arrow", "ag ended wait"], "the candidates in order, the arrow, then the judge that waits");
  assert.equal(await arena.locator(".tot b").textContent(), "1 of 2 ended");
  assert.match(await arena.locator(".ar-res").textContent(), /^The scores, the base and the grafts show when the judge ends\./);
  assert.equal(await arena.locator('a.ag[data-run="R51"] .bd').count(), 0);
  assert.equal(await arena.locator('a.ag[data-run="R50"] .bd').textContent(), "✓");
});

test("T1083, T1644: the title and About of a card open its task beside the page; Back returns to the same scroll and focus; a modifier click opens a new tab", async t => {
  const { page, problems } = await open(t, { about: true, prs: true }, { path: "/app/#agents", width: 1024 });
  await page.locator(".chief-box").first().waitFor();
  const cards = await page.locator("section.acard").evaluateAll(list => list.filter(card => card.querySelector(".acard-h .ttl")).map(card => [card.querySelector(".acard-h .ttl").getAttribute("href"), card.querySelector(".acard-h .about").getAttribute("href")]));
  assert.ok(cards.length >= 4, "the lead and arena cards");
  assert.deepEqual(cards.filter(([title, about]) => title !== about), [], "each title and its About open the same task");
  const about = page.locator(`section.acard .acard-h .about[data-task="${KEY("T11")}"]`);
  await about.scrollIntoViewIfNeeded();
  const scroll = await page.evaluate(() => { scrollBy(0, 40); return scrollY; });
  assert.ok(scroll > 200, `the arena card is down the page, at ${scroll}`);
  await about.click();
  await page.locator(".side h2", { hasText: "Sample sync build" }).waitFor();
  await page.goBack();
  await page.waitForFunction(key => document.activeElement?.matches(`.acard-h .about[data-task="${key}"]`), KEY("T11"));
  assert.equal(await page.evaluate(() => scrollY), scroll, "Back returns to the same scroll");
  const opened = page.context().waitForEvent("page");
  await page.locator(`section.acard .acard-h .ttl[data-task="${KEY("T2")}"]`).click({ modifiers: [process.platform === "darwin" ? "Meta" : "Control"] });
  const tab = await opened;
  await tab.locator(".side h2", { hasText: "Sample chief records" }).waitFor();
  assert.deepEqual([await tab.locator("main h1").textContent(), new URL(page.url()).hash], ["Work", "#agents"], "a new tab opens the task on Work, and the first tab stays");
  assert.deepEqual(problems, []);
});
