import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { CLIPS, record } from "./board-clip.mjs";
import { LENS, STAGE, STAGE_PAGE, drawStage } from "./board-clip-stage.mjs";
import { requireBrowser } from "./browser-prerequisite.mjs";

const chromium = requireBrowser();

for (const [name, shows] of [["story", "the request from its card to Merged"], ["tabs", "the pages Now, Needs you, Agents and Results"]])
  test(`T1664, T1665: the ${name} clip still films the real board (${shows}), and its last frame equals its first, so the loop has no cut`, async t => {
    const clip = CLIPS[name], frames = tempDir(`sage-clip-${name}-`, t), count = await record({ clip, ...clip.files[`board-${name}-dark.webp`], frames, fps: 6 });
    const files = readdirSync(frames).sort(), bytes = files.map(name => readFileSync(join(frames, name)));
    assert.equal(files.length, count);
    assert.ok(count / 6 >= 10 && count / 6 <= 20, `the clip is ${count / 6} s long`);
    assert.ok(bytes.at(-1).equals(bytes[0]), "the last frame equals the first");
    assert.ok(new Set(bytes.map(file => file.toString("base64"))).size > count / 2, "the board moves");
  });

test("F-T1084-1: a clip stops at a frame that shows the login name", async t => {
  const saved = process.env.USER;
  t.after(() => { if (saved === undefined) delete process.env.USER; else process.env.USER = saved; });
  process.env.USER = "Needs you";
  const clip = CLIPS.tabs, frames = tempDir("sage-clip-local-", t);
  await assert.rejects(record({ clip, ...clip.files["board-tabs-still.png"], frames, fps: 5 }), /a frame shows the local text "Needs you"/);
  assert.deepEqual(readdirSync(frames), [], "the run keeps no such frame");
});

test("T1664: an agent whose card goes past the right edge keeps its pointer and its name inside the window", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: STAGE });
    await page.setContent(STAGE_PAGE("dark"));
    for (const x of [LENS.width - 60, LENS.width - 10, LENS.width + 30]) {
      await page.evaluate(drawStage, { cam: { s: 1, tx: 0, ty: 0 }, cap: { text: "", a: 0 }, you: { a: 0 }, ring: null, seen: [{ key: "T1", who: { name: "chief", tone: "#0f8a73" }, x, y: 100, a: 1 }] });
      for (const part of [".who svg", ".who b"]) {
        const box = await page.locator(part).boundingBox();
        assert.ok(box.x >= LENS.x && box.x + box.width <= LENS.x + LENS.width, `${part} at ${x}: ${JSON.stringify(box)}`);
      }
    }
  } finally { await browser.close(); }
});
