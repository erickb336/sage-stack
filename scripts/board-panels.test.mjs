import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import fs, { linkSync, mkdirSync, readFileSync, readdirSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { DESIGN, movedTo, opened, pageOf, withOpen } from "../packages/sage-board/app/address.js";
import { buildBoardModel } from "../packages/sage-core/board-model.mjs";
import { boardOverview } from "../packages/sage-core/board-overview.mjs";
import { gotLine } from "../packages/sage-board/reader.mjs";
import { loadBoardApp } from "../packages/sage-board/server.mjs";
import { boardFacts, find, placeOf } from "../packages/sage-core/board-page.mjs";
import { agentDoes, plainWords } from "../packages/sage-core/state-words.mjs";
import { writeTasksLogbook } from "./fixtures/board-app.mjs";
import { boardCommandPort } from "./fixtures/board-port.mjs";
import { editTable } from "./fixtures/logbook-edit.mjs";
import { NOW, releasesSource, releasesTables } from "./fixtures/board-releases.mjs";
import { quietBoard } from "./fixtures/quiet-board.mjs";

const APP = loadBoardApp(new URL("../plugins/sage/board/app/", import.meta.url).pathname);
const q = encodeURIComponent, BOOK = "shared/sample-app-abc123", T3 = `${BOOK}/T3`, NOTE = "OUTSIDE-THE-LOGBOOK";
async function serve(t, edit, { sample, ...options } = {}) {
  const dir = tempDir("sage-board-panels-", t), before = process.env.SAGE_WORKTREES;
  process.env.SAGE_WORKTREES = join(dir, "worktrees");
  t.after(() => { if (before === undefined) delete process.env.SAGE_WORKTREES; else process.env.SAGE_WORKTREES = before; });
  const book = writeTasksLogbook(join(dir, "logbooks"), join(dir, "worktrees"), NOW, { documents: true, ...sample });
  edit?.({ dir, book });
  const server = quietBoard({ sources: [{ id: "shared", path: join(dir, "logbooks"), label: "Shared" }], port: await boardCommandPort(), app: APP, clock: () => NOW, ...options });
  t.after(() => server.close());
  const { port } = await server.start();
  await server.ready();
  const get = async (path, options) => { const reply = await fetch(`http://127.0.0.1:${port}${path}`, options), body = await reply.text(); return { status: reply.status, body, data: reply.headers.get("content-type")?.includes("json") ? JSON.parse(body) : null }; };
  const model = async () => { let text = ""; for await (const part of (await fetch(`http://127.0.0.1:${port}/app/events`)).body.pipeThrough(new TextDecoderStream())) { text += part; const [, data] = /\nevent: model\ndata: (.*)\n/.exec(text) ?? []; if (data) return JSON.parse(data); } };
  return Object.assign(get, { server, book, model, pages: id => join(dir, "worktrees", "sample-app-abc123", "pages", id) });
}
const row = (book, table, cells) => readFileSync(join(book, `${table}.tsv`), "utf8").split("\n")[0].split("\t").map(column => cells[column] ?? "").join("\t");
const encoded = key => Buffer.from(key).toString("base64url");
const runPath = (key, id) => `/app/run/${Buffer.from(key).toString("base64url")}/${id}`;

test("F-T1679-45: a line break in the address of a guide still gives a place, so the page stays", () => {
  assert.deepEqual(opened("g.sample\nguide"), { guide: "sample\nguide", act: undefined });
});

test("F-T1679-26: one long line of marks holds up nothing: the reader goes over a text a fixed number of times", () => {
  const { replace } = String.prototype, passes = text => { let count = 0; String.prototype.replace = function (...args) { count++; return replace.apply(this, args); }; try { plainWords(text); } finally { String.prototype.replace = replace; } return count; };
  assert.equal(passes("_a*_".repeat(400)), passes("_a*_".repeat(40)));
});

test("T1645: each old address opens its new place, also one inside a saved question", () => {
  const work = open => `#work?open=${q(open)}`;
  for (const [old, place] of [
    [`#task?key=${q(T3)}`, work(T3)], [`#task?key=${q(T3)}&tab=artifacts`, work(T3)], [`#run?key=${q(T3)}&run=R5`, work(`${T3}/R5`)],
    ["#project?key=shop", "#now?p=shop"], ["#overview?project=shop", "#now?p=shop"], ["#project=shop", "#now?p=shop"],
    ["#tasks?project=shop", "#work?view=list&p=shop"], [`#tasks?project=shop&task=${q(T3)}`, `#work?view=list&p=shop&open=${q(T3)}`], [`#tasks?milestone=${q(`${BOOK}/M2`)}`, `#work?view=list&open=${q(`m.${BOOK}/M2`)}`],
    ["#tasks?project=shop&since=1", "#results?p=shop"], ["#pull-requests?project=shop", "#work?view=list&p=shop"], [`#milestone?key=${q(`${BOOK}/M2`)}`, work(`m.${BOOK}/M2`)],
    [`#question?key=${q(`${BOOK}/G4`)}`, `#needs?q=${q(`${BOOK}/G4`)}`], [`#question?key=${q(`${BOOK}/G4`)}&open=${q("T10/page.md#h-plan")}`, `#needs?q=${q(`${BOOK}/G4`)}&open=${q(`${BOOK}/T10/page.md#h-plan`)}`],
    [`#needs?q=${q(`${BOOK}/G4`)}&file=design`, `#needs?q=${q(`${BOOK}/G4`)}&open=design`], [`#needs?q=${q(`${BOOK}/G4`)}&file=${q("T10/report/R8")}`, `#needs?q=${q(`${BOOK}/G4`)}&open=${q(`${BOOK}/T10/report/R8`)}`],
  ]) {
    assert.equal(movedTo(old), place, old);
    assert.equal(movedTo(place), null, `${place} is a place of the board, so Back does not leave it again`);
  }
});

test("T1645: one address names each thing that a panel opens, over the page where the owner is", () => {
  for (const [open, expected] of [
    [T3, { task: T3, thing: null, run: null }], [`${T3}/R5`, { task: T3, thing: "R5", run: "R5" }], [`${T3}/design`, { task: T3, thing: DESIGN, run: null }],
    [`${T3}/report/R5`, { task: T3, thing: "report/R5", run: null }], [`${T3}/designs/T4/a b.md#h-one`, { task: T3, thing: "designs/T4/a b.md#h-one", run: null }],
    [`m.${BOOK}/M2`, { milestone: `${BOOK}/M2` }], [`r.${BOOK}/1.0`, { release: `${BOOK}/1.0` }],
  ]) {
    assert.deepEqual(opened(open), expected);
    for (const page of ["#now?p=shop", "#agents?p=shop", "#work?view=time", `#needs?q=${q(`${BOOK}/G4`)}`]) {
      const place = withOpen(page, open);
      assert.equal(pageOf(place).open, open);
      assert.equal(withOpen(place, null), page, "the panel closes on the page that it opened over");
    }
  }
});

test("T1645: an agent's own read gives its task's goal, its result, its files and its history; a run or a task that is not there is a plain 404", async t => {
  const get = await serve(t), { status, data } = await get(runPath(T3, "R5"));
  assert.equal(status, 200);
  assert.deepEqual([data.run.id, data.run.role, data.run.model, data.run.report], ["R5", "code-reviewer", "opus", { says: "found 2 problems", good: false }]);
  assert.match(data.result, /The limit change works and its tests pass\./);
  assert.equal((await get(runPath(T3, "R7"))).data.goal.length > 0, true, "the goal comes from the kept brief");
  assert.ok(data.log.length > 0 && data.log.every(event => event.at && event.text));
  for (const path of [runPath(T3, "R999"), runPath(`${BOOK}/T999`, "R5"), runPath(T3, "R5%2F..%2FR7"), `${runPath(T3, "R5")}?x=1`]) assert.equal((await get(path)).status, 404, path);
  assert.equal((await get(runPath(T3, "R5"), { method: "POST" })).status, 405);
  assert.equal((await get(runPath(T3, "R5"), { headers: { "sec-fetch-site": "cross-site" } })).status, 403);
});

for (const name of ["reports", "briefs", "kept", "gates"]) test(`T1631 finding 5, F-T1645-22, F-T1678-19: a ${name} folder that is a link, a file of it with a second name outside, and a logbook that becomes a link show nothing from outside the logbook`, async t => {
  const said = `STATUS done\nRESULT ${NOTE}\nGOAL ${NOTE}\n`, files = { reports: { "R5.md": said }, briefs: { "R7.md": `GOAL        ${NOTE}\n` }, kept: { "R5.json": JSON.stringify({ task: "T3", run: "R5", text: said }) }, gates: { "G4.json": JSON.stringify({ text: NOTE, message: { kind: "question", title: NOTE, blocks: [{ t: "p", text: NOTE }] } }) } }[name];
  const setUp = linked => ({ dir, book }) => {
    const outside = join(dir, "outside");
    if (name === "kept") renameSync(join(book, "reports"), join(dir, "no-reports"));
    mkdirSync(join(book, name), { recursive: true });
    for (const [file, text] of Object.entries(files)) writeFileSync(join(book, name, file), text);
    if (linked === "folder") { renameSync(join(book, name), outside); symlinkSync(outside, join(book, name)); }
    if (linked === "file") { mkdirSync(outside); for (const file of Object.keys(files)) linkSync(join(book, name, file), join(outside, file)); }
  };
  const addresses = [runPath(T3, "R5"), runPath(T3, "R7"), ...["report/R5", "brief/R7"].map(page => `/read/${encoded(T3)}/${page}`), `/app/gate/${encoded(`${BOOK}/G4`)}`];
  const showing = async linked => {
    const get = await serve(t, setUp(linked));
    if (linked === "logbook") { renameSync(get.book, `${get.book}-outside`); symlinkSync(`${get.book}-outside`, get.book); }
    const pages = await Promise.all(addresses.map(address => get(address)));
    if (linked !== "logbook") assert.ok(pages.every(({ status }) => status === 200));
    return pages.filter(({ body }) => body.includes(NOTE)).length;
  };
  assert.ok(await showing(false) > 0, "the sample file shows when its folder is in the logbook");
  for (const linked of ["folder", "file", "logbook"]) assert.equal(await showing(linked), 0, linked);
});

test("T1645: the jump box's read finds a file and an earlier agent by its words, and takes no other question", async t => {
  const get = await serve(t), found = async words => (await get(`/app/find?q=${q(words)}`)).data.places;
  assert.deepEqual((await found("retry design"))[0], { group: "Files", key: `${T3}/retry-design.md`, name: "retry-design.md", from: "Sample shared limits · sample-app" });
  assert.deepEqual((await found("R5"))[0].key, `${T3}/R5`);
  assert.deepEqual(await found("no such thing at all"), []);
  for (const query of ["", "?q=a&x=1", "?q=a&q=b", `?q=${"a".repeat(121)}`]) assert.ok((await get(`/app/find${query}`)).status >= 400, query);
  assert.equal((await get("/app/find?q=a", { headers: { "sec-fetch-site": "cross-site" } })).status, 403);
});

async function countReads(t, folder) {
  const reads = { opened: 0, listed: 0 }, { openSync, readdirSync } = fs;
  fs.openSync = (path, ...rest) => { if (String(path).includes(folder)) reads.opened++; return openSync(path, ...rest); };
  fs.readdirSync = (path, ...rest) => { if (String(path).includes(folder)) reads.listed++; return readdirSync(path, ...rest); };
  syncBuiltinESMExports();
  t.after(() => { Object.assign(fs, { openSync, readdirSync }); syncBuiltinESMExports(); });
  return () => { const now = { ...reads }; Object.assign(reads, { opened: 0, listed: 0 }); return now; };
}
test("F-T1645-13, F-T1645-20: a search opens no page file and lets a task answer first, also cold; after a change of the logbook it reads no folder again", async t => {
  const get = await serve(t, null, { sample: { many: 200 }, duringRead: () => {} }), order = [], pages = get.pages("");
  for (let task = 1000; task < 1100; task++) { mkdirSync(get.pages(`T${task}`), { recursive: true }); for (let file = 0; file < 12; file++) writeFileSync(join(get.pages(`T${task}`), `page-${file}.md`), "# Sample\n"); }
  const reads = await countReads(t, pages), ask = (name, path) => get(path).then(({ data }) => { order.push(name); return data; });
  const [found] = await Promise.all([ask("search", "/app/find?q=page"), ask("task", `/app/task/${encoded(`${BOOK}/T1100`)}`)]);
  assert.deepEqual([found.places.length, found.places[0].group, order], [9, "Files", ["task", "search"]]);
  const cold = reads();
  assert.equal(cold.opened, 0, "the check of a file stays where the file opens");
  assert.ok(cold.listed >= 100);
  const file = join(get.book, "tasks.tsv");
  writeFileSync(file, readFileSync(file, "utf8").replace("Sample ended task 7", "A changed name"));
  await get.server.probeAndWait(get.book);
  assert.equal((await get("/app/find?q=changed%20page")).data.places[0].from, "A changed name · sample-app");
  assert.deepEqual(reads(), { opened: 0, listed: 0 });
});

test("F-T1645-13: after 20 seconds a search reads the names of only the folders that changed", async t => {
  const get = await serve(t, null, { sample: { many: 40 }, duringRead: () => {} }), find = async words => (await get(`/app/find?q=${q(words)}`)).data.places.map(({ name }) => name);
  for (const task of ["T1000", "T1001"]) { mkdirSync(get.pages(task), { recursive: true }); writeFileSync(join(get.pages(task), "old.md"), "# Sample\n"); }
  assert.deepEqual(await find("old"), ["old.md", "old.md"]);
  const later = Date.now() + 21_000;
  t.mock.method(Date, "now", () => later);
  writeFileSync(join(get.pages("T1001"), "new.md"), "# Sample\n");
  const reads = await countReads(t, get.pages(""));
  assert.deepEqual(await find("new"), ["new.md"]);
  assert.deepEqual(reads(), { opened: 0, listed: 1 });
});

test("F-T1645-38: the jump box finds a design one time, and it opens with its versions side by side", async t => {
  const get = await serve(t), { data } = await get("/app/find?q=design"), designs = data.places.filter(({ key }) => key.includes("/design"));
  assert.ok(designs.length > 0 && designs.every(({ key, name, from }) => key.endsWith("/design") && name === "Design" && from), JSON.stringify(designs));
  assert.equal(new Set(designs.map(({ key }) => key)).size, designs.length);
  assert.deepEqual((await get("/app/find?q=index.html")).data.places, []);
});

test("F-T1678-21, F-T1678-26: What you got shows the new text, also after the next change of another task, when a text was changed in place in for-users or in the pages folder", async t => {
  const get = await serve(t, ({ book }) => {
    mkdirSync(join(book, "for-users"), { recursive: true });
    editTable(book, "runs", rows => [...rows, { id: "R901", task: "T21", role: "lead", round: "0", status: "done", started: NOW, ended: NOW }]);
  });
  const say = text => { writeFileSync(join(get.book, "for-users", "T20.md"), `${text}\n`); writeFileSync(join(get.pages("T21"), "R901-report.md"), `STATUS done\nRESULT ${text}\n`); };
  const rename = async name => { editTable(get.book, "tasks", rows => rows.map(row => row.id === "T1" ? { ...row, title: name } : row)); await get.server.probeAndWait(get.book); };
  const shown = async () => { const { got } = await get.model(); return ["T20", "T21"].map(id => got.find(({ key }) => key === `${BOOK}/${id}`).text); };
  mkdirSync(get.pages("T21"), { recursive: true });
  say("The first text.");
  await rename("first");
  assert.deepEqual(await shown(), ["The first text.", "The first text."]);
  say("The second text.");
  for (const name of ["second", "third"]) {
    await rename(name);
    assert.deepEqual(await shown(), ["The second text.", "The second text."], name);
  }
});

test("T1679: a word that is only in the result text of an old task finds that task, for the jump box and for the filter", async t => {
  const get = await serve(t, ({ book }) => { mkdirSync(join(book, "for-users"), { recursive: true }); writeFileSync(join(book, "for-users", "T1001.md"), "Each price shows its zeppelin.\n"); }, { sample: { many: 30 } });
  const { total, places } = (await get("/app/find?q=zeppelin")).data;
  assert.deepEqual([total, places.map(({ group, key }) => [group, key])], [1, [["What you got", `${BOOK}/T1001`]]]);
  assert.deepEqual((await get("/app/got?q=zeppelin")).data, [`${BOOK}/T1001`]);
  assert.deepEqual((await get("/app/got?q=ended%20task")).data, [], "the filter of Work has the names itself");
});


test("F-T1645-19: a change of the logbook reads again only the text of what you got that changed", async t => {
  const files = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`T${1001 + i}.md`, `Sample change ${i}.\n`]));
  const get = await serve(t, ({ book }) => { mkdirSync(join(book, "for-users"), { recursive: true }); for (const [file, text] of Object.entries(files)) writeFileSync(join(book, "for-users", file), text);
    const tasks = readFileSync(join(book, "tasks.tsv"), "utf8").split("\n").filter(line => /^T10[012]\d\t.*\tmerged\t/.test(line)).map(line => line.split("\t")[0]), at = new Date(Date.parse(NOW) - 3_600_000).toISOString();
    writeFileSync(join(book, "decisions.tsv"), readFileSync(join(book, "decisions.tsv"), "utf8").trimEnd() + "\n" + tasks.map(id => row(book, "decisions", { at, task: id, decision: "state merged", why: "sample" })).join("\n") + "\n"); }, { sample: { many: 30 }, duringRead: () => {} });
  const change = async (from, to) => { const file = join(get.book, "tasks.tsv"); writeFileSync(file, readFileSync(file, "utf8").replace(from, to)); await get.server.probeAndWait(get.book); };
  await change("Sample ended task 7", "A first name");
  await change("A first name", "A second name");
  const reads = await countReads(t, join(get.book, "for-users"));
  await change("A second name", "A third name");
  const again = reads().opened;
  assert.ok(again < 5, `only the changed task's text, not ${again}`);
  writeFileSync(join(get.book, "for-users", "new.tmp"), "Another text.\n");
  renameSync(join(get.book, "for-users", "new.tmp"), join(get.book, "for-users", "T1002.md"));
  await change("A third name", "A fourth name");
  const changed = reads().opened - again;
  assert.ok(changed > 0 && changed < 5, `only the text that changed, not ${changed}`);
});

test("F-T1645-26: each role of sage says in one line what it does; an unknown role says nothing", () => {
  const roles = readdirSync(new URL("../packages/sage-core/roles/", import.meta.url)).map(file => file.replace(".md", "")).filter(role => !["chief-of-staff", "report", "review-report"].includes(role));
  assert.ok(roles.length > 10);
  assert.deepEqual(roles.filter(role => !/^It [a-z].*\.$/.test(agentDoes(role))), []);
  assert.equal(agentDoes("code-reviewer"), "It reads the change for mistakes.");
  for (const role of ["sample-role", "toString", "__proto__", undefined]) assert.equal(agentDoes(role), null);
});

test("F-T1645-28, F-T1645-29: the full report and brief name the role as the panel does, and the result shows no Markdown marks", async t => {
  const get = await serve(t, ({ book }) => writeFileSync(join(book, "reports", "R5.md"), "STATUS done\nRESULT The **Pay** button pays once.\nFINDINGS none\n"));
  const report = (await get(`/read/${encoded(T3)}/report/R5`)).body, brief = (await get(`/read/${encoded(T3)}/brief/R7`)).body;
  assert.match(report, /<h1>Code review<\/h1>/);
  assert.match(brief, /<h1>What the builder was asked<\/h1>/);
  assert.match(report, /The <strong>Pay<\/strong> button pays once\./);
  for (const page of [report, brief]) assert.doesNotMatch(page, /code-reviewer|>implementer|· implementer/);
});

test("F-T1678-24: a result that starts with bold words shows no leftover mark", async t => {
  for (const [result, shown] of [["**PASS**. All points hold.", "All points hold."], ["**Two buttons** pay once.", "Two buttons pay once."]]) {
    const get = await serve(t, ({ book }) => writeFileSync(join(book, "reports", "R5.md"), `STATUS done\nRESULT ${result}\nFINDINGS none\n`));
    assert.equal(plainWords((await get(runPath(T3, "R5"))).data.result), shown);
    assert.doesNotMatch((await get(`/read/${encoded(T3)}/report/R5`)).body, /\*\*/);
  }
});

test("F-T1645-17, F-T1645-40: an ended agent has its chief; a report over the read limit says so", async t => {
  const get = await serve(t, ({ book }) => writeFileSync(join(book, "reports", "R5.md"), `STATUS done\nRESULT ${"long ".repeat(250_000)}\n`), { sample: { chiefCases: true } }), { run, result, reportUnread } = (await get(runPath(T3, "R5"))).data;
  assert.equal("chief" in run, true);
  assert.deepEqual([result, reportUnread], [null, "The file is over 1 MiB, so the reader does not show it."]);
});

test("T1645: the jump box shows nine places, the exact ones first, and says how many match", () => {
  const places = Array.from({ length: 12 }, (_, i) => placeOf({ group: "Tasks", key: `T${i + 1}`, name: `Sample list ${i + 1}`, from: "shop", id: `t${i + 1}`, exact: [`t${i + 1}`, `${i + 1}`] }));
  const [shown, matches] = find(places, "sample list");
  assert.deepEqual([shown.length, matches], [9, 12]);
  assert.equal(find(places, "t11")[0][0].key, "T11");
  assert.deepEqual(find(places, "nothing"), [[], 0]);
});

test("T1631 finding 12: a release shows with its milestones and its other tasks, and each task of it names it", () => {
  const overview = boardOverview(buildBoardModel([releasesSource(releasesTables())], { now: NOW })), facts = boardFacts({ answered: [], ...overview }, { now: Date.parse(NOW), clock: String });
  assert.ok(overview.releases.length > 1);
  for (const release of overview.releases) {
    const { own, total } = facts.progress(release.key);
    assert.ok(total <= own.length);
    for (const { task } of own) assert.ok(release.singles.includes(task.key) || release.milestones.includes(task.milestone.key), task.key);
    for (const key of release.singles) assert.equal(facts.releaseOf(facts.byKey.get(key).task).key, release.key);
  }
  assert.ok(overview.releases.some(release => facts.progress(release.key).own.length > 0));
  assert.equal(facts.releaseOf({ key: `${BOOK}/T999` }), null);
});

test("T1631 findings 7, 9, 11, F-T1645-46: a recorded text shows its words, with no Markdown marks and no written line break; a file pattern keeps its signs", () => {
  for (const [text, words] of [
    ["**Bold** words and `code`", "Bold words and code"], ["Refused:\\n- F-1 is open\\n- F-2 is open", "Refused:\n- F-1 is open\n- F-2 is open"], ["# A heading\ntext", "A heading\ntext"],
    ["[the page](https://example.com/a_b)", "the page"], ["snake_case_name and 2 * 3 * 4", "snake_case_name and 2 * 3 * 4"], ["", ""],
    ["Delete *.log,*.tmp in the build folder?", "Delete *.log,*.tmp in the build folder?"], ["Remove __init__ and __main__?", "Remove __init__ and __main__?"], ["Check src/*.js and lib/*.js", "Check src/*.js and lib/*.js"], ["`*.log` and `__init__`", "*.log and __init__"],
    ["__Bold words__, *one* word, _two_ and ***three***", "Bold words, one word, two and three"], ["**.env** and *\"quoted\"*", ".env and \"quoted\""],
    ...["Delete packages/**/dist and plugins/**/dist?", "Delete cache/*old and logs/*?", "Delete src/*_test.js and lib/*_test.js?", "Delete **/dist and lib/**?"].map(text => [text, text]), ["**/app/start** and `src/`", "/app/start and src/"],
  ]) assert.equal(plainWords(text), words, text);
});

test("T1631 finding 7: What you got shows the first line of a kept text without its Markdown marks", t => {
  const dir = tempDir("sage-board-got-", t);
  mkdirSync(join(dir, "for-users"));
  writeFileSync(join(dir, "for-users", "T1.md"), "- **One tap** pays, and `Undo` stays.\n");
  const got = () => gotLine(dir, null, { id: "T1", state: "merged", runs: [] });
  assert.equal(got(), "One tap pays, and Undo stays.");
  writeFileSync(join(dir, "for-users", "T1.md"), "# Release notes\n\n| Before | After |\n| --- | --- |\n| two taps | one tap |\n\nThe Pay button works with one tap.\n");
  assert.equal(got(), "The Pay button works with one tap.", "F-T1678-2: no heading and no row of a table is the news");
});
