import "./test-env.mjs";
import { fixtureHead, installMergeHead } from "./fixtures/merge-head.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chiefFor, keepReport } from "../plugins/sage/skills/sage/sage.mjs";
import { reportFor } from "./verdict-backing.mjs";

const TOOL = fileURLToPath(new URL("../plugins/sage/skills/sage/sage.mjs", import.meta.url));
const SPY = fileURLToPath(new URL("kill-spy.mjs", import.meta.url));
const SHA = fixtureHead;
const temps = [];
const temp = (prefix) => (temps.push(realpathSync(mkdtempSync(join(tmpdir(), prefix)))), temps.at(-1));
after(() => temps.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

function reviewed(findings) {
  const base = temp("sage-moved-"), project = join(base, "project");
  mkdirSync(project);
  installMergeHead(project);
  const env = { ...process.env, HOME: join(base, "home"), CLAUDE_CONFIG_DIR: join(base, "claude"), CODEX_HOME: join(base, "codex"), SAGE_SHARED_HOME: join(base, "shared"), SAGE_WORKTREES: join(base, "worktrees"), SAGE_TEST_PIDS: "{}", SAGE_TEST_KILLS: join(base, "kills"), NODE_OPTIONS: `--import=${JSON.stringify(SPY)}` };
  delete env.SAGE_HOME;
  const cli = (args) => spawnSync("node", [TOOL, ...args, "--project", project], { env, encoding: "utf8", timeout: 60_000 });
  const expect = (status) => (...args) => {
    const r = cli(args);
    assert.equal(r.status, status, `sage ${args.join(" ")} printed: ${r.stdout}${r.stderr}`);
    return (status ? r.stderr : r.stdout).trim();
  };
  expect(0)("link", "--separate");
  const chief = ["--chief", chiefFor(project, "session-a", env)];
  const ok = (...args) => expect(0)(...args, ...chief), no = (...args) => expect(1)(...args, ...chief);
  ok("task", "add", "--name", tname(), "--priority", "P2", "--title", "a", "--size", "small");
  ok("task", "add", "--name", tname(), "--priority", "P2", "--title", "Later", "--size", "small");
  ok("task", "T1", "set", "state=briefed");
  const lead = ok("run", "add", "T1", "--role", "lead").split(" ")[0];
  for (const state of ["building", "reviewing"]) expect(0)("task", "T1", "set", `state=${state}`, "--lead", lead);
  const run = ok("run", "add", "T1", "--role", "code-reviewer").split(" ")[0];
  keepReport(project, { task: "T1", run, role: "code-reviewer", sha: SHA, text: reportFor("findings", { findings }) }, env);
  ok("run", "done", run, "--status", "done", "--tokens", "1");
  const add = (severity, summary, ...key) => ok("finding", "add", "T1", "--source", "code-reviewer", "--severity", severity, "--summary", summary, "--run", run, "--class", "other", ...key);
  const nextReview = { ok: () => expect(0)("run", "add", "T1", "--role", "code-reviewer", "--lead", lead), no: () => expect(1)("run", "add", "T1", "--role", "code-reviewer", "--lead", lead) };
  const cycle = () => {
    ok("verdict", "T1", "--sha", SHA, "--kind", "checks-pass");
    for (const [kind, role] of [["review-clean", "code-reviewer"], ["qa-pass", "qa"]]) {
      const clean = ok("run", "add", "T1", "--role", role).split(" ")[0];
      keepReport(project, { task: "T1", run: clean, role, sha: SHA, text: reportFor(kind) }, env);
      ok("run", "done", clean, "--status", "done", "--tokens", "1");
      ok("verdict", "T1", "--sha", SHA, "--kind", kind, "--run", clean, "--cycle", "1");
    }
  };
  return { ok, no, run, add, nextReview, cycle };
}

const MAY_MERGE = "T1 may merge: 1 clean cycle on this SHA";

test("T1355 (1): a medium finding moved with --why holds its report finding for the lead, and its findings verdict stops blocking the merge", () => {
  const s = reviewed("\n- K1 medium a.js:1 a bad value");
  s.add("medium", "a bad value");
  s.ok("verdict", "T1", "--sha", SHA, "--kind", "findings", "--run", s.run, "--cycle", "1");
  s.cycle();
  s.ok("finding", "move", "T1", "F-T1-1", "--to", "Check the value later", "--why", "the owner chose a follow-up");
  assert.equal(s.ok("merge-check", "--sha", SHA), MAY_MERGE, "the findings verdict of the moved finding no longer blocks");
  assert.match(s.nextReview.ok(), /^R\d+ running · code-reviewer on T1/, "the moved row holds K1");
});

test("T1355 (2): a move without --why and a move with --why of one run each hold one report finding", () => {
  const s = reviewed("\n- K1 medium a.js:1 a bad value\n- K2 medium b.js:2 a lost row");
  s.add("medium", "a bad value");
  s.add("medium", "a lost row");
  s.ok("finding", "move", "T1", "F-T1-1", "--into", "T2");
  s.ok("finding", "move", "T1", "F-T1-2", "--to", "Keep the row later", "--why", "the owner chose a follow-up");
  assert.match(s.nextReview.ok(), /^R\d+ running · code-reviewer on T1/, "both moves hold their findings");
});

test("T1355 (3): a finding rated low and moved with --why clears its findings verdict for the merge check", () => {
  const s = reviewed("\n- K1 medium a.js:1 a bad value");
  s.add("medium", "a bad value");
  s.ok("verdict", "T1", "--sha", SHA, "--kind", "findings", "--run", s.run, "--cycle", "1");
  s.cycle();
  s.add("low", "a bad value", "--key", "F-T1-1");
  s.ok("finding", "move", "T1", "F-T1-1", "--into", "T2", "--why", "the owner rates it low: it only holds a merge");
  assert.equal(s.ok("merge-check", "--sha", SHA), MAY_MERGE);
});

test("T1355 (4): a move restated in a log row counts once, and the guard names the rows that it counts, so the chief sees the low row that holds no medium finding", () => {
  const s = reviewed("\n- K1 medium a.js:1 the duty is named late\n- K2 medium b.js:2 a subfolder reads nothing");
  s.add("medium", "the duty is named late");
  s.add("low", "a subfolder reads nothing");
  s.ok("finding", "triage", "T1", "F-T1-2", "dismiss", "--reason", "a duplicate of another run's finding");
  s.ok("finding", "move", "T1", "F-T1-1", "--into", "T2", "--why", "the owner: it fails safe");
  s.ok("log", "T1", "F-T1-1 moved to T2 as F-T2-1", "--why", `the open task (from ${s.run}, medium): restated so the guard sees the move`);
  const refusal = s.nextReview.no();
  assert.match(refusal, /report has a medium or high finding with no row on T1: K2 \(medium\)\./, "K2's row is low, so it holds no medium finding");
  assert.match(refusal, new RegExp(` T1 counts 1 row of ${s.run} at medium or above: F-T1-1 \\(medium, moved\\)\\. `), "the move and its restated row count once");
  assert.match(refusal, / A low row holds none: F-T1-2 \(low\)\./);
  s.add("medium", "a subfolder reads nothing", "--key", "F-T1-2");
  s.ok("finding", "triage", "T1", "F-T1-2", "dismiss", "--reason", "a duplicate of another run's finding");
  assert.match(s.nextReview.ok(), /^R\d+ running · code-reviewer on T1/);
});

test("T1364 (F-T1364-2): a --why that names another run's move holds none of that run's findings", () => {
  const s = reviewed("\n- K1 medium a.js:1 a bad value\n- K2 medium b.js:2 a lost row");
  s.add("medium", "a bad value");
  s.ok("finding", "add", "T1", "--source", "owner", "--severity", "low", "--summary", "an owner note", "--class", "other");
  s.ok("finding", "move", "T1", "F-T1-2", "--into", "T2", "--why", `see notes · the open task (from ${s.run}, medium) applies`);
  assert.match(s.nextReview.no(), /report has a medium or high finding with no row on T1: K2 \(medium\)\./, "the reason's words are no move of the run");
});

test("T1364 (F-T1364-4): a --why that starts with another run's move phrase does not hide the move", () => {
  const s = reviewed("\n- K1 medium a.js:1 a bad value");
  s.add("medium", "a bad value");
  s.ok("finding", "move", "T1", "F-T1-1", "--to", "Check the value later", "--why", "the open task (from R99, low) said the same");
  assert.match(s.nextReview.ok(), /^R\d+ running · code-reviewer on T1/, "the move of the run holds K1");
});

test("T1364 (F-T1364-3): a move row that names the top severity holds no report finding, because a high finding never moves", () => {
  const s = reviewed("\n- K1 high a.js:1 a crash");
  s.ok("log", "T1", "F-T1-9 moved to T2 as F-T2-9: x", "--why", `the open task (from ${s.run}, high): y`);
  assert.match(s.nextReview.no(), /report has a medium or high finding with no row on T1: K1 \(high\)\./);
});

test("T1364: a move row in the old form, with the reason first, still holds its report finding", () => {
  const s = reviewed("\n- K1 medium a.js:1 a bad value");
  s.ok("log", "T1", "F-T1-1 moved to T2 as F-T2-1: a bad value", "--why", `the owner chose a follow-up · the follow-up task (from ${s.run}, medium): Later`);
  assert.match(s.nextReview.ok(), /^R\d+ running · code-reviewer on T1/);
});

test("T1364 (F-T1364-1): the new key of a move row with a reason first is never given again", () => {
  const s = reviewed("\n- K1 low a.js:1 a typo");
  s.ok("log", "T1", "F-T1-7 moved to T2 as F-T2-7: a typo", "--why", "the owner chose a follow-up · the open task: Later");
  assert.match(s.ok("finding", "add", "T2", "--source", "owner", "--severity", "low", "--summary", "a new typo", "--class", "other"), /^F-T2-8\b/);
});
