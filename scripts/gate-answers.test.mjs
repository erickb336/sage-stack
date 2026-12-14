import "./test-env.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as claude from "../plugins/sage/skills/sage/sage.mjs";
import { slotsFor } from "../plugins/sage/hooks/sage-hook.mjs";
import { tool as codex } from "../plugins/sage-codex/skills/sage/sage.mjs";
import { markFile, modeDirectory } from "../plugins/sage-codex/hooks/hook-state.mjs";
import { readBoardSources } from "../plugins/sage/core/board-reader.mjs";
import { buildBoardModel } from "../plugins/sage/core/board-model.mjs";
import { readerPage, readerUrl } from "../plugins/sage/board/reader.mjs";
import { renderMarkdown } from "../plugins/sage/board/markdown.mjs";
import { QUESTION } from "./fixtures/question-message.mjs";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const CLAUDE_HOOK = at("../plugins/sage/hooks/sage-hook.mjs"), WAIT = at("../plugins/sage/hooks/wait.mjs"), FAST_CLOCK = at("./fixtures/fast-clock.mjs"), COUNT_READS = at("./fixtures/count-reads.mjs");
const TOOLS = { claude: at("../plugins/sage/skills/sage/sage.mjs"), codex: at("../plugins/sage-codex/skills/sage/sage.mjs") };
const DISPATCH = pathToFileURL(at("../plugins/sage-codex/hooks/dispatch.mjs")).href;
const BRIEF_HOOK = pathToFileURL(at("../plugins/sage-codex/hooks/brief-hook.mjs")).href, REPORT_GATE = pathToFileURL(at("../plugins/sage-codex/hooks/report-gate.mjs")).href;
const gitEnv = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
const ADD = ["--size", "small", "--priority", "P2"];
const STAMP = "\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\dZ";
const REPORT = "STATUS done\nRESULT PASS\nEVIDENCE e\nFINDINGS none\nQUESTIONS none\nNOT VERIFIED n\nBRANCH b";
const brief = (run, task) => `Run ${run} · task ${task} (build)\nGOAL: a\nSCOPE: b\nCONTEXT: c\nDECISIONS: d\nACCEPTANCE: e\nVERIFY: f\nBUDGET: 1 hour of agent time\nFORBIDDEN: g\nREPORT: h\nSTANDING: i`;

function scratch(t) {
  const base = mkdtempSync(join(tmpdir(), "sage-gate-answers-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const fakes = join(base, "fakes");
  mkdirSync(fakes);
  for (const name of ["gh", "ps", "kill"]) {
    writeFileSync(join(fakes, name), `#!/bin/sh\necho fake-${name} >&2\nexit 1\n`);
    chmodSync(join(fakes, name), 0o755);
  }
  const env = { PATH: `${fakes}:/usr/bin:/bin`, HOME: join(base, "home"), CLAUDE_CONFIG_DIR: join(base, "claude"), CODEX_HOME: join(base, "codex"), SAGE_SHARED_HOME: join(base, "shared"),
    SAGE_HOOKS_STATE: join(base, "hook-state"), SAGE_WORKTREES: join(base, "worktrees"), SAGE_TEST_PIDS: "{}", SAGE_TEST_MACHINE_ID: "test-machine", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  const project = join(base, "project");
  mkdirSync(project);
  execFileSync("git", ["init", "-q", "-b", "main", project]);
  execFileSync("git", ["-C", project, "commit", "-q", "--allow-empty", "-m", "first"], { env: gitEnv });
  return { base, env, project };
}

function claudeEvent(w, event) {
  const r = spawnSync(process.execPath, [CLAUDE_HOOK], { input: JSON.stringify({ session_id: "claude-1", cwd: w.project, ...event }), env: w.env, encoding: "utf8", timeout: 60_000 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout ? JSON.parse(r.stdout) : undefined;
}
let turns = 0;
function codexInput(w, event) {
  const transcript = join(w.base, "rollout.jsonl");
  if (!existsSync(transcript)) writeFileSync(transcript, `${JSON.stringify({ type: "session_meta", payload: { id: "codex-1", session_id: "codex-1", cli_version: "0.164.0", source: "cli" } })}\n`);
  return JSON.stringify({ session_id: "codex-1", transcript_path: transcript, cwd: w.project, model: "fixture", permission_mode: "default", ...event });
}
const RUNNER = `import { dispatch } from ${JSON.stringify(DISPATCH)}; import { readFileSync } from "node:fs"; const input = JSON.parse(readFileSync(0, "utf8")); const out = await dispatch(input.hook_event_name, input, {}); process.stdout.write(JSON.stringify(out ?? null));`;
function codexEvent(w, event) {
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", RUNNER], { input: codexInput(w, event), env: w.env, encoding: "utf8", timeout: 60_000 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}
const HOOKS = {
  claude: { say: (w, prompt) => claudeEvent(w, { hook_event_name: "UserPromptSubmit", prompt }), step: (w) => claudeEvent(w, { hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: "ls" }, tool_response: {} }) },
  codex: { say: (w, prompt) => codexEvent(w, { hook_event_name: "UserPromptSubmit", turn_id: `turn-${++turns}`, prompt }), step: (w) => codexEvent(w, { hook_event_name: "PostToolUse", tool_name: "read_file", tool_input: {}, tool_response: {} }) },
};
const contextOf = (out) => out?.hookSpecificOutput?.additionalContext ?? "";

function shared(t) {
  const w = scratch(t);
  claude.sage(["link", "--separate", "--project", w.project], w.env);
  HOOKS.claude.say(w, "sage mode");
  HOOKS.codex.say(w, "sage mode");
  const dir = claude.storeDir(w.project, w.env), chiefs = { claude: claude.chiefFor(w.project, "claude-1", w.env), codex: codex.chiefFor(w.project, "codex-1", w.env) };
  const tools = { claude, codex };
  const as = (provider, ...args) => tools[provider].sage([...args, "--project", w.project, "--chief", chiefs[provider]], w.env);
  const owner = (provider, ...args) => tools[provider].sage([...args, "--project", w.project], w.env);
  const refused = (provider, ...args) => {
    try { owner(provider, ...args); } catch (error) { return error.message; }
    assert.fail(`no refusal: ${args.join(" ")}`);
  };
  const gate = (id) => { const g = claude.read(dir, "gates").find((x) => x.id === id); return { ...g, answered: g.answered ? JSON.parse(g.answered) : "", picked: g.picked ? JSON.parse(g.picked) : "" }; };
  const task = (id) => claude.read(dir, "tasks").find((x) => x.id === id);
  const decisions = () => claude.read(dir, "decisions").map((d) => d.decision);
  return { ...w, dir, chiefs, as, owner, refused, gate, task, decisions };
}
const other = (provider) => (provider === "claude" ? "codex" : "claude");

function waiting(t, provider, { question = true, beforeSwitch } = {}) {
  const w = shared(t);
  const add = (who = provider, ...args) => w.as(who, "task", "add", "--title", "a change", "--name", tname(), ...ADD, ...args);
  const ready = (who = provider, ...args) => {
    const id = add(who, ...args).split(" ")[0];
    w.as(who, "task", id, "set", "state=briefed");
  };
  beforeSwitch?.(ready);
  const send = provider === "claude" ? claudeEvent : codexEvent;
  let turn_id;
  if (provider === "codex") {
    const mark = markFile(modeDirectory(w.env), "codex-1");
    mkdirSync(dirname(mark), { recursive: true });
    writeFileSync(mark, JSON.stringify({ session: "codex-1", source: "startup", pid: process.pid, lines: 1, sage: true }));
  }
  const say = (id, prompt) => {
    const previous = turn_id;
    turn_id = id;
    const records = [
      ...previous ? [{ type: "event_msg", payload: { type: "task_complete", turn_id: previous } }] : [],
      { type: "event_msg", payload: { type: "task_started", turn_id, turn_attribution: { turn_id, turn_trigger: "user" } } },
      { type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: prompt }],
        internal_chat_message_metadata_passthrough: { turn_id, content_item_kinds: ["user.text"], content_item_metadata: [{ provenance: { type: "user" } }] } } },
    ];
    if (provider === "codex") writeFileSync(join(w.base, "rollout.jsonl"), records.map(row => JSON.stringify(row) + "\n").join(""), { flag: "a" });
    return send(w, { hook_event_name: "UserPromptSubmit", turn_id, prompt });
  };
  assert.match(contextOf(say("owner-turn", "autopilot on")), /autopilot is on/i);
  const stop = (extra) => send(w, { hook_event_name: "Stop", turn_id, stop_hook_active: false,
    last_assistant_message: "The name awaits your decision.", ...provider === "claude" && { background_tasks: [] }, ...extra });
  if (question) {
    ready();
    w.as(provider, "gate", "add", "--message", QUESTION, "T1", "--question", "Which name?", "--options", "short|long", "--recommend", "short");
  }
  return { ...w, add, ready, say, stop };
}
function verified(w, provider) {
  const act = (...args) => w.as(provider, ...args);
  act("task", "add", "--title", "tiny change", "--name", tname(), "--size", "tiny", "--priority", "P2");
  act("task", "T1", "set", "state=building", "pr=42");
  act("verdict", "T1", "--kind", "checks-pass", "--sha", "a".repeat(40));
  act("task", "T1", "set", "state=verified");
}
for (const provider of ["claude", "codex"]) {
  test(`T1462 ${provider}: a designer can start while another chief holds the last lead slot`, t => {
    const w = waiting(t, provider, { question: false });
    const act = (...args) => w.as(provider, ...args);
    act("task", "add", "--title", "new screen", "--name", tname(), "--size", "large", "--priority", "P2");
    act("task", "T1", "set", "state=designing");
    w.ready(other(provider));
    w.as(other(provider), "run", "add", "T2", "--role", "lead");
    act("config", "max_agents=4", "max_leads=1");
    const card = () => claudeEvent(w, { hook_event_name: "PreToolUse", tool_name: "AskUserQuestion", tool_input: {} })?.hookSpecificOutput?.permissionDecision;
    const design = w.stop();
    const choice = provider === "claude" && card();
    act("run", "add", "T1", "--role", "designer");
    assert.equal(claude.read(w.dir, "runs")[1].status, "running");
    assert.match(design?.reason ?? "", /\bT1\b/);
    if (provider === "claude") assert.equal(choice, "deny");
    act("run", "done", "R2", "--status", "done", "--tokens", "100");
    act("config", "max_agents=1");
    assert.equal(w.stop()?.decision, undefined, "the PE needs an agent slot");
    if (provider === "claude") assert.equal(card(), undefined);
    act("config", "max_agents=4");
    assert.match(w.stop()?.reason ?? "", /\bT1\b/, "the PE needs no lead slot");
    assert.match(act("run", "add", "T1", "--role", "pe"), /running · pe on T1/);
  });
  test(`T1462 ${provider}: the approved pilot can start its PE but must wait for a lead to build`, t => {
    const w = waiting(t, provider, { question: false });
    const act = (...args) => w.as(provider, ...args);
    w.add(provider, "--add", "pe", "--why", "check the new rule before the build");
    w.add();
    act("milestone", "propose", "--name", "M", "--goal", "g", "--pilot", "T1", "--tasks", "T2");
    act("gate", "answer", "G1", "--option", "1");
    w.ready(other(provider));
    w.as(other(provider), "run", "add", "T3", "--role", "lead");
    act("config", "max_agents=4", "max_leads=1");
    assert.match(w.stop()?.reason ?? "", /\bT1\b/);
    act("task", "T1", "set", "state=briefed");
    assert.match(w.stop()?.reason ?? "", /\bT1\b/, "the direct PE is still due");
    act("run", "add", "T1", "--role", "pe");
    act("run", "done", "R2", "--status", "done", "--tokens", "100");
    assert.equal(w.stop()?.decision, undefined);
    act("config", "max_leads=2");
    assert.match(w.stop()?.reason ?? "", /\bT1\b/);
  });
  test(`T1462 ${provider}: a new brief replaces the old lead but never retries a refusal`, t => {
    const w = waiting(t, provider, { question: false });
    w.ready();
    w.as(provider, "task", "T1", "set", "state=building");
    w.as(provider, "run", "add", "T1", "--role", "lead");
    w.as(provider, "task", "T1", "set", "state=briefed", "--why", "the plan changed");
    assert.equal(claude.read(w.dir, "runs")[0].status, "blocked");
    assert.match(w.stop()?.reason ?? "", /\bT1\b/);
    w.as(provider, "run", "add", "T1", "--role", "lead");
    w.as(provider, "run", "done", "R2", "--status", "blocked", "--tokens", "100", "--report", "required read refused");
    assert.equal(w.stop()?.decision, undefined);
  });
  test(`T1462 ${provider}: an applied answer releases only its question`, t => {
    const w = waiting(t, provider, { question: false });
    w.ready();
    const question = (id, helper) => {
      w.as(provider, "run", "add", "T1", "--role", "lead");
      if (helper) {
        w.as(provider, "run", "add", "T1", "--role", "qa");
        w.as(provider, "run", "done", helper, "--status", "done", "--tokens", "100");
      }
      w.as(provider, "run", "done", id, "--status", "question", "--tokens", "100");
    };
    question("R1");
    w.as(provider, "gate", "add", "--message", QUESTION, "T1", "--run", "R1", "--question", "Which name?", "--options", "short|long", "--recommend", "short");
    assert.doesNotMatch(w.stop({ background_tasks: [{ status: "running" }] })?.reason ?? "", /\bT1\b/);
    w.as(provider, "gate", "answer", "G1", "--option", "1");
    assert.match(w.stop()?.reason ?? "", /\bT1\b/);
    question("R2", "R3");
    assert.equal(w.stop()?.decision, undefined, "the first answer does not solve the next question");
    w.as(provider, "gate", "add", "--message", QUESTION, "T1", "--question", "Which color?", "--options", "red|blue", "--recommend", "red");
    w.as(provider, "gate", "answer", "G2", "--option", "2");
    assert.match(w.stop()?.reason ?? "", /\bT1\b/, "a question without --run");
    question("R4");
    assert.equal(w.stop()?.decision, undefined, "an answer without --run also applies only once");
  });
  test(`T1462 ${provider}: full capacity still allows the chief to check a verified PR`, t => {
    const w = waiting(t, provider, { question: false });
    verified(w, provider);
    w.ready();
    w.ready(other(provider));
    w.as(other(provider), "run", "add", "T3", "--role", "lead");
    for (const agents of [1, 4]) {
      w.as(provider, "config", "max_agents=" + agents, "max_leads=1");
      const out = w.stop();
      assert.match(out?.reason ?? "", /\bT1\b/);
      assert.doesNotMatch(out.reason, /\bT[23]\b/);
      assert.equal(w.task("T1").state, "verified");
    }
    w.as(provider, "task", "T1", "set", "state=pr-ready");
    assert.match(w.stop()?.reason ?? "", /\bT1\b/);
    w.as(provider, "gate", "add", "--message", QUESTION, "T1", "--question", "Which name?", "--options", "short|long", "--recommend", "short");
    assert.equal(w.stop({ background_tasks: [{ status: "running" }] })?.decision, undefined);
  });
  test(`T1462 ${provider}: a switch acknowledgement alone leaves briefed work`, t => {
    const w = waiting(t, provider, { question: false, beforeSwitch: ready => ready() });
    const ack = { last_assistant_message: "Enabled." };
    assert.match(w.stop(ack)?.reason ?? "", /\bT1\b/);
    assert.equal(w.stop({ ...ack, stop_hook_active: true })?.decision, undefined);
    assert.deepEqual(claude.read(w.dir, "runs"), []);
  });
  test(`T1462 ${provider}: ordinary completion after a local refusal leaves independent work`, t => {
    const w = waiting(t, provider, { question: false });
    w.say("ordinary-turn", "Continue with the sample and contract.");
    const act = (...args) => w.as(provider, ...args);
    act("task", "add", "--title", "review sample", "--name", tname(), "--size", "investigate", "--priority", "P2");
    for (const state of ["briefed", "building", "reviewing", "verifying"]) act("task", "T1", "set", "state=" + state);
    act("verdict", "T1", "--kind", "evidence-clean");
    act("task", "T1", "set", "state=concluded");
    w.ready();
    act("run", "add", "T2", "--role", "lead");
    act("run", "done", "R1", "--status", "blocked", "--tokens", "100", "--report", "Local check refused");
    const end = { last_assistant_message: "The sample review is complete. A local check was refused." };
    assert.equal(w.stop(end)?.decision, undefined);
    w.ready();
    const out = w.stop(end);
    assert.equal(out?.decision, "block");
    assert.match(out.reason, /\bT3\b/);
    assert.doesNotMatch(out.reason, /\bT[12]\b|--gates/);
    assert.equal(w.stop({ ...end, stop_hook_active: true })?.decision, undefined);
    assert.deepEqual(claude.read(w.dir, "runs").map(r => r.status), ["blocked"]);
  });
  test(`T1462 ${provider}: framing another task alone does not make it ready`, t => {
    const w = waiting(t, provider);
    w.add();
    assert.equal(w.stop({ background_tasks: [{ status: "running" }] })?.decision, undefined);
  });
  test(`T1462 ${provider}: only the approved pilot can start, unless parked`, t => {
    const w = waiting(t, provider, { question: false });
    w.add();
    w.add();
    w.as(provider, "milestone", "propose", "--name", "M", "--goal", "g", "--pilot", "T1", "--tasks", "T2");
    assert.equal(w.stop({ background_tasks: [{ status: "running" }] })?.decision, undefined);
    w.as(provider, "gate", "answer", "G1", "--option", "1");
    const out = w.stop();
    assert.match(out?.reason ?? "", /\bT1\b/);
    assert.doesNotMatch(out.reason, /\bT2\b/);
    w.as(provider, "task", "T1", "set", "priority=P3");
    assert.equal(w.stop()?.decision, undefined);
  });
  test(`T1462 ${provider}: an open question holds only its task at Stop`, t => {
    const w = waiting(t, provider);
    w.ready();
    const out = w.stop();
    assert.equal(out?.decision, "block");
    assert.match(out.reason, /\bT2\b/);
    if (provider === "claude") {
      assert.match(out.reason, /\bT2\b[\s\S]*only if[\s\S]*--gates C1/i, "keep the wait if the chief finds a missing tool");
      assert.equal(out.reason.match(/--gates/g).length, 1);
    } else assert.doesNotMatch(out.reason, /--gates/);
    assert.equal(w.stop({ stop_hook_active: true })?.decision, undefined);
    assert.equal(w.gate("G1").answer, "");
    assert.deepEqual(claude.read(w.dir, "runs"), []);
    assert.equal(w.stop({ agent_id: "agent-1" })?.decision, undefined);
    w.as(provider, "gate", "answer", "G1", "--option", "1");
    const after = w.stop();
    assert.match(after?.reason ?? "", /\bT2\b/);
    assert.doesNotMatch(after.reason, /\bG1\b/);
  });
  test(`T1462 ${provider}: only the chief's independent work counts`, t => {
    const w = waiting(t, provider);
    const first = w.stop();
    if (provider === "claude") assert.match(first.reason, /--gates C1/);
    else assert.equal(first?.decision, undefined);
    w.ready(other(provider));
    w.ready(provider, "--waits", "T1");
    w.add();
    w.as(provider, "task", "T4", "set", "state=abandoned");
    assert.equal(w.stop()?.decision, undefined);
    w.as(provider, "task", "T3", "set", "waits=none");
    assert.match(w.stop().reason, /\bT3\b/);
    w.as(provider, "run", "add", "T3", "--role", "lead");
    assert.equal(w.stop()?.decision, undefined, "no second lead");
    w.as(provider, "run", "done", "R1", "--status", "failed", "--why", "required read failed");
    assert.equal(w.stop()?.decision, undefined, "do not repeat a failed run");
  });
  test(`T1462 ${provider}: limits, an explicit off and disabled mode`, t => {
    const w = waiting(t, provider);
    const stop = () => w.stop({ background_tasks: [{ status: "running" }] });
    w.ready();
    w.ready(other(provider));
    w.as(other(provider), "run", "add", "T3", "--role", "lead");
    w.as(provider, "config", "max_agents=1");
    assert.equal(stop()?.decision, undefined, "the project is full");
    w.as(provider, "config", "max_agents=4", "max_leads=1");
    assert.equal(stop()?.decision, undefined, "no place for a lead");
    w.as(provider, "config", "max_leads=2");
    assert.match(stop().reason, /\bT2\b/);
    HOOKS[provider].say(w, "autopilot off");
    assert.equal(stop()?.decision, undefined);
    HOOKS[provider].say(w, "sage mode off");
    assert.equal(w.stop()?.decision, undefined);
  });
  test(`T1462 ${provider}: a required logbook read fails`, t => {
    const w = waiting(t, provider);
    w.ready();
    writeFileSync(join(w.dir, "runs.tsv"), "broken");
    assert.equal(w.stop({ background_tasks: [{ status: "running" }] })?.decision, undefined);
  });
  for (const leadFirst of [true, false]) test(`T1462 ${provider}: a disconnected lead stays blocked when the ${leadFirst ? "lead" : "helper"} ends first`, t => {
    const w = waiting(t, provider);
    w.ready();
    w.as(provider, "run", "add", "T2", "--role", "lead");
    w.as(provider, "run", "add", "T2", "--role", "qa");
    const lead = () => w.as(provider, "run", "done", "R1", "--status", "blocked", "--tokens", "100", "--report", "tools disconnected");
    const helper = () => w.as(provider, "run", "done", "R2", "--status", "done", "--tokens", "100");
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
    (leadFirst ? lead : helper)();
    t.mock.timers.tick(2000);
    (leadFirst ? helper : lead)();
    assert.equal(w.stop({ background_tasks: [{ status: "running" }] })?.decision, undefined);
  });
}

test("T1462 Claude: a conditional wait leaves the normal wait available after independent work", t => {
  const w = waiting(t, "claude");
  w.ready();
  const busy = { background_tasks: [{ status: "running" }] };
  assert.doesNotMatch(w.stop(busy).reason, /--gates/);
  assert.match(w.stop().reason, /--gates C1/);
  w.as("claude", "run", "add", "T2", "--role", "lead");
  assert.equal(w.stop(busy)?.decision, undefined);
  w.as("claude", "run", "done", "R1", "--status", "blocked", "--tokens", "100", "--report", "Missing tool");
  const idle = w.stop();
  assert.match(idle.reason, /--gates C1/);
  assert.doesNotMatch(idle.reason, /\bT2\b/);
  assert.equal(w.stop()?.decision, undefined, "no second wait");
});

test("T1462 Claude: a chief can check a verified PR while another project holds the last slot", t => {
  const w = waiting(t, "claude", { question: false });
  verified(w, "claude");
  w.ready();
  w.as("claude", "config", "cap_total=1");
  const slots = slotsFor(join(w.env.SAGE_HOOKS_STATE, "slots"), "other");
  assert.ok(slots.take("other", 1, "elsewhere", { role: "sage:qa" }).ok);
  const out = w.stop();
  assert.match(out?.reason ?? "", /\bT1\b/);
  assert.doesNotMatch(out.reason, /\bT2\b/);
  assert.equal(claudeEvent(w, { hook_event_name: "PreToolUse", tool_name: "AskUserQuestion", tool_input: {} })?.hookSpecificOutput?.permissionDecision, "deny");
});

test("T1462 Claude: another project can fill the last slot for Stop and the choice card", t => {
  const w = waiting(t, "claude");
  w.ready();
  w.as("claude", "config", "cap_total=1");
  const cwd = join(w.base, "second");
  mkdirSync(cwd);
  const elsewhere = { cwd, session_id: "another-chief", tool_name: "Agent", tool_use_id: "other-run",
    tool_input: { subagent_type: "sage:investigate", prompt: brief("R1", "T1") } };
  claudeEvent(w, { cwd, session_id: elsewhere.session_id, hook_event_name: "UserPromptSubmit", prompt: "sage mode" });
  const start = id => claudeEvent(w, { ...elsewhere, hook_event_name: "PreToolUse", tool_use_id: id })?.hookSpecificOutput;
  assert.notEqual(start("other-run")?.permissionDecision, "deny");
  assert.match(start("next-run")?.permissionDecisionReason ?? "", /total cap is 1/);
  const stop = () => w.stop({ background_tasks: [{ status: "running" }] });
  assert.equal(stop()?.decision, undefined);
  assert.equal(claudeEvent(w, { hook_event_name: "PreToolUse", tool_name: "AskUserQuestion", tool_input: {} })?.hookSpecificOutput?.permissionDecision, undefined);
  claudeEvent(w, { ...elsewhere, hook_event_name: "PostToolUseFailure" });
  assert.match(stop()?.reason ?? "", /\bT2\b/);
});

for (const current of [false, true]) {
  test(`T1462 Claude: a stopped ${current ? "current" : "other"} session with a fresh slot at Stop, card and admission`, t => {
    const w = waiting(t, "claude");
    w.ready();
    w.as("claude", "config", "cap_total=1");
    const session_id = current ? "claude-1" : "claude-3";
    if (!current) claudeEvent(w, { session_id, hook_event_name: "UserPromptSubmit", prompt: "sage mode" });
    const slots = slotsFor(join(w.env.SAGE_HOOKS_STATE, "slots"), session_id);
    assert.ok(slots.take("app", 1, "first", { role: "sage:qa" }).ok);
    slots.result("first", undefined, { status: "async_launched", agentId: "qa" });
    const decision = () => [
      /\bT2\b/.test(w.stop({ background_tasks: [{ id: "qa", status: "running" }] })?.reason ?? ""),
      claudeEvent(w, { hook_event_name: "PreToolUse", tool_name: "AskUserQuestion", tool_input: {} })?.hookSpecificOutput?.permissionDecision,
    ];
    assert.deepEqual(decision(), [false, undefined]);
    claudeEvent(w, { session_id, hook_event_name: "SessionEnd", reason: "logout" });
    assert.ok(claude.stoppedSessions(w.project, w.env).includes(session_id));
    const after = decision();
    assert.ok(slots.holds("qa"), "neither check reclaims a slot");
    assert.equal(w.gate("G1").answer, "");
    assert.deepEqual(claude.read(w.dir, "runs"), []);
    const start = claudeEvent(w, { hook_event_name: "PreToolUse", tool_name: "Agent", tool_use_id: "next",
      tool_input: { subagent_type: "sage:investigate", prompt: brief("R1", "T2") } });
    assert.equal(start?.hookSpecificOutput?.permissionDecision, current ? "deny" : undefined);
    assert.equal(slots.holds("qa"), current, "only admission drops the other session's slot");
    assert.deepEqual(after, current ? [false, undefined] : [true, "deny"]);
  });
}

for (const bound of [false, true]) {
  test(`T1462 Claude: Stop and card see an expired ${bound ? "agent" : "pending"} slot without releasing it`, t => {
    const w = waiting(t, "claude");
    w.ready();
    w.as("claude", "config", "cap_total=1");
    const dir = join(w.env.SAGE_HOOKS_STATE, "slots"), slot = join(dir, "slot-1");
    const slots = slotsFor(dir, "other");
    assert.ok(slots.take("other", 1, "elsewhere", { role: "sage:qa" }).ok);
    if (bound) slots.result("elsewhere", undefined, { status: "async_launched", agentId: "qa" });
    const age = minutes => {
      const when = new Date(Date.now() - minutes * 60_000);
      utimesSync(slot, when, when);
    };
    const decision = () => [
      /\bT2\b/.test(w.stop()?.reason ?? ""),
      claudeEvent(w, { hook_event_name: "PreToolUse", tool_name: "AskUserQuestion", tool_input: {} })?.hookSpecificOutput?.permissionDecision,
    ];
    age(bound ? 45 : 5);
    assert.deepEqual(decision(), [false, undefined]);
    age(bound ? 75 : 15);
    assert.deepEqual(decision(), [true, "deny"]);
    assert.ok(existsSync(slot), "only admission reclaims the slot");
    assert.ok(slotsFor(dir, "claude-1").take("here", 1, "next").ok);
  });
}

test("T1462 Claude: a live helper protects its stale parent at Stop and admission", t => {
  const w = waiting(t, "claude");
  w.ready();
  w.as("claude", "config", "cap_total=2");
  const dir = join(w.env.SAGE_HOOKS_STATE, "slots"), slots = slotsFor(dir, "other");
  assert.ok(slots.take("other", 2, "parent").ok);
  slots.result("parent", undefined, { status: "async_launched", agentId: "agent" });
  assert.ok(slots.take("other", 2, "child", { caller: "agent", role: "sage:qa" }).ok);
  const stale = new Date(Date.now() - 75 * 60_000);
  utimesSync(join(dir, "slot-1"), stale, stale);
  assert.doesNotMatch(w.stop().reason, /\bT2\b/);
  assert.equal(slotsFor(dir, "claude-1").take("here", 2, "next").refused, "total");
});

test("T1462 Codex: a Claude total of one does not cap Codex", t => {
  const w = waiting(t, "codex");
  w.as("codex", "config", "cap_total=1", "max_agents=3", "max_leads=2");
  w.ready();
  w.ready();
  w.as("codex", "run", "add", "T3", "--role", "lead");
  assert.match(w.stop()?.reason ?? "", /\bT2\b/);
});

test("T1462 Codex: only the active turn can continue work", t => {
  const w = waiting(t, "codex");
  w.ready();
  w.say("current-turn", "Continue");
  assert.match(w.stop()?.reason ?? "", /\bT2\b/);
  assert.equal(w.stop({ turn_id: "owner-turn" })?.decision, undefined, "completed turn");
  assert.equal(w.stop({ turn_id: undefined })?.decision, undefined, "unknown turn");
});

test("T1462 Codex: an aborted turn or a missing owner record cannot continue work", t => {
  const w = waiting(t, "codex");
  w.ready();
  const file = join(w.base, "rollout.jsonl");
  writeFileSync(file, JSON.stringify({ type: "event_msg", payload: { type: "turn_aborted", turn_id: "owner-turn" } }) + "\n", { flag: "a" });
  assert.equal(w.stop()?.decision, undefined);
  writeFileSync(file, "");
  assert.equal(w.stop({ turn_id: "turn-2" })?.decision, undefined);
});

test("T1462 Claude: use text when a choice card would hold independent work", t => {
  const w = waiting(t, "claude");
  const ask = () => claudeEvent(w, { hook_event_name: "PreToolUse", tool_name: "AskUserQuestion", tool_input: {} })?.hookSpecificOutput;
  assert.equal(ask()?.permissionDecision, undefined);
  w.add();
  assert.equal(ask()?.permissionDecision, undefined, "framing alone leaves the card free");
  w.as("claude", "task", "T2", "set", "state=briefed");
  const answer = ask();
  assert.equal(answer?.permissionDecision, "deny");
  assert.match(answer.permissionDecisionReason, /text/);
  w.as("claude", "run", "add", "T2", "--role", "lead");
  assert.equal(ask()?.permissionDecision, "deny", "a running lead still needs the chief");
});

test("both chiefs are registered at sage mode on: C1 in Claude and C2 in Codex", (t) => {
  const w = shared(t);
  assert.deepEqual(w.chiefs, { claude: "C1", codex: "C2" });
});

test("first answer wins: a second answer to a plain or a takeover gate is refused, and names the first answer, its place and its time; a breakdown gate keeps its own rule", (t) => {
  const w = shared(t);
  w.as("claude", "task", "add", "--name", tname(), "--title", "a", ...ADD);
  w.as("claude", "gate", "add", "--message", QUESTION, "T1", "--question", "Which name?", "--options", "short|long", "--recommend", "short");
  assert.equal(w.owner("codex", "gate", "answer", "G1", "--option", "2", "--via", "codex-card"), "G1 answered · long");
  const { answered, picked } = w.gate("G1");
  assert.deepEqual([answered.via, picked.chief], ["codex-card", ""], "an answer from a terminal with no chief names no chief");
  const before = readFileSync(join(w.dir, "gates.tsv"), "utf8");
  for (const [provider, via] of [["claude", "claude-card"], ["codex", "chat"], ["claude", "board"]]) {
    assert.equal(w.refused(provider, "gate", "answer", "G1", "--option", "1", "--via", via), `G1 has the answer "long" already, from a Codex card at ${answered.at}: the first answer wins, so this answer is not recorded. Nothing changed.`);
  }
  assert.equal(readFileSync(join(w.dir, "gates.tsv"), "utf8"), before, "a refused answer writes nothing");

  w.as("claude", "gate", "replace", "T1", "--to", "C2");
  w.owner("claude", "gate", "answer", "G2", "--option", "2", "--via", "claude-card");
  assert.match(w.refused("codex", "gate", "answer", "G2", "--option", "1"), new RegExp(`^G2 has the answer "decline" already, from a Claude card at ${STAMP}: the first answer wins, so this answer is not recorded\\. To change the chief, open a new takeover gate\\. Nothing changed\\.$`));
  assert.equal(w.task("T1").chief, "C1");

  w.as("claude", "task", "add", "--name", tname(), "--title", "b", ...ADD);
  w.as("claude", "milestone", "propose", "--name", "M", "--goal", "g", "--pilot", "T1", "--tasks", "T2");
  w.owner("claude", "gate", "answer", "G3", "--option", "3");
  const drop = w.gate("G3").answered;
  assert.equal(drop.via, "chat");
  const again = w.refused("codex", "gate", "answer", "G3", "--option", "1", "--via", "codex-card");
  assert.ok(again.startsWith(`G3 has the answer "drop" already, from the chat at ${drop.at}: the first answer wins, so this answer is not recorded.`), again);
  assert.match(again, / G3 is a breakdown gate, and a breakdown gate answers once: for a change of mind, the chief proposes the milestone again \(sage milestone propose <M>\)/);
  assert.equal(w.gate("G3").answer, "drop");
  assert.equal(w.refused("claude", "gate", "answer", "G1", "--option", "1", "--via", "phone"), `--via is the place of the owner's answer: board, claude-card, codex-card, chat. Nothing changed.`);
});

test("T1156 F-T1156-40, T1219: in an archived project, every owner write (gate answer, undo and give, chief name) is refused with one text from every place and both providers; archive, restore and config name= stay open, and Restore lets the answer land", (t) => {
  const w = shared(t);
  w.as("claude", "task", "add", "--name", tname(), "--title", "a", ...ADD);
  w.as("claude", "gate", "add", "--message", QUESTION, "T1", "--question", "Ship it?", "--options", "yes|no", "--recommend", "yes");
  w.owner("claude", "gate", "answer", "G1", "--option", "1", "--via", "board");
  w.owner("claude", "config", "archived=yes");
  const tables = () => ["gates", "tasks", "decisions"].map((table) => readFileSync(join(w.dir, `${table}.tsv`), "utf8")).join("\n");
  const before = tables(), shut = "This project is archived, so it takes no answer and no other owner write. Restore it first, on the board or with sage config archived=no in its own chat when the owner asks for it, then try again. Nothing changed.";
  for (const provider of ["claude", "codex"]) {
    for (const via of ["chat", "claude-card", "codex-card", "board"]) assert.equal(w.refused(provider, "gate", "answer", "G1", "--option", "2", "--via", via), shut, `${provider} gate answer --via ${via}`);
    assert.equal(w.refused(provider, "gate", "undo", "G1"), shut, `${provider} gate undo: the board answer from before the archive stays`);
    assert.equal(w.refused(provider, "gate", "give", "T1", "--to", "C2"), shut, `${provider} gate give`);
    assert.equal(w.refused(provider, "chief", "name", "C2", "Codex desk"), shut, `${provider} chief name`);
  }
  assert.equal(tables(), before, "a refused owner write writes nothing");
  assert.equal(existsSync(join(w.dir, "chief-names.json")), false, "a refused chief name writes no name");

  assert.match(w.as("claude", "config", "name=Lantern"), /^name=Lantern archived=yes /, "a name is not work: config name= lands in an archived project");
  assert.match(w.owner("codex", "config", "archived=yes"), /is archived already/, "archive stays open");
  w.owner("claude", "config", "archived=no");
  assert.match(w.owner("codex", "gate", "undo", "G1"), /^G1 undone/, "after Restore the undo lands");
  assert.match(w.owner("codex", "gate", "answer", "G1", "--option", "2", "--via", "board"), /^G1 recorded · no · from the board/, "after Restore the same answer lands");
});

for (const owning of ["claude", "codex"]) {
  test(`a board answer only records; the ${owning} chief's hook applies it at its next step and records the pickup, and the other chief's hook leaves it`, (t) => {
    const w = shared(t);
    const me = w.chiefs[owning];
    w.as(owning, "task", "add", "--name", tname(), "--title", "a", ...ADD);
    w.as(owning, "gate", "add", "--message", QUESTION, "T1", "--question", "Ship it?", "--options", "yes|no", "--recommend", "yes");
    const said = w.owner(other(owning), "gate", "answer", "G1", "--option", "2", "--via", "board");
    assert.match(said, new RegExp(`^G1 recorded · no · from the board, at ${STAMP}\\. It acts when ${me} \\(${owning}\\) picks it up at its next ${owning === "codex" ? "turn: a message in its chat, or its next tool call" : "step"}; until then, sage gate undo G1 takes it back\\.$`));
    let g = w.gate("G1");
    assert.equal(g.answer, "", "the answer does not act before the pickup");
    assert.deepEqual([g.answered.via, g.answered.answer, g.picked], ["board", "no", ""]);
    assert.match(w.owner("claude", "status"), /gates {3}0 open · 1 answered on the board, not picked up yet · G1 .*\(board answer: no\)/, "F-T1059-9: a pending board answer is not an open question");
    assert.ok(!w.decisions().some((d) => d.endsWith("→ no")), "no decision before the pickup");

    assert.equal(contextOf(HOOKS[other(owning)].step(w)), "", "the other chief does not pick up a gate that is not its own");
    assert.equal(w.gate("G1").answer, "");

    const note = contextOf(HOOKS[owning].step(w));
    assert.match(note, new RegExp(`^sage: the owner answered on the board, and this hook applied that answer for you.*\\n- G1 \\(T1\\): the owner answered "no" on the board at ${g.answered.at}\\. Picked up at ${STAMP}, so it has no undo now: G1 answered · no$`, "s"));
    g = w.gate("G1");
    assert.equal(g.answer, "no");
    assert.deepEqual([g.answered.via, g.answered.at, "answer" in g.answered, g.picked.chief], ["board", w.gate("G1").answered.at, false, me]);
    assert.ok(w.decisions().includes("Ship it? → no"));
    assert.equal(contextOf(HOOKS[owning].step(w)), "", "a pickup happens once");
    assert.match(w.refused(other(owning), "gate", "undo", "G1"), new RegExp(`^G1 has the board answer "no", and ${me} picked it up at ${STAMP}, so it acted already: an undo works only before the pickup\\. Nothing changed\\.$`));
  });
}

for (const owning of ["claude", "codex"]) {
  test(`T1156 F-T1156-49: a board answer recorded before an archive waits while the project is archived; the ${owning} chief's hook applies it only after Restore`, (t) => {
    const w = shared(t);
    w.as(owning, "task", "add", "--name", tname(), "--title", "a", ...ADD);
    w.as(owning, "gate", "add", "--message", QUESTION, "T1", "--question", "Ship it?", "--options", "yes|no", "--recommend", "yes");
    w.owner(other(owning), "gate", "answer", "G1", "--option", "2", "--via", "board");
    w.owner(other(owning), "config", "archived=yes");
    assert.equal(contextOf(HOOKS[owning].step(w)), "", "no pickup while archived");
    assert.equal(contextOf(HOOKS[owning].say(w, "go on")), "", "no pickup at a message either");
    const g = w.gate("G1");
    assert.deepEqual([g.answer, g.answered.answer, g.picked], ["", "no", ""], "the answer still waits, not applied and not cleared");
    assert.ok(!w.decisions().some((d) => d.includes("G1")), "no decision while archived");
    w.owner(other(owning), "config", "archived=no");
    assert.match(contextOf(HOOKS[owning].step(w)), /- G1 \(T1\): the owner answered "no" on the board at .*G1 answered · no$/s, "after Restore the hook applies the waiting answer");
    assert.equal(w.gate("G1").answer, "no");
  });
}

test("a board answer and a card answer race under the logbook lock, from both providers: the first one wins, and the other names it", async (t) => {
  const w = shared(t);
  w.as("claude", "task", "add", "--name", tname(), "--title", "a", ...ADD);
  const gates = 8;
  for (let i = 0; i < gates; i++) w.as("claude", "gate", "add", "--message", QUESTION, "T1", "--question", `Q${i}?`, "--options", "a|b", "--recommend", "a");
  const answer = (provider, gate, option, via) => new Promise((done) => {
    const child = spawn(process.execPath, [TOOLS[provider], "gate", "answer", gate, "--option", option, "--via", via, "--project", w.project], { env: w.env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => done({ code, out: out.trim(), via }));
  });
  for (let i = 0; i < gates; i++) {
    const card = i % 2 ? ["codex", "codex-card"] : ["claude", "claude-card"], id = `G${i + 1}`;
    const results = await Promise.all([answer("claude", id, "1", "board"), answer(card[0], id, "2", card[1])]);
    const won = results.filter((r) => r.code === 0), lost = results.filter((r) => r.code !== 0);
    assert.equal(won.length, 1, `${id}: exactly one answer wins: ${JSON.stringify(results)}`);
    const g = w.gate(id), place = { board: "the board", "claude-card": "a Claude card", "codex-card": "a Codex card" }[won[0].via];
    assert.equal(g.answered.via, won[0].via);
    assert.match(lost[0].out, new RegExp(`^sage: ${id} has the answer "${won[0].via === "board" ? "a" : "b"}" already, from ${place} at ${STAMP}: the first answer wins`), `${id}: the loser names the winner`);
  }
});

test("Undo works only before the pickup: it clears a board answer so that a card answer can land, and it is refused for a card answer", (t) => {
  const w = shared(t);
  w.as("claude", "task", "add", "--name", tname(), "--title", "a", ...ADD);
  w.as("claude", "gate", "add", "--message", QUESTION, "T1", "--question", "Ship it?", "--options", "yes|no", "--recommend", "yes");
  assert.equal(w.refused("codex", "gate", "undo", "G1"), "G1 has no answer, so there is nothing to undo. Nothing changed.");
  w.owner("codex", "gate", "answer", "G1", "--option", "2", "--via", "board");
  assert.match(w.refused("claude", "gate", "answer", "G1", "--option", "1", "--via", "claude-card"), /^G1 has the answer "no" already, from the board at .*No chief has picked it up yet, so the owner can take it back first: sage gate undo G1\. Nothing changed\.$/);
  assert.equal(w.owner("codex", "gate", "undo", "G1"), `G1 undone · the board answer "no" is gone, and G1 is open again.`);
  assert.deepEqual([w.gate("G1").answer, w.gate("G1").answered], ["", ""]);
  assert.ok(w.decisions().includes("G1 board answer undone: no"));
  assert.equal(contextOf(HOOKS.claude.step(w)), "", "nothing to pick up after the undo");
  assert.equal(w.as("codex", "gate", "answer", "G1", "--option", "1", "--via", "codex-card"), "G1 answered · yes");
  assert.deepEqual([w.gate("G1").picked.chief, w.gate("G1").answered.via], ["C2", "codex-card"], "a card answer counts as picked at once, by the chief that recorded and applied it, not by the owning chief C1");
  assert.match(w.refused("codex", "gate", "undo", "G1"), /^G1 has the answer "yes" from a Codex card at \S+\. An answer acts at once unless it comes from the board, so only a board answer that no chief picked up yet has an undo\. Nothing changed\.$/);
});

test("Undo and the pickup race under the same lock: for each gate exactly one of them wins", async (t) => {
  const w = shared(t);
  w.as("claude", "task", "add", "--name", tname(), "--title", "a", ...ADD);
  const gates = 6;
  for (let i = 1; i <= gates; i++) w.as("claude", "gate", "add", "--message", QUESTION, "T1", "--question", `Q${i}?`, "--options", "a|b", "--recommend", "a");
  const run = (args, input) => new Promise((done) => {
    const child = spawn(process.execPath, args, { env: w.env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => done({ code, out }));
    child.stdin.end(input ?? "");
  });
  for (let i = 1; i <= gates; i++) {
    const id = `G${i}`;
    w.owner("codex", "gate", "answer", id, "--option", "2", "--via", "board");
    const [undo, hook] = await Promise.all([
      run([TOOLS.codex, "gate", "undo", id, "--project", w.project]),
      run([CLAUDE_HOOK], JSON.stringify({ session_id: "claude-1", cwd: w.project, hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: "ls" }, tool_response: {} })),
    ]);
    const g = w.gate(id), picked = new RegExp(`- ${id} \\(T1\\): the owner answered "b"`).test(contextOf(JSON.parse(hook.out || "null")));
    if (undo.code === 0) {
      assert.match(undo.out, new RegExp(`^${id} undone`));
      assert.equal(picked, false, `${id}: an undone answer is never applied`);
      assert.deepEqual([g.answer, g.answered], ["", ""]);
    } else {
      assert.match(undo.out, new RegExp(`${id} has the board answer "b", and C1 picked it up at`), `${id}: the late undo names the pickup`);
      assert.equal(picked, true);
      assert.deepEqual([g.answer, g.picked.chief], ["b", "C1"]);
    }
  }
});

for (const [from, to] of [["claude", "codex"], ["codex", "claude"]]) {
  test(`gate give hands a ${from} task to the ${to} chief through the one-recipient takeover gate, and the receiving chief applies a board approve`, (t) => {
    const w = shared(t);
    w.as(from, "task", "add", "--name", tname(), "--title", "a", ...ADD);
    const receiver = w.chiefs[to];
    const opened = w.owner(from, "gate", "give", "T1", "--to", receiver);
    assert.match(opened, new RegExp(`^G1 open · Hand the task "[^"]*" from .* chief to .* chief\\? No run ends as failed\\. .* Ref: T1 · ${w.chiefs[from]} \\(${from}\\) → ${receiver} \\(${to}\\) · runs none`));
    assert.match(w.owner(to, "gate", "give", "T1", "--to", receiver), /^G1 is open already · /, "the same open gate, not a second one");
    assert.deepEqual([w.gate("G1").kind, w.gate("G1").chief], ["replace", receiver]);
    assert.match(w.owner(to, "gate", "answer", "G1", "--option", "1", "--via", "board"), new RegExp(`It acts when ${receiver} \\(${to}\\) picks it up`));
    assert.equal(contextOf(HOOKS[from].step(w)), "", "the giving chief does not apply it");
    assert.equal(w.task("T1").chief, w.chiefs[from]);
    assert.match(contextOf(HOOKS[to].step(w)), new RegExp(`- G1 \\(T1\\): the owner answered "approve" on the board at ${STAMP}\\. Picked up at ${STAMP}, so it has no undo now: G1 answered · approve · T1 chief ${receiver}`));
    assert.equal(w.task("T1").chief, receiver);
    assert.equal(w.gate("G1").picked.chief, receiver);
    assert.ok(w.decisions().some((d) => d.startsWith("Hand the task ") && d.endsWith("→ approve")));
  });
}

for (const provider of ["claude", "codex"]) {
  test(`F-T1059-47: in ${provider}, gate give refuses a second takeover question for a task while one is open to another chief`, (t) => {
    const w = shared(t);
    w.as("claude", "task", "add", "--name", tname(), "--title", "a", ...ADD);
    writeFileSync(join(w.dir, "chiefs.tsv"), `${readFileSync(join(w.dir, "chiefs.tsv"), "utf8")}C3\tclaude\tclaude-3\t2026-01-01T00:00:00Z\n`);
    assert.match(w.owner(provider, "gate", "give", "T1", "--to", "C2"), /^G1 open · /);
    const before = readFileSync(join(w.dir, "gates.tsv"), "utf8");
    assert.equal(w.refused(provider, "gate", "give", "T1", "--to", "C3"), "G1 is open already: it asks to hand T1 to C2 (codex). A task has one open takeover question at a time: answer G1 first, then give T1 again (an answer on the board counts once the chief picks it up). Nothing changed.");
    assert.equal(readFileSync(join(w.dir, "gates.tsv"), "utf8"), before, "no second takeover question");
    w.owner(provider, "gate", "answer", "G1", "--option", "2", "--via", "chat");
    assert.match(w.owner(provider, "gate", "give", "T1", "--to", "C3"), /^G2 open · Hand the task "[^"]*" from its owning chief to another Claude chief\? .* Ref: T1 · C1 \(claude\) → C3 \(claude\) /);
  });
}

for (const provider of ["claude", "codex"]) {
  test(`F-T1076-10: in ${provider}, gate replace refuses a second takeover question for a task while one is open to another chief`, (t) => {
    const w = shared(t);
    w.as("claude", "task", "add", "--name", tname(), "--title", "a", ...ADD);
    writeFileSync(join(w.dir, "chiefs.tsv"), `${readFileSync(join(w.dir, "chiefs.tsv"), "utf8")}C3\tclaude\tclaude-3\t2026-01-01T00:00:00Z\n`);
    assert.match(w.owner(provider, "gate", "give", "T1", "--to", "C2"), /^G1 open · /);
    const before = readFileSync(join(w.dir, "gates.tsv"), "utf8");
    const third = (...args) => ({ claude, codex })[provider].sage([...args, "--project", w.project, "--chief", "C3"], w.env);
    assert.throws(() => third("gate", "replace", "T1", "--to", "C3"), { message: "G1 is open already: it asks to hand T1 to C2 (codex). A task has one open takeover question at a time: ask the owner to answer G1 first, then ask for T1 again. Nothing changed." });
    assert.equal(readFileSync(join(w.dir, "gates.tsv"), "utf8"), before, "no second takeover question");
    w.owner(provider, "gate", "answer", "G1", "--option", "2", "--via", "chat");
    assert.match(third("gate", "replace", "T1", "--to", "C3"), /^G2 open · Hand the task "[^"]*" from its owning chief to another Claude chief\? .* Ref: T1 · C1 \(claude\) → C3 \(claude\) /);
  });
}

test("a board answer that cannot act at the pickup is cleared, the gate opens again, and the chief hears why", (t) => {
  const w = shared(t);
  w.as("claude", "task", "add", "--name", tname(), "--title", "a", ...ADD);
  w.owner("claude", "gate", "give", "T1", "--to", "C2");
  w.owner("claude", "gate", "answer", "G1", "--option", "1", "--via", "board");
  w.as("claude", "run", "add", "T1", "--role", "qa");
  const note = contextOf(HOOKS.codex.step(w));
  assert.match(note, /- G1 \(T1\): the owner answered "approve" on the board at .*, and it cannot act: R1 started after G1 opened, so G1 does not name each run that ends as failed\. .* So sage cleared that answer, and G1 is open again: tell the owner why, and ask again\.$/);
  assert.deepEqual([w.gate("G1").answer, w.gate("G1").answered, w.task("T1").chief], ["", "", "C1"]);
  assert.equal(w.owner("codex", "gate", "answer", "G1", "--option", "2", "--via", "codex-card").split(" · ")[1], "decline");
});

test("gate add --message keeps the checked question message as gates/G<n>.json, and refuses another kind or a broken shape", (t) => {
  const w = shared(t);
  w.as("claude", "task", "add", "--name", tname(), "--title", "a", ...ADD);
  const file = join(w.base, "question.json");
  const message = { kind: "question", title: "Ship the new board?", blocks: [
    { t: "field", label: "Where", text: "The board is built." }, { t: "field", label: "Approve", text: "The release of the board." },
    { t: "field", label: "Choice", text: "Now or later." },
    { t: "table", head: ["Answer", "Next", "Cost"], rows: [["now", "It ships today.", "none"], ["later", "It waits a week.", "none"]], pick: 0 },
    { t: "field", label: "Default", text: "It waits." }, { t: "field", label: "Due", text: "Friday." }, { t: "field", label: "Next", text: "I ship it." }] };
  writeFileSync(file, JSON.stringify(message));
  const out = w.as("claude", "gate", "add", "T1", "--question", "Ship the new board?", "--options", "now|later", "--recommend", "now", "--message", file);
  assert.equal(out, "G1 open · Ship the new board?");
  const kept = JSON.parse(readFileSync(join(w.dir, "gates", "G1.json"), "utf8"));
  assert.deepEqual([kept.gate, kept.task, kept.message], ["G1", "T1", message]);
  assert.match(kept.text, /^QUESTION/);
  writeFileSync(file, JSON.stringify({ ...message, kind: "progress" }));
  assert.throws(() => w.as("claude", "gate", "add", "T1", "--question", "q?", "--options", "a|b", "--recommend", "a", "--message", file), /--message is the file of a question message .*not of "progress"\. Nothing written\./);
  writeFileSync(file, JSON.stringify({ ...message, blocks: message.blocks.slice(0, 2) }));
  assert.throws(() => w.as("claude", "gate", "add", "T1", "--question", "q?", "--options", "a|b", "--recommend", "a", "--message", file), /the message is not in its kind's shape, so the gate keeps no message in another shape\. Nothing written\./);
  assert.equal(claude.read(w.dir, "gates").length, 1, "a refused message opens no gate");
  assert.equal(existsSync(join(w.dir, "gates", "G2.json")), false);

  writeFileSync(file, JSON.stringify({ ...message, long: { title: "Ship the new board, in short", main: "the page holds the whole question." } }));
  assert.throws(() => w.as("claude", "gate", "add", "--question", "q?", "--options", "a|b", "--recommend", "a", "--message", file), /it needs a page, and a page lives in a task's pages folder: give the gate its task\. Nothing written\./);
  w.as("claude", "gate", "add", "T1", "--question", "Ship it now?", "--options", "now|later", "--recommend", "now", "--message", file);
  const { text } = JSON.parse(readFileSync(join(w.dir, "gates", "G2.json"), "utf8"));
  const named = text.split("\n").map((line) => line.trim()).filter((line) => line.startsWith("/") && line.endsWith(".html"));
  assert.equal(named.length, 1, text);
  assert.match(readFileSync(named[0], "utf8"), /^<!DOCTYPE html>/i, "the page that the kept text names exists");
});

test("T1178: gate add needs a question message, and on a task with pages a Page block (also one of another task's page) that the board's question view links; a takeover gate still opens with no message", (t) => {
  const w = shared(t);
  for (const title of ["photo import", "consistency", "names"]) w.as("claude", "task", "add", "--name", tname(), "--title", title, ...ADD);
  const file = join(w.base, "question.json"), asked = () => claude.read(w.dir, "gates").length;
  const ask = (task, blocks, ...extra) => {
    if (blocks) writeFileSync(file, JSON.stringify({ kind: "question", title: "Sign off on the design?", blocks }));
    return w.as("claude", "gate", "add", task, "--question", "Sign off on the design?", "--options", "approve|change", "--recommend", "approve", ...(blocks ? ["--message", file] : []), ...extra);
  };
  const plain = [
    { t: "field", label: "Where", text: "The design is done." }, { t: "field", label: "Approve", text: "The design, so that the build can start." },
    { t: "field", label: "Choice", text: "Build it or change it." },
    { t: "table", head: ["Answer", "Next", "Cost"], rows: [["approve", "The build starts.", "none"], ["change", "The designer changes it.", "about 1 h"]], pick: 0 },
    { t: "field", label: "Default", text: "It waits." }, { t: "field", label: "Due", text: "Friday." }, { t: "field", label: "Next", text: "I start the build." }];
  const page = (task, title, name) => [...plain, { t: "page", title, task, file: name }];

  assert.throws(() => ask("T1"), /^Error: a question to the owner names what to look at: give --message <the JSON file of a question message> .*with a Page block \{ "t": "page", "title": "<what to look at>", "task": "<T>", "file": "<file in that task's pages folder>" \} for the main page when the task has pages\. Nothing changed\.$/);
  assert.equal(asked(), 0, "no message: no gate");
  assert.match(ask("T1", plain), /^G1 open · /, "a task with no pages needs no Page block");

  const folders = Object.fromEntries(["T1", "T2", "T3"].map((id) => [id, w.as("claude", "pages", id)]));
  mkdirSync(join(folders.T1, "pipeline"));
  writeFileSync(join(folders.T1, "pipeline", "index.html"), "<!doctype html><title>pipeline</title>\n");
  writeFileSync(join(folders.T1, "specification.md"), "# Specification\n");
  mkdirSync(join(folders.T2, "consistency"));
  writeFileSync(join(folders.T2, "consistency", "index.html"), "<!doctype html><title>evidence</title>\n");
  assert.throws(() => ask("T1", plain), /^Error: T1's pages folder holds 2 pages \(pipeline\/index\.html, specification\.md\), so the question names the main one: add a Page block \{ "t": "page", "title": "<what to look at>", "task": "T1", "file": "<file in that task's pages folder>" \} to the message's blocks; it may name another task's page\. Nothing written\.$/);
  assert.equal(asked(), 1, "no Page block on a task with pages: no gate");
  assert.match(ask("T1", page("T1", "The pipeline design", "pipeline/index.html")), /^G2 open · /);
  assert.match(ask("T1", page("T2", "The consistency evidence", "consistency/index.html")), /^G3 open · /, "a Page block may name another task's page");

  writeFileSync(join(folders.T3, "question-0a1b2c3d.html"), "<!doctype html><title>an earlier question</title>\n");
  assert.match(ask("T3", plain), /^G4 open · /, "the page of an earlier message is not a page to look at");

  const sources = [{ id: "claude", path: dirname(w.dir), label: "claude" }];
  const model = buildBoardModel(readBoardSources(sources), { now: new Date().toISOString() }), key = model.tasks.find((x) => x.id === "T1").key;
  const view = (gate) => { const p = readerPage({ model, configured: sources, url: readerUrl(key, "question", gate), origin: "http://127.0.0.1:5000", render: renderMarkdown }); return p.top + p.rest; };
  assert.match(view("G2"), /<a href="\/pages\/[^/"]+\/T1\/pipeline\/index\.html">The pipeline design<\/a>/, "the question view links the task's page");
  assert.match(view("G3"), /<a href="\/pages\/[^/"]+\/T2\/consistency\/index\.html">The consistency evidence<\/a>/, "the question view links the other task's page");

  assert.match(w.as("claude", "gate", "replace", "T1", "--to", "C2"), /G5/, "sage's own takeover gate opens with no message");
});

test("the Claude Stop hook asks an idle chief with open gates to start the gates wait once; it is quiet while work runs, and it hands over a board answer", (t) => {
  const w = shared(t);
  const stop = (tasks, active = false) => claudeEvent(w, { hook_event_name: "Stop", stop_hook_active: active, last_assistant_message: "ok", background_tasks: tasks });
  w.as("claude", "task", "add", "--name", tname(), "--title", "a", ...ADD);
  assert.equal(stop([])?.decision, undefined, "no open gate: no wait");
  w.as("claude", "gate", "add", "--message", QUESTION, "T1", "--question", "Ship it?", "--options", "yes|no", "--recommend", "yes");
  assert.equal(stop([{ id: "a1", type: "subagent", status: "running" }])?.decision, undefined, "work runs, so it wakes the chief anyway");
  const told = stop([{ id: "a1", type: "subagent", status: "completed" }]);
  assert.equal(told.decision, "block");
  assert.ok(told.reason.startsWith("sage: G1 waits for the owner, and no agent or command of yours runs"));
  assert.ok(told.reason.includes(`${WAIT} --gates C1`) || told.reason.includes(`"${WAIT}" --gates C1`), told.reason);
  assert.match(told.reason, /with run_in_background true and the timeout 7200000,/, "F-T1386-13: the longest background time limit, 2 hours, so an unattended session wakes 4 times less often than with the 30-minute default");
  assert.match(told.reason, /Then start it again, in the background with the timeout 7200000, and send the owner no message\.$/, "F-T1386-17: also the start after a stop");
  assert.equal(stop([])?.decision, undefined, "told once for the same open gates");
  w.as("claude", "gate", "add", "--message", QUESTION, "T1", "--question", "Name?", "--options", "a|b", "--recommend", "a");
  assert.equal(stop([], true)?.decision, undefined, "never blocks a stop that a block started");
  assert.match(stop([]).reason, /^sage: G1, G2 wait for the owner/);
  w.owner("codex", "gate", "answer", "G2", "--option", "2", "--via", "board");
  const handed = stop([], true);
  assert.equal(handed.decision, "block");
  assert.match(handed.reason, /- G2 \(T1\): the owner answered "b" on the board at .*: G2 answered · b$/);
  assert.equal(w.gate("G2").picked.chief, "C1");
});

test("F-T1378-7: a message that breaks a rule while a gate waits: one stop gives both reasons, and the stop that it started passes", (t) => {
  const w = shared(t);
  const stop = (message, active = false) => claudeEvent(w, { hook_event_name: "Stop", stop_hook_active: active, last_assistant_message: message, background_tasks: [] });
  w.as("claude", "task", "add", "--name", tname(), "--title", "a", ...ADD);
  w.as("claude", "gate", "add", "--message", QUESTION, "T1", "--question", "Ship it?", "--options", "yes|no", "--recommend", "yes");
  const message = "T1 waits for your answer. Ship it?";
  const told = stop(message);
  assert.equal(told.decision, "block");
  const [miss, wait, ...rest] = told.reason.split("\n\n");
  assert.match(miss, /has no "Needs you" part/);
  assert.doesNotMatch(miss, /raw ids/);
  assert.match(wait, /^sage: G1 waits for the owner, and no agent or command of yours runs/);
  assert.deepEqual(rest, []);
  assert.equal(stop(message, true), undefined, "never two stops in a row");
});

test("wait.mjs --gates ends when a board answer comes, names it, and at its end with no change says to start again with no message to the owner", async (t) => {
  const w = shared(t);
  w.as("claude", "task", "add", "--name", tname(), "--title", "a", ...ADD);
  w.as("claude", "gate", "add", "--message", QUESTION, "T1", "--question", "Ship it?", "--options", "yes|no", "--recommend", "yes");
  const wait = (ms, ...args) => spawnSync(process.execPath, [WAIT, "--gates", ...args], { cwd: w.project, env: { ...w.env, SAGE_WAIT_MS: String(ms) }, encoding: "utf8", timeout: 60_000 });
  assert.equal(wait(300, "C1").stdout, "No answer yet to G1: this wait saw no change. Run this command again, in the background with the timeout 7200000, and send the owner no message about it: the owner gets a message only when something changed.\n");
  assert.match(wait(300).stdout, /^usage: node wait\.mjs --gates \[C<n>\]/, "a shared logbook needs the chief id");
  assert.equal(wait(300, "C2").stdout, "No gate of yours waits for the owner, so there is nothing to wait for.\n");
  const child = spawn(process.execPath, [WAIT, "--gates", "C1"], { cwd: w.project, env: { ...w.env, SAGE_WAIT_MS: "30000" }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (d) => (out += d));
  const ended = new Promise((done) => child.on("close", done));
  await new Promise((done) => setTimeout(done, 500));
  w.owner("codex", "gate", "answer", "G1", "--option", "1", "--via", "board");
  await ended;
  assert.match(out, /^G1 \(T1\) has the owner's answer "yes" from the board, at .*\.\nRun .* status now, as a command of its own: this hook applies the answer then, and tells you what it did\.\n$/);
  assert.equal(w.gate("G1").answer, "", "the wait applies nothing: the hook does");
});

test("F-T1386-18: the gates wait reads the logbook once in each 5 s while a gate waits, not in a tight loop", (t) => {
  const w = shared(t);
  w.as("claude", "task", "add", "--name", tname(), "--title", "a", ...ADD);
  w.as("claude", "gate", "add", "--message", QUESTION, "T1", "--question", "Ship it?", "--options", "yes|no", "--recommend", "yes");
  const reads = (ms) => {
    const r = spawnSync(process.execPath, ["--import", pathToFileURL(COUNT_READS).href, WAIT, "--gates", "C1"], { cwd: w.project, env: { ...w.env, SAGE_WAIT_MS: String(ms) }, encoding: "utf8", timeout: 60_000 });
    assert.match(r.stdout, /^No answer yet to G1: this wait saw no change\./);
    return { count: Number(/^file reads: (\d+)$/m.exec(r.stderr)[1]), stderr: r.stderr };
  };
  const once = reads(1).count, { count: waited, stderr } = reads(2000);
  assert.ok(waited < 2 * once, `the 2-second wait made ${waited} file reads; a 1-ms wait made ${once}. No clock bound: a 1-ms wait reads the logbook two or three times, a 2-second wait three times (start, first look, end), so it stays under twice the first count on any load; a tight loop reads it hundreds of times`);
  assert.doesNotMatch(stderr, /TimeoutNaNWarning/);
});

test("F-T1386-17: each instruction that starts the gates wait again names the 2-hour background limit, so an unattended session keeps the long limit after its first stop", () => {
  const chief = readFileSync(at("../plugins/sage/agents/chief-of-staff.md"), "utf8");
  const again = chief.split(/(?<=\.) /).filter((sentence) => /gates wait/.test(sentence) && /start it again/.test(sentence));
  assert.ok(again.length, "the chief's text tells it to start the wait again");
  for (const sentence of again) assert.match(sentence, /in the background with the timeout 7200000/, sentence);
});

test("T1379: the gates wait as the chief runs it has no 9-minute end, so no wake with nothing new: under a clock 600 times fast, with no change it still waits after 30 minutes (3 s), and a board answer ends it", async (t) => {
  const w = shared(t);
  w.as("claude", "task", "add", "--name", tname(), "--title", "a", ...ADD);
  w.as("claude", "gate", "add", "--message", QUESTION, "T1", "--question", "Ship it?", "--options", "yes|no", "--recommend", "yes");
  const child = spawn(process.execPath, ["--import", pathToFileURL(FAST_CLOCK).href, WAIT, "--gates", "C1"], { cwd: w.project, env: w.env, stdio: ["ignore", "pipe", "pipe"] });
  let out = "", closed = false;
  child.stdout.on("data", (d) => (out += d));
  const ended = new Promise((done) => child.on("close", () => done((closed = true))));
  try {
    await new Promise((done) => setTimeout(done, 3000));
    assert.equal(closed, false, `the wait ended with no change: ${out}`);
    w.owner("codex", "gate", "answer", "G1", "--option", "1", "--via", "board");
    await ended;
  } finally {
    if (!closed) child.kill("SIGKILL");
  }
  assert.match(out, /^G1 \(T1\) has the owner's answer "yes" from the board, at .*\.\nRun .* status now, as a command of its own: this hook applies the answer then, and tells you what it did\.\n$/);
});

for (const provider of ["claude", "codex"]) {
  test(`T1379: a ${provider} chief that has nothing new to say ends its turn with no message, and no hook makes it write one while a question waits`, (t) => {
    const w = shared(t);
    w.as(provider, "task", "add", "--name", tname(), "--title", "a", ...ADD);
    w.as(provider, "gate", "add", "--message", QUESTION, "T1", "--question", "Ship it?", "--options", "yes|no", "--recommend", "yes");
    const stop = (message) => (provider === "claude"
      ? claudeEvent(w, { hook_event_name: "Stop", stop_hook_active: false, last_assistant_message: message, background_tasks: [{ id: "b1", type: "shell", status: "running" }] })
      : codexEvent(w, { hook_event_name: "Stop", turn_id: `turn-${++turns}`, stop_hook_active: false, last_assistant_message: message }));
    assert.equal(stop("")?.decision, undefined, "an empty last message ends the turn");
    assert.equal(stop("T1 waits for your answer.")?.decision, undefined, "a task id alone does not stop a reply");
    assert.equal(stop("T1 waits for your answer. Ship it?")?.decision, "block", "a hidden request still stops the reply");
  });
}

test("the hooks keep each run's brief and report as briefs/R<n>.md and reports/R<n>.md, in Claude and in Codex", async (t) => {
  const w = shared(t);
  w.as("claude", "task", "add", "--name", tname(), "--title", "a", ...ADD);
  w.as("claude", "task", "T1", "set", "state=briefed");
  w.as("claude", "task", "T1", "set", "state=building", "branch=sage/t1-a");
  w.as("claude", "run", "add", "T1", "--role", "implementer", "--branch", "sage/t1-a");
  const start = { subagent_type: "sage:implementer", description: "build", prompt: brief("R1", "T1"), run_in_background: true };
  const denied = claudeEvent(w, { hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: start, tool_use_id: "start-1" })?.hookSpecificOutput?.permissionDecision;
  assert.equal(denied, undefined);
  assert.equal(readFileSync(join(w.dir, "briefs", "R1.md"), "utf8"), brief("R1", "T1"), "Claude keeps the brief at the agent's start");
  claudeEvent(w, { hook_event_name: "PostToolUse", tool_name: "Agent", tool_use_id: "start-1", tool_response: { status: "async_launched", agentId: "agent-1" } });
  claudeEvent(w, { hook_event_name: "SubagentStart", agent_id: "agent-1", agent_type: "sage:implementer" });
  claudeEvent(w, { hook_event_name: "SubagentStop", agent_id: "agent-1", agent_type: "sage:implementer", last_assistant_message: REPORT, stop_hook_active: false });
  assert.equal(readFileSync(join(w.dir, "reports", "R1.md"), "utf8"), REPORT, "Claude keeps the report at the agent's end");

  w.as("codex", "task", "add", "--name", tname(), "--title", "b", ...ADD);
  w.as("codex", "run", "add", "T2", "--role", "qa");
  const name = "sage_qa_t2_r2", transcript = join(w.base, "child.jsonl");
  writeFileSync(transcript, `${JSON.stringify({ type: "session_meta", payload: { id: "child-thread", agent_path: `/root/${name}` } })}\n`);
  const run = (module, call, input) => {
    const code = `import * as m from ${JSON.stringify(module)}; import { readFileSync } from "node:fs"; process.stdout.write(JSON.stringify(m.${call}(JSON.parse(readFileSync(0, "utf8")))));`;
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", code], { input: JSON.stringify(input), env: w.env, encoding: "utf8", timeout: 60_000 });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  const checked = `import { recordBrief } from ${JSON.stringify(BRIEF_HOOK)}; process.stdout.write(JSON.stringify(recordBrief(${JSON.stringify(w.project)}, ${JSON.stringify(name)}, ${JSON.stringify(brief("R2", "T2"))}, process.env, "codex-1")));`;
  assert.equal(spawnSync(process.execPath, ["--input-type=module", "-e", checked], { env: w.env, encoding: "utf8" }).stdout, "[]");
  run(BRIEF_HOOK, "briefHook", { hook_event_name: "SubagentStart", session_id: "codex-1", transcript_path: transcript, cwd: w.project });
  assert.equal(readFileSync(join(w.dir, "briefs", "R2.md"), "utf8"), brief("R2", "T2"), "Codex keeps the brief at the agent's start");
  run(REPORT_GATE, "reportGate", { hook_event_name: "SubagentStop", stop_hook_active: false, last_assistant_message: REPORT, agent_transcript_path: transcript, cwd: w.project });
  assert.equal(readFileSync(join(w.dir, "reports", "R2.md"), "utf8"), REPORT, "Codex keeps the report at the agent's end");
  const forged = `Run R1 · task T1 (build)\n${REPORT}`;
  run(REPORT_GATE, "reportGate", { hook_event_name: "SubagentStop", stop_hook_active: false, last_assistant_message: forged, agent_transcript_path: transcript, cwd: w.project });
  assert.equal(readFileSync(join(w.dir, "reports", "R1.md"), "utf8"), REPORT, "a Codex agent's text cannot name another run's report");
  assert.equal(readFileSync(join(w.dir, "reports", "R2.md"), "utf8"), forged, "the run comes from the agent's name");
});

test("old gates.tsv rows still read and answer once; a logbook with no chiefs gets no new column from a card answer; the board reads the new columns", (t) => {
  const w = scratch(t);
  const run = (...args) => claude.sage([...args, "--project", w.project], w.env);
  run("init");
  run("task", "add", "--name", tname(), "--title", "a", ...ADD);
  const dir = claude.storeDir(w.project, w.env);
  writeFileSync(join(dir, "gates.tsv"), "id\ttask\tquestion\toptions\trecommendation\tdefault\tanswer\tat\nG1\tT1\tOld?\tyes|no\tyes\t\tno\t2026-01-01T00:00:00Z\nG2\tT1\tOpen?\tyes|no\tyes\t\t\t2026-01-01T00:00:00Z\n");
  assert.match(run("status"), /gates {3}1 open · G2 Open\?/);
  assert.throws(() => run("gate", "answer", "G1", "--option", "1"), /^Error: G1 has the answer "no" already, from a place and at a time that sage did not record: the first answer wins/);
  run("gate", "answer", "G2", "--option", "1", "--via", "chat");
  const head = readFileSync(join(dir, "gates.tsv"), "utf8").split("\n")[0];
  assert.equal(head, "id\ttask\tquestion\toptions\trecommendation\tdefault\tanswer\tat\tanswered\tpicked", "the new columns are sparse: no chief column without a chief");
  run("gate", "add", "--message", QUESTION, "T1", "--question", "New?", "--options", "a|b", "--recommend", "a");
  assert.equal(claude.read(dir, "gates").at(-1).chief, undefined);
  const projects = readBoardSources([{ id: "claude", path: join(w.env.CLAUDE_CONFIG_DIR, "sage"), label: "claude" }]).flatMap((source) => source.projects);
  const gates = projects.find((p) => p.name === basename(dir))?.tables?.gates ?? [];
  assert.ok(gates.some((g) => g.id === "G2" && g.answer === "yes"), "the board's reader reads a gates.tsv with the new columns");
});

test("F-T1216-49: with an empty option in the stored text (|yes|no, yes||no), the board shows no empty button, and its number for an option records that option", (t) => {
  const w = shared(t);
  w.as("claude", "task", "add", "--name", tname(), "--title", "a", ...ADD);
  const stored = ["|yes|no", "yes||no"];
  for (const options of stored) w.as("claude", "gate", "add", "--message", QUESTION, "T1", "--question", "Ship it?", "--options", options, "--recommend", "yes");
  assert.deepEqual(claude.read(w.dir, "gates").map((g) => g.options), stored, "gate add keeps the options text as given");
  const sources = [{ id: "claude", path: dirname(w.dir), label: "claude" }];
  const needs = () => buildBoardModel(readBoardSources(sources), { now: new Date().toISOString() }).needsOwner.flatMap((item) => item.reasons);
  for (const [gate, pick] of [["G1", "yes"], ["G2", "no"]]) {
    const need = needs().find((reason) => reason.gateId === gate);
    const option = need.options.indexOf(pick) + 1;
    w.owner("claude", "gate", "answer", gate, "--option", String(option), "--via", "board", "--seen", need.digest);
    assert.equal(w.gate(gate).answered.answer, pick, `${gate}: the board's option ${option} is "${pick}", and the logbook records "${pick}"`);
    assert.deepEqual(need.options, ["yes", "no"], `${gate}: one button for each option, and no empty button`);
  }
});

for (const [from, to] of [["claude", "codex"], ["codex", "claude"]]) {
  test(`after the owner hands a ${from} task to the ${to} chief, the ${to} chief owns the task's older gates: its hook picks up their board answers, and its gates wait and the Stop note list them`, (t) => {
    const w = shared(t);
    const giver = w.chiefs[from], taker = w.chiefs[to];
    const wait = (chief) => spawnSync(process.execPath, [WAIT, "--gates", chief], { cwd: w.project, env: { ...w.env, SAGE_WAIT_MS: "300" }, encoding: "utf8", timeout: 60_000 }).stdout;
    const NONE = "No gate of yours waits for the owner, so there is nothing to wait for.\n", WAITS = "No answer yet to G1: this wait saw no change. Run this command again, in the background with the timeout 7200000, and send the owner no message about it: the owner gets a message only when something changed.\n";
    w.as(from, "task", "add", "--name", tname(), "--title", "a", ...ADD);
    w.as(from, "gate", "add", "--message", QUESTION, "T1", "--question", "Ship it?", "--options", "yes|no", "--recommend", "yes");
    assert.deepEqual([wait(giver), wait(taker)], [WAITS, NONE]);
    w.owner(from, "gate", "give", "T1", "--to", taker);
    w.owner(to, "gate", "answer", "G2", "--option", "1", "--via", `${to}-card`);
    assert.equal(w.task("T1").chief, taker);
    assert.deepEqual([wait(giver), wait(taker)], [NONE, WAITS], "G1 moved with T1");
    const told = claudeEvent(w, { hook_event_name: "Stop", stop_hook_active: false, last_assistant_message: "ok", background_tasks: [] });
    if (to === "claude") assert.match(told.reason, /^sage: G1 waits for the owner/);
    else assert.equal(told?.decision, undefined, "the Claude chief gave T1 away, so G1 is not its gate");
    assert.match(w.owner(from, "gate", "answer", "G1", "--option", "2", "--via", "board"), new RegExp(`It acts when ${taker} \\(${to}\\) picks it up`));
    assert.equal(contextOf(HOOKS[from].step(w)), "", "the giving chief does not pick it up");
    assert.equal(w.gate("G1").answer, "");
    assert.match(contextOf(HOOKS[to].step(w)), /- G1 \(T1\): the owner answered "no" on the board at .*: G1 answered · no$/);
    assert.deepEqual([w.gate("G1").answer, w.gate("G1").picked.chief], ["no", taker]);
  });
}

for (const [from, to] of [["claude", "codex"], ["codex", "claude"]]) {
  test(`after the owner hands a ${from} task to the ${to} chief and the ${to} chief unclaims it, the task's older gates stay with the ${to} chief until a pick-up (T1172)`, (t) => {
    const w = shared(t);
    const giver = w.chiefs[from], taker = w.chiefs[to];
    const wait = (chief) => spawnSync(process.execPath, [WAIT, "--gates", chief], { cwd: w.project, env: { ...w.env, SAGE_WAIT_MS: "300" }, encoding: "utf8", timeout: 60_000 }).stdout;
    const NONE = "No gate of yours waits for the owner, so there is nothing to wait for.\n", WAITS = "No answer yet to G1: this wait saw no change. Run this command again, in the background with the timeout 7200000, and send the owner no message about it: the owner gets a message only when something changed.\n";
    w.as(from, "task", "add", "--name", tname(), "--title", "a", ...ADD);
    w.as(from, "gate", "add", "--message", QUESTION, "T1", "--question", "Ship it?", "--options", "yes|no", "--recommend", "yes");
    w.owner(from, "gate", "give", "T1", "--to", taker);
    w.owner(to, "gate", "answer", "G2", "--option", "1", "--via", `${to}-card`);
    assert.match(w.as(to, "unclaim", "T1"), new RegExp(`^T1 unclaimed · no owning chief\\. The next pick-up of another chief takes it; ${taker} gets it back only through the owner's takeover gate\\.$`));
    assert.equal(w.task("T1").chief, "");
    assert.deepEqual([wait(giver), wait(taker)], [NONE, WAITS], "G1 stays with the chief that unclaimed T1");
    const told = claudeEvent(w, { hook_event_name: "Stop", stop_hook_active: false, last_assistant_message: "ok", background_tasks: [] });
    if (to === "claude") assert.match(told.reason, /^sage: G1 waits for the owner/);
    else assert.equal(told?.decision, undefined, "the Claude chief gave T1 away, so G1 is not its gate");
    assert.match(w.owner(from, "gate", "answer", "G1", "--option", "2", "--via", "board"), new RegExp(`It acts when ${taker} \\(${to}\\) picks it up`));
    assert.equal(contextOf(HOOKS[from].step(w)), "", "the giving chief does not pick it up");
    assert.equal(w.gate("G1").answer, "");
    assert.match(contextOf(HOOKS[to].step(w)), /- G1 \(T1\): the owner answered "no" on the board at .*: G1 answered · no$/);
    assert.deepEqual([w.gate("G1").answer, w.gate("G1").picked.chief], ["no", taker]);
  });
}

test("gate add refuses a task id that is not a task of the logbook, and writes no gate, page or folder for it; a gate with no task still opens", (t) => {
  const w = shared(t);
  w.as("claude", "task", "add", "--name", tname(), "--title", "a", ...ADD);
  const file = join(w.base, "question.json"), root = claude.pagesRoot(w.project, w.env);
  writeFileSync(file, JSON.stringify({ kind: "question", title: "Ship it?", long: { title: "Ship it, in short", main: "the page holds the whole question." }, blocks: [
    { t: "field", label: "Where", text: "a" }, { t: "field", label: "Approve", text: "b" }, { t: "field", label: "Choice", text: "c" },
    { t: "table", head: ["Answer", "Next", "Cost"], rows: [["yes", "d", "none"], ["no", "e", "none"]], pick: 0 },
    { t: "field", label: "Default", text: "f" }, { t: "field", label: "Due", text: "g" }, { t: "field", label: "Next", text: "h" }] }));
  for (const id of ["T99", "../../../escape-a", "T1/../../escape-b", "t1"]) {
    for (const message of [[], ["--message", file]]) {
      assert.throws(() => w.as("claude", "gate", "add", id, "--question", "Ship it?", "--options", "yes|no", "--recommend", "yes", ...message), (e) => e.message.startsWith(`no task ${id}. The latest: T1.`), `${id} ${message.length ? "with" : "without"} a message`);
    }
    assert.equal(existsSync(join(root, id)), false, `no folder for ${id}`);
  }
  assert.deepEqual([claude.read(w.dir, "gates").length, existsSync(join(w.dir, "gates"))], [0, false], "a refused gate writes nothing");
  assert.equal(w.as("claude", "gate", "add", "--message", QUESTION, "--question", "Ship it?", "--options", "yes|no", "--recommend", "yes"), "G1 open · Ship it?");
  assert.equal(w.gate("G1").task, "");
});

test("the lint offer belongs to the chief that ran lint: its hook applies a board yes and owns the new task, and the other chief's hook leaves it", (t) => {
  const w = shared(t);
  writeFileSync(join(w.project, "a.js"), "export const a = 1;\n");
  execFileSync("git", ["-C", w.project, "add", "-A"], { env: gitEnv });
  execFileSync("git", ["-C", w.project, "commit", "-q", "-m", "code"], { env: gitEnv });
  const sha = execFileSync("git", ["-C", w.project, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  execFileSync("git", ["-C", w.project, "update-ref", "refs/remotes/origin/main", sha]);
  w.as("claude", "task", "add", "--name", tname(), "--title", "a", ...ADD);
  assert.match(w.as("claude", "lint", "T1", "--sha", sha), /\nG1 open · Add sage's no-comments lint rules to this project/);
  assert.match(w.owner("codex", "gate", "answer", "G1", "--option", "1", "--via", "board"), /It acts when C1 \(claude\) picks it up/);
  assert.equal(contextOf(HOOKS.codex.step(w)), "", "the Codex chief did not run lint, so it does not pick up the offer");
  assert.equal(w.task("T2"), undefined);
  assert.match(contextOf(HOOKS.claude.step(w)), /- G1: the owner answered "add the rules" on the board at .*G1 answered · add the rules/);
  assert.equal(w.task("T2").chief, "C1");
});

test("in a shared logbook, the Claude hook asks a chief to name itself on a gate answer, so that the gate records which chief applied it", (t) => {
  const w = shared(t);
  w.as("claude", "task", "add", "--name", tname(), "--title", "a", ...ADD);
  w.as("claude", "gate", "add", "--message", QUESTION, "T1", "--question", "Ship it?", "--options", "yes|no", "--recommend", "yes");
  const pre = (command) => claudeEvent(w, { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } })?.hookSpecificOutput ?? {};
  const answer = `node ${TOOLS.claude} gate answer G1 --option 1 --via claude-card --project ${w.project}`;
  assert.equal(pre(answer).permissionDecision, "deny");
  assert.match(pre(answer).permissionDecisionReason, /add --chief C1 to this command/);
  assert.equal(pre(`${answer} --chief C1`).permissionDecision, undefined);
  assert.equal(pre(`node ${TOOLS.claude} gate undo G1 --project ${w.project}`).permissionDecision, undefined, "an undo is the owner's act and names no chief");
});

test("T1177: in a logbook that is not shared, the Stop hook and the gates wait name only the gates that this session asked, once for the same set", (t) => {
  const w = scratch(t);
  const run = (...args) => claude.sage([...args, "--project", w.project], w.env);
  run("init");
  run("task", "add", "--name", tname(), "--title", "a", ...ADD);
  const event = (session, e) => claudeEvent(w, { session_id: session, ...e });
  for (const session of ["claude-a", "claude-b"]) event(session, { hook_event_name: "UserPromptSubmit", prompt: "sage mode" });
  const ask = (session, question) => {
    const args = ["gate", "add", "T1", "--question", question, "--options", "yes|no", "--recommend", "yes", "--message", QUESTION];
    const out = run(...args);
    event(session, { hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: `node ${TOOLS.claude} ${args.join(" ")}` }, tool_response: { stdout: `${out}\n` } });
  };
  const stop = (session) => event(session, { hook_event_name: "Stop", stop_hook_active: false, last_assistant_message: "ok", background_tasks: [] });
  run("gate", "add", "T1", "--question", "Old?", "--options", "yes|no", "--recommend", "yes", "--message", QUESTION);
  ask("claude-a", "Ship it?");
  assert.equal(stop("claude-b")?.decision, undefined, "session B asked no gate, so it waits for none");
  const told = stop("claude-a");
  assert.equal(told?.decision, "block");
  assert.ok(told.reason.startsWith("sage: G2 waits for the owner"), told.reason);
  assert.ok(told.reason.includes(`${WAIT} --gates G2`) || told.reason.includes(`"${WAIT}" --gates G2`), told.reason);
  assert.equal(stop("claude-a")?.decision, undefined, "told once for the same gate set");
  ask("claude-b", "Name?");
  assert.equal(stop("claude-a")?.decision, undefined, "another session's new gate does not tell session A again");
  assert.match(stop("claude-b")?.reason ?? "", /^sage: G3 waits for the owner/);
  const wait = (...args) => spawnSync(process.execPath, [WAIT, "--gates", ...args], { cwd: w.project, env: { ...w.env, SAGE_WAIT_MS: "300" }, encoding: "utf8", timeout: 60_000 }).stdout;
  assert.equal(wait("G2"), "No answer yet to G2: this wait saw no change. Run this command again, in the background with the timeout 7200000, and send the owner no message about it: the owner gets a message only when something changed.\n", "the wait names only the asked gates");
  run("gate", "answer", "G3", "--option", "1");
  assert.equal(wait("G2"), "No answer yet to G2: this wait saw no change. Run this command again, in the background with the timeout 7200000, and send the owner no message about it: the owner gets a message only when something changed.\n", "an answer to another session's gate does not end the wait");
  run("gate", "answer", "G2", "--option", "1");
  assert.equal(wait("G2"), "No gate of yours waits for the owner, so there is nothing to wait for.\n");
  assert.equal(stop("claude-a")?.decision, undefined, "an answered gate starts no wait");
});

test("F-T1386-12: in a logbook that is not shared, a question that opens while the gates wait runs ends the wait at once, so the chief starts it again with that question too", async (t) => {
  const w = scratch(t);
  const run = (...args) => claude.sage([...args, "--project", w.project], w.env);
  run("init");
  run("task", "add", "--name", tname(), "--title", "a", ...ADD);
  run("gate", "add", "T1", "--question", "Ship it?", "--options", "yes|no", "--recommend", "yes", "--message", QUESTION);
  const child = spawn(process.execPath, [WAIT, "--gates", "G1"], { cwd: w.project, env: { ...w.env, SAGE_WAIT_MS: "30000" }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "", closed = false;
  child.stdout.on("data", (d) => (out += d));
  const ended = new Promise((done) => child.on("close", () => done((closed = true))));
  try {
    await new Promise((done) => setTimeout(done, 500));
    assert.equal(closed, false, `the wait ended before a change: ${out}`);
    run("gate", "add", "T1", "--question", "Name?", "--options", "a|b", "--recommend", "a", "--message", QUESTION);
    await Promise.race([ended, new Promise((done) => setTimeout(done, 20_000))]);
  } finally {
    if (!closed) child.kill("SIGKILL");
  }
  assert.equal(out, "G2 opened while this wait ran, and it watches only G1. Start it again now, in the background with the timeout 7200000, and send the owner no message: add each new question that you asked, for example --gates G1,G2, and leave out a question of another session.\n");
});

test("T1177: in a logbook that is not shared, a milestone's breakdown gate and the move gate start the gates wait of the session that asked them", (t) => {
  const w = scratch(t);
  const run = (...args) => claude.sage([...args, "--project", w.project], w.env);
  run("init");
  for (const title of ["a", "b"]) run("task", "add", "--name", tname(), "--title", title, ...ADD);
  const event = (session, e) => claudeEvent(w, { session_id: session, ...e });
  for (const session of ["claude-a", "claude-b"]) event(session, { hook_event_name: "UserPromptSubmit", prompt: "sage mode" });
  const ask = (session, ...args) => {
    const out = run(...args);
    event(session, { hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: `node ${TOOLS.claude} ${args.join(" ")}` }, tool_response: { stdout: `${out}\n` } });
  };
  const stop = (session) => event(session, { hook_event_name: "Stop", stop_hook_active: false, last_assistant_message: "ok", background_tasks: [] });
  ask("claude-a", "milestone", "propose", "--name", "One", "--goal", "Both ship", "--pilot", "T1", "--tasks", "T2");
  ask("claude-a", "move", "--plan", /plan ([0-9a-f]{8})\n/.exec(run("move", "--preview"))[1]);
  assert.equal(stop("claude-b")?.decision, undefined, "session B asked no gate, so it waits for none");
  const told = stop("claude-a");
  assert.equal(told?.decision, "block");
  assert.ok(told.reason.startsWith("sage: G1, G2 wait for the owner"), told.reason);
  assert.ok(told.reason.includes(`${WAIT} --gates G1,G2`) || told.reason.includes(`"${WAIT}" --gates G1,G2`), told.reason);
  assert.equal(stop("claude-a")?.decision, undefined, "told once for the same gate set");
});
