import { gitRepo, tempDir } from "./test-env.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { chmodSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { requireBrowser } from "./browser-prerequisite.mjs";
import { basename, join } from "node:path";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";
import * as claude from "../plugins/sage/skills/sage/sage.mjs";
import { runBoardCli } from "../plugins/sage/board/cli.mjs";
import { startLink } from "../plugins/sage/board/access.mjs";
import { createBoardServer, loadBoardApp } from "../plugins/sage/board/server.mjs";
import { writeInWorker } from "../plugins/sage/board/writes.mjs";
import { boardCommandPort } from "./fixtures/board-port.mjs";
import { QUESTION } from "./fixtures/question-message.mjs";
import { quietBoard } from "./fixtures/quiet-board.mjs";

const chromium = requireBrowser();
const APP = loadBoardApp(new URL("../plugins/sage/board/app/", import.meta.url).pathname);
const SHOTS = process.env.BOARD_SHOTS ?? null;
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

const MESSAGE = { kind: "question", title: "Can a viewer copy a shared list into their own lists?", blocks: [
  { t: "field", label: "Where", text: "The sample task sets what each person may do with a shared list." },
  { t: "field", label: "Approve", text: "The rule for viewers." },
  { t: "field", label: "Choice", text: "Does a viewer get a copy action?" },
  { t: "table", head: ["Answer", "Next", "Cost"], rows: [["yes", "The chief adds the copy action.", "About 1 to 2 h of agent time."], ["no", "The chief builds view only.", "No extra cost now."]], pick: 0 },
  { t: "field", label: "Default", text: "The task waits." }, { t: "field", label: "Due", text: "Sample: 20:00 today." }, { t: "field", label: "Next", text: "The chief builds the task." }] };

const pairPage = async page => { await page.getByRole("button", { name: "Board menu" }).click(); await page.getByRole("button", { name: /^This browser/ }).click(); return page.locator("form.pair"); };
const readsOnly = page => page.getByText("This browser only reads.");

async function openBoard(t, { write, copy = false, path = "/app/#now" } = {}) {
  const base = tempDir("sage-board-writes-browser-");
  const saved = { ...process.env };
  const fakes = join(base, "fakes");
  mkdirSync(fakes);
  for (const name of ["gh", "ps", "kill"]) { writeFileSync(join(fakes, name), `#!/bin/sh\necho fake-${name} >&2\nexit 1\n`); chmodSync(join(fakes, name), 0o755); }
  const env = { PATH: `${fakes}:/usr/bin:/bin`, HOME: join(base, "home"), CLAUDE_CONFIG_DIR: join(base, "claude"), CODEX_HOME: join(base, "codex"), SAGE_SHARED_HOME: join(base, "shared"),
    SAGE_HOOKS_STATE: join(base, "hook-state"), SAGE_WORKTREES: join(base, "worktrees"), SAGE_TEST_PIDS: "{}", SAGE_TEST_MACHINE_ID: "test-machine", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  Object.assign(process.env, env);
  const project = gitRepo(join(base, "sample-app"));
  claude.sage(["link", "--separate", "--project", project], env);
  const dir = claude.storeDir(project, env), now = Date.now(), iso = ms => new Date(ms).toISOString();
  writeFileSync(join(dir, "chiefs.tsv"), `id\tprovider\tnative\tat\nC1\tclaude\tclaude-1\t${iso(now - 3 * 3600_000)}\nC2\tcodex\tcodex-1\t${iso(now - 2 * 3600_000)}\nC3\tclaude\tclaude-3\t${iso(now - 5 * 3600_000)}\nC4\tcodex\tcodex-4\t${iso(now - 4 * 3600_000)}\n`);
  mkdirSync(join(dir, "live"));
  for (const [id, ago, autopilot] of [["C1", 0, true], ["C2", 0, false], ["C3", 9 * 3600_000, false]]) writeFileSync(join(dir, "live", `${id}.json`), JSON.stringify({ provider: id === "C2" ? "codex" : "claude", checkout: project, sageMode: true, autopilot, at: iso(now - ago) }));
  const as = (chief, ...args) => claude.sage([...args, "--project", project, "--chief", chief], env);
  as("C1", "task", "add", "--name", tname(), "--title", "Sample shared list permissions", "--size", "small", "--priority", "P1");
  writeFileSync(join(base, "question.json"), JSON.stringify(MESSAGE));
  as("C1", "gate", "add", "T1", "--question", MESSAGE.title, "--options", "yes|no", "--recommend", "yes", "--message", join(base, "question.json"));
  as("C2", "task", "add", "--name", tname(), "--title", "Sample crash report screen", "--size", "small", "--priority", "P2");
  as("C2", "gate", "add", "--message", QUESTION, "T2", "--question", "Crash reports: send them on their own, or ask each time?", "--options", "ask each time|send them", "--recommend", "ask each time");
  as("C3", "task", "add", "--name", tname(), "--title", "Sample export a list as CSV", "--size", "small", "--priority", "P2");
  const config = join(base, "home", ".config", "sage-board", "board.json"), stateDir = join(base, "home", ".config", "sage-board", "state");
  const setup = port => runBoardCli(["board", "--setup", "--config", config, "--port", String(port), "--sources", JSON.stringify([{ id: "shared", path: env.SAGE_SHARED_HOME }])], { output: () => {}, env });
  let server, cli = null, port;
  if (copy) {
    port = await boardCommandPort();
    await setup(port);
    cli = join(base, copy, "board", "cli.mjs");
    cpSync(new URL("../plugins/sage/", import.meta.url), join(base, copy), { recursive: true });
    server = await (await import(pathToFileURL(cli).href)).runBoardCli(["board", "--serve", "--config", config], { output: () => {}, env });
  } else {
    server = quietBoard({ sources: [{ id: "shared", label: "Shared", path: env.SAGE_SHARED_HOME }], port: await boardCommandPort(), app: APP, stateDir, pairCommand: "node /sample/board/cli.mjs board --pair", ...(write && { write }) }, { create: createBoardServer });
    ({ port } = await server.start());
    await server.ready();
    await setup(port);
  }
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: "dark", timezoneId: "America/New_York", permissions: ["clipboard-read", "clipboard-write"] });
  t.after(async () => {
    await context.close(); await server.close();
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
    rmSync(base, { recursive: true, force: true });
  });
  const origin = `http://127.0.0.1:${port}`, requests = [], problems = [];
  await context.route("**/*", route => { requests.push(`${route.request().method()} ${route.request().url()}`); return route.request().url().startsWith(`${origin}/`) ? route.continue() : route.abort(); });
  const page = await context.newPage();
  page.on("pageerror", error => problems.push(String(error)));
  page.on("console", message => { if (message.type() === "error" || /Content Security Policy|Refused to/.test(message.text())) problems.push(message.text()); });
  await page.goto(`${origin}${path}`);
  await page.locator("main h1").waitFor();
  const pairText = async () => {
    const lines = [];
    await runBoardCli(["board", "--pair", "--config", config], { output: line => lines.push(line), env, input: { isTTY: true } });
    return lines.join("\n");
  };
  const pairCode = async () => /Pairing code: (\S+)/.exec(await pairText())[1];
  const pair = async () => {
    await (await pairPage(page)).getByLabel("Pairing code").fill(await pairCode());
    await page.getByRole("button", { name: "Pair", exact: true }).click();
    await page.getByText("This browser is paired.").waitFor();
    await page.keyboard.press("Escape");
  };
  const shot = async name => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true }); };
  const posts = path => requests.filter(line => line === `POST ${origin}/api/${path}`).length;
  const settled = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => setTimeout(done, 0))));
  return { page, context, origin, cli, dir, project, env, stateDir, as, pairText, pair, shot, requests, posts, settled, problems, gate: id => claude.read(dir, "gates").find(row => row.id === id) };
}

test("T1059: the owner pairs once, then answers with full context, undoes, renames a chief, and filters by chief, each within two clicks of its page", async t => {
  const w = await openBoard(t), { page } = w;
  let clicks = 0;
  const click = async locator => { clicks++; await locator.click(); };

  assert.equal(await page.getByRole("button", { name: "Send answer" }).count(), 0);
  await w.shot("t1059-unpaired");
  await w.pair();
  await page.reload();
  await page.locator("[data-part=needs] button[data-key]").first().waitFor();

  clicks = 0;
  await click(page.locator(".nav [data-bar=needs]"));
  await page.getByRole("heading", { name: MESSAGE.title, level: 1 }).waitFor();
  assert.equal(clicks, 1, "J1: one click opens the question with its full context");
  const view = await page.locator(".question").textContent();
  for (const part of ["Where", "The rule for viewers.", "Default", "The chief adds the copy action.", "About 1 to 2 h of agent time.", "C1's pick"]) assert.ok(view.includes(part), `the view shows ${part}`);
  const taskKey = `shared/${basename(w.dir)}/T1`;
  assert.equal(await page.getByRole("link", { name: "Read the full question" }).getAttribute("href"), `/read/${Buffer.from(taskKey).toString("base64url")}/question/G1`, "the link opens the reader's question page of the same gate");
  await w.shot("t1059-question");
  await page.getByRole("radio", { name: /^no/ }).check();
  await page.getByRole("button", { name: "Send answer" }).click();
  await page.getByText(/^You answered G1: no\. Recorded in the logbook\./).waitFor();
  assert.equal(JSON.parse(w.gate("G1").answered).answer, "no");
  await w.shot("t1059-answered");

  await page.goto(`${w.origin}/app/#now`);
  const waits = page.locator(`[data-answered$="/G1"]`);
  await waits.waitFor();
  clicks = 0;
  await click(waits.getByRole("button", { name: "Undo" }));
  await waits.waitFor({ state: "detached" });
  assert.equal(clicks, 1, "Undo: one click on Now");
  assert.equal(w.gate("G1").answered, "", "the undo cleared the board answer before any pickup");
  await page.locator("[data-part=needs] .q", { hasText: MESSAGE.title }).waitFor();

  await page.goto(`${w.origin}/app/#tasks?project=${basename(w.dir)}`);
  clicks = 0;
  await click(page.getByRole("button", { name: "More about C2" }));
  await page.getByLabel("Name").fill("Codex desk");
  await click(page.getByRole("button", { name: "Rename" }));
  await page.getByText("C2 is named \"Codex desk\" now.").waitFor();
  assert.equal(clicks, 2, "rename: the chip's menu, then Rename");
  await page.locator(`.chip[data-chief$="/C2"]`).filter({ hasText: "Codex desk" }).waitFor();
  await w.shot("t1059-chief-menu");

  clicks = 0;
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Rename" }).waitFor({ state: "detached" });
  await click(page.locator(`.chip[data-chief$="/C2"]`));
  assert.equal(clicks, 1, "filter: one click on the chief's chip");
  await page.waitForFunction(() => document.querySelectorAll("a.row").length === 1);
  assert.deepEqual(await page.locator("a.row .id").allTextContents(), ["T2"]);
  await page.locator(".nav [data-bar=agents]").click();
  await page.locator(".chief-box").first().waitFor();
  assert.deepEqual(await page.locator(".chief-box h2").allTextContents(), ["Codex · C2"], "the filter holds across pages");
  await page.getByRole("button", { name: "All chiefs" }).click();
  const stopped = page.locator('.chief-box.stopped[data-chief$="/C3"]');
  assert.match(await stopped.textContent(), /Any free session can take its tasks/);
  assert.equal(await stopped.getByRole("button").count(), 0, "the owner gives no task by hand");

  assert.deepEqual(w.problems, [], "no page error and no CSP refusal");
  assert.deepEqual(w.requests.filter(line => !line.split(" ")[1].startsWith(`${w.origin}/`)), [], "no outside request");
});

test("F-T1119-3: the pairing card holds its whole command and the Copy button at 1440 px and 390 px, in the menu and in the question view, and the page does not scroll sideways", async t => {
  const w = await openBoard(t, { copy: "sage plugin" }), { page } = w;
  const card = page.locator("form.pair"), command = `node '${w.cli}' board --pair`;
  await pairPage(page);
  await card.locator("code").last().waitFor();
  assert.equal(await card.locator("code").last().textContent(), command, "T1119: the card shows this board's own pairing command");
  await card.getByRole("button", { name: "Copy", exact: true }).last().click();
  await card.getByRole("button", { name: "Copied", exact: true }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), command, "T1119: Copy copies the command that the card shows");
  const fits = async where => {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await w.settled();
      const box = await page.evaluate(() => {
        const card = document.querySelector("form.pair").getBoundingClientRect(), code = [...document.querySelectorAll("form.pair code")].at(-1), button = [...document.querySelectorAll("form.pair .pair-cmd button")].at(-1).getBoundingClientRect();
        return { page: document.documentElement.scrollWidth, view: innerWidth, card: [card.left, card.right], button: [button.left, button.right], hidden: code.scrollWidth - code.clientWidth };
      });
      const at = `${where} at ${width} px: ${JSON.stringify(box)}`;
      assert.ok(box.page <= box.view, `the page does not scroll sideways, ${at}`);
      assert.ok(box.button[0] >= box.card[0] && box.button[1] <= box.card[1] && box.card[1] <= box.view, `the Copy button is inside the card and the screen, ${at}`);
      assert.ok(box.hidden <= 0, `the card shows the whole command, ${at}`);
      await w.shot(`f-t1119-3-${where}-${width}`);
    }
  };
  await fits("menu");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.keyboard.press("Escape");
  await page.locator(".nav [data-bar=needs]").click();
  await page.getByRole("heading", { name: MESSAGE.title, level: 1 }).waitFor();
  assert.equal(await page.locator("form.pair code").last().textContent(), command, "T1119: the question view shows the same command");
  await fits("question");
  assert.deepEqual(w.problems, []);
});

test("F-T1059-17: board --pair names the menu item, the field and the button that the page shows, and says how to restart an older board", async t => {
  const w = await openBoard(t), { page } = w;
  const told = await w.pairText(), [, item, field, button] = /In the board's menu, choose "([^"]+)", type the code in the "([^"]+)" field, then choose (\w+)\./.exec(told) ?? [];
  assert.ok(item, `the output names the controls: ${told}`);
  assert.match(told, /If the page has no such menu, the board that runs is older than this one: run node .* board --stop --config .*, ask for the board again, and reload the page\./);
  await page.getByRole("button", { name: "Board menu" }).click();
  await page.getByRole("button", { name: new RegExp(`^${item}`) }).click();
  await page.getByLabel(field).fill(/Pairing code: (\S+)/.exec(told)[1]);
  await page.getByRole("button", { name: button, exact: true }).click();
  await page.getByText("This browser is paired.").waitFor();
  assert.deepEqual(w.problems, []);
});

test("F-T1059-19: each chief's chip says its state in words: live, waits for you, stopped or liveness unknown", async t => {
  const w = await openBoard(t, { path: "/app/#agents" }), { page } = w;
  await page.locator(".scope a", { hasText: "sample-app" }).click();
  const chip = id => page.locator(`.chip[data-chief$="/${id}"] .state`);
  await chip("C4").waitFor();
  assert.deepEqual(await Promise.all(["C1", "C2", "C3", "C4"].map(id => chip(id).textContent())), ["in progress · autopilot on", "in progress · autopilot off", "stopped", "unknown"]);
  const once = (text, id) => assert.equal(text.split(id).length - 1, 1, `${id} once: ${text}`);
  for (const id of ["C1", "C2"]) {
    assert.match(await page.locator(`.chip[data-chief$="/${id}"] b`).textContent(), new RegExp(`^(Claude|Codex) · ${id}$`), "F-T1096-11: the chip names the chief as 'Claude · C1'");
    once(await page.locator(`button.chip[data-chief$="/${id}"]`).textContent(), id);
  }
  const stopped = await page.locator('.chief-box[data-chief$="/C3"] h2').textContent();
  assert.match(stopped, /^(Claude|Codex) · C3\b/, "F-T1096-11: a stopped chief reads 'Claude · C3' too");
  once(stopped, "C3");
  await w.shot("t1059-chips");
});

test("F-T1059-21: a chief's default name and its menu's Started row show the same local time", async t => {
  const w = await openBoard(t, { path: "/app/#agents" }), { page } = w;
  await page.locator(".scope a", { hasText: "sample-app" }).click();
  const name = await page.locator('.chip[data-chief$="/C1"] .faint').first().textContent();
  await page.getByRole("button", { name: "More about C1" }).click();
  const started = await page.locator(".menu .facts dt", { hasText: "Started" }).locator("xpath=following-sibling::dd[1]").textContent();
  assert.ok(!name.includes("UTC") && (name === started || name.endsWith(` · ${started}`)), `"${name}" ends with "${started}"`);
  await w.shot("t1059-chief-started");
});

test("F-T1059-23: a double click on Send answer sends one answer and shows no refusal", async t => {
  const w = await openBoard(t), { page } = w;
  await w.pair();
  await page.locator(".nav [data-bar=needs]").click();
  await page.getByRole("radio", { name: /^no/ }).check();
  await page.getByRole("button", { name: "Send answer" }).dblclick();
  await page.getByText(/^You answered G1: no\. Recorded in the logbook\./).waitFor();
  assert.equal(w.posts("answer"), 1, "one answer was sent");
  await w.settled();
  assert.equal(await page.getByText(/^Not recorded/).count(), 0, "no refusal under the recorded answer");
  assert.equal(JSON.parse(w.gate("G1").answered).answer, "no");
  await w.shot("t1059-double-send");
});

test("T1125: one click on the chief's link pairs a fresh browser, takes the key out of the address bar and the history, and a second browser that opens it can unpair every browser", async t => {
  const w = await openBoard(t);
  const key = startLink(w.stateDir), link = `${w.origin}/app/#pair=${key}`;
  const page = await w.context.newPage();
  await page.goto(link);
  await page.getByText("This browser is paired. You can now answer questions and send from the board. The link is used up.").waitFor();
  assert.match(page.url(), new RegExp(`^${w.origin}/app/#now$`), "the key left the address bar");
  if (SHOTS) await page.screenshot({ path: join(SHOTS, "t1125-paired.png") });
  await page.goBack();
  assert.equal(page.url(), "about:blank", "no history entry keeps the key: the entry before the board is the new tab's blank page");
  await page.goForward();
  assert.match(page.url(), new RegExp(`^${w.origin}/app/#now$`), "the board's own entry has no key");
  await page.locator("[data-part=needs]").waitFor();
  assert.equal(await readsOnly(page).count(), 0, "the page no longer says that it only reads");
  await page.locator(".nav [data-bar=needs]").click();
  await page.getByRole("button", { name: "Send answer" }).waitFor();
  assert.equal(w.posts("pair"), 1, "the link is sent once");

  const other = await w.context.browser().newContext();
  t.after(() => other.close());
  const second = await other.newPage();
  await second.goto(link);
  await second.getByText(/^Another browser on this Mac used this link at \d\d:\d\d\. This browser still reads only\./).waitFor();
  assert.match(second.url(), new RegExp(`^${w.origin}/app/#now$`));
  if (SHOTS) await second.screenshot({ path: join(SHOTS, "t1125-used.png") });
  await second.getByRole("button", { name: "Unpair every browser" }).click();
  await second.getByText(/^Every browser is unpaired: each one reads only now\./).waitFor();
  assert.deepEqual(JSON.parse(readFileSync(join(w.stateDir, "paired.json"), "utf8")).browsers, [], "no browser is paired now");
  await page.getByRole("radio", { name: /^no/ }).check();
  await page.getByRole("button", { name: "Send answer" }).click();
  await readsOnly(page).waitFor();
  assert.ok(!w.gate("G1").answered, "the first browser writes nothing after the unpair");

  const late = await other.newPage();
  await late.goto(`${w.origin}/app/#pair=${startLink(w.stateDir, Date.now() - 11 * 60_000)}`);
  await late.getByText(/^This link expired at \d\d:\d\d: a link works for 10 minutes\./).waitFor();
  const wrong = await other.newPage();
  await wrong.goto(`${w.origin}/app/#pair=${"A".repeat(43)}`);
  await wrong.getByText(/^The board does not know this link: it is not a link of this board, or it is older than the board's last 8 links\./).waitFor();
  assert.deepEqual(w.problems, []);
});

test("F-T1159-11, F-T1159-12: a link pasted into a board tab that is open pairs it at once; a link older than the last 8 says so, not that it is another board's", async t => {
  const w = await openBoard(t);
  const other = await w.context.browser().newContext();
  t.after(() => other.close());
  const page = await other.newPage();
  await page.goto(`${w.origin}/app/#now`);
  await readsOnly(page).waitFor();
  const key = startLink(w.stateDir);
  await page.evaluate(key => { location.hash = `#pair=${key}`; }, key);
  await page.getByText("This browser is paired. You can now answer questions and send from the board. The link is used up.").waitFor();
  assert.match(page.url(), new RegExp(`^${w.origin}/app/#now$`), "the key left the address bar");
  await readsOnly(page).waitFor({ state: "detached" });
  for (let n = 0; n < 9; n++) startLink(w.stateDir);
  await page.evaluate(key => { location.hash = `#pair=${key}`; }, key);
  await page.getByText(/^This browser is paired already\./).waitFor();
  const fresh = await (await w.context.browser().newContext()).newPage();
  t.after(() => fresh.context().close());
  await fresh.goto(`${w.origin}/app/#pair=${key}`);
  await fresh.getByText(/^The board does not know this link: it is not a link of this board, or it is older than the board's last 8 links\./).waitFor();
  assert.deepEqual(w.problems, []);
});

test("F-T1129-1: the link's note shows its outcome also when the board's answer comes back right after the note first shows, before its effects run", async t => {
  const w = await openBoard(t);
  const other = await w.context.browser().newContext();
  t.after(() => other.close());
  const page = await other.newPage();
  await page.addInitScript(() => {
    const real = window.fetch;
    window.fetch = async (url, init) => {
      const response = await real(url, init);
      if (!String(url).endsWith("/api/pair")) return response;
      const json = await response.json(), answer = { ok: response.ok, status: response.status, json: async () => json };
      return new Promise(done => {
        let watch = null;
        const shown = () => { if (!document.querySelector(".pair-note")) return false; watch?.disconnect(); done(answer); return true; };
        if (!shown()) { watch = new MutationObserver(shown); watch.observe(document, { childList: true, subtree: true }); }
      });
    };
  });
  await page.goto(`${w.origin}/app/#pair=${startLink(w.stateDir)}`);
  await page.getByText("This browser is paired. You can now answer questions and send from the board. The link is used up.").waitFor();
  await readsOnly(page).waitFor({ state: "detached" });
});

test("F-T1125-9: after a newer link exists, the owner still finds Unpair every browser on the used, expired and replaced notes, and it unpairs the unknown browser", async t => {
  const w = await openBoard(t);
  const first = startLink(w.stateDir), unknown = await w.context.newPage();
  await unknown.goto(`${w.origin}/app/#pair=${first}`);
  await unknown.getByText(/^This browser is paired\./).waitFor();
  startLink(w.stateDir);
  const owner = await w.context.browser().newContext();
  t.after(() => owner.close());
  const open = async (key, note) => {
    const page = await owner.newPage();
    await page.goto(`${w.origin}/app/#pair=${key}`);
    await page.getByText(note).waitFor();
    await page.getByRole("button", { name: "Unpair every browser" }).waitFor();
    return page;
  };
  await open(first, /^Another browser on this Mac used this link at \d\d:\d\d\./);
  await open(startLink(w.stateDir, Date.now() - 11 * 60_000), /^This link expired at \d\d:\d\d/);
  const older = startLink(w.stateDir);
  startLink(w.stateDir);
  const replaced = await open(older, /^A newer link replaced this one\./);
  if (SHOTS) await replaced.screenshot({ path: join(SHOTS, "t1125-replaced.png") });
  await replaced.getByRole("button", { name: "Unpair every browser" }).click();
  await replaced.getByText(/^Every browser is unpaired: each one reads only now\./).waitFor();
  await unknown.locator(".nav [data-bar=needs]").click();
  await unknown.getByRole("radio", { name: /^no/ }).check();
  await unknown.getByRole("button", { name: "Send answer" }).click();
  await readsOnly(unknown).waitFor();
  assert.ok(!w.gate("G1").answered, "the unknown browser writes nothing after the unpair");
  assert.deepEqual(w.problems, []);
});

test("F-T1059-26: a tab opened before the pairing picks up a pairing made in another tab, and its write keeps that tab's token", async t => {
  const w = await openBoard(t, { path: "/app/#agents" }), { page } = w;
  await page.locator(".scope a", { hasText: "sample-app" }).click();
  const other = await w.context.newPage();
  await other.goto(`${w.origin}/app/#now`);
  await (await pairPage(other)).getByLabel("Pairing code").fill(/Pairing code: (\S+)/.exec(await w.pairText())[1]);
  await other.getByRole("button", { name: "Pair", exact: true }).click();
  await other.getByText("This browser is paired.").waitFor();
  const token = await other.evaluate(() => localStorage.getItem("board-token"));
  await page.getByRole("button", { name: "More about C2" }).click();
  await page.getByLabel("Name").fill("Codex desk");
  await page.getByRole("button", { name: "Rename" }).click();
  await page.getByText("C2 is named \"Codex desk\" now.").waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem("board-token")), token, "the pairing of the other tab stays");
});

test("F-T1059-46: a shadow cookie on /api does not refuse the paired browser, and a 401 does not erase the stored token", async t => {
  const w = await openBoard(t, { path: "/app/#agents" }), { page } = w;
  await page.locator(".scope a", { hasText: "sample-app" }).click();
  await w.pair();
  const token = await page.evaluate(() => localStorage.getItem("board-token"));
  await w.context.addCookies([{ name: "sage_board", value: "B".repeat(43), domain: "127.0.0.1", path: "/api" }]);
  const rename = async name => {
    await page.getByRole("button", { name: "More about C2" }).click();
    await page.getByLabel("Name").fill(name);
    await page.getByRole("button", { name: "Rename" }).click();
  };
  await rename("Codex desk");
  await page.getByText("C2 is named \"Codex desk\" now.").waitFor();
  await page.keyboard.press("Escape");
  writeFileSync(join(w.stateDir, "paired.json"), JSON.stringify({ browsers: [] }));
  await rename("Codex desk two");
  await page.getByText("Pair this browser to rename the chief.").waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem("board-token")), token, "a 401 asks to pair again, and keeps the stored token");
});

test("F-T1059-36: the Read the full question link follows a theme switch on an open question", async t => {
  const w = await openBoard(t), { page } = w;
  await page.locator(".nav [data-bar=needs]").click();
  const link = page.getByRole("link", { name: "Read the full question" });
  await link.waitFor();
  assert.doesNotMatch(await link.getAttribute("href"), /theme=/);
  await page.getByRole("button", { name: "Board menu" }).click();
  await page.getByRole("button", { name: /^Light or dark/ }).click();
  await page.keyboard.press("Escape");
  await page.locator('.facts-line a[href$="?theme=light"]').waitFor();
  assert.match(await link.getAttribute("href"), /\?theme=light$/);
  await page.getByRole("button", { name: "Board menu" }).click();
  await page.getByRole("button", { name: /^Light or dark/ }).click();
  await page.keyboard.press("Escape");
  await page.locator('.facts-line a:not([href*="theme="])').waitFor();
  assert.doesNotMatch(await link.getAttribute("href"), /theme=/);
});

test("F-T1059-44: the rename field of a chief whose name is shown with its id starts with the stored name, so a plain Rename keeps it", async t => {
  const w = await openBoard(t, { path: "/app/#agents" }), { page } = w;
  await page.locator(".scope a", { hasText: "sample-app" }).click();
  for (const id of ["C1", "C2"]) claude.sage(["chief", "name", id, "Desk", "--project", w.project], w.env);
  await w.pair();
  await page.locator(`.chip[data-chief$="/C2"]`).filter({ hasText: "Desk" }).waitFor();
  await page.getByRole("button", { name: "More about C2" }).click();
  assert.equal(await page.getByLabel("Name").inputValue(), "Desk");
  await page.getByRole("button", { name: "Rename" }).click();
  await page.getByText("C2 is named \"Desk\" now.").waitFor();
  assert.equal(JSON.parse(readFileSync(join(w.dir, "chief-names.json"), "utf8")).C2, "Desk");
});

test("F-T1059-43: a write that the board stops waiting for says one thing: not confirmed yet, and it may still finish", async t => {
  const w = await openBoard(t, { write: job => writeInWorker(job, { timeout: 0 }) }), { page } = w;
  await w.pair();
  await page.locator(".nav [data-bar=needs]").click();
  await page.getByRole("radio", { name: /^no/ }).check();
  await page.getByRole("button", { name: "Send answer" }).click();
  const said = page.getByRole("alert").filter({ hasText: /^Not confirmed yet: the logbook was busy\. The write may still finish: reload the board to see it before you try again\.$/ });
  await said.waitFor();
  assert.equal(await page.getByText(/Not recorded/).count(), 0, "no \"Not recorded\" before a write that may still finish");
  await w.shot("t1059-write-timeout");
});

test("F-T1076-13: a write whose connection drops after the server got it says that it may have landed, not that nothing was written", async t => {
  const w = await openBoard(t), { page } = w;
  await w.pair();
  await w.context.route(`${w.origin}/api/answer`, async route => {
    await route.fetch({ headers: { ...await route.request().allHeaders(), "sec-fetch-site": "same-origin" } });
    await route.abort("connectionreset");
  });
  await page.locator(".nav [data-bar=needs]").click();
  await page.getByRole("radio", { name: /^no/ }).check();
  await page.getByRole("button", { name: "Send answer" }).click();
  await page.getByRole("alert").filter({ hasText: /^The board lost its connection to its server on this Mac, so it cannot say whether the write landed\. Reload the board to see it before you try again\.$/ }).waitFor();
  assert.equal(await page.getByText(/Not recorded|Nothing was written/).count(), 0, "no claim that the write did not land");
  assert.equal(JSON.parse(w.gate("G1").answered).answer, "no", "the write landed");
});

test("F-T1077-9: only a kept message gets the reader link", async t => {
  const w = await openBoard(t), { page } = w;
  await w.pair();
  rmSync(join(w.dir, "gates", "G2.json"));
  const question = id => page.goto(`${w.origin}/app/#question?key=${encodeURIComponent(`shared/${basename(w.dir)}/${id}`)}`);
  await question("G2");
  await page.locator("#question-h").filter({ hasText: "Crash reports: send them on their own, or ask each time?" }).waitFor();
  assert.equal(await page.getByRole("link", { name: "Read the full question" }).count(), 0);
  await question("G1");
  await page.locator("#question-h").filter({ hasText: MESSAGE.title }).waitFor();
  assert.equal(await page.getByRole("link", { name: "Read the full question" }).count(), 1);
});
