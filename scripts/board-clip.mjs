#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { STAGE, STAGE_PAGE, drawStage, installFilmInBoardPage } from "./board-clip-stage.mjs";
import { FILMS } from "./board-clip-films.mjs";
import { ffmpegCommand, filmBoard } from "./board-tour.mjs";
import { clipLogbook } from "./fixtures/board-clip-data.mjs";
import { isMain } from "./is-main.mjs";

const ASSETS = fileURLToPath(new URL("../docs/assets", import.meta.url));
const FPS = 30;
const frameFile = (folder, number) => join(folder, `${String(number).padStart(4, "0")}.png`);

export function avifCommand(env = process.env) {
  const { ffmpeg } = ffmpegCommand(env), probe = spawnSync(ffmpeg, ["-hide_banner", "-h", "encoder=libsvtav1"], { encoding: "utf8" });
  if (!/^Encoder libsvtav1 /m.test(probe.stdout ?? "")) throw new Error(`The clip needs an ffmpeg with the AV1 encoder libsvtav1, and ${ffmpeg} has none. Install one that has it (macOS: brew install ffmpeg), or give its path in FFMPEG.`);
  return ffmpeg;
}

export async function record({ film, theme, frames, fps = FPS, browserPath }) {
  let onAnswer = () => {};
  mkdirSync(frames, { recursive: true });
  return filmBoard({
    browserPath, hour: 10, writeSample: (dir, now) => clipLogbook(join(dir, "logbooks"), now),
    server: now => ({ clock: () => now.toISOString(), write: async () => { await onAnswer(); return { code: 0, text: "" }; } }),
  }, async ({ base, now, sample: book, openBoard, checkFrame }) => {
    const page = await openBoard({ theme, viewport: STAGE, deviceScaleFactor: 2 }), context = page.context();
    await context.clock.setFixedTime(now);
    await context.route(`${base}/**`, async route => {
      if (route.request().url() === `${base}/stage`) return route.fulfill({ contentType: "text/html; charset=utf-8", body: STAGE_PAGE(theme) });
      if (!route.request().isNavigationRequest()) return route.fallback();
      const response = await route.fetch(), headers = { ...response.headers() };
      delete headers["content-security-policy"]; delete headers["x-frame-options"];
      return route.fulfill({ response, headers });
    });
    await page.goto(`${base}/stage`);
    await page.evaluate(src => { document.getElementById("app").src = src; }, `${base}/app/#work`);
    const board = await (await page.waitForSelector("#app")).contentFrame();
    await board.waitForSelector(".kan [data-task]");
    await board.addStyleTag({ content: ".kc.moved{outline:0!important}*{scrollbar-width:none!important}.panel::backdrop{opacity:var(--dim,1)}html{scrollbar-gutter:auto!important;overflow:hidden}" });
    await board.evaluate(installFilmInBoardPage);
    let count = 0;
    const shot = async state => {
      const seen = await board.evaluate(t => window.film.draw(t), state.t);
      checkFrame(seen.text);
      await page.evaluate(drawStage, { ...state, seen: seen.fliers });
      await page.screenshot({ path: frameFile(frames, count++), animations: "allow" });
    };
    await FILMS[film]({ page, board, book, fps, shot, onAnswer: then => { onAnswer = then; } });
    return count;
  });
}

export function encode({ ffmpeg, frames, out, fps = FPS }) {
  const done = spawnSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-threads", "2", "-framerate", String(fps), "-i", join(frames, "%04d.png"),
    "-c:v", "libsvtav1", "-preset", "4", "-crf", "32", "-g", "9999", "-pix_fmt", "yuv420p10le", "-svtav1-params", "tune=0:lp=2:enable-overlays=0:scd=0", "-loop", "0", "-an", out], { encoding: "utf8" });
  if (done.status !== 0) throw new Error(`ffmpeg could not write ${out}: ${done.stderr || done.error}`);
}

async function main() {
  const ffmpeg = avifCommand();
  for (const film of Object.keys(FILMS)) for (const theme of ["dark", "light"]) {
    const frames = mkdtempSync(join(tmpdir(), "sage-clip-frames-")), still = film === "still", name = `board-${film}-${theme}.${still ? "png" : "avif"}`, out = join(ASSETS, name);
    try {
      const count = await record({ film, theme, frames });
      if (still) copyFileSync(frameFile(frames, count - 1), out); else encode({ ffmpeg, frames, out });
      console.log(`✓ docs/assets/${name}: ${still ? "" : `${count} frames, ${(count / FPS).toFixed(2)} s, `}${(statSync(out).size / 1e6).toFixed(2)} MB`);
    } finally { rmSync(frames, { recursive: true, force: true }); }
  }
}

if (isMain(import.meta.url)) {
  const asked = process.argv.slice(2);
  if (asked.length) {
    console.log("usage: npm run clip\nIt takes no option. It films the real board with sample data, and writes docs/assets/board-story-{dark,light}.avif and board-still-{dark,light}.png again.");
    process.exit(asked[0] === "--help" ? 0 : 1);
  }
  try { await main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
