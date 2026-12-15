import "./test-env.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, watch, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { actorOptions, sage as claudeRun, logbookView, markStart, queueOf, storeDir } from "../plugins/sage/skills/sage/sage.mjs";
import { tool } from "../plugins/sage-codex/skills/sage/sage.mjs";
import { gate, takeProof, verifyCapacity } from "../plugins/sage-codex/hooks/gate-hook.mjs";
import { capacityRequest } from "./fixtures/capacity-request.mjs";
import { briefHook, recordBrief } from "../plugins/sage-codex/hooks/brief-hook.mjs";
import { handle as codexMode } from "../plugins/sage-codex/hooks/sage-codex-hook.mjs";
import { buildBoardModel, readBoardSources } from "../packages/sage-core/index.mjs";
import { TABLES } from "../packages/sage-core/logbook-fields.mjs";

const CLAUDE_TOOL = fileURLToPath(new URL("../plugins/sage/skills/sage/sage.mjs", import.meta.url));
const CODEX_TOOL = fileURLToPath(new URL("../plugins/sage-codex/skills/sage/sage.mjs", import.meta.url));
const LAUNCHER = [fileURLToPath(new URL("../plugins/sage/hooks/launcher.mjs", import.meta.url)), "sage-hook.mjs"];
const WAIT = fileURLToPath(new URL("../plugins/sage/hooks/wait.mjs", import.meta.url));
const BRIEF = ["GOAL", "SCOPE", "CONTEXT", "DECISIONS", "ACCEPTANCE", "VERIFY", "BUDGET", "FORBIDDEN", "REPORT", "STANDING"].map((f) => `${f}: the ${f.toLowerCase()}.`).join("\n");
const CLAUDE = "claude-chief-session", CODEX = "019a0000-0000-7000-8000-0000000000c2";
const timeout = 60_000;

function world(t) {
  const base = mkdtempSync(join(tmpdir(), "sage-queue-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const env = { ...process.env, HOME: join(base, "home"), CLAUDE_CONFIG_DIR: join(base, "claude"), CODEX_HOME: join(base, "codex"), SAGE_SHARED_HOME: join(base, "shared"), SAGE_HOOKS_STATE: join(base, "hooks"), SAGE_TEST_PIDS: "{}" };
  delete env.SAGE_HOME;
  const project = join(base, "project");
  mkdirSync(project);
  const git = (...args) => execFileSync("git", args, { cwd: project, env: { ...env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" }, stdio: "ignore" });
  git("init", "-q", "-b", "main");
  git("commit", "-q", "--allow-empty", "-m", "first");
  const claude = (...args) => claudeRun([...args, "--project", project, ...actorOptions(project, args, { native: CLAUDE }, env)], env);
  const codex = (...args) => tool.sage([...args, "--project", project, ...tool.actorOptions(project, args, { native: CODEX }, env)], env);
  const runs = () => {
    const [head, ...lines] = readFileSync(join(storeDir(project, env), "runs.tsv"), "utf8").replace(/\n+$/, "").split("\n"), cols = head.split("\t");
    return { cols, rows: lines.map((line) => Object.fromEntries(line.split("\t").map((cell, i) => [cols[i], cell]))) };
  };
  const hook = (event) => {
    const r = spawnSync("node", LAUNCHER, { input: JSON.stringify({ session_id: CLAUDE, cwd: project, ...event }), encoding: "utf8", env, timeout });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout) : undefined;
  };
  const spawnCodex = (task_name) => gate({ hook_event_name: "PreToolUse", session_id: CODEX, turn_id: "t1", cwd: project, model: "m", permission_mode: "default",
    tool_name: "collaborationspawn_agent", tool_use_id: `call_${task_name}`, transcript_path: null, tool_input: { task_name, message: "go", fork_turns: "none" } }, { mode: () => ({ sage: true }), env });
  return { base, env, project, claude, codex, runs, hook, spawnCodex };
}
const denied = (out) => (out?.hookSpecificOutput?.permissionDecision === "deny" ? out.hookSpecificOutput.permissionDecisionReason : undefined);
const context = (out) => out?.hookSpecificOutput?.additionalContext ?? "";
const claudeSpawn = (run, task) => ({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_use_id: `tu-${run}`, tool_input: { subagent_type: "sage:qa", description: "check", prompt: `Run ${run} · task ${task}\n${BRIEF}` } });
const status = (w, id) => w.runs().rows.find((r) => r.id === id)?.status;
const shared = (w) => {
  w.claude("link", "--separate");
  w.claude("config", "max_agents=3");
  w.claude("task", "add", "--name", tname(), "--title", "claude task", "--size", "tiny", "--priority", "P2");
  w.codex("task", "add", "--name", tname(), "--title", "codex task", "--size", "tiny", "--priority", "P2");
};

test("T1468: a chief's generic config call has no authority to raise a project cap", (t) => {
  const w = world(t);
  shared(w);
  for (const key of ["max_agents", "cap.project"]) {
    const reply = tool.command(["config", key + "=12", "--project", w.project], w.env, { project: w.project, native: CODEX });
    assert.equal(reply.code, 1, reply.text);
    assert.equal(queueOf(w.project, w.env).limit, 3);
  }
});

test("T1468: linked worktrees share the result but cannot substitute a different checkout", async t => {
  const w = world(t);
  shared(w);
  const { project, base, env } = w, linked = join(base, "linked"), other = join(base, "other");
  execFileSync("git", ["-C", project, "worktree", "add", "--detach", "-q", linked], { env });
  execFileSync("git", ["init", "-q", other], { env });
  tool.sage(["link", "--separate", "--project", other], env);
  const event = capacityRequest({ project: linked, env }, CODEX, "12");
  for (const path of [project, other]) assert.ok(denied(await gate({ ...event, tool_input: { ...event.tool_input, project: path } }, { env })));
  assert.equal(await gate(event, { env }), undefined);
  const { capacity } = takeProof({ sessionId: CODEX, callId: event.tool_use_id }, "config", env, event.tool_input);
  const reply = tool.command(["config", "max_agents=12", "--project", linked], env,
    { project: linked, native: CODEX, capacity, verifyCapacity: () => verifyCapacity(capacity, env) });
  assert.equal(reply.code, 0, reply.text);
  assert.equal(queueOf(project, env).limit, 12);
  assert.equal(queueOf(other, env).limit, 10);
});

test("T1468: a raise preserves other limits and admits queued runs in order on the next check", async t => {
  const w = world(t);
  shared(w);
  for (let n = 0; n < 5; n++) (n % 2 ? w.codex : w.claude)("run", "add", n % 2 ? "T2" : "T1", "--role", "qa");
  const { env, project } = w;
  const raise = async (target, turn_id, native = CODEX) => {
    const input = capacityRequest(w, native, target, { turn_id, settings: { "cap.project": target } });
    assert.equal(await gate(input, { env }), undefined);
    const { capacity } = takeProof({ sessionId: native, callId: input.tool_use_id }, "config", env, input.tool_input);
    return tool.command(["config", "cap.project=" + target, "--project", project], env,
      { project, native, capacity, verifyCapacity: () => verifyCapacity(capacity, env) });
  };
  const dir = storeDir(project, env), config = join(dir, "config.json"), decisions = join(dir, "decisions.tsv");
  const old = readFileSync(decisions, "utf8");
  assert.match((await raise("4", "t1")).text, /Saved max_agents=4.*3 running, 2 queued/);
  assert.equal(queueOf(project, env).limit, 4);
  assert.equal(status(w, "R4"), "queued");
  tool.sweepQueue(project, env);
  assert.deepEqual([status(w, "R4"), status(w, "R5")], ["running", "queued"]);
  writeFileSync(decisions, old);
  assert.match((await raise("4", "t1")).text, /Already applied/);
  assert.match(readFileSync(decisions, "utf8"), /raised max_agents from 3 to 4/);
  assert.equal((await raise("5", "t1", "another-chief")).code, 0);
  assert.equal((await raise("4", "t2")).code, 1, "a competing chief already raised the cap");
  w.claude("config", "max_agents=2");
  assert.match((await raise("4", "t1")).text, /Already applied.*Saved max_agents=2/);
  assert.equal(queueOf(project, env).limit, 2);
  assert.equal(JSON.parse(readFileSync(config, "utf8")).max_leads, 5);
  assert.equal(readFileSync(decisions, "utf8").match(/raised max_agents/g).length, 2);
});

test("T1057: a Claude chief and a Codex chief at the project's limit queue their runs, each spawn is refused with its place, and a run that ends admits the oldest", async (t) => {
  const w = world(t);
  shared(w);
  assert.match(w.claude("run", "add", "T1", "--role", "qa"), /^R1 running · qa on T1/);
  assert.match(w.codex("run", "add", "T2", "--role", "qa"), /^R2 running · qa on T2/);
  assert.match(w.claude("run", "add", "T1", "--role", "qa"), /^R3 running · qa on T1/);
  assert.match(w.codex("run", "add", "T2", "--role", "qa"), /^R4 is queued, place 1 · qa on T2 · reasoning_effort medium · the project runs 3 of its 3 agents\. Start its agent only after its admission.* Codex has no wait for a place: after a run ends, call spawn_agent again with the same task name\. The gate names the run's place again, or lets it start\.$/, "the Codex line says how to wait");
  assert.match(w.claude("run", "add", "T1", "--role", "qa"), /^R5 is queued, place 2 · qa on T1 · model sonnet · the project runs 3 of its 3 agents\..* To wait, run node \S+\/hooks\/wait\.mjs --slot R5 in the project's folder, as a Bash command of its own \(a chief in the background, a lead with the timeout 600000\)\. It ends when R5 is admitted\.$/, "the Claude line names the wait");
  assert.deepEqual(w.runs().rows.map((r) => [r.id, r.status, r.chief]), [["R1", "running", "C1"], ["R2", "running", "C2"], ["R3", "running", "C1"], ["R4", "queued", "C2"], ["R5", "queued", "C1"]]);

  assert.equal(denied(await w.spawnCodex("sage_qa_t2_r4")), "sage: R4 is queued, place 1 of 2: the project runs 3 of its 3 agents, so its agent does not start yet. A run that ends admits the oldest queued run. Codex has no wake for a waiting thread: after a run ends, call spawn_agent again with the same task name. The gate names the run's place again, or lets it start. A chief's hook names the admission at the chief's next turn", "Codex's deny drops the last full stop");
  w.hook({ hook_event_name: "UserPromptSubmit", prompt: "sage mode" });
  assert.match(denied(w.hook(claudeSpawn("R5", "T1"))) ?? "", /^sage: R5 is queued, place 2 of 2: the project runs 3 of its 3 agents, so its agent does not start yet\. A run that ends admits the oldest queued run\. The hook tells you when it is admitted\. To wait, run node \S+\/hooks\/wait\.mjs --slot R5 in the project's folder, as a Bash command of its own in the background \(run_in_background true\)\. It ends when R5 is admitted\.$/);

  assert.equal(w.claude("run", "done", "R1", "--status", "failed", "--why", "stopped"), "R1 failed\nR4 admitted · qa on T2 · chief C2: start its agent within 10 minutes, or the run ends as failed", "the oldest queued run takes the place, also when it is the other chief's");
  assert.deepEqual([status(w, "R4"), status(w, "R5")], ["running", "queued"]);
  assert.equal(context(w.hook({ hook_event_name: "UserPromptSubmit", prompt: "what is next?" })), "", "the Claude chief gets no notice of the Codex chief's run");

  const codexState = { sage: true, given: true };
  const turn = () => context(codexMode({ hook_event_name: "UserPromptSubmit", session_id: CODEX, turn_id: "t2", cwd: w.project, prompt: "go on" }, codexState, w.env));
  assert.match(turn(), /^sage: R4 \(qa on T2\) is admitted from the queue: spawn its agent now, by \d\d:\d\d UTC, or the run ends as failed and loses its place\. Codex wakes no idle chief, so this note comes at your next turn\.$/);
  assert.equal(turn(), "", "the notice comes once");
  recordBrief(w.project, "sage_qa_t2_r4", BRIEF, w.env, CODEX);
  assert.equal(await w.spawnCodex("sage_qa_t2_r4"), undefined, "an admitted run starts normally");
  assert.match(startNote(w, "sage_qa_t2_r4"), /^sage: Your current assignment is qa on T2 R4/);
  assert.deepEqual(queueOf(w.project, w.env).admitted, [], "the agent's start marks it, so the lease no longer holds R4");

  assert.match(w.codex("run", "done", "R2", "--status", "failed", "--why", "stopped"), /\nR5 admitted · qa on T1 · chief C1: start its agent within 10 minutes/);
  assert.match(context(w.hook({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: "git status" }, tool_response: { stdout: "" } })),
    /^sage: R5 \(qa on T1\) is admitted from the queue: start its agent now, by \d\d:\d\d UTC, or the run ends as failed and loses its place\.$/, "the Claude chief hears at its next hook event");
  assert.equal(context(w.hook({ hook_event_name: "UserPromptSubmit", prompt: "and now?" })), "", "once");
  assert.equal(denied(w.hook(claudeSpawn("R5", "T1"))), undefined, "the admitted run starts");
  assert.deepEqual(queueOf(w.project, w.env).admitted, [], "the Claude spawn marks the start at its allow");
  assert.equal(turn(), "", "the Codex chief gets no notice of the Claude chief's run");
});

test("T1057: a queued Claude chief is told once at its stop to wait in the background, and the wait returns at the admission", async (t) => {
  const w = world(t);
  shared(w);
  for (const task of ["T1", "T1", "T1"]) w.claude("run", "add", task, "--role", "qa");
  w.hook({ hook_event_name: "UserPromptSubmit", prompt: "sage mode" });
  const queued = w.claude("run", "add", "T1", "--role", "qa");
  w.hook({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: `node ${CLAUDE_TOOL} run add T1 --role qa --project ${w.project}` }, tool_response: { stdout: queued } });
  const stop = w.hook({ hook_event_name: "Stop", last_assistant_message: "The QA run waits for a slot." });
  assert.equal(stop?.decision, "block");
  assert.match(stop.reason, /^sage: R4 is queued \(place 1\)\. Before you stop, run node \S+\/hooks\/wait\.mjs --slot R4 in the project's folder, as a Bash command of its own in the background \(run_in_background true\)\. It ends when it is admitted, and its end wakes you to start the agent\.$/);
  assert.equal(w.hook({ hook_event_name: "Stop", last_assistant_message: "The QA run waits for a slot.", stop_hook_active: true }), undefined, "the stop is blocked once");
  const wait = new Promise((done) => execFile("node", [WAIT, "--slot", "R4"], { cwd: w.project, env: { ...w.env, SAGE_WAIT_MS: "30000" }, timeout }, (error, stdout) => done({ error, stdout })));
  await new Promise((done) => setTimeout(done, 300));
  w.claude("run", "done", "R2", "--status", "failed", "--why", "stopped");
  const { error, stdout } = await wait;
  assert.equal(error, null);
  assert.match(stdout, /^R4 \(qa on T1\) is admitted: start its agent now, by \d\d:\d\d UTC, or the run ends as failed\.\n$/);
  assert.match(w.hook({ hook_event_name: "Stop", last_assistant_message: "The QA run starts." })?.reason ?? "", /^sage: R4 \(qa on T1\) is admitted from the queue: start its agent now/, "an untold admission blocks the stop, so the chief starts the agent");
});

test("T1057: an admitted run whose agent does not start within 10 minutes ends as failed, and the next queued run takes its place", (t) => {
  const w = world(t);
  shared(w);
  for (const task of ["T1", "T1", "T1"]) w.claude("run", "add", task, "--role", "qa");
  w.codex("run", "add", "T2", "--role", "qa");
  w.codex("run", "add", "T2", "--role", "qa");
  assert.match(w.claude("run", "done", "R1", "--status", "failed", "--why", "stopped"), /\nR4 admitted · qa on T2 · chief C2: /);
  const file = join(storeDir(w.project, w.env), "runs.tsv"), old = new Date(Date.now() - 11 * 60_000).toISOString().slice(0, 19) + "Z";
  const { cols } = w.runs(), at = cols.indexOf("admitted");
  writeFileSync(file, readFileSync(file, "utf8").split("\n").map((line) => line.startsWith("R4\t") ? line.split("\t").map((cell, i) => (i === at ? old : cell)).join("\t") : line).join("\n"));
  assert.deepEqual(queueOf(w.project, w.env).admitted, [], "a lapsed admission sends no notice");
  assert.equal(w.claude("run", "done", "R2", "--status", "failed", "--why", "stopped"), `R2 failed\nR4 failed: admitted at ${old.slice(11, 16)} UTC, its agent did not start within 10 minutes\nR5 admitted · qa on T2 · chief C2: start its agent within 10 minutes, or the run ends as failed`);
  assert.deepEqual(w.runs().rows.map((r) => [r.id, r.status, r.failure]), [["R1", "failed", "stopped"], ["R2", "failed", "stopped"], ["R3", "running", ""], ["R4", "failed", "its agent did not start within 10 minutes"], ["R5", "running", ""]], "T1124: the lapse writes its own reason, beside the chief's --why");
  assert.match(readFileSync(join(storeDir(w.project, w.env), "decisions.tsv"), "utf8"), /\tT2\tR4 failed: no agent started within 10 minutes of its admission\t/);
  return w.spawnCodex("sage_qa_t2_r4").then((out) => assert.equal(denied(out), `sage: R4 (qa on T2) was admitted at ${old.slice(11, 16)} UTC, and no agent started within 10 minutes, so it ended as failed and lost its place. Add a new run for this agent`));
});

test("T1057: run add and run done racing in separate processes, from both providers, never hold more running runs than the limit", async (t) => {
  const w = world(t);
  shared(w);
  w.claude("config", "max_agents=4");
  for (let i = 0; i < 4; i++) w.claude("run", "add", "T1", "--role", "qa");
  w.codex("status");
  const cli = (path, chief, ...args) => new Promise((done) => execFile("node", [path, ...args, "--project", w.project, "--chief", chief], { env: w.env, timeout }, (error, stdout, stderr) => done({ code: error ? error.code : 0, stdout, stderr })));
  const file = join(storeDir(w.project, w.env), "runs.tsv");
  let most = 0, reads = 0;
  const watch = setInterval(() => {
    const text = readFileSync(file, "utf8");
    most = Math.max(most, text.split("\n").filter((line) => line.split("\t").includes("running")).length);
    reads++;
  }, 2);
  try {
    for (let round = 0; round < 3; round++) {
      const live = w.runs().rows.filter((r) => r.status === "running").map((r) => r.id);
      const out = await Promise.all([
        ...Array.from({ length: 4 }, () => cli(CLAUDE_TOOL, "C1", "run", "add", "T1", "--role", "qa")),
        ...Array.from({ length: 4 }, () => cli(CODEX_TOOL, "C2", "run", "add", "T2", "--role", "qa")),
        ...live.slice(0, 3).map((id) => w.runs().rows.find((r) => r.id === id).chief).map((chief, i) => cli(chief === "C1" ? CLAUDE_TOOL : CODEX_TOOL, chief, "run", "done", live[i], "--status", "failed", "--why", "stopped")),
      ]);
      for (const r of out) assert.equal(r.code, 0, r.stderr);
      const { rows } = w.runs(), running = rows.filter((r) => r.status === "running"), queued = rows.filter((r) => r.status === "queued");
      assert.equal(running.length, 4, `round ${round}: the limit is full, and no more`);
      const num = (r) => Number(r.id.slice(1));
      assert.ok(queued.every((q) => running.filter((r) => r.admitted).every((r) => num(r) < num(q))), `round ${round}: each admitted run is older than each run that still waits`);
    }
  } finally {
    clearInterval(watch);
  }
  assert.ok(reads > 10, `the watch read the table ${reads} times`);
  assert.equal(most, 4, "no read during the race saw more than 4 running runs");
});

test("T1057: an older runs.tsv without the admitted column still reads and takes writes, the first queued run adds the column, and it holds a value only for an admitted run", (t) => {
  const w = world(t);
  shared(w);
  const file = join(storeDir(w.project, w.env), "runs.tsv"), cols = [...TABLES.runs, "chief"];
  const row = { id: "R1", task: "T1", role: "qa", round: "0", status: "running", started: "2026-11-13T09:00:00Z", chief: "C1" };
  writeFileSync(file, [cols, cols.map((c) => row[c] ?? "")].map((cells) => cells.join("\t")).join("\n") + "\n");
  assert.match(w.codex("status"), /^agents  1 runs · 1 running · /m, "an older file reads");
  w.claude("run", "add", "T1", "--role", "qa");
  w.claude("run", "add", "T1", "--role", "qa");
  assert.equal(w.runs().cols.includes("admitted"), false, "no run was queued, so the file keeps its older columns");
  w.codex("run", "add", "T2", "--role", "qa");
  assert.ok(w.runs().cols.includes("admitted"), "the first queued run writes the column, so that an older sage stops writing (F-T1057-2)");
  assert.equal(w.runs().rows.find((r) => r.id === "R4").admitted, "", "a queued run is not admitted yet");
  w.claude("run", "done", "R2", "--status", "failed", "--why", "stopped");
  const { cols: after, rows } = w.runs();
  assert.ok(after.includes("admitted"));
  assert.deepEqual(rows.map((r) => [r.id, r.admitted === "" ? "" : "time"]), [["R1", ""], ["R2", ""], ["R3", ""], ["R4", "time"]], "sparse: only the run that came from the queue has a value");
});

test("T1057: a sage without the admitted column refuses to write runs.tsv from the first queued run, and says to update; its reads go on", async (t) => {
  const w = world(t);
  shared(w);
  const plugin = join(w.base, "older");
  cpSync(fileURLToPath(new URL("../plugins/sage-codex", import.meta.url)), plugin, { recursive: true });
  const state = join(plugin, "core/state.mjs"), source = readFileSync(state, "utf8");
  const older = source.replace("runs: [CHIEF_COLUMN, CHECKOUT_COLUMN, ADMITTED_COLUMN, \"failure\", ...SPEND_FIELDS, \"result\", \"result_sha\"],", "runs: [CHIEF_COLUMN, CHECKOUT_COLUMN, \"failure\", ...SPEND_FIELDS, \"result\", \"result_sha\"],");
  assert.notEqual(older, source, "the fixture removes the column");
  writeFileSync(state, older);
  const { tool: old } = await import(pathToFileURL(join(plugin, "skills/sage/sage.mjs")).href);
  const run = (...args) => old.sage([...args, "--project", w.project, ...old.actorOptions(w.project, args, { native: CODEX }, w.env)], w.env);
  assert.match(run("run", "add", "T2", "--role", "qa"), /^R1 running /, "before any queued run, the older sage writes as before");
  for (let i = 0; i < 3; i++) w.claude("run", "add", "T1", "--role", "qa");
  assert.equal(status(w, "R4"), "queued");
  const before = readFileSync(join(storeDir(w.project, w.env), "runs.tsv"), "utf8");
  assert.throws(() => run("run", "add", "T2", "--role", "qa"), /runs\.tsv has columns that this version of sage does not know \(admitted\).*Update the sage plugin/);
  assert.equal(readFileSync(join(storeDir(w.project, w.env), "runs.tsv"), "utf8"), before, "nothing changed");
  assert.throws(() => run("run", "done", "R1", "--status", "failed", "--why", "stopped"), /Update the sage plugin/, "an older run done would admit no one, so it is refused too");
  assert.equal(readFileSync(join(storeDir(w.project, w.env), "runs.tsv"), "utf8"), before, "nothing changed");
  assert.match(old.sage(["status", "--project", w.project], w.env), /^agents  4 runs · 3 running · /m);
});

test("T1057: the board model shows each project's running count against its limit, and each queued run with its chief and place", (t) => {
  const w = world(t);
  shared(w);
  for (const task of ["T1", "T1", "T1"]) w.claude("run", "add", task, "--role", "qa");
  w.codex("run", "add", "T2", "--role", "qa");
  w.claude("run", "add", "T1", "--role", "qa");
  const roots = [{ id: "shared", path: w.env.SAGE_SHARED_HOME }, { id: "claude", path: join(w.env.CLAUDE_CONFIG_DIR, "sage"), provider: "claude" }, { id: "codex", path: join(w.env.CODEX_HOME, "sage"), provider: "codex" }];
  const { queues } = buildBoardModel(readBoardSources(roots)).agents;
  assert.equal(queues.length, 1);
  assert.deepEqual({ ...queues[0], key: undefined, group: undefined, queued: queues[0].queued.map(({ since, ...q }) => q) }, {
    key: undefined, group: undefined, shared: true, running: 3, limit: 3, leads: 0, leadLimit: 5, text: "3 of 3 agents · 2 queued",
    queued: [{ run: "R4", task: "T2", role: "qa", chief: "C2", chiefProvider: "codex", place: 1 }, { run: "R5", task: "T1", role: "qa", chief: "C1", chiefProvider: "claude", place: 2 }],
  });
});

const backdate = (w, id, ms) => {
  const file = join(storeDir(w.project, w.env), "runs.tsv"), at = new Date(Date.now() - ms).toISOString().slice(0, 19) + "Z", col = w.runs().cols.indexOf("admitted");
  writeFileSync(file, readFileSync(file, "utf8").split("\n").map((line) => line.startsWith(`${id}\t`) ? line.split("\t").map((cell, i) => (i === col ? at : cell)).join("\t") : line).join("\n"));
  return at;
};
const waitSlot = (w, ...runs) => new Promise((done) => execFile("node", [WAIT, "--slot", ...runs], { cwd: w.project, env: { ...w.env, SAGE_WAIT_MS: "5000" }, timeout }, (error, stdout) => done({ error, stdout })));
const fullWithAdmission = (w) => {
  shared(w);
  for (const task of ["T1", "T1", "T1"]) w.claude("run", "add", task, "--role", "qa");
  w.codex("run", "add", "T2", "--role", "qa");
  w.claude("run", "add", "T1", "--role", "qa");
  assert.match(w.claude("run", "done", "R1", "--status", "failed", "--why", "stopped"), /\nR4 admitted · qa on T2 · chief C2: /);
};

const startNote = (w, name) => {
  const file = join(w.base, `${name}.jsonl`);
  writeFileSync(file, JSON.stringify({ type: "session_meta", payload: { id: name, agent_path: `/root/${name}` } }));
  recordBrief(w.project, name, BRIEF, w.env, CODEX);
  return context(briefHook({ hook_event_name: "SubagentStart", session_id: CODEX, transcript_path: file, cwd: w.project }, w.env));
};
const marked = (w, id) => existsSync(join(storeDir(w.project, w.env), "kept", `${id}.start.json`));
const codexTurn = (w, state) => context(codexMode({ hook_event_name: "UserPromptSubmit", session_id: CODEX, turn_id: "t9", cwd: w.project, prompt: "go on" }, state, w.env));

test("T1463: the start note cannot certify queued or lapsed runs", t => {
  const w = world(t);
  fullWithAdmission(w);
  const note = name => {
    const file = join(w.base, name + ".jsonl");
    writeFileSync(file, JSON.stringify({ type: "session_meta", payload: { id: name, agent_path: "/root/" + name } }));
    recordBrief(w.project, name, BRIEF, w.env, CODEX);
    return context(briefHook({ hook_event_name: "SubagentStart", session_id: CODEX, transcript_path: file, cwd: w.project }, w.env));
  };
  assert.match(note("sage_qa_t1_r5"), /^sage: Stop and report .*queued/);
  backdate(w, "R4", 11 * 60_000);
  assert.match(note("sage_qa_t2_r4"), /^sage: Stop and report .*lost its place/);
});

test("T1057 F-T1057-1: with no write after a lapse, wait --slot fails the lapsed admission and admits the waiting run; a wait on the lapsed run names the next step", async (t) => {
  const w = world(t);
  fullWithAdmission(w);
  const old = backdate(w, "R4", 12 * 60_000);
  const { error, stdout } = await waitSlot(w, "R5");
  assert.equal(error, null);
  assert.match(stdout, /^R5 \(qa on T1\) is admitted: start its agent now, by \d\d:\d\d UTC, or the run ends as failed\.\n$/, "the wait itself sweeps the lapsed admission: no other write came");
  assert.deepEqual([status(w, "R4"), status(w, "R5")], ["failed", "running"]);
  assert.match(readFileSync(join(storeDir(w.project, w.env), "decisions.tsv"), "utf8"), /\tT2\tR4 failed: no agent started within 10 minutes of its admission\t/);
  assert.equal((await waitSlot(w, "R4")).stdout, `R4 (qa on T2) was admitted at ${old.slice(11, 16)} UTC, and no agent started within 10 minutes, so it ended as failed and lost its place. Add a new run for this agent.\n`, "the same words as the hook's refusal (F-T1057-14)");
  w.hook({ hook_event_name: "UserPromptSubmit", prompt: "sage mode" });
  assert.equal(denied(w.hook(claudeSpawn("R4", "T2"))), "sage: R4 (qa on T2) is a run of chief C2, not of you (C1), so you start no agent for it. Start only the agents of your own runs.", "the Claude hook names the role and the task too (F-T1057-30), and says nothing of another chief's admission (F-T1072-13)");
});

test("T1057 F-T1057-7: a helper started in the foreground keeps its run past the lease, because the spawn's allow marks its start; another chief's run add neither fails it nor admits past the limit", (t) => {
  const w = world(t);
  shared(w);
  for (const task of ["T1", "T1", "T1"]) w.claude("run", "add", task, "--role", "qa");
  w.claude("run", "add", "T1", "--role", "qa");
  w.hook({ hook_event_name: "UserPromptSubmit", prompt: "sage mode" });
  assert.match(w.claude("run", "done", "R1", "--status", "failed", "--why", "stopped"), /\nR4 admitted · qa on T1 · chief C1: /);
  const spawn = claudeSpawn("R4", "T1");
  assert.equal(spawn.tool_input.run_in_background, undefined, "a foreground spawn: its PostToolUse comes only when the helper ends");
  assert.equal(denied(w.hook(spawn)), undefined);
  backdate(w, "R4", 11 * 60_000);
  assert.match(w.codex("run", "add", "T2", "--role", "qa"), /^R5 is queued, place 1 · qa on T2 · .*the project runs 3 of its 3 agents\./);
  assert.deepEqual(w.runs().rows.map((r) => [r.id, r.status]), [["R1", "failed"], ["R2", "running"], ["R3", "running"], ["R4", "running"], ["R5", "queued"]]);
  assert.match(w.claude("run", "done", "R4", "--status", "done", "--tokens", "1000"), /^R4 done\nR5 admitted · qa on T2 · chief C2: /, "the working run ends normally");
});

test("T1057 F-T1057-4: from the lease's end the hooks refuse the spawn, but the sweep fails the run only a minute later, so a start mark written just after an allow still holds", async (t) => {
  const w = world(t);
  fullWithAdmission(w);
  const old = backdate(w, "R4", 10.5 * 60_000);
  assert.equal(denied(await w.spawnCodex("sage_qa_t2_r4")), `sage: R4 (qa on T2) was admitted at ${old.slice(11, 16)} UTC, and no agent started within 10 minutes, so it lost its place and ends as failed. Add a new run for this agent`);
  assert.match(w.claude("run", "add", "T1", "--role", "qa"), /^R6 is queued, place 2 /);
  assert.equal(status(w, "R4"), "running", "within the minute after the lease, the sweep leaves the run");
  assert.equal(markStart(w.project, "R4", w.env), true, "a hook that allowed the spawn just before the lease's end marks it now");
  backdate(w, "R4", 12 * 60_000);
  assert.match(w.claude("run", "done", "R2", "--status", "failed", "--why", "stopped"), /^R2 failed\nR5 admitted · qa on T1 · chief C1: [^\n]*$/);
  assert.equal(status(w, "R4"), "running", "the sweep reads the mark and keeps the run");
});

test("T1057 F-T1057-5: a queued lead run is not an ended lead run", (t) => {
  const w = world(t);
  shared(w);
  for (const task of ["T1", "T1", "T1"]) w.claude("run", "add", task, "--role", "qa");
  assert.match(w.claude("run", "add", "T1", "--role", "lead"), /^R4 is queued, place 1 · lead on T1/);
  assert.deepEqual(logbookView(w.project, w.env).endedLeadRuns().map((r) => r.id), []);
  w.claude("run", "done", "R4", "--status", "failed", "--why", "stopped");
  assert.deepEqual(logbookView(w.project, w.env).endedLeadRuns().map((r) => r.id), ["R4"]);
});

test("T1057 F-T1057-6: the board takes a project's limit as the state tool does, also before its logbook holds the limits: the largest cap.<project> or max_agents of the provider roots", (t) => {
  const w = world(t);
  shared(w);
  w.claude("run", "add", "T1", "--role", "qa");
  const json = (file, change) => {
    let held = {};
    try { held = JSON.parse(readFileSync(file, "utf8")); } catch {}
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, JSON.stringify(change(held)));
  };
  json(join(storeDir(w.project, w.env), "config.json"), ({ max_agents, max_leads, ...rest }) => rest);
  json(join(w.env.CLAUDE_CONFIG_DIR, "sage", "config.json"), (held) => ({ ...held, "cap.project": 2, max_agents: 9 }));
  json(join(w.env.CODEX_HOME, "sage", "config.json"), (held) => ({ ...held, max_agents: 4 }));
  assert.equal(queueOf(w.project, w.env).limit, 4, "the state tool: Claude's cap.project (2) is the project's own value there, below Codex's max_agents (4)");
  const roots = [{ id: "shared", path: w.env.SAGE_SHARED_HOME }, { id: "claude", path: join(w.env.CLAUDE_CONFIG_DIR, "sage"), provider: "claude" }, { id: "codex", path: join(w.env.CODEX_HOME, "sage"), provider: "codex" }];
  const [queue] = buildBoardModel(readBoardSources(roots)).agents.queues;
  assert.deepEqual([queue.limit, queue.text], [4, "1 of 4 agents"], "the board shows the same limit");
});

test("T1057 F-T1057-32: waiters with nothing to change take no lock, so they do not wake each other in a loop", async (t) => {
  const w = world(t);
  shared(w);
  for (let i = 0; i < 7; i++) w.claude("run", "add", "T1", "--role", "qa");
  assert.deepEqual(queueOf(w.project, w.env).queued.map((r) => r.id), ["R4", "R5", "R6", "R7"]);
  const dir = storeDir(w.project, w.env), names = [];
  const watcher = watch(dir, (event, name) => names.push(name));
  const waits = await Promise.all(["R4", "R5", "R6", "R7"].map((run) => new Promise((done) => execFile("node", [WAIT, "--slot", run], { cwd: w.project, env: { ...w.env, SAGE_WAIT_MS: "3000" }, timeout }, (error, stdout) => done({ error, stdout })))));
  watcher.close();
  for (const { error, stdout } of waits) {
    assert.equal(error, null);
    assert.match(stdout, /^R\d place \d still queued after /);
  }
  assert.ok(names.length <= 12, `with no lapse and no free place, a wait writes nothing; a waiter that takes the lock on each turn wakes the others in a loop, with hundreds of folder events in 3 s. The 4 waiters made ${names.length}, such as ${[...new Set(names)].slice(0, 4).join(", ")}`);
  assert.deepEqual(w.runs().rows.map((r) => r.status), ["running", "running", "running", "queued", "queued", "queued", "queued"], "nothing changed");
});

test("T1057 F-T1057-23: when the spawn's PreToolUse wrote no start mark (the hook threw or timed out), the Agent PostToolUse writes it, once", (t) => {
  const w = world(t);
  shared(w);
  for (let i = 0; i < 4; i++) w.claude("run", "add", "T1", "--role", "qa");
  w.hook({ hook_event_name: "UserPromptSubmit", prompt: "sage mode" });
  assert.match(w.claude("run", "done", "R1", "--status", "failed", "--why", "stopped"), /\nR4 admitted · qa on T1 · chief C1: /);
  const { tool_input } = claudeSpawn("R4", "T1"), post = { hook_event_name: "PostToolUse", tool_name: "Agent", tool_use_id: "tu-R4", tool_input, tool_response: { status: "async_launched" } };
  w.hook(post);
  assert.deepEqual(queueOf(w.project, w.env).admitted, [], "the PostToolUse marked the agent's start");
  const mark = join(storeDir(w.project, w.env), "kept", "R4.start.json"), first = readFileSync(mark, "utf8");
  w.hook(post);
  assert.equal(readFileSync(mark, "utf8"), first, "a second event keeps the first mark");
  backdate(w, "R4", 12 * 60_000);
  assert.match(w.claude("run", "done", "R2", "--status", "failed", "--why", "stopped"), /^R2 failed$/, "the sweep keeps the working run");
  assert.equal(status(w, "R4"), "running");
});

const leadTask = (w) => {
  shared(w);
  w.claude("task", "add", "--name", tname(), "--title", "lead task", "--size", "small", "--priority", "P2");
  w.claude("task", "T3", "set", "state=briefed");
  w.hook({ hook_event_name: "UserPromptSubmit", prompt: "sage mode" });
  w.claude("run", "add", "T1", "--role", "qa");
  w.codex("run", "add", "T2", "--role", "qa");
  w.codex("run", "add", "T2", "--role", "qa");
};
const chiefSpawn = (role, name, description) => ({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_use_id: `tu-${name}`, tool_input: { subagent_type: `sage:${role}`, name, description, prompt: BRIEF, run_in_background: true } });

test("T1057 F-T1057-53, F-T1057-48, F-T1057-54: a lead started as the chief's file teaches (lead-T<n>, no Run line) is refused with its place while queued; once admitted, its start marks the run, so a run add 12 minutes later neither fails it nor admits past the limit", (t) => {
  const w = world(t);
  leadTask(w);
  assert.match(w.claude("run", "add", "T3", "--role", "lead"), /^R4 is queued, place 1 · lead on T3/);
  const lead = chiefSpawn("lead", "lead-T3", "lead-T3 build the form");
  assert.match(denied(w.hook(lead)) ?? "", /^sage: R4 is queued, place 1 of 1: the project runs 3 of its 3 agents, so its agent does not start yet\. A run that ends admits the oldest queued run\. The hook tells you when it is admitted\. To wait, run node \S+\/hooks\/wait\.mjs --slot R4 in the project's folder, as a Bash command of its own in the background \(run_in_background true\)\. It ends when R4 is admitted\.$/, "the queued refusal with its place, not a refusal that says to record the lead run (F-T1057-54)");
  assert.match(w.codex("run", "done", "R2", "--status", "failed", "--why", "stopped"), /\nR4 admitted · lead on T3 · chief C1: /);
  assert.equal(denied(w.hook(lead)), undefined, "the admitted lead starts");
  assert.ok(readFileSync(join(storeDir(w.project, w.env), "kept", "R4.start.json"), "utf8").includes('"run":"R4"'), "its allow wrote the start mark");
  assert.deepEqual(queueOf(w.project, w.env).admitted, []);
  backdate(w, "R4", 12 * 60_000);
  assert.match(w.codex("run", "add", "T2", "--role", "qa"), /^R5 is queued, place 1 · qa on T2 · .*the project runs 3 of its 3 agents\./, "the working lead still holds its place");
  assert.deepEqual(w.runs().rows.map((r) => [r.id, r.status]), [["R1", "running"], ["R2", "failed"], ["R3", "running"], ["R4", "running"], ["R5", "queued"]]);
});

test("T1057 F-T1057-53: a chief's PE with no Run line is tied to its task's one queued or admitted PE run by the task in its description; a spawn that fits two runs marks neither", (t) => {
  const w = world(t);
  leadTask(w);
  assert.match(w.claude("run", "add", "T3", "--role", "pe"), /^R4 is queued, place 1 · pe on T3/);
  const pe = chiefSpawn("pe", "pe-T3", "T3 check the plan");
  assert.match(denied(w.hook(pe)) ?? "", /^sage: R4 is queued, place 1 of 1: /);
  w.codex("run", "done", "R2", "--status", "failed", "--why", "stopped");
  assert.equal(denied(w.hook(pe)), undefined);
  assert.deepEqual(queueOf(w.project, w.env).admitted, [], "the PE's start marked R4");

  assert.match(w.claude("run", "add", "T3", "--role", "designer", "--branch", "a/1", "--candidate", "1"), /^R5 is queued, place 1 /);
  assert.match(w.claude("run", "add", "T3", "--role", "designer", "--branch", "a/2", "--candidate", "2"), /^R6 is queued, place 2 /);
  w.claude("run", "done", "R1", "--status", "failed", "--why", "stopped");
  w.codex("run", "done", "R3", "--status", "failed", "--why", "stopped");
  assert.deepEqual(queueOf(w.project, w.env).admitted.map((r) => r.id), ["R5", "R6"]);
  assert.equal(denied(w.hook(chiefSpawn("designer", "design-T3", "T3 design the form"))), "sage: this spawn names no run, and R5, R6 wait for their agents, so the hook cannot tell which run it starts. Put the run's line first in the brief, for example Run R5 · task T3, then start it again.", "two designer runs fit, so the hook does not guess: it asks for the run's line (F-T1072-10)");
  assert.deepEqual(queueOf(w.project, w.env).admitted.map((r) => r.id), ["R5", "R6"], "and marks neither");
});

test("T1057 F-T1057-41: a queued review or QA run of the task holds the merge, as a running one does", (t) => {
  const w = world(t);
  shared(w);
  const sha = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
  for (let i = 0; i < 3; i++) w.codex("run", "add", "T2", "--role", "qa");
  assert.match(w.claude("run", "add", "T1", "--role", "qa"), /^R4 is queued, place 1 · qa on T1/);
  w.claude("verdict", "T1", "--sha", sha, "--kind", "checks-pass");
  assert.throws(() => w.claude("merge-check", "--sha", sha), /T1 has a review or QA run that still runs: R4 \(qa, queued\)/);
  w.claude("run", "done", "R4", "--status", "failed", "--why", "stopped");
  assert.match(w.claude("merge-check", "--sha", sha), /may merge/);
});

test("T1057 F-T1057-47: a task with a queued lead run joins no milestone before its approval, as with a running one", (t) => {
  const w = world(t);
  leadTask(w);
  w.claude("task", "add", "--name", tname(), "--title", "pilot", "--size", "small", "--priority", "P2");
  assert.match(w.claude("run", "add", "T3", "--role", "lead"), /^R4 is queued, place 1 · lead on T3/);
  assert.throws(() => w.claude("milestone", "propose", "--name", "Queue", "--goal", "g", "--pilot", "T4", "--tasks", "T3"), /T3 has R4 \(lead\) queued, so it joins M1 only after the owner approves its breakdown/);
  w.claude("run", "done", "R4", "--status", "failed", "--why", "stopped");
  assert.match(w.claude("milestone", "propose", "--name", "Queue", "--goal", "g", "--pilot", "T4", "--tasks", "T3"), /M1/);
});

const setColumn = (w, id, column, at) => {
  const file = join(storeDir(w.project, w.env), "runs.tsv"), col = w.runs().cols.indexOf(column);
  writeFileSync(file, readFileSync(file, "utf8").split("\n").map((line) => line.startsWith(`${id}\t`) ? line.split("\t").map((cell, i) => (i === col ? at : cell)).join("\t") : line).join("\n"));
};
const boardRoots = (w) => [{ id: "shared", path: w.env.SAGE_SHARED_HOME }, { id: "claude", path: join(w.env.CLAUDE_CONFIG_DIR, "sage"), provider: "claude" }, { id: "codex", path: join(w.env.CODEX_HOME, "sage"), provider: "codex" }];

test("T1062 F-T1062-4, F-T1062-7: an admitted run's clock starts at its admission, not when it was queued", (t) => {
  const w = world(t);
  shared(w);
  for (const task of ["T1", "T1", "T1", "T1"]) w.claude("run", "add", task, "--role", "qa");
  const queuedAt = new Date(Date.now() - 40 * 60_000).toISOString().slice(0, 19) + "Z";
  setColumn(w, "R4", "started", queuedAt);
  assert.equal(status(w, "R4"), "queued");
  w.claude("run", "done", "R1", "--status", "failed", "--why", "stopped");
  const r4 = w.runs().rows.find((r) => r.id === "R4");
  assert.equal(r4.status, "running");
  assert.notEqual(r4.started, queuedAt, "the 40 minutes in the queue are not agent time");
  assert.equal(r4.started, r4.admitted, "the run starts when it is admitted");
  const card = buildBoardModel(readBoardSources(boardRoots(w))).tasks.find((task) => task.id === "T1");
  assert.equal(card.runClocks.R4.text, "0 min", "the board's clock counts from the admission");
});

test("T1062 F-T1062-3: the board takes cap.<name> from every checkout bound to the logbook, as the state tool does", (t) => {
  const w = world(t);
  shared(w);
  w.claude("run", "add", "T1", "--role", "qa");
  const folder = storeDir(w.project, w.env).split("/").at(-1), clone = join(w.base, "Other Name");
  execFileSync("git", ["clone", "-q", w.project, clone], { stdio: "ignore" });
  claudeRun(["link", "--to", folder, "--project", clone], w.env);
  const config = join(storeDir(w.project, w.env), "config.json"), { max_agents, max_leads, ...rest } = JSON.parse(readFileSync(config, "utf8"));
  writeFileSync(config, JSON.stringify(rest));
  mkdirSync(join(w.env.CLAUDE_CONFIG_DIR, "sage"), { recursive: true });
  writeFileSync(join(w.env.CLAUDE_CONFIG_DIR, "sage", "config.json"), JSON.stringify({ max_agents: 2, "cap.other-name": 7, max_leads: 4 }));
  assert.equal(queueOf(w.project, w.env).limit, 7, "the state tool: the bound checkout's cap.other-name");
  const [queue] = buildBoardModel(readBoardSources(boardRoots(w))).agents.queues;
  assert.equal(queue.limit, 7, "the board shows the same agent limit");
  assert.equal(queue.leadLimit, 4, "and the lead limit of the provider roots");
});

const decisionRows = (w) => readFileSync(join(storeDir(w.project, w.env), "decisions.tsv"), "utf8").trim().split("\n").slice(1).map((line) => line.split("\t"));
const asOwner = (w, setting) => tool.sage(["config", setting, "--project", w.project], w.env);

test("T1136 G200, G201: archive needs no chief; it ends queued and admitted runs, starts nothing, adds nothing and merges nothing; running agents finish; a restore lets work go on", async (t) => {
  const w = world(t);
  shared(w);
  const sha = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
  for (const [chief, task] of [["claude", "T1"], ["codex", "T2"], ["claude", "T1"], ["codex", "T2"], ["claude", "T1"]]) w[chief]("run", "add", task, "--role", "qa");
  assert.match(w.claude("run", "done", "R1", "--status", "failed", "--why", "stopped"), /\nR4 admitted · qa on T2/);
  assert.deepEqual(w.runs().rows.map((r) => [r.id, r.status]), [["R1", "failed"], ["R2", "running"], ["R3", "running"], ["R4", "running"], ["R5", "queued"]], "R4 is admitted, its agent has not started; R5 is queued");

  assert.equal(asOwner(w, "archived=yes"), "name= archived=yes start=normal\nArchived: the project starts no agent and merges nothing; agents that run now finish, and their reports, findings and verdicts still record. Ended as failed, because the project was archived: R4 (qa on T2), R5 (qa on T1). To restore it: sage config archived=no.", "the owner's act: no --chief");
  assert.deepEqual(w.runs().rows.map((r) => [r.id, r.status, r.failure ?? ""]), [["R1", "failed", "stopped"], ["R2", "running", ""], ["R3", "running", ""], ["R4", "failed", "the project was archived"], ["R5", "failed", "the project was archived"]], "running agents go on");
  const [at, task, decision, why] = decisionRows(w).at(-1);
  assert.deepEqual([task, decision, why], ["", "project archived", "config archived=yes; ended as failed: R4, R5"]);
  assert.ok(Math.abs(Date.parse(at) - Date.now()) < 10 * 60_000, "the decision row is dated now");

  const refusal = (what) => new RegExp(`this project is archived, so it takes no new ${what}: .* If this is new work that the owner asked for in this chat after the archive, restore the project first with sage config archived=no, tell the owner in one line that you restored it, then ${what === "run" ? "add the run" : "give the same command"} again\\. A lead does not restore a project: report blocked to your chief\\. Nothing changed\\.$`);
  assert.throws(() => w.claude("run", "add", "T1", "--role", "qa"), refusal("run"));
  assert.throws(() => w.codex("run", "add", "T2", "--role", "qa"), refusal("run"));
  assert.throws(() => w.codex("task", "add", "--name", tname(), "--title", "new work", "--size", "tiny", "--priority", "P2"), refusal("task"));
  w.hook({ hook_event_name: "UserPromptSubmit", prompt: "sage mode" });
  const noStart = /this project is archived, so no agent starts, also not for R3\. If this is new work that the owner asked for in this chat after the archive, restore the project first with sage config archived=no, tell the owner in one line that you restored it, then add a new run\.$/;
  assert.match(denied(w.hook(claudeSpawn("R3", "T1"))) ?? "", noStart, "Claude starts no agent, also for a run that still runs");
  assert.match(denied(await w.spawnCodex("sage_qa_t2_r4")) ?? "", /this project is archived, so no agent starts, also not for R4\./, "Codex starts no agent for the admitted run");

  assert.equal(w.claude("run", "done", "R3", "--status", "done", "--tokens", "1000"), "R3 done", "a running agent finishes, and its end admits nothing");
  assert.match(w.codex("finding", "add", "T2", "--source", "qa", "--severity", "low", "--summary", "a late finding", "--run", "R2", "--class", "other"), /F-T2-1/);
  assert.equal(w.codex("run", "done", "R2", "--status", "done", "--tokens", "1000"), "R2 done");
  w.claude("verdict", "T1", "--sha", sha, "--kind", "checks-pass");
  assert.throws(() => w.claude("merge-check", "--sha", sha), /T1 is in an archived project, so it does not merge: an archived project merges nothing\. If this is new work that the owner asked for in this chat after the archive, restore the project first with sage config archived=no/);
  assert.match(asOwner(w, "archived=yes"), /\nThe project is archived already, so archived=yes changes nothing\.$/);

  assert.equal(asOwner(w, "archived=no"), "name= archived=no start=normal\nRestored: the project takes new tasks and runs, and the merge check judges its commits again.");
  assert.deepEqual(decisionRows(w).at(-1).slice(1), ["", "project restored", "config archived=no"]);
  assert.match(w.claude("merge-check", "--sha", sha), /may merge/, "the same verdicts merge after the restore");
  assert.match(w.claude("run", "add", "T1", "--role", "qa"), /^R6 running · qa on T1/);
  assert.match(asOwner(w, "archived=no"), /\nThe project is not archived, so archived=no changes nothing\.$/);
});

test("T1136 G200: a logbook archived before its runs ended (an older sage) admits no queued run and marks no start", (t) => {
  const w = world(t);
  shared(w);
  for (const task of ["T1", "T1", "T1", "T1", "T1"]) w.claude("run", "add", task, "--role", "qa");
  assert.match(w.claude("run", "done", "R1", "--status", "failed", "--why", "stopped"), /\nR4 admitted/);
  const file = join(storeDir(w.project, w.env), "config.json");
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), archived: true }));
  assert.equal(markStart(w.project, "R4", w.env), false, "the admitted run's agent does not start");
  assert.equal(w.claude("run", "done", "R2", "--status", "failed", "--why", "stopped"), "R2 failed", "a run that ends admits nothing");
  assert.equal(status(w, "R5"), "queued");
  assert.match(asOwner(w, "archived=yes"), /\nThe project is archived already, so archived=yes changes nothing\.$/);
});


test("T1072 F-T1072-1 to 4: in a Codex-only queue with no write after a lapse, the gate's check and the chief's next turn sweep the lapsed admission and admit the next queued run", async (t) => {
  const w = world(t);
  shared(w);
  for (let i = 0; i < 5; i++) w.codex("run", "add", "T2", "--role", "qa");
  assert.match(w.codex("run", "done", "R1", "--status", "failed", "--why", "stopped"), /^R1 failed\nR4 admitted · qa on T2 · chief C2: /);
  const old = backdate(w, "R4", 12 * 60_000);
  assert.equal(denied(await w.spawnCodex("sage_qa_t2_r4")), `sage: R4 (qa on T2) was admitted at ${old.slice(11, 16)} UTC, and no agent started within 10 minutes, so it ended as failed and lost its place. Add a new run for this agent`, "the gate's own check ended the lapsed run");
  assert.deepEqual([status(w, "R4"), status(w, "R5")], ["failed", "running"], "and gave its place to the next queued run, with no write of a chief");
  assert.match(codexTurn(w, { sage: true, given: true }), /^sage: R5 \(qa on T2\) is admitted from the queue: spawn its agent now/);

  w.codex("run", "add", "T2", "--role", "qa");
  backdate(w, "R5", 12 * 60_000);
  assert.deepEqual([status(w, "R5"), status(w, "R6")], ["running", "queued"]);
  const turn = codexTurn(w, { sage: true, given: true });
  assert.deepEqual([status(w, "R5"), status(w, "R6")], ["failed", "running"], "the chief's next turn swept the lapse");
  assert.match(turn, /^sage: R6 \(qa on T2\) is admitted from the queue/);
});

test("T1072 F-T1072-5 to 14: a spawn starts only its chief's own run: another chief's run, a wrong run line, no run line or a Codex name without its run never skip the queue, and mark nothing", async (t) => {
  const w = world(t);
  fullWithAdmission(w);
  w.hook({ hook_event_name: "UserPromptSubmit", prompt: "sage mode" });
  assert.equal(denied(w.hook(claudeSpawn("R4", "T2"))), "sage: R4 (qa on T2) is a run of chief C2, not of you (C1), so you start no agent for it. Start only the agents of your own runs.", "F-T1072-7, 8, 9, 13, 14: the Claude chief names the Codex chief's admitted run");
  assert.equal(marked(w, "R4"), false, "and marks no start of it");
  const noLine = { ...claudeSpawn("R5", "T1"), tool_use_id: "tu-noline" };
  noLine.tool_input = { ...noLine.tool_input, description: "T1 check", prompt: BRIEF };
  assert.match(denied(w.hook(noLine)) ?? "", /^sage: this spawn names no run, and R5 waits for its agent, so the hook cannot tell which run it starts\. Put the run's line first in the brief, for example Run R5 · task T1, then start it again\.$/, "F-T1072-5, 6, 10: two running runs and a queued one of the task and role");
  assert.equal(denied(w.hook({ ...claudeSpawn("R1", "T1"), tool_use_id: "tu-ended" })), "sage: R1 (qa on T1) has ended as failed, so no agent starts for it. Add a new run for this agent.", "F-T1072-11: a run line of an ended run");
  assert.match(denied(w.hook({ ...claudeSpawn("R9", "T1"), tool_use_id: "tu-wrong" })) ?? "", /^sage: this spawn names R9, which is no qa run of T1 of yours, and R5 waits for its agent, so the hook cannot tell which run it starts\./, "F-T1072-11: a run line of no run of the task");
  assert.equal(denied(await w.spawnCodex("sage_qa_t1_r5")), "sage: R5 (qa on T1) is a run of chief C1, not of you (C2), so you start no agent for it. Start only the agents of your own runs", "F-T1072-13: the Codex chief names the Claude chief's run");

  w.codex("run", "add", "T2", "--role", "qa");
  assert.equal(status(w, "R6"), "queued");
  recordBrief(w.project, "sage_qa_t2", BRIEF, w.env, CODEX);
  assert.match(denied(await w.spawnCodex("sage_qa_t2")) ?? "", /^sage: this spawn names no run, and R4, R6 wait for their agents, so the hook cannot tell which run it starts\./, "F-T1072-12: a Codex name with no run");
});

test("T1072 F-T1072-15 to 18: abandoning a task ends its queued and admitted runs, its running agents finish, and the next end admits a run of a live task", (t) => {
  const w = world(t);
  shared(w);
  for (let i = 0; i < 4; i++) w.claude("run", "add", "T1", "--role", "qa");
  w.codex("run", "add", "T2", "--role", "qa");
  assert.deepEqual(queueOf(w.project, w.env).queued.map((r) => r.id), ["R4", "R5"]);
  assert.match(w.claude("task", "T1", "set", "state=abandoned", "--why", "the owner dropped it"), /\nR4 failed: T1 was abandoned before its agent started$/);
  assert.deepEqual(w.runs().rows.map((r) => [r.id, r.status]), [["R1", "running"], ["R2", "running"], ["R3", "running"], ["R4", "failed"], ["R5", "queued"]], "its running agents go on; the place stays full");
  assert.match(readFileSync(join(storeDir(w.project, w.env), "decisions.tsv"), "utf8"), /\tT1\tR4 failed: T1 was abandoned before its agent started\t/);
  assert.match(w.claude("run", "done", "R1", "--status", "failed", "--why", "stopped"), /^R1 failed\nR5 admitted · qa on T2 · chief C2: /, "the oldest queued run of a live task takes the place");
});

test("T1072 F-T1072-19, 20: a takeover that ends runs admits the next queued run at once", (t) => {
  const w = world(t);
  shared(w);
  w.claude("run", "add", "T1", "--role", "qa");
  w.claude("run", "add", "T1", "--role", "qa");
  w.codex("run", "add", "T2", "--role", "qa");
  w.codex("run", "add", "T2", "--role", "qa");
  assert.equal(status(w, "R4"), "queued");
  w.codex("gate", "replace", "T1", "--to", "C2");
  assert.match(claudeRun(["gate", "answer", "G1", "--option", "1", "--project", w.project], w.env), /R1, R2 failed[^]*\nR4 admitted · qa on T2 · chief C2: /);
  assert.deepEqual(w.runs().rows.map((r) => [r.id, r.status]), [["R1", "failed"], ["R2", "failed"], ["R3", "running"], ["R4", "running"]]);
});

test("T1072 F-T1072-21: Codex marks a run's start when its agent starts, not from the spawn call's PostToolUse, which also comes for a spawn that failed", (t) => {
  const w = world(t);
  fullWithAdmission(w);
  briefHook({ hook_event_name: "PostToolUse", session_id: CODEX, cwd: w.project, tool_name: "collaborationspawn_agent", tool_input: { task_name: "sage_qa_t2_r4" }, tool_response: "collab spawn failed: agent thread limit reached" }, w.env);
  assert.equal(marked(w, "R4"), false, "a failed spawn starts no agent");
  assert.match(startNote(w, "sage_qa_t2_r4"), /^sage: Your current assignment is qa on T2 R4/);
  assert.equal(marked(w, "R4"), true, "the agent's start marks it");
  assert.deepEqual(queueOf(w.project, w.env).admitted, []);
});

test("T1072 F-T1072-22, 24: the Claude hook starts no agent when it cannot read the logbook or cannot mark the start", (t) => {
  const w = world(t);
  fullWithAdmission(w);
  w.claude("run", "done", "R2", "--status", "failed", "--why", "stopped");
  assert.equal(status(w, "R5"), "running");
  w.hook({ hook_event_name: "UserPromptSubmit", prompt: "sage mode" });
  const kept = join(storeDir(w.project, w.env), "kept");
  mkdirSync(kept, { recursive: true });
  chmodSync(kept, 0o500);
  t.after(() => { try { chmodSync(kept, 0o700); } catch {} });
  assert.match(denied(w.hook(claudeSpawn("R5", "T1"))) ?? "", /^sage: the hook could not mark the start of R5 \(.+\), so its admission would lapse while its agent works\. It starts no agent: try again, and tell the user if this comes again\.$/, "F-T1072-24");
  chmodSync(kept, 0o700);
  assert.equal(marked(w, "R5"), false);
  const runs = join(storeDir(w.project, w.env), "runs.tsv"), text = readFileSync(runs, "utf8");
  rmSync(runs);
  mkdirSync(runs);
  assert.match(denied(w.hook({ ...claudeSpawn("R5", "T1"), tool_use_id: "tu-unread" })) ?? "", /^sage: the hook could not read the logbook to check this agent's run in the queue \(.+\), so it starts no agent\. Fix the logbook, or tell the user\.$/, "F-T1072-22");
  rmSync(runs, { recursive: true });
  writeFileSync(runs, text);
});

test("T1072 F-T1072-25: with sage mode off the hook neither checks nor marks a sage agent's spawn: no run starts", (t) => {
  const w = world(t);
  fullWithAdmission(w);
  w.claude("run", "done", "R2", "--status", "failed", "--why", "stopped");
  assert.equal(status(w, "R5"), "running");
  assert.equal(denied(w.hook(claudeSpawn("R5", "T1"))), undefined, "sage mode is off");
  assert.equal(marked(w, "R5"), false, "so the spawn marks no start of a run");
  w.hook({ hook_event_name: "UserPromptSubmit", prompt: "sage mode" });
  assert.equal(denied(w.hook({ ...claudeSpawn("R5", "T1"), tool_use_id: "tu-on" })), undefined);
  assert.equal(marked(w, "R5"), true, "in sage mode the allow marks it");
});
