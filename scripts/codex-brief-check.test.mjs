import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const HOOK = fileURLToPath(new URL("../plugins/sage-codex/hooks/brief-hook.mjs", import.meta.url));
const TOOL = fileURLToPath(new URL("../plugins/sage-codex/skills/sage/sage.mjs", import.meta.url));
const { recordBrief, readBrief } = await import(HOOK);
const { missingBriefFields, briefSections } = await import(new URL("../plugins/sage-codex/core/index.mjs", import.meta.url));

const FIELDS = ["GOAL", "SCOPE", "CONTEXT", "DECISIONS", "ACCEPTANCE", "VERIFY", "BUDGET", "FORBIDDEN", "REPORT", "STANDING"];
const brief = (skip = []) => FIELDS.filter((f) => !skip.includes(f)).map((f) => (f === "FORBIDDEN" ? "FORBIDDEN: never push to main.\nNever run real ps." : `${f}: the ${f.toLowerCase()} of T1.`)).join("\n");
const NO_BRIEF = "sage: no checked brief is on record for this task, so the brief of your first message is your brief.";
const NO_NAME = /^sage: your agent path names no sage role, task and run \(.*\), so sage keeps no report of you\. Follow the brief of your first message, and give your report in your reply\./;

function world(t, shared) {
  const dir = tempDir("sage-codex-brief-", t);
  const project = join(dir, "project");
  spawnSync("git", ["init", "-q", "-b", "sage/t1", project]);
  const env = shared ?? { ...process.env, HOME: join(dir, "home"), CODEX_HOME: join(dir, "codex-home"), SAGE_HOME: join(dir, "codex-home", "sage"), SAGE_WORKTREES: join(dir, "worktrees") };
  const sage = (...args) => spawnSync(process.execPath, [TOOL, ...args, "--project", project], { encoding: "utf8", env });
  const threads = new Map();
  const child = (name) => {
    const file = join(dir, `rollout-${name.replaceAll("/", "-")}.jsonl`);
    if (!threads.has(name)) threads.set(name, randomUUID());
    writeFileSync(file, JSON.stringify({ timestamp: "2026-10-25T04:16:57.000Z", type: "session_meta", payload: { id: threads.get(name), agent_path: `/root/${name}`, source: { subagent: { thread_spawn: { depth: name.split("/").length, agent_path: `/root/${name}`, agent_role: null } } } } }) + "\n");
    return file;
  };
  const common = { session_id: "01a172c7-2843-7653-b62d-eba16eeff35d", cwd: project, model: "gpt-6.1-sol", permission_mode: "bypassPermissions" };
  const start = (name) => ({ ...common, turn_id: "01a172c7-294a-7b50-8504-8a134c07d15e", transcript_path: child(name), hook_event_name: "SubagentStart", agent_id: threads.get(name), agent_type: "default" });
  const spawned = (task_name) => ({ ...common, turn_id: "01a172c7-287b-7bb2-b962-3d0f44aa69b2", transcript_path: join(dir, "rollout-root.jsonl"), hook_event_name: "PostToolUse",
    tool_name: "collaborationspawn_agent", tool_input: { task_name, message: "# Implementer\n\nGOAL echo ok, then report.\n", fork_turns: "none" }, tool_response: JSON.stringify({ task_name: `/root/${task_name}` }), tool_use_id: "call_1" });
  const send = (input) => {
    const r = spawnSync(process.execPath, [HOOK], { input: typeof input === "string" ? input : JSON.stringify(input), encoding: "utf8", env, timeout: 60_000 });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, "");
    return JSON.parse(r.stdout);
  };
  const context = (out) => out?.hookSpecificOutput?.additionalContext;
  return { dir, project, env, sage, start, spawned, send, context, session: common.session_id };
}

function assignment(t, shared) {
  const w = world(t, shared);
  const ok = (...args) => {
    const r = w.sage(...args);
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  ok("init");
  ok("task", "add", "--name", "Review", "--title", "Sample change", "--size", "small", "--priority", "P2");
  ok("task", "T1", "set", "state=briefed");
  const book = ok("logbook");
  const add = role => ok("run", "add", "T1", "--role", role).split(" ")[0];
  const check = (name, text = brief()) => recordBrief(w.project, name, text, w.env, w.session);
  const note = (name, extra) => w.context(w.send({ ...w.start(name), ...extra }));
  return { ...w, ok, book, add, check, note };
}

function stopped(note) {
  assert.match(note, /^sage: Stop and report /);
  assert.doesNotMatch(note, /^sage: Your current assignment/m);
}

function proofAssignment(t) {
  const w = assignment(t), name = "sage_qa_t1_r1";
  const git = (dir, ...args) => {
    const result = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8", env: w.env });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const commit = () => {
    git(w.project, "add", ".");
    git(w.project, "-c", "user.name=Erick Benitez-Ramos", "-c", "user.email=141277478+erickb336@users.noreply.github.com", "commit", "-qm", "sample");
    return git(w.project, "rev-parse", "HEAD");
  };
  writeFileSync(join(w.project, "tracked"), "reviewed");
  const head = commit();
  writeFileSync(join(w.project, "tracked"), "dirty");
  w.ok("task", "T1", "set", "branch=sage/t1");
  w.add("qa");
  const scope = (sha = head, who = name, keys = "F-T1-1") => w.check(who, brief().replace("the scope of T1.", "Proof check " + sha + "\n" + keys));
  scope();
  const stop = async (outcome = "reproduced", result = "PASS", extra = {}, reported = head) => {
    const { reportGate } = await import("../plugins/sage-codex/hooks/report-gate.mjs");
    return reportGate({ hook_event_name: "SubagentStop", session_id: w.session, cwd: w.project, agent_transcript_path: w.start(name).transcript_path,
      stop_hook_active: false, last_assistant_message: `STATUS done\nRESULT ${result}\nEVIDENCE\n- F-T1-1 ${outcome}\nFINDINGS none\nQUESTIONS none\nNOT VERIFIED none\nBRANCH sage/t1 head ${reported}`, ...extra }, w.env);
  };
  const copy = () => /^Proof copy: (.+)$/m.exec(w.note(name))?.[1];
  const root = join(w.env.SAGE_WORKTREES, basename(w.book), "scratch", "R1");
  return { ...w, git, head, name, scope, stop, commit, copy, root };
}

test("T1470: QA gets the assigned commit in a private repository and only its stop removes the copy", async t => {
  const w = proofAssignment(t);
  const before = w.git(w.project, "worktree", "list", "--porcelain");
  const copy = w.copy();
  assert.ok(copy, "the verified start must deliver a proof copy");
  assert.equal(dirname(copy), w.root);
  assert.equal(w.git(copy, "rev-parse", "HEAD"), w.head);
  assert.equal(w.git(copy, "branch", "--show-current"), "");
  assert.equal(w.git(copy, "status", "--porcelain"), "");
  assert.equal(readFileSync(join(copy, "tracked"), "utf8"), "reviewed");
  assert.equal(w.git(w.project, "worktree", "list", "--porcelain"), before);
  assert.equal((await w.stop("reproduced", "INCOMPLETE")).decision, "block");
  for (const extra of [{ session_id: "another" }, { agent_id: "another" }])
    assert.match((await w.stop("reproduced", "PASS", extra)).systemMessage, /not kept/);
  const file = join(w.dir, "other.jsonl"), meta = JSON.parse(readFileSync(w.start(w.name).transcript_path));
  meta.payload.id = "other-thread";
  writeFileSync(file, JSON.stringify(meta));
  assert.match((await w.stop("reproduced", "PASS", { agent_transcript_path: file })).systemMessage, /not kept/);
  assert.ok(existsSync(copy));
  assert.deepEqual(await w.stop(), {});
  assert.ok(!existsSync(copy));
  assert.equal(readFileSync(join(w.project, "tracked"), "utf8"), "dirty");
  assert.equal(JSON.parse(readFileSync(join(w.book, "kept", "R1.json"))).sha, w.head);
});

test("T1470: only a current checked QA brief with the full assigned head can request a copy", t => {
  const w = proofAssignment(t);
  w.add("code-reviewer");
  const other = "sage_code_reviewer_t1_r2";
  w.scope(w.head, other);
  stopped(w.note(other));
  stopped(w.note(w.name, { session_id: "another-session" }));
  for (const value of ["HEAD", w.head.slice(0, 7), "f".repeat(40), w.head + " /tmp/other", w.head + "^{commit}"]) {
    w.scope(value);
    stopped(w.note(w.name));
  }
  w.scope();
  w.commit();
  stopped(w.note(w.name));
  assert.ok(!existsSync(w.root));
  assert.ok(!existsSync(join(dirname(w.root), "R2")));
});

test("T1470: a linked scratch parent never yields a copy or a passing result", async t => {
  const w = proofAssignment(t);
  mkdirSync(dirname(dirname(w.root)), { recursive: true });
  symlinkSync(w.project, dirname(w.root));
  assert.match(w.note(w.name), /Proof copy unavailable/);
  assert.ok(!existsSync(join(w.project, "R1")));
  assert.deepEqual(await w.stop("could not run", "INCOMPLETE"), {});
  assert.equal(JSON.parse(readFileSync(join(w.book, "kept", "R1.json"))).sha, w.head);
});

test("T1470: cleanup refuses a replacement folder and preserves unrelated scratch files", async t => {
  const w = proofAssignment(t), path = w.copy(), saved = join(w.root, "saved");
  renameSync(path, saved);
  mkdirSync(path);
  writeFileSync(join(path, "keep"), "other");
  assert.match((await w.stop()).systemMessage, /could not verify or remove/);
  assert.ok(!existsSync(join(w.book, "kept", "R1.json")));
  assert.equal(readFileSync(join(path, "keep"), "utf8"), "other");
  assert.equal(readFileSync(join(saved, "tracked"), "utf8"), "reviewed");
});

for (const change of ["missing", "linked", "copy head", "branch head", "reported head"]) {
  test("T1470: no proof survives a change to " + change, async t => {
    const w = proofAssignment(t), copy = w.copy(), saved = join(w.root, "saved");
    if (["missing", "linked"].includes(change)) renameSync(copy, saved);
    if (change === "linked") symlinkSync(saved, copy);
    if (change === "branch head") w.commit();
    if (change === "copy head") writeFileSync(join(copy, ".git/HEAD"), "f".repeat(40) + "\n");
    await w.stop("reproduced", "PASS", {}, change === "reported head" ? "f".repeat(40) : w.head);
    assert.ok(!existsSync(join(w.book, "kept", "R1.json")));
    if (change === "linked") assert.equal(readFileSync(join(copy, "tracked"), "utf8"), "reviewed");
    if (["branch head", "reported head"].includes(change)) assert.ok(!existsSync(copy));
  });
}

const twoKeys = "F-T1-1\n  proof: git status\n  saw: F-T1-3\nF-T1-2\n  no proof";
for (const [problem, outcomes] of [
  ["missing", "reproduced"],
  ["unassigned", "reproduced\n- F-T1-2 reproduced\n- F-T1-3 reproduced"],
  ["twice", "reproduced\n- F-T1-2 reproduced\n- F-T1-2 reproduced"],
  ["contradiction", "reproduced\n- F-T1-1 could not run\n- F-T1-2 reproduced"],
  ["invalid", "reproduced\n- F-T1-2 not reproduced\n- F-T1-2 skipped"],
  ["false pass", "reproduced\n- F-T1-2 could not run"],
]) {
  test("T1470: reject proof evidence with " + problem + " outcomes", async t => {
    const w = proofAssignment(t);
    w.scope(w.head, w.name, twoKeys);
    const copy = w.copy();
    assert.ok(copy);
    await w.stop(outcomes);
    assert.ok(!existsSync(join(w.book, "kept", "R1.json")));
    assert.ok(!existsSync(copy));
  });
}

test("T1470: the checked assignment binds its keys even when the brief changes", async t => {
  const w = proofAssignment(t);
  for (const keys of ["", "F-T2-1", "F-T1-1\nF-T1-1"]) {
    w.scope(w.head, w.name, keys);
    stopped(w.note(w.name));
  }
  w.scope(w.head, w.name, twoKeys.replace("  proof:", "  - proof:").replace("  saw:", "  - saw:"));
  assert.ok(w.copy());
  w.scope();
  assert.deepEqual(await w.stop("could not run\n  tool missing\n- F-T1-2 not reproduced", "INCOMPLETE"), {});
  assert.equal(JSON.parse(readFileSync(join(w.book, "kept", "R1.json"))).sha, w.head);
});

test("T1566: QA keeps an incomplete report when neither supplied proof can run in a ready copy", async t => {
  const w = proofAssignment(t);
  w.scope(w.head, w.name, "F-T1-1\n  proof: git show origin/main:tracked\nF-T1-2\n  proof: git show origin/topic:tracked");
  const copy = w.copy();
  assert.ok(copy);
  assert.equal(w.git(copy, "rev-parse", "HEAD"), w.head);
  assert.deepEqual(await w.stop("could not run\n- F-T1-2 could not run", "INCOMPLETE"), {});
  const kept = JSON.parse(readFileSync(join(w.book, "kept", "R1.json")));
  assert.equal(kept.sha, w.head);
  assert.match(kept.text, /^RESULT INCOMPLETE\nEVIDENCE\n- F-T1-1 could not run\n- F-T1-2 could not run$/m);
  assert.ok(!existsSync(copy));
});

test("T1470: no proof outcome without a checked proof assignment", async t => {
  const w = proofAssignment(t);
  w.check(w.name);
  assert.match(w.note(w.name), /Your current assignment/);
  await w.stop();
  assert.ok(!existsSync(join(w.book, "kept", "R1.json")));
});

test("T1470: the proof root cannot be inside the project, and setup failure cannot pass", async t => {
  const w = proofAssignment(t);
  w.env.SAGE_WORKTREES = join(w.project, "worktrees");
  assert.match(w.note(w.name), /Proof copy unavailable/);
  assert.ok(!existsSync(w.env.SAGE_WORKTREES));
  assert.match((await w.stop("could not run", "PASS")).systemMessage, /backs no triage/);
  assert.ok(!existsSync(join(w.book, "kept", "R1.json")));
});

test("T1470: checkout refuses a tracked link and a false dismissal", async t => {
  const w = proofAssignment(t);
  symlinkSync(w.project, join(w.project, "escape"));
  w.scope(w.commit());
  assert.match(w.note(w.name), /Proof copy unavailable/);
  assert.match((await w.stop("not reproduced")).systemMessage, /backs no triage/);
  assert.ok(!existsSync(join(w.book, "kept", "R1.json")));
  assert.deepEqual(readdirSync(w.root), []);
});

test("T1463: a checked brief alone never identifies a current assignment", t => {
  const w = assignment(t);
  assert.equal(w.add("qa"), "R1");
  for (const name of ["sage_qa_t1_r9", "sage_qa_t2_r1", "sage_pe_t1_r1"]) {
    w.check(name);
    stopped(w.note(name));
  }
  for (const name of ["sage_qa_t1", "sage_unknown_t1_r1"]) assert.match(w.note(name), NO_NAME, name);
  w.ok("run", "done", "R1", "--status", "failed", "--why", "ended");
  w.check("sage_qa_t1_r1");
  stopped(w.note("sage_qa_t1_r1"));
});

test("T1463: the current assignment precedes full standing orders and the exact checked brief, including stop scope", t => {
  const w = assignment(t);
  const orders = w.ok("standing");
  for (const [run, decision] of [
    ["R1", "The earlier stop ended idle checks. The owner later approved a local review."],
    ["R2", "The owner still forbids this review. Stop before reading the change."],
    ["R3", "The owner paused dispatch for a quiet restart. After the restart the owner explicitly resumed this review and assigned it again."],
    ["R4", "After that resume the owner paused this review again. Stop until the owner resumes it."],
    ["R5", "The scope of the owner's pause is unclear. Stop and report the conflict."],
  ]) {
    assert.equal(w.add("code-reviewer"), run);
    const name = "sage_code_reviewer_t1_" + run.toLowerCase();
    const text = "Required reads for this run\n\n" + brief().replace("the decisions of T1.", decision);
    assert.deepEqual(w.check(name, text), []);
    const note = w.note(name);
    assert.ok(note.startsWith(`sage: Your current assignment is code-reviewer on T1 ${run} for ${w.project}.`), note);
    const before = note.slice(0, note.indexOf(orders));
    assert.match(before, /completed work .*background/);
    assert.match(before, /earlier stop still in force/);
    assert.match(before, /unclear, stop and report/);
    assert.match(before, /mcp__sage__standing/);
    assert.match(before, /reference only/);
    assert.ok(note.includes(orders));
    assert.ok(note.endsWith(`FORBIDDEN, from your checked brief. Never do these:\nnever push to main.\nNever run real ps.\n\nYour checked brief (${name}), as it was recorded:\n\n${text}`));
  }
});

test("F-T1488-22, F-T1488-23: the start note gives a child the standing orders of its own role only, and names its role for the standing call", t => {
  const w = assignment(t);
  w.ok("standing", "add", "Only QA reads this order.", "--for", "qa");
  for (const role of ["qa", "code-reviewer"]) {
    const run = w.add(role), name = `sage_${role.replace("-", "_")}_t1_${run.toLowerCase()}`;
    assert.deepEqual(w.check(name), []);
    const note = w.note(name);
    assert.match(note, new RegExp(`call mcp__sage__standing with this absolute project path and the role ${role}\\.`), role);
    assert.equal(note.includes("Only QA reads this order."), role === "qa", role);
  }
});

test("T1463: only a current lead and its own team qualify, and neither can switch threads", async t => {
  const w = assignment(t), lead = "sage_lead_t1_r1", qa = "sage_qa_t1_r2";
  assert.equal(w.add("lead"), "R1");
  assert.equal(w.add("qa"), "R2");
  assert.equal(w.add("pe"), "R3");
  w.check(lead);
  w.check(qa);
  w.check("sage_pe_t1_r3");
  stopped(w.note("sage_lead_t1_r9/" + qa));
  for (const path of ["sage_lead_t2_r1/" + qa, lead + "/sage_pe_t1_r3", "helper/" + qa]) assert.match(w.note(path), NO_NAME, path);
  for (const [path, identity] of [[lead, "lead on T1 R1"], [lead + "/" + qa, "qa on T1 R2"]]) {
    const note = w.note(path);
    assert.ok(note.startsWith("sage: Your current assignment is " + identity), note);
    assert.equal(w.note(path), note, "the same child can repeat its start");
    const input = w.start(path);
    stopped(w.context(w.send({ ...input, agent_id: "different" })));
    const meta = JSON.parse(readFileSync(input.transcript_path, "utf8"));
    meta.payload.id = "other-thread";
    writeFileSync(input.transcript_path, JSON.stringify(meta));
    stopped(w.context(w.send({ ...input, agent_id: meta.payload.id })));
    assert.equal(w.note(path), note, "a conflict cannot replace the original binding");
  }
  const { reportGate } = await import("../plugins/sage-codex/hooks/report-gate.mjs");
  const text = "STATUS blocked\nRESULT lead stopped\nEVIDENCE fixture\nFINDINGS none\nQUESTIONS none\nNOT VERIFIED live delivery\nBRANCH none";
  assert.deepEqual(reportGate({ hook_event_name: "SubagentStop", session_id: w.session, cwd: w.project, agent_transcript_path: w.start(lead).transcript_path, stop_hook_active: false, last_assistant_message: text }, w.env), {});
  assert.equal(existsSync(join(w.book, "kept", "R1.json")), false, "the lead still cannot supply a retained report");
  w.ok("task", "T1", "set", "state=abandoned");
  for (const name of [lead, lead + "/" + qa, qa]) stopped(w.note(name));
});

test("T1563: a helper of a lead whose name has no run still gets its assignment", t => {
  const w = assignment(t), qa = "sage_qa_t1_r2";
  w.add("lead");
  w.add("qa");
  w.check(qa);
  assert.match(w.note("sage_lead_t1/" + qa), /^sage: Your current assignment is qa on T1 R2 /);
});

test("T1463: no current assignment without a readable child binding; a brief check that names no session is enough", t => {
  const w = assignment(t), name = "sage_qa_t1_r1";
  w.add("qa");
  recordBrief(w.project, name, brief(), w.env);
  assert.match(w.note(name), /^sage: Your current assignment is qa on T1 R1 /);
  w.check(name);
  const binding = join(w.book, "kept", "R1.child");
  writeFileSync(binding, "unreadable");
  stopped(w.note(name));
  assert.equal(readFileSync(binding, "utf8"), "unreadable");
});

test("T1563: a missing, incomplete or untimed brief check stops no agent: it follows the brief of its first message, and an old check still counts", t => {
  const w = assignment(t), name = "sage_qa_t1_r1";
  w.add("qa");
  const works = (own) => assert.match(w.note(name), new RegExp(`^sage: Your current assignment is qa on T1 R1 for .*\\. Follow the ${own ? "checked brief" : "brief of your first message"} within`));
  works(false);
  w.check(name, brief(["BUDGET"]));
  works(false);
  w.check(name);
  const path = join(w.book, "briefs", name + ".json"), saved = JSON.parse(readFileSync(path, "utf8"));
  for (const checked of [Date.now() - 31 * 60_000, undefined, "today"]) {
    writeFileSync(path, JSON.stringify({ ...saved, checked }));
    works(typeof checked === "number");
  }
});

test("T1463: the assigned project supplies the start and retained report without a sage executable", async t => {
  const w = assignment(t), name = "sage_qa_t1_r1", cwd = join(w.dir, "outside");
  mkdirSync(cwd);
  w.add("qa");
  w.check(name);
  const other = { session_id: "other" };
  stopped(w.note(name, other));
  stopped(w.note(name, { cwd, ...other }));
  w.env.PATH = "";
  const input = { ...w.start(name), cwd };
  const note = w.context(w.send(input));
  assert.ok(note.startsWith(`sage: Your current assignment is qa on T1 R1 for ${w.project}.`), note);
  assert.match(note, /# Standing orders/);
  const { reportGate } = await import("../plugins/sage-codex/hooks/report-gate.mjs");
  const text = "STATUS done\nRESULT PASS\nEVIDENCE synthetic fixture\nFINDINGS none\nQUESTIONS none\nNOT VERIFIED live delivery\nBRANCH none";
  assert.deepEqual(reportGate({ hook_event_name: "SubagentStop", session_id: w.session, cwd, agent_transcript_path: input.transcript_path, stop_hook_active: false, last_assistant_message: text }, w.env), {});
  assert.equal(JSON.parse(readFileSync(join(w.book, "kept", "R1.json"), "utf8")).text, text);
  assert.equal(JSON.parse(readFileSync(join(w.book, "kept", "R1.child"), "utf8")).thread, input.agent_id);
});

function captures(book) {
  const read = file => existsSync(join(book, file)) ? readFileSync(join(book, file), "utf8") : undefined;
  const [columns, row] = read("runs.tsv").split("\n").map(line => line.split("\t"));
  return {
    report: JSON.parse(read("kept/R1.json") ?? "null")?.text,
    actor: !!read("kept/R1.actor"),
    markdown: read("reports/R1.md"),
    usage: JSON.parse(read("kept/R1.usage.json") ?? "null")?.tokens,
    spend: row[columns.indexOf("spend_weighted")],
  };
}

for (const role of ["qa", "lead"]) test(`F-T1463-2/4/6: a second project checks the same ${role} name before the first child stops`, async t => {
  const { reportGate } = await import("../plugins/sage-codex/hooks/report-gate.mjs");
  const a = assignment(t), b = assignment(t, a.env), name = `sage_${role}_t1_r1`, cwd = a.dir;
  const start = (w, earlier) => {
    assert.equal(w.add(role), "R1");
    w.check(name);
    if (earlier) stopped(w.context(w.send({ hook_event_name: "SubagentStart", session_id: w.session, cwd,
      transcript_path: earlier.agent_transcript_path })));
    const input = { ...w.start(name), cwd };
    assert.ok(w.context(w.send(input)).startsWith(`sage: Your current assignment is ${role} on T1 R1 for ${w.project}.`));
    appendFileSync(input.transcript_path, JSON.stringify({ type: "token_usage_record", payload: {
      thread_id: input.agent_id, thread_token_usage: { input_tokens: 11, output_tokens: 2, total_tokens: 13 },
    } }) + "\n");
    return { hook_event_name: "SubagentStop", session_id: w.session, cwd, agent_transcript_path: input.transcript_path,
      stop_hook_active: false, last_assistant_message: `STATUS ${role === "qa" ? "done\nRESULT PASS" : "blocked\nRESULT interrupted"}\nEVIDENCE ${w.project}\nFINDINGS none\nQUESTIONS none\nNOT VERIFIED live delivery\nBRANCH none` };
  };
  const first = start(a), second = start(b, first), before = captures(b.book);
  const stop = reportGate(first, a.env);
  assert.deepEqual(captures(b.book), before, "the first child must leave the second project untouched");
  assert.deepEqual(stop, {});
  const expected = text => ({ report: role === "qa" ? text : undefined, actor: role === "qa", markdown: text, usage: "13", spend: "27" });
  assert.deepEqual(captures(a.book), expected(first.last_assistant_message));
  assert.deepEqual(reportGate(second, b.env), {});
  assert.deepEqual(captures(b.book), expected(second.last_assistant_message));
  assert.deepEqual(captures(a.book), expected(first.last_assistant_message));
});

test("T1463: an interrupted lead keeps its partial report only after a matching start", async t => {
  const { reportGate } = await import("../plugins/sage-codex/hooks/report-gate.mjs");
  const w = assignment(t), name = "sage_lead_t1_r1";
  w.add("lead");
  w.check(name);
  const input = w.start(name), before = captures(w.book);
  const stop = { hook_event_name: "SubagentStop", session_id: w.session, cwd: w.project, agent_transcript_path: input.transcript_path,
    stop_hook_active: true, last_assistant_message: "STATUS blocked\nRESULT interrupted" };
  reportGate(stop, w.env);
  assert.deepEqual(captures(w.book), before);
  assert.match(w.context(w.send(input)), /^sage: Your current assignment/);
  w.ok("run", "done", "R1", "--status", "failed", "--why", "interrupted");
  assert.match(reportGate(stop, w.env).systemMessage, /ended without a full report/);
  assert.deepEqual(captures(w.book), { ...before, markdown: stop.last_assistant_message });
});

test("F-T1463-4: a different child cannot write a report, actor, usage or spend", async t => {
  const { reportGate } = await import("../plugins/sage-codex/hooks/report-gate.mjs");
  const w = assignment(t), name = "sage_qa_t1_r1";
  w.add("qa");
  w.check(name);
  assert.match(w.note(name), /^sage: Your current assignment/);
  const before = captures(w.book), file = w.start(name).transcript_path;
  writeFileSync(file, JSON.stringify({ type: "session_meta", payload: { agent_path: "/root/" + name, id: "other" } }) + "\n" +
    JSON.stringify({ type: "token_usage_record", payload: { thread_id: "other", thread_token_usage: { total_tokens: 42, input_tokens: 42 } } }) + "\n");
  stopped(w.context(w.send({ hook_event_name: "SubagentStart", session_id: w.session, cwd: w.project, transcript_path: file })));
  const stop = reportGate({ hook_event_name: "SubagentStop", session_id: w.session, cwd: w.project, agent_transcript_path: file,
    stop_hook_active: false, last_assistant_message: "STATUS done\nRESULT PASS\nEVIDENCE other\nFINDINGS none\nQUESTIONS none\nNOT VERIFIED none\nBRANCH none" }, w.env);
  assert.match(stop.systemMessage, /not the child that started/);
  assert.deepEqual(captures(w.book), before);
});

test("core reads a brief's fields at the start of a line, as the report check does, and names each missing or empty one", () => {
  assert.deepEqual(missingBriefFields(brief()), []);
  assert.deepEqual(missingBriefFields(brief(["VERIFY", "STANDING"])), ["VERIFY", "STANDING"]);
  assert.deepEqual(missingBriefFields("**GOAL:** x\n- SCOPE: y\nCONTEXT\n\nDECISIONS:\nACCEPTANCE  z\nVERIFY\tw"), ["SCOPE", "CONTEXT", "DECISIONS", "BUDGET", "FORBIDDEN", "REPORT", "STANDING"], "a list item is no field; CONTEXT and DECISIONS have no text");
  assert.deepEqual(missingBriefFields("the goal is GOAL x\ngoal: y\nGOALS z"), FIELDS, "a field name inside a line, in lower case or as part of a word is no field");
  assert.equal(briefSections(brief()).FORBIDDEN, "never push to main.\nNever run real ps.");
  assert.equal(briefSections(FIELDS.map((f) => `${f}\nthe ${f.toLowerCase()}`).join("\n\n")).FORBIDDEN, "the forbidden", "a field's name alone on its line");
});

test("a line of another field that starts with a field's word, a list item or a line in a code block starts no field (F-T471-9)", () => {
  const context = "CONTEXT: the check flags words.\nFORBIDDEN words are flagged by the check.\n- FORBIDDEN: a list item\n   FORBIDDEN: an indented line\n```\nFORBIDDEN: in a code block\n```";
  const text = brief().replace("CONTEXT: the context of T1.", context);
  assert.deepEqual(missingBriefFields(text), []);
  assert.equal(briefSections(text).FORBIDDEN, "never push to main.\nNever run real ps.");
  assert.match(briefSections(text).CONTEXT, /FORBIDDEN words are flagged by the check\.\n- FORBIDDEN: a list item\n {3}FORBIDDEN: an indented line\n```\nFORBIDDEN: in a code block\n```$/);
});

test("F-T552-9: the start note of a sage child: the standing orders, the FORBIDDEN field and the checked brief, in words true for a chief's brief and a lead's", (t) => {
  const w = world(t);
  assert.equal(w.sage("init").status, 0);
  assert.deepEqual(recordBrief(w.project, "sage_implementer_t1_r1", brief(), w.env), []);
  const note = w.context(w.send(w.start("sage_implementer_t1_r1")));
  assert.equal(w.send(w.start("sage_implementer_t1_r1")).hookSpecificOutput.hookEventName, "SubagentStart");
  const [orders, forbidden, recorded] = note.split(/\n\n(?=FORBIDDEN, from|Your checked brief)/);
  stopped(note);
  assert.match(orders, /\n\nsage: the standing orders of this project, from its logbook\. Follow each one\.\n\n# Standing orders\n/);
  assert.equal(forbidden, "FORBIDDEN, from your checked brief. Never do these:\nnever push to main.\nNever run real ps.");
  assert.equal(recorded, `Your checked brief (sage_implementer_t1_r1), as it was recorded:\n\n${brief()}`);
  assert.doesNotMatch(note, /no checked brief/);
  assert.equal(w.sage("config", "tests=mac").status, 0);
  assert.match(w.context(w.send(w.start("sage_implementer_t1_r1"))), /Follow each one\.\n\nThis project's full tests run on the Mac, not on GitHub .*\n\n# Standing orders\n/, "T1586");
});

test("a second run of a role on the same task has its own task name, sage_<role>_t<n>_r<k>, and its own checked brief (R1663-2)", (t) => {
  const w = world(t);
  assert.equal(w.sage("init").status, 0);
  assert.deepEqual(recordBrief(w.project, "sage_code_reviewer_t1_r7", brief(), w.env), []);
  assert.match(w.context(w.send(w.start("sage_code_reviewer_t1_r7"))), /\n\nYour checked brief \(sage_code_reviewer_t1_r7\), as it was recorded:\n\nGOAL: /);
  assert.ok(w.context(w.send(w.start("sage_code_reviewer_t1_r8"))).endsWith(`\n\n${NO_BRIEF}`), "the next run has no brief yet");
  assert.deepEqual(w.send(w.spawned("sage_code_reviewer_t1_r7")), {}, "no warning for the checked run");
  for (const bad of ["sage_code_reviewer_t1_r0", "sage_code_reviewer_t1_r", "sage_code_reviewer_r7_t1"]) assert.throws(() => recordBrief(w.project, bad, brief(), w.env), /is not a sage task name: sage_, the role with _ for -, the task, and the run/, bad);
});

test("the start note says that no checked brief is on record: for no brief, and for a brief with a missing field", (t) => {
  const w = world(t);
  assert.equal(w.sage("init").status, 0);
  const none = w.context(w.send(w.start("sage_code_reviewer_t1_r1")));
  stopped(none);
  assert.match(none, /\n\nsage: the standing orders of this project, from its logbook\./);
  assert.ok(none.endsWith(`\n\n${NO_BRIEF}`), none);
  assert.deepEqual(recordBrief(w.project, "sage_qa_t1_r2", brief(["VERIFY"]), w.env), ["VERIFY"]);
  assert.ok(w.context(w.send(w.start("sage_qa_t1_r2"))).endsWith(`\n\n${NO_BRIEF}`));
  assert.doesNotMatch(w.context(w.send(w.start("sage_qa_t1_r2"))), /the verify of T1/, "an unchecked brief is not given as the brief");
  const nameless = w.context(w.send(w.start("sage_qa_t1")));
  assert.match(nameless, NO_NAME);
  assert.match(nameless, /# Standing orders/, "a name with no run still gets the standing orders");
  assert.deepEqual(w.send(w.start("worker_1")), {}, "a child that is not a sage role agent gets no note");
  rmSync(join(w.env.CODEX_HOME, "sage"), { recursive: true, force: true });
  const absent = w.context(w.send(w.start("sage_implementer_t1_r3")));
  stopped(absent);
  assert.ok(absent.endsWith(NO_BRIEF));
  assert.doesNotMatch(absent, /# Standing orders/);
});

test("after a spawn with no checked brief, a malformed name or no fork_turns, the chief gets a note; a checked brief gives none", (t) => {
  const w = world(t);
  assert.equal(w.sage("init").status, 0);
  const none = w.send(w.spawned("sage_implementer_t1_r1"));
  assert.deepEqual(none, { hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: "sage: sage_implementer_t1_r1 started with no checked brief: no brief is on record, so GOAL, SCOPE, CONTEXT, DECISIONS, ACCEPTANCE, VERIFY, BUDGET, FORBIDDEN, REPORT, STANDING are not checked. It works from the brief of its first message. Run the brief check: the sage tool `brief` with this task name and the whole brief, fix each missing field, then send the agent the fixed brief with `send_message`." } });
  recordBrief(w.project, "sage_implementer_t1_r1", brief(["BUDGET", "REPORT"]), w.env);
  assert.match(w.context(w.send(w.spawned("sage_implementer_t1_r1"))), /^sage: sage_implementer_t1_r1 started with no checked brief: the recorded brief has no BUDGET, REPORT\. It works from the brief of its first message\. Run the brief check/);
  recordBrief(w.project, "sage_implementer_t1_r1", brief(), w.env);
  assert.deepEqual(w.send(w.spawned("sage_implementer_t1_r1")), {}, "a checked brief");
  assert.match(w.context(w.send(w.spawned("sage_implementer_t1"))), /^sage: sage_implementer_t1 is not a sage task name \(.*\), so sage keeps no report of this agent\. Give the next agent such a name\.$/);
  const forked = w.spawned("sage_implementer_t1_r1");
  delete forked.tool_input.fork_turns;
  assert.equal(w.context(w.send(forked)), 'sage: sage_implementer_t1_r1 started without fork_turns: "none", so it holds a copy of the earlier conversation. Give fork_turns: "none" at the next spawn.');
  assert.deepEqual(w.send(w.spawned("worker_1")), {}, "not a sage role agent");
  assert.deepEqual(w.send({ ...w.spawned("sage_qa_t1_r1"), tool_name: "Bash" }), {}, "another tool");
});

test("F-T950-1: the start note and the spawn warning read the brief in the project that brief got in this session, also when the session's folder is outside it", (t) => {
  const w = world(t), outside = join(w.dir, "elsewhere"), session = w.start("sage_qa_t1_r2").session_id;
  assert.equal(w.sage("init").status, 0);
  mkdirSync(outside);
  const from = (input) => ({ ...input, cwd: outside });
  recordBrief(w.project, "sage_qa_t1_r2", brief(), w.env);
  assert.ok(w.context(w.send(from(w.start("sage_qa_t1_r2")))).endsWith(NO_BRIEF), "a check that names no session: only the session's folder counts");
  assert.match(w.context(w.send(from(w.spawned("sage_qa_t1_r2")))) ?? "", /^sage: sage_qa_t1_r2 started with no checked brief/);
  recordBrief(w.project, "sage_qa_t1_r2", brief(), w.env, session);
  const note = w.context(w.send(from(w.start("sage_qa_t1_r2"))));
  stopped(note);
  assert.ok(note.includes("sage: the standing orders of this project, from its logbook."), "the project's standing orders");
  assert.ok(note.endsWith(`Your checked brief (sage_qa_t1_r2), as it was recorded:\n\n${brief()}`), note);
  assert.deepEqual(w.send(from(w.spawned("sage_qa_t1_r2"))), {}, "no warning after the spawn");
  assert.ok(w.context(w.send(from({ ...w.start("sage_qa_t1_r2"), session_id: "01a172c7-2843-7653-b62d-000000000000" }))).endsWith(NO_BRIEF), "another session's start reads its own folder");
});

test("an input that the hook cannot read gives one plain line and no note", (t) => {
  const w = world(t);
  const UNREAD = { systemMessage: "sage: the brief check could not read what Codex sent it, so this agent starts without its brief note. If this comes again, update the sage plugin, and keep Codex in the tested range (0.164 to 0.167)." };
  for (const input of ["not json", "null", { hook_event_name: "Stop" }, { ...w.start("sage_qa_t1"), transcript_path: join(w.dir, "none.jsonl") }, { ...w.start("sage_qa_t1"), cwd: 7 }]) {
    assert.deepEqual(w.send(input), UNREAD, JSON.stringify(input));
  }
  assert.equal(readBrief(w.project, "../sage_qa_t1", w.env), null, "a task name that is not a sage task name reads nothing");
  assert.throws(() => recordBrief(w.project, "sage_qa_t1", brief(), w.env), /^Error: no logbook for the project .*project\. Run init first\.$/);
  mkdirSync(join(w.dir, "x"));
  assert.throws(() => recordBrief(w.project, "../x", brief(), w.env), /is not a sage task name/);
});
