import { gitEnv, gitRepo, homeEnv, tempDir } from "./test-env.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { instructionExposure } from "../plugins/sage/core/instruction-inputs.mjs";
import { validateInstructionRecord } from "../plugins/sage/core/instruction-proof.mjs";
import * as claude from "../plugins/sage/skills/sage/sage.mjs";

const PLUGIN = fileURLToPath(new URL("../plugins/sage", import.meta.url)), TOOL = join(PLUGIN, "skills/sage/sage.mjs");
const denied = (out) => (out?.hookSpecificOutput?.permissionDecision === "deny" ? out.hookSpecificOutput.permissionDecisionReason : undefined);
const NO_MARK = "sage: a lead changes no files: its implementer does.";
const NOT_YOURS = /^sage: "[^"]*" is not in a place of yours\. A builder changes files only in a linked worktree on its task's branch sage\/t1-note, and in its run's scratch folder \(<temp folder>\/…\/R1\/\), by the absolute path\.$/;
const UNREAD = /^sage: the hook cannot read in the logbook if you are the builder of your task, so you change no file\./;
const RULE = "Say the price before the order.";
const FIELDS = ["GOAL g", "SCOPE s", "CONTEXT c", "DECISIONS d", "ACCEPTANCE a", "VERIFY v", "BUDGET b", "FORBIDDEN f", "REPORT r", "STANDING none"].join("\n");
const reportOf = (result, head, evidence = "npm test passed") => ["STATUS done", `RESULT ${result}`, `EVIDENCE ${evidence}`, "FINDINGS none", "QUESTIONS none", "NOT VERIFIED none", `BRANCH sage/t1-note head ${head}`].join("\n");

function world(t, { marks = ["trial"], shared = true, plugin = PLUGIN } = {}) {
  const base = tempDir("sage-builder-", t), project = gitRepo(join(base, "project")), bin = join(base, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), `#!/usr/bin/env node
const a = process.argv.slice(2);
if (a[0] === "pr" && a[1] === "view") console.log(JSON.stringify({ headRefName: "sage/t1-note", isCrossRepository: false, body: "## What changes for users\\n\\nThe price comes first." }));
else if (a[0] === "api" && a[1].endsWith("/pulls/41")) console.log(JSON.stringify({ base: "main", changed: 1 }));
else if (a[0] === "api" && a[1].includes("/commits/")) console.log(JSON.stringify({ date: "2026-12-01T00:00:00Z" }));
else if (a[0] === "api" && a[1].includes("/pulls?")) console.log("[]");
else process.exitCode = 1;
`, { mode: 0o755 });
  const env = homeEnv(base, { SAGE_WORKTREES: join(base, "worktrees"), SAGE_HOOKS_STATE: join(base, "hooks"), PATH: `${bin}:${process.env.PATH}` });
  const git = (dir, ...args) => execFileSync("git", ["-C", dir, ...args], { env: { ...gitEnv, HOME: env.HOME }, encoding: "utf8" }).trim();
  writeFileSync(join(project, "AGENTS.md"), "Use the shop's words.\n");
  writeFileSync(join(project, "CLAUDE.md"), "Use the shop's words.\n");
  git(project, "add", "-A");
  git(project, "commit", "-q", "-m", "the shop");
  git(base, "init", "-q", "--bare", join(base, "remote.git"));
  git(project, "remote", "add", "origin", "https://github.com/acme/sample-shop.git");
  git(project, "config", `url.${join(base, "remote.git")}.insteadOf`, "https://github.com/acme/sample-shop.git");
  git(project, "push", "-q", "origin", "main");
  const tree = join(project, ".claude/worktrees/t1"), other = join(project, ".claude/worktrees/t2"), scratch = join(base, "scratch/R1");
  git(project, "worktree", "add", "-q", "-b", "sage/t1-note", tree);
  git(project, "worktree", "add", "-q", "-b", "sage/t2-other", other);
  mkdirSync(scratch, { recursive: true });

  const sage = (...args) => claude.sage([...args, "--project", project], env);
  if (shared) sage("link", "--separate");
  else sage("init");
  const dir = claude.storeDir(project, env), C1 = claude.chiefFor(project, "s1", env), C2 = shared ? claude.chiefFor(project, "s2", env) : undefined;
  const chief = (...args) => sage(...args, ...(shared ? ["--chief", C1] : []));
  for (const title of ["the note", "another"]) chief("task", "add", "--name", tname(), "--priority", "P2", "--title", title, "--size", "small");
  const mark = {
    trial: () => chief("log", "T1", "trial T2 arm trial", "--why", "the builder trial"),
    base: () => chief("log", "T1", "trial T2 arm base", "--why", "back to today's way"),
    rival: () => sage("log", "T1", "trial T2 arm trial", "--why", "a note", "--chief", C2),
    otherTask: () => chief("log", "T2", "trial T2 arm trial", "--why", "the builder trial"),
    noBy: () => appendFileSync(join(dir, "decisions.tsv"), "2026-12-01T00:00:00Z\tT1\ttrial T2 arm trial\tthe state tool\t\n"),
  };
  for (const name of marks) mark[name]();
  chief("run", "add", "T1", "--role", "lead");

  const sendTo = (event, root = plugin) => {
    const r = spawnSync("node", [join(root, "hooks/launcher.mjs"), "sage-hook.mjs"], { input: JSON.stringify({ session_id: "s1", cwd: project, ...event }), encoding: "utf8", env, timeout: 60_000 });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout) : undefined;
  };
  const send = (event) => sendTo(event);
  send({ hook_event_name: "UserPromptSubmit", prompt: "sage mode and autopilot on" });
  const startAgent = (id, type, name, prompt, caller = {}) => {
    const call = { tool_name: "Agent", tool_use_id: `call-${id}`, tool_input: { subagent_type: type, name, description: name, prompt }, ...caller };
    const out = send({ hook_event_name: "PreToolUse", ...call });
    if (denied(out)) return out;
    send({ hook_event_name: "PostToolUse", ...call, tool_response: { status: "async_launched", agentId: id } });
    return out;
  };
  const lead = { agent_id: "builder-1", agent_type: "sage:lead" };
  assert.equal(denied(startAgent("builder-1", "sage:lead", "lead-T1", `Run R1 · task T1\n${FIELDS}`)), undefined, "the lead starts");
  const pre = (tool_name, tool_input, actor = lead) => send({ hook_event_name: "PreToolUse", tool_name, tool_input, ...actor });
  const edit = (path, actor) => denied(pre("Edit", { file_path: path, old_string: "a", new_string: "b" }, actor));
  const shell = (command) => denied(pre("Bash", { command }));
  const leadSage = (...args) => {
    const out = pre("Bash", { command: `node ${TOOL} ${args.join(" ")}` });
    assert.equal(denied(out), undefined, args.join(" "));
    const command = out?.hookSpecificOutput?.updatedInput?.command ?? `node ${TOOL} ${args.join(" ")}`;
    const r = spawnSync("node", command.split(" ").slice(1), { cwd: project, env, encoding: "utf8" });
    send({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command }, tool_response: { stdout: r.stdout, stderr: r.stderr }, ...lead });
    if (r.status) throw Error(r.stderr);
    return r.stdout.trim();
  };
  const stop = (id, type, text) => send({ hook_event_name: "SubagentStop", agent_id: id, agent_type: type, stop_hook_active: true, last_assistant_message: text });
  const actor = (run) => { const file = join(dir, "kept", `${run}.actor`); return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined; };
  return { base, project, env, git, tree, other, scratch, dir, chief, send, sendTo, startAgent, lead, pre, edit, shell, leadSage, stop, actor };
}

function reviewed(w) {
  const head = w.git(w.tree, "rev-parse", "HEAD"), main = w.git(w.project, "rev-parse", "main");
  const [duty, ...more] = instructionExposure(w.tree, head).duties;
  assert.deepEqual([duty.text, more.length], [RULE, 0], "one changed instruction text");
  const row = { project: basename(w.dir), task: "T1", pr: "41", base: main, main, head, duty: duty.id, type: "judgment", claim: duty.text, decision: "An agent names the price first.", consequence: "The customer sees it.", reason: "Only a person can weigh the wording." };
  const checks = [["code-reviewer", "CLEAN", `read the change\nInstruction ${JSON.stringify(row)}`], ["qa", "PASS", "walked the order"]].map(([role, result, evidence]) => {
    const run = /^R\d+/.exec(w.leadSage("run", "add", "T1", "--role", role))[0], id = `checker-${run}`;
    assert.equal(denied(w.startAgent(id, `sage:${role}`, run, `Run ${run} · task T1\n${FIELDS}`, w.lead)), undefined, `the builder starts ${role}`);
    assert.equal(w.stop(id, `sage:${role}`, reportOf(result, head, evidence)), undefined, `${role} stops`);
    return run;
  });
  const evidence = (run = checks[0], ...more) => w.chief("evidence", "T1", "--pr", "41", "--sha", head, "--duty", duty.id, "--type", "judgment", "--run", run, ...more);
  return { head, checks, evidence, duty, row };
}
function build(w) {
  const file = join(w.tree, "CLAUDE.md");
  writeFileSync(file, `Use the shop's words.\n\n${RULE}\n`);
  w.git(w.tree, "commit", "-qam", "The price comes first");
  w.git(w.tree, "push", "-q", "origin", "sage/t1-note");
}

test("T1618: from the chief's mark to the merge, a builder edits, commits and pushes its own task, two other agents check it, and its finished run is the author of the changed instruction text", (t) => {
  const w = world(t), file = join(w.tree, "CLAUDE.md");
  w.leadSage("task", "T1", "set", "state=briefed");
  w.leadSage("task", "T1", "set", "state=building", "branch=sage/t1-note");
  assert.equal(w.edit(file), undefined, "the builder edits a file of its worktree");
  assert.equal(denied(w.pre("Write", { file_path: join(w.tree, "docs/new.md"), content: "x" })), undefined, "and writes a new one in a new folder");
  for (const command of [`git -C ${w.tree} add -A`, `git -C ${w.tree} commit -m 'The price comes first'`, `git -C ${w.tree} push origin sage/t1-note`, "gh pr create --head sage/t1-note --title Price --body x"]) assert.equal(w.shell(command), undefined, command);
  build(w);
  w.leadSage("task", "T1", "set", "state=reviewing", "pr=41");
  const { head, checks, evidence, duty } = reviewed(w), ledger = readFileSync(join(w.dir, "ledger.tsv"), "utf8");
  for (const [kind, run] of [["review-clean", checks[0]], ["qa-pass", checks[1]]]) assert.match(ledger, new RegExp(`^T1\t41\t${head}\t${kind}\t1\t${run}\t`, "m"), `${run} backs ${kind}`);
  for (const [kind, role] of [["review-clean", "code-reviewer"], ["qa-pass", "qa"]])
    assert.throws(() => w.leadSage("verdict", "T1", "--kind", kind, "--sha", head, "--pr", "41", "--run", "R1"), new RegExp(`R1 is a lead run, so it backs no ${kind} verdict: only a ${role} run does`), "the builder's own run backs no check");
  w.leadSage("task", "T1", "set", "state=verifying");
  assert.throws(() => w.leadSage("merge-check", "--sha", head, "--pr", "41", "--ready"), new RegExp(`T1 has 2 gaps on this SHA:\\n.*needs instruction evidence: .*Duty ${duty.id};.*\\n.*chief's step: checks-pass`), "the merge check names the evidence that is left");
  assert.throws(() => evidence(), /and than its builder, whose lead run counts once it is done, and --author, when given, names one of them \(none is done\)/, "a builder that still runs is no author");
  assert.equal(w.stop("builder-1", "sage:lead", reportOf("ready", head)), undefined);
  assert.throws(() => evidence(), /none is done/, "its report alone does not count: the chief ends the run first");
  w.chief("run", "done", "R1", "--status", "done");
  assert.match(evidence(checks[0], "--author", "R1"), /^Instruction judgment recorded/);
  w.chief("verdict", "T1", "--sha", head, "--kind", "checks-pass", "--cycle", "1", "--pr", "41");
  w.chief("task", "T1", "set", "state=verified");
  assert.equal(denied(w.send({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: `gh pr merge 41 --squash --delete-branch --match-head-commit ${head}` } })), undefined, "the chief's merge passes the merge check");
  w.chief("log", "T1", "trial T2 arm base", "--why", "the mark goes");
  assert.match(denied(w.send({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: `gh pr merge 41 --squash --delete-branch --match-head-commit ${head}` } })) ?? "passes", /the merge check refuses: .*none is done/, "with no mark, the same lead run is no author");
});

test("T1618: with no mark, a lead changes no file, its finished run is no author, and hard rule 3 keeps its task's worktree", (t) => {
  const w = world(t, { marks: [] });
  for (const path of [join(w.tree, "CLAUDE.md"), join(w.scratch, "a.txt")]) assert.equal(w.edit(path), NO_MARK, path);
  assert.match(w.shell(`git -C ${w.tree} checkout CLAUDE.md`) ?? "passes", /^sage: hard rule 3 .*You may do this only in your own place: the temp folder\./);
  w.leadSage("task", "T1", "set", "state=briefed");
  w.leadSage("task", "T1", "set", "state=building", "branch=sage/t1-note");
  build(w);
  w.leadSage("task", "T1", "set", "state=reviewing", "pr=41");
  const { head, evidence } = reviewed(w);
  w.stop("builder-1", "sage:lead", reportOf("ready", head));
  w.chief("run", "done", "R1", "--status", "done");
  assert.throws(() => evidence(), /each implementer, designer or arena-judge run of T1, and --author, when given, names one of them \(none is done\)/);
});

test("T1618: a failed builder is no author, and a review by the builder's own agent backs no evidence", (t) => {
  const w = world(t);
  build(w);
  w.chief("task", "T1", "set", "state=reviewing", "branch=sage/t1-note", "pr=41");
  const { head, evidence, row } = reviewed(w), text = reportOf("CLEAN", head, `read it\nInstruction ${JSON.stringify(row)}`);
  w.stop("builder-1", "sage:lead", reportOf("ready", head));
  const own = /^R\d+/.exec(w.chief("run", "add", "T1", "--role", "code-reviewer"))[0];
  claude.keepRunActor(w.project, { run: own, task: "T1", role: "code-reviewer", sha: head, actor: "claude/builder-1" }, w.env);
  claude.keepReport(w.project, { run: own, task: "T1", role: "code-reviewer", sha: head, text }, w.env);
  w.chief("run", "done", own, "--status", "done");
  const runs = join(w.dir, "runs.tsv"), kept = readFileSync(runs, "utf8");
  w.chief("run", "done", "R1", "--status", "failed", "--why", "its session ended");
  assert.throws(() => evidence(), /none is done/, "a failed builder");
  writeFileSync(runs, kept);
  w.chief("run", "done", "R1", "--status", "done");
  assert.throws(() => evidence(own), /the reviewer must be another agent than/, "the builder's own agent");
  assert.match(evidence(), /^Instruction judgment recorded/, "another agent");
});

test("T1618: a builder counts as an author only with a receipt of its agent", () => {
  const digest = "a".repeat(64), head = "b".repeat(40), runs = [{ id: "R1", task: "T1", role: "lead", status: "done" }, { id: "R2", task: "T1", role: "code-reviewer", status: "done" }];
  const check = (builder, receipts) => () => validateInstructionRecord({ task: "T1", head }, { run: "R2", digest: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", type: "judgment" },
    { runs, builder, verdicts: [], retained: () => ({ run: "R2", role: "code-reviewer", task: "T1", sha: head, text: "" }), actorOf: (run) => receipts[run] });
  const R2 = { sha: head, actor: "c".repeat(64) };
  assert.throws(check(() => true, { R2 }), /none is done/, "no receipt");
  assert.throws(check(() => true, { R2, R1: { sha: "", actor: digest } }), /the retained report must give one judgment entry/, "with a receipt, the check goes on to the report");
  for (const builder of [() => false, undefined]) assert.throws(check(builder, { R2, R1: { sha: "", actor: digest } }), /none is done/, "no mark");
});

test("T1618: a marked lead keeps its receipt also when its report misses a field; a lead with no mark gets none there, as before", (t) => {
  for (const [marks, has] of [[["trial"], true], [[], false]]) {
    const w = world(t, { marks });
    w.stop("builder-1", "sage:lead", "STATUS done\nRESULT ready");
    assert.equal(!!w.actor("R1"), has, `marks: ${marks}`);
  }
});

test("T1618: only the own chief's last arm row of the task is the mark", (t) => {
  for (const [marks, passes] of [[["trial"], true], [["base", "trial"], true], [["trial", "rival"], true], [["trial", "noBy"], true],
    [["rival"], false], [["noBy"], false], [["otherTask"], false], [["trial", "base"], false], [["trial", "base", "rival", "noBy"], false]]) {
    const w = world(t, { marks });
    assert.equal(w.edit(join(w.tree, "a.md")), passes ? undefined : NO_MARK, marks.join(", "));
  }
  const old = world(t, { shared: false });
  assert.equal(old.edit(join(old.tree, "a.md")), NO_MARK, "a logbook that is not shared has no mark");
});

test("T1618: a builder changes files only in its task's linked worktree and its run's scratch folder, by the real path", (t) => {
  const w = world(t);
  w.chief("task", "T1", "set", "state=building", "branch=sage/t1-note");
  const review = join(w.scratch, "head"), foreign = join(w.scratch, "t2-more"), clone = gitRepo(join(w.scratch, "fixture")), stranger = join(w.base, "R1-shop");
  w.git(w.project, "worktree", "add", "-q", "--detach", review, "main");
  w.git(w.project, "worktree", "add", "-q", "-b", "sage/t2-more", foreign, "main");
  gitRepo(stranger);
  w.git(stranger, "worktree", "add", "-q", "-b", "sage/t1-note", join(w.base, "strange-t1"));
  symlinkSync(w.other, join(w.tree, "to-other"));
  symlinkSync(join(w.project, "AGENTS.md"), join(w.tree, "to-main.md"));
  symlinkSync(join(w.base, "missing.md"), join(w.tree, "to-nothing.md"));
  mkdirSync(join(w.tree, "docs"));
  symlinkSync("docs", join(w.tree, "to-docs"));
  for (const path of [join(w.tree, "src/deep/new.mjs"), join(w.tree, "to-docs/a.md"), join(w.scratch, "notes.txt"), join(review, "a.md"), join(clone, "a.md")]) assert.equal(w.edit(path), undefined, path);
  for (const path of [join(w.other, "a.md"), join(w.project, "a.md"), join(foreign, "a.md"), join(w.base, "strange-t1/a.md"), join(w.base, "scratch/R2/a.txt"), join(w.base, "scratch/R1"), join(w.base, "a.txt"),
    join(w.tree, "to-other/a.md"), join(w.tree, "to-main.md"), join(w.tree, "to-nothing.md"), `${w.tree}/../t2/a.md`, `${w.tree}/to-docs/../../t2/a.md`, "a.md", "~/a.md", ""]) assert.match(w.edit(path) ?? "passes", NOT_YOURS, path);
  assert.match(denied(w.pre("NotebookEdit", { notebook_path: join(w.other, "a.ipynb"), new_source: "" })) ?? "passes", NOT_YOURS);
  for (const path of [join(w.dir, "tasks.tsv"), join(w.dir, "kept/R2.json"), join(w.tree, ".claude/settings.json"), join(w.env.CLAUDE_CONFIG_DIR, "settings.json")])
    assert.match(w.edit(path) ?? "passes", /^sage: hard rule 1 \(your settings and credentials\): /, path);
  for (const command of ["gh pr merge 41 --squash", "git push origin main", `git -C ${w.tree} push --force origin sage/t1-note`]) assert.match(w.shell(command) ?? "passes", /^sage: hard rule 2 /, command);
});

test("T1618: the main checkout is not the builder's, also with the task's branch checked out", (t) => {
  const w = world(t);
  w.git(w.project, "worktree", "remove", w.tree);
  w.git(w.project, "checkout", "-q", "sage/t1-note");
  assert.match(w.edit(join(w.project, "AGENTS.md")) ?? "passes", /is not in a place of yours/);
  assert.match(w.shell(`git -C ${w.project} checkout AGENTS.md`) ?? "passes", /^sage: hard rule 3 /);
});

test("T1618: for hard rule 3, the worktree of its task is the builder's own; another task's is not", (t) => {
  const w = world(t);
  for (const command of [`git -C ${w.tree} checkout CLAUDE.md`, `git -C ${w.tree} reset --hard`, `git -C ${w.tree} rm -f CLAUDE.md`]) assert.equal(w.shell(command), undefined, command);
  for (const command of [`git -C ${w.other} checkout CLAUDE.md`, `rm -rf ${w.other}`]) assert.match(w.shell(command) ?? "passes", /^sage: hard rule 3 .*your own place: your task's worktree, or the temp folder\./, command);
});

test("T1618: when the hook cannot read the caller, the logbook or its own code, a lead changes no file", (t) => {
  const w = world(t), file = join(w.tree, "a.md");
  assert.match(w.edit(file, { agent_id: "unknown", agent_type: "sage:lead" }) ?? "passes", UNREAD, "a lead that the hook does not know");
  assert.match(w.edit(file, { agent_type: "sage:lead" }) ?? "passes", UNREAD, "a lead with no agent id");
  for (const broken of ["core/index.mjs", "hooks/sage-hook.mjs"]) {
    const copy = join(w.base, `broken-${basename(broken, ".mjs")}`, "sage");
    cpSync(PLUGIN, copy, { recursive: true });
    writeFileSync(join(copy, broken), "throw new Error('broken');\n");
    const event = { hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: file } };
    assert.ok(denied(w.sendTo({ ...event, ...w.lead }, copy)), `${broken}: the lead's edit is refused`);
    assert.equal(denied(w.sendTo({ ...event, agent_id: "maker", agent_type: "sage:implementer" }, copy)), undefined, `${broken}: an implementer's edit goes on, as before`);
  }
  const runs = join(w.dir, "runs.tsv"), kept = readFileSync(runs, "utf8");
  writeFileSync(runs, `${kept}${"\t".repeat(4 << 20)}\n`);
  assert.match(w.edit(file) ?? "passes", UNREAD, "a logbook that the hook cannot read");
  writeFileSync(runs, kept);
  assert.equal(w.edit(file), undefined, "and once it is whole again, the edit passes");
  w.chief("run", "done", "R1", "--status", "failed", "--why", "its session ended");
  assert.match(w.edit(file) ?? "passes", UNREAD, "a lead whose run ended");
});

test("T1618: a lead starts an agent of the app, such as Explore, with no run and no slot, with and without the mark", (t) => {
  for (const marks of [["trial"], []]) {
    const w = world(t, { marks }), slots = join(w.env.SAGE_HOOKS_STATE, "slots"), before = readdirSync(slots);
    assert.equal(w.startAgent("explorer", "Explore", "Find the price", "Where is the price shown?", w.lead), undefined);
    assert.deepEqual(readdirSync(slots), before, "it takes no slot");
    assert.equal(w.stop("explorer", "Explore", "In order.mjs."), undefined, "and its end needs no report");
    assert.doesNotMatch(readFileSync(join(w.dir, "runs.tsv"), "utf8"), /explore/i);
  }
});
