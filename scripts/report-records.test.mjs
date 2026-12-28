import { tempDir } from "./test-env.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, afterEach } from "node:test";
import { fileURLToPath } from "node:url";
import { chiefFor, keepReport, recordReport, stopReport, storeDir } from "../plugins/sage/skills/sage/sage.mjs";
import { readReport } from "../packages/sage-core/report-reader.mjs";
import { HOLD_QUESTION, QUESTION } from "./fixtures/question-message.mjs";
import { fixClock } from "./fixed-clock.mjs";
import { splitTest } from "./test-split.mjs";

const test = splitTest();

const TOOL = fileURLToPath(new URL("../plugins/sage/skills/sage/sage.mjs", import.meta.url));
const SPY = fileURLToPath(new URL("kill-spy.mjs", import.meta.url));
const CLOCK = fileURLToPath(new URL("fixed-clock.mjs", import.meta.url));
const temps = [], undo = [];
after(() => temps.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
afterEach(() => undo.splice(0).forEach((f) => f()));

const report = ({ result, findings = "none", evidence = "the test's review", sha, status = "done" }) =>
  [`STATUS ${status}`, `RESULT ${result}`, `EVIDENCE ${evidence}`, `FINDINGS ${findings}`, "QUESTIONS none", "NOT VERIFIED none", `BRANCH sage/t1 head ${sha}`].join("\n");
const MEDIUM = "\n- K1 medium src/app.js:12 an empty name saves a blank row\n  proof: `node test.mjs`\n  saw: `not ok 1 empty name`";
const LOW = "\n- K2 low src/app.js:30 the label is long";

function setup({ oneSecond = false, add, moved, size = "small" } = {}) {
  const base = tempDir("sage-records-");
  temps.push(base);
  const project = join(base, "project");
  mkdirSync(project);
  const clock = oneSecond && new Date(Math.floor(Date.now() / 1000) * 1000).toISOString();
  if (clock) undo.push(fixClock(clock));
  const env = { ...process.env, HOME: join(base, "home"), SAGE_HOME: join(base, "sage"), CLAUDE_CONFIG_DIR: join(base, "claude"), CODEX_HOME: join(base, "codex"), SAGE_SHARED_HOME: join(base, "shared"), SAGE_WORKTREES: join(base, "worktrees"), SAGE_TEST_PIDS: "{}", SAGE_TEST_KILLS: join(base, "kills"),
    NODE_OPTIONS: [SPY, ...(clock ? [CLOCK] : [])].map((file) => `--import=${JSON.stringify(file)}`).join(" "), ...(clock && { SAGE_TEST_CLOCK: clock }) };
  const git = (...args) => execFileSync("git", ["-C", project, "-c", "user.name=Sage", "-c", "user.email=sage@example.test", ...args], { encoding: "utf8", env }).trim();
  git("init", "-q", "-b", "main");
  git("commit", "-q", "--allow-empty", "-m", "main");
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  git("checkout", "-q", "-b", "sage/t1");
  const commit = (message) => (writeFileSync(join(project, "app.txt"), message), git("add", "app.txt"), git("commit", "-q", "-m", message), git("rev-parse", "HEAD"));
  const cli = (args) => spawnSync("node", [TOOL, ...args, "--project", project], { env, encoding: "utf8", timeout: 60_000 });
  const expect = (status) => (...args) => {
    const r = cli(args);
    assert.equal(r.status, status, `sage ${args.join(" ")} printed: ${r.stdout}${r.stderr}`);
    return (status ? r.stderr : r.stdout).trim();
  };
  expect(0)("link", "--separate");
  const chief = ["--chief", chiefFor(project, "session-a", env)];
  const ok = (...args) => expect(0)(...args, ...chief), no = (...args) => expect(1)(...args, ...chief);
  ok("task", "add", "--name", tname(), "--priority", "P2", "--title", "a", "--size", size, ...(add ? ["--add", add, "--why", "the test needs it"] : []));
  if (moved) {
    ok("task", "add", "--name", tname(), "--priority", "P2", "--title", "b", "--size", "small");
    ok("task", "T2", "set", "state=briefed");
    const run = ok("run", "add", "T2", "--role", "code-reviewer").split(" ")[0];
    ok("finding", "add", "T2", "--source", "code-reviewer", "--severity", "medium", "--summary", "blank-row", "--run", run, "--class", "other");
    ok("finding", "move", "T2", "F-T2-1", "--into", "T1");
  }
  ok("task", "T1", "set", "state=briefed", ...(size === "large" ? ["--why", "test"] : []));
  const lead = ok("run", "add", "T1", "--role", "lead").split(" ")[0];
  const asLead = (...args) => expect(0)(...args, "--lead", lead), leadNo = (...args) => expect(1)(...args, "--lead", lead);
  asLead("task", "T1", "set", "state=building", "branch=sage/t1");
  const h1 = commit("first build");
  asLead("task", "T1", "set", "state=reviewing", "pr=7");
  const addRun = (role) => asLead("run", "add", "T1", "--role", role).split(" ")[0];
  const keep = (role, text, sha, record, run = addRun(role)) => {
    keepReport(project, { task: "T1", run, role, sha, text, record }, env);
    return run;
  };
  const stop = (role, text, sha) => ((run) => ({ run, out: recordReport(project, { run }, env) }))(keep(role, text, sha, true));
  const table = (name) => {
    const [head, ...rows] = readFileSync(join(storeDir(project, env), `${name}.tsv`), "utf8").trim().split("\n"), cols = head.split("\t");
    return rows.map((row) => Object.fromEntries(row.split("\t").map((v, i) => [cols[i], v])));
  };
  return { project, env, ok, no, asLead, leadNo, other: expect(0), read: expect(0), commit, addRun, keep, stop, table, h1, dir: storeDir(project, env) };
}

test("T1411 walk: a medium and a low finding, a round with only the medium, a repair commit, a cycle that confirms the fix, verifying; the lead types no run done, finding add or verdict", () => {
  const s = setup();
  const review = s.stop("code-reviewer", report({ result: "FINDINGS", findings: MEDIUM + LOW, sha: s.h1 }), s.h1);
  assert.match(review.out, new RegExp(`^${review.run} done · recorded from its report: findings F-T1-1 \\(medium\\), F-T1-2 \\(low\\) · verdict waits for the triage of F-T1-1 \\(medium\\), after the proof check$`));
  const qa = s.stop("qa", report({ result: "PASS", sha: s.h1 }), s.h1);
  assert.match(qa.out, /recorded from its report: no new finding · verdict qa-pass on [0-9a-f]{7}, cycle 1$/);
  const proof = s.stop("qa", report({ result: "PASS", evidence: "\n- F-T1-1 reproduced", sha: s.h1 }), s.h1);
  assert.match(proof.out, /done · a proof check: F-T1-1 reproduced$/);
  assert.match(s.asLead("finding", "triage", "T1", "F-T1-1", "fix", "--proof", proof.run), new RegExp(`· ${review.run}'s verdict findings on ${s.h1.slice(0, 7)}, cycle 1$`));
  assert.match(s.leadNo("finding", "triage", "T1", "F-T1-2", "fix"), /F-T1-2 is low, and a low finding never joins a repair round\. A low finding stays open on the task's polish list/);
  assert.match(s.asLead("round", "T1"), /^T1 repairing · round 1 of 3 · fix F-T1-1 · after the repair's commit and its CI, move T1 to reviewing: the next cycle confirms each fix, with code-reviewer in it$/);
  assert.match(s.leadNo("task", "T1", "set", "state=reviewing"), /has verdicts already, so the repair's commit is not on the branch yet/);
  const h2 = s.commit("the repair");
  s.asLead("task", "T1", "set", "state=reviewing");
  const again = s.stop("code-reviewer", report({ result: "CLEAN", evidence: "\n- F-T1-1 fixed", sha: h2 }), h2);
  assert.match(again.out, new RegExp(`verdict review-clean on ${h2.slice(0, 7)}, cycle 1 · fixed: F-T1-1 closed$`));
  assert.match(s.stop("qa", report({ result: "PASS", sha: h2 }), h2).out, /verdict qa-pass on [0-9a-f]{7}, cycle 1$/);
  s.ok("verdict", "T1", "--sha", h2, "--kind", "checks-pass");
  s.asLead("task", "T1", "set", "state=verifying");
  const findings = s.table("findings");
  assert.deepEqual(findings.map((f) => [f.key, f.severity, f.status, f.run, f.class]), [["F-T1-1", "medium", "closed", review.run, "other"], ["F-T1-2", "low", "open", review.run, "other"]], "the low stays open on the polish list");
  assert.deepEqual(s.table("ledger").filter((r) => r.run).map((r) => [r.sha === s.h1 ? "H1" : "H2", r.kind, r.cycle, r.run, r.pr]),
    [["H1", "qa-pass", "1", qa.run, "7"], ["H1", "findings", "1", review.run, "7"], ["H2", "review-clean", "1", again.run, "7"], ["H2", "qa-pass", "1", s.table("runs").at(-1).id, "7"]]);
  assert.ok(s.table("runs").filter((r) => r.role !== "lead").every((r) => r.status === "done" && r.ended), "every helper run ended at its stop");
  assert.equal(s.table("tasks")[0].state, "verifying");
});

test("T1411 cut 1: a fix that the next cycle reports again stays open and joins the next round; the round that fixed none of its keys is a replan", () => {
  const s = setup();
  const review = s.stop("code-reviewer", report({ result: "FINDINGS", findings: MEDIUM, sha: s.h1 }), s.h1);
  const proof = s.stop("qa", report({ result: "PASS", evidence: "\n- F-T1-1 reproduced", sha: s.h1 }), s.h1);
  s.asLead("finding", "triage", "T1", "F-T1-1", "fix", "--proof", proof.run);
  s.asLead("round", "T1");
  const h2 = s.commit("a repair that misses");
  s.asLead("task", "T1", "set", "state=reviewing");
  const again = s.stop("code-reviewer", report({ result: "FINDINGS", findings: "\n- F-T1-1 medium src/app.js:12 the blank row still saves\n  proof: `node test.mjs`\n  saw: `not ok 1 empty name`", sha: h2 }), h2);
  assert.match(again.out, new RegExp(`no new finding · reported again: F-T1-1 \\(medium\\) · verdict findings on ${h2.slice(0, 7)}, cycle 1 · not confirmed: F-T1-1, for the next round`));
  const row = s.table("findings").find((f) => f.key === "F-T1-1");
  assert.deepEqual([row.status, row.triage, row.round, row.run], ["open", "fix", "1", review.run], "one row, still open, now waiting for round 2");
  assert.match(s.asLead("round", "T1"), /^T1 replan: round 1 did not fix F-T1-1/);
});

const THREE = ["an empty name saves a blank row", "a long name is cut", "a failed save says saved"].map((what, k) => `\n- K${k + 1} medium src/app.js:${12 + k} ${what}\n  proof: \`node test${k + 1}.mjs\`\n  saw: \`not ok ${k + 1}\``).join("");
const KEYS = ["F-T1-1", "F-T1-2", "F-T1-3"];
function inRound1({ limit } = {}) {
  const s = setup();
  if (limit) s.ok("config", `max_rounds=${limit}`);
  s.stop("code-reviewer", report({ result: "FINDINGS", findings: THREE, sha: s.h1 }), s.h1);
  const proof = s.stop("qa", report({ result: "PASS", evidence: KEYS.map((k) => `\n- ${k} reproduced`).join(""), sha: s.h1 }), s.h1);
  for (const key of KEYS) s.asLead("finding", "triage", "T1", key, "fix", "--proof", proof.run);
  assert.match(s.asLead("round", "T1"), /^T1 repairing · round 1 of \d · fix F-T1-1,F-T1-2,F-T1-3 /);
  return s;
}
function ciFails(s, sha, { add = ["--source", "checks"] } = {}) {
  s.asLead("verdict", "T1", "--sha", sha, "--kind", "checks-fail", "--pr", "7");
  const key = s.asLead("finding", "add", "T1", ...add, "--severity", "medium", "--summary", `ci-fails-on-${sha.slice(0, 7)}`).split(" ")[0];
  s.asLead("finding", "triage", "T1", key, "fix");
  return key;
}
const taskRow = (s) => (({ state, round, keys }) => ({ state, round, keys }))(s.table("tasks")[0]);

test("T1663: CI fails on a repair's commit: the failure joins the round that runs, and after CI passes on the next commit one clean cycle confirms the round's findings", () => {
  const s = inRound1(), h2 = s.commit("the repair of three findings");
  assert.equal(ciFails(s, h2), "F-T1-4");
  assert.equal(s.asLead("round", "T1"), "T1 repairing · round 1 of 3 · the CI failure F-T1-4 joined round 1 · fix F-T1-4 · when CI passes on the repair's commit, close F-T1-4, then move T1 to reviewing: the next cycle, with code-reviewer, confirms F-T1-1,F-T1-2,F-T1-3");
  assert.deepEqual(taskRow(s), { state: "repairing", round: "1", keys: "F-T1-1,F-T1-2,F-T1-3,F-T1-4" });
  assert.match(s.leadNo("finding", "close", "T1", "F-T1-4"), /checks failed on the head of T1's branch/, "no close while the head has the failure");
  assert.match(s.leadNo("task", "T1", "set", "state=reviewing"), /has verdicts already, so the repair's commit is not on the branch yet/);
  const h3 = s.commit("the repair of the CI failure");
  s.asLead("finding", "close", "T1", "F-T1-4");
  s.asLead("task", "T1", "set", "state=reviewing");
  assert.match(s.stop("code-reviewer", report({ result: "CLEAN", evidence: KEYS.map((k) => `\n- ${k} fixed`).join(""), sha: h3 }), h3).out, /verdict review-clean on [0-9a-f]{7}, cycle 1 · fixed: F-T1-1, F-T1-2, F-T1-3 closed$/);
  s.stop("qa", report({ result: "PASS", sha: h3 }), h3);
  assert.match(s.asLead("task", "T1", "set", "state=verifying"), /^T1 verifying .* round 1 /);
  s.ok("verdict", "T1", "--sha", h3, "--kind", "checks-pass");
  assert.match(s.read("merge-check", "--sha", h3), /^T1 may merge/);
});

test("T1663: a lead that moves to reviewing before it closes the joined CI failure still closes it there, and the merge check names that step", () => {
  const s = inRound1();
  ciFails(s, s.commit("the repair"));
  s.asLead("round", "T1");
  const h3 = s.commit("the repair of the CI failure");
  s.asLead("task", "T1", "set", "state=reviewing");
  s.stop("code-reviewer", report({ result: "CLEAN", sha: h3 }), h3);
  assert.match(s.no("merge-check", "--sha", h3), /this round \([^)]*sage finding close T1 F-T1-4\)/, "close it by hand, and start no second round");
  assert.match(s.asLead("finding", "close", "T1", "F-T1-4"), /^F-T1-4 closed/);
});

test("T1663: a round takes one CI failure: a second one in it is a replan, and with the rounds spent a hold", () => {
  for (const [limit, end] of [[3, /^T1 replan: round 1 did not fix F-T1-1,F-T1-2,F-T1-3,F-T1-4\./], [1, /^T1 held: 1 repair round did not make it clean\./]]) {
    const s = inRound1({ limit });
    ciFails(s, s.commit("the repair"));
    assert.match(s.asLead("round", "T1"), /joined round 1/, `limit ${limit}: the failure joins, also in the last round`);
    ciFails(s, s.commit("a repair that CI fails too"));
    assert.match(s.asLead("round", "T1"), end);
  }
});

test("T1663: a CI failure in a round that repairs a CI failure is a replan, also when the chief recorded the first one with source qa and the lead run", () => {
  for (const byChief of [false, true]) {
    const s = setup();
    if (byChief) {
      const lead = s.table("runs").find((r) => r.role === "lead").id;
      s.ok("verdict", "T1", "--sha", s.h1, "--kind", "checks-fail");
      s.ok("finding", "add", "T1", "--source", "qa", "--severity", "medium", "--summary", "ci fails", "--run", lead, "--class", "other");
      s.ok("finding", "triage", "T1", "F-T1-1", "fix");
    } else ciFails(s, s.h1);
    assert.match(s.asLead("round", "T1"), /^T1 repairing · round 1 of 3 · fix F-T1-1 /);
    ciFails(s, s.commit("a repair that CI fails too"));
    assert.match(s.asLead("round", "T1"), /^T1 replan: round 1 did not fix F-T1-1\./, `by the chief: ${byChief}`);
  }
});

test("T1663: only a checks finding with checks-fail on the head joins a round: a review's finding, one beside a CI failure, a checks finding with no failed head and an older failure are a replan", () => {
  const review = (s, sha) => { s.asLead("finding", "add", "T1", "--source", "qa", "--severity", "medium", "--summary", "another problem", "--run", s.addRun("qa"), "--class", "other"); s.asLead("finding", "triage", "T1", "F-T1-4", "fix"); return sha; };
  const cases = {
    "a review's finding": (s, h2) => review(s, h2),
    "a review's finding on a failed head": (s, h2) => { review(s, h2); s.asLead("verdict", "T1", "--sha", h2, "--kind", "checks-fail", "--pr", "7"); },
    "a review's finding beside a CI failure": (s, h2) => { review(s, h2); ciFails(s, h2); },
    "no failed head": (s) => { s.asLead("finding", "add", "T1", "--source", "checks", "--severity", "medium", "--summary", "ci"); s.asLead("finding", "triage", "T1", "F-T1-4", "fix"); },
    "a failure on an older commit": (s, h2) => { ciFails(s, h2); s.commit("a newer head"); },
  };
  for (const [name, make] of Object.entries(cases)) {
    const s = inRound1();
    make(s, s.commit("the repair"));
    assert.match(s.asLead("round", "T1"), /^T1 replan: round 1 did not fix F-T1-1,F-T1-2,F-T1-3\./, name);
  }
  const low = inRound1();
  low.asLead("verdict", "T1", "--sha", low.commit("the repair"), "--kind", "checks-fail", "--pr", "7");
  low.asLead("finding", "add", "T1", "--source", "checks", "--severity", "low", "--summary", "ci");
  assert.match(low.leadNo("finding", "triage", "T1", "F-T1-4", "fix"), /F-T1-4 is low, and a low finding never joins a repair round/);
});

test("T1663: after a CI failure joined, a cycle that confirms no finding of the round is still a replan, and one that confirms some starts round 2, which takes a CI failure of its own", () => {
  const again = (keys) => keys.map((k) => `\n- ${k} medium src/app.js:12 it still fails\n  proof: \`node test.mjs\`\n  saw: \`not ok 1\``).join("");
  for (const fixed of [0, 2]) {
    const s = inRound1();
    ciFails(s, s.commit("the repair"));
    s.asLead("round", "T1");
    const h3 = s.commit("the repair of the CI failure");
    s.asLead("finding", "close", "T1", "F-T1-4");
    s.asLead("task", "T1", "set", "state=reviewing");
    s.stop("code-reviewer", report({ result: "FINDINGS", evidence: KEYS.slice(0, fixed).map((k) => `\n- ${k} fixed`).join("") || "none", findings: again(KEYS.slice(fixed)), sha: h3 }), h3);
    if (!fixed) {
      assert.match(s.asLead("round", "T1"), /^T1 replan: round 1 did not fix /);
      continue;
    }
    assert.match(s.asLead("round", "T1"), /^T1 repairing · round 2 of 3 · fix F-T1-3 /);
    ciFails(s, s.commit("the repair of round 2"));
    assert.match(s.asLead("round", "T1"), /^T1 repairing · round 2 of 3 · the CI failure F-T1-5 joined round 2 /);
  }
});

const logbookOf = (s) => readdirSync(s.dir).filter((name) => name.endsWith(".tsv")).map((name) => [name, readFileSync(join(s.dir, name), "utf8")]);
function refusesRound(s, sha, keys, next, as = s.leadNo) {
  const before = logbookOf(s), said = as("round", "T1");
  assert.ok(said.includes(`the repair of round 1 is on T1's branch (${sha.slice(0, 7)}), and no review has looked at it for ${keys} yet, so it needs no new round. Next: wait for CI to pass on this head, then ${next}. Nothing changed.`), said);
  assert.deepEqual(logbookOf(s), before, "the refusal changes no logbook file");
}
const CYCLE = "run the cycle on this head, with code-reviewer in it";

test("T1667 F-T1667-3: round refuses while no review has looked at the round's repair, changes nothing and names the cycle, on each path into the round, also in the last round; a cycle that confirms no key is still a replan", () => {
  const ALL = KEYS.join(","), toReviewing = (s) => s.asLead("task", "T1", "set", "state=reviewing");
  const cases = {
    "the lead moved it to reviewing": (s) => { const h2 = s.commit("the repair"); toReviewing(s); refusesRound(s, h2, ALL, CYCLE); return h2; },
    "the chief moved it, and runs round": (s) => { const h2 = s.commit("the repair"); s.ok("task", "T1", "set", "state=reviewing"); refusesRound(s, h2, ALL, CYCLE, s.no); return h2; },
    "still at repairing": (s) => { const h2 = s.commit("the repair"); refusesRound(s, h2, ALL, `sage task T1 set state=reviewing, then ${CYCLE}`); toReviewing(s); return h2; },
    "after the round's CI failure, closed": (s) => { ciFails(s, s.commit("the repair")); s.asLead("round", "T1"); const h3 = s.commit("the CI repair"); s.asLead("finding", "close", "T1", "F-T1-4"); toReviewing(s); refusesRound(s, h3, ALL, CYCLE); return h3; },
    "after the round's CI failure, not closed": (s) => { ciFails(s, s.commit("the repair")); s.asLead("round", "T1"); const h3 = s.commit("the CI repair"); toReviewing(s); refusesRound(s, h3, `${ALL},F-T1-4`, `sage finding close T1 F-T1-4, then ${CYCLE}`); s.asLead("finding", "close", "T1", "F-T1-4"); return h3; },
    "QA passed, and the code review did not run yet": (s) => { const h2 = s.commit("the repair"); toReviewing(s); s.stop("qa", report({ result: "PASS", sha: h2 }), h2); refusesRound(s, h2, ALL, CYCLE); return h2; },
  };
  const again = KEYS.map((k) => `\n- ${k} medium src/app.js:12 it still fails\n  proof: \`node test.mjs\`\n  saw: \`not ok 1\``).join("");
  for (const [name, reach] of Object.entries(cases)) for (const limit of name === "the lead moved it to reviewing" ? [3, 1] : [3]) {
    const s = inRound1({ limit }), head = reach(s);
    s.stop("code-reviewer", report({ result: "FINDINGS", findings: again, sha: head }), head);
    assert.match(s.asLead("round", "T1"), limit === 1 ? /^T1 held: 1 repair round did not make it clean/ : /^T1 replan: round 1 did not fix F-T1-1,F-T1-2,F-T1-3\./, name);
  }
});

test("T1667 F-T1667-3: with no repair on the branch, after a CI failure at reviewing and after a QA fail of the repair, round is a replan as before", () => {
  const cases = {
    "round run twice": () => {},
    "the chief moved it to reviewing with no new commit": (s) => s.ok("task", "T1", "set", "state=reviewing"),
    "CI fails at reviewing": (s) => { const h2 = s.commit("the repair"); s.asLead("task", "T1", "set", "state=reviewing"); ciFails(s, h2); },
    "QA fails the repair": (s) => { const h2 = s.commit("the repair"); s.asLead("task", "T1", "set", "state=reviewing"); s.stop("qa", report({ result: "FAIL", findings: MEDIUM, sha: h2 }), h2); s.ok("finding", "triage", "T1", "F-T1-4", "fix"); },
  };
  for (const [name, reach] of Object.entries(cases)) {
    const s = inRound1();
    reach(s);
    assert.match(s.asLead("round", "T1"), /^T1 replan: round 1 did not fix F-T1-1,F-T1-2,F-T1-3\./, name);
    assert.equal(taskRow(s).state, "replan", name);
  }
});

test("T1667 F-T1667-5: a CI failure joins a round only at repairing, and only when its finding is of that round", () => {
  const s = inRound1(), h2 = s.commit("the repair");
  s.asLead("task", "T1", "set", "state=reviewing");
  ciFails(s, h2);
  assert.match(s.asLead("round", "T1"), /^T1 replan: /, "at reviewing");
  const old = setup();
  old.asLead("finding", "add", "T1", "--source", "checks", "--severity", "medium", "--summary", "an-early-ci-note");
  old.stop("code-reviewer", report({ result: "FINDINGS", findings: MEDIUM, sha: old.h1 }), old.h1);
  old.ok("finding", "triage", "T1", "F-T1-2", "fix");
  assert.match(old.asLead("round", "T1"), /^T1 repairing · round 1 of 3 · fix F-T1-2 /);
  old.asLead("verdict", "T1", "--sha", old.commit("the repair"), "--kind", "checks-fail", "--pr", "7");
  old.asLead("finding", "triage", "T1", "F-T1-1", "fix");
  assert.match(old.asLead("round", "T1"), /^T1 replan: round 1 did not fix F-T1-2\./, "a finding from before the round");
});

function secondCiFailure(limit) {
  const s = inRound1({ limit });
  ciFails(s, s.commit("the repair"));
  s.asLead("round", "T1");
  s.commit("the CI repair");
  s.asLead("finding", "close", "T1", "F-T1-4");
  ciFails(s, s.commit("a commit that CI fails too"));
  return s;
}

test("T1667 F-T1667-9: a replan names no key that is closed", () => {
  assert.match(secondCiFailure(3).asLead("round", "T1"), /^T1 replan: round 1 did not fix F-T1-1,F-T1-2,F-T1-3\. /, "F-T1-4 is fixed and closed");
});

test("T1667 F-T1667-7: after a second CI failure in the last round, the owner's one more round starts that round, and the round after it holds again", () => {
  const s = secondCiFailure(1);
  assert.match(s.asLead("round", "T1"), /^T1 held: 1 repair round did not make it clean/);
  const gate = s.ok("gate", "add", "T1", "--hold", "--recommend", "1", "--message", HOLD_QUESTION).split(" ")[0];
  s.ok("gate", "answer", gate, "--option", "2");
  s.ok("task", "T1", "set", "state=building", `approval=${gate}`);
  s.ok("task", "T1", "set", "state=reviewing");
  assert.match(s.ok("round", "T1"), /^T1 repairing · round 2 of 2 · fix F-T1-1,F-T1-2,F-T1-3,F-T1-5 · /);
  assert.match(s.ok("round", "T1"), /^T1 held: 2 repair rounds did not make it clean/);
});

test("T1667 F-T1667-4: at repairing, the merge check names the CI wait before the move to reviewing", () => {
  const s = inRound1();
  assert.match(s.no("merge-check", "--sha", s.h1), /this round \(commit the repair of round 1, then wait for CI to pass on that commit, then run sage task T1 set state=reviewing, then run the next cycle on that commit\)/);
});

test("T1411 cut 1: after a round, a findings verdict closes a fix key only when its report marks it fixed", () => {
  const s = setup();
  s.stop("code-reviewer", report({ result: "FINDINGS", findings: MEDIUM, sha: s.h1 }), s.h1);
  const proof = s.stop("qa", report({ result: "PASS", evidence: "\n- F-T1-1 reproduced", sha: s.h1 }), s.h1);
  s.asLead("finding", "triage", "T1", "F-T1-1", "fix", "--proof", proof.run);
  s.asLead("round", "T1");
  const h2 = s.commit("the repair");
  s.asLead("task", "T1", "set", "state=reviewing");
  const other = "\n- K5 medium src/list.js:3 the list drops a row\n  proof: `node list.mjs`\n  saw: `not ok 2 row`";
  const out = s.stop("code-reviewer", report({ result: "FINDINGS", findings: other, evidence: "\n- F-T1-1 fixed", sha: h2 }), h2).out;
  assert.match(out, /findings F-T1-2 \(medium\) · verdict waits for the triage of F-T1-2/);
  const proof2 = s.stop("qa", report({ result: "PASS", evidence: "\n- F-T1-2 reproduced", sha: h2 }), h2);
  assert.match(s.asLead("finding", "triage", "T1", "F-T1-2", "fix", "--proof", proof2.run), /verdict findings on [0-9a-f]{7}, cycle 1 · fixed: F-T1-1 closed$/);
  assert.equal(s.table("findings").find((f) => f.key === "F-T1-1").status, "closed");
});

test("T1411 cut 2: a proof check's drop of each medium records the clean verdict, and the cycle counts as fully clean", () => {
  const s = setup();
  const review = s.stop("code-reviewer", report({ result: "FINDINGS", findings: MEDIUM, sha: s.h1 }), s.h1);
  s.stop("qa", report({ result: "PASS", sha: s.h1 }), s.h1);
  const proof = s.stop("qa", report({ result: "PASS", evidence: "\n- F-T1-1 not reproduced", sha: s.h1 }), s.h1);
  assert.match(s.asLead("finding", "triage", "T1", "F-T1-1", "dismiss", "--proof", proof.run), new RegExp(`${review.run}'s verdict review-clean on [0-9a-f]{7}, cycle 1$`));
  s.ok("verdict", "T1", "--sha", s.h1, "--kind", "checks-pass");
  assert.equal(s.ok("merge-check", "--sha", s.h1), "T1 may merge: 1 clean cycle on this SHA");
});

test("T1411 cut 2 with T1408: a run that the state tool records at its stop keeps its own result and the head that it read", () => {
  const s = setup();
  const review = s.stop("code-reviewer", report({ result: "FINDINGS", findings: MEDIUM + LOW, sha: s.h1 }), s.h1);
  const qa = s.stop("qa", report({ result: "PASS", sha: s.h1 }), s.h1);
  const odd = s.stop("code-reviewer", report({ result: "LOOKS GOOD", sha: s.h1 }), s.h1);
  const runs = s.table("runs"), row = (id) => runs.find((r) => r.id === id);
  assert.deepEqual([review.run, qa.run].map((id) => [row(id).status, row(id).result, row(id).result_sha]), [["done", "medium", s.h1], ["done", "clean", s.h1]]);
  assert.deepEqual([row(odd.run).status, row(odd.run).result ?? ""], ["running", ""], "a run that is not recorded keeps no result until its run done");
});

test("T1411 cut 2: an older lead's run done, finding add and verdict of a recorded run change nothing", () => {
  const s = setup();
  const review = s.stop("code-reviewer", report({ result: "FINDINGS", findings: LOW, sha: s.h1 }), s.h1);
  assert.match(review.out, /findings F-T1-1 \(low\) · verdict review-clean on [0-9a-f]{7}, cycle 1$/);
  const before = { findings: s.table("findings"), ledger: s.table("ledger") };
  assert.match(s.asLead("finding", "add", "T1", "--source", "code-reviewer", "--severity", "low", "--summary", "long-label", "--run", review.run, "--class", "copy"), /findings are on record already: the state tool recorded them from its report at its stop: F-T1-1 \(low\)\. Nothing changed\.$/);
  assert.match(s.asLead("verdict", "T1", "--sha", s.h1, "--kind", "review-clean", "--cycle", "1", "--pr", "7", "--run", review.run), /backs it already .*Nothing changed\.$/);
  assert.match(s.asLead("run", "done", review.run, "--status", "done", "--tokens", "5000"), /^R\d+ done · the state tool recorded it at its stop, from its report · added tokens$/, "an old lead's tokens still land on the run");
  assert.deepEqual({ findings: s.table("findings"), ledger: s.table("ledger") }, before);
});

test("T1411 cut 2: an unreadable report or a report whose STATUS is not done records nothing", () => {
  const s = setup();
  const odd = s.stop("code-reviewer", report({ result: "LOOKS GOOD", sha: s.h1 }), s.h1);
  const blocked = s.stop("qa", report({ result: "PASS", status: "blocked", sha: s.h1 }), s.h1);
  assert.deepEqual([odd.out, blocked.out], ["", ""]);
  assert.deepEqual(s.table("runs").filter((r) => [odd.run, blocked.run].includes(r.id)).map((r) => r.status), ["running", "running"]);
  assert.equal(s.table("ledger").length, 0);
});

test("T1411 cut 3: round takes no low finding as a fix key, also a low one triaged fix in an older logbook", () => {
  const s = setup();
  s.stop("code-reviewer", report({ result: "FINDINGS", findings: LOW, sha: s.h1 }), s.h1);
  const file = join(s.dir, "findings.tsv"), [head, ...rows] = readFileSync(file, "utf8").trim().split("\n"), cols = head.split("\t");
  writeFileSync(file, [head, ...rows.map((row) => row.split("\t").with(cols.indexOf("triage"), "fix").join("\t"))].join("\n") + "\n");
  assert.match(s.leadNo("round", "T1"), /T1 has no open findings marked fix that a round takes: a round takes only medium and high findings\. A low finding stays open on the task's polish list/);
  assert.match(s.no("finding", "triage", "T1", "F-T1-1", "fix"), /a low finding never joins a repair round\..*the chief raises it first \(sage finding add T1 --key F-T1-1 --severity medium\), then triages it fix/);
  s.ok("finding", "add", "T1", "--key", "F-T1-1", "--severity", "medium");
  s.ok("finding", "triage", "T1", "F-T1-1", "fix");
  assert.match(s.ok("round", "T1"), /fix F-T1-1 /, "the chief's raise lets the finding join a round");
});

const proofFix = (s, key, sha) => s.asLead("finding", "triage", "T1", key, "fix", "--proof", s.stop("qa", report({ result: "PASS", evidence: `\n- ${key} reproduced`, sha }), sha).run);

for (const oneSecond of [false, true]) test(`F-T1411-6${oneSecond ? ", F-T1411-15, all in one second" : ""}: a report that names a key closed before it is a new problem, so no hand-recorded clean verdict passes over it`, () => {
  const s = setup({ oneSecond });
  s.stop("code-reviewer", report({ result: "FINDINGS", findings: MEDIUM, sha: s.h1 }), s.h1);
  proofFix(s, "F-T1-1", s.h1);
  s.asLead("round", "T1");
  const h2 = s.commit("the repair");
  s.asLead("task", "T1", "set", "state=reviewing");
  assert.match(s.stop("code-reviewer", report({ result: "CLEAN", evidence: "\n- F-T1-1 fixed", sha: h2 }), h2).out, /fixed: F-T1-1 closed$/);
  const high = "\n- F-T1-1 high src/app.js:12 the repair did not land: a blank row still saves\n  proof: `node test.mjs`\n  saw: `not ok 1 empty name`";
  const second = { run: s.keep("code-reviewer", report({ result: "FINDINGS", findings: high, sha: h2 }), h2) };
  s.ok("run", "done", second.run, "--status", "done", "--tokens", "5000");
  assert.match(s.leadNo("verdict", "T1", "--sha", h2, "--kind", "review-clean", "--cycle", "2", "--pr", "7", "--run", second.run), new RegExp(`${second.run}'s report has 1 medium or high finding .* each one needs a row at its severity or above`));
  assert.match(s.leadNo("task", "T1", "set", "state=verifying"), new RegExp(`${second.run}'s code-reviewer report has a medium or high finding with no row on T1: F-T1-1 \\(high\\)`));
  assert.match(s.asLead("finding", "add", "T1", "--source", "code-reviewer", "--severity", "high", "--summary", "blank-row-again", "--run", second.run, "--class", "other"), /^F-T1-2 open · high · T1$/);
  s.stop("qa", report({ result: "PASS", sha: h2 }), h2);
  s.ok("verdict", "T1", "--sha", h2, "--kind", "checks-pass");
  assert.doesNotMatch(s.no("merge-check", "--sha", h2), /may merge/);
});

for (const oneSecond of [false, true]) test(`F-T1411-6${oneSecond ? ", F-T1411-15, all in one second" : ""}: a fix key that a report names again while it is open, and a later cycle closes, stays on record for that report`, () => {
  const s = setup({ oneSecond });
  const two = MEDIUM + "\n- K3 medium src/list.js:3 the list drops a row\n  proof: `node list.mjs`\n  saw: `not ok 2 row`";
  s.stop("code-reviewer", report({ result: "FINDINGS", findings: two, sha: s.h1 }), s.h1);
  proofFix(s, "F-T1-1", s.h1);
  proofFix(s, "F-T1-2", s.h1);
  s.asLead("round", "T1");
  const h2 = s.commit("a repair of one");
  s.asLead("task", "T1", "set", "state=reviewing");
  const again = s.stop("code-reviewer", report({ result: "FINDINGS", findings: "\n- F-T1-1 medium src/app.js:12 the blank row still saves\n  proof: `node test.mjs`\n  saw: `not ok 1 empty name`", evidence: "\n- F-T1-2 fixed", sha: h2 }), h2);
  assert.match(again.out, /reported again: F-T1-1 \(medium\)/);
  s.asLead("round", "T1");
  const h3 = s.commit("the repair");
  s.asLead("task", "T1", "set", "state=reviewing");
  assert.match(s.stop("code-reviewer", report({ result: "CLEAN", evidence: "\n- F-T1-1 fixed", sha: h3 }), h3).out, /fixed: F-T1-1 closed$/);
  s.stop("qa", report({ result: "PASS", sha: h3 }), h3);
  s.ok("verdict", "T1", "--sha", h3, "--kind", "checks-pass");
  s.asLead("task", "T1", "set", "state=verifying");
  assert.equal(s.table("tasks")[0].state, "verifying");
});

test("F-T1411-7: a review or QA report with a finding is never a proof check, also when its EVIDENCE says reproduced: its findings are recorded at its stop", () => {
  const s = setup();
  const qa = s.stop("qa", report({ result: "FAIL", findings: MEDIUM, evidence: "\n- K1 reproduced three times in Chromium", sha: s.h1 }), s.h1);
  assert.match(qa.out, new RegExp(`^${qa.run} done · recorded from its report: findings F-T1-1 \\(medium\\) · verdict waits for the triage of F-T1-1 \\(medium\\)`));
  s.stop("code-reviewer", report({ result: "CLEAN", sha: s.h1 }), s.h1);
  s.ok("verdict", "T1", "--sha", s.h1, "--kind", "checks-pass");
  assert.doesNotMatch(s.no("merge-check", "--sha", s.h1), /may merge/);
});

test("F-T1411-1: a QA report with no finding whose EVIDENCE says reproduced of no finding of the task is a normal QA report: it backs qa-pass", () => {
  const s = setup();
  const qa = s.stop("qa", report({ result: "PASS", evidence: "\n- K7 reproduced the steps of the brief: each one passes", sha: s.h1 }), s.h1);
  assert.match(qa.out, new RegExp(`^${qa.run} done · recorded from its report: no new finding · verdict qa-pass on ${s.h1.slice(0, 7)}, cycle 1$`));
});

const AGAIN = (key) => `\n- ${key} medium src/app.js:12 on this head a blank row saves again\n  proof: \`node test.mjs\`\n  saw: \`not ok 1 empty name\``;

for (const oneSecond of [false, true]) test(`F-T1411-6${oneSecond ? ", F-T1411-15, all in one second" : ""}: a key dismissed before a report does not hold that report's finding, so no hand-recorded clean verdict passes over it`, () => {
  const s = setup({ oneSecond });
  s.stop("code-reviewer", report({ result: "FINDINGS", findings: MEDIUM, sha: s.h1 }), s.h1);
  const proof = s.stop("qa", report({ result: "PASS", evidence: "\n- F-T1-1 not reproduced", sha: s.h1 }), s.h1);
  s.asLead("finding", "triage", "T1", "F-T1-1", "dismiss", "--proof", proof.run);
  const h2 = s.commit("another change");
  const second = { run: s.keep("code-reviewer", report({ result: "FINDINGS", findings: AGAIN("F-T1-1"), sha: h2 }), h2) };
  s.ok("run", "done", second.run, "--status", "done", "--tokens", "5000");
  assert.match(s.leadNo("verdict", "T1", "--sha", h2, "--kind", "review-clean", "--cycle", "1", "--pr", "7", "--run", second.run), new RegExp(`${second.run}'s report has 1 medium or high finding .* each one needs a row at its severity or above`));
  s.stop("qa", report({ result: "PASS", sha: h2 }), h2);
  s.ok("verdict", "T1", "--sha", h2, "--kind", "checks-pass");
  assert.doesNotMatch(s.no("merge-check", "--sha", h2), /may merge/);
});

for (const oneSecond of [false, true]) test(`F-T1411-6${oneSecond ? ", F-T1411-15, all in one second" : ""}, F-T1411-60: a plain key dismissed by hand does not hold a later report's finding of that key; a dismissal after the report does, and only the owner's answer makes that cycle fully clean`, () => {
  const s = setup({ oneSecond });
  s.ok("finding", "add", "T1", "--key", "F1", "--source", "lead", "--severity", "medium", "--summary", "an-old-note");
  s.ok("finding", "triage", "T1", "F1", "dismiss", "--reason", "the old note is out of scope");
  const review = { run: s.keep("code-reviewer", report({ result: "FINDINGS", findings: AGAIN("F1"), sha: s.h1 }), s.h1) };
  s.ok("run", "done", review.run, "--status", "done", "--tokens", "5000");
  const clean = ["verdict", "T1", "--sha", s.h1, "--kind", "review-clean", "--cycle", "1", "--pr", "7", "--run", review.run];
  assert.match(s.leadNo(...clean), new RegExp(`${review.run}'s report has 1 medium or high finding .* each one needs a row at its severity or above`));
  s.ok("finding", "triage", "T1", "F1", "dismiss", "--reason", "the chief read the new report: the same old note");
  assert.match(s.asLead(...clean), /^T1 /, "a dismissal after the report holds its finding");
  s.stop("qa", report({ result: "PASS", sha: s.h1 }), s.h1);
  s.ok("verdict", "T1", "--sha", s.h1, "--kind", "checks-pass");
  assert.match(s.no("merge-check", "--sha", s.h1), /cycle 1 does not count: a move or dismissal above low of its runs has no owner's answer/, "the chief's dismissal of the report's finding is not the owner's");
});

const STILL = "\n- F-T1-1 medium src/app.js:12 the blank row still saves\n  proof: `node test.mjs`\n  saw: `not ok 1 empty name`";
const K7 = "\n- K7 medium src/auth.js:4 a token in a log line\n  proof: `node log.mjs`\n  saw: `token=abc`";

test("T1564: QA's two low findings keep their own rows and pass when a reviewer already used both numbers", () => {
  const s = setup();
  const numbered = (MEDIUM + LOW).replace("K1", "F-T1-1").replace("K2", "F-T1-2");
  s.stop("code-reviewer", report({ result: "FINDINGS", findings: numbered, sha: s.h1 }), s.h1);
  const before = s.table("findings");
  const findings = "\n- F-T1-1 low missing space\n- F-T1-2 low duplicate label";
  const qa = s.stop("qa", report({ result: "PASS", findings, sha: s.h1 }), s.h1);
  assert.match(qa.out, /findings F-T1-3 \(low\), F-T1-4 \(low\) · verdict qa-pass/);
  assert.equal(recordReport(s.project, { run: qa.run }, s.env), "");
  assert.deepEqual(s.table("findings").slice(0, 2), before);
  assert.deepEqual(s.table("findings").slice(2).map(f => [f.run, f.summary]), [[qa.run, "missing space"], [qa.run, "duplicate label"]]);
  assert.deepEqual(s.table("ledger").map(r => [r.run, r.kind]), [[qa.run, "qa-pass"]]);
});

function repairReview(summary, given) {
  const s = setup(given);
  const text = report({ result: "FINDINGS", findings: MEDIUM, sha: s.h1 });
  if (summary) {
    const run = s.keep("code-reviewer", text, s.h1);
    s.asLead("finding", "add", "T1", "--source", "code-reviewer", "--severity", "medium", "--summary", summary, "--run", run, "--class", "other");
    s.asLead("run", "done", run, "--status", "done", "--tokens", "5000");
  } else s.stop("code-reviewer", text, s.h1);
  proofFix(s, "F-T1-1", s.h1);
  s.asLead("round", "T1");
  const sha = s.commit("repair");
  s.asLead("task", "T1", "set", "state=reviewing");
  return { s, sha };
}

test("F-T1564-5: a low at the same line keeps its own row when the reviewer confirms the repair", () => {
  const { s, sha } = repairReview();
  const review = s.stop("code-reviewer", report({ result: "FINDINGS", findings: "\n- F-T1-1 low src/app.js:12 duplicate label", evidence: "F-T1-1 fixed", sha }), sha);
  assert.deepEqual(s.table("findings").map(f => [f.status, f.severity, f.summary]), [
    ["closed", "medium", "src/app.js:12 an empty name saves a blank row"], ["open", "low", "src/app.js:12 duplicate label"]]);
  assert.match(review.out, /verdict review-clean/);
});

test("F-T1564-5: an unrelated low does not confirm the repair or lose its own row", () => {
  const { s, sha } = repairReview();
  const review = s.stop("code-reviewer", report({ result: "FINDINGS", findings: "\n- F-T1-1 low duplicate label", sha }), sha);
  assert.deepEqual(s.table("findings").map(f => [f.key, f.status, f.severity, f.again || "", f.summary]), [
    ["F-T1-1", "open", "medium", "", "src/app.js:12 an empty name saves a blank row"],
    ["F-T1-2", "open", "low", "", "duplicate label"]]);
  assert.match(review.out, /verdict findings .*not confirmed: F-T1-1/);
  assert.match(s.no("merge-check", "--sha", sha), /open findings: F-T1-1/);
});

for (const first of [true, false]) test(`F-T1564-1, F-T1564-6: QA repeats a repair's proof at low ${first ? "after" : "before"} the reviewer confirms it: the repair stays open, also when the lead shortened its summary`, () => {
  const { s, sha } = repairReview("blank-row");
  const confirm = () => s.stop("code-reviewer", report({ result: "CLEAN", evidence: "F-T1-1 fixed", sha }), sha);
  if (first) confirm();
  const qa = s.stop("qa", report({ result: "PASS", findings: MEDIUM.replace("K1 medium", "F-T1-1 low"), sha }), sha);
  if (!first) confirm();
  assert.equal(recordReport(s.project, { run: qa.run }, s.env), "");
  assert.deepEqual(s.table("findings").map(f => [f.key, f.status, f.severity, f.again]), [["F-T1-1", "open", "medium", qa.run]]);
  assert.match(qa.out, /verdict qa-fail/);
  assert.match(s.no("merge-check", "--sha", sha), /open findings: F-T1-1/);
});

for (const [reason, was, is] of [["proof", "test.mjs", "other.mjs"], ["observation", "not ok 1", "not ok 2"]]) test(`T1564: QA's low with a repair's number and a different ${reason} stays separate`, () => {
  const { s, sha } = repairReview();
  s.stop("code-reviewer", report({ result: "CLEAN", evidence: "F-T1-1 fixed", sha }), sha);
  const qa = s.stop("qa", report({ result: "PASS", findings: MEDIUM.replace("K1 medium", "F-T1-1 low").replace(was, is), sha }), sha);
  assert.match(qa.out, /findings F-T1-2 \(low\) · verdict qa-pass/);
  assert.deepEqual(s.table("findings").map(f => f.status), ["closed", "open"]);
});

const REWORDED = "\n- F-T1-1 medium src/app.js:12 a name of two spaces saves a blank row\n  proof: `node spaces.mjs`\n  saw: `not ok 1 two spaces`";
for (const [form, findings, evidence] of [
  ["a new proof", REWORDED],
  ["a new proof and a not fixed line", REWORDED, "F-T1-1 not fixed"],
  ["no proof line", REWORDED.split("\n  proof:")[0]],
  ["a separate medium that its proof check does not show", REWORDED + K7],
]) test(`F-T1564-12: the reviewer names its fix key again in new words, with ${form}: the repair keeps one open row`, () => {
  const { s, sha } = repairReview(), other = findings.endsWith(K7);
  const review = s.stop("code-reviewer", report({ result: "FINDINGS", findings, evidence, sha }), sha);
  assert.match(review.out, /reported again: F-T1-1 \(medium\)/);
  const proof = other && s.stop("qa", report({ result: "PASS", evidence: "\n- F-T1-2 not reproduced", sha }), sha);
  const out = other ? s.asLead("finding", "triage", "T1", "F-T1-2", "dismiss", "--proof", proof.run) : review.out;
  assert.match(out, /verdict findings .*not confirmed: F-T1-1/);
  assert.deepEqual(s.table("findings").map(f => [f.key, f.status, f.again || ""]), [["F-T1-1", "open", review.run], ...(other ? [["F-T1-2", "dismissed", ""]] : [])]);
  s.stop("qa", report({ result: "PASS", sha }), sha);
  s.ok("verdict", "T1", "--sha", sha, "--kind", "checks-pass");
  assert.match(s.leadNo("task", "T1", "set", "state=verifying"), /has no full clean cycle yet/);
  assert.match(s.no("merge-check", "--sha", sha), /open findings: F-T1-1/);
});

for (const severity of ["medium", "low"]) test(`F-T1564-12: the reviewer names a finding that moved in before the build again, in new words at ${severity}: it becomes a fix`, () => {
  const s = setup({ moved: true });
  assert.equal(s.table("findings")[0].triage, "brief");
  const review = s.stop("code-reviewer", report({ result: "FINDINGS", findings: REWORDED.replace("medium", severity), sha: s.h1 }), s.h1);
  assert.match(review.out, /verdict findings .*F-T1-1 moved in before the build and is not confirmed: a fix now/);
  assert.deepEqual(s.table("findings").map(f => [f.key, f.severity, f.status, f.triage]), [["F-T1-1", "medium", "open", "fix"], ...(severity === "low" ? [["F-T1-2", "low", "open", ""]] : [])]);
});

for (const [role, result] of [["qa"], ["code-reviewer", "fixed"]]) test(`T1564: ${role} reuses a repair number for a different medium (${result ?? "no recheck"})`, () => {
  const { s, sha } = repairReview();
  const evidence = result && `F-T1-1 ${result}`;
  const review = s.stop(role, report({ result: "FINDINGS", findings: K7.replace("K7", "F-T1-1"), evidence, sha }), sha);
  assert.match(review.out, /findings F-T1-2 \(medium\) · verdict waits for the triage of F-T1-2/);
  assert.deepEqual(s.table("findings").map(f => [f.key, f.summary, f.run === review.run]), [
    ["F-T1-1", "src/app.js:12 an empty name saves a blank row", false], ["F-T1-2", "src/auth.js:4 a token in a log line", true]]);
  assert.match(s.leadNo("finding", "triage", "T1", "F-T1-2", "fix"), /proof/);
  assert.match(proofFix(s, "F-T1-2", sha), evidence ? /verdict findings/ : /verdict qa-fail/);
  assert.equal(s.table("findings")[0].status, result ? "closed" : "open");
});

test("T1564: a manual verdict cannot use the repair row for a new QA finding", () => {
  const { s, sha } = repairReview();
  const run = s.keep("qa", report({ result: "FAIL", findings: K7.replace("K7", "F-T1-1"), sha }), sha);
  const done = ["run", "done", run, "--status", "done", "--tokens", "5000"];
  assert.match(s.leadNo(...done), /with no row on T1: F-T1-1 \(medium\)/);
  s.ok(...done);
  assert.match(s.leadNo("verdict", "T1", "--sha", sha, "--run", run, "--pr", "7", "--cycle", "1", "--kind", "qa-fail"), /each one needs a row/);
});

for (const check of ["same proof", "no proof", "fixed"]) test(`T1564: a low with a repair key in its review (${check}) and in an unrelated QA report`, () => {
  const { s, sha } = repairReview(), fixed = check === "fixed";
  const qa = s.stop("qa", report({ result: "PASS", findings: "\n- F-T1-1 low missing space", sha }), sha);
  assert.match(qa.out, /findings F-T1-2 \(low\) · verdict qa-pass/);
  const low = STILL.replace("medium", "low");
  const findings = fixed ? "\n- F-T1-1 low duplicate label" : check === "same proof" ? low : low.split("\n  proof:")[0];
  const review = s.stop("code-reviewer", report({ result: "FINDINGS", findings, evidence: fixed ? "\n- F-T1-1 fixed" : undefined, sha }), sha);
  assert.equal(recordReport(s.project, { run: review.run }, s.env), "");
  assert.deepEqual(s.table("ledger").filter(r => r.sha === sha).map(r => r.kind), ["qa-pass", fixed ? "review-clean" : "findings"]);
  const [repair, ...lows] = s.table("findings");
  assert.deepEqual([repair.status, repair.severity, repair.again || ""], [fixed ? "closed" : "open", "medium", check === "same proof" ? review.run : ""]);
  assert.deepEqual(lows.map(f => f.summary), check === "same proof" ? ["missing space"] :
    ["missing space", fixed ? "duplicate label" : "src/app.js:12 the blank row still saves"]);
  if (!fixed) assert.match(s.no("merge-check", "--sha", sha), /open findings: F-T1-1/);
});

for (const severity of ["medium", "low"]) test(`T1564: a manual verdict cannot call an unresolved repair clean when its reviewer names it again at ${severity}`, () => {
  const { s, sha } = repairReview();
  const run = s.keep("code-reviewer", report({ result: "FINDINGS", findings: STILL.replace("medium", severity), sha }), sha);
  s.asLead("run", "done", run, "--status", "done", "--tokens", "5000");
  const verdict = ["verdict", "T1", "--sha", sha, "--run", run, "--pr", "7", "--cycle", "1", "--kind"];
  assert.match(s.leadNo(...verdict, "review-clean"), /F-T1-1/);
  assert.match(s.asLead(...verdict, "findings"), /not confirmed: F-T1-1/);
  assert.equal(s.table("findings")[0].again, run);
});

test("T1564: an unrelated medium with the same number on the same head keeps its own triage", () => {
  const s = setup();
  s.stop("code-reviewer", report({ result: "FINDINGS", findings: MEDIUM, sha: s.h1 }), s.h1);
  const qa = s.stop("qa", report({ result: "FAIL", findings: K7.replace("K7", "F-T1-1"), sha: s.h1 }), s.h1);
  assert.match(qa.out, /findings F-T1-2 \(medium\) · verdict waits for the triage of F-T1-2/);
  assert.match(proofFix(s, "F-T1-2", s.h1), /verdict qa-fail/);
  assert.deepEqual(s.table("ledger").map(r => r.run), [qa.run]);
  assert.ok(!s.table("findings")[0].again);
});

test("T1564: new medium findings that reuse old low numbers need proof on the new head and block the merge", () => {
  const s = setup();
  s.stop("code-reviewer", report({ result: "CLEAN", findings: "\n- F-T1-1 low missing space\n- F-T1-2 low duplicate label", sha: s.h1 }), s.h1);
  const before = s.table("findings"), sha = s.commit("new code");
  const findings = MEDIUM.replace("K1", "F-T1-1") + K7.replace("K7", "F-T1-2");
  const review = s.stop("code-reviewer", report({ result: "FINDINGS", findings, sha }), sha);
  assert.match(review.out, /findings F-T1-3 \(medium\), F-T1-4 \(medium\) · verdict waits/);
  assert.deepEqual(s.table("findings").slice(0, 2), before);
  assert.deepEqual(s.table("findings").slice(2).map(f => f.run), [review.run, review.run]);
  const wrong = s.stop("qa", report({ result: "PASS", evidence: "\n- F-T1-3 reproduced", sha: s.h1 }), s.h1);
  assert.match(s.leadNo("finding", "triage", "T1", "F-T1-3", "fix", "--proof", wrong.run), /a proof check reruns the proof on that head/);
  proofFix(s, "F-T1-3", sha);
  assert.match(proofFix(s, "F-T1-4", sha), /verdict findings/);
  assert.match(s.no("merge-check", "--sha", sha), /open findings: F-T1-3, F-T1-4/);
});

for (const waits of [true, false]) test(`F-T1411-20: a fix key that another role's report on the repair head names again stays open, also when its own role's clean verdict comes after (${waits ? "the other verdict waits for a triage: no medium hidden" : "the other verdict is findings: a round still has the key"})`, () => {
  const s = setup({ add: "security-review" });
  s.stop("code-reviewer", report({ result: "FINDINGS", findings: MEDIUM, sha: s.h1 }), s.h1);
  proofFix(s, "F-T1-1", s.h1);
  s.asLead("round", "T1");
  const h2 = s.commit("a repair that misses");
  s.asLead("task", "T1", "set", "state=reviewing");
  const security = s.stop("security-reviewer", report({ result: "FINDINGS", findings: STILL + (waits ? K7 : ""), sha: h2 }), h2);
  assert.match(security.out, /reported again: F-T1-1 \(medium\)/);
  const review = s.stop("code-reviewer", report({ result: "CLEAN", sha: h2 }), h2);
  assert.match(review.out, new RegExp(`verdict review-clean on ${h2.slice(0, 7)}, cycle 1 · not confirmed: F-T1-1, for the next round \\(sage round T1\\)${waits ? ", after the triage of F-T1-2" : ""}$`));
  s.stop("qa", report({ result: "PASS", sha: h2 }), h2);
  if (waits) {
    const drop = s.stop("qa", report({ result: "PASS", evidence: "\n- F-T1-2 not reproduced", sha: h2 }), h2);
    s.asLead("finding", "triage", "T1", "F-T1-2", "dismiss", "--proof", drop.run);
  }
  const row = s.table("findings").find((f) => f.key === "F-T1-1");
  assert.deepEqual([row.status, row.triage, row.round], ["open", "fix", "1"], "the fix key stays open and joins the next round");
  assert.deepEqual(s.table("ledger").filter((r) => r.run === security.run).map((r) => [r.sha, r.kind]), [[h2, "findings"]], "the security review's verdict shows the medium");
  s.ok("verdict", "T1", "--sha", h2, "--kind", "checks-pass");
  const refused = s.no("merge-check", "--sha", h2);
  assert.doesNotMatch(refused, /may merge/);
  assert.match(refused, /open findings: F-T1-1\b/, "the merge check names the medium");
  assert.match(s.asLead("round", "T1"), /^T1 replan: round 1 did not fix F-T1-1/, "the round has the key, so the flow is never stuck");
});

for (const [second, merges] of [["CLEAN", true], ["K1", false], ["F-T1-1", false]]) test(`F-T1411-48${second === "F-T1-1" ? ", F-T1411-61" : ""}: a second cycle whose review ${second === "CLEAN" ? "is clean counts as fully clean" : second === "K1" ? "names a new key does not count after the chief's dismissal alone" : "names the open key again does not count after the chief's dismissal alone"}`, () => {
  const s = setup();
  const first = s.stop("code-reviewer", report({ result: "FINDINGS", findings: MEDIUM, sha: s.h1 }), s.h1);
  s.stop("qa", report({ result: "PASS", sha: s.h1 }), s.h1);
  s.stop("qa", report({ result: "PASS", sha: s.h1 }), s.h1);
  const review = s.stop("code-reviewer", second === "CLEAN" ? report({ result: "CLEAN", sha: s.h1 }) : report({ result: "FINDINGS", findings: AGAIN(second), sha: s.h1 }), s.h1);
  const keys = s.table("findings").filter((f) => f.status === "open").map((f) => f.key);
  for (const key of keys) s.ok("finding", "triage", "T1", key, "dismiss", "--reason", "the chief reads it as out of scope");
  assert.deepEqual(s.table("ledger").filter((r) => r.kind === "review-clean").map((r) => r.run).sort(), [first.run, review.run].sort(), "each review backs a clean verdict on the head");
  s.ok("verdict", "T1", "--sha", s.h1, "--kind", "checks-pass");
  if (merges) assert.equal(s.ok("merge-check", "--sha", s.h1), "T1 may merge: 1 clean cycle on this SHA", "cycle 1 is the chief's, and cycle 2 is fully clean");
  else assert.match(s.no("merge-check", "--sha", s.h1), /T1: 0 of 1 clean cycles on this SHA; cycles 1, 2 do not count: a move or dismissal above low of its runs has no owner's answer/);
});

test("F-T1411-59: a QA report whose RESULT says INCOMPLETE, of no finding of the task, backs no qa-pass at its stop or by hand", () => {
  const s = setup();
  const qa = s.stop("qa", report({ result: "INCOMPLETE", evidence: "\n- K7 could not run", sha: s.h1 }), s.h1);
  assert.doesNotMatch(qa.out, /qa-pass/);
  assert.match(s.leadNo("verdict", "T1", "--sha", s.h1, "--kind", "qa-pass", "--cycle", "1", "--pr", "7", "--run", qa.run), new RegExp(`${qa.run}'s report says RESULT INCOMPLETE`));
  assert.deepEqual(s.table("ledger").filter((r) => r.run === qa.run), [], "no verdict of the run that could not run its check");
});

test("F-T1411-62: a QA report whose STATUS is blocked backs no qa-pass, also after a hand-written run done", () => {
  const s = setup();
  const qa = s.stop("qa", report({ result: "PASS", status: "blocked", sha: s.h1 }), s.h1);
  assert.equal(qa.out, "", "a blocked report records nothing at its stop");
  s.ok("run", "done", qa.run, "--status", "done", "--tokens", "5000");
  assert.match(s.leadNo("verdict", "T1", "--sha", s.h1, "--kind", "qa-pass", "--cycle", "1", "--pr", "7", "--run", qa.run), new RegExp(`${qa.run}'s report says STATUS blocked, not done`));
  assert.deepEqual(s.table("ledger"), []);
});

test("F-T1411-64: a fix key that its own role's clean verdict closed, and another role's report on the repair head names again, opens again under its key and joins the next round", () => {
  const s = setup({ add: "security-review" });
  s.stop("code-reviewer", report({ result: "FINDINGS", findings: MEDIUM, sha: s.h1 }), s.h1);
  proofFix(s, "F-T1-1", s.h1);
  s.asLead("round", "T1");
  const h2 = s.commit("a repair that misses");
  s.asLead("task", "T1", "set", "state=reviewing");
  assert.match(s.stop("code-reviewer", report({ result: "CLEAN", sha: h2 }), h2).out, /fixed: F-T1-1 closed$/);
  const security = s.stop("security-reviewer", report({ result: "FINDINGS", findings: STILL, sha: h2 }), h2);
  assert.match(security.out, /no new finding · reported again: F-T1-1 \(medium\) · verdict findings/);
  assert.deepEqual(s.table("findings").map((f) => [f.key, f.status, f.triage, f.round]), [["F-T1-1", "open", "fix", "1"]], "one row, open again, for the next round");
  assert.match(s.no("finding", "move", "T1", "F-T1-1", "--to", "a follow-up"), /is a fix of T1's current round/);
  assert.match(s.asLead("round", "T1"), /^T1 replan: round 1 did not fix F-T1-1/);
});

test("F-T1411-66: a move of a key that two runs reported holds the finding of each run", () => {
  const s = setup();
  const first = s.stop("code-reviewer", report({ result: "FINDINGS", findings: MEDIUM, sha: s.h1 }), s.h1);
  const second = s.stop("code-reviewer", report({ result: "FINDINGS", findings: AGAIN("F-T1-1"), sha: s.h1 }), s.h1);
  assert.match(second.out, /reported again: F-T1-1 \(medium\)/);
  const moved = s.ok("finding", "move", "T1", "F-T1-1", "--to", "a follow-up");
  assert.deepEqual(s.table("ledger").filter((r) => r.kind === "review-clean").map((r) => r.run).sort(), [first.run, second.run].sort(), `each reporter gets its verdict at the move: ${moved}`);
  s.stop("qa", report({ result: "PASS", sha: s.h1 }), s.h1);
  s.ok("verdict", "T1", "--sha", s.h1, "--kind", "checks-pass");
  assert.doesNotMatch(s.leadNo("round", "T1"), /with no row on T1/, "the lead's gap rule finds each report held by the move");
});

const TWO_LOWS = "\n- K1 low src/app.js:30 the label is long\n- K2 low src/app.js:31 the hint is long";
const RECORD_UNTIL_WRITE = `
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
const { keepReport, recordReport } = await import(${JSON.stringify(new URL("../plugins/sage/skills/sage/sage.mjs", import.meta.url).href)});
const [project, report, writes] = process.argv.slice(1), given = JSON.parse(report);
let left = Number(writes);
for (const name of ["appendFileSync", "copyFileSync", "linkSync", "mkdirSync", "renameSync", "rmSync", "rmdirSync", "symlinkSync", "unlinkSync", "writeFileSync"]) {
  const write = fs[name];
  fs[name] = (...args) => (left-- > 0 ? write(...args) : process.reallyExit(77));
}
syncBuiltinESMExports();
keepReport(project, given);
recordReport(project, { run: given.run });`;
const RECORDED = ["runs", "findings", "decisions", "ledger", "tasks"];
const otherSession = (s) => (chief => () => s.other("task", "add", "--name", "another task", "--priority", "P3", "--title", "c", "--size", "small", "--chief", chief))(chiefFor(s.project, "session-b", s.env));

test("T1560: a stop that ends before any of its writes loses nothing after the report is kept: the next write of another session records the run's end, each finding, the verdict and the closed fix key once", () => {
  const { s, sha } = repairReview(undefined, { oneSecond: true });
  const run = s.addRun("code-reviewer"), nextWrite = otherSession(s), saved = `${s.dir}.saved`;
  const given = { task: "T1", run, role: "code-reviewer", sha, text: report({ result: "FINDINGS", findings: TWO_LOWS, evidence: "F-T1-1 fixed", sha }), record: true };
  cpSync(s.dir, saved, { recursive: true });
  const stopAfter = (writes) => {
    rmSync(s.dir, { recursive: true });
    cpSync(saved, s.dir, { recursive: true });
    const child = spawnSync("node", ["--input-type=module", "-e", RECORD_UNTIL_WRITE, s.project, JSON.stringify(given), String(writes)], { env: s.env, encoding: "utf8" });
    assert.ok([0, 77].includes(child.status), child.stderr);
    const kept = ["kept", "due"].some((folder) => existsSync(join(s.dir, folder, `${run}.json`)));
    s.env.SAGE_TEST_PIDS = JSON.stringify({ [child.pid]: null });
    nextWrite();
    return { ended: child.status === 0, kept, tables: Object.fromEntries(RECORDED.map((name) => [name, s.table(name)])) };
  };
  const whole = stopAfter(Infinity).tables, ofRun = (rows) => rows.filter((r) => r.run === run);
  assert.deepEqual([whole.runs.find((r) => r.id === run).status, ofRun(whole.findings).length, ofRun(whole.ledger).map((r) => r.kind), whole.findings[0].status, whole.decisions.filter((d) => d.decision === "F-T1-1 closed").length], ["done", 2, ["review-clean"], "closed", 1]);
  let keptCuts = 0;
  for (let writes = 0, stop; !stop?.ended; writes++) {
    stop = stopAfter(writes);
    if (stop.kept) assert.deepEqual(stop.tables, whole, `the stop ended after ${writes} writes`);
    else assert.equal(stop.tables.runs.find((r) => r.id === run).status, "running", "no report is kept yet");
    keptCuts += stop.kept && !stop.ended;
  }
  assert.ok(keptCuts > 12, `${keptCuts} cuts after the report is kept`);
});

test("F-T1560-1: a due file that holds its rows is finished before the others: with three waiting reports, no finding, verdict or decision of one replaces another's, wherever the first stop ended", () => {
  const { s, sha } = repairReview(), [low, cut, high] = [1, 2, 3].map(() => s.addRun("code-reviewer")), nextWrite = otherSession(s), saved = `${s.dir}.saved`, due = join(s.dir, "due", `${cut}.json`);
  const given = (run) => ({ task: "T1", run, role: "code-reviewer", sha, text: report({ result: "FINDINGS", findings: `\n- K1 low src/${run}.js:1 the label is long`, evidence: "F-T1-1 fixed", sha }), record: true });
  cpSync(s.dir, saved, { recursive: true });
  let cuts = 0;
  for (let writes = 10, child; child?.status !== 0; writes++) {
    rmSync(s.dir, { recursive: true });
    cpSync(saved, s.dir, { recursive: true });
    child = spawnSync("node", ["--input-type=module", "-e", RECORD_UNTIL_WRITE, s.project, JSON.stringify(given(cut)), String(writes)], { env: s.env, encoding: "utf8" });
    s.env.SAGE_TEST_PIDS = JSON.stringify({ [child.pid]: null });
    if (!existsSync(due) || !JSON.parse(readFileSync(due, "utf8")).rows) continue;
    for (const run of [low, high]) keepReport(s.project, given(run), s.env);
    nextWrite();
    const own = (table) => s.table(table).filter((r) => [low, cut, high].includes(r.run));
    assert.deepEqual(own("findings").map((f) => [f.key, f.run, f.summary]).sort(), [[2, cut], [3, low], [4, high]].map(([n, run]) => [`F-T1-${n}`, run, `src/${run}.js:1 the label is long`]), `the stop ended after ${writes} writes`);
    assert.deepEqual(own("ledger").map((v) => [v.run, v.kind, v.cycle]).sort((a, b) => a[2] - b[2]), [cut, low, high].map((run, k) => [run, "review-clean", String(k + 1)]));
    assert.deepEqual([low, cut, high].map((run) => s.table("runs").find((r) => r.id === run).status), ["done", "done", "done"]);
    assert.equal(s.table("decisions").filter((d) => d.decision === "F-T1-1 closed").length, 1);
    cuts++;
  }
  assert.ok(cuts > 4, `${cuts} cuts between the saved rows and the end`);
});

test("F-T1560-4: a report that sage only keeps does not say that a later write records it", () => {
  const s = setup(), run = s.addRun("code-reviewer"), lock = join(s.dir, ".lock");
  s.keep("qa", report({ result: "PASS", sha: s.h1 }), s.h1, true);
  mkdirSync(lock);
  writeFileSync(join(lock, "held"), "another session");
  assert.equal(stopReport(s.project, { task: "T1", run, role: "code-reviewer", sha: s.h1, text: "a report", record: false }, s.env), "");
  rmSync(lock, { recursive: true });
});

test("T1560: run done finishes the record of a run whose stop left its end and its findings, but no verdict and an open fix key", () => {
  const { s, sha } = repairReview();
  const before = Object.fromEntries(["ledger", "decisions", "tasks"].map((name) => [name, readFileSync(join(s.dir, `${name}.tsv`), "utf8")]));
  const review = s.stop("code-reviewer", report({ result: "FINDINGS", findings: TWO_LOWS, evidence: "F-T1-1 fixed", sha }), sha);
  for (const [name, text] of Object.entries(before)) writeFileSync(join(s.dir, `${name}.tsv`), text);
  const findings = join(s.dir, "findings.tsv");
  writeFileSync(findings, readFileSync(findings, "utf8").replace("\tclosed\t", "\topen\t"));
  assert.deepEqual(s.table("findings").map((f) => f.status), ["open", "open", "open"]);
  const done = () => s.asLead("run", "done", review.run, "--status", "done", "--tokens", "5000");
  assert.match(done(), new RegExp(`from its report · ${review.run}'s verdict review-clean on ${sha.slice(0, 7)}, cycle 1 · fixed: F-T1-1 closed · added tokens$`));
  assert.match(done(), /Nothing changed\.$/);
  assert.deepEqual(s.table("ledger").filter((r) => r.run === review.run).map((r) => r.kind), ["review-clean"]);
  assert.deepEqual([s.table("findings").map((f) => f.status), s.table("runs").find((r) => r.id === review.run).tokens, s.table("decisions").filter((d) => d.decision === "F-T1-1 closed").length], [["closed", "open", "open"], "5000", 1]);
});

test("T1560: run done of a recorded run says why no verdict comes, and what to do", () => {
  const s = setup();
  const review = s.stop("code-reviewer", report({ result: "CLEAN", sha: "abc1234" }), "");
  assert.match(s.asLead("run", "done", review.run, "--status", "done", "--tokens", "5000"), /no verdict: .*names no full head SHA in BRANCH.*Run the review again under a new run\. · added tokens$/);
});

test("T1560: a report that meets a busy logbook is kept, status names it, and the next write records it", () => {
  const s = setup();
  const run = s.keep("code-reviewer", report({ result: "FINDINGS", findings: LOW, sha: s.h1 }), s.h1, true), lock = join(s.dir, ".lock");
  mkdirSync(lock);
  writeFileSync(join(lock, "held"), "another session");
  assert.throws(() => recordReport(s.project, { run }, s.env), /the logbook is busy/);
  assert.match(s.read("status"), new RegExp(`^report {2}${run}'s report is kept, but not recorded yet: the next write of any session records it$`, "m"));
  rmSync(lock, { recursive: true });
  otherSession(s)();
  assert.deepEqual(s.table("ledger").map((r) => [r.run, r.kind]), [[run, "review-clean"]]);
  assert.deepEqual(s.table("findings").map((f) => [f.run, f.severity]), [[run, "low"]]);
  assert.doesNotMatch(s.read("status"), /^report/m);
});

for (const [name, ...events] of [
  ["run done", { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: `node ${TOOL} run done @R --status done --tokens 5000` } }],
  ["end of turn in the folder of another project", { hook_event_name: "Stop", stop_hook_active: true, background_tasks: [], cwd: tempDir("sage-elsewhere-") }],
]) test(`T1560: when the stop hook of a review that the chief started never ran, the chief's ${name} records the report from the agent's own transcript, with the closed fix key`, () => {
  const { s, sha } = repairReview(), run = s.addRun("code-reviewer"), main = join(s.dir, "transcripts", "session-a.jsonl"), agentId = "a1b2";
  const launcher = fileURLToPath(new URL("../plugins/sage/hooks/launcher.mjs", import.meta.url));
  const send = (event) => {
    const r = spawnSync("node", [launcher, "sage-hook.mjs"], { env: { ...s.env, SAGE_HOOKS_STATE: join(s.dir, "hooks") }, encoding: "utf8", input: JSON.stringify({ session_id: "session-a", transcript_path: main, cwd: s.project, ...event }).replace("@R", run) });
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /"permissionDecision":"deny"/);
  };
  const brief = [`Run ${run} · task T1`, ...["GOAL", "SCOPE", "CONTEXT", "DECISIONS", "ACCEPTANCE", "VERIFY", "BUDGET", "FORBIDDEN", "REPORT", "STANDING"].map((field) => `${field} x`)].join("\n");
  const call = { tool_name: "Agent", tool_use_id: "call-1", tool_input: { subagent_type: "sage:code-reviewer", description: "review", prompt: brief } };
  send({ hook_event_name: "UserPromptSubmit", prompt: "sage mode" });
  send({ hook_event_name: "PreToolUse", ...call });
  send({ hook_event_name: "PostToolUse", ...call, tool_response: { status: "async_launched", agentId } });
  const text = report({ result: "FINDINGS", findings: TWO_LOWS, evidence: "F-T1-1 fixed", sha });
  mkdirSync(join(s.dir, "transcripts/session-a/subagents"), { recursive: true });
  writeFileSync(join(s.dir, `transcripts/session-a/subagents/agent-${agentId}.jsonl`), [{ type: "attachment", agentId, attachment: { type: "queued_command", prompt: "the owner waits" } }, { type: "user", agentId, message: { role: "user", content: brief } }, { type: "assistant", agentId, message: { role: "assistant", content: [{ type: "text", text }], stop_reason: "end_turn" } }].map((record) => `${JSON.stringify(record)}\n`).join(""));
  send({ hook_event_name: "Stop", stop_hook_active: true, background_tasks: [{ id: agentId, status: "running" }] });
  assert.equal(s.table("runs").find((r) => r.id === run).status, "running", "an agent that Claude Code still lists is not read");
  events.forEach(send);
  assert.match(s.ok("run", "done", run, "--status", "done", "--tokens", "5000"), /the state tool recorded it at its stop, from its report · added tokens$/);
  assert.deepEqual([s.table("ledger").filter((r) => r.run === run).map((r) => [r.kind, r.sha]), s.table("findings").map((f) => [f.status, f.severity]), s.table("decisions").filter((d) => d.decision === "F-T1-1 closed").length], [[["review-clean", sha]], [["closed", "medium"], ["open", "low"], ["open", "low"]], 1]);
});

const BAD_DUE = /^report {2}(R\d+)'s report is kept, but not recorded yet: \S+\/due\/\1\.json does not hold the kept report of \1\. Ask the user to move this file away, then end \1 by hand$/m;
for (const [name, spoil, seen] of [
  ["damaged", (file) => writeFileSync(file, "{"), BAD_DUE],
  ["empty in the due file", (file, due) => (rmSync(due), writeFileSync(due, "")), BAD_DUE],
  ["of another shape in the due file", (file, due) => (rmSync(due), writeFileSync(due, '{"rows":[["runs",null]]}')), BAD_DUE],
  ["a link to a foreign file", (file) => (renameSync(file, `${file}.moved`), symlinkSync(`${file}.moved`, file)), /not recorded yet: .*kept/],
  ["changed after the stop", (file) => ((kept) => (rmSync(file), writeFileSync(file, JSON.stringify({ ...kept, text: kept.text.replace("RESULT FINDINGS", "RESULT CLEAN") }))))(JSON.parse(readFileSync(file, "utf8"))), BAD_DUE],
  ["from a helper that changed a checkout"],
]) test(`T1560: a kept report that is ${name} records nothing by itself, and the next write records the other report`, () => {
  const s = setup(), [bad, good] = ["code-reviewer", "qa"].map(s.addRun);
  s.keep("code-reviewer", report({ result: "FINDINGS", findings: LOW, sha: s.h1 }), s.h1, spoil !== undefined, bad);
  s.keep("qa", report({ result: "PASS", sha: s.h1 }), s.h1, true, good);
  spoil?.(...["kept", "due"].map((folder) => join(s.dir, folder, `${bad}.json`)));
  otherSession(s)();
  assert.deepEqual([bad, good].map((id) => s.table("runs").find((r) => r.id === id).status), ["running", "done"]);
  assert.deepEqual([s.table("ledger").map((r) => [r.run, r.kind]), s.table("findings")], [[[good, "qa-pass"]], []]);
  if (seen) assert.match(s.read("status"), seen);
  else assert.doesNotMatch(s.read("status"), /^report/m);
});

const K9 = "\n- K9 medium src/list.js:3 the list drops a row\n  proof: `node list.mjs`\n  saw: `not ok 2 row`";
const triage = (key, ...how) => (s) => s.ok("finding", "triage", "T1", key, ...how);
const handClose = (how) => (s) => (triage("F-T1-1", how)(s), s.ok("finding", "close", "T1", "F-T1-1"));
const confirmed = (byHand) => (s) => {
  triage("F-T1-1", "fix")(s);
  s.asLead("round", "T1");
  const h2 = s.commit("the repair");
  if (byHand) s.asLead("finding", "close", "T1", "F-T1-1");
  s.asLead("task", "T1", "set", "state=reviewing");
  assert.match(s.stop("code-reviewer", report({ result: "CLEAN", sha: h2 }), h2).out, byHand ? /verdict review-clean on [0-9a-f]{7}, cycle 1$/ : /verdict review-clean .* fixed: F-T1-1 closed$/);
};
const UNREPAIRED = /F-T1-1 \(medium\) is closed, but no later review of a newer commit confirmed a repair: so it backs findings\. Record findings: it opens F-T1-1 again, for a round \(sage round T1\) or a dismissal with a reason/;
for (const [name, { act, want, why, role = "code-reviewer", findings = "", repaired, paths = ["stop", "hand"], ...given }] of Object.entries({
  "no finding": { want: "review-clean" },
  "only low findings": { findings: LOW, want: "review-clean" },
  "a finding dismissed with a reason": { findings: MEDIUM, act: triage("F-T1-1", "dismiss", "--reason", "out of scope"), want: "review-clean" },
  "a finding moved to a follow-up task": { findings: MEDIUM, act: (s) => s.ok("finding", "move", "T1", "F-T1-1", "--to", "a follow-up"), want: "review-clean" },
  "an open finding with no triage": { findings: MEDIUM, want: "findings" },
  "an open fix": { findings: MEDIUM, act: triage("F-T1-1", "fix"), want: "findings" },
  "F-T1536-1, F-T1536-10, a fix closed with no commit": { findings: MEDIUM, act: handClose("fix"), want: "findings", why: UNREPAIRED },
  "a finding marked ask and closed with no commit": { findings: MEDIUM, act: handClose("ask"), want: "findings", why: UNREPAIRED },
  "a fix that a review of a newer commit confirmed": { findings: MEDIUM, act: confirmed(false), want: "review-clean" },
  "a fix that the lead closed after its repair, before a clean review of that commit": { findings: MEDIUM, act: confirmed(true), want: "review-clean" },
  "a round key that the review names again": { findings: AGAIN("F-T1-1"), repaired: true, want: "findings" },
  "a round key that the review names again under another key": { findings: AGAIN("K1"), repaired: true, want: "findings" },
  "F-T1536-6, an open finding that the lead added to a clean report": { act: (s, run) => s.ok("finding", "add", "T1", "--source", "code-reviewer", "--severity", "medium", "--summary", "missed", "--run", run, "--class", "other"), paths: ["hand"], want: "findings", why: /F-T1-1 \(medium\) is still open/ },
  "a report with STATUS blocked": { status: "blocked", want: "none", why: /says STATUS blocked, not done/ },
  "a QA report with RESULT INCOMPLETE": { role: "qa", result: "INCOMPLETE", evidence: "\n- K7 could not run", want: "none", why: /a check that could not run/ },
  "F-T1536-2, a QA PASS whose evidence says that a check could not run": { role: "qa", evidence: "\n- K7 could not run", want: "none", why: /K7 could not run/ },
})) for (const path of paths) test(`T1536: one rule decides a verdict, ${path === "stop" ? "at the stop" : "by hand"}: ${name} gives ${want}`, () => {
  const { s, sha } = repaired ? repairReview() : ((s) => ({ s, sha: s.h1 }))(setup()), held = findings && act;
  const text = report({ result: role === "qa" ? "PASS" : findings ? "FINDINGS" : "CLEAN", findings: (findings + (held ? K9 : "")) || "none", sha, ...given });
  const [clean, problem] = role === "qa" ? ["qa-pass", "qa-fail"] : ["review-clean", "findings"];
  const run = s.keep(role, text, sha, path === "stop"), kind = () => s.table("ledger").find((r) => r.run === run)?.kind ?? "none";
  if (path === "stop") recordReport(s.project, { run }, s.env);
  else {
    for (const [, key, severity] of text.matchAll(/^- (K\d) (medium|low) /gm)) s.ok("finding", "add", "T1", "--source", role, "--severity", severity, "--summary", key, "--run", run, "--class", "other");
    s.ok("run", "done", run, "--status", "done", "--tokens", "5000");
  }
  act?.(s, run);
  if (path === "stop") {
    const waits = s.table("findings").find((f) => f.run === run && f.severity === "medium" && !f.triage);
    if (waits) assert.equal(kind(), "none", "the verdict waits for each triage");
    if (waits) triage(waits.key, ...(held ? ["dismiss", "--reason", "out of scope"] : ["fix"]))(s);
    return assert.equal(kind(), want);
  }
  if (held) triage("F-T1-2", "dismiss", "--reason", "out of scope")(s);
  const verdict = (kind) => ["verdict", "T1", "--sha", sha, "--kind", kind, "--cycle", "1", "--pr", "7", "--run", run];
  const [other] = want === "none" ? [problem] : [clean, problem].filter((k) => k !== want);
  const refused = s.no(...verdict(other));
  if (want === problem && why) assert.match(refused, why);
  if (want === "none") assert.match(s.no(...verdict(clean)), why);
  else s.ok(...verdict(want));
  assert.equal(kind(), want);
});

test("T1536: a plain key that a kept report names, closed as a fix with no repair, backs no hand-recorded clean verdict", () => {
  const s = setup();
  s.ok("finding", "add", "T1", "--key", "F1", "--source", "lead", "--severity", "medium", "--summary", "an-old-note");
  const run = s.keep("code-reviewer", report({ result: "FINDINGS", findings: AGAIN("F1"), sha: s.h1 }), s.h1), verdict = (kind) => ["verdict", "T1", "--sha", s.h1, "--kind", kind, "--cycle", "1", "--pr", "7", "--run", run];
  s.ok("run", "done", run, "--status", "done", "--tokens", "5000");
  assert.match(s.no(...verdict("review-clean")), /F1 \(medium\) is still open: so it backs findings/);
  triage("F1", "fix")(s);
  s.ok("finding", "close", "T1", "F1");
  assert.match(s.no(...verdict("review-clean")), /F1 \(medium\) is closed, but no later review of a newer commit confirmed a repair/);
  assert.match(s.ok(...verdict("findings")), /not confirmed: F1, for the next round/);
  assert.equal(s.table("findings")[0].status, "open");
});

test("T1536: a review whose fix was closed with no repair opens it again, and a round with a real repair ends clean", () => {
  const s = setup();
  const review = s.stop("code-reviewer", report({ result: "FINDINGS", findings: MEDIUM + K9, sha: s.h1 }), s.h1);
  proofFix(s, "F-T1-1", s.h1);
  s.ok("finding", "close", "T1", "F-T1-1");
  assert.match(triage("F-T1-2", "dismiss", "--reason", "out of scope")(s), new RegExp(`${review.run}'s verdict findings on ${s.h1.slice(0, 7)}, cycle 1 · not confirmed: F-T1-1, for the next round \\(sage round T1\\)$`));
  s.stop("qa", report({ result: "PASS", sha: s.h1 }), s.h1);
  s.ok("verdict", "T1", "--sha", s.h1, "--kind", "checks-pass");
  assert.match(s.no("merge-check", "--sha", s.h1), /T1 has open findings: F-T1-1.*\n.*cycle 1 found problems on this SHA \(findings\)/);
  assert.match(s.asLead("round", "T1"), /^T1 repairing · round 1 of 3 · fix F-T1-1 /);
  const h2 = s.commit("the repair");
  s.asLead("task", "T1", "set", "state=reviewing");
  assert.match(s.stop("code-reviewer", report({ result: "CLEAN", sha: h2 }), h2).out, /verdict review-clean .* fixed: F-T1-1 closed$/);
  s.stop("qa", report({ result: "PASS", sha: h2 }), h2);
  s.ok("verdict", "T1", "--sha", h2, "--kind", "checks-pass");
  assert.equal(s.ok("merge-check", "--sha", h2), "T1 may merge: 1 clean cycle on this SHA");
});

for (const late of [true, false]) test(`F-T1536-11: a clean verdict on a head where another report names a fix key again does not close the key, ${late ? "also when it comes in the next round" : "also in a new round with no new commit"}`, () => {
  const s = setup();
  s.stop("code-reviewer", report({ result: "FINDINGS", findings: MEDIUM, sha: s.h1 }), s.h1);
  s.stop("qa", report({ result: "FAIL", findings: K9, sha: s.h1 }), s.h1);
  for (const key of ["F-T1-1", "F-T1-2"]) triage(key, "fix")(s);
  s.asLead("round", "T1");
  const h2 = s.commit("a repair of one"), row = () => s.table("findings").find((f) => f.key === "F-T1-1").status;
  s.asLead("task", "T1", "set", "state=reviewing");
  assert.match(s.stop("qa", report({ result: "FAIL", findings: STILL, evidence: "\n- F-T1-2 fixed", sha: h2 }), h2).out, /reported again: F-T1-1 \(medium\) · verdict qa-fail/);
  if (late) s.stop("code-reviewer", report({ result: "FINDINGS", findings: K7, sha: h2 }), h2);
  assert.match(s.asLead("round", "T1"), /^T1 repairing · round 2 of 3 · fix F-T1-1 /);
  if (late) assert.match(triage("F-T1-3", "dismiss", "--reason", "out of scope")(s), /verdict review-clean on [0-9a-f]{7}, cycle 1$/);
  else {
    s.ok("task", "T1", "set", "state=reviewing");
    assert.match(s.stop("code-reviewer", report({ result: "CLEAN", sha: h2 }), h2).out, /verdict review-clean .* not confirmed: F-T1-1/);
  }
  assert.equal(row(), "open", "no repair of F-T1-1 exists");
  if (!late) return;
  const h3 = s.commit("the repair");
  s.asLead("task", "T1", "set", "state=reviewing");
  assert.match(s.stop("code-reviewer", report({ result: "CLEAN", sha: h3 }), h3).out, /fixed: F-T1-1 closed$/, "the review of the round's repair confirms it");
  assert.equal(row(), "closed");
});

const mergeCheck = (s, sha, answer) => s[answer]("merge-check", "--sha", sha);
const cycle = (s, sha, findings) => {
  const review = s.stop("code-reviewer", report({ result: findings ? "FINDINGS" : "CLEAN", findings, sha }), sha);
  s.stop("qa", report({ result: "PASS", sha }), sha);
  return review;
};
const DROP = ["dismiss", "--reason", "out of scope"], NOT_COUNTED = /0 of 1 clean cycles on this SHA; cycle 1 does not count: a move or dismissal above low/;
const NO_REPAIR = /T1: F-T1-1 \(medium\) is closed, but no later review of a newer commit confirmed a repair, so this SHA does not merge\. Open it again \(sage finding triage T1 F-T1-1 fix\), then repair it in a round \(sage round T1\): the next review of its commit closes it\. If it needs no repair, the chief dismisses it with a reason after you open it again\./;
const addAgain = (s, severity) => s.ok("finding", "add", "T1", "--key", "F-T1-1", "--severity", severity);
for (const [name, takeBack] of Object.entries({
  "triaged fix and closed": handClose("fix"),
  "triaged fix and closed, in an older logbook": (s) => {
    const file = join(s.dir, "decisions.tsv"), text = readFileSync(file, "utf8");
    assert.match(text, /\tF-T1-1 dismiss\tout of scope \(from R\d+, medium\)/);
    writeFileSync(file, text.replace(/ \(from R\d+, medium\)/, ""));
    handClose("fix")(s);
  },
  "opened again, triaged fix and closed": (s) => (addAgain(s, "medium"), handClose("fix")(s)),
  "made low": (s) => addAgain(s, "low"),
  "made low and dismissed as low": (s) => (addAgain(s, "low"), triage("F-T1-1", ...DROP)(s)),
})) test(`F-T1536-15: a cycle that rested on the chief's dismissal does not count after the finding is ${name}, and a new clean cycle on the same head merges once no fix is closed by hand`, () => {
  const s = setup();
  cycle(s, s.h1, MEDIUM);
  assert.match(triage("F-T1-1", ...DROP)(s), /verdict review-clean on [0-9a-f]{7}, cycle 1$/);
  s.ok("verdict", "T1", "--sha", s.h1, "--kind", "checks-pass");
  assert.match(mergeCheck(s, s.h1, "no"), NOT_COUNTED);
  takeBack(s);
  const closed = s.table("findings")[0].status === "closed";
  assert.match(mergeCheck(s, s.h1, "no"), closed ? NO_REPAIR : NOT_COUNTED);
  cycle(s, s.h1);
  if (closed) {
    assert.match(mergeCheck(s, s.h1, "no"), NO_REPAIR, "a clean review of the same commit confirms no repair");
    triage("F-T1-1", "fix")(s);
    triage("F-T1-1", ...DROP)(s);
  }
  assert.equal(mergeCheck(s, s.h1, "ok"), "T1 may merge: 1 clean cycle on this SHA");
});

test("F-T1536-15: the latest dismissal of a finding counts: the owner's answer clears the cycle, and a proof check makes it fully clean", () => {
  const s = setup();
  cycle(s, s.h1, MEDIUM);
  triage("F-T1-1", ...DROP)(s);
  s.ok("verdict", "T1", "--sha", s.h1, "--kind", "checks-pass");
  addAgain(s, "medium");
  const gate = s.ok("gate", "add", "T1", "--question", "Dismiss F-T1-1?", "--options", "dismiss|fix", "--recommend", "dismiss", "--message", QUESTION).match(/G\d+/)[0];
  s.ok("gate", "answer", gate, "--option", "1");
  triage("F-T1-1", ...DROP, "--gate", gate)(s);
  assert.match(mergeCheck(s, s.h1, "no"), /0 of 1 clean cycles on this SHA, and 1 cleared cycle: /);
  addAgain(s, "medium");
  const proof = s.stop("qa", report({ result: "PASS", evidence: "\n- F-T1-1 not reproduced", sha: s.h1 }), s.h1);
  triage("F-T1-1", "dismiss", "--proof", proof.run)(s);
  assert.equal(mergeCheck(s, s.h1, "ok"), "T1 may merge: 1 clean cycle on this SHA");
});

test("F-T1536-16: a review that reports an open fix again under its own key keeps the fix open after the new key is dismissed, and a real repair ends clean", () => {
  const s = setup(), row = (key) => s.table("findings").find((f) => f.key === key).status;
  cycle(s, s.h1, MEDIUM + K9 + K7);
  for (const key of ["F-T1-1", "F-T1-2"]) triage(key, "fix")(s);
  triage("F-T1-3", ...DROP)(s);
  s.asLead("round", "T1");
  const h2 = s.commit("a repair that misses F-T1-1");
  s.asLead("task", "T1", "set", "state=reviewing");
  s.stop("code-reviewer", report({ result: "FINDINGS", findings: MEDIUM, evidence: "\n- F-T1-2 fixed", sha: h2 }), h2);
  assert.match(triage("F-T1-4", "dismiss", "--reason", "a duplicate of F-T1-1")(s), /not confirmed: F-T1-1, for the next round/);
  s.ok("verdict", "T1", "--sha", h2, "--kind", "checks-pass");
  cycle(s, h2);
  assert.equal(row("F-T1-1"), "open");
  assert.match(mergeCheck(s, h2, "no"), /T1 has open findings: F-T1-1/);
  assert.match(s.asLead("round", "T1"), /^T1 repairing · round 2 of 3 · fix F-T1-1 /);
  const h3 = s.commit("the repair");
  s.asLead("task", "T1", "set", "state=reviewing");
  assert.match(cycle(s, h3).out, /verdict review-clean .* fixed: F-T1-1 closed$/);
  s.ok("verdict", "T1", "--sha", h3, "--kind", "checks-pass");
  assert.equal(mergeCheck(s, h3, "ok"), "T1 may merge: 1 clean cycle on this SHA");
});

test("F-T1536-16: a review that reports only another finding of the same report again still closes the repaired fix", () => {
  const s = setup();
  cycle(s, s.h1, MEDIUM + K9);
  for (const key of ["F-T1-1", "F-T1-2"]) triage(key, "fix")(s);
  s.asLead("round", "T1");
  const h2 = s.commit("a repair of one");
  s.asLead("task", "T1", "set", "state=reviewing");
  s.stop("code-reviewer", report({ result: "FINDINGS", findings: K9, evidence: "\n- F-T1-1 fixed", sha: h2 }), h2);
  triage("F-T1-3", "dismiss", "--reason", "a duplicate of F-T1-2")(s);
  assert.deepEqual(s.table("findings").map((f) => [f.key, f.status]), [["F-T1-1", "closed"], ["F-T1-2", "open"], ["F-T1-3", "dismissed"]]);
});

function movedIn(into, hops = []) {
  const s = setup(), frame = () => s.ok("task", "add", "--name", tname(), "--priority", "P2", "--title", "b", "--size", "small").split(" ")[0];
  const build = (id) => {
    s.ok("task", id, "set", "state=briefed");
    const lead = s.ok("run", "add", id, "--role", "lead").split(" ")[0], as = (...args) => s.other(...args, "--lead", lead);
    as("task", id, "set", "state=building", `branch=sage/${id.toLowerCase()}`);
    as("task", id, "set", "state=reviewing", `pr=${id.slice(1)}0`);
    return (text) => {
      const role = "code-reviewer", run = as("run", "add", id, "--role", role).split(" ")[0];
      keepReport(s.project, { task: id, run, role, sha: s.h1, text, record: true }, s.env);
      recordReport(s.project, { run }, s.env);
    };
  };
  frame();
  build("T2")(report({ result: "FINDINGS", findings: MEDIUM + K9, sha: s.h1 }));
  for (const id of [...hops, into]) if (id !== "T1") assert.equal(frame(), id);
  [...hops, into].reduce((from, to) => (s.ok("finding", "move", from, `F-${from}-1`, "--into", to), to), "T2");
  return { ...s, build, status: (key) => s.table("findings").find((f) => f.key === key).status };
}
const repairOf = (s, message) => {
  s.asLead("round", "T1");
  const head = s.commit(message);
  s.asLead("task", "T1", "set", "state=reviewing");
  return head;
};
const DUPLICATE = ["dismiss", "--reason", "a duplicate of F-T1-1"];

for (const [name, hops] of [["once", []], ["twice", ["T3"]]]) test(`F-T1536-16: a fix that moved in ${name} stays open when a review reports its problem again under a new key`, () => {
  const s = movedIn("T1", hops), h2 = repairOf(s, "a repair that misses");
  s.stop("code-reviewer", report({ result: "FINDINGS", findings: MEDIUM, sha: h2 }), h2);
  assert.match(triage("F-T1-2", ...DUPLICATE)(s), /verdict findings .* not confirmed: F-T1-1, for the next round/);
  s.ok("verdict", "T1", "--sha", h2, "--kind", "checks-pass");
  cycle(s, h2);
  assert.match(mergeCheck(s, h2, "no"), /T1 has open findings: F-T1-1/);
});

test("F-T1536-16: a real repair of a moved-in fix ends clean with no extra step", () => {
  const s = movedIn("T1"), h2 = repairOf(s, "the repair");
  assert.match(cycle(s, h2).out, /verdict review-clean .* fixed: F-T1-1 closed$/);
  s.ok("verdict", "T1", "--sha", h2, "--kind", "checks-pass");
  assert.equal(mergeCheck(s, h2, "ok"), "T1 may merge: 1 clean cycle on this SHA");
});

test("F-T1536-16: a clean verdict by hand is refused while a review reports the problem of a moved-in fix again under a new key", () => {
  const s = movedIn("T1"), h2 = repairOf(s, "a repair that misses");
  const run = s.keep("code-reviewer", report({ result: "FINDINGS", findings: MEDIUM, sha: h2 }), h2);
  s.ok("finding", "add", "T1", "--source", "code-reviewer", "--run", run, "--key", `${run}-K1`, "--class", "other", "--severity", "medium", "--summary", "an empty name saves a blank row");
  s.asLead("run", "done", run, "--status", "done", "--tokens", "100");
  triage(`${run}-K1`, ...DUPLICATE)(s);
  assert.match(s.no("verdict", "T1", "--sha", h2, "--kind", "review-clean", "--run", run), /F-T1-1 \(medium\) is still open/);
  assert.equal(s.status("F-T1-1"), "open");
});

test("F-T1536-16: a review that reports only another finding of the source report still closes the repaired moved-in fix", () => {
  const s = movedIn("T1"), h2 = repairOf(s, "the repair");
  s.stop("code-reviewer", report({ result: "FINDINGS", findings: K9, sha: h2 }), h2);
  triage("F-T1-2", ...DROP)(s);
  assert.equal(s.status("F-T1-1"), "closed");
});

for (const [name, findings, evidence, status, fix] of [
  ["and is reported again under a new key is not confirmed: it becomes a fix", MEDIUM, undefined, "open", "fix"],
  ["closes when the same report calls it fixed", MEDIUM, "\n- F-T3-1 fixed", "closed", "brief"],
  ["closes when the first review does not report it", K9, undefined, "closed", "brief"],
]) test(`F-T1536-16: a finding that moved in before the build ${name}`, () => {
  const s = movedIn("T3"), reviewT3 = s.build("T3");
  assert.equal(s.table("findings").find((f) => f.key === "F-T3-1").triage, "brief");
  reviewT3(report({ result: "FINDINGS", findings, evidence, sha: s.h1 }));
  s.ok("finding", "triage", "T3", "F-T3-2", "dismiss", "--reason", "a duplicate");
  const f = s.table("findings").find((row) => row.key === "F-T3-1");
  assert.deepEqual([f.status, f.triage], [status, fix]);
});

const mainMergedIn = (s) => {
  const git = (...args) => execFileSync("git", ["-C", s.project, "-c", "user.name=Sage", "-c", "user.email=sage@example.test", ...args], { encoding: "utf8", env: s.env, stdio: ["ignore", "pipe", "ignore"] }).trim();
  git("checkout", "-q", "main");
  writeFileSync(join(s.project, "other.txt"), "x");
  git("add", "other.txt");
  git("commit", "-q", "-m", "main moves");
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  git("checkout", "-q", "sage/t1");
  git("merge", "-q", "--no-edit", "main");
  return git("rev-parse", "HEAD");
};
const checksPass = (s, sha) => s.ok("verdict", "T1", "--sha", sha, "--kind", "checks-pass");
const MERGES = "T1 may merge: 1 clean cycle on this SHA";
const outcomeOf = (s, key, outcome, sha) => s.stop("qa", report({ result: "PASS", evidence: `\n- ${key} ${outcome}`, sha }), sha).run;
const repaired = (s) => {
  const head = repairOf(s, "the repair");
  assert.match(cycle(s, head).out, /verdict review-clean .* fixed: F-T1-1 closed$/);
  checksPass(s, head);
  assert.equal(mergeCheck(s, head, "ok"), MERGES);
};

test("T1628 gap 1: a dismissed finding that a second proof check reproduces does not merge after a close by hand, and the lead walks the named way to a merge", () => {
  const s = setup(), row = () => s.table("findings")[0].status;
  cycle(s, s.h1, MEDIUM);
  s.asLead("finding", "triage", "T1", "F-T1-1", "dismiss", "--proof", outcomeOf(s, "F-T1-1", "not reproduced", s.h1));
  checksPass(s, s.h1);
  assert.equal(mergeCheck(s, s.h1, "ok"), MERGES);
  assert.match(s.asLead("finding", "triage", "T1", "F-T1-1", "fix", "--proof", outcomeOf(s, "F-T1-1", "reproduced", s.h1)), /^F-T1-1 open · fix/);
  assert.match(mergeCheck(s, s.h1, "no"), /T1 has open findings: F-T1-1\. Triage each one, and repair each fix in a round \(sage round T1\)\./);
  s.ok("finding", "close", "T1", "F-T1-1");
  assert.match(mergeCheck(s, s.h1, "no"), NO_REPAIR);
  s.asLead("task", "T1", "set", "state=verifying");
  assert.match(s.leadNo("task", "T1", "set", "state=verified"), /F-T1-1 \(medium\) is closed, but no later review of a newer commit confirmed a repair/);
  s.asLead("finding", "triage", "T1", "F-T1-1", "fix");
  assert.equal(row(), "open");
  repaired(s);
});

const follow = (s, who, text, head) => {
  const act = (chief) => (chief || who === "chief" ? s.ok : s.asLead);
  let commits = 0;
  const repair = () => (head = s.commit(`repair ${++commits}`));
  for (const [step, chief, command] of text.matchAll(/(the chief (?:runs|opens it again) \(?)?sage ((?:finding|task|round) [^,)]+)|commit the repair of round \d+(?: if the branch does not have it)?|run the next cycle/gi)) {
    if (step.startsWith("commit")) step.endsWith("have it") || repair();
    else if (step === "run the next cycle") cycle(s, head);
    else act(chief)(...command.split(" "));
    if (!command?.startsWith("round")) continue;
    repair();
    act()("task", "T1", "set", "state=reviewing");
    cycle(s, head);
  }
  checksPass(s, head);
  return mergeCheck(s, head, "ok");
};
const THIS_ROUND = "this round (commit the repair of round 1, then wait for CI to pass on that commit, then run sage task T1 set state=reviewing, then run the next cycle on that commit)";
const ROUND = "a round (sage round T1)";
for (const [state, way] of Object.entries({ reviewing: ROUND, repairing: THIS_ROUND, verifying: ROUND, verified: "a round (the chief runs sage task T1 set state=reviewing, then sage round T1)" }))
  for (const who of ["lead", "chief"]) test(`T1628 next step: in ${state}, the ${who} does what each text prints, and the task merges`, () => {
    for (const byHand of [false, true]) {
      const s = setup();
      cycle(s, s.h1, LOW);
      checksPass(s, s.h1);
      if (state.startsWith("verif")) s.ok("task", "T1", "set", `state=${state}`);
      addAgain(s, "medium");
      triage("F-T1-1", "fix")(s);
      if (state === "repairing") s.asLead("round", "T1");
      if (byHand) s.ok("finding", "close", "T1", "F-T1-1");
      const text = mergeCheck(s, s.h1, "no");
      if (byHand) assert.ok(text.includes(`Open it again (sage finding triage T1 F-T1-1 fix), then repair it in ${way}: the next review`), text);
      else assert.equal(text, `sage: T1 has open findings: F-T1-1. Triage each one, and repair each fix in ${way}.`);
      if (byHand && (state === "verifying" || (state === "reviewing" && who === "chief"))) {
        const refused = (who === "chief" ? s.no : s.leadNo)("task", "T1", "set", "state=verified");
        assert.ok(refused.includes(`then repair it in ${way}: the next review`), refused);
        assert.equal(s.table("tasks")[0].state, state);
      }
      assert.equal(follow(s, who, text, s.h1), MERGES);
      assert.equal(s.table("findings")[0].status, "closed");
    }
  });

test("T1628 next step: with a repair that waits for its cycle, the text names that cycle before a new round", () => {
  for (const committed of [false, true]) {
    const s = setup();
    cycle(s, s.h1, LOW + LOW.replace("K2", "K3").replace("30", "31"));
    checksPass(s, s.h1);
    addAgain(s, "medium");
    triage("F-T1-1", "fix")(s);
    s.asLead("round", "T1");
    s.ok("finding", "add", "T1", "--key", "F-T1-2", "--severity", "medium");
    triage("F-T1-2", "fix")(s);
    const head = committed ? s.commit("the repair") : s.h1;
    if (committed) s.asLead("task", "T1", "set", "state=reviewing");
    checksPass(s, head);
    const text = mergeCheck(s, head, "no"), steps = committed ? "commit the repair of round 1 if the branch does not have it" : "commit the repair of round 1, then wait for CI to pass on that commit, then run sage task T1 set state=reviewing";
    assert.ok(text.includes(`repair each fix in a round (${steps}, then run the next cycle on that commit, then sage round T1).`), text);
    assert.equal(follow(s, "lead", text.split("\n").find((line) => line.includes("open findings")), head), MERGES);
    assert.deepEqual(s.table("findings").map((f) => f.status), ["closed", "closed"]);
  }
});

test("T1628 next step: a fix with a source that no review confirms is closed by hand after its commit", () => {
  const s = setup();
  s.ok("finding", "add", "T1", "--source", "checks", "--severity", "medium", "--summary", "a job failed");
  triage("F-T1-1", "fix")(s);
  s.asLead("round", "T1");
  checksPass(s, s.h1);
  const text = mergeCheck(s, s.h1, "no");
  assert.ok(text.includes(`${THIS_ROUND.slice(0, -1)}, then sage finding close T1 F-T1-1).`), text);
  assert.equal(follow(s, "lead", text.split("\n")[1], s.h1), MERGES);
});

test("T1628 next step: a finding that was triaged ask and closed names the chief, who opens it", () => {
  const s = setup();
  cycle(s, s.h1, LOW);
  checksPass(s, s.h1);
  addAgain(s, "medium");
  handClose("ask")(s);
  const text = mergeCheck(s, s.h1, "no");
  assert.match(text, /The chief opens it again \(sage finding triage T1 F-T1-1 fix\), then repair it in a round \(sage round T1\)/);
  assert.equal(follow(s, "lead", text, s.h1), MERGES);
});

test("T1628 gap 1: a problem of an INCOMPLETE QA report that is only closed by hand does not merge after a new QA run passes, and the named way ends in a merge", () => {
  for (const main of [false, true]) {
    const s = setup();
    s.stop("code-reviewer", report({ result: "CLEAN", sha: s.h1 }), s.h1);
    if (main) s.stop("qa", report({ result: "PASS", sha: s.h1 }), s.h1);
    const head = main ? mainMergedIn(s) : s.h1;
    s.stop("qa", report({ result: "INCOMPLETE", findings: MEDIUM, evidence: "\n- A3 could not run", sha: head }), head);
    handClose("fix")(s);
    if (!main) s.stop("qa", report({ result: "PASS", sha: head }), head);
    checksPass(s, head);
    const text = mergeCheck(s, head, "no");
    assert.match(text, NO_REPAIR);
    assert.equal(follow(s, "lead", text, head), MERGES);
    assert.equal(s.table("findings")[0].status, "closed");
  }
});

const ROLES = ["code-reviewer", "security-reviewer", "ux-reviewer", "qa"];
const fullCycle = (s, findings) => ROLES.map((role) => s.stop(role, report({ result: role === "qa" ? "PASS" : findings && role === "code-reviewer" ? "FINDINGS" : "CLEAN", findings: role === "code-reviewer" ? findings : undefined, sha: s.h1 }), s.h1));
const ownerSays = (s, answer) => {
  const gate = s.ok("gate", "add", "T1", "--question", `${answer} F-T1-1?`, "--options", `${answer}|fix`, "--recommend", answer, "--message", QUESTION).match(/G\d+/)[0];
  s.ok("gate", "answer", gate, "--option", "1");
  return gate;
};
const BOTH = "T1 may merge: 1 clean cycle and 1 cleared cycle on this SHA";
for (const [name, { act, way, end }] of Object.entries({
  "dismissed, and the owner's answer clears it": { act: triage("F-T1-1", ...DROP), way: (s) => triage("F-T1-1", ...DROP, "--gate", ownerSays(s, "dismiss"))(s), end: BOTH },
  "dismissed, and one more cycle merges": { act: triage("F-T1-1", ...DROP), way: (s) => fullCycle(s), end: "T1 may merge: 2 clean cycles on this SHA" },
  "moved, and one more cycle merges": { act: (s) => s.ok("finding", "move", "T1", "F-T1-1", "--to", "later"), way: (s) => fullCycle(s), end: "T1 may merge: 2 clean cycles on this SHA" },
  "rated medium again and dismissed by a proof check, as before": { act: (s) => (addAgain(s, "medium"), triage)("F-T1-1", "dismiss", "--proof", outcomeOf(s, "F-T1-1", "not reproduced", s.h1))(s), end: BOTH },
})) test(`T1628 gap 2: a medium finding of a problem verdict that the chief rates low and that is then ${name}`, () => {
  const s = setup({ size: "large" });
  fullCycle(s, MEDIUM);
  triage("F-T1-1", "fix")(s);
  fullCycle(s);
  checksPass(s, s.h1);
  addAgain(s, "low");
  assert.match(mergeCheck(s, s.h1, "no"), /cycle 1 found problems on this SHA \(findings\)/);
  act(s);
  if (way) {
    assert.equal(mergeCheck(s, s.h1, "no"), "sage: T1: 1 of 2 clean cycles on this SHA; cycle 1 does not count: a move or dismissal above low of its runs has no owner's answer on its record (finding triage or finding move with --gate G<n>). The highest severity counts: F-T1-1 is low now and was medium. Run the next cycle of its reviews on this SHA and record each verdict.");
    way(s);
  }
  assert.equal(mergeCheck(s, s.h1, "ok"), end);
});

test("T1628 gap 2: a high finding that is rated medium and then dismissed or moved, also with the owner's answer, does not clear its problem verdict", () => {
  for (const act of [(s) => triage("F-T1-1", ...DROP, "--gate", ownerSays(s, "dismiss"))(s), (s) => s.ok("finding", "move", "T1", "F-T1-1", "--to", "later", "--gate", ownerSays(s, "move"))]) {
    const s = setup();
    cycle(s, s.h1, MEDIUM.replace("K1 medium", "K1 high"));
    triage("F-T1-1", "fix")(s);
    cycle(s, s.h1);
    checksPass(s, s.h1);
    addAgain(s, "medium");
    act(s);
    assert.match(mergeCheck(s, s.h1, "no"), /cycle 1 found problems on this SHA \(findings\)\. Repair, then review the new SHA\./);
    const h2 = s.commit("the repair");
    cycle(s, h2);
    checksPass(s, h2);
    assert.equal(mergeCheck(s, h2, "ok"), MERGES);
  }
});

test("T1628 gap 2: a proved finding that the chief then rates low and leaves open does not keep its cycle clean", () => {
  const s = setup();
  cycle(s, s.h1, MEDIUM);
  triage("F-T1-1", "dismiss", "--proof", outcomeOf(s, "F-T1-1", "not reproduced", s.h1))(s);
  triage("F-T1-1", "fix", "--proof", outcomeOf(s, "F-T1-1", "reproduced", s.h1))(s);
  checksPass(s, s.h1);
  addAgain(s, "low");
  assert.match(mergeCheck(s, s.h1, "no"), NOT_COUNTED);
  addAgain(s, "medium");
  triage("F-T1-1", "fix")(s);
  repaired(s);
});

for (const [name, first] of [["the code review", false], ["QA, before the code review's clean verdict", true]]) test(`T1628 gap 3: a repair counts as confirmed after a proof check disproves its repeated report by ${name}`, () => {
  const s = setup();
  cycle(s, s.h1, MEDIUM);
  triage("F-T1-1", "fix")(s);
  const h2 = repairOf(s, "the repair"), row = () => s.table("findings").find((f) => f.key === "F-T1-1").status;
  if (first) {
    s.stop("qa", report({ result: "FAIL", findings: MEDIUM, sha: h2 }), h2);
    assert.match(s.stop("code-reviewer", report({ result: "CLEAN", sha: h2 }), h2).out, /not confirmed: F-T1-1, for the next round \(sage round T1\), after the triage of F-T1-2$/);
  } else cycle(s, h2, MEDIUM);
  const out = s.asLead("finding", "triage", "T1", "F-T1-2", "dismiss", "--proof", outcomeOf(s, "F-T1-2", "not reproduced", h2));
  assert.match(out, first ? /verdict qa-pass on [0-9a-f]{7}, cycle 1 · fixed: F-T1-1 closed$/ : /verdict review-clean on [0-9a-f]{7}, cycle 1 · fixed: F-T1-1 closed$/);
  assert.equal(row(), "closed");
  checksPass(s, h2);
  assert.equal(mergeCheck(s, h2, "ok"), MERGES);
});

test("T1628 gap 3: a repeat of the problem as a low finding still leaves the repair not confirmed, when the proof check disproves only the other finding", () => {
  const s = setup();
  cycle(s, s.h1, MEDIUM);
  triage("F-T1-1", "fix")(s);
  const h2 = repairOf(s, "a repair that misses");
  cycle(s, h2, MEDIUM.replace("K1 medium", "K1 low") + K9);
  assert.match(triage("F-T1-3", "dismiss", "--proof", outcomeOf(s, "F-T1-3", "not reproduced", h2))(s), /verdict findings .* not confirmed: F-T1-1/);
});

test("T1628 gap 3: a repeated report that the proof check reproduces, or that the chief dismisses with no proof, still leaves the repair not confirmed", () => {
  for (const how of [(s, h2) => ["fix", "--proof", outcomeOf(s, "F-T1-2", "reproduced", h2)], () => DROP]) {
    const s = setup();
    cycle(s, s.h1, MEDIUM);
    triage("F-T1-1", "fix")(s);
    const h2 = repairOf(s, "a repair that misses");
    cycle(s, h2, MEDIUM);
    assert.match(triage("F-T1-2", ...how(s, h2))(s), /verdict findings .* not confirmed: F-T1-1, for the next round \(sage round T1\)$/);
  }
});

test("T1628 gap 3: a disproved repeat confirms the repair also when the review has another real finding, and the next round takes only that one", () => {
  const status = (s) => s.table("findings").map((f) => f.status);
  for (const [name, first, second] of [
    ["the code review repeats it", (s, h2) => s.stop("code-reviewer", report({ result: "FINDINGS", findings: MEDIUM + K9, sha: h2 }), h2), (s, h2) => s.stop("qa", report({ result: "PASS", sha: h2 }), h2)],
    ["QA repeats it", (s, h2) => s.stop("qa", report({ result: "FAIL", findings: MEDIUM, sha: h2 }), h2), (s, h2) => s.stop("code-reviewer", report({ result: "FINDINGS", findings: K9, sha: h2 }), h2)],
  ]) for (const fixFirst of [false, true]) {
    const s = setup();
    cycle(s, s.h1, MEDIUM);
    triage("F-T1-1", "fix")(s);
    const h2 = repairOf(s, "the repair");
    first(s, h2);
    second(s, h2);
    const drop = () => s.asLead("finding", "triage", "T1", "F-T1-2", "dismiss", "--proof", outcomeOf(s, "F-T1-2", "not reproduced", h2));
    const fix = () => s.asLead("finding", "triage", "T1", "F-T1-3", "fix", "--proof", outcomeOf(s, "F-T1-3", "reproduced", h2));
    const out = fixFirst ? fix() + drop() : drop() + fix();
    assert.match(out, /fixed: F-T1-1 closed/, name);
    assert.deepEqual(status(s), ["closed", "dismissed", "open"], name);
    assert.match(s.asLead("round", "T1"), /^T1 repairing · round 2 of 3 · fix F-T1-3 /);
    const h3 = s.commit("the second repair");
    s.asLead("task", "T1", "set", "state=reviewing");
    cycle(s, h3);
    checksPass(s, h3);
    assert.equal(mergeCheck(s, h3, "ok"), MERGES);
  }
  const s = setup();
  cycle(s, s.h1, MEDIUM);
  triage("F-T1-1", "fix")(s);
  const h2 = repairOf(s, "the repair");
  cycle(s, h2, K9);
  assert.match(triage("F-T1-2", "fix")(s), /verdict findings .* not confirmed: F-T1-1, for the next round \(sage round T1\)$/, "a report that does not mention the fix confirms nothing");
});

for (const [line, key] of [["- dark-mode could not run", "dark-mode"], ["- dark-mode: could not run", "dark-mode"], ["- A3 could not run", "A3"], ["| offline | could not run |", "offline"]]) test(`T1628 gap 4: a QA run whose EVIDENCE has the line "${line}" is not clean, and a new run that does the check merges`, () => {
  for (const result of ["PASS", "INCOMPLETE"]) {
    const s = setup();
    s.stop("code-reviewer", report({ result: "CLEAN", sha: s.h1 }), s.h1);
    assert.match(s.stop("qa", report({ result, evidence: `\n${line}`, sha: s.h1 }), s.h1).out, result === "PASS" ? new RegExp(`no verdict: R3's report says that ${key} could not run\\. Run the check again under a new run\\.$`) : /no verdict: R3's report says RESULT INCOMPLETE: a check that could not run\. Run the check again under a new run\.$/);
    checksPass(s, s.h1);
    assert.match(mergeCheck(s, s.h1, "no"), /never recorded: qa-pass/);
    s.stop("qa", report({ result: "PASS", sha: s.h1 }), s.h1);
    assert.equal(mergeCheck(s, s.h1, "ok"), MERGES);
  }
});

test("T1628 gap 4: an INCOMPLETE QA report keeps its findings, and one with no such line is told the form", () => {
  const s = setup(), qa = s.stop("qa", report({ result: "INCOMPLETE", findings: MEDIUM, evidence: "\n- dark-mode could not run", sha: s.h1 }), s.h1);
  assert.match(qa.out, /recorded from its report: findings F-T1-1 \(medium\) · no verdict: .*RESULT INCOMPLETE/);
  assert.equal(readReport(report({ result: "INCOMPLETE", evidence: "\n- The iPad check could not run", sha: s.h1 })).problem, 'RESULT is INCOMPLETE, but EVIDENCE has no line "- <key> could not run" that names the check');
  s.stop("qa", report({ result: "PASS", evidence: "\n- Before the repair the tool could not run, and now it runs", sha: s.h1 }), s.h1);
  assert.equal(s.table("ledger").at(-1).kind, "qa-pass", "a sentence is not the form");
});
