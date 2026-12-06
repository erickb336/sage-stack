import "./test-env.mjs";
import { fixtureHead, installMergeHead } from "./fixtures/merge-head.mjs";
import { QUESTION } from "./fixtures/question-message.mjs";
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

const LARGE = [["review-clean", "code-reviewer"], ["security-clean", "security-reviewer"], ["ux-clean", "ux-reviewer"], ["qa-pass", "qa"]];

function large(...risk) {
  const base = temp("sage-cleared-"), project = join(base, "project");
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
  const ok = (...args) => expect(0)(...args, ...chief);
  ok("task", "add", "--name", tname(), "--priority", "P2", "--title", "a", "--size", "large", ...risk);
  ok("task", "add", "--name", tname(), "--priority", "P2", "--title", "Later", "--size", "small");
  ok("task", "T1", "set", "state=briefed", "--why", "the test has no design");
  const lead = ok("run", "add", "T1", "--role", "lead").split(" ")[0];
  for (const state of ["building", "reviewing"]) expect(0)("task", "T1", "set", `state=${state}`, "--lead", lead);
  ok("verdict", "T1", "--sha", SHA, "--kind", "checks-pass");
  const verdict = (kind, role, cycle, findings) => {
    const run = ok("run", "add", "T1", "--role", role).split(" ")[0];
    keepReport(project, { task: "T1", run, role, sha: SHA, text: reportFor(kind, { findings }) }, env);
    ok("run", "done", run, "--status", "done", "--tokens", "1");
    return { run, record: () => ok("verdict", "T1", "--sha", SHA, "--kind", kind, "--run", run, "--cycle", String(cycle)) };
  };
  const clean = (cycle) => LARGE.forEach(([kind, role]) => verdict(kind, role, cycle).record());
  const reviewed = (cycle, ...findings) => {
    const review = verdict("findings", "code-reviewer", cycle, findings.map(([severity, summary], k) => `\n- K${k + 1} ${severity} a.js:${k + 1} ${summary}`).join(""));
    const keys = findings.map(([severity, summary]) => ok("finding", "add", "T1", "--source", "code-reviewer", "--severity", severity, "--summary", summary, "--run", review.run, "--class", "other").split(" ")[0]);
    const record = (kind = "findings") => {
      ok("verdict", "T1", "--sha", SHA, "--kind", kind, "--run", review.run, "--cycle", String(cycle));
      LARGE.slice(1).forEach(([other, role]) => verdict(other, role, cycle).record());
    };
    return { keys, record };
  };
  const found = (cycle, ...findings) => {
    const review = reviewed(cycle, ...findings);
    review.record();
    return review.keys;
  };
  const proofCheck = (...lines) => {
    const run = ok("run", "add", "T1", "--role", "qa").split(" ")[0];
    keepReport(project, { task: "T1", run, role: "qa", sha: SHA, text: ["STATUS done", "RESULT PASS", "EVIDENCE", ...lines, "FINDINGS none", "QUESTIONS none", "NOT VERIFIED none", `BRANCH b · head ${SHA}`].join("\n") }, env);
    ok("run", "done", run, "--status", "done", "--tokens", "1");
    return run;
  };
  let gates = 0;
  const owner = (question, options, option = "1") => {
    ok("gate", "add", "--message", QUESTION, "T1", "--question", question, "--options", options, "--recommend", options.split("|")[0]);
    ok("gate", "answer", `G${++gates}`, "--option", option);
    return `G${gates}`;
  };
  const merge = () => ok("merge-check", "--sha", SHA);
  const refused = () => expect(1)("merge-check", "--sha", SHA, ...chief);
  const no = (...args) => expect(1)(...args, ...chief);
  return { ok, no, clean, found, reviewed, proofCheck, owner, merge, refused };
}

const MAY_MERGE = /^T1 may merge: 1 clean cycle and 1 cleared cycle on this SHA$/;

test("T1368 (1): a cycle whose findings the owner moved counts as the second cycle of a large task without a risk flag", () => {
  const s = large();
  const [key] = s.found(1, ["medium", "a bad value"]);
  const gate = s.owner(`Move ${key} to a follow-up task?`, "move|keep");
  s.ok("finding", "move", "T1", key, "--into", "T2", "--gate", gate);
  s.clean(2);
  assert.match(s.merge(), MAY_MERGE, "cycle 1 is cleared by the owner's move, and cycle 2 is fully clean");
});

test("T1368 (2): a chief's dismissal alone, or a dismissal whose gate the owner answered fix, does not clear a cycle; a dismissal that names the owner's gate answered dismiss does", () => {
  const s = large();
  const [key] = s.found(1, ["medium", "a bad value"]);
  s.ok("finding", "triage", "T1", key, "dismiss", "--reason", "the chief reads it as a false alarm");
  s.clean(2);
  assert.match(s.refused(), /T1: 1 of 2 clean cycles on this SHA; cycle 1 does not count: /, "no gate is on the dismissal's record: the chief's dismissal alone clears nothing");
  const fix = s.owner(`Dismiss ${key}?`, "dismiss|fix", "2");
  assert.match(s.no("finding", "triage", "T1", key, "dismiss", "--reason", "the owner's answer", "--gate", fix), new RegExp(`^sage: the owner chose "fix" in ${fix}, not dismiss: --gate names`), "the owner chose fix, not the dismissal");
  assert.match(s.refused(), /T1: 1 of 2 clean cycles on this SHA/);
  const dismiss = s.owner(`Dismiss ${key}? It is a false alarm.`, "dismiss|fix");
  s.ok("finding", "triage", "T1", key, "dismiss", "--reason", "the owner's answer", "--gate", dismiss);
  assert.match(s.merge(), MAY_MERGE, "the dismissal names the owner's gate, which names the key and is answered dismiss");
});

test("T1368 (3): a task with a risk flag needs 2 fully clean cycles; the same cycles merge a task without one", () => {
  for (const risk of [[], ["--risk", "input"]]) {
    const s = large(...risk);
    const [key] = s.found(1, ["medium", "a bad value"]);
    const gate = s.owner(`Move ${key} to a follow-up task?`, "move|keep");
    s.ok("finding", "move", "T1", key, "--into", "T2", "--gate", gate);
    s.clean(2);
    if (!risk.length) {
      assert.match(s.merge(), MAY_MERGE, "no risk flag: the cleared cycle counts");
      continue;
    }
    assert.match(s.refused(), /T1: 1 of 2 clean cycles on this SHA/, "a risk flag: the cleared cycle does not count");
    s.clean(3);
    assert.match(s.merge(), /^T1 may merge: 2 clean cycles on this SHA$/, "2 fully clean cycles merge it");
  }
});

test("T1368 (4): 2 cleared cycles alone do not merge a head: it needs one fully clean cycle", () => {
  const s = large();
  for (const cycle of [1, 2]) {
    const [key] = s.found(cycle, ["medium", `a bad value ${cycle}`]);
    const gate = s.owner(`Move ${key} to a follow-up task?`, "move|keep");
    s.ok("finding", "move", "T1", key, "--into", "T2", "--gate", gate);
  }
  assert.match(s.refused(), /T1: 0 of 2 clean cycles on this SHA, and 2 cleared cycles: a cleared cycle counts only next to one fully clean cycle/);
  s.clean(3);
  assert.match(s.merge(), MAY_MERGE, "one fully clean cycle, and one of the cleared cycles as the second");
});

test("T1368 (5, F-T1368-1): an open low finding stays out of the check, and a low needs no owner's answer to clear a cycle", () => {
  const s = large();
  const [medium, open, dismissed] = s.found(1, ["medium", "a bad value"], ["low", "a typo"], ["low", "a long line"]);
  s.ok("finding", "triage", "T1", dismissed, "dismiss", "--reason", "the chief: polish only");
  const gate = s.owner(`Move ${medium} to a follow-up task?`, "move|keep");
  s.ok("finding", "move", "T1", medium, "--into", "T2", "--gate", gate);
  s.clean(2);
  assert.match(s.merge(), MAY_MERGE, `${open} is open and low, ${dismissed} is low and dismissed by the chief: no question about either`);
});

test("T1368 (F-T1368-2): the owner's answer fix to a fix|dismiss gate, then the chief's dismissal, clears no cycle", () => {
  const s = large();
  const [key] = s.found(1, ["medium", "a bad value"]);
  const fix = s.owner(`Fix ${key} in a repair round, or dismiss it?`, "fix|dismiss");
  s.ok("finding", "triage", "T1", key, "dismiss", "--reason", "the chief reads it as a false alarm");
  s.clean(2);
  assert.match(s.refused(), /^sage: T1: 1 of 2 clean cycles on this SHA; cycle 1 does not count: /, "the owner chose fix, the first option: the chief's dismissal is its own");
  assert.match(s.no("finding", "triage", "T1", key, "dismiss", "--reason", "the owner's answer", "--gate", fix), new RegExp(`^sage: the owner chose "fix" in ${fix}, not dismiss`));
  const dismiss = s.owner(`Fix ${key} in a repair round, or dismiss it? It is a false alarm.`, "fix|dismiss", "2");
  s.ok("finding", "triage", "T1", key, "dismiss", "--reason", "the owner's answer", "--gate", dismiss);
  assert.match(s.merge(), MAY_MERGE, "the second option, dismiss, is the owner's answer on the dismissal's record");
});

test("T1368 (F-T1368-10): an owner's answer move does not back the chief's dismissal, and an answer dismiss does not back a move", () => {
  const s = large();
  const [key] = s.found(1, ["medium", "a bad value"]);
  const move = s.owner(`Move ${key} to a follow-up task?`, "move|keep");
  s.ok("finding", "triage", "T1", key, "dismiss", "--reason", "the chief dismisses it instead of the move");
  s.clean(2);
  assert.match(s.refused(), /^sage: T1: 1 of 2 clean cycles on this SHA; cycle 1 does not count: /, `the owner chose move for ${key}, and the chief dismissed it`);
  assert.match(s.no("finding", "triage", "T1", key, "dismiss", "--reason", "the chief's choice", "--gate", move), new RegExp(`^sage: the owner chose "move" in ${move}, not dismiss`));
  const other = large();
  const [kept] = other.found(1, ["medium", "a slow page"]);
  const dismiss = other.owner(`Dismiss ${kept}?`, "dismiss|fix");
  assert.match(other.no("finding", "move", "T1", kept, "--into", "T2", "--gate", dismiss), new RegExp(`^sage: the owner chose "dismiss" in ${dismiss}, not move`));
});

test("T1368 (F-T1368-7): only an answer that is the action backs it; a gate that names several keys backs each finding whose record names it, and no other", () => {
  const s = large();
  const [key] = s.found(1, ["medium", "one"]);
  s.owner(`Fix ${key} now?`, "fix|move");
  const design = s.owner(`Approve the design? It answers ${key}.`, "approve|change");
  s.ok("finding", "triage", "T1", key, "dismiss", "--reason", "the chief reads the answers as a dismissal");
  s.clean(2);
  assert.match(s.refused(), /^sage: T1: 1 of 2 clean cycles on this SHA; cycle 1 does not count: /, "the first options fix and approve are no dismissal");
  assert.match(s.no("finding", "triage", "T1", key, "dismiss", "--reason", "r", "--gate", design), new RegExp(`^sage: the owner chose "approve" in ${design}, not dismiss`), "an answer that is not the action backs nothing");
  const m = large();
  const [a, b, c] = m.found(1, ["medium", "one"], ["medium", "two"], ["medium", "three"]);
  const both = m.owner(`Dismiss ${a} and ${b}? They are false alarms.`, "dismiss|fix");
  assert.match(m.no("finding", "triage", "T1", c, "dismiss", "--reason", "r", "--gate", both), new RegExp(`^sage: ${both}'s question does not name ${c}`));
  m.ok("finding", "triage", "T1", a, "dismiss", "--reason", "the chief's own reading");
  m.ok("finding", "triage", "T1", b, "dismiss", "--reason", "the owner's answer", "--gate", both);
  m.ok("finding", "triage", "T1", c, "dismiss", "--reason", "the chief's own reading");
  m.clean(2);
  assert.match(m.refused(), /cycle 1 does not count/, `${a}'s dismissal names no gate, and no gate names ${c}`);
  m.ok("finding", "triage", "T1", a, "dismiss", "--reason", "the owner's answer", "--gate", both);
  assert.match(m.refused(), /cycle 1 does not count/, `${c} still has only the chief's dismissal`);
  m.ok("finding", "triage", "T1", c, "dismiss", "--reason", "the owner's answer", "--gate", m.owner(`Dismiss ${c}?`, "dismiss|fix"));
  assert.match(m.merge(), MAY_MERGE, "each dismissal names a gate that names its key and is answered dismiss");
});

test("T1368 (F-T1368-6): a clean verdict over a finding that the chief alone dismissed or moved is no fully clean cycle; a proof check's drop keeps it fully clean, and the owner's gate makes it a cleared cycle", () => {
  for (const how of ["dismissed", "moved"]) {
    const s = large();
    const review = s.reviewed(1, ["medium", "a bad value"]);
    if (how === "dismissed") s.ok("finding", "triage", "T1", review.keys[0], "dismiss", "--reason", "the chief reads it as a false alarm");
    else s.ok("finding", "move", "T1", review.keys[0], "--into", "T2");
    review.record("review-clean");
    s.clean(2);
    assert.match(s.refused(), /^sage: T1: 1 of 2 clean cycles on this SHA; cycle 1 does not count: a move or dismissal above low of its runs has no owner's answer on its record/, `the chief ${how} the finding alone, and the run's verdict is review-clean`);
  }
  const proof = large();
  const dropped = proof.reviewed(1, ["medium", "a bad value"]);
  const check = proof.proofCheck(`- ${dropped.keys[0]} not reproduced`);
  proof.ok("finding", "triage", "T1", dropped.keys[0], "dismiss", "--proof", check);
  dropped.record("review-clean");
  proof.clean(2);
  assert.match(proof.merge(), /^T1 may merge: 2 clean cycles on this SHA$/, "the proof check did not reproduce the finding: both cycles are fully clean");
  const owned = large();
  const gated = owned.reviewed(1, ["medium", "a bad value"]);
  owned.ok("finding", "triage", "T1", gated.keys[0], "dismiss", "--reason", "the owner's answer", "--gate", owned.owner(`Dismiss ${gated.keys[0]}?`, "dismiss|fix"));
  gated.record("review-clean");
  owned.clean(2);
  assert.match(owned.merge(), MAY_MERGE, "the owner's dismissal makes cycle 1 a cleared cycle, not a fully clean one");
});
