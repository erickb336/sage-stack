import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { linkSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { buildBoardModel } from "../packages/sage-core/board-model.mjs";
import { readBoardSources } from "../packages/sage-core/board-reader.mjs";
import { PAGE_TYPES, fileKind, readReport } from "../packages/sage-core/index.mjs";
import { renderMarkdown } from "../packages/sage-board/markdown.mjs";
import { oldQuestion, readerPage, readerUrl, recordedPages } from "../packages/sage-board/reader.mjs";
import { loadBoardApp } from "../packages/sage-board/server.mjs";
import { writeTasksLogbook } from "./fixtures/board-app.mjs";
import { quietBoard } from "./fixtures/quiet-board.mjs";
import { boardCommandPort } from "./fixtures/board-port.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const NOW = "2026-11-13T12:00:00.000Z";
const KEY = id => `shared/sample-app-abc123/${id}`;
const ORIGIN = "http://127.0.0.1:5000";
const FORMAT = /\p{Cf}/u;

function world(t, options = {}) {
  const dir = tempDir("sage-board-documents-"), before = process.env.SAGE_WORKTREES;
  process.env.SAGE_WORKTREES = join(dir, "worktrees");
  t.after(() => { if (before === undefined) delete process.env.SAGE_WORKTREES; else process.env.SAGE_WORKTREES = before; rmSync(dir, { recursive: true, force: true }); });
  const logbook = writeTasksLogbook(join(dir, "logbooks"), join(dir, "worktrees"), NOW, { documents: true, ...options });
  const sources = [{ id: "shared", path: join(dir, "logbooks"), label: "Shared" }];
  const model = () => buildBoardModel(readBoardSources(sources, { now: Date.parse(NOW) }), { now: NOW });
  return { dir, logbook, pages: join(dir, "worktrees", "sample-app-abc123", "pages"), sources, model };
}
function read(w, task, kind, arg = null, view = {}, model = w.model()) {
  const page = readerPage({ model, configured: w.sources, url: readerUrl(KEY(task), kind, arg, view), origin: ORIGIN, render: renderMarkdown });
  return page && { ...page, html: page.top + page.rest, text: (page.top + page.rest).replace(/<style>[\s\S]*?<\/style>/, "").replace(/<[^>]+>/g, " ").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).replace(/&quot;/g, "\"").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\s+/g, " ") };
}
const headings = html => [...html.matchAll(/<h2 class="part">([^<]*)<\/h2>/g)].map(match => match[1].replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)));
const statesOf = html => [...html.matchAll(/<p class="muted">((?:Serious|Medium|Small)[^<]*)<\/p>/g)].map(match => match[1]);

test("T1064, T1678: a brief says what the agent was asked first, then each part under its own name, and the numbers stand in the last line only", t => {
  const w = world(t), page = read(w, "T3", "brief", "R7");
  assert.match(page.html, /<h1>What the builder was asked<\/h1><div class="md said">/, "the goal comes first, with no field name");
  assert.deepEqual(headings(page.html), ["Scope", "Context", "Decisions", "Acceptance", "Verify", "Budget", "Forbidden", "Report", "Standing"]);
  assert.match(page.html, /<ul>\n<li>Change the limit reader\.<\/li>\n<li>Keep the old keys readable\.<\/li>/, "the field's list renders as a list, without the column indent");
  assert.match(page.html, /<p class="last"><a href="\/app\/#work\?open=shared%2Fsample-app-abc123%2FT3">Task T3<\/a>(?: · [^<]*| · <a [^>]*>PR 12<\/a>)* · agent R7 · sonnet · Codex · C2<\/p>/, "T1083, T1645: the task's link opens its panel");
  assert.equal([...page.text.matchAll(/\bR7\b/g)].length, 1);
});

test("T1064, T1678: a report starts with its result in words, then each problem with its text and its state, what it checked and what not; the proof lines and the branch are folds", t => {
  const w = world(t), page = read(w, "T3", "report", "R5");
  assert.match(page.html, /<h1>Code review<\/h1><p class="says">It found 2 problems\.<\/p>/);
  assert.deepEqual(headings(page.html), ["1. A revoked limit still applies for 10 minutes.", "2. The limit field has no label.", "What it checked", "Not checked"], "a part with the word none does not show");
  assert.match(page.html, /<details><summary class="muted">How to see it<\/summary><pre class="md">src\/limits\.js:42\nproof: npm test -- scripts\/limits-probe\.test\.mjs\nsaw: the limit 5 after revoke<\/pre><\/details>/);
  assert.match(page.html, /<p>The limit change works and its tests pass\./, "the counts of the first line stand in the sentence above, one time");
  assert.match(page.html, /<details><summary>The branch and its files<\/summary>/);
  assert.match(page.html, /<a href="https:\/\/github\.com\/sample-owner\/sample-app\/pull\/12">PR 12<\/a> · agent R5/);
  assert.doesNotMatch(page.html.replace(/<style>[\s\S]*?<\/style>/, ""), />(?:STATUS|RESULT|FINDINGS|EVIDENCE|QUESTIONS|NOT VERIFIED|BRANCH)<|In the logbook|<h2[^>]*>[^<]*\bF1\b/, "no field names and no keys");
});

function reviewOf(w, lines, rows, decisions = []) {
  const add = (table, row) => addRows(w.logbook, table, [row]);
  add("runs", { id: "R31", task: "T3", role: "code-reviewer", round: "0", status: "done", started: "2026-11-13T10:00:00.000Z", ended: "2026-11-13T11:00:00.000Z", chief: "C2" });
  for (const [key, severity, status, summary, task = "T3"] of rows) add("findings", { task, key, round: "0", source: "code-reviewer", severity, summary, triage: status === "dismissed" ? "dismiss" : "fix", reason: "", status, run: task === "T3" ? "R31" : "", class: "" });
  for (const row of decisions) add("decisions", { at: "2026-11-13T11:30:00.000Z", task: "T3", ...row });
  writeFileSync(join(w.logbook, "reports", "R31.md"), ["STATUS        done", "RESULT        FINDINGS · see below", "EVIDENCE      npm test: pass", "FINDINGS", ...lines, "QUESTIONS     none", "NOT VERIFIED  none", `BRANCH        b, head ${"d".repeat(40)}`].join("\n"));
  const { html } = read(w, "T3", "report", "R31");
  return { says: /<p class="says">([^<]*)<\/p>/.exec(html)[1], states: statesOf(html) };
}

test("T1064, T1678: a problem shows a state only when the logbook's row is surely its own: the same summary, or one state for each row of the review", t => {
  const cases = [
    { name: "the same summary", lines: ["- F1 medium first", "- F2 low second", "- F3 low third"], rows: [["F-T3-17", "high", "open", "first"], ["F-T3-18", "medium", "closed", "second"]],
      says: "It found 3 problems, 1 repaired.", states: ["Medium. Still open.", "Small. Repaired.", "Small."] },
    { name: "other summaries and two states: no guess", lines: ["- F1 low in truth dismissed", "- F2 medium in truth open"], rows: [["F-T3-17", "medium", "dismissed", "a"], ["F-T3-18", "low", "open", "b"]],
      says: "It found 2 problems, 1 set aside.", states: ["Small.", "Medium."] },
    { name: "one state for each row", lines: ["- F1 low first", "- F2 low second"], rows: [["F-T3-17", "low", "closed", "a"], ["F-T3-18", "low", "closed", "b"]],
      says: "It found 2 small problems, both repaired.", states: ["Small. Repaired.", "Small. Repaired."] },
    { name: "moved to another task", lines: ["- F1 medium first", "- F2 low second"], rows: [["F-T3-13", "medium", "closed", "first"], ["F-T9-1", "low", "open", "second", "T9"]],
      decisions: [{ decision: "F-T3-14 moved to T9 as F-T9-1: second", why: "the follow-up task (from R31, low): Later polish" }],
      says: "It found 2 problems, 1 repaired, 1 moved to another task.", states: ["Medium. Repaired.", "Small. Moved to another task."] },
  ];
  for (const { name, lines, rows, decisions, ...wanted } of cases) assert.deepEqual(reviewOf(world(t), lines, rows, decisions), wanted, name);
});

test("T1064: a report shows each finding that the hook reads, with the hook's severity: the dash, numbered, long-dash and indented forms", t => {
  const w = world(t), file = join(w.logbook, "reports", "R5.md"), text = readFileSync(file, "utf8");
  writeFileSync(file, text.replace(/^FINDINGS\n[\s\S]*?(?=^QUESTIONS)/m, ["FINDINGS", "- F1 - high - the dash form: a save loses data", "    src/save.js:3", "    proof: npm test", "    saw: `lost`",
    "1. F2 high the numbered form: a crash on start", "- F3 — medium the long-dash form", "  - F4 low an indented finding", ""].join("\n")));
  assert.deepEqual(readReport(readFileSync(file, "utf8")).findings.map(item => `${item.key} ${item.severity}`), ["F1 high", "F2 high", "F3 medium", "F4 low"], "the hook reads four findings");
  const { html } = read(w, "T3", "report", "R5");
  assert.deepEqual(headings(html).slice(0, 4), ["1. The dash form: a save loses data", "2. The numbered form: a crash on start", "3. The long-dash form", "4. An indented finding"]);
  assert.deepEqual(statesOf(html).map(line => line.split(".")[0]), ["Serious", "Serious", "Medium", "Small"]);
});

test("T1064, F-T1678-19, -23: each reason why a file does not show has its own words: at work, no copy, a link, a folder, too large, gone from the folder", t => {
  const w = world(t), said = (...args) => read(w, ...args).text;
  assert.match(said("T3", "report", "R6"), /The tester works on it \(30 min\)\. Its report comes when it ends\./);
  assert.match(said("T3", "report", "R7"), /The builder left no report\./, "R7's kept report names another task, so it is not R7's");
  assert.match(said("T3", "brief", "R5"), /The board has no copy of what it was asked\./);
  rmSync(join(w.logbook, "reports", "R5.md"));
  assert.match(said("T3", "report", "R5"), /The limits change is correct\./, "the review's kept report");
  assert.match(said("T3", "report", "R99"), /The task has no agent R99\./);
  const stale = read(w, "T3", "brief", "R7", {}, { ...w.model(), stale: true });
  assert.match(stale.text, /The board cannot read the logbook now\. This is the copy that it read at \d\d:\d\d\./);
  assert.match(stale.text, /Change the limit reader/, "the copy still shows");
  symlinkSync(join(w.logbook, "briefs", "R7.md"), join(w.logbook, "briefs", "R5.md"));
  assert.match(said("T3", "brief", "R5"), /The board cannot read this file\. The file is a link, and the board does not open links\./, "a link is not followed");
  rmSync(join(w.logbook, "briefs", "R5.md"));
  mkdirSync(join(w.logbook, "briefs", "R5.md"));
  assert.match(said("T3", "brief", "R5"), /The board cannot read this file\. It is a folder, not a file\./);
  writeFileSync(join(w.logbook, "reports", "R5.md"), "x".repeat((1 << 20) + 1));
  assert.match(said("T3", "report", "R5"), /The board cannot read this report\. The file is over 1 MiB/);
  symlinkSync(join(w.pages, "T3", "notes.md"), join(w.pages, "T3", "linked.md"));
  assert.match(said("T3", "page", "linked.md"), /The board does not open this page\. The file is a link, and the board does not open links\./);
  assert.match(said("T3", "page", "never.md"), /This page is not in the folder of this task\. It may be gone, or not written yet\./);
});

test("T1064: an older Codex run's brief comes from its kept file briefs/sage_<role>_t<n>_r<n>.json", t => {
  const w = world(t);
  writeFileSync(join(w.logbook, "briefs", "sage_qa_t3_r6.json"), JSON.stringify({ task: "sage_qa_t3_r6", text: "Run R6 · task T3 (qa)\n\nGOAL        Check the limits change as a user would.\n\nACCEPTANCE  PASS or FAIL, with evidence.\n", checked: true }));
  writeFileSync(join(w.logbook, "briefs", "sage_code_reviewer_t3_r5.json"), JSON.stringify({ task: "sage_code_reviewer_t3_r5", text: "Run R5 · task T3 (code-reviewer)\n\nGOAL        Review the limits change.\n" }));
  assert.match(read(w, "T3", "brief", "R6").text, /What the tester was asked Check the limits change as a user would\. Acceptance PASS or FAIL, with evidence\./);
  assert.match(read(w, "T3", "brief", "R5").text, /Review the limits change\./, "a role with a dash has an underscore in the file name");
  writeFileSync(join(w.logbook, "briefs", "sage_qa_t3_r6.json"), "{ not json");
  assert.match(read(w, "T3", "brief", "R6").text, /The board cannot read this file\. The file is not valid JSON\./);
});

test("T1064: a Markdown page has a contents list and its pictures from the task's pages folder; a recorded page that is gone says so", t => {
  const w = world(t), page = read(w, "T3", "page", "retry-design.md");
  assert.match(page.html, /<nav class="toc" aria-label="Contents">.*<a class="l1" href="#h-the-rule">The rule<\/a><a class="l1" href="#h-the-code">The code<\/a><\/nav>/s);
  assert.equal([...page.html.matchAll(/<h1\b/g)].length, 1, "the page's first heading is its title, once");
  assert.match(page.html, /<h1>Retry with backoff<\/h1>/);
  assert.match(page.html, /<a href="(\/pages\/sample-app-abc123\/T3\/retry\.svg)"><img src="\1" alt="The retry screen"/, "a picture opens its own file");
  assert.match(page.html, /<a href="\/read\/[\w-]+\/page\/notes\.md">the notes<\/a>/, "a relative link to another Markdown page opens it in the reader");
  assert.match(page.html, /<a href="\/pages\/sample-app-abc123\/T3\/retry-design\.md">Open the file<\/a>/);
  const framed = read(w, "T3", "page", "retry-design.md", { in: "board" }).html;
  assert.doesNotMatch(framed, /<h1\b|class="toc"|<header/, "T1678: in the panel, the panel has the title");
  assert.match(read(w, "T3", "page", "gone-plan.md").text, /The file is gone\. The chief recorded it, and it is no longer in the folder of this task\./);
  assert.match(read(w, "T3", "page", "notes.md").text, /notes\.md · recorded .*, changed since/, "a page that differs from its recorded digest says so");
});

test("T1678: an old link to a question opens the same question in Needs you, and no reader page has one", t => {
  const w = world(t), old = `/read/${Buffer.from(KEY("T10")).toString("base64url")}/question/G4`;
  for (const url of [old, `${old}?back=needs`, `${old}?theme=light&open=all`]) assert.equal(oldQuestion(url), `/app/#needs?q=${encodeURIComponent(KEY("G4"))}`, url);
  for (const url of [`${old}x`, `/read/zz/question/G4`, readerUrl(KEY("T3"), "report", "R5"), "//example.com/question/G4"]) assert.equal(oldQuestion(url), null, url);
  assert.equal(readerPage({ model: w.model(), configured: w.sources, url: old, origin: ORIGIN, render: renderMarkdown }), null);
});

test("T1064: a design shows today's version or two versions side by side, each with its screenshots, the prototype link and the owner's decisions; an arena shows candidates, scores and the judge's final", t => {
  const w = world(t);
  const today = read(w, "T10", "design");
  assert.match(today.text, /v2 · 12 Nov \d\d:\d\d Today designer R8/);
  assert.deepEqual([...today.html.matchAll(/<img src="([^"]+)"/g)].map(match => match[1]), ["/pages/sample-app-abc123/T10/designs/v2/first.svg", "/pages/sample-app-abc123/T10/designs/v2/after.svg"]);
  assert.match(today.html, /href="\/pages\/sample-app-abc123\/T10\/designs\/v2\/index\.html">Open the prototype/);
  assert.doesNotMatch(today.html, /designs\/A\//, "arena candidates are not design versions");
  const compare = read(w, "T10", "design", null, { view: "compare" });
  assert.deepEqual([...compare.html.matchAll(/<section class="version" aria-label="(\w+)">/g)].map(match => match[1]), ["v1", "v2"]);
  const decisionsOf = page => Object.fromEntries([...page.html.matchAll(/<section class="version" aria-label="(\w+)">([\s\S]*?)<\/section>/g)].map(([, name, card]) => [name, [...card.matchAll(/<div class="decision">([\s\S]*?)<\/div>/g)].map(([, row]) => row.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").replace(/ · asked .*/, ""))]));
  assert.deepEqual(decisionsOf(compare), { v1: ["G7 · Which design for the share sheet?You answered: v2 · it chose v2 · the other options: v1"], v2: [] }, "F-T1075-32: the decision stays under v1, which lists it, and names the version it chose");
  const model = w.model();
  model.tasks.find(item => item.key === KEY("T10")).gateRows.find(gate => gate.id === "G7").answer = "Neither: ask again";
  assert.deepEqual(decisionsOf(read(w, "T10", "design", null, { view: "compare" }, model)).v1, ["G7 · Which design for the share sheet?You answered: Neither: ask again · the other options: v2, v1"], "an answer that names no version chooses none");
  const arena = read(w, "T10", "arena");
  assert.deepEqual([...arena.html.matchAll(/<section class="card[^"]*"><h3><span>(\w+) .*?<span class="pill[^"]*">([\w ]+)<\/span><\/h3>.*?<span class="score">(\d+)<\/span> of (\d+)/g)].map(match => match.slice(1)), [["A", "Base", "21", "25"], ["B", "Not used", "17", "25"]]);
  assert.match(arena.text, /Fits the brief 5 of 5 3 of 5/);
  assert.match(arena.text, /Base: candidate A\. It scored highest and fits the brief best\. Grafted in From B: the total in the tooltip\. Not used B's header total: it hides which list waits\. You answered G12: A/);
});

test("T1116: a Markdown page shows its pictures from the task's pages folder and its data: pictures; a picture from another host, outside the folder, too deep or of another type shows its alt text", t => {
  const w = world(t), folder = join(w.pages, "T3"), PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  mkdirSync(join(folder, "shots", "a", "b", "c"), { recursive: true });
  for (const file of ["shots/screen.png", "shots/a/b/deep.png", "shots/a/b/c/too-deep.png"]) writeFileSync(join(folder, file), "PNG SAMPLE");
  writeFileSync(join(folder, "walk.md"), ["# Walk", "", "![The first screen](shots/screen.png)", "", "![Three folders down](shots/a/b/deep.png)", "", `![A dot](${PNG})`, "",
    "![From another host](https://example.com/screen.png) ![Out of the folder](../T10/designs/v2/first.svg) ![From the root](/shots/screen.png)", "",
    "![Too deep](shots/a/b/c/too-deep.png) ![Not a picture](walk.md) ![A data drawing](data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=) ![A data page](data:text/html;base64,PGI+eDwvYj4=)", "",
    `[a data link](${PNG})`, ""].join("\n"));
  const page = read(w, "T3", "page", "walk.md");
  assert.deepEqual([...page.html.matchAll(/<img src="([^"]+)" alt="([^"]*)"/g)].map(match => [match[1], match[2]]), [
    ["/pages/sample-app-abc123/T3/shots/screen.png", "The first screen"], ["/pages/sample-app-abc123/T3/shots/a/b/deep.png", "Three folders down"], [PNG, "A dot"]]);
  for (const alt of ["From another host", "Out of the folder", "From the root", "Too deep", "Not a picture", "A data drawing", "A data page"]) assert.match(page.text, new RegExp(`Picture not shown: ${alt}\\.`), alt);
  assert.doesNotMatch(page.html, /href="data:/, "a data: link is no link");
  assert.match(read(w, "T3", "page", "retry-design.md").html, /<img src="\/pages\/sample-app-abc123\/T3\/retry\.svg" alt="The retry screen"/, "an older page still shows its picture");
});

test("T1064 security: hostile Markdown and hostile logbook text render harmless: no raw HTML, no script or javascript: link, no outside or traversal picture, no bidi override", t => {
  const w = world(t, { hostile: true });
  const pages = [["T3", "page", "hostile.md"], ["T3", "brief", "R7"], ["T3", "report", "R5"], ["T10", "design"], ["T10", "arena"]].map(([task, kind, arg]) => read(w, task, kind, arg ?? null));
  for (const page of pages) {
    const body = page.html.replace(/<style>[\s\S]*?<\/style>/, "");
    assert.doesNotMatch(body, /<(?:script|iframe|form|object|embed|base|meta http-equiv)\b/i);
    for (const tag of body.match(/<[a-z][^>]*>/gi)) assert.doesNotMatch(tag, /\son[a-z]+\s*=/i, `no event attribute: ${tag}`);
    assert.doesNotMatch(body, /(?:href|src)="\s*(?:javascript|data|vbscript):/i);
    assert.doesNotMatch(body, /(?:href|src)="(?:\/\/|\/api|https?:\/\/(?!github\.com\/sample-owner|example\.com))/i, "no link to another host, other than the PR, and none to the write API");
    for (const [, src] of body.matchAll(/<img src="([^"]+)"/g)) assert.match(src, /^\/pages\/sample-app-abc123\/T(?:3|10)\/(?!.*\.\.)/, `a picture only from the task's own pages folder: ${src}`);
    assert.doesNotMatch(body, FORMAT, "no raw format mark (bidi control, zero-width mark)");
  }
  const md = pages[0].html;
  assert.match(md, /&lt;script&gt;window\.hacked=1&lt;\/script&gt;/, "raw HTML shows as text");
  assert.match(md, /\[run it\]\(javascript:window\.hacked=3\)/, "a javascript: link stays text");
  assert.match(md, /Picture not shown: outside\. .*Picture not shown: traversal\./s);
  assert.match(md, /abc\\u202edcba and isolate \\u2066x\\u2069 end\./, "bidi controls show as visible marks");
  assert.match(pages[1].html, /&lt;script&gt;window\.hacked=11&lt;\/script&gt; \\u202eevil/, "the brief's raw HTML and bidi override show as text");
  assert.equal(read(w, "T3", "page", "../T10/designs/v2/notes.md"), null, "a path out of the task folder is no reader page");
  writeFileSync(join(w.pages, "T3", "entity.md"), ["# Entity &#x202E;gnirts", "", "## Isolate &#8295;x&#8297;", "",
    "Text: abc&#x202E;gpj.exe, zero width a&#x200B;b, mark a&#x200F;1, Arabic mark a&#x61C;1, BOM a&#xFEFF;b, raw a\u200eb.", "",
    "Code: `x&#x202E;y` and `x\u202ey`.", "", "```", "fence \u202e end", "```", "",
    "[a title](https://example.com/a \"t&#x202E;x\") ![alt a&#x202E;b](retry.svg) ![gone c&#x202E;d](nothing.png)", ""].join("\n"));
  const entity = read(w, "T3", "page", "entity.md");
  assert.doesNotMatch(entity.html.replace(/<style>[\s\S]*?<\/style>/, ""), FORMAT, "a mark written as an HTML entity, in code, in a fence, in a title or in an alt is no raw mark");
  for (const mark of ["202E", "2067", "2069", "200B", "200F", "061C", "FEFF", "200E"]) assert.match(entity.html, new RegExp(`\\\\u${mark}`, "i"), `U+${mark} shows as a visible mark`);
  assert.match(entity.html, /<h1>Entity \\u202egnirts<\/h1>/);
  assert.match(entity.html, /<code>x\\u202ey<\/code>/, "a raw mark in a code span shows as a visible mark");
  assert.equal(read(w, "T3", "page", "retry.svg"), null, "the reader opens Markdown only");
});

test("T1064 security: a link with an encoded, doubly encoded or mixed-case scheme, or a scheme split by whitespace or a control character, is refused like any outside link", t => {
  const w = world(t), hex = n => `%${n.toString(16).toUpperCase().padStart(2, "0")}`;
  const bad = ["https%3A//x/../../../../../../pages/sample-app-abc123/T3/proto.html?scripts=1", "https%3a//x/../../app/task/abc?any=query", "https%253A//x/../../../pages/sample-app-abc123/T3/proto.html",
    "HtTpS%3A//x/../proto.html", "hTTps%3a//x/..", "javascript%3Aalert(1)", "JaVaScRiPt%3aalert(1)", "javascript%253Aalert(1)", "javascript%25253Aalert(1)",
    "<java\tscript:alert(1)>", "< javascript:alert(1)>", "<\thttps%3A//x/../proto.html>", "%20https%3A//x/../proto.html",
    ...Array.from({ length: 32 }, (_, n) => [`java${hex(n)}script:alert(1)`, `${hex(n)}javascript:alert(1)`, `${hex(n)}https%3A//x/../proto.html`, `https%3A${hex(n)}//x/../proto.html`, `https:${hex(n)}//x/../proto.html`]).flat()];
  writeFileSync(join(w.pages, "T3", "encoded.md"), ["# Encoded links", "", "- [ok-https](https://example.com/a)", "- [ok-page](notes.md)", ...bad.map((url, i) => `- [bad-${i}](${url})`), ""].join("\n"));
  const article = /<article class="md">([\s\S]*?)<\/article>/.exec(read(w, "T3", "page", "encoded.md").html)[1];
  assert.deepEqual([...article.matchAll(/<a href="[^"]*">([^<]*)<\/a>/g)].map(match => match[1]), ["ok-https", "ok-page"], "only the true https link and the page link open");
  const off = new Set([...article.matchAll(/<span class="off"[^>]*>([^<]*)<\/span>/g)].map(match => match[1]));
  assert.deepEqual(bad.map((url, i) => `bad-${i}`).filter(label => !off.has(label) && !article.includes(`[${label}](`)), [], "each encoded form shows as a refused link or as plain text");
});

test("T1064: heading ids keep their form for repeated headings, and a page of 40,000 equal headings renders in linear time", () => {
  const ids = text => [...renderMarkdown(text, { href: () => null, picture: () => null }).html.matchAll(/<h\d id="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(ids(["## A", "## A", "## A 2", "## A", "## A-1", "## A-3", "## A", "### Ä b", "#### ä-b", "## !!!", "## ???", `## ${"x".repeat(70)}`, `## ${"x".repeat(65)} y`].join("\n\n")),
    ["h-a", "h-a-2", "h-a-2-2", "h-a-3", "h-a-1", "h-a-3-2", "h-a-4", "h-ä-b", "h-ä-b-2", "h-part", "h-part-2", `h-${"x".repeat(60)}`, `h-${"x".repeat(60)}-2`]);
  const started = performance.now();
  const out = renderMarkdown("## a\n".repeat(40_000), { href: () => null, picture: () => null });
  const took = performance.now() - started;
  assert.equal(out.headings.at(-1).id, "h-a-40000");
  assert.ok(took < 5_000, `40,000 headings took ${Math.round(took)} ms (timing-ok: the bound is wide on purpose; a linear id loop takes well under 1 s on a busy machine, and the quadratic loop that this test guards against took about 85 s)`);
});

const get = (base, path, headers = {}) => new Promise((accept, reject) => {
  const req = request(`${base}${path}`, { headers }, response => { let body = ""; response.setEncoding("utf8"); response.on("data", part => { body += part; }); response.on("end", () => accept({ status: response.statusCode, headers: response.headers, body })); });
  req.on("error", reject); req.end();
});

test("T1064: the server serves the reader script-free under the sandbox policy, pictures only from the task's pages folder, and the task panel lists the design and the recorded pages", async t => {
  const w = world(t, { hostile: true });
  const server = quietBoard({ sources: w.sources, port: await boardCommandPort(), app: loadBoardApp(join(ROOT, "plugins/sage/board/app")) });
  t.after(() => server.close());
  const { port } = await server.start();
  await server.ready();
  const base = `http://127.0.0.1:${port}`;
  const page = await get(base, readerUrl(KEY("T3"), "page", "hostile.md"));
  assert.equal(page.status, 200);
  const policy = page.headers["content-security-policy"];
  assert.match(policy, /^sandbox allow-same-origin; default-src 'none'; script-src 'none'; style-src 'sha256-[\w+/=]+'; img-src http:\/\/127\.0\.0\.1:\d+\/pages\/sample-app-abc123\/T3\/ data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'$/);
  assert.doesNotMatch(policy, /allow-scripts|allow-forms|allow-popups|allow-top-navigation|unsafe/);
  assert.equal(page.headers["x-content-type-options"], "nosniff");
  const old = await get(base, `/read/${Buffer.from(KEY("T10")).toString("base64url")}/question/G4?back=needs`);
  assert.deepEqual([old.status, old.headers.location], [302, `/app/#needs?q=${encodeURIComponent(KEY("G4"))}`], "T1678: an old link to a question opens it in Needs you");
  assert.match(page.body, /<div class="skel" aria-hidden="true">.*<div class="ready">/s, "the outline comes first, and the document after it hides it");
  for (const path of [`/read/${Buffer.from(KEY("T3")).toString("base64url")}/page/..%2Fsecret.md`, `/read/${Buffer.from(KEY("T3")).toString("base64url")}/page/../secret.md`, `/read/${Buffer.from(KEY("T999")).toString("base64url")}/brief/R1`, `/read/${Buffer.from(KEY("T3")).toString("base64url")}/brief/R1x`, `/read/${Buffer.from(KEY("T3")).toString("base64url")}/brief/R7?x=1?y=2`]) {
    assert.equal((await get(base, path)).status, 404, path);
  }
  assert.equal((await get(base, readerUrl(KEY("T3"), "brief", "R7"), { "sec-fetch-site": "cross-site" })).status, 403, "another site cannot open the reader");
  const panel = JSON.parse((await get(base, `/app/task/${Buffer.from(KEY("T10")).toString("base64url")}`)).body);
  assert.deepEqual(panel.files.designs.map(({ label, arena, newest, prototype, shots }) => [label, arena, newest, prototype, shots.length]), [
    ["Version 2", false, true, "designs/v2/index.html", 2], ["Version 1", false, false, "designs/v1/index.html", 1],
    ["Final", true, false, "designs/final/index.html", 1], ["Candidate A", true, false, "designs/A/index.html", 1], ["Candidate B", true, false, "designs/B/index.html", 1]], "T1645: the newest version first, then the arena with its final first");
  assert.deepEqual(panel.files.designs[3].text, ["Precision: a count on each list", "Strong: People see which list holds unsent edits.", "Weak: Many badges when many lists have edits."]);
  const limits = JSON.parse((await get(base, `/app/task/${Buffer.from(KEY("T3")).toString("base64url")}`)).body);
  assert.deepEqual(limits.files.recorded.map(item => [item.file, item.state]), [["gone-plan.md", "gone"], ["notes.md", "changed"]]);
  const bare = quietBoard({ sources: w.sources, port: await boardCommandPort(), app: null, reader: false });
  t.after(() => bare.close());
  const { port: barePort } = await bare.start(), missing = await get(`http://127.0.0.1:${barePort}`, readerUrl(KEY("T3"), "brief", "R7"));
  await bare.ready();
  assert.deepEqual([missing.status, missing.body], [503, "The reader's Markdown renderer is not in this copy of the board. Run the board from the sage plugin, or run npm ci and npm run build.\n"], "a copy of the board without its built renderer still starts, and says why it has no reader");
});

function addRows(logbook, table, rows) {
  const file = join(logbook, `${table}.tsv`), columns = readFileSync(file, "utf8").split("\n")[0].split("\t");
  writeFileSync(file, readFileSync(file, "utf8") + rows.map(row => columns.map(column => row[column] ?? "").join("\t")).join("\n") + "\n");
}

test("T1126: the task panel says which runs have a brief or a report, the same as the reader; a merged task gives the PR's text for users, else the newest lead's RESULT, else none", async t => {
  const w = world(t);
  const at = hours => new Date(Date.parse(NOW) - hours * 3_600_000).toISOString();
  addRows(w.logbook, "runs", [
    { id: "R80", task: "T20", role: "lead", round: "0", status: "done", started: at(9), ended: at(8) },
    { id: "R81", task: "T21", role: "lead", round: "0", status: "done", started: at(9), ended: at(8) },
    { id: "R82", task: "T21", role: "lead", round: "0", status: "done", started: at(7), ended: at(6) },
    { id: "R83", task: "T1", role: "lead", round: "0", status: "done", started: at(7), ended: at(6) },
  ]);
  mkdirSync(join(w.logbook, "for-users"), { recursive: true });
  writeFileSync(join(w.logbook, "for-users", "T1.md"), "- Each install gets the same files.\n");
  writeFileSync(join(w.logbook, "reports", "R80.md"), "STATUS done\nRESULT ready. Sign-in shows one message\n  when a session ends.\nEVIDENCE none\n");
  writeFileSync(join(w.logbook, "reports", "R81.md"), "STATUS done\nRESULT an older lead's result\n");
  writeFileSync(join(w.logbook, "reports", "R83.md"), "STATUS done\nRESULT the lead's result, which the PR's text replaces\n");
  const server = quietBoard({ sources: w.sources, port: await boardCommandPort(), app: loadBoardApp(join(ROOT, "plugins/sage/board/app")) });
  t.after(() => server.close());
  const { port } = await server.start();
  await server.ready();
  const base = `http://127.0.0.1:${port}`;
  const panel = async id => JSON.parse((await get(base, `/app/task/${Buffer.from(KEY(id)).toString("base64url")}`)).body);
  const limits = await panel("T3");
  assert.deepEqual(Object.fromEntries(limits.runs.map(run => [run.id, [run.brief, run.report]])), { R5: [false, { says: "found 2 problems", good: false }], R6: [true, null], R7: [true, null], R4: [false, null] });
  for (const run of limits.runs) for (const kind of ["brief", "report"]) {
    assert.equal(!!run[kind], !/has no copy|left no report|comes when it ends/.test(read(w, "T3", kind, run.id).text), `${run.id}'s ${kind}: a link shows only where the reader has the document`);
  }
  assert.equal(limits.change, undefined, "an open task has no change part");
  assert.deepEqual((await panel("T1")).change, { from: "pr", text: "- Each install gets the same files." });
  assert.deepEqual((await panel("T20")).change, { from: "lead", run: "R80", text: "Sign-in shows one message\nwhen a session ends." });
  assert.equal((await panel("T21")).change, null, "the newest lead R82 has no report, and an older lead's RESULT is not shown in its place");
});

test("F-T1644-2, F-T1644-7: what changed for you never comes from a file outside the logbook, by a linked folder or by a run id with a path", async t => {
  const w = world(t), outside = join(w.logbook, "..", "outside"), at = new Date(Date.parse(NOW) - 3_600_000).toISOString();
  mkdirSync(outside);
  for (const name of ["T1.md", "R91.md"]) writeFileSync(join(outside, name), "STATUS done\nRESULT text from outside\n");
  addRows(w.logbook, "runs", [{ id: "../../outside/R91", task: "T21", role: "lead", round: "0", status: "done", started: at, ended: at }]);
  symlinkSync(outside, join(w.logbook, "for-users"));
  const server = quietBoard({ sources: w.sources, port: await boardCommandPort(), app: loadBoardApp(join(ROOT, "plugins/sage/board/app")) });
  t.after(() => server.close());
  const { port } = await server.start();
  await server.ready();
  for (const id of ["T1", "T21"]) assert.equal(JSON.parse((await get(`http://127.0.0.1:${port}`, `/app/task/${Buffer.from(KEY(id)).toString("base64url")}`)).body).change, null, id);
});

test("T1075 F-T1075-1, F-T1075-18: a design version's version.json opens only under the pages folder's link rules: a hard link or a symbolic link to a file outside is not read", t => {
  const w = world(t), design = join(w.pages, "T10", "designs");
  writeFileSync(join(w.dir, "outside.json"), JSON.stringify({ title: "Outside title", about: "A file outside the pages folder." }));
  for (const [name, make] of [["v3", linkSync], ["v4", symlinkSync]]) {
    mkdirSync(join(design, name));
    make(join(w.dir, "outside.json"), join(design, name, "version.json"));
    const page = read(w, "T10", "design", null, { v: name });
    assert.match(page.text, new RegExp(`${name} · date not recorded`), `${name} shows as a plain version folder`);
    assert.doesNotMatch(page.text, /Outside title|A file outside/, `${name}: the reader does not read a linked version.json`);
  }
  mkdirSync(join(design, "v5"));
  writeFileSync(join(design, "v5", "version.json"), JSON.stringify({ title: "Own title" }));
  assert.match(read(w, "T10", "design", null, { v: "v5" }).text, /Own title/, "a version.json with one name is read");
});

test("T1075: each reader state says what it is: a missing run, design or arena answers 404; a queued run waits; an unreadable kept report says why; a binary or empty page says so", t => {
  const w = world(t);
  for (const [task, kind, arg] of [["T3", "brief", "R99"], ["T3", "report", "R99"], ["T3", "design", null], ["T3", "arena", null]]) assert.equal(read(w, task, kind, arg).status, 404, `${kind} ${arg ?? ""}`);
  for (const [task, kind, arg] of [["T3", "brief", "R7"], ["T10", "design", null], ["T10", "arena", null]]) assert.equal(read(w, task, kind, arg).status, 200, `${kind} ${arg ?? ""}`);
  addRows(w.logbook, "runs", [{ id: "R13", task: "T3", role: "qa", round: "0", status: "queued", chief: "C1" }, { id: "R14", task: "T3", role: "security-reviewer", round: "0", status: "done", started: NOW, ended: NOW, chief: "C1" }]);
  writeFileSync(join(w.logbook, "kept", "R14.json"), "{ not json");
  assert.match(read(w, "T3", "report", "R13").text, /The tester waits for a free place\. Its report comes when it ends\./);
  assert.match(read(w, "T3", "report", "R14").text, /The board cannot read this report\. The file is not valid JSON\./);
  writeFileSync(join(w.pages, "T3", "binary.md"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0xff, 0xfe]));
  writeFileSync(join(w.pages, "T3", "empty.md"), "\n");
  assert.match(read(w, "T3", "page", "binary.md").text, /This file is not text,/);
  assert.doesNotMatch(read(w, "T3", "page", "binary.md").html, /�/);
  assert.match(read(w, "T3", "page", "empty.md").text, /This page is empty\./);
});

test("T1075: a page of 400,000 headings and a page of many pictures render; the reader shows the first 500 pictures of a page", t => {
  const w = world(t);
  writeFileSync(join(w.pages, "T3", "headings.md"), Array.from({ length: 400_000 }, () => "## a").join("\n"));
  assert.equal(read(w, "T3", "page", "headings.md").status, 200);
  writeFileSync(join(w.pages, "T3", "pictures.md"), "![](retry.svg)".repeat(600));
  const page = read(w, "T3", "page", "pictures.md");
  assert.equal([...page.html.matchAll(/<img /g)].length, 500);
  assert.match(page.text, /The reader shows the first 500 pictures of a page\./);
});

test("T1075: Markdown keeps its heading steps under the title, its table alignment as a class, joiners that emoji and scripts need, and links to headings in GitHub's form", t => {
  const w = world(t);
  const levels = read(w, "T3", "page", "retry-design.md").html.replace(/<nav class="toc"[\s\S]*?<\/nav>/, "");
  assert.deepEqual([...levels.matchAll(/<(h[1-6])\b/g)].map(match => match[1]), ["h1", "h2", "h2"], "the title is h1 and the page's ## headings are h2");
  writeFileSync(join(w.pages, "T3", "more.md"), "# More\n\n- [new](#whats-new) [rule](retry-design.md#the-rule)\n\n## What's new?\n\n| a | b |\n| :- | -: |\n| 1 | 2 |\n\nA family: \u{1F468}‍\u{1F469}. Bidi: ‮evil.\n");
  const page = read(w, "T3", "page", "more.md");
  assert.match(page.html, /<a href="#h-whats-new">new<\/a>/);
  assert.match(page.html, /<h2 id="h-whats-new">/, "the heading's id is the one that a link in GitHub's form names");
  assert.match(page.html, /<a href="\/read\/[\w-]+\/page\/retry-design\.md#h-the-rule">rule<\/a>/);
  assert.match(page.html, /<th class="al-left">a<\/th>\s*<th class="al-right">b<\/th>/);
  assert.doesNotMatch(page.html, / style="/, "no style attribute, which the reader's policy blocks");
  assert.match(page.html, /\u{1F468}‍\u{1F469}/u);
  assert.match(page.text, /\\u202eevil/);
});

test("T1075: a report shows the words before its first problem, the PR, and a path in the task's folder as a link", t => {
  const w = world(t);
  writeFileSync(join(w.logbook, "reports", "R7.md"), `STATUS        done\nRESULT        FINDINGS.\nEVIDENCE      the screen ${realpathSync(w.pages)}/T3/retry.svg\nFINDINGS      Two findings, both in the view:\n- F1 low src/a.js:1 one\n- F2 low src/a.js:2 two\nBRANCH        sage/t3-limits\n`);
  const page = read(w, "T3", "report", "R7");
  assert.match(page.text, /The problems Two findings, both in the view: 1\. One How to see it src\/a\.js:1 Small\. 2\. Two /);
  assert.match(page.html, /<a href="\/pages\/sample-app-abc123\/T3\/retry\.svg">[^<]*\/T3\/retry\.svg<\/a>/);
  assert.match(page.html, /<a href="https:\/\/github\.com\/[^"]+\/pull\/12">PR 12<\/a>/);
});

test("T1075: a design keeps its newest 30 versions and says how many folders it holds; a recorded page shows once, with its newest record", t => {
  const w = world(t);
  for (let i = 1; i <= 32; i++) mkdirSync(join(w.pages, "T3", "designs", `v${String(i).padStart(2, "0")}`), { recursive: true });
  const design = read(w, "T3", "design");
  assert.match(design.text, /Today Compare two 30 versions/);
  assert.match(design.text, /The pages folder holds 32 version folders\. The reader shows the newest 30, by name\./);
  addRows(w.logbook, "decisions", [{ at: NOW, task: "T3", decision: `page ${w.pages}/T3/notes.md sha256 ${"ef".repeat(32)}`, why: "again" }]);
  const task = w.model().tasks.find(item => item.key === KEY("T3"));
  assert.deepEqual(recordedPages(task, join(w.pages, "T3")).map(item => [item.file, item.sha.slice(0, 2)]), [["gone-plan.md", "ab"], ["notes.md", "ef"]]);
});

test("T1077: the reader links another page's heading in GitHub's form", t => {
  const w = world(t);
  writeFileSync(join(w.pages, "T3", "news.md"), "# News\n\n## What's new?\n\nText.\n");
  writeFileSync(join(w.pages, "T3", "links.md"), "# Links\n\n[the news](news.md#whats-new)\n");
  assert.match(read(w, "T3", "page", "links.md").html, /<a href="\/read\/[\w-]+\/page\/news\.md#h-whats-new">the news<\/a>/, "F-T1077-34: the link names the id");
  assert.match(read(w, "T3", "page", "news.md").html, /<h2 id="h-whats-new">/, "F-T1077-34: that the other page's heading has");
});

test("T1678 A12, B31: a file in the panel has the colours of the board in both themes, and one table says the kind of each file that the board serves", t => {
  const css = readFileSync(join(ROOT, "packages/sage-board/app/board.css"), "utf8"), own = /<style>([\s\S]*?)<\/style>/.exec(read(world(t), "T3", "report", "R5").html)[1];
  const tokens = (text, block) => new Map([...block.exec(text)[1].matchAll(/(--[\w-]+):\s*([^;}]+)/g)].map(([, name, value]) => [name, value.replace(/\s+/g, "")]));
  for (const theme of [/^:root\s*\{([^}]*)\}/m, /:root\[data-theme="?light"?\]\s*\{([^}]*)\}/]) {
    const board = tokens(css, theme), file = [...tokens(own, theme)];
    assert.ok(file.length > 10);
    assert.deepEqual(file.filter(([name, value]) => board.get(name) !== value), []);
  }
  assert.deepEqual(Object.keys(PAGE_TYPES).filter(type => !fileKind(`a.${type}`)), []);
});
