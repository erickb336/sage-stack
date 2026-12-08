import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { TABLES } from "../packages/sage-core/logbook-fields.mjs";
import { startLink } from "../packages/sage-board/access.mjs";
import { USERS_FOLDER } from "../packages/sage-core/pull-request.mjs";
import { bindCheckout, writeShowcaseLogbook } from "./fixtures/board-pr-checkout.mjs";
import { NOW as WALK_NOW, STAGES, KEPT_USERS_TEXT_OF_PR_41 } from "./fixtures/board-walkthrough.mjs";
import { isMain } from "./is-main.mjs";
import { quietBoard } from "./fixtures/quiet-board.mjs";
import { boardCommandPort } from "./fixtures/board-port.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const KEY = id => encodeURIComponent(`shared/sample-app-abc123/${id}`);
const b64 = text => Buffer.from(text).toString("base64url");
const PAGES = {
  dark: ["/app/", "dark", "whole"],
  light: ["/app/", "light", "whole"],
  tasks: ["/app/#tasks", "dark"],
  task: [`/app/#task?key=${KEY("T3")}`, "dark"],
  design: [`/read/${b64("shared/sample-app-abc123/T10")}/design`, "dark"],
  agents: ["/app/#agents", "dark"],
  prs: ["/app/#pull-requests", "dark"],
  "pr-graph": ["/app/#pull-requests", "dark", { width: 1280, height: 1040 }, { storage: { "board-pr-view": "graph" }, ready: ".react-flow__node" }],
  question: [`/app/#question?key=${KEY("G4")}`, "dark"],
  reader: [`/read/${b64("shared/sample-app-abc123/T10")}/question/G4`, "dark"],
  narrow: [`/app/#question?key=${KEY("G4")}`, "dark", { width: 390, height: 844 }],
  overview: ["/app/#overview", "dark"],
  phone: ["/app/", "dark", { width: 390, height: 844 }],
};
for (const name of ["question", "tasks", "pr-graph", "design", "agents"]) PAGES[`${name}-light`] = [PAGES[name][0], "light", ...PAGES[name].slice(2)];
export const SHOTS = {
  ...Object.fromEntries(Object.keys(PAGES).map(name => [name, `docs/assets/board-${name}.png`])),
  ...Object.fromEntries(Object.keys(STAGES).map(stage => [stage, `docs/assets/learn-${stage}.png`])),
};
export const SHOTS_RECORD = "docs/assets/board-shots.json";
const SAMPLE_WRITERS = ["scripts/fixtures/board-pr-checkout.mjs", "scripts/fixtures/board-walkthrough.mjs"];
function sampleSources(files, seen = new Set()) {
  for (const file of files) {
    if (seen.has(file) || !file.startsWith("scripts/")) continue;
    seen.add(file);
    sampleSources([...readFileSync(join(ROOT, file), "utf8").matchAll(/^import [^;]*?from "(\.{1,2}\/[^"]+)"/gm)].map(([, path]) => relative(ROOT, resolve(ROOT, dirname(file), path)).split("\\").join("/")), seen);
  }
  return seen;
}
const SOURCES = ["scripts/board-shots.mjs", ...sampleSources(SAMPLE_WRITERS)].sort();
export const sampleHash = () => createHash("sha256").update(SOURCES.map(file => readFileSync(join(ROOT, file), "utf8")).join("\0")).digest("hex");

const LABEL = `const b = document.createElement("div"); b.textContent = "SAMPLE DATA";
const bars = [...document.body.querySelectorAll("*")].filter(e => getComputedStyle(e).position === "fixed" && e.getBoundingClientRect().bottom >= innerHeight - 24 && e.getBoundingClientRect().height < innerHeight / 3);
const bottom = 12 + Math.max(0, ...bars.map(e => innerHeight - e.getBoundingClientRect().top));
b.style.cssText = "position:fixed;right:12px;bottom:" + bottom + "px;z-index:9999;padding:6px 10px;border-radius:8px;font:600 13px system-ui,sans-serif;background:#b3261e;color:#fff";
document.body.append(b);`;
const LAPTOP = { width: 1280, height: 800 };

function writeWalkthrough(root, stage, now) {
  const shift = Date.parse(now) - Date.parse(WALK_NOW), dir = join(root, "ramen-finder-a1b2c3");
  const moved = JSON.parse(JSON.stringify(STAGES[stage]).replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z/g, at => new Date(Date.parse(at) + shift).toISOString()));
  mkdirSync(dir, { recursive: true });
  for (const name of ["tasks", "runs", "findings", "ledger", "gates", "decisions", "milestones"]) {
    const rows = moved[name] ?? [], columns = [...TABLES[name], ...new Set(rows.flatMap(row => Object.keys(row)).filter(key => !TABLES[name].includes(key)))];
    writeFileSync(join(dir, `${name}.tsv`), [columns.join("\t"), ...rows.map(row => columns.map(column => row[column] ?? "").join("\t"))].join("\n") + "\n");
  }
  writeFileSync(join(dir, "config.json"), JSON.stringify({ name: "Ramen Finder (sample)" }));
  bindCheckout(root, join(root, "ramen-finder"), "ramen-finder-a1b2c3", now);
  if (stage === "merged") { mkdirSync(join(dir, USERS_FOLDER)); writeFileSync(join(dir, USERS_FOLDER, "T1.md"), `${KEPT_USERS_TEXT_OF_PR_41}\n`); }
  writeFileSync(join(root, "projects.tsv"), `logbook\tat\thow\nramen-finder-a1b2c3\t${now}\tinit\n`);
  writeFileSync(join(dir, "observations.json"), JSON.stringify({ version: 1, records: [{ id: "O1", task: "T1", kind: "mode", source: "chief", basis: "reported", observedAt: now, recordedAt: now, data: { session: "sample-session", autopilot: false } }] }));
}

async function serve(dir, sources) {
  const { loadBoardApp } = await import("../packages/sage-board/server.mjs");
  const stateDir = mkdtempSync(join(dir, "board-state-"));
  const server = quietBoard({ sources: [{ id: "shared", path: sources, label: "Shared" }], port: await boardCommandPort(), app: loadBoardApp(join(ROOT, "plugins/sage/board/app")), stateDir,
    pairCommand: "node <sage>/board/cli.mjs board --pair", write: () => ({ code: 1, text: "The sample records no writes." }) });
  const { port } = await server.start();
  await server.ready();
  return { base: `http://127.0.0.1:${port}`, pair: () => startLink(stateDir), close: () => server.close() };
}

async function shoot(browser, { base, pair }, path, theme, size, file, { storage = {}, ready = null } = {}) {
  const viewport = size === "whole" ? LAPTOP : size;
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme: theme, reducedMotion: "reduce" });
  try {
    await context.route("**/*", route => route.request().url().startsWith(`${base}/`) ? route.continue() : route.abort());
    await context.addInitScript(items => { for (const [key, value] of Object.entries(items)) localStorage.setItem(key, value); }, { "board-theme": theme, ...storage });
    const page = await context.newPage();
    await page.goto(`${base}/app/#pair=${pair()}`);
    await page.getByText(/^This browser is paired\./).waitFor();
    await page.goto(`${base}${path}`);
    await page.locator("main h1, h1").first().waitFor();
    await page.locator("main [data-level=all] [data-rung=reading]").waitFor({ state: "detached" });
    if (ready) await page.locator(ready).first().waitFor();
    await page.waitForTimeout(500);
    if (size === "whole") await page.setViewportSize({ ...LAPTOP, height: await page.evaluate(() => document.documentElement.scrollHeight) });
    await page.evaluate(LABEL);
    await page.screenshot({ path: join(ROOT, file) });
  } finally { await context.close(); }
}

async function main(only = process.argv.slice(2)) {
  const { chromium } = createRequire(import.meta.url)("playwright");
  const dir = mkdtempSync(join(tmpdir(), "sage-board-shots-")), saved = process.env.SAGE_WORKTREES, now = new Date().toISOString();
  process.env.SAGE_WORKTREES = join(dir, "worktrees");
  const browser = await chromium.launch({ headless: true, ...(process.env.BOARD_BROWSER_PATH ? { executablePath: process.env.BOARD_BROWSER_PATH } : {}) });
  try {
    writeShowcaseLogbook(dir, now);
    const sample = await serve(dir, join(dir, "logbooks"));
    try {
      for (const [name, [path, theme, size = LAPTOP, options]] of Object.entries(PAGES)) if (!only.length || only.includes(name)) await shoot(browser, sample, path, theme, size, SHOTS[name], options);
    } finally { await sample.close(); }
    for (const stage of Object.keys(STAGES).filter(stage => !only.length || only.includes(stage))) {
      writeWalkthrough(join(dir, stage), stage, now);
      const walk = await serve(dir, join(dir, stage));
      try { await shoot(browser, walk, `/app/#task?key=${encodeURIComponent("shared/ramen-finder-a1b2c3/T1")}`, "light", LAPTOP, SHOTS[stage]); }
      finally { await walk.close(); }
    }
  } finally {
    await browser.close();
    if (saved === undefined) delete process.env.SAGE_WORKTREES; else process.env.SAGE_WORKTREES = saved;
    rmSync(dir, { recursive: true, force: true });
  }
  writeFileSync(join(ROOT, SHOTS_RECORD), `${JSON.stringify({ sample: sampleHash(), sources: SOURCES }, null, 2)}\n`);
  console.log(`✓ ${Object.entries(SHOTS).filter(([name]) => !only.length || only.includes(name)).map(([, file]) => file).join(", ")} and ${SHOTS_RECORD}`);
}

if (isMain(import.meta.url)) await main();
