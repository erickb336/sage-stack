#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { startLink } from "../packages/sage-board/access.mjs";
import { loadBoardApp } from "../packages/sage-board/server.mjs";
import { quietBoard } from "./fixtures/quiet-board.mjs";
import { writeShowcaseLogbook } from "./fixtures/board-pr-checkout.mjs";
import { isMain } from "./is-main.mjs";
import { boardCommandPort } from "./fixtures/board-port.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const TOUR = "docs/assets/board-tour.mp4";
export const VIEW = { width: 1320, height: 800 };
const FPS = 20, MARGIN = 28, BAR = 36, CAPTION = 40, BAND = 104;
const CANVAS = { width: VIEW.width + 2 * MARGIN, height: VIEW.height + BAR + BAND + 2 * MARGIN };
const FFMPEG_HELP = "The film needs ffmpeg 6 or later. Install it (macOS: brew install ffmpeg; Debian or Ubuntu: sudo apt-get install ffmpeg), or give its path in FFMPEG.";
export const CAPTIONS = {
  now: ["Now", "what needs you, what moves, what finishes next"],
  needs: ["Needs you", "the next step and the cost of each answer"],
  answer: ["Your answer", "one click sends it, and you can still undo it"],
  board: ["Work", "the step of each task, and why it waits"],
  task: ["A task", "its step, its time and what you must answer"],
  time: ["Time", "a likely finish, as a range from past tasks"],
  order: ["Order", "what is free to start, and what waits for what"],
  jump: ["Jump", "type a part of a name, and open the task"],
};
const COLORS = { bg: "#0d1117", bar: "#16161b", line: "#2c2c34", text: "#8e8e98" };

export function ffmpegCommand(env = process.env) {
  const ffmpeg = env.FFMPEG || "ffmpeg", probe = spawnSync(ffmpeg, ["-hide_banner", "-version"], { encoding: "utf8" });
  if (probe.error || probe.status !== 0) throw new Error(`${FFMPEG_HELP} (${ffmpeg}: ${probe.error?.code ?? `exit ${probe.status}`})`);
  const major = Number(/^ffmpeg version n?(\d+)\./.exec(probe.stdout)?.[1]);
  if (!(major >= 6)) throw new Error(`${FFMPEG_HELP} (${ffmpeg} says: ${probe.stdout.split("\n")[0]})`);
  return { ffmpeg, version: probe.stdout.split("\n")[0] };
}

export function refuseLocalText(text, words) {
  const found = words.find(word => text.includes(word));
  if (found) throw new Error(`a frame shows the local text ${JSON.stringify(found)}: a film shows only sample data`);
}

export function camera(rect, scale, view = VIEW) {
  const at = (size, centre) => Math.min(0, Math.max(size * (1 - scale), size / 2 - scale * centre));
  return { s: scale, tx: at(view.width, rect.x + rect.w / 2), ty: at(view.height, rect.y + rect.h / 2) };
}

export const ease = p => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2);
export const mix = (a, b, p) => a + (b - a) * p;

const DRAW = st => {
  const make = (id, css, tag = "div") => {
    let el = document.getElementById(id);
    if (!el) { el = document.createElement(tag); el.id = id; document.documentElement.append(el); }
    el.style.cssText = `position:fixed;pointer-events:none;${css}`;
    return el;
  };
  const { cam, cursor, ring } = st;
  scrollTo(0, 0);
  document.body.style.transformOrigin = "0 0";
  document.body.style.transform = cam.s === 1 && !cam.tx && !cam.ty ? "" : `translate(${cam.tx}px,${cam.ty}px) scale(${cam.s})`;
  const pointer = make("tour-cursor", `z-index:10003;left:${cursor.x - 3}px;top:${cursor.y - 2}px;width:28px;height:34px;transform:scale(${cursor.press ? 0.86 : 1});transform-origin:3px 2px`);
  if (!pointer.firstChild) pointer.innerHTML = `<svg viewBox="0 0 28 34" width="28" height="34"><path d="M3 2 L3 26 L9.5 20 L14 30.5 L18.4 28.6 L14 18.6 L22.6 18.6 Z" fill="#fff" stroke="#111" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
  make("tour-ring", ring ? `z-index:10002;left:${ring.x - ring.r}px;top:${ring.y - ring.r}px;width:${2 * ring.r}px;height:${2 * ring.r}px;border-radius:50%;border:3px solid rgba(154,162,255,${ring.a});background:rgba(154,162,255,${ring.a * 0.25})` : "display:none");
};

const FONT = "ui-sans-serif,-apple-system,system-ui,sans-serif";
const SAMPLE = `padding:5px 10px;border-radius:999px;font:600 20px/1 ${FONT};letter-spacing:.02em;background:#3a1f0a;color:#fbbf24;border:1px solid #6b4210`;
const WINDOW = `<body style="margin:0;background:transparent">
  <div style="position:absolute;left:${MARGIN - 1}px;top:${MARGIN - 1}px;width:${VIEW.width}px;height:${VIEW.height + BAR + BAND}px;border:1px solid ${COLORS.line};border-radius:12px;box-shadow:0 0 0 3000px ${COLORS.bg};overflow:hidden">
    <div style="height:${BAR}px;background:${COLORS.bar};border-bottom:1px solid ${COLORS.line};box-sizing:border-box;display:flex;align-items:center;padding:0 14px;gap:8px;position:relative">
      <i style="width:12px;height:12px;border-radius:50%;background:#ff5f57"></i><i style="width:12px;height:12px;border-radius:50%;background:#febc2e"></i><i style="width:12px;height:12px;border-radius:50%;background:#28c840"></i>
      <span style="position:absolute;left:0;right:0;text-align:center;font:500 13px/1 ${FONT};color:${COLORS.text}">sage board</span>
      <span style="position:absolute;right:12px;${SAMPLE}">SAMPLE DATA</span>
    </div>
  </div></body>`;

const BAND_PAGE = `<body style="margin:0;height:${BAND}px;box-sizing:border-box;background:${COLORS.bar};border-top:1px solid ${COLORS.line};display:flex;align-items:center;justify-content:center;overflow:hidden"><div id="cap"></div></body>`;
const SHOW_CAPTION = ({ cap, px, font }) => {
  const el = document.getElementById("cap"), part = (tag, value, css) => Object.assign(document.createElement(tag), { textContent: value, style: css });
  el.style.cssText = `display:flex;gap:${px * 0.5}px;white-space:nowrap;font:500 ${px}px/1.2 ${font};color:#ededf0;opacity:${cap.a};transform:translateY(${(1 - cap.a) * px * 0.375}px)`;
  el.replaceChildren(part("b", cap.parts[0], "font-weight:650"), part("span", cap.parts[1], "color:#b9b9c2"));
};

function director(page, shot, st) {
  const play = async (seconds, step = () => {}) => {
    const count = Math.max(1, Math.round(seconds * st.fps));
    for (let i = 1; i <= count; i++) { step(i / count); await shot(); }
  };
  const box = async locator => { const r = await locator.boundingBox(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
  const moveCamera = (to, seconds) => {
    const from = { ...st.cam };
    return play(seconds, p => { const e = ease(p); st.cam = { s: mix(from.s, to.s, e), tx: mix(from.tx, to.tx, e), ty: mix(from.ty, to.ty, e) }; });
  };
  const moveCursor = (to, seconds) => {
    const from = { ...st.cursor };
    return play(seconds, p => { const e = ease(p); st.cursor.x = mix(from.x, to.x, e); st.cursor.y = mix(from.y, to.y, e) - Math.sin(Math.PI * e) * 18; });
  };
  const caption = async parts => {
    await play(0.125, p => { st.cap.a = 1 - p; });
    st.cap.parts = parts;
    await play(0.125, p => { st.cap.a = p; });
  };
  const centre = r => ({ x: r.x + Math.min(r.w / 2, 60), y: r.y + r.h / 2 + 3 });
  const click = async (locator, then) => {
    await moveCursor(centre(await box(locator)), 0.7);
    await play(0.15);
    st.cursor.press = true; st.ring = { x: st.cursor.x, y: st.cursor.y, r: 8, a: 0.9 };
    await shot();
    st.cursor.press = false;
    await locator.click();
    await then();
    await page.waitForTimeout(300);
    const at = { ...st.ring };
    await play(0.35, p => { st.ring = { x: at.x, y: at.y, r: mix(8, 30, p), a: 0.9 * (1 - p) }; });
    st.ring = null;
  };
  return { play, box, moveCamera, caption, click };
}

async function film(page, base, shot, st) {
  const whole = { s: 1, tx: 0, ty: 0 }, { play, box, moveCamera, caption, click } = director(page, shot, st);
  const opens = selector => () => page.locator(selector).first().waitFor(), closes = selector => () => page.locator(selector).waitFor({ state: "detached" });
  const scene = async (key, seconds) => { await caption(CAPTIONS[key]); await play(seconds); };

  await page.goto(`${base}/app/#now`);
  await opens("[data-part=needs]")();
  await page.mouse.move(-10, -10);
  await page.waitForTimeout(500);
  await play(4.5);

  await click(page.locator(".nav a[data-bar=needs]"), opens("#ask .opts dl"));
  await caption(CAPTIONS.needs);
  await moveCamera(camera({ ...await box(page.locator("#ask")), h: 530 }, 1.45), 0.9);
  await play(3.6);
  await moveCamera(whole, 0.7);
  await click(page.locator("#ask .opts button").first(), opens(".sent"));
  await caption(CAPTIONS.answer);
  await moveCamera(camera(await box(page.locator(".sent").first()), 1.45), 0.9);
  await play(3);
  await moveCamera(whole, 0.7);

  await click(page.locator(".nav a[data-bar=work]"), opens(".kan [data-task]"));
  await scene("board", 4.5);
  await click(page.locator(".kan [data-task]", { hasText: "Sample crash reports" }), opens(".side .folds"));
  await scene("task", 4.5);
  await click(page.locator(".panel").getByRole("button", { name: "Close" }), closes(".side"));
  await click(page.locator(".pills a", { hasText: "Time" }), opens(".pills a[aria-current]:has-text('Time')"));
  await scene("time", 4.5);
  await click(page.locator(".pills a", { hasText: "Order" }), opens(".order"));
  await scene("order", 4.5);

  await click(page.getByRole("button", { name: /^Jump to anything/ }), opens(".jump-top input"));
  await caption(CAPTIONS.jump);
  for (const letter of "shared") { await page.keyboard.type(letter); await play(0.15); }
  await play(1.5);
  await page.keyboard.press("Enter");
  await opens(".side .folds")();
  await play(3);
}

export function encode({ ffmpeg, fps = FPS, frames, window, captions, out }) {
  const frame = `[0]pad=${CANVAS.width}:${CANVAS.height}:${MARGIN}:${MARGIN + BAR}[page];[page][2]overlay=${MARGIN}:${MARGIN + BAR + VIEW.height}[band];[band][1]overlay=shortest=1`;
  const encoding = ["-filter_complex", `${frame},format=yuv420p`, "-c:v", "libx264", "-preset", "veryslow", "-crf", "30", "-tune", "stillimage", "-movflags", "+faststart", "-an", out];
  const noRestartOnRgbaFrame = folder => ["-reinit_filter", "0", "-framerate", String(fps), "-i", join(folder, "%04d.png")];
  const done = spawnSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", ...noRestartOnRgbaFrame(frames), "-loop", "1", "-framerate", String(fps), "-i", window, ...noRestartOnRgbaFrame(captions), ...encoding], { encoding: "utf8" });
  if (done.status !== 0) throw new Error(`ffmpeg could not write ${out}: ${done.stderr || done.error}`);
}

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

export async function record({ fps = FPS, browserPath, framesDir = null, out = TOUR } = {}) {
  const { ffmpeg, version } = ffmpegCommand();
  if (framesDir) {
    mkdirSync(framesDir, { recursive: true });
    if (readdirSync(framesDir).length) throw new Error(`--frames needs a new or empty folder, so that the video takes only this run's frames: ${framesDir} is not empty`);
  }
  return filmBoard({
    browserPath, writeSample: (dir, now) => writeShowcaseLogbook(dir, now, process.env.SAGE_WORKTREES),
    server: () => ({ write: () => ({ code: 0, text: "Sample: the answer is not written." }) }),
  }, async ({ browser, dir, base, openBoard, checkFrame }) => {
    const frames = framesDir ? resolve(framesDir) : join(dir, "frames");
    mkdirSync(frames, { recursive: true });
    const windowPage = await browser.newPage({ viewport: CANVAS, deviceScaleFactor: 1 });
    await windowPage.setContent(WINDOW);
    await windowPage.screenshot({ path: join(dir, "window.png"), omitBackground: true });
    await windowPage.close();
    const band = await browser.newPage({ viewport: { width: VIEW.width, height: BAND }, deviceScaleFactor: 1 }), caps = join(dir, "captions");
    await band.setContent(BAND_PAGE);
    mkdirSync(caps);

    const page = await openBoard({ theme: "dark", viewport: VIEW });
    const st = { fps, cam: { s: 1, tx: 0, ty: 0 }, cursor: { x: 1180, y: 560, press: false }, ring: null, cap: { parts: CAPTIONS.now, a: 1 } };
    let count = 0, lastCap = null;
    const scenes = [];
    const shot = async () => {
      await page.evaluate(DRAW, st);
      const seen = await page.evaluate(() => ({ text: document.body.innerText, heading: document.querySelector("main h1")?.textContent ?? "" }));
      checkFrame(seen.text);
      const scene = { caption: st.cap.parts[0], heading: seen.heading };
      if (JSON.stringify(scene) !== JSON.stringify(scenes.at(-1))) scenes.push(scene);
      const name = `${String(count++).padStart(4, "0")}.png`, file = join(frames, name), cap = JSON.stringify(st.cap);
      await page.screenshot({ path: file });
      if (cap === lastCap?.cap) copyFileSync(lastCap.file, join(caps, name));
      else { await band.evaluate(SHOW_CAPTION, { cap: st.cap, px: CAPTION, font: FONT }); await band.screenshot({ path: join(caps, name) }); lastCap = { cap, file: join(caps, name) }; }
      return file;
    };
    await film(page, base, shot, st);
    const target = resolve(ROOT, out);
    encode({ ffmpeg, fps, frames, window: join(dir, "window.png"), captions: caps, out: target });
    return { out, bytes: statSync(target).size, frames: count, seconds: count / fps, ffmpeg: version, scenes };
  });
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2), option = name => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
  try {
    const done = await record({ browserPath: option("--browser"), framesDir: option("--frames") });
    console.log(`✓ ${done.out}: ${done.frames} frames, ${done.seconds.toFixed(2)} s at ${FPS} fps, ${(done.bytes / 1e6).toFixed(2)} MB (${done.ffmpeg})`);
  } catch (error) { console.error(error.message); process.exit(1); }
}
