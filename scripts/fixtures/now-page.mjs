import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before } from "node:test";
import { READ_LIMIT } from "../../packages/sage-core/board-reader.mjs";
import { startLink } from "../../plugins/sage/board/access.mjs";
import { createBoardServer, loadBoardApp } from "../../plugins/sage/board/server.mjs";
import { requireBrowser } from "../browser-prerequisite.mjs";
import { gitRepo, tempDir } from "../test-env.mjs";
import { writeLargeLogbooks } from "./board-large.mjs";
import { writeMovedState, writeNowState } from "./board-now.mjs";
import { boardCommandPort } from "./board-port.mjs";
import { quietBoard } from "./quiet-board.mjs";
import { countRowRenders } from "./react-renders.mjs";

const chromium = requireBrowser();
const APP = loadBoardApp(new URL("../../plugins/sage/board/app/", import.meta.url).pathname);
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

export const DAMAGED = "not a header\n", OVER_LIMIT = Buffer.alloc(READ_LIMIT.file + 1, "x");
export async function board(t, state, { writes = true, damage, as = DAMAGED, edit, guidesRoot } = {}) {
  const dir = tempDir("sage-board-now-", t), logbooks = join(dir, "logbooks"), old = join(dir, "old"), saved = process.env.SAGE_WORKTREES, now = new Date(new Date().setHours(12, 0, 0, 0));
  process.env.SAGE_WORKTREES = join(dir, "worktrees");
  const stateDir = join(dir, "state");
  if (state === "large") writeLargeLogbooks(logbooks, now.toISOString()); else if (state === "moved") writeMovedState(logbooks, old, now.toISOString()); else writeNowState(logbooks, now.toISOString(), state);
  edit?.(logbooks);
  if (damage) writeFileSync(join(logbooks, damage), as);
  const server = quietBoard({ sources: [...state === "moved" ? [{ id: "claude", path: old, label: "Claude", provider: "claude" }] : [], { id: "shared", path: logbooks, label: "Shared" }], port: await boardCommandPort(), app: APP, ...guidesRoot !== undefined && { guidesRoot }, clock: () => now.toISOString(), ...writes && { stateDir, pairCommand: "node /sample/board/cli.mjs board --pair" } }, { create: createBoardServer });
  const { port } = await server.start();
  await server.ready();
  t.after(async () => { await server.close(); if (saved === undefined) delete process.env.SAGE_WORKTREES; else process.env.SAGE_WORKTREES = saved; });
  return { origin: `http://127.0.0.1:${port}`, now, logbooks, server, stateDir };
}

export async function open(t, { origin, now }, { hash = "", width = 1440, height = 900, theme = "dark", hold = false, seen = 0 } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: theme, reducedMotion: "reduce" });
  t.after(() => context.close());
  await context.route("**/*", route => /^http:\/\/127\.0\.0\.1:\d+\//.test(route.request().url()) ? route.continue() : route.abort());
  if (hold) await context.route(`${origin}/app/events`, route => { context.give = () => route.continue(); });
  await context.addInitScript(value => origin !== "null" && localStorage.setItem("board-theme", value), theme);
  if (seen) await context.addInitScript(at => { if (origin !== "null" && !localStorage.getItem("board-seen")) localStorage.setItem("board-seen", JSON.stringify({ mark: at, lastInView: at })); }, now - seen * 3_600_000);
  await context.addInitScript(countRowRenders);
  await context.addInitScript(() => {
    const real = window.performance, neverStepsBack = { now: () => real.now() };
    let shown = real;
    Object.defineProperty(window, "performance", { get: () => shown, set: () => { shown = neverStepsBack; } });
    let every = window.setInterval;
    const ticks = [], kept = (run, ms, ...rest) => { if (ms === 60_000) ticks.push(run); return every(run, ms, ...rest); };
    Object.defineProperty(window, "setInterval", { get: () => kept, set: next => { every = next; } });
    window.boardTick = () => { for (const run of ticks) run(); };
  });
  await context.addInitScript(() => {
    const Stream = window.EventSource;
    window.boardFrames = [];
    window.EventSource = class extends Stream {
      constructor(...args) {
        super(...args);
        for (const type of ["model", "delta"]) this.addEventListener(type, event => { window.boardFrames.push(type); window.boardBytes = event.data.length; window.boardId = event.lastEventId; if (type === "model") window.boardModel = JSON.parse(event.data); });
        window.boardSend = set => { const [epoch, n] = window.boardId.split("."), at = Number(n); this.dispatchEvent(new MessageEvent("delta", { lastEventId: `${epoch}.${at + 1}`, data: JSON.stringify({ from: at, at: window.boardModel.at, set: {}, upsert: {}, remove: {}, order: {}, counts: {}, ...set }) })); };
      }
    };
  });
  const page = await context.newPage(), problems = [];
  page.on("pageerror", error => problems.push(String(error)));
  t.after(() => assert.deepEqual(problems, [], "no script error on the page"));
  await page.clock.setFixedTime(now);
  await page.goto(`${origin}/app/${hash}`);
  await page.locator(hold ? "main" : "main:not([aria-busy])").waitFor();
  return page;
}

export async function openPaired(t, f, folders, hash = "") {
  const rows = [folders].flat().map(folder => {
    const project = gitRepo(join(f.logbooks, "..", folder)), root = execFileSync("git", ["-C", project, "rev-list", "--max-parents=0", "HEAD"], { encoding: "utf8" }).trim();
    return `${project}\t${folder}\t${root}\t${f.now.toISOString()}\n`;
  });
  writeFileSync(join(f.logbooks, "bindings.tsv"), `root\tfolder\tcommits\tat\n${rows.join("")}`);
  const page = await open(t, f, { hash: `#pair=${startLink(f.stateDir)}` });
  await page.getByRole("button", { name: "Close" }).click();
  if (hash) await page.goto(`${f.origin}/app/${hash}`);
  return page;
}
export async function minutesLater(page, at, minutes) {
  await page.clock.setFixedTime(new Date(at.getTime() + minutes * 60_000));
  await page.evaluate(() => window.boardTick());
  await nextFrame(page);
}
export const hashOf = page => page.evaluate(() => location.hash);
export const nextFrame = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
export const repainted = (page, from) => page.evaluate(n => [...new Set(window.boardCommits.slice(n).flatMap(commit => commit.rendered))], from);
export const doubleClickTime = page => page.evaluate(() => { const from = performance.now(); return new Promise(done => { const look = () => performance.now() - from > 500 ? done() : setTimeout(look, 20); look(); }); });
