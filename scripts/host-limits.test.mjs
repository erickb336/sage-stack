import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { DEADLINE_SHARE, TIMEOUTS } from "../plugins/sage-codex/hooks/launch.mjs";
import { hostLimitProblems } from "./host-limits-check.mjs";

const CLAUDE = JSON.parse(readFileSync(fileURLToPath(new URL("../plugins/sage/hooks/claude.json", import.meta.url)), "utf8")).hooks;
const copy = (value) => JSON.parse(JSON.stringify(value));

test("T1214: the host-limit table of sage-core matches Claude's hook timeouts, the shell entry's onFailure and Codex's TIMEOUTS", () => {
  assert.deepEqual(hostLimitProblems(CLAUDE, TIMEOUTS, DEADLINE_SHARE), []);
  const shell = CLAUDE.PreToolUse.find((g) => /Bash/.test(g.matcher));
  assert.deepEqual(shell.hooks.map((h) => h.onFailure), ["block"], "the shell tools' entry blocks when the hook fails");
  const writes = CLAUDE.PreToolUse.find((g) => /Edit/.test(g.matcher));
  assert.deepEqual(writes.hooks.map((h) => h.onFailure), ["block"], "a file write is refused when the hook fails (T1559, the owner's pick)");
  assert.ok(CLAUDE.PreToolUse.filter((g) => g !== shell && g !== writes).every((g) => g.hooks.every((h) => h.onFailure === undefined) && !/Bash|Edit|Write/.test(g.matcher)), "file reads and the agent tools go on when the hook fails (choice 1 A)");
  const loose = copy(CLAUDE);
  delete loose.PreToolUse.find((g) => /Edit/.test(g.matcher)).hooks[0].onFailure;
  assert.match(hostLimitProblems(loose, TIMEOUTS, DEADLINE_SHARE).join("\n"), /the file writes .* need one entry of their own with "onFailure": "block"/);
  const slow = copy(CLAUDE);
  slow.PreToolUse[1].hooks[0].timeout = 20;
  assert.match(hostLimitProblems(slow, TIMEOUTS, DEADLINE_SHARE).join("\n"), /timeout 20, but the host-limit table .* says 10 s for Claude/);
  const open = copy(CLAUDE);
  delete open.PreToolUse.find((g) => /Bash/.test(g.matcher)).hooks[0].onFailure;
  assert.match(hostLimitProblems(open, TIMEOUTS, DEADLINE_SHARE).join("\n"), /the shell tools .* need one entry of their own with "onFailure": "block"/);
  const joined = copy(CLAUDE);
  joined.PreToolUse = [{ ...joined.PreToolUse[2], matcher: `${joined.PreToolUse[2].matcher}|Bash|Monitor|PowerShell|mcp__terminal__.*` }];
  assert.match(hostLimitProblems(joined, TIMEOUTS, DEADLINE_SHARE).join("\n"), /need one entry of their own/, "one entry for every tool has no onFailure");
  assert.match(hostLimitProblems(CLAUDE, { ...TIMEOUTS, PreToolUse: 60 }, DEADLINE_SHARE).join("\n"), /TIMEOUTS\.PreToolUse is 60, but the host-limit table .* says 30 s for Codex/);
  assert.match(hostLimitProblems(CLAUDE, TIMEOUTS, 0.9).join("\n"), /DEADLINE_SHARE is 0\.9, but sage-core's host-limits\.mjs says 0\.8/);
});

test("T1214: a logbook lock wait takes the time left of the hook's deadline when that is less than its own 3 s", async () => {
  const dir = tempDir("sage-lock-wait-");
  try {
    const lock = join(dir, ".lock"), holder = "0b2f4c1e-8a7d-4e3b-9c6a-1d2e3f4a5b6c";
    mkdirSync(lock);
    writeFileSync(join(lock, `${holder}.json`), JSON.stringify({ pid: process.pid, host: hostname(), machineId: "another-machine", start: Date.now(), at: Date.now() }));
    const { withLock } = await import("../plugins/sage/skills/sage/sage.mjs");
    const { startDeadline } = await import("../plugins/sage/core/index.mjs");
    const wait = () => { const from = Date.now(); assert.throws(() => withLock(dir, () => "ran"), /the logbook is busy/); return Date.now() - from; };
    const alone = wait();
    assert.ok(alone >= 2900, `timing-ok: with no deadline, the wait is its own 3 s (saw ${alone} ms)`);
    startDeadline("claude", Date.now() - 7600);
    const late = wait();
    assert.ok(late < 2000, `timing-ok: 0.4 s are left of the 8 s deadline, so the wait ends long before its own 3 s (saw ${late} ms)`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("T1214: a deadline at zero refuses the push before any read starts; with time left, the same push runs its git reads, each with GIT_NO_LAZY_FETCH=1", async (t) => {
  const dir = tempDir("sage-deadline-zero-");
  const path = process.env.PATH;
  const { createPushPolicy, endDeadline, startDeadline } = await import("../packages/sage-core/index.mjs");
  t.after(() => { endDeadline(); process.env.PATH = path; rmSync(dir, { recursive: true, force: true }); });
  const fakes = join(dir, "bin"), seen = join(dir, "seen.txt");
  mkdirSync(fakes);
  for (const name of ["git", "gh"]) writeFileSync(join(fakes, name), `#!${process.execPath}\nrequire("node:fs").appendFileSync(${JSON.stringify(seen)}, ${JSON.stringify(name)} + " lazy-fetch=" + process.env.GIT_NO_LAZY_FETCH + " " + process.argv.slice(2).join(" ") + "\\n");\n`, { mode: 0o755 });
  process.env.PATH = `${fakes}:${path}`;
  const push = () => createPushPolicy().pushProblem(`git -C ${dir} push -u origin sage/t9-push`, dir);
  startDeadline("claude", Date.now() - 9000);
  assert.match(push() ?? "passed", /^the hook could not check this push in time \(the hook's 8 s deadline ran out before the read of the push's settings \(git config\)\), so it refuses the push\. Nothing was sent\. Push again in a minute\. If it is refused again, report it: an agent tells the chief, and the chief tells the user\.$/);
  assert.equal(readFileSync(seen, { encoding: "utf8", flag: "a+" }), "", "no git or gh read started");
  startDeadline("claude");
  push();
  const reads = readFileSync(seen, "utf8").split("\n").filter(Boolean);
  assert.ok(reads.length > 0 && reads.every((line) => !line.startsWith("git ") || line.startsWith("git lazy-fetch=1 ")), reads.join("\n"));
});

test("T1530: a GitHub read slower than SAGE_GH_READ_MS lets a push of the task's branch go on; main and the remote's HEAD that the checkout knows stay refused", async (t) => {
  const dir = tempDir("sage-slow-gh-push-");
  const path = process.env.PATH;
  const { createPushPolicy, endDeadline, startDeadline } = await import("../packages/sage-core/index.mjs");
  t.after(() => { endDeadline(); process.env.PATH = path; delete process.env.SAGE_GH_READ_MS; rmSync(dir, { recursive: true, force: true }); });
  const fakes = join(dir, "bin"), repo = join(dir, "repo"), env = { ...process.env, HOME: dir };
  mkdirSync(fakes);
  writeFileSync(join(fakes, "gh"), `#!${process.execPath}\nAtomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60000);\n`, { mode: 0o755 });
  const bare = join(dir, "origin.git");
  for (const args of [["init", "-q", "-b", "sage/t9-push", repo], ["init", "-q", "--bare", bare], ["-C", repo, "remote", "add", "origin", "https://github.com/acme/project.git"],
    ["-C", repo, "config", `url.${bare}.insteadOf`, "https://github.com/acme/project.git"], ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "start"],
    ["-C", repo, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/trunk"]]) assert.equal(spawnSync("git", args, { env }).status, 0, args.join(" "));
  process.env.PATH = `${fakes}:${path}`;
  process.env.SAGE_GH_READ_MS = "200";
  startDeadline("codex");
  const push = (words) => createPushPolicy().pushProblem(`git -C ${repo} ${words}`, repo) ?? "passed";
  assert.equal(push("push -u origin sage/t9-push"), "passed", "the fake gh waits 60 s; the 200 ms limit ends it, and the push goes on");
  assert.match(push("push origin HEAD:main"), /^work reaches main only through a pull request\./);
  assert.match(push("push origin HEAD:trunk"), /^trunk is the default branch of origin: work reaches main only through a pull request\./, "the default branch that the checkout knows");
});
