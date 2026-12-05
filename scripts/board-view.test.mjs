import "./test-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs, { writeFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { createStateTool } from "../packages/sage-core/index.mjs";
import { buildBoardModel } from "../packages/sage-core/board-model.mjs";
import { readBoardSources } from "../packages/sage-core/board-reader.mjs";
import { boardProjectKey, landingRule } from "../packages/sage-core/board-view.mjs";
import { installMergeHead } from "./fixtures/merge-head.mjs";
function fixture(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "sage-board-view-"))), root = join(dir, "logbooks");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const tool = createStateTool({ defaultRoot: () => root });
  const env = { ...process.env, SAGE_HOME: root };
  const run = (...args) => tool.sage([...args, "--project", dir], env);
  run("init"); run("task", "add", "--name", "Sample task", "--priority", "P2", "--title", "Sample task", "--size", "small");
  return { dir, root, run };
}
function snapshot(path) {
  return Object.fromEntries(readdirSync(path, { withFileTypes: true }).flatMap(entry => {
    const file = join(path, entry.name);
    return entry.isDirectory() ? Object.entries(snapshot(file)).map(([name, body]) => [`${entry.name}/${name}`, body]) : [[entry.name, readFileSync(file).toString("hex")]];
  }));
}
test("rich chat board reads the recorded current project without writing the logbook", t => {
  const { root, run } = fixture(t);
  run("task", "T1", "set", "state=briefed");
  const before = snapshot(root);
  let output; assert.doesNotThrow(() => { output = run("board", "this", "--view", "chat"); });
  assert.ok(output.includes("### Moving now\n- ⧗ Sample task: the build starts next.\n"), output);
  assert.deepEqual(snapshot(root), before);
});
test("rich task lookup gives details and unknown tasks suggest nearest ids without opening one", t => {
  const { root, run } = fixture(t), before = snapshot(root);
  let output; assert.doesNotThrow(() => { output = run("board", "T1", "--view", "task"); });
  assert.ok(output.includes("**Brief**")); assert.ok(output.includes("**Evidence**"));
  assert.throws(() => run("board", "T9", "--view", "task"), /Nearest recorded ids: T1.*No task was opened/);
  assert.deepEqual(snapshot(root), before);
});
test("rich status leaves history unchanged; the HTML view is gone (T770)", t => {
  const { root, run } = fixture(t), before = snapshot(root);
  let status; assert.doesNotThrow(() => { status = run("board", "this", "--view", "status"); });
  assert.ok(status.includes("framed 1")); assert.ok(status.includes("Budget this week: unknown"));
  assert.throws(() => run("board", "this", "--view", "html"), /unknown board format/);
  assert.deepEqual(snapshot(root), before);
});


test("one checkout shows both sources; task lookup refuses duplicate IDs and accepts an exact source scope", t => {
  const { dir, root } = fixture(t), otherRoot = join(dir, "other-logbooks");
  const tool = createStateTool({ defaultRoot: () => root });
  const otherEnv = { ...process.env, SAGE_HOME: otherRoot };
  tool.sage(["init", "--project", dir], otherEnv);
  tool.sage(["task", "add", "--name", "Second provider task", "--priority", "P2", "--title", "Second provider task", "--size", "small", "--project", dir], otherEnv);
  for (const [path, one] of [[root, process.env], [otherRoot, otherEnv]]) tool.sage(["task", "T1", "set", "state=briefed", "--project", dir], { ...one, SAGE_HOME: path });
  const sources = [{ id: "first", path: root }, { id: "second", path: otherRoot }];
  const env = { ...process.env, SAGE_HOME: root, SAGE_BOARD_ROOTS: JSON.stringify(sources) };
  const before = [snapshot(root), snapshot(otherRoot)];
  let shown; assert.doesNotThrow(() => { shown = tool.sage(["board", "this", "--view", "chat", "--project", dir], env); });
  assert.ok(shown.includes("Sample task") && shown.includes("Second provider task"));
  assert.throws(() => tool.sage(["board", "T1", "--view", "task", "--project", dir], env), /task is ambiguous/);
  const key = `second/${readdirSync(otherRoot).find(name => /-[0-9a-f]{6}$/.test(name))}`;
  const selected = tool.sage(["board", key, "--view", "chat", "--project", dir], env);
  assert.ok(selected.includes("Second provider task") && !selected.includes("Sample task"));
  assert.deepEqual([snapshot(root), snapshot(otherRoot)], before);
});


test("T314 R1043-1: a board scope takes the name that the board shows, the display name or the upstream's repository, in any letter case; a shared name stays ambiguous", t => {
  const home = mkdtempSync(join(tmpdir(), "sage-board-view-names-")), root = join(home, "logbooks");
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const tool = createStateTool({ defaultRoot: () => root });
  const env = { ...process.env, SAGE_HOME: root };
  const project = (folder, title, ...config) => {
    const dir = join(home, folder); mkdirSync(dir);
    if (folder === "fork") { execFileSync("git", ["init", "-q", dir]); execFileSync("git", ["-C", dir, "remote", "add", "upstream", "https://github.com/sample-org/seacc.git"]); }
    for (const args of [["init"], ["task", "add", "--name", title, "--priority", "P2", "--title", title, "--size", "small"], ["task", "T1", "set", "state=briefed"], ...config.map(pair => ["config", pair])]) tool.sage([...args, "--project", dir], env);
    return dir;
  };
  const here = project("demos", "Sample council task", "name=Council Record");
  project("fork", "Sample fork task");
  project("twin-a", "Sample twin A", "name=Twin"); project("twin-b", "Sample twin B", "name=Twin");
  const board = scope => tool.sage(["board", scope, "--view", "chat", "--project", here], env);
  const council = board("council record");
  assert.ok(council.includes("Sample council task") && !council.includes("Sample fork task"), council);
  const fork = board("SEACC");
  assert.ok(fork.includes("Sample fork task") && !fork.includes("Sample council task"), fork);
  const ambiguous = /The project is ambiguous\. Choose: current\/twin-a-[0-9a-f]{6}, current\/twin-b-[0-9a-f]{6}$/;
  assert.throws(() => board("twin"), ambiguous);
  const twinA = join(root, readdirSync(root).find(name => name.startsWith("twin-a-")));
  for (const file of readdirSync(twinA, { withFileTypes: true }).filter(entry => entry.isFile())) writeFileSync(join(twinA, file.name), readFileSync(join(twinA, file.name), "utf8").replace(/\d{4}-\d\d-\d\dT/g, "2020-01-01T"));
  assert.throws(() => board("twin"), ambiguous, "the choices keep their order when twin B has the newer activity, so the board lists it first");
  assert.throws(() => board("Council"), /No recorded project matches this board scope/, "a part of a name is not a match");
});

test("task transitions record their actual time for board detail without a board write", t => {
  const { root, run } = fixture(t);
  run("task", "T1", "set", "state=abandoned");
  const before = snapshot(root);
  const decisions = Object.entries(before).find(([name]) => name.endsWith("/decisions.tsv"))[1];
  assert.ok(Buffer.from(decisions, "hex").toString("utf8").includes("state abandoned"));
  const shown = run("board", "T1", "--view", "task");
  assert.ok(shown.includes("state abandoned"));
  assert.deepEqual(snapshot(root), before);
});

function scopedFixture(t) {
  const f = fixture(t), tool = createStateTool({ defaultRoot: () => f.root });
  const book = readdirSync(f.root).find(name => /-[0-9a-f]{6}$/.test(name));
  const taskFile = join(f.root, book, "tasks.tsv");
  const [header, line] = readFileSync(taskFile, "utf8").split("\n");
  const columns = header.split("\t"), task = line.split("\t");
  task[columns.indexOf("state")] = "verified"; task[columns.indexOf("pr")] = "41";
  writeFileSync(taskFile, header + "\n" + task.join("\t") + "\n");
  const sha = installMergeHead(f.dir), ledger = join(f.root, book, "ledger.tsv");
  writeFileSync(ledger, readFileSync(ledger, "utf8") + `T1\t41\t${sha}\tchecks-pass\t\t\t2026-10-26T00:00:00Z\n`);
  const other = join(f.dir, "unrelated"); mkdirSync(other);
  installMergeHead(other);
  const env = { ...process.env, SAGE_HOME: f.root };
  tool.sage(["init", "--project", other], env);
  const otherBook = readdirSync(f.root).find(name => name.startsWith("unrelated-"));
  return { ...f, tool, env, sha, book, otherBook };
}

test("T49 repair: a scoped task board opens only its assigned logbook", t => {
  const { root, run, book, otherBook } = scopedFixture(t), opened = [];
  const open = fs.openSync;
  t.mock.method(fs, "openSync", (...args) => { opened.push(String(args[0])); return open(...args); });
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  const shown = run("board", "T1", "--view", "task");
  assert.match(shown, /Sample task/);
  assert.ok(opened.some(file => file === join(root, book, "tasks.tsv")), "the real assigned task was read");
  assert.deepEqual(opened.filter(file => file.startsWith(join(root, otherBook) + "/")), [], "no unrelated logbook file was opened");
});

test("T49 repair: damaged unrelated state cannot influence task landing; global merge still refuses it", t => {
  const { root, run, tool, env, sha, otherBook } = scopedFixture(t);
  const before = run("board", "T1", "--view", "task");
  assert.match(before, /project check refuses/i);
  writeFileSync(join(root, otherBook, "tasks.tsv"), "damaged unrelated state\n");
  assert.equal(run("board", "T1", "--view", "task"), before);
  const global = tool.mergeCheck(sha, env, { pr: "41", readOnly: true });
  assert.equal(global.ok, false);
  assert.ok(global.reason.includes(otherBook), global.reason);
});

for (const autopilot of [false, true]) for (const globalState of ["unavailable", "refused"]) {
  test(`T49 round 2: passing project check is not merge approval; autopilot ${autopilot}, global ${globalState}`, t => {
    const { root, run, tool, env, sha, book, otherBook } = scopedFixture(t);
    const ledger = join(root, book, "ledger.tsv");
    writeFileSync(ledger, readFileSync(ledger, "utf8") + ["review-clean", "qa-pass"].map(kind => `T1\t41\t${sha}\t${kind}\t1\t\t2026-10-26T00:00:00Z\n`).join(""));
    assert.equal(tool.boardLandingCheck(sha, env, book, "41").ok, true, "the real project check passes");
    if (globalState === "refused") {
      writeFileSync(join(root, otherBook, "tasks.tsv"), "damaged unrelated state\n");
      assert.equal(tool.mergeCheck(sha, env, { pr: "41", readOnly: true }).ok, false);
    }
    const sources = [{ id: "current", path: root }], logbookKey = `current/${book}`;
    const snapshots = readBoardSources(sources, { logbookKey });
    snapshots[0].projects[0].observations.records.push({ id: "O1", task: "T1", kind: "mode", basis: "observed", source: "sample", observedAt: "2026-10-26T00:00:00Z", recordedAt: "2026-10-26T00:00:00Z", data: { autopilot } });
    const before = snapshot(root);
    const card = buildBoardModel(snapshots, { now: "2026-10-26T00:01:00Z", landing: landingRule(sources, logbookKey) }).tasks[0];
    assert.equal(card.column, "review");
    assert.equal(card.projectCheck.ok, true);
    assert.equal(card.mergeCheck.ok, false);
    assert.match(card.loop.now.text, /project check passes.*global merge check is not checked/i);
    assert.doesNotMatch(JSON.stringify(card.loop), /Autopilot merges|review and merge/);
    assert.match(run("board", "T1", "--view", "task"), /project check passes/i);
    assert.deepEqual(snapshot(root), before);
  });
}

test("F-T846-5: this project is the logbook of this checkout only; another checkout with the same folder name never shows as this one, in the chat board or the board link", t => {
  const dir = mkdtempSync(join(tmpdir(), "sage-board-view-")), root = join(dir, "logbooks"), mine = join(dir, "a", "app"), other = join(dir, "b", "app");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const tool = createStateTool({ defaultRoot: () => root }), env = { ...process.env, SAGE_HOME: root }, sources = [{ id: "current", path: root }];
  const add = (project, title) => tool.sage(["task", "add", "--name", title, "--priority", "P2", "--title", title, "--size", "small", "--project", project], env);
  const board = project => tool.sage(["board", "this", "--view", "chat", "--project", project], env);
  for (const folder of [mine, other]) mkdirSync(folder, { recursive: true });
  tool.sage(["init", "--project", other], env); add(other, "Other checkout task");
  tool.sage(["task", "T1", "set", "state=briefed", "--project", other], env);
  assert.throws(() => board(mine), /No recorded project matches this board scope/, "a checkout with no logbook shows no other checkout's tasks");
  assert.equal(boardProjectKey({ sources, project: mine }), null, "and the board link opens no other checkout");
  tool.sage(["init", "--project", mine], env); add(mine, "Own task");
  assert.equal(boardProjectKey({ sources, project: mine }), basename(tool.storeDir(mine, env)), "its own logbook, also before it records its checkout");
  tool.sage(["task", "T1", "set", "state=briefed", "--project", mine], env);
  const shown = board(mine);
  assert.ok(shown.includes("Own task") && !shown.includes("Other checkout task"), shown);
});

const caseBlind = (() => {
  const dir = mkdtempSync(join(tmpdir(), "sage-board-case-"));
  try { mkdirSync(join(dir, "Probe")); return fs.realpathSync.native(join(dir, "probe")) === fs.realpathSync.native(join(dir, "Probe")); } catch { return false; } finally { rmSync(dir, { recursive: true, force: true }); }
})();
test("F-T846-15: a path in another letter case still finds this checkout's legacy logbook, in the chat board and the board link", { skip: !caseBlind && "the temp folder is on a case-sensitive volume, where a path in another case is another folder" }, t => {
  const dir = mkdtempSync(join(tmpdir(), "sage-board-view-")), root = join(dir, "logbooks"), real = join(dir, "MyApp"), typed = join(dir, "myapp");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const tool = createStateTool({ defaultRoot: () => root }), env = { ...process.env, SAGE_HOME: root }, sources = [{ id: "current", path: root }];
  mkdirSync(real); execFileSync("git", ["init", "-q", real]);
  tool.sage(["init", "--project", real], env);
  tool.sage(["task", "add", "--name", "Own task", "--priority", "P2", "--title", "Own task", "--size", "small", "--project", real], env);
  tool.sage(["task", "T1", "set", "state=briefed", "--project", real], env);
  assert.equal(boardProjectKey({ sources, project: typed }), basename(tool.storeDir(real, env)));
  assert.ok(tool.sage(["board", "this", "--view", "chat", "--project", typed], env).includes("Own task"));
});
