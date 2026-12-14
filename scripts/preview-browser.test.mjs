import "./test-env.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { requireBrowser } from "./browser-prerequisite.mjs";
import { delivery, inert, picker, region, schedule, world } from "./fixtures/preview.mjs";

const chromium = requireBrowser();

test("local samples run offline, support the keyboard and reset, and each file keeps its own interaction", async t => {
  const { call } = world(t);
  const a = call(picker), b = call(region(a)), c = call(delivery), d = call(schedule(c));
  const samples = [a, b, c, d].map(row => row.url);
  const browser = await chromium.launch();
  try {
    for (const width of [390, 1440]) {
      const context = await browser.newContext({ viewport: { width, height: 840 }, serviceWorkers: "block" });
      const unexpected = [], errors = [];
      context.on("request", request => {
        if (!samples.includes(request.url())) unexpected.push(request.url());
      });
      await context.route(/^./, route => samples.includes(route.request().url()) ? route.continue() : route.abort());
      const page = await context.newPage();
      page.on("pageerror", e => errors.push(e.message));
      page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
      const search = page.getByRole("searchbox"), status = page.getByRole("status"), heading = page.getByRole("heading");
      const reset = page.getByRole("button", { name: "Reset" });
      const choices = page.locator("main button");
      const layout = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      for (const row of [a, b, a]) {
        await page.goto(row.url);
        await layout();
        assert.equal(await page.locator("main p").textContent(), inert);
        assert.equal(await page.locator("img").count(), 0);
        assert.equal(await choices.count(), 3);
        await search.fill("PORT mai");
        assert.equal(await choices.count(), row === b ? 1 : 0);
        if (row === a) {
          await search.fill("port");
          assert.equal(await choices.count(), 2);
        }
        await search.press("Tab");
        if (row === a) await page.keyboard.press("Tab");
        await page.keyboard.press("Enter");
        assert.equal(await status.textContent(), "Selected · Portland, Maine");
        await reset.click();
        assert.equal(await search.inputValue(), "");
        assert.equal(await choices.count(), 3);
        assert.equal(await status.textContent(), "Nothing selected");
        await layout();
      }
      for (const row of [c, d, c]) {
        await page.goto(row.url);
        assert.equal(await search.count(), 0);
        await page.getByRole("button", { name: "Delivery" }).press("Enter");
        assert.equal(await heading.textContent(), row === d ? "Choose a time" : "Confirm your choice");
        assert.equal(await status.textContent(), "Selected · Delivery");
        assert.equal(page.url(), row.url);
        await layout();
        await reset.click();
        assert.equal(await heading.textContent(), "How do you want it?");
      }
      await context.close();
      assert.deepEqual(unexpected, []);
      assert.deepEqual(errors, []);
    }
  } finally {
    await browser.close();
  }
});
