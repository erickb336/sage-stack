import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { requireBrowser } from "./browser-prerequisite.mjs";
import { largeFolder, writeLargeLogbooks } from "./fixtures/board-large.mjs";
import { boardCommandPort } from "./fixtures/board-port.mjs";
import { editTable } from "./fixtures/logbook-edit.mjs";
import { quietBoard } from "./fixtures/quiet-board.mjs";
import { countRowRenders } from "./fixtures/react-renders.mjs";

const TIMES = 15, STARTS = 5;
const board = resolve(process.argv[2] ?? new URL("../plugins/sage/board", import.meta.url).pathname);
const { createBoardServer, loadBoardApp } = await import(pathToFileURL(join(board, "server.mjs")));
const ms = list => { const sorted = [...list].sort((a, b) => a - b); return { middle: Math.round(sorted[Math.floor(sorted.length / 2)]), worst: Math.round(sorted.at(-1)) }; };
const chromium = requireBrowser(), dir = mkdtempSync(join(tmpdir(), "sage-board-speed-")), logbooks = join(dir, "logbooks"), result = {};
const USEFUL = "main :is([data-rung=question], [data-rung=behind], [data-part=needs])";
process.env.SAGE_WORKTREES = join(dir, "worktrees");
writeLargeLogbooks(logbooks, new Date().toISOString());
const start = async () => { const server = quietBoard({ sources: [{ id: "shared", path: logbooks, label: "Shared" }], port: await boardCommandPort(), app: loadBoardApp(join(board, "app")), stateDir: join(dir, "state"), pairCommand: "node /sample/board/cli.mjs board --pair" }, { create: createBoardServer }); return { server, origin: `http://127.0.0.1:${(await server.start()).port}` }; };
const browser = await chromium.launch();
const open = async (origin, width = 1440, slow = 1) => {
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
  await context.addInitScript(countRowRenders);
  await context.addInitScript(useful => {
    window.boardUseful = null; window.boardDelta = null;
    const seen = () => { if (window.boardUseful === null && document.querySelector(useful)) requestAnimationFrame(() => { window.boardUseful ??= performance.now(); }); };
    new MutationObserver(seen).observe(document, { childList: true, subtree: true });
    window.EventSource = class extends EventSource { constructor(...args) { super(...args); for (const type of ["model", "delta"]) this.addEventListener(type, event => { window.boardModel = event.data.length; window.boardDelta = performance.now(); }); } };
  }, USEFUL);
  const page = await context.newPage();
  if (slow > 1) await (await context.newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: slow });
  await page.goto(`${origin}/app/`);
  await page.waitForFunction(() => window.boardUseful !== null);
  return page;
};
const click = (page, selector) => page.evaluate(selector => new Promise(done => {
  const from = performance.now(), commits = window.boardCommits.length;
  document.querySelector(selector).click();
  const look = () => { if (window.boardCommits.length === commits) return requestAnimationFrame(look); const channel = new MessageChannel(); channel.port1.onmessage = () => done(performance.now() - from); channel.port2.postMessage(null); };
  requestAnimationFrame(look);
}), selector);
try {
  let { server, origin } = await start();
  await server.ready();
  await (await open(origin)).context().close();
  await server.close();
  const saved = [];
  for (let i = 0; i < STARTS; i++) {
    ({ server, origin } = await start());
    const page = await open(origin);
    saved.push(await page.evaluate(() => window.boardUseful));
    await page.context().close();
    if (i < STARTS - 1) { await server.ready(); await server.close(); }
  }
  result["first useful screen from the saved state"] = ms(saved);
  await server.ready();
  for (const [width, slow] of [[1440, 1], [390, 4]]) {
    const page = await open(origin, width, slow);
    await page.waitForTimeout(1500);
    for (const hash of await page.evaluate(() => [...document.querySelectorAll(".nav a[href^='#']")].map(link => link.getAttribute("href")))) {
      const times = [], home = await page.evaluate(() => location.hash);
      for (let i = 0; i < TIMES; i++) {
        if (!await page.evaluate(href => { const link = [...document.querySelectorAll("a[href]")].find(item => item.getAttribute("href") === href); if (!link) return false; document.querySelectorAll("[data-speed]").forEach(item => item.removeAttribute("data-speed")); link.dataset.speed = ""; return true; }, hash)) break;
        times.push(await click(page, "[data-speed]"));
        await page.evaluate(home => { history.replaceState(null, "", home || "#"); dispatchEvent(new HashChangeEvent("hashchange")); }, home);
        await page.waitForTimeout(60);
      }
      if (times.length) result[`${width} px${slow > 1 ? `, processor ${slow} times slower` : ""}: the first page to ${hash.split("?")[0]}`] = ms(times);
    }
    await page.context().close();
  }
  const page = await open(origin), changes = [], rows = [];
  for (let i = 0; i < TIMES; i++) {
    const book = join(logbooks, largeFolder(8)), name = `Changed ${i}`;
    await page.evaluate(() => { window.boardCommits.length = 0; window.boardDelta = null; });
    const at = Date.now();
    editTable(book, "tasks", list => { const task = list.find(item => item.state === "awaiting-you"); task.name = name; return list; });
    await page.waitForFunction(name => document.querySelector("main")?.textContent.includes(name) && window.boardDelta, name, { timeout: 20_000 }).catch(() => {});
    changes.push(Date.now() - at);
    rows.push(await page.evaluate(() => window.boardCommits.reduce((n, commit) => n + commit.rendered.length, 0)));
  }
  result["one changed task, from the write to the screen"] = ms(changes);
  result["rows that repaint for one changed task"] = ms(rows);
  result["bytes of the change"] = await page.evaluate(() => window.boardModel);
  await page.context().close();
  await server.close();
  for (const name of readdirSync(join(board, "app"))) if (/\.(js|css)$/.test(name)) result[`bytes of ${name.replace(/-[A-Z0-9]{8}/, "")}`] = readFileSync(join(board, "app", name)).length;
} finally { await browser.close(); rmSync(dir, { recursive: true, force: true }); }
console.log(JSON.stringify(result, null, 2));
