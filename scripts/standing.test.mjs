import { gitRepo, tempDir } from "./test-env.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ROOT } from "./build.mjs";
import * as claude from "../plugins/sage/skills/sage/sage.mjs";

function scratch(t) {
  const base = tempDir("sage-standing-", t);
  const env = { ...process.env, HOME: join(base, "home"), SAGE_HOME: join(base, "sage"), CLAUDE_CONFIG_DIR: join(base, "claude"), CODEX_HOME: join(base, "codex"), SAGE_SHARED_HOME: join(base, "shared"), SAGE_WORKTREES: join(base, "worktrees"), SAGE_TEST_PIDS: "{}" };
  const project = gitRepo(join(base, "project"));
  return { env, project };
}
const ORDERS = "# Standing orders\n\nIntro line.\n\n1. One.\n2. Two.\n   The rest of two.\n3. Three.\n\n## From another logbook\n\n4. Four.\n";
const day = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

function legacy(t) {
  const w = scratch(t);
  const run = (...args) => claude.sage([...args, "--project", w.project], w.env);
  run("init");
  writeFileSync(join(claude.storeDir(w.project, w.env), "standing.md"), ORDERS);
  return run;
}

test("a new logbook starts with an order 4 that lets the look check report each no, and both plugins carry the file that it names", (t) => {
  const w = scratch(t);
  claude.sage(["init", "--project", w.project], w.env);
  const order = claude.sage(["standing", "--project", w.project], w.env).match(/^4\. .*$/m)[0];
  assert.match(order, /only correctness, requirements and security problems, and no matter of taste\..*the look check .*reports each "no"/);
  const [file] = order.match(/core\/references\/[\w-]+\.md/);
  for (const plugin of ["sage", "sage-codex"]) assert.ok(existsSync(join(ROOT, "plugins", plugin, file)), `${plugin}: ${file}`);
});

test("a retired order leaves the agents' read and stays in standing --all with its reason, kept literally, and its date; its text is never deleted", (t) => {
  const run = legacy(t), before = day();
  assert.match(run("standing", "retire", "2", "--why", "replaced by order 4, not $1 or $& or $$ or $` or $'"), /^standing order 2 retired/);
  const today = [before, day()];
  const read = run("standing");
  assert.doesNotMatch(read, /Two|The rest of two/, "the order and its lines under it leave the agents' read");
  assert.match(read, /^1\. One\.$/m);
  assert.match(read, /^3\. Three\.$/m);
  assert.match(read, /^4\. Four\.$/m, "an order under a heading stays");
  assert.match(read, /Not shown: 1 retired \(sage standing --all prints every order\)\.$/);
  const all = run("standing", "--all");
  const mark = all.match(/^2\. \[retired (\S+): replaced by order 4, not \$1 or \$& or \$\$ or \$` or \$'\] Two\.$/m);
  assert.ok(mark, all);
  assert.ok(today.includes(mark[1]), `the mark has today's date: ${mark[1]}`);
  assert.match(all, /^ {3}The rest of two\.$/m);
});

test("numbers never change: a later add takes the next new number, and a retired number is not taken again", (t) => {
  const run = legacy(t);
  run("standing", "retire", "4", "--why", "done");
  assert.equal(run("standing", "add", "Five."), "standing order 5 added");
  const read = run("standing");
  assert.match(read, /^5\. Five\.$/m);
  assert.doesNotMatch(read, /^4\./m);
  assert.match(run("standing", "--all"), /^4\. \[retired \S+: done\] Four\.$/m);
});

test("retire and chief refuse a missing or a retired number, and retire needs a reason that is not empty after cleaning; nothing changes", (t) => {
  const run = legacy(t);
  run("standing", "retire", "1", "--why", "old");
  const was = run("standing", "--all");
  assert.throws(() => run("standing", "retire", "9", "--why", "x"), { message: "the standing orders have no order 9. Nothing changed." });
  assert.throws(() => run("standing", "chief", "9"), { message: "the standing orders have no order 9. Nothing changed." });
  assert.throws(() => run("standing", "retire", "1", "--why", "again"), { message: /^standing order 1 is retired already: \[retired \S+: old\]\. Nothing changed\.$/ });
  assert.throws(() => run("standing", "chief", "1"), { message: /^standing order 1 is retired already/ });
  for (const why of [[], ["--why", " "], ["--why", "\t \n"], ["--why", "​⁠"]]) assert.throws(() => run("standing", "retire", "3", ...why), /--why/, JSON.stringify(why));
  assert.throws(() => run("standing", "retire", "x", "--why", "y"), /takes one order number/);
  assert.equal(run("standing", "--all"), was);
});

const PARAGRAPHS = "# Standing orders\n\n1. One.\n2. Two.\n\n   Second paragraph of two.\n3. Three.\n\n   Second paragraph of three.\n\n## From another logbook\n\n4. Four.\n\nClosing note.\n5. Five.\n";

function shared(t, orders = ORDERS) {
  const w = scratch(t);
  claude.sage(["link", "--separate", "--project", w.project], w.env);
  writeFileSync(join(claude.storeDir(w.project, w.env), "standing.md"), orders);
  const chief = claude.chiefFor(w.project, "session-a", w.env);
  return {
    dir: claude.storeDir(w.project, w.env),
    chief: (...args) => claude.sage([...args, "--project", w.project, "--chief", chief], w.env),
    agent: (...args) => claude.sage([...args, "--project", w.project], w.env),
    lead: (...args) => claude.sage([...args, "--project", w.project, "--lead", "R1"], w.env),
  };
}

test("a chief-only order shows, marked, only in the chief's read; the chief's read hides retired orders", (t) => {
  const w = shared(t);
  assert.match(w.chief("standing", "chief", "3"), /^standing order 3 is for the chief only/);
  assert.match(w.chief("standing", "chief", "3"), /^standing order 3 is for the chief only already\. Nothing changed\.$/);
  w.chief("standing", "retire", "1", "--why", "old");
  const agents = w.agent("standing");
  assert.doesNotMatch(agents, /One|Three/);
  assert.match(agents, /^2\. Two\.$/m);
  assert.match(agents, /Not shown: 1 retired and 1 for the chief only/);
  const mine = w.chief("standing");
  assert.match(mine, /^3\. \[chief only\] Three\.$/m);
  assert.doesNotMatch(mine, /One/);
  assert.match(mine, /Not shown: 1 retired \(/);
  const all = w.agent("standing", "--all");
  assert.match(all, /^1\. \[retired \S+: old\] One\.$/m);
  assert.match(all, /^3\. \[chief only\] Three\.$/m);
});

test("T1482: an order added for some roles shows only in those roles' read, in a read with no role and in the chief's; an order for every agent shows in each read", (t) => {
  const w = shared(t);
  assert.equal(w.chief("standing", "add", "Ports for QA.", "--for", "qa,implementer"), "standing order 5 added for qa, implementer");
  assert.equal(w.chief("standing", "add", "Chief note.", "--for", "chief"), "standing order 6 added for chief");
  assert.match(w.agent("standing", "--all"), /^5\. \[for: qa, implementer\] Ports for QA\.\n6\. \[chief only\] Chief note\.$/m);
  const qa = w.agent("standing", "--role", "qa");
  assert.match(qa, /^5\. \[for: qa, implementer\] Ports for QA\.$/m);
  assert.match(qa, /^2\. Two\.$/m, "an order for every agent");
  assert.doesNotMatch(qa, /Chief note/);
  const lead = w.agent("standing", "--role", "lead");
  assert.doesNotMatch(lead, /Ports for QA|Chief note/);
  assert.match(lead, /^1\. One\.$/m);
  assert.match(lead, /Not shown: 1 for the chief only and 1 for other roles \(sage standing --all prints every order\)\.$/);
  assert.match(w.agent("standing"), /^5\. \[for: qa, implementer\] Ports for QA\.$/m, "a read with no role shows each role's orders");
  assert.match(w.chief("standing"), /^5\. \[for: qa, implementer\] Ports for QA\.\n6\. \[chief only\] Chief note\.$/m);
});

test("T1482: --for and --role take only the chief and the team's roles, and a refused add changes nothing", (t) => {
  const w = shared(t);
  const was = w.agent("standing", "--all");
  for (const roles of ["", "QA", "qa,owner", "../x"]) assert.throws(() => w.chief("standing", "add", "x", "--for", roles), /--for takes the roles that the order is for/, JSON.stringify(roles));
  assert.throws(() => w.agent("standing", "--role", "owner"), /--role takes one role/);
  assert.equal(w.agent("standing", "--all"), was);
});

test("T1586: config tests=mac puts one line first in each read of the standing orders, and tests=github clears it; with no key, the reads and the config line stay as before", (t) => {
  const w = shared(t), roles = ["chief", "lead", "implementer", "code-reviewer", "security-reviewer", "ux-reviewer", "qa", "pe", "designer", "arena-judge", "investigate", "evidence-review"];
  const reads = () => [w.agent("standing"), w.agent("standing", "--all"), w.chief("standing"), ...roles.map((role) => w.agent("standing", "--role", role))];
  const LINE = "This project's full tests run on the Mac, not on GitHub (the owner's setting). There, a saved full pass of the exact commit stands for CI.";
  assert.deepEqual(new Set(reads()), new Set([ORDERS.trimEnd()]), "no key: the orders as written");
  assert.equal(w.chief("config", "name=x"), "name=x archived=no start=normal", "no key: the config line as before");
  const [line, note] = w.chief("config", "tests=mac").split("\n");
  assert.equal(line, "name=x archived=no start=normal tests=mac");
  assert.match(note, /This changes nothing on GitHub by itself\. Only after the owner said so in this chat, .* off with gh workflow disable <workflow>\./);
  assert.deepEqual(new Set(reads()), new Set([`${LINE}\n\n${ORDERS.trimEnd()}`]));
  assert.throws(() => w.chief("config", "tests=cloud"), { message: 'tests is mac or github, not "cloud". Nothing changed.' });
  assert.throws(() => w.chief("config", "tests=github", "max_agents=2"), /^Error: "max_agents" is a key for all projects, and .* tests= are keys of one logbook/);
  writeFileSync(join(w.dir, "standing.md"), "");
  assert.deepEqual(new Set(reads()), new Set([LINE]), "also with no orders");
  assert.match(w.chief("config", "tests=github"), /^name=x archived=no start=normal\nFrom the next push or cycle, .* on with gh workflow enable <workflow>\./);
  assert.deepEqual(JSON.parse(readFileSync(join(w.dir, "config.json"), "utf8")), { name: "x" });
  assert.deepEqual(new Set(reads()), new Set([""]));
});

test("only a chief retires or marks: a command with no chief and a lead are refused, and nothing changes", (t) => {
  const w = shared(t);
  w.chief("task", "add", "--name", tname(), "--title", "a", "--size", "small", "--priority", "P2");
  w.chief("task", "T1", "set", "state=briefed");
  w.chief("run", "add", "T1", "--role", "lead");
  const was = w.agent("standing", "--all");
  for (const args of [["standing", "retire", "2", "--why", "x"], ["standing", "chief", "2"]]) {
    assert.throws(() => w.agent(...args), /a command with no chief only reads: add --chief/, args.join(" "));
    assert.throws(() => w.lead(...args), new RegExp(`"standing ${args[1]}" is not on a lead's list\\.`), args.join(" "));
  }
  assert.equal(w.agent("standing", "--all"), was);
});

test("a hidden order hides its indented paragraphs after a blank line; a heading, the next order and a plain paragraph still show", (t) => {
  const w = shared(t, PARAGRAPHS);
  w.chief("standing", "retire", "2", "--why", "old");
  w.chief("standing", "retire", "4", "--why", "old");
  w.chief("standing", "chief", "3");
  const agents = w.agent("standing");
  assert.doesNotMatch(agents, /Two|Three|Four|Second paragraph/, agents);
  for (const line of [/^1\. One\.$/m, /^## From another logbook$/m, /^Closing note\.$/m, /^5\. Five\.$/m]) assert.match(agents, line, agents);
  const mine = w.chief("standing");
  assert.match(mine, /^3\. \[chief only\] Three\.\n\n {3}Second paragraph of three\.$/m, mine);
  assert.doesNotMatch(mine, /Two|Four|Second paragraph of two/, mine);
  assert.match(mine, /^## From another logbook$/m);
});
