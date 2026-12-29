import "./test-env.mjs";
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { editTable } from "./fixtures/logbook-edit.mjs";
import { board, hashOf, nextFrame, open } from "./fixtures/now-page.mjs";

const SHOP = "sample-shop-5a0b1c", TELL = "Tell me when a question comes", HOW = "A new question gives a notification when no board tab is in view. Keep one tab open.", key = id => `shared/${SHOP}/${id}`;
const view = (page, on) => page.evaluate(on => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => on ? "visible" : "hidden" }); document.dispatchEvent(new Event("visibilitychange")); }, on);
const waitIn = (page, done, arg) => page.waitForFunction(done, arg, { polling: 50 });
const idle = page => waitIn(page, async () => { const { held, pending } = await navigator.locks.query(); return ![...held, ...pending].some(({ name }) => name === "sage-board-tell"); });
const inView = (page, count) => waitIn(page, async count => (await navigator.locks.query()).held.filter(({ name }) => name === "sage-board-in-view").length === count, count);
const minute = async (...pages) => { await Promise.all(pages.map(page => page.evaluate(() => window.boardTick()))); for (const page of pages) await idle(page); };
const notices = async (...pages) => (await Promise.all(pages.map(page => page.evaluate(() => window.notices.map(({ title, body }) => [title, body]))))).flat();
const menuRow = page => page.locator(".mi", { hasText: TELL });

async function tabs(t, answer) {
  const f = await board(t, "calm"), first = await open(t, f);
  await first.context().addInitScript(answer => {
    window.notices = []; window.requests = 0;
    window.Notification = class {
      constructor(title, options) { Object.assign(this, options, { title }); window.notices.push(this); }
      close() {}
      static get permission() { return localStorage.getItem("sample-permission") ?? "default"; }
      static async requestPermission() { window.requests++; localStorage.setItem("sample-permission", answer); return answer; }
    };
  }, answer);
  await first.reload();
  await first.getByRole("button", { name: TELL }).waitFor();
  let asked = 0;
  const ask = async (pages, ...ids) => {
    editTable(join(f.logbooks, SHOP), "gates", rows => [...rows, ...ids.map(id => ({ id, task: "T2", question: `Is <b>${id}</b> right?`, options: "yes|no", recommendation: "yes", at: f.now.toISOString() }))]);
    asked += ids.length;
    for (const page of pages) { await page.locator(".nav [data-bar=needs] .ct", { hasText: String(asked) }).waitFor(); await nextFrame(page); }
  };
  return { f, first, ask };
}

test("T1677: after one click, a new question comes as one notification while no board tab is in view, also with two tabs; three in a minute come with a count; a click opens the question, and the menu turns it off", async t => {
  const { f, first, ask } = await tabs(t, "granted");
  await minute(first);
  assert.equal(await first.evaluate(() => window.requests), 0, "no permission request before the click");
  await first.getByRole("button", { name: TELL }).click();
  await first.getByText(HOW).waitFor();
  assert.equal(await first.evaluate(() => window.requests), 1);
  const second = await first.context().newPage(), both = [first, second];
  await second.clock.setFixedTime(f.now);
  await second.goto(`${f.origin}/app/`);
  await second.locator("[data-part=needs]").waitFor();
  await inView(first, 2);

  await ask(both, "G71");
  await minute(...both);
  await view(first, false);
  await inView(first, 1);
  await minute(...both);
  assert.deepEqual(await notices(...both), [], "a board tab is in view");
  await view(second, false);
  await inView(first, 0);
  await minute(...both);
  assert.deepEqual(await notices(...both), [], "an old question");

  await ask(both, "G72");
  await minute(...both); await minute(...both);
  assert.deepEqual(await notices(...both), [["Sample shop needs you", "Is <b>G72</b> right?"]], "one time, as plain text");
  await ask(both, "G73", "G74", "G75");
  await minute(...both);
  assert.deepEqual((await notices(...both)).slice().sort()[0], ["3 new questions", "Sample shop"]);
  const teller = (await notices(first)).some(([title]) => title === "Sample shop needs you") ? first : second;
  await teller.evaluate(() => window.notices.find(({ title }) => title === "Sample shop needs you").onclick());
  await teller.locator("#ask .q", { hasText: "G72" }).waitFor();
  assert.equal(await hashOf(teller), `#needs?q=${encodeURIComponent(key("G72"))}`);

  await first.getByRole("button", { name: "Board menu" }).click();
  assert.equal(await menuRow(first).locator("small").textContent(), HOW, "F-T1677-43: one text on Now and in the menu");
  await menuRow(first).click();
  await menuRow(first).filter({ hasText: "off" }).waitFor();
  await ask(both, "G76");
  await minute(...both);
  assert.equal((await notices(...both)).length, 2, "off stops it at once, in each tab");
});

test("T1677: a refused permission is said on Now and in the menu, with how to change it, and nothing comes", async t => {
  const { first, ask } = await tabs(t, "denied"), SAID = "The browser blocks notifications from this page. Allow them for this page in the settings of the browser.";
  await first.getByRole("button", { name: TELL }).click();
  await first.locator("[data-part=needs]").getByText(SAID).waitFor();
  await first.getByRole("button", { name: "Board menu" }).click();
  await menuRow(first).filter({ hasText: SAID }).waitFor();
  await view(first, false);
  await ask([first], "G71");
  await minute(first);
  assert.deepEqual(await notices(first), []);
});

test("F-T1678-43: a second merge question of the same task gives a notification again, and the first one stays one", async t => {
  const { f, first } = await tabs(t, "granted"), count = number => first.locator(".nav [data-bar=needs] .ct", { hasText: number });
  const edit = (table, change) => editTable(join(f.logbooks, SHOP), table, change), checked = minutes => ({ task: "T2", pr: "21", sha: "ab".repeat(20), kind: "checks-pass", cycle: "1", run: "", at: new Date(f.now - minutes * 60_000).toISOString() });
  await first.getByRole("button", { name: TELL }).click();
  await view(first, false);
  edit("runs", rows => rows.filter(run => run.task !== "T2"));
  edit("ledger", rows => [...rows, checked(9)]);
  edit("tasks", rows => rows.map(task => task.id === "T2" ? { ...task, state: "verified" } : task));
  await count("1").waitFor();
  await minute(first); await minute(first);
  assert.equal((await notices(first)).length, 1);
  edit("tasks", rows => rows.map(task => task.id === "T2" ? { ...task, state: "building" } : task));
  await count("1").waitFor({ state: "detached" });
  await minute(first);
  edit("ledger", rows => [...rows, checked(1)]);
  edit("tasks", rows => rows.map(task => task.id === "T2" ? { ...task, state: "verified" } : task));
  await count("1").waitFor();
  await minute(first);
  const [once, again] = await notices(first);
  assert.match(once[1], /^Merge PR 21, Checkout fix, into main\?/);
  assert.deepEqual(again, once, "the second question is new");
});
