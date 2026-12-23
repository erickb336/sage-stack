import "./test-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { agentGh, agentGhWhy, createPushPolicy, ghRuns, programsRun } from "../packages/sage-core/index.mjs";
import { SlowRead } from "../packages/sage-core/host-limits.mjs";

const IDENTITY = { email: "12345+someone@users.noreply.github.com", name: "Some One" };
const MACHINE = "someone@build-host.local";
const fakeGh = (args) => (args.at(-1) === ".default_branch" ? "main\n" : undefined);
const policy = createPushPolicy({ readGh: fakeGh });
const FORCE = "sage mode never force-pushes. Push a new commit instead.";
const identity = () => IDENTITY;
const UNSEEN = "the hook cannot see which branch this push sends, so it refuses the push. Nothing was sent. Name the branch: git push -u origin <branch>.";
const TO_MAIN = /^work reaches main only through a pull request\./;

function repository(t) {
  const dir = mkdtempSync(join(tmpdir(), "sage-push-authors-"));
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
  const bare = join(dir, "bare.git");
  assert.equal(spawnSync("git", ["init", "-q", "--bare", "-b", "main", bare], { env }).status, 0);
  git(["remote", "add", "origin", "https://github.com/acme/project.git"]);
  git(["config", `url.${bare}.insteadOf`, "https://github.com/acme/project.git"]);
  const base = commit("base.txt", IDENTITY.email);
  git(["push", "-q", "origin", "main"]);
  git(["checkout", "-q", "-b", "sage/t9-push"]);
  const authors = () => git(["log", "--format=%ae %ce", "refs/heads/sage/t9-push", "--not", "--remotes=origin"]).split("\n").filter(Boolean);
  const remoteRefs = () => spawnSync("git", ["-C", bare, "for-each-ref", "--format=%(refname) %(objectname)"], { encoding: "utf8", env }).stdout;
  return { repo, bare, env, git, commit, base, authors, remoteRefs };
}

const PUSH = (repo) => `git -C ${repo} push -u origin sage/t9-push`;
const lineOf = (said) => /Rewrite the new commits with that identity, then push again: (git .*)$/.exec(said ?? "")?.[1];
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
  r.git(["push", "-q", "origin", "main:sage/t9-push"]);
  assert.equal(policy.pushProblem(`git -C ${r.repo} push --delete origin sage/t9-push`, r.repo, { identity }), undefined, "a delete sends no commits");
  r.git(["update-ref", "refs/remotes/origin/sage/t9-push", "HEAD"]);
  assert.equal(policy.pushProblem(PUSH(r.repo), r.repo, { identity }), undefined, "the remote holds every commit");
});

test("T1214: the rewrite line of a straight line of new commits sets the project's identity on each commit", (t) => {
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

test("T1214: a push of more than 1,000 new commits passes with no author check", (t) => {
  const r = repository(t);
  const stream = Array.from({ length: 1001 }, (_, i) => `commit refs/heads/sage/t9-push\ncommitter t <${IDENTITY.email}> ${1_700_000_000 + i} +0000\ndata 2\nc\n${i === 0 ? `from ${r.base}\n` : ""}\n`).join("");
  const imported = spawnSync("git", ["-C", r.repo, "fast-import", "--quiet", "--force"], { input: stream, encoding: "utf8", env: r.env });
  assert.equal(imported.status, 0, imported.stderr);
  assert.equal(policy.pushProblem(PUSH(r.repo), r.repo, { identity: () => ({ email: "other@example.invalid" }) }), undefined);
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

test("T1498: a push that git's dry run rejects passes, because git prints its own error; the literal words still decide", (t) => {
  const r = repository(t);
  const before = r.remoteRefs();
  assert.equal(policy.pushProblem(`git -C ${r.repo} push origin sage/t9-gone`, r.repo, { identity }), undefined);
  assert.match(policy.pushProblem(`git -C ${r.repo} push origin sage/t9-gone:main`, r.repo, { identity }) ?? "passed", TO_MAIN);
  assert.equal(r.remoteRefs(), before);
});

test("F-T1518-40: a push with push options passes, from the command line and from push.pushOption: the dry run sends none, because receive-pack stops reading at its empty command list and git died of SIGPIPE when it wrote them later (options larger than a pipe make that certain)", (t) => {
  const r = repository(t);
  assert.equal(spawnSync("git", ["-C", r.bare, "config", "receive.advertisePushOptions", "true"], { env: r.env }).status, 0);
  r.commit("a.txt", IDENTITY.email);
  const big = ["a", "b", "c", "d"].map((letter) => letter.repeat(60_000));
  const says = (words) => policy.pushProblem(`git -C ${r.repo} ${words}`, r.repo, { identity }) ?? "passed";
  assert.equal(says(`push --no-follow-tags ${big.map((option) => `-o ${option}`).join(" ")} origin sage/t9-push`), "passed", "-o");
  assert.equal(says(`push --push-option=${big[0]} --push-option ${big[1]} origin sage/t9-push`), "passed", "--push-option");
  for (const option of big) r.git(["config", "--add", "push.pushOption", option]);
  assert.equal(says("push origin sage/t9-push"), "passed", "the git setting push.pushOption");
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

test("T1214 F-T1214-9: a setting that the hook cannot read refuses no push; a reader that finds no setting turns the check off", async (t) => {
  const r = repository(t);
  r.commit("a.txt");
  const broken = () => { throw new Error("the logbook's config.json is damaged"); };
  for (const name of ["identity", "owner", "stable"]) assert.equal(policy.pushProblem(PUSH(r.repo), r.repo, { [name]: broken }), undefined, name);
  assert.equal(policy.pushProblem(PUSH(r.repo), r.repo, { identity: () => undefined }), undefined);
  const core = await import("../plugins/sage/core/index.mjs"), tool = await import("../plugins/sage/skills/sage/sage.mjs");
  const env = { ...process.env, SAGE_HOME: join(r.repo, "..", "sage-home") }, logbook = tool.storeDir(r.repo, env);
  const hookIdentity = (dir) => core.commitIdentity(tool.storeDir(dir, env));
  assert.equal(policy.pushProblem(PUSH(r.repo), r.repo, { identity: hookIdentity }), undefined, "no logbook: the check is off");
  mkdirSync(logbook, { recursive: true });
  writeFileSync(join(logbook, "config.json"), "{ not json");
  assert.equal(policy.pushProblem(PUSH(r.repo), r.repo, { identity: hookIdentity }), undefined, "a damaged config.json");
  writeFileSync(join(logbook, "config.json"), "{}");
  assert.equal(policy.pushProblem(PUSH(r.repo), r.repo, { identity: hookIdentity }), undefined, "a logbook with no commit_email: the check is off");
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

test("T1314 F-T1314-22: a git read that ignores SIGTERM still ends at its cap, so the push gets its answer in time: a named branch passes, and a bare push is asked to name its branch", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sage-push-sigterm-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fakes = join(dir, "bin");
  mkdirSync(fakes);
  writeFileSync(join(fakes, "git"), `#!${process.execPath}\nif (process.argv[2] === "--marker") { console.log("fake git"); process.exit(0); }\nprocess.on("SIGTERM", () => {});\nsetTimeout(() => {}, 20000);\n`, { mode: 0o755 });
  assert.equal(spawnSync(join(fakes, "git"), ["--marker"], { encoding: "utf8" }).stdout.trim(), "fake git", "the fake answers first");
  const path = process.env.PATH;
  process.env.PATH = `${fakes}:${path}`;
  t.after(() => { process.env.PATH = path; });
  const started = Date.now();
  const pushes = createPushPolicy({ readGh: fakeGh });
  assert.equal(pushes.pushProblem(`git -C ${dir} push origin sage/t9-push`, dir), undefined);
  assert.equal(pushes.pushProblem(`git -C ${dir} push`, dir), UNSEEN);
  const took = Date.now() - started;
  assert.ok(took < 12000, `timing-ok: the 2 s cap ends each settings read; a SIGTERM that the fake ignores would wait for its 20 s (saw ${took} ms)`);
});

test("T1498: quiet pushes still report the protected destination", (t) => {
  const r = repository(t);
  r.commit("new.txt");
  for (const quiet of ["-q", "--quiet", "-uq"]) {
    assert.match(policy.pushProblem(`git push ${quiet} origin HEAD:main`, r.repo) ?? "passed", TO_MAIN);
    assert.match(policy.pushProblem(`git push ${quiet} origin HEAD`, r.repo, { identity }) ?? "passed", /no-reply identity/);
  }
});

test("T1498: a push with options or a destination that the hook does not know runs no dry run and passes; its literal words still decide, and only a push with no branch name after a checkout is asked for one", (t) => {
  const r = repository(t);
  const path = process.env.PATH, bin = join(r.repo, "bin");
  mkdirSync(bin);
  const called = join(bin, "called");
  const git = spawnSync("which", ["git"], { encoding: "utf8" }).stdout.trim();
  writeFileSync(join(bin, "git"), `#!${process.execPath}
const args = process.argv.slice(2);
if (args.includes("--marker")) { console.log("fake git"); process.exit(0); }
if (args.includes("push")) { require("node:fs").writeFileSync(${JSON.stringify(called)}, "push"); process.exit(0); }
process.exit(require("node:child_process").spawnSync(${JSON.stringify(git)}, args, { stdio: "inherit" }).status);
`, { mode: 0o755 });
  assert.equal(spawnSync(join(bin, "git"), ["--marker"], { encoding: "utf8" }).stdout.trim(), "fake git");
  process.env.PATH = `${bin}:${path}`;
  t.after(() => { process.env.PATH = path; });
  const says = (command) => policy.pushProblem(command, r.repo) ?? "passed";
  for (const before of ["git add . && git commit -m x", "git fetch origin", "npm test"]) assert.equal(says(`${before} && git push origin HEAD`), "passed", before);
  assert.match(says("git switch main && git push origin HEAD:main"), TO_MAIN);
  for (const before of ["git switch main", "git checkout main", "git branch -f x", "git config push.default matching", "git remote set-url origin x", "git symbolic-ref HEAD refs/heads/main"]) {
    for (const push of ["git push", "git push origin", "git push -u origin HEAD"]) assert.equal(says(`${before} && ${push}`), UNSEEN, `${before} && ${push}`);
    assert.equal(says(`${before} && git push origin sage/t9-push`), "passed", before);
  }
  rmSync(called, { force: true });
  r.git(["remote", "add", "outside", "https://example.invalid/private"]);
  for (const words of ["-c core.sshCommand=false push origin", "--exec-path=/missing push origin", "--config-env=core.askpass=HOME push origin", "push --receive-pack=false origin",
    "push --exec=false origin", "push --repo=elsewhere origin", "push https://example.invalid/private", "push ext::false", "push outside"]) {
    for (const [ref, want] of [["HEAD", /^passed$/], ["sage/t9-push", /^passed$/], ["HEAD:main", TO_MAIN], ["+HEAD", /never force-pushes/]]) assert.match(says(`git ${words} ${ref}`), want, `${words} ${ref}`);
  }
  assert.equal(existsSync(called), false, "no dry run of a push that the hook does not know");
  assert.equal(says("git push origin HEAD"), "passed", "a dry run with no complete answer");
  assert.equal(existsSync(called), true);
});

test("T1498: agents can read status but cannot print tokens, run a workflow or use unsupported reads", () => {
  for (const words of ["auth status", "status", "workflow list", "pr checks", "api repos/a/b", "run rerun --help", "release --help"]) assert.equal(agentGh(ghRuns("gh " + words, "/")[0]), true, words);
  for (const words of ["auth status --show-token", "auth status --show-token=true", "auth status -t", "auth status -at", "auth token", "workflow run", "api repos/a/b -f x=y", "repo clone", "release create v1 --notes --help"]) {
    const run = ghRuns("gh " + words, "/")[0];
    assert.equal(agentGh(run), false, words);
    assert.doesNotMatch(agentGhWhy(run), /writes on GitHub/);
  }
});
test("T1498: a push onto main, master or the default branch is refused, also through HEAD:<name>, an upstream or a push setting; nothing reaches the remote", (t) => {
  const r = repository(t);
  r.commit("a.txt", IDENTITY.email);
  const before = r.remoteRefs(), says = (words, p = policy) => p.pushProblem(`git -C ${r.repo} ${words}`, r.repo, { identity }) ?? "passed";
  for (const words of ["push origin HEAD:main", "push origin HEAD:refs/heads/master", "push origin sage/t9-push:Main", "push --delete origin main"]) assert.match(says(words), TO_MAIN, words);
  r.git(["branch", "--set-upstream-to=origin/main"]);
  assert.match(says("-c push.default=upstream push"), TO_MAIN, "a push with no names whose upstream is main");
  r.git(["config", "remote.origin.push", "refs/heads/sage/t9-push:refs/heads/main"]);
  assert.match(says("push origin sage/t9-push"), TO_MAIN, "a remote push refspec maps the branch onto main");
  r.git(["config", "--unset", "remote.origin.push"]);
  assert.match(says("push origin HEAD:trunk", createPushPolicy({ readGh: () => "trunk\n" })), /^trunk is the default branch of origin: work reaches main only through a pull request\./);
  assert.equal(r.remoteRefs(), before);
  assert.equal(says("push origin HEAD:trunk"), "passed", "trunk is a branch like any other when the default branch is main");
});

test("T1498: a push that rewrites the remote branch is refused (git's dry run marks it +); a push that only adds commits passes", (t) => {
  const r = repository(t);
  r.commit("a.txt", IDENTITY.email);
  r.git(["push", "-q", "origin", "sage/t9-push"]);
  r.git(["reset", "-q", "--hard", "HEAD~1"]);
  r.commit("b.txt", IDENTITY.email);
  const before = r.remoteRefs(), says = (words) => policy.pushProblem(`git -C ${r.repo} ${words}`, r.repo, { identity }) ?? "passed";
  for (const words of ["push --force origin sage/t9-push", "push origin +sage/t9-push", "push --force-with-lease origin sage/t9-push", "push -f origin HEAD:sage/t9-push"]) assert.equal(says(words), "sage mode never force-pushes. Push a new commit instead.", words);
  assert.equal(r.remoteRefs(), before);
  r.git(["push", "-q", "--force", "origin", "sage/t9-push"]);
  r.commit("c.txt", IDENTITY.email);
  assert.equal(says("push origin sage/t9-push"), "passed");
});

test("T1530 F-T1530-3: a force option is refused also when the push only adds commits, because the real push runs after the dry run", (t) => {
  const r = repository(t);
  r.commit("a.txt", IDENTITY.email);
  r.git(["push", "-q", "origin", "sage/t9-push"]);
  r.commit("b.txt", IDENTITY.email);
  const says = (words) => policy.pushProblem(`git -C ${r.repo} ${words}`, r.repo, { identity }) ?? "passed";
  const forced = ["push --force origin sage/t9-push", "push -f origin sage/t9-push", "push -uf origin sage/t9-push", "push --force-with-lease origin sage/t9-push",
    "push --force-with-lease=sage/t9-push origin sage/t9-push", "push --force-if-includes --force-with-lease origin sage/t9-push", "push origin +sage/t9-push",
    "push origin +HEAD:sage/t9-push", "push origin -- +sage/t9-push", "push --mirror origin"];
  assert.deepEqual(forced.filter((words) => says(words) !== FORCE), []);
  assert.equal(says("push origin sage/t9-push"), "passed", "the same push without force");
  r.git(["config", "remote.origin.push", "+refs/heads/sage/t9-push:refs/heads/sage/t9-push"]);
  assert.equal(says("push origin"), FORCE, "a forced push refspec of the remote");
  assert.equal(says("push origin sage/t9-push"), "passed", "a refspec on the command replaces the remote's push refspec");
  r.git(["config", "--unset", "remote.origin.push"]);
  r.git(["config", "remote.origin.mirror", "true"]);
  assert.equal(says("push origin"), FORCE, "a mirror remote");
});

test("T1530 F-T1530-1: when GitHub does not answer, a push of a task's branch goes on; main, master and the remote's HEAD that the checkout knows stay refused", (t) => {
  const r = repository(t);
  r.commit("a.txt", IDENTITY.email);
  const slow = () => { throw new SlowRead("the read of the default branch from GitHub did not answer in 3 seconds"); };
  for (const readGh of [slow, () => undefined]) {
    const p = createPushPolicy({ readGh }), says = (words) => p.pushProblem(`git -C ${r.repo} ${words}`, r.repo, { identity }) ?? "passed";
    assert.equal(says("push origin sage/t9-push"), "passed", "no local HEAD of origin: only main and master are refused by name");
    assert.equal(says("push origin HEAD:trunk"), "passed");
    for (const words of ["push origin HEAD:main", "push origin HEAD:Master"]) assert.match(says(words), TO_MAIN, words);
    r.git(["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/trunk"]);
    assert.match(says("push origin HEAD:trunk"), /^trunk is the default branch of origin: work reaches main only through a pull request\./);
    assert.equal(says("push origin sage/t9-push"), "passed");
    r.git(["symbolic-ref", "--delete", "refs/remotes/origin/HEAD"]);
  }
  r.git(["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/trunk"]);
  assert.equal(policy.pushProblem(`git -C ${r.repo} push origin HEAD:trunk`, r.repo), undefined, "GitHub's answer (main) wins over the local HEAD when GitHub answers");
});

test("T1530 F-T1530-4: a push that git rewrites to a local path or another GitHub repository passes like a GitHub URL", (t) => {
  const r = repository(t);
  r.commit("a.txt", IDENTITY.email);
  const allowed = process.env.GIT_ALLOW_PROTOCOL;
  delete process.env.GIT_ALLOW_PROTOCOL;
  t.after(() => { process.env.GIT_ALLOW_PROTOCOL = allowed; });
  assert.equal(policy.pushProblem(`git -C ${r.repo} push origin sage/t9-push`, r.repo), undefined, "the insteadOf path of the test repository, with no test setting");
  r.git(["config", "url.https://github.com/acme/other.git.pushInsteadOf", "https://github.com/acme/project.git"]);
  assert.equal(policy.pushProblem(`git -C ${r.repo} push origin sage/t9-push`, r.repo), undefined);
});

test("T1498: the owner check gets each branch that the push writes on the remote, also through HEAD:<name> and a delete", (t) => {
  const r = repository(t);
  r.git(["push", "-q", "origin", "main:sage/t9-old"]);
  const asked = [], owner = (dir, branch) => { asked.push([dir, branch]); return branch === "sage/t7-theirs" ? "sage/t7-theirs belongs to chief C2." : undefined; };
  const says = (words) => policy.pushProblem(`git -C ${r.repo} ${words}`, r.repo, { owner }) ?? "passed";
  assert.equal(says("push origin HEAD:sage/t7-theirs"), "sage/t7-theirs belongs to chief C2.");
  assert.equal(says("push origin sage/t9-push"), "passed");
  assert.equal(says("push origin --delete sage/t9-old"), "passed");
  assert.deepEqual(asked, [[r.repo, "sage/t7-theirs"], [r.repo, "sage/t9-push"], [r.repo, "sage/t9-old"]]);
});

test("T1498 F3: a push to a local folder or a file address passes with no author check, by its path or by a remote; its literal words still decide", (t) => {
  const r = repository(t);
  const other = join(r.bare, "..", "other.git");
  assert.equal(spawnSync("git", ["init", "-q", "--bare", "-b", "main", other], { env: r.env }).status, 0);
  r.git(["remote", "add", "second", other]);
  r.commit("a.txt");
  const says = (words) => policy.pushProblem(`git -C ${r.repo} push ${words}`, r.repo, { identity }) ?? "passed";
  for (const place of [other, `file://${other}`, "second", "../other.git"]) {
    assert.equal(says(`${place} sage/t9-push`), "passed", place);
    assert.match(says(`${place} HEAD:main`), TO_MAIN, place);
    assert.equal(says(`--force ${place} sage/t9-push`), FORCE, place);
  }
  assert.match(says("origin sage/t9-push"), /no-reply identity/);
});

test("T1498 F3: a push that sends a tag is refused, also a tag that git follows; with --no-follow-tags the branch goes alone", (t) => {
  const r = repository(t);
  r.commit("a.txt", IDENTITY.email);
  r.git(["tag", "v1"]);
  r.git(["tag", "-a", "-m", "release", "v2"], IDENTITY.email);
  const before = r.remoteRefs(), says = (words) => policy.pushProblem(`git -C ${r.repo} ${words}`, r.repo, { identity }) ?? "passed";
  const TAG = /^this push sends a tag\. Nothing was sent\. sage mode pushes branches only/;
  for (const words of ["push origin v1", "push origin HEAD:refs/tags/v1", "push --tags origin", "push --follow-tags origin sage/t9-push", "-c push.followTags=true push origin sage/t9-push"]) assert.match(says(words), TAG, words);
  assert.equal(r.remoteRefs(), before);
  assert.equal(says("-c push.followTags=true push --no-follow-tags origin sage/t9-push"), "passed");
  assert.equal(says("push origin sage/t9-push"), "passed", "a plain push sends no tag");
});

test("T1498: the hook's dry run never pushes and runs no pre-push hook, also after --no-dry-run or a last -o that takes the next word", (t) => {
  const r = repository(t);
  r.commit("a.txt", IDENTITY.email);
  const ran = join(r.repo, "..", "pre-push-ran"), hooks = join(r.repo, "..", "hooks");
  mkdirSync(hooks);
  writeFileSync(join(hooks, "pre-push"), `#!/bin/sh\ntouch '${ran}'\n`, { mode: 0o755 });
  r.git(["config", "core.hooksPath", hooks]);
  assert.equal(spawnSync("git", ["-C", r.bare, "config", "receive.advertisePushOptions", "true"], { env: r.env }).status, 0);
  const before = r.remoteRefs();
  assert.equal(policy.pushProblem("git push --no-dry-run origin sage/t9-push -o", r.repo), undefined, "git itself refuses a last -o with no value");
  for (const words of ["push --no-dry-run origin sage/t9-push", "push --verify origin sage/t9-push", "push origin -- sage/t9-push"]) {
    assert.equal(policy.pushProblem(`git -C ${r.repo} ${words}`, r.repo, { identity }), undefined, words);
    assert.equal(r.remoteRefs(), before, words);
  }
  assert.equal(existsSync(ran), false, "the pre-push hook did not run");
});

test("T1498: forms that the old push form refused pass when git sends only the task's branch", (t) => {
  const r = repository(t);
  r.commit("a.txt", IDENTITY.email);
  r.git(["push", "-q", "-u", "origin", "sage/t9-push"]);
  r.commit("b.txt", IDENTITY.email);
  for (const words of ["push", "push origin HEAD", "push -u origin HEAD", "push origin HEAD:sage/t9-push", "push --porcelain origin sage/t9-push", "--no-pager push origin @", "push --recurse-submodules=no origin sage/t9-push"]) {
    assert.equal(policy.pushProblem(`git -C ${r.repo} ${words}`, r.repo, { identity }), undefined, words);
  }
  assert.equal(policy.pushProblem(`cd ${r.repo} && git push origin sage/t9-push 2>&1 | tail -3`, "/"), undefined, "after a cd");
});
