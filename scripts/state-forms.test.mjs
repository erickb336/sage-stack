import "./test-env.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { FORMS, FORM_COMMANDS, LEAD_COMMANDS, READ_FORMS, READ_LIST, formOf } from "../plugins/sage/core/state-forms.mjs";
import * as claude from "../plugins/sage/skills/sage/sage.mjs";
import { tool as codex } from "../plugins/sage-codex/skills/sage/sage.mjs";
import { argvFor } from "../plugins/sage-codex/mcp/tools.mjs";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const CLAUDE_TOOL = at("../plugins/sage/skills/sage/sage.mjs"), CODEX_TOOL = at("../plugins/sage-codex/skills/sage/sage.mjs");
const LAUNCHER = [at("../plugins/sage/hooks/launcher.mjs"), "sage-hook.mjs"], GATE = at("../plugins/sage-codex/hooks/gate-hook.mjs");
const SHA = "a".repeat(40);
const CODEX_SESSION = "019a0000-0000-7000-8000-000000000001";
const LOGBOOK = "sage: role agents report; only the chief records the logbook. Put this in your report";

const READ_SAMPLES = [
  ["help"], ["status"], ["logbook"], ["standing"], ["standing", "--all"], ["config"], ["task", "T1"], ["log", "T1"], ["log", "-"],
  ["finding", "show", "T1", "F-T1-1"], ["pages", "T1"], ["merge-check", "--sha", SHA], ["merge-check", "--sha", SHA, "--pr", "1", "--duties"], ["board", "T1", "--view", "task"], ["stats"], ["stats", "--task", "T1"],
  ["worktrees"], ["storage"], ["storage", "plan"], ["prior-art"], ["prior-art", "reviews"], ["sandbox"], ["sandbox", "entries"], ["trial", "list"], ["scorecard"], ["stable"],
];
const WRITE_SAMPLES = [
  ["preview", "--json", '{"op":"read","turn":"owner.1","key":"first"}'],
  ["worktrees", "prune", "--yes"], ["message", "T1", "--json", "{}"], ["misses"], ["link", "--separate"], ["prior-art", "reviews", "add", "--rows", "x"], ["board", "T1"], ["board", "T1", "--view", "status"],
  ["log", "T1", "a-decision", "--why", "a-reason"], ["task", "T1", "set", "state=building"], ["pages", "T1", "record", "/p.html"], ["release", "T1"], ["gate", "list"], ["status", "now"], ["trial", "start", "T1"], ["trial", "stop", "T1", "--why", "a-reason"], ["scorecard", "now"], ["stable", "move", "--sha", SHA],
];

function world(t) {
  const base = mkdtempSync(join(tmpdir(), "sage-forms-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const bin = join(base, "bin");
  mkdirSync(bin);
  for (const name of ["ps", "pgrep", "kill"]) writeFileSync(join(bin, name), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, HOME: join(base, "home"), CLAUDE_CONFIG_DIR: join(base, "claude"), CODEX_HOME: join(base, "codex"),
    SAGE_SHARED_HOME: join(base, "shared"), SAGE_WORKTREES: join(base, "worktrees"), SAGE_HOOKS_STATE: join(base, "hooks"), SAGE_TEST_PIDS: "{}" };
  delete env.SAGE_HOME;
  const project = join(base, "project");
  mkdirSync(project);
  execFileSync("git", ["init", "-q", "-b", "main", project]);
  execFileSync("git", ["-C", project, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "first"]);
  const sage = (...args) => claude.sage([...args, "--project", project], env);
  sage("link", "--separate");
  const chief = claude.chiefFor(project, "claude-session", env);
  sage("task", "add", "--name", tname(), "--title", "a", "--size", "small", "--priority", "P2", "--chief", chief);
  sage("finding", "add", "T1", "--source", "chief", "--severity", "low", "--summary", "a problem", "--chief", chief);
  sage("log", "T1", "a decision", "--why", "a reason", "--chief", chief);
  const roots = [claude.sageRoot(env), codex.sageRoot(env), env.SAGE_SHARED_HOME];
  const answer = (r) => {
    assert.equal(r.status, 0, r.stderr);
    const out = r.stdout ? JSON.parse(r.stdout) : undefined;
    const given = out?.hookSpecificOutput?.updatedInput?.command;
    return out?.hookSpecificOutput?.permissionDecision === "deny" ? out.hookSpecificOutput.permissionDecisionReason : given && `added ${given.split(" ").at(-1)}`;
  };
  const claudeHook = (event, agent = { agent_id: "qa-1", agent_type: "sage:qa" }) => answer(spawnSync("node", LAUNCHER,
    { input: JSON.stringify({ session_id: "claude-session", cwd: project, hook_event_name: "PreToolUse", ...agent, ...event }), env, encoding: "utf8", timeout: 60_000 }));
  const transcript = join(base, "child.jsonl");
  writeFileSync(transcript, `${JSON.stringify({ type: "session_meta", payload: { id: "child", agent_path: "/root/sage_qa_t1_r1" } })}\n`);
  const codexHook = (event) => answer(spawnSync(process.execPath, [GATE], { input: JSON.stringify({ session_id: CODEX_SESSION, turn_id: "t1", cwd: project, model: "m", permission_mode: "default",
    hook_event_name: "PreToolUse", tool_use_id: "call_1", agent_id: "agent-1", agent_type: "worker", transcript_path: transcript, ...event }), env, encoding: "utf8", timeout: 60_000 }));
  const words = (argv) => [...argv, "--project", project];
  const claudeBash = (argv, agent) => claudeHook({ tool_name: "Bash", tool_input: { command: `node ${CLAUDE_TOOL} ${words(argv).map((w) => (/^[\w./=:@,+-]+$/.test(w) ? w : `'${w}'`)).join(" ")}` } }, agent);
  const codexBash = (argv) => codexHook({ tool_name: "Bash", tool_input: { command: `${process.execPath} ${CODEX_TOOL} ${words(argv).map((w) => (/^[\w./=:,+-]+$/.test(w) ? w : `'${w}'`)).join(" ")}` } });
  const cli = (tool, argv) => spawnSync(process.execPath, [tool, ...words(argv)], { cwd: project, env, encoding: "utf8", timeout: 60_000 });
  return { base, env, project, chief, roots, sage, claudeHook, codexHook, claudeBash, codexBash, cli };
}

function tree(root) {
  const hash = createHash("sha256");
  const walk = (dir, rel) => {
    let names;
    try { names = readdirSync(dir).sort(); } catch (error) { if (error.code === "ENOENT") return; throw error; }
    for (const name of names) {
      const path = join(dir, name), at = `${rel}/${name}`, kind = lstatSync(path);
      if (kind.isSymbolicLink()) hash.update(`link ${at} ${readlinkSync(path)}\n`);
      else if (kind.isDirectory()) { hash.update(`dir ${at}\n`); walk(path, at); }
      else hash.update(`file ${at} ${createHash("sha256").update(readFileSync(path)).digest("hex")}\n`);
    }
  };
  walk(root, "");
  return hash.digest("hex");
}
const hashes = (w) => w.roots.map(tree);
const lists = (w) => w.roots.flatMap((root) => ["projects.tsv", "projects.made"].map((name) => join(root, name)));

test("T1282: the table has one row for each read form, each command of the state tool has rows, and a form that no row matches is a write", () => {
  let listed;
  try { claude.sage(["no-such-command"]); } catch (error) { listed = /Commands: (.*)$/.exec(error.message)[1].split(", "); }
  assert.deepEqual(FORM_COMMANDS.filter((c) => c !== "help").sort(), [...listed].sort());
  assert.equal(READ_FORMS.length, 19, "the design's read list has 18 forms, and stable (T1429)");
  const covered = new Set(READ_SAMPLES.map((argv) => codex.stateForm(argv)?.form));
  assert.deepEqual([...covered].sort(), [...READ_FORMS].sort(), "each read form has a sample in this file, and each sample is a read form");
  for (const argv of WRITE_SAMPLES) assert.notEqual(codex.stateForm(argv)?.kind ?? "any", "read", argv.join(" "));
  assert.deepEqual([formOf("no-such").kind, formOf("release", ["T1"]).kind, formOf("status", ["now"]).kind], ["any", "any", "any"]);
  assert.deepEqual(LEAD_COMMANDS, [...new Set(FORMS.filter((r) => r.lead).map((r) => r.lead))]);
  assert.deepEqual(codex.LEAD_COMMANDS, LEAD_COMMANDS, "the lead's list is the table's lead rows");
});

test("T1282: each read form passes for an agent in the Claude hook and the Codex hook; every other form is refused in both", (t) => {
  const w = world(t);
  for (const argv of READ_SAMPLES) {
    assert.equal(w.claudeBash(argv), undefined, `the Claude hook: ${argv.join(" ")}`);
    assert.equal(w.claudeBash(argv, { agent_id: "lead-1", agent_type: "sage:lead" }), undefined, `the Claude hook, a lead: ${argv.join(" ")}`);
    assert.equal(w.codexBash(argv), undefined, `the Codex hook: ${argv.join(" ")}`);
  }
  for (const argv of WRITE_SAMPLES) {
    const refused = w.claudeBash(argv) ?? "";
    assert.match(refused, /writes the logbook, or is not a read command of the state tool\./, `the Claude hook: ${argv.join(" ")}`);
    assert.ok(refused.includes(`An agent may run only node <path to skills/sage/sage.mjs> <${READ_LIST}> [--project <path>].`), `the refusal names the table's read forms: ${refused}`);
    assert.equal(w.codexBash(argv), LOGBOOK, `the Codex hook: ${argv.join(" ")}`);
  }
});

test("T1282: one caller and one call get one answer from the Claude hook, the Codex hook and the Codex server, by the table", async (t) => {
  const w = world(t);
  const { callerRefusal } = await import(GATE);
  const calls = [["status", {}, true], ["standing", {}, true], ["merge_check", { sha: SHA }, true], ["worktrees", {}, true], ["worktrees", { prune: true }, false], ["pages", { task: "T1" }, true],
    ["prior_art", {}, true], ["prior_art", { topic: "reviews" }, true], ["prior_art", { topic: "reviews", rows: "x" }, false], ["config", { settings: {} }, true], ["config", { settings: { name: "x" } }, false],
    ["log", { task: "T1", decision: "d", why: "w" }, false], ["round", { task: "T1" }, false]];
  const child = { role: "child", project: realpathSync(w.project) };
  for (const [name, input, reads] of calls) {
    const argv = argvFor(name, { project: w.project, ...input });
    const want = reads ? undefined : LOGBOOK;
    const claudeHook = w.claudeHook({ tool_name: "Bash", tool_input: { command: `node ${CLAUDE_TOOL} ${argv.map((word) => `'${word}'`).join(" ")}` } });
    const codexHook = w.codexHook({ tool_name: `mcp__sage__${name}`, tool_input: { project: w.project, ...input } });
    const server = callerRefusal(child, name, { project: w.project, ...input }, w.env, argv);
    assert.deepEqual([claudeHook === undefined, codexHook, server], [reads, want, want && `${want}.`], `${name} ${JSON.stringify(input)}`);
  }
});

for (const lost of [false, true]) test(`T1282 (F-T1282-1, F-T1282-2): each read form leaves the sage roots and the shared root byte-identical${lost ? ", also with projects.tsv and projects.made missing" : ""}, from both providers' state tools`, (t) => {
  const w = world(t);
  if (lost) for (const file of lists(w)) rmSync(file, { force: true });
  const before = hashes(w);
  for (const tool of [CLAUDE_TOOL, CODEX_TOOL]) for (const argv of READ_SAMPLES) {
    const r = w.cli(tool, argv);
    assert.deepEqual(hashes(w), before, `${tool === CLAUDE_TOOL ? "Claude" : "Codex"}: ${argv.join(" ")} wrote in a root (exit ${r.status}): ${r.stderr}${r.stdout}`);
  }
  assert.equal(lists(w).some((file) => lstatSync(file, { throwIfNoEntry: false })), !lost, "a read makes no known project list");
  const merge = w.cli(CLAUDE_TOOL, ["merge-check", "--sha", SHA]);
  if (lost) assert.match(merge.stderr, /the known project list is missing, and a read does not make it\. A write of the state tool in a logbook of this root, such as sage init, makes /);
  assert.notEqual(codex.stateForm(["init"]).kind, "read", "the text names a write form");
  w.sage("init", "--chief", w.chief);
  assert.equal(lstatSync(join(w.env.SAGE_SHARED_HOME, "projects.tsv"), { throwIfNoEntry: false })?.isFile(), true, "the named write makes the list of the logbook's root");
  if (lost) assert.doesNotMatch(w.cli(CLAUDE_TOOL, ["merge-check", "--sha", SHA]).stderr, /known project list is missing/, "and the merge check reads it");
  const made = hashes(w);
  w.sage("log", "-", "a decision", "--why", "a reason", "--chief", w.chief);
  assert.notDeepEqual(hashes(w), made, "a logbook write changes the shared root, and the hash sees it");
});

test("T1282: the chief names no --chief for a read form or a write outside the logbook tables, on a shared logbook; the hook adds it to a logbook write", (t) => {
  const w = world(t);
  const chiefBash = (argv) => w.claudeHook({ tool_name: "Bash", tool_input: { command: `node ${CLAUDE_TOOL} ${argv.join(" ")}` } }, {});
  w.claudeHook({ hook_event_name: "UserPromptSubmit", prompt: "sage mode" }, {});
  for (const argv of [...READ_SAMPLES, ["worktrees", "prune", "--yes"], ["board"], ["prior-art", "reviews", "add", "--rows", "x"], ["link", "--separate"]]) {
    assert.doesNotMatch(chiefBash(argv) ?? "", /--chief/, argv.join(" "));
    assert.deepEqual(codex.actorOptions(w.project, argv, { native: CODEX_SESSION }, w.env).filter((o) => o.startsWith("--chief")).length, argv[0] === "merge-check" ? 1 : 0, `actorOptions: ${argv.join(" ")}`);
  }
  assert.equal(chiefBash(["log", "T1", "a-decision", "--why", "a-reason"]), "added --chief=C1");
  assert.equal(chiefBash(["release", "T1"]), "added --chief=C1", "a form that no row matches is a write");
});

test("T1282: each Markdown list of the agents' read forms is the table's list", () => {
  const list = `${READ_FORMS.slice(0, -1).map((f) => `\`${f}\``).join(", ")} and \`${READ_FORMS.at(-1)}\``;
  for (const path of ["../plugins/sage/skills/sage/references/hook-rules.md", "../plugins/sage-codex/skills/sage/references/commands.md", "../docs/guide/codex.md", "../docs/guide/using-sage.md"])
    assert.ok(readFileSync(at(path), "utf8").includes(list), `${path} lists the table's read forms`);
  assert.ok(readFileSync(at("../plugins/sage/agents/lead.md"), "utf8").includes("(`skills/sage/references/hook-rules.md` lists them)"), "the lead file points to the hook-rules list");
  assert.doesNotMatch(readFileSync(at("../plugins/sage/core/references/prior-art.md"), "utf8"), /does not run the state tool/, "agents run the read forms (T1233)");
});
