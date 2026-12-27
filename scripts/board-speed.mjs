import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { requireBrowser } from "./browser-prerequisite.mjs";
import { writeLargeLogbooks } from "./fixtures/board-large.mjs";
import { boardCommandPort } from "./fixtures/board-port.mjs";
import { guideLine } from "./fixtures/guide-record.mjs";
import { editTable } from "./fixtures/logbook-edit.mjs";
import { quietBoard } from "./fixtures/quiet-board.mjs";
import { countRowRenders } from "./fixtures/react-renders.mjs";

const TIMES = 15, STARTS = 5, PAGE_FILES = 14;
const board = resolve(process.argv[2] ?? new URL("../plugins/sage/board", import.meta.url).pathname);
const { createBoardServer, loadBoardApp } = await import(pathToFileURL(join(board, "server.mjs"))), { startLink } = await import(pathToFileURL(join(board, "access.mjs")));
const ms = list => { const sorted = [...list].sort((a, b) => a - b); return { middle: Math.round(sorted[Math.floor(sorted.length / 2)]), worst: Math.round(sorted.at(-1)) }; };
const chromium = requireBrowser(), dir = mkdtempSync(join(tmpdir(), "sage-board-speed-")), logbooks = join(dir, "logbooks"), result = {};
const USEFUL = "main [data-part=needs]";
process.env.SAGE_WORKTREES = join(dir, "worktrees");
writeLargeLogbooks(logbooks, new Date().toISOString());
for (const folder of readdirSync(logbooks).filter(name => name.startsWith("sample-"))) for (let task = 1; task <= 160; task++) {
  const pages = join(process.env.SAGE_WORKTREES, folder, "pages", `T${task}`);
  mkdirSync(pages, { recursive: true });
  for (let file = 1; file <= PAGE_FILES; file++) writeFileSync(join(pages, `sample-page-${file}.md`), "# Sample page\n");
  if (task < 145) continue;
  for (const version of ["v1", "v2"]) {
    mkdirSync(join(pages, "designs", version), { recursive: true });
    writeFileSync(join(pages, "designs", version, "screen.svg"), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"><rect width="320" height="200" fill="#dde4ee"/></svg>');
  }
  writeFileSync(join(pages, "notes.md"), `# Sample notes\n\n${"## A part\n\nThe list opens with no wait.\n\n".repeat(40)}`);
}
const BIG = { leads: 7, helpers: 34, agents: 239 }, HOUR = 3_600_000, [crowded] = readdirSync(logbooks).filter(name => name.startsWith("sample-")).sort(), crowdedTask = `shared/${crowded}/T159`;
editTable(join(logbooks, crowded), "runs", rows => {
  const at = hours => new Date(Date.now() - hours * HOUR).toISOString();
  return [...rows.filter(run => run.task !== "T159"), ...Array.from({ length: BIG.agents }, (_, i) => {
    const lead = Math.min(Math.floor(i / BIG.helpers), BIG.leads - 1), from = (BIG.leads - lead) * 6, nth = i - lead * BIG.helpers, start = from - nth / 8;
    return { id: `R${90_000 + i}`, task: "T159", role: nth ? ["implementer", "code-reviewer", "qa"][nth % 3] : "lead", round: "0", status: "done", started: at(start), ended: at(nth ? start - 0.1 : from - 5.5), chief: "C1" };
  })];
});
const GUIDE_LINES = 10_000;
editTable(join(logbooks, crowded), "runs", rows => { writeFileSync(join(logbooks, crowded, "guides.jsonl"), Array.from({ length: GUIDE_LINES }, (_, i) => guideLine(rows[i] ?? { ...rows[0], id: `R${100_000 + i}` }, i)).join("")); return rows; });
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
const pair = async (page, origin) => {
  await page.route("**/api/answer", () => {});
  await page.goto(`${origin}/app/#pair=${startLink(join(dir, "state"))}`);
  await page.getByRole("button", { name: "Close" }).click();
};
const act = (page, selector, type = null) => page.evaluate(([selector, type]) => new Promise(done => {
  const target = [...document.querySelectorAll(selector)].find(item => item.getClientRects().length), from = performance.now(), commits = window.boardCommits.length;
  if (type === null) target.click();
  else if (type.length > 1 && /^[A-Z]/.test(type)) target.dispatchEvent(new KeyboardEvent("keydown", { key: type, bubbles: true }));
  else { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(target, type); target.dispatchEvent(new Event("input", { bubbles: true })); }
  const look = () => { if (window.boardCommits.length === commits) return requestAnimationFrame(look); const channel = new MessageChannel(); channel.port1.onmessage = () => done(performance.now() - from); channel.port2.postMessage(null); };
  requestAnimationFrame(look);
}), [selector, type]);
const FILTER = ".find input", ON_WORK = [["the task that a card opens", ".kan a[data-task]"], ["Esc on an open task", "body", "Escape"], ["the first letter in the filter of the board", FILTER, "a"], ["the second letter", FILTER, "ap"], ["the filter cleared", FILTER, ""],
  ["the list", ".tools a[href*=list]"], ["the task that a row opens", ".wr"], ["Esc on an open task of the list", "body", "Escape"], ["the first letter in the filter of the list", FILTER, "a"], ["the filter of the list cleared", FILTER, ""], ["the board from the list", ".tools a:not([href*=list])"],
  ["the view Time", ".tools a[href*=time]"], ["the task that Time opens", ".trow"], ["Esc on an open task of Time", "body", "Escape"], ["the 7 days", ".tools a[href*=week]"], ["more rows of the 7 days", ".kmore"], ["the task that a row opens after it", ".trow"], ["Esc after it", "body", "Escape"], ["the view Order", ".tools a[href*=order]"],
  ["the task that Order opens", ".order a[data-task]"], ["Esc on an open task of Order", "body", "Escape"], ["the first letter in the filter of Order", FILTER, "a"], ["the filter of Order cleared", FILTER, ""], ["the board from Order", ".tools .pillopt"]];
const ESC = ["body", "Escape"], ON_AGENTS = [["Show more", ".agentspage > div > .kmore"], ["an agent", ".acards a[data-run]", null, ".side-facts"], ["Esc on an agent", ...ESC], ["a task from its card", ".acards a[data-task]", null, ".side-facts"],
  ["a file of the task", ".side a[href$='notes.md']", null, "iframe"], ["back to the task", "dialog .up"], ["a design", ".side a[href$=design]", null, ".ver img"], ["back from the design", "dialog .up"], ["a milestone", "dialog a[href*='open=m.']"], ["Esc on a milestone", ...ESC]];
const GUIDE = "[data-guide=principle-prove-it-works] a", ON_GUIDES = [["the view", ".tools a[href*=guides]", null, ".gtotal"], ["the first letter in the filter", FILTER, "t"], ["the filter cleared", FILTER, ""], ["a guide", GUIDE, null, "iframe"], ["Esc on a guide", ...ESC], ["Show more", ".kmore"], ["back to At work", ".tools .pillopt"]];
const filledAt = selector => {
  const item = document.querySelector(selector), page = item?.contentDocument;
  return (item?.tagName === "IFRAME" ? page?.body?.textContent.trim() && page.readyState === "complete" : item?.tagName === "IMG" ? item.complete && item.naturalWidth : item) && performance.now();
};
const linkTo = (page, id, open) => page.evaluate(([id, open]) => document.body.append(Object.assign(document.createElement("a"), { id, href: `#work?open=${encodeURIComponent(open)}`, textContent: id })), [id, open]);
const OF_TASK = [["the panel of a task with 239 agents", "#sample-task", null, ".side-facts"], ["its agents over time", ".strip", null, ".lanes"], ["another lead", ".lead[aria-expanded=false]"], ["Show more agents", ".lanes .kmore"], ["back to its panel", "dialog .up", null, ".side-facts"], ["Esc on its panel", ...ESC]];
const JUMP = ".jump input", ON_JUMP = [["the box opens", ".jump-b"], ["the first letter", JUMP, "s"], ["the second letter", JUMP, "se"], ["the third letter", JUMP, "sea"], ["120 letters", JUMP, "search ".repeat(17).trim()], ["the field cleared", JUMP, ""], ["an arrow key", JUMP, "ArrowDown"], ["Esc", JUMP, "Escape"]];
const QUESTIONS = 9, ON_NEEDS = [["another question from the list", ".qi:not([aria-current])"], ["an answer, then the next question", "#ask button[data-key]:enabled"]];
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
    const bar = await page.locator(".nav a[data-bar]").evaluateAll(links => links.map(link => link.dataset.bar)), times = new Map(bar.map(name => [name, []]));
    for (let i = 0; i < TIMES; i++) for (const name of [...bar.slice(1), bar[0]]) {
      times.get(name).push(await act(page, `.nav a[data-bar=${name}]`));
      await page.waitForTimeout(60);
    }
    const where = `${width} px${slow > 1 ? `, processor ${slow} times slower` : ""}`;
    for (const [name, list] of times) result[`${where}: a click to ${name}`] = ms(list);
    await act(page, ".nav a[data-bar=work]");
    await page.waitForTimeout(500);
    if (await page.locator(FILTER).count()) {
      const work = new Map(ON_WORK.map(([name]) => [name, []]));
      for (let i = 0; i < TIMES; i++) for (const [name, ...how] of ON_WORK) { work.get(name).push(await act(page, ...how)); await page.waitForTimeout(120); }
      for (const [name, list] of work) result[`${where}, Work: ${name}`] = ms(list);
    }
    await act(page, ".nav a[data-bar=agents]");
    if (await page.locator(".agentspage").count()) {
      const agents = new Map();
      const add = (name, time) => agents.set(name, [...agents.get(name) ?? [], time]);
      for (let i = 0; i < TIMES; i++) {
        for (const [name, selector, type, full] of ON_AGENTS) {
          await page.waitForSelector(selector);
          await page.waitForTimeout(120);
          const from = await page.evaluate(() => performance.now());
          add(name, await act(page, selector, type));
          if (full) add(`${name}, with all its content`, await (await page.waitForFunction(filledAt, full)).jsonValue() - from);
        }
        await act(page, ".nav a[data-bar=now]");
        await act(page, ".nav a[data-bar=agents]");
      }
      for (const [name, list] of agents) result[`${where}, Agents: ${name}`] = ms(list);
    }
    if (await page.locator(".tools a[href*=guides]").count()) {
      const guides = new Map(), add = (name, time) => guides.set(name, [...guides.get(name) ?? [], time]);
      for (let i = 0; i < TIMES; i++) for (const [name, selector, type, full] of ON_GUIDES) {
        await page.waitForTimeout(120);
        if (name === "Show more" && !await page.locator(selector).count()) continue;
        const from = await page.evaluate(() => performance.now());
        add(name, await act(page, selector, type));
        if (full) add(`${name}, with all its content`, await (await page.waitForFunction(filledAt, full)).jsonValue() - from);
      }
      for (const [name, list] of guides) result[`${where}, Guides: ${name}`] = ms(list);
      const route = [];
      for (let i = 0; i < TIMES; i++) { const from = performance.now(), answer = await (await fetch(`${origin}/app/guides`)).text(); route.push(performance.now() - from); result["bytes of the Guides route"] = answer.length; }
      result[`the Guides route with ${GUIDE_LINES} lines`] = ms(route);
    }
    {
      await act(page, ".nav a[data-bar=work]");
      await linkTo(page, "sample-task", crowdedTask);
      const big = new Map();
      const add = (name, time) => big.set(name, [...big.get(name) ?? [], time]);
      for (let i = 0; i < TIMES; i++) {
        for (const [name, selector, type, full] of OF_TASK) {
          await page.waitForTimeout(120);
          if (type !== "Escape" && !await page.locator(selector).count()) continue;
          const from = await page.evaluate(() => performance.now());
          add(name, await act(page, selector, type));
          if (full) add(`${name}, with all its content`, await (await page.waitForFunction(filledAt, full)).jsonValue() - from);
        }
      }
      for (const [name, list] of big) result[`${where}, Work: ${name}`] = ms(list);
    }
    if (await page.locator(".jump-b").count()) {
      const jump = new Map(ON_JUMP.map(([name]) => [name, []])), needs = new Map(ON_NEEDS.map(([name]) => [name, []]));
      for (let i = 0; i < TIMES; i++) for (const [name, ...how] of ON_JUMP) { jump.get(name).push(await act(page, ...how)); await page.waitForTimeout(60); }
      const opened = [];
      for (let i = 0; i < TIMES; i++) {
        await act(page, ".jump-b");
        const from = await page.evaluate(() => performance.now());
        await act(page, JUMP, String(i + 21));
        await act(page, JUMP, "Enter");
        opened.push(await (await page.waitForFunction(filledAt, ".side-facts")).jsonValue() - from);
        await act(page, ...ESC);
      }
      jump.set("a task opened right after the first letter, with all its content", opened);
      await pair(page, origin);
      await act(page, ".nav a[data-bar=needs]");
      for (let i = 0; i < QUESTIONS - 1; i++) for (const [name, ...how] of ON_NEEDS) { await page.waitForTimeout(700); needs.get(name).push(await act(page, ...how)); }
      for (const [name, list] of jump) result[`${where}, jump box: ${name}`] = ms(list);
      for (const [name, list] of needs) result[`${where}, Needs you: ${name}`] = ms(list);
    }
    await page.context().close();
  }
  const page = await open(origin), changes = [], rows = [], [, folder, id] = (await page.locator("main a[data-task]").first().getAttribute("data-task")).split("/");
  for (let i = 0; i < TIMES; i++) {
    const name = `Changed ${i}`;
    await page.evaluate(() => { window.boardCommits.length = 0; window.boardDelta = null; });
    const at = Date.now();
    editTable(join(logbooks, folder), "tasks", list => { list.find(item => item.id === id).name = name; return list; });
    await page.waitForFunction(name => document.querySelector("main")?.textContent.includes(name) && window.boardDelta, name);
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
