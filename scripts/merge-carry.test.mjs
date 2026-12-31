import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { ownDiff } from "../packages/sage-core/checkout-facts.mjs";
import { buildBoardModel, landingRule, readBoardSources } from "../packages/sage-core/index.mjs";
import { keepReport } from "../plugins/sage/skills/sage/sage.mjs";
import { backed, reportFor } from "./verdict-backing.mjs";

const TOOL = fileURLToPath(new URL("../plugins/sage/skills/sage/sage.mjs", import.meta.url));
const SPY = fileURLToPath(new URL("kill-spy.mjs", import.meta.url));
const LAUNCHER = [fileURLToPath(new URL("../plugins/sage/hooks/launcher.mjs", import.meta.url)), "sage-hook.mjs"];
const COUNT_GIT = fileURLToPath(new URL("fixtures/count-git.mjs", import.meta.url));

function world(t, name = "project", ...more) {
  const dir = tempDir("sage-carry-", t);
  const project = join(dir, name);
  execFileSync("git", ["init", "-q", "-b", "main", project]);
  const git = (...args) => execFileSync("git", ["-C", project, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const work = (files, message = "work") => {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(project, name), text);
    git("add", "-A");
    git("commit", "-q", "-m", message);
    return git("rev-parse", "HEAD");
  };
  const fetch = () => git("update-ref", "refs/remotes/origin/main", "main");
  const main = (files) => {
    git("checkout", "-q", "main");
    const sha = work(files, "main");
    git("checkout", "-q", "sage/t1");
    fetch();
    return sha;
  };
  const merge = (what = "main") => (git("merge", "-q", "--no-ff", "--no-edit", what), git("rev-parse", "HEAD"));
  work({ "a.txt": "1\n2\n3\n4\n5\n6\n7\n8\n9\n" }, "base");
  fetch();
  git("checkout", "-q", "-b", "sage/t1");
  const env = { ...process.env, HOME: join(dir, "home"), SAGE_HOME: join(dir, "sage"), SAGE_HOOKS_STATE: join(dir, "hooks"), NODE_OPTIONS: `--import=${JSON.stringify(SPY)}`, SAGE_TEST_KILLS: join(dir, "kills"), SAGE_TEST_PIDS: "{}" };
  const run = (...args) => spawnSync(process.execPath, [TOOL, ...args, "--project", project], { encoding: "utf8", env, timeout: 60_000 });
  const cli = (...args) => {
    const r = run(...args);
    if (r.status) throw Error(`sage ${args.join(" ")} failed: ${r.stderr}`);
    return r.stdout.trim();
  };
  const ok = (...args) => cli(...backed(args, { cli, keep: (fields) => keepReport(project, fields, env) }));
  cli("init");
  ok("task", "add", "--name", "t", "--priority", "P2", "--title", "t", "--size", "small", ...more);
  ok("task", "T1", "set", "branch=sage/t1", "pr=41");
  for (const state of ["briefed", "building", "reviewing"]) ok("task", "T1", "set", `state=${state}`);
  const verdicts = (sha, ...kinds) => kinds.forEach((kind) => ok("verdict", "T1", "--sha", sha, "--kind", kind, "--cycle", "1", "--pr", "41"));
  return {
    project, git, work, main, merge, verdicts, fetch, ok, cli, env,
    reviewed: (sha) => verdicts(sha, "checks-pass", "review-clean", "qa-pass"),
    check: (sha) => cli("merge-check", "--sha", sha, "--pr", "41"),
    refused: (sha, ...more) => {
      const r = run("merge-check", "--sha", sha, "--pr", "41", ...more);
      assert.equal(r.status, 1, `merge-check should refuse ${sha}, printed: ${r.stdout}`);
      return r.stderr.trim();
    },
  };
}

const PICTURE_BYTES = 200_000;
const picture = () => Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n\0", "latin1"), randomBytes(PICTURE_BYTES)]);
const GONE = "git could not read it (exit 128): the folder is not a git clone, or it lacks a head (fetch origin)";
const NO_MAIN = "the checkout records no default branch of origin (no origin/main and no origin/HEAD). Run git remote set-head origin --auto in the project's checkout, then check again";
const carried = (h1) => `T1 may merge: 1 clean cycle, cycles carried from ${h1}: same PR diff, clean remerge, CI passed`;
const notCarried = (h1, why) => `sage: T1: 0 of 1 clean cycles on this SHA; never recorded: review-clean, qa-pass. Run the next cycle of its reviews on this SHA and record each verdict. The cycles of ${h1} do not carry to this SHA: ${why}.`;

test("a: the clean cycle of the reviewed head counts after a clean merge of main, and after a chain of them", (t) => {
  const w = world(t);
  const h1 = w.work({ "src.js": "x\n", "a.txt": "1p\n2\n3\n4\n5\n6\n7\n8\n9\n" });
  w.reviewed(h1);
  w.main({ "other.js": "m\n", "a.txt": "1\n2\n3\n4\n5\n6\n7\n8\n9m\n" });
  const h2 = w.merge();
  w.verdicts(h2, "checks-pass");
  assert.equal(w.check(h2), carried(h1));
  w.main({ "more.js": "n\n" });
  const h3 = w.merge();
  w.verdicts(h3, "checks-pass");
  assert.equal(w.check(h3), carried(h1), "each step is a clean merge of main, so the cycles of h1 still count");
  w.verdicts(h3, "review-clean");
  assert.equal(w.check(h3), carried(h1), "T1430: a clean review on h3 keeps the carry, so the QA of h1 still counts");
});

test("b: no carry when the pull request's own diff changed, also when every merge is clean", (t) => {
  const w = world(t);
  const h1 = w.work({ "src.js": "x\n", "a.txt": "1p\n2\n3\n4\n5\n6\n7\n8\n9\n" });
  w.reviewed(h1);
  w.main({ "a.txt": "1p\n2\n3\n4\n5\n6\n7\n8\n9\n" });
  const h2 = w.merge();
  w.verdicts(h2, "checks-pass");
  assert.equal(w.refused(h2), notCarried(h1, "the pull request's own diff changed (its changed lines, git diff -U0, are not the same)"));
});

test("c: no carry with an edit in the merge, an extra commit, a merge of another branch, a rebase or a conflict resolution", (t) => {
  const w = world(t);
  const top = w.git("rev-parse", "--show-toplevel");
  const h1 = w.work({ "src.js": "x\n", "a.txt": "1\n2p\n3\n4\n5\n6\n7\n8\n9\n" });
  w.reviewed(h1);
  const clean = w.main({ "other.js": "m\n" });
  w.git("merge", "-q", "--no-ff", "--no-commit", "main");
  writeFileSync(join(top, "src.js"), "x\nevil\n");
  w.git("add", "src.js");
  w.git("commit", "-q", "--no-edit");
  const evil = w.git("rev-parse", "HEAD");
  w.verdicts(evil, "checks-pass");
  assert.equal(w.refused(evil), notCarried(h1, `${evil} is not the clean merge of its parents (it resolves a conflict or adds an edit)`));

  w.git("reset", "-q", "--hard", h1);
  w.merge();
  const extra = w.work({ "src.js": "x\ny\n" });
  w.verdicts(extra, "checks-pass");
  assert.equal(w.refused(extra), notCarried(h1, `${extra} is not a merge of two parents`));

  w.git("reset", "-q", "--hard", h1);
  w.git("checkout", "-q", "-b", "side", "main");
  const side = w.work({ "side.js": "unreviewed\n" });
  w.git("checkout", "-q", "sage/t1");
  const stray = w.merge("side");
  w.verdicts(stray, "checks-pass");
  assert.equal(w.refused(stray), notCarried(h1, `${stray} merges ${side}, which is not on origin/main (fetch origin if main moved)`));

  w.git("reset", "-q", "--hard", clean);
  w.git("cherry-pick", h1);
  const rebased = w.git("rev-parse", "HEAD");
  w.verdicts(rebased, "checks-pass");
  assert.equal(w.refused(rebased), notCarried(h1, `${h1} is not on the first-parent line of ${rebased} (a rebase or an amended commit)`));

  w.git("reset", "-q", "--hard", h1);
  const m = w.main({ "a.txt": "1\n2m\n3\n4\n5\n6\n7\n8\n9\n" });
  assert.throws(() => w.merge(), "the merge conflicts");
  writeFileSync(join(top, "a.txt"), "1\n2pm\n3\n4\n5\n6\n7\n8\n9\n");
  w.git("add", "a.txt");
  w.git("commit", "-q", "--no-edit");
  const resolved = w.git("rev-parse", "HEAD");
  w.verdicts(resolved, "checks-pass");
  assert.equal(w.refused(resolved), notCarried(h1, `${resolved} merges ${m} with a conflict`));
});

test("d: no carry without checks-pass on the new head, and a checks-fail there refuses", (t) => {
  const w = world(t);
  const h1 = w.work({ "src.js": "x\n" });
  w.reviewed(h1);
  w.main({ "other.js": "m\n" });
  const h2 = w.merge();
  assert.equal(w.refused(h2), `sage: T1: chief's step: checks-pass (no checks-pass on this SHA). The chief runs the checks on it and records checks-pass. (cycles of ${h1} carry once CI passes: same PR diff, clean remerge)`, "the checks-pass of h1 does not count for h2: the chief's step is left");
  w.verdicts(h2, "checks-fail");
  assert.equal(w.refused(h2), `sage: T1 has 2 gaps on this SHA:\n- T1: cycle 1 found problems on this SHA (checks-fail). Repair, then review the new SHA. (cycles of ${h1} carry once CI passes: same PR diff, clean remerge)\n- T1: chief's step: checks-pass (no checks-pass on this SHA). The chief runs the checks on it and records checks-pass.`, "CI failed on h2");
});

test("e: a git failure refuses: no origin/main, or an earlier head that the clone does not have", (t) => {
  const w = world(t);
  const h1 = w.work({ "src.js": "x\n" });
  w.reviewed(h1);
  w.main({ "other.js": "m\n" });
  const h2 = w.merge();
  w.verdicts(h2, "checks-pass");
  w.git("update-ref", "-d", "refs/remotes/origin/main");
  assert.equal(w.refused(h2), notCarried(h1, NO_MAIN));
  w.fetch();
  assert.equal(w.check(h2), carried(h1), "the same history carries once origin/main is back");
  const gone = "0123456789abcdef0123456789abcdef01234567";
  w.reviewed(gone);
  assert.equal(w.refused(h2), notCarried(gone, GONE));
});

test("f: both boards agree with the merge check on a head whose cycles carry, and refuse on a git doubt (F-T805-1)", (t) => {
  const w = world(t);
  const h1 = w.work({ "src.js": "x\n" });
  w.reviewed(h1);
  for (const state of ["verifying", "verified"]) w.ok("task", "T1", "set", `state=${state}`);
  w.main({ "other.js": "m\n" });
  const h2 = w.merge();
  w.verdicts(h2, "checks-pass");
  assert.equal(w.check(h2), carried(h1));
  const sources = [{ id: "current", path: w.env.SAGE_HOME }];
  const card = () => buildBoardModel(readBoardSources(sources), { landing: landingRule(sources) }).tasks.find((c) => c.id === "T1").mergeCheck;
  assert.deepEqual(card(), { ok: true, text: `The merge check passes on ${h2.slice(0, 7)}. The board does not check the PR's head branch.` }, "the rich board");
  const board = w.cli("board", "all");
  assert.match(board, /\. The board cannot tell if autopilot is on, so the merge waits for you\.\n/, "the chat board");
  assert.match(board, /\nRef: T1 PR 41$/, "the chat board keeps the PR number for the Ref line (T1217)");
  w.git("update-ref", "-d", "refs/remotes/origin/main");
  assert.equal(w.refused(h2), notCarried(h1, NO_MAIN));
  assert.deepEqual(card(), { ok: false, refused: true, text: `The merge check refuses ${h2.slice(0, 7)}. ${notCarried(h1, NO_MAIN).replace(/^sage: /, "")}` }, "the board shows the whole reason of the merge check (F-T1335-51)");
  const chat = w.cli("board", "all");
  assert.ok(chat.includes("\n### Moving now\n- ! t: the merge check refused it, so the chief repairs it.\n"), chat);
  assert.ok(chat.includes("### Needs you\nNothing waits for you."), "F-T1096-8: a refused merge is the chief's to fix, so it is not in Needs you");
  assert.doesNotMatch(chat, /merge waits for you/, "the chat board");
});

test("g: a carried refusal says that the carried cycles and the cycles of this SHA never add up (F-T805-2, T1430)", (t) => {
  const w = world(t);
  const h1 = w.work({ "src.js": "x\n" });
  w.reviewed(h1);
  w.main({ "other.js": "m\n" });
  const h2 = w.merge();
  w.verdicts(h2, "checks-pass");
  assert.equal(w.refused(h2, "--cycles", "2"), `sage: T1: 1 of 2 clean cycles on this SHA. The carried cycles of ${h1} and the cycles of this SHA never add up: run the missing cycles on ${h1}, or all 2 on this SHA. (cycles carried from ${h1}: same PR diff, clean remerge, CI passed)`);
  w.verdicts(h2, "review-clean", "qa-pass");
  assert.equal(w.refused(h2, "--cycles", "2"), `sage: T1: 1 of 2 clean cycles on this SHA. Run the next cycle of its reviews on this SHA and record each verdict.`, "h2's own clean cycle counts, alone: it does not add to the carried one");
});

test("h: a merge attribute of the pull request cannot make a conflict with main look clean (F-T805-4)", (t) => {
  const w = world(t);
  const h1 = w.work({ ".gitattributes": "a.txt merge=union\n", "a.txt": "1\n2\n3\n4\n5\n6\n7\n8\nP\n9\n" });
  w.reviewed(h1);
  const m = w.main({ "a.txt": "1\n2\n3\n4\n5\n6\n7\n8\n\n9\n" });
  const h2 = w.merge();
  w.verdicts(h2, "checks-pass");
  assert.equal(w.refused(h2), notCarried(h1, `${h2} merges ${m} with a conflict`));
});

test("i: no carry over a middle head with a findings verdict of the task, and a carry while no middle head has one (F-T805-9)", (t) => {
  const w = world(t);
  const h1 = w.work({ "src.js": "x\n" });
  w.reviewed(h1);
  w.main({ "m1.js": "m\n" });
  const h2 = w.merge();
  w.verdicts(h2, "checks-pass");
  w.main({ "m2.js": "n\n" });
  const h3 = w.merge();
  w.verdicts(h3, "checks-pass");
  assert.equal(w.check(h3), carried(h1), "h2 has only its checks, so the cycles of h1 carry over it");
  const run = w.cli("run", "add", "T1", "--role", "code-reviewer").split(" ")[0];
  keepReport(w.project, { task: "T1", run, role: "code-reviewer", sha: h2, text: reportFor("findings") }, w.env);
  w.cli("run", "done", run, "--status", "done", "--tokens", "1");
  w.cli("finding", "add", "T1", "--source", "code-reviewer", "--severity", "medium", "--summary", "a lost write", "--run", run, "--class", "other");
  w.cli("verdict", "T1", "--sha", h2, "--kind", "findings", "--cycle", "1", "--pr", "41", "--run", run);
  w.cli("finding", "triage", "T1", "F-T1-1", "fix");
  w.cli("finding", "close", "T1", "F-T1-1");
  assert.equal(w.refused(h3), notCarried(h1, `${h2}, between them, has a findings or qa-fail verdict of the task, which the carry would skip`));
});

function forgeGraph(w, commit, extra) {
  w.git("-c", "commitGraph.generationVersion=1", "commit-graph", "write", "--reachable");
  const file = join(w.project, ".git", "objects", "info", "commit-graph"), buf = readFileSync(file), at = {};
  for (let o = 8; buf.readUInt32BE(o); o += 12) at[buf.toString("latin1", o, o + 4)] = Number(buf.readBigUInt64BE(o + 4));
  const oids = Array.from({ length: buf.readUInt32BE(at.OIDF + 255 * 4) }, (_, i) => buf.toString("hex", at.OIDL + i * 20, at.OIDL + i * 20 + 20));
  const data = at.CDAT + oids.indexOf(commit) * 36;
  buf.writeUInt32BE(oids.indexOf(extra), data + 24);
  buf.writeUInt32BE(((1000 << 2) | (buf.readUInt32BE(data + 28) & 3)) >>> 0, data + 28);
  rmSync(file);
  writeFileSync(file, buf);
  assert.equal(w.git("rev-list", "--parents", "-n", "1", commit).split(" ").length, 3, "the test's own git reads the forged parent");
}

for (const forge of ["grafts", "commit-graph"]) test(`j: a forged parent in the clone's ${forge} cannot put an unreviewed commit on origin/main (F-T805-8)`, (t) => {
  const w = world(t);
  const h1 = w.work({ "src.js": "x\n" });
  w.reviewed(h1);
  w.git("checkout", "-q", "-b", "side", "main");
  const side = w.work({ "side.js": "unreviewed\n" });
  w.git("checkout", "-q", "sage/t1");
  const m = w.main({ "other.js": "m\n" });
  const stray = w.merge("side");
  w.verdicts(stray, "checks-pass");
  const refusal = notCarried(h1, `${stray} merges ${side}, which is not on origin/main (fetch origin if main moved)`);
  assert.equal(w.refused(stray), refusal, "before the forgery");
  if (forge === "grafts") writeFileSync(join(w.project, ".git", "info", "grafts"), `${m} ${w.git("rev-parse", `${m}^`)} ${side}\n`);
  else forgeGraph(w, m, side);
  assert.equal(w.git("merge-base", "--is-ancestor", side, m), "", "the test's own git now sees side on main");
  assert.equal(w.refused(stray), refusal, "sage reads the real parents");
});

test("F-T1159-9: the carry's merge-tree writes no object into the checkout, from the merge check or from the board", (t) => {
  const w = world(t);
  const h1 = w.work({ "src.js": "x\n" });
  w.reviewed(h1);
  for (const state of ["verifying", "verified"]) w.ok("task", "T1", "set", `state=${state}`);
  const main = w.main({ "other.js": "m\n" });
  const edited = w.git("commit-tree", `${h1}^{tree}`, "-p", h1, "-p", main, "-m", "a merge that drops main's file");
  w.git("update-ref", "refs/heads/sage/t1", edited);
  w.verdicts(edited, "checks-pass");
  const objects = () => w.git("count-objects", "-v").split("\n").filter((line) => /^(?:count|in-pack): /.test(line)).join(", ");
  const before = objects();
  assert.equal(w.refused(edited), notCarried(h1, `${edited} is not the clean merge of its parents (it resolves a conflict or adds an edit)`), "the check made the clean merge's tree, which no commit of the checkout has");
  assert.equal(objects(), before, "the merge check wrote no object into the checkout");
  const sources = [{ id: "current", path: w.env.SAGE_HOME }];
  assert.equal(buildBoardModel(readBoardSources(sources), { landing: landingRule(sources) }).tasks.find((c) => c.id === "T1").mergeCheck.ok, false, "the board read the same merge");
  assert.equal(objects(), before, "the board wrote no object into the checkout");
});

test("F-T1168-4: the cycles carry when the checkout path has a colon (the list separator of Git's alternate object folders), a quote or a backslash", (t) => {
  const w = world(t, "with:colon \"quote\\back");
  const h1 = w.work({ "src.js": "x\n" });
  w.reviewed(h1);
  w.main({ "other.js": "m\n" });
  const h2 = w.merge();
  w.verdicts(h2, "checks-pass");
  assert.equal(w.check(h2), carried(h1));
});

test("T1197: a merge into main after the head's last CI that changed the same file refuses the head; after a clean merge of main and CI on the new head, the cycles carry and the check passes", (t) => {
  const w = world(t);
  const h1 = w.work({ "src.js": "x\n", "a.txt": "1p\n2\n3\n4\n5\n6\n7\n8\n9\n" });
  w.reviewed(h1);
  w.main({ "a.txt": "1\n2\n3\n4\n5\n6\n7\n8\n9m\n" });
  const h2 = w.merge();
  const answers = join(w.project, "..", "github.json");
  writeFileSync(answers, JSON.stringify({ files: ["src.js", "a.txt"], dates: { [h1]: "2026-11-21T02:00:00Z", [h2]: "2026-11-21T03:00:00Z" }, merged: [{ number: 50, merged: "2026-11-21T02:30:00Z", files: ["a.txt", "b.txt"] }] }));
  w.env.SAGE_TEST_GH = answers;
  assert.match(w.refused(h1), /^sage: PR 41 changes files that a merge into main after its last CI also changed: PR 50 \(a\.txt\)\. .*Merge main into the branch, wait for CI to pass on the new head/);
  w.verdicts(h2, "checks-pass");
  assert.equal(w.check(h2), carried(h1));
  writeFileSync(answers, JSON.stringify({ fail: "pulls?state=closed" }));
  assert.match(w.refused(h2), /^sage: the merge check cannot read from GitHub .*fake gh: pulls\?state=closed failed.*so it refuses the merge/);
});

test("T1430 k: the cycles carry when main changes a line near the pull request's change (as PR 763 on 2026-12-11), and the note says so (T1479)", (t) => {
  const w = world(t);
  const h1 = w.work({ "src.js": "x\n", "a.txt": "1p\n2\n3\n4\n5\n6\n7\n8\n9\n" });
  w.reviewed(h1);
  w.main({ "a.txt": "1\n2\n3m\n4\n5\n6\n7\n8\n9\n" });
  const h2 = w.merge();
  assert.equal(w.git("show", "--remerge-diff", "--format=", h2), "", "a clean merge: no hand resolution");
  w.verdicts(h2, "checks-pass");
  assert.equal(w.check(h2), `${carried(h1)}; main changed lines next to the PR's change, so a review can check that its meaning holds`, "T1479 (F-T1479-1): the -U3 diff differs, so the note tells the chief that main changed lines next to the PR's change");
});

test("T1430 l: a clean review verdict on the merged head keeps the carried cycles; a findings verdict there ends the carry", (t) => {
  const w = world(t);
  const h1 = w.work({ "src.js": "x\n" });
  w.reviewed(h1);
  w.main({ "other.js": "m\n" });
  const h2 = w.merge();
  w.verdicts(h2, "checks-pass", "review-clean");
  assert.equal(w.check(h2), carried(h1), "the extra clean review adds to the evidence: the QA of h1 still counts");
  const run = w.cli("run", "add", "T1", "--role", "qa").split(" ")[0];
  keepReport(w.project, { task: "T1", run, role: "qa", sha: h2, text: reportFor("qa-fail") }, w.env);
  w.cli("run", "done", run, "--status", "done", "--tokens", "1");
  w.cli("finding", "add", "T1", "--source", "qa", "--severity", "medium", "--summary", "main broke the feature", "--run", run, "--class", "other");
  w.cli("verdict", "T1", "--sha", h2, "--kind", "qa-fail", "--cycle", "1", "--pr", "41", "--run", run);
  assert.match(w.refused(h2), new RegExp(`The cycles of ${h1} do not carry to this SHA: it has a findings or qa-fail verdict of its own, so only its own cycles count\\.`));
});

const mergedOnGithub = (w, head) => {
  w.git("update-ref", "refs/remotes/origin/sage/t1", head);
  w.git("checkout", "-q", "main");
  w.git("branch", "-q", "-D", "sage/t1");
};
const walk = (w, state) => spawnSync(process.execPath, [TOOL, "task", "T1", "set", `state=${state}`, "--project", w.project], { encoding: "utf8", env: w.env, timeout: 60_000 });

test("T1479 m: after a clean merge of main with the same -U0 own diff and CI on the new head, the merge check and the state walk to merged agree", (t) => {
  const w = world(t);
  const h1 = w.work({ "src.js": "x\n", "a.txt": "1p\n2\n3\n4\n5\n6\n7\n8\n9\n" });
  w.reviewed(h1);
  w.ok("task", "T1", "set", "state=verifying");
  w.main({ "other.js": "m\n", "a.txt": "1\n2\n3m\n4\n5\n6\n7\n8\n9\n" });
  const h2 = w.merge();
  w.verdicts(h2, "checks-pass");
  const near = `${carried(h1)}; main changed lines next to the PR's change, so a review can check that its meaning holds`;
  assert.equal(w.check(h2), near, "only the -U3 diff differs");
  mergedOnGithub(w, h2);
  assert.equal(w.check(h2), near, "the merge check reads the project's checkout, so the branch need not be there");
  const r = walk(w, "merged");
  assert.equal(r.stderr, "", "the walk verifying → verified → merged takes the carried cycles");
  assert.equal(r.status, 0);
  assert.match(w.cli("task", "T1"), /^T1 merged /);
});

for (const [name, make] of [
  ["a changed own diff", (w) => {
    w.main({ "a.txt": "1p\n2\n3\n4\n5\n6\n7\n8\n9\n" });
    return [w.merge(), "the pull request's own diff changed (its changed lines, git diff -U0, are not the same)"];
  }],
  ["a merge conflict", (w) => {
    const m = w.main({ "a.txt": "1\n2m\n3\n4\n5\n6\n7\n8\n9\n" });
    assert.throws(() => w.merge(), "the merge conflicts");
    writeFileSync(join(w.git("rev-parse", "--show-toplevel"), "a.txt"), "1p\n2m\n3\n4\n5\n6\n7\n8\n9\n");
    w.git("add", "a.txt");
    w.git("commit", "-q", "--no-edit");
    const head = w.git("rev-parse", "HEAD");
    return [head, `${head} merges ${m} with a conflict`];
  }],
]) test(`T1479 n: ${name} refuses the merge check and the state walk to merged`, (t) => {
  const w = world(t);
  const h1 = w.work({ "src.js": "x\n", "a.txt": "1p\n2\n3\n4\n5\n6\n7\n8\n9\n" });
  w.reviewed(h1);
  w.ok("task", "T1", "set", "state=verifying");
  const [h2, why] = make(w);
  w.verdicts(h2, "checks-pass");
  assert.equal(w.refused(h2), notCarried(h1, why));
  mergedOnGithub(w, h2);
  const r = walk(w, "merged");
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), `sage: T1 walks verifying → merged and stops at verifying → verified: T1 is not verified on ${h2.slice(0, 7)}: ${notCarried(h1, why).replace(/^sage: /, "")} Nothing changed.`);
  assert.match(w.cli("task", "T1"), /^T1 verifying /);
});

test("T1683 o: one merge check reads the own diff of each head once and never asks git for the bytes of a picture, also with two tasks on the pull request", (t) => {
  const w = world(t);
  w.main({ "logo.png": picture() });
  w.merge();
  const h1 = w.work({ "src.js": "x\n", "logo.png": picture(), "new.png": picture() });
  w.ok("task", "add", "--name", "u", "--priority", "P2", "--title", "u", "--size", "small");
  w.ok("task", "T2", "set", "branch=sage/t1", "pr=41");
  for (const state of ["briefed", "building", "reviewing"]) w.ok("task", "T2", "set", `state=${state}`);
  const both = (sha, ...kinds) => { for (const task of ["T1", "T2"]) for (const kind of kinds) w.ok("verdict", task, "--sha", sha, "--kind", kind, "--cycle", "1", "--pr", "41"); };
  both(h1, "checks-pass", "review-clean", "qa-pass");
  w.main({ "other.js": "m\n" });
  const h2 = w.merge();
  both(h2, "checks-pass");
  const r = spawnSync(process.execPath, [`--import=${COUNT_GIT}`, TOOL, "merge-check", "--sha", h2, "--pr", "41", "--project", w.project], { encoding: "utf8", env: w.env, timeout: 60_000 });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.split(carried(h1).slice("T1 ".length)).length - 1, 2, `both tasks carry: ${r.stdout}`);
  const calls = JSON.parse(/^git calls: (.*)$/m.exec(r.stderr)[1]);
  const diffs = calls.filter(({ args }) => args.includes("diff-tree")), bytes = calls.reduce((sum, call) => sum + call.bytes, 0);
  t.diagnostic(`${calls.length} git calls, ${diffs.length} of them diff-tree, ${bytes} bytes of output`);
  assert.equal(diffs.length, 2, "one own diff for each of the two heads");
  assert.ok(bytes < PICTURE_BYTES, `the whole output of git (${bytes} bytes) is smaller than one picture (${PICTURE_BYTES} bytes)`);
});

test("T1683 p: no carry when main made one of the pull request's picture changes too: a changed, an added, a deleted picture and a changed file mode", (t) => {
  const w = world(t);
  const at = (name) => join(w.project, name), [changed, added] = [picture(), picture()];
  const base = w.main({ "changed.png": picture(), "deleted.png": picture(), "mode.png": picture() });
  w.merge();
  const cases = {
    "a changed picture": () => writeFileSync(at("changed.png"), changed),
    "an added picture": () => writeFileSync(at("added.png"), added),
    "a deleted picture": () => rmSync(at("deleted.png")),
    "a changed file mode": () => chmodSync(at("mode.png"), 0o755),
  };
  for (const change of Object.values(cases)) change();
  const h1 = w.work({ "src.js": "x\n" });
  w.reviewed(h1);
  for (const [name, change] of Object.entries(cases)) {
    w.git("reset", "-q", "--hard", h1);
    w.git("branch", "-q", "-f", "main", base);
    w.git("checkout", "-q", "main");
    change();
    w.main({});
    const h2 = w.merge();
    w.verdicts(h2, "checks-pass");
    assert.equal(w.refused(h2), notCarried(h1, "the pull request's own diff changed (its changed lines, git diff -U0, are not the same)"), name);
  }
});

function heads(t) {
  const w = world(t);
  const base = { ".gitattributes": "*.lock -diff\n*.pic diff\n", "a.png": picture(), "b.lock": "1\n2\n", "c.pic": Buffer.from([0, 1, 10]), "d.js": "1\n\n3\n4\n\n6\n7\n8\n9\n10\n11\n12\n13" };
  const main = w.main(base);
  w.git("reset", "-q", "--hard", main);
  const head = (from, change) => {
    w.git("reset", "-q", "--hard", from);
    change((name) => join(w.project, name));
    return w.work({}, "head");
  };
  return { w, main, head };
}
const write = (name, bytes) => (at) => writeFileSync(at(name), bytes);
const odd = " a b\tc\n\"d\\.png";
const [one, two] = [picture(), picture()];

const DIFFERENT = [
  ["a changed picture has other bytes", write("a.png", one), write("a.png", two)],
  ["an added picture has other bytes", write("new.png", one), write("new.png", two)],
  ["a picture is deleted on one head and changed on the other", (at) => rmSync(at("a.png")), write("a.png", one)],
  ["an added picture has another mode", write("new.png", one), (at) => { writeFileSync(at("new.png"), one); chmodSync(at("new.png"), 0o755); }],
  ["a changed picture has another mode", write("a.png", one), (at) => { writeFileSync(at("a.png"), one); chmodSync(at("a.png"), 0o755); }],
  ["a picture with a space, a tab, a newline, a quote and a backslash in its name has other bytes", write(odd, one), write(odd, two)],
  ["a text file that an attribute calls binary has other text", write("b.lock", "1\n2a\n"), write("b.lock", "1\n2b\n")],
  ["a picture that an attribute calls text has another byte after a zero byte", write("c.pic", Buffer.from([0, 0xfe, 10])), write("c.pic", Buffer.from([0, 0xff, 10]))],
  ["a line has other text after a carriage return", write("e.txt", "a\r@@ 1\n"), write("e.txt", "a\r@@ 2\n")],
  ["a line has another indent", write("e.py", "if a:\n  b\nc\n"), write("e.py", "if a:\n  b\n  c\n")],
];

test("T1683 q: the own diffs of two heads are not the same when one file is another change, also a picture or another binary file", (t) => {
  const { w, main, head } = heads(t);
  const own = (change) => ownDiff(w.project, main, head(main, (at) => { change(at); writeFileSync(at("other.js"), "same\n"); })).own;
  assert.deepEqual(DIFFERENT.filter(([, first, second]) => own(first) === own(second)).map(([name]) => name), [], "these cases compare as the same change");
});

test("T1683 r: the own diff stays the same when main changes other lines of the same files, and near tells a change of main within three lines", (t) => {
  const { w, main, head } = heads(t);
  w.git("config", "diff.suppressBlankEmpty", "true");
  const text = readFileSync(join(w.project, "d.js"), "utf8"), own = (at) => writeFileSync(at("d.js"), readFileSync(at("d.js"), "utf8").replace("\n4\n", "\n4p\n").replace("\n11\n", "\n11p\n"));
  const reviewed = ownDiff(w.project, main, head(main, (at) => { own(at); writeFileSync(at("a.png"), one); }));
  const onMain = (change) => {
    const moved = head(main, (at) => writeFileSync(at("d.js"), change(text)));
    return ownDiff(w.project, moved, head(moved, (at) => { own(at); writeFileSync(at("a.png"), one); }));
  };
  assert.deepEqual(onMain((before) => `0\n0\n0\n0\n${before}`.replace("\n1\n", "\n1m\n")).own, reviewed.own, "new line numbers");
  for (const [name, change] of [["a blank line next to it", (before) => before.replace("3\n4", "\n3\n4")], ["the end of the file with no newline", (before) => `${before}\n`]]) {
    const now = onMain(change);
    assert.equal(now.own, reviewed.own, name);
    assert.notEqual(now.near, reviewed.near, name);
  }
});

const BRIEF = ["GOAL", "SCOPE", "CONTEXT", "DECISIONS", "ACCEPTANCE", "VERIFY", "BUDGET", "FORBIDDEN", "REPORT", "STANDING"].map((field) => `${field} the test's text`).join("\n");
const FOUND = "\n- K1 medium src.js:1 an empty name saves a row\n  proof: npm test\n  saw: not ok 1 empty name";
function reviewers(w, by = "chief") {
  const send = (event) => {
    const r = spawnSync(process.execPath, LAUNCHER, { input: JSON.stringify({ session_id: "s1", cwd: w.project, ...event }), encoding: "utf8", env: w.env, timeout: 60_000 });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout) : undefined;
  };
  const start = (role, agent_id, input, actor) => {
    const out = send({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_use_id: `call-${agent_id}`, tool_input: { subagent_type: `sage:${role}`, run_in_background: true, ...input }, ...actor });
    assert.notEqual(out?.hookSpecificOutput?.permissionDecision, "deny", out?.hookSpecificOutput?.permissionDecisionReason);
    send({ hook_event_name: "PostToolUse", tool_name: "Agent", tool_use_id: `call-${agent_id}`, tool_response: { status: "async_launched", agentId: agent_id }, ...actor });
    return { agent_id, agent_type: `sage:${role}` };
  };
  send({ hook_event_name: "UserPromptSubmit", prompt: "sage mode" });
  if (by === "lead") w.cli("run", "add", "T1", "--role", "lead");
  const lead = by === "lead" ? start("lead", "lead-a", { name: "lead-T1", description: "lead-T1", prompt: BRIEF }) : {};
  return (role, names, findings = "none") => {
    const command = ["run", "add", "T1", "--role", role], stdout = w.cli(...command), run = stdout.split(" ")[0];
    if (by === "lead") send({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: `node ${TOOL} ${command.join(" ")}` }, tool_response: { stdout, stderr: "", interrupted: false }, ...lead });
    const agent = start(role, `child-${run}`, { name: run, description: role, prompt: `Run ${run} · task T1\n${BRIEF}` }, lead);
    const text = reportFor(role === "qa" ? "qa-pass" : "review-clean", { findings, ...(findings === "none" ? {} : { result: role === "qa" ? "FAIL" : "FINDINGS" }) }).replace("BRANCH none", `BRANCH sage/t1, head ${names}`);
    assert.equal(send({ hook_event_name: "SubagentStop", ...agent, stop_hook_active: false, last_assistant_message: text })?.decision, undefined);
    return { run, said: w.cli("run", "done", run, "--status", "done", "--tokens", "1") };
  };
}
const ledgerOf = (w) => {
  const [head, ...rows] = readFileSync(join(w.cli("logbook"), "ledger.tsv"), "utf8").trimEnd().split("\n").map((row) => row.split("\t"));
  return rows.map((row) => Object.fromEntries(head.map((name, i) => [name, row[i]])));
};
const verdictOf = (w, run) => ledgerOf(w).filter((r) => r.run === run).map(({ kind, sha, cycle }) => [kind, sha, cycle]);

for (const by of ["chief", "lead"]) test(`T1685 s: after a clean merge of main, the missing cycle on the earlier head, with reviewers that the ${by} started, gets its verdicts there and counts`, (t) => {
  const w = world(t, "project", "--risk", "auth");
  const h1 = w.work({ "src.js": "x\n" });
  w.verdicts(h1, "checks-pass", "review-clean", "security-clean", "qa-pass");
  w.main({ "other.js": "m\n" });
  const h2 = w.merge();
  w.verdicts(h2, "checks-pass");
  assert.match(w.refused(h2), new RegExp(`run the missing cycles on ${h1}`));
  const review = reviewers(w, by);
  for (const [role, kind] of [["code-reviewer", "review-clean"], ["security-reviewer", "security-clean"], ["qa", "qa-pass"]]) {
    const { run, said } = review(role, h1);
    assert.deepEqual(verdictOf(w, run), [[kind, h1, "2"]], said);
  }
  if (by === "lead") w.cli("run", "done", "R7", "--status", "done", "--tokens", "1");
  assert.equal(w.check(h2), carried(h1).replace("1 clean cycle", "2 clean cycles"));
});

test("T1685 t: a report on the merged head's branch backs no verdict when it names a commit of another task, one that is no ancestor, or an earlier head whose cycles do not carry", (t) => {
  const w = world(t), review = reviewers(w);
  const h1 = w.work({ "src.js": "x\n", "a.txt": "1\n2p\n3\n4\n5\n6\n7\n8\n9\n" });
  w.reviewed(h1);
  w.git("checkout", "-q", "-b", "sage/t2", "main");
  const other = w.work({ "two.js": "t\n" });
  w.git("checkout", "-q", "sage/t1");
  const amended = w.git("commit-tree", `${h1}^{tree}`, "-p", "main", "-m", "the head before an amend");
  w.main({ "other.js": "m\n" });
  const clean = w.merge();
  const none = (name, named) => {
    const tip = w.git("rev-parse", "HEAD"), { run, said } = review("code-reviewer", named);
    assert.ok(said.includes(`${run}'s no verdict: ${run}'s report names ${named.slice(0, 7)} as its head, and the hook saw it review ${tip.slice(0, 7)}: the report and the hook disagree.`), `${name}: ${said}`);
    assert.deepEqual(verdictOf(w, run), [], name);
  };
  none("a commit of another task", other);
  none("no ancestor of the tip", amended);
  w.work({ "src.js": "x\ny\n" });
  none("a repair commit after the merge", h1);
  w.git("reset", "-q", "--hard", clean);
  w.main({ "a.txt": "1\n2m\n3\n4\n5\n6\n7\n8\n9\n" });
  assert.throws(() => w.merge(), "the merge conflicts");
  w.work({ "a.txt": "1\n2p\n3\n4\n5\n6\n7\n8\n9\n" }, "a resolved conflict");
  none("a merge with a conflict", h1);
});

test("T1685 u: a findings verdict on the earlier head after a clean merge of main is recorded there, and the merged head does not merge", (t) => {
  const w = world(t);
  const h1 = w.work({ "src.js": "x\n" });
  w.reviewed(h1);
  w.main({ "other.js": "m\n" });
  const h2 = w.merge();
  w.verdicts(h2, "checks-pass");
  assert.equal(w.check(h2), carried(h1));
  const { run, said } = reviewers(w)("code-reviewer", h1, FOUND);
  assert.match(said, /verdict waits for the triage of F-T1-1 \(medium\)/);
  w.cli("finding", "triage", "T1", "F-T1-1", "fix");
  assert.deepEqual(verdictOf(w, run), [["findings", h1, "2"]]);
  assert.match(w.refused(h2), /cycle 2 found problems on this SHA \(findings\)\. Repair, then review the new SHA\./);
});
