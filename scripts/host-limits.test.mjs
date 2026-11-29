import "./test-env.mjs";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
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
  assert.ok(CLAUDE.PreToolUse.filter((g) => g !== shell).every((g) => g.hooks.every((h) => h.onFailure === undefined) && !/Bash/.test(g.matcher)), "file reads and edits go on when the hook fails (choice 1 A)");
  const slow = copy(CLAUDE);
  slow.PreToolUse[1].hooks[0].timeout = 20;
  assert.match(hostLimitProblems(slow, TIMEOUTS, DEADLINE_SHARE).join("\n"), /timeout 20, but the host-limit table .* says 10 s for Claude/);
  const open = copy(CLAUDE);
  delete open.PreToolUse.find((g) => /Bash/.test(g.matcher)).hooks[0].onFailure;
  assert.match(hostLimitProblems(open, TIMEOUTS, DEADLINE_SHARE).join("\n"), /the shell tools .* need one entry of their own with "onFailure": "block"/);
  const joined = copy(CLAUDE);
  joined.PreToolUse = [{ ...joined.PreToolUse[1], matcher: `${joined.PreToolUse[1].matcher}|Bash|Monitor|PowerShell|mcp__terminal__.*` }];
  assert.match(hostLimitProblems(joined, TIMEOUTS, DEADLINE_SHARE).join("\n"), /need one entry of their own/, "one entry for every tool has no onFailure");
  assert.match(hostLimitProblems(CLAUDE, { ...TIMEOUTS, PreToolUse: 60 }, DEADLINE_SHARE).join("\n"), /TIMEOUTS\.PreToolUse is 60, but the host-limit table .* says 30 s for Codex/);
  assert.match(hostLimitProblems(CLAUDE, TIMEOUTS, 0.9).join("\n"), /DEADLINE_SHARE is 0\.9, but sage-core's host-limits\.mjs says 0\.8/);
});

test("T1214: a logbook lock wait takes the time left of the hook's deadline when that is less than its own 3 s", async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "sage-lock-wait-")));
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
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "sage-deadline-zero-")));
  const path = process.env.PATH;
  t.after(() => { process.env.PATH = path; rmSync(dir, { recursive: true, force: true }); });
  const fakes = join(dir, "bin"), seen = join(dir, "seen.txt");
  mkdirSync(fakes);
  for (const name of ["git", "gh"]) writeFileSync(join(fakes, name), `#!${process.execPath}\nrequire("node:fs").appendFileSync(${JSON.stringify(seen)}, ${JSON.stringify(name)} + " lazy-fetch=" + process.env.GIT_NO_LAZY_FETCH + " " + process.argv.slice(2).join(" ") + "\\n");\n`, { mode: 0o755 });
  process.env.PATH = `${fakes}:${path}`;
  const { createPushPolicy, startDeadline } = await import("../packages/sage-core/index.mjs");
  const push = () => createPushPolicy().pushProblem(`git -C ${dir} push -u origin sage/t9-push`, dir);
  startDeadline("claude", Date.now() - 9000);
  assert.match(push() ?? "passed", /^the hook's 8 s deadline ran out before git config, so it refuses the push\. Nothing was sent\./);
  assert.equal(readFileSync(seen, { encoding: "utf8", flag: "a+" }), "", "no git or gh read started");
  startDeadline("claude");
  push();
  const reads = readFileSync(seen, "utf8").split("\n").filter(Boolean);
  assert.ok(reads.length > 0 && reads.every((line) => !line.startsWith("git ") || line.startsWith("git lazy-fetch=1 ")), reads.join("\n"));
});
