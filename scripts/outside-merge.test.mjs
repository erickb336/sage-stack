import { gitEnv, gitRepo, tempDir } from "./test-env.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { buildBoardModel } from "../packages/sage-core/board-model.mjs";
import { boardOverview, taskPanel } from "../packages/sage-core/board-overview.mjs";
import * as claude from "../plugins/sage/skills/sage/sage.mjs";
import { tool as codex } from "../plugins/sage-codex/skills/sage/sage.mjs";
import { readerPage, readerUrl } from "../packages/sage-board/reader.mjs";
import { editTable } from "./fixtures/logbook-edit.mjs";
import { QUESTION } from "./fixtures/question-message.mjs";
import { backedSage } from "./verdict-backing.mjs";

const HEAD = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678", COMMIT = "c".repeat(40), WHEN = "2099-12-01T10:00:00Z";
const LANDED = { state: "closed", merged: WHEN, by: "sample-owner", commit: COMMIT, head: HEAD, base: "main", main: "main", changed: 1, ref: "sage/t1" };
const TABLES = ["tasks", "runs", "findings", "ledger", "gates", "decisions", "milestones"], KEPT = TABLES.filter((name) => !["tasks", "decisions"].includes(name));

function world(t, tool = claude, { remote = "https://github.com/example/sample.git" } = {}) {
  const base = tempDir("sage-t710-", t), fakes = join(base, "fakes"), calls = join(base, "gh-calls"), pulls = join(base, "pulls"), picked = join(base, "picked"), github = join(base, "github.json");
  for (const folder of [fakes, pulls, picked]) mkdirSync(folder);
  writeFileSync(github, "{}");
  writeFileSync(join(fakes, "gh"), `#!${process.execPath}
const fs = require("node:fs"), args = process.argv.slice(2), n = /\\/pulls\\/(\\d+)$/.exec(args[1] ?? "")?.[1], given = args[1] ?? "";
const at = (folder) => folder + "/" + n, file = given.startsWith("repos/{owner}/{repo}/") && fs.existsSync(at(${JSON.stringify(picked)})) ? at(${JSON.stringify(picked)}) : at(${JSON.stringify(pulls)});
const path = given.split("/").slice(3).join("/"), told = JSON.parse(fs.readFileSync(${JSON.stringify(github)}, "utf8")), known = Object.keys(told).find((start) => path.startsWith(start));
fs.appendFileSync(${JSON.stringify(calls)}, args.slice(0, 3).join(" ") + "\\n");
if (args[0] === "pr" && args[1] === "view") console.log(JSON.stringify({ body: "## What changes for users\\n\\nThe sample is faster." }));
else if (fs.existsSync(file)) console.log(fs.readFileSync(file, "utf8"));
else if (known) for (const line of [told[known]].flat()) console.log(typeof line === "string" ? line : JSON.stringify(line));
else if (path.startsWith("commits/")) console.log(JSON.stringify({ date: "2020-01-01T00:00:00Z", author: "sample-writer", committer: "sample-writer" }));
else if (path.startsWith("pulls?state=closed")) console.log("[]");
else { console.error("gh: Not Found (HTTP 404)"); process.exit(1); }
`, { mode: 0o755 });
  writeFileSync(calls, "");
  const env = { ...process.env, PATH: `${fakes}:${process.env.PATH}`, HOME: join(base, "home"), SAGE_HOME: join(base, "sage"), CLAUDE_CONFIG_DIR: join(base, "claude"), CODEX_HOME: join(base, "codex"), SAGE_WORKTREES: join(base, "worktrees"), SAGE_TEST_PIDS: "{}", SAGE_GH_READ_MS: "60000" };
  const project = gitRepo(join(base, "project"));
  if (remote) execFileSync("git", ["-C", project, "remote", "add", "origin", remote]);
  const as = backedSage(tool, project, env), dir = as("init").replace(/^\S+ /, "");
  const files = () => Object.fromEntries(TABLES.map((name) => [name, existsSync(join(dir, `${name}.tsv`)) ? readFileSync(join(dir, `${name}.tsv`), "utf8") : null]));
  const everyFile = () => Object.fromEntries(readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)).sort().map((file) => [file, readFileSync(file, "utf8")]));
  const refused = (...args) => {
    const before = everyFile();
    let message;
    try { as(...args); } catch (error) { message = error.message; }
    assert.ok(message !== undefined, `no refusal: ${args.join(" ")}`);
    assert.deepEqual(everyFile(), before, `a refusal changes nothing: ${args.join(" ")}`);
    return message;
  };
  const rows = (name) => tool.read(dir, name);
  const task = (state, more = {}, size = "small") => {
    const id = as("task", "add", "--name", tname(), "--priority", "P2", "--title", "t", "--size", size).split(" ")[0];
    editTable(dir, "tasks", (all) => all.map((row) => (row.id === id ? { ...row, state, pr: "7", ...more } : row)));
    return id;
  };
  const file = (n) => join(pulls, String(n)), pull = (n, fields = {}) => writeFileSync(file(n), JSON.stringify({ ...LANDED, ...fields }));
  const pick = (n, fields = {}) => writeFileSync(join(picked, String(n)), JSON.stringify({ ...LANDED, ...fields })), hub = (answers) => writeFileSync(github, JSON.stringify(answers));
  const history = (id, decision = "state merged") => rows("decisions").filter((d) => d.task === id && d.decision === decision).map((d) => d.why);
  const git = (...args) => execFileSync("git", ["-C", project, ...args], { encoding: "utf8", env: gitEnv }).trim();
  const commit = (file) => { writeFileSync(join(project, file), "x\n"); git("add", "."); git("commit", "-q", "-m", file); return git("rev-parse", "HEAD"); };
  const board = () => buildBoardModel([{ id: "claude", label: "claude", provider: null, config: {}, diagnostics: [], hooks: { present: false, slots: [], helpers: [], problem: null },
    projects: [{ key: "claude/sample-abc123", source: "claude", name: "sample-abc123", checkout: project, displayName: "sample", diagnostics: [], warnings: [], tables: Object.fromEntries(TABLES.map((name) => [name, rows(name)])), observations: { version: 1, records: [] } }] }]);
  const ghCalls = () => readFileSync(calls, "utf8").split("\n").filter(Boolean);
  return { env, project, dir, as, git, commit, file, files, refused, rows, task, pull, pick, hub, history, board, ghCalls, state: (id) => rows("tasks").find((row) => row.id === id).state };
}
const outside = (id, from, cycles, head = HEAD) => `Merged outside sage: PR 7 was merged on GitHub by sample-owner at ${WHEN}, as merge commit ${COMMIT} of head ${head}. ${id} was ${from}, and sage has ${cycles} for that head. Sage did not check this merge.`;
const ask = (w, id) => w.as("gate", "add", id, "--question", "Which layout?", "--options", "one|two", "--recommend", "one", "--message", QUESTION).split(" ")[0];
const others = (text, id) => text.split("\n").filter((row) => !row.startsWith(`${id}\t`));

for (const [name, tool] of [["Claude Code", claude], ["Codex", codex]]) test(`T710: ${name}: a pull request that GitHub shows as merged makes its task merged from each state, with one true history line and nothing else`, (t) => {
  const w = world(t, tool);
  w.pull(7);
  for (const from of ["framed", "designing", "awaiting-you", "briefed", "building", "reviewing", "repairing", "held", "replan", "verifying", "abandoned"]) {
    const id = w.task(from, from === "held" ? { hold: "round", keys: "F-T1-1", round: "3" } : {}), before = w.files();
    const said = w.as("task", id, "set", "state=merged"), after = w.files();
    assert.match(said, new RegExp(`^${id} merged · small .* · Merged outside sage: PR 7 was merged on GitHub by sample-owner `), from);
    assert.equal(w.state(id), "merged", from);
    assert.deepEqual(w.history(id), [outside(id, from, "0 clean cycles")], from);
    assert.equal(after.decisions.split("\n").length, before.decisions.split("\n").length + 1, `${from}: one new line in the history`);
    for (const table of KEPT) assert.equal(after[table], before[table], `${from}: ${table} stays as it was`);
    assert.deepEqual(others(after.tasks, id), others(before.tasks, id), `${from}: the other tasks stay as they were`);
    assert.equal(w.rows("tasks").find((row) => row.id === id).hold ?? "", "");
    const card = w.board().tasks.find((item) => item.id === id);
    assert.deepEqual([card.state, card.word, card.completedAt === null], ["merged", "done", false], `the board: ${from}`);
  }
  assert.match(w.as("status"), /^tasks +11 · merged 11$/m);
  assert.match(w.as("task", "T1", "set", "state=merged"), /^T1 is merged already\. Nothing changed\.$/);
});

test("T710: the line counts the clean cycles of the head that GitHub merged, not those of another head", (t) => {
  const w = world(t), other = "b".repeat(40), seen = w.task("reviewing"), late = w.task("reviewing");
  for (const id of [seen, late]) for (const kind of ["review-clean", "qa-pass"]) w.as("verdict", id, "--sha", HEAD, "--kind", kind, "--cycle", "1", "--pr", "7");
  w.pull(7);
  w.as("task", seen, "set", "state=merged");
  assert.deepEqual(w.history(seen), [outside(seen, "reviewing", "1 clean cycle")]);
  w.pull(7, { head: other });
  w.as("task", late, "set", "state=merged");
  assert.deepEqual(w.history(late), [outside(late, "reviewing", "0 clean cycles", other)]);
});

test("T710: a head that passed each of sage's checks is not a merge outside sage, also from reviewing, and its question ends; a later head on GitHub is one", (t) => {
  const w = world(t), other = "b".repeat(40), ids = ["verifying", "verifying", "reviewing"].map((state, i) => w.task(state, { branch: `sage/t${i + 1}`, pr: String(i + 7) })), gate = ask(w, ids[0]);
  for (const [i, id] of ids.entries()) for (const kind of ["checks-pass", "review-clean", "qa-pass"]) w.as("verdict", id, "--sha", HEAD, "--kind", kind, "--cycle", "1", "--pr", String(i + 7));
  for (const i of [0, 1, 2]) w.pull(i + 7, { ref: `sage/t${i + 1}` });
  assert.match(w.as("task", ids[0], "set", "state=merged"), new RegExp(` · no longer asked, and kept as not answered: ${gate} `));
  assert.deepEqual(w.history(ids[0]), [`PR 7 was merged on GitHub by sample-owner at ${WHEN}, as merge commit ${COMMIT} of head ${HEAD}. ${ids[0]} was verifying, and sage has 1 clean cycle for that head.`]);
  w.as("task", ids[2], "set", "state=merged");
  assert.match(w.history(ids[2])[0], /^PR 9 was merged on GitHub by .* was reviewing, and sage has 1 clean cycle for that head\.$/);
  w.pull(8, { ref: "sage/t2", head: other });
  w.as("task", ids[1], "set", "state=merged");
  assert.deepEqual(w.history(ids[1]), [outside(ids[1], "verifying", "0 clean cycles", other).replace("PR 7", "PR 8")]);
});

test("T710: a head that passed its checks still waits for the agent that works on the task, and a head with 1 of its 2 cycles is a merge outside sage", (t) => {
  const w = world(t), checked = (more) => {
    const id = w.task("verifying", more);
    for (const kind of ["checks-pass", "review-clean", "qa-pass"]) w.as("verdict", id, "--sha", HEAD, "--kind", kind, "--cycle", "1", "--pr", "7");
    return id;
  };
  w.pull(7);
  const busy = checked({ branch: "sage/t1" }), run = w.as("run", "add", busy, "--role", "qa").split(" ")[0];
  assert.match(w.refused("task", busy, "set", "state=merged"), new RegExp(`^${busy} stays verifying: ${run} \\(qa\\) still works on it\\. `));
  const half = checked({ branch: "sage/t2" }), gate = ask(w, half);
  editTable(w.dir, "tasks", (all) => all.map((row) => (row.id === half ? { ...row, state: "verifying", risk: "data" } : row)));
  assert.match(w.as("task", half, "set", "state=merged"), new RegExp(` · no longer asked, and kept as not answered: ${gate}`));
  assert.deepEqual(w.history(half), [outside(half, "verifying", "1 clean cycle")]);
});

test("T710: each other answer refuses with the next step, and the logbook stays as it was", (t) => {
  const w = world(t);
  for (const id of [w.task("reviewing"), w.task("abandoned")]) {
    const from = w.state(id), again = `sage task ${id} set state=merged`;
    w.pull(7, { state: "open", merged: null, by: null });
    assert.equal(w.refused("task", id, "set", "state=merged"), `${id} stays ${from}: GitHub shows PR 7 as open. Record the merge after GitHub shows it. Nothing changed.`);
    w.pull(7, { merged: null, by: null });
    assert.equal(w.refused("task", id, "set", "state=merged"), `${id} stays ${from}: GitHub shows PR 7 as closed without a merge. If another pull request brought the change in, give its number: ${again} pr=<n>. Nothing changed.`);
    w.pull(7, { base: "dev" });
    assert.equal(w.refused("task", id, "set", "state=merged"), `${id} stays ${from}: GitHub shows PR 7 as merged into dev, not into the default branch main. When another pull request brings the change into main, give its number: ${again} pr=<n>. Nothing changed.`);
    w.pull(7, { head: "short" });
    assert.match(w.refused("task", id, "set", "state=merged"), new RegExp(`^${id} stays ${from}: sage cannot read PR 7 of example/sample from GitHub \\(GitHub gave no time, merge commit or head commit of the merge of PR 7\\)\\. `));
    assert.match(w.refused("task", id, "set", "state=merged", "pr=8"), new RegExp(`^${id} stays ${from}: sage cannot read PR 8 of example/sample from GitHub \\(.*HTTP 404\\)\\)\\. Check the number \\(${again} pr=<n> sets another one\\), gh \\(gh auth status\\) and the network, then run it again: ${again} pr=8\\. Nothing changed\\.$`));
    editTable(w.dir, "tasks", (all) => all.map((row) => (row.id === id ? { ...row, pr: "" } : row)));
    assert.equal(w.refused("task", id, "set", "state=merged"), `${id} stays ${from}: it has no pull request, so GitHub cannot show its merge. Give the number in the same command: ${again} pr=<n>. Nothing changed.`);
  }
});

test("T710: a task whose writer worked in a checkout that is gone gets its record, with the cycles of the logbook", (t) => {
  const w = world(t), id = w.task("reviewing", { branch: "sage/t1" });
  for (const kind of ["review-clean", "qa-pass"]) w.as("verdict", id, "--sha", HEAD, "--kind", kind, "--cycle", "1", "--pr", "7");
  const run = w.as("run", "add", id, "--role", "implementer", "--branch", "sage/t1").split(" ")[0];
  w.as("run", "done", run, "--status", "done");
  const runs = join(w.dir, "runs.tsv"), [head, ...lines] = readFileSync(runs, "utf8").split("\n").filter(Boolean);
  writeFileSync(runs, [`${head}\tcheckout`, ...lines.map((line) => `${line}\t${line.startsWith(`${run}\t`) ? join(w.project, "..", "old") : ""}`)].join("\n") + "\n");
  assert.throws(() => claude.logbookView(w.project, w.env).cleanCycles(id, HEAD), /is not a checkout of this logbook/, "the checkout is gone");
  editTable(w.dir, "tasks", (all) => all.map((row) => (row.id === id ? { ...row, state: "abandoned" } : row)));
  w.pull(7);
  w.as("task", id, "set", "state=merged");
  assert.deepEqual([w.state(id), w.history(id).at(-1)], ["merged", outside(id, "abandoned", "1 clean cycle")]);
});

test("T710: a task with no pull request gets it in the same command, in either order", (t) => {
  const w = world(t);
  for (const changes of [["pr=7", "state=merged"], ["state=merged", "pr=7"]]) {
    const id = w.task("abandoned", { pr: "" });
    w.pull(7, { ref: `sage/${id.toLowerCase()}-words` });
    w.as("task", id, "set", ...changes);
    assert.deepEqual([w.state(id), w.rows("tasks").find((row) => row.id === id).pr, w.history(id)], ["merged", "7", [outside(id, "abandoned", "0 clean cycles")]]);
  }
});

test("T710: an agent that still works on the task refuses the record and is named; after its end the record passes", (t) => {
  const w = world(t), id = w.task("reviewing");
  w.pull(7);
  const run = w.as("run", "add", id, "--role", "code-reviewer").split(" ")[0];
  assert.equal(w.refused("task", id, "set", "state=merged"), `${id} stays reviewing: ${run} (code-reviewer) still works on it. Wait for the end of that run, then run it again: sage task ${id} set state=merged. Nothing changed.`);
  w.as("run", "done", run, "--status", "failed", "--why", "stopped");
  w.as("task", id, "set", "state=merged");
  assert.equal(w.state(id), "merged");
});

test("T710: an open wait does not refuse the record, and a task that waits for this one may start", (t) => {
  const w = world(t), first = w.task("briefed"), id = w.task("briefed", { waits: first }), next = w.task("briefed", { waits: id });
  w.pull(7);
  assert.match(w.refused("task", next, "set", "state=building"), new RegExp(`^${next} waits for ${id} `));
  w.as("task", id, "set", "state=merged");
  assert.match(w.as("task", next, "set", "state=building"), new RegExp(`^${next} building `));
});

test("T710: the task's open question asks nobody after the record and stays not answered; a question that comes later asks", (t) => {
  const w = world(t), id = w.task("held", { hold: "" }), gate = ask(w, id), needs = () => boardOverview(w.board()).needs.map((need) => need.gate);
  w.pull(7);
  assert.deepEqual(needs(), [gate]);
  assert.match(w.as("status"), new RegExp(`^gates +1 open · ${gate} `, "m"));
  const before = w.files().gates;
  assert.match(w.as("task", id, "set", "state=merged"), new RegExp(` · no longer asked, and kept as not answered: ${gate}`));
  assert.equal(w.files().gates, before);
  assert.deepEqual(needs(), []);
  assert.match(w.as("status"), /^gates +0 open$/m);
  assert.deepEqual(claude.ownGates(w.project, {}, w.env).open, []);
  assert.deepEqual(taskPanel(w.board(), `claude/sample-abc123/${id}`).decisions.map(({ id, answer, pending, waits }) => ({ id, answer, pending, waits })), [{ id: gate, answer: null, pending: null, waits: false }]);
  const page = (gateId) => readerPage({ model: w.board(), configured: [], url: readerUrl(`claude/sample-abc123/${id}`, "question", gateId), origin: "http://127.0.0.1:5000", render: String }).rest;
  assert.match(page(gate), /Not answered, and no longer asked\./);
  assert.doesNotMatch(page(gate), /Answer on the board/);
  const later = ask(w, id);
  editTable(w.dir, "gates", (all) => all.map((row) => (row.id === later ? { ...row, at: "2099-01-01T00:00:00Z" } : row)));
  assert.deepEqual(needs(), [later]);
  assert.match(page(later), /Answer on the board/);
});

test("T710: the open findings stay open, and the answer names them with the command that moves one, which then works", (t) => {
  const w = world(t), id = w.task("reviewing"), into = w.task("briefed", { pr: "" });
  const add = (severity) => w.as("finding", "add", id, "--source", "checks", "--severity", severity, "--summary", `a ${severity} problem`).split(" ")[0];
  const [medium, high] = [add("medium"), add("high"), add("low")];
  editTable(w.dir, "tasks", (all) => all.map((row) => (row.id === id ? { ...row, state: "repairing", round: "1", keys: `${medium},${high}` } : row)));
  w.pull(7);
  const before = w.files().findings, said = w.as("task", id, "set", "state=merged");
  assert.ok(said.includes(` · still open: ${medium} (medium), ${high} (high). Move a medium one into another task: sage finding move ${id} ${medium} --into <T>. A high one does not move: frame its fix as a new task`), said);
  assert.equal(w.files().findings, before);
  assert.match(w.as("finding", "move", id, medium, "--into", into), new RegExp(`^${medium} moved to ${into} `));
});

test("T710: from verified and pr-ready the move is as before when GitHub shows no merge, also with the task's own number, an empty one or a met wait", (t) => {
  const w = world(t), met = w.task("merged");
  w.pull(7, { state: "open", merged: null });
  for (const from of ["verified", "pr-ready"]) for (const [more, pr, waits] of [[[]], [["pr=7"]], [["pr="], ""], [[], "7", met]]) {
    const id = w.task(from, waits ? { waits } : {}), before = w.files(), row = w.rows("tasks").find((r) => r.id === id);
    w.as("task", id, "set", "state=merged", ...more);
    assert.deepEqual([w.state(id), w.history(id)], ["merged", ["task set"]]);
    const after = w.files(), added = w.rows("decisions").slice(before.decisions.split("\n").filter(Boolean).length - 1);
    assert.deepEqual(w.rows("tasks").find((r) => r.id === id), { ...row, state: "merged", pr: pr ?? "7" }, `${from} ${more}`);
    assert.deepEqual(added.map((d) => [d.task, d.decision, d.why]), [[id, "state merged", "task set"], ...(pr === "" ? [[id, "PR 7 → none", "task set"]] : [])]);
    assert.deepEqual([others(after.tasks, id), ...KEPT.map((name) => after[name])], [others(before.tasks, id), ...KEPT.map((name) => before[name])]);
  }
});

test("T710: a project with no GitHub remote asks GitHub nothing, and an investigation keeps its own end", (t) => {
  const plain = world(t, claude, { remote: null }), id = plain.task("abandoned");
  assert.equal(plain.refused("task", id, "set", "state=merged"), `${id} is abandoned, and an ended task does not move. Nothing changed.`);
  const w = world(t), look = w.task("verifying", { pr: "" }, "investigate");
  assert.match(w.refused("task", look, "set", "state=merged"), /has no build block, so it ends at concluded/);
  assert.deepEqual([...plain.ghCalls(), ...w.ghCalls()], []);
});

test("T710: the merge check of a pull request that is merged already names the command, and does not change its decision", (t) => {
  const w = world(t), id = w.task("reviewing", { branch: "sage/t1" });
  const check = () => { try { return ["ok", w.as("merge-check", "--sha", HEAD, "--pr", "7")]; } catch (error) { return ["no", error.message]; } };
  const names = `GitHub shows PR 7 as merged into main already. Record that in the logbook: sage task ${id} set state=merged.`;
  w.pull(7, { state: "open", merged: null });
  const [open, openText] = check();
  assert.doesNotMatch(openText, /already/);
  w.pull(7);
  assert.deepEqual(check(), [open, `${openText} ${names}`]);
  w.as("task", id, "set", "state=merged");
  assert.doesNotMatch(check()[1], /merged into main already/, "the logbook has it now");
  w.pull(9);
  let none;
  try { w.as("merge-check", "--sha", HEAD, "--pr", "9"); } catch (error) { none = error.message; }
  assert.match(none, /GitHub shows PR 9 as merged into main already\. Record that in the logbook: sage task <T> set state=merged pr=9\.$/);
});

test("T710: a record that stopped after its history line ends with one line, and asks its question until then", (t) => {
  const w = world(t), id = w.task("held", { hold: "" }), gate = ask(w, id), before = w.files().tasks;
  w.pull(7);
  w.as("task", id, "set", "state=merged");
  writeFileSync(join(w.dir, "tasks.tsv"), before);
  assert.deepEqual(boardOverview(w.board()).needs.map((need) => need.gate), [gate]);
  w.as("task", id, "set", "state=merged");
  assert.deepEqual([w.state(id), w.history(id).length], ["merged", 1]);
  w.as("task", id, "set", "state=abandoned", "--why", "the wrong pull request");
  w.pull(8);
  w.as("task", id, "set", "state=merged", "pr=8");
  assert.match(w.history(id)[1], /^Merged outside sage: PR 8 was merged on GitHub .* was abandoned, /, "a later record has its own line");
});

for (const [name, tool] of [["Claude Code", claude], ["Codex", codex]]) test(`T1666: ${name}: the number of another task's merged pull request refuses once, with its branch and its task; with a reason it passes, and the history keeps the reason`, (t) => {
  const w = world(t, tool), id = w.task("reviewing"), other = w.task("reviewing", { pr: "8", branch: "sage/t2" });
  w.pull(7, { state: "open", merged: null });
  w.pull(8, { ref: "sage/t2" });
  assert.equal(w.refused("task", id, "set", "state=merged", "pr=8"), `${id} stays reviewing: PR 8 comes from the branch sage/t2, which is not a branch of ${id}, and it is the pull request of ${other}. Check the number. If it is right, say why: sage task ${id} set state=merged pr=8 --why "<how this pull request brought the change of ${id} in>". Nothing changed.`);
  assert.match(w.refused("task", id, "set", "state=merged", "pr=8", "branch=sage/t2"), /which is not a branch of T1/, "a branch of the same command is no proof");
  assert.match(w.refused("task", id, "set", "state=merged", "pr=7", "--why", "x"), /GitHub shows PR 7 as open/);
  w.as("task", id, "set", "state=merged", "pr=8", "--why", "one pull request for both tasks");
  assert.deepEqual([w.state(id), w.history(id)], ["merged", [`${outside(id, "reviewing", "0 clean cycles").replace("PR 7", "PR 8")} The branch sage/t2 is not a branch of ${id}. Why PR 8 counts for ${id}: one pull request for both tasks`]]);
  assert.equal(w.state(other), "reviewing");
});

test("T1666: the number that the task has, its own branch and the branch that it shares need no reason, and refuse one", (t) => {
  const w = world(t);
  for (const [more, ref, pr] of [[{}, "someone/readme", "7"], [{ pr: "" }, "tool/T2-short-name", "8"], [{ branch: "sage/t9" }, "sage/t9", "8"]]) {
    const id = w.task("building", more);
    w.pull(pr, { ref });
    assert.match(w.refused("task", id, "set", "state=merged", `pr=${pr}`, "--why", "x"), /^--why gives the reason of .* of a merge record whose pull request comes from no branch of the task, /);
    w.as("task", id, "set", "state=merged", `pr=${pr}`);
    assert.equal(w.state(id), "merged", ref);
  }
  const near = w.task("building", { pr: "" });
  w.pull(9, { ref: `sage/${near.toLowerCase()}0` });
  assert.match(w.refused("task", near, "set", "state=merged", "pr=9"), /which is not a branch of T4\. Check the number/, "T40 is another task");
});

test("T1666: a held task records a true merge in one command, with no number before or with another one; each other pr= still waits for the hold", (t) => {
  const w = world(t);
  for (const pr of ["", "7"]) {
    const id = w.task("held", { hold: "round", pr }), ref = `sage/${id.toLowerCase()}`;
    w.pull(8, { ref, state: "open", merged: null });
    assert.match(w.refused("task", id, "set", "state=merged", "pr=8"), new RegExp(`^${id} stays held: GitHub shows PR 8 as open\\. `));
    w.pull(8, { ref });
    assert.match(w.refused("task", id, "set", "pr=8"), new RegExp(`^${id} is held, so it takes no pr=`));
    w.as("task", id, "set", "state=merged", "pr=8");
    const { state, pr: now, hold } = w.rows("tasks").find((row) => row.id === id);
    assert.deepEqual([state, now, hold, w.history(id)], ["merged", "8", "", [outside(id, "held", "0 clean cycles").replace("PR 7", "PR 8")]]);
  }
});

for (const kind of ["docs-only", "carried"]) for (const how of ["a merge commit", "a squash", "a fast-forward"]) for (const fetched of [true, false]) test(`T1666: a ${kind} head that passed keeps its true line after ${how} that the checkout ${fetched ? "has" : "does not have"}`, (t) => {
  const w = world(t), id = w.task("verifying", { branch: "sage/t1" });
  w.commit("base.mjs");
  w.git("update-ref", "refs/remotes/origin/main", "HEAD");
  w.git("switch", "-q", "-c", "sage/t1");
  let head = w.commit(kind === "docs-only" ? "README.md" : "app.mjs");
  const reviewed = head;
  if (kind === "carried") {
    w.git("switch", "-q", "main");
    w.commit("other.mjs");
    w.git("update-ref", "refs/remotes/origin/main", "HEAD");
    w.git("switch", "-q", "sage/t1");
    w.git("merge", "-q", "--no-ff", "-m", "main", "main");
    head = w.git("rev-parse", "HEAD");
    for (const clean of ["review-clean", "qa-pass"]) w.as("verdict", id, "--sha", reviewed, "--kind", clean, "--cycle", "1", "--pr", "7");
  }
  w.as("verdict", id, "--sha", head, "--kind", "checks-pass", "--cycle", "1", "--pr", "7");
  w.pull(7, { state: "open", merged: null, head });
  assert.match(w.as("merge-check", "--sha", head), /^T1 may merge/, kind);
  w.git("switch", "-q", "main");
  if (how === "a squash") { w.git("merge", "-q", "--squash", "sage/t1"); w.git("commit", "-q", "-m", "squash"); }
  else w.git("merge", "-q", ...(how === "a fast-forward" ? ["--ff-only"] : ["--no-ff", "-m", "merge"]), "sage/t1");
  const commit = fetched ? w.git("rev-parse", "HEAD") : COMMIT;
  if (fetched) { w.commit("later.mjs"); w.git("update-ref", "refs/remotes/origin/main", "HEAD"); }
  w.pull(7, { head, commit });
  w.as("task", id, "set", "state=merged");
  if (how === "a fast-forward" && fetched) assert.match(w.history(id)[0], /^Merged outside sage: .* 0 clean cycles for that head\. Sage did not check this merge\.$/, "no commit shows the main before a fast-forward");
  else assert.deepEqual(w.history(id), [`PR 7 was merged on GitHub by sample-owner at ${WHEN}, as merge commit ${commit} of head ${head}. ${id} was verifying, and ${kind === "docs-only" ? "its route needs no review of that head" : "sage has 1 clean cycle for that head"}.`], kind);
  if (how === "a fast-forward") return;
  editTable(w.dir, "tasks", (all) => all.map((row) => ({ ...row, state: "verified" })));
  w.as("task", id, "set", "state=merged");
  assert.match(w.history(id).at(-1), new RegExp(`^Sage checked this merge: PR 7 .* ${id} was verified, and `), "the usual record of sage's own merge");
});

test("T1666: a new number on a merged task goes through the same checks, and ends no question; the same number changes nothing", (t) => {
  const w = world(t), id = w.task("verified"), gate = ask(w, id), needs = () => boardOverview(w.board()).needs.map((need) => need.gate);
  w.as("task", id, "set", "state=merged");
  assert.deepEqual([w.history(id), needs()], [["task set"], [gate]], "a merge by sage that GitHub cannot show ends no question");
  for (const changes of [["state=merged", "pr=8"], ["pr=8"]]) {
    w.pull(8, { state: "open", merged: null });
    assert.match(w.refused("task", id, "set", ...changes), /^T1 stays merged: GitHub shows PR 8 as open\. /);
    w.pull(8, { ref: "sage/t2" });
    assert.match(w.refused("task", id, "set", ...changes), /^T1 stays merged: PR 8 comes from the branch sage\/t2, which is not a branch of T1\. /);
  }
  w.pull(8);
  w.as("task", id, "set", "state=merged", "pr=8");
  assert.deepEqual([w.rows("tasks")[0].pr, w.history(id), w.history(id, "PR 7 → 8")], ["8", ["task set"], [outside(id, "merged", "0 clean cycles").replace("PR 7", "PR 8")]]);
  assert.deepEqual(needs(), [gate]);
  const calls = w.ghCalls().length;
  assert.match(w.as("task", id, "set", "state=merged", "pr=8"), /^T1 is merged already\. Nothing changed\.$/);
  assert.equal(w.ghCalls().length, calls);
});

for (const [name, tool] of [["Claude Code", claude], ["Codex", codex]]) for (const from of ["verified", "pr-ready"]) {
  test(`T1666: ${name}: a ${from} task takes a new number only as the record of a merge that GitHub shows`, (t) => {
    const w = world(t, tool), id = w.task(from), other = w.task("reviewing", { pr: "8", branch: "sage/t2" }), foreign = ["task", id, "set", "state=merged", "pr=8"];
    w.pull(8, { ref: "sage/t2", state: "open", merged: null });
    assert.equal(w.refused(...foreign), `${id} stays ${from}: GitHub shows PR 8 as open. Record the merge after GitHub shows it. Nothing changed.`);
    w.pull(8, { ref: "sage/t2" });
    assert.equal(w.refused(...foreign), `${id} stays ${from}: PR 8 comes from the branch sage/t2, which is not a branch of ${id}, and it is the pull request of ${other}. Check the number. If it is right, say why: sage task ${id} set state=merged pr=8 --why "<how this pull request brought the change of ${id} in>". Nothing changed.`);
    w.as(...foreign, "--why", "one pull request for both tasks");
    assert.deepEqual([w.state(id), w.state(other), w.history(id)], ["merged", "reviewing", [`${outside(id, from, "0 clean cycles").replace("PR 7", "PR 8")} The branch sage/t2 is not a branch of ${id}. Why PR 8 counts for ${id}: one pull request for both tasks`]]);
  });

  test(`T1666: ${name}: a ${from} task with an unmet wait takes the record of a true merge, and no other move to merged`, (t) => {
    const w = world(t, tool), waits = w.task("briefed", { pr: "" }), id = w.task(from, { waits });
    w.pull(7, { state: "open", merged: null });
    assert.equal(w.refused("task", id, "set", "state=merged"), `${id} stays ${from}: GitHub shows PR 7 as open. Record the merge after GitHub shows it. Nothing changed.`);
    w.pull(7);
    w.as("task", id, "set", "state=merged");
    assert.deepEqual([w.state(id), w.history(id)], ["merged", [outside(id, from, "0 clean cycles")]]);
    const plain = world(t, tool, { remote: null }), first = plain.task("briefed", { pr: "" }), next = plain.task(from, { waits: first });
    assert.equal(plain.refused("task", next, "set", "state=merged"), `${next} waits for ${first} (briefed), so it takes no move to merged: it moves to merged after each of them is merged or concluded.`);
  });
}

test("T1666: the command that a refusal says to run again keeps the number and the reason, as one word for a shell", (t) => {
  const w = world(t), why = "it's one pull request; both tasks";
  for (const [from, set] of [["reviewing", ["state=merged", "pr=8"]], ["pr-ready", ["pr=8", "state=merged"]], ["merged", ["state=merged", "pr=8"]]]) {
    const id = w.task(from), given = ["task", id, "set", ...set, "--why", why], again = `then run it again: sage task ${id} set ${set.join(" ")} --why 'it'\\''s one pull request; both tasks'. Nothing changed.`;
    const run = w.as("run", "add", id, "--role", "qa").split(" ")[0];
    assert.ok(w.refused(...given).endsWith(again), "a failed read of GitHub");
    w.pull(8, { ref: "someone/readme" });
    assert.equal(w.refused(...given), `${id} stays ${from}: ${run} (qa) still works on it. Wait for the end of that run, ${again}`);
    w.as("run", "done", run, "--status", "failed", "--why", "stopped");
    w.as(...given);
    assert.deepEqual([w.state(id), w.rows("tasks").find((row) => row.id === id).pr], ["merged", "8"], from);
    rmSync(w.file(8));
  }
});

for (const [has, adds, passed] of [[true, false, false], [true, false, true], [false, true, false]]) for (const fetched of [true, false]) test(`T1666: the record needs the lint that the merge check needs just before the merge: main ${has ? "has" : "gets"} the rules, ${passed ? "lint passed" : "no lint"}, ${fetched ? "main fetched" : "main not fetched"}`, (t) => {
  const w = world(t), id = w.task("verifying", { branch: "sage/t1" });
  w.commit(has ? "sgconfig.yml" : "base.mjs");
  w.git("update-ref", "refs/remotes/origin/main", "HEAD");
  w.git("switch", "-q", "-c", "sage/t1");
  const head = w.commit(adds ? "sgconfig.yml" : "app.mjs");
  for (const kind of ["review-clean", "qa-pass", "checks-pass"]) w.as("verdict", id, "--sha", head, "--kind", kind, "--cycle", "1", "--pr", "7");
  if (passed) editTable(w.dir, "ledger", (all) => [...all, { ...all.at(-1), kind: "lint-pass" }]);
  w.pull(7, { state: "open", merged: null, head });
  let check;
  try { check = w.as("merge-check", "--sha", head); } catch (error) { check = error.message; }
  assert.match(check, has && !passed ? /no lint-pass on this SHA/ : /^T1 may merge/);
  w.git("switch", "-q", "main");
  w.git("merge", "-q", "--no-ff", "-m", "merge", "sage/t1");
  const commit = fetched ? w.git("rev-parse", "HEAD") : COMMIT;
  if (fetched) w.git("update-ref", "refs/remotes/origin/main", "HEAD");
  w.pull(7, { head, commit });
  w.as("task", id, "set", "state=merged");
  const line = outside(id, "verifying", "1 clean cycle", head).replace(COMMIT, commit);
  assert.deepEqual(w.history(id), [has && !passed ? line : line.replace("Merged outside sage: ", "").replace(" Sage did not check this merge.", "")]);
});

test("T1666: after a record, a breakdown, a takeover and the question of another task still ask", (t) => {
  const w = world(t), id = w.task("framed", { pr: "" }), other = w.task("framed", { pr: "" }), needs = () => [boardOverview(w.board()).needs.map((need) => need.gate).sort(), claude.ownGates(w.project, {}, w.env).open.map((gate) => gate.id ?? gate).sort()];
  w.as("milestone", "propose", "--name", "Sample shop", "--goal", "A goal", "--pilot", id, "--tasks", other);
  const breakdown = w.rows("gates")[0].id, mine = ask(w, id), theirs = ask(w, other), file = join(w.dir, "gates.tsv"), [head, ...lines] = readFileSync(file, "utf8").split("\n").filter(Boolean), columns = head.split("\t");
  const takeover = { ...w.rows("gates")[0], id: "G9", kind: "replace", question: "Hand the task over?", options: "approve|decline", recommendation: "approve" }, wide = columns.includes("kind") ? columns : [...columns, "kind"];
  writeFileSync(file, [wide.join("\t"), ...lines.map((line) => line + "\t".repeat(wide.length - columns.length)), wide.map((column) => takeover[column] ?? "").join("\t")].join("\n") + "\n");
  assert.deepEqual(needs(), [[breakdown, mine, theirs, "G9"], [breakdown, mine, theirs, "G9"]]);
  w.pull(7);
  assert.match(w.as("task", id, "set", "state=merged", "pr=7"), new RegExp(` · no longer asked, and kept as not answered: ${mine} · kept `));
  assert.deepEqual(needs(), [[breakdown, theirs, "G9"], [breakdown, theirs, "G9"]]);
});

test("T1666: the record of one task ends no question of another task that sage merged itself", (t) => {
  const w = world(t), id = w.task("reviewing"), other = w.task("verified", { pr: "8" }), mine = ask(w, id), theirs = ask(w, other);
  w.as("task", other, "set", "state=merged");
  w.pull(7);
  assert.match(w.as("task", id, "set", "state=merged"), new RegExp(` · no longer asked, and kept as not answered: ${mine}(?! *,)`));
  assert.deepEqual([w.state(other), w.history(other)], ["merged", ["task set"]]);
  assert.deepEqual([boardOverview(w.board()).needs.map((need) => need.gate), claude.ownGates(w.project, {}, w.env).open.map((gate) => gate.id ?? gate)], [[theirs], [theirs]]);
});

for (const [name, tool] of [["Claude Code", claude], ["Codex", codex]]) test(`T1673: ${name}: with an upstream remote, only a merged pull request of origin makes the task merged, in the record and in the text of the merge check`, (t) => {
  const w = world(t, tool), id = w.task("reviewing", { branch: "sage/t1" });
  w.git("remote", "add", "upstream", "https://github.com/parent-sample/app.git");
  const check = () => { try { return w.as("merge-check", "--sha", HEAD, "--pr", "7"); } catch (error) { return error.message; } };
  w.pull(7, { state: "open", merged: null });
  w.pick(7, { by: "stranger" });
  assert.doesNotMatch(check(), /merged into main already/);
  assert.equal(w.refused("task", id, "set", "state=merged"), `${id} stays reviewing: GitHub shows PR 7 as open. Record the merge after GitHub shows it. Nothing changed.`);
  w.pull(7);
  w.pick(7, { state: "open", merged: null });
  assert.match(check(), new RegExp(`GitHub shows PR 7 as merged into main already\\. Record that in the logbook: sage task ${id} set state=merged\\.$`));
  w.as("task", id, "set", "state=merged");
  assert.deepEqual([w.state(id), w.history(id)], ["merged", [outside(id, "reviewing", "0 clean cycles")]]);
});

test("T1673: a pull request that sage checked for another task is still one that it did not check for this task", (t) => {
  const w = world(t), id = w.task("reviewing", { pr: "" }), other = w.task("verifying", { pr: "8", branch: "sage/t2" });
  for (const kind of PASSED) w.as("verdict", other, "--sha", HEAD, "--kind", kind, "--cycle", "1", "--pr", "8");
  w.pull(8, { ref: "sage/t2" });
  w.as("task", id, "set", "state=merged", "pr=8", "--why", "one pull request for both tasks");
  assert.match(w.history(id)[0], /^Merged outside sage: PR 8 .* 0 clean cycles for that head\. Sage did not check this merge\. The branch /);
  w.pull(8, { ref: "sage/t2", merged: MERGED_AT });
  w.as("task", other, "set", "state=merged");
  assert.match(w.history(other)[0], /^Merged outside sage: PR 8 .* 1 clean cycle for that head\. Sage did not check this merge\.$/, "its verdicts came after the merge");
});

const PASSED = ["checks-pass", "review-clean", "qa-pass"], MERGED_AT = "2026-06-01T10:00:00Z", EARLIER = "2026-06-01T09:00:00Z", LATER = "2026-06-01T11:00:00Z";
function clean(w, more = {}) {
  const id = w.task("verifying", { branch: "sage/t1", ...more });
  for (const kind of PASSED) w.as("verdict", id, "--sha", HEAD, "--kind", kind, "--cycle", "1", "--pr", "7");
  for (const table of ["ledger", "runs", "decisions"]) editTable(w.dir, table, (all) => all.map((row) => (row.task === id ? { ...row, ...Object.fromEntries(["at", "started", "ended"].filter((column) => row[column]).map((column) => [column, EARLIER])) } : row)));
  w.pull(7, { merged: MERGED_AT });
  return id;
}
const finding = (w, id, severity) => w.as("finding", "add", id, "--source", "checks", "--severity", severity, "--summary", "a problem").split(" ")[0];
function ownerSaid(w, id, ...notes) {
  const file = join(w.dir, "decisions.tsv"), [head, ...lines] = readFileSync(file, "utf8").split("\n").filter(Boolean), columns = [...head.split("\t"), "handover"];
  const said = ([at, owner]) => columns.map((column) => ({ at, task: id, decision: "the new prices", why: "the owner said so", handover: JSON.stringify({ owner }) })[column] ?? "").join("\t");
  writeFileSync(file, [columns.join("\t"), ...lines.map((line) => `${line}\t`), ...notes.map(said)].join("\n") + "\n");
}
const SINCE = {
  "the verdicts": {
    "nothing: all is on record before the merge": [() => {}, true],
    "the verdicts came after the merge": [(w, id) => editTable(w.dir, "ledger", (all) => all.map((r) => (r.task === id ? { ...r, at: LATER } : r))), false],
    "the last verdict has the time of the merge": [(w) => editTable(w.dir, "ledger", (all) => all.map((r, i) => (i === all.length - 1 ? { ...r, at: MERGED_AT } : r))), false],
    "a verdict has no time": [(w) => editTable(w.dir, "ledger", (all) => all.map((r, i) => (i ? r : { ...r, at: "" }))), false],
  },
  "the reviews and QA": {
    "a review ended after the merge": [(w) => editTable(w.dir, "runs", (all) => all.map((r, i) => (i ? r : { ...r, ended: LATER }))), false],
    "a review started after the merge": [(w, id) => w.as("run", "done", w.as("run", "add", id, "--role", "qa").split(" ")[0], "--status", "done"), true],
  },
  "the findings": {
    "a low finding was dismissed after the merge": [(w, id) => w.as("finding", "triage", id, finding(w, id, "low"), "dismiss", "--reason", "polish"), true],
    "a low finding moved to a follow-up task after the merge": [(w, id) => w.as("finding", "move", id, finding(w, id, "low"), "--to", "Polish the sample"), true],
    "a medium finding moved to a follow-up task after the merge": [(w, id) => w.as("finding", "move", id, finding(w, id, "medium"), "--to", "Repair the sample"), false],
    "a medium finding became low after the merge": [(w, id) => w.as("finding", "add", id, "--key", finding(w, id, "medium"), "--source", "checks", "--severity", "low", "--summary", "a problem"), false],
    "a finding was dismissed after the merge": [(w, id) => { const key = w.as("finding", "add", id, "--source", "checks", "--severity", "medium", "--summary", "a problem").split(" ")[0]; w.as("finding", "triage", id, key, "dismiss", "--reason", "not a problem"); }, false],
  },
  "the waits for other tasks": {
    "the task waits for an open task": [(w, id) => { const on = w.task("briefed", { pr: "" }); editTable(w.dir, "tasks", (all) => all.map((r) => (r.id === id ? { ...r, waits: on } : r))); }, false],
    "the task that it waits for was done after the merge": [(w, id) => { const on = w.task("verified", { pr: "" }); w.as("task", on, "set", "state=merged"); editTable(w.dir, "tasks", (all) => all.map((r) => (r.id === id ? { ...r, waits: on } : r))); }, false],
    "the task that it waits for was done before the merge": [(w, id) => { const on = w.task("verified", { pr: "" }); w.as("task", on, "set", "state=merged"); editTable(w.dir, "decisions", (all) => all.map((r) => ({ ...r, at: EARLIER }))); editTable(w.dir, "tasks", (all) => all.map((r) => (r.id === id ? { ...r, waits: on } : r))); }, true],
    "its wait was cleared after the merge": [(w, id) => { const on = w.task("briefed", { pr: "" }); w.as("task", id, "set", `waits=${on}`); editTable(w.dir, "decisions", (all) => all.map((r) => ({ ...r, at: EARLIER }))); w.as("task", id, "set", "waits="); }, false],
  },
  "the wait of the owner and the notes": {
    "the owner's wait ended after the merge": [(w, id) => ownerSaid(w, id, [EARLIER, "yes"], [LATER, "done"]), false],
    "a note of the task's chief after the merge": [(w, id) => w.as("log", id, "next: the record", "--why", "the plan"), true],
  },
  "the other merges into main": {
    "another merge changed the same file before it": [(w) => w.hub({ "pulls?state=closed": [[{ number: 6, merged: EARLIER, updated: EARLIER, sha: null }]], "pulls/7/files": "\"app.mjs\"", "pulls/6/files": "\"app.mjs\"" }), false],
    "another merge changed the same file after it": [(w) => w.hub({ "pulls?state=closed": [[{ number: 8, merged: LATER, updated: LATER, sha: null }]], "pulls/7/files": "\"app.mjs\"", "pulls/8/files": "\"app.mjs\"" }), true],
  },
  "the approval of a teammate": {
    ...Object.fromEntries([["before", EARLIER, true], ["after", LATER, false], ["at the time of", MERGED_AT, false]].map(([when, at, passes]) => [`a teammate approved ${when} the merge`, [(w) => {
      writeFileSync(join(w.dir, "config.json"), JSON.stringify({ team_review: true }));
      w.hub({ "pulls/7/reviews": { login: "sample-mate", state: "APPROVED", commit: HEAD, at }, activity: [[{ after: HEAD, actor: "sample-writer" }]], collaborators: { permission: "write", role_name: "write" } });
    }, passes]])),
  },
};
for (const [topic, cases] of Object.entries(SINCE)) test(`T1673: the record says that sage did not check the merge, unless the merge check passed on what was on record before it: ${topic}`, (t) => {
  for (const [what, [change, passes]] of Object.entries(cases)) {
    const w = world(t), id = clean(w);
    change(w, id);
    w.as("task", id, "set", "state=merged");
    assert.match(w.history(id).at(-1), passes ? /^PR 7 was merged on GitHub by sample-owner .* was verifying, and sage has 1 clean cycle for that head\.$/ : /^Merged outside sage: PR 7 .* for that head\. Sage did not check this merge\.$/, what);
  }
});

for (const [name, tool] of [["Claude Code", claude], ["Codex", codex]]) for (const from of ["verified", "pr-ready"]) test(`T1673: ${name}: the record of a ${from} task says if sage checked the merge, and claims nothing when GitHub cannot tell`, (t) => {
  const record = (change = () => {}) => {
    const w = world(t, tool), id = clean(w), gate = ask(w, id);
    editTable(w.dir, "tasks", (all) => all.map((row) => ({ ...row, state: from })));
    change(w, id);
    w.as("task", id, "set", "state=merged");
    assert.equal(w.state(id), "merged");
    return { line: w.history(id).join(), asks: boardOverview(w.board()).needs.map((need) => need.gate).includes(gate) };
  };
  const text = (cycles, head = HEAD) => `PR 7 was merged on GitHub by sample-owner at ${MERGED_AT}, as merge commit ${COMMIT} of head ${head}. T1 was ${from}, and sage has ${cycles} for that head.`;
  const unchecked = (cycles, head) => ({ line: `Merged outside sage: ${text(cycles, head)} Sage did not check this merge.`, asks: false });
  assert.deepEqual(record(), { line: `Sage checked this merge: ${text("1 clean cycle")}`, asks: true });
  assert.deepEqual(record((w) => w.pull(7, { merged: MERGED_AT, base: "develop" })), { line: `Sage checked this merge: ${text("1 clean cycle")}`, asks: true }, "a project that merges into another branch");
  assert.deepEqual(record((w, id) => finding(w, id, "medium")), unchecked("1 clean cycle"));
  assert.deepEqual(record((w) => w.pull(7, { merged: MERGED_AT, head: "b".repeat(40) })), unchecked("0 clean cycles", "b".repeat(40)));
  assert.deepEqual(record((w, id) => ownerSaid(w, id, [EARLIER, "yes"])), unchecked("1 clean cycle"), "the owner's wait is open");
  for (const [what, change] of [["GitHub does not show the merge", (w) => w.pull(7, { state: "open", merged: null })], ["GitHub does not answer", (w) => rmSync(w.file(7))], ["GitHub stops to answer during the check", (w) => w.hub({ "commits/": "no answer" })]]) assert.deepEqual(record(change), { line: "task set", asks: true }, what);
});
