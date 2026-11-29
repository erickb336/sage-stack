import "./test-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { agentCommandProblem, createPushPolicy, programsRun } from "../packages/sage-core/index.mjs";

const IDENTITY = { email: "12345+someone@users.noreply.github.com", name: "Some One" };
const MACHINE = "someone@build-host.local";
const fakeGh = (args) => (args.at(-1) === ".default_branch" ? "main\n" : undefined);
const policy = createPushPolicy({ readGh: fakeGh });
const identity = () => IDENTITY;

function repository(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "sage-push-authors-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const home = join(dir, "home"), repo = join(dir, "repo");
  mkdirSync(home);
  const env = { ...process.env, HOME: home, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  const git = (args, who = MACHINE) => {
    const r = spawnSync("git", ["-C", repo, "-c", "user.name=t", "-c", `user.email=${who}`, ...args], { encoding: "utf8", env });
    assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const commit = (file, who) => {
    writeFileSync(join(repo, file), `${file}\n`);
    git(["add", file], who);
    git(["commit", "-q", "-m", file], who);
    return git(["rev-parse", "HEAD"]);
  };
  mkdirSync(repo);
  git(["init", "-q", "-b", "main"]);
  git(["remote", "add", "origin", "https://github.com/acme/project.git"]);
  const base = commit("base.txt", IDENTITY.email);
  git(["update-ref", "refs/remotes/origin/main", base]);
  git(["checkout", "-q", "-b", "sage/t9-push"]);
  const authors = () => git(["log", "--format=%ae %ce", "refs/heads/sage/t9-push", "--not", "--remotes=origin"]).split("\n").filter(Boolean);
  return { repo, env, git, commit, base, authors };
}

const PUSH = (repo) => `git -C ${repo} push -u origin sage/t9-push`;

test("T1214: a push that sends a commit with another email is refused and names each commit; nothing is checked without commit_email", (t) => {
  const r = repository(t);
  const first = r.commit("a.txt"), second = r.commit("b.txt", IDENTITY.email), third = r.commit("c.txt");
  const said = policy.pushProblem(PUSH(r.repo), r.repo, { identity });
  assert.match(said ?? "passed", /^this push sends 2 commits on sage\/t9-push whose email is not the project's no-reply identity 12345\+someone@users\.noreply\.github\.com \(the logbook setting commit_email\): /);
  assert.ok(said.includes(`${third.slice(0, 7)} (author and committer ${MACHINE})`) && said.includes(`${first.slice(0, 7)} (author and committer ${MACHINE})`), said);
  assert.ok(!said.includes(second.slice(0, 7)), "a commit with the identity is not named");
  assert.match(said, /Nothing was sent\./);
  assert.equal(policy.pushProblem(PUSH(r.repo), r.repo, { identity: () => undefined }), undefined, "no commit_email: the check is off");
  assert.equal(policy.pushProblem(PUSH(r.repo), r.repo), undefined, "no identity reader: the check is off");
});

test("T1214: a branch delete, a branch with no new commits and an email in another letter case pass", (t) => {
  const r = repository(t);
  assert.equal(policy.pushProblem(PUSH(r.repo), r.repo, { identity }), undefined, "no new commits");
  r.commit("a.txt", IDENTITY.email.toUpperCase());
  assert.equal(policy.pushProblem(PUSH(r.repo), r.repo, { identity }), undefined, "the email in capitals is the same email");
  r.commit("b.txt");
  assert.equal(policy.pushProblem(`git -C ${r.repo} push --delete origin sage/t9-push`, r.repo, { identity }), undefined, "a delete sends no commits");
  r.git(["update-ref", "refs/remotes/origin/sage/t9-push", "HEAD"]);
  assert.equal(policy.pushProblem(PUSH(r.repo), r.repo, { identity }), undefined, "the remote holds every commit");
});

test("T1214: the rewrite line of a straight line of new commits sets the project's identity on each commit, and the commit rule (E4) allows it", (t) => {
  const r = repository(t);
  r.commit("a.txt");
  r.commit("b.txt", IDENTITY.email);
  r.commit("c.txt");
  const said = policy.pushProblem(PUSH(r.repo), r.repo, { identity });
  const line = /Rewrite the new commits with that identity, then push again: (git .*)$/.exec(said ?? "")?.[1];
  assert.equal(line, `git -C ${r.repo} -c user.name='Some One' -c user.email=${IDENTITY.email} rebase --exec 'git commit --amend --no-edit --reset-author' ${r.base} sage/t9-push`, said);
  assert.equal(agentCommandProblem(line, r.repo, process.env.PATH, { identity }), undefined, "E4 reads the -c words of the line and allows it");
  const [run] = programsRun(line, r.repo);
  const done = spawnSync("git", run.args, { encoding: "utf8", env: r.env });
  assert.equal(done.status, 0, done.stderr);
  assert.deepEqual(r.authors(), Array(3).fill(`${IDENTITY.email} ${IDENTITY.email}`), "the -c identity reaches the commit that --exec runs");
  assert.equal(r.git(["rev-parse", "HEAD~3"]), r.base, "only the new commits changed");
  assert.equal(policy.pushProblem(PUSH(r.repo), r.repo, { identity }), undefined, "the same push passes after the rewrite");
});

test("T1214: new commits that hold a merge commit get no rewrite line, because a rebase would also rewrite main's commits", (t) => {
  const r = repository(t);
  r.commit("a.txt");
  r.git(["checkout", "-q", "main"]);
  const later = r.commit("main.txt");
  r.git(["checkout", "-q", "sage/t9-push"]);
  r.git(["merge", "-q", "--no-ff", "-m", "merge main", "main"]);
  const said = policy.pushProblem(PUSH(r.repo), r.repo, { identity });
  assert.match(said ?? "passed", /^this push sends 3 commits on sage\/t9-push whose email is not/, "the branch's commit, main's commit (not on the remote) and the merge");
  assert.match(said, /not one straight line .* so there is no rewrite line: a rebase would also rewrite main's commits\. Report this to the chief\.$/);
  assert.doesNotMatch(said, /rebase --exec/);
  r.git(["update-ref", "refs/remotes/origin/main", later]);
  assert.match(policy.pushProblem(PUSH(r.repo), r.repo, { identity }) ?? "passed", /^this push sends 2 commits .*no rewrite line/, "main's commit on the remote is not new; the merge still is");
});

test("T1214: more than 1,000 new commits are refused, and the user pushes them", (t) => {
  const r = repository(t);
  const stream = Array.from({ length: 1001 }, (_, i) => `commit refs/heads/sage/t9-push\ncommitter t <${IDENTITY.email}> ${1_700_000_000 + i} +0000\ndata 2\nc\n${i === 0 ? `from ${r.base}\n` : ""}\n`).join("");
  const imported = spawnSync("git", ["-C", r.repo, "fast-import", "--quiet", "--force"], { input: stream, encoding: "utf8", env: r.env });
  assert.equal(imported.status, 0, imported.stderr);
  assert.match(policy.pushProblem(PUSH(r.repo), r.repo, { identity }) ?? "passed", /^this push sends more than 1,000 new commits on sage\/t9-push, so the hook does not check their emails, and it refuses the push\. If origin may hold some of them already, run git -C \S+ fetch origin first: a commit that this checkout has not fetched counts as new\. Otherwise the user pushes it\.$/);
});

test("T1214: a commit on the remote that the checkout has not fetched counts as new, so the refusal says to fetch first; after the fetch the push passes", (t) => {
  const r = repository(t);
  const theirs = r.commit("theirs.txt");
  r.git(["update-ref", "refs/remotes/origin/sage/t9-push", r.base]);
  const said = policy.pushProblem(PUSH(r.repo), r.repo, { identity });
  assert.match(said ?? "passed", new RegExp(`: ${theirs.slice(0, 7)} \\(author and committer ${MACHINE}\\)\\. Nothing was sent\\. If origin may hold some of them already, run git -C ${r.repo} fetch origin first: a commit that this checkout has not fetched counts as new\\.`));
  r.git(["update-ref", "refs/remotes/origin/sage/t9-push", theirs]);
  assert.equal(policy.pushProblem(PUSH(r.repo), r.repo, { identity }), undefined, "the fetch shows that the remote holds the commit, so it is not new");
});

test("T1214: a branch that git cannot list refuses the push and names the branch", (t) => {
  const r = repository(t);
  assert.match(policy.pushProblem(`git -C ${r.repo} push origin sage/t9-gone`, r.repo, { identity }) ?? "passed", /^the hook cannot read the new commits of sage\/t9-gone .*refuses the push/);
});
