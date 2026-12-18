import "./test-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { mainOverlap, pullRequestHead } from "../packages/sage-core/pull-request.mjs";

const PR_632 = { number: 632, merged: "2026-11-21T02:50:50Z", files: ["README.md", "docs/assets/board-walkthrough-dark.gif", "docs/assets/board-walkthrough-light.gif", "docs/assets/shared-dark.svg", "docs/assets/shared-light.svg", "docs/guide/using-sage.md", "scripts/board-walkthrough.mjs", "scripts/graphics.mjs"] };
const PR_634 = { number: 634, head: "a6ce6e4b85616802df00a7d0393dae7d6cbc0fd4", committed: "2026-11-21T02:28:15Z", files: ["README.md", "docs/assets/board-tour.mp4", "scripts/board-walkthrough-browser.test.mjs", "scripts/board-walkthrough.mjs", "scripts/board-walkthrough.test.mjs"] };
const PR_635 = { number: 635, merged: "2026-11-21T04:09:40Z", files: ["packages/sage-core/state.mjs"] };
const PR_630 = { number: 630, merged: null, updated: "2026-11-21T05:00:00Z", files: ["README.md"] };
const MAIN_MERGED = "b".repeat(40);
const many = (n, at) => Array.from({ length: n }, (_, i) => `${at}/file-${i}.txt`);

function github({ dates = { [PR_634.head]: PR_634.committed }, closed = [PR_632, PR_635], mine = PR_634, fail } = {}) {
  const calls = [], prs = new Map([mine, ...closed].map((p) => [p.number, p]));
  const gh = (args) => {
    const path = args[1].replace("repos/{owner}/{repo}/", "");
    calls.push(path);
    if (fail && path.startsWith(fail)) throw new Error(`gh api ${fail} failed: HTTP 502`);
    let m;
    if ((m = /^pulls\/(\d+)$/.exec(path))) return { base: "main", changed: prs.get(+m[1]).changed ?? prs.get(+m[1]).files.length };
    if ((m = /^pulls\/(\d+)\/files\?per_page=100$/.exec(path)) && args.includes("--paginate")) { const f = prs.get(+m[1]).files; return Array.isArray(f) ? f.slice(0, 3000) : f; }
    if (path.startsWith("commits/")) return { date: dates[path.slice(-40)] };
    if (path === "pulls?state=closed&base=main&sort=updated&direction=desc&per_page=100") return closed.map(({ number, merged, updated, sha = null }) => ({ number, merged, updated: updated ?? merged, sha }));
    throw new Error(`no fake answer for ${args.join(" ")}`);
  };
  return { gh, calls };
}

test("T1197: PR 634 is refused, because PR 632 merged after its last CI and changed the same files; the refusal names the files, the merge and the fix", () => {
  const said = mainOverlap(634, PR_634.head, "/nowhere", {}, github({ closed: [PR_632, PR_635, PR_630] }).gh);
  assert.match(said, /PR 632 \(README\.md, scripts\/board-walkthrough\.mjs\)/);
  assert.doesNotMatch(said, /PR 635|PR 630/, "a merge that changed other files, and a closed pull request that never merged, are not named");
  assert.match(said, /Merge main into the branch, wait for CI to pass on the new head/);
});

test("T1197: a PR passes when no merge after its last CI changed one of its files", () => {
  assert.equal(mainOverlap(634, PR_634.head, "/nowhere", {}, github({ closed: [PR_635, PR_630] }).gh), "");
  assert.equal(mainOverlap(634, PR_634.head, "/nowhere", {}, github({ closed: [{ ...PR_632, merged: "2026-11-21T02:00:00Z" }] }).gh), "", "a merge before the head's commit time was in the head's CI run");
});

test("T1197: after a merge of main into the branch, the new head holds PR 632, so the check passes on it", () => {
  const { gh } = github({ dates: { [PR_634.head]: PR_634.committed, [MAIN_MERGED]: "2026-11-21T03:00:00Z" } });
  assert.notEqual(mainOverlap(634, PR_634.head, "/nowhere", {}, gh), "", "the old head still fails");
  assert.equal(mainOverlap(634, MAIN_MERGED, "/nowhere", {}, gh), "");
});

test("T1197: when the check cannot read GitHub, it refuses and gives the reason; it never passes", () => {
  for (const fail of ["pulls/634", "commits/", "pulls?state=closed", "pulls/634/files", "pulls/632/files"]) {
    const said = mainOverlap(634, PR_634.head, "/nowhere", {}, github({ fail }).gh);
    assert.match(said, /cannot read from GitHub .* HTTP 502.*so it refuses the merge/, fail);
  }
  assert.match(mainOverlap(634, PR_634.head, "/nowhere", {}, github({ dates: {} }).gh), /cannot read from GitHub/, "a head with no commit time on GitHub is refused");
});

test("F-T1197-1: an overlap in a file past the first 100 of a large PR, or of a large merge, is found; a list that GitHub cuts short refuses", () => {
  const big = { ...PR_634, files: [...many(150, "mine"), "scripts/board-walkthrough.mjs"] };
  assert.match(mainOverlap(634, PR_634.head, "/nowhere", {}, github({ mine: big }).gh), /PR 632 \(scripts\/board-walkthrough\.mjs\)/, "the PR's 151st file overlaps");
  const bigMerge = { ...PR_632, files: [...many(320, "theirs"), "README.md"] };
  assert.match(mainOverlap(634, PR_634.head, "/nowhere", {}, github({ closed: [bigMerge] }).gh), /PR 632 \(README\.md\)/, "the merge's 321st file overlaps");
  const cut = { ...PR_634, files: many(3000, "mine"), changed: 3100 };
  assert.match(mainOverlap(634, PR_634.head, "/nowhere", {}, github({ mine: cut }).gh), /cannot read from GitHub .*3000 of the 3100 changed files of PR 634.*so it refuses the merge/);
  const cutMerge = { ...PR_632, files: many(3001, "theirs") };
  assert.match(mainOverlap(634, PR_634.head, "/nowhere", {}, github({ closed: [cutMerge] }).gh), /cannot read from GitHub .*PR 632 has 3000 or more changed files.*so it refuses the merge/);
});

test("F-T1197-2: the merges come from GitHub's list of pull requests by update time, not from the search index, and only when a merge came after the head are file lists read", () => {
  const { gh, calls } = github({ closed: [PR_630] });
  assert.equal(mainOverlap(634, PR_634.head, "/nowhere", {}, gh), "");
  assert.deepEqual(calls, ["pulls/634", `commits/${PR_634.head}`, "pulls?state=closed&base=main&sort=updated&direction=desc&per_page=100"]);
  const full = Array.from({ length: 100 }, (_, i) => ({ number: 1000 + i, merged: null, updated: "2026-11-21T05:00:00Z", files: [] }));
  assert.match(mainOverlap(634, PR_634.head, "/nowhere", {}, github({ closed: full }).gh), /100 or more pull requests into main closed or changed after the head a6ce6e4 of PR 634/, "a full page of updates after the head may hide a merge, so it refuses");
  assert.equal(mainOverlap(634, PR_634.head, "/nowhere", {}, github({ closed: [...full.slice(1), { ...PR_632, merged: "2026-11-20T00:00:00Z", updated: "2026-11-20T00:00:00Z" }] }).gh), "", "a full page that reaches past the head time holds every merge after it");
});

test("F-T1197-6: a merge with no merge time, no number or no file list refuses with a reason; it never passes in silence", () => {
  assert.equal(mainOverlap(634, PR_634.head, "/nowhere", {}, github({ closed: [{ ...PR_632, files: ["other.txt"] }] }).gh), "", "the same merge with a full record and no shared file passes");
  for (const [closed, why] of [
    [[{ number: 632, updated: "2026-11-21T03:00:00Z" }], "no merge time"],
    [[{ number: 632, merged: "soon", updated: "2026-11-21T03:00:00Z" }], "a bad merge time"],
    [[{ merged: PR_632.merged, updated: PR_632.merged }], "no number"],
    [[{ ...PR_632, files: null }], "no file list"],
  ]) assert.match(mainOverlap(634, PR_634.head, "/nowhere", {}, github({ closed }).gh), /cannot read from GitHub .*so it refuses the merge/, why);
});

function mainLine(t) {
  const dir = mkdtempSync(join(tmpdir(), "sage-main-line-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repo = join(dir, "repo"), env = { ...process.env, HOME: join(dir, "home"), GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  mkdirSync(repo);
  const git = (...args) => {
    const r = spawnSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8", env });
    assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const commit = (...files) => {
    for (const file of files) mkdirSync(dirname(join(repo, file)), { recursive: true }), writeFileSync(join(repo, file), `${file} ${Math.random()}\n`);
    git("add", ...files);
    git("commit", "-q", "-m", files.join(" "));
    return git("rev-parse", "HEAD");
  };
  git("init", "-q", "-b", "main");
  return { dir, repo, env, git, commit };
}

function laterMerges(t) {
  const m = mainLine(t);
  const before = m.commit("start.txt");
  m.git("checkout", "-q", "-b", "topic");
  m.commit("README.md", "scripts/board-walkthrough.mjs");
  m.git("checkout", "-q", "main");
  m.commit("main-only.txt");
  m.git("merge", "-q", "--no-ff", "-m", "Merge pull request #640", "topic");
  const merged = m.git("rev-parse", "HEAD");
  m.commit("scripts/graphics.mjs");
  const rebased = m.commit("docs/assets/board-tour.mp4");
  return { ...m, before, merged, rebased };
}

const LOCAL = { [PR_634.head]: PR_634.committed };
const listed = (w, extra = []) => [{ number: 600, merged: "2026-11-21T01:00:00Z", sha: w.before }, { number: 640, merged: "2026-11-21T02:40:00Z", sha: w.merged }, { number: 641, merged: "2026-11-21T03:10:00Z", sha: w.rebased }, ...extra];
const noMergeFiles = (gh) => (args, what) => {
  if (/^repos\/\{owner\}\/\{repo\}\/pulls\/(?:600|64[0-2])\/files/.test(args[1])) throw new Error(`the local read must give the files of later merges, but ${args[1]} was read from GitHub`);
  return gh(args, what);
};

test("T1214: the later merges' files come from main's first-parent line in this checkout: a merge commit and each commit of a rebase merge count", (t) => {
  const w = laterMerges(t);
  const mine = { ...PR_634, files: ["README.md", "scripts/graphics.mjs", "docs/assets/board-tour.mp4", "own.txt"] };
  const said = mainOverlap(634, PR_634.head, w.repo, {}, noMergeFiles(github({ dates: LOCAL, closed: listed(w), mine }).gh));
  assert.match(said, /^PR 634 changes files that merges into main after its last CI also changed: PR 640 \(README\.md\); PR 641 \(scripts\/graphics\.mjs, docs\/assets\/board-tour\.mp4\)\./, "PR 640 is a merge commit; PR 641 is a rebase merge of two commits, and GitHub names only its last");
  const clear = { ...PR_634, files: ["own.txt", "main-only-other.txt"] };
  assert.equal(mainOverlap(634, PR_634.head, w.repo, {}, noMergeFiles(github({ dates: LOCAL, closed: listed(w), mine: clear }).gh)), "", "no shared file passes");
});

test("T1214: a checkout without the newest merge refuses and says to fetch; a shallow checkout refuses too; the hook never fetches", (t) => {
  const w = laterMerges(t);
  const stale = listed(w, [{ number: 642, merged: "2026-11-21T04:00:00Z", sha: "c".repeat(40) }]);
  assert.match(mainOverlap(634, PR_634.head, w.repo, {}, github({ dates: LOCAL, closed: stale }).gh), /^this checkout does not have main's merge ccccccc \(PR 642\), so it cannot read the files of the later merges\. Nothing merged\. Run git fetch origin, then merge again\.$/);
  const shallow = join(w.dir, "shallow");
  assert.equal(spawnSync("git", ["clone", "-q", "--depth", "2", `file://${w.repo}`, shallow], { env: w.env, encoding: "utf8" }).status, 0);
  const head = spawnSync("git", ["-C", shallow, "rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim();
  const near = [{ number: 640, merged: "2026-11-21T01:00:00Z", sha: spawnSync("git", ["-C", shallow, "rev-parse", "HEAD~1"], { encoding: "utf8" }).stdout.trim() }, { number: 641, merged: "2026-11-21T03:10:00Z", sha: head }];
  assert.match(mainOverlap(634, PR_634.head, shallow, {}, github({ dates: LOCAL, closed: near }).gh), /^this checkout is shallow, so it cannot read the files of the later merges into main\. Nothing merged\. Run git fetch --unshallow origin, then merge again\.$/);
});

test("T1214: with no merge before the head in GitHub's list, the files come from GitHub; a merge in the same second as the head counts as later (F-T1214-2)", () => {
  const same = { number: 650, merged: PR_634.committed, files: ["README.md"] };
  const { gh, calls } = github({ closed: [same] });
  assert.match(mainOverlap(634, PR_634.head, "/nowhere", {}, gh), /PR 650 \(README\.md\)/, "the merge's second equals the head commit's second");
  assert.ok(calls.includes("pulls/650/files?per_page=100"), "no merge before the head, so GitHub gives the files");
  assert.equal(mainOverlap(634, PR_634.head, "/nowhere", {}, github({ closed: [{ ...same, merged: "2026-11-21T02:28:14Z" }] }).gh), "", "one second before the head: the head's CI holds it");
});

test("T1214 F-T1214-17: a git read that fails for another reason than a missing merge says Nothing merged and gives git's error, with no fetch step", (t) => {
  const w = laterMerges(t), plain = join(w.dir, "not-a-checkout");
  mkdirSync(plain);
  const said = mainOverlap(634, PR_634.head, plain, {}, github({ dates: LOCAL, closed: listed(w) }).gh);
  assert.match(said, /^the merge check cannot read the files of the later merges into main from git in this checkout \(git rev-parse: fatal: not a git repository.*\), so it refuses the merge\. Nothing merged\. Tell the user\.$/);
  assert.doesNotMatch(said, /fetch/);
});

test("T1214 F-T1214-16, T1314 F-T1314-1: when the deadline runs out before the read of the PR's head, or inside the merge check's own logbook reads, the answer gives the same next step as the other deadline refusals", async (t) => {
  const core = await import("../plugins/sage/core/index.mjs"), tool = await import("../plugins/sage/skills/sage/sage.mjs");
  t.after(() => core.endDeadline());
  for (const [read, answer] of [
    ["gh pr view 41", (env, dir) => tool.mergeAnswer("a".repeat(40), env, { pr: "41", project: dir, session: "s1" })],
    ["git rev-parse", (env, dir) => tool.mergeCheck("a".repeat(40), env, { project: dir })],
  ]) {
    const dir = mkdtempSync(join(tmpdir(), "sage-late-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    core.startDeadline("claude", Date.now() - 9000);
    const { ok, reason } = answer({ ...process.env, HOME: dir, SAGE_HOME: join(dir, "sage") }, dir);
    assert.deepEqual({ ok, reason }, { ok: false, reason: `the hook's 8 s deadline ran out before ${read}. Nothing merged. Run the merge again in a minute; if it fails again, tell the user.` });
  }
});

test("T1214 F-T1214-24 F-T1214-27: a GitHub read of the merge check that runs out says that nothing merged and to merge again in a minute, not to check the gh login", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sage-slow-merge-gh-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fakes = join(dir, "bin");
  mkdirSync(fakes);
  writeFileSync(join(fakes, "gh"), `#!${process.execPath}\nAtomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60000);\n`, { mode: 0o755 });
  const env = { ...process.env, HOME: dir, SAGE_HOME: join(dir, "sage"), PATH: `${fakes}:${process.env.PATH}` };
  const slow = (what) => new RegExp(`^${what} did not answer in 3 seconds\\. Nothing merged\\. Run the merge again in a minute; if it fails again, tell the user\\.$`);
  const said = mainOverlap(634, PR_634.head, dir, env);
  assert.match(said, slow("gh api repos/\\{owner\\}/\\{repo\\}/pulls/634"), "the read of the later merges");
  assert.doesNotMatch(said, /logged in/);
  const tool = await import("../plugins/sage/skills/sage/sage.mjs");
  const { ok, reason } = tool.mergeAnswer("a".repeat(40), env, { pr: "41", project: dir, session: "s1" });
  assert.equal(ok, false);
  assert.match(reason, slow("gh pr view 41"), "the read of the PR's head");
});

test("F-T1534-3: a SAGE_GH_READ_MS that is not a positive whole number keeps the default gh limit, so a gh read times out with its own message and never throws a range error", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sage-gh-limit-")), answers = join(dir, "gh.json");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(answers, JSON.stringify({ view: { headRefName: "sage/t1", isCrossRepository: false }, sleep: 60_000 }));
  for (const limit of ["1.5", "Infinity", String(2 ** 53)]) {
    assert.throws(() => pullRequestHead(41, dir, { ...process.env, SAGE_TEST_GH: answers, SAGE_GH_READ_MS: limit }), { message: "gh pr view 41 did not answer in 3 seconds" }, limit);
  }
});
