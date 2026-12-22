import { tempDir } from "./test-env.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { spawnSync as rawSpawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { keepReport } from "../plugins/sage/skills/sage/sage.mjs";
import { reportFor } from "./verdict-backing.mjs";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const LAUNCHER = [at("../plugins/sage/hooks/launcher.mjs"), "sage-hook.mjs"];
const TOOL = at("../plugins/sage/skills/sage/sage.mjs"), CODEX_TOOL = at("../plugins/sage-codex/skills/sage/sage.mjs");
const GATE = at("../plugins/sage-codex/hooks/gate-hook.mjs");
const MARK = "QZV-SECRET";
const spawnSync = (command, args, options) => rawSpawnSync(command, args, { timeout: 60_000, killSignal: "SIGKILL", encoding: "utf8", ...options });
const BRIEF = ["GOAL build the form", "SCOPE src/", "CONTEXT none", "DECISIONS none", "ACCEPTANCE it works", "VERIFY npm test", "BUDGET 1 hour of agent time",
  "FORBIDDEN no merge", "REPORT the report of the sage:report skill", "STANDING read the standing orders"].join("\n");
const denied = (out) => out?.hookSpecificOutput?.permissionDecision === "deny";
const rows = (dir, name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8").trimEnd().split("\n").map((line) => JSON.parse(line)) : []);

function project(t) {
  const dir = tempDir("sage-eval-record-", t);
  const folder = join(dir, "project");
  const env = { ...process.env, HOME: join(dir, "home"), SAGE_HOME: join(dir, "sage"), SAGE_HOOKS_STATE: join(dir, "hooks"), CODEX_HOME: join(dir, "codex") };
  mkdirSync(env.HOME);
  const git = (...args) => spawnSync("git", ["-C", folder, ...args]).stdout.trim();
  spawnSync("git", ["init", "-q", "-b", "main", folder]);
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "start");
  git("update-ref", "refs/remotes/origin/main", "main");
  const send = (event) => {
    const r = spawnSync("node", LAUNCHER, { input: JSON.stringify({ session_id: "s1", cwd: folder, ...event }), env });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout) : undefined;
  };
  const sage = (...args) => {
    const r = spawnSync("node", [TOOL, ...args, "--project", folder], { env });
    assert.equal(r.status, 0, `sage ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  send({ hook_event_name: "UserPromptSubmit", prompt: "sage mode" });
  sage("init");
  sage("task", "add", "--name", tname(), "--priority", "P2", "--title", "example", "--size", "small");
  const logbook = sage("logbook");
  return { dir, folder, env, git, send, sage, logbook };
}

function lead(p) {
  p.sage("task", "T1", "set", "state=briefed");
  p.sage("run", "add", "T1", "--role", "lead");
  const start = { subagent_type: "sage:lead", name: "lead-T1", description: "lead-T1", prompt: BRIEF, run_in_background: true };
  assert.ok(!denied(p.send({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: start, tool_use_id: "start-lead" })));
  p.send({ hook_event_name: "PostToolUse", tool_name: "Agent", tool_use_id: "start-lead", tool_response: { status: "async_launched", agentId: "lead-1" } });
  p.send({ hook_event_name: "SubagentStart", agent_id: "lead-1", agent_type: "sage:lead" });
  return { agent_id: "lead-1", agent_type: "sage:lead" };
}

function helper(p, by, run, type) {
  const spawn = { subagent_type: type, name: run, description: `${type} for ${run}`, prompt: BRIEF, run_in_background: true };
  const out = p.send({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: spawn, tool_use_id: `spawn-${run}`, ...by });
  assert.ok(!denied(out), `${type} starts: ${out?.hookSpecificOutput?.permissionDecisionReason}`);
  p.send({ hook_event_name: "PostToolUse", tool_name: "Agent", tool_use_id: `spawn-${run}`, tool_response: { status: "async_launched", agentId: `child-${run}` }, ...by });
  p.send({ hook_event_name: "SubagentStart", agent_id: `child-${run}`, agent_type: type });
  return { agent_id: `child-${run}`, agent_type: type };
}

test("the Claude hook keeps each refusal in the logbook with its time, rule, hard rule, first program word, role, task and run, and with no other word of the refused call (F-T1559-1)", (t) => {
  const p = project(t), by = lead(p);
  assert.ok(denied(p.send({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: `node ${TOOL} log T1 ${MARK}-1 --why ${MARK}-2` }, ...by })));
  const add = `node ${TOOL} run add T1 --role implementer --branch sage/t1-example`;
  const asked = p.send({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: add }, ...by });
  assert.ok(!denied(asked), asked?.hookSpecificOutput?.permissionDecisionReason);
  const added = spawnSync("node", [TOOL, "run", "add", "T1", "--role", "implementer", "--branch", "sage/t1-example"], { cwd: p.folder, env: p.env });
  p.send({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: add }, tool_response: { stdout: added.stdout, stderr: added.stderr, interrupted: false }, ...by });
  const child = helper(p, by, "R2", "sage:implementer");
  assert.ok(denied(p.send({ hook_event_name: "PreToolUse", tool_name: "SendMessage", tool_input: { to: "lead-1", message: `${MARK}-3 the words of a message` }, ...child })));
  assert.ok(denied(p.send({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: { subagent_type: "sage:qa", name: "main", description: `main ${MARK}-4`, prompt: BRIEF }, agent_id: "other-1", agent_type: "sage:qa" })));
  assert.ok(!denied(p.send({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "git status" }, ...child })), "an allowed call keeps no row");
  assert.ok(denied(p.send({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: `cd /tmp && cat ~/.aws/${MARK}-5 > /tmp/${MARK}-6` }, ...child })), "hard rule 1");
  const kept = rows(p.logbook, "refusals.jsonl");
  assert.deepEqual(kept.map(({ at, ...row }) => row), [
    { provider: "claude", event: "PreToolUse", tool: "Bash", rule: "logbook-write-lead", hard: "", program: "node", role: "lead", task: "T1", run: "R1" },
    { provider: "claude", event: "PreToolUse", tool: "SendMessage", rule: "agent-message", hard: "", program: "", role: "implementer", task: "T1", run: "R2" },
    { provider: "claude", event: "PreToolUse", tool: "Agent", rule: "reserved-name", hard: "", program: "", role: "qa", task: "", run: "" },
    { provider: "claude", event: "PreToolUse", tool: "Bash", rule: "settings-read", hard: "1", program: "cat", role: "implementer", task: "T1", run: "R2" },
  ]);
  for (const row of kept) assert.ok(Math.abs(Date.parse(row.at) - Date.now()) < 10 * 60_000, "the time of the refusal");
  t.diagnostic(`refusals.jsonl:\n${readFileSync(join(p.logbook, "refusals.jsonl"), "utf8")}`);
  assert.ok(!readFileSync(join(p.logbook, "refusals.jsonl"), "utf8").includes(MARK), "no word of a refused call");
});

test("the Codex gate keeps each refusal in the logbook with its rule, hard rule, first program word, role, task and run from the agent's name, and with no other word of the refused call (F-T1559-1)", (t) => {
  const p = project(t);
  const transcript = join(p.dir, "child.jsonl");
  writeFileSync(transcript, `${JSON.stringify({ type: "session_meta", payload: { id: "child", agent_path: "/root/sage_qa_t1_r1" } })}\n`);
  const gate = (event) => {
    const r = spawnSync(process.execPath, [GATE], { input: JSON.stringify({ session_id: "019a0000-0000-7000-8000-000000000001", turn_id: "t1", cwd: p.folder, model: "m", permission_mode: "default",
      hook_event_name: "PreToolUse", tool_use_id: "call_1", agent_id: "agent-1", agent_type: "worker", transcript_path: transcript, ...event }), env: p.env });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout) : undefined;
  };
  assert.ok(denied(gate({ tool_name: "Bash", tool_input: { command: `${process.execPath} ${CODEX_TOOL} log T1 ${MARK}-1 --why ${MARK}-2 --project ${p.folder}` } })));
  assert.equal(gate({ tool_name: "Bash", tool_input: { command: "git status" } }), undefined, "an allowed call keeps no row");
  assert.ok(denied(gate({ tool_name: "Bash", tool_input: { command: `cd /tmp && cat ~/.aws/${MARK}-5 > /tmp/${MARK}-6` } })), "hard rule 1");
  assert.ok(denied(gate({ tool_name: "mcp__terminal__run_in_terminal", tool_input: { command: `cat ~/.aws/${MARK}-7`, cwd: p.folder } })), "hard rule 1 in a terminal tool");
  const kept = rows(p.logbook, "refusals.jsonl");
  assert.deepEqual(kept.map(({ at, ...row }) => row), [
    { provider: "codex", event: "PreToolUse", tool: "Bash", rule: "logbook-write-agent", hard: "", program: "node", role: "qa", task: "T1", run: "R1" },
    { provider: "codex", event: "PreToolUse", tool: "Bash", rule: "settings-read", hard: "1", program: "cat", role: "qa", task: "T1", run: "R1" },
    { provider: "codex", event: "PreToolUse", tool: "mcp__terminal__run_in_terminal", rule: "settings-read", hard: "1", program: "cat", role: "qa", task: "T1", run: "R1" },
  ], "F-T1559-30: a terminal tool's row names the role, task and run");
  assert.ok(!readFileSync(join(p.logbook, "refusals.jsonl"), "utf8").includes(MARK), "no word of a refused call");
});

const table = (logbook, name) => {
  const [head, ...lines] = readFileSync(join(logbook, `${name}.tsv`), "utf8").trimEnd().split("\n"), cols = head.split("\t");
  return lines.map((line) => Object.fromEntries(cols.map((col, i) => [col, line.split("\t")[i] ?? ""])));
};
function built(t) {
  const p = project(t);
  const commit = (message, ...parents) => {
    const sha = p.git("-c", "user.name=t", "-c", "user.email=t@t", "commit-tree", "main^{tree}", ...parents.flatMap((parent) => ["-p", parent]), "-m", message);
    p.git("update-ref", "refs/heads/sage/t1-example", sha);
    return sha;
  };
  p.sage("task", "T1", "set", "state=briefed", "branch=sage/t1-example");
  const reviewed = (sha, report) => {
    const id = /^(R[1-9]\d*) running/.exec(p.sage("run", "add", "T1", "--role", "code-reviewer"))[1];
    keepReport(p.folder, { task: "T1", run: id, role: "code-reviewer", sha, text: report }, p.env);
    p.sage("run", "done", id, "--status", "done", "--tokens", "1");
    return id;
  };
  return { ...p, commit, reviewed, heads: () => rows(p.logbook, "heads.jsonl").map(({ at, ...row }) => row) };
}

test("run done keeps each review run's own result and the head that it read, from its kept report", (t) => {
  const p = built(t), sha = p.commit("work", p.git("rev-parse", "main"));
  const ids = [
    p.reviewed(sha, reportFor("review-clean")),
    p.reviewed(sha, reportFor("findings")),
    p.reviewed(sha, reportFor("review-clean", { findings: "\n- K1 low a label is long" })),
    p.reviewed(sha, reportFor("findings", { findings: "\n- K1 high the form loses data\n  proof: npm test\n  saw: not ok 1" })),
    p.reviewed("", "RESULT maybe"),
  ];
  const runs = table(p.logbook, "runs");
  assert.deepEqual(ids.map((id) => runs.find((r) => r.id === id)).map((r) => [r.result, r.result_sha]),
    [["clean", sha], ["medium", sha], ["low", sha], ["high", sha], ["unreadable", ""]]);
  t.diagnostic(`runs.tsv id, role, status, result, result_sha:\n${ids.map((id) => runs.find((r) => r.id === id)).map((r) => [r.id, r.role, r.status, r.result, r.result_sha].join("\t")).join("\n")}`);
});

test("a push that replaces a reviewed head keeps one row with the head's verdicts, the open fixes and the cause that the state tool reads from git and the logbook", (t) => {
  const p = built(t), base = p.git("rev-parse", "main");
  const first = p.commit("work", base);
  p.sage("verdict", "T1", "--sha", first, "--kind", "review-clean", "--run", p.reviewed(first, reportFor("review-clean")));
  p.sage("finding", "add", "T1", "--source", "code-reviewer", "--severity", "medium", "--summary", "the form loses a row", "--run", "R1", "--class", "other");
  p.sage("finding", "triage", "T1", "F-T1-1", "fix");
  const second = p.commit("fix the form", first);
  p.sage("observe", "T1", "files");
  p.sage("observe", "T1", "files");
  p.sage("verdict", "T1", "--sha", second, "--kind", "review-clean", "--run", p.reviewed(second, reportFor("review-clean")));
  p.sage("finding", "close", "T1", "F-T1-1");
  const side = p.git("-c", "user.name=t", "-c", "user.email=t@t", "commit-tree", "main^{tree}", "-p", base, "-m", "main moves");
  const third = p.commit("merge main", second, side);
  p.sage("observe", "T1", "files");
  p.sage("verdict", "T1", "--sha", third, "--kind", "review-clean", "--run", p.reviewed(third, reportFor("review-clean")));
  const fourth = p.commit("start again", base);
  p.sage("observe", "T1", "files");
  const fixing = (medium) => ({ high: 0, medium, low: 0 });
  assert.deepEqual(p.heads(), [
    { task: "T1", pr: "", from: first, to: second, cause: "fix of medium or high findings", verdicts: ["review-clean"], round: "0", state: "briefed", fixing: fixing(1), merges: 0, ancestor: true },
    { task: "T1", pr: "", from: second, to: third, cause: "main merge", verdicts: ["review-clean"], round: "0", state: "briefed", fixing: fixing(0), merges: 1, ancestor: true },
    { task: "T1", pr: "", from: third, to: fourth, cause: "rewrite", verdicts: ["review-clean"], round: "0", state: "briefed", fixing: fixing(0), merges: 0, ancestor: false },
  ]);
  t.diagnostic(`heads.jsonl:\n${readFileSync(join(p.logbook, "heads.jsonl"), "utf8")}`);
});

test("task set cause= keeps the merged task or pull request that let in the bug that a task fixes", (t) => {
  const p = project(t);
  for (const [value, kept] of [["T7", "T7"], ["PR 632", "PR 632"], ["PR632", "PR 632"], ["unknown", "unknown"], ["none", ""]]) {
    p.sage("task", "T1", "set", `cause=${value}`);
    assert.equal(table(p.logbook, "tasks")[0].cause ?? "", kept, value);
  }
  const r = spawnSync("node", [TOOL, "task", "T1", "set", "cause=the login form", "--project", p.folder], { env: p.env });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /cause= names the merged task or pull request/);
  assert.match(p.sage("task", "add", "--name", tname(), "--priority", "P2", "--title", "fix the form", "--size", "small", "--kind", "bug-fix"), / · if the bug came in with a merged task, record it: sage task T2 set cause=<T>/);
  assert.doesNotMatch(p.sage("task", "add", "--name", tname(), "--priority", "P2", "--title", "a new form", "--size", "small", "--kind", "ui"), /cause=/);
});
