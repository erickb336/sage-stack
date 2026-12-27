#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { STAGE, STAGE_PAGE, drawStage, installFilmInBoardPage } from "./board-clip-stage.mjs";
import { still, story } from "./board-clip-films.mjs";
import { tabs, tabsStill } from "./board-tabs-films.mjs";
import { ffmpegCommand, filmBoard } from "./board-tour.mjs";
import { clipLogbook } from "./fixtures/board-clip-data.mjs";
import { tabsLogbook } from "./fixtures/board-tabs-data.mjs";
import { isMain } from "./is-main.mjs";

const ASSETS = fileURLToPath(new URL("../docs/assets", import.meta.url));
const FPS = 30, MINUTE = 60_000;
export const CLIPS = {
  story: { page: "work", ready: ".kan [data-task]", sample: clipLogbook, files: {
    "board-story-dark.avif": { theme: "dark", play: story }, "board-story-light.avif": { theme: "light", play: story },
    "board-still-dark.png": { theme: "dark", play: still }, "board-still-light.png": { theme: "light", play: still },
  } },
  tabs: { page: "now", ready: "#root [data-part=needs] .b:enabled", sample: tabsLogbook, now: new Date("2027-01-14T12:14:00Z"), files: {
    "board-tabs-dark.avif": { theme: "dark", play: tabs }, "board-tabs-light.avif": { theme: "light", play: tabs },
    "board-tabs-still.png": { theme: "dark", play: tabsStill },
  } },
};
const USAGE = `usage: npm run clip [-- <name>]
It films the real board with sample data, and writes the files of each clip in docs/assets again. With a name, it films only that clip:
${Object.entries(CLIPS).map(([name, { files }]) => `  ${name.padEnd(5)}  ${Object.keys(files).join(", ")}`).join("\n")}`;
const frameFile = (folder, number) => join(folder, `${String(number).padStart(4, "0")}.png`);

export function avifCommand(env = process.env) {
  const { ffmpeg } = ffmpegCommand(env), probe = spawnSync(ffmpeg, ["-hide_banner", "-h", "encoder=libsvtav1"], { encoding: "utf8" });
  if (!/^Encoder libsvtav1 /m.test(probe.stdout ?? "")) throw new Error(`The clip needs an ffmpeg with the AV1 encoder libsvtav1, and ${ffmpeg} has none. Install one that has it (macOS: brew install ffmpeg), or give its path in FFMPEG.`);
  return ffmpeg;
}

function watchClockInBoardPage() {
  const every = window.setInterval, listen = EventSource.prototype.addEventListener;
  window.minuteCalls = [];
  window.setInterval = (call, wait, ...rest) => { if (wait === 60_000) window.minuteCalls.push(call); return every(call, wait, ...rest); };
  EventSource.prototype.addEventListener = function (name, call) { listen.call(this, name, event => { call(event); if (event.data) window.readAt = JSON.parse(event.data).at ?? window.readAt; }); };
}

export async function record({ clip, theme, play, frames, fps = FPS, browserPath }) {
  let onAnswer = () => {}, clock;
  mkdirSync(frames, { recursive: true });
  return filmBoard({
    browserPath, now: clip.now, writeSample: (dir, now) => clip.sample(join(dir, "logbooks"), now),
    server: now => { clock = now; return { clock: () => clock.toISOString(), write: async () => { await onAnswer(); return { code: 0, text: "" }; } }; },
  }, async ({ base, now, sample: book, server, openBoard, checkFrame }) => {
    const page = await openBoard({ theme, viewport: STAGE, deviceScaleFactor: 2 }), context = page.context();
    await context.clock.setFixedTime(now);
    await context.addInitScript(watchClockInBoardPage);
    await context.route(`${base}/**`, async route => {
      if (route.request().url() === `${base}/stage`) return route.fulfill({ contentType: "text/html; charset=utf-8", body: STAGE_PAGE(theme) });
      if (!route.request().isNavigationRequest()) return route.fallback();
      const response = await route.fetch(), headers = { ...response.headers() };
      delete headers["content-security-policy"]; delete headers["x-frame-options"];
      return route.fulfill({ response, headers });
    });
    await page.goto(`${base}/stage`);
    await page.evaluate(src => { document.getElementById("app").src = src; }, `${base}/app/#${clip.page}`);
    const board = await (await page.waitForSelector("#app")).contentFrame();
    await board.waitForSelector(clip.ready);
    await board.addStyleTag({ content: ".kc.moved{outline:0!important}*{scrollbar-width:none!important}.panel::backdrop{opacity:var(--dim,1)}html{scrollbar-gutter:auto!important;overflow:hidden}" });
    await board.evaluate(installFilmInBoardPage);
    let count = 0;
    const shot = async state => {
      const seen = await board.evaluate(t => window.film.draw(t), state.t);
      checkFrame(seen.text);
      await page.evaluate(drawStage, { ...state, seen: seen.fliers });
      await page.screenshot({ path: frameFile(frames, count++), animations: "allow" });
    };
    const moveTo = async (minute, change) => {
      clock = new Date(now.getTime() + minute * MINUTE);
      book.to(minute, change);
      await server.probeAndWait();
      await board.waitForFunction(at => window.readAt === at, clock.toISOString(), { polling: 20, timeout: 15000 });
      await context.clock.setFixedTime(clock);
      await board.evaluate(() => { for (const call of window.minuteCalls) call(); });
      await board.waitForTimeout(150);
    };
    await play({ page, board, book, fps, shot, moveTo, onAnswer: then => { onAnswer = then; } });
    return count;
  });
}

export function encode({ ffmpeg, frames, out, fps = FPS }) {
  const done = spawnSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-threads", "2", "-framerate", String(fps), "-i", join(frames, "%04d.png"),
    "-c:v", "libsvtav1", "-preset", "4", "-crf", "32", "-g", "9999", "-pix_fmt", "yuv420p10le", "-svtav1-params", "tune=0:lp=2:enable-overlays=0:scd=0", "-loop", "0", "-an", out], { encoding: "utf8" });
  if (done.status !== 0) throw new Error(`ffmpeg could not write ${out}: ${done.stderr || done.error}`);
}

async function main(names) {
  const ffmpeg = avifCommand();
  for (const clip of names.map(name => CLIPS[name])) for (const [name, { theme, play }] of Object.entries(clip.files)) {
    const frames = mkdtempSync(join(tmpdir(), "sage-clip-frames-")), out = join(ASSETS, name), moves = name.endsWith(".avif");
    try {
      const count = await record({ clip, theme, play, frames });
      if (moves) encode({ ffmpeg, frames, out }); else copyFileSync(frameFile(frames, count - 1), out);
      console.log(`✓ docs/assets/${name}: ${moves ? `${count} frames, ${(count / FPS).toFixed(2)} s, ` : ""}${(statSync(out).size / 1e6).toFixed(2)} MB`);
    } finally { rmSync(frames, { recursive: true, force: true }); }
  }
}

if (isMain(import.meta.url)) {
  const asked = process.argv.slice(2), names = asked.length ? asked : Object.keys(CLIPS);
  if (asked[0] === "--help") console.log(USAGE);
  else if (asked.length > 1 || !Object.hasOwn(CLIPS, names[0])) {
    console.error(`${asked.length > 1 ? "Give one name at most." : `There is no clip "${asked[0]}".`} The names are ${Object.keys(CLIPS).join(" and ")}.\n${USAGE}`);
    process.exitCode = 1;
  } else try { await main(names); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
