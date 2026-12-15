import test from "node:test";
import assert from "node:assert/strict";
import fs, { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, renameSync, symlinkSync, rmSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readActions, readBoardSources } from "../packages/sage-core/board-reader.mjs";
import { buildBoardModel } from "../packages/sage-core/board-model.mjs";
import { boardOverview } from "../packages/sage-core/board-overview.mjs";
import { renderBoardText } from "../packages/sage-core/board-render.mjs";
import { copyDesign } from "../packages/sage-core/design-copy.mjs";
import { readerPage, readerUrl } from "../packages/sage-board/reader.mjs";
import { renderMarkdown } from "../packages/sage-board/markdown.mjs";
import { ARENA_KEY, ARENA_NOW, writeArenaFixture } from "./fixtures/board-arena.mjs";

function arena(t) {
  const root = mkdtempSync(join(tmpdir(), "sage-arena-reader-")), before = process.env.SAGE_WORKTREES;
  const fixture = writeArenaFixture(root);
  process.env.SAGE_WORKTREES = fixture.worktrees;
  t.after(() => { if (before === undefined) delete process.env.SAGE_WORKTREES; else process.env.SAGE_WORKTREES = before; rmSync(root, { recursive: true, force: true }); });
  const read = () => {
    const model = buildBoardModel(readBoardSources(fixture.sources, { now: Date.parse(ARENA_NOW) }), { now: ARENA_NOW });
    const result = readerPage({ model, configured: fixture.sources, url: readerUrl(ARENA_KEY, "arena"), origin: "http://127.0.0.1:5000", render: renderMarkdown });
    const html = result.top + result.rest;
    return { html, cards: [...html.matchAll(/<section class="card[^"]*">([\s\S]*?)<\/section>/g)].map(match => match[1]), text: html.replace(/<style>[\s\S]*?<\/style>/, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ") };
  };
  const change = (name, mutate) => { const file = join(fixture.pages, "designs", name, "version.json"), data = JSON.parse(readFileSync(file, "utf8")); mutate(data); writeFileSync(file, JSON.stringify(data)); };
  return { ...fixture, read, change };
}

test("arena keeps failed and blocked candidate runs without saved artifacts", t => {
  const w = arena(t);
  for (const status of ["failed", "blocked"]) {
    const file = join(w.logbook, "runs.tsv");
    writeFileSync(file, readFileSync(file, "utf8").replace(/\t(?:failed|blocked)\t/, `\t${status}\t`));
    const page = w.read();
    assert.equal(page.cards.length, 3);
    assert.match(page.cards[2], /C .*R3/);
    assert.match(page.cards[2], new RegExp(`State: [^<]*${status}`));
    assert.match(page.cards[2], /Not assessed/);
    assert.doesNotMatch(page.cards[2], /class="score"|>Base<|>Grafted<|>Not used</);
    assert.match(page.text, /Base: candidate A/);
    assert.match(page.text, /From B: clear search/);
    assert.match(page.text, /C: no artifact/);
  }
});

test("arena never totals or selects a candidate with incomplete scores", t => {
  const w = arena(t);
  for (const scores of [[4, null, 4], [4, 3], [4, 3, 4, 4], [4, 5, 4]]) {
    w.change("final", data => { data.final.scores.candidates.A = scores; });
    const page = w.read();
    assert.match(page.cards[0], /Not assessed/);
    assert.doesNotMatch(page.cards[0], /class="score"|>Base</);
    assert.doesNotMatch(page.text, /Base: candidate A/);
    assert.match(page.cards[1], /class="score">10</);
  }
});

test("arena attaches versions only to explicit candidate run identities", t => {
  const w = arena(t);
  for (const run of [undefined, "R99", "R2"]) {
    w.change("A", data => { data.run = run; });
    const page = w.read();
    assert.equal(page.cards.length, 3);
    assert.match(page.cards[0], /A .*R1/);
    assert.match(page.cards[0], /Not assessed/);
    assert.doesNotMatch(page.cards[0], /list first|class="score"|>Base<|Open the prototype of/);
    assert.doesNotMatch(page.text, /Base: candidate A/);
  }
});

test("arena preserves runs before a judge saves a final and refuses ambiguous evidence", t => {
  const w = arena(t), finalFile = join(w.pages, "designs", "final", "version.json"), final = readFileSync(finalFile);
  rmSync(finalFile);
  assert.equal(w.read().cards.length, 3);
  assert.ok(w.read().cards.every(card => card.includes("Not assessed")));
  writeFileSync(finalFile, final);
  const copy = join(w.pages, "designs", "copy"); mkdirSync(copy);
  writeFileSync(join(copy, "version.json"), readFileSync(join(w.pages, "designs", "A", "version.json")));
  assert.match(w.read().cards[0], /Not assessed/);
  assert.doesNotMatch(w.read().cards[0], /class="score"|>Base</);
  rmSync(copy, { recursive: true });
  const runs = join(w.logbook, "runs.tsv");
  writeFileSync(runs, readFileSync(runs, "utf8").replace("R3\tT1\tdesigner\t0\tC", "R3\tT1\tdesigner\t0\tA"));
  assert.ok(w.read().cards.filter(card => /R[13]</.test(card)).every(card => card.includes("Not assessed")));
});

test("arena leaves artifact-free saved versions and unmatched judge evidence not assessed", t => {
  const w = arena(t);
  w.change("final", data => { data.run = "R99"; });
  assert.ok(w.read().cards.every(card => card.includes("Not assessed") && !card.includes('class="score"')));
  w.change("final", data => { data.run = "R4"; });
  rmSync(join(w.pages, "designs", "A", "index.html"));
  const page = w.read();
  assert.match(page.cards[0], /Not assessed/);
  assert.doesNotMatch(page.cards[0], /class="score"|>Base<|Open the prototype of/);
  assert.doesNotMatch(page.text, /Base: candidate A/);
});

test("board reader preserves source-qualified duplicate tasks and never initializes missing tables", t => {
  const root = mkdtempSync(join(tmpdir(), "sage-board-reader-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const sources = ["one", "two"].map(id => {
    const path = join(root, id), project = join(path, "sample-abcdef");
    mkdirSync(project, { recursive: true });
    writeFileSync(join(project, "tasks.tsv"), "id\ttitle\tsize\trisk\troute\tstate\tbranch\tpr\tround\tkeys\nT197\t<script>sample</script>\tsmall\t\tbuild\tframed\t\t\t0\t\n");
    return { id, path };
  });
  const before = sources.map(s => readFileSync(join(s.path, "sample-abcdef/tasks.tsv"), "utf8"));
  const result = readBoardSources(sources);
  assert.notEqual(result[0].projects[0].key, result[1].projects[0].key);
  for (const [i, source] of sources.entries()) {
    assert.equal(result[i].projects[0].tables.tasks[0].id, "T197");
    assert.equal(result[i].projects[0].tables.tasks[0].title, "<script>sample</script>");
    assert.equal(result[i].projects[0].diagnostics.length, 5);
    assert.deepEqual(readdirSync(join(source.path, "sample-abcdef")), ["tasks.tsv"]);
    assert.equal(readFileSync(join(source.path, "sample-abcdef/tasks.tsv"), "utf8"), before[i]);
  }
});

test("board reader reports unreadable, duplicate and linked sources rather than a complete empty board", t => {
  const root = mkdtempSync(join(tmpdir(), "sage-board-reader-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const link = join(root, "link"); symlinkSync(root, link);
  const result = readBoardSources([{ id: "one", path: root }, { id: "two", path: root }, { id: "link", path: link }, { id: "missing", path: join(root, "missing") }]);
  assert.deepEqual(result[0].diagnostics, []);
  assert.deepEqual(result[1].diagnostics, ["duplicate physical source"]);
  assert.deepEqual(result[2].diagnostics, ["source is not a directory"]);
  assert.deepEqual(result[3].diagnostics, ["ENOENT"]);
  assert.throws(() => readBoardSources([{ id: "one", path: root }, { id: "one", path: root }]), TypeError);
});

test("board reader refuses linked, oversized and damaged tables without following their contents", t => {
  const root = mkdtempSync(join(tmpdir(), "sage-board-reader-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const project = join(root, "sample-abcdef"); mkdirSync(project);
  const outside = join(root, "outside"); writeFileSync(outside, "private sentinel");
  symlinkSync(outside, join(project, "tasks.tsv"));
  writeFileSync(join(project, "runs.tsv"), "x".repeat(4 * 1024 * 1024 + 1));
  writeFileSync(join(project, "gates.tsv"), "id\tid\nG1\tG1\n");
  const [source] = readBoardSources([{ id: "sample", path: root }]);
  const book = source.projects[0];
  assert.equal(book.tables.tasks, undefined);
  assert.equal(book.tables.runs, undefined);
  assert.equal(book.tables.gates, undefined);
  assert.ok(book.diagnostics.some(d => d.startsWith("tasks:")));
  assert.ok(book.diagnostics.includes("runs: not a bounded regular file"));
  assert.ok(book.diagnostics.includes("gates: damaged table header"));
  assert.equal(readFileSync(outside, "utf8"), "private sentinel");
});

test("reader exposes a recorded brief only after its content digest matches", t => {
  const root = mkdtempSync(join(tmpdir(), "sage-board-reader-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const project = join(root, "sample-abcdef"), briefs = join(project, "briefs"); mkdirSync(briefs, { recursive: true });
  writeFileSync(join(project, "tasks.tsv"), "id\ttitle\tsize\trisk\troute\tstate\tbranch\tpr\tround\tkeys\nT1\tSample\tsmall\t\tbuild\tframed\t\t\t0\t\n");
  const body = "Goal: sample brief.\nAcceptance: sample result.\n", file = join(briefs, "T1.md"); writeFileSync(file, body);
  const at = "2026-10-08T20:00:00.000Z";
  writeFileSync(join(project, "observations.json"), JSON.stringify({ version: 1, records: [{ id: "O1", task: "T1", kind: "artifact", source: "fixture recorder", basis: "observed", observedAt: at, recordedAt: at, data: { type: "brief", label: "Sample brief", path: "briefs/T1.md", sha256: createHash("sha256").update(body).digest("hex") } }] }));
  const read = () => readBoardSources([{ id: "sample", path: root }], { now: Date.parse(at) })[0].projects[0];
  assert.equal(read().contents.O1.text, body);
  writeFileSync(file, "changed brief");
  assert.equal(read().contents.O1, undefined);
  assert.ok(read().diagnostics.includes("artifact O1: artifact digest does not match"));
});


test("recorded screenshots embed only digest-verified raster bytes; config errors expose no input", t => {
  const root = mkdtempSync(join(tmpdir(), "sage-board-reader-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const project = join(root, "sample-abcdef"), artifacts = join(project, "artifacts"); mkdirSync(artifacts, { recursive: true });
  writeFileSync(join(project, "tasks.tsv"), "id\ttitle\tsize\trisk\troute\tstate\tbranch\tpr\tround\tkeys\nT1\tSample\tsmall\t\tbuild\tframed\t\t\t0\t\n");
  const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6AAAAAElFTkSuQmCC", "base64"), file = join(artifacts, "sample.png"), at = "2026-10-08T20:00:00.000Z";
  writeFileSync(file, bytes);
  writeFileSync(join(root, "config.json"), "SAMPLE_PRIVATE_CONFIG_DO_NOT_SHOW");
  writeFileSync(join(project, "observations.json"), JSON.stringify({ version: 1, records: [{ id: "O1", task: "T1", kind: "artifact", source: "fixture", basis: "observed", observedAt: at, recordedAt: at, data: { type: "artifact", label: "Sample screenshot", path: "artifacts/sample.png", sha256: createHash("sha256").update(bytes).digest("hex") } }] }));
  const read = () => readBoardSources([{ id: "sample", path: root }], { now: Date.parse(at) })[0];
  const result = read();
  assert.equal(result.projects[0].contents.O1.dataUrl, `data:image/png;base64,${bytes.toString("base64")}`);
  assert.deepEqual(result.diagnostics, ["config: invalid JSON"]);
  writeFileSync(file, "<svg onload=sample>changed</svg>");
  assert.equal(read().projects[0].contents.O1, undefined);
});


test("damaged task identities and states are diagnostics, and repeated artifacts share their logbook's read budget", t => {
  const root = mkdtempSync(join(tmpdir(), "sage-board-reader-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const project = join(root, "sample-abcdef"), artifacts = join(project, "artifacts"); mkdirSync(artifacts, { recursive: true });
  const header = "id\ttitle\tsize\trisk\troute\tstate\tbranch\tpr\tround\tkeys\n", row = "T1\tSample\tsmall\t\tbuild\tframed\t\t\t0\t\n", tasks = join(project, "tasks.tsv"), at = "2026-10-08T20:00:00.000Z";
  const read = () => readBoardSources([{ id: "sample", path: root }], { now: Date.parse(at) })[0].projects[0];
  for (const damaged of [row.replace("T1", "bad"), row.replace("framed", "lost-state"), row + row]) {
    writeFileSync(tasks, header + damaged);
    assert.ok(read().diagnostics.includes("tasks: damaged task identity or state"));
  }
  writeFileSync(tasks, header + row);
  const body = "sample proof\n".repeat(22000), digest = createHash("sha256").update(body).digest("hex");
  writeFileSync(join(artifacts, "proof.txt"), body);
  const records = Array.from({ length: 80 }, (_, i) => ({ id: `O${i + 1}`, task: "T1", kind: "artifact", source: "fixture", basis: "observed", observedAt: at, recordedAt: at, data: { type: "proof", label: `Sample ${i + 1}`, path: "artifacts/proof.txt", sha256: digest } }));
  writeFileSync(join(project, "observations.json"), JSON.stringify({ version: 1, records }));
  const result = read();
  assert.equal(result.overLimit, 16 * 1024 * 1024);
  assert.ok(!result.diagnostics.some(message => /limit/.test(message)), "a logbook over its limit is not a damaged logbook");
  assert.ok(Object.keys(result.contents).length < records.length);
  assert.ok(Object.values(result.contents).reduce((bytes, content) => bytes + Buffer.byteLength(content.text ?? ""), 0) <= 16 * 1024 * 1024);
});

test("T1289: each logbook has its own read limit; a logbook over it names its project and what to do, and the other projects keep their data", t => {
  const root = mkdtempSync(join(tmpdir(), "sage-board-reader-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const at = "2026-11-29T10:00:00.000Z", body = "sample proof\n".repeat(22000), digest = createHash("sha256").update(body).digest("hex");
  const book = (folder, count) => {
    const dir = join(root, folder); mkdirSync(join(dir, "artifacts"), { recursive: true });
    writeFileSync(join(dir, "tasks.tsv"), "id\ttitle\tsize\trisk\troute\tstate\tbranch\tpr\tround\tkeys\nT1\tSample\tsmall\t\tbuild\tframed\t\t\t0\t\n");
    for (const [name, columns] of Object.entries({ runs: "id task role round candidate branch status tokens report started ended", findings: "task key round source severity summary triage reason status", ledger: "task pr sha kind cycle run at", gates: "id task question options recommendation default answer at", decisions: "at task decision why" })) writeFileSync(join(dir, `${name}.tsv`), `${columns.split(" ").join("\t")}\n`);
    writeFileSync(join(dir, "artifacts", "proof.txt"), body);
    writeFileSync(join(dir, "observations.json"), JSON.stringify({ version: 1, records: Array.from({ length: count }, (_, i) => ({ id: `O${i + 1}`, task: "T1", kind: "artifact", source: "fixture", basis: "observed", observedAt: at, recordedAt: at, data: { type: "proof", label: `Sample ${i + 1}`, path: "artifacts/proof.txt", sha256: digest } })) }));
  };
  book("alpha-aaaaaa", 40); book("bravo-bbbbbb", 80); book("charlie-cccccc", 40);
  const read = readBoardSources([{ id: "sample", label: "Claude", path: root }], { now: Date.parse(at) }), [alpha, bravo, charlie] = read[0].projects;
  assert.deepEqual([alpha, charlie].map(project => [Object.keys(project.contents).length, project.overLimit, project.diagnostics]), [[40, undefined, []], [40, undefined, []]]);
  assert.equal(bravo.overLimit, 16 * 1024 * 1024);
  assert.deepEqual(bravo.diagnostics, []);
  assert.ok(Object.keys(bravo.contents).length < 80);
  assert.equal(bravo.tables.tasks.length, 1, "the part that fits still shows");
  const model = buildBoardModel(read, { now: at });
  assert.deepEqual(model.diagnostics, [], "no diagnostic, so the board publishes this read as live, not as its last good read");
  assert.deepEqual(model.tasks.map(task => task.project).sort(), ["sample/alpha-aaaaaa", "sample/bravo-bbbbbb", "sample/charlie-cccccc"]);
  const limits = model.milestoneNeeds.filter(need => need.kind === "limit");
  assert.deepEqual(limits.map(need => need.title), ["The Claude logbook of bravo is too large to read"]);
  assert.match(limits[0].text, /read limit of 16 MiB for one logbook.*Ask the chief to open a task that raises the limit\. The other projects stay current\./);
  assert.deepEqual(model.projects.filter(project => project.unread.length).map(project => [project.name, project.unread.map(book => [book.logbook, book.tables, /16 MiB/.test(book.overLimit)])]), [["bravo", [["Claude", [], true]]]], "the red note of the page names only the logbook over its limit");
  assert.match(renderBoardText(model), /The Claude logbook of bravo is too large to read/);
});

test("T1100 F-T1100-3: readActions never reads through a logbook folder that is a link, also when the folder becomes a link during the read", t => {
  const root = mkdtempSync(join(tmpdir(), "sage-board-actions-")), logbook = join(root, "project-abcdef"), outside = join(root, "outside");
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const action = target => `${JSON.stringify({ v: 1, at: "2026-11-14T12:00:00.000Z", run: "R1", tool: "Read", kind: "file", target, call: "00000001", mark: "ok" })}\n`;
  for (const [dir, target] of [[logbook, "src/sample-inside.mjs"], [outside, "src/sample-outside.mjs"]]) { mkdirSync(join(dir, "actions"), { recursive: true }); writeFileSync(join(dir, "actions", "R1.jsonl"), action(target)); }
  assert.equal(readActions(logbook, "R1").actions[0].target, "src/sample-inside.mjs");
  const original = fs.lstatSync;
  let swapped = false;
  fs.lstatSync = (path, ...rest) => {
    if (!swapped && path === join(logbook, "actions")) { swapped = true; renameSync(logbook, `${logbook}-moved`); symlinkSync(outside, logbook); }
    return original(path, ...rest);
  };
  syncBuiltinESMExports();
  try { assert.throws(() => readActions(logbook, "R1"), { code: "ELOOP" }, "a swap between the check of the logbook and the open is refused"); }
  finally { fs.lstatSync = original; syncBuiltinESMExports(); }
  assert.ok(swapped);
  assert.throws(() => readActions(logbook, "R1"), { code: "ELOOP" }, "a logbook folder that is a link is refused");
});

test("T1223: the board reads the approved designs from their manifests only, and a damaged or linked copy is a warning, not a design", t => {
  const root = mkdtempSync(join(tmpdir(), "sage-board-designs-")), source = join(root, "source"), logbook = join(source, "sample-abcdef");
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = { SAGE_WORKTREES: join(root, "worktrees") }, pages = join(env.SAGE_WORKTREES, "sample-abcdef", "pages", "T1", "designs", "final");
  mkdirSync(pages, { recursive: true }); mkdirSync(logbook, { recursive: true });
  writeFileSync(join(pages, "page.md"), "# Sample design\n");
  writeFileSync(join(logbook, "tasks.tsv"), "id\ttitle\tsize\trisk\troute\tstate\tbranch\tpr\tround\tkeys\nT1\tSample design task\tsmall\t\tdesign,build\tbriefed\t\t\t0\t\n");
  const copied = copyDesign({ dir: logbook, task: "T1", gate: "G2", design: "designs/final", answer: "Approve", at: "2026-11-20T10:00:00.000Z" }, env);
  assert.match(copied, /^copied 1 page to designs\/T1\/G2/);
  mkdirSync(join(logbook, "designs", "T1", "G3")); writeFileSync(join(logbook, "designs", "T1", "G3", "manifest.json"), "{ not json");
  symlinkSync(join(logbook, "designs", "T1", "G2"), join(logbook, "designs", "T1", "G4"));
  mkdirSync(join(logbook, "designs", "notes")); writeFileSync(join(logbook, "designs", "T1", "README.md"), "not a gate folder");
  const [read] = readBoardSources([{ id: "sample", path: source }]), book = read.projects[0];
  assert.deepEqual(book.designs, [{ task: "T1", gate: "G2", design: "designs/final", answer: "Approve", at: "2026-11-20T10:00:00.000Z", files: 1 }]);
  assert.deepEqual(book.warnings, ["designs/T1/G3/manifest.json: invalid JSON", "designs/T1/G4/manifest.json: not a folder"]);
  assert.deepEqual(boardOverview(buildBoardModel([read], { now: "2026-11-21T10:00:00.000Z" })).designs.map(row => [row.key, row.title, row.files]), [["sample/sample-abcdef/T1/G2", "Sample design task", 1]]);
});
