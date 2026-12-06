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
  const found = (cycle, ...findings) => {
    const review = verdict("findings", "code-reviewer", cycle, findings.map(([severity, summary], k) => `\n- K${k + 1} ${severity} a.js:${k + 1} ${summary}`).join(""));
    const keys = findings.map(([severity, summary]) => ok("finding", "add", "T1", "--source", "code-reviewer", "--severity", severity, "--summary", summary, "--run", review.run, "--class", "other").split(" ")[0]);
    review.record();
    LARGE.slice(1).forEach(([kind, role]) => verdict(kind, role, cycle).record());
    return keys;
  };
  let gates = 0;
  const owner = (question, options, option = "1") => {
    ok("gate", "add", "--message", QUESTION, "T1", "--question", question, "--options", options, "--recommend", options.split("|")[0]);
    ok("gate", "answer", `G${++gates}`, "--option", option);
  };
  const merge = () => ok("merge-check", "--sha", SHA);
  const refused = () => expect(1)("merge-check", "--sha", SHA, ...chief);
  return { ok, clean, found, owner, merge, refused };
}

const MAY_MERGE = /^T1 may merge: 1 clean cycle and 1 cleared cycle on this SHA$/;

test("T1368 (1): a cycle whose findings the owner moved counts as the second cycle of a large task without a risk flag", () => {
  const s = large();
  const [key] = s.found(1, ["medium", "a bad value"]);
  s.owner(`Move ${key} to a follow-up task?`, "move|keep");
  s.ok("finding", "move", "T1", key, "--into", "T2");
  s.clean(2);
  assert.match(s.merge(), MAY_MERGE, "cycle 1 is cleared by the owner's move, and cycle 2 is fully clean");
});

test("T1368 (2): a chief's dismissal alone, or an answer that is not the gate's first option, does not clear a cycle; the owner's answer that names the key does", () => {
  const s = large();
  const [key] = s.found(1, ["medium", "a bad value"]);
  s.ok("finding", "triage", "T1", key, "dismiss", "--reason", "the chief reads it as a false alarm");
  s.clean(2);
  assert.match(s.refused(), /T1: 1 of 2 clean cycles on this SHA/, "no gate names the key: the chief's dismissal alone clears nothing");
  s.owner(`Dismiss ${key}?`, "dismiss|fix", "2");
  assert.match(s.refused(), /T1: 1 of 2 clean cycles on this SHA/, "the owner chose fix, not the dismissal");
  s.owner(`Dismiss ${key}? It is a false alarm.`, "dismiss|fix");
  assert.match(s.merge(), MAY_MERGE, "the owner's answer names the key and chose the dismissal");
});

test("T1368 (3): a task with a risk flag needs 2 fully clean cycles; the same cycles merge a task without one", () => {
  for (const risk of [[], ["--risk", "input"]]) {
    const s = large(...risk);
    const [key] = s.found(1, ["medium", "a bad value"]);
    s.owner(`Move ${key} to a follow-up task?`, "move|keep");
    s.ok("finding", "move", "T1", key, "--into", "T2");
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
    s.owner(`Move ${key} to a follow-up task?`, "move|keep");
    s.ok("finding", "move", "T1", key, "--into", "T2");
  }
  assert.match(s.refused(), /T1: 0 of 2 clean cycles on this SHA, and 2 cleared cycles: a cleared cycle counts only next to one fully clean cycle/);
  s.clean(3);
  assert.match(s.merge(), MAY_MERGE, "one fully clean cycle, and one of the cleared cycles as the second");
});

test("T1368 (5, F-T1368-1): an open low finding stays out of the check, and a low needs no owner's answer to clear a cycle", () => {
  const s = large();
  const [medium, open, dismissed] = s.found(1, ["medium", "a bad value"], ["low", "a typo"], ["low", "a long line"]);
  s.ok("finding", "triage", "T1", dismissed, "dismiss", "--reason", "the chief: polish only");
  s.owner(`Move ${medium} to a follow-up task?`, "move|keep");
  s.ok("finding", "move", "T1", medium, "--into", "T2");
  s.clean(2);
  assert.match(s.merge(), MAY_MERGE, `${open} is open and low, ${dismissed} is low and dismissed by the chief: no question about either`);
});
