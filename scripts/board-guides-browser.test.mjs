import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { appendFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { firstSeen } from "../plugins/sage/board/access.mjs";
import { guideFiles } from "../plugins/sage/core/guides.mjs";
import { NOW_STATES } from "./fixtures/board-now.mjs";
import { bindCheckout } from "./fixtures/board-pr-checkout.mjs";
import { measureContrast } from "./fixtures/contrast.mjs";
import { writeGuideRecord } from "./fixtures/guide-record.mjs";
import { editTable } from "./fixtures/logbook-edit.mjs";
import { board, hashOf, nextFrame, open, repainted } from "./fixtures/now-page.mjs";

const SHOP = "sample-shop-5a0b1c", NOTES = "sample-notes-6b1c2d", MAPS = "sample-maps-7c2d3e", GUIDES = "#agents?view=guides";
const PLUGIN = fileURLToPath(new URL("../plugins/sage", import.meta.url)), REPOSITORY = JSON.parse(readFileSync(join(PLUGIN, ".claude-plugin/plugin.json"), "utf8")).repository;
const noon = () => new Date().setHours(12, 0, 0, 0);
const record = (logbooks, shop = {}) => { writeGuideRecord(join(logbooks, SHOP), noon(), { agents: 70, ...shop }); writeGuideRecord(join(logbooks, NOTES), noon(), { agents: 24, lines: () => false }); };
const ownSage = logbooks => { const checkout = join(logbooks, "..", "sample-checkout"); bindCheckout(logbooks, checkout, SHOP, new Date(noon()).toISOString()); appendFileSync(join(checkout, ".git/config"), `[remote "origin"]\n\turl = ${REPOSITORY}\n`); };
async function guides(t, { state = "question", hash = GUIDES, edit = record, guidesRoot, damage, ...view } = {}) {
  const f = await board(t, state, { edit, guidesRoot, damage }), page = await open(t, f, { hash, ...view });
  await page.locator(".gpage, .acards, .main > .nc:not([role=status]), .panel").first().waitFor();
  return { f, page };
}
const group = (page, name) => page.locator(`section[aria-label="${name}"]`), side = page => page.getByRole("dialog"), heading = page => side(page).locator("#side-h"), row = (page, name) => page.locator(`[data-guide="${name}"] a`);
const words = async locator => (await locator.innerText()).replace(/\s+/g, " ");
const focused = page => page.evaluate(() => document.activeElement.id || document.activeElement.getAttribute("href") || document.activeElement.textContent);

test("T1647 day one: with no agent and with no record the page says so, lists each guide by its kind, and calls none not in use", async t => {
  const empty = [{ ...NOW_STATES.question[0], tasks: [{ name: "Checkout fix", state: "framed" }] }];
  for (const [state, said] of [[empty, "No agent ran here yet. The counts start with your first task."], ["question", "No record yet. The counts start with the next Claude agent that ends."]]) {
    const { page } = await guides(t, { state, edit: null });
    assert.ok((await words(page.locator(".gpage"))).startsWith(`${said} You can read each text now. Principles`));
    assert.deepEqual(await page.locator(".gpage > section[aria-label]").evaluateAll(all => all.map(item => item.getAttribute("aria-label"))), ["Principles", "Skills", "Playbooks", "Other guides"]);
    assert.doesNotMatch(await words(page.locator("main")), /not in use|applied|helped/i);
  }
});

test("T1647 a short record says since when and how many agents, and does not call a guide not in use", async t => {
  const { page } = await guides(t, { edit: logbooks => record(logbooks, { agents: 8, days: 3 }) });
  assert.match(await words(page.locator(".gtools")), /Counted since \w+ \d+\. No record: \d+ Codex agents and \d+ more\. The real numbers can be higher\./);
  assert.match(await words(page.locator(".gtotal")), /guides have a use since .* It is too early to say that a guide is not in use: that needs 30 counted agents\./);
  assert.equal(await group(page, "No use yet").count(), 1);
  assert.doesNotMatch((await page.locator(".gpage h2").allInnerTexts()).join(), /Not used/);
});

test("T1647 with a full record the unused guides come first with their reason, and the big number is the number of their rows", async t => {
  const { f, page } = await guides(t);
  const names = await page.locator(".gpage > section[aria-label]").evaluateAll(all => all.map(item => item.getAttribute("aria-label")));
  assert.deepEqual(names, ["All guides", "Not used", "Not used: no role gets it", "Not used: for rare work", "Principles", "Skills", "Other guides", "Not counted yet"]);
  const counts = await page.locator(".gpage > section.unused h2 .lab").allInnerTexts(), unused = counts.slice(0, 3).reduce((sum, count) => sum + Number(count), 0);
  assert.match(await words(page.locator(".gtotal")), new RegExp(`^${unused} of \\d+ guides are not in use: no role gets them, or no counted agent opened them in 30 days`));
  assert.match(await words(group(page, "Not used: for rare work")), /Agent-ready tools Only a task that adds a tool needs it\./);
  const answer = await (await fetch(`${f.origin}/app/guides`)).json(), used = answer.guides.find(guide => guide.name === "working-rules");
  assert.equal(await row(page, "working-rules").locator(".gnum").innerText(), `${used.used}\nagents`);
  await group(page, "Principles").getByRole("button", { name: /^Show \d+ more$/ }).press("Enter");
  assert.equal(await page.evaluate(() => [...document.activeElement.closest("ul").children].indexOf(document.activeElement.closest("li"))), 6, "the focus goes to the first new row");
  assert.equal(await group(page, "Principles").locator("[data-guide]").count(), Number(await group(page, "Principles").locator("h2 .lab").innerText()));
  await page.getByRole("searchbox", { name: "Filter the guides" }).fill("tester");
  assert.deepEqual((await page.locator("[data-guide] b").allInnerTexts()).sort(), ["Explain the number", "Prove it works", "Test behaviour, not implementation"]);
  await page.getByRole("searchbox").fill("zzz");
  await page.getByRole("button", { name: "Clear the filter" }).press("Enter");
  assert.equal(await page.evaluate(() => document.activeElement.type), "search");
  assert.equal(await page.locator(".gtotal").count(), 1);
});

test("T1647 the filter of a project counts only its agents, and a project of Codex agents says that it has no record", async t => {
  const { page } = await guides(t);
  await page.locator(".scope").getByRole("link", { name: /^Sample notes/ }).click();
  await page.getByText("No record yet.").waitFor();
  assert.match(await words(page.locator(".gpage")), /^No record yet\. \d+ Codex agents ended here in 30 days\. sage counts only Claude agents now\./);
  assert.equal(await page.getByRole("link", { name: "Guides", exact: true }).getAttribute("aria-current"), "true", "the project keeps the view");
});

test("T1647 a logbook that the board cannot read in part gives no strong word", async t => {
  const { page } = await guides(t, { damage: join(MAPS, "runs.tsv") });
  assert.match(await words(page.locator(".gtools")), /The board cannot read a part of the record\./);
  assert.doesNotMatch((await page.locator(".gpage h2").allInnerTexts()).join(), /Not used/);
});

test("T1647 with the keyboard: a row opens its panel, the text shows, Escape and Back give the focus back, and a reload keeps the panel", async t => {
  const { page } = await guides(t, { edit: logbooks => record(logbooks, { days: 60 }) });
  await row(page, "principle-prove-it-works").focus();
  await page.keyboard.press("Enter");
  await heading(page).filter({ hasText: "Prove it works" }).waitFor();
  assert.equal(await focused(page), "side-h");
  assert.equal(await hashOf(page), `${GUIDES}&open=g.principle-prove-it-works`);
  const text = await words(side(page));
  assert.match(text, /^Principle Prove it works/);
  assert.match(text, /Use in 30 days \d+ agents started with it 0 agents opened it A count does not show that it helped\. Each week, 8 weeks/);
  assert.match(text, /This is the text for Claude\. This board does not show the text for Codex\./);
  await page.frameLocator(".panel iframe").getByText("Before").first().waitFor();
  await page.keyboard.press("Escape");
  await side(page).waitFor({ state: "detached" });
  assert.equal(await focused(page), `${GUIDES}&open=g.principle-prove-it-works`);
  await page.keyboard.press("Enter");
  await side(page).getByRole("link", { name: "Lead", exact: true }).click();
  await heading(page).filter({ hasText: "What the lead starts with" }).waitFor();
  await page.frameLocator(".panel iframe").getByText("The sage records your run and starts you in the background").waitFor();
  await page.goBack();
  await heading(page).filter({ hasText: "Prove it works" }).waitFor();
  await page.reload();
  await heading(page).filter({ hasText: "Prove it works" }).waitFor();
  await side(page).getByRole("button", { name: "Close" }).click();
  assert.equal(await hashOf(page), GUIDES);
});

test("T1647 a task that used the guide opens over the page, and one press goes back to the guide", async t => {
  const { page } = await guides(t, { hash: `${GUIDES}&open=g.principle-prove-it-works` });
  await side(page).getByRole("link", { name: /^Checkout fix/ }).click();
  await heading(page).filter({ hasText: "Agents over time" }).waitFor();
  await side(page).getByRole("button", { name: "The guide" }).click();
  await heading(page).filter({ hasText: "Prove it works" }).waitFor();
});

test("T1647 Update it and Remove it write a request that the owner can change and copy; they show only when a project is sage itself", async t => {
  const open = `${GUIDES}&open=g.readme-guide`, other = await guides(t, { hash: open });
  await other.page.getByText("This text comes with sage.").waitFor();
  assert.equal(await side(other.page).getByRole("link", { name: "Remove it" }).count(), 0);
  const { f, page } = await guides(t, { hash: open, edit: logbooks => { record(logbooks); ownSage(logbooks); } });
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const remove = side(page).getByRole("link", { name: "Remove it" });
  await remove.click();
  await heading(page).filter({ hasText: "Remove it?" }).waitFor();
  const box = side(page).getByRole("textbox", { name: "Your request. You can change it." });
  assert.match(await box.inputValue(), /^Remove the skill “Write a project README” \(readme-guide, the file skills\/readme-guide\/SKILL\.md of the plugin\) from sage\. No counted agent started with it or opened it in 30 days\. Only \d+ of \d+ agents are counted: \d+ Codex agents and \d+ more have no record\. Only a README task needs it\. Before you remove it, find each text that names it\. Show me what changes before you merge\.$/);
  await box.fill("Remove it today.");
  await side(page).getByRole("button", { name: "Copy the request" }).click();
  await side(page).getByRole("button", { name: "Copied" }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "Remove it today.");
  await side(page).getByRole("button", { name: "Cancel" }).click();
  await heading(page).filter({ hasText: "Write a project README" }).waitFor();
  await side(page).getByRole("link", { name: "Update it" }).click();
  await heading(page).filter({ hasText: "Update it?" }).waitFor();
  assert.match(await box.inputValue(), /Only a README task needs it\./, "F-T1679-44: a guide for rare work is not asked why nobody uses it");
  assert.doesNotMatch(await box.inputValue(), /Find out why/);
  await page.goto(`${f.origin}/app/${GUIDES}&open=g.working-rules.update`);
  await heading(page).filter({ hasText: "Update it?" }).waitFor();
  assert.match(await box.inputValue(), /of sage\.\nWhat I want to change: …\nIf I name no change, propose a clearer text\. \d+ counted agents started with it or opened it in 30 days\. Only \d+ of \d+ agents are counted: /);
  await page.goto(`${f.origin}/app/${GUIDES}&open=g.working-rules.remove`);
  await side(page).getByText(/^Agents still use it\. \d+ counted agents started with it or opened it in 30 days\.$/).waitFor();
});

test("F-T1678-35: a wide table of a guide fits its panel, so no part of it is cut at the right edge", async t => {
  const { page } = await guides(t);
  await page.evaluate(hash => { location.hash = hash; }, `${GUIDES}&open=g.commands`);
  const table = page.frameLocator(".panel iframe").locator("table").first();
  await table.waitFor();
  assert.ok(await table.evaluate(one => one.scrollWidth <= one.clientWidth && one.clientWidth > 300));
});

test("T1647 a principle whose role worked but has no record is not counted yet, never not in use", async t => {
  const { page } = await guides(t, { edit: logbooks => { record(logbooks); const file = join(logbooks, SHOP, "guides.jsonl"); writeFileSync(file, readFileSync(file, "utf8").split("\n").filter(line => !line.includes("principle-exhaust-the-design-space")).join("\n")); } });
  await page.getByRole("searchbox", { name: "Filter the guides" }).fill("exhaust the design");
  assert.equal(await words(page.locator(".gpage")), "Not counted yet 1 Exhaust the design space A designer gets it at the start, and sage has no record of that.");
});

test("T1647 the text of a guide comes only by a name of the list: no other name reaches a file, and a text that is gone says so", async t => {
  const dir = tempDir("sage-guides-root-", t), guidesRoot = join(dir, "plugin");
  cpSync(PLUGIN, guidesRoot, { recursive: true });
  const { f, page } = await guides(t, { guidesRoot, edit: logbooks => { record(logbooks); appendFileSync(join(logbooks, SHOP, "guides.jsonl"), `${JSON.stringify({ run: "R8999", read: true, starts: ["../../.claude-plugin/plugin.json"], opened: [["/etc/hosts", "x"]] })}\n`); } });
  const get = path => new Promise((accept, reject) => request(f.origin, { path }, response => { const parts = []; response.on("data", part => parts.push(part)); response.on("end", () => accept([response.statusCode, Buffer.concat(parts).toString()])); }).on("error", reject).end());
  const [status, body] = await get("/read/guide/working-rules?in=board");
  assert.equal(status, 200);
  assert.match(body, /<div class="md">/);
  for (const name of ["plugin", "..%2F..%2Fetc%2Fhosts", "%2e%2e", "../working-rules", "Working-rules", "working-rules/x", "working-rules%00", "", "__proto__"]) assert.equal((await get(`/read/guide/${name}?in=board`))[0], 404, name);
  for (const name of ["constructor", "qa-x", "__proto__"]) assert.equal((await get(`/read/start/${name}?in=board`))[0], 404, name);
  for (const key of ["", "x", "%2e%2e", Buffer.from("shared/none-000000").toString("base64url"), Buffer.from("../..").toString("base64url")]) assert.equal((await get(`/app/guides/${key}`))[0], 404, key);
  assert.doesNotMatch((await get("/app/guides"))[1], /plugin\.json"|\/etc\/hosts|\/Users\/|sage-guides-root/, "no name of the record and no path of the Mac");
  rmSync(join(guidesRoot, "core/references/proof-check.md"));
  assert.match((await get("/read/guide/proof-check?in=board"))[1], /The text is gone\./);
  await page.goto(`${f.origin}/app/${GUIDES}&open=g.proof-check`);
  await page.reload();
  await side(page).getByText("The text is gone.").waitFor();
  await page.goto(`${f.origin}/app/${GUIDES}&open=g.${encodeURIComponent("../x")}`);
  await heading(page).filter({ hasText: "Not found" }).waitFor();
});

test("T1647 a guide that came with an update is new, not unused, and a long name stays inside its row and its panel", async t => {
  const guidesRoot = join(tempDir("sage-guides-new-", t), "plugin"), name = `sample-${"long-".repeat(12)}guide`, title = `A guide with ${"averylongname".repeat(8)}`, came = new Date(noon() - 3 * 86_400_000);
  cpSync(PLUGIN, guidesRoot, { recursive: true });
  const { page } = await guides(t, { guidesRoot, width: 390, edit: logbooks => {
    record(logbooks);
    const seen = at => firstSeen(join(logbooks, "..", "state"), "claude", [...guideFiles(guidesRoot).values()], at);
    seen("2026-01-01T00:00:00.000Z");
    mkdirSync(join(guidesRoot, "skills", name));
    writeFileSync(join(guidesRoot, "skills", name, "SKILL.md"), `---\nname: ${name}\ndescription: "Apply when you test."\n---\n\n# ${title}\n\nText.\n`);
    seen(came.toISOString());
  } });
  const day = came.toLocaleDateString("en-US", { day: "numeric", month: "short" });
  assert.match(await words(group(page, "New, no use yet")), new RegExp(`^New, no use yet 1 A guide with \\w+ New since ${day}\\. 5 of \\d+ agents that ended after it are counted\\. It is too early to say that it has no use\\.$`));
  await row(page, name).click();
  await heading(page).filter({ hasText: title }).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll(".nc, .panel")].every(box => box.scrollWidth <= box.clientWidth)));
});

test("T1647 after a restart, the view waits on the saved read and fills by itself when the first read ends", async t => {
  const f = await board(t, "question", { edit: record }), page = await open(t, f), context = page.context();
  const [saved, script] = await page.evaluate(() => [JSON.stringify({ ...window.boardModel, saved: true }), document.querySelector("script[src]").src.split("/").pop()].map(String));
  let streams = 0, reads = 0;
  await context.route("**/app/events", route => streams++ ? route.fallback() : route.fulfill({ contentType: "text/event-stream", body: `retry: 50\nevent: app\ndata: ${JSON.stringify({ script })}\n\nevent: model\nid: old.1\ndata: ${saved}\n\n` }));
  await context.route("**/app/guides", route => reads++ ? route.fallback() : route.fulfill({ status: 503, body: "Reading the logbooks." }));
  await page.goto(`${f.origin}/app/?again=1${GUIDES}`);
  await page.locator(".gtotal").waitFor();
  assert.ok(streams > 1 && reads > 1);
});

test("T1647 a board that has no plugin folder says that it has no list", async t => {
  const { page } = await guides(t, { guidesRoot: null });
  assert.match(await words(page.locator("main")), /This board has no list of guides\./);
});

test("T1647 speed: the stream holds no guide, only this view asks for them, its answer is small with 10,000 lines, and a change draws only what it changes", async t => {
  const { f, page } = await guides(t, { hash: "#agents", edit: logbooks => { record(logbooks); writeFileSync(join(logbooks, SHOP, "guides.jsonl"), `${Array.from({ length: 10_000 }, (_, i) => JSON.stringify({ run: `R${20_000 + i}`, read: true, starts: ["principle-prove-it-works"], opened: [["working-rules", "x"]] })).join("\n")}\n${readFileSync(join(logbooks, SHOP, "guides.jsonl"), "utf8")}`); } });
  const asked = [];
  page.on("request", sent => { const { pathname } = new URL(sent.url()); if (/guide/.test(pathname)) asked.push(pathname); });
  await page.locator(".acards").waitFor();
  assert.equal(await page.evaluate(() => JSON.stringify(window.boardModel).includes("working-rules")), false);
  assert.deepEqual(asked, []);
  await page.getByRole("link", { name: "Guides", exact: true }).click();
  await page.locator(".gtotal").waitFor();
  assert.deepEqual(asked, ["/app/guides"]);
  const size = (await (await fetch(`${f.origin}/app/guides`)).text()).length;
  assert.ok(size < 60_000, `the answer has ${size} bytes`);
  await f.server.idle(); await nextFrame(page);
  const from = await page.evaluate(() => window.boardCommits.length);
  assert.ok((await page.evaluate(() => [...window.boardRecords.keys()])).includes("guide working-rules"), "the count sees each row");
  editTable(join(f.logbooks, SHOP), "tasks", rows => rows.map((row, i) => i ? row : { ...row, name: "Checkout repair" }));
  await page.waitForFunction(n => window.boardCommits.length > n, from);
  await f.server.idle(); await nextFrame(page);
  assert.deepEqual(await repainted(page, from), []);
  assert.deepEqual(asked, ["/app/guides"], "a change of a task asks for no guide");
  appendFileSync(join(f.logbooks, SHOP, "guides.jsonl"), `${JSON.stringify({ run: "R1", read: true, starts: [], opened: [["ci-repair", "x"]] })}\n`);
  const next = await page.evaluate(() => window.boardCommits.length), before = await row(page, "ci-repair").locator(".gnum").innerText();
  editTable(join(f.logbooks, SHOP), "runs", rows => rows.map(run => run.id === "R1" ? { ...run, status: "done", ended: f.now.toISOString() } : run));
  await page.waitForFunction(was => document.querySelector('[data-guide="ci-repair"] .gnum').innerText !== was, before);
  assert.deepEqual((await repainted(page, next)).filter(id => id.startsWith("guide ")), ["guide ci-repair"]);
});

for (const theme of ["light", "dark"]) test(`T1647 in the ${theme} theme nothing goes off the side at 390, 900 and 1440 px, each press has room, and the words have contrast`, async t => {
  const f = await board(t, "question", { edit: logbooks => { record(logbooks); ownSage(logbooks); } });
  for (const width of [390, 900, 1440]) for (const open_ of ["", "&open=g.principle-prove-it-works", "&open=g.readme-guide.remove", "&open=s.qa"]) {
    const page = await open(t, f, { hash: GUIDES + open_, width, theme }), at = `${width} ${open_}`;
    await page.locator(".gtotal").waitFor();
    if (open_) await heading(page).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll(".nc, .panel")].every(box => box.scrollWidth <= box.clientWidth)), at);
    assert.ok(await page.locator(".gr, .kmore").evaluateAll(all => all.every(item => item.getBoundingClientRect().height >= 44)), at);
    assert.deepEqual((await page.evaluate(measureContrast)).filter(({ ratio, need }) => ratio < need), [], at);
  }
});
