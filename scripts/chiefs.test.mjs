import { gitEnv, gitRepo, tempDir } from "./test-env.mjs";
import { fixtureHead, installMergeHead } from "./fixtures/merge-head.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs, { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { shellCommands } from "../plugins/sage/core/command-reader.mjs";
import { landingRule } from "../plugins/sage/core/board-view.mjs";
import { replaceOf } from "../plugins/sage/core/chiefs.mjs";
import { FORM_COMMANDS, writerClass } from "../plugins/sage/core/state-forms.mjs";
import { RENAME_WHY } from "../plugins/sage/core/milestone-rules.mjs";
import * as claude from "../plugins/sage/skills/sage/sage.mjs";
import { tool as codex } from "../plugins/sage-codex/skills/sage/sage.mjs";
import { modeDirectory, stateKey } from "../plugins/sage-codex/hooks/hook-state.mjs";
import { codexAutopilot } from "./fixtures/codex-autopilot-proof.mjs";
import { AST_GREP } from "./lint-rules.mjs";
import { backed, reportFor } from "./verdict-backing.mjs";
import { QUESTION } from "./fixtures/question-message.mjs";
import { picker, readKey, region } from "./fixtures/preview.mjs";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const LAUNCHER = [at("../plugins/sage/hooks/launcher.mjs"), "sage-hook.mjs"], TOOL = at("../plugins/sage/skills/sage/sage.mjs"), CODEX_TOOL = at("../plugins/sage-codex/skills/sage/sage.mjs");
const SHA = fixtureHead;
const ADD = ["--size", "small", "--priority", "P2"];
const QA = ["--source", "qa", "--severity", "medium", "--summary", "a problem", "--run", "R1", "--class", "other"];
const NO_CHIEF = /a command with no chief only reads: add --chief/;

function scratch(t, keepSageHome = false) {
  const base = tempDir("sage-chiefs-", t);
  const env = { ...process.env, HOME: join(base, "home"), CLAUDE_CONFIG_DIR: join(base, "claude"), CODEX_HOME: join(base, "codex"), SAGE_SHARED_HOME: join(base, "shared"), SAGE_WORKTREES: join(base, "worktrees"), SAGE_TEST_PIDS: "{}" };
  if (keepSageHome) env.SAGE_HOME = join(base, "sage");
  else delete env.SAGE_HOME;
  const project = gitRepo(join(base, "project"));
  installMergeHead(project);
  return { base, env, project };
}
function world(t, own, other, keepSageHome = false) {
  const w = scratch(t, keepSageHome);
  own.sage(["link", "--separate", "--project", w.project], w.env);
  const dir = own.storeDir(w.project, w.env);
  const chief = own.chiefFor(w.project, "session-a", w.env), rival = other.chiefFor(w.project, "session-b", w.env);
  const owner = (...args) => own.sage([...args, "--project", w.project, "--chief", chief], w.env);
  const intruder = (...args) => other.sage([...args, "--project", w.project, "--chief", rival], w.env);
  const nobody = (...args) => own.sage([...args, "--project", w.project], w.env);
  const lead = (run, ...args) => own.sage([...args, "--project", w.project, "--lead", run], w.env);
  const cells = (table) => readFileSync(join(dir, `${table}.tsv`), "utf8");
  const tables = () => ["tasks", "runs", "findings", "gates", "ledger", "milestones", "decisions"].map(cells).join("\f");
  return { ...w, dir, chief, rival, owner, intruder, nobody, lead, cells, tables };
}
function row(text, id) {
  const [head, ...lines] = text.trim().split("\n"), cols = head.split("\t");
  return Object.fromEntries(cols.map((c, k) => [c, lines.map((l) => l.split("\t")).find((l) => l[0] === id)?.[k]]));
}
function setCells(dir, table, match, column, value) {
  const file = join(dir, `${table}.tsv`), [head, ...lines] = readFileSync(file, "utf8").split("\n"), k = head.split("\t").indexOf(column);
  writeFileSync(file, [head, ...lines.map((l) => (l && match(l) ? l.split("\t").with(k, value).join("\t") : l))].join("\n"));
}
const pairs = [["Claude", claude, codex], ["Codex", codex, claude]];
const owned = (w, name, ...args) => spawnSync(process.execPath, [name === "Claude" ? TOOL : CODEX_TOOL, ...args], { cwd: w.base, env: w.env, encoding: "utf8", timeout: 60_000 });
const printed = (text, project) => text.match(/run: sage (logbook repair .*? --project) <the project>\./)[1].split(" ").concat(project);

test("F-T604-23: the printed repair line on a legacy project adds no chiefs.tsv and no chief column", (t) => {
  const w = scratch(t);
  const run = (...args) => claude.sage([...args, "--project", w.project], w.env);
  run("init");
  run("task", "add", "--name", tname(), "--title", "a", ...ADD);
  const dir = claude.storeDir(w.project, w.env), head = readFileSync(join(dir, "tasks.tsv"), "utf8").split("\n")[0];
  writeFileSync(join(dir, "tasks.tsv"), "");
  assert.throws(() => run("status"), /--accept-loss tasks/);
  const line = printed(owned(w, "Claude", "task", "add", "--name", tname(), "--title", "b", ...ADD, "--project", w.project).stderr, w.project);
  assert.equal(owned(w, "Claude", ...line).status, 0);
  run("task", "add", "--name", tname(), "--title", "c", ...ADD);
  assert.equal(readFileSync(join(dir, "tasks.tsv"), "utf8").split("\n")[0], head);
  assert.equal(existsSync(join(dir, "chiefs.tsv")), false);
});

test("T995 F4, T1282: every command of the state tool has rows in the one table of forms; a form that no row matches is a write that names a chief", () => {
  let listed;
  try { claude.sage(["no-such-command"]); } catch (error) { listed = /Commands: (.*)$/.exec(error.message)[1].split(", "); }
  assert.deepEqual(FORM_COMMANDS.filter((c) => c !== "help").sort(), [...listed].sort(), "each command of the state tool has its rows, and each row names a command");
  const WRITES = {
    init: [[]], logbook: [["repair"]], standing: [["add"]], pages: [["T1", "record"]], task: [["add"], ["T1", "set"]], "task-adopt": [["T1"]],
    milestone: [["propose"], ["M1", "set"]], release: [["add"]], round: [["T1"]], run: [["add", "T1"], ["done", "R1"], ["usage", "R1"]], finding: [["add", "T1"], ["triage", "T1"], ["close", "T1"], ["move", "T1"]],
    verdict: [["T1"]], lint: [["T1"]], gate: [["add"], ["add", "T1"], ["answer", "G1"]], log: [["T1", "a decision"], ["-", "a decision"]], config: [["max_rounds=3"]], projects: [["rebuild"]],
    observe: [["T1"]], pickup: [["T1"]], move: [[]], chief: [["name", "C1"]], storage: [["clean"]], link: [[]], message: [["T1"]], worktrees: [["prune"]], board: [[], ["T1"]], "prior-art": [["reviews", "add"]], stable: [["move"]],
  };
  for (const [cmd, forms] of Object.entries({ ...WRITES, program: [["propose"], ["M1", "set"]] })) for (const pos of forms) assert.notEqual(writerClass(cmd, pos).kind, "read", `${cmd} ${pos.join(" ")}`);
  assert.deepEqual(writerClass("program", ["propose"]), writerClass("milestone", ["propose"]), "an old word has the class of its new word");
  assert.deepEqual(["release T1", "gate list", "run list", "chief show", "status now", "no-such"].map((words) => writerClass(...((w) => [w[0], w.slice(1)])(words.split(" "))).kind), ["any", "any", "any", "any", "any", "any"], "a form that no row matches is a write that names a chief");
  assert.deepEqual([writerClass("log", ["T1"]).kind, writerClass("log", ["-"]).kind, writerClass("finding", ["show", "T1", "F-T1-1"]).kind, writerClass("board", ["T1"], { view: "task" }).kind], ["read", "read", "read", "read"]);
  assert.deepEqual([["message", ["T1"]], ["worktrees", ["prune"]], ["board", []], ["prior-art", ["reviews", "add"]]].map(([cmd, pos]) => writerClass(cmd, pos).kind), ["free", "free", "free", "free"], "a write outside every logbook table names no chief");
  assert.equal(writerClass("link", []).kind, "owner", "link follows the owner's answer, so it names no chief");
  assert.deepEqual([writerClass("release", ["add"]).kind, writerClass("milestone", ["M1", "set"]).kind], ["any", "any"]);
  assert.deepEqual([writerClass("pickup", []).kind, writerClass("log", ["T1", "a note"]).kind], ["read", "any"], "sage pickup alone only reads, and any session writes a note on any task");
});

test("a legacy project has no chief: no chiefs.tsv, no chief column, and no option", (t) => {
  const w = scratch(t);
  const run = (...args) => codex.sage([...args, "--project", w.project], w.env);
  run("init");
  run("task", "add", "--name", tname(), "--title", "a", ...ADD);
  run("run", "add", "T1", "--role", "qa");
  const dir = codex.storeDir(w.project, w.env), [head] = readFileSync(join(dir, "tasks.tsv"), "utf8").split("\n");
  assert.equal(head, "id\ttitle\tsize\trisk\troute\tstate\tbranch\tpr\tround\tkeys\thold\textra\tpriority\tkind\twaits\tmilestone\tadoption\tapprovals\tname", "a name, and no chief column");
  assert.equal(readFileSync(join(dir, "runs.tsv"), "utf8").split("\n")[0].endsWith("\tusage_evidence"), true);
  assert.equal(existsSync(join(dir, "chiefs.tsv")), false);
  assert.equal(codex.chiefFor(w.project, "session-a", w.env), undefined);
  assert.deepEqual(codex.actorOptions(w.project, ["task", "add"], { native: "session-a" }, w.env), []);
  for (const args of [["status", "--chief", "C1"], ["task", "T1", "set", "title=b", "--chief", "C1"], ["status", "--lead", "R1"]]) {
    assert.throws(() => run(...args), /only a shared logbook has chiefs/);
  }
});

test("F-T604-8: a legacy project refuses --chief and --lead also on the commands that return before they open a logbook, and makes no row", (t) => {
  const w = scratch(t);
  const run = (...args) => claude.sage([...args, "--project", w.project], w.env);
  run("init");
  for (const args of [["config", "--chief", "C1"], ["config", "max_rounds=4", "--lead", "R1"], ["link", "--separate", "--chief", "C1"], ["projects", "rebuild", "--accept-listing", "yes", "--lead", "R1"],
    ["board", "--chief", "C1"], ["board", "--view", "chat", "--lead", "R1"], ["merge-check", "--sha", SHA, "--chief", "C1"]]) {
    assert.throws(() => run(...args), /only a shared logbook has chiefs: leave out --chief and --lead/, args.join(" "));
  }
  assert.equal(claude.locate(w.project, w.env).shared, false, "the refused link made no row");
  assert.match(run("config"), /max_rounds=3/, "the refused config changed nothing");
});

test("a legacy project has no shared work list: sage pickup refuses", (t) => {
  const w = scratch(t), run = (...args) => claude.sage([...args, "--project", w.project], w.env);
  run("init");
  run("task", "add", "--name", tname(), "--title", "a", ...ADD);
  for (const args of [["pickup"], ["pickup", "T1"]]) assert.throws(() => run(...args), /has no shared logbook, so its sessions share no work list\. Nothing changed\.$/, args.join(" "));
});

test("T970 F3: a legacy run that ended as failed keeps its late report, as in a shared logbook; a done run keeps none", (t) => {
  const w = scratch(t);
  const run = (...args) => claude.sage([...args, "--project", w.project], w.env);
  run("init");
  run("task", "add", "--name", tname(), "--title", "a", ...ADD);
  run("run", "add", "T1", "--role", "qa");
  run("run", "add", "T1", "--role", "pe");
  run("run", "done", "R1", "--status", "failed", "--why", "stopped");
  run("run", "done", "R2", "--status", "done");
  const file = claude.keepReport(w.project, { task: "T1", run: "R1", role: "qa", text: "late" }, w.env);
  assert.equal(JSON.parse(readFileSync(file, "utf8")).text, "late");
  assert.match(run("task", "T1"), new RegExp(`\\nR1 failed · report kept \\S+ · backs no verdict · ${file}$`), "the chief reads it from the task line");
  assert.throws(() => claude.keepReport(w.project, { task: "T1", run: "R2", role: "pe", text: "late" }, w.env), /R2 ended as done before this stop, so no report is kept/);
});

for (const [name, own, other] of pairs) {
  const once = name === "Claude" ? test : () => {};
  once(`${name}: T970: on a shared logbook the state tool's guard holds a lead by the gap rule (its run of the role, the run's end, its state move and its round), also for a late report of a failed run, until a row with the run, whoever adds it`, (t) => {
    const w = world(t, own, other);
    w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD);
    w.owner("task", "T1", "set", "state=briefed");
    w.owner("run", "add", "T1", "--role", "lead");
    w.lead("R1", "task", "T1", "set", "state=building");
    w.lead("R1", "task", "T1", "set", "state=reviewing");
    const id = (line) => line.split(" ")[0], review = id(w.lead("R1", "run", "add", "T1", "--role", "code-reviewer"));
    const keep = (run, role, kind, findings) => own.keepReport(w.project, { task: "T1", run, role, sha: SHA, text: reportFor(kind, { findings }) }, w.env);
    keep(review, "code-reviewer", "findings", "\n- K2 low b.js:2 a typo\n- K1 medium a.js:1 a bad value");
    const gap = (run, role, key) => `${run}'s ${role} report has a medium or high finding with no row on T1: K1 (${key}). Record each one first with finding add, one row for each key: task T1, source ${role}, severity ${key} or above, run ${run}, its class and a summary. Nothing changed.`;
    const held = [["run", "add", "T1", "--role", "code-reviewer"], ["run", "done", review, "--status", "done", "--tokens", "1"], ["task", "T1", "set", "state=verifying"], ["round", "T1"]];
    const before = w.tables();
    for (const words of held) assert.throws(() => w.lead("R1", ...words), { message: gap(review, "code-reviewer", "medium") }, words.join(" "));
    assert.equal(w.tables(), before, "nothing changed");
    w.owner("finding", "add", "T1", "--source", "code-reviewer", "--severity", "medium", "--summary", "a bad value", "--run", review, "--class", "other");
    w.owner("task", "add", "--name", tname(), "--title", "b", ...ADD);
    w.owner("finding", "move", "T1", "F-T1-1", "--into", "T2");
    assert.equal(w.lead("R1", ...held[1]), `${review} done`, "a row moved into an open task still holds the finding");
    const qa = id(w.lead("R1", "run", "add", "T1", "--role", "qa"));
    w.owner("run", "done", qa, "--status", "failed", "--why", "stopped");
    keep(qa, "qa", "qa-fail", "\n- K1 high a.js:1 a crash");
    assert.throws(() => w.lead("R1", "round", "T1"), { message: gap(qa, "qa", "high") });
    w.lead("R1", "finding", "add", "T1", "--source", "qa", "--severity", "high", "--summary", "a crash", "--run", qa, "--class", "other");
    for (const words of [held[0], ["run", "add", "T1", "--role", "qa"]]) assert.match(w.lead("R1", ...words), /^R\d+ running · /, words.join(" "));
  });

  once(`${name}: a session is one chief: chiefs.tsv holds its row once, and a second write of the session is the same chief`, (t) => {
    const w = world(t, own, other);
    assert.equal(w.chief, "C1");
    assert.equal(w.rival, "C2");
    assert.equal(own.chiefFor(w.project, "session-a", w.env), "C1", "a resume keeps its session id, so it is the same chief");
    const lines = readFileSync(join(w.dir, "chiefs.tsv"), "utf8").trim().split("\n");
    assert.equal(lines[0], "id\tprovider\tnative\tat");
    assert.deepEqual(lines.slice(1).map((l) => l.split("\t").slice(0, 3)), [["C1", name.toLowerCase(), "session-a"], ["C2", name === "Claude" ? "codex" : "claude", "session-b"]]);
    assert.throws(() => own.chiefFor(w.project, "bad id\twith a tab", w.env), /no session identity/);
    writeFileSync(join(w.dir, "chiefs.tsv"), "id\tother\n");
    assert.throws(() => w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD), /chiefs\.tsv is damaged/);
  });

  once(`${name}: task add claims the task for the chief that adds it, and a run names the chief that dispatched it`, (t) => {
    const w = world(t, own, other);
    assert.match(w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD), /^T1 framed .* · chief C1$/);
    assert.equal(row(w.cells("tasks"), "T1").chief, "C1");
    assert.match(w.owner("run", "add", "T1", "--role", "qa"), /^R1 running/);
    assert.equal(row(w.cells("runs"), "R1").chief, "C1");
    assert.match(w.owner("task", "T1"), /· chief C1/);
    w.intruder("task", "add", "--name", tname(), "--title", "b", ...ADD);
    assert.equal(row(w.cells("tasks"), "T2").chief, "C2");
  });

  once(`${name}: each task write refuses another chief, names the owning chief, and changes nothing; the owning chief passes the guard`, (t) => {
    const w = world(t, own, other);
    w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD);
    w.owner("run", "add", "T1", "--role", "qa");
    w.owner("finding", "add", "T1", ...QA);
    const adopt = ["--source-logbook", "/nowhere", "--source-provider", "codex", "--source-task", "T9", "--pr", "1", "--branch", "sage/t9"];
    const writes = [["task", "T1", "set", "title=x"], ["round", "T1"], ["run", "add", "T1", "--role", "code-reviewer"], ["run", "done", "R1", "--status", "failed", "--why", "stopped"],
      ["finding", "add", "T1", "--source", "sage", "--severity", "low", "--summary", "s"], ["finding", "triage", "T1", "F-T1-1", "fix"], ["finding", "close", "T1", "F-T1-1"],
      ["finding", "move", "T1", "F-T1-1", "--to", "later"], ["verdict", "T1", "--sha", SHA, "--kind", "checks-pass"], ["task-adopt", "T1", ...adopt],
      ["gate", "add", "--message", QUESTION, "T1", "--question", "q?", "--options", "a|b", "--recommend", "a"]];
    const provider = name === "Claude" ? "claude" : "codex";
    for (const args of writes) {
      const before = w.tables();
      assert.throws(() => w.intruder(...args), new RegExp(`^Error: T1 belongs to chief C1 \\(${provider}\\), not to C2\\. Nothing changed\\. T1 "[^"]+" \\(not started\\) is not free: R1 \\(qa\\) works on it`), args.join(" "));
      assert.throws(() => w.nobody(...args), NO_CHIEF, args.join(" "));
      assert.equal(w.tables(), before, args.join(" "));
    }
    for (const args of writes) {
      try { w.owner(...args); } catch (e) { assert.doesNotMatch(e.message, /belongs to|no chief/, args.join(" ")); }
    }
  });

  once(`${name}: any chief of the project runs the commands that change no task; a command with no chief refuses`, (t) => {
    const w = world(t, own, other);
    w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD);
    w.owner("run", "add", "T1", "--role", "qa");
    const page = join(own.sage(["pages", "T1", "--project", w.project], w.env), "page.md");
    writeFileSync(page, "a page");
    w.owner("run", "done", "R1", "--status", "failed", "--why", "stopped");
    const some = [["standing", "add", "an order"], ["log", "-", "a decision", "--why", "w"], ["log", "T1", "a decision", "--why", "w"], ["milestone", "propose", "--name", "n", "--goal", "g", "--pilot", "T1", "--tasks", "none"], ["gate", "add", "--message", QUESTION, "--question", "q?", "--options", "a|b", "--recommend", "a"], ["config", "max_rounds=4"], ["config", "name=Shown"],
      ["init"], ["pages", "T1", "record", page], ["observe", "T1", "--kind", "completion"], ["run", "usage", "R1", "--tokens", "5", "--usage-source", "s", "--usage-evidence", "e"]];
    assert.throws(() => w.nobody("standing", "add", "an order"), { message: "this logbook is shared, and a command with no chief only reads: add --chief <your C id> to standing add. Nothing changed. Only a chief's session writes here. A Codex chief writes through the sage tools, which add its id. A terminal with no chief session only reads. In a Claude session, run this write again as one command of its own, with the tool's full path and not a variable, and the hook adds your id. If a lead's write in that form is still refused, its run is not linked to it any more: the lead ends with STATUS blocked, and its chief starts a new lead run." }, "F-T604-28: no hook is promised where none runs");
    assert.throws(() => w.intruder("log", "T11", "the owner said: wait", "--why", "w"), /^Error: no task T11\. The latest: T1\.$/, "F-T1581-58: words on a task that does not exist reach nobody");
    for (const args of some) {
      assert.throws(() => w.nobody(...args), NO_CHIEF, args.join(" "));
      try { w.intruder(...args); } catch (e) { assert.doesNotMatch(e.message, /belongs to|no chief/, args.join(" ")); }
    }
    assert.match(w.cells("decisions"), /page .*page\.md sha256/, "another chief records a page on this task");
  });

  once(`${name}: a read needs no chief, and a gate answer is the owner's, from either provider`, (t) => {
    const w = world(t, own, other);
    w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD);
    w.owner("gate", "add", "--message", QUESTION, "T1", "--question", "q?", "--options", "a|b", "--recommend", "a");
    for (const args of [["status"], ["stats"], ["task", "T1"], ["logbook"], ["standing"], ["pages", "T1"], ["config"], ["merge-check", "--sha", SHA, "--pr", "1"], ["board", "--view", "chat"]]) {
      try { w.nobody(...args); } catch (e) { assert.doesNotMatch(e.message, /no chief|belongs to/, args.join(" ")); }
    }
    assert.match(other.sage(["gate", "answer", "G1", "--option", "1", "--project", w.project], w.env), /^G1 answered/);
    assert.deepEqual(own.actorOptions(w.project, ["gate", "answer", "G1"], { native: "session-a" }, w.env), [`--chief=${w.chief}`], "a gate answer names the chief that applies it");
    assert.deepEqual(own.actorOptions(w.project, ["gate", "answer", "G1"], { native: "session-new" }, w.env), [], "a session that is no chief here answers as the owner");
    assert.deepEqual(own.actorOptions(w.project, ["status"], { native: "session-new" }, w.env), [], "a read makes no chief");
    assert.equal(readFileSync(join(w.dir, "chiefs.tsv"), "utf8").includes("session-new"), false);
  });

  once(`F-T604-23 ${name}: the line that the integrity refusal prints works in the owner's terminal on a shared logbook`, (t) => {
    const w = world(t, own, other), people = readFileSync(join(w.dir, "chiefs.tsv"), "utf8");
    w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD);
    writeFileSync(join(w.dir, "tasks.tsv"), "");
    const out = owned(w, name, "task", "add", "--name", tname(), "--title", "b", ...ADD, "--project", w.project, "--chief", w.chief);
    assert.notEqual(out.status, 0);
    const line = printed(out.stderr, w.project);
    assert.deepEqual(line, ["logbook", "repair", "--accept-loss", "tasks", "--project", w.project]);
    const repair = owned(w, name, ...line);
    assert.equal(repair.status, 0, repair.stderr);
    assert.match(repair.stdout, /^tasks\.tsv started again without rows; its old file is \S+tasks\.tsv\.lost-1\./);
    assert.match(w.cells("decisions"), /the user accepts the loss of its rows/);
    assert.equal(readFileSync(join(w.dir, "chiefs.tsv"), "utf8"), people, "the repair names no chief, so it adds none");
    assert.match(w.owner("task", "add", "--name", tname(), "--title", "c", ...ADD), /^T2 framed .* · chief C1$/, "the lost T1 keeps its id: its task-added decision row holds it");
  });

  once(`F-T617-1 ${name}: the projects rebuild line that a refusal prints works in the owner's terminal on a shared logbook`, (t) => {
    const w = world(t, own, other), people = readFileSync(join(w.dir, "chiefs.tsv"), "utf8"), list = join(dirname(w.dir), "projects.tsv");
    w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD);
    writeFileSync(list, "damaged\n");
    const refused = owned(w, name, "merge-check", "--sha", SHA, "--project", w.project);
    assert.notEqual(refused.status, 0);
    const line = refused.stderr.match(/to run sage (projects rebuild --accept-listing yes),/)[1].split(" ");
    const out = owned(w, name, ...line, "--project", w.project);
    assert.equal(out.status, 0, out.stderr);
    assert.match(out.stdout, /the known project list, now names the 1 logbook folder/);
    assert.equal(readFileSync(join(w.dir, "chiefs.tsv"), "utf8"), people, "the rebuild names no chief, so it adds none");
    assert.deepEqual(own.actorOptions(w.project, ["projects", "rebuild"], { native: "session-a" }, w.env), [], "no chief goes on it from a provider either");
  });

  once(`${name}: a lead acts for the chief of its lead run, on the task of that run only, while that run runs`, (t) => {
    const w = world(t, own, other);
    w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD);
    w.owner("task", "add", "--name", tname(), "--title", "b", ...ADD);
    w.intruder("task", "add", "--name", tname(), "--title", "c", ...ADD);
    w.owner("task", "T1", "set", "state=briefed");
    w.owner("run", "add", "T1", "--role", "lead");
    w.owner("run", "add", "T2", "--role", "qa");
    assert.match(w.lead("R1", "task", "T1", "set", "state=building"), /^T1 building/);
    assert.match(w.lead("R1", "run", "add", "T1", "--role", "qa"), /^R3 running/);
    assert.equal(row(w.cells("runs"), "R3").chief, "C1", "the lead's run names its chief");
    const acts = (id) => ({ message: `${id} is not of T1, and a lead records only its own task. Report to your chief what ${id} needs. Nothing changed.` });
    assert.throws(() => w.lead("R1", "task", "T2", "set", "state=building"), acts("T2"));
    assert.throws(() => w.lead("R1", "task", "T3", "set", "state=building"), acts("T3"));
    assert.throws(() => w.lead("R1", "run", "done", "R2", "--status", "failed", "--why", "stopped"), acts("R2"));
    assert.throws(() => w.lead("R1", "task", "add", "--name", tname(), "--title", "d", ...ADD), /"task add" is not on a lead's list\./);
    assert.throws(() => w.lead("R1", "standing", "add", "an order"), /"standing add" is not on a lead's list\./);
    assert.throws(() => w.lead("R2", "task", "T2", "set", "title=x"), /R2 is not a running lead run/, "another role is no lead");
    assert.throws(() => own.sage(["task", "T1", "set", "title=x", "--project", w.project, "--lead", "R1", "--chief", "C1"], w.env), /takes --chief or --lead, not both/);
    const tasks = w.cells("tasks");
    writeFileSync(join(w.dir, "tasks.tsv"), tasks.replace(/^(T1\t.*)\tC1$/m, "$1\tC2"));
    assert.throws(() => w.lead("R1", "round", "T1"), { message: `T1 belongs to chief C2 (${name === "Claude" ? "codex" : "claude"}), not to C1. Nothing changed. Report this to your chief: a lead writes only while its chief owns the task.` }, "F-T604-27: a lead opens no gate");
    writeFileSync(join(w.dir, "tasks.tsv"), tasks.replace(/^(T1\t.*)\tC1$/m, "$1\t"));
    assert.throws(() => w.lead("R1", "round", "T1"), { message: "T1 has no chief. Nothing changed. Report this to your chief: a lead writes only while its chief owns the task." }, "F-T604-27: a lead claims nothing");
    writeFileSync(join(w.dir, "tasks.tsv"), tasks);
    w.owner("run", "done", "R1", "--status", "failed", "--why", "stopped");
    assert.throws(() => w.lead("R1", "task", "T1", "set", "title=x"), /R1 is not a running lead run, so this lead writes nothing/, "a lead whose run ended writes nothing");
  });

  const transfer = (t, keepSageHome = false) => {
    const w = world(t, own, other, keepSageHome);
    w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD);
    return { ...w, answer: (...args) => other.sage(["gate", "answer", ...args, "--project", w.project], w.env) };
  };

  once(`T1172 ${name}, T1581: after the move, either provider takes a moved task with no chief, and the typed row names the provider that it came from`, (t) => {
    const w = world(t, own, other);
    for (const title of ["a", "b"]) w.owner("task", "add", "--name", tname(), "--title", title, ...ADD);
    const [mine, theirs] = name === "Claude" ? ["claude", "codex"] : ["codex", "claude"];
    setCells(w.dir, "tasks", (l) => /^T[12]\t/.test(l), "chief", "");
    setCells(w.dir, "tasks", (l) => /^T[12]\t/.test(l), "adoption", JSON.stringify({ version: 2, provider: theirs, task: "T8", logbook: join(w.base, "old"), project: w.project, round: 0, digest: "0".repeat(64) }));
    assert.throws(() => w.owner("task", "T1", "set", "title=y"), /^Error: T1 is free: take it with sage pickup T1\. Nothing changed\. It is T1 "[^"]+" \(not started\), with no chief\.$/);
    assert.match(w.owner("pickup", "T1"), /so it needs one fresh cycle of reviews and QA before it merges\./);
    assert.doesNotMatch(w.intruder("pickup", "T2"), /fresh cycle/);
    const rows = codex.read(w.dir, "decisions").filter((d) => d.handover).map((d) => JSON.parse(d.handover));
    assert.deepEqual(rows.map((h) => [h.from, h.fromProvider, h.toProvider, h.tasks]), [["", theirs, mine, ["T1"]], ["", theirs, theirs, ["T2"]]]);
  });

  once(`T656 ${name}: the take names the worktree that holds the task's branch, its work that is not saved on GitHub, and one safe command that frees it`, (t) => {
    const w = transfer(t);
    const held = join(w.base, "held"), mine = join(w.base, "mine");
    execFileSync("git", ["-C", w.project, "worktree", "add", "-q", "-b", "sage/t1-a", held]);
    writeFileSync(join(held, "work.txt"), "not committed\n");
    w.owner("task", "T1", "set", "branch=sage/t1-a");
    const line = `sage/t1-a is checked out in the worktree ${held}, with 1 uncommitted file and 1 commit that is not pushed, and git checks out a branch in one worktree only. To free it, with its files kept, run this command:\ngit -C '${held}' switch --detach\nThen C2 checks out sage/t1-a in its own worktree.`;
    const out = w.intruder("pickup", "T1", "--why", "take it");
    assert.ok(out.endsWith(`\n${line}`), out);
    assert.throws(() => execFileSync("git", ["-C", w.project, "worktree", "add", "-q", mine, "sage/t1-a"], { stdio: "pipe" }), /already (checked out|used by worktree)/, "git refuses while the other worktree holds it");
    execFileSync("git", ["-C", held, "switch", "--detach"]);
    execFileSync("git", ["-C", w.project, "worktree", "add", "-q", mine, "sage/t1-a"]);
    assert.equal(readFileSync(join(held, "work.txt"), "utf8"), "not committed\n", "the other worktree keeps its files");
  });

  once(`F-T656-14 ${name}: the line that frees the branch quotes the worktree's path for a POSIX shell, and prints no command for a path with a control character`, (t) => {
    const freed = (out) => shellCommands(out.split("\n").find((l) => l.startsWith("git -C ")));
    for (const folder of ["held dir", "held; touch pwned $(touch pwned) `id` it's", "held\nother"]) {
      const w = transfer(t), held = join(w.base, folder);
      execFileSync("git", ["-C", w.project, "worktree", "add", "-q", "-b", "sage/t1-a", held]);
      w.owner("task", "T1", "set", "branch=sage/t1-a");
      const out = w.intruder("pickup", "T1", "--why", "take it");
      if (folder.includes("\n")) {
        assert.ok(out.endsWith("\nsage/t1-a is checked out in another worktree, and git checks out a branch in one worktree only. That worktree's path has a control character, so sage prints no command for it: find it with git worktree list, and run git switch --detach in it, which keeps its files. Then C2 checks out sage/t1-a in its own worktree."), out);
        continue;
      }
      const commands = freed(out);
      assert.deepEqual(commands.map((c) => c.words), [["git", "-C", held, "switch", "--detach"]], JSON.stringify(folder));
      execFileSync("git", commands[0].words.slice(1), { stdio: "pipe" });
      execFileSync("git", ["-C", w.project, "worktree", "add", "-q", join(w.base, "mine"), "sage/t1-a"]);
    }
  });

  once(`T656 ${name}: task-adopt refuses in a shared logbook, also for the owning chief, and changes nothing`, (t) => {
    const w = world(t, own, other);
    w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD);
    const adopt = ["--source-logbook", join(w.base, "old"), "--source-provider", name === "Claude" ? "codex" : "claude", "--source-task", "T9", "--pr", "1", "--branch", "sage/t9"];
    const before = w.tables();
    assert.throws(() => w.owner("task-adopt", "T1", ...adopt), { message: "this logbook is shared, so task-adopt takes in no task: the other provider's tasks are in it already. A session takes a free task with sage pickup <T>. Nothing changed." });
    assert.equal(w.tables(), before);
  });

  once(`T656 ${name}: one ledger after a take: merge-check --chief refuses the chief that lost the task, and the new chief of the other provider runs a fresh cycle (T1172)`, (t) => {
    const w = world(t, own, other);
    w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD);
    for (const kind of ["checks-pass", "review-clean", "qa-pass"]) w.owner(...backed(["verdict", "T1", "--sha", SHA, "--kind", kind, "--pr", "41"], { cli: w.owner, keep: (fields) => own.keepReport(w.project, fields, w.env) }));
    const check = (tool, chief) => tool.sage(["merge-check", "--sha", SHA, "--pr", "41", "--project", w.project, "--chief", chief], w.env);
    assert.equal(check(own, "C1"), "T1 may merge: 1 clean cycle on this SHA");
    assert.throws(() => check(other, "C2"), /^Error: T1 belongs to chief C1 \(\w+\), not to C2\. Nothing changed\./, "a chief that does not own the task");
    w.intruder("pickup", "T1", "--why", "take it");
    setCells(w.dir, "ledger", () => true, "at", "2026-01-01T00:00:00Z");
    setCells(w.dir, "decisions", (l) => /\tpick-up\t/.test(l), "at", "2026-01-01T00:00:01Z");
    assert.throws(() => check(own, "C1"), /^Error: T1 has 2 gaps on this SHA:\n- T1 came from a session of another provider .*\n- T1 belongs to chief C2 \(\w+\), not to C1\. Nothing changed\./, "the chief that lost the task");
    const tail = other === claude ? "run one cycle of its reviews and QA on this SHA, record each verdict, then merge with gh pr merge." : "its owning chief runs one cycle of its reviews and QA on this SHA, and records each verdict.";
    const reason = "T1 came from a session of another provider (2026-01-01T00:00:01Z), so the cycles before that do not merge it alone: ";
    const board = () => landingRule([{ id: "shared", path: w.env.SAGE_SHARED_HOME }])("shared", SHA, "41");
    assert.throws(() => check(other, "C2"), { message: reason + tail }, "the cycle before the take does not merge it alone, in either provider");
    assert.deepEqual(board(), { ok: false, scope: "all", reason: `${reason}its owning chief runs one cycle of its reviews and QA on this SHA, and records each verdict.` }, "the board does not say may merge");
    for (const kind of ["review-clean", "qa-pass"]) w.intruder(...backed(["verdict", "T1", "--sha", SHA, "--kind", kind, "--cycle", "2", "--pr", "41"], { cli: w.intruder, keep: (fields) => other.keepReport(w.project, fields, w.env) }));
    assert.equal(check(other, "C2"), "T1 may merge: 2 clean cycles on this SHA", "the cycle before and the fresh one count together: one ledger");
    if (other === claude) assert.deepEqual(claude.mergeCheck(SHA, w.env, { pr: "41", project: w.project, session: "session-b" }), { ok: true, reason: "T1 may merge: 2 clean cycles on this SHA" });
    assert.deepEqual(board(), { ok: true, scope: "all", reason: "T1 may merge: 2 clean cycles on this SHA" }, "after the cycle the board says may merge");
  });

  once(`T747 ${name}: the head branch belongs to another chief's task: the refusal prints no command that this chief cannot run, and its commands work after the take`, (t) => {
    const w = world(t, own, other);
    w.intruder("task", "add", "--name", tname(), "--title", "a", ...ADD);
    w.owner("task", "add", "--name", tname(), "--title", "b", ...ADD);
    w.owner("task", "T2", "set", "branch=sage/t2", "pr=41");
    for (const kind of ["checks-pass", "review-clean", "qa-pass"]) w.owner(...backed(["verdict", "T2", "--sha", SHA, "--kind", kind, "--pr", "41"], { cli: w.owner, keep: (fields) => own.keepReport(w.project, fields, w.env) }));
    const check = () => { try { return w.owner("merge-check", "--sha", SHA, "--pr", "41", "--head", "sage/t1-a"); } catch (e) { return e.message; } };
    const barred = check();
    assert.ok(barred.includes(" It is the branch of another task, but T1 does not take pr=41 now: T1 belongs to chief C2 ("), barred);
    assert.doesNotMatch(barred, /Run in this order|Nothing changed|rename/i);
    assert.match(barred, /\. Clear that and check again, or the user lands this pull request\.$/);
    w.owner("pickup", "T1", "--why", "take it");
    const open = check();
    for (const command of ["task T1 set pr=41", "task T1 set branch=sage/t1-a", "task T2 set branch=sage/t1-a"]) {
      assert.ok(open.includes(`sage ${command}`), open);
      w.owner(...command.split(" "));
    }
    assert.match(check(), /T1 .*has no verdicts on this SHA|T1.*0 of 1 clean cycles on this SHA/);
  });

  once(`F-T1624-1 ${name}: when the head branch belongs to another chief's task by its name, a run or its branch=, the refusal never says to rename the branch`, (t) => {
    const w = world(t, own, other);
    for (const size of ["small", "small", "investigate"]) w.intruder("task", "add", "--name", tname(), "--title", size, "--size", size, "--priority", "P2");
    w.owner("task", "add", "--name", tname(), "--title", "b", ...ADD);
    w.intruder("task", "T1", "set", "branch=sage/t1-a");
    w.intruder("task", "T2", "set", "branch=sage/t1-a");
    w.owner("task", "T4", "set", "branch=sage/t1-a", "pr=41");
    w.intruder("run", "add", "T1", "--role", "implementer", "--branch", "sage/t4-run");
    for (const kind of ["checks-pass", "review-clean", "qa-pass"]) w.owner(...backed(["verdict", "T4", "--sha", SHA, "--kind", kind, "--pr", "41"], { cli: w.owner, keep: (fields) => own.keepReport(w.project, fields, w.env) }));
    const check = (head) => { try { return w.owner("merge-check", "--sha", SHA, "--pr", "41", "--head", head); } catch (e) { return e.message; } };
    for (const [head, how] of [["sage/t1-a", /T1 \(by its name\), \S+ T2 \(by its branch=\)/], ["sage/t4-run", /T1 \(by run R\d+ on it\)/], ["sage/t3-a", /but T3 does not take pr=41 now/]]) {
      const text = check(head);
      assert.match(text, how);
      assert.match(text, /T\d does not take pr=41 now: T\d belongs to chief C2 \(.*\. Clear that and check again, or the user lands this pull request\.$/);
      assert.doesNotMatch(text, /rename|to another branch/i);
    }
  });

  const listOf = (w, count) => {
    for (let n = 2; n <= count; n++) w.owner("task", "add", "--name", tname(), "--title", `task ${n}`, ...ADD);
    return Array.from({ length: count }, (_, k) => `T${k + 1}`);
  };
  const providers = () => (name === "Claude" ? ["claude", "codex"] : ["codex", "claude"]);
  const batchAsked = (n, list, runRefs = "none", count = 0) => {
    const [mine, theirs] = providers(), [was, now] = chiefWords(mine, theirs);
    return `Hand ${n} tasks from ${was} to ${now}? ${count ? `${count} runs end` : "No run ends"} as failed. Approve: ${cap(now)} owns the ${n} tasks.${count ? " Each of those runs ends as failed, and work that it did not report may be lost." : ""} ${cap(was)} can no longer change them. Each branch keeps its name, and each pull request keeps its number. The reviews stay, and ${now} runs one fresh cycle of reviews on each latest commit before it merges. Decline: nothing changes, and ${was} keeps the ${n} tasks. Ref: ${list} · C1 (${mine}) → C2 (${theirs}) · runs ${runRefs} · fresh`;
  };


  once(`${name}: F7: a run that ended as blocked or failed keeps its late report once, with its arrival time, and the report backs no verdict`, (t) => {
    const w = transfer(t);
    w.owner("task", "T1", "set", "state=briefed");
    w.owner("task", "T1", "set", "state=building", "branch=sage/t1-a");
    w.owner("run", "add", "T1", "--role", "qa", "--branch", "sage/t1-a");
    w.owner("run", "add", "T1", "--role", "code-reviewer", "--branch", "sage/t1-a");
    w.owner("run", "add", "T1", "--role", "pe");
    w.owner("run", "done", "R1", "--status", "failed", "--why", "stopped");
    w.owner("run", "done", "R2", "--status", "blocked");
    w.owner("run", "done", "R3", "--status", "done");
    const text = "STATUS done\nRESULT PASS\nEVIDENCE e\nFINDINGS none\nQUESTIONS none\nNOT VERIFIED n\nBRANCH b, head " + SHA;
    const keep = (run, role, words = text) => own.keepReport(w.project, { task: "T1", run, role, sha: SHA, text: words }, w.env);
    const file = keep("R1", "qa");
    assert.match(JSON.parse(readFileSync(file, "utf8")).at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    assert.equal(keep("R1", "qa"), file, "the same report again is the same report");
    assert.throws(() => keep("R1", "qa", "another"), /R1 already has a kept report, and a report is kept once/);
    assert.equal(JSON.parse(readFileSync(file, "utf8")).text, text);
    keep("R2", "code-reviewer");
    assert.throws(() => keep("R3", "pe"), /R3 ended as done before this stop, so no report is kept/, "a done run ended with its own report");
    assert.throws(() => w.owner("verdict", "T1", "--sha", SHA, "--kind", "qa-pass", "--run", "R1", "--cycle", "1"), /R1 ended as failed, so it backs no verdict/);
    assert.throws(() => w.owner("verdict", "T1", "--sha", SHA, "--kind", "review-clean", "--run", "R2", "--cycle", "1"), /R2 ended as blocked, so it backs no verdict/);
    assert.equal(row(w.cells("runs"), "R1").status, "failed", "the report changes no run");
    const lines = w.owner("task", "T1").split("\n");
    assert.match(lines[1], new RegExp(`^R1 failed · report kept \\S+ · backs no verdict · ${file}$`), "the owning chief reads it from the task line");
    assert.match(lines[2], /^R2 blocked · report kept /);
  });

  once(`${name}: a replaced run keeps its late report, and the new owning chief reads it`, (t) => {
    const w = transfer(t);
    w.owner("run", "add", "T1", "--role", "qa");
    w.intruder("pickup", "T1", "--why", "take it");
    own.keepReport(w.project, { task: "T1", run: "R1", role: "qa", text: "STATUS done" }, w.env);
    assert.match(w.intruder("task", "T1"), /\nR1 failed · report kept /);
  });

  once(`${name}: the follow-up task of finding move goes to the chief that moves the finding`, (t) => {
    const w = world(t, own, other);
    w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD);
    w.owner("run", "add", "T1", "--role", "qa");
    w.owner("finding", "add", "T1", ...QA);
    w.owner("finding", "move", "T1", "F-T1-1", "--to", "later");
    assert.equal(row(w.cells("tasks"), "T2").chief, "C1");
  });

  once(`${name}: T1025: finding move --into refuses a task of another chief`, (t) => {
    const w = world(t, own, other);
    w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD);
    w.intruder("task", "add", "--name", tname(), "--title", "b", ...ADD);
    w.owner("run", "add", "T1", "--role", "qa");
    w.owner("finding", "add", "T1", ...QA);
    const before = w.tables();
    assert.throws(() => w.owner("finding", "move", "T1", "F-T1-1", "--into", "T2"), /T2 belongs to chief C2 /);
    assert.equal(w.tables(), before, "nothing changed");
  });

  test(`${name}: T1025, T1411: a finding moved into a building task is a fix of the round, and the next cycle of its role confirms it, like any fix finding`, (t) => {
    const w = world(t, own, other);
    for (const title of ["a", "later"]) w.owner("task", "add", "--name", tname(), "--title", title, ...ADD);
    w.owner("run", "add", "T1", "--role", "qa");
    w.owner("finding", "add", "T1", ...QA);
    w.owner("task", "T2", "set", "state=briefed");
    const lead = w.owner("run", "add", "T2", "--role", "lead").split(" ")[0];
    w.lead(lead, "task", "T2", "set", "state=building");
    w.owner("finding", "move", "T1", "F-T1-1", "--into", "T2");
    w.lead(lead, "task", "T2", "set", "state=reviewing");
    assert.throws(() => w.lead(lead, "finding", "close", "T2", "F-T2-1"), /T2 has a medium or high finding triaged fix and is not repairing: run round T2 first/);
    assert.match(w.lead(lead, "round", "T2"), /^T2 repairing · round 1 of 3 · fix F-T2-1 · after the repair's commit and its CI, move T2 to reviewing: the next cycle confirms each fix, with qa in it$/);
    w.owner("task", "T2", "set", "state=reviewing", "pr=5");
    const check = w.lead(lead, "run", "add", "T2", "--role", "qa").split(" ")[0];
    own.keepReport(w.project, { task: "T2", run: check, role: "qa", sha: SHA, text: reportFor("qa-pass") }, w.env);
    w.lead(lead, "run", "done", check, "--status", "done", "--tokens", "1");
    assert.match(w.lead(lead, "verdict", "T2", "--sha", SHA, "--kind", "qa-pass", "--cycle", "1", "--pr", "5", "--run", check), / · fixed: F-T2-1 closed$/, "the cycle's clean QA verdict closes the fix key");
  });

  const lintWorld = (t) => {
    const w = world(t, own, other), tools = join(dirname(w.dir), "tools", "node_modules", ".bin");
    const git = (...args) => execFileSync("git", ["-C", w.project, ...args], { env: gitEnv, encoding: "utf8" }).trim();
    const commit = (files) => {
      for (const [path, text] of Object.entries(files)) writeFileSync(join(w.project, path), text);
      git("add", "-A");
      git("commit", "-q", "-m", "change");
      return git("rev-parse", "HEAD");
    };
    mkdirSync(tools, { recursive: true });
    symlinkSync(AST_GREP, join(tools, "ast-grep"));
    mkdirSync(join(w.project, "rules"));
    git("update-ref", "refs/remotes/origin/main", commit({ "sgconfig.yml": "ruleDirs: [rules]\n", "rules/no-comments.yml": "id: no-comments\nlanguage: JavaScript\nseverity: error\nmessage: no comments\nrule: { kind: comment }\n" }));
    git("checkout", "-q", "-b", "sage/t1-a");
    w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD);
    w.owner("task", "T1", "set", "state=briefed", "branch=sage/t1-a");
    const run = w.owner("run", "add", "T1", "--role", "lead").split(" ")[0];
    const lead = (...args) => w.lead(run, ...args);
    const qaRun = (sha, kind) => {
      const id = lead("run", "add", "T1", "--role", "qa").split(" ")[0];
      own.keepReport(w.project, { task: "T1", run: id, role: "qa", sha, text: reportFor(kind) }, w.env);
      if (kind === "qa-fail") lead("finding", "add", "T1", ...QA.with(QA.indexOf("R1"), id));
      lead("run", "done", id, "--status", "done", "--tokens", "1");
      return () => lead("verdict", "T1", "--sha", sha, "--kind", kind, "--cycle", "1", "--pr", "5", "--run", id);
    };
    const lint = (sha, kind) => assert.match(lead("lint", "T1", "--sha", sha), new RegExp(`^T1 ${kind} · ${sha.slice(0, 7)} `));
    const kinds = (sha) => w.cells("ledger").split("\n").map((line) => line.split("\t")).filter((cells) => cells[2] === sha).map((cells) => cells[3]);
    const first = commit({ "a.js": "f(1);\n" });
    lead("task", "T1", "set", "state=building");
    lead("task", "T1", "set", "state=reviewing", "pr=5");
    lint(first, "lint-pass");
    assert.match(qaRun(first, "qa-fail")(), /^T1 qa-fail /);
    w.owner("finding", "triage", "T1", "F-T1-1", "fix");
    return { ...w, commit, lead, qaRun, lint, kinds, first, toReview: () => lead("task", "T1", "set", "state=reviewing") };
  };

  for (const [kind, code] of [["lint-pass", "f(2);\n"], ["lint-fail", "f(2); // why\n"]]) {
    test(`${name}: T1570: a lead moves its task from repairing to reviewing on a repair head whose only ledger row is ${kind}, and not on a head with another verdict, linted or not`, (t) => {
      const w = lintWorld(t);
      w.lead("round", "T1");
      const stays = /has verdicts already, so the repair's commit is not on the branch yet: T1 stays at repairing/;
      assert.throws(w.toReview, stays, "the head from before the repair, linted before its QA verdict");
      w.lint(w.first, "lint-pass");
      assert.deepEqual(w.kinds(w.first), ["lint-pass", "qa-fail", "lint-pass"]);
      assert.throws(w.toReview, stays, "the same head, linted again after its QA verdict");
      const checked = w.commit({ "b.js": "f(3);\n" });
      w.lint(checked, "lint-pass");
      w.owner("verdict", "T1", "--sha", checked, "--kind", "checks-pass", "--pr", "5");
      assert.throws(w.toReview, stays, "a checks verdict counts, as before");
      const repair = w.commit({ "a.js": code });
      w.lint(repair, kind);
      assert.deepEqual(w.kinds(repair), [kind]);
      assert.match(w.toReview(), /^T1 reviewing /);
      assert.deepEqual(w.kinds(repair), [kind], "the lint row stays in the ledger");
    });
  }

  test(`${name}: T1570: a lint row on a new head does not let a lead record a review there while a finding waits for its round`, (t) => {
    const w = lintWorld(t), repair = w.commit({ "a.js": "f(2);\n" });
    w.lint(repair, "lint-pass");
    assert.match(w.qaRun(w.first, "qa-pass")(), /^T1 qa-pass /, "the other reports of the reviewed head still count");
    assert.throws(w.qaRun(repair, "qa-pass"), /T1 has a medium or high finding triaged fix and is not repairing: run round T1 first, then repair/);
    assert.deepEqual(w.kinds(repair), ["lint-pass"]);
  });

  once(`${name}: T1369: a finding moved in before the build joins the brief, and the lead's first qa verdict closes it with no round`, (t) => {
    const w = world(t, own, other);
    w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD);
    w.owner("run", "add", "T1", "--role", "qa");
    w.owner("finding", "add", "T1", ...QA);
    assert.match(w.owner("finding", "move", "T1", "F-T1-1", "--to", "later"), / · in the brief: F-T2-1 \(medium, qa\)$/);
    w.owner("task", "T2", "set", "state=briefed");
    const lead = w.owner("run", "add", "T2", "--role", "lead").split(" ")[0];
    for (const state of ["building", "reviewing"]) w.lead(lead, "task", "T2", "set", `state=${state}`);
    w.lead(lead, "task", "T2", "set", "pr=5");
    assert.throws(() => w.lead(lead, "round", "T2"), /T2 has no open findings marked fix/);
    const check = w.lead(lead, "run", "add", "T2", "--role", "qa").split(" ")[0];
    own.keepReport(w.project, { task: "T2", run: check, role: "qa", sha: SHA, text: reportFor("qa-pass") }, w.env);
    w.lead(lead, "run", "done", check, "--status", "done", "--tokens", "1");
    assert.match(w.lead(lead, "verdict", "T2", "--sha", SHA, "--kind", "qa-pass", "--cycle", "1", "--pr", "5", "--run", check), / · F-T2-1 moved in before the build: closed, confirmed fixed$/);
  });

  once(`${name}: F-T604-1: a write with a quoted value, read as the shell reads it, gives the plain write's result on both providers`, (t) => {
    const w = world(t, own, other);
    const words = (line) => shellCommands(line)[0].words;
    assert.match(w.owner(...words('task add --title "two words" --name "First name" --size small --priority P2')), /^T1 framed .* · chief C1$/);
    assert.match(w.intruder(...words('task add --title "two more" --name "Second name" --size small --priority P2')), /^T2 framed .* · chief C2$/);
    assert.throws(() => w.nobody(...words('task add --title "two words" --size small --priority P2')), NO_CHIEF);
    w.owner("run", "add", "T1", "--role", "qa");
    for (const line of [`gate add T1 --message ${QUESTION} --question "a question?" --options "a|b" --recommend a`, 'finding add T1 --source sage --severity low --summary "a problem"']) {
      const before = w.tables();
      assert.throws(() => w.intruder(...words(line)), /^Error: T1 belongs to chief C1 .* works on it, .*\.$/, line);
      assert.throws(() => w.nobody(...words(line)), NO_CHIEF, line);
      assert.equal(w.tables(), before, line);
      w.owner(...words(line));
      assert.notEqual(w.tables(), before, line);
    }
  });
}


test("F-T618-2: the logbook check sees a take that publishes between its reads of the tables", async (t) => {
  const w = world(t, claude, codex);
  w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD);
  const fs = (await import("node:fs")).default, { syncBuiltinESMExports } = await import("node:module");
  const runs = join(w.dir, "runs.tsv"), openSync = fs.openSync;
  t.after(() => { fs.openSync = openSync; syncBuiltinESMExports(); });
  fs.openSync = (path, ...rest) => {
    if (path === runs) {
      mkdirSync(join(w.dir, "pickup-requests"), { recursive: true });
      writeFileSync(join(w.dir, "pickup-requests", `${"a".repeat(64)}.json`), "{}");
    }
    return openSync(path, ...rest);
  };
  syncBuiltinESMExports();
  assert.throws(() => w.owner("log", "T1", "x", "--why", "y"), /A session took a task while this logbook was read\. Retry the read\./);
});


test("F-T604-18: a provider's command gives the real cause of a refusal: a damaged chiefs.tsv, a busy lock, or a lead with no lead run", (t) => {
  const w = world(t, codex, claude);
  const argv = ["task", "add", "--name", tname(), "--title", "a", ...ADD, `--project=${w.project}`];
  const refused = (actor) => {
    const { code, text } = codex.withLock(w.dir, () => codex.command(argv, w.env, { project: w.project, ...actor }));
    assert.equal(code, 1, text);
    return text;
  };
  assert.match(refused({ native: "a-new-session" }), /^sage: the logbook is busy: /);
  assert.equal(codex.command(["task", "T1", "set", "title=x", `--project=${w.project}`], w.env, { project: w.project, native: "session-a", leadTask: "T1" }).text,
    "sage: T1 has no running lead run, so this lead writes nothing. Report to your chief. Nothing changed.");
  writeFileSync(join(w.dir, "chiefs.tsv"), "id\tother\n");
  const { code, text } = codex.command(argv, w.env, { project: w.project, native: "session-a" });
  assert.equal(code, 1);
  assert.match(text, /chiefs\.tsv is damaged, so sage cannot tell which chief owns a task/);
});

test("F-T604-19: the stop writer keeps a report with no chief on a shared logbook, and the chief cell stays", (t) => {
  const w = world(t, codex, claude);
  w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD);
  w.owner("run", "add", "T1", "--role", "implementer", "--branch", "codex/t1-report");
  w.owner("run", "add", "T1", "--role", "qa", "--branch", "codex/t1-report");
  codex.keepReport(w.project, { task: "T1", run: "R2", role: "qa", sha: SHA, text: "STATUS done" }, w.env);
  assert.equal(JSON.parse(readFileSync(join(w.dir, "kept", "R2.json"), "utf8")).text, "STATUS done");
  assert.deepEqual(["R1", "R2"].map((id) => row(w.cells("runs"), id).chief), ["C1", "C1"]);
  assert.equal(row(w.cells("tasks"), "T1").chief, "C1");
});

test("F-T604-19: parallel processes get unique chiefs, the same ones on a repeat, one claim, and no lost task", async (t) => {
  const w = world(t, claude, codex);
  const script = (tool) => `const m = await import(${JSON.stringify(pathToFileURL(tool).href)}); console.log((m.tool ?? m).chiefFor(${JSON.stringify(w.project)}, process.argv[1]));`;
  const CLAUDE = TOOL, CODEX = at("../plugins/sage-codex/skills/sage/sage.mjs");
  const start = (args) => new Promise((done) => {
    const child = spawn("node", args, { env: w.env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (b) => { out += b; });
    child.stderr.on("data", (b) => { out += b; });
    child.on("close", () => done(out.trim()));
  });
  const all = async (jobs) => {
    const outs = await Promise.all(jobs.map(start));
    for (const [k, out] of outs.entries()) if (/logbook is busy/.test(out)) outs[k] = await start(jobs[k]);
    return outs;
  };
  const jobs = Array.from({ length: 12 }, (_, k) => ["--input-type=module", "-e", script(k % 2 ? CODEX : CLAUDE), `parallel-${k}`]);
  const ids = await all(jobs);
  assert.deepEqual([...ids].sort((a, b) => a.slice(1) - b.slice(1)), Array.from({ length: 12 }, (_, k) => `C${k + 3}`), "world's two chiefs, then twelve new ones");
  assert.deepEqual(await all(jobs), ids, "a repeat is the same chief");

  w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD);
  writeFileSync(join(w.dir, "tasks.tsv"), w.cells("tasks").replace(/\tC1\n/, "\t\n"));
  const picks = await all(ids.slice(0, 8).map((id) => [TOOL, "pickup", "T1", "--chief", id, "--project", w.project]));
  assert.equal(picks.filter((c) => /^T1 taken by C\d+ \(\w+\)\./.test(c)).length, 1, picks.join("\n"));
  assert.equal(picks.filter((c) => /^sage: T1 belongs to chief C\d+ /.test(c)).length, 7, picks.join("\n"));

  await all(ids.slice(0, 10).map((id, k) => [TOOL, "task", "add", "--name", tname(), "--title", `t${k}`, ...ADD, "--chief", id, "--project", w.project]));
  const rows = w.cells("tasks").trim().split("\n").slice(1).map((line) => line.split("\t")[0]);
  assert.deepEqual(rows, Array.from({ length: 11 }, (_, k) => `T${k + 1}`), "each parallel task add has its row and its own id");
});

test("T1255: a Claude chief and a Codex chief add the same name at once: one adds it, the other is refused; neither renames the other's task", async (t) => {
  const w = world(t, claude, codex);
  const add = (tool, chief, title) => new Promise((done) => {
    const child = spawn("node", [tool, "task", "add", "--name", "Same name", "--title", title, ...ADD, "--chief", chief, "--project", w.project], { env: w.env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (b) => { out += b; });
    child.stderr.on("data", (b) => { out += b; });
    child.on("close", (code) => done({ code, out: out.trim() }));
  });
  const jobs = [() => add(TOOL, w.chief, "from Claude"), () => add(CODEX_TOOL, w.rival, "from Codex")];
  const outs = await Promise.all(jobs.map((job) => job()));
  for (let k = 0; k < 3; k++) for (const [i, o] of outs.entries()) if (/logbook is busy/.test(o.out)) outs[i] = await jobs[i]();
  const won = outs.filter((o) => o.code === 0), lost = outs.filter((o) => o.code === 1);
  assert.equal(won.length, 1, outs.map((o) => o.out).join("\n"));
  assert.match(won[0].out, /^T1 framed .* · chief C[12]$/);
  assert.equal(lost.length, 1, outs.map((o) => o.out).join("\n"));
  assert.match(lost[0].out, /the name "Same name" is the name of T1 already/);
  assert.deepEqual(w.cells("tasks").trim().split("\n").slice(1).map((l) => l.split("\t")[0]), ["T1"], "the refused add writes no task");

  w.owner("task", "add", "--name", "Owner task", "--title", "mine", ...ADD);
  const own = row(w.cells("tasks"), "T2").chief, before = w.tables();
  assert.equal(own, "C1");
  assert.throws(() => w.intruder("task", "T2", "set", "name=Taken name"), /^Error: T2 belongs to chief C1 /);
  const file = join(w.base, "names.txt");
  writeFileSync(file, "T2 Taken name\n");
  assert.throws(() => w.intruder("task", "names", "--file", file), /has 1 bad line, so no task changed:\n  line 1: T2 belongs to chief C1 /);
  assert.throws(() => w.nobody("task", "names", "--file", file), NO_CHIEF, "a naming pass is a chief's write");
  assert.equal(w.tables(), before);
  assert.match(w.owner("task", "names", "--file", file), /^1 task named: T2\./);
  assert.equal(row(w.cells("tasks"), "T2").name, "Taken name");
});

test("F-T604-19: an older sage, whose tables have no chief column, refuses to write a shared logbook and says to update; its reads go on", async (t) => {
  const w = world(t, claude, codex);
  w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD);
  const plugin = join(w.base, "older");
  cpSync(at("../plugins/sage-codex"), plugin, { recursive: true });
  const state = join(plugin, "core/state.mjs"), source = readFileSync(state, "utf8");
  const older = source.replace("const SPARSE = { tasks: [\"name\", CHIEF_COLUMN, \"offer\", RELEASE_COLUMN, \"request\", \"cause\", \"fault\"], runs: [CHIEF_COLUMN, CHECKOUT_COLUMN, ADMITTED_COLUMN, \"failure\", ...SPEND_FIELDS, \"result\", \"result_sha\"],", "const SPARSE = { tasks: [\"name\", \"offer\", RELEASE_COLUMN, \"request\", \"cause\", \"fault\"],");
  assert.notEqual(older, source, "the fixture removes the column");
  writeFileSync(state, older);
  const { tool } = await import(pathToFileURL(join(plugin, "skills/sage/sage.mjs")).href);
  const run = (...args) => tool.sage([...args, "--project", w.project], w.env);
  const before = w.tables();
  for (const args of [["task", "T1", "set", "title=x"], ["task", "add", "--name", tname(), "--title", "b", ...ADD], ["log", "T1", "a decision", "--why", "w"]]) {
    assert.throws(() => run(...args), /tasks\.tsv has columns that this version of sage does not know \(chief\).*Update the sage plugin/, args.join(" "));
  }
  assert.equal(w.tables(), before, "nothing changed");
  assert.match(run("status"), /tasks {3}1/);
  assert.match(run("task", "T1"), /^T1 framed /);
  assert.equal(run("logbook"), w.dir);
});

function hookWorld(t) {
  const w = scratch(t);
  const bin = join(w.base, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), `#!/bin/sh\ncase "$*" in *headRefName*) printf '{"headRefName":"sage/t1-a","isCrossRepository":false}';; *) exec '${fileURLToPath(new URL("fixtures/fake-gh/gh", import.meta.url))}' "$@";; esac\n`, { mode: 0o755 });
  const env = { ...w.env, PATH: `${bin}:${w.env.PATH}`, SAGE_HOOKS_STATE: join(w.base, "hooks") };
  const send = (event, session = "s1") => {
    const r = spawnSync("node", LAUNCHER, { input: JSON.stringify({ session_id: session, cwd: w.project, ...event }), env, encoding: "utf8", timeout: 60_000 });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout) : undefined;
  };
  const denied = (out) => out?.hookSpecificOutput?.permissionDecision === "deny" ? out.hookSpecificOutput.permissionDecisionReason : undefined;
  const said = (command, session, more = {}) => {
    const out = send({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command, description: "kept" }, ...more }, session), given = out?.hookSpecificOutput?.updatedInput;
    const [added] = / --(?:lead|chief)=\S+/.exec(given?.command ?? "") ?? [];
    if (given) assert.deepEqual([given.description, given.command.replace(added, "")], ["kept", command], "the hook adds one option to the command and keeps the other fields");
    return denied(out) ?? (given && `added ${added.trim()}`);
  };
  const bash = (command, session, more) => said(`node ${TOOL} ${command}`, session, more);
  return { ...w, env, send, said, bash, denied };
}

test("T1491: a fresh Claude session in sage mode gets its first sample, because the hook adds its chief row as at any chief write; another chief's id, another project's id and an unshared logbook stay refused", t => {
  const w = hookWorld(t);
  const args = (project, request, ...more) => ["preview", ...more, "--project", project, "--json", JSON.stringify(request)];
  const line = words => words.slice(0, -1).join(" ") + " '" + words.at(-1) + "'";
  const run = words => {
    const output = owned(w, "Claude", ...words);
    assert.equal(output.status, 0, output.stderr);
    return JSON.parse(output.stdout);
  };
  w.send({ hook_event_name: "UserPromptSubmit", prompt: "sage mode" }, "s1");
  claude.sage(["link", "--separate", "--project", w.project], w.env);
  const dir = claude.storeDir(w.project, w.env), chiefs = join(dir, "chiefs.tsv");
  const old = claude.chiefFor(w.project, "old", w.env);
  claude.sage(["task", "add", "--name", tname(), "--title", "theirs", ...ADD, "--chief", old, "--project", w.project], w.env);
  const tasks = readFileSync(join(dir, "tasks.tsv"), "utf8");
  assert.equal(w.bash(line(args(w.project, picker)), "s1"), "added --chief=C2");
  assert.match(readFileSync(chiefs, "utf8"), /^C2\tclaude\ts1\t/m, "the first preview adds this session's row");
  assert.match(w.bash(line(args(w.project, picker, "--chief", old)), "s1"), /this session is chief C2, not "?C1"?: give --chief C2/);
  assert.equal(w.bash(line(args(w.project, picker, "--chief", "C2")), "s1"), undefined);
  const a = run(args(w.project, picker, "--chief", "C2"));
  assert.deepEqual(a.observed, { visible: ["or", "me"], selected: "me", label: "Portland", detail: "Maine", destination: "place" });
  assert.equal(fileURLToPath(a.url), a.path);
  assert.deepEqual(run(args(w.project, region(a), "--chief", "C2")).observed.visible, ["me"]);
  assert.deepEqual(run(args(w.project, readKey("places"), "--chief", "C2")), a);
  assert.equal(readFileSync(join(dir, "tasks.tsv"), "utf8"), tasks, "the sample picks up no task and changes no owner");
  w.send({ hook_event_name: "UserPromptSubmit", prompt: "sage mode" }, "old");
  claude.sage(["task", "T1", "set", "state=briefed", "--chief", old, "--project", w.project], w.env);
  claude.sage(["run", "add", "T1", "--role", "lead", "--chief", old, "--project", w.project], w.env);
  const start = { subagent_type: "sage:lead", name: "lead-T1", description: "lead-T1", prompt: "GOAL a\nSCOPE b\nCONTEXT c\nDECISIONS d\nACCEPTANCE e\nVERIFY f\nBUDGET 1 hour of agent time\nFORBIDDEN g\nREPORT h\nSTANDING i", run_in_background: true };
  assert.equal(w.denied(w.send({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: start, tool_use_id: "start-1" }, "old")), undefined);
  w.send({ hook_event_name: "PostToolUse", tool_name: "Agent", tool_use_id: "start-1", tool_response: { status: "async_launched", agentId: "lead-1" } }, "old");
  w.send({ hook_event_name: "SubagentStart", agent_id: "lead-1", agent_type: "sage:lead" }, "old");
  assert.equal(w.bash("preview --json x", "old", { agent_id: "lead-1", agent_type: "sage:lead" }), "added --lead=R1", "the state tool answers it");
  assert.match(owned(w, "Claude", ...args(w.project, picker, "--lead", "R1")).stderr, /A preview needs an existing chief of this shared project/);
  assert.equal(w.bash("preview --json x", "old", { agent_id: "impl-1", agent_type: "sage:implementer" }), undefined, "the state tool answers it");
  const other = join(w.base, "other");
  gitRepo(other);
  assert.equal(w.bash(line(args(other, picker)), "s1"), undefined, "an unshared logbook has no chief for the hook to name");
  assert.match(owned(w, "Claude", ...args(other, picker)).stderr, /preview needs an existing chief of this shared project/);
  claude.sage(["link", "--separate", "--project", other], w.env);
  for (const session of ["q1", "q2"]) claude.chiefFor(other, session, w.env);
  assert.match(w.bash(line(args(other, picker, "--chief", "C2")), "s1"), /this session is chief C3, not "?C2"?: give --chief C3/, "a chief id belongs to one project");
});

test("T1474: a Codex preview adds the session's chief row, but never for a lead, another project or an unshared logbook", t => {
  const legacy = scratch(t);
  codex.sage(["init", "--project", legacy.project], legacy.env);
  const argv = project => ["preview", "--json", JSON.stringify(picker), "--project", project];
  assert.throws(() => codex.actorOptions(legacy.project, argv(legacy.project), { native: "fresh" }, legacy.env), /preview needs/);
  assert.equal(existsSync(join(codex.storeDir(legacy.project, legacy.env), "chiefs.tsv")), false);
  const w = world(t, codex, claude), file = join(w.dir, "chiefs.tsv"), before = readFileSync(file, "utf8");
  assert.throws(() => codex.actorOptions(w.project, argv(w.project), { native: "fresh", leadTask: "T1" }, w.env), /preview needs/);
  assert.throws(() => codex.actorOptions(w.project, argv(legacy.project), { native: "fresh" }, w.env), /preview needs/);
  assert.equal(readFileSync(file, "utf8"), before);
  assert.deepEqual(codex.actorOptions(w.project, argv(w.project), { native: "fresh" }, w.env), ["--chief=C3"]);
  assert.match(readFileSync(file, "utf8").slice(before.length), /^C3\tcodex\tfresh\t[^\n]+\n$/);
});

test("the Claude hook adds the session's row at its first write, adds its id to the write, and refuses another chief's id; a read, a gate answer and a legacy project pass", (t) => {
  const w = hookWorld(t);
  assert.equal(w.bash("task add --title a --size small --priority P2 --project " + w.project), undefined, "a legacy project has no chief");
  claude.sage(["link", "--separate", "--project", w.project], { ...w.env, HOME: join(w.base, "home2"), CLAUDE_CONFIG_DIR: join(w.base, "claude2") });
  assert.equal(w.bash("task add --title a --size small --priority P2"), "added --chief=C1");
  assert.equal(w.bash("task add --title a --size small --priority P2 --chief C1"), undefined);
  assert.match(w.bash("task add --title a --size small --priority P2 --chief C7"), /this session is chief C1, not "?C7"?: give --chief C1/);
  assert.equal(w.bash("task add --title a --size small --priority P2", "s2"), "added --chief=C2", "a new session id is a new chief");
  assert.equal(w.bash("task add --title a --size small --priority P2", "s1"), "added --chief=C1", "a resume keeps the id, so it is the same chief");
  assert.equal(w.bash("status"), undefined);
  assert.equal(w.bash("gate answer G1 --option 1"), "added --chief=C1", "a gate answer names the chief that applies it");
  assert.equal(w.bash("gate answer G1 --option 1 --chief C1"), undefined);
  const rows = readFileSync(join(claude.storeDir(w.project, w.env), "chiefs.tsv"), "utf8");
  assert.equal(w.bash("gate answer G1 --option 1", "s9"), undefined, "a session that is no chief here answers as the owner");
  assert.equal(readFileSync(join(claude.storeDir(w.project, w.env), "chiefs.tsv"), "utf8"), rows, "and the answer makes it no chief");
  assert.equal(w.bash("logbook repair --accept-change-loss yes"), undefined, "F-T604-20: this repair is the owner's, so it names no chief");
  assert.equal(w.bash("logbook repair --accept-loss milestones"), undefined, "F-T604-23: so is this one");
  assert.equal(w.bash("projects rebuild --accept-listing yes"), undefined, "F-T617-1: and so is the rebuild of the known project list");
});

const QUOTED = {
  "task add": ['task add --title "two words" --size small --priority P2', "task add --title word --size small --priority P2"],
  log: ['log T1 "a decision" --why "a reason"', "log T1 decision --why reason"],
  "task set": ['task T1 set state=abandoned --why "a reason"', "task T1 set state=abandoned --why reason"],
  "gate add": ['gate add T1 --question "a question?" --options "a|b" --recommend a', "gate add T1 --question question --options yes,no --recommend yes"],
  "finding add": ['finding add T1 --source sage --severity low --summary "a problem"', "finding add T1 --source sage --severity low --summary problem"],
  "standing add": ['standing add "an order"', "standing add order"],
  "milestone propose": ['milestone propose --name "a name" --goal "a goal" --pilot T1 --tasks none', "milestone propose --name name --goal goal --pilot T1 --tasks none"],
};
test("F-T604-1, F-T604-3, F-T604-13, F-T604-14: the Claude hook gives each quoted write the plain form's result", (t) => {
  const w = hookWorld(t);
  claude.sage(["link", "--separate", "--project", w.project], w.env);
  const dir = claude.storeDir(w.project, w.env), chiefs = join(dir, "chiefs.tsv");
  assert.equal(existsSync(chiefs), false);
  assert.equal(w.bash(QUOTED["task add"][0]), "added --chief=C1", "a new session's first write makes its row and gets its id");
  assert.equal(readFileSync(chiefs, "utf8").trim().split("\n").length, 2);
  const other = /^sage: this session is chief C2, not "?C1"?: give --chief C2, or leave it out and the hook adds it\.$/;
  for (const [name, [quoted, plain]] of Object.entries(QUOTED)) {
    assert.equal(w.bash(plain), w.bash(quoted), name);
    assert.equal(w.bash(`${quoted} --chief C1`), undefined, name);
    assert.equal(w.bash(`${plain} --chief C1`), undefined, name);
    assert.match(w.bash(`${quoted} --chief C1`, "s2"), other, `${name}: a new session does not write as the old chief`);
    assert.match(w.bash(`${plain} --chief C1`, "s2"), other, name);
  }
});

test("the Claude hook reads the shell's forms of one write, leaves a read and a legacy project alone, and passes a line that holds more than the state tool's own command", (t) => {
  const w = hookWorld(t);
  const legacy = 'task add --title "two words" --size small --priority P2';
  assert.equal(w.bash(`${legacy} --project ${w.project}`), undefined, "a legacy project has no chief");
  claude.sage(["link", "--separate", "--project", w.project], w.env);
  const NAMED = "added --chief=C1";
  assert.equal(w.bash('log T1 "a decision" --why="a reason"'), NAMED);
  assert.equal(w.bash(`log T1 "a decision" --why "$(cat <<'EOF'\na reason\nEOF\n)"`), NAMED);
  assert.equal(w.bash('log T1 "a decision" \\\n  --why "a reason" 2>&1'), NAMED, "a redirect before the id keeps the id an argument");
  assert.equal(w.bash('log T1 "a decision" # a note'), undefined, "an id after a comment would be no argument, so the hook adds none and the state tool asks for it");
  assert.equal(w.bash(`log T1 decision --why-file - <<'EOF'\na reason\nEOF`), undefined, "nor after a here-document");
  assert.equal(w.bash('status "--project" .'), undefined);
  assert.equal(w.bash('task "T1"'), undefined);
  assert.equal(w.bash('gate answer "G1" --option 1'), NAMED);
  const raw = (command) => w.said(command);
  assert.equal(raw(`node "${TOOL}" task add --title "two words" --size small --priority P2`), NAMED, "a quoted path is the tool too");
  assert.equal(raw(`cd /tmp && node ${TOOL} task add --title "two words" --size small --priority P2`), undefined, "not one command: the state tool refuses it");
  assert.equal(raw(`node ${TOOL} task add --title "open`), undefined, "a line that the reader cannot read");
  assert.equal(raw('node other.mjs task add --title "two words"'), undefined, "another program");
});

test("F-T618-17: in the Claude hook the gh pr merge of the chief before a take refuses and names the owning chief; a legacy project and the owning chief merge as before", (t) => {
  const w = hookWorld(t);
  const sage = (...args) => claude.sage([...args, "--project", w.project], w.env);
  for (const session of ["s1", "s2"]) for (const prompt of ["sage mode", "autopilot on"]) w.send({ hook_event_name: "UserPromptSubmit", prompt }, session);
  const verified = (...chief) => {
    const cli = (...args) => sage(...args, ...chief), keep = (fields) => claude.keepReport(w.project, fields, w.env);
    cli("task", "add", "--name", tname(), "--title", "a", ...ADD);
    for (const cycle of ["1", "2"]) for (const kind of ["checks-pass", "review-clean", "qa-pass"]) cli(...backed(["verdict", "T1", "--sha", SHA, "--kind", kind, "--cycle", cycle, "--pr", "41"], { cli, keep }));
  };
  const merge = (session) => w.denied(w.send({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: `gh pr merge 41 --squash --delete-branch --match-head-commit ${SHA}` } }, session));
  sage("init");
  verified();
  assert.equal(merge("s1"), undefined, "a legacy project has no chief");
  assert.equal(merge("s2"), undefined, "so any session merges there");
  rmSync(claude.storeDir(w.project, w.env), { recursive: true });
  sage("link", "--separate");
  const first = claude.chiefFor(w.project, "s1", w.env), second = claude.chiefFor(w.project, "s2", w.env);
  verified("--chief", first);
  assert.equal(merge("s1"), undefined, "the owning chief merges");
  assert.match(merge("s2"), /^sage: hard rule 2 .*: the merge check refuses: T1 belongs to chief C1 \(claude\), not to C2\. Nothing changed\./, "a chief that never owned it");
  sage("pickup", "T1", "--why", "take it", "--chief", second);
  assert.match(merge("s1"), /^sage: hard rule 2 .*: the merge check refuses: T1 belongs to chief C2 \(claude\), not to C1\. Nothing changed\. T1 "[^"]+" \(.*\) is not free: /, "the chief before");
  assert.equal(merge("s2"), undefined, "the new owning chief merges");
  for (const prompt of ["sage mode", "autopilot on"]) w.send({ hook_event_name: "UserPromptSubmit", prompt, session_id: undefined });
  const anonymous = w.denied(w.send({ hook_event_name: "PreToolUse", tool_name: "Bash", session_id: undefined, tool_input: { command: `gh pr merge 41 --squash --delete-branch --match-head-commit ${SHA}` } }));
  assert.match(anonymous ?? "", /^sage: hard rule 2 .*: the merge check refuses: the merge check refuses every merge, because sage has no session identity for this chief/, "F-T618-27: an event with no session id gets no pass on a shared logbook");
});

test("F-T618-26: an ended task of another chief on the same SHA never bars a live task's merge; a live one still does", (t) => {
  const w = world(t, claude, claude);
  const keep = (fields) => claude.keepReport(w.project, fields, w.env);
  const verified = (cli) => {
    cli("task", "add", "--name", tname(), "--title", "a", ...ADD);
    const id = `T${w.cells("tasks").trim().split("\n").length - 1}`;
    for (const kind of ["checks-pass", "review-clean", "qa-pass"]) cli(...backed(["verdict", id, "--sha", SHA, "--kind", kind, "--pr", "41"], { cli, keep }));
    return id;
  };
  const mine = verified(w.owner), theirs = verified(w.intruder);
  const check = (session) => claude.mergeCheck(SHA, w.env, { pr: "41", project: w.project, session });
  assert.match(check("session-b").reason, new RegExp(`${mine} belongs to chief C1 \\(claude\\), not to C2`), "a live task of another chief bars the merge");
  for (const state of ["merged", "concluded", "abandoned"]) {
    const [head, ...lines] = w.cells("tasks").split("\n"), at = head.split("\t").indexOf("state");
    writeFileSync(join(w.dir, "tasks.tsv"), [head, ...lines.map((l) => (l.startsWith(`${mine}\t`) ? l.split("\t").with(at, state).join("\t") : l))].join("\n"));
    assert.equal(row(w.cells("tasks"), mine).state, state);
    assert.doesNotMatch(check("session-b").reason, /belongs to chief/, `a ${state} task bars nothing`);
  }
  assert.ok(theirs);
});

test("the Claude hook adds the chief to a take, adds none to a gate answer, and keeps a late report of any role at the stop", (t) => {
  const w = hookWorld(t);
  const sage = (...args) => claude.sage([...args, "--project", w.project], w.env);
  sage("link", "--separate");
  assert.equal(w.bash("pickup"), undefined, "sage pickup alone only reads");
  for (const line of ["pickup T1", 'pickup T1 --why "take it"']) {
    assert.equal(w.bash(line), "added --chief=C1", line);
    assert.match(w.bash(`${line} --chief C7`), /this session is chief C1/, line);
  }
  w.send({ hook_event_name: "UserPromptSubmit", prompt: "sage mode" });
  const chief = claude.chiefFor(w.project, "s1", w.env);
  sage("task", "add", "--name", tname(), "--title", "a", ...ADD, "--chief", chief);
  sage("task", "T1", "set", "state=briefed", "--chief", chief);
  sage("task", "T1", "set", "state=building", "branch=sage/t1-a", "--chief", chief);
  sage("run", "add", "T1", "--role", "implementer", "--branch", "sage/t1-a", "--chief", chief);
  const start = { subagent_type: "sage:implementer", description: "build", prompt: "Run R1 · task T1 (build)\nGOAL a\nSCOPE b\nCONTEXT c\nDECISIONS d\nACCEPTANCE e\nVERIFY f\nBUDGET 1 hour of agent time\nFORBIDDEN g\nREPORT h\nSTANDING i", run_in_background: true };
  assert.equal(w.denied(w.send({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: start, tool_use_id: "start-1" })), undefined);
  w.send({ hook_event_name: "PostToolUse", tool_name: "Agent", tool_use_id: "start-1", tool_response: { status: "async_launched", agentId: "agent-1" } });
  w.send({ hook_event_name: "SubagentStart", agent_id: "agent-1", agent_type: "sage:implementer" });
  sage("run", "done", "R1", "--status", "failed", "--why", "stopped", "--chief", chief);
  const text = "STATUS done\nRESULT done\nEVIDENCE e\nFINDINGS none\nQUESTIONS none\nNOT VERIFIED n\nBRANCH b";
  w.send({ hook_event_name: "SubagentStop", agent_id: "agent-1", agent_type: "sage:implementer", last_assistant_message: text, stop_hook_active: false });
  const kept = join(claude.storeDir(w.project, w.env), "kept", "R1.json");
  assert.equal(JSON.parse(readFileSync(kept, "utf8")).text, text, "the stop after the run's end keeps the report");
});

test("the Claude hook adds a lead's own lead run to its write in a shared logbook, also in a chain, and the state tool checks each other write; the lead's start gives the project its commit identity", (t) => {
  const w = hookWorld(t);
  const sage = (...args) => claude.sage([...args, "--project", w.project], w.env);
  const local = (key) => spawnSync("git", ["-C", w.project, "config", "--local", "--get", key], { encoding: "utf8" }).stdout.trim();
  sage("link", "--separate");
  w.send({ hook_event_name: "UserPromptSubmit", prompt: "sage mode" });
  const chief = claude.chiefFor(w.project, "s1", w.env);
  sage("config", "commit_email=12345+someone@users.noreply.github.com", "commit_name=Some One", "--chief", chief);
  assert.deepEqual([local("user.email"), local("user.name")], ["", ""], "no identity before an agent starts");
  sage("task", "add", "--name", tname(), "--title", "a", ...ADD, "--chief", chief);
  sage("task", "T1", "set", "state=briefed", "--chief", chief);
  sage("run", "add", "T1", "--role", "lead", "--chief", chief);
  const start = { subagent_type: "sage:lead", name: "lead-T1", description: "lead-T1", prompt: "GOAL a\nSCOPE b\nCONTEXT c\nDECISIONS d\nACCEPTANCE e\nVERIFY f\nBUDGET 1 hour of agent time\nFORBIDDEN g\nREPORT h\nSTANDING i", run_in_background: true };
  assert.equal(w.denied(w.send({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: start, tool_use_id: "start-1" })), undefined);
  w.send({ hook_event_name: "PostToolUse", tool_name: "Agent", tool_use_id: "start-1", tool_response: { status: "async_launched", agentId: "lead-1" } });
  w.send({ hook_event_name: "SubagentStart", agent_id: "lead-1", agent_type: "sage:lead" });
  assert.deepEqual([local("user.email"), local("user.name")], ["12345+someone@users.noreply.github.com", "Some One"], "the lead's start writes the project's identity into the repository's config");
  const tree = join(w.base, "tree");
  execFileSync("git", ["-C", w.project, "worktree", "add", "-q", "-b", "sage/t1-tree", tree]);
  execFileSync("git", ["-C", tree, "commit", "-q", "--allow-empty", "-m", "by an agent"], { env: { ...w.env, HOME: join(w.base, "agent-home"), GIT_CONFIG_GLOBAL: "/dev/null" } });
  assert.equal(execFileSync("git", ["-C", tree, "log", "-1", "--format=%an <%ae> %cn <%ce>"], { encoding: "utf8" }).trim(), "Some One <12345+someone@users.noreply.github.com> Some One <12345+someone@users.noreply.github.com>", "a task worktree commits with it, also with a scratch home");
  const lead = { agent_id: "lead-1", agent_type: "sage:lead" };
  assert.equal(w.bash("task T1 set state=building", "s1", lead), "added --lead=R1");
  for (const given of ["--lead R1", "--lead R9", `--chief ${chief}`, `--lead R1 --chief ${chief}`]) assert.equal(w.bash(`task T1 set state=building ${given}`, "s1", lead), undefined, `the state tool checks ${given}`);
  assert.equal(w.said(`cd ${w.project} && node ${TOOL} task T1 set state=building | tail -1`, "s1", lead), "added --lead=R1", "a chain and a pipe");
  assert.equal(w.bash("standing add order", "s1", lead), "added --lead=R1");
  assert.throws(() => sage("standing", "add", "order", "--lead", "R1"), /is not on a lead's list/, "the state tool answers it");
  assert.equal(w.bash("task T1 set state=building", "s1", { agent_id: "qa-1", agent_type: "sage:qa" }), undefined);
  assert.throws(() => sage("task", "T1", "set", "state=building"), /--chief/, "a write that names no owner");
});

test("T1604: a lead that is quiet for over an hour keeps its link when another session starts an agent of another task; a lead with no link reads the cause and its next step", (t) => {
  const w = hookWorld(t), [chief, other] = ["s1", "s2"].map((session) => (w.send({ hook_event_name: "UserPromptSubmit", prompt: "sage mode" }, session), session));
  const sage = (...args) => claude.sage([...args, "--project", w.project], w.env);
  sage("link", "--separate");
  const ids = Object.fromEntries([chief, other].map((session) => [session, claude.chiefFor(w.project, session, w.env)]));
  const leadRun = (task, session) => sage("run", "add", task, "--role", "lead", "--chief", ids[session]);
  for (const [task, session] of [["T1", chief], ["T2", other], ["T3", other]]) {
    sage("task", "add", "--name", tname(), "--title", "a", ...ADD, "--chief", ids[session]);
    sage("task", task, "set", "state=briefed", "--chief", ids[session]);
    leadRun(task, session);
  }
  const start = (task, session, agentId) => {
    const names = { name: `lead-${task}`, description: `lead-${task}` }, call = { tool_name: "Agent", tool_use_id: `call-${agentId}` };
    const why = w.denied(w.send({ hook_event_name: "PreToolUse", tool_input: { subagent_type: "sage:lead", prompt: "GOAL a", ...names }, ...call }, session));
    if (!why) w.send({ hook_event_name: "PostToolUse", tool_response: { status: "async_launched", agentId }, ...call }, session);
    return why;
  };
  const quiet = () => {
    const slots = join(w.env.SAGE_HOOKS_STATE, "slots"), old = new Date(Date.now() - 180 * 60_000);
    for (const slot of readdirSync(slots)) utimesSync(join(slots, slot), old, old);
  };
  const lead = { agent_id: "lead-1", agent_type: "sage:lead" }, write = (agent = lead) => w.bash("task T1 set state=building", chief, agent);
  assert.equal(start("T1", chief, "lead-1"), undefined);
  quiet();
  assert.equal(start("T2", other, "lead-2"), undefined);
  assert.equal(write(), "added --lead=R1", "its run still runs, so its link stays");
  quiet();
  sage("run", "done", "R1", "--status", "failed", "--why", "stopped", "--chief", ids[chief]);
  assert.equal(start("T3", other, "lead-3"), undefined);
  assert.equal(write(), undefined, "its run ended, so it has no link");
  assert.throws(() => sage("task", "T1", "set", "state=building"), /with the tool's full path and not a variable, .*If a lead's write in that form is still refused, its run is not linked to it any more: the lead ends with STATUS blocked, and its chief starts a new lead run\.$/);
  leadRun("T1", chief);
  assert.equal(start("T1", chief, "lead-4"), undefined, "a fresh lead starts at once");
  assert.equal(write({ ...lead, agent_id: "lead-4" }), "added --lead=R4");
});

test("T928: one lead policy in core: a lead's write to another task, a command off its list and a wrong state move get the same plain reason from the state tool of each provider and the Codex server; the Claude hook leaves it to the state tool", async (t) => {
  const w = hookWorld(t);
  const { callerRefusal: refusal } = await import(at("../plugins/sage-codex/hooks/gate-hook.mjs"));
  const { argvFor } = await import(at("../plugins/sage-codex/mcp/state-server.mjs"));
  const callerRefusal = (caller, name, input) => refusal(caller, name, argvFor(name, input));
  const sage = (...args) => claude.sage([...args, "--project", w.project], w.env);
  sage("link", "--separate");
  w.send({ hook_event_name: "UserPromptSubmit", prompt: "sage mode" });
  const chief = claude.chiefFor(w.project, "s1", w.env);
  for (const title of ["mine", "theirs"]) sage("task", "add", "--name", tname(), "--title", title, ...ADD, "--chief", chief);
  sage("task", "T1", "set", "state=briefed", "--chief", chief);
  sage("run", "add", "T1", "--role", "lead", "--chief", chief);
  const start = { subagent_type: "sage:lead", name: "lead-T1", description: "lead-T1", prompt: "GOAL a\nSCOPE b\nCONTEXT c\nDECISIONS d\nACCEPTANCE e\nVERIFY f\nBUDGET 1 hour of agent time\nFORBIDDEN g\nREPORT h\nSTANDING i", run_in_background: true };
  assert.equal(w.denied(w.send({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: start, tool_use_id: "start-1" })), undefined);
  w.send({ hook_event_name: "PostToolUse", tool_name: "Agent", tool_use_id: "start-1", tool_response: { status: "async_launched", agentId: "lead-1" } });
  w.send({ hook_event_name: "SubagentStart", agent_id: "lead-1", agent_type: "sage:lead" });
  const lead = { agent_id: "lead-1", agent_type: "sage:lead" }, caller = { role: "lead", task: "T1", run: "R1", project: realpathSync(w.project) };
  const before = readFileSync(join(claude.storeDir(w.project, w.env), "tasks.tsv"), "utf8");
  for (const [words, name, input, reason] of [
    [["round", "T2"], "round", { task: "T2" }, "T2 is not of T1, and a lead records only its own task. Report to your chief what T2 needs."],
    [["gate", "add", "--message", QUESTION, "T1", "--question", "q", "--options", "a|b", "--recommend", "a"], "gate_add", { message: QUESTION, task: "T1", question: "q", options: "a|b", recommend: "a" },
      '"gate add" is not on a lead\'s list. A lead records only its own task, with run add, run done, finding add, finding close, finding triage, verdict, lint, round, pages, and task set of state, branch, pr. Put what else the logbook needs in your report.'],
    [["task", "T1", "set", "state=verified"], "task_set", { task: "T1", fields: { state: "verified" } }, "T1 is briefed: a lead moves it only to building."],
  ]) {
    for (const [provider, tool] of [["Claude", claude], ["Codex", codex]]) {
      assert.throws(() => tool.sage([...words, "--project", w.project, "--lead", "R1"], w.env), { message: `${reason} Nothing changed.` }, `the ${provider} state tool: ${words.join(" ")}`);
    }
    assert.equal(w.bash([...words.map((word) => (word.includes("|") ? "a,b" : word)), "--lead", "R1"].join(" "), "s1", lead), undefined, `the Claude hook: ${words.join(" ")}`);
    assert.equal(callerRefusal(caller, name, { project: w.project, ...input }), undefined, `the Codex gate: ${name}`);
  }
  assert.equal(readFileSync(join(claude.storeDir(w.project, w.env), "tasks.tsv"), "utf8"), before, "nothing changed");
  assert.equal(w.bash("task T1 set state=building --lead R1", "s1", lead), undefined);
  assert.equal(callerRefusal(caller, "merge_check", { project: w.project, sha: "0".repeat(40), pr: 41 }), undefined, "T1239: a Codex lead reads the merge check, which names a docs-only head");
  assert.equal(w.bash(`merge-check --sha ${"0".repeat(40)} --pr 41`, "s1", lead), undefined, "T1239: a Claude lead reads the merge check too");
  assert.match(codex.sage(["task", "T1", "set", "state=building", "--project", w.project, "--lead", "R1"], w.env), /^T1 building/);
});

test("T927, T1282: the Claude chief runs worktrees and its prune with no --chief in a shared logbook; a lead and a helper read the list (a read form)", (t) => {
  const w = hookWorld(t);
  const sage = (...args) => claude.sage([...args, "--project", w.project], w.env);
  sage("link", "--separate");
  w.send({ hook_event_name: "UserPromptSubmit", prompt: "sage mode" });
  const chief = claude.chiefFor(w.project, "s1", w.env);
  sage("task", "add", "--name", tname(), "--title", "a", ...ADD, "--chief", chief);
  sage("task", "T1", "set", "state=briefed", "--chief", chief);
  sage("run", "add", "T1", "--role", "lead", "--chief", chief);
  const start = { subagent_type: "sage:lead", name: "lead-T1", description: "lead-T1", prompt: "GOAL a\nSCOPE b\nCONTEXT c\nDECISIONS d\nACCEPTANCE e\nVERIFY f\nBUDGET 1 hour of agent time\nFORBIDDEN g\nREPORT h\nSTANDING i", run_in_background: true };
  assert.equal(w.denied(w.send({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: start, tool_use_id: "start-1" })), undefined);
  w.send({ hook_event_name: "PostToolUse", tool_name: "Agent", tool_use_id: "start-1", tool_response: { status: "async_launched", agentId: "lead-1" } });
  w.send({ hook_event_name: "SubagentStart", agent_id: "lead-1", agent_type: "sage:lead" });
  for (const line of ["worktrees", "worktrees prune --yes"]) assert.equal(w.bash(line), undefined, `the chief: ${line}`);
  assert.deepEqual([w.bash("worktrees", "s1", { agent_id: "qa-1", agent_type: "sage:qa" }), w.bash("worktrees", "s1", { agent_id: "lead-1", agent_type: "sage:lead" })], [undefined, undefined], "worktrees is a read form");
});

test("F-T1143-1, T1282: the Claude hook lets the chief run the documented prior-art add from a file, with no --chief in a shared logbook; a lead and a helper read the index (a read form)", (t) => {
  const w = hookWorld(t);
  const sage = (...args) => claude.sage([...args, "--project", w.project], w.env);
  sage("link", "--separate");
  w.send({ hook_event_name: "UserPromptSubmit", prompt: "sage mode" });
  const chief = claude.chiefFor(w.project, "s1", w.env);
  sage("task", "add", "--name", tname(), "--title", "a", ...ADD, "--chief", chief);
  sage("task", "T1", "set", "state=briefed", "--chief", chief);
  sage("run", "add", "T1", "--role", "lead", "--chief", chief);
  const start = { subagent_type: "sage:lead", name: "lead-T1", description: "lead-T1", prompt: "GOAL a\nSCOPE b\nCONTEXT c\nDECISIONS d\nACCEPTANCE e\nVERIFY f\nBUDGET 1 hour of agent time\nFORBIDDEN g\nREPORT h\nSTANDING i", run_in_background: true };
  assert.equal(w.denied(w.send({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: start, tool_use_id: "start-1" })), undefined);
  w.send({ hook_event_name: "PostToolUse", tool_name: "Agent", tool_use_id: "start-1", tool_response: { status: "async_launched", agentId: "lead-1" } });
  w.send({ hook_event_name: "SubagentStart", agent_id: "lead-1", agent_type: "sage:lead" });
  const add = `prior-art reviews add --file '${join(w.base, "R9", "prior-art-reviews.md")}'`;
  for (const line of ["prior-art", "prior-art reviews", add]) assert.equal(w.bash(line), undefined, `the chief: ${line}`);
  for (const line of ["prior-art", "prior-art reviews"]) for (const agent of [{ agent_id: "qa-1", agent_type: "sage:qa" }, { agent_id: "lead-1", agent_type: "sage:lead" }]) assert.equal(w.bash(line, "s1", agent), undefined, `${agent.agent_type}: ${line} is a read form`);
  const shown = ["plugins/sage/agents/chief-of-staff.md", "plugins/sage/skills/sage/SKILL.md", "plugins/sage/skills/sage/references/commands.md", "plugins/sage/core/references/prior-art.md"]
    .flatMap((path) => [...readFileSync(at(`../${path}`), "utf8").matchAll(/`(?:sage )?(prior-art <topic> add [^`]*)`/g)].map((m) => [path, m[1]]));
  assert.equal(shown.length, 4, "each Claude text shows the add command once");
  for (const [path, form] of shown) assert.equal(form, "prior-art <topic> add --file '<path>'", `${path}: the chief's command holds a path, never the rows`);
});

const git = (...args) => execFileSync("git", args, { encoding: "utf8", env: gitEnv }).trim();
const header =(text) => text.split("\n")[0].split("\t");
function clones(t) {
  const w = world(t, codex, codex), a = realpathSync(w.project), b = join(w.base, "clone-b"), branch = "sage/t1-a";
  git("clone", "-q", a, b);
  codex.sage(["link", "--to", basename(w.dir), "--project", b], w.env);
  w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD);
  w.owner("task", "T1", "set", "state=briefed");
  w.owner("task", "T1", "set", "state=building", `branch=${branch}`);
  const tip = git("-C", a, "commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "the implementer's work");
  git("-C", a, "update-ref", `refs/heads/${branch}`, tip);
  git("-C", b, "branch", branch);
  const behind = git("-C", b, "rev-parse", branch);
  const inB = (...args) => codex.sage([...args, "--project", b, "--chief", w.chief], w.env);
  w.owner("run", "add", "T1", "--role", "implementer", "--branch", branch);
  inB("run", "add", "T1", "--role", "code-reviewer", "--branch", branch);
  const capture = () => codex.branchTip(b, branch, w.env);
  return { ...w, a, b, branch, tip, behind, inB, capture };
}
test("T625: after the first run add with a checkout, a sage of PR 5a refuses to write that shared logbook and says to update; its reads go on", async (t) => {
  const w = world(t, claude, codex);
  w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD);
  w.owner("run", "add", "T1", "--role", "qa");
  const plugin = join(w.base, "older");
  cpSync(at("../plugins/sage-codex"), plugin, { recursive: true });
  const state = join(plugin, "core/state.mjs"), source = readFileSync(state, "utf8");
  const older = source.replace("runs: [CHIEF_COLUMN, CHECKOUT_COLUMN, ADMITTED_COLUMN, \"failure\", ...SPEND_FIELDS, \"result\", \"result_sha\"], gates", "runs: [CHIEF_COLUMN], gates");
  assert.notEqual(older, source, "the fixture removes the column");
  writeFileSync(state, older);
  const { tool } = await import(pathToFileURL(join(plugin, "skills/sage/sage.mjs")).href);
  const run = (...args) => tool.sage([...args, "--project", w.project, "--chief", w.chief], w.env), before = w.tables();
  assert.throws(() => run("run", "add", "T1", "--role", "qa"), /runs\.tsv has columns that this version of sage does not know \(checkout\).*Update the sage plugin/);
  assert.equal(w.tables(), before, "nothing changed");
  assert.match(tool.sage(["task", "T1", "--project", w.project], w.env), /^T1 framed /);
  assert.match(tool.sage(["status", "--project", w.project], w.env), /tasks {3}1/);
});

function setCheckout(w, id, value) {
  const [head, ...lines] = w.cells("runs").trimEnd().split("\n"), k = head.split("\t").indexOf("checkout");
  writeFileSync(join(w.dir, "runs.tsv"), [head, ...lines.map((line) => { const cells = line.split("\t"); if (cells[0] === id) cells[k] = value; return cells.join("\t"); })].join("\n") + "\n");
}

test(`T625 (Claude): a shared run add saves the main checkout, also from a linked worktree; a legacy logbook gets no checkout column`, (t) => {
  const w = world(t, claude, codex), main = realpathSync(w.project), linked = join(w.base, "linked");
  w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD);
  w.owner("run", "add", "T1", "--role", "qa");
  git("-C", main, "worktree", "add", "-q", "-b", "linked", linked);
  claude.sage(["run", "add", "T1", "--role", "code-reviewer", "--project", linked, "--chief", w.chief], w.env);
  assert.equal(header(w.cells("runs")).at(-1), "checkout");
  assert.equal(row(w.cells("runs"), "R1").checkout, main);
  assert.equal(row(w.cells("runs"), "R2").checkout, main, "the main checkout, not the worktree");
  const l = scratch(t), run = (...args) => claude.sage([...args, "--project", l.project], l.env);
  run("init");
  run("task", "add", "--name", tname(), "--title", "a", ...ADD);
  const runs = join(claude.storeDir(l.project, l.env), "runs.tsv"), before = header(readFileSync(runs, "utf8"));
  run("run", "add", "T1", "--role", "qa");
  assert.deepEqual(header(readFileSync(runs, "utf8")), before, "the header stays");
  assert.ok(!before.includes("checkout") && before.includes("model"));
  assert.equal(row(readFileSync(runs, "utf8"), "R1").checkout, undefined);
});


test("T625: the review reads the branch in the checkout of its writer run, from another clone of the logbook too", (t) => {
  const w = clones(t);
  assert.equal(row(w.cells("runs"), "R1").checkout, w.a);
  assert.equal(row(w.cells("runs"), "R2").checkout, realpathSync(w.b));
  assert.notEqual(w.tip, w.behind);
  assert.equal(w.capture(), w.tip);
});

function fakeGit(w) {
  const fake = join(w.base, "fake-git"), file = join(w.base, "git-calls");
  mkdirSync(fake);
  writeFileSync(join(fake, "git"), `#!${process.execPath}\nconst { appendFileSync } = require("node:fs"), { spawnSync } = require("node:child_process");\nappendFileSync(${JSON.stringify(file)}, JSON.stringify(process.argv.slice(2)) + "\\n");\nconst path = process.env.PATH.split(":").filter((dir) => dir !== ${JSON.stringify(fake)}).join(":");\nprocess.exit(spawnSync("git", process.argv.slice(2), { stdio: "inherit", env: { ...process.env, PATH: path } }).status ?? 1);\n`, { mode: 0o755 });
  const calls = () => (existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : []);
  const ranIn = (folder) => calls().some((args) => args.some((arg, k) => arg === "-C" && args[k + 1] === folder));
  return { env: { ...w.env, PATH: `${fake}:${w.env.PATH}` }, calls, ranIn, clear: () => rmSync(file, { force: true }) };
}

const LEAVE = {
  "missing": () => {},
  "a plain file": (w) => writeFileSync(w.a, ""),
  "an empty folder": (w) => mkdirSync(w.a),
  "an empty folder inside another repository": (w) => {
    mkdirSync(w.a);
    git("init", "-q", "-b", "main", w.base);
    git("-C", w.base, "commit", "-q", "--allow-empty", "-m", "the outer repository");
    git("-C", w.base, "branch", w.branch);
    assert.match(git("-C", w.a, "rev-parse", "--verify", `refs/heads/${w.branch}^{commit}`), /^[0-9a-f]{40}$/, "git in the folder reads the outer branch");
  },
};
for (const [form, leave] of Object.entries(LEAVE)) test(`T625: a gone checkout of the writer run (${form}) gives no branch tip, git never runs there, and no table changes`, (t) => {
  const w = clones(t), spy = fakeGit(w);
  assert.equal(codex.branchTip(w.b, w.branch, spy.env), w.tip);
  assert.ok(spy.ranIn(w.a), "git ran in the live checkout");
  spy.clear();
  rmSync(w.a, { recursive: true, force: true });
  leave(w);
  const tables = w.tables();
  assert.equal(codex.branchTip(w.b, w.branch, spy.env), "", "the state tool's tip read fails closed");
  assert.deepEqual(spy.calls(), [], "git never ran");
  assert.equal(w.capture(), "", "the hook's tip read fails closed");
  assert.equal(w.tables(), tables);
});

test("T625: the review reads the branch in the checkout of the newest writer run, by run number", (t) => {
  const w = clones(t), done = (id) => w.owner("run", "done", id, "--status", "failed", "--why", "stopped");
  done("R1");
  w.inB("run", "add", "T1", "--role", "implementer", "--branch", w.branch);
  assert.equal(w.capture(), w.behind, "R3 in B is newer than R1 in A");
  done("R3");
  for (let i = 4; i <= 8; i++) w.inB("run", "add", "T1", "--role", "qa");
  w.inB("run", "add", "T1", "--role", "implementer", "--branch", w.branch);
  done("R9");
  w.owner("run", "add", "T1", "--role", "implementer", "--branch", w.branch);
  assert.deepEqual([row(w.cells("runs"), "R9").checkout, row(w.cells("runs"), "R10").checkout], [realpathSync(w.b), w.a]);
  assert.equal(w.capture(), w.tip, "R10 in A is newer than R9 in B");
});

test("T625: a writer run with no checkout cell reads the branch in the command's own folder", (t) => {
  const w = clones(t);
  setCheckout(w, "R1", "");
  assert.equal(header(w.cells("runs")).at(-1), "checkout");
  assert.equal(row(w.cells("runs"), "R2").checkout, realpathSync(w.b));
  assert.equal(w.capture(), w.behind, "B's own branch");
});

test("T625: a writer run's checkout that is no bindings.tsv row of this logbook gives no branch tip, and git never reads it", (t) => {
  const w = clones(t), planted = join(w.base, "planted"), spy = fakeGit(w);
  git("init", "-q", "-b", "main", planted);
  git("-C", planted, "commit", "-q", "--allow-empty", "-m", "planted");
  git("-C", planted, "branch", w.branch);
  setCheckout(w, "R1", planted);
  const tables = w.tables();
  assert.equal(codex.branchTip(w.b, w.branch, spy.env), "", "the state tool's tip read fails closed");
  assert.deepEqual(spy.calls(), [], "git never ran");
  assert.equal(w.tables(), tables);
  setCheckout(w, "R1", w.a);
  assert.equal(codex.branchTip(w.b, w.branch, spy.env), w.tip);
  assert.ok(spy.ranIn(w.a), "git ran in the writer's checkout");
});

test("T634: the Claude hook reads a review's branch tip in the checkout of the writer run from another clone, and none when that checkout is gone", (t) => {
  const w = hookWorld(t), a = realpathSync(w.project), b = join(w.base, "clone-b"), branch = "sage/t1-a";
  const sage = (...args) => claude.sage(args, w.env);
  sage("link", "--separate", "--project", a);
  git("clone", "-q", a, b);
  sage("link", "--to", basename(claude.storeDir(a, w.env)), "--project", b);
  w.send({ hook_event_name: "UserPromptSubmit", prompt: "sage mode", cwd: b });
  const chief = claude.chiefFor(b, "s1", w.env), inB = (...args) => sage(...args, "--project", b, "--chief", chief);
  inB("task", "add", "--name", tname(), "--title", "a", ...ADD);
  inB("task", "T1", "set", "state=briefed");
  inB("task", "T1", "set", "state=building", `branch=${branch}`);
  const tip = git("-C", a, "commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "the implementer's work");
  git("-C", a, "update-ref", `refs/heads/${branch}`, tip);
  git("-C", b, "branch", branch);
  sage("run", "add", "T1", "--role", "implementer", "--branch", branch, "--project", a, "--chief", chief);
  inB("run", "add", "T1", "--role", "code-reviewer", "--branch", branch);
  inB("run", "add", "T1", "--role", "code-reviewer", "--branch", branch);
  const start = (run) => {
    const brief = { subagent_type: "sage:code-reviewer", description: "review", prompt: `Run ${run} · task T1 (review)\nGOAL a\nSCOPE b\nCONTEXT c\nDECISIONS d\nACCEPTANCE e\nVERIFY f\nBUDGET 1 hour of agent time\nFORBIDDEN g\nREPORT h\nSTANDING i`, run_in_background: true };
    assert.equal(w.denied(w.send({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: brief, tool_use_id: `start-${run}`, cwd: b })), undefined);
    w.send({ hook_event_name: "PostToolUse", tool_name: "Agent", tool_use_id: `start-${run}`, tool_response: { status: "async_launched", agentId: `agent-${run}` }, cwd: b });
    w.send({ hook_event_name: "SubagentStart", agent_id: `agent-${run}`, agent_type: "sage:code-reviewer", cwd: b });
  };
  const text = `STATUS done\nRESULT CLEAN\nEVIDENCE e\nFINDINGS none\nQUESTIONS none\nNOT VERIFIED n\nBRANCH ${branch} head ${tip}`;
  const stop = (run) => {
    w.send({ hook_event_name: "SubagentStop", agent_id: `agent-${run}`, agent_type: "sage:code-reviewer", last_assistant_message: text, stop_hook_active: false, cwd: b });
    return JSON.parse(readFileSync(join(claude.storeDir(b, w.env), "kept", `${run}.json`), "utf8")).sha;
  };
  start("R2");
  start("R3");
  assert.equal(stop("R2"), tip, "A's tip, not B's own branch");
  rmSync(a, { recursive: true, force: true });
  assert.equal(stop("R3"), "", "a gone checkout gives no tip");
});

function stamp(dir, at) {
  const file = join(dir, "decisions.tsv"), lines = readFileSync(file, "utf8").split("\n"), k = lines.findLastIndex((l) => /\tpick-up\t/.test(l));
  lines[k] = lines[k].split("\t").with(lines[0].split("\t").indexOf("at"), at).join("\t");
  writeFileSync(file, lines.join("\n"));
}

test("F-T656-23: after a take from Codex, the fresh Claude cycle counts only the verdicts of runs that started after the take", (t) => {
  const w = world(t, codex, claude);
  w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD);
  for (const kind of ["checks-pass", "review-clean", "qa-pass"]) w.owner(...backed(["verdict", "T1", "--sha", SHA, "--kind", kind, "--pr", "41"], { cli: w.owner, keep: (fields) => codex.keepReport(w.project, fields, w.env) }));
  const pending = Object.fromEntries([["review-clean", "code-reviewer"], ["qa-pass", "qa"]].map(([kind, role]) => {
    const id = /^(R\d+) running/.exec(w.owner("run", "add", "T1", "--role", role))[1];
    codex.keepReport(w.project, { task: "T1", run: id, role, sha: SHA, text: reportFor(kind) }, w.env);
    w.owner("run", "done", id, "--status", "done", "--tokens", "1");
    return [kind, id];
  }));
  w.intruder("pickup", "T1", "--why", "take it");
  setCells(w.dir, "ledger", () => true, "at", "2026-01-01T00:00:00Z");
  for (const column of ["started", "ended"]) setCells(w.dir, "runs", () => true, column, "2026-01-01T00:00:00Z");
  stamp(w.dir, "2026-01-01T00:00:01Z");
  const check = () => claude.sage(["merge-check", "--sha", SHA, "--pr", "41", "--project", w.project, "--chief", "C2"], w.env);
  const fresh = /^Error: T1 came from a session of another provider \(2026-01-01T00:00:01Z\), so the cycles before that do not merge it alone: /;
  for (const kind of ["review-clean", "qa-pass"]) w.intruder("verdict", "T1", "--sha", SHA, "--kind", kind, "--cycle", "2", "--pr", "41", "--run", pending[kind]);
  assert.throws(check, fresh);
  assert.equal(claude.mergeCheck(SHA, w.env, { pr: "41", project: w.project, session: "session-b" }).ok, false, "the hook's check of C2's gh pr merge");
  assert.equal(landingRule([{ id: "shared", path: w.env.SAGE_SHARED_HOME }])("shared", SHA, "41").ok, false, "the board");
  for (const kind of ["review-clean", "qa-pass"]) w.intruder(...backed(["verdict", "T1", "--sha", SHA, "--kind", kind, "--cycle", "3", "--pr", "41"], { cli: w.intruder, keep: (fields) => claude.keepReport(w.project, fields, w.env) }));
  assert.equal(check(), "T1 may merge: 3 clean cycles on this SHA");
});

test("F-T656-20, T1172: the last hand-over between providers decides the fresh cycle: back to a Codex chief needs one too, and a move between Claude chiefs keeps the one before it", (t) => {
  const w = world(t, codex, claude);
  w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD);
  for (const kind of ["checks-pass", "review-clean", "qa-pass"]) w.owner(...backed(["verdict", "T1", "--sha", SHA, "--kind", kind, "--pr", "41"], { cli: w.owner, keep: (fields) => codex.keepReport(w.project, fields, w.env) }));
  setCells(w.dir, "ledger", () => true, "at", "2026-01-01T00:00:00Z");
  const take = (tool, chief, at) => {
    tool.sage(["pickup", "T1", "--why", "take it", "--project", w.project, "--chief", chief], w.env);
    stamp(w.dir, at);
  };
  const check = (tool, chief) => tool.sage(["merge-check", "--sha", SHA, "--pr", "41", "--project", w.project, "--chief", chief], w.env);
  take(claude, "C2", "2026-01-01T00:00:01Z");
  take(codex, "C1", "2026-01-01T00:00:02Z");
  assert.throws(() => check(codex, "C1"), /^Error: T1 came from a session of another provider \(2026-01-01T00:00:02Z\)/, "T1172: a Codex chief that gets a task from Claude runs a fresh cycle too");
  assert.equal(landingRule([{ id: "shared", path: w.env.SAGE_SHARED_HOME }])("shared", SHA, "41").ok, false, "the board agrees");
  take(claude, "C2", "2026-01-01T00:00:03Z");
  claude.chiefFor(w.project, "session-c", w.env);
  take(claude, "C3", "2026-01-01T00:00:04Z");
  assert.throws(() => check(claude, "C3"), /^Error: T1 came from a session of another provider \(2026-01-01T00:00:03Z\)/);
});

const SESSION = new Map([[claude, "claude-session"], [codex, "codex-session"]]);
function pushWorld(t) {
  const w = scratch(t), bin = join(w.base, "bin"), calls = join(w.base, "gh-calls.log"), tree = join(w.base, "tree");
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), `#!/bin/sh\necho "$@" >> "${calls}"\nif [ "$1" = api ] && [ "$6" = .default_branch ]; then echo main; exit 0; fi\nexit 1\n`, { mode: 0o755 });
  const path = String(process.env.PATH).split(":").filter(Boolean);
  symlinkSync(path.map((d) => join(d, "git")).find((f) => existsSync(f)), join(bin, "git"));
  const env = { ...w.env, PATH: [bin, ...path.filter((d) => !existsSync(join(d, "gh")))].join(":"), SAGE_HOOKS_STATE: join(w.base, "hooks") };
  assert.equal(spawnSync("git", ["--version"], { env, encoding: "utf8" }).status, 0);
  assert.equal(spawnSync("gh", ["api", "--hostname", "github.com", "repos/acme/project", "--jq", ".default_branch"], { env, encoding: "utf8" }).stdout, "main\n");
  assert.equal(readFileSync(calls, "utf8"), "api --hostname github.com repos/acme/project --jq .default_branch\n");
  execFileSync("git", ["-C", w.project, "remote", "add", "origin", "https://github.com/acme/project.git"]);
  const bare = join(w.base, "origin.git"), git = (...args) => execFileSync("git", ["-C", w.project, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim();
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", bare]);
  git("config", `url.${bare}.insteadOf`, "https://github.com/acme/project.git");
  git("push", "-q", "origin", "HEAD:sage/t1-a", "HEAD:rewritten");
  git("branch", "rewritten", git("commit-tree", "HEAD^{tree}", "-m", "rewritten"));
  execFileSync("git", ["-C", w.project, "worktree", "add", "-q", "-b", "sage/t1-a", tree]);
  execFileSync("git", ["-C", tree, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "work"]);
  for (const name of ["sage/t1-r", "sage/t9-free"]) execFileSync("git", ["-C", w.project, "branch", name]);
  const answer = (r) => {
    assert.equal(r.status, 0, r.stderr);
    const out = r.stdout ? JSON.parse(r.stdout) : undefined;
    return out?.hookSpecificOutput?.permissionDecision === "deny" ? out.hookSpecificOutput.permissionDecisionReason : undefined;
  };
  const hook = (tool, event) => answer(spawnSync(process.execPath, tool === claude ? LAUNCHER : [at("../plugins/sage-codex/hooks/gate-hook.mjs")],
    { input: JSON.stringify({ session_id: SESSION.get(tool), cwd: w.project, ...event }), env, encoding: "utf8", timeout: 60_000 }));
  hook(claude, { hook_event_name: "UserPromptSubmit", prompt: "sage mode" });
  const modes = join(env.CODEX_HOME, "sage", ".hooks", "codex");
  mkdirSync(modes, { recursive: true, mode: 0o700 });
  writeFileSync(join(modes, `${stateKey({ session_id: SESSION.get(codex) })}.json`), JSON.stringify({ sage: true, autopilot: false }), { mode: 0o600 });
  const push = (tool, command, agent = false, more = {}) => hook(tool, { hook_event_name: "PreToolUse", tool_name: "Bash", tool_use_id: "call_1", tool_input: { command },
    ...(agent ? { agent_id: "agent-1", ...(tool === claude ? { agent_type: "sage:implementer" } : {}) } : {}), ...more });
  const sage = (tool, ...args) => tool.sage([...args, "--project", w.project], w.env);
  return { ...w, env, tree, calls, hook, push, sage };
}
const pushBar = (branch, owner, provider, me) => new RegExp(`^sage: hard rule 2 \\(main and the merge\\): ${branch} is a branch of T1, so only its owning chief pushes it\\. T1 belongs to chief ${owner} \\(${provider}\\), not to ${me}\\. Nothing changed\\. T1 .* is not free: `);
const providerOf = (tool) => (tool === claude ? "claude" : "codex");

for (const [name, own, other] of pairs) {
  test(`T822: after a take from a ${name} chief, the former chief and its agent push nothing to the task's branch, and the owning chief does; a branch with no task, an ended task and a legacy logbook pass`, (t) => {
    const w = pushWorld(t);
    w.sage(own, "link", "--separate");
    const before = own.chiefFor(w.project, SESSION.get(own), w.env), after = other.chiefFor(w.project, SESSION.get(other), w.env);
    assert.deepEqual([before, after], ["C1", "C2"]);
    w.sage(own, "task", "add", "--name", tname(), "--title", "a", ...ADD, "--chief", before);
    w.sage(own, "task", "T1", "set", "branch=sage/t1-a", "--chief", before);
    const sent = `git -C ${w.tree} push -u origin sage/t1-a`;
    assert.equal(w.push(own, sent), undefined, "the owning chief pushes its task's branch");
    assert.equal(w.push(own, sent, true), undefined, "and so does its agent");
    assert.match(w.push(other, sent), pushBar("sage/t1-a", before, providerOf(own), after), "a chief that never owned it");
    w.sage(other, "pickup", "T1", "--why", "take it", "--chief", after);
    const lost = pushBar("sage/t1-a", after, providerOf(other), before);
    for (const agent of [false, true]) {
      assert.match(w.push(own, sent, agent), lost, `the former chief${agent ? "'s agent" : ""}`);
      assert.match(w.push(own, `git -C ${w.tree} push --delete origin sage/t1-a`, agent), lost, "a delete of the branch is a push too");
      assert.equal(w.push(other, sent, agent), undefined, `the owning chief${agent ? "'s agent" : ""}`);
      for (const tool of [own, other]) assert.equal(w.push(tool, `git -C ${w.tree} push origin sage/t9-free`, agent), undefined, "a branch that no task uses");
    }
    w.hook(claude, { hook_event_name: "UserPromptSubmit", prompt: "sage mode", session_id: undefined });
    assert.equal(w.push(claude, sent, false, { session_id: undefined }), undefined, "an owner that the hook cannot tell stops no push (T1563)");
    assert.equal(w.push(claude, `git -C ${w.tree} push origin sage/t9-free`, false, { session_id: undefined }), undefined, "a branch that no task uses needs no chief");
    w.sage(other, "run", "add", "T1", "--role", "qa", "--branch", "sage/t1-r", "--chief", after);
    assert.match(w.push(own, `git -C ${w.tree} push origin sage/t1-r`), pushBar("sage/t1-r", after, providerOf(other), before));
    assert.equal(w.push(other, `git -C ${w.tree} push origin sage/t1-r`), undefined);
    w.sage(other, "task", "T1", "set", "state=abandoned", "--chief", after);
    assert.equal(w.push(own, sent), undefined, "the task has ended");
    assert.match(readFileSync(w.calls, "utf8"), /(?:^|\n)api --hostname github\.com repos\/acme\/project --jq \.default_branch\n[\s\S]*api --hostname/, "the hooks read the default branch from the fake gh");
    const legacy = pushWorld(t);
    legacy.sage(own, "init");
    legacy.sage(own, "task", "add", "--name", tname(), "--title", "a", ...ADD);
    legacy.sage(own, "task", "T1", "set", "branch=sage/t1-a");
    for (const tool of [own, other]) for (const agent of [false, true]) {
      assert.equal(legacy.push(tool, `git -C ${legacy.tree} push -u origin sage/t1-a`, agent), undefined, "a legacy logbook");
      assert.match(legacy.push(tool, `git -C ${legacy.tree} push --force origin rewritten`, agent) ?? "passed", /^sage: hard rule 2 .*: sage mode never force-pushes/, "the hook judges this push");
    }
  });
}

test(`T901: a legacy Claude logbook with a damaged table: a plain push passes as before, because no shared-push read runs`, (t) => {
  const w = pushWorld(t);
  w.sage(claude, "init");
  w.sage(claude, "task", "add", "--name", tname(), "--title", "a", ...ADD);
  w.sage(claude, "task", "T1", "set", "branch=sage/t1-a");
  writeFileSync(join(claude.storeDir(w.project, w.env), "findings.tsv"), "");
  for (const hook of [claude, codex]) for (const agent of [false, true]) {
    assert.equal(w.push(hook, `git -C ${w.tree} push -u origin sage/t1-a`, agent), undefined, `${providerOf(hook)}${agent ? "'s agent" : ""}: a legacy logbook`);
    assert.match(w.push(hook, `git -C ${w.tree} push --force origin rewritten`, agent) ?? "passed", /^sage: hard rule 2 .*: sage mode never force-pushes/, "the hook judges this push");
  }
});

for (const [name, own, other] of pairs) {
  test(`${name}: T813: only the chief that has the task adds a step or raises the size, and the decision trail names it`, (t) => {
    const w = world(t, own, other);
    w.owner("task", "add", "--name", tname(), "--title", "a", "--size", "tiny", "--priority", "P2");
    w.owner("run", "add", "T1", "--role", "lead");
    const before = w.tables();
    for (const change of ["add=ux-review", "size=small"]) {
      const words = ["task", "T1", "set", change, "--why", "r"];
      assert.throws(() => w.intruder(...words), /T1 belongs to chief C1/, change);
      assert.throws(() => w.nobody(...words), NO_CHIEF, change);
      assert.throws(() => w.lead("R1", ...words), { message: `a lead sets only state, branch, pr of its task, not ${change.split("=")[0]}. Nothing changed.` });
    }
    assert.equal(w.tables(), before);
    assert.match(w.owner("task", "T1", "set", "size=small", "--why", "two parts"), /^T1 framed · small · .*route build,code-review,qa /);
    assert.match(w.owner("task", "T1", "set", "add=ux-review", "--why", "a new line"), /route build,code-review,ux-review,qa /);
    const trail = w.cells("decisions").trim().split("\n").map((line) => line.split("\t").slice(1, 4));
    assert.deepEqual(trail.slice(-2), [["T1", "size tiny → small", "two parts · by C1"], ["T1", "added ux-review at framed", "a new line · by C1"]]);
    w.owner("task", "T1", "set", "state=briefed");
    w.owner("task", "T1", "set", "add=design", "--why", "a screen");
    assert.throws(() => w.lead("R1", "task", "T1", "set", "state=building", "--why", "r"), /T1 is briefed, and the chief added a design step that did not run: .* Report to your chief\. Nothing changed\.$/);
    w.owner("task", "T1", "set", "state=building", "--why", "the owner saw it");
  });
}

function autopilot(w, name, on) {
  if (name === "Codex" && on) return codexAutopilot(modeDirectory(w.env), stateKey, "session-a");
  const [dir, file] = name === "Claude" ? [join(w.env.CLAUDE_CONFIG_DIR, "sage", ".hooks"), "session-a.json"] : [modeDirectory(w.env), `${stateKey({ session_id: "session-a" })}.json`];
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(join(dir, file), JSON.stringify({ sage: true, autopilot: on }), { mode: 0o600 });
}
function spent(w, rounds) {
  w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD);
  for (const state of ["briefed", "building", "reviewing"]) w.owner("task", "T1", "set", `state=${state}`);
  w.owner("run", "add", "T1", "--role", "qa");
  w.owner("run", "done", "R1", "--status", "done", "--tokens", "1");
  for (let n = 1; n <= rounds + 1; n++) {
    if (n > 1) w.owner("finding", "close", "T1", `F-T1-${n - 1}`);
    w.owner("finding", "add", "T1", ...QA);
    w.owner("finding", "triage", "T1", `F-T1-${n}`, "fix");
    if (n <= rounds) assert.match(w.owner("round", "T1"), new RegExp(`^T1 repairing · round ${n} of 3 `));
    if (n <= rounds) w.owner("task", "T1", "set", "state=reviewing");
  }
}
function nextFix(w, n) {
  w.owner("task", "T1", "set", "state=reviewing");
  w.owner("finding", "close", "T1", `F-T1-${n - 1}`);
  w.owner("finding", "add", "T1", ...QA);
  w.owner("finding", "triage", "T1", `F-T1-${n}`, "fix");
}
const decisions = (w) => w.cells("decisions").trim().split("\n").slice(1).map((l) => l.split("\t").slice(1).join("\t"));

for (const [name, own, other] of pairs) {
  test(`T804 ${name}: with autopilot on, the chief gives rounds 4 and 5 with a reason, each in a decision row, and round 6 holds`, (t) => {
    const w = world(t, own, other);
    autopilot(w, name, true);
    spent(w, 3);
    assert.equal(w.owner("round", "T1"), "T1 held: 3 repair rounds did not make it clean. Stop and ask the user the hold question: sage gate add T1 --hold --recommend <n> --message <file>.", "an extra round needs a reason");
    assert.equal(w.owner("round", "T1", "--why", "the fix is close: one test left"), "T1 repairing · round 4 of 4 · fix F-T1-4 · after the repair's commit and its CI, move T1 to reviewing: the next cycle confirms each fix, with qa in it", "from the round hold");
    assert.equal(row(w.cells("tasks"), "T1").hold, "");
    assert.deepEqual(decisions(w).slice(-1), ["T1\tround 4 given by C1 on autopilot\tthe fix is close: one test left"]);
    nextFix(w, 5);
    assert.equal(w.owner("round", "T1", "--why", "a new edge case"), "T1 repairing · round 5 of 5 · fix F-T1-5 · after the repair's commit and its CI, move T1 to reviewing: the next cycle confirms each fix, with qa in it", "from reviewing");
    assert.deepEqual(decisions(w).slice(-1), ["T1\tround 5 given by C1 on autopilot\ta new edge case"]);
    nextFix(w, 6);
    assert.equal(w.owner("round", "T1", "--why", "one more"), "T1 held: 5 repair rounds did not make it clean. Stop and ask the user the hold question: sage gate add T1 --hold --recommend <n> --message <file>.");
    assert.throws(() => w.owner("round", "T1", "--why", "one more"), { message: "T1 stays held: round 6 is past the 5 rounds that the chief may give, so only the owner's gate gives round 6. Nothing changed." });
    assert.equal(row(w.cells("tasks"), "T1").extra, "2");
    assert.equal(decisions(w).filter((d) => / on autopilot\t/.test(d)).length, 2, "no row for round 6");
  });

  test(`T804 ${name}: with autopilot off, round 4 holds as before, also with a reason, and a reason from the hold changes nothing`, (t) => {
    const w = world(t, own, other);
    autopilot(w, name, false);
    spent(w, 3);
    assert.equal(w.owner("round", "T1", "--why", "the fix is close"), "T1 held: 3 repair rounds did not make it clean. Stop and ask the user the hold question: sage gate add T1 --hold --recommend <n> --message <file>.");
    const before = w.tables();
    assert.throws(() => w.owner("round", "T1", "--why", "the fix is close"), { message: "T1 stays held: autopilot is off for this chief's session, so only the owner's gate gives round 4. Nothing changed." });
    assert.throws(() => w.owner("round", "T1"), /T1 is held\. A repair starts from reviewing, verifying or repairing, or from this round hold with round T1 --why "<reason>" while autopilot is on\./);
    assert.equal(w.tables(), before);
    assert.equal(row(w.cells("tasks"), "T1").state, "held");
  });

  test(`T804 ${name}: autopilot on in another chief's session gives this chief no extra round, and a lead never gives one`, (t) => {
    const w = world(t, own, other);
    if (name === "Claude") codexAutopilot(modeDirectory(w.env), stateKey, "session-b");
    else {
      mkdirSync(join(w.env.CLAUDE_CONFIG_DIR, "sage", ".hooks"), { recursive: true, mode: 0o700 });
      writeFileSync(join(w.env.CLAUDE_CONFIG_DIR, "sage", ".hooks", "session-b.json"), JSON.stringify({ sage: true, autopilot: true }), { mode: 0o600 });
    }
    spent(w, 3);
    autopilot(w, name, false);
    w.owner("run", "add", "T1", "--role", "lead");
    assert.throws(() => w.lead("R2", "round", "T1", "--why", "r"), { message: "only the chief gives an extra repair round, so a lead runs round T1 with no --why. Nothing changed." });
    assert.match(w.owner("round", "T1", "--why", "r"), /^T1 held: 3 repair rounds/, "C2's autopilot is not C1's");
  });

  test(`T804, T1411 ${name}: a low finding is never triaged fix, so it starts no round`, (t) => {
    const w = world(t, own, other);
    w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD);
    for (const state of ["briefed", "building", "reviewing"]) w.owner("task", "T1", "set", `state=${state}`);
    w.owner("run", "add", "T1", "--role", "qa");
    w.owner("finding", "add", "T1", "--source", "qa", "--severity", "low", "--summary", "a typo", "--run", "R1", "--class", "other");
    assert.throws(() => w.owner("finding", "triage", "T1", "F-T1-1", "fix"), /F-T1-1 is low, and a low finding never joins a repair round\. A low finding stays open on the task's polish list/);
    assert.throws(() => w.owner("round", "T1"), /T1 has no open findings marked fix that a round takes/);
    assert.equal(row(w.cells("tasks"), "T1").round, "0");
  });
}

test(`Claude: T1136 R3: config archived= alone is the owner's act: no chief needed, either chief may, a lead may not; other keys with it still need a chief`, (t) => {
  const w = world(t, claude, codex);
  w.owner("task", "add", "--name", tname(), "--title", "a", ...ADD);
  w.owner("task", "T1", "set", "state=briefed");
  w.owner("run", "add", "T1", "--role", "lead");
  assert.deepEqual(["archived=yes", "archived=no"].map((kv) => writerClass("config", [kv]).kind), ["owner", "owner"]);
  assert.deepEqual([writerClass("config", ["archived=yes", "name=x"]).kind, writerClass("config", ["name=x"]).kind], ["any", "any"]);
  const before = w.tables();
  assert.throws(() => w.lead("R1", "config", "archived=yes"), /"config" is not on a lead's list/);
  assert.throws(() => w.nobody("config", "archived=yes", "name=x"), NO_CHIEF);
  assert.equal(w.tables(), before, "a refused archive writes nothing");
  assert.match(w.nobody("config", "archived=yes"), /^name= archived=yes start=normal\nArchived: /);
  assert.match(w.intruder("config", "archived=no"), /^name= archived=no start=normal\nRestored: /, "the other chief writes the owner's restore too");
  assert.deepEqual(w.cells("decisions").trim().split("\n").slice(-2).map((line) => line.split("\t").slice(1, 3)), [["", "project archived"], ["", "project restored"]]);
});

test("T1378: the questions of an older sage still read: each form gives back its tasks, its chiefs, its runs and its fresh cycle", () => {
  const forms = [
    ['Hand the task "x" and its pull request from the Claude chief to the Codex chief? 1 run ends as failed: the qa. Ref: T5 · PR 9 · C1 (claude) → C2 (codex) · runs R7 (qa) · fresh · offered', { from: "C1", to: "C2", tasks: ["T5"], fromProvider: "claude", toProvider: "codex", runs: ["R7"], fresh: true, offered: true }],
    ['Hand the task "x" to the Codex chief? Ref: T6 · none → C2 (codex) · moved from the claude logbook · runs none', { from: "", to: "C2", tasks: ["T6"], fromProvider: "claude", toProvider: "codex", runs: [], fresh: false, offered: false }],
    ['Hand the task "x" to another Claude chief? Ref: T9 · none → C1 (claude) · unclaimed by C3 (claude) · runs none', { from: "", to: "C1", tasks: ["T9"], fromProvider: "claude", toProvider: "claude", runs: [], fresh: false, offered: false }],
    ["Hand 2 tasks from the Claude chief to the Codex chief? Ref: T5 (PR 9), T6 · C1 (claude) → C2 (codex) · runs R7 (T5 qa)", { from: "C1", to: "C2", tasks: ["T5", "T6"], fromProvider: "claude", toProvider: "codex", runs: ["R7"], fresh: false, offered: false }],
    ["Hand T1 from C1 (claude) to C2 (codex)? Runs that end as failed: R4 (qa). Approve: C2 owns T1. The verdicts stay, and C2 runs one fresh cycle on its head before it merges. Decline: C1 stays the owning chief, and the offer to C2 ends. Title of T1: x", { from: "C1", to: "C2", tasks: ["T1"], fromProvider: "claude", toProvider: "codex", runs: ["R4"], fresh: true, offered: true }],
  ];
  for (const [question, want] of forms) for (const end of ["", " → approve"]) assert.deepEqual(replaceOf({ question: question + end }), want, question);
});
