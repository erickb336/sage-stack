import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { camera, encode, ffmpegCommand, noonZone, refuseLocalText, VIEW } from "./board-tour.mjs";

const ffmpeg = (() => { try { return ffmpegCommand().ffmpeg; } catch { return null; } })();

const seen = ({ s, tx, ty }) => ({ left: -tx / s, top: -ty / s, right: (VIEW.width - tx) / s, bottom: (VIEW.height - ty) / s });

test("T1166: the zoom centres its target when it can, and never shows past an edge of the page", () => {
  const middle = seen(camera({ x: 600, y: 350, w: 120, h: 100 }, 1.5));
  assert.deepEqual([Math.round((middle.left + middle.right) / 2), Math.round((middle.top + middle.bottom) / 2)], [660, 400], "a target in the middle is in the middle of the view");
  for (const rect of [{ x: 0, y: 0, w: 40, h: 40 }, { x: 1280, y: 760, w: 40, h: 40 }, { x: 1300, y: 10, w: 20, h: 20 }]) {
    const view = seen(camera(rect, 1.45));
    assert.ok(view.left >= 0 && view.top >= 0 && view.right <= VIEW.width && view.bottom <= VIEW.height, `${JSON.stringify(rect)}: the view ${JSON.stringify(view)} stays on the page`);
    assert.ok(view.left <= rect.x && view.top <= rect.y && view.right >= rect.x + rect.w && view.bottom >= rect.y + rect.h, `${JSON.stringify(rect)}: the target is in the view`);
  }
});

test("T1166: a frame that shows a local path or the login name stops the tour", () => {
  const words = ["/tmp/sage-tour-x", "/home/someone", "someone"];
  assert.throws(() => refuseLocalText("Overview\nSaved in /home/someone/project", words), /local text "\/home\/someone"/);
  assert.throws(() => refuseLocalText("chief someone · C1", words), /local text "someone"/);
  assert.doesNotThrow(() => refuseLocalText("Overview\nchief Claude · C1\nT10 · Sample sync design", words));
});

test("F-T1664-1: at each UTC hour, the board is filmed in a time zone that exists, where it is noon", () => {
  for (let hour = 0; hour < 24; hour++) {
    const now = new Date(Date.UTC(2026, 11, 28, hour, 10)), timeZone = noonZone(now);
    assert.equal(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" }).format(now), "12:10", `${hour}:10 UTC in ${timeZone}`);
  }
});

test("F-T1187-1 and F-T1187-4: one RGBA frame among RGB frames loses no frame and no caption bar in the video", { skip: !ffmpeg && "needs ffmpeg 6 or later" }, () => {
  const dir = tempDir("sage-walk-encode-"), count = 120, make = (args) => assert.equal(spawnSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", ...args]).status, 0);
  try {
    for (const name of ["frames", "captions"]) mkdirSync(join(dir, name));
    make(["-f", "lavfi", "-i", `color=c=0x203040:s=${VIEW.width}x${VIEW.height}:r=20`, "-frames:v", String(count), "-start_number", "0", join(dir, "frames", "%04d.png")]);
    make(["-f", "lavfi", "-i", `color=c=0x203040:s=${VIEW.width}x${VIEW.height}`, "-vf", "format=rgba,geq=r=32:g=48:b=64:a='if(eq(Y,52),0,255)'", "-frames:v", "1", join(dir, "frames", "0060.png")]);
    make(["-f", "lavfi", "-i", `color=c=white:s=${VIEW.width}x104:r=20`, "-frames:v", String(count), "-start_number", "0", join(dir, "captions", "%04d.png")]);
    make(["-f", "lavfi", "-i", "color=c=black:s=1376x996", "-vf", "format=rgba,geq=r=0:g=0:b=0:a=0", "-frames:v", "1", join(dir, "window.png")]);
    const out = join(dir, "tour.mp4");
    encode({ ffmpeg, frames: join(dir, "frames"), captions: join(dir, "captions"), window: join(dir, "window.png"), out });
    const stats = spawnSync(ffmpeg, ["-hide_banner", "-i", out, "-vf", "crop=700:30:340:876,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-", "-f", "null", "-"], { encoding: "utf8" });
    const bars = [...stats.stdout.matchAll(/YAVG=([\d.]+)/g)].map(match => Number(match[1]));
    assert.equal(bars.length, count, "the video has every frame that the recorder took");
    assert.deepEqual(bars.map((luma, frame) => luma > 200 ? null : frame).filter(frame => frame !== null), [], "every frame shows the white caption bar");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
