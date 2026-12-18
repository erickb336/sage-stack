import "./test-env.mjs";
import { fixtureHead, installMergeHead } from "./fixtures/merge-head.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
const temp = (prefix) => (temps.push(mkdtempSync(join(tmpdir(), prefix))), temps.at(-1));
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
  const dir = ok("logbook");
  const end = (id, state) => {
    const file = join(dir, "tasks.tsv"), [head, ...rows] = readFileSync(file, "utf8").split("\n"), at = head.split("\t").indexOf("state");
    writeFileSync(file, [head, ...rows.map((row) => row.startsWith(`${id}\t`) ? row.split("\t").with(at, state).join("\t") : row)].join("\n"));
  };
  return { ok, no, run, add, nextReview, cycle, end };
}

const MAY_MERGE = "T1 may merge: 1 clean cycle on this SHA";

test("T1339: moves with a reason, without one and into an open task still count after each destination has ended", () => {
  const s = reviewed("\n- K1 medium a.js:1 a bad value\n- K2 medium b.js:2 a lost row\n- K3 medium c.js:3 a late write");
  for (const summary of ["a bad value", "a lost row", "a late write"]) s.add("medium", summary);
  s.ok("verdict", "T1", "--sha", SHA, "--kind", "findings", "--run", s.run, "--cycle", "1");
  s.cycle();
  assert.match(s.ok("finding", "move", "T1", "F-T1-1", "--to", "Check the value later", "--why", "the owner chose a follow-up"), /^F-T1-1 moved to T3 as F-T3-1 /);
  assert.match(s.ok("finding", "move", "T1", "F-T1-2", "--to", "Keep the row later"), /^F-T1-2 moved to T4 as F-T4-1 /);
  assert.match(s.ok("finding", "move", "T1", "F-T1-3", "--into", "T2", "--why", "T2 changes that file"), /^F-T1-3 moved to T2 as F-T2-1 /);
  for (const [id, state] of [["T2", "merged"], ["T3", "concluded"], ["T4", "abandoned"]]) s.end(id, state);
  assert.match(s.ok("task", "T4"), /^T4 abandoned /, "the destinations have ended");
  assert.equal(s.ok("merge-check", "--sha", SHA), MAY_MERGE, "the findings verdict of the moved findings no longer blocks");
  assert.match(s.nextReview.ok(), /^R\d+ running · code-reviewer on T1/, "the three moves hold K1, K2 and K3");
});

test("T1339: a second row of one move counts once, and a row with a move's words but no move's why holds nothing", () => {
  const s = reviewed("\n- K1 medium a.js:1 a bad value\n- K2 medium b.js:2 a lost row");
  s.add("medium", "a bad value");
  s.ok("finding", "move", "T1", "F-T1-1", "--into", "T2", "--why", "T2 changes that file");
  s.ok("log", "T1", "F-T1-1 moved to T2 as F-T2-1: a bad value", "--why", `the open task (from ${s.run}, medium): Later · T2 changes that file`);
  s.ok("log", "T1", "F-T1-2 moved to T2 as F-T2-2: a lost row", "--why", `the owner moved it (from ${s.run}, medium)`);
  s.end("T2", "merged");
  assert.match(s.nextReview.no(), new RegExp(`with no row on T1: K2 \\(medium\\)\\. .* T1 counts 1 row of ${s.run} at medium or above: F-T1-1 \\(medium, moved\\)\\. `));
});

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

test("T1362 (F-T1362-5): a move row in the old form whose reason starts with a move phrase still holds its report finding", () => {
  const s = reviewed("\n- K1 medium a.js:1 a bad value");
  s.ok("log", "T1", "F-T1-1 moved to T2 as F-T2-1: a bad value", "--why", `the open task: see T2 · the follow-up task (from ${s.run}, medium): Later`);
  assert.match(s.nextReview.ok(), /^R\d+ running · code-reviewer on T1/);
});

test("T1364 (F-T1364-1): the new key of a move row with a reason first is never given again", () => {
  const s = reviewed("\n- K1 low a.js:1 a typo");
  s.ok("log", "T1", "F-T1-7 moved to T2 as F-T2-7: a typo", "--why", "the owner chose a follow-up · the open task: Later");
  assert.match(s.ok("finding", "add", "T2", "--source", "owner", "--severity", "low", "--summary", "a new typo", "--class", "other"), /^F-T2-8\b/);
});

function movedIn({ source = "code-reviewer", into = "briefed", severity = "medium" } = {}) {
  const base = temp("sage-moved-in-"), project = join(base, "project");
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
  ok("task", "T1", "set", "state=reviewing");
  const found = ok("run", "add", "T1", "--role", source).split(" ")[0];
  ok("run", "done", found, "--status", "done", "--tokens", "1");
  ok("finding", "add", "T1", "--source", source, "--severity", severity, "--summary", "a bad value", "--run", found, "--class", "other");
  ok("task", "T2", "set", "state=briefed");
  const lead = ok("run", "add", "T2", "--role", "lead").split(" ")[0];
  const asLead = { ok: (...args) => expect(0)(...args, "--lead", lead), no: (...args) => expect(1)(...args, "--lead", lead) };
  if (into === "building") asLead.ok("task", "T2", "set", "state=building");
  const moved = ok("finding", "move", "T1", "F-T1-1", "--into", "T2");
  if (into === "briefed") asLead.ok("task", "T2", "set", "state=building");
  asLead.ok("task", "T2", "set", "state=reviewing");
  asLead.ok("task", "T2", "set", "pr=5");
  const review = (role, kind, { findings, row, sha = SHA } = {}) => {
    const run = asLead.ok("run", "add", "T2", "--role", role).split(" ")[0];
    keepReport(project, { task: "T2", run, role, sha, text: reportFor(kind, { findings }) }, env);
    if (row) asLead.ok("finding", "add", "T2", "--source", role, "--severity", "medium", "--summary", row, "--run", run, "--class", "other");
    asLead.ok("run", "done", run, "--status", "done", "--tokens", "1");
    return { run, verdict: ["verdict", "T2", "--sha", sha, "--kind", kind, "--cycle", "1", "--pr", "5", "--run", run] };
  };
  const triage = (key) => / · triage (\w+)/.exec(ok("finding", "show", "T2", key))?.[1];
  return { ok, no, asLead, moved, review, triage };
}

const MAY_MERGE_T2 = "T2 may merge: 1 clean cycle on this SHA";

test("T1369 (1): a medium finding moved in at briefed lets the first clean cycle record with no round, and its clean verdict closes it", () => {
  const s = movedIn();
  assert.match(s.moved, /^F-T1-1 moved to T2 as F-T2-1 · T2 briefed · in the brief: F-T2-1 \(medium, code-reviewer\)$/);
  assert.match(s.ok("task", "T2"), / · round 0 · .* · in the brief: F-T2-1 \(medium, code-reviewer\)/, "the lead's view names the brief item");
  const code = s.review("code-reviewer", "review-clean");
  assert.match(s.asLead.ok(...code.verdict), /^T2 review-clean · .* · F-T2-1 moved in before the build: closed, confirmed fixed$/, "no round first");
  s.asLead.ok(...s.review("qa", "qa-pass").verdict);
  s.ok("verdict", "T2", "--sha", SHA, "--kind", "checks-pass");
  assert.equal(s.ok("merge-check", "--sha", SHA), MAY_MERGE_T2, "the first cycle is the clean cycle, with no repair round");
  assert.match(s.ok("task", "T2"), /^T2 reviewing · small · round 0 · /, "no round was used");
});

test("T1369 (2): the source reviewer joins the first cycle when its role is not in the route, and only its verdict closes the brief item", () => {
  const s = movedIn({ source: "security-reviewer" });
  assert.match(s.moved, / · in the brief: F-T2-1 \(medium, security-reviewer, not on the route: add it to the first cycle\)$/);
  for (const [role, kind] of [["code-reviewer", "review-clean"], ["qa", "qa-pass"]]) s.asLead.ok(...s.review(role, kind).verdict);
  s.ok("verdict", "T2", "--sha", SHA, "--kind", "checks-pass");
  assert.match(s.no("merge-check", "--sha", SHA), /T2 has open findings: F-T2-1\. Triage and close them first\. In the brief, each closed by the first verdict of its role: F-T2-1 \(medium, security-reviewer, not on the route: add it to the first cycle\)/, "the route's clean cycle alone does not merge");
  assert.match(s.no("finding", "close", "T2", "F-T2-1"), /F-T2-1 is in the brief of T2: the first security-reviewer verdict on its build closes it when clean, or makes it a fix\. Nothing changed\./);
  assert.match(s.asLead.ok(...s.review("security-reviewer", "security-clean").verdict), / · F-T2-1 moved in before the build: closed, confirmed fixed$/);
  assert.equal(s.ok("merge-check", "--sha", SHA), MAY_MERGE_T2);
});

test("T1369 (3): when the first cycle does not confirm the brief item, it becomes a normal fix, and the normal round rules apply", () => {
  const s = movedIn();
  const code = s.review("code-reviewer", "findings", { findings: "\n- K1 medium a.js:1 the value is still bad", row: "the value is still bad" });
  assert.match(s.asLead.ok(...code.verdict), / · F-T2-1 moved in before the build and is not confirmed: a fix now, for a round \(sage round T2\)$/);
  assert.equal(s.triage("F-T2-1"), "fix");
  const next = s.review("qa", "qa-pass", { sha: "b".repeat(40) });
  assert.match(s.asLead.no(...next.verdict), /T2 has a medium or high finding triaged fix and is not repairing: run round T2 first/);
  assert.match(s.asLead.ok("round", "T2"), /^T2 repairing · round 1 of 3 · fix F-T2-1 · after the repair's commit, move T2 to reviewing: the next cycle confirms each fix, with code-reviewer in it$/, "the moved-in finding is a fix of the round, and the next cycle of its source role confirms it");
});

test("T1369 (4): a finding moved into a building task stays a fix as today, and a move before the build joins the brief", () => {
  for (const [into, triage] of [["building", "fix"], ["briefed", "brief"]]) {
    const s = movedIn({ into });
    assert.equal(s.triage("F-T2-1"), triage, into);
    assert.equal(s.moved.includes("in the brief"), into === "briefed", into);
    const code = s.review("code-reviewer", "review-clean");
    if (into === "building") {
      assert.match(s.asLead.no(...code.verdict), /T2 has a medium or high finding triaged fix and is not repairing: run round T2 first/, into);
      assert.match(s.asLead.ok("round", "T2"), /^T2 repairing · round 1 of 3 · fix F-T2-1 · after the repair's commit, move T2 to reviewing: the next cycle confirms each fix, with code-reviewer in it$/, into);
    } else assert.match(s.asLead.ok(...code.verdict), /closed, confirmed fixed$/, into);
  }
});

test("F-T1488-2: a moved low finding is never triaged fix: at building or later it arrives on the polish list, and a brief one stays there when its role's first cycle finds problems", () => {
  const late = movedIn({ into: "building", severity: "low" });
  assert.equal(late.triage("F-T2-1"), undefined, "moved in at building: no triage, on the polish list");
  assert.match(late.asLead.ok(...late.review("code-reviewer", "review-clean").verdict), /^T2 review-clean · /, "a low finding asks for no round first");
  const early = movedIn({ severity: "low" });
  assert.equal(early.triage("F-T2-1"), "brief");
  const code = early.review("code-reviewer", "findings", { findings: "\n- K1 medium a.js:1 another bad value", row: "another bad value" });
  assert.match(early.asLead.ok(...code.verdict), / · F-T2-1 moved in before the build and is not confirmed: low, so it stays on the polish list$/);
  assert.equal(early.triage("F-T2-1"), undefined, "the low brief item is on the polish list, not a fix");
  early.ok("finding", "triage", "T2", "F-T2-2", "fix");
  assert.match(early.ok("round", "T2"), / · fix F-T2-2 · /, "the round takes only the medium finding");
});
