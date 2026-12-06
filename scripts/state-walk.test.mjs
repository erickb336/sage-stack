import "./test-env.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import * as claude from "../plugins/sage/skills/sage/sage.mjs";
import { QUESTION, pageQuestion } from "./fixtures/question-message.mjs";
import { backedSage } from "./verdict-backing.mjs";

const SHA = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
const TABLES = ["tasks", "runs", "decisions"];
const gitEnv = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };

function world(t) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "sage-state-walk-")));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const env = { ...process.env, HOME: join(base, "home"), SAGE_HOME: join(base, "sage"), CLAUDE_CONFIG_DIR: join(base, "claude"), CODEX_HOME: join(base, "codex"), SAGE_WORKTREES: join(base, "worktrees"), SAGE_TEST_PIDS: "{}", SAGE_TEST_MACHINE_ID: "test-machine" };
  const project = join(base, "project");
  mkdirSync(project);
  execFileSync("git", ["init", "-q", "-b", "main", project]);
  execFileSync("git", ["-C", project, "commit", "-q", "--allow-empty", "-m", "first"], { env: gitEnv });
  const as = backedSage(claude, project, env);
  const dir = as("init").replace(/^\S+ /, "");
  const files = () => TABLES.map((name) => (existsSync(join(dir, `${name}.tsv`)) ? readFileSync(join(dir, `${name}.tsv`)) : null));
  const refused = (...args) => {
    const before = files();
    let message;
    try { as(...args); } catch (error) { message = error.message; }
    assert.ok(message !== undefined, `no refusal: ${args.join(" ")}`);
    assert.deepEqual(files(), before, `a refusal changes nothing: ${args.join(" ")}`);
    assert.equal(message.split("Nothing changed.").length <= 2, true, `"Nothing changed." comes at most once: ${message}`);
    return message;
  };
  const add = (size, ...more) => as("task", "add", "--name", tname(), "--title", "t", "--size", size, "--priority", "P2", ...more).split(" ")[0];
  const set = (id, ...changes) => as("task", id, "set", ...changes);
  const state = (id) => claude.read(dir, "tasks").find((r) => r.id === id).state;
  const trail = (id) => claude.read(dir, "decisions").filter((d) => d.task === id && d.decision !== "task added").map((d) => [d.decision, d.why]);
  const ran = (id, role) => { const run = as("run", "add", id, "--role", role).split(" ")[0]; as("run", "done", run, "--status", "done", "--tokens", "1"); return run; };
  const finding = (id, summary) => as("finding", "add", id, "--source", "qa", "--severity", "medium", "--summary", summary, "--run", ran(id, "qa"), "--class", "other").split(" ")[0];
  const design = (id) => {
    const pages = as("pages", id);
    mkdirSync(join(pages, "designs", "final"), { recursive: true });
    writeFileSync(join(pages, "designs", "final", "index.html"), "<h1>SAMPLE design</h1>\n");
    return as("gate", "add", id, "--design", "designs/final", "--question", "Approve the design?", "--recommend", "1", "--message", pageQuestion(id, "designs/final/index.html")).split(" ")[0];
  };
  const branch = (name) => {
    execFileSync("git", ["-C", project, "switch", "-q", "-c", name]);
    writeFileSync(join(project, "app.mjs"), `export const branch = ${JSON.stringify(name)};\n`);
    execFileSync("git", ["-C", project, "add", "app.mjs"]);
    execFileSync("git", ["-C", project, "commit", "-q", "-m", name], { env: gitEnv });
    const tip = execFileSync("git", ["-C", project, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    execFileSync("git", ["-C", project, "switch", "-q", "main"]);
    return tip;
  };
  const verdicts = (id, sha, ...kinds) => { for (const kind of kinds) as("verdict", id, "--sha", sha, "--kind", kind, "--cycle", "1"); };
  return { env, project, dir, as, refused, add, set, state, trail, finding, design, branch, verdicts };
}

test("T1268 success: a small task walks framed → verified in one command with its branch and PR, on the clean cycle of the branch tip", (t) => {
  const w = world(t);
  const id = w.add("small"), branch = `sage/${id.toLowerCase()}`;
  const tip = w.branch(branch);
  w.verdicts(id, SHA, "checks-pass", "review-clean", "qa-pass");
  assert.match(w.refused("task", id, "set", `branch=${branch}`, "pr=12", "state=verified"), new RegExp(`stops at verifying → verified: ${id} is not verified on ${tip.slice(0, 7)}: `), "a clean cycle on another SHA does not count: the head is the branch tip");
  w.verdicts(id, tip, "checks-pass", "review-clean", "qa-pass");
  assert.equal(w.set(id, `branch=${branch}`, "pr=12", "state=verified"), `${id} verified · small · round 0 · route build,code-review,qa · ${branch} · PR 12 · P2 · walked framed → briefed → building → reviewing → verifying → verified`);
  assert.deepEqual(w.trail(id), [["PR none → 12", "task set"], ["walked framed → briefed → building → reviewing → verifying → verified", "task set"]], "the PR row of pr=, then one walk row");
});

test("T1268 success: the design charts' one-command walks reach merged and concluded", (t) => {
  const w = world(t);
  const tiny = w.add("tiny"), tinyBranch = `sage/${tiny.toLowerCase()}`;
  w.verdicts(tiny, w.branch(tinyBranch), "checks-pass");
  assert.equal(w.set(tiny, `branch=${tinyBranch}`, "pr=21", "state=merged"), `${tiny} merged · tiny · round 0 · route build · ${tinyBranch} · PR 21 · P2 · walked framed → briefed → building → reviewing → verifying → verified → merged`);
  assert.deepEqual(w.trail(tiny), [["PR none → 21", "task set"], ["walked framed → briefed → building → reviewing → verifying → verified → merged", "task set"], ["state merged", "task set"]], "tiny: framed → merged");

  const look = w.add("investigate");
  w.as("verdict", look, "--kind", "evidence-clean");
  assert.equal(w.set(look, "state=concluded"), `${look} concluded · investigate · round 0 · route investigate,evidence-review · P2 · walked framed → briefed → building → reviewing → verifying → concluded`);
  assert.deepEqual(w.trail(look), [["walked framed → briefed → building → reviewing → verifying → concluded", "task set"], ["state concluded", "task set"]], "investigation: framed → concluded");

  const large = w.add("large"), largeBranch = `sage/${large.toLowerCase()}`;
  w.set(large, "state=awaiting-you");
  w.as("gate", "answer", w.design(large), "--option", "1");
  assert.equal(w.state(large), "briefed", "the owner's approval moves it to briefed");
  const route = claude.read(w.dir, "tasks").find((r) => r.id === large).route;
  w.verdicts(large, w.branch(largeBranch), "checks-pass", "review-clean", "security-clean", "ux-clean", "qa-pass");
  const mark = w.trail(large).length;
  assert.equal(w.set(large, `branch=${largeBranch}`, "pr=34", "state=merged"), `${large} merged · large · round 0 · route ${route} · ${largeBranch} · PR 34 · P2 · walked briefed → building → reviewing → verifying → verified → merged`);
  assert.deepEqual(w.trail(large).slice(mark), [["PR none → 34", "task set"], ["walked briefed → building → reviewing → verifying → verified → merged", "task set"], ["state merged", "task set"]], "large: briefed → merged");
});

test("T1268 test 2 and an investigation: a walk runs the wait check at building, and passes building when only that check guards it", (t) => {
  const w = world(t);
  const first = w.add("small"), waiting = w.add("small", "--waits", first);
  w.set(waiting, "state=briefed");
  assert.match(w.refused("task", waiting, "set", "state=reviewing"), new RegExp(`^${waiting} walks briefed → reviewing and stops at briefed → building: ${waiting} waits for ${first} .*\\. Nothing changed\\.$`, "s"));
  assert.equal(w.state(waiting), "briefed");

  const look = w.add("investigate");
  w.set(look, "state=briefed");
  assert.equal(w.set(look, "state=reviewing"), `${look} reviewing · investigate · round 0 · route investigate,evidence-review · P2 · walked briefed → building → reviewing`);
  assert.deepEqual(w.trail(look), [["walked briefed → building → reviewing", "task set"]], "one decision row with the path");
  assert.equal(w.set(look, "state=verifying"), `${look} verifying · investigate · round 0 · route investigate,evidence-review · P2`, "a one-step move writes no row and shows no path, as before");
  assert.deepEqual(w.trail(look), [["walked briefed → building → reviewing", "task set"]]);
});

test("T1268 test 3: building → merged with no clean cycle refuses at verifying → verified, and passes with one", (t) => {
  const w = world(t);
  const id = w.add("tiny");
  w.set(id, "state=briefed");
  w.set(id, "state=building");
  w.as("verdict", id, "--sha", SHA, "--kind", "checks-fail");
  assert.match(w.refused("task", id, "set", "state=merged"), new RegExp(`^${id} walks building → merged and stops at verifying → verified: ${id} is not verified on a1b2c3d: .*\\. Nothing changed\\.$`));
  w.as("verdict", id, "--sha", "b".repeat(40), "--kind", "checks-pass");
  assert.match(w.set(id, "state=merged"), new RegExp(`^${id} merged · tiny · round 0 · route build · P2 · walked building → reviewing → verifying → verified → merged`));
  assert.deepEqual(w.trail(id), [["walked building → reviewing → verifying → verified → merged", "task set"], ["state merged", "task set"]], "the path row, and the ended state keeps its row");
});

test("T1268 test 4: a walk to merged on an arena candidate's branch refuses through the arena check of the verified step", (t) => {
  const w = world(t);
  const id = w.add("small");
  w.as("run", "add", id, "--role", "implementer", "--branch", `sage/${id.toLowerCase()}-a`, "--candidate", "1");
  w.as("run", "done", "R1", "--status", "done");
  w.as("run", "done", w.as("run", "add", id, "--role", "arena-judge", "--branch", `sage/${id.toLowerCase()}-judge`).split(" ")[0], "--status", "done");
  for (const k of ["checks-pass", "review-clean", "qa-pass"]) w.as("verdict", id, "--sha", SHA, "--kind", k, "--cycle", "1");
  w.set(id, "state=briefed", `branch=sage/${id.toLowerCase()}-a`);
  w.set(id, "state=building");
  assert.match(w.refused("task", id, "set", "state=merged"), new RegExp(`^${id} walks building → merged and stops at verifying → verified: ${id} would land sage/${id.toLowerCase()}-a, the branch of arena candidate 1 \\(R1\\), and a candidate's branch never merges\\. .*Nothing changed\\.$`));
  assert.match(w.refused("task", id, "set", "state=merged", `branch=sage/${id.toLowerCase()}-judge`, `branch=sage/${id.toLowerCase()}-a`), /stops at verifying → verified: .* would land /, "the arena check reads the branch after every change of the command");
  assert.match(w.set(id, "state=merged", `branch=sage/${id.toLowerCase()}-judge`), new RegExp(`^${id} merged `), "the judge's branch passes");
});

test("T1268 test 5: briefed → concluded with no clean evidence review refuses at verifying → concluded", (t) => {
  const w = world(t);
  const id = w.add("investigate");
  w.set(id, "state=briefed");
  assert.match(w.refused("task", id, "set", "state=concluded"), new RegExp(`^${id} walks briefed → concluded and stops at verifying → concluded: ${id} needs a clean evidence review as its latest verdict: sage verdict ${id} --kind evidence-clean --run <R>\\. Nothing changed\\.$`));
  w.as("verdict", id, "--kind", "evidence-clean");
  assert.match(w.set(id, "state=concluded"), new RegExp(`^${id} concluded .* · walked briefed → building → reviewing → verifying → concluded`));
  assert.match(w.refused("task", id, "set", "state=reviewing"), new RegExp(`^${id} is concluded, and an ended task does not move\\. Nothing changed\\.$`));
});

test("T1268 test 6: designing → briefed stops at the owner's design approval, and passes with it", (t) => {
  const w = world(t);
  const id = w.add("large");
  w.set(id, "state=designing");
  assert.match(w.refused("task", id, "set", "state=briefed"), new RegExp(`^${id} walks designing → briefed and stops at awaiting-you → briefed: ${id} moves from awaiting-you to briefed only on the owner's approval of its design\\. .*Nothing changed\\.$`));
  const gate = w.design(id);
  w.as("gate", "answer", gate, "--option", "1");
  assert.equal(w.state(id), "designing", "the answer moves only a task at awaiting-you");
  assert.match(w.set(id, "state=briefed"), new RegExp(`^${id} briefed · large .* · walked designing → awaiting-you → briefed$`));
});

test("T1268 choice 3 C: framed → briefed on a route with a design step needs --why and keeps it in one decision row", (t) => {
  const w = world(t);
  const id = w.add("large");
  assert.equal(w.refused("task", id, "set", "state=briefed"), `${id}'s route has a design step, and framed → briefed skips it. Give the reason: sage task ${id} set state=briefed --why "<reason>", or walk to the owner's design approval: sage task ${id} set state=awaiting-you. Nothing changed.`);
  assert.match(w.refused("task", id, "set", "state=building"), new RegExp(`^${id} walks framed → building and stops at framed → briefed: ${id}'s route has a design step, and framed → briefed skips it\\. Give the reason: sage task ${id} set state=building --why "<reason>", or walk .*awaiting-you\\. Nothing changed\\.$`));
  assert.match(w.as("task", id, "set", "state=briefed", "--why", "milestone breakdown approved"), new RegExp(`^${id} briefed · large .* · skipped the design step$`));
  assert.deepEqual(w.trail(id), [["skipped the design step", "milestone breakdown approved"]]);

  const walk = w.add("large");
  assert.match(w.as("task", walk, "set", "state=building", "--why", "breakdown approved"), / · walked framed → briefed → building · skipped the design step$/);
  assert.deepEqual(w.trail(walk), [["walked framed → briefed → building", "skipped the design step: breakdown approved"]], "one row with the path and the reason");

  const small = w.add("small");
  assert.match(w.set(small, "state=building"), / · walked framed → briefed → building$/, "a route with no design step needs no reason");
  assert.match(w.refused("task", small, "set", "state=reviewing", "--why", "no need"), /^--why gives the reason of an abandon, of a dropped step, of a move back .*, or of a skip of the design step/, "a plain walk takes no --why");
  assert.match(w.as("task", w.add("large"), "set", "state=awaiting-you"), / · walked framed → designing → awaiting-you$/, "the other way on: walk to the approval");
});

test("T1268 test 7: a back move needs --why unless it is a move of the table, never starts from a side state, never passes the design approval or an open design question, and ends live lead runs at briefed", (t) => {
  const w = world(t);
  const id = w.add("large");
  w.set(id, "state=designing");
  assert.equal(w.refused("task", id, "set", "state=framed"), `${id} moves back from designing to framed only with the reason: sage task ${id} set state=framed --why "<reason>". Nothing changed.`);
  assert.match(w.as("task", id, "set", "state=framed", "--why", "frame it as a milestone first"), new RegExp(`^${id} framed · large · round 0 · route design,pe,build,code-review,security-review,ux-review,qa · P2 · back from designing$`));
  assert.deepEqual(w.trail(id), [["back designing → framed", "frame it as a milestone first"]]);

  const asked = w.add("large");
  w.set(asked, "state=awaiting-you");
  const gate = w.design(asked);
  for (const to of ["framed", "designing"]) {
    assert.equal(w.refused("task", asked, "set", `state=${to}`, "--why", "split it"), `${asked} has an open design question ${gate}, so it cannot move back to ${to}: an answer to it would count for a later design. Close the question or wait for the owner's answer. To close it, ask the owner for New version, then record it: sage gate answer ${gate} --option 3. That moves ${asked} to designing. Nothing changed.`);
  }
  assert.match(w.refused("task", asked, "set", "state=designing"), /has an open design question/, "also the plain move of the table");
  w.as("gate", "answer", gate, "--option", "1");
  assert.equal(w.state(asked), "briefed");
  for (const to of ["framed", "designing", "awaiting-you"]) {
    assert.equal(w.refused("task", asked, "set", `state=${to}`, "--why", "redo"), `${asked} has the owner's approval of its design, so it does not move back before briefed. A new design is a new task: abandon this one with --why, then frame it again. Nothing changed.`);
  }

  const small = w.add("small");
  w.set(small, "state=building");
  const lead = w.as("run", "add", small, "--role", "lead").split(" ")[0];
  assert.match(w.as("task", small, "set", "state=briefed", "--why", "a new brief"), / · back from building$/);
  assert.equal(claude.read(w.dir, "runs").find((r) => r.id === lead).status, "blocked", "a back move to briefed ends the live lead run");
  assert.deepEqual(w.trail(small).slice(-2), [["back building → briefed", "a new brief"], [`${lead} blocked: ${small} went back to briefed`, "a re-plan: a new lead starts with the new brief"]]);

  w.set(small, "state=reviewing");
  w.set(small, "state=verifying");
  assert.match(w.set(small, "state=reviewing"), new RegExp(`^${small} reviewing `), "a back move of the table stays plain");
  w.set(small, "state=verifying");
  assert.match(w.refused("task", small, "set", "state=reviewing", "--why", "x"), /^--why gives the reason of an abandon/, "and takes no --why");

  assert.equal(w.refused("task", small, "set", "state=held", "--why", "x"), `${small} cannot go from verifying to held. Next: verified, concluded, reviewing`, "no back move into a side state");
  w.set(small, "state=building", "--why", "redo the build");
  w.set(small, "state=held");
  assert.equal(w.refused("task", small, "set", "state=framed", "--why", "x"), `${small} cannot go from held to framed. Next: building, briefed`, "no back move from a side state");
});

test("T1268 test 8: a round hold with approval= moves one step only, and a walk from held refuses", (t) => {
  const w = world(t);
  w.as("config", "max_rounds=1");
  const id = w.add("small");
  w.set(id, "state=reviewing");
  const fix = (summary) => w.as("finding", "triage", id, w.finding(id, summary), "fix");
  fix("one");
  w.as("round", id);
  w.as("finding", "close", id, `F-${id}-1`);
  w.set(id, "state=reviewing");
  fix("two");
  assert.match(w.as("round", id), new RegExp(`^${id} held: 1 repair rounds did not make it clean`));
  const gate = w.as("gate", "add", "--message", QUESTION, id, "--question", `${id} is held after 1 repair rounds (limit 1). What next?`, "--options", "merge as it is|one more round|keep held", "--recommend", "2").split(" ")[0];
  w.as("gate", "answer", gate, "--option", "2");
  assert.equal(w.refused("task", id, "set", "state=reviewing", `approval=${gate}`), `${id} needs one approval=<G> with a move from a round hold to building or briefed. Nothing changed.`);
  assert.equal(w.refused("task", id, "set", "state=reviewing"), `${id} needs one approval=<G> with a move from a round hold to building or briefed. Nothing changed.`);
  assert.equal(w.refused("task", id, "set", "state=held", `approval=${gate}`), `${id} needs one approval=<G> with a move from a round hold to building or briefed. Nothing changed.`, "test 9: the same state with approval= still refuses");
  assert.match(w.set(id, "state=building", `approval=${gate}`), new RegExp(`^${id} building · small .*P2$`), "one step, no path");
  assert.equal(w.state(id), "building");

  const other = w.add("small");
  w.set(other, "state=building");
  w.set(other, "state=held");
  assert.equal(w.refused("task", other, "set", "state=reviewing"), `${other} cannot go from held to reviewing. Next: building, briefed`, "a walk from held refuses");
});

test("T1268 test 9 and one state=: the same state writes nothing and succeeds; two state= refuse", (t) => {
  const w = world(t);
  const id = w.add("small");
  w.set(id, "state=building");
  const before = ["tasks", "runs", "decisions"].map((name) => readFileSync(join(w.dir, `${name}.tsv`), "utf8"));
  assert.equal(w.set(id, "state=building"), `${id} is building already. Nothing changed.`);
  assert.deepEqual(["tasks", "runs", "decisions"].map((name) => readFileSync(join(w.dir, `${name}.tsv`), "utf8")), before, "it writes nothing");
  assert.equal(w.refused("task", id, "set", "state=building", "approval=G1"), `${id} needs one approval=<G> with a move from a round hold to building or briefed. Nothing changed.`, "with approval= it still refuses");
  assert.match(w.set(id, "state=building", "pr=5"), new RegExp(`^${id} building · .* · PR 5`), "another change of the same command still writes");
  assert.equal(w.refused("task", id, "set", "state=reviewing", "state=verifying"), `${id} takes one state= in each command: name the state that it should reach, and the state tool walks the steps on the way. Nothing changed.`);
});

test("T1268 test 1: a refused walk writes none of the changes that it planned before the refusal", (t) => {
  const w = world(t);
  const id = w.add("tiny");
  w.set(id, "state=building");
  const message = w.refused("task", id, "set", "pr=7", "title=renamed", "state=merged");
  assert.match(message, new RegExp(`^${id} walks building → merged and stops at verifying → verified: ${id} has no verdicts yet\\. Nothing changed\\.$`));
  assert.equal(claude.read(w.dir, "tasks").find((r) => r.id === id).pr, "", "the pr= before the refused step is not kept");
});
