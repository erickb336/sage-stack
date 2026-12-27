import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { record } from "./board-clip.mjs";
import { LENS, STAGE, STAGE_PAGE, drawStage } from "./board-clip-stage.mjs";
import { requireBrowser } from "./browser-prerequisite.mjs";

const chromium = requireBrowser();

test("T1664: the clip still films the real board from the request to Merged, and its last frame equals its first, so the loop has no cut", async t => {
  const frames = tempDir("sage-clip-story-", t), count = await record({ film: "story", theme: "dark", frames, fps: 6 });
  const files = readdirSync(frames).sort(), bytes = files.map(name => readFileSync(join(frames, name)));
  assert.equal(files.length, count);
  assert.ok(count / 6 >= 10 && count / 6 <= 20, `the clip is ${count / 6} s long`);
  assert.ok(bytes.at(-1).equals(bytes[0]), "the last frame equals the first");
  assert.ok(new Set(bytes.map(file => file.toString("base64"))).size > count / 2, "the board moves");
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
