import { gitEnv, gitRepo, tempDir } from "./test-env.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import * as claude from "../plugins/sage/skills/sage/sage.mjs";
import { HOLD_QUESTION, QUESTION, pageQuestion } from "./fixtures/question-message.mjs";
import { backedSage } from "./verdict-backing.mjs";

const SHA = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
const TABLES = ["tasks", "runs", "decisions"];

function world(t) {
  const base = tempDir("sage-state-walk-", t);
  const env = { ...process.env, HOME: join(base, "home"), SAGE_HOME: join(base, "sage"), CLAUDE_CONFIG_DIR: join(base, "claude"), CODEX_HOME: join(base, "codex"), SAGE_WORKTREES: join(base, "worktrees"), SAGE_TEST_PIDS: "{}", SAGE_TEST_MACHINE_ID: "test-machine" };
  const project = gitRepo(join(base, "project"));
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
  assert.match(w.refused("task", id, "set", "state=merged"), new RegExp(`^${id} walks building → merged and stops at verifying → verified: ${id} is not verified on a1b2c3d: [\\s\\S]*\\. Nothing changed\\.$`));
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
  assert.match(w.as("round", id), new RegExp(`^${id} held: 1 repair round did not make it clean`));
  const gate = w.as("gate", "add", "--message", HOLD_QUESTION, id, "--hold", "--recommend", "1").split(" ")[0];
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

test("T1417: a fix goes from task add to merged with one build run, one review run and its merge check", (t) => {
  const w = world(t);
  const framed = w.as("task", "add", "--name", tname(), "--title", "the checkout test fails", "--size", "fix", "--priority", "P1");
  assert.match(framed, /^T1 framed · fix · route build,code-review · P1/);
  assert.match(framed, /sage task T1 set fault="timing: board browser tests"/, "the line says how to record the fault");
  w.set("T1", "state=building", "branch=sage/t1-checkout");
  const build = w.as("run", "add", "T1", "--role", "implementer", "--branch", "sage/t1-checkout").split(" ")[0];
  const tip = w.branch("sage/t1-checkout");
  w.as("run", "done", build, "--status", "done", "--tokens", "1");
  w.set("T1", "state=reviewing", "pr=12");
  w.as("verdict", "T1", "--sha", tip, "--kind", "checks-pass", "--pr", "12");
  execFileSync("git", ["-C", w.project, "update-ref", "refs/remotes/origin/main", "main"]);
  const check = () => w.as("merge-check", "--sha", tip, "--pr", "12");
  assert.throws(check, /review-clean/, "no merge before the review");
  w.as("verdict", "T1", "--sha", tip, "--kind", "review-clean", "--pr", "12");
  assert.equal(check(), "T1 may merge: 1 clean cycle on this SHA");
  assert.match(w.set("T1", "state=merged"), /^T1 merged · fix /);
  assert.deepEqual(claude.read(w.dir, "runs").map((r) => r.role), ["implementer", "code-reviewer"]);
  assert.match(w.add("fix", "--risk", "auth"), /^T2$/);
  assert.equal(claude.read(w.dir, "tasks")[1].route, "build,code-review,security-review", "a risk flag still adds the security review");
});

test("T1417: a fix with no change ends concluded on its clean evidence review; with a pull request it does not, and no other build does", (t) => {
  const w = world(t);
  const id = w.add("fix");
  w.set(id, "state=building", `branch=sage/${id.toLowerCase()}`);
  const lead = w.as("run", "add", id, "--role", "lead").split(" ")[0];
  assert.match(w.refused("task", id, "set", "state=concluded"), /needs a clean evidence review as its latest verdict: sage verdict T1 --kind evidence-clean --run <R> --sha <the full SHA/);
  w.set(id, "state=reviewing");
  const review = w.as("run", "add", id, "--role", "evidence-review").split(" ")[0];
  const report = ["STATUS done", "RESULT CLEAN", "EVIDENCE the certificate ended at 09:00, and the call passes with a valid one", "FINDINGS none", "QUESTIONS none", "NOT VERIFIED none", `BRANCH main, head ${SHA}`].join("\n");
  claude.stopReport(w.project, { task: id, run: review, role: "evidence-review", text: report, record: true }, w.env);
  w.set(id, "pr=9");
  assert.match(w.refused("task", id, "set", "state=concluded"), /T1 has PR 9, so it ends at verified\..* clear it first with sage task T1 set pr=\. Nothing changed\.$/);
  w.set(id, "pr=");
  assert.match(w.refused("task", id, "set", "pr=44", "state=concluded"), /T1 has PR 44, so it ends at verified/);
  assert.match(w.refused("task", id, "set", "state=concluded", "pr=44"), /T1 ended at concluded, which takes no pull request/, "in either order");
  assert.match(w.set(id, "state=concluded"), /^T1 concluded · fix /);
  assert.match(w.refused("task", id, "set", "pr=45"), /T1 ended at concluded, which takes no pull request/, "also later");
  assert.match(w.as("run", "done", lead, "--status", "blocked", "--tokens", "1"), /^R1 blocked/, "the lead's run still ends after it");
  assert.deepEqual(claude.read(w.dir, "ledger").map((r) => [r.kind, r.run, r.sha]), [["evidence-clean", review, SHA]], "the logbook keeps who checked the evidence, and on which commit");

  const small = w.add("small");
  w.set(small, "state=reviewing");
  assert.match(w.refused("task", small, "set", "state=concluded"), /T2 has a build block, so it ends at verified/);
});

test("T1417: a fault that comes back within 60 days names the earlier task", (t) => {
  const w = world(t);
  const [a, b, c, d] = Array.from({ length: 4 }, () => w.add("fix"));
  assert.doesNotMatch(w.set(a, "fault=timing: board browser tests"), /came back/);
  assert.doesNotMatch(w.set(b, "fault=timing: checkout tests"), /came back/, "another place is another fault");
  assert.match(w.set(b, "fault=Timing:  board browser tests"), new RegExp(` · came back: ${a} had the same fault on \\d{4}-\\d\\d-\\d\\d`));
  for (const id of [a, b]) assert.doesNotMatch(w.set(id, "fault=timing: board browser tests"), /came back/, "the same fault again on one task says nothing new");
  assert.deepEqual(w.trail(b).at(-1), ["fault Timing:  board browser tests", `came back: ${a}`], "the trail keeps it");

  const file = join(w.dir, "decisions.tsv"), days = (n) => new Date(Date.now() - n * 24 * 3600 * 1000).toISOString();
  const age = (n) => writeFileSync(file, readFileSync(file, "utf8").split("\n").map((line) => (/\tfault /.test(line) ? line.replace(/^[^\t]+/, days(n)) : line)).join("\n"));
  age(61);
  assert.doesNotMatch(w.set(c, "fault=timing: board browser tests"), /came back/, "after 60 days it is a new fault");
  age(59);
  assert.match(w.set(d, "fault=timing:board browser tests"), new RegExp(`came back: ${c} `), "it names the latest task, and spaces do not count");
  w.set(d, "fault=none");
  assert.equal(claude.read(w.dir, "tasks").at(-1).fault ?? "", "");
});

test("T1417: a logbook with no fault column opens with no repair, and gets the column only with its first fault", (t) => {
  const w = world(t);
  const sizes = ["tiny", "small", "large", "investigate"], ids = sizes.map((size) => w.add(size));
  const header = () => readFileSync(join(w.dir, "tasks.tsv"), "utf8").split("\n")[0].split("\t");
  assert.equal(header().includes("fault"), false);
  assert.deepEqual(claude.read(w.dir, "tasks").map((r) => r.route), ["build", "build,code-review,qa", "design,pe,build,code-review,security-review,ux-review,qa", "investigate,evidence-review"], "the four other sizes keep their routes");
  w.set(ids[0], "state=briefed");
  assert.equal(header().includes("fault"), false, "a write keeps the older table");
  w.set(ids[1], "fault=input: the date field");
  assert.deepEqual(claude.read(w.dir, "tasks").map((r) => r.fault ?? ""), ["", "input: the date field", "", ""]);
});

const LARGE = "design,pe,build,code-review,security-review,ux-review,qa";
const onOrigin = (w) => execFileSync("git", ["-C", w.project, "update-ref", "refs/remotes/origin/main", "main"]);
const lineOf = (w, id) => claude.read(w.dir, "tasks").find((r) => r.id === id);

test("T813: a review step that joins a task in review counts from then on: the old clean cycle does not merge it, and its clean verdict does", (t) => {
  const w = world(t), id = w.add("small"), branch = `sage/${id.toLowerCase()}`, tip = w.branch(branch);
  onOrigin(w);
  const check = () => w.as("merge-check", "--sha", tip, "--pr", "12");
  w.set(id, `branch=${branch}`, "pr=12", "state=reviewing");
  w.verdicts(id, tip, "checks-pass", "review-clean", "qa-pass");
  assert.match(check(), /^T1 may merge: 1 clean cycle on this SHA/);
  w.set(id, "state=verifying");
  assert.equal(w.set(id, "add=ux-review", "--why", "the change shows a new line"), `${id} verifying · small · round 0 · route build,code-review,ux-review,qa · ${branch} · PR 12 · P2`);
  assert.deepEqual(w.trail(id).at(-1), ["added ux-review at verifying", "the change shows a new line"]);
  assert.throws(check, /T1: 0 of 1 clean cycles on this SHA; never recorded: ux-clean\./);
  assert.match(w.refused("task", id, "set", "state=verified"), /T1 is not verified on .*never recorded: ux-clean/);
  w.verdicts(id, tip, "ux-clean");
  assert.match(check(), /^T1 may merge: 1 clean cycle on this SHA/);
  w.set(id, "state=verified");
  assert.match(w.refused("task", id, "set", "add=security-review", "--why", "it reads a token"), /T1 is verified, so its checks are over\. Move it back first: sage task T1 set state=reviewing\. Then add the step: sage task T1 set add=security-review --why "<reason>"\. Nothing changed\.$/);
  w.set(id, "state=pr-ready");
  assert.match(w.refused("task", id, "set", "add=security-review", "--why", "it reads a token"), /T1 is pr-ready, so its checks are over/);
  assert.match(w.set(id, "state=reviewing", "add=security-review", "--why", "it reads a token"), /route build,code-review,security-review,ux-review,qa /);
});

test("T813: a task on the same pull request keeps its own route, so its added step holds the merge for both", (t) => {
  const w = world(t), a = w.add("small"), b = w.add("small"), branch = `sage/${a.toLowerCase()}`, tip = w.branch(branch);
  onOrigin(w);
  for (const id of [a, b]) {
    w.set(id, `branch=${branch}`, "pr=12", "state=reviewing");
    w.verdicts(id, tip, "checks-pass", "review-clean", "qa-pass");
  }
  assert.match(w.as("merge-check", "--sha", tip, "--pr", "12"), /may merge/);
  w.set(b, "add=ux-review", "--why", "a new screen");
  assert.throws(() => w.as("merge-check", "--sha", tip, "--pr", "12"), /T2: 0 of 1 clean cycles on this SHA; never recorded: ux-clean/);
});

test("T813: each review step joins in each state from framed to verifying, also while the task is held", (t) => {
  const w = world(t), states = ["framed", "briefed", "building", "held", "reviewing", "verifying"];
  for (const state of states) {
    const id = w.add("tiny");
    if (state === "held") w.set(id, "state=building");
    if (state !== "framed") w.set(id, ...(state === "verifying" ? ["state=reviewing"] : [`state=${state}`]));
    if (state === "verifying") w.set(id, "state=verifying");
    assert.match(w.set(id, "add=qa,code-review,security-review,ux-review,qa", "--why", "r"), new RegExp(`^${id} ${state} · tiny · .*route build,code-review,security-review,ux-review,qa `), state);
    assert.deepEqual(w.trail(id).at(-1), [`added qa,code-review,security-review,ux-review at ${state}`, "r"]);
  }
});

test("T813: design, pe and arena join only while the task is framed or briefed, by the rules of task add", (t) => {
  const w = world(t), tiny = w.add("tiny"), small = w.add("small");
  assert.match(w.set(tiny, "add=arena", "--why", "three ways to do it"), /route arena,build,code-review /, "an arena on a tiny task brings the code review, as in task add");
  assert.match(w.set(small, "add=design,pe", "--why", "it needs a design"), /route design,pe,build,code-review,qa /);
  assert.match(w.refused("task", small, "set", "state=briefed"), /T2's route has a design step/);
  const late = w.add("small");
  w.set(late, "state=briefed");
  assert.match(w.set(late, "add=pe", "--why", "r"), /^T3 briefed · .*route pe,build,code-review,qa /);
  w.set(late, "state=building");
  for (const step of ["design", "arena", "design,ux-review"]) assert.match(w.refused("task", late, "set", `add=${step}`, "--why", "r"), /joins a route only while the task is framed or briefed, and T3 is building\. .*sage task add\. Nothing changed\.$/, step);
});

test("T813: a design that joins at briefed holds the build until the owner approves it, or the chief skips it with a reason", (t) => {
  const w = world(t), [run, skip, both, back] = Array.from({ length: 4 }, () => w.add("small"));
  for (const id of [run, skip, both, back]) {
    w.set(id, "state=briefed");
    if (id !== both) w.set(id, "add=design,pe", "--why", "a screen");
  }
  assert.match(w.refused("task", run, "set", "state=building"), /^T1's route has a design step, and briefed → building skips it\. Give the reason: sage task T1 set state=building --why "<reason>", or run the design first: sage task T1 set state=designing --why "<reason>"\. Nothing changed\.$/);
  assert.match(w.refused("task", run, "set", "state=reviewing"), /T1 walks briefed → reviewing and stops at briefed → building/);
  w.set(run, "state=designing", "--why", "the design first");
  w.as("gate", "answer", w.design(run), "--option", "1");
  assert.match(w.set(run, "state=building"), /^T1 building/, "the owner approved the design");
  assert.match(w.as("task", skip, "set", "state=building", "--why", "the owner saw it"), /^T2 building .* · skipped the design step$/);
  assert.deepEqual(w.trail(skip).at(-1), ["skipped the design step", "the owner saw it"]);
  w.set(skip, "state=briefed", "--why", "again");
  assert.match(w.set(skip, "state=building"), /^T2 building/, "one skip is enough");
  assert.match(w.as("task", both, "set", "add=design", "state=building", "--why", "r"), / · skipped the design step$/);
  w.set(back, "state=framed", "--why", "r");
  assert.match(w.refused("task", back, "set", "state=briefed"), /framed → briefed skips it/);
  const early = w.add("small", "--add", "design", "--why", "r");
  w.set(early, "state=briefed", "--why", "r");
  assert.match(w.set(early, "state=building"), /^T5 building/, "a design from task add asks once, as before");
});

test("T813: add= refuses with the way forward, and changes nothing", (t) => {
  const w = world(t), id = w.add("small"), study = w.add("investigate"), gone = w.add("small");
  w.set(gone, "state=abandoned", "--why", "stopped");
  const no = (task, value, expected, ...why) => assert.match(w.refused("task", task, "set", `add=${value}`, ...why), expected, `${task} ${value}`);
  no(id, "ux-review", /an added step needs the reason: sage task T1 set add=ux-review --why "<reason>"\./);
  no(id, "ux-review", /an added step needs the reason/, "--why", " ");
  for (const odd of ["", ",", "colour", "build", "investigate", "evidence-review", "ux-review,colour"]) no(id, odd, /add= takes code-review, security-review, ux-review, qa, design, pe or arena, joined by a comma.*sage task add\. Nothing changed\.$/, "--why", "r");
  no(id, "qa", /T1's route has qa already: leave it out\. Its route: build,code-review,qa\./, "--why", "r");
  no(id, "qa,ux-review,code-review", /T1's route has qa and code-review already: leave them out\./, "--why", "r");
  no(gone, "ux-review", /T3 is abandoned, and an ended task takes no step: frame that work as its own task: sage task add\./, "--why", "r");
  no(study, "ux-review", /T2 is an investigation: it has no pull request/, "--why", "r");
  assert.match(w.refused("task", id, "set", "title=x", "--why", "r"), /--why gives the reason of an abandon, .* of an added step, of a larger size, or of a skip/);
  assert.match(w.refused("task", id, "set", "add=ux-review", "add=ux-review", "--why", "r"), /T1's route has ux-review already/);
});

test("T813: a larger size gives the route of task add, and keeps the risk flag's review and the added steps", (t) => {
  const w = world(t), route = (id) => lineOf(w, id).route;
  const tiny = w.add("tiny", "--risk", "data", "--add", "pe", "--why", "r"), fix = w.add("fix"), small = w.add("small"), arena = w.add("tiny", "--add", "arena", "--why", "r");
  assert.equal(w.set(tiny, "size=small", "--why", "two parts"), "T1 framed · small · round 0 · route pe,build,code-review,security-review,qa · P2");
  assert.deepEqual(w.trail(tiny).at(-1), ["size tiny → small", "two parts"]);
  w.set(tiny, "size=large", "--why", "three parts");
  assert.equal(route(tiny), LARGE);
  assert.match(w.set(fix, "size=small", "--why", "it needs QA"), /^T2 framed · small · .*route build,code-review,qa /);
  w.set(small, "size=large", "add=arena", "--why", "a new flow");
  assert.equal(route(small), `design,arena,${LARGE.slice(7)}`);
  assert.deepEqual(w.trail(small), [["size small → large", "a new flow"], ["added arena at framed", "a new flow"]]);
  w.set(arena, "size=small", "--why", "r");
  assert.equal(route(arena), "arena,build,code-review,qa");
  assert.match(w.refused("task", small, "set", "state=briefed"), /T3's route has a design step/);
});

test("T813: a task of kind ui or design that becomes large gets the arena, also when the same command sets the kind", (t) => {
  const w = world(t), framed = w.add("large", "--kind", "ui"), a = w.add("small", "--kind", "ui"), b = w.add("tiny"), c = w.add("small", "--kind", "ui", "--add", "arena", "--why", "r"), d = w.add("small", "--kind", "docs");
  assert.match(w.set(a, "size=large", "--why", "a new screen"), / · arena of 3 by default for a large ui task \(one designer instead: abandon T2, and frame it again with --no-arena "<reason>"\)$/);
  w.set(b, "size=large", "kind=design", "--why", "r");
  assert.doesNotMatch(w.set(c, "size=large", "--why", "r"), /by default/, "it has its arena already");
  w.set(d, "size=large", "--why", "r");
  assert.deepEqual([a, b, c, d].map((id) => lineOf(w, id).route === lineOf(w, framed).route), [true, true, true, false]);
  assert.deepEqual(w.trail(a), [["size small → large", "a new screen"], ...w.trail(framed)]);
});

test("T813: size= refuses with the way forward, and changes nothing", (t) => {
  const w = world(t), [tiny, small, fix, large, study, gone, busy] = ["tiny", "small", "fix", "large", "investigate", "small", "tiny"].map((size) => w.add(size));
  w.set(gone, "state=abandoned", "--why", "stopped");
  w.set(busy, "state=briefed");
  const no = (id, size, expected, why = "r") => assert.match(w.refused("task", id, "set", `size=${size}`, ...(why ? ["--why", why] : [])), expected, `${id} ${size}`);
  no(tiny, "small", /a larger size needs the reason: sage task T1 set size=small --why "<reason>"\./, "");
  no(tiny, "huge", /size is one of tiny, small, fix, large, investigate, not "huge"\./);
  no(tiny, "", /size is one of/);
  no(tiny, "tiny", /T1 is tiny, and a size only goes up: T1 can become small or large, not tiny/);
  no(tiny, "fix", /not fix/);
  no(small, "tiny", /T2 is small, and a size only goes up: T2 can become large, not tiny .*sage task add\. Nothing changed\.$/);
  no(small, "fix", /not fix/);
  no(fix, "tiny", /T3 can become small or large, not tiny/);
  for (const size of ["tiny", "small", "fix", "large"]) no(large, size, /T4 is large, and a size only goes up, and large is the largest: it stays large\./);
  no(small, "investigate", /no task changes to or from investigate: frame the investigation as its own task: sage task add --size investigate\./);
  no(study, "large", /T5 is an investigation, and no task changes to or from investigate: frame the build as its own task/);
  no(gone, "large", /T6 is abandoned, and an ended task keeps its size/);
  no(busy, "large", /T7 is briefed, and a size changes only while the task is framed\. .*sage task T7 set add=<step> --why "<reason>"\./);
});

test("T813: a dropped ux-review stays out when another step joins, and add= brings it back", (t) => {
  const w = world(t), id = w.add("large");
  w.set(id, "drop=ux-review", "--why", "no screen");
  assert.match(w.set(id, "add=arena", "--why", "r"), /route design,arena,pe,build,code-review,security-review,qa /);
  assert.match(w.set(id, "add=ux-review", "--why", "a screen after all"), /route design,arena,pe,build,code-review,security-review,ux-review,qa /);
});
