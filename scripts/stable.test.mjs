import { gitEnv, tempDir } from "./test-env.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { stableMove, stableTarget } from "../packages/sage-core/stable.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TOOL = join(ROOT, "plugins/sage/skills/sage/sage.mjs");
const SPY = fileURLToPath(new URL("kill-spy.mjs", import.meta.url));
const URL_OF_ORIGIN = "https://github.com/acme/widget.git";
const KINDS = ["checks-pass", "review-clean", "qa-pass"];
const json = (path) => JSON.parse(readFileSync(join(ROOT, path), "utf8"));

const sha = (n) => String(n).padStart(40, "c");
const commit = (n) => ({ sha: sha(n) });
const reverting = (n, of) => ({ ...commit(n), reverts: [sha(of)] });
const passed = (...ns) => (s) => (ns.map(sha).includes(s) ? "pass" : "pending");
const held = (...ns) => (s) => ({ pr: 1, why: ns.map(sha).includes(s) ? "not reviewed clean" : null });
const target = (commits, review, ci) => {
  const r = stableTarget(commits, review, ci);
  return r.sha === null ? null : commits.findIndex((c) => c.sha === r.sha) + 1;
};

test("T1429: stable's target is the newest commit whose changes are all reviewed clean, with CI passed on main", () => {
  const three = [commit(1), commit(2), commit(3)];
  assert.equal(target(three, held(), passed(1, 2, 3)), 3, "every change reviewed clean, CI passed: the tip");
  assert.equal(target([], held(), passed()), null, "nothing after stable: stable stays");
  assert.equal(target(three, held(2), passed(1, 2, 3)), 1, "a change that is not reviewed clean holds stable before it");
  assert.equal(target(three, held(), passed(1, 2)), 2, "CI pending on the tip: the newest commit with CI passed");
  assert.equal(target(three, held(), (s) => (s === sha(3) ? "fail" : s === sha(1) ? "pass" : "none")), 1, "CI failed or never ran: stable does not pass it");
  assert.equal(target(three, held(), () => "unknown"), null, "CI unreadable: stable stays");
});

test("T1429: a reverted change counts only with its revert at or before the target (no revert after the target)", () => {
  const ci = passed(1, 2, 3, 4);
  assert.equal(target([commit(1), commit(2), commit(3), reverting(4, 2)], held(), passed(1, 2, 3)), 1,
    "the revert of change 2 is after the newest CI pass: stable stays before change 2, although change 2 was reviewed clean");
  assert.equal(target([commit(1), commit(2), commit(3), reverting(4, 2)], held(2), ci), 4, "the revert is at the target: the unreviewed change 2 is out of the code, so stable passes it");
  assert.equal(target([commit(1), commit(2), reverting(3, 2), commit(4)], held(2), passed(3, 4)), 4, "the revert is before the target");
  assert.equal(target([commit(1), commit(2), reverting(3, 2)], held(2, 3), ci), 1, "an unreviewed revert holds stable too");
});

test("T1429: a revert that is itself reverted puts the change back, so the change must be reviewed clean again", () => {
  const ci = passed(1, 2, 3, 4);
  assert.equal(target([commit(1), reverting(2, 1), reverting(3, 2)], held(1), ci), null, "change 1 is live again at change 3: stable stays before it");
  assert.equal(target([commit(1), reverting(2, 1), reverting(3, 2), reverting(4, 3)], held(1), ci), 4, "a third revert takes change 1 out again");
});

function world(t, { on = true } = {}) {
  const base = tempDir("sage-stable-", t);
  const answers = join(base, "gh.json"), said = { repo: "acme/widget", pulls: {}, checks: {} };
  const gh = (more = {}) => writeFileSync(answers, JSON.stringify(Object.assign(said, more)));
  gh();
  const env = { ...process.env, SAGE_HOME: join(base, "sage"), HOME: join(base, "home"), NODE_OPTIONS: `--import=${JSON.stringify(SPY)}`, SAGE_TEST_KILLS: join(base, "kills"), SAGE_TEST_PIDS: "{}", SAGE_TEST_GH: answers };
  mkdirSync(env.HOME);
  const gitEnv = { ...env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const git = (cwd, ...args) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", env: gitEnv, stdio: ["ignore", "pipe", "pipe"] }).trim();
  const origin = join(base, "origin.git"), project = join(base, "project");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin], { env: gitEnv });
  execFileSync("git", ["init", "-q", "-b", "main", project], { env: gitEnv });
  git(project, "remote", "add", "origin", URL_OF_ORIGIN);
  git(project, "config", `url.${origin}.insteadOf`, URL_OF_ORIGIN);
  const run = (...args) => spawnSync("node", [TOOL, ...args, "--project", project], { cwd: project, env, encoding: "utf8", timeout: 60_000 });
  const ok = (...args) => { const r = run(...args); assert.equal(r.status, 0, `${args.join(" ")}: ${r.stderr}`); return r.stdout; };
  const passes = (at) => { said.checks[at] = [{ status: "completed", conclusion: "success" }]; gh(); return at; };
  const land = (message, files, to = project) => {
    for (const [name, text] of Object.entries(files)) text === null ? rmSync(join(to, name)) : writeFileSync(join(to, name), text);
    git(to, "add", "-A");
    git(to, "commit", "-q", "-m", message);
    git(to, "push", "-q", "origin", "main");
    return passes(git(to, "rev-parse", "HEAD"));
  };
  const branch = (n, files = { [`f${n}.txt`]: String(n) }) => {
    git(project, "switch", "-q", "-c", `work-${n}`, "main");
    for (const [name, text] of Object.entries(files)) writeFileSync(join(project, name), text);
    git(project, "add", "-A");
    git(project, "commit", "-q", "-m", `work of ${n}`);
    const head = git(project, "rev-parse", "HEAD");
    git(project, "switch", "-q", "main");
    return head;
  };
  const link = (main, pr, head) => { said.pulls[main] = [{ number: pr, merged: "2026-12-01T00:00:00Z", base: "main", head, merge: main }]; gh(); };
  const squash = (pr, head, subject = `change ${pr} (#${pr})`) => {
    git(project, "merge", "-q", "--squash", head);
    const main = land(subject, {});
    link(main, pr, head);
    return main;
  };
  const task = (more = []) => {
    ok("task", "add", "--name", tname(), "--title", "a change", "--size", "small", "--priority", "P2", ...more);
    return `T${readFileSync(join(ok("logbook").trim(), "tasks.tsv"), "utf8").trim().split("\n").length - 1}`;
  };
  const clean = (id, head, pr, kinds = KINDS, cycle = 1) => appendFileSync(join(ok("logbook").trim(), "ledger.tsv"), kinds.map((kind) => `${id}\t${pr}\t${head}\t${kind}\t${cycle}\t\t2026-12-01T00:00:00Z\n`).join(""));
  const setRow = (id, values) => {
    const file = join(ok("logbook").trim(), "tasks.tsv");
    const [top, ...rows] = readFileSync(file, "utf8").split("\n"), cols = top.split("\t");
    writeFileSync(file, [top, ...rows.map((row) => (row.startsWith(`${id}\t`) ? row.split("\t").map((v, i) => values[cols[i]] ?? v).join("\t") : row))].join("\n"));
  };
  const reviewedPr = (n) => { const id = task(), head = branch(n); clean(id, head, n); return squash(n, head); };
  const start = land("start", { "start.txt": "0" });
  git(project, "push", "-q", "origin", "main:stable");
  ok("init");
  if (on) ok("config", "stable=yes");
  const remoteStable = () => git(origin, "rev-parse", "refs/heads/stable");
  const waits = (out) => out.split("\n").filter((l) => l.startsWith("waits:"));
  return { base, project, origin, git, run, ok, land, passes, branch, link, squash, task, clean, setRow, reviewedPr, gh, said, start, remoteStable, waits };
}

test("T1429 (F-T1429-71): a verified task that takes state=merged pr=<n> in one command does not make stable pass that hand-merged pull request", (t) => {
  const w = world(t);
  const t1 = w.task(), h1 = w.branch(1);
  w.ok("task", t1, "set", "pr=1");
  w.clean(t1, h1, 1);
  w.setRow(t1, { state: "verified" });
  const h7 = w.branch(7), hand = w.squash(7, h7), record = ["task", t1, "set", "state=merged", "pr=7"];
  w.gh({ landed: { 7: { ref: "work-7", state: "closed", merged: "2026-12-01T00:00:00Z", by: "sample-owner", commit: hand, head: h7, main: "main" } } });
  assert.match(w.run(...record).stderr, /PR 7 comes from the branch work-7, which is not a branch of T1\. Check the number\. If it is right, say why: /);
  const set = w.run(...record, "--why", "it brought the change in");
  assert.equal(set.status, 0, `the bookkeeping command itself passes: ${set.stderr}`);
  const view = w.ok("stable");
  assert.match(view, new RegExp(`^target: stable stays at ${w.start.slice(0, 7)}$`, "m"), "stable does not pass PR 7");
  assert.match(w.waits(view)[0], new RegExp(`^waits: ${hand.slice(0, 7)} PR 7: PR 7 merged its head [0-9a-f]{7}, which is not reviewed clean: `));
});

test("T1429: a hand-merged pull request with a forged task record never passes: GitHub's head has no clean cycles or checks-pass, whatever the task rows say", (t) => {
  const w = world(t);
  const t1 = w.task(), reviewed = w.branch(8);
  w.ok("task", t1, "set", "pr=8");
  w.clean(t1, reviewed, 8);
  w.git(w.project, "switch", "-q", "work-8");
  writeFileSync(join(w.project, "late.txt"), "a change after the reviews");
  w.git(w.project, "add", "-A");
  w.git(w.project, "commit", "-q", "-m", "a change after the reviews");
  const moved = w.git(w.project, "rev-parse", "HEAD");
  w.git(w.project, "switch", "-q", "main");
  const merged = w.squash(8, moved);
  w.setRow(t1, { state: "merged", pr: "8" });
  const view = w.ok("stable");
  assert.match(view, new RegExp(`^target: stable stays at ${w.start.slice(0, 7)}$`, "m"), "the task row says merged on PR 8, but PR 8's head at the merge has no verdicts");
  assert.match(w.waits(view)[0], new RegExp(`^waits: ${merged.slice(0, 7)} PR 8: PR 8 merged its head ${moved.slice(0, 7)}, which is not reviewed clean: .*0 of 1 clean cycles on this SHA.*checks-pass`));

  w.link(merged, 8, reviewed);
  assert.match(w.ok("stable"), new RegExp(`^target ${merged}: 1 commit forward`, "m"), "the same commit passes when GitHub's head is the reviewed one");
});

test("T1429: when GitHub cannot answer, stable stays, and the waits line names the commit and the next action", (t) => {
  const w = world(t);
  const c1 = w.reviewedPr(1), c2 = w.land("a direct commit", { "d.txt": "d" }), c3 = w.land("says it is a pull request (#5)", { "e.txt": "e" });
  w.setRow(w.task(), { state: "merged", pr: "5" });
  const view = w.ok("stable");
  assert.match(view, new RegExp(`^target ${c1}: 1 commit forward`, "m"));
  const none = "GitHub links it to no pull request merged into main, so sage never reviewed it. Next: tell the owner, who reverts it in a reviewed pull request or moves stable past it by hand (docs/guide/how-it-works.md, Move stable by hand)";
  assert.deepEqual(w.waits(view), [`waits: ${c2.slice(0, 7)}: ${none}`, `waits: ${c3.slice(0, 7)}: ${none}`], "a commit with no pull request, also one whose subject names the pull request of a merged task");

  for (const [more, said] of [[{ fail: "commits/" }, "fake gh: commits/ failed"], [{ fail: "commits/", failText: "gh: API rate limit exceeded for user ID 1." }, "gh: API rate limit exceeded for user ID 1."]]) {
    w.gh(more);
    const out = w.ok("stable");
    assert.match(out, new RegExp(`^target: stable stays at ${w.start.slice(0, 7)}$`, "m"));
    assert.equal(w.waits(out)[0], `waits: ${c1.slice(0, 7)}: gh could not read from GitHub which pull request it came from (gh api repos/acme/widget/commits/${c1}/pulls failed: ${said}). Next: check gh auth status and the network, wait for a rate limit to pass, then run sage stable again`);
    assert.equal(w.waits(out)[1], `waits: ${c2.slice(0, 7)}: not read: gh failed on an earlier commit`, "one failed call, not one for each commit");
  }
  w.gh({ fail: undefined, failText: undefined });
  w.git(w.project, "remote", "set-url", "origin", w.origin);
  const local = w.run("stable");
  assert.equal(local.status, 1);
  assert.match(local.stderr, /origin of .* is not a GitHub repository \(https:\/\/github\.com\/<owner>\/<name>\), so GitHub cannot say which pull request each commit of main came from, and stable stays\. Nothing changed\./);
});

test("T1429: the stable rule asks GitHub about origin's repository, not gh's default one", (t) => {
  const w = world(t);
  const c1 = w.reviewedPr(1);
  w.gh({ onlyRepo: true });
  assert.match(w.ok("stable"), new RegExp(`^target ${c1}: 1 commit forward`, "m"), "gh answers only for repos/acme/widget");
});

test("T1429 (F-T1429-69): with the setting off, sage stable says so and reads nothing, stable move is refused, and the setting turns it on", (t) => {
  const w = world(t, { on: false });
  const log = join(w.base, "gh.log");
  w.gh({ log });
  writeFileSync(log, "");
  w.git(w.project, "config", "--unset", `url.${w.origin}.insteadOf`);
  w.git(w.project, "config", `url.${join(w.base, "no-such-origin.git")}.insteadOf`, URL_OF_ORIGIN);
  const off = "the stable rule is off for this project, so sage moves no stable branch, and the hook leaves pushes to it alone. The owner turns it on with sage config stable=yes.";
  assert.equal(w.ok("stable"), `Nothing to do: ${off}\n`, "no refusal, no fetch, no target to move");
  const move = w.run("stable", "move", "--sha", w.start);
  assert.equal(move.status, 1);
  assert.equal(move.stderr.trim(), `sage: ${off} Nothing changed.`);
  assert.equal(readFileSync(log, "utf8"), "", "no gh call");
  assert.match(w.ok("config", "stable=yes"), / stable=yes$/m);
  assert.match(w.run("stable").stderr, /git fetch of main and stable from origin failed/, "on: the read fetches");
  assert.doesNotMatch(w.ok("config", "stable=no"), /stable=/);
  assert.match(w.run("config", "stable=maybe").stderr, /stable is yes or no, not "maybe"/);
});

test("T1429: with the setting on, a commit whose pull request head has the full clean cycles and checks-pass passes; a missing cycle or an open medium finding holds it", (t) => {
  const w = world(t);
  const t1 = w.task(["--risk", "auth"]), h1 = w.branch(1);
  const kinds = ["checks-pass", "review-clean", "security-clean", "qa-pass"];
  w.clean(t1, h1, 1, kinds, 1);
  const c1 = w.squash(1, h1);
  const one = w.ok("stable");
  assert.match(one, new RegExp(`^target: stable stays at ${w.start.slice(0, 7)}$`, "m"), "a task with a risk flag needs 2 clean cycles, as the merge check");
  assert.match(w.waits(one)[0], /: T1: 1 of 2 clean cycles on this SHA/);
  w.clean(t1, h1, 1, kinds.slice(1), 2);
  assert.match(w.ok("stable"), new RegExp(`^target ${c1}: 1 commit forward\\. The chief moves it with: sage stable move --sha ${c1}$`, "m"));
  w.ok("finding", "add", t1, "--source", "checks", "--severity", "medium", "--summary", "a late problem");
  assert.match(w.waits(w.ok("stable"))[0], /T1 has open findings: F-T1-1/, "an open medium finding of its task holds stable, as it holds a merge");
});

test("T1429 (F-T1429-72): sage stable fetches first, so a merge pushed from another clone shows at once", (t) => {
  const w = world(t);
  const t1 = w.task(), h1 = w.branch(1);
  w.clean(t1, h1, 1);
  const other = join(w.base, "other");
  w.git(w.base, "clone", "-q", w.origin, other);
  const late = w.land("change 1 (#1)", { "f1.txt": "1" }, other);
  w.link(late, 1, h1);
  const view = w.ok("stable");
  assert.match(view, new RegExp(`^stable ${w.start.slice(0, 7)} · main ${late.slice(0, 7)} · 1 commit on main after stable, fetched from origin now$`, "m"));
  assert.match(view, new RegExp(`^target ${late}: 1 commit forward`, "m"));
});

test("T1429: a commit that names a revert counts as one only when its change is the exact reverse of the named commit", (t) => {
  const revertWorld = () => {
    const w = world(t);
    w.task();
    return { ...w, feature: w.squash(1, w.branch(1, { "a.txt": "one\ntwo\n", "b.txt": "b\n" })) };
  };
  const reviewed = (w, head, message) => { w.clean(w.task(), head, 2); return w.squash(2, head, message); };
  const stays = (w) => new RegExp(`^target: stable stays at ${w.start.slice(0, 7)}$[^]*^waits: ${w.feature.slice(0, 7)} PR 1: PR 1 merged its head`, "m");

  const mixed = revertWorld();
  reviewed(mixed, mixed.branch(2, { "c.txt": "c\n" }), `other work (#2)\n\n* Revert "a feature"\n\nThis reverts commit ${mixed.feature}.`);
  assert.match(mixed.ok("stable"), stays(mixed), "the revert text of a squash whose change keeps the feature: stable stays before the feature");

  const part = revertWorld();
  part.git(part.project, "switch", "-q", "-c", "work-part", "main");
  part.git(part.project, "rm", "-q", "a.txt");
  part.git(part.project, "commit", "-q", "-m", "drop a");
  const partHead = part.git(part.project, "rev-parse", "HEAD");
  part.git(part.project, "switch", "-q", "main");
  reviewed(part, partHead, `revert part of the feature (#2)\n\nThis reverts commit ${part.feature}.\nKeeps the new option.`);
  assert.match(part.ok("stable"), stays(part), "a partial revert: stable stays before the feature");

  const full = revertWorld();
  full.git(full.project, "switch", "-q", "-c", "work-revert", "main");
  full.git(full.project, "revert", "--no-edit", full.feature);
  const revertHead = full.git(full.project, "rev-parse", "HEAD");
  full.git(full.project, "switch", "-q", "main");
  const reverted = reviewed(full, revertHead, `Revert the feature (#2)\n\nThis reverts commit ${full.feature}.`);
  assert.match(full.ok("stable"), new RegExp(`^target ${reverted}: 2 commits forward`, "m"), "a full, reviewed revert takes the feature out, so stable passes both");
});

test("T1429: sage stable reads a long range of main after stable, with long commit messages, and asks GitHub only about the commits that it shows", (t) => {
  const w = world(t);
  const count = 600, body = "x".repeat(2000);
  const stream = [];
  for (let n = 1; n <= count; n++) {
    const message = `change ${n} (#${n})\n\n${body}\n`;
    stream.push(`commit refs/heads/main\ncommitter t <t@example.com> ${1_700_000_000 + n} +0000\ndata ${Buffer.byteLength(message)}\n${message}${n === 1 ? "from refs/heads/main^0\n" : ""}\n`);
  }
  execFileSync("git", ["-C", w.project, "fast-import", "--quiet"], { input: stream.join(""), stdio: ["pipe", "ignore", "pipe"] });
  w.git(w.project, "push", "-q", "origin", "main");
  const log = join(w.base, "gh.log");
  w.gh({ log });
  const view = w.ok("stable");
  assert.match(view, new RegExp(`· ${count} commits on main after stable`));
  assert.match(view, /^waits: and 590 more commits$/m);
  assert.equal(readFileSync(log, "utf8").split("\n").filter((l) => l.endsWith("/pulls")).length, 10, "one question for each commit that it shows");
});

test("T1429: sage stable prints the target; stable move moves a bare remote's stable forward with no force, and only to the target", (t) => {
  const w = world(t);
  const [c1, c2] = [1, 2].map(w.reviewedPr);
  const c3 = w.squash(3, w.branch(3));

  const view = w.ok("stable");
  assert.match(view, new RegExp(`^stable ${w.start.slice(0, 7)} · main ${c3.slice(0, 7)} · 3 commits on main after stable`));
  assert.match(view, new RegExp(`^target ${c2}: 2 commits forward\\. The chief moves it with: sage stable move --sha ${c2}$`, "m"));
  assert.match(view, new RegExp(`^waits: ${c3.slice(0, 7)} PR 3: PR 3 merged its head [0-9a-f]{7}, which is not reviewed clean:`, "m"));
  assert.equal(w.remoteStable(), w.start, "the read moves nothing");

  const wrong = w.run("stable", "move", "--sha", c1);
  assert.equal(wrong.status, 1);
  assert.match(wrong.stderr, new RegExp(`is not the target of the rule: the target is ${c2}`));
  assert.equal(w.run("stable", "move", "--sha", c3).status, 1, "past an unreviewed change");
  assert.match(w.run("stable", "move", "--sha", c2, "--force").stderr, /stable move takes no --force/);
  assert.equal(w.remoteStable(), w.start, "a refused move pushes nothing");

  w.gh({ checks: { ...w.said.checks, [c2]: [{ status: "in_progress", conclusion: null }] } });
  assert.match(w.run("stable", "move", "--sha", c2).stderr, new RegExp(`the target is ${c1}[^]*waits: ${c2.slice(0, 7)} PR 2: CI on main: pending`), "CI not passed on main yet");
  w.passes(c2);
  const moved = w.run("stable", "move", "--sha", c2);
  assert.equal(moved.status, 0, moved.stderr);
  assert.equal(w.remoteStable(), c2, "the bare remote's stable is at the target");
  assert.match(moved.stdout, new RegExp(`stable moved ${w.start.slice(0, 7)} → ${c2.slice(0, 7)}: 2 commits`));

  const back = w.run("stable", "move", "--sha", c1);
  assert.equal(back.status, 1, "a move back is refused");
  assert.match(back.stderr, new RegExp(`${c1.slice(0, 7)} is not the target: no commit after stable ${c2.slice(0, 7)} passes the rule yet`));
  const again = w.run("stable", "move", "--sha", c2);
  assert.equal(again.status, 0, "a move to the SHA that stable holds is done already");
  assert.match(again.stdout, new RegExp(`^stable is already at ${c2.slice(0, 7)}, the newest commit that the rule passes\\. Nothing changed\\.`));

  w.git(w.project, "switch", "-q", "-c", "side", w.start);
  writeFileSync(join(w.project, "side.txt"), "side");
  w.git(w.project, "add", ".");
  w.git(w.project, "commit", "-q", "-m", "a side commit (#9)");
  w.git(w.project, "push", "-q", "origin", "side");
  w.git(w.origin, "update-ref", "refs/heads/stable", w.git(w.project, "rev-parse", "HEAD"));
  const side = w.run("stable", "move", "--sha", c2);
  assert.equal(side.status, 1);
  assert.match(side.stderr, /is not in main's history, so it cannot move forward on main/);
});

test("T1429 (F-T1429-78): two reviewed pull requests that change the same lines both pass stable, by a squash or by a merge commit, and so does a docs-only page that a later pull request imports (T1652): each head is judged against the main that it merged into", (t) => {
  for (const how of ["squash", "merge commit"]) {
    const w = world(t);
    w.land("a shared file", { "shared.txt": "zero\n" });
    w.git(w.project, "push", "-q", "origin", "main:stable");
    const into = (pr, head) => {
      if (how === "squash") return w.squash(pr, head);
      w.git(w.project, "merge", "-q", "--no-ff", "-m", `Merge pull request #${pr}`, head);
      w.git(w.project, "push", "-q", "origin", "main");
      const main = w.passes(w.git(w.project, "rev-parse", "HEAD"));
      w.link(main, pr, head);
      return main;
    };
    const [t1, t2] = [w.task(), w.task()];
    const h1 = w.branch(1, { "shared.txt": "one\n" });
    w.clean(t1, h1, 1);
    const c1 = into(1, h1);
    w.branch(2, { "shared.txt": "two\n" });
    w.git(w.project, "switch", "-q", "work-2");
    w.git(w.project, "merge", "-q", "-X", "ours", "--no-edit", "main");
    const h2 = w.git(w.project, "rev-parse", "HEAD");
    w.git(w.project, "switch", "-q", "main");
    assert.equal(w.git(w.project, "show", `${c1}:shared.txt`), "one");
    assert.equal(w.git(w.project, "show", `${h2}:shared.txt`), "two", "PR 2 takes in main after PR 1 and keeps its own line");
    w.clean(t2, h2, 2);
    const c2 = into(2, h2);
    assert.match(w.ok("stable"), new RegExp(`^target ${c2}: 2 commits forward`, "m"), `${how}: PR 1's head conflicts with today's main after a squash, but not with the main that it merged into`);
    const t3 = w.task(), h3 = w.branch(3, { "README.md": "Always check the units.\n" });
    w.clean(t3, h3, 3, ["checks-pass"]);
    into(3, h3);
    const t4 = w.task(), h4 = w.branch(4, { "AGENTS.md": "@README.md\n" });
    w.clean(t4, h4, 4);
    const c4 = into(4, h4);
    assert.match(w.ok("stable"), new RegExp(`^target ${c4}: 4 commits forward`, "m"), `${how}: PR 3 was docs-only on the main before its merge`);
  }
});

test("T1429: CI on main that failed or has no check runs holds stable; gh that cannot read CI stops the read at its first answer", (t) => {
  const w = world(t);
  const [c1, c2, c3] = [1, 2, 3].map(w.reviewedPr);
  w.gh({ checks: { ...w.said.checks, [c2]: [], [c3]: [{ status: "completed", conclusion: "failure" }] } });
  const view = w.ok("stable");
  assert.match(view, new RegExp(`^target ${c1}: 1 commit forward`, "m"));
  assert.deepEqual(w.waits(view), [`waits: ${c2.slice(0, 7)} PR 2: no CI check ran on main for it`, `waits: ${c3.slice(0, 7)} PR 3: CI on main: fail`]);

  const log = join(w.base, "gh.log");
  writeFileSync(log, "");
  w.gh({ log, checks: { [c3]: [{ conclusion: "success" }], [c2]: [{ status: "completed", conclusion: "success" }] } });
  assert.match(w.ok("stable"), new RegExp(`^target: stable stays at ${w.start.slice(0, 7)}$`, "m"));
  assert.equal(readFileSync(log, "utf8").split("\n").filter((l) => l.includes("check-runs")).length, 1, "a check run with no status: one call");
});

test("T1429: stable move shows the remote's reason when origin rejects the push, and says already at when origin holds the SHA", (t) => {
  const w = world(t);
  const c1 = w.reviewedPr(1);
  const hook = join(w.origin, "hooks/pre-receive");
  writeFileSync(hook, "#!/bin/sh\necho 'stable is locked today' >&2\nexit 1\n", { mode: 0o755 });
  const refused = w.run("stable", "move", "--sha", c1);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /git push of [0-9a-f]{7} to stable failed \(\[remote rejected\] \(pre-receive hook declined\)\)/);
  assert.equal(w.remoteStable(), w.start);
  rmSync(hook);

  const raced = (to) => (args, input) => {
    if (args[0] === "push") w.git(w.origin, "update-ref", "refs/heads/stable", to);
    return execFileSync("git", ["-C", w.project, ...args], { encoding: "utf8", input, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"] });
  };
  const refuse = (text) => { throw new Error(text); };
  const gh = (args) => {
    const at = /commits\/([0-9a-f]{40})\//.exec(args[1])[1];
    if (!args[1].endsWith("/pulls")) return [{ status: "completed", conclusion: "success" }];
    return at === c1 ? [{ number: 1, merged: "x", base: "main", head: at, merge: at }] : [];
  };
  const move = (git) => stableMove({ git, gh, repo: "acme/widget", clean: () => ({ ok: true }), refuse, sha: c1 });
  assert.equal(move(raced(c1)), `stable on origin is already at ${c1.slice(0, 7)}: another move put it there after the fetch. Nothing changed.`);
  assert.equal(w.remoteStable(), c1);
  w.git(w.origin, "update-ref", "refs/heads/stable", w.start);
  const c2 = w.land("a direct commit", { "g.txt": "g" });
  assert.throws(() => move(raced(c2)), /git push of [0-9a-f]{7} to stable failed \(\[rejected\] \(non-fast-forward\)\)/, "origin's stable moved past the SHA after the fetch");
  assert.equal(w.remoteStable(), c2);
});

test("T1429: both plugin catalogs install sage from the stable branch of the repository", () => {
  const claude = json(".claude-plugin/marketplace.json").plugins.find((p) => p.name === "sage").source;
  const codex = json(".agents/plugins/marketplace.json").plugins.find((p) => p.name === "sage").source;
  assert.deepEqual(claude, { source: "git-subdir", url: "https://github.com/erickb336/sage-stack.git", path: "plugins/sage", ref: "stable" });
  assert.deepEqual(codex, { source: "git-subdir", url: "https://github.com/erickb336/sage-stack.git", path: "./plugins/sage-codex", ref: "stable" });
  assert.equal("version" in json("plugins/sage/.claude-plugin/plugin.json"), false, "no version: Claude Code tells each stable commit by its SHA");
});
