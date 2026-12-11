import "./test-env.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildBoardModel, taskWord } from "../packages/sage-core/index.mjs";
import { boardOverview } from "../packages/sage-core/board-overview.mjs";
import { keepReport, mergeAnswer } from "../plugins/sage/skills/sage/sage.mjs";
import { backed } from "./verdict-backing.mjs";

const TOOL = fileURLToPath(new URL("../plugins/sage/skills/sage/sage.mjs", import.meta.url));
const CASES = process.env.APPROVAL_WAIT_LOG;
const READS = /^(?:pulls\/\d+\/reviews|activity\?|collaborators\/)/;
let w;

before(() => {
  const dir = mkdtempSync(join(tmpdir(), "sage-approval-"));
  const project = join(dir, "project"), answers = join(dir, "gh.json"), log = join(dir, "gh.log");
  execFileSync("git", ["init", "-q", "-b", "main", project]);
  const git = (...args) => execFileSync("git", ["-C", project, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { encoding: "utf8" }).trim();
  writeFileSync(join(project, "a.txt"), "base\n");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  git("update-ref", "refs/remotes/origin/main", "main");
  git("checkout", "-q", "-b", "sage/t1");
  writeFileSync(join(project, "a.txt"), "change\n");
  git("commit", "-q", "-am", "change");
  const head = git("rev-parse", "HEAD"), old = git("rev-parse", "HEAD~1");
  const env = { ...process.env, HOME: join(dir, "home"), SAGE_HOME: join(dir, "sage"), SAGE_TEST_GH: answers };
  const run = (...args) => spawnSync(process.execPath, [TOOL, ...args, "--project", project], { encoding: "utf8", env, timeout: 60_000 });
  const cli = (...args) => {
    const r = run(...args);
    if (r.status) throw Error(`sage ${args.join(" ")} failed: ${r.stderr}`);
    return r.stdout.trim();
  };
  const ok = (...args) => cli(...backed(args, { cli, keep: (fields) => keepReport(project, fields, env) }));
  cli("init");
  ok("task", "add", "--name", "t", "--priority", "P2", "--title", "t", "--size", "small");
  ok("task", "T1", "set", "branch=sage/t1", "pr=41");
  for (const state of ["briefed", "building", "reviewing"]) ok("task", "T1", "set", `state=${state}`);
  for (const kind of ["checks-pass", "review-clean", "qa-pass"]) ok("verdict", "T1", "--sha", head, "--kind", kind, "--cycle", "1", "--pr", "41");
  const github = (more = {}) => {
    writeFileSync(log, "");
    writeFileSync(answers, JSON.stringify({ log, ref: "sage/t1", author: "alice", committer: "alice", activity: [{ after: head, actor: "alice" }], permissions: { carol: "write", dave: "read", alice: "admin" }, ...more }));
  };
  const check = (name, more) => {
    github(more);
    const r = run("merge-check", "--sha", head, "--pr", "41");
    const said = (r.status ? r.stderr : r.stdout).trim();
    if (CASES) appendFileSync(CASES, `## ${name}\n$ sage merge-check --sha ${head} --pr 41\nexit ${r.status}\n${said}\n\n`);
    return { passed: r.status === 0, said, reads: readFileSync(log, "utf8").split("\n").filter(Boolean) };
  };
  w = { dir, project, env, head, old, cli, check, github };
});
after(() => rmSync(w.dir, { recursive: true, force: true }));

const approval = (login, commit, state = "APPROVED") => ({ login, state, commit });
const turnOn = () => assert.match(w.cli("config", "team_review=yes"), / team_review=yes$/);
const turnOff = () => assert.doesNotMatch(w.cli("config", "team_review=no"), /team_review/);

test("T1421: with team_review off, the merge check prints and decides as before, and reads no approval from GitHub", () => {
  const { passed, said, reads } = w.check("key off: no GitHub read of approvals", { reviews: [] });
  assert.equal(passed, true);
  assert.equal(said, "T1 may merge: 1 clean cycle on this SHA");
  assert.deepEqual(reads.filter((path) => READS.test(path)), [], "no read of reviews, pushes or permissions");
  assert.ok(reads.length > 0, "the other GitHub reads of the merge check still run, as before");
});

test("T1421: the config key takes yes or no only, and it is a key of the project's own logbook", () => {
  const r = spawnSync(process.execPath, [TOOL, "config", "team_review=maybe", "--project", w.project], { encoding: "utf8", env: w.env });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /team_review is yes or no, not "maybe"\. Nothing changed\./);
});

test("T1421: with team_review on, an approval of the head by a teammate with write access passes, and the output names it", () => {
  turnOn();
  const { passed, said, reads } = w.check("approved on the head by a teammate with write access", { reviews: [approval("carol", w.head)] });
  assert.equal(passed, true, said);
  assert.equal(said, `T1 may merge: 1 clean cycle on this SHA; carol, with write access, approved head ${w.head.slice(0, 7)} on GitHub`);
  assert.ok(reads.includes("activity?ref=refs%2Fheads%2Fsage%2Ft1&per_page=100"), "the last push is read from the activity of the PR's own branch");
});

test("T1421: with no approval, the merge check waits for review and names the head and the person who pushed it", () => {
  turnOn();
  const { passed, said } = w.check("not approved", { reviews: [] });
  assert.equal(passed, false);
  assert.equal(said, `sage: waits for review: no approval on head ${w.head.slice(0, 7)} by someone other than alice. A teammate with write access approves PR 41 on GitHub; then check again.`);
});

test("T1421: an approval of an older head does not count", () => {
  turnOn();
  const { passed, said } = w.check("approval on an old head", { reviews: [approval("carol", w.old)] });
  assert.equal(passed, false);
  assert.match(said, new RegExp(`^sage: waits for review: no approval on head ${w.head.slice(0, 7)} by someone other than alice \\(not counted: carol approved an older head ${w.old.slice(0, 7)}\\)`));
});

test("T1421: the last person to push cannot approve, also when the commit names another author", () => {
  turnOn();
  const self = w.check("self-approval by the last pusher", { reviews: [approval("alice", w.head)] });
  assert.equal(self.passed, false);
  assert.match(self.said, /^sage: waits for review: no approval on head \w{7} by someone other than alice \(not counted: alice pushed or wrote the head\)/);
  const author = w.check("approval by the head commit's author, who did not push", { author: "bob", reviews: [approval("bob", w.head)], permissions: { bob: "write" } });
  assert.equal(author.passed, false);
  assert.match(author.said, /by someone other than alice or bob \(not counted: bob pushed or wrote the head\)/);
});

test("T1421: an approver without write access does not count, and a later request for changes takes an approval back", () => {
  turnOn();
  assert.match(w.check("approval by a reader", { reviews: [approval("dave", w.head)] }).said, /\(not counted: dave has read access, not write\)/);
  assert.equal(w.check("approval taken back", { reviews: [approval("carol", w.head), approval("carol", w.head, "CHANGES_REQUESTED")] }).passed, false);
  assert.equal(w.check("approval after a comment", { reviews: [approval("carol", w.head), approval("carol", w.head, "COMMENTED")] }).passed, true, "a comment does not take an approval back");
});

test("T1421: a failed or unclear GitHub read holds the merge with a line that says so; it never passes", () => {
  turnOn();
  for (const fail of ["pulls/41/reviews", "activity", "collaborators/carol"]) {
    const { passed, said } = w.check(`GitHub read failure (${fail})`, { fail, reviews: [approval("carol", w.head)] });
    assert.equal(passed, false, fail);
    assert.match(said, /^sage: the merge check could not read the approvals of PR 41 from GitHub \(.*\), so it holds the merge: it never merges without them\. Check that gh is logged in, then check again\.$/, fail);
  }
  const unknown = w.check("no push of the head in GitHub's activity", { activity: [{ after: w.old, actor: "alice" }], reviews: [approval("carol", w.head)] });
  assert.equal(unknown.passed, false);
  assert.match(unknown.said, /could not read the approvals of PR 41 from GitHub \(GitHub's activity of the branch sage\/t1 names no person who pushed \w{7}\)/);
  const bad = w.check("a review with no state", { reviews: [{ login: "carol", commit: w.head }] });
  assert.match(bad.said, /could not read the approvals of PR 41 from GitHub \(GitHub gave no list of the reviews of PR 41\)/);
});

test("T1421: autopilot's merge goes through the shared merge answer, which both hooks call, so a waiting pull request does not merge", () => {
  turnOn();
  w.github({ view: { headRefName: "sage/t1", isCrossRepository: false }, reviews: [] });
  const waiting = mergeAnswer(w.head, w.env, { pr: "41", project: w.project, session: "s1" });
  assert.equal(waiting.ok, false);
  assert.match(waiting.reason, /^waits for review: no approval on head/);
  w.github({ view: { headRefName: "sage/t1", isCrossRepository: false }, reviews: [approval("carol", w.head)] });
  assert.equal(mergeAnswer(w.head, w.env, { pr: "41", project: w.project, session: "s1" }).ok, true);
  turnOff();
});

const now = "2026-12-10T12:00:00Z", head = "c".repeat(40);
const board = (landing, autopilot = true) => buildBoardModel([{ id: "one", label: "one", diagnostics: [], config: {}, projects: [{ key: "one/sample-abcdef", name: "sample-abcdef", diagnostics: [],
  tables: { tasks: [{ id: "T1", title: "Sample", size: "small", risk: "", route: "build,code-review,qa", state: "verified", branch: "sage/t1", pr: "41", round: "0", keys: "" }],
    ledger: ["checks-pass", "review-clean", "qa-pass"].map((kind) => ({ task: "T1", pr: "41", sha: head, kind, cycle: "1", at: now })) },
  observations: { version: 1, records: [{ id: "O1", task: "T1", kind: "mode", source: "sample recorder", basis: "observed", observedAt: now, recordedAt: now, data: { autopilot } }] } }] }], { now, landing });

test("T1421: the board shows a waits-for-review row, not a question for you, when the merge check waits for a teammate's approval", () => {
  const card = board(() => ({ ok: false, review: true, scope: "all", reason: "waits for review: sample" })).tasks[0];
  assert.deepEqual(card.reasons, [], "nothing for the owner to do");
  assert.deepEqual(card.problems, [], "nothing for the chief to repair");
  assert.deepEqual(taskWord(card), { word: "waiting", reason: "Waits for review: clean on ccccccc, and a teammate approves PR 41 on GitHub. Nothing for you to do now." });
  assert.equal(card.loop.now.text, "Waits for review: clean on ccccccc, and a teammate approves PR 41 on GitHub. Nothing for you to do now.");
  const row = boardOverview(board(() => ({ ok: false, review: true, scope: "all", reason: "waits for review: sample" }))).tasks.find((task) => task.id === "T1");
  assert.deepEqual([row.row, row.says, row.needsYou, row.why], ["waits", "waits for review", false, card.loop.now.text], "the row waits, says why, and does not ask the owner");
  const off = board(() => ({ ok: false, review: true, scope: "all", reason: "waits for review: sample" }), false).tasks[0];
  assert.deepEqual([off.reasons, taskWord(off).word], [[], "waiting"], "with autopilot off, the owner merges only after the approval, so the row still waits");
  const ready = board(() => ({ ok: true, scope: "all", reason: "" })).tasks[0];
  assert.deepEqual([taskWord(ready).word, ready.loop.now.text], ["in progress", "Verified. Autopilot merges PR 41."], "a pull request that does not wait is ready to merge, as before");
  const refused = board(() => ({ ok: false, scope: "all", reason: "T1 refused." })).tasks[0];
  assert.equal(refused.problems[0]?.kind, "merge-refused", "a refusal that is not a review wait stays the chief's repair");
});
