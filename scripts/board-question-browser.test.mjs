import { gitRepo, tempDir } from "./test-env.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { requireBrowser } from "./browser-prerequisite.mjs";
import { basename, join } from "node:path";
import { after, before, test } from "node:test";
import * as claude from "../plugins/sage/skills/sage/sage.mjs";
import { startLink } from "../plugins/sage/board/access.mjs";
import { createBoardServer, loadBoardApp } from "../plugins/sage/board/server.mjs";
import { HOSTILE_MARKDOWN } from "./fixtures/board-app.mjs";
import { QUESTION, questionFile } from "./fixtures/question-message.mjs";
import { quietBoard } from "./fixtures/quiet-board.mjs";
import { boardCommandPort } from "./fixtures/board-port.mjs";

const chromium = requireBrowser();
const APP = loadBoardApp(new URL("../plugins/sage/board/app/", import.meta.url).pathname);
const SHOTS = process.env.BOARD_SHOTS ?? null;
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

const TITLE = "Can a viewer copy a shared list into their own lists?";
const MESSAGE = { kind: "question", title: TITLE, blocks: [
  { t: "field", label: "Where", text: "The sample task sets what each person may do with a shared list." },
  { t: "field", label: "Approve", text: "The rule for viewers." },
  { t: "field", label: "Choice", text: "Does a viewer get a copy action?" },
  { t: "table", head: ["Answer", "Next", "Cost"], rows: [["A: yes", "The chief adds the copy action.", "About 1 to 2 h of agent time."], ["B: no", "The chief builds view only.", "No extra cost now."]], pick: 0 },
  { t: "field", label: "Default", text: "The task waits." }, { t: "field", label: "Due", text: "Sample: no time." }, { t: "field", label: "Next", text: "The chief builds the task." },
  { t: "page", title: "Design notes", task: "T1", file: "notes.md", part: "The rule", answer: "A" }] };
const HOSTILE_PROTOTYPE = `<!doctype html><title>Sample prototype</title><pre id="out">waiting</pre><script>
const out = [], show = () => { document.getElementById("out").textContent = out.join("\\n"); };
const probe = (name, fn) => { try { out.push(name + ": " + fn()); } catch (error) { out.push(name + ": blocked " + error.name); } };
probe("parent", () => parent.document.title);
probe("storage", () => String(localStorage.getItem("board-token")));
probe("cookie", () => document.cookie || "empty");
probe("top", () => { top.location.href = "/app/#moved"; return "tried"; });
fetch("/api/answer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ logbook: "x", gate: "G1", option: 1, digest: "0000000000000000" }) })
  .then(response => "api: " + response.status, error => "api: blocked " + error.name).then(line => { out.push(line); show(); });
show();
</script>
<a id="top" target="_top" href="/app/#moved">Move the board</a> <a id="pop" target="_blank" href="/app/#popup">Open a new page</a>
`;

async function openBoard(t, viewport = { width: 1440, height: 1000 }, { refuse, before, setup } = {}) {
  const base = tempDir("sage-board-question-browser-");
  const saved = { ...process.env }, fakes = join(base, "fakes");
  mkdirSync(fakes);
  for (const name of ["gh", "ps", "kill"]) { writeFileSync(join(fakes, name), `#!/bin/sh\necho fake-${name} >&2\nexit 1\n`); chmodSync(join(fakes, name), 0o755); }
  const env = { PATH: `${fakes}:/usr/bin:/bin`, HOME: join(base, "home"), CLAUDE_CONFIG_DIR: join(base, "claude"), CODEX_HOME: join(base, "codex"), SAGE_SHARED_HOME: join(base, "shared"),
    SAGE_HOOKS_STATE: join(base, "hook-state"), SAGE_WORKTREES: join(base, "worktrees"), SAGE_TEST_PIDS: "{}", SAGE_TEST_MACHINE_ID: "test-machine", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  Object.assign(process.env, env);
  const addProject = name => {
    const project = gitRepo(join(base, name));
    claude.sage(["link", "--separate", "--project", project], env);
    const dir = claude.storeDir(project, env), now = Date.now(), iso = ms => new Date(ms).toISOString();
    writeFileSync(join(dir, "chiefs.tsv"), `id\tprovider\tnative\tat\nC1\tclaude\tclaude-1\t${iso(now - 3 * 3600_000)}\nC2\tcodex\tcodex-1\t${iso(now - 2 * 3600_000)}\n`);
    mkdirSync(join(dir, "live"));
    for (const id of ["C1", "C2"]) writeFileSync(join(dir, "live", `${id}.json`), JSON.stringify({ provider: id === "C2" ? "codex" : "claude", checkout: project, sageMode: true, autopilot: false, at: iso(now) }));
    return { dir, project, as: (chief, ...args) => claude.sage([...args, "--project", project, "--chief", chief], env) };
  };
  const { dir, as, project } = addProject("sample-app");
  as("C1", "task", "add", "--name", tname(), "--title", "Sample shared list permissions", "--size", "small", "--priority", "P1");
  as("C2", "task", "add", "--name", tname(), "--title", "Sample crash report screen", "--size", "small", "--priority", "P2");
  const pages = join(env.SAGE_WORKTREES, basename(dir), "pages", "T1");
  mkdirSync(join(pages, "designs", "v1"), { recursive: true });
  writeFileSync(join(pages, "notes.md"), `# Design notes\n\nThe notes of the sample design.\n\n${Array.from({ length: 30 }, (_, i) => `Sample line ${i + 1} before the rule.`).join("\n\n")}\n\n## The rule\n\nA viewer may copy a list. The copy is a new private list.\n\n${Array.from({ length: 30 }, (_, i) => `Sample line ${i + 1} after the rule.`).join("\n\n")}\n`);
  writeFileSync(join(pages, "hostile.md"), HOSTILE_MARKDOWN);
  writeFileSync(join(pages, "designs", "v1", "version.json"), JSON.stringify({ title: "v1", about: "The share sheet.", run: "R1" }));
  writeFileSync(join(pages, "designs", "v1", "index.html"), HOSTILE_PROTOTYPE);
  writeFileSync(join(pages, "designs", "v1", "notes.md"), "# Notes of v1\n\nWhy the share sheet looks like this.\n");
  as("C1", "run", "add", "T1", "--role", "pe");
  writeFileSync(join(base, "question.json"), JSON.stringify(MESSAGE));
  as("C1", "gate", "add", "T1", "--question", TITLE, "--options", "A: yes|B: no", "--recommend", "A: yes", "--default", "A: yes", "--message", join(base, "question.json"), "--run", "R1");
  as("C2", "gate", "add", "--message", questionFile("Crash reports: send them on their own, or ask each time?"), "T2", "--question", "Crash reports: send them on their own, or ask each time?", "--options", "ask each time|send them", "--recommend", "ask each time");
  setup?.(as);
  const stateDir = join(base, "home", ".config", "sage-board", "state"), writes = [];
  mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  const { writeInWorker } = await import("../plugins/sage/board/writes.mjs");
  const server = quietBoard({ sources: [{ id: "shared", label: "Shared", path: env.SAGE_SHARED_HOME }], port: await boardCommandPort(), app: APP, stateDir, pairCommand: "node /sample/board/cli.mjs board --pair",
    write: job => { writes.push(job.argv); before?.(job); return refuse ? { code: 1, text: refuse } : writeInWorker(job); } }, { create: createBoardServer });
  const { port } = await server.start();
  await server.ready();
  const context = await browser.newContext({ viewport, colorScheme: "dark", timezoneId: "America/New_York" });
  t.after(async () => {
    await context.close(); await server.close();
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
    rmSync(base, { recursive: true, force: true });
  });
  const origin = `http://127.0.0.1:${port}`, outside = [];
  await context.route("**/*", route => route.request().url().startsWith(`${origin}/`) ? route.continue() : (outside.push(route.request().url()), route.abort()));
  const page = await context.newPage();
  await page.goto(`${origin}/app/#pair=${startLink(stateDir)}`);
  await page.getByText(/^This browser is paired\./).waitFor();
  await page.goto(`${origin}/app/#now`);
  await page.locator("main h1", { hasText: "Now" }).waitFor();
  const shot = async name => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`) }); };
  const config = (...args) => claude.sage(["config", ...args, "--project", project], env);
  return { page, origin, dir, writes, outside, shot, as, config, addProject, base, gate: id => claude.read(dir, "gates").find(row => row.id === id) };
}

const linkOf = (w, gate = "G1", file) => `${w.origin}/app/#needs?q=${encodeURIComponent(`shared/${basename(w.dir)}/${gate}`)}${file ? `&open=${encodeURIComponent(`shared/${basename(w.dir)}/${file}`)}` : ""}`;
const ask = page => page.locator("#ask"), panel = page => page.getByRole("dialog"), heading = page => panel(page).locator("h2").first();
const choose = (place, name) => place.getByRole("button", { name: `Choose: ${name}`, exact: true });
const material = (page, name) => page.locator(".mat").getByRole("link", { name });
const focused = page => page.evaluate(() => document.activeElement?.id || document.activeElement?.textContent);

test("T1121, T1639: Needs you shows the question with what each answer leads to and its material; a page opens over it at the named part, with the answers under it, and after the answer the next question has the focus", async t => {
  const w = await openBoard(t), { page } = w;
  await page.locator(".nav [data-bar=needs]").click();
  await ask(page).getByRole("heading", { name: TITLE }).waitFor();
  await choose(ask(page), "A: yes").waitFor();
  assert.deepEqual(await ask(page).locator(".opts li").allInnerTexts().then(all => all.map(text => text.split("\n").filter(Boolean).slice(0, 6))), [["A: yes", "the chief's pick", "Next", "The chief adds the copy action.", "Cost", "About 1 to 2 h of agent time."], ["B: no", "Next", "The chief builds view only.", "Cost", "No extra cost now.", "Choose"]]);
  const [reason, answers] = await Promise.all([ask(page).getByText("The rule for viewers.").boundingBox(), ask(page).locator(".opts").boundingBox()]);
  assert.ok(reason.y + reason.height <= answers.y, "F-T1678-17: why it asks stands above the answers");
  assert.match(await ask(page).locator(".why").innerText(), /^Why it asks\s+The sample task[^]*The rule for viewers\.[^]*If you do not answer: The task waits\./, "why it asks, and what happens with no answer");
  assert.deepEqual(await page.locator(".mat li").allInnerTexts(), ["Design notes", "The design", "The prototype", "Hostile sample"]);
  await w.shot("needs-view");

  await ask(page).getByRole("link", { name: "See it in Design notes" }).click();
  const frame = panel(page).locator("iframe"), notes = panel(page).frameLocator("iframe");
  await notes.getByRole("heading", { name: "The rule" }).waitFor();
  assert.deepEqual([await frame.getAttribute("sandbox"), await frame.getAttribute("referrerpolicy")], ["allow-same-origin allow-popups allow-popups-to-escape-sandbox", "no-referrer"]);
  assert.equal(await notes.locator("header.top").count(), 0, "the reader page shows no top bar in the frame");
  await page.waitForFunction(() => document.querySelector("dialog").scrollTop > 0);
  assert.deepEqual(await page.evaluate(() => { const frame = document.querySelector("dialog iframe"), doc = frame.contentDocument; return [Math.round(frame.getBoundingClientRect().top + doc.getElementById("h-the-rule").getBoundingClientRect().top - document.querySelector(".panel-top").getBoundingClientRect().bottom), doc.scrollingElement.scrollHeight - frame.clientHeight, getComputedStyle(frame).borderTopWidth]; }), [8, 0, "0px"], "the page opens at the named part; the file has its whole height, with no box and no scroll of its own");
  assert.equal(await page.evaluate(() => scrollY), 0, "the board itself stays at its top");
  await w.shot("needs-file");
  await choose(panel(page), "A: yes").click();
  await ask(page).getByRole("heading", { name: "Crash reports: send them on their own, or ask each time?" }).waitFor();
  assert.equal(await panel(page).count(), 0, "the next question opens on its answers, not on the last file");
  assert.equal(await focused(page), "ask");
  await page.locator(".qlist").getByText(/^Sent\. .+: you chose “A: yes”\./).waitFor();
  assert.equal(JSON.parse(w.gate("G1").answered).answer, "A: yes");
  assert.deepEqual(w.outside, [], "no outside request");
  w.as("C2", "run", "add", "T2", "--role", "pe");
  w.as("C2", "run", "done", "R2", "--status", "failed", "--why", "Sample: the budget ran out");
  await page.goto(`${w.origin}/app/#task?key=${encodeURIComponent(`shared/${basename(w.dir)}/T2`)}`);
  assert.match(await page.locator(".side [data-run=R2]").textContent(), /Sample: the budget ran out/, "T1121 S7: the panel of the task shows why the run stopped");
});

const DESIGN = "Approve design v1 of the share sheet?", WORDS = "Use the shop's logo in the header.";
const askDesign = as => as("C1", "gate", "add", "T1", "--design", "designs/v1", "--question", DESIGN, "--recommend", "1", "--message", questionFile(DESIGN, { task: "T1", file: "notes.md" }));

test("T1222, T1639: a design question opens its design with the answers under it, also at 390 px; Approve with your words waits for the words, and the logbook keeps the choice and the words as one answer", async t => {
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    const w = await openBoard(t, viewport, { setup: askDesign }), { page } = w;
    await page.goto(linkOf(w, "G3"));
    await ask(page).getByRole("link", { name: "Open the design" }).click();
    await panel(page).locator(".ver").getByRole("link", { name: "Read its notes" }).waitFor();
    const words = panel(page).getByRole("textbox"), send = panel(page).getByRole("button", { name: "Send" });
    assert.equal(await words.count(), 0, "no words field before that choice");
    await choose(panel(page), "Approve with your words").click();
    assert.equal(await words.evaluate(field => field === document.activeElement), true, "the owner can type at once");
    assert.equal(await send.isDisabled(), true, "the choice sends only with words");
    await page.keyboard.type(WORDS);
    await w.shot(`needs-words-${viewport.width}`);
    await send.click();
    await page.locator("[data-answered]").getByText(`you chose “Approve with your words: ${WORDS.slice(0, -1)}”.`).waitFor();
    await page.locator("[data-answered] button:enabled").waitFor();
    assert.equal(JSON.parse(w.gate("G3").answered).answer, `Approve with your words: ${WORDS}`);
    assert.deepEqual(w.writes.at(-1).slice(0, 8), ["gate", "answer", "G3", "--via", "board", "--option", "2", "--other-hex"]);
    await page.goto(linkOf(w, "G3"));
    await ask(page).getByText(/^You answered on the board at .*: Approve with your words: /).waitFor();
    assert.deepEqual(w.outside, [], "no outside request");
  }
});

test("T1121 R5: a hostile prototype or Markdown page in the material cannot read the board, its storage or its cookie, call the API, or move the top page", async t => {
  const w = await openBoard(t), { page } = w;
  await page.goto(linkOf(w));
  await material(page, "The prototype").click();
  assert.equal(await panel(page).locator("iframe").getAttribute("sandbox"), "allow-scripts");
  await panel(page).getByText(/^This page runs its own scripts in a sandbox\./).waitFor();
  const out = panel(page).frameLocator("iframe").locator("#out");
  await out.filter({ hasText: /^api: / }).or(out.filter({ hasText: /\napi: / })).waitFor();
  const lines = (await out.textContent()).split("\n");
  assert.deepEqual(lines.slice(0, 3), ["parent: blocked SecurityError", "storage: blocked SecurityError", "cookie: blocked SecurityError"]);
  assert.match(lines.at(-1), /^api: (?:blocked TypeError|4\d\d)$/, "the API refuses a write from the frame");
  assert.deepEqual(w.writes, [], "no write reached the logbook");
  assert.equal(page.url(), linkOf(w, "G1", "T1/designs/v1/index.html"), "the top page did not move: its address names the open file");

  await page.keyboard.press("Escape");
  await material(page, "Hostile sample").click();
  const doc = panel(page).frameLocator("iframe");
  await heading(page).filter({ hasText: /^Hostile sample$/ }).waitFor();
  await doc.locator("article").waitFor();
  assert.match(await doc.locator("article").textContent(), /<script>window\.hacked=1<\/script>/, "the script shows as text");
  assert.equal(await page.evaluate(() => window.hacked), undefined, "no script of the page ran in the board");
  assert.equal(await doc.locator('a[href="https://example.com/docs"]').getAttribute("target"), "_blank", "a link to another site opens a new tab, not in the board");
  assert.equal(page.url(), linkOf(w, "G1", "T1/hostile.md"));
  assert.deepEqual(w.writes, []);
});

test("T1121 F-T1121-2, T1156 F-T1156-26, -50: in a framed page, a link to another site opens a new page, and a link to a page of the task opens as that file, with its name above and Back to where it was; the frame of a prototype opens neither", async t => {
  const w = await openBoard(t), { page } = w, context = page.context(), hostile = linkOf(w, "G1", "T1/hostile.md");
  writeFileSync(join(process.env.SAGE_WORKTREES, basename(w.dir), "pages", "T1", "notes.md"), "# Design notes\n\n[back to the hostile page](hostile.md)\n");
  await page.goto(linkOf(w, "G1", "T1/designs/v1/index.html"));
  const doc = panel(page).frameLocator("iframe");
  await doc.locator("#out").filter({ hasText: /api: / }).waitFor();
  await doc.locator("#pop").click();
  await doc.locator("#top").click();
  assert.equal(page.url(), linkOf(w, "G1", "T1/designs/v1/index.html"), "a click on a _top link in the prototype does not move the board");
  await page.goto(hostile);
  await heading(page).filter({ hasText: /^Hostile sample$/ }).waitFor();
  await doc.locator("article").waitFor();
  const [popup] = await Promise.all([context.waitForEvent("page"), doc.getByRole("link", { name: "a safe site" }).click()]);
  assert.deepEqual(w.outside, ["https://example.com/docs"], "the new page asked for the other site (the test blocks every request that leaves the board)");
  assert.equal(context.pages().length, 2, "the board and that one page: the prototype's _blank link opened none");
  await popup.close();
  await doc.getByRole("link", { name: "a safe page" }).click();
  await heading(page).filter({ hasText: /^Design notes$/ }).waitFor();
  assert.equal(page.url(), linkOf(w, "G1", "T1/notes.md"), "the address names the file that is open");
  await doc.getByRole("link", { name: "back to the hostile page" }).click();
  await heading(page).filter({ hasText: /^Hostile sample$/ }).waitFor();
  assert.deepEqual(w.writes, []);
});

test("F-T1678-28: a link in a page of a question opens the other file as itself: the address and the link to its own tab are of that file", async t => {
  const w = await openBoard(t), { page } = w, doc = panel(page).frameLocator("iframe");
  await page.goto(linkOf(w, "G1", "T1/hostile.md"));
  await doc.getByRole("link", { name: "a safe page" }).click();
  await doc.getByText("The notes of the sample design.").waitFor();
  assert.equal(page.url(), linkOf(w, "G1", "T1/notes.md"));
  assert.match(await panel(page).getByRole("link", { name: "Open in its own tab" }).getAttribute("href"), /\/page\/notes\.md$/);
});

test("T1121 F-T1121-20, T1156 F-T1156-27, -30, T1645: in the design over a question, the notes open in the panel with the question under them, the prototype opens in its own tab, and Back and a reload keep the place", async t => {
  const w = await openBoard(t), { page } = w, context = page.context(), at = linkOf(w, "G1", "T1/design"), notes = linkOf(w, "G1", "T1/designs/v1/notes.md");
  await page.goto(linkOf(w));
  await material(page, "The design").click();
  await panel(page).locator(".ver").waitFor();
  assert.equal(page.url(), at);
  const [tab] = await Promise.all([context.waitForEvent("page"), panel(page).getByRole("link", { name: "Open the prototype" }).click()]);
  await tab.waitForLoadState();
  assert.ok(tab.url().startsWith(`${w.origin}/pages/`) && tab.url().endsWith("/T1/designs/v1/index.html"), tab.url());
  await tab.close();
  await panel(page).getByRole("link", { name: "Read its notes" }).click();
  await heading(page).filter({ hasText: /^Version 1 notes$/ }).waitFor();
  await panel(page).frameLocator("iframe").getByText("Why the share sheet looks like this.").waitFor();
  assert.deepEqual([page.url(), await choose(panel(page), "A: yes").count()], [notes, 1], "the question stays under the notes");
  await page.reload();
  await heading(page).filter({ hasText: /^Version 1 notes$/ }).waitFor();
  await panel(page).frameLocator("iframe").getByText("Why the share sheet looks like this.").waitFor();
  await panel(page).getByRole("button", { name: "‹ The design" }).click();
  await panel(page).locator(".ver").waitFor();
  assert.equal(page.url(), at, "the name at the top leads back to the design");
  await panel(page).locator(".b:enabled[data-key='2']").waitFor();
  await page.keyboard.press("Escape");
  await panel(page).waitFor({ state: "detached" });
  await ask(page).getByRole("heading", { name: TITLE }).waitFor();
  await page.waitForURL(linkOf(w));
  assert.equal(w.writes.length, 0);
});

test("T1156 F-T1156-18, F-T1121-19: a PDF opens in its own tab and in no frame; a page of a task that the board does not have has no row", async t => {
  const w = await openBoard(t, undefined, { setup: as => {
    const pages = join(as("C1", "pages", "T1").trim());
    writeFileSync(join(pages, "spec.pdf"), "%PDF-1.4\n% sample\n");
    mkdirSync(join(pages, "..", "T9"), { recursive: true });
    writeFileSync(join(pages, "..", "T9", "far.md"), "# Far page\n");
    for (const [title, task, file] of [["Sample spec", "T1", "spec.pdf"], ["Far page", "T9", "far.md"]]) as("C1", "gate", "add", "T1", "--question", `Is ${title} right?`, "--options", "A: yes|B: no", "--recommend", "A: yes", "--message", questionFile(`Is ${title} right?`, { title, task, file }));
  } }), { page } = w;
  await page.goto(linkOf(w, "G4"));
  await material(page, "The design").waitFor();
  assert.equal(await material(page, "Far page").count(), 0);
  await page.goto(linkOf(w, "G3"));
  await material(page, "Sample spec").click();
  await panel(page).getByText("The board does not show a PDF inside the page.").waitFor();
  const link = panel(page).getByRole("link", { name: "Open in its own tab" });
  assert.equal(await link.getAttribute("target"), "_blank");
  assert.match(await link.getAttribute("href"), /\/T1\/spec\.pdf$/);
  assert.equal(await panel(page).locator("iframe").count(), 0, "no blank frame");
});

test("T1156 F-T1156-36, -43, -45: the list of projects counts each question as the bar does, also when archived; the archived banner names the agent that still runs", async t => {
  const w = await openBoard(t, undefined, { setup: as => as("C1", "gate", "add", "--message", questionFile("A second question?", { task: "T1", file: "notes.md" }), "T1", "--question", "A second question on T1?", "--options", "yes|no", "--recommend", "yes") }), { page } = w;
  await page.goto(`${w.origin}/app/#now?p=${encodeURIComponent(basename(w.dir))}`);
  await page.locator(".nav .ct").filter({ hasText: "3" }).waitFor();
  assert.equal(await page.locator("[data-part=needs] .count").textContent(), "3 questions", "F-T1156-43: three questions on two tasks are three, as in the bar");
  w.config("archived=yes");
  const banner = page.locator(".banner.archived");
  await banner.waitFor();
  assert.match(await banner.textContent(), /1 agent finishes its current run, and nothing new starts\. The logbook is whole\./, "F-T1156-45: the banner names the running agent");
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Projects/ }).click();
  assert.match(await page.getByRole("dialog", { name: "Projects" }).innerText(), /3 questions/, "F-T1156-36: the archived row says that questions wait");
});

const SIZES = [{ width: 390, height: 844 }, { width: 1440, height: 900 }];
const covered = (page, target) => page.evaluate(selector => {
  const box = document.querySelector(selector)?.getBoundingClientRect();
  if (!box) return "no target";
  const over = [...document.querySelectorAll("body *")].filter(el => getComputedStyle(el).position === "fixed" && getComputedStyle(el).display !== "none").map(el => el.getBoundingClientRect()).filter(bar => bar.height > 0 && bar.top < box.bottom && bar.bottom > box.top && bar.left < box.right && bar.right > box.left);
  return over.length ? `covered by a fixed bar at ${Math.round(over[0].top)} px` : null;
}, target);

const headerHolds = page => page.locator("header.top").evaluate(top => top.scrollWidth <= top.clientWidth && [...top.children].filter(child => getComputedStyle(child).position !== "fixed").every(child => child.getBoundingClientRect().bottom <= top.getBoundingClientRect().bottom + 1));


test("T1156, T1639: a question at 390 and 1440 px, normal and archived: the first answer, or the note that offers Restore, starts on the first screen with nothing over it, each control is 44 px tall, and an archived project takes no answer", async t => {
  const w = await openBoard(t, SIZES[1]), { page } = w, problems = [], check = (ok, why) => { if (!ok) problems.push(why); };
  for (const archived of [false, true]) {
    if (archived) w.config("archived=yes");
    for (const size of SIZES) {
      const at = `${size.width} px${archived ? ", archived" : ""}`;
      await page.setViewportSize(size);
      await page.goto(linkOf(w));
      await ask(page).getByRole("heading", { name: TITLE }).waitFor();
      if (archived) await ask(page).getByText("Restore the project to answer.").waitFor(); else await choose(ask(page), "A: yes").waitFor();
      await w.shot(`needs-${archived ? "archived" : "normal"}-${size.width}`);
      const answer = page.locator("#ask .opts li").first(), first = await answer.boundingBox();
      if (size.width > 390) check(first.y + 40 <= size.height, `${at}: the first answer starts on the first screen (${JSON.stringify(first)})`);
      else await answer.evaluate(one => one.scrollIntoView({ block: "center" }));
      const cover = await covered(page, "#ask .opts li h3");
      check(cover === null, `${at}: no fixed bar covers the first answer (${cover})`);
      check(await page.evaluate(() => document.documentElement.scrollWidth) <= size.width, `${at}: no sideways scroll`);
      check(await headerHolds(page), `F-T1156-32: ${at}: the top header holds its content`);
      check(await ask(page).locator("[data-key]:enabled").count() === (archived ? 0 : 2), `${at}: an archived question takes no answer`);
      check(await ask(page).getByRole("button", { name: "Restore" }).count() === (archived ? 1 : 0), `${at}: only an archived question offers Restore`);
      for (const target of await page.locator("#ask .b, .mat a").all()) check((await target.boundingBox()).height >= 44, `F-T1156-53: ${at}: ${await target.innerText()} is at least 44 px tall`);
    }
  }
  await page.setViewportSize({ width: 820, height: 900 });
  check(await headerHolds(page), "F-T1156-32: 820 px: the top header holds its content");
  assert.deepEqual(problems, []);
});

test("T1156 F-T1156-40, -46, -47, T1159 F-T1159-52: an answer sent while the Archive write lands is refused, and the board says so; an answer from before the archive waits for Restore and has no Undo", async t => {
  let w;
  w = await openBoard(t, SIZES[1], { before: job => { if (job.argv[2] === "G1") w.config("archived=yes"); } });
  const { page } = w;
  await page.goto(linkOf(w));
  await choose(ask(page), "A: yes").click();
  await page.getByRole("alert").filter({ hasText: /^Not sent: A: yes for .*\. This project is archived\. Restore it first, then try again\./ }).waitFor();
  assert.equal(w.gate("G1").answered ?? "", "", "the archived project keeps no answer");
  await page.getByRole("link", { name: "See the answer" }).click();
  await ask(page).getByRole("button", { name: "Restore" }).click();
  await choose(ask(page), "A: yes").waitFor();

  await page.goto(linkOf(w, "G2"));
  await page.evaluate(() => new Promise(done => setTimeout(done, 500)));
  await choose(ask(page), "send them").click();
  await page.locator(".qlist").getByText(/^Sent\. .+: you chose “send them”\./).waitFor();
  w.config("archived=yes");
  await page.goto(linkOf(w, "G2"));
  await ask(page).getByText(/^You answered on the board at .*: send them\. The project is archived, so the answer waits until you restore it\./).waitFor();
  assert.equal(await ask(page).getByRole("button", { name: "Undo" }).count(), 0, "no Undo that the archive would refuse");
});

test("T1156 F-T1156-23: in a report in the frame, the link to the same question closes the file, and opens no second tab", async t => {
  const w = await openBoard(t, undefined, { setup: as => as("C1", "run", "done", "R1", "--status", "done", "--tokens", "1") }), { page } = w;
  mkdirSync(join(w.dir, "reports"), { recursive: true });
  writeFileSync(join(w.dir, "reports", "R1.md"), "Run R1\nSTATUS done\nRESULT PASS. The plan holds.\nQUESTIONS none\n");
  await page.goto(linkOf(w));
  await material(page, /^What the .* found$/).click();
  await panel(page).frameLocator("iframe").getByRole("link", { name: "Open the question" }).click();
  await panel(page).waitFor({ state: "detached" });
  assert.equal(page.context().pages().length, 1);
});

test("T1159 F-T1159-4: when the message holds its answers in a section, each answer has its next step and cost, and the rest of the section shows without them", async t => {
  const w = await openBoard(t, SIZES[1], { setup: as => {
    const file = join(as("C1", "pages", "T1"), "nested.json");
    writeFileSync(file, JSON.stringify({ kind: "question", title: "Which copy rule?", blocks: [
      { t: "field", label: "Where", text: "The sample task sets the copy rule." }, { t: "field", label: "Approve", text: "The copy rule." }, { t: "field", label: "Choice", text: "Does a viewer copy?" },
      { t: "section", label: "Question 1: Copy rule", body: [{ t: "p", text: "Sample text before the answers." }, { t: "table", head: ["Answer", "Next", "Cost"], rows: [["A: copy", "The chief adds it.", "1 h"], ["B: no copy", "View only.", "none"]], pick: 0 }] },
      { t: "field", label: "Default", text: "Sample default." }, { t: "field", label: "Due", text: "Sample: no time." }, { t: "field", label: "Next", text: "The chief builds the task." }, MESSAGE.blocks.at(-1)] }));
    as("C1", "gate", "add", "T1", "--question", "Which copy rule?", "--options", "A: copy|B: no copy", "--recommend", "A: copy", "--message", file);
  } }), { page } = w;
  await page.goto(linkOf(w, "G3"));
  await ask(page).locator("dl").first().waitFor();
  assert.deepEqual(await ask(page).locator(".opts dl").allInnerTexts(), ["Next\nThe chief adds it.\nCost\n1 h", "Next\nView only.\nCost\nnone"]);
  assert.match(await ask(page).locator(".why").innerText(), /Question 1: Copy rule\s+Sample text before the answers\./);
  assert.equal(await ask(page).locator("table").count(), 0, "the answers show once, not again as a table");
});
