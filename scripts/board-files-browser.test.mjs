import "./test-env.mjs";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { editTable } from "./fixtures/logbook-edit.mjs";
import { board, hashOf, nextFrame, open, openPaired } from "./fixtures/now-page.mjs";

const SHOP = "sample-shop-5a0b1c", LONG = "w".repeat(148), HIDDEN = "\u202E", q = encodeURIComponent, key = id => `shared/${SHOP}/${id}`, at = id => `#work?open=${q(key(id))}`, SHARING = `#work?open=${q(`m.${key("M2")}`)}`;
const panel = page => page.locator(".side"), shows = (page, name) => panel(page).locator("h2").filter({ hasText: name }).waitFor(), closed = page => page.locator("dialog").waitFor({ state: "detached" });
const write = (file, text) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); };
const pageFile = (task, name, text) => write(join(process.env.SAGE_WORKTREES, SHOP, "pages", task, name), text);
const framed = page => panel(page).frameLocator("iframe");

const REVIEW = `Run R900 · task T9
STATUS done
RESULT FINDINGS. Two small problems stay in the Pay button.
EVIDENCE I read the change.
<form action="/api/answer" method="post"><input name="gate" value="G5"></form>
FINDINGS
- F-T9-1 low src/pay.js:12 A second tap shows no message. <script>parent.document.title = "hacked"</script>
- F-T9-2 low src/pay.js:40 [The link](javascript:parent.hacked=1) has no name.
QUESTIONS none
NOT VERIFIED nothing
BRANCH sage/pay 0123456789012345678901234567890123456789
`;
const reviewed = logbooks => {
  const dir = join(logbooks, SHOP);
  editTable(dir, "runs", rows => { const own = rows.find(row => row.task === "T9" && row.role === "code-reviewer"); return [...rows, { ...own, id: "R900", status: "done", ended: new Date(Date.parse(own.started) + 600_000).toISOString() }]; });
  write(join(dir, "reports/R900.md"), REVIEW);
};

test("T1678 A12, A20: the row of a report says what it found, one click opens it in the look of the panel, and nothing in it can reach the board", async t => {
  const f = await board(t, "each", { edit: reviewed }), page = await open(t, f, { hash: at("T9") }), posts = [];
  page.on("request", request => request.method() === "POST" && posts.push(request.url()));
  const row = panel(page).locator("a.said");
  assert.match(await row.innerText(), /^Code review, .+\n+Found 2 small problems$/i);
  await row.click();
  await shows(page, "Code review");
  const text = framed(page).locator("main");
  assert.match(await text.innerText(), /^\s*It found 2 small problems\.\s+Two small problems stay in the Pay button\./);
  const whole = await framed(page).locator("body").innerText();
  assert.deepEqual([whole.split("R900").length - 1, whole.trim().split("\n").at(-1).includes("R900")], [1, true], "the number of the agent stands only in the last line");
  assert.equal(await panel(page).locator("iframe").getAttribute("sandbox"), "allow-same-origin allow-popups allow-popups-to-escape-sandbox");
  assert.equal(await framed(page).locator("script, form, input, [href^='javascript:']").count(), 0);
  assert.deepEqual([await page.title(), await page.evaluate(() => window.hacked ?? null), posts], [await page.title(), null, []]);
  assert.doesNotMatch(await page.title(), /hacked/);
  const fits = await panel(page).locator("iframe").evaluate(frame => { const { borderTopWidth, backgroundColor } = getComputedStyle(frame), doc = frame.contentDocument; return [borderTopWidth, backgroundColor, frame.clientHeight >= doc.body.scrollHeight, getComputedStyle(doc.body).fontSize === getComputedStyle(document.body).fontSize]; });
  assert.deepEqual(fits, ["0px", "rgba(0, 0, 0, 0)", true, true], "no box in the box, and no second scroll bar");
});

test("T1678 A22, F-T1678-9: a panel that opens or closes moves the left edge of nothing, and the open card stays in the window", async t => {
  const f = await board(t, "each");
  for (const width of [1440, 1920]) {
    const page = await open(t, f, { hash: "#work", width }), lefts = () => page.evaluate(() => [".logo", ".nav a", "h1", ".kcol, .kan > *"].map(name => document.querySelector(name).getBoundingClientRect().left));
    const card = page.locator(`.kc[data-task="${key("T14")}"]`);
    await card.scrollIntoViewIfNeeded();
    const before = await lefts(), top = await card.evaluate(one => one.getBoundingClientRect().top);
    await card.click();
    await shows(page, "Offline maps");
    assert.deepEqual(await lefts(), before, `${width} px, open`);
    const now = await card.evaluate(one => one.getBoundingClientRect());
    assert.ok(now.top >= 0 && now.bottom <= 900, `${width} px: the card stays in the window, ${now.top} after ${top}`);
    await page.keyboard.press("Escape");
    await closed(page);
    assert.deepEqual(await lefts(), before, `${width} px, closed`);
  }
});

test("T1678 A23, F-T1678-6, F-T1678-13, F-T1678-14, F-T1678-25: a double click opens a panel and leaves it open, a click in its empty part too, and two quick closes stay on the page", async t => {
  const page = await open(t, await board(t, "each"), { hash: "#now" });
  for (const [bar, row] of [["agents", ".acards a[data-task]"], ["results", ".got a[data-task]"]]) {
    await page.locator(`.nav [data-bar=${bar}]`).click();
    await page.locator(row).first().dblclick();
    await panel(page).locator(".folds").waitFor();
    const box = await page.locator("dialog").boundingBox();
    await page.mouse.click(box.x + 8, box.y + box.height - 8);
    await nextFrame(page);
    assert.equal(await page.locator("dialog").count(), 1, `${bar}: the panel stays open`);
    await panel(page).locator("a[data-run], a.strip").first().click();
    await page.evaluate(() => { const close = document.querySelector("dialog [aria-label=Close]"); close.click(); close.click(); });
    await closed(page);
    await page.evaluate(() => new Promise(done => setTimeout(done)));
    assert.equal(await hashOf(page), `#${bar}`, `${bar}: two closes go to the page and not past it`);
  }
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("combobox").fill("Checkout fix");
  await page.getByRole("option", { name: /^Checkout fix/ }).first().dblclick();
  await shows(page, "Checkout fix");
  await nextFrame(page);
  assert.equal(await page.locator("dialog").count(), 1, "a result of the jump box");
});

test("T1678 F-T1678-12: a double click on an answer in the panel of a milestone answers once and opens no task", async t => {
  const f = await board(t, "each", { edit: root => { editTable(join(root, SHOP), "gates", rows => { rows.find(row => row.id === "G92").answer = ""; return rows; }); } });
  const page = await openPaired(t, f, SHOP), hash = `#work?open=${q(`m.${key("M2")}`)}`;
  let sent = 0;
  page.on("request", request => { if (request.url().endsWith("/api/answer")) sent++; });
  for (const answer of ["approve", "change", "drop"]) {
    await page.goto(`${f.origin}/app/${hash}`);
    const button = panel(page).getByRole("button", { name: answer });
    await button.waitFor();
    await page.waitForTimeout(600);
    await button.dblclick();
    await panel(page).locator("[data-answered]", { hasText: /^Sent/ }).waitFor();
    assert.equal(await hashOf(page), hash, answer);
    await panel(page).getByRole("button", { name: "Undo" }).click();
    await button.waitFor();
  }
  assert.equal(sent, 3);
});

test("T1678 A26, F-T1678-3, F-T1678-7, F-T1678-11: a word of 148 letters in a question, an answer, a goal or a name wraps, and nothing scrolls to the side", async t => {
  const f = await board(t, "each", { edit: logbooks => {
    const dir = join(logbooks, SHOP);
    editTable(dir, "gates", rows => rows.map(row => row.id === "G5" ? { ...row, question: `Keep ${LONG}?`, options: `${LONG}|No`, recommendation: LONG } : row));
    editTable(dir, "milestones", rows => rows.map(row => row.id === "M2" ? { ...row, name: LONG, goal: `It keeps ${LONG}.` } : row));
    editTable(dir, "tasks", rows => rows.map(row => row.id === "T5" ? { ...row, name: LONG } : row));
  } });
  for (const [width, hash] of [[1440, "#now"], [390, "#now"], [1440, `#needs?q=${q(key("G5"))}`], [1440, at("T5")], [1440, `#work?open=${q(`m.${key("M2")}`)}`], [390, `#work?open=${q(`m.${key("M2")}`)}`]]) {
    const page = await openPaired(t, f, SHOP, hash);
    await page.setViewportSize({ width, height: 900 });
    await page.getByText(LONG).first().waitFor({ state: "attached" });
    await nextFrame(page);
    const wide = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll("dialog")].filter(one => one.scrollWidth > one.clientWidth).map(one => `${one.nodeName} ${one.scrollWidth} in ${one.clientWidth}`));
    assert.deepEqual(wide, [], `${width} px, ${hash}`);
    await page.context().close();
  }
});

test("T1678: a picture of each version of a design shows its whole height", async t => {
  const f = await board(t, "each");
  for (const name of ["v1", "v2"]) {
    pageFile("T5", `designs/${name}/version.json`, JSON.stringify({ about: "One long screen." }));
    pageFile("T5", `designs/${name}/screen.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 1280" width="320" height="1280"><rect width="320" height="1280" fill="#dde4ee"/></svg>`);
  }
  const page = await open(t, f, { hash: `#work?open=${q(`${key("T5")}/design`)}` }), pictures = page.locator(".ver img");
  await page.waitForFunction(() => { const all = [...document.querySelectorAll(".ver img")]; return all.length === 2 && all.every(one => one.naturalHeight > 0); });
  assert.deepEqual(await pictures.evaluateAll(all => all.map(one => Math.round(one.getBoundingClientRect().height / one.getBoundingClientRect().width))), [4, 4]);
});

test("T1678 F-T1678-30: two open design questions of one task name their version in the list", async t => {
  const f = await board(t, "each", { edit: logbooks => editTable(join(logbooks, SHOP), "gates", rows => rows.flatMap(row => row.id === "G5" ? [1, 2].map(n => ({ ...row, id: `G5${n}`, kind: "design", question: `Approve version ${n} of Shared lists?`, options: "Approve|Approve with your words|New version", recommendation: "Approve" })) : row)) });
  for (const name of ["v1", "v2"]) pageFile("T5", `designs/${name}/version.json`, JSON.stringify({ about: `Version ${name}.` }));
  for (const n of [1, 2]) write(join(f.logbooks, SHOP, "gates", `G5${n}.json`), JSON.stringify({ design: `designs/v${n}/index.html`, message: { kind: "design", title: "Shared lists", blocks: [{ t: "page", title: "Design", task: "T5", file: `designs/v${n}/index.html` }] } }));
  editTable(join(f.logbooks, SHOP), "tasks", rows => rows);
  const page = await open(t, f, { hash: "#needs" }), rows = page.locator(".qi b", { hasText: "Shared lists" });
  await page.waitForFunction(() => new Set([...document.querySelectorAll(".qi b")].map(one => one.textContent)).size === document.querySelectorAll(".qi b").length);
  assert.deepEqual((await rows.allTextContents()).sort(), ["Approve the design of Shared lists, version 1?", "Approve the design of Shared lists, version 2?"]);
});

test("T1678 F-T1678-1, F-T1678-5, F-T1678-31: no page and no panel shows a hidden character of the logbook without its mark", async t => {
  const f = await board(t, "each", { edit: logbooks => {
    const dir = join(logbooks, SHOP), sly = text => `${text}${HIDDEN}x`;
    editTable(dir, "tasks", rows => rows.map(row => ({ ...row, title: sly(row.title), kind: row.kind && row.kind })));
    editTable(dir, "runs", rows => rows.map(row => row.role === "code-reviewer" ? { ...row, role: sly("reader") } : row));
    editTable(dir, "gates", rows => rows.map(row => ({ ...row, options: `Yes|${sly("No")}`, recommendation: "Yes", question: sly(row.question) })));
    editTable(dir, "milestones", rows => rows.map(row => ({ ...row, name: sly(row.name), goal: sly(row.goal) })));
  } });
  const page = await open(t, f), raw = () => page.evaluate(mark => [document.body.innerText, ...[...document.querySelectorAll("[title], [aria-label], [alt]")].flatMap(one => ["title", "aria-label", "alt"].map(name => one.getAttribute(name) ?? ""))].filter(text => text.includes(mark)).map(text => text.slice(Math.max(0, text.indexOf(mark) - 40), text.indexOf(mark) + 5)), HIDDEN);
  let marks = 0;
  for (const hash of ["#now", "#needs", "#work", "#work?view=list", "#work?view=time", "#work?view=order", "#agents", "#results", at("T9"), at("T5"), `#work?open=${q(`${key("T9")}/agents`)}`, `#work?open=${q(`m.${key("M1")}`)}`]) {
    await page.goto(`${f.origin}/app/${hash}`);
    await page.locator("main:not([aria-busy])").waitFor();
    if (hash.includes("open=")) await panel(page).locator(".sk").first().waitFor({ state: "detached" });
    await nextFrame(page);
    assert.deepEqual(await raw(), [], hash);
    marks += (await page.locator("body").innerText()).split("\\u202e").length - 1;
  }
  assert.ok(marks > 10, `the marks show, ${marks}`);
});

test("F-T1678-10: the panel of a done task keeps the place of its first part when the text of the change arrives", async t => {
  const f = await board(t, "each"), page = await open(t, f, { hash: "#work" }), first = () => panel(page).locator("section h3").first().evaluate(one => [one.textContent, Math.round(one.getBoundingClientRect().top)]);
  let answer;
  await page.route("**/app/task/**", route => { answer = () => route.continue(); });
  await page.goto(`${f.origin}/app/${at("T15")}`);
  await panel(page).locator(".sk").first().waitFor();
  const before = await first();
  answer();
  await panel(page).getByText("Buyers get one email for each order.").waitFor();
  assert.deepEqual([before, before[0]], [await first(), "What changed for you"]);
});

test("F-T1678-15: the panel of a milestone says that you asked for changes, or that you dropped it", async t => {
  for (const [answer, says] of [["change", "You asked for changes."], ["drop", "You dropped it."]]) {
    const f = await board(t, "each", { edit: root => editTable(join(root, SHOP), "gates", rows => rows.map(row => row.id === "G92" ? { ...row, answer } : row)) }), page = await open(t, f, { hash: SHARING });
    await shows(page, "Sharing");
    assert.ok((await panel(page).innerText()).includes(says), answer);
  }
});

test("F-T1678-39: the panel of a task that cannot start says where to paste its request", async t => {
  const page = await open(t, await board(t, "each"), { hash: at("T2") });
  assert.match(await panel(page).locator(".askbox.bad").innerText(), /Gift notes cannot go on\.[^]*Paste the request in the chief's chat\.\s+Copy the request/);
});

test("F-T1678-32: an agent that ended with a question says so, and does not say that it needs you", async t => {
  const f = await board(t, "each", { edit: root => editTable(join(root, SHOP), "runs", rows => { const own = rows.find(row => row.task === "T9"); return [...rows, { ...own, id: "R901", role: "qa", status: "question", ended: new Date(Date.parse(own.started) + 600_000).toISOString() }]; }) });
  const page = await open(t, f, { hash: at("T9/R901") });
  await panel(page).locator(".folds").waitFor();
  assert.match(await panel(page).innerText(), /It ended with a question at \d\d:\d\d, after 10 min\./);
  assert.equal(await panel(page).getByText("Needs you").count(), 0);
});

test("F-T1678-41: the panel of a task whose chief stopped says what happened, with no word about the logbook", async t => {
  const page = await open(t, await board(t, "flags"), { hash: `#work?open=${q("shared/sample-notes-6b1c2d/T1")}` });
  await panel(page).locator(".folds").waitFor();
  const said = await panel(page).innerText();
  assert.match(said, /Its chief C1 stopped, so no agent works on it/);
  assert.doesNotMatch(said, /logbook/);
});

test("F-T1678-40: a panel that opens when the board does not run says so, and does not say that it tries again", async t => {
  const f = await board(t, "each"), page = await open(t, f, { hash: "#work" });
  await f.server.close();
  await page.getByText("The board is not running.").waitFor();
  await page.locator(`.kc[data-task="${key("T14")}"]`).click();
  assert.equal(await panel(page).getByRole("alert").filter({ hasText: "The board cannot read the rest" }).innerText(), "The board cannot read the rest of this task now. It is not running.");
});

test("F-T1678-48: one close is enough after any number of links inside a file, also from the panel of a task, twice in a row and with no Navigation API", async t => {
  const f = await board(t, "each"), file = at("T5/page.html"), inside = page => framed(page).getByRole("link", { name: /^(To part b|Next page)$/ });
  for (const [name, title] of [["page.html", "Sample page"], ["next.html", "Another page"]]) pageFile("T5", name, `<!doctype html><title>${title}</title><p><a href="#b">To part b</a> <a href="next.html">Next page</a></p><h2 id="b" style="margin-top: 900px">Part b</h2>`);
  const jump = async page => { await page.keyboard.press("ControlOrMeta+k"); await page.getByRole("combobox").fill("page.html"); await page.getByRole("option", { name: "page.html" }).first().click(); };
  const task = async page => { await page.locator(`.kc[data-task="${key("T5")}"]`).click(); await panel(page).locator("a.file", { hasText: "Sample page" }).first().click(); };
  const address = page => page.evaluate(hash => { location.hash = hash; }, file), close = page => page.locator("dialog").getByRole("button", { name: "Close" });
  const click = page => close(page).click(), esc = async page => { await close(page).focus(); await page.keyboard.press("Escape"); }, twice = page => close(page).evaluate(button => { button.click(); button.click(); });
  const old = async page => { await page.evaluate(() => Object.defineProperty(window, "navigation", { value: undefined })); await close(page).click(); };
  for (const [name, opens, closes, back] of [["jump box, Close", jump, click, "#now"], ["jump box, Esc", jump, esc, "#now"], ["task, Close", task, click, "#now"], ["task, two quick closes", task, twice, "#now"], ["address, Close", address, click, "#work"], ["an older browser", task, old]]) {
    const page = await open(t, f, { hash: "#now" });
    await page.locator(".nav [data-bar=work]").click();
    await page.locator(".kc").first().waitFor();
    await opens(page);
    for (const link of [0, 1, 0]) await inside(page).nth(link).click();
    assert.equal(await hashOf(page), file, name);
    await closes(page);
    await closed(page);
    await nextFrame(page);
    assert.equal(await hashOf(page), "#work", name);
    if (back) { await page.goBack(); assert.equal(await hashOf(page), back, `${name}: Back in the browser`); }
    await page.context().close();
  }
  const page = await open(t, f, { hash: "#work" });
  await task(page);
  await inside(page).first().click();
  await page.locator("dialog").getByRole("button", { name: "‹ Shared lists" }).click();
  await shows(page, "Shared lists");
  assert.equal(await hashOf(page), at("T5"), "the name at the top leads back to the task");
});

const field = (label, text) => ({ t: "field", label, text }), answers = (rows, pick = 0) => ({ t: "table", head: ["Answer", "Next", "Cost"], rows, pick });
const BATCH = { kind: "question", title: "Two choices for shared lists", blocks: [field("Where", "The plan of the shared list."), field("Approve", "Two rules."), field("Choice", "Each choice has its own answers."),
  { t: "section", label: "Question 1: Copies", body: [{ t: "p", text: "Can a viewer copy the list?" }, answers([["Yes, as a private list", "The plan adds a button.", "1 to 2 h"], ["No", "Viewers only read.", "none"]])] },
  { t: "section", label: "Question 2: Old lists", body: [{ t: "p", text: "What happens to the old lists?" }, answers([["Delete them", "All old lists go for good.", "small"], ["Keep them", "Nothing changes.", "none"]])] },
  field("Default", "The task waits."), field("Due", "No date"), field("Next", "The chief builds it.")] };
const asks = (options, message, more, id = "G5") => root => {
  const dir = join(root, SHOP);
  if (message) write(join(dir, `gates/${id}.json`), JSON.stringify({ message }));
  editTable(dir, "gates", rows => rows.map(row => row.id === id ? { ...row, question: message?.title ?? row.question, options, recommendation: options.split("|")[0], ...more } : row));
};
const PICKED = "Accept all your picks|I answer each one", ROW = /Delete them\s+the chief's pick\s+All old lists go for good\.\s+small/;

test("F-T1678-61: a question with two choices shows each answer with its pick above the buttons, on Needs you, in the panel of its task and after the answer", async t => {
  const f = await board(t, "each", { edit: asks(PICKED, BATCH) }), page = await openPaired(t, f, SHOP, `#needs?q=${q(key("G5"))}`), above = async (text, button) => { const [one, two] = await Promise.all([text.boundingBox(), button.boundingBox()]); return one.y + one.height <= two.y; };
  const why = page.locator("#ask .why");
  await why.waitFor();
  assert.match(await why.innerText(), ROW);
  assert.match(await why.innerText(), /Question 1: Copies\s+Can a viewer copy the list\?[^]*Yes, as a private list\s+the chief's pick[^]*Question 2: Old lists/);
  assert.ok(await above(why, page.locator("#ask .opts")));
  await page.setViewportSize({ width: 390, height: 900 });
  await nextFrame(page);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), "no scroll to the side at 390 px");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${f.origin}/app/${at("T5")}`);
  await panel(page).locator(".askbox .why").waitFor();
  assert.match(await panel(page).locator(".askbox").innerText(), ROW);
  assert.ok(await above(panel(page).locator(".askbox .why"), panel(page).getByRole("button", { name: "Accept all your picks" })));
  editTable(join(f.logbooks, SHOP), "gates", rows => rows.map(row => row.id === "G5" ? { ...row, answer: "Accept all your picks", answered: JSON.stringify({ at: f.now.toISOString(), via: "chat" }) } : row));
  await page.goto(`${f.origin}/app/#needs?q=${q(key("G5"))}`);
  await page.locator("#ask").getByText("Answered first in").waitFor();
  assert.match(await why.innerText(), ROW);
  assert.doesNotMatch(await why.innerText(), /If you do not answer/);
});

test("F-T1678-61: an answer table goes away only when each of its rows stands beside its option, and a question with one choice says nothing twice", async t => {
  const one = rows => ({ ...BATCH, blocks: [field("Choice", "Can a viewer copy the list?"), answers(rows)] }), YES = ["Yes", "The plan adds a button.", "1 h"], NO = ["No", "Viewers only read.", "none"];
  for (const [name, message, tables] of [["each row", one([YES, NO]), 0], ["one row more", one([YES, NO, ["Later", "The list waits.", "none"]]), 1], ["the same names in two choices", { ...BATCH, blocks: [1, 2].map(n => ({ t: "section", label: `Question ${n}: Copies`, body: [answers([YES, ["No", `Rule ${n} goes.`, "none"]])] })) }, 1]]) {
    const f = await board(t, "each", { edit: asks("Yes|No", message) }), page = await open(t, f, { hash: `#needs?q=${q(key("G5"))}` });
    await page.locator("#ask .opts dl").first().waitFor();
    assert.equal(await page.locator("#ask table").count(), tables, name);
    await page.goto(`${f.origin}/app/${at("T5")}`);
    await panel(page).locator(".folds").waitFor();
    await nextFrame(page);
    assert.equal(await panel(page).locator(".askbox .why").count(), tables, `${name}, in the panel of the task`);
    await page.context().close();
  }
});

test("F-T1678-70: a question that is one of two choices shows both tables above its buttons, in the panel of its task and of its milestone", async t => {
  const named = JSON.parse(JSON.stringify(BATCH).replace("Delete them", "approve").replace("Keep them", "change"));
  for (const [id, hash, options, message, more] of [["G5", at("T5"), "Delete them|Keep them", BATCH], ["G92", SHARING, "approve|change|drop", named, { question: "Approve milestone M2?", answer: "" }]]) {
    const f = await board(t, "each", { edit: asks(options, message, more, id) }), page = await openPaired(t, f, SHOP, hash), box = panel(page).locator(`.askbox[data-need="${key(id)}"]`), why = box.locator(".why");
    await why.waitFor();
    assert.match(await why.innerText(), /Question 1: Copies[^]*Yes, as a private list\s+the chief's pick\s+The plan adds a button\.[^]*Question 2: Old lists[^]*(Delete them|approve)\s+the chief's pick\s+All old lists go for good\.\s+small\s+(Keep them|change)\s+Nothing changes\./, id);
    const [text, first] = await Promise.all([why, box.locator(".btns button").first()].map(one => one.boundingBox()));
    assert.ok(text.y + text.height <= first.y, id);
  }
});

test("F-T1678-70: the answers in a panel wait for the text of each question there, so a late table moves no button under the pointer", async t => {
  const f = await board(t, "each", { edit: root => {
    editTable(join(root, SHOP), "gates", rows => [...rows, { ...rows.find(row => row.id === "G5"), id: "G6" }]);
    asks("Yes, as a private list|No", BATCH)(root);
    asks("Delete them|Keep them", BATCH, {}, "G6")(root);
  } }), page = await openPaired(t, f, SHOP, at("T5")), buttons = panel(page).locator(".askbox .btns button"), seen = () => buttons.filter({ visible: true }).count(), read = { G5: Promise.withResolvers(), G6: Promise.withResolvers() };
  for (const id in read) await page.route(`**/app/gate/${btoa(key(id)).replace(/=+$/, "")}`, async route => { await read[id].promise; await route.continue(); });
  await page.reload();
  await buttons.nth(3).waitFor({ state: "attached" });
  assert.equal(await seen(), 0, "no question is read");
  read.G6.resolve();
  await panel(page).locator(".askbox .why").waitFor();
  assert.equal(await seen(), 0, "the table of the first question can still come");
  read.G5.resolve();
  await buttons.first().waitFor();
  assert.deepEqual([await seen(), await panel(page).locator(".askbox .why").count()], [4, 2]);
});

test("F-T1678-61: in the panel of a design, a question with one choice has a link to why it asks", async t => {
  const f = await board(t, "each", { edit: asks("Approve|Approve with your words|New version", null, { kind: "design" }) });
  pageFile("T5", "designs/v1/version.json", JSON.stringify({ about: "Version 1." }));
  const page = await open(t, f, { hash: at("T5/design") });
  await panel(page).getByRole("link", { name: "Why it asks" }).click();
  await page.locator("#ask .why").waitFor();
  assert.equal(await hashOf(page), `#needs?q=${q(key("G5"))}`);
});

test("F-T1678-49: the row, the report and the panel of the agent never say that a report is clean when it is not", async t => {
  const texts = { R911: "STATUS done\nRESULT FINDINGS. One serious problem.\nEVIDENCE none\nFINDINGS\nF-T9-1 high src/pay.js:12 a payment is sent two times\nQUESTIONS none\nNOT VERIFIED none\nBRANCH none\n", R912: "The checks still run. I wait for them.\n" };
  const says = { R911: "found problems, but its report is not clear", R912: "gives no result" };
  const f = await board(t, "each", { edit: root => {
    const dir = join(root, SHOP);
    editTable(dir, "runs", rows => { const own = rows.find(row => row.task === "T9" && row.role === "code-reviewer"); return [...rows, ...Object.keys(texts).map(id => ({ ...own, id, status: "done", ended: new Date(Date.parse(own.started) + 600_000).toISOString() }))]; });
    for (const [id, text] of Object.entries(texts)) write(join(dir, `reports/${id}.md`), text);
  } });
  for (const [id, text] of Object.entries(says)) {
    const page = await open(t, f, { hash: at("T9") }), row = panel(page).locator(`a.said[href$="${id}"]`), result = panel(page).locator("section", { hasText: "Its result" });
    assert.ok((await row.innerText()).toLowerCase().includes(text), id);
    assert.equal(await row.locator(".gd").count(), 0, `${id}: not in green`);
    await row.click();
    await framed(page).getByText(`It ${text}.`).waitFor();
    assert.ok((await framed(page).locator("main").innerText()).includes(id === "R911" ? "a payment is sent two times" : "I wait for them."), id);
    await framed(page).locator("main").click();
    await page.keyboard.press("Escape");
    await closed(page);
    await page.goto(`${f.origin}/app/${at(`T9/${id}`)}`);
    await result.waitFor();
    assert.ok((await result.innerText()).includes(`It ${text}.`), id);
    await page.context().close();
  }
});
