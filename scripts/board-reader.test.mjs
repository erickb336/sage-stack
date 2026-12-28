import "./test-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, symlinkSync, rmSync, statSync, truncateSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { READ_LIMIT, readBoardSources } from "../packages/sage-core/board-reader.mjs";
import { buildBoardModel } from "../packages/sage-core/board-model.mjs";
import { taskPanel } from "../packages/sage-core/board-overview.mjs";
import { renderBoardText } from "../packages/sage-core/board-render.mjs";
import { NO_DATE } from "../packages/sage-core/message.mjs";
import { copyDesign } from "../packages/sage-core/design-copy.mjs";
import { readerPage, readerUrl } from "../packages/sage-board/reader.mjs";
import { renderMarkdown } from "../packages/sage-board/markdown.mjs";
import { ARENA_KEY, ARENA_NOW, writeArenaFixture } from "./fixtures/board-arena.mjs";

function readerRoot(t) {
  const root = mkdtempSync(join(tmpdir(), "sage-board-reader-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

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

test("T1666: the arena page shows a question that a merge on GitHub ended as no longer asked", t => {
  const w = arena(t);
  w.change("final", data => { data.final.gate = "G1"; });
  appendFileSync(join(w.logbook, "gates.tsv"), `G1\tT1\tWhich layout?\tone|two\tone\t\t\t${ARENA_NOW}\n`);
  assert.match(w.read().text, /G1 waits for your answer: Which layout\?/);
  const tasks = join(w.logbook, "tasks.tsv");
  writeFileSync(tasks, readFileSync(tasks, "utf8").replace("\tbuilding\t", "\tmerged\t"));
  appendFileSync(join(w.logbook, "decisions.tsv"), `${ARENA_NOW}\tT1\tstate merged\tMerged outside sage: PR 7 was merged on GitHub by sample-owner.\n`);
  assert.match(w.read().text, /G1 is not answered, and no longer asked: Which layout\?/);
  assert.doesNotMatch(w.read().text, /waits for your answer/);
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
  const root = readerRoot(t);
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
  const root = readerRoot(t);
  const link = join(root, "link"); symlinkSync(root, link);
  const result = readBoardSources([{ id: "one", path: root }, { id: "two", path: root }, { id: "link", path: link }, { id: "missing", path: join(root, "missing") }]);
  assert.deepEqual(result[0].diagnostics, []);
  assert.deepEqual(result[1].diagnostics, ["duplicate physical source"]);
  assert.deepEqual(result[2].diagnostics, ["source is not a directory"]);
  assert.deepEqual(result[3].diagnostics, ["ENOENT"]);
  assert.throws(() => readBoardSources([{ id: "one", path: root }, { id: "one", path: root }]), TypeError);
});

test("board reader refuses linked, damaged and irregular tables without following their contents", t => {
  const root = readerRoot(t);
  const project = join(root, "sample-abcdef"); mkdirSync(project);
  const outside = join(root, "outside"); writeFileSync(outside, "private sentinel");
  symlinkSync(outside, join(project, "tasks.tsv"));
  mkdirSync(join(project, "runs.tsv"));
  writeFileSync(join(project, "gates.tsv"), "id\tid\nG1\tG1\n");
  const [source] = readBoardSources([{ id: "sample", path: root }]);
  const book = source.projects[0];
  assert.equal(book.tables.tasks, undefined);
  assert.equal(book.tables.runs, undefined);
  assert.equal(book.tables.gates, undefined);
  assert.ok(book.diagnostics.some(d => d.startsWith("tasks:")));
  assert.ok(book.diagnostics.includes("runs: not a regular file"));
  assert.ok(book.diagnostics.includes("gates: damaged table header"));
  assert.equal(readFileSync(outside, "utf8"), "private sentinel");
});

test("reader accepts versioned evidence and rejects future or damaged sidecars", t => {
  const root = readerRoot(t);
  const project = join(root, "sample-abcdef"); mkdirSync(project);
  const at = "2026-10-08T20:00:00.000Z";
  const record = { id: "O1", task: "T1", kind: "pr", source: "fixture recorder", basis: "observed", data: { repository: "https://example.test/team/project", number: 12, state: "open", head: "a".repeat(40) } };
  const file = join(project, "observations.json");
  const recordAt = timestamp => JSON.stringify({ version: 1, records: [{ ...record, observedAt: timestamp, recordedAt: timestamp }] });
  const read = () => readBoardSources([{ id: "sample", path: root }], { now: Date.parse(at) })[0].projects[0];
  writeFileSync(file, recordAt(at));
  assert.equal(read().observations.records[0].data.head, "a".repeat(40));
  for (const input of [recordAt("2027-10-08T20:00:00.000Z"), "{broken"]) {
    writeFileSync(file, input);
    const { observations, diagnostics } = read();
    assert.deepEqual(observations.records, []);
    assert.ok(diagnostics.some(d => d.startsWith("observations:")));
  }
});

test("reader exposes a recorded brief only after its content digest matches", t => {
  const root = readerRoot(t);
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
  const root = readerRoot(t);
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

test("damaged task identities are diagnostics, a state that the board does not know leaves each task in the list, and repeated artifacts share their logbook's read budget", t => {
  const root = readerRoot(t);
  const project = join(root, "sample-abcdef"), artifacts = join(project, "artifacts"); mkdirSync(artifacts, { recursive: true });
  const header = "id\ttitle\tsize\trisk\troute\tstate\tbranch\tpr\tround\tkeys\n", row = "T1\tSample\tsmall\t\tbuild\tframed\t\t\t0\t\n", tasks = join(project, "tasks.tsv"), at = "2026-10-08T20:00:00.000Z";
  const read = () => readBoardSources([{ id: "sample", path: root }], { now: Date.parse(at) })[0].projects[0];
  for (const damaged of [row.replace("T1", "bad"), row + row]) {
    writeFileSync(tasks, header + damaged);
    assert.ok(read().diagnostics.includes("tasks: damaged task identity"));
  }
  writeFileSync(tasks, header + row + row.replace("T1", "T2").replace("framed", "constructor"));
  assert.deepEqual([read().tables.tasks.map(({ id, state }) => [id, state]), read().diagnostics.filter(item => item.startsWith("tasks"))], [[["T1", "framed"], ["T2", "constructor"]], []], "F-T1646-4");
  writeFileSync(tasks, header + row);
  const body = "sample proof\n".repeat(70000), digest = createHash("sha256").update(body).digest("hex");
  writeFileSync(join(artifacts, "proof.txt"), body);
  const records = Array.from({ length: 80 }, (_, i) => ({ id: `O${i + 1}`, task: "T1", kind: "artifact", source: "fixture", basis: "observed", observedAt: at, recordedAt: at, data: { type: "proof", label: `Sample ${i + 1}`, path: "artifacts/proof.txt", sha256: digest } }));
  writeFileSync(join(project, "observations.json"), JSON.stringify({ version: 1, records }));
  const result = read();
  assert.deepEqual([...new Set(result.overLimit.map(file => file.name))], ["proof.txt"]);
  assert.ok(!result.diagnostics.some(message => /limit/.test(message)), "a logbook over its limit is not a damaged logbook");
  assert.ok(Object.keys(result.contents).length < records.length);
  assert.ok(Object.values(result.contents).reduce((bytes, content) => bytes + Buffer.byteLength(content.text ?? ""), 0) <= READ_LIMIT.logbook);
});

test("T1289: each logbook has its own read limit; a logbook over it names its project and what to do, and the other projects keep their data", t => {
  const root = readerRoot(t);
  const at = "2026-11-29T10:00:00.000Z", body = "sample proof\n".repeat(70000), digest = createHash("sha256").update(body).digest("hex");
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
  assert.deepEqual([...new Set(bravo.overLimit.map(file => file.name))], ["proof.txt"]);
  assert.deepEqual(bravo.diagnostics, []);
  assert.ok(Object.keys(bravo.contents).length < 80);
  assert.equal(bravo.tables.tasks.length, 1, "the part that fits still shows");
  const model = buildBoardModel(read, { now: at });
  assert.deepEqual(model.diagnostics, [], "no diagnostic, so the board publishes this read as live, not as its last good read");
  assert.deepEqual(model.tasks.map(task => task.project).sort(), ["sample/alpha-aaaaaa", "sample/bravo-bbbbbb", "sample/charlie-cccccc"]);
  const limits = model.milestoneNeeds.filter(need => need.kind === "limit");
  assert.deepEqual(limits.map(need => need.title), ["The Claude logbook of bravo is too large to read"]);
  assert.match(limits[0].text, /read limit of 64 MiB for one logbook.*Ask the chief to open a task that raises the limit\. The other projects stay current\./);
  assert.deepEqual(model.projects.filter(project => project.unread.length).map(project => [project.name, project.unread.map(book => [book.logbook, book.tables, /64 MiB/.test(book.overLimit)])]), [["bravo", [["Claude", [], true]]]], "the red note of the page names only the logbook over its limit");
  assert.match(renderBoardText(model), /The Claude logbook of bravo is too large to read/);
});

const LONG_COLUMNS = { runs: "id task role round candidate branch status tokens report started ended", findings: "task key round source severity summary triage reason status", ledger: "task pr sha kind cycle run at", gates: "id task question options recommendation default answer at", decisions: "at task decision why" };
const LONG_NOW = "2026-12-25T10:00:00.000Z", LONG_TASKS = 20;
function longLogbook(root, rows, words) {
  const dir = join(root, "sample-abcdef"), ids = Array.from({ length: LONG_TASKS }, (_, i) => `T${i + 1}`), at = i => new Date(Date.parse(LONG_NOW) - (LONG_TASKS - i) * 60000).toISOString();
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "tasks.tsv"), `id\ttitle\tsize\trisk\troute\tstate\tbranch\tpr\tround\tkeys\n${ids.map(id => `${id}\tSample ${id}\tsmall\t\tbuild\tmerged\t\t\t0\t\n`).join("")}`);
  for (const [name, columns] of Object.entries(LONG_COLUMNS)) writeFileSync(join(dir, `${name}.tsv`), `${columns.split(" ").join("\t")}\n`);
  appendFileSync(join(dir, "runs.tsv"), Array.from({ length: rows }, (_, i) => `R${i + 1}\t${ids[i % LONG_TASKS]}\timplementer\t0\t\t${words}\tdone\t1000\t\t${at(-20)}\t${at(-19)}\n`).join(""));
  appendFileSync(join(dir, "decisions.tsv"), Array.from({ length: rows }, (_, i) => `${at(-10)}\t${ids[i % LONG_TASKS]}\tsample note ${i}\t${words}\n`).join("") + ids.map((id, i) => `${at(i)}\t${id}\tstate merged\tsample\n`).join(""));
  return dir;
}
const longModel = root => buildBoardModel(readBoardSources([{ id: "sample", label: "Claude", path: root }], { now: Date.parse(LONG_NOW) }), { now: LONG_NOW });

test("T1634: with a decisions.tsv and a runs.tsv of 10 MB each, the board shows each task's done time, runs and decisions as with small files", t => {
  const small = readerRoot(t), large = readerRoot(t), rows = 4000;
  longLogbook(small, rows, "sample");
  const dir = longLogbook(large, rows, "sample ".repeat(380).trim());
  for (const name of ["decisions.tsv", "runs.tsv"]) assert.ok(statSync(join(dir, name)).size >= 10 * 1024 * 1024, `${name} is at least 10 MB`);
  const facts = model => ({ diagnostics: model.diagnostics, needs: model.milestoneNeeds.map(need => need.title), tasks: model.tasks.map(task => ({ id: task.id, done: task.completedAt, runs: task.runs.length, decisions: taskPanel(model, task.key).log.map(entry => entry.text.split(" · ")[0]) })) });
  const expected = facts(longModel(small));
  assert.deepEqual([expected.diagnostics, expected.needs, expected.tasks.length], [[], [], LONG_TASKS]);
  assert.ok(expected.tasks.every(task => task.done !== null && task.runs === rows / LONG_TASKS && task.decisions.includes("state merged")));
  assert.deepEqual(facts(longModel(large)), expected);
});

test("T1634: a decisions.tsv over the limit of one file gives a plain line that names the file and what is missing, no diagnostic, and no answer about what was done", t => {
  const root = readerRoot(t), dir = longLogbook(root, LONG_TASKS, "sample");
  assert.doesNotMatch(renderBoardText(longModel(root)), /cannot say when/);
  truncateSync(join(dir, "decisions.tsv"), READ_LIMIT.file + 1);
  const model = longModel(root), text = renderBoardText(model);
  assert.deepEqual(model.diagnostics, [], "no diagnostic, so the board publishes this read as live, not as its last good read");
  assert.equal(model.tasks.length, LONG_TASKS);
  assert.deepEqual(model.milestoneNeeds.map(need => [need.kind, need.title, need.text]), [["limit", "The Claude logbook of sample is too large to read",
    "The logbook holds decisions.tsv (32.1 MiB), over the board's read limit of 32 MiB for one file, so the board does not show the done times and decisions of its tasks. Ask the chief to open a task that raises the limit. The other projects stay current."]]);
  assert.match(text, /The Claude logbook of sample is too large to read/);
  assert.match(text, /The board cannot say when a task of the Claude logbook was done, because it cannot read decisions\.tsv\./);
  assert.doesNotMatch(text, /No task was done since yesterday/);
});

test("T233 C3: the milestones table: missing is no rows while no task names a milestone, else a diagnostic; a damaged header, two rows of one id, or a bad pilot or gate cell make it unreadable; a bad milestone cell shows as ?", t => {
  const root = readerRoot(t);
  const HEAD = "id\ttitle\tsize\trisk\troute\tstate\tbranch\tpr\tround\tkeys\twaits\tmilestone\n";
  const task = (id, milestone = "", waits = "") => `${id}\tSample\tsmall\t\tbuild\tframed\t\t\t0\t\t${waits}\t${milestone}\n`;
  const EMPTY = { runs: "id\ttask\trole\tround\tcandidate\tbranch\tstatus\ttokens\treport\tstarted\tended\n", findings: "task\tkey\tround\tsource\tseverity\tsummary\ttriage\treason\tstatus\n", ledger: "task\tpr\tsha\tkind\tcycle\trun\tat\n", gates: "id\ttask\tquestion\toptions\trecommendation\tdefault\tanswer\tat\n", decisions: "at\ttask\tdecision\twhy\n" };
  const read = (tasks, milestones) => {
    const path = mkdtempSync(join(root, "source-")), project = join(path, "sample-abcdef");
    mkdirSync(project);
    writeFileSync(join(project, "tasks.tsv"), HEAD + tasks.join(""));
    for (const [table, text] of Object.entries(EMPTY)) writeFileSync(join(project, `${table}.tsv`), text);
    if (milestones !== undefined) writeFileSync(join(project, "milestones.tsv"), milestones);
    return readBoardSources([{ id: "one", path }])[0].projects[0];
  };
  const MILESTONES = "id\tname\tgoal\tpilot\tgate\tat\n";
  const old = read([task("T1")]);
  assert.deepEqual(old.diagnostics, []);
  assert.deepEqual(old.tables.milestones, []);
  const lost = read([task("T1", "M1")]);
  assert.deepEqual(lost.diagnostics, ["milestones: ENOENT"]);
  assert.equal(lost.tables.milestones, undefined);
  const good = read([task("T1", "M1"), task("T2", "M1", "T1")], `${MILESTONES}M1\t<b>Codex</b> *support*\tSample goal\tT1\tG1\t2026-10-20T10:00:00Z\n`);
  assert.deepEqual(good.diagnostics, []);
  assert.deepEqual(good.tables.milestones, [{ id: "M1", name: "<b>Codex</b> *support*", goal: "Sample goal", pilot: "T1", gate: "G1", at: "2026-10-20T10:00:00Z" }]);
  assert.equal(good.tables.tasks[1].waits, "T1");
  for (const [why, text, message] of [
    ["header", "id\tname\tgoal\tpilot\n", "damaged table header"],
    ["twice", `${MILESTONES}M1\tA\tg\tT1\tG1\t\n\nM1\tB\tg\tT2\tG2\t\n`, "line 4 has the milestone M1 again (first on line 2)"],
    ["one gate", `${MILESTONES}M1\tA\tg\tT1\tG1\t\nM2\tB\tg\tT1\tG1\t\n`, "line 3: M2 names the gate G1 of M1"],
    ["id", `${MILESTONES}P1 <b>\tA\tg\tT1\tG1\t\n`, "line 2 has a milestone id that is not M and a number"],
    ["pilot", `${MILESTONES}M1\tA\tg\tX1\tG1\t\n`, "line 2: the pilot of M1 is not a task id"],
    ["gate", `${MILESTONES}M1\tA\tg\tT1\tgate 1\t\n`, "line 2: the gate of M1 is not a gate id"],
    ["row", `${MILESTONES}\nM1\tA\tg\n`, "line 3 has 3 cells, and its header has 6"],
  ]) {
    const bad = read([task("T1", "M1")], text);
    assert.equal(bad.tables.milestones, undefined, why);
    assert.deepEqual(bad.diagnostics, [`milestones: ${message}`], why);
    assert.equal(bad.tables.tasks.length, 1, why);
  }
  const cell = read([task("T1", "<img src=x>"), task("T2", "M1")], `${MILESTONES}M1\tA\tg\tT2\tG1\t\n`);
  assert.deepEqual(cell.tables.tasks.map(row => row.milestone), ["?", "M1"]);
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
  assert.deepEqual(buildBoardModel([read], { now: "2026-11-21T10:00:00.000Z" }).tasks.map(row => [row.design.key, row.title, row.design.files]), [["sample/sample-abcdef/T1/G2", "Sample design task", 1]]);
});

test("T1648: the due time of an open question comes from its kept message; no date, a damaged, linked or too large file, or a linked folder leaves out only the due time", t => {
  const root = readerRoot(t), logbook = join(root, "sample-app-abc123"), folder = join(logbook, "gates"), outside = join(root, "outside.json"), ids = Array.from({ length: 9 }, (_, i) => `G${i + 1}`);
  const message = due => JSON.stringify({ message: { kind: "question", blocks: [{ t: "p", text: "Which one?" }, { t: "field", label: "Due", text: due }] } });
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(logbook, "tasks.tsv"), "id\ttitle\tstate\nT1\tSample\tbuilding\n");
  writeFileSync(join(logbook, "gates.tsv"), `id\ttask\tquestion\toptions\trecommendation\tdefault\tanswer\tat\n${ids.map(id => `${id}\tT1\tQuestion ${id}?\tyes|no\tyes\t\t${id === "G9" ? "yes" : ""}\t${ARENA_NOW}\n`).join("")}`);
  writeFileSync(outside, message("from outside"));
  for (const [id, text] of [["G1", message("20:00 today,\n so that the build can start")], ["G2", message(`${NO_DATE}, but soon`)], ["G3", "{"], ["G5", message(7)], ["G6", message("x ".repeat(400))], ["G7", " ".repeat(4 * 1048576) + message("too large")], ["G9", message("answered")]]) writeFileSync(join(folder, `${id}.json`), text);
  symlinkSync(outside, join(folder, "G4.json"));
  const read = () => readBoardSources([{ id: "sample", path: root, label: "Sample" }])[0].projects[0], { dues, tables, diagnostics } = read();
  assert.deepEqual([Object.keys(dues), dues.G1, [...dues.G6].at(-1), [...dues.G6].length < 400], [["G1", "G6"], "20:00 today, so that the build can start", "…", true]);
  assert.deepEqual([tables.gates.length, diagnostics.filter(line => /gate|due/i.test(line))], [9, []]);
  rmSync(folder, { recursive: true });
  mkdirSync(join(root, "elsewhere"));
  writeFileSync(join(root, "elsewhere", "G1.json"), message("from outside"));
  symlinkSync(join(root, "elsewhere"), folder);
  assert.deepEqual([read().dues, read().tables.gates.length], [{}, 9]);
});
