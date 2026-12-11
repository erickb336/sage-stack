import "./test-env.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { stableMove, stableTarget } from "../packages/sage-core/stable.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TOOL = join(ROOT, "plugins/sage/skills/sage/sage.mjs");
const SPY = fileURLToPath(new URL("kill-spy.mjs", import.meta.url));
const json = (path) => JSON.parse(readFileSync(join(ROOT, path), "utf8"));

const sha = (n) => String(n).padStart(40, "c");
const commit = (n, more = "") => ({ sha: sha(n), message: `change ${n} (#${n})\n\n${more}` });
const reverting = (n, of) => ({ ...commit(n, `This reverts commit ${sha(of)}.\n`), reverts: [sha(of)] });
const task = (n, state = "merged") => ({ id: `T${n}`, pr: String(n), state });
const passed = (...ns) => (s) => (ns.map(sha).includes(s) ? "pass" : "pending");
const target = (commits, tasks, findings, ci) => {
  const r = stableTarget(commits, tasks, findings, ci);
  return r.sha === null ? null : commits.findIndex((c) => c.sha === r.sha) + 1;
};

test("T1429: stable's target is the newest commit whose changes are all reviewed clean, with CI passed on main", () => {
  const three = [commit(1), commit(2), commit(3)], all = [task(1), task(2), task(3)];
  assert.equal(target(three, all, [], passed(1, 2, 3)), 3, "every change merged after its reviews, CI passed: the tip");
  assert.equal(target([], all, [], passed()), null, "nothing after stable: stable stays");
  assert.equal(target(three, [task(1), task(2, "reviewing"), task(3)], [], passed(1, 2, 3)), 1, "an unreviewed change holds stable before it");
  assert.equal(target(three, [task(1), task(3)], [], passed(1, 2, 3)), 1, "a commit with no task holds stable before it");
  assert.equal(target([commit(1), { sha: sha(2), message: "a direct commit\n" }, commit(3)], all, [], passed(1, 2, 3)), 1, "a commit with no pull request number holds stable");
  assert.equal(target(three, all, [], passed(1, 2)), 2, "CI pending on the tip: the newest commit with CI passed");
  assert.equal(target(three, all, [], (s) => (s === sha(3) ? "fail" : s === sha(1) ? "pass" : "none")), 1, "CI failed or never ran: stable does not pass it");
  assert.equal(target(three, all, [], () => "unknown"), null, "CI unreadable: stable stays");
});

test("T1429: an open medium or high finding of a change holds stable before it; a low or a closed one does not", () => {
  const three = [commit(1), commit(2), commit(3)], all = [task(1), task(2), task(3)], ci = passed(1, 2, 3);
  for (const severity of ["medium", "high"]) assert.equal(target(three, all, [{ task: "T2", severity, status: "open" }], ci), 1, severity);
  assert.equal(target(three, all, [{ task: "T2", severity: "low", status: "open" }], ci), 3, "a low");
  assert.equal(target(three, all, [{ task: "T2", severity: "high", status: "closed" }, { task: "T2", severity: "medium", status: "dismissed" }], ci), 3, "closed and dismissed");
  assert.equal(target(three, all, [{ task: "T9", severity: "high", status: "open" }], ci), 3, "a finding of a task that is not on main");
});

test("T1429: a reverted change counts only with its revert at or before the target (no revert after the target)", () => {
  const ci = passed(1, 2, 3, 4);
  assert.equal(target([commit(1), commit(2), commit(3), reverting(4, 2)], [task(1), task(2), task(3), task(4)], [], passed(1, 2, 3)), 1,
    "the revert of change 2 is after the newest CI pass: stable stays before change 2, although change 2 was reviewed clean");
  assert.equal(target([commit(1), commit(2), commit(3), reverting(4, 2)], [task(1), task(2, "reviewing"), task(3), task(4)], [], ci), 4,
    "the revert is at the target: the unreviewed change 2 is out of the code, so stable passes it");
  assert.equal(target([commit(1), commit(2), reverting(3, 2), commit(4)], [task(1), task(2, "reviewing"), task(3), task(4)], [], passed(3, 4)), 4,
    "the revert is before the target");
  assert.equal(target([commit(1), commit(2), reverting(3, 2)], [task(1), task(2, "reviewing"), task(3, "reviewing")], [], ci), 1,
    "an unreviewed revert holds stable too");
  assert.equal(target([commit(1), commit(2), commit(3, `This reverts commit ${sha(2)}.\n`)], [task(1), task(2, "reviewing"), task(3)], [], ci), 1,
    "the revert text alone, with no exact revert found in git: stable stays before change 2");
});

test("T1429: when tasks share a pull request, each task on it must be merged with no open medium or high finding, in either row order", () => {
  const one = [commit(1)], ci = passed(1), first = task(1), second = { id: "T5", pr: "1", state: "merged" };
  for (const rows of [[first, second], [second, first]]) {
    assert.equal(target(one, rows, [], ci), 1, "both tasks merged and clean");
    assert.equal(target(one, rows.map((t) => (t.id === "T5" ? { ...t, state: "reviewing" } : t)), [], ci), null, "the other task still reviewing");
    const r = stableTarget(one, rows, [{ task: rows[0].id, severity: "high", status: "open" }], ci);
    assert.equal(r.index, -1, "an open high on the earlier row holds stable");
    assert.equal(r.changes[0].why, `${rows[0].id} has an open medium or high finding`);
  }
});

test("T1429: a revert that is itself reverted puts the change back, so the change must be reviewed clean again", () => {
  const ci = passed(1, 2, 3, 4), tasks = [task(1, "reviewing"), task(2), task(3), task(4)];
  assert.equal(target([commit(1), reverting(2, 1), reverting(3, 2)], tasks, [], ci), null, "change 1 is live again at change 3: stable stays before it");
  assert.equal(target([commit(1), reverting(2, 1), reverting(3, 2)], [task(1), task(2), task(3)], [{ task: "T1", severity: "high", status: "open" }], ci), null, "the same with an open high");
  assert.equal(target([commit(1), reverting(2, 1), reverting(3, 2), reverting(4, 3)], tasks, [], ci), 4, "a third revert takes change 1 out again");
});

function world(t) {
  const base = mkdtempSync(join(tmpdir(), "sage-stable-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const answers = join(base, "gh.json");
  const env = { ...process.env, SAGE_HOME: join(base, "sage"), HOME: join(base, "home"), NODE_OPTIONS: `--import=${JSON.stringify(SPY)}`, SAGE_TEST_KILLS: join(base, "kills"), SAGE_TEST_PIDS: "{}", SAGE_TEST_GH: answers };
  mkdirSync(env.HOME);
  const gitEnv = { ...env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const git = (cwd, ...args) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", env: gitEnv, stdio: ["ignore", "pipe", "pipe"] }).trim();
  const origin = join(base, "origin.git"), project = join(base, "project");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin], { env: gitEnv });
  execFileSync("git", ["init", "-q", "-b", "main", project], { env: gitEnv });
  git(project, "remote", "add", "origin", origin);
  const run = (...args) => spawnSync("node", [TOOL, ...args, "--project", project], { cwd: project, env, encoding: "utf8", timeout: 60_000 });
  const merge = (n) => {
    writeFileSync(join(project, `f${n}.txt`), String(n));
    git(project, "add", ".");
    git(project, "commit", "-q", "-m", `change ${n} (#${n})`);
    git(project, "push", "-q", "origin", "main");
    return git(project, "rev-parse", "HEAD");
  };
  const ci = (checks) => writeFileSync(answers, JSON.stringify({ checks: Object.fromEntries(Object.entries(checks).map(([s, conclusion]) => [s, [{ status: conclusion ? "completed" : "in_progress", conclusion }]])) }));
  const land = (message, files) => {
    for (const [name, text] of Object.entries(files)) text === null ? rmSync(join(project, name)) : writeFileSync(join(project, name), text);
    git(project, "add", "-A");
    git(project, "commit", "-q", "-m", message);
    git(project, "push", "-q", "origin", "main");
    return git(project, "rev-parse", "HEAD");
  };
  const remoteStable = () => git(origin, "rev-parse", "refs/heads/stable");
  const tasks = (states) => {
    for (const _ of states) assert.equal(run("task", "add", "--name", tname(), "--title", "a change", "--size", "small", "--priority", "P2").status, 0);
    const file = join(run("logbook").stdout.trim(), "tasks.tsv");
    const [head, ...rows] = readFileSync(file, "utf8").split("\n"), cols = head.split("\t");
    const set = (row, values) => row.split("\t").map((v, i) => values[cols[i]] ?? v).join("\t");
    writeFileSync(file, [head, ...rows.map((row) => (row ? set(row, { state: states[Number(row.split("\t")[0].slice(1)) - 1], pr: row.split("\t")[0].slice(1) }) : row))].join("\n"));
  };
  return { base, project, origin, git, run, merge, land, ci, tasks, remoteStable };
}

function revertWorld(t, states) {
  const w = world(t);
  const start = w.merge(0);
  w.git(w.project, "push", "-q", "origin", "main:stable");
  assert.equal(w.run("init").status, 0);
  w.tasks(states);
  const feature = w.land("a feature (#1)", { "a.txt": "one\ntwo\n", "b.txt": "b\n" });
  return { ...w, start, feature };
}

test("T1429: a commit that names a revert counts as one only when its change is the exact reverse of the named commit", (t) => {
  const stableOf = (w, ...commits) => {
    w.git(w.project, "fetch", "-q", "origin");
    w.ci(Object.fromEntries([w.feature, ...commits].map((c) => [c, "success"])));
    const view = w.run("stable");
    assert.equal(view.status, 0, view.stderr);
    return view.stdout;
  };
  const held = (w) => new RegExp(`^target: stable stays at ${w.start.slice(0, 7)}$[^]*^waits: ${w.feature.slice(0, 7)} PR 1 T1: T1 is reviewing`, "m");

  const mixed = revertWorld(t, ["reviewing", "merged"]);
  const other = mixed.land(`other work (#2)\n\n* Revert "a feature"\n\nThis reverts commit ${mixed.feature}.\n\n* Revert "Revert a feature"\n\nThis reverts commit ${"d".repeat(40)}.`, { "c.txt": "c\n" });
  assert.match(stableOf(mixed, other), held(mixed), "the revert text of a squash whose change keeps the feature: stable stays before the feature");

  const part = revertWorld(t, ["reviewing", "merged"]);
  const partial = part.land(`revert part of the feature (#2)\n\nThis reverts commit ${part.feature}.\nKeeps the new option.`, { "a.txt": null });
  assert.match(stableOf(part, partial), held(part), "a partial revert: stable stays before the feature");

  const full = revertWorld(t, ["reviewing", "merged"]);
  full.git(full.project, "revert", "--no-commit", full.feature);
  const reverted = full.land(`Revert the feature (#2)\n\nThis reverts commit ${full.feature}.`, {});
  assert.match(stableOf(full, reverted), new RegExp(`^target ${reverted}: 2 commits forward`, "m"), "a full revert takes the feature out, so stable passes both");
});

test("T1429: sage stable reads a long range of main after stable, with long commit messages", (t) => {
  const w = world(t);
  w.merge(0);
  w.git(w.project, "push", "-q", "origin", "main:stable");
  assert.equal(w.run("init").status, 0);
  const count = 600, body = "x".repeat(2000);
  const stream = [];
  for (let n = 1; n <= count; n++) {
    const message = `change ${n} (#${n})\n\n${body}\n`;
    stream.push(`commit refs/heads/main\ncommitter t <t@example.com> ${1_700_000_000 + n} +0000\ndata ${Buffer.byteLength(message)}\n${message}${n === 1 ? "from refs/heads/main^0\n" : ""}\n`);
  }
  execFileSync("git", ["-C", w.project, "fast-import", "--quiet"], { input: stream.join(""), stdio: ["pipe", "ignore", "pipe"] });
  w.git(w.project, "push", "-q", "origin", "main");
  w.git(w.project, "fetch", "-q", "origin");
  w.ci({});
  const view = w.run("stable");
  assert.equal(view.status, 0, view.stderr);
  assert.match(view.stdout, new RegExp(`· ${count} commits on main after stable`));
});

test("T1429: sage stable prints the target; stable move moves a bare remote's stable forward with no force, and only to the target", (t) => {
  const w = world(t);
  const start = w.merge(0);
  w.git(w.project, "push", "-q", "origin", "main:stable");
  assert.equal(w.run("init").status, 0);
  for (let n = 1; n <= 3; n++) assert.equal(w.run("task", "add", "--name", tname(), "--title", `change ${n}`, "--size", "small", "--priority", "P2").status, 0);
  const file = join(w.run("logbook").stdout.trim(), "tasks.tsv");
  const [head, ...rows] = readFileSync(file, "utf8").split("\n"), cols = head.split("\t");
  const set = (row, values) => row.split("\t").map((v, i) => values[cols[i]] ?? v).join("\t");
  writeFileSync(file, [head, ...rows.map((row) => (row ? set(row, { state: row.startsWith("T3\t") ? "reviewing" : "merged", pr: row.split("\t")[0].slice(1) }) : row))].join("\n"));
  const [c1, c2, c3] = [1, 2, 3].map(w.merge);
  w.git(w.project, "fetch", "-q", "origin");
  w.ci({ [c1]: "success", [c2]: "success", [c3]: "success" });

  const view = w.run("stable");
  assert.equal(view.status, 0, view.stderr);
  assert.match(view.stdout, new RegExp(`^stable ${start.slice(0, 7)} · main ${c3.slice(0, 7)} · 3 commits on main after stable`));
  assert.match(view.stdout, new RegExp(`^target ${c2}: 2 commits forward\\. The chief moves it with: sage stable move --sha ${c2}$`, "m"));
  assert.match(view.stdout, new RegExp(`^waits: ${c3.slice(0, 7)} PR 3 T3: T3 is reviewing, not merged after its reviews$`, "m"));
  assert.equal(w.remoteStable(), start, "the read moves nothing");

  const wrong = w.run("stable", "move", "--sha", c1);
  assert.equal(wrong.status, 1);
  assert.match(wrong.stderr, new RegExp(`is not the target of the rule: the target is ${c2}`));
  assert.equal(w.run("stable", "move", "--sha", c3).status, 1, "past an unreviewed change");
  assert.match(w.run("stable", "move", "--sha", c2, "--force").stderr, /stable move takes no --force/);
  assert.equal(w.remoteStable(), start, "a refused move pushes nothing");

  w.ci({ [c1]: "success", [c2]: null });
  assert.match(w.run("stable", "move", "--sha", c2).stderr, new RegExp(`the target is ${c1}[^]*waits: ${c2.slice(0, 7)} PR 2 T2: CI on main: pending`), "CI not passed on main yet");
  w.ci({ [c1]: "success", [c2]: "success" });
  const moved = w.run("stable", "move", "--sha", c2);
  assert.equal(moved.status, 0, moved.stderr);
  assert.equal(w.remoteStable(), c2, "the bare remote's stable is at the target");
  assert.match(moved.stdout, new RegExp(`stable moved ${start.slice(0, 7)} → ${c2.slice(0, 7)}: 2 commits`));

  const back = w.run("stable", "move", "--sha", c1);
  assert.equal(back.status, 1, "a move back is refused");
  assert.match(back.stderr, new RegExp(`${c1.slice(0, 7)} is not the target: no commit after stable ${c2.slice(0, 7)} passes the rule yet`));
  const again = w.run("stable", "move", "--sha", c2);
  assert.equal(again.status, 0, "a move to the SHA that stable holds is done already");
  assert.match(again.stdout, new RegExp(`^stable is already at ${c2.slice(0, 7)}, the newest commit that the rule passes\\. Nothing changed\\.`));
  assert.equal(w.remoteStable(), c2);

  w.git(w.project, "switch", "-q", "-c", "side", start);
  writeFileSync(join(w.project, "side.txt"), "side");
  w.git(w.project, "add", ".");
  w.git(w.project, "commit", "-q", "-m", "a side commit (#9)");
  w.git(w.project, "push", "-q", "origin", "side");
  w.git(w.origin, "update-ref", "refs/heads/stable", w.git(w.project, "rev-parse", "HEAD"));
  const side = w.run("stable", "move", "--sha", c2);
  assert.equal(side.status, 1);
  assert.match(side.stderr, /is not in main's history, so it cannot move forward on main/);
});

test("T1429: each waits line gives the next action: gh that cannot read CI names gh auth status; a commit with no pull request number or no task names who acts", (t) => {
  const w = world(t);
  w.merge(0);
  w.git(w.project, "push", "-q", "origin", "main:stable");
  assert.equal(w.run("init").status, 0);
  w.tasks(["merged"]);
  const c1 = w.merge(1), c2 = w.land("a direct commit", { "d.txt": "d" }), c3 = w.merge(3);
  w.git(w.project, "fetch", "-q", "origin");
  writeFileSync(join(w.base, "gh.json"), JSON.stringify({ fail: "commits/" }));
  const view = w.run("stable");
  assert.equal(view.status, 0, view.stderr);
  assert.deepEqual(view.stdout.split("\n").filter((l) => l.startsWith("waits:")), [
    `waits: ${c1.slice(0, 7)} PR 1 T1: gh could not read CI on main for it. Check gh auth status, then run sage stable again`,
    `waits: ${c2.slice(0, 7)}: no pull request number in its subject, so no task. Next: tell the owner, who moves stable past it by hand or reverts it`,
    `waits: ${c3.slice(0, 7)} PR 3: no task of the logbook has this pull request. Next: add a new task for it, or tell the owner`,
  ]);
});

test("T1429: an ended task keeps its pull request, so a hand-merged pull request never counts as a merged task; an open task still takes one", (t) => {
  const w = world(t);
  w.merge(0);
  w.git(w.project, "push", "-q", "origin", "main:stable");
  assert.equal(w.run("init").status, 0);
  w.tasks(["merged", "abandoned", "reviewing"]);
  const c1 = w.merge(1), hand = w.land("a hand-merged change (#7)", { "h.txt": "h" });
  w.git(w.project, "fetch", "-q", "origin");
  w.ci({ [c1]: "success", [hand]: "success" });
  for (const id of ["T1", "T2"]) {
    for (const args of [["task", id, "set", "pr=7"], ["verdict", id, "--sha", hand, "--kind", "checks-pass", "--pr", "7"]]) {
      const out = w.run(...args);
      assert.notEqual(out.status, 0, `${args.join(" ")} on an ended task must be refused: ${out.stdout}`);
      assert.match(out.stderr + out.stdout, /add a new task/, "the refusal names the next action");
    }
  }
  assert.equal(w.run("task", "T3", "set", "pr=8").status, 0, "an open task still takes a pull request");
  const view = w.run("stable");
  assert.equal(view.status, 0, view.stderr);
  assert.match(view.stdout, new RegExp(`^target ${c1}: 1 commit forward`, "m"), "stable never moves past the hand-merged pull request");
  assert.deepEqual(view.stdout.split("\n").filter((l) => l.startsWith("waits:")), [
    `waits: ${hand.slice(0, 7)} PR 7: no task of the logbook has this pull request. Next: add a new task for it, or tell the owner`,
  ]);
});

test("T1429: a task that was on the pull request before it moved to another one holds stable too", (t) => {
  const w = world(t);
  const start = w.merge(0);
  w.git(w.project, "push", "-q", "origin", "main:stable");
  assert.equal(w.run("init").status, 0);
  w.tasks(["merged", "reviewing"]);
  for (const pr of ["1", "2"]) assert.equal(w.run("task", "T2", "set", `pr=${pr}`).status, 0);
  const c1 = w.merge(1);
  w.git(w.project, "fetch", "-q", "origin");
  w.ci({ [c1]: "success" });
  const view = w.run("stable");
  assert.equal(view.status, 0, view.stderr);
  assert.match(view.stdout, new RegExp(`^target: stable stays at ${start.slice(0, 7)}$`, "m"));
  assert.match(view.stdout, new RegExp(`^waits: ${c1.slice(0, 7)} PR 1 T1, T2: T2 is reviewing, not merged after its reviews$`, "m"));
});

test("T1429: CI on main that failed or has no check runs holds stable; gh that cannot read CI stops the read at its first answer", (t) => {
  const w = world(t);
  const start = w.merge(0);
  w.git(w.project, "push", "-q", "origin", "main:stable");
  assert.equal(w.run("init").status, 0);
  w.tasks(["merged", "merged", "merged"]);
  const [c1, c2, c3] = [1, 2, 3].map(w.merge);
  w.git(w.project, "fetch", "-q", "origin");
  w.ci({ [c1]: "success", [c3]: "failure" });
  const view = w.run("stable");
  assert.equal(view.status, 0, view.stderr);
  assert.match(view.stdout, new RegExp(`^target ${c1}: 1 commit forward`, "m"));
  assert.deepEqual(view.stdout.split("\n").filter((l) => l.startsWith("waits:")), [
    `waits: ${c2.slice(0, 7)} PR 2 T2: no CI check ran on main for it`,
    `waits: ${c3.slice(0, 7)} PR 3 T3: CI on main: fail`,
  ]);

  const log = join(w.base, "gh.log"), answers = join(w.base, "gh.json");
  const reads = (more) => {
    writeFileSync(answers, JSON.stringify({ log, ...more }));
    writeFileSync(log, "");
    const out = w.run("stable");
    assert.equal(out.status, 0, out.stderr);
    assert.match(out.stdout, new RegExp(`^target: stable stays at ${start.slice(0, 7)}$`, "m"));
    return readFileSync(log, "utf8").split("\n").filter((l) => l.includes("check-runs")).length;
  };
  assert.equal(reads({ fail: "commits/" }), 1, "gh fails: one call, not one for each commit");
  assert.equal(reads({ checks: { [c3]: [{ conclusion: "success" }], [c2]: [{ status: "completed", conclusion: "success" }] } }), 1, "a check run with no status: one call");
});

test("T1429: stable move shows the remote's reason when origin rejects the push, and says already at when origin holds the SHA", (t) => {
  const w = world(t);
  const start = w.merge(0);
  w.git(w.project, "push", "-q", "origin", "main:stable");
  assert.equal(w.run("init").status, 0);
  w.tasks(["merged"]);
  const c1 = w.merge(1);
  w.ci({ [c1]: "success" });
  const hook = join(w.origin, "hooks/pre-receive");
  writeFileSync(hook, "#!/bin/sh\necho 'stable is locked today' >&2\nexit 1\n", { mode: 0o755 });
  const refused = w.run("stable", "move", "--sha", c1);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /git push of [0-9a-f]{7} to stable failed \(\[remote rejected\] \(pre-receive hook declined\)\)/);
  assert.equal(w.remoteStable(), start);
  rmSync(hook);

  const raced = (to) => (args, input) => {
    if (args[0] === "push") w.git(w.origin, "update-ref", "refs/heads/stable", to);
    return execFileSync("git", ["-C", w.project, ...args], { encoding: "utf8", input, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"] });
  };
  const refuse = (text) => { throw new Error(text); };
  const move = (git) => stableMove({ git, ci: () => "pass", tasks: [{ id: "T1", pr: "1", state: "merged" }], findings: [], refuse, sha: c1 });
  assert.equal(move(raced(c1)), `stable on origin is already at ${c1.slice(0, 7)}: another move put it there after the fetch. Nothing changed.`);
  assert.equal(w.remoteStable(), c1);
  w.git(w.origin, "update-ref", "refs/heads/stable", start);
  const c2 = w.merge(2);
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
