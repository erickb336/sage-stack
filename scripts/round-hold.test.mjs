import "./test-env.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as claude from "../plugins/sage/skills/sage/sage.mjs";
import { HOLD_QUESTION, QUESTION, holdQuestion } from "./fixtures/question-message.mjs";
import { backed } from "./verdict-backing.mjs";

const OPTIONS = "merge as it is|one more round|keep held";
const gitEnv = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };

function world(t) {
  const base = mkdtempSync(join(tmpdir(), "sage-round-hold-"));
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
  const hold = ({ clean = false, lead = false, cycles = 1 } = {}) => {
    as("config", "max_rounds=1", `cycles.small=${cycles}`);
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
    return { said, two, leadRun, tip };
  };
  const ask = (...form) => {
    const asked = form.length ? form : ["--hold"];
    return as("gate", "add", "--message", asked.some((f) => f.startsWith("--hold")) ? HOLD_QUESTION : QUESTION, "T1", ...asked, "--recommend", "1").split(" ")[0];
  };
  const gate = (id) => claude.read(dir, "gates").find((g) => g.id === id);
  const answer = (gate, option) => as("gate", "answer", gate, "--option", String(option));
  const merge = (gate) => as("gate", "answer", gate, "--option", "1", "--confirm", "merge as it is");
  const tried = (...args) => { try { return as(...args); } catch (error) { return `refused: ${error.message}`; } };
  return { project, env, dir, as, refused, task, trail, fix, hold, ask, answer, merge, tried, gate };
}

test("T1367, T1362 (F-T1362-9, F-T1362-10): round names the command of the one hold question, and gate add --hold writes its question and its three answers as a gate of kind hold", (t) => {
  const w = world(t);
  const { said } = w.hold();
  assert.equal(said, "T1 held: 1 repair round did not make it clean. Stop and ask the user the hold question: sage gate add T1 --hold --recommend <n> --message <file>.");
  const id = w.ask("--hold=true");
  assert.deepEqual((({ question, options, kind }) => ({ question, options, kind }))(w.gate(id)), { question: "T1 is held after 1 repair round (limit 1). What next?", options: OPTIONS, kind: "hold" });
  assert.match(w.refused("gate", "add", "--message", QUESTION, "T1", "--hold", "--question", "Merge it?", "--recommend", "1"), /^--hold asks the hold question of a round hold, so the state tool writes its question and its options/);
});

test("T1362 (F-T1362-9): a task that is not held by its repair rounds gets no hold question", (t) => {
  const w = world(t);
  w.as("task", "add", "--name", tname(), "--title", "t", "--size", "small", "--priority", "P2");
  assert.equal(w.refused("gate", "add", "--message", QUESTION, "T1", "--hold", "--recommend", "1"), "T1 is framed, not held by its repair rounds, so it has no hold question. Nothing changed.");
});

test("T1367: the owner's answer \"merge as it is\" lifts the hold to reviewing, with no repair round", (t) => {
  const w = world(t);
  const { two } = w.hold();
  const gate = w.ask();
  assert.equal(w.merge(gate), `${gate} answered · merge as it is · T1 held → reviewing: no repair round`);
  assert.deepEqual([w.task().state, w.task().hold, w.task().extra ?? "", w.task().approvals], ["reviewing", "", "", gate], "no extra round, and the gate is used");
  assert.deepEqual(w.trail().slice(-2), ["T1 is held after 1 repair round (limit 1). What next? → merge as it is", `${gate} hold: T1 held → reviewing: no repair round`]);
  assert.match(w.as("round", "T1"), /^T1 held: 1 repair round did not make it clean/, `the open fix ${two} gets no round: a repair needs a new question`);
  assert.match(w.refused("task", "T1", "set", "state=building", `approval=${gate}`), /^T1 needs the owner's answer "one more round" to its hold question: /, "the used answer gives no round later");
});

test("T1367: \"merge as it is\" moves the hold to verifying when no finding is open and the branch tip has a clean cycle", (t) => {
  const w = world(t);
  const { two } = w.hold({ clean: true });
  w.as("finding", "triage", "T1", two, "dismiss", "--reason", "the-owner-merges-as-it-is");
  const gate = w.ask();
  assert.equal(w.merge(gate), `${gate} answered · merge as it is · T1 held → verifying: no repair round`);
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
  w.as("task", "T1", "set", "state=reviewing");
  w.fix("three");
  assert.match(w.as("round", "T1"), /^T1 held: 2 repair rounds did not make it clean/);
  assert.equal(w.gate(w.ask()).question, "T1 is held after 2 repair rounds (limit 2). What next?");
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

test("T1362 (F-T1362-9): a question asked with the hold question's words but without --hold is no hold question: its answers move nothing and give no round", (t) => {
  const w = world(t);
  w.hold();
  const copied = w.ask("--question", "T1 is held after 1 repair round (limit 1). What next?", "--options", OPTIONS);
  assert.equal(w.answer(copied, 1), `${copied} answered · merge as it is`);
  assert.equal(w.task().state, "held");
  const old = w.ask("--question", "Approve one more repair round for T1 after 1 spent rounds and limit 1?", "--options", "approve|decline");
  w.answer(old, 1);
  assert.match(w.refused("task", "T1", "set", "state=building", `approval=${old}`), /^T1 needs the owner's answer "one more round" to its hold question: sage gate add T1 --hold /);
});

test("T1362 (F-T1362-8): the end of a hold spends each hold question of that hold, so a second question answered after it lifts no later hold", (t) => {
  const w = world(t);
  w.hold();
  const [first, second] = [w.ask(), w.ask()];
  assert.equal(w.merge(first), `${first} answered · merge as it is · T1 held → reviewing: no repair round`);
  assert.equal(w.answer(second, 2), `${second} answered · one more round`);
  assert.equal(w.task().approvals, `${first},${second}`, "both questions of the hold are spent");
  assert.match(w.as("round", "T1"), /^T1 held: 1 repair round did not make it clean/, "the same counts hold the task again");
  assert.match(w.refused("task", "T1", "set", "state=building", `approval=${second}`), /^T1 needs the owner's answer "one more round" to its hold question/);
  const third = w.ask();
  assert.equal(w.merge(third), `${third} answered · merge as it is · T1 held → reviewing: no repair round`, "a question of the new hold counts");
});

test("T1362 (F-T1362-7): \"merge as it is\" moves to reviewing when the branch tip has a clean cycle but a medium finding is open", (t) => {
  const w = world(t);
  w.hold({ clean: true });
  assert.equal(w.merge(w.ask()).split(" · ").at(-1), "T1 held → reviewing: no repair round");
});

test("T1362 (F-T1362-7): \"merge as it is\" moves to reviewing when no finding is open but the branch tip has no clean cycle", (t) => {
  const w = world(t);
  const { two } = w.hold();
  w.as("finding", "triage", "T1", two, "dismiss", "--reason", "the-owner-merges-as-it-is");
  assert.equal(w.merge(w.ask()).split(" · ").at(-1), "T1 held → reviewing: no repair round");
});

test("T1362 (F-T1362-11): \"merge as it is\" moves to verifying on one clean cycle, also when the merge needs two; the merge check still asks for the second", (t) => {
  const w = world(t);
  const { two, tip } = w.hold({ clean: true, cycles: 2 });
  w.as("finding", "triage", "T1", two, "dismiss", "--reason", "the-owner-merges-as-it-is");
  assert.equal(w.merge(w.ask()).split(" · ").at(-1), "T1 held → verifying: no repair round");
  assert.match(w.refused("merge-check", "7", "--sha", tip), /^T1 has 2 gaps on this SHA:\n- T1: 1 of 2 clean cycles on this SHA\./);
});

const G463 = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "g463-hold-question.json");

test("T1443 (G463 replay): the hold question of G463, whose answers were three kinds of one more round, is refused, and --option 1 alone does not record \"merge as it is\"", (t) => {
  const w = world(t);
  w.hold();
  const added = w.tried("gate", "add", "--message", G463, "T1", "--hold", "--recommend", "1");
  t.diagnostic(`gate add --hold with the G463 message: ${added}`);
  const gate = w.ask();
  const answered = w.tried("gate", "answer", gate, "--option", "1");
  t.diagnostic(`gate answer ${gate} --option 1: ${answered} · T1 is ${w.task().state}`);
  assert.match(added, /^refused: a hold question has three fixed answers: "merge as it is", "one more round", "keep held"\. .* The message's answers are "One more round: keep Node 20\.0\+", "One more round: raise the minimum Node", "One more round: undo the lazy load"\./);
  assert.match(answered, /^refused: G\d+ option 1 is "merge as it is": it moves T1 on to its merge with no repair round, so the answer names it too: --confirm "merge as it is"\./);
  assert.deepEqual([w.task().state, w.gate(gate).answer], ["held", ""], "nothing merges, and the gate keeps no answer");
  assert.equal(claude.read(w.dir, "gates").length, 1, "the G463 message opened no gate");
});

test("T1443: a hold question numbers its three answers in the order that the owner reads them, the pick first, so the owner's answer 1 is --option 1", (t) => {
  const w = world(t);
  w.hold();
  const rows = [["merge as it is", "The task moves on.", "none"], ["one more round (my pick)", "One more repair round.", "about 1 agent h (estimate)"], ["keep held", "Nothing moves.", "none"]];
  assert.match(w.refused("gate", "add", "--message", holdQuestion(rows, 1), "T1", "--hold", "--recommend", "2"), /^--recommend names "merge as it is", but the message's pick, its answer 1, is "one more round"/);
  const gate = w.as("gate", "add", "--message", holdQuestion(rows, 1), "T1", "--hold", "--recommend", "1").split(" ")[0];
  assert.deepEqual([w.gate(gate).options, w.gate(gate).recommendation], ["one more round|merge as it is|keep held", "one more round"]);
  assert.match(w.refused("gate", "answer", gate, "--option", "4"), /takes --option <n>, the number of one of its options \(1 to 3\)/, "no option 4");
  assert.match(w.refused("gate", "answer", gate, "--option", "1", "--confirm", "merge as it is"), /^--confirm "merge as it is" is not the answer that G\d+ would record: "one more round"/);
  assert.equal(w.answer(gate, 1), `${gate} answered · one more round`);
  assert.equal(w.task().state, "held");
});

test("T1443: a hold message that leaves out an answer, repeats one or adds another is refused", (t) => {
  const w = world(t);
  w.hold();
  const row = (answer) => [answer, "Next.", "none"];
  for (const rows of [[row("merge as it is"), row("one more round")], [row("merge as it is"), row("one more round"), row("one more round")], [row("merge as it is"), row("one more round"), row("keep held"), row("abandon")]])
    assert.match(w.refused("gate", "add", "--message", holdQuestion(rows), "T1", "--hold", "--recommend", "1"), /^a hold question has three fixed answers/);
  assert.equal(claude.read(w.dir, "gates").length, 0);
});
