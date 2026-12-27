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
const WIDE = { width: 1440, height: 900 }, PHONE = { width: 390, height: 844 }, CROP = 560;
const PAGES = {
  dark: ["/app/", "dark", "whole"],
  light: ["/app/", "light", "whole"],
  work: ["/app/#work", "dark", WIDE],
  "work-list": ["/app/#work?view=list", "dark", WIDE],
  "work-time": ["/app/#work?view=time", "dark", "whole"],
  "work-order": ["/app/#work?view=order", "dark", "whole"],
  "work-phone": ["/app/#work", "dark", PHONE],
  task: [`/app/#work?open=${KEY("T3")}`, "dark", WIDE],
  lanes: [`/app/#work?open=${KEY("T3/agents")}`, "dark", WIDE],
  design: [`/app/#work?open=${KEY("T10/design")}`, "dark", WIDE],
  agents: ["/app/#agents", "dark", "whole"],
  guides: ["/app/#agents?view=guides", "dark", "whole"],
  guide: ["/app/#agents?view=guides&open=g.principle-prove-it-works", "dark", WIDE],
  agent: [`/app/#agents?open=${KEY("T3/R30")}`, "dark", WIDE],
  results: ["/app/#results", "dark", "whole"],
  question: [`/app/#needs?q=${KEY("G4")}`, "dark"],
  file: [`/app/#work?open=${KEY("T3/report/R5")}`, "dark", WIDE],
  jump: ["/app/#work", "dark", WIDE, "shared"],
  narrow: [`/app/#needs?q=${KEY("G4")}`, "dark", PHONE],
  phone: ["/app/", "dark", PHONE],
  ...Object.fromEntries(["dark", "light"].flatMap(theme => [
    ["needs", `/app/#needs?q=${KEY("G4")}`, { width: CROP, height: 1400, part: "#ask", high: 536 }],
    ["moves", "/app/", { width: CROP, height: 1400, part: "[data-part=work]", high: 450 }],
    ["where", "/app/#work", { width: 961, height: 900, part: ".kan", high: 490 }],
  ].map(([name, path, size]) => [`${name}${theme === "light" ? "-light" : ""}`, [path, theme, size]]))),
};
for (const name of ["question", "work", "work-time", "agents", "guides", "results"]) PAGES[`${name}-light`] = [PAGES[name][0], "light", ...PAGES[name].slice(2)];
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

const LABEL = `const b = document.createElement("div"); b.textContent = "SAMPLE DATA: every project, task and agent in this picture is invented.";
b.style.cssText = "padding:6px 12px;font:600 13px system-ui,sans-serif;text-align:left;background:#b3261e;color:#fff";
document.body.prepend(b);`;
const labelledCrop = (part, { width, high }) => {
  const label = document.body.firstElementChild;
  label.style.position = "fixed";
  const box = part.getBoundingClientRect(), x = box.x - 12, y = box.y - 12 - label.offsetHeight;
  Object.assign(label.style, { left: `${x}px`, top: `${y}px`, width: `${width}px`, boxSizing: "border-box", zIndex: 99 });
  return { x, y, width, height: box.y + high - y };
};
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

async function shoot(browser, { base, pair }, path, theme, size, find, file) {
  const viewport = size === "whole" ? LAPTOP : size;
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme: theme, reducedMotion: "reduce" });
  try {
    await context.route("**/*", route => route.request().url().startsWith(`${base}/`) ? route.continue() : route.abort());
    await context.addInitScript(items => { for (const [key, value] of Object.entries(items)) localStorage.setItem(key, value); }, { "board-theme": theme });
    const page = await context.newPage();
    await page.goto(`${base}/app/#pair=${pair()}`);
    await page.getByText(/^This browser is paired\./).waitFor();
    await page.getByRole("button", { name: "Close" }).click();
    await page.goto(`${base}${path}`);
    await page.locator("h1").first().waitFor();
    await page.locator(".sk").first().waitFor({ state: "detached" });
    await page.waitForTimeout(500);
    if (find) { await page.keyboard.press("/"); await page.keyboard.type(find); }
    await page.evaluate(LABEL);
    if (size === "whole") await page.setViewportSize({ ...LAPTOP, height: await page.evaluate(() => document.documentElement.scrollHeight) });
    const clip = size.part && await page.locator(size.part).evaluate(labelledCrop, { width: CROP, high: size.high });
    await page.screenshot({ path: join(ROOT, file), ...(clip && { clip }) });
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
      for (const [name, [path, theme, size = LAPTOP, find]] of Object.entries(PAGES)) if (!only.length || only.includes(name)) await shoot(browser, sample, path, theme, size, find, SHOTS[name]);
    } finally { await sample.close(); }
    for (const stage of Object.keys(STAGES).filter(stage => !only.length || only.includes(stage))) {
      writeWalkthrough(join(dir, stage), stage, now);
      const walk = await serve(dir, join(dir, stage));
      try { await shoot(browser, walk, `/app/#work?open=${encodeURIComponent("shared/ramen-finder-a1b2c3/T1")}`, "light", LAPTOP, null, SHOTS[stage]); }
      finally { await walk.close(); }
    }
  } finally {
    await browser.close();
    if (saved === undefined) delete process.env.SAGE_WORKTREES; else process.env.SAGE_WORKTREES = saved;
    rmSync(dir, { recursive: true, force: true });
  }
  const taken = Object.entries(SHOTS).filter(([name]) => !only.length || only.includes(name)).map(([, file]) => file).join(", ");
  if (only.length) return console.log(`✓ ${taken}. A run of some pictures keeps ${SHOTS_RECORD}: only a run of every picture records the sample.`);
  writeFileSync(join(ROOT, SHOTS_RECORD), `${JSON.stringify({ sample: sampleHash(), sources: SOURCES }, null, 2)}\n`);
  console.log(`✓ ${taken} and ${SHOTS_RECORD}`);
}

if (isMain(import.meta.url)) await main();
