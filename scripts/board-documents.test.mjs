import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { linkSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { buildBoardModel } from "../packages/sage-core/board-model.mjs";
import { readBoardSources } from "../packages/sage-core/board-reader.mjs";
import { readReport } from "../packages/sage-core/index.mjs";
import { renderMarkdown } from "../packages/sage-board/markdown.mjs";
import { readerPage, readerUrl, recordedPages } from "../packages/sage-board/reader.mjs";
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
const findingRowsOrRawHtml = html => [...(/<span class="fname">FINDINGS<\/span>[\s\S]*?<div class="body">([\s\S]*?)<\/div><\/details>/.exec(html)?.[1] ?? "").matchAll(/<div class="finding">([\s\S]*?)<\/div>/g)]
  .map(([, row]) => /^<span><span class="pill (high|medium|low)">\1<\/span><\/span><span class="mono">([^<]+)<\/span><span>([^<]*)<\/span>(?:<span class="det">([^<]*)<\/span>)?$/.exec(row)?.slice(1) ?? row);
const fieldsOpen = html => [...html.matchAll(/<details( open)?><summary><span class="fname">([A-Z ]+)<\/span>/g)].map(match => `${match[2]}${match[1] ? " open" : ""}`);

test("T1064: a brief shows its ten fields in order, GOAL and ACCEPTANCE open, a closed field with its first line; Open all and Close all open and close every field", t => {
  const w = world(t);
  const page = read(w, "T3", "brief", "R7");
  assert.deepEqual(fieldsOpen(page.html), ["GOAL open", "SCOPE", "CONTEXT", "DECISIONS", "ACCEPTANCE open", "VERIFY", "BUDGET", "FORBIDDEN", "REPORT", "STANDING"]);
  assert.match(page.html, /<span class="fname">SCOPE<\/span><span class="first">Task T3 only\. Branch sage\/t3-limits, in your own worktree\. <span class="faint">\(\+2\)<\/span>/, "a closed field shows its first line and how many lines follow");
  assert.match(page.html, /<ul>\n<li>Change the limit reader\.<\/li>\n<li>Keep the old keys readable\.<\/li>/, "the field's list renders as a list, without the column indent");
  assert.match(page.text, /Run R7 Role Builder Task T3 Chief Codex · C2 Model sonnet Started/);
  assert.match(page.html, /<li><span class="faint">No report<\/span><\/li>/, "T1126: R7 keeps no report, so the reader names none and links none");
  assert.match(page.html, /<a class="back" href="\/app\/#work\?open=shared%2Fsample-app-abc123%2FT3">&#8592; Back to T3<\/a>/, "T1083, T1645: the back link opens the task's panel");
  assert.ok(fieldsOpen(read(w, "T3", "brief", "R7", { open: "all" }).html).every(name => name.endsWith(" open")));
  assert.ok(fieldsOpen(read(w, "T3", "brief", "R7", { open: "none" }).html).every(name => !name.endsWith(" open")));
  assert.match(read(w, "T3", "brief", "R7", { back: "pull-requests" }).html, /href="\/app\/#work\?open=shared%2Fsample-app-abc123%2FT3">&#8592; Back to T3/, "T1083: a task has one place, so an old back value also returns to it");
});

test("T1064: a report shows the STATUS pill, RESULT first, each finding as a row with severity, key, summary and location, the logbook's rows with their states, then the other fields and the PR link", t => {
  const w = world(t), page = read(w, "T3", "report", "R5");
  assert.match(page.html, /<dt>Status<\/dt><dd><span class="pill done">done<\/span>/);
  const result = page.html.indexOf("RESULT</span><p class=\"lead\">FINDINGS · 1 medium, 1 low</p>"), findings = page.html.indexOf(">FINDINGS</span>");
  assert.ok(result > 0 && result < findings, "RESULT comes first, in its box");
  assert.deepEqual(findingRowsOrRawHtml(page.html), [
    ["medium", "F1", "A revoked limit still applies for 10 minutes.", "src/limits.js:42\nproof: npm test -- scripts/limits-probe.test.mjs\nsaw: the limit 5 after revoke"],
    ["low", "F2", "The limit field has no label.", "src/limits-view.js:88"],
  ], "each finding row has no logbook state: no key joins a report finding to its logbook row");
  assert.deepEqual(logbookRows(page.html), ["F-T3-1 medium revoked-limit-applies-10-min open", "F-T3-2 low limit-field-no-label follow-up"], "R5's own rows, not R4's row with the key F1");
  assert.match(page.html, /<h2 class="sec">In the logbook<\/h2><p class="muted">The logbook's own record of these findings, with their states:<\/p><table/);
  assert.deepEqual(fieldsOpen(page.html), ["FINDINGS open", "QUESTIONS", "EVIDENCE", "NOT VERIFIED open", "BRANCH open"], "QUESTIONS none stays closed");
  assert.match(page.html, /<a href="https:\/\/github\.com\/sample-owner\/sample-app\/pull\/12">PR 12<\/a>/);
  assert.match(page.html, /head b{40}, PR 12/);
});

function reviewOf(w, lines, rows, decisions = []) {
  const add = (table, row) => { const file = join(w.logbook, `${table}.tsv`), head = readFileSync(file, "utf8").split("\n")[0].split("\t"); writeFileSync(file, `${readFileSync(file, "utf8").replace(/\n?$/, "\n")}${head.map(name => row[name] ?? "").join("\t")}\n`); };
  add("runs", { id: "R31", task: "T3", role: "code-reviewer", round: "0", status: "done", started: "2026-11-13T10:00:00.000Z", ended: "2026-11-13T11:00:00.000Z", chief: "C2" });
  for (const [key, severity, status, task = "T3", run = task === "T3" ? "R31" : ""] of rows) add("findings", { task, key, round: "0", source: "code-reviewer", severity, summary: `${key}-summary`, triage: status === "dismissed" ? "dismiss" : "fix", reason: "", status, run, class: "" });
  for (const row of decisions) add("decisions", { at: "2026-11-13T11:30:00.000Z", task: "T3", ...row });
  writeFileSync(join(w.logbook, "reports", "R31.md"), ["STATUS        done", "RESULT        FINDINGS · see below", "EVIDENCE      npm test: pass", "FINDINGS", ...lines, "QUESTIONS     none", "NOT VERIFIED  none", `BRANCH        b, head ${"d".repeat(40)}`].join("\n"));
  const page = read(w, "T3", "report", "R31");
  return {
    shown: findingRowsOrRawHtml(page.html).map(row => Array.isArray(row) ? `${row[1]} ${row[0]}` : row),
    logbook: logbookRows(page.html),
  };
}
function logbookRows(html) {
  return [...(/<h2 class="sec">In the logbook<\/h2>([\s\S]*?)(?:<details|<\/div><aside)/.exec(html)?.[1] ?? "").matchAll(/<tr><td class="mono">([^<]+)<\/td><td>([^<]+)<\/td><td>([^<]+)<\/td><td>([^<]+)<\/td><\/tr>/g)].map(match => match.slice(1).join(" "));
}
const MEDIUM = ["    a.js:1", "    proof: npm test", "    saw: `x`"];

test("T1064: no FINDINGS row shows a logbook state, whatever the lead recorded, and In the logbook lists each row of the run with its true state", t => {
  const cases = [
    { name: "severity-raised: the lead records F1 as high and F2 as medium, F3 has no row", lines: ["- F1 medium a.js:1 first", ...MEDIUM.slice(1), "- F2 low b.js:2 second", "- F3 low c.js:3 third"],
      rows: [["F-T3-17", "high", "open"], ["F-T3-18", "medium", "closed"]], shown: ["F1 medium", "F2 low", "F3 low"], logbook: ["F-T3-17 high F-T3-17-summary open", "F-T3-18 medium F-T3-18-summary closed"] },
    { name: "cross: one finding recorded one severity up, the other one down", lines: ["- F1 low a.js:1 dismissed in truth", "- F2 medium b.js:2 open in truth", ...MEDIUM.slice(1)],
      rows: [["F-T3-17", "medium", "dismissed"], ["F-T3-18", "low", "open"]], shown: ["F1 low", "F2 medium"], logbook: ["F-T3-17 medium F-T3-17-summary dismissed", "F-T3-18 low F-T3-18-summary open"] },
    { name: "moved: the lead moved F2 to a follow-up task, so its row lost its run", lines: ["- F1 medium a.js:1 closed", ...MEDIUM.slice(1), "- F2 low b.js:2 moved to T9", "- F3 low c.js:3 open", "- F4 low d.js:4 dismissed"],
      rows: [["F-T3-13", "medium", "closed"], ["F-T9-1", "low", "open", "T9"], ["F-T3-15", "low", "open"], ["F-T3-16", "low", "dismissed"]],
      decisions: [{ decision: "F-T3-14 moved to T9 as F-T9-1: F-T3-14-summary", why: "the follow-up task (from R31, low): Later polish" }],
      shown: ["F1 medium", "F2 low", "F3 low", "F4 low"], logbook: ["F-T3-13 medium F-T3-13-summary closed", "F-T3-15 low F-T3-15-summary open", "F-T3-16 low F-T3-16-summary dismissed", "F-T3-14 low F-T9-1-summary moved to T9"] },
    { name: "skipped: a low finding has no row (allowed)", lines: ["- F1 low a.js:1 not recorded", "- F2 medium b.js:2 open", ...MEDIUM.slice(1)],
      rows: [["F-T3-17", "medium", "open"]], shown: ["F1 low", "F2 medium"], logbook: ["F-T3-17 medium F-T3-17-summary open"] },
    { name: "reversed: two findings of one severity, both rows closed", lines: ["- F1 low a.js:1 first", "- F2 low b.js:2 second"],
      rows: [["F-T3-17", "low", "closed"], ["F-T3-18", "low", "closed"]], shown: ["F1 low", "F2 low"], logbook: ["F-T3-17 low F-T3-17-summary closed", "F-T3-18 low F-T3-18-summary closed"] },
  ];
  for (const { name, lines, rows, decisions, shown, logbook } of cases) {
    const result = reviewOf(world(t), lines, rows, decisions);
    assert.deepEqual(result.shown, shown, `${name}: each row has severity, key and summary only`);
    assert.deepEqual(result.logbook, logbook, `${name}: the table has each row's true state`);
  }
});

test("T1064: a report shows each finding that the hook reads, with the hook's severity: the dash, numbered, long-dash and indented forms", t => {
  const w = world(t), file = join(w.logbook, "reports", "R5.md"), text = readFileSync(file, "utf8");
  writeFileSync(file, text.replace(/^FINDINGS\n[\s\S]*?(?=^QUESTIONS)/m, ["FINDINGS", "- F1 - high - the dash form: a save loses data", "    src/save.js:3", "    proof: npm test", "    saw: `lost`",
    "1. F2 high the numbered form: a crash on start", "- F3 — medium the long-dash form", "  - F4 low an indented finding", ""].join("\n")));
  assert.deepEqual(readReport(readFileSync(file, "utf8")).findings.map(item => `${item.key} ${item.severity}`), ["F1 high", "F2 high", "F3 medium", "F4 low"], "the hook reads four findings");
  assert.deepEqual(findingRowsOrRawHtml(read(w, "T3", "report", "R5").html), [
    ["high", "F1", "the dash form: a save loses data", "src/save.js:3\nproof: npm test\nsaw: `lost`"],
    ["high", "F2", "the numbered form: a crash on start", undefined],
    ["medium", "F3", "the long-dash form", undefined],
    ["low", "F4", "an indented finding", undefined],
  ]);
});

test("T1064: the reader states: a running run's report is not written yet, an older run's report or brief is not kept, a review's kept report is the fallback, a stale logbook names the copy's time", t => {
  const w = world(t);
  assert.match(read(w, "T3", "report", "R6").text, /Not written yet\. Tester R6 runs \(30 min\)\. The board shows the report when the run ends/);
  assert.match(read(w, "T3", "report", "R7").text, /Not kept\. The logbook keeps no report of R7\./, "R7's kept report names another task, so it is not R7's");
  assert.match(read(w, "T3", "brief", "R5").text, /Not kept\. The logbook keeps no brief of R5\./);
  rmSync(join(w.logbook, "reports", "R5.md"));
  const kept = read(w, "T3", "report", "R5");
  assert.match(kept.text, /RESULT CLEAN\. The limits change is correct\./, "the review's kept report");
  assert.match(kept.text, /kept\/R5\.json in the logbook/);
  assert.match(read(w, "T3", "report", "R99").text, /The logbook has no run R99 of T3\./);
  const stale = read(w, "T3", "brief", "R7", {}, { ...w.model(), stale: true });
  assert.match(stale.text, /The board cannot read the logbook now\. This is the copy that it read at \d\d:\d\d\./);
  assert.match(stale.text, /GOAL/, "the copy still shows");
  for (const page of [read(w, "T3", "report", "R7"), read(w, "T3", "brief", "R5"), read(w, "T30", "question", "G5")]) assert.doesNotMatch(page.text, /\bT1058\b/, "the copy names no internal task");
  assert.match(read(w, "T3", "brief", "R5").text, /sage keeps briefs only for newer runs/);
  symlinkSync(join(w.logbook, "briefs", "R7.md"), join(w.logbook, "briefs", "R5.md"));
  assert.match(read(w, "T3", "brief", "R5").text, /The board cannot read this brief\. The file is a link, and the board does not open links\./, "a link is not followed");
  rmSync(join(w.logbook, "briefs", "R5.md"));
  mkdirSync(join(w.logbook, "briefs", "R5.md"));
  assert.match(read(w, "T3", "brief", "R5").text, /The board cannot read this brief\. It is a folder, not a file\./);
  writeFileSync(join(w.logbook, "reports", "R5.md"), "x".repeat((1 << 20) + 1));
  assert.match(read(w, "T3", "report", "R5").text, /The board cannot read this report\. The file is over 1 MiB, so the reader does not show it\./);
  for (const page of [read(w, "T3", "brief", "R5"), read(w, "T3", "report", "R5")]) assert.doesNotMatch(/<div class="note fail" role="alert">([\s\S]*?)<\/div>/.exec(page.html)[1], /reload/i, "the note does not say that a reload fixes these");
  symlinkSync(join(w.pages, "T3", "notes.md"), join(w.pages, "T3", "linked.md"));
  const linked = read(w, "T3", "page", "linked.md").text;
  assert.match(linked, /The board does not open this page\. The file is a link, and the board does not open links\./);
  assert.doesNotMatch(linked, /not written yet/);
});

test("T1064: an older Codex run's brief comes from its kept file briefs/sage_<role>_t<n>_r<n>.json", t => {
  const w = world(t);
  writeFileSync(join(w.logbook, "briefs", "sage_qa_t3_r6.json"), JSON.stringify({ task: "sage_qa_t3_r6", text: "Run R6 · task T3 (qa)\n\nGOAL        Check the limits change as a user would.\n\nACCEPTANCE  PASS or FAIL, with evidence.\n", checked: true }));
  writeFileSync(join(w.logbook, "briefs", "sage_code_reviewer_t3_r5.json"), JSON.stringify({ task: "sage_code_reviewer_t3_r5", text: "Run R5 · task T3 (code-reviewer)\n\nGOAL        Review the limits change.\n" }));
  const qa = read(w, "T3", "brief", "R6");
  assert.match(qa.text, /GOAL Check the limits change as a user would\./);
  assert.match(qa.text, /ACCEPTANCE PASS or FAIL, with evidence\./);
  assert.match(qa.text, /briefs\/sage_qa_t3_r6\.json in the logbook/);
  assert.match(read(w, "T3", "brief", "R5").text, /GOAL Review the limits change\./, "a role with a dash has an underscore in the file name");
  writeFileSync(join(w.logbook, "briefs", "sage_qa_t3_r6.json"), "{ not json");
  assert.match(read(w, "T3", "brief", "R6").text, /The board cannot read this brief\. The file is not valid JSON\./);
});

test("T1064: a Markdown page has a contents list and its pictures from the task's pages folder; a recorded page that is gone says so with the logbook's record", t => {
  const w = world(t), page = read(w, "T3", "page", "retry-design.md");
  assert.match(page.html, /<nav class="toc" aria-label="Contents">.*<a class="l1" href="#h-the-rule">The rule<\/a><a class="l1" href="#h-the-code">The code<\/a><\/nav>/s);
  assert.equal([...page.html.matchAll(/<h1\b/g)].length, 1, "the page's first heading is its title, once");
  assert.match(page.html, /<h1>Retry with backoff<\/h1>/);
  assert.match(page.html, /<img src="\/pages\/sample-app-abc123\/T3\/retry\.svg" alt="The retry screen"/);
  assert.match(page.html, /<a href="\/read\/[\w-]+\/page\/notes\.md">the notes<\/a>/, "a relative link to another Markdown page opens it in the reader");
  assert.match(page.html, /<a class="btn" href="\/pages\/sample-app-abc123\/T3\/retry-design\.md">Open the file<\/a>/);
  assert.match(read(w, "T3", "page", "gone-plan.md").text, /The file is gone from the pages folder\. The logbook still has its record: gone-plan\.md ?, sha256 abababababababab…/);
  assert.match(read(w, "T3", "page", "notes.md").text, /Recorded .* changed since it was recorded/, "a page that differs from its recorded digest says so");
  assert.match(read(w, "T3", "page", "never.md").text, /This page is not in the task's pages folder\./);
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

test("T1064, T1093: the full question view shows the kept message in one column, in the message's order: every part under its short label, the answers with the chief's pick first, and the links", t => {
  const w = world(t), page = read(w, "T10", "question", "G4");
  assert.doesNotMatch(page.html, /class="two"/, "no boxes side by side");
  const order = ["Where", "Approve", "Choice", "Answers", "Default", "Due", "Next", "Links"].map(name => page.html.indexOf(`<h2 class="sec">${name}</h2>`));
  assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])), `the parts in order: ${order}`);
  assert.deepEqual([...page.html.matchAll(/<section class="answer[^"]*"><h3>([^<]+)/g)].map(match => match[1].trim()), ["A: yes, as a new private list", "B: no"], "the pick (row 1) comes first");
  assert.match(page.html, /A: yes, as a new private list <span class="pill grafted">C1's pick<\/span><\/h3><dl><dt>Next<\/dt><dd>C1 adds &#34;Copy to my lists&#34; and builds after T3 merges\.<\/dd><dt>Cost<\/dt><dd>About 1 to 2 h more agent time/);
  assert.match(page.html, /href="\/read\/[\w-]+\/page\/designs\/v2\/notes\.md\?back=q-G4">Design notes of v2<\/a>/);
  assert.match(page.html, /<a class="back" href="\/app\/#needs\?q=shared%2Fsample-app-abc123%2FG4">&#8592; Back to the question<\/a>/, "F-T1077-1: the reader's Back returns to the board's view of the question");
  assert.match(read(w, "T10", "page", "designs/v2/notes.md", { back: "q-G4" }).html, /<a class="back" href="\/read\/[\w-]+\/question\/G4">&#8592; Back to G4<\/a>/, "a page opened from the question returns to it");
  const old = read(w, "T30", "question", "G5");
  assert.match(old.text, /Not kept\. The logbook has only the question and the options of G5, not its full message\./);
  assert.deepEqual([...old.html.matchAll(/<section class="answer[^"]*"><h3>([^<]+)/g)].map(match => match[1].trim()), ["A: ask each time", "B: send them"], "the gate's options, the recommendation first");
});

const withDefault = (model, id, value) => {
  const seen = new Set(), visit = node => {
    if (!node || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    for (const row of Array.isArray(node.gateRows) ? node.gateRows : []) if (row.id === id) row.default = value;
    Object.values(node).forEach(visit);
  };
  visit(model);
  return model;
};

test("T1093: a question kept before the short labels shows each part under its own old label, in its order, and its default part is not shown twice", t => {
  const w = world(t), file = join(w.logbook, "gates", "G4.json"), kept = JSON.parse(readFileSync(file, "utf8"));
  const old = { Where: "Where this is", Approve: "What you approve", Choice: "The one real choice in it", Default: "If you do not answer", Due: "Needed by", Next: "After you answer" };
  kept.message.blocks = kept.message.blocks.map(block => block.t === "field" ? { ...block, label: old[block.label] } : block.t === "table" ? { ...block, head: ["Answer", "What happens next", "Cost"] } : block);
  writeFileSync(file, JSON.stringify(kept));
  const page = read(w, "T10", "question", "G4", {}, withDefault(w.model(), "G4", "A: yes, as a new private list"));
  const heads = [...page.html.matchAll(/<h2 class="sec">([^<]+)<\/h2>/g)].map(match => match[1]);
  assert.deepEqual(heads, ["Where this is", "What you approve", "The one real choice in it", "Answers", "If you do not answer", "Needed by", "After you answer", "Links"]);
  assert.match(page.html, /<dt>What happens next<\/dt><dd>C1 adds/, "the old column name of the kept answers");
  assert.match(page.html, /<h2 class="sec">If you do not answer<\/h2><p>C1 takes A at 20:00 today\.<\/p>/);
});

test("T1093: a kept question with no default part shows the gate's default under Default, after the answers; a gate with no default shows none", t => {
  const w = world(t), file = join(w.logbook, "gates", "G4.json"), kept = JSON.parse(readFileSync(file, "utf8"));
  kept.message.blocks = kept.message.blocks.filter(block => block.label !== "Default");
  writeFileSync(file, JSON.stringify(kept));
  const page = read(w, "T10", "question", "G4", {}, withDefault(w.model(), "G4", "B: no"));
  assert.deepEqual([...page.html.matchAll(/<h2 class="sec">([^<]+)<\/h2>/g)].map(match => match[1]), ["Where", "Approve", "Choice", "Answers", "Due", "Next", "Default", "Links"]);
  assert.match(page.html, /<h2 class="sec">Default<\/h2><p>The chief takes B: no\.<\/p>/);
  assert.doesNotMatch(read(w, "T10", "question", "G4").html, /<h2 class="sec">Default<\/h2>/, "no default in the gate, so no Default part");
});

test("T1064: a batch question shows the answers of each question under that question's heading, the chief's pick first in each", t => {
  const w = world(t), file = join(w.logbook, "gates", "G4.json"), kept = JSON.parse(readFileSync(file, "utf8"));
  const table = (rows, pick) => ({ t: "table", head: ["Answer", "Next", "Cost"], rows, pick });
  kept.message.blocks = [...kept.message.blocks.filter(block => block.t !== "table"),
    { t: "section", label: "Question 1: Colour", body: [table([["1A: blue", "Blue buttons.", "None"], ["1B: red", "Red buttons.", "None"]], 0)] },
    { t: "section", label: "Question 2: Size", body: [{ t: "p", text: "The size of the share sheet." }, table([["2A: small", "A small sheet.", "None"], ["2B: large", "A large sheet.", "About 1 h"]], 1)] }];
  writeFileSync(file, JSON.stringify(kept));
  const page = read(w, "T10", "question", "G4");
  assert.deepEqual([...page.html.matchAll(/<h2 class="sec">(Question [^<]+)<\/h2>|<section class="answer( pick)?"><h3>([^<]+)/g)].map(match => match[1] ?? `${match[3].trim()}${match[2] ? " (pick)" : ""}`),
    ["Question 1: Colour", "1A: blue (pick)", "1B: red", "Question 2: Size", "2B: large (pick)", "2A: small"]);
  assert.match(page.html, /<h2 class="sec">Question 2: Size<\/h2><p>The size of the share sheet\.<\/p><section class="answer pick">/, "each question's text, then its answers");
  assert.doesNotMatch(page.html, /<h2 class="sec">Answers<\/h2>/, "each question's own heading names its answers");
});

test("T1064: the question view shows every part of the kept message: a frame and a picture with their keys, steps with commands and what you see, a toggle, a changes table, table captions; a part it cannot show gets a note", t => {
  const w = world(t), file = join(w.logbook, "gates", "G4.json"), kept = JSON.parse(readFileSync(file, "utf8"));
  const answers = kept.message.blocks.find(block => block.t === "table");
  kept.message.blocks = [...kept.message.blocks.filter(block => block !== answers),
    { t: "picture", title: "Where the work is", key: "The double box is the task that runs now.", frame: { box: "milestone", name: "Offline sync", state: "active", items: [{ box: "task", name: "T10 Share sheet", state: "building", here: true }] } },
    { t: "picture", title: "The share sheet", key: "[new] marks a new control.", lines: ["+--------------+", "| Copy [new]   |", "+--------------+"] },
    { t: "steps", items: [{ text: "Open the board.", cmd: ["sage board --open"], see: "The Overview opens." }, { text: "Pick the list." }] },
    { t: "toggle", after: [{ title: "Sheet after", lines: ["[Copy to my lists]"] }], today: [{ title: "Sheet today", lines: ["[View only]"] }] },
    { t: "changes", rows: [{ where: "Share sheet", today: "View only", after: "A Copy button", why: "Viewers ask for it" }] },
    { t: "table", head: ["Role", "Can copy"], rows: [["Viewer", "Yes"]], caption: "Who can copy" },
    { ...answers, caption: "Pick one answer" },
    { t: "video", title: "A part from a newer sage" }];
  kept.text = "QUESTION\n\nPage · Can a viewer copy?\n  http://127.0.0.1:43123/pages/sample-app-abc123/T10/question-0a1b2c3d.html\n  question-0a1b2c3d.html";
  writeFileSync(file, JSON.stringify(kept));
  writeFileSync(join(w.pages, "T10", "question-0a1b2c3d.html"), "<!doctype html><title>q</title>\n");
  const html = read(w, "T10", "question", "G4").html;
  const parts = {
    "the frame as its boxes": /<p><b>Where the work is<\/b><\/p><pre class="md">╭─ Milestone Offline sync ─+╮\n│ In progress +│\n│ ╔═ Task: T10 Share sheet ═+╗ │/,
    "the frame's key": /<\/pre><p class="muted">The double box is the task that runs now\.<\/p>/,
    "the picture and its key": /<pre class="md">\+-+\+\n\| Copy \[new\] +\|\n\+-+\+<\/pre><p class="muted">\[new\] marks a new control\.<\/p>/,
    "each step with its command and what you see": /<ol><li>Open the board\.<pre class="md">sage board --open<\/pre><p class="muted">The Overview opens\.<\/p><\/li><li>Pick the list\.<\/li><\/ol>/,
    "both sides of the toggle": /<h3 class="sub">After<\/h3><p><b>Sheet after<\/b><\/p><pre class="md">\[Copy to my lists\]<\/pre><h3 class="sub">Today<\/h3><p><b>Sheet today<\/b><\/p><pre class="md">\[View only\]<\/pre>/,
    "the changes table": /<thead><tr><th scope="col">Place<\/th><th scope="col">Today<\/th><th scope="col">After<\/th><th scope="col">Why<\/th><\/tr><\/thead><tbody><tr><td>Share sheet<\/td><td>View only<\/td><td>A Copy button<\/td><td>Viewers ask for it<\/td><\/tr>/,
    "a table's caption": /<table class="scores"><caption>Who can copy<\/caption>/,
    "the answers table's caption": /<h2 class="sec">Answers<\/h2><p class="muted">Pick one answer<\/p><section class="answer pick">/,
    "a note for a part that the view cannot show, with a link to the message page": /<b>Not shown here\.<\/b> This page cannot show one part of the question \(video\)\. <a href="\/pages\/sample-app-abc123\/T10\/question-0a1b2c3d\.html">Open the question's message page<\/a>/,
  };
  assert.deepEqual(Object.keys(parts).filter(name => !parts[name].test(html)), [], "each part of the kept message shows");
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
  const pages = [["T3", "page", "hostile.md"], ["T3", "brief", "R7"], ["T3", "report", "R5"], ["T10", "question", "G4"], ["T50", "question", "G9"], ["T10", "design"], ["T10", "arena"]].map(([task, kind, arg]) => read(w, task, kind, arg ?? null));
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
  assert.match(md, /abc\[U\+202E\]dcba and isolate \[U\+2066\]x\[U\+2069\] end\./, "bidi controls show as visible marks");
  assert.match(pages[1].html, /&lt;script&gt;window\.hacked=11&lt;\/script&gt; \[U\+202E\]evil/, "the brief's raw HTML and bidi override show as text");
  assert.equal(read(w, "T3", "page", "../T10/designs/v2/notes.md"), null, "a path out of the task folder is no reader page");
  writeFileSync(join(w.pages, "T3", "entity.md"), ["# Entity &#x202E;gnirts", "", "## Isolate &#8295;x&#8297;", "",
    "Text: abc&#x202E;gpj.exe, zero width a&#x200B;b, mark a&#x200F;1, Arabic mark a&#x61C;1, BOM a&#xFEFF;b, raw a\u200eb.", "",
    "Code: `x&#x202E;y` and `x\u202ey`.", "", "```", "fence \u202e end", "```", "",
    "[a title](https://example.com/a \"t&#x202E;x\") ![alt a&#x202E;b](retry.svg) ![gone c&#x202E;d](nothing.png)", ""].join("\n"));
  const entity = read(w, "T3", "page", "entity.md");
  assert.doesNotMatch(entity.html.replace(/<style>[\s\S]*?<\/style>/, ""), FORMAT, "a mark written as an HTML entity, in code, in a fence, in a title or in an alt is no raw mark");
  for (const mark of ["202E", "2067", "2069", "200B", "200F", "061C", "FEFF", "200E"]) assert.match(entity.html, new RegExp(`\\[U\\+${mark}\\]`), `U+${mark} shows as a visible mark`);
  assert.match(entity.html, /<h1>Entity \[U\+202E\]gnirts<\/h1>/);
  assert.match(entity.html, /<code>x\[U\+202E\]y<\/code>/, "a raw mark in a code span shows as a visible mark");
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
  assert.deepEqual(Object.fromEntries(limits.runs.map(run => [run.id, [run.brief, run.report]])), { R5: [false, true], R6: [true, false], R7: [true, false], R4: [false, false] });
  for (const run of limits.runs) for (const kind of ["brief", "report"]) {
    assert.equal(run[kind], !/Not kept\.|Not written yet\./.test(read(w, "T3", kind, run.id).text), `${run.id}'s ${kind}: a link shows only where the reader has the document`);
  }
  assert.equal(limits.change, undefined, "an open task has no change part");
  assert.deepEqual((await panel("T1")).change, { from: "pr", text: "- Each install gets the same files." });
  assert.deepEqual((await panel("T20")).change, { from: "lead", run: "R80", text: "ready. Sign-in shows one message\nwhen a session ends." });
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

test("T1126 F-T1126-1, F-T1126-10: Back opens the task's panel, which lists its files, as its crumb says; a side link leads only to a brief or report that the logbook keeps", t => {
  const w = world(t), links = html => [.../<aside class="side">([\s\S]*?)<\/aside>/.exec(html)[1].matchAll(/<li>([\s\S]*?)<\/li>/g)].map(([, item]) => item.replace(/<a href="[^"]*">([^<]*)<\/a>/, "link: $1").replace(/<[^>]+>/g, ""));
  for (const [kind, run] of [["brief", "R7"], ["report", "R5"]]) {
    const html = read(w, "T3", kind, run).html, [, href, where] = /<a class="back" href="([^"]+)">&#8592; Back to T3<\/a><span>([^<]+)<\/span>/.exec(html);
    assert.equal(href.replaceAll("&#38;", "&"), "/app/#work?open=shared%2Fsample-app-abc123%2FT3");
    assert.match(where, / \/ Files$/, "the crumb names what Back opens");
  }
  assert.deepEqual(links(read(w, "T3", "brief", "R7").html), ["No report", "link: Task T3"], "R7 keeps no report");
  assert.deepEqual(links(read(w, "T3", "brief", "R6").html), ["Report when it ends", "link: Task T3"], "R6 runs");
  assert.deepEqual(links(read(w, "T3", "report", "R5").html).slice(1), ["No brief", "link: Task T3"], "R5 keeps no brief");
  writeFileSync(join(w.logbook, "reports", "R7.md"), "STATUS done\nRESULT ready\n");
  writeFileSync(join(w.logbook, "briefs", "R5.md"), "Run R5 · task T3 (code-reviewer)\nGOAL review\n");
  assert.deepEqual(links(read(w, "T3", "brief", "R7").html), ["link: Report of R7", "link: Task T3"], "a kept report is linked");
  assert.deepEqual(links(read(w, "T3", "report", "R5").html).slice(1), ["link: Brief of R5", "link: Task T3"], "a kept brief is linked");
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

function addFixtureRows(w, table, rows) {
  const file = join(w.logbook, `${table}.tsv`), columns = readFileSync(file, "utf8").split("\n")[0].split("\t");
  writeFileSync(file, readFileSync(file, "utf8") + rows.map(row => columns.map(column => row[column] ?? "").join("\t")).join("\n") + "\n");
}

test("T1075: each reader state says what it is: a missing run, question, design or arena answers 404; a queued run waits; an unreadable kept report says why; a binary or empty page says so", t => {
  const w = world(t);
  for (const [task, kind, arg] of [["T3", "brief", "R99"], ["T3", "report", "R99"], ["T10", "question", "G99"], ["T3", "design", null], ["T3", "arena", null]]) assert.equal(read(w, task, kind, arg).status, 404, `${kind} ${arg ?? ""}`);
  for (const [task, kind, arg] of [["T3", "brief", "R7"], ["T10", "design", null], ["T10", "arena", null], ["T10", "question", "G4"]]) assert.equal(read(w, task, kind, arg).status, 200, `${kind} ${arg ?? ""}`);
  addFixtureRows(w, "runs", [{ id: "R13", task: "T3", role: "qa", round: "0", status: "queued", chief: "C1" }, { id: "R14", task: "T3", role: "security-reviewer", round: "0", status: "done", started: NOW, ended: NOW, chief: "C1" }]);
  writeFileSync(join(w.logbook, "kept", "R14.json"), "{ not json");
  assert.match(read(w, "T3", "report", "R13").text, /Not written yet\. Tester R13 waits for an agent slot\./);
  assert.match(read(w, "T3", "report", "R14").text, /The board cannot read this report\. Its kept file is not valid JSON\./);
  writeFileSync(join(w.pages, "T3", "binary.md"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0xff, 0xfe]));
  writeFileSync(join(w.pages, "T3", "empty.md"), "\n");
  assert.match(read(w, "T3", "page", "binary.md").text, /This file is not text\./);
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
  assert.match(page.text, /\[U\+202E\]evil/);
});

test("T1075: a report shows the words before its first finding, the PR under BRANCH, a pages-folder path as a link, and the findings that name no run", t => {
  const w = world(t);
  writeFileSync(join(w.logbook, "reports", "R7.md"), `STATUS        done\nRESULT        FINDINGS.\nEVIDENCE      the screen ${realpathSync(w.pages)}/T3/retry.svg\nFINDINGS      Two findings, both in the view:\n- F1 low src/a.js:1 one\n- F2 low src/a.js:2 two\nBRANCH        sage/t3-limits\n`);
  addFixtureRows(w, "findings", [{ task: "T3", key: "F-T3-9", round: "0", source: "qa", severity: "low", summary: "an-older-row", triage: "fix", status: "open", run: "", class: "copy" }]);
  const page = read(w, "T3", "report", "R7");
  assert.match(page.text, /FINDINGS 2 findings ▸?\s*Two findings, both in the view:/);
  assert.match(page.html, /<a href="\/pages\/sample-app-abc123\/T3\/retry\.svg">[^<]*\/T3\/retry\.svg<\/a>/);
  assert.match(page.html, /<a href="https:\/\/github\.com\/[^"]+\/pull\/12">Open PR 12<\/a>/);
  assert.match(page.text, /The logbook has no finding of R7\. One finding of T3 names no run/);
});

test("T1075: the question view marks the answer that names its option by code, in a batch too; links a page part named by its path and the arena; names a part with no type", t => {
  const w = world(t), file = join(w.logbook, "gates", "G4.json"), kept = JSON.parse(readFileSync(file, "utf8"));
  addFixtureRows(w, "gates", [{ id: "G21", task: "T10", question: "Which?", options: "A|B", recommendation: "A", answer: "A", at: NOW }, { id: "G22", task: "T10", question: "Two", options: "1A|1B|2A|2B", answer: "1B, 2A", at: NOW }]);
  writeFileSync(join(w.logbook, "gates", "G21.json"), JSON.stringify({ ...kept, gate: "G21", message: { kind: "question", title: "Which?", blocks: [
    { t: "table", head: ["Answer", "Next"], rows: [["A: yes", "Build."], ["B: no", "Stop."]] }, { t: "", text: "x" }, { t: "table", head: ["Answer"], rows: "not a list" },
    { t: "page", title: "Notes by path", path: join(w.pages, "T10", "designs", "v2", "notes.md") }] } }));
  writeFileSync(join(w.logbook, "gates", "G22.json"), JSON.stringify({ ...kept, gate: "G22", message: { kind: "question", title: "Two", blocks: [
    { t: "section", label: "Question 1", body: [{ t: "table", head: ["Answer"], rows: [["1A: blue"], ["1B: red"]] }] }, { t: "section", label: "Question 2", body: [{ t: "table", head: ["Answer"], rows: [["2A: small"], ["2B: large"]] }] }] } }));
  const one = read(w, "T10", "question", "G21");
  assert.equal(one.status, 200, "rows that are not a list do not stop the page");
  assert.deepEqual([...one.html.matchAll(/<h3>([^<]+?) ?(?:<span class="pill grafted">[^<]*<\/span> ?)?<span class="pill done">Your answer/g)].map(match => match[1]), ["A: yes"]);
  assert.match(one.text, /one part of the question \(a part with no type\)/);
  assert.match(one.html, /<a href="\/read\/[\w-]+\/page\/designs\/v2\/notes\.md\?back=q-G21">Notes by path<\/a>/);
  assert.match(one.html, /<a href="\/read\/[\w-]+\/arena\?back=q-G21">Arena/);
  assert.deepEqual([...read(w, "T10", "question", "G22").html.matchAll(/<h3>([^<]+?) ?(?:<span class="pill grafted">[^<]*<\/span> ?)?<span class="pill done">Your answer/g)].map(match => match[1]), ["1B: red", "2A: small"]);
});

test("T1075: a design keeps its newest 30 versions and says how many folders it holds; a recorded page shows once, with its newest record", t => {
  const w = world(t);
  for (let i = 1; i <= 32; i++) mkdirSync(join(w.pages, "T3", "designs", `v${String(i).padStart(2, "0")}`), { recursive: true });
  const design = read(w, "T3", "design");
  assert.match(design.text, /Versions v03 to v32 Today v32/);
  assert.match(design.text, /The pages folder holds 32 version folders\. The reader shows the newest 30, by name\./);
  addFixtureRows(w, "decisions", [{ at: NOW, task: "T3", decision: `page ${w.pages}/T3/notes.md sha256 ${"ef".repeat(32)}`, why: "again" }]);
  const task = w.model().tasks.find(item => item.key === KEY("T3"));
  assert.deepEqual(recordedPages(task, join(w.pages, "T3")).map(item => [item.file, item.sha.slice(0, 2)]), [["gone-plan.md", "ab"], ["notes.md", "ef"]]);
});

test("T1077: the reader links another page's heading in GitHub's form, takes a page part's path only inside its task's pages folder, shows an answer that waits on the board, and titles a takeover question by its ask", t => {
  const w = world(t), file = join(w.logbook, "gates", "G4.json"), kept = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(join(w.pages, "T3", "news.md"), "# News\n\n## What's new?\n\nText.\n");
  writeFileSync(join(w.pages, "T3", "links.md"), "# Links\n\n[the news](news.md#whats-new)\n");
  assert.match(read(w, "T3", "page", "links.md").html, /<a href="\/read\/[\w-]+\/page\/news\.md#h-whats-new">the news<\/a>/, "F-T1077-34: the link names the id");
  assert.match(read(w, "T3", "page", "news.md").html, /<h2 id="h-whats-new">/, "F-T1077-34: that the other page's heading has");

  mkdirSync(join(w.dir, "elsewhere", "T10"), { recursive: true });
  writeFileSync(join(w.dir, "elsewhere", "T10", "notes.md"), "# Not a page of T10\n");
  const gates = join(w.logbook, "gates.tsv"), [head, ...lines] = readFileSync(gates, "utf8").trimEnd().split("\n");
  writeFileSync(gates, [`${head}\tanswered\tkind\tchief`, ...lines.map(line => `${line}\t\t\t`)].join("\n") + "\n");
  addFixtureRows(w, "gates", [
    { id: "G21", task: "T10", question: "Which?", options: "A: yes|B: no", recommendation: "A: yes", at: NOW, answered: JSON.stringify({ via: "board", at: NOW, answer: "B: no" }) },
    { id: "G22", task: "T10", question: "Hand T10 from C1 (claude) to C2 (codex)? Runs that end as failed: none. Approve: C2 owns T10. Decline: nothing changes, and C1 stays the owning chief. Title of T10: x", options: "approve|decline", at: NOW, answer: "approve", kind: "replace", chief: "C2" }]);
  writeFileSync(join(w.logbook, "gates", "G21.json"), JSON.stringify({ ...kept, gate: "G21", message: { kind: "question", title: "Which?", blocks: [
    { t: "table", head: ["Answer"], rows: [["A: yes"], ["B: no"]] },
    { t: "page", title: "Outside by path", path: join(w.dir, "elsewhere", "T10", "notes.md") },
    { t: "page", title: "Inside by path", path: join(w.pages, "T10", "designs", "v2", "notes.md") }] } }));
  const pending = read(w, "T10", "question", "G21");
  assert.doesNotMatch(pending.html, /Outside by path/, "F-T1077-35: a path outside the task's pages folder names no page");
  assert.match(pending.html, />Inside by path<\/a>/);
  assert.match(pending.text, /You answered B: no on the board at \d\d:\d\d\. It waits for .+ to pick it up\. Until then, Undo on the board takes it back\./, "F-T1077-19");
  assert.doesNotMatch(pending.text, /Answer on the board or in the chat/, "F-T1077-19: no offer to answer again");
  assert.deepEqual([...pending.html.matchAll(/<h3>([^<]+?) ?(?:<span class="pill grafted">[^<]*<\/span> ?)?<span class="pill done">Your answer/g)].map(match => match[1]), ["B: no"]);
  assert.match(read(w, "T10", "question", "G22").html, /<h1>Hand T10 from C1 \(claude\) to C2 \(codex\)\?<\/h1>/, "F-T1077-11: the ask, not what each answer does");
});
