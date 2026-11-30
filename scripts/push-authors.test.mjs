import "./test-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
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
const lineOf = (said) => /Rewrite the new commits with that identity, then push again: (git .*)$/.exec(said ?? "")?.[1];
function bareRemote(r) {
  const bare = join(r.repo, "..", "bare.git");
  assert.equal(spawnSync("git", ["init", "-q", "--bare", "-b", "main", bare], { env: r.env }).status, 0);
  r.git(["config", `url.${bare}.insteadOf`, "https://github.com/acme/project.git"]);
  r.git(["push", "-q", "origin", "main"]);
}
function tagsSentByDryRunOf(r, line) {
  const [run, ...more] = programsRun(line, r.repo);
  assert.equal(more.length, 0, "the line is one git command");
  const at = run.args.indexOf("push") + 1;
  const done = spawnSync("git", [...run.args.slice(0, at), "--dry-run", "--porcelain", ...run.args.slice(at)], { encoding: "utf8", env: r.env });
  assert.equal(done.status, 0, done.stderr);
  return done.stdout.split("\n").filter((l) => l.includes("refs/tags/")).map((l) => l.split("\t")[1]);
}
function runLine(r, said) {
  const [run, ...more] = programsRun(lineOf(said), r.repo);
  assert.equal(more.length, 0, "the line is one git command");
  return spawnSync("git", run.args, { encoding: "utf8", env: r.env });
}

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
  const line = lineOf(said);
  assert.equal(line, `git -C ${r.repo} -c user.name='Some One' -c user.email=${IDENTITY.email} rebase --keep-empty --exec 'git commit --amend --no-edit --reset-author --allow-empty --allow-empty-message' ${r.base} sage/t9-push`, said);
  assert.ok(said.indexOf("fetch origin and push again") < said.indexOf("If the push is still refused") && said.indexOf("If the push is still refused") < said.indexOf(line), "first the fetch, then the line, in that order (F-T1214-18)");
  assert.match(said, /the rewrite line at the end is only for your own commits that a wrong local email made\. Never rewrite a commit by another person, because the line makes you its author: the user pushes such a commit, so report it: an agent tells the chief, and the chief tells the user\. Rewrite the new commits/, "the line is not for a commit by another person (F-T1214-4)");
  assert.doesNotMatch(said, /stays on/, "the push is of the checked-out branch, so no note about the checkout");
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
  assert.match(said, /fetch origin and push again\. .* If the push is still refused: the new commits are not one straight line .* so there is no rewrite line: a rebase would also rewrite main's commits\. Report it: an agent tells the chief, and the chief tells the user\.$/);
  assert.doesNotMatch(said, /rebase --exec/);
  r.git(["update-ref", "refs/remotes/origin/main", later]);
  assert.match(policy.pushProblem(PUSH(r.repo), r.repo, { identity }) ?? "passed", /^this push sends 2 commits .*no rewrite line/, "main's commit on the remote is not new; the merge still is");
});

test("T1214: more than 1,000 new commits are refused, and the user pushes them", (t) => {
  const r = repository(t);
  const stream = Array.from({ length: 1001 }, (_, i) => `commit refs/heads/sage/t9-push\ncommitter t <${IDENTITY.email}> ${1_700_000_000 + i} +0000\ndata 2\nc\n${i === 0 ? `from ${r.base}\n` : ""}\n`).join("");
  const imported = spawnSync("git", ["-C", r.repo, "fast-import", "--quiet", "--force"], { input: stream, encoding: "utf8", env: r.env });
  assert.equal(imported.status, 0, imported.stderr);
  assert.match(policy.pushProblem(PUSH(r.repo), r.repo, { identity }) ?? "passed", /^this push sends more than 1,000 new commits on sage\/t9-push, so the hook does not check their emails, and it refuses the push\. First, if origin may hold some of them already, run git -C \S+ fetch origin and push again\. A commit that this checkout has not fetched counts as new\. If it is still refused, the user pushes it\.$/);
});

test("T1214: a commit on the remote that the checkout has not fetched counts as new, so the refusal says to fetch first; after the fetch the push passes", (t) => {
  const r = repository(t);
  const theirs = r.commit("theirs.txt");
  r.git(["update-ref", "refs/remotes/origin/sage/t9-push", r.base]);
  const said = policy.pushProblem(PUSH(r.repo), r.repo, { identity });
  assert.match(said ?? "passed", new RegExp(`: ${theirs.slice(0, 7)} \\(author and committer ${MACHINE}\\)\\. Nothing was sent\\. First, if origin may hold some of them already, run git -C ${r.repo} fetch origin and push again\\. A commit that this checkout has not fetched counts as new\\.`));
  r.git(["update-ref", "refs/remotes/origin/sage/t9-push", theirs]);
  assert.equal(policy.pushProblem(PUSH(r.repo), r.repo, { identity }), undefined, "the fetch shows that the remote holds the commit, so it is not new");
});

test("T1214: a branch that git cannot list refuses the push and names the branch", (t) => {
  const r = repository(t);
  assert.match(policy.pushProblem(`git -C ${r.repo} push origin sage/t9-gone`, r.repo, { identity }) ?? "passed", /^the hook cannot read the new commits of sage\/t9-gone .*refuses the push\. Nothing was sent\. Check that sage\/t9-gone is a local branch or tag of /);
});

test("T1214 F-T1214-3: a commit with the project's author email and a machine-name committer email is refused, and the refusal names the committer", (t) => {
  const r = repository(t);
  writeFileSync(join(r.repo, "a.txt"), "a\n");
  r.git(["add", "a.txt"]);
  const r2 = spawnSync("git", ["-C", r.repo, "commit", "-q", "-m", "a"], { encoding: "utf8", env: { ...r.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: IDENTITY.email, GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: MACHINE } });
  assert.equal(r2.status, 0, r2.stderr);
  const sha = r.git(["rev-parse", "HEAD"]);
  assert.equal(r.git(["log", "-1", "--format=%ae %ce"]), `${IDENTITY.email} ${MACHINE}`, "the fixture: a good author and a machine-name committer");
  assert.match(policy.pushProblem(PUSH(r.repo), r.repo, { identity }) ?? "passed", new RegExp(`^this push sends 1 commit on sage/t9-push whose email is not .*: ${sha.slice(0, 7)} \\(committer ${MACHINE}\\)\\. Nothing was sent\\.`));
});

test("T1214 F-T1214-10: the rewrite line completes on new commits that hold an empty commit, and keeps the empty commit", (t) => {
  const r = repository(t);
  r.commit("a.txt");
  r.git(["commit", "-q", "--allow-empty", "-m", "trigger CI"]);
  r.commit("b.txt");
  const done = runLine(r, policy.pushProblem(PUSH(r.repo), r.repo, { identity }));
  assert.equal(done.status, 0, done.stderr);
  assert.equal(spawnSync("git", ["-C", r.repo, "rev-parse", "-q", "--verify", "REBASE_HEAD"], { env: r.env }).status, 1, "no rebase is left open");
  assert.deepEqual(r.authors(), Array(3).fill(`${IDENTITY.email} ${IDENTITY.email}`), "all 3 new commits, the empty one too, have the identity");
  assert.equal(r.git(["log", "-1", "--format=%s", "HEAD~1"]), "trigger CI", "the empty commit is kept");
  assert.equal(policy.pushProblem(PUSH(r.repo), r.repo, { identity }), undefined);
});

test("T1214 F-T1214-13: for a push of a branch that is not checked out, the refusal says that the line leaves the checkout on that branch and how to switch back", (t) => {
  const r = repository(t);
  r.commit("a.txt");
  r.git(["checkout", "-q", "-b", "sage/t9-other"]);
  const said = policy.pushProblem(PUSH(r.repo), r.repo, { identity });
  assert.match(said ?? "passed", new RegExp(`The line checks out sage/t9-push, so ${r.repo} stays on sage/t9-push after it: switch back with git -C ${r.repo} switch sage/t9-other\\. Rewrite the new commits`));
  assert.equal(runLine(r, said).status, 0);
  assert.equal(r.git(["branch", "--show-current"]), "sage/t9-push", "the note is true: the checkout is on the pushed branch");
  assert.equal(policy.pushProblem(PUSH(r.repo), r.repo, { identity }), undefined);
});

test("T1214 F-T1214-14: a tag push checks the commits that the tag sends: another email is refused with no rewrite line; the identity passes", (t) => {
  const r = repository(t);
  const PUSH_TAG = (tag) => `git -C ${r.repo} push origin ${tag}`;
  const theirs = r.commit("a.txt");
  r.git(["tag", "v1"]);
  r.git(["tag", "-a", "-m", "annotated", "v1a"]);
  for (const tag of ["v1", "v1a"]) {
    const said = policy.pushProblem(PUSH_TAG(tag), r.repo, { identity });
    const annotated = tag === "v1a" ? [" and 1 tag", `, tag v1a \\(tagger ${MACHINE}\\)`] : ["", ""];
    assert.match(said ?? "passed", new RegExp(`^this push sends 1 commit${annotated[0]} on ${tag} whose email is not .*: ${theirs.slice(0, 7)} \\(author and committer ${MACHINE}\\)${annotated[1]}\\. Nothing was sent\\. .* If the push is still refused: ${tag} is a tag, so there is no rewrite line\\. Report it: `), tag);
    assert.doesNotMatch(said, /local branch|rebase/, tag);
  }
  r.git(["checkout", "-q", "-b", "sage/t9-good", "main"]);
  r.commit("good.txt", IDENTITY.email);
  r.git(["tag", "v2"]);
  assert.equal(policy.pushProblem(PUSH_TAG("v2"), r.repo, { identity }), undefined, "a tag whose new commits have the identity passes");
});

test("T1214 F-T1214-9: an identity reader that fails refuses the push with its error; a reader that finds no setting turns the check off", async (t) => {
  const r = repository(t);
  r.commit("a.txt");
  const broken = () => { throw new Error("the logbook's config.json is damaged"); };
  assert.match(policy.pushProblem(PUSH(r.repo), r.repo, { identity: broken }) ?? "passed", /^the hook cannot read the project's setting commit_email \(the logbook's config\.json is damaged\), so it cannot check the emails of the new commits, and it refuses the push\. Nothing was sent\./);
  assert.equal(policy.pushProblem(PUSH(r.repo), r.repo, { identity: () => undefined }), undefined);
  const core = await import("../plugins/sage/core/index.mjs"), tool = await import("../plugins/sage/skills/sage/sage.mjs");
  const env = { ...process.env, SAGE_HOME: join(r.repo, "..", "sage-home") }, logbook = tool.storeDir(r.repo, env);
  const hookIdentity = (dir) => core.commitIdentity(tool.storeDir(dir, env));
  assert.equal(policy.pushProblem(PUSH(r.repo), r.repo, { identity: hookIdentity }), undefined, "no logbook: the check is off");
  mkdirSync(logbook, { recursive: true });
  writeFileSync(join(logbook, "config.json"), "{ not json");
  assert.match(policy.pushProblem(PUSH(r.repo), r.repo, { identity: hookIdentity }) ?? "passed", /^the hook cannot read the project's setting commit_email \(.*JSON.*\), so it cannot check/, "a damaged config.json is a read error, not an unset setting");
  writeFileSync(join(logbook, "config.json"), "{}");
  assert.equal(policy.pushProblem(PUSH(r.repo), r.repo, { identity: hookIdentity }), undefined, "a logbook with no commit_email: the check is off");
});

test("T1214 F-T1214-7: when the hook's deadline runs out after the push form's reads, the reads of the logbook and the owner bar refuse the push; they do not pass it", async (t) => {
  const core = await import("../plugins/sage/core/index.mjs"), tool = await import("../plugins/sage/skills/sage/sage.mjs");
  t.after(() => core.endDeadline());
  const r = repository(t), worktree = join(r.repo, "..", "worktree"), env = { ...process.env, SAGE_HOME: join(r.repo, "..", "sage-home") };
  r.git(["branch", "sage/t9-wt"]);
  r.git(["worktree", "add", "-q", worktree, "sage/t9-wt"]);
  spawnSync("git", ["-C", worktree, "-c", "user.name=t", "-c", `user.email=${MACHINE}`, "commit", "-q", "--allow-empty", "-m", "machine"], { env: r.env });
  const logbook = tool.storeDir(r.repo, env);
  mkdirSync(logbook, { recursive: true });
  writeFileSync(join(logbook, "config.json"), JSON.stringify({ commit_email: IDENTITY.email }));
  const hookIdentity = (dir) => core.commitIdentity(tool.storeDir(dir, env));
  const pushes = core.createPushPolicy({ readGh: fakeGh }), push = `git -C ${worktree} push -u origin sage/t9-wt`;
  assert.match(pushes.pushProblem(push, worktree, { identity: hookIdentity }) ?? "passed", /^this push sends 1 commit on sage\/t9-wt /, "with time left, the worktree finds the project's logbook");
  const late = (read) => (...args) => { core.startDeadline("claude", Date.now() - 9000); return read(...args); };
  const lateText = /^the hook could not check this push in time \(the hook's 8 s deadline ran out before git rev-parse\), so it refuses the push\. Nothing was sent\. Push again in a minute\./;
  assert.match(pushes.pushProblem(push, worktree, { identity: late(hookIdentity) }) ?? "passed", lateText, "the identity read");
  core.endDeadline();
  assert.match(pushes.pushProblem(push, worktree, { owner: late((dir, branch) => tool.branchBar(dir, branch, "s1", env)), identity: hookIdentity }) ?? "passed", lateText, "the owner bar");
});

test("T1214 F-T1214-25: a tag push refuses an annotated tag whose tagger email is not the identity; a lightweight tag and a tag by the identity pass", (t) => {
  const r = repository(t);
  r.git(["tag", "-a", "-m", "release", "v1-machine", "main"]);
  r.git(["tag", "-a", "-m", "release", "v1-good", "main"], IDENTITY.email);
  r.git(["tag", "v1-light", "main"]);
  const PUSH_TAG = (tag) => `git -C ${r.repo} push origin ${tag}`;
  const said = policy.pushProblem(PUSH_TAG("v1-machine"), r.repo, { identity });
  assert.match(said ?? "passed", new RegExp(`^this push sends 1 tag on v1-machine whose email is not the project's no-reply identity 12345\\+someone@users\\.noreply\\.github\\.com \\(the logbook setting commit_email\\): tag v1-machine \\(tagger ${MACHINE}\\)\\. Nothing was sent\\. `), "main is on the remote, so the tag sends no new commit, only its tag object");
  assert.equal(policy.pushProblem(PUSH_TAG("v1-good"), r.repo, { identity }), undefined, "an annotated tag by the identity passes");
  assert.equal(policy.pushProblem(PUSH_TAG("v1-light"), r.repo, { identity }), undefined, "a lightweight tag has no tagger");
});

test("T1214 F-T1214-30 F-T1214-35: a branch push that follows tags (--follow-tags, or push.followTags on as git reads it) is refused, also for a tag on a commit that the remote holds; the --no-follow-tags line of the refusal passes and git then sends no tag", (t) => {
  const r = repository(t);
  bareRemote(r);
  r.git(["tag", "-a", "-m", "release", "v1-machine", "main"]);
  r.commit("a.txt", IDENTITY.email);
  const sentTags = (...flags) => r.git(["push", "--dry-run", "--porcelain", ...flags, "origin", "sage/t9-push"]).split("\n").filter((line) => line.includes("refs/tags/"));
  assert.equal(sentTags("--follow-tags").length, 1, "git sends the old commit's annotated tag with --follow-tags");
  const refused = new RegExp(`^a push that follows tags .* so it refuses the push\\. Nothing was sent\\. Run the same push without the tags that it does not name: (git -C ${r.repo} push --no-follow-tags -u origin sage/t9-push)\\. Push a tag by its name in the same form: git -C ${r.repo} push --no-follow-tags <remote> <tag>\\. Push only with `);
  const follow = `git -C ${r.repo} push -u --follow-tags origin sage/t9-push`;
  const said = policy.pushProblem(follow, r.repo, { identity });
  assert.match(said ?? "passed", refused, "--follow-tags");
  const line = refused.exec(said)[1];
  for (const value of ["true", "yes", "on", "1", "2", "TRUE"]) {
    r.git(["config", "push.followTags", value]);
    assert.match(policy.pushProblem(PUSH(r.repo), r.repo, { identity }) ?? "passed", refused, `push.followTags=${value}`);
  }
  r.git(["config", "--unset", "push.followTags"]);
  writeFileSync(join(r.repo, ".git", "config"), "[push]\n\tfollowTags\n", { flag: "a" });
  assert.match(policy.pushProblem(PUSH(r.repo), r.repo, { identity }) ?? "passed", refused, "a bare key is on");
  assert.equal(sentTags().length, 1, "git reads the bare key as on");
  assert.equal(policy.pushProblem(line, r.repo, { identity }), undefined, "the line of the refusal passes while push.followTags is on");
  assert.deepEqual(sentTags("--no-follow-tags"), [], "and with it git sends no tag");
  for (const value of ["false", "no", "off", "0", ""]) {
    r.git(["config", "--replace-all", "push.followTags", value]);
    assert.equal(policy.pushProblem(PUSH(r.repo), r.repo, { identity }), undefined, `push.followTags=${JSON.stringify(value)} is off`);
  }
  r.git(["push", "-q", "origin", "sage/t9-push"]);
  r.git(["fetch", "-q", "origin"]);
  r.git(["tag", "-a", "-m", "release", "v2-machine", "HEAD"]);
  assert.match(policy.pushProblem(follow, r.repo, { identity }) ?? "passed", refused, "a push with no new commit that follows tags is refused too");
  assert.match(policy.pushProblem(`git -C ${r.repo} push origin v2-machine`, r.repo, { identity }) ?? "passed", /^this push sends 1 tag on v2-machine .*tag v2-machine \(tagger someone@build-host\.local\)/, "a tag pushed by name is checked");
});

test("T1214 F-T1214-36: a tag refusal does not send the agent to fetch for a tagger email; it gives the line that makes the tag again, which then passes, and says that the branch can go without its tags", (t) => {
  const r = repository(t);
  r.git(["tag", "-a", "-m", "release", "v1-machine", "main"]);
  const push = `git -C ${r.repo} push origin v1-machine`, said = policy.pushProblem(push, r.repo, { identity });
  assert.doesNotMatch(said ?? "passed", /fetch origin and push again/, "a fetch does not change a tagger email");
  assert.match(said, new RegExp(`A branch push with --no-follow-tags sends no tags, so the task's branch can go without them: git -C ${r.repo} push --no-follow-tags origin <branch>\\.`));
  const remake = /Make the tag again with that identity, then push it again by name: (git .*?) If you did not make the tag, report it/.exec(said)?.[1];
  assert.ok(remake, said);
  const [run, ...more] = programsRun(remake.replace(/\.$/, "").replace("<message>", "release"), r.repo);
  assert.equal(more.length, 0, "the line is one git command");
  const done = spawnSync("git", run.args, { encoding: "utf8", env: r.env });
  assert.equal(done.status, 0, done.stderr);
  assert.equal(policy.pushProblem(push, r.repo, { identity }), undefined, "the tag made again with the identity passes");
  assert.equal(r.git(["rev-parse", "v1-machine^{}"]), r.base, "the tag still points at its commit");
});

test("T1214 F-T1214-42: a branch delete while push.followTags is on is refused, because git then also sends missing annotated tags; the refusal's line passes, and git sends no tag with it", (t) => {
  const r = repository(t);
  bareRemote(r);
  r.commit("a.txt", IDENTITY.email);
  r.git(["push", "-q", "origin", "sage/t9-push"]);
  r.git(["fetch", "-q", "origin"]);
  r.git(["tag", "-a", "-m", "release", "v1-machine", "main"]);
  r.git(["config", "push.followTags", "true"]);
  const remove = `git -C ${r.repo} push --delete origin sage/t9-push`;
  assert.deepEqual(tagsSentByDryRunOf(r, remove), ["refs/tags/v1-machine:refs/tags/v1-machine"], "git sends the missing tag on a delete");
  const said = policy.pushProblem(remove, r.repo, { identity });
  const line = /^a push that follows tags .*? Run the same push without the tags that it does not name: (git .*?)\. Push a tag/.exec(said ?? "passed")?.[1];
  assert.ok(line, `the delete is refused: ${said ?? "passed"}`);
  assert.equal(policy.pushProblem(line, r.repo, { identity }), undefined, `the line passes: ${line}`);
  assert.deepEqual(tagsSentByDryRunOf(r, line), [], "and git sends no tag with it");
  r.git(["config", "push.followTags", "false"]);
  assert.equal(policy.pushProblem(remove, r.repo, { identity }), undefined, "with the setting off, a delete passes");
});

test("T1214 F-T1214-43: while push.followTags is on, each push line of the refusal of a tag push, and of a tag refusal, passes, and git sends only the tag that it names", (t) => {
  const r = repository(t);
  bareRemote(r);
  r.git(["tag", "-a", "-m", "release", "v1-good", "main"], IDENTITY.email);
  r.git(["tag", "-a", "-m", "release", "v1-machine", "main"]);
  r.git(["config", "push.followTags", "true"]);
  const said = policy.pushProblem(`git -C ${r.repo} push origin v1-good`, r.repo, { identity });
  assert.match(said ?? "passed", /^a push that follows tags /);
  const lines = [...said.matchAll(/: (git -C .*?)\.(?= )/g)].map((m) => m[1].replace("<remote>", "origin").replace("<tag>", "v1-good"));
  assert.equal(lines.length, 2, said);
  for (const line of lines) {
    assert.equal(policy.pushProblem(line, r.repo, { identity }), undefined, `the line passes: ${line}`);
    assert.deepEqual(tagsSentByDryRunOf(r, line), ["refs/tags/v1-good:refs/tags/v1-good"], line);
  }
  const bad = policy.pushProblem(`git -C ${r.repo} push --no-follow-tags origin v1-machine`, r.repo, { identity });
  assert.match(bad ?? "passed", /^this push sends 1 tag on v1-machine /);
  assert.doesNotMatch(bad, /A branch push sends no tags/, "a plain branch push sends tags while the setting is on");
  const branchLine = /the task's branch can go without them: (git .*?)\.$/.exec(bad)?.[1]?.replace("<branch>", "sage/t9-push");
  assert.ok(branchLine, bad);
  assert.equal(policy.pushProblem(branchLine, r.repo, { identity }), undefined, `the line passes: ${branchLine}`);
  assert.deepEqual(tagsSentByDryRunOf(r, branchLine), [], "and git sends no tag with it");
});

test("T1214 F-T1214-23: the rewrite line completes on a new commit with an empty message", (t) => {
  const r = repository(t);
  writeFileSync(join(r.repo, "a.txt"), "a\n");
  r.git(["add", "a.txt"]);
  r.git(["commit", "-q", "--allow-empty-message", "-m", ""]);
  r.commit("b.txt");
  const done = runLine(r, policy.pushProblem(PUSH(r.repo), r.repo, { identity }));
  assert.equal(done.status, 0, done.stderr);
  assert.deepEqual(r.authors(), Array(2).fill(`${IDENTITY.email} ${IDENTITY.email}`));
  assert.equal(r.git(["log", "-1", "--format=%s", "HEAD~1"]), "", "the message stays empty");
  assert.equal(policy.pushProblem(PUSH(r.repo), r.repo, { identity }), undefined);
});

test("T1214 F-T1214-29: for a branch that is checked out in another worktree, the rewrite line runs in that worktree and completes", (t) => {
  const r = repository(t);
  r.commit("a.txt");
  r.git(["checkout", "-q", "-b", "sage/t9-other", "main"]);
  const other = join(r.repo, "..", "other");
  r.git(["worktree", "add", "-q", other, "sage/t9-push"]);
  const said = policy.pushProblem(PUSH(r.repo), r.repo, { identity });
  const done = runLine(r, said);
  assert.equal(done.status, 0, done.stderr);
  assert.match(said ?? "passed", new RegExp(`sage/t9-push is checked out in ${other}, so the line runs there\\. Rewrite the new commits with that identity, then push again: git -C ${other} `));
  assert.doesNotMatch(said, /stays on|switch back/);
  assert.deepEqual(r.authors(), [`${IDENTITY.email} ${IDENTITY.email}`]);
  assert.equal(r.git(["branch", "--show-current"]), "sage/t9-other", "the checkout of the push stays on its branch");
  assert.equal(policy.pushProblem(PUSH(r.repo), r.repo, { identity }), undefined);
});

test("T1214 F-T1214-21 F-T1214-26: when the project's own git read runs out with time left on the deadline, the identity read and the owner bar refuse the push; they do not read another folder and pass", async (t) => {
  const core = await import("../plugins/sage/core/index.mjs"), tool = await import("../plugins/sage/skills/sage/sage.mjs");
  t.after(() => core.endDeadline());
  const r = repository(t), worktree = join(r.repo, "..", "worktree"), env = { ...process.env, SAGE_HOME: join(r.repo, "..", "sage-home") };
  r.git(["branch", "sage/t9-wt"]);
  r.git(["worktree", "add", "-q", worktree, "sage/t9-wt"]);
  spawnSync("git", ["-C", worktree, "-c", "user.name=t", "-c", `user.email=${MACHINE}`, "commit", "-q", "--allow-empty", "-m", "machine"], { env: r.env });
  const logbook = tool.storeDir(r.repo, env);
  mkdirSync(logbook, { recursive: true });
  writeFileSync(join(logbook, "config.json"), JSON.stringify({ commit_email: IDENTITY.email }));
  const hookIdentity = (dir) => core.commitIdentity(tool.storeDir(dir, env));
  const pushes = core.createPushPolicy({ readGh: fakeGh }), push = `git -C ${worktree} push -u origin sage/t9-wt`;
  const head = join(r.repo, ".git", "worktrees", "worktree", "HEAD");
  const stalled = (read) => (...args) => {
    core.startDeadline("codex");
    renameSync(head, `${head}.aside`);
    assert.equal(spawnSync("mkfifo", [head]).status, 0, "git blocks when it opens this HEAD");
    try { return read(...args); } finally { rmSync(head); renameSync(`${head}.aside`, head); }
  };
  const slowText = /^the hook could not check this push in time \(git rev-parse did not answer in 5 seconds\), so it refuses the push\. Nothing was sent\. Push again in a minute\./;
  assert.match(pushes.pushProblem(push, worktree, { identity: stalled(hookIdentity) }) ?? "passed", slowText, "the identity read: the 24 s deadline has time left, and the read's own 5 s cap ends it");
  core.endDeadline();
  assert.match(pushes.pushProblem(push, worktree, { owner: stalled((dir, branch) => tool.branchBar(dir, branch, "s1", env)), identity: hookIdentity }) ?? "passed", slowText, "the owner bar");
  core.endDeadline();
  assert.match(pushes.pushProblem(push, worktree, { identity: hookIdentity }) ?? "passed", /^this push sends 1 commit on sage\/t9-wt /, "with git answering, the worktree finds the project's logbook");
});

const sentRefs = (r, args) => {
  const done = spawnSync("git", ["-C", r.repo, "push", "--dry-run", "--porcelain", ...args], { encoding: "utf8", env: r.env });
  assert.equal(done.status, 0, done.stderr);
  return done.stdout.split("\n").filter((l) => l.includes("refs/")).map((l) => l.split("\t")[1]);
};
const lineAfter = (said, words) => new RegExp(`${words}: (git -C .*?)\\.(?: Push|$)`).exec(said ?? "")?.[1];
function argsOf(r, line) {
  const [run, ...more] = programsRun(line, r.repo);
  assert.equal(more.length, 0, "the line is one git command");
  return run.args.slice(run.args.indexOf("push") + 1);
}

test("T1314 F-T1314-18: a branch push that push.default=upstream or tracking, or a remote push refspec, sends onto main is refused; the line of the refusal names the branch on the remote, passes, and git sends it to the branch of the same name", (t) => {
  const r = repository(t);
  bareRemote(r);
  r.commit("a.txt", IDENTITY.email);
  r.git(["fetch", "-q", "origin"]);
  r.git(["branch", "--set-upstream-to=origin/main"]);
  const plain = ["origin", "sage/t9-push"];
  assert.equal(policy.pushProblem(PUSH(r.repo), r.repo, { identity }), undefined, "with no such setting, the push passes");
  assert.deepEqual(sentRefs(r, plain), ["refs/heads/sage/t9-push:refs/heads/sage/t9-push"]);
  for (const [key, value] of [["push.default", "upstream"], ["push.default", "tracking"], ["remote.origin.push", "refs/heads/sage/t9-push:refs/heads/main"]]) {
    r.git(["config", key, value]);
    assert.deepEqual(sentRefs(r, plain), ["refs/heads/sage/t9-push:refs/heads/main"], `git sends the plain push onto main with ${key}=${value}`);
    const said = policy.pushProblem(PUSH(r.repo), r.repo, { identity });
    assert.match(said ?? "passed", new RegExp(`^the git setting ${key.replace(".", "\\.")}.* can send sage/t9-push to another branch of origin, such as main, .*so it refuses the push\\. Nothing was sent\\.`), `${key}=${value}`);
    const line = lineAfter(said, "Run the same push to the branch of the same name on origin");
    assert.ok(line, said);
    assert.equal(policy.pushProblem(line, r.repo, { identity }), undefined, `the line passes: ${line}`);
    assert.deepEqual(sentRefs(r, argsOf(r, line)), ["refs/heads/sage/t9-push:refs/heads/sage/t9-push"], `and git sends it to the same name: ${line}`);
    r.git(["config", "--unset-all", key]);
  }
  r.git(["config", "push.default", "simple"]);
  assert.equal(policy.pushProblem(PUSH(r.repo), r.repo, { identity }), undefined, "push.default=simple sends a named branch to the same name");
  r.git(["config", "remote.origin.push", "refs/heads/sage/t9-push:refs/heads/main"]);
  assert.match(policy.pushProblem(`git -C ${r.repo} push origin refs/heads/sage/t9-push`, r.repo, { identity }) ?? "passed", /^the git setting remote\.origin\.push can send refs\/heads\/sage\/t9-push /, "a full source name is mapped too");
  assert.match(policy.pushProblem(`git -C ${r.repo} push origin sage/t9-push:refs/heads/other`, r.repo, { identity }) ?? "passed", /is not part of the push form/, "another name on the remote stays refused");
  assert.match(policy.pushProblem(`git -C ${r.repo} push origin main:refs/heads/main`, r.repo, { identity }) ?? "passed", /^work reaches main only through a pull request/);
});

test("T1314 F-T1314-17: a push that recurses into submodules (push.recurseSubmodules on-demand or only, submodule.recurse on, or the flag) is refused; the line of the refusal with --recurse-submodules=no passes; check and no pass", (t) => {
  const r = repository(t);
  bareRemote(r);
  r.commit("a.txt", IDENTITY.email);
  for (const [key, value] of [["push.recurseSubmodules", "on-demand"], ["push.recurseSubmodules", "only"], ["submodule.recurse", "true"]]) {
    r.git(["config", key, value]);
    const said = policy.pushProblem(PUSH(r.repo), r.repo, { identity });
    assert.match(said ?? "passed", /^a push that recurses into submodules .* so it refuses the push\. Nothing was sent\./, `${key}=${value}`);
    const line = lineAfter(said, "Run the same push without the commits of the submodules");
    assert.equal(line, `git -C ${r.repo} push --recurse-submodules=no -u origin sage/t9-push`);
    assert.equal(policy.pushProblem(line, r.repo, { identity }), undefined, `the line passes: ${line}`);
    assert.deepEqual(sentRefs(r, argsOf(r, line)), ["refs/heads/sage/t9-push:refs/heads/sage/t9-push"], line);
    r.git(["config", "--unset-all", key]);
  }
  for (const value of ["check", "no", "false"]) {
    r.git(["config", "push.recurseSubmodules", value]);
    assert.equal(policy.pushProblem(PUSH(r.repo), r.repo, { identity }), undefined, `push.recurseSubmodules=${value} sends no submodule commit`);
  }
  for (const flag of ["--recurse-submodules=on-demand", "--recurse-submodules=only"]) {
    assert.match(policy.pushProblem(`git -C ${r.repo} push ${flag} origin sage/t9-push`, r.repo, { identity }) ?? "passed", /also pushes new commits of submodules/, flag);
  }
});

test("T1314 F-T1314-30: of push.recurseSubmodules and submodule.recurse, the key that comes last in git's config order decides, also across the global and local files, as in git", (t) => {
  const global = join(realpathSync(mkdtempSync(join(tmpdir(), "sage-push-global-"))), "gitconfig");
  writeFileSync(global, "");
  const saved = process.env.GIT_CONFIG_GLOBAL;
  process.env.GIT_CONFIG_GLOBAL = global;
  t.after(() => { if (saved === undefined) delete process.env.GIT_CONFIG_GLOBAL; else process.env.GIT_CONFIG_GLOBAL = saved; rmSync(join(global, ".."), { recursive: true, force: true }); });
  const cases = [
    { first: ["push.recurseSubmodules", "false"], then: ["submodule.recurse", "true"], refused: true },
    { first: ["push.recurseSubmodules", "check"], then: ["submodule.recurse", "true"], refused: true },
    { first: ["submodule.recurse", "true"], then: ["push.recurseSubmodules", "false"], refused: false },
    { first: ["submodule.recurse", "true"], then: ["push.recurseSubmodules", "check"], refused: false },
    { first: ["push.recurseSubmodules", "on-demand"], then: ["submodule.recurse", "false"], refused: false },
  ];
  for (const scope of ["local", "global then local"]) {
    for (const { first, then, refused } of cases) {
      const r = repository(t);
      r.commit("a.txt", IDENTITY.email);
      if (scope === "local") r.git(["config", ...first]);
      else writeFileSync(global, `[${first[0].split(".")[0]}]\n\t${first[0].split(".")[1]} = ${first[1]}\n`);
      r.git(["config", ...then]);
      const said = policy.pushProblem(PUSH(r.repo), r.repo, { identity });
      const what = `${scope}: ${first.join("=")} then ${then.join("=")}`;
      if (refused) assert.match(said ?? "passed", /^a push that recurses into submodules /, what);
      else assert.equal(said, undefined, what);
      writeFileSync(global, "");
    }
  }
});

test("T1314 F-T1314-27: a push with a flag that recurses into submodules is refused with a line that replaces the flag with --recurse-submodules=no; the line passes and sends the branch", (t) => {
  const r = repository(t);
  bareRemote(r);
  r.commit("a.txt", IDENTITY.email);
  for (const flag of ["--recurse-submodules=on-demand", "--recurse-submodules=only"]) {
    const said = policy.pushProblem(`git -C ${r.repo} push ${flag} -u origin sage/t9-push`, r.repo, { identity });
    assert.match(said ?? "passed", /also pushes new commits of submodules.* so it refuses the push\. Nothing was sent\./, flag);
    const line = lineAfter(said, "Run the same push without the commits of the submodules");
    assert.equal(line, `git -C ${r.repo} push --recurse-submodules=no -u origin sage/t9-push`, said);
    assert.equal(policy.pushProblem(line, r.repo, { identity }), undefined, `the line passes: ${line}`);
    assert.deepEqual(sentRefs(r, argsOf(r, line)), ["refs/heads/sage/t9-push:refs/heads/sage/t9-push"], line);
  }
});

test("T1314 F-T1314-28: a push.default that git cannot read (UpStream) is refused, with no line that sends a branch as a tag", (t) => {
  const r = repository(t);
  r.commit("a.txt", IDENTITY.email);
  r.git(["config", "push.default", "UpStream"]);
  const said = policy.pushProblem(`git -C ${r.repo} push origin sage/t9-push`, r.repo, { identity });
  assert.match(said ?? "passed", /^the git setting push\.default=UpStream is not a value that git reads, .* refuses the push\. Nothing was sent\./);
  assert.doesNotMatch(said, /refs\/tags/, "a branch gets no tag line");
});

test("T1314 F-T1314-26: when a push setting maps the push, the line names refs/heads for a branch and refs/tags for a tag; a name that is neither is refused with no line", (t) => {
  const r = repository(t);
  bareRemote(r);
  r.commit("a.txt", IDENTITY.email);
  r.git(["tag", "v1"]);
  r.git(["config", "push.default", "upstream"]);
  const said = (name) => policy.pushProblem(`git -C ${r.repo} push origin ${name}`, r.repo, { identity });
  for (const [name, ref] of [["sage/t9-push", "refs/heads/sage/t9-push"], ["v1", "refs/tags/v1"]]) {
    const line = lineAfter(said(name), "Run the same push to the branch of the same name on origin");
    assert.ok(line, said(name));
    assert.equal(policy.pushProblem(line, r.repo, { identity }), undefined, `the line passes: ${line}`);
    assert.deepEqual(sentRefs(r, argsOf(r, line)), [`${ref}:${ref}`], `git sends ${name} to the same name: ${line}`);
  }
  const missing = said("sage/t9-typo");
  assert.match(missing ?? "passed", /^the hook cannot find sage\/t9-typo as a branch or a tag of .* it refuses the push\. Nothing was sent\. Check that sage\/t9-typo is a local branch or tag/);
  assert.doesNotMatch(missing, /refs\/tags/, "a name that is not a tag gets no tag line");
});

test("T1314 F-T1314-6 F-T1314-7 F-T1314-9: --no-follow-tags as the value of -o or --push-option does not turn off push.followTags; the delete form of the refusal's tail passes while push.followTags is on", (t) => {
  const r = repository(t);
  r.commit("a.txt", IDENTITY.email);
  r.git(["config", "push.followTags", "true"]);
  for (const option of ["-o --no-follow-tags", "--push-option=--no-follow-tags"]) {
    assert.match(policy.pushProblem(`git -C ${r.repo} push ${option} origin sage/t9-push`, r.repo, { identity }) ?? "passed", /^a push that follows tags /, option);
  }
  const said = policy.pushProblem(PUSH(r.repo), r.repo, { identity });
  const remove = /To delete a branch: (git push .*?)\.$/.exec(said ?? "")?.[1];
  assert.ok(remove, said);
  const line = remove.replace("git push", `git -C ${r.repo} push`).replace(/\[(--no-follow-tags)\]/, "$1").replace("<remote>", "origin").replace("<branch>", "sage/t9-push");
  assert.equal(policy.pushProblem(line, r.repo, { identity }), undefined, `the delete form passes: ${line}`);
});

test("T1314 F-T1314-5 F-T1314-15: a push of refs/tags/<tag> names the tag, not tags/<tag>; --tags is refused with the line that pushes a tag by its name", (t) => {
  const r = repository(t);
  r.git(["tag", "-a", "-m", "release", "v1-machine", "main"]);
  const said = policy.pushProblem(`git -C ${r.repo} push origin refs/tags/v1-machine`, r.repo, { identity });
  assert.match(said ?? "passed", /^this push sends 1 tag on v1-machine .*tag v1-machine \(tagger someone@build-host\.local\)/);
  const tags = policy.pushProblem(`git -C ${r.repo} push --tags origin`, r.repo, { identity });
  const line = /Push each tag by its name: (git .*?)\. Push only/.exec(tags ?? "")?.[1]?.replace("<remote>", "origin").replace("<tag>", "v1-good");
  assert.ok(line, tags);
  r.git(["tag", "-a", "-m", "release", "v1-good", "main"], IDENTITY.email);
  assert.equal(policy.pushProblem(line, r.repo, { identity }), undefined, `the line passes: ${line}`);
});

test("T1314 F-T1314-4: a tag of another tag is refused, because the hook checks the outer tagger only", (t) => {
  const r = repository(t);
  r.git(["tag", "-a", "-m", "inner", "v1-inner", "main"]);
  r.git(["tag", "-a", "-m", "outer", "v1-outer", "v1-inner"], IDENTITY.email);
  assert.match(policy.pushProblem(`git -C ${r.repo} push origin v1-outer`, r.repo, { identity }) ?? "passed", /^v1-outer is not a tag of a commit \(the hook reads its object type as tag\), .* so it refuses the push\. Nothing was sent\./);
});

test("T1314 F-T1314-10 F-T1314-20 F-T1314-25: a tag whose new commit has another email gets no retag line and no branch push line; a tag with a bad tagger only gets a retag line that the shell reads as one command", (t) => {
  const r = repository(t);
  r.commit("a.txt");
  r.git(["tag", "-a", "-m", "release", "v1", "HEAD"]);
  const said = policy.pushProblem(`git -C ${r.repo} push origin v1`, r.repo, { identity });
  assert.match(said ?? "passed", /^this push sends 1 commit and 1 tag on v1 .* v1 is a tag, so there is no rewrite line\. Report it: an agent tells the chief, and the chief tells the user\.$/);
  assert.doesNotMatch(said, /Make the tag again|branch push/, "the steps of a bad commit do not send the agent to retag or push the branch");
  r.git(["tag", "-a", "-m", "release", "v0", "main"]);
  const tagger = policy.pushProblem(`git -C ${r.repo} push origin v0`, r.repo, { identity });
  const remake = /then push it again by name: (git .*?)\. If you did not make the tag/.exec(tagger ?? "")?.[1];
  assert.ok(remake, tagger);
  const [run, ...more] = programsRun(remake, r.repo);
  assert.equal(more.length, 0, "the line is one git command");
  assert.deepEqual(run.args.slice(run.args.indexOf("-m"), run.args.indexOf("-m") + 2), ["-m", "<your message>"], "the message is one quoted word, not a redirect");
});

test("T1314 F-T1314-12: a refusal shows a commit email with control or bidi characters escaped, and cuts a long email", (t) => {
  const r = repository(t);
  const odd = `a‮b@x.test`, long = `${"l".repeat(200)}@x.test`;
  r.commit("a.txt", odd);
  r.commit("b.txt", long);
  const said = policy.pushProblem(PUSH(r.repo), r.repo, { identity }) ?? "passed";
  assert.ok(said.includes("a\\u202eb@x.test"), said);
  assert.ok(!said.includes("‮"), "no raw bidi character");
  assert.ok(said.includes(`${"l".repeat(80)}…`) && !said.includes("l".repeat(81)), "a long email is cut at 80 characters");
});

test("T1314 F-T1314-31: a refusal escapes the Arabic letter mark, the byte order mark and the invisible operators U+2060 to U+2064 in a commit email", (t) => {
  for (const code of [0x061c, 0xfeff, 0x2060, 0x2061, 0x2062, 0x2063, 0x2064]) {
    const r = repository(t);
    r.commit("a.txt", `a${String.fromCharCode(code)}b@x.test`);
    const said = policy.pushProblem(PUSH(r.repo), r.repo, { identity }) ?? "passed";
    assert.ok(said.includes(`a\\u${code.toString(16).padStart(4, "0")}b@x.test`), said);
    assert.ok(!said.includes(String.fromCharCode(code)), `no raw U+${code.toString(16)}`);
  }
});

test("T1314 F-T1314-11: the author check reads the commits themselves, not a git replace object", (t) => {
  const r = repository(t);
  const bad = r.commit("a.txt");
  r.git(["checkout", "-q", "-b", "good", "main"]);
  const good = r.commit("b.txt", IDENTITY.email);
  r.git(["checkout", "-q", "sage/t9-push"]);
  r.git(["replace", bad, good]);
  assert.equal(r.git(["log", "-1", "--format=%ae", bad]), IDENTITY.email, "git log shows the replacement");
  assert.match(policy.pushProblem(PUSH(r.repo), r.repo, { identity }) ?? "passed", new RegExp(`^this push sends 1 commit .*${bad.slice(0, 7)} \\(author and committer ${MACHINE}\\)`));
});

test("T1314 F-T1314-3: the rewrite line names a worktree whose path has a line break", (t) => {
  const r = repository(t);
  r.commit("a.txt");
  r.git(["checkout", "-q", "-b", "sage/t9-other", "main"]);
  const other = join(r.repo, "..", "two\nlines");
  r.git(["worktree", "add", "-q", other, "sage/t9-push"]);
  const said = policy.pushProblem(PUSH(r.repo), r.repo, { identity }) ?? "passed";
  assert.ok(said.includes(`sage/t9-push is checked out in ${other}, so the line runs there.`), said);
});

test("T1314 F-T1314-22: a git read that ignores SIGTERM still ends at its cap, so the push is refused in time", (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "sage-push-sigterm-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fakes = join(dir, "bin");
  mkdirSync(fakes);
  writeFileSync(join(fakes, "git"), `#!${process.execPath}\nif (process.argv[2] === "--marker") { console.log("fake git"); process.exit(0); }\nprocess.on("SIGTERM", () => {});\nsetTimeout(() => {}, 20000);\n`, { mode: 0o755 });
  assert.equal(spawnSync(join(fakes, "git"), ["--marker"], { encoding: "utf8" }).stdout.trim(), "fake git", "the fake answers first");
  const path = process.env.PATH;
  process.env.PATH = `${fakes}:${path}`;
  t.after(() => { process.env.PATH = path; });
  const started = Date.now();
  const said = createPushPolicy({ readGh: fakeGh }).pushProblem(`git -C ${dir} push origin sage/t9-push`, dir) ?? "passed";
  const took = Date.now() - started;
  assert.match(said, /^the hook could not check this push in time \(the read of the push's settings \(git config\) did not answer in 2 seconds\)/);
  assert.ok(took < 12000, `timing-ok: the 2 s cap ends the read; a SIGTERM that the fake ignores would wait for its 20 s (saw ${took} ms)`);
});
