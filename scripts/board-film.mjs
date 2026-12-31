import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startLink } from "../packages/sage-board/access.mjs";
import { loadBoardApp } from "../packages/sage-board/server.mjs";
import { quietBoard } from "./fixtures/quiet-board.mjs";
import { boardCommandPort } from "./fixtures/board-port.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

export function refuseLocalText(text, words) {
  const found = words.find(word => text.includes(word));
  if (found) throw new Error(`a frame shows the local text ${JSON.stringify(found)}: a film shows only sample data`);
}

export const ease = p => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2);
export const mix = (a, b, p) => a + (b - a) * p;

export function noonZone(now) {
  const hours = 12 - now.getUTCHours();
  return `Etc/GMT${hours > 0 ? "-" : "+"}${Math.abs(hours)}`;
}

export async function filmBoard({ browserPath = process.env.BOARD_BROWSER_PATH, now = new Date(), writeSample, server: options }, film) {
  const { chromium } = createRequire(import.meta.url)("playwright");
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "sage-film-")));
  const saved = Object.fromEntries(["TZ", "SAGE_HOME", "SAGE_SHARED_HOME", "SAGE_WORKTREES"].map(name => [name, process.env[name]])), timezoneId = noonZone(now);
  for (const name of Object.keys(saved)) process.env[name] = name === "TZ" ? timezoneId : join(dir, name.toLowerCase());
  let browser, server;
  try {
    browser = await chromium.launch({ headless: true, ...(browserPath ? { executablePath: browserPath } : {}) });
    const sample = writeSample(dir, now.toISOString());
    const stateDir = join(dir, "board-state");
    mkdirSync(stateDir, { mode: 0o700 });
    server = quietBoard({
      sources: [{ id: "shared", label: "Shared", path: join(dir, "logbooks") }],
      port: await boardCommandPort(), app: loadBoardApp(join(ROOT, "plugins/sage/board/app")), stateDir,
      pairCommand: "node <sage>/board/cli.mjs board --pair", ...options(now),
    });
    const { port } = await server.start();
    await server.ready();
    const base = `http://127.0.0.1:${port}`, problems = [];
    const local = [dir, homedir(), ...[process.env.USER, process.env.LOGNAME].filter(name => name && name.length > 2)];
    const openBoard = async ({ theme, ...view }) => {
      const context = await browser.newContext({ deviceScaleFactor: 1, ...view, colorScheme: theme, reducedMotion: "reduce", locale: "en-US", timezoneId });
      await context.route("**/*", route => route.request().url().startsWith(`${base}/`) ? route.continue() : route.abort());
      await context.addInitScript(value => localStorage.setItem("board-theme", value), theme);
      const page = await context.newPage();
      page.on("pageerror", error => problems.push(String(error)));
      await page.goto(`${base}/app/#pair=${startLink(stateDir)}`);
      await page.getByText(/^This browser is paired\./).waitFor();
      await page.getByRole("button", { name: "Close" }).click();
      return page;
    };
    const checkFrame = text => {
      refuseLocalText(text, local);
      if (problems.length) throw new Error(`the board page failed: ${problems.join("; ")}`);
    };
    return await film({ browser, dir, base, now, sample, server, openBoard, checkFrame });
  } finally {
    await browser?.close();
    await server?.close();
    for (const [name, value] of Object.entries(saved)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
    rmSync(dir, { recursive: true, force: true });
  }
}
