import "./test-env.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import * as claude from "../plugins/sage/skills/sage/sage.mjs";
import { QUESTION } from "./fixtures/question-message.mjs";
import { backed } from "./verdict-backing.mjs";

const OPTIONS = "merge as it is|one more round|keep held";
const gitEnv = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };

function world(t) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "sage-round-hold-")));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const env = { ...process.env, HOME: join(base, "home"), CLAUDE_CONFIG_DIR: join(base, "claude"), CODEX_HOME: join(base, "codex"), SAGE_SHARED_HOME: join(base, "shared"), SAGE_WORKTREES: join(base, "worktrees"), SAGE_TEST_PIDS: "{}", SAGE_TEST_MACHINE_ID: "test-machine" };
  delete env.SAGE_HOME;
  const project = join(base, "project");
  mkdirSync(project);
  execFileSync("git", ["init", "-q", "-b", "main", project]);
  execFileSync("git", ["-C", project, "commit", "-q", "--allow-empty", "-m", "first"], { env: gitEnv });
  claude.sage(["link", "--separate", "--project", project], env);
  const dir = claude.storeDir(project, env), chief = claude.chiefFor(project, "s-a", env);
  const cli = (...args) => claude.sage([...args, "--project", project, ...(args.some((a) => a.startsWith("--lead")) ? [] : ["--chief", chief])], env);
  const as = (...args) => cli(...backed(args, { cli, keep: (fields) => claude.keepReport(project, fields, env) }));
  const tables = () => ["tasks", "decisions"].map((name) => readFileSync(join(dir, `${name}.tsv`), "utf8"));
  const refused = (...args) => {
    const before = tables();
    let message;
    try { as(...args); } catch (error) { message = error.message; }
    assert.ok(message !== undefined, `no refusal: ${args.join(" ")}`);
    assert.deepEqual(tables(), before, `a refusal changes nothing: ${args.join(" ")}`);
    return message;
  };
  const task = () => claude.read(dir, "tasks").find((r) => r.id === "T1");
  const trail = () => claude.read(dir, "decisions").filter((d) => d.task === "T1").map((d) => d.decision);
  const ran = (role) => { const run = as("run", "add", "T1", "--role", role).split(" ")[0]; as("run", "done", run, "--status", "done", "--tokens", "1"); return run; };
  const fix = (summary) => {
    const key = as("finding", "add", "T1", "--source", "qa", "--severity", "medium", "--summary", summary, "--run", ran("qa"), "--class", "other").split(" ")[0];
    as("finding", "triage", "T1", key, "fix");
    return key;
  };
  const hold = ({ clean = false, lead = false } = {}) => {
    as("config", "max_rounds=1");
    as("task", "add", "--name", tname(), "--title", "t", "--size", "small", "--priority", "P2");
    const leadRun = lead ? as("run", "add", "T1", "--role", "lead").split(" ")[0] : undefined;
    execFileSync("git", ["-C", project, "switch", "-q", "-c", "sage/t1"]);
    writeFileSync(join(project, "app.mjs"), "export const x = 1;\n");
    execFileSync("git", ["-C", project, "add", "app.mjs"]);
    execFileSync("git", ["-C", project, "commit", "-q", "-m", "t1"], { env: gitEnv });
    const tip = execFileSync("git", ["-C", project, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    execFileSync("git", ["-C", project, "switch", "-q", "main"]);
    as("task", "T1", "set", "branch=sage/t1", "pr=7", "state=reviewing");
    if (clean) for (const kind of ["checks-pass", "review-clean", "qa-pass"]) as("verdict", "T1", "--sha", tip, "--kind", kind, "--cycle", "1");
    const one = fix("one");
    as("round", "T1");
    as("finding", "close", "T1", one);
    as("task", "T1", "set", "state=reviewing");
    const two = fix("two");
    const said = as("round", "T1");
    assert.equal(task().state, "held");
    return { said, two, leadRun };
  };
  const ask = (question = "This task is held after 1 repair rounds (limit 1). What next? Ref: T1", options = OPTIONS) =>
    as("gate", "add", "--message", QUESTION, "T1", "--question", question, "--options", options, "--recommend", "1").split(" ")[0];
  const answer = (gate, option) => as("gate", "answer", gate, "--option", String(option));
  return { project, env, dir, as, refused, task, trail, fix, hold, ask, answer };
}

test("T1367: round names the one hold question with its three answers", (t) => {
  const w = world(t);
  const { said } = w.hold();
  assert.equal(said, `T1 held: 1 repair rounds did not make it clean. Stop and ask the user the hold question: sage gate add T1 --question "This task is held after 1 repair rounds (limit 1). What next? Ref: T1" --options "${OPTIONS}" --recommend <n> --message <file>.`);
});

test("T1367: the owner's answer \"merge as it is\" lifts the hold to reviewing, with no repair round", (t) => {
  const w = world(t);
  const { two } = w.hold();
  const gate = w.ask();
  assert.equal(w.answer(gate, 1), `${gate} answered · merge as it is · T1 held → reviewing: no repair round`);
  assert.deepEqual([w.task().state, w.task().hold, w.task().extra ?? "", w.task().approvals], ["reviewing", "", "", gate], "no extra round, and the gate is used");
  assert.deepEqual(w.trail().slice(-2), ["This task is held after 1 repair rounds (limit 1). What next? Ref: T1 → merge as it is", `${gate} hold: T1 held → reviewing: no repair round`]);
  assert.match(w.as("round", "T1"), /^T1 held: 1 repair rounds did not make it clean/, `the open fix ${two} gets no round: a repair needs a new question`);
  assert.match(w.refused("task", "T1", "set", "state=building", `approval=${gate}`), /^T1 needs the owner's answer "one more round" to its hold question: /, "the used answer gives no round later");
});

test("T1367: \"merge as it is\" moves the hold to verifying when no finding is open and the branch tip has a clean cycle", (t) => {
  const w = world(t);
  const { two } = w.hold({ clean: true });
  w.as("finding", "triage", "T1", two, "dismiss", "--reason", "the-owner-merges-as-it-is");
  const gate = w.ask();
  assert.equal(w.answer(gate, 1), `${gate} answered · merge as it is · T1 held → verifying: no repair round`);
  assert.deepEqual([w.task().state, w.task().extra ?? ""], ["verifying", ""]);
});

test("T1367: the answer \"one more round\" resumes the hold as today's approval did, once", (t) => {
  const w = world(t);
  w.hold();
  const gate = w.ask();
  assert.equal(w.answer(gate, 2), `${gate} answered · one more round`);
  assert.equal(w.task().state, "held", "the answer alone moves nothing");
  assert.match(w.as("task", "T1", "set", "state=building", `approval=${gate}`), /^T1 building/);
  assert.deepEqual([w.task().extra, w.task().approvals], ["1", gate]);
  assert.equal(w.trail().at(-1), `held → building: one more repair round (${gate})`);
  w.as("task", "T1", "set", "state=reviewing");
  assert.match(w.as("round", "T1"), /^T1 repairing · round 2 of 2 /, "the one more round");
});

test("T1367: the answer \"keep held\" changes nothing, and the chief cannot lift the hold with it", (t) => {
  const w = world(t);
  w.hold();
  const gate = w.ask();
  const before = w.task();
  assert.equal(w.answer(gate, 3), `${gate} answered · keep held`);
  assert.deepEqual(w.task(), before, "the task row stays as it was");
  assert.match(w.refused("task", "T1", "set", "state=building", `approval=${gate}`), /^T1 needs the owner's answer "one more round"/);
});

test("T1367: only the owner's answer lifts the hold; the chief's own moves and a lead's answer do not", (t) => {
  const w = world(t);
  const { leadRun } = w.hold({ lead: true });
  const gate = w.ask();
  assert.equal(w.refused("task", "T1", "set", "state=reviewing"), "T1 needs one approval=<G> with a move from a round hold to building or briefed. Nothing changed.", "no walk out of the hold");
  assert.match(w.refused("task", "T1", "set", "state=building", `approval=${gate}`), /^T1 needs the owner's answer "one more round"/, "an open question is no answer");
  assert.match(w.refused("round", "T1", "--why", "the chief wants one"), /^T1 stays held: autopilot is off for this chief's session/, "no extra round off autopilot");
  assert.match(w.refused("gate", "answer", gate, "--option", "1", `--lead=${leadRun}`), /not on a lead's list/, "a lead answers no question");
  assert.equal(w.task().state, "held");
});

test("T1367: \"merge as it is\" on a question that is not the task's hold question now moves nothing", (t) => {
  const w = world(t);
  w.hold();
  const stale = w.ask("This task is held after 0 repair rounds (limit 1). What next? Ref: T1");
  assert.equal(w.answer(stale, 1), `${stale} answered · merge as it is · T1 stays held: ${stale} is not the question of its round hold now`);
  assert.equal(w.task().state, "held");
});

test("T1367: an old approve|decline question, answered approve, still resumes the hold", (t) => {
  const w = world(t);
  w.hold();
  const gate = w.ask("Approve one more repair round for T1 after 1 spent rounds and limit 1?", "approve|decline");
  w.answer(gate, 1);
  assert.match(w.as("task", "T1", "set", "state=building", `approval=${gate}`), /^T1 building/);
  assert.equal(w.task().extra, "1");
});

test("T1378: the hold question of the sage before T1378, with the task id first, still resumes the hold", (t) => {
  const w = world(t);
  w.hold();
  const gate = w.ask("T1 is held after 1 repair rounds (limit 1). What next?");
  assert.equal(w.answer(gate, 1), `${gate} answered · merge as it is · T1 held → reviewing: no repair round`);
});
