import { homeEnv, tempDir } from "./test-env.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs, { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import * as claude from "../plugins/sage/skills/sage/sage.mjs";
import { tool as codex } from "../plugins/sage-codex/skills/sage/sage.mjs";
import { readBoardSources } from "../plugins/sage/core/board-reader.mjs";
import { buildBoardModel } from "../plugins/sage/core/board-model.mjs";
import { boardOverview } from "../plugins/sage/core/board-overview.mjs";
import { renderBoardText } from "../plugins/sage/core/board-render.mjs";
import { pickupsOf } from "../plugins/sage/core/pickup.mjs";
import { boardChiefs } from "../plugins/sage/core/chief-live.mjs";
import { pickupLine, sessionRow } from "../plugins/sage/core/state-words.mjs";
import { backed, reportFor } from "./verdict-backing.mjs";
import { HOLD_QUESTION, QUESTION } from "./fixtures/question-message.mjs";
import { fixtureHead as SHA, installMergeHead } from "./fixtures/merge-head.mjs";

const ADD = ["--size", "small", "--priority", "P2"], HOUR = 3_600_000, STARTED = Date.parse("2026-11-17T08:00:00.000Z");
const LAUNCHER = [fileURLToPath(new URL("../plugins/sage/hooks/launcher.mjs", import.meta.url)), "sage-hook.mjs"];

function world(t, pids = {}) {
  const base = tempDir("sage-pickup-", t);
  const env = homeEnv(base, { SAGE_WORKTREES: join(base, "worktrees"), SAGE_TEST_PIDS: JSON.stringify(pids), SAGE_TEST_BOOT: String(STARTED - HOUR) });
  const project = join(base, "project");
  mkdirSync(project);
  const head = installMergeHead(project);
  execFileSync("git", ["-C", project, "update-ref", "refs/heads/main", head]);
  claude.sage(["link", "--separate", "--project", project], env);
  const dir = claude.storeDir(project, env);
  const chief = (tool, native) => tool.chiefFor(project, native, env);
  const as = (tool, id) => (...args) => tool.sage([...args, "--project", project, "--chief", id], env);
  const rows = (table) => claude.read(dir, table);
  const record = (id, { ago = 0, ended, pid = 100, confirmed = true, autopilot = false } = {}) => writeFileSync(join(dir, "live", `${id}.json`), JSON.stringify({
    provider: "claude", checkout: project, sageMode: true, autopilot, at: new Date(Date.now() - ago).toISOString(), pid, pidStart: STARTED, machine: "test-machine", boot: STARTED - HOUR, seen: STARTED, confirmed,
    ...(ended ? { ended: { at: new Date(Date.now() - ago).toISOString(), reason: ended } } : {}) }));
  const set = (table, id, cells) => {
    const file = join(dir, `${table}.tsv`), [head, ...lines] = readFileSync(file, "utf8").split("\n"), cols = head.split("\t");
    const all = [...new Set([...cols, ...Object.keys(cells)])];
    writeFileSync(file, [all.join("\t"), ...lines.map((l) => (l ? all.map((c, k) => (l.split("\t")[0] === id && Object.hasOwn(cells, c) ? cells[c] : l.split("\t")[k] ?? "")).join("\t") : l))].join("\n"));
  };
  mkdirSync(join(dir, "live"), { recursive: true });
  return { base, env, project, dir, chief, as, rows, record, set };
}
const row = (w, table, id) => w.rows(table).find((r) => r.id === id);

const MIN = 60_000, T0 = Math.floor(Date.now() / MIN) * MIN, clock = (minutes) => new Date(T0 + minutes * MIN).toISOString().slice(11, 16);
const at = (t, minutes) => (minutes ? t.mock.timers.setTime(T0 + minutes * MIN) : t.mock.timers.enable({ apis: ["Date"], now: T0 }));
const bytes = (dir) => Object.fromEntries(readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name)).sort().map((file) => [file, readFileSync(file).toString("base64")]));
const refused = (w, call, words) => { const before = bytes(w.dir); assert.throws(call, words); assert.deepEqual(bytes(w.dir), before, "a refused take changes nothing"); };
function two(t, other = codex, live = true) {
  const w = world(t, { 100: STARTED }), c1 = w.as(claude, w.chief(claude, "s-a")), c2 = w.as(other, w.chief(other, "s-b"));
  const alive = (...ids) => { for (const id of ids) w.record(id); };
  if (live) alive("C1", "C2");
  return { ...w, w, c1, c2, alive, add: (cli, title, ...more) => cli("task", "add", "--name", tname(), "--title", title, "--size", "small", ...(more.length ? more : ["--priority", "P2"])) };
}
const ran = (minutes) => new Date(T0 + minutes * MIN).toISOString().slice(0, 19) + "Z";
const stopped = { ago: HOUR, ended: "prompt_input_exit" };
const WORDS = (id) => `The owner's words on ${id} before this take still hold, and a later word counts before an earlier one. Read them before you go on:`;
const NOTES = (id) => `Read sage log ${id} too: it has each decision in full, and the notes of the other sessions.`, FRESH = "It comes from Claude, so it needs one fresh cycle of reviews and QA before it merges.";

test("T1581 test 1: each row of the held table refuses the take with who, why and when, and the task is free after the row ends", (t) => {
  at(t, 0);
  const s = two(t), { w, c1, c2 } = s;
  for (const title of ["an agent works", "a question waits", "for the other side", "verified", "moved just now"]) s.add(c1, title);
  c1("run", "add", "T1", "--role", "code-reviewer");
  c1("gate", "add", "T2", "--question", "Ship it?", "--options", "yes|no", "--recommend", "yes", "--message", QUESTION);
  c1("task", "T3", "set", "offer=claude");
  w.set("tasks", "T4", { state: "verified" });
  assert.match(c1("task", "T3"), / · only for Claude/, "sage task shows the mark");
  at(t, 29);
  s.alive("C1", "C2");
  refused(w, () => c2("pickup", "T5"), new RegExp("T5 belongs to chief C1 \\(claude\\), not to C2\\. Nothing changed\\. T5 \"[^\"]+\" \\(not started\\) is not free: its last change was at " + clock(0) + " UTC, so it is free at " + clock(30) + " UTC at the earliest\\. When the owner says in your chat to take it now: sage pickup T5 --why \"<the owner's words>\"\\. To pass on the owner's words: sage log T5 \"<the words>\" --why \"<reason>\"\\.$"));
  at(t, 40);
  s.alive("C1", "C2");
  refused(w, () => c2("pickup", "T1"), /R1 \(code-reviewer\) works on it, and it is free 30 minutes after that run ends/);
  refused(w, () => c2("pickup", "T2"), /it waits for the owner's answer to G1/);
  refused(w, () => c2("pickup", "T3"), /the owner gave it to Claude/);
  refused(w, () => c2("pickup", "T4"), /it waits for the owner's merge, because autopilot is off in its session/);
  assert.match(c2("pickup", "T5"), /^T5 taken by C2 \(codex\) from C1 \(claude\)\.\nT5 /, "30 minutes after its last change");
  w.set("runs", "R1", { status: "done", ended: ran(40) });
  claude.sage(["gate", "answer", "G1", "--option", "1", "--project", w.project], w.env);
  c1("task", "T3", "set", "offer=none");
  w.record("C1", { autopilot: true });
  c2("pickup", "T4");
  refused(w, () => c2("pickup", "T1"), new RegExp("free at " + clock(70)));
  c2("log", "T2", "a note of another session", "--why", "it does not own the task");
  assert.deepEqual([w.rows("decisions").at(-1).by, row(w, "tasks", "T2").chief], ["C2", "C1"], "a note of another session names it, and it is no change of the task");
  at(t, 70);
  s.alive("C1", "C2");
  for (const id of ["T1", "T2", "T3"]) c2("pickup", id);
  assert.deepEqual(w.rows("tasks").map((r) => r.chief), ["C2", "C2", "C2", "C2", "C2"]);
  assert.throws(() => c1("task", "T1", "set", "offer=both"), /T1 is free|belongs to chief C2/);
  assert.throws(() => c2("task", "T1", "set", "offer=both"), /claude or codex; none clears it/);
});

test("T1581 test 1, stopped session: its agents, its questions and the 30 minutes do not keep a task; the owner's mark and an owner's merge do", (t) => {
  at(t, 0);
  const s = two(t), { w, c1, c2 } = s;
  for (const title of ["a", "b", "c"]) s.add(c1, title);
  c1("run", "add", "T1", "--role", "code-reviewer");
  c1("gate", "add", "T1", "--question", "Ship it?", "--options", "yes|no", "--recommend", "yes", "--message", QUESTION);
  c1("task", "T2", "set", "offer=claude");
  w.set("tasks", "T3", { state: "pr-ready" });
  w.record("C1", stopped);
  c2("log", "-", "a note", "--why", "a write, so that the agents of the stopped session end first");
  refused(w, () => c2("pickup", "T2"), /is not free: the owner gave it to Claude\. When/);
  refused(w, () => c2("pickup", "T3"), /is not free: it waits for the owner's merge, because autopilot is off in its session\. When/);
  assert.match(c2("pickup", "T1"), /^T1 taken by C2 \(codex\) from C1 \(claude\)[^\n]*; G1 came with it, open\./);
  assert.deepEqual([row(w, "runs", "R1").status, row(w, "gates", "G1").chief, row(w, "tasks", "T1").chief], ["failed", "C2", "C2"]);
  w.record("C1", { ...stopped, autopilot: true });
  assert.match(c2("pickup", "T3"), /^T3 taken by C2/, "its session merged by itself, so the next one may");
});

test("T1581 test 2: two takes at once from Claude and Codex: one wins, and the other names it", async (t) => {
  const s = two(t), { w, c1 } = s;
  w.chief(claude, "s-c");
  s.add(c1, "a");
  w.record("C1", stopped);
  s.alive("C2", "C3");
  const take = (plugin, chief) => new Promise((done) => {
    const child = spawn(process.execPath, [fileURLToPath(new URL("../plugins/" + plugin + "/skills/sage/sage.mjs", import.meta.url)), "pickup", "T1", "--chief", chief, "--project", w.project], { env: { ...w.env, NODE_TEST_CONTEXT: "child" } });
    let text = "";
    for (const out of [child.stdout, child.stderr]) out.on("data", (part) => { text += part; });
    child.on("close", (code) => done({ code, text, chief }));
  });
  const both = await Promise.all([take("sage", "C3"), take("sage-codex", "C2")]), won = both.find((r) => !r.code), lost = both.find((r) => r.code);
  assert.ok(won && lost, JSON.stringify(both));
  assert.match(won.text, new RegExp("^T1 taken by " + won.chief));
  assert.match(lost.text, new RegExp("T1 belongs to chief " + won.chief + " \\((?:claude|codex)\\), not to " + lost.chief));
  assert.equal(row(w, "tasks", "T1").chief, won.chief);
  assert.equal(w.rows("decisions").filter((d) => d.why === "pick-up").length, 1);
});

test("T1581 test 3: after a take, the session before cannot write, push or merge", (t) => {
  at(t, 0);
  const s = two(t, claude), { w, c1, c2 } = s;
  s.add(c1, "a");
  for (const kind of ["checks-pass", "review-clean", "qa-pass"]) c1(...backed(["verdict", "T1", "--sha", SHA, "--kind", kind, "--pr", "41"], { cli: c1, keep: (fields) => claude.keepReport(w.project, fields, w.env) }));
  c1("task", "T1", "set", "branch=sage/t1-a");
  const merge = (chief) => claude.sage(["merge-check", "--sha", SHA, "--pr", "41", "--project", w.project, "--chief", chief], w.env), push = (native) => claude.branchBar(w.project, "sage/t1-a", native, w.env);
  assert.deepEqual([merge("C1"), push("s-a")], ["T1 may merge: 1 clean cycle on this SHA", ""], "before the take");
  at(t, 30);
  s.alive("C1", "C2");
  c2("pickup", "T1");
  for (const call of [() => c1("task", "T1", "set", "priority=P1"), () => c1("run", "add", "T1", "--role", "qa"), () => merge("C1")]) assert.throws(call, /T1 belongs to chief C2 \(claude\), not to C1/);
  assert.match(push("s-a"), /only its owning chief pushes it\. T1 belongs to chief C2 \(claude\), not to C1/);
  assert.deepEqual([merge("C2"), push("s-b")], ["T1 may merge: 1 clean cycle on this SHA", ""], "the session that took it does all three");
});

test("T1581 test 4: the owner's words take a task whose agents work, and end those runs as failed; with no words nothing changes", (t) => {
  at(t, 0);
  const s = two(t), { w, c1, c2 } = s;
  s.add(c1, "a");
  c1("run", "add", "T1", "--role", "code-reviewer");
  c1("run", "add", "T1", "--role", "qa");
  w.set("runs", "R2", { status: "queued" });
  refused(w, () => c2("pickup", "T1"), /R1 \(code-reviewer\) and R2 \(qa, waits for a place\) work on it/);
  assert.match(c2("pickup", "T1", "--why", "take T1 now, the other one hangs"), /^T1 taken by C2 \(codex\) from C1 \(claude\); R1, R2 ended as failed; the owner said: take T1 now, the other one hangs\.\n/);
  for (const id of ["R1", "R2"]) assert.deepEqual([row(w, "runs", id).status, row(w, "runs", id).failure, row(w, "runs", id).chief], ["failed", "ended when the owner gave T1 to C2", "C1"], "F-T1581-17: a queued run of a live session ends too, so only one session starts an agent for the task");
  assert.deepEqual(claude.queueOf(w.project, w.env).queued, []);
  const { said, ...moved } = JSON.parse(w.rows("decisions").at(-1).handover);
  assert.deepEqual(moved, { from: "C1", to: "C2", fromProvider: "claude", toProvider: "codex", reason: "free", since: "", tasks: ["T1"], lost: ["R1", "R2"], queued: [], gates: [] }, "the typed row");
  assert.match(c2("pickup", "T1"), /is yours already/);
});

for (const [name, other] of [["Codex", codex], ["Claude", claude]]) {
  test(`F-T1581-17: ${name}: a queued run of a stopped session comes with the task, also on the owner's words`, (t) => {
    const s = two(t, other), { w, c1, c2 } = s;
    for (const [cli, title] of [[c1, "a"], [c1, "b"], [c2, "c"]]) s.add(cli, title);
    c1("config", "max_agents=1");
    for (const [cli, task] of [[c2, "T3"], [c1, "T1"], [c1, "T2"]]) cli("run", "add", task, "--role", "qa");
    w.record("C1", stopped);
    assert.match(c2("pickup", "T1"), /^T1 taken by C2 [^\n]*; R2 came with it, queued\.\n/);
    assert.match(c2("pickup", "T2", "--why", "take T2"), /^T2 taken by C2 [^\n]*; R3 came with it, queued; the owner said: take T2\.\n/);
    assert.deepEqual(w.rows("runs").map((r) => [r.status, r.chief]), [["running", "C2"], ["queued", "C2"], ["queued", "C2"]]);
  });

  test(`F-T1581-10, F-T1581-19: ${name}: a task on hold is not free while the owner or a live session keeps it so; the list, the refusals and the merge check say who and what moves it on`, (t) => {
    at(t, 0);
    const s = two(t, other), { w, c1, c2 } = s, OWNER = "the owner keeps it on hold (G1: keep held), so it waits for the owner's word", LIVE = "C1 keeps it on hold, so it waits for C1 or for the owner's word";
    for (const title of ["kept by the owner", "put on hold by its session", "its hold question is not asked yet"]) s.add(c1, title);
    s.add(c1, "urgent", "--priority", "P0");
    w.set("tasks", "T1", { state: "held", hold: "round", round: "3", pr: "41" });
    w.set("tasks", "T3", { state: "held", hold: "round", round: "3" });
    c1("task", "T2", "set", "state=building");
    c1("task", "T2", "set", "state=held");
    const ask = () => c1("gate", "add", "T1", "--hold", "--recommend", "1", "--message", HOLD_QUESTION), answer = (gate, n, ...via) => claude.sage(["gate", "answer", gate, "--option", n, ...via, "--project", w.project], w.env);
    ask();
    answer("G1", "3", "--via", "board");
    const free = (text) => [...text.matchAll(/^\d+\. (T\d+)/gm)].map((m) => m[1]), refusal = (id, why) => new RegExp(`^Error: ${id} belongs to chief C1 \\(claude\\), not to C2\\. Nothing changed\\. ${id} "[^"]+" \\(held by the chief\\) is not free: ${why.replace(/[()]/g, "\\$&")}\\. When the owner says in your chat to take it now: sage pickup ${id} --why`);
    at(t, 60);
    s.alive("C1", "C2");
    refused(w, () => c2("pickup", "T1"), refusal("T1", OWNER));
    claude.pickupAnswers(w.project, "s-a", w.env);
    assert.equal(row(w, "gates", "G1").answer, "keep held");
    at(t, 120);
    s.alive("C1", "C2");
    const list = c2("pickup");
    assert.deepEqual(free(list), ["T4"], list);
    for (const [id, why] of [["T1", OWNER], ["T2", LIVE], ["T3", LIVE]]) {
      assert.ok(list.split("\nNot free yet:\n")[1].split("\n").some((line) => line.startsWith(`- ${id} "`) && line.endsWith(` · last with C1 (claude) · ${why}`)), list);
      refused(w, () => c2("pickup", id), refusal(id, why));
      refused(w, () => c2("task", id, "set", "state=building"), refusal(id, why));
    }
    assert.throws(() => c2("merge-check", "--sha", SHA, "--pr", "41"), (e) => e.message.includes(`is not free: ${OWNER}.`));
    w.record("C1", { ...stopped, ago: 2 * HOUR });
    assert.deepEqual(free(c2("pickup")), ["T2", "T3", "T4"], "their session stopped, so the next session asks the owner");
    refused(w, () => c2("pickup", "T1"), refusal("T1", OWNER));
    assert.match(c2("pickup", "T3"), /^T3 taken by C2 /);
    s.alive("C1");
    ask();
    answer("G2", "2");
    w.record("C1", stopped);
    assert.deepEqual(free(c2("pickup")).sort(), ["T1", "T2", "T4"], "the owner's newer answer, one more round, ends the older keep held");
    w.set("gates", "G2", { answer: "keep held" });
    refused(w, () => c2("pickup", "T1"), /the owner keeps it on hold \(G2: keep held\)/);
    assert.match(c2("pickup", "T1", "--why", "take T1 now"), /^T1 taken by C2 [^\n]*; the owner said: take T1 now\.\n/);
  });

  test(`F-T1581-18: ${name}: a board answer on a task of a stopped session reaches the next session at once, and names the task to take`, (t) => {
    for (const [state, priority] of [["framed", "P2"], ["verified", "P1"], ["building", "P2"]]) {
      const s = two(t, other), { w, c1, c2 } = s, board = () => claude.sage(["gate", "answer", "G1", "--option", "1", "--via", "board", "--project", w.project], w.env), picked = () => other.pickupAnswers(w.project, "s-b", w.env);
      s.add(c1, state, "--priority", priority);
      w.set("tasks", "T1", { state });
      c1("gate", "add", "T1", "--question", "Ship it?", "--options", "yes|no", "--recommend", "yes", "--message", QUESTION);
      assert.match(board(), /It acts when C1 \(claude\) picks it up at its next step/);
      assert.deepEqual(picked(), [], "a live session picks up its own answers");
      claude.sage(["gate", "undo", "G1", "--project", w.project], w.env);
      w.record("C1", stopped);
      assert.deepEqual(picked(), [], "an open question of a stopped session waits for the owner");
      const said = board(), lines = picked();
      assert.equal(lines.length, 1, state);
      assert.match(said, /It acts when the next chief of this logbook picks it up/);
      assert.match(lines[0], /^G1 \(T1\): the owner answered "yes" on the board at [^\n]*: G1 answered · yes · T1 was with C1, whose session stopped: to go on with it, run sage pickup T1$/);
      assert.deepEqual([row(w, "gates", "G1").answer, JSON.parse(row(w, "gates", "G1").picked).chief, row(w, "tasks", "T1").chief], ["yes", "C2", "C1"]);
      assert.deepEqual(picked(), [], "one session applies it, once");
      assert.match(c2("pickup", "T1", ...(state === "verified" ? ["--why", "yes"] : [])), /^T1 taken by C2 /);
    }
  });

  test(`F-T1581-32: ${name}: a take prints each answered question of the task with the owner's answer, and no such line when there is none`, (t) => {
    at(t, 0);
    const s = two(t, other), { w, c1, c2 } = s, long = "w".repeat(1000);
    const ask = (id, question) => c1("gate", "add", id, "--question", question, "--options", "yes, merge it|no, wait for Friday", "--recommend", "1", "--message", QUESTION);
    const answer = (gate, ...how) => claude.sage(["gate", "answer", gate, ...how, "--project", w.project], w.env);
    for (const title of ["has answers", "has no question", "has an open question"]) s.add(c1, title);
    w.set("tasks", "T1", { state: "verified" });
    ask("T1", "This changes the prices page. Merge it now?");
    ask("T1", "Which words?");
    ask("T3", "Ship it?");
    answer("G1", "--option", "2");
    answer("G2", "--other-hex", Buffer.from(long).toString("hex"), "--via", "board");
    claude.pickupAnswers(w.project, "s-a", w.env);
    w.set("gates", "G2", { question: "Which \u001b[2Jwords?" + "q".repeat(3000) });
    at(t, 30);
    s.alive("C2");
    w.record("C1", { autopilot: true });
    const when = ran(0), lines = c2("pickup", "T1").split("\n");
    assert.deepEqual(lines.slice(2, 4), [WORDS("T1"), `- G1: the owner answered "no, wait for Friday" from the chat at ${when}, to "This changes the prices page. Merge it now?"`]);
    assert.ok(lines[4].startsWith(`- G2: the owner answered "other: ${long}" from the board at ${when}, to "Which \\x1b[2Jwords?qqq`), "the owner's words are whole, and a control character is shown, not sent");
    assert.deepEqual([[...lines[4]].length, lines[4].endsWith("q…")], [2001, true], "a long question is cut");
    assert.equal(lines[5], NOTES("T1"));
    assert.equal(lines.length, 6 + (other === codex), "Codex: the line about the fresh cycle");
    for (const [id, ...why] of [["T2"], ["T3", "--why", "take it"]]) assert.deepEqual(c2("pickup", id, ...why).split("\n").slice(2, 4), [NOTES(id), ...(other === codex ? [FRESH] : [])], `${id}: no word of the owner before this take, no line`);
  });

  test(`F-T1581-46: ${name}: a take prints the owner's request, answers and words of earlier takes in one list, in the order that the owner said them`, (t) => {
    at(t, 0);
    const s = two(t, other), { w, c1, c2 } = s, c3 = w.as(claude, w.chief(claude, "s-c")), WAIT = "take it, but do not merge it before Friday", long = "w".repeat(3000);
    const ask = (cli, id) => cli("gate", "add", id, "--question", "Merge it when it is clean?", "--options", "yes, merge it|no", "--recommend", "1", "--message", QUESTION);
    const answer = (gate, via) => claude.sage(["gate", "answer", gate, "--option", "1", "--via", via, "--project", w.project], w.env);
    const list = (id) => { const lines = c2("pickup", id).split("\n"); return lines.slice(2, lines.indexOf(NOTES(id))); };
    for (const title of ["has an old yes", "has no question", "has long words"]) s.add(c1, title);
    c1("task", "T1", "set", "request=change the prices page");
    for (const id of ["T1", "T2", "T3"]) w.set("tasks", id, { state: "verified" });
    ask(c1, "T1");
    answer("G1", "board");
    at(t, 1);
    for (const [id, words] of [["T1", WAIT], ["T2", WAIT], ["T3", long]]) c3("pickup", id, "--why", words);
    at(t, 2);
    claude.pickupAnswers(w.project, "s-c", w.env);
    at(t, 40);
    s.alive("C2");
    w.record("C3", { autopilot: true });
    const request = `- The request: "change the prices page"`, yes = (gate, minutes, via) => `- ${gate}: the owner answered "yes, merge it" from ${via} at ${ran(minutes)}, to "Merge it when it is clean?"`, wait = `- The owner said "${WAIT}" in the chat of C3 at ${ran(1)}`;
    assert.deepEqual(list("T1"), [WORDS("T1"), request, yes("G1", 0, "the board"), wait], "the later word is under the older yes, also when a session picked that yes up later");
    assert.deepEqual(list("T2"), [WORDS("T2"), wait], "with no question at all");
    const cut = list("T3")[1];
    assert.deepEqual([[...cut].length, cut.endsWith("w…"), c2("log", "T3").includes(long)], [2001, true, true], "long words are cut, and the trail that the next line names has them in full");
    ask(c2, "T1");
    answer("G2", "chat");
    at(t, 80);
    s.alive("C3");
    w.record("C2", { autopilot: true });
    assert.deepEqual(c3("pickup", "T1").split("\n").slice(3, 7), [request, yes("G1", 0, "the board"), wait, yes("G2", 40, "the chat")], "a later answer is under the words of the take");
  });

  test(`F-T1581-46: ${name}: a verified task takes no hold; a question keeps it, and a note reaches the session that takes it`, (t) => {
    at(t, 0);
    const s = two(t, other), { w, c1, c2 } = s;
    for (const title of ["a note", "a question"]) s.add(c1, title);
    for (const id of ["T1", "T2"]) w.set("tasks", id, { state: "verified" });
    refused(w, () => c1("task", "T1", "set", "state=held"), /^Error: T1 cannot go from verified to held\./);
    c1("log", "T1", "the owner said: wait until Friday", "--why", "said in the chat");
    c1("gate", "add", "T2", "--question", "It is ready. Merge it now?", "--options", "yes|no", "--recommend", "yes", "--message", QUESTION);
    at(t, 31);
    s.alive("C2");
    w.record("C1", { autopilot: true });
    assert.ok(c2("pickup", "T1").split("\n").includes(NOTES("T1")));
    assert.match(c2("log", "T1"), /the owner said: wait until Friday/);
    refused(w, () => c2("pickup", "T2"), /it waits for the owner's answer to G1/);
  });

  test(`F-T1581-20: ${name}: a live session keeps its task for 30 minutes after an answer on the board, as after an answer in the chat`, (t) => {
    at(t, 0);
    const s = two(t, other), { w, c1, c2 } = s;
    for (const title of ["the board", "the chat"]) s.add(c1, title);
    for (const id of ["T1", "T2"]) c1("gate", "add", id, "--question", "Ship it?", "--options", "yes|no", "--recommend", "yes", "--message", QUESTION);
    at(t, 60);
    s.alive("C1", "C2");
    for (const [gate, via] of [["G1", "board"], ["G2", "chat"]]) claude.sage(["gate", "answer", gate, "--option", "1", "--via", via, "--project", w.project], w.env);
    at(t, 89);
    s.alive("C1", "C2");
    for (const id of ["T1", "T2"]) refused(w, () => c2("pickup", id), new RegExp(`its last change was at ${clock(60)} UTC, so it is free at ${clock(90)} UTC`));
    at(t, 90);
    s.alive("C1", "C2");
    for (const id of ["T1", "T2"]) assert.match(c2("pickup", id), /taken by C2/);
    assert.deepEqual(other.pickupAnswers(w.project, "s-b", w.env).length, 1, "the answer that C1 did not pick up came with the task");
  });
}

test("F-T1581-2: after another session takes 1 of a stopped chief's 3 tasks, the board does not say that its work passed on", (t) => {
  const s = two(t), { w, c1, c2 } = s;
  for (const title of ["a", "b", "c"]) s.add(c1, title);
  w.record("C1", stopped);
  c2("pickup", "T1");
  const now = Date.now(), overview = boardOverview(buildBoardModel(readBoardSources([{ id: "shared", path: w.env.SAGE_SHARED_HOME, label: "shared" }], { now }), { now: new Date(now).toISOString() }));
  const chief = overview.chiefs.find((c) => c.id === "C1");
  assert.deepEqual([chief.stopped, chief.tasks, chief.passedOn], [true, 2, null]);
  assert.ok(!/passed on/.test(sessionRow(chief, now, hhmm, hhmm).sub));
});

test("T1581 test 5: at the next write, 20 running runs of a stopped session free their places, and its tasks and task questions stay", (t) => {
  const s = two(t, claude), { w, c1, c2 } = s;
  c1("config", "max_agents=20");
  s.add(c2, "a");
  for (let k = 0; k < 20; k++) c2("run", "add", "T1", "--role", "qa");
  for (const task of [["T1"], []]) c2("gate", "add", ...task, "--question", "Ship it?", "--options", "yes|no", "--recommend", "yes", "--message", QUESTION);
  s.add(c1, "b");
  w.record("C2", stopped);
  assert.match(c1("run", "add", "T2", "--role", "qa"), /^R21 running[^\n]*\nsage: R1 \(qa of T1, C2 \(claude\)\), .*R20 .* ended as lost, because the session of those runs stopped\.$/);
  assert.equal(w.rows("runs").filter((r) => r.status === "running").length, 1);
  assert.match(row(w, "runs", "R1").failure, /^lost: its session stopped at \d{4}-/);
  assert.deepEqual([row(w, "tasks", "T1").chief, row(w, "gates", "G1").chief, row(w, "gates", "G2").chief], ["C2", "C2", ""], "a question of no task goes to the next session");
});

test("T1581 test 6: the list has the task nearest to its merge first, leaves out waits and open questions, prints 10 tasks and one count line, and changes no byte", (t) => {
  at(t, 0);
  const s = two(t), { w, c1, c2 } = s;
  const add = (title, state, priority, ...more) => { const id = s.add(c1, title, "--priority", priority, ...more).match(/^T\d+/)[0]; if (state) w.set("tasks", id, { state }); return id; };
  add("framed, urgent", "", "P0");
  add("verifying", "verifying", "P2");
  add("waits for T1", "building", "P0", "--waits", "T1");
  add("has an open question", "building", "P0");
  c1("gate", "add", "T4", "--question", "Ship it?", "--options", "yes|no", "--recommend", "yes", "--message", QUESTION);
  add("not started, P2", "", "P2");
  add("not started, P3", "", "P3");
  add("building, P1", "building", "P1");
  add("building, P0", "building", "P0");
  add("reviewing", "reviewing", "P2");
  add("verified, for the owner", "verified", "P0");
  at(t, 31);
  s.alive("C1", "C2");
  const before = bytes(w.base), list = c2("pickup"), ids = (text) => [...text.matchAll(/^(?:\d+\.|-) (T\d+)/gm)].map((m) => m[1]);
  assert.deepEqual(bytes(w.base), before, "sage pickup with no task only reads");
  assert.deepEqual(ids(list), ["T2", "T9", "T8", "T7", "T1", "T10"]);
  assert.match(list, /^Free tasks, the nearest to its merge first\. Take one with sage pickup <T>\.\n1\. T2 "[^"]+" \(the last checks\) · P2 · last with C1 \(claude\)\n/);
  assert.match(list, /\nNot free yet:\n- T10 "[^"]+" \([^)]+\) · P0 · last with C1 \(claude\) · it waits for the owner's merge, because autopilot is off in its session\nNot in this list: 2 tasks of P2 or P3 that did not start and wait for the owner's word\.$/);
  assert.equal(c1("pickup"), list, "Claude and Codex print the same list");
  for (let k = 0; k < 8; k++) add("more", "building", "P3");
  at(t, 62);
  s.alive("C1", "C2");
  const long = c2("pickup");
  assert.equal(ids(long).length, 10);
  assert.match(long, /\nNot in this list: 4 more ready tasks, and 2 tasks of P2 or P3 that did not start and wait for the owner's word\.$/);
});

for (const [name, from, fresh] of [["a Codex session", codex, true], ["another Claude session", claude, false]]) {
  test(`T1581 test 7: merge check: a task taken from ${name} ${fresh ? "needs one cycle of runs that started after the take" : "needs no fresh cycle"}, read from the typed row`, (t) => {
    at(t, 0);
    const s = two(t, from), { w, c1, c2 } = s;
    s.add(c2, "a");
    for (const kind of ["checks-pass", "review-clean", "qa-pass"]) c2(...backed(["verdict", "T1", "--sha", SHA, "--kind", kind, "--pr", "41"], { cli: c2, keep: (fields) => from.keepReport(w.project, fields, w.env) }));
    at(t, 30);
    s.alive("C1", "C2");
    assert.equal(/so it needs one fresh cycle of reviews and QA before it merges/.test(c1("pickup", "T1")), fresh);
    at(t, 31);
    s.alive("C1", "C2");
    const check = () => claude.sage(["merge-check", "--sha", SHA, "--pr", "41", "--project", w.project, "--chief", "C1"], w.env);
    if (!fresh) return assert.equal(check(), "T1 may merge: 1 clean cycle on this SHA");
    assert.throws(check, /^Error: T1 came from a session of another provider \(\S+\), so the cycles before that do not merge it alone: run one cycle of its reviews and QA on this SHA/);
    for (const kind of ["review-clean", "qa-pass"]) c1(...backed(["verdict", "T1", "--sha", SHA, "--kind", kind, "--cycle", "2", "--pr", "41"], { cli: c1, keep: (fields) => claude.keepReport(w.project, fields, w.env) }));
    assert.equal(check(), "T1 may merge: 2 clean cycles on this SHA", "after one cycle of runs that started after the take");
  });
}

const WAIT = "the owner said: do not merge T1 before Friday", CLEAN = "T1 may merge: 1 clean cycle on this SHA", SAID = ["--why", "said in the chat"], NOTE = [...SAID, "--owner", "yes"];
const wrote = (id, words, minutes) => `${id} wrote "${words}" (said in the chat) at ${ran(minutes)}`;
const open = (...notes) => `answer each open note on T1. ${notes.join("; ")}. Read it, do what it asks, then write your answer: sage log T1 "<answer>" --why "<reason>".`, bar = (...notes) => `T1: chief's step: ${open(...notes)}`;
const waits = (id, provider) => `logged. The merge of T1 now waits until the session that has it answers this note (chief ${id} (${provider})).`, answered = (notes) => `logged. It counts as your answer to this: ${notes}. Do what it asks before T1 merges.`;
function merging(w, tools, cli) {
  const cycle = (id, kinds = ["checks-pass", "review-clean", "qa-pass"], ...more) => { for (const kind of kinds) cli[id](...backed(["verdict", "T1", "--sha", SHA, "--kind", kind, "--pr", "41", ...more], { cli: cli[id], keep: (fields) => tools[id].keepReport(w.project, fields, w.env) })); };
  const check = (id) => { try { return tools[id].sage(["merge-check", "--sha", SHA, "--pr", "41", "--project", w.project, "--chief", id], w.env); } catch (e) { return e.message; } };
  return { cycle, check };
}
for (const [name, hears, has, other] of [["a Claude session hears the owner, a Codex session has the task", "C1", "C2", codex], ["a Codex session hears the owner, a Claude session has the task", "C2", "C1", codex], ["two Claude sessions", "C1", "C2", claude]]) {
  test(`F-T1581-51: ${name}: a note of a session holds the merge until the session that has the task answers it, also after a take, and also a note that this session wrote before the take`, (t) => {
    at(t, 0);
    const s = two(t, other), { w } = s, tools = { C1: claude, C2: other, C3: claude }, cli = { C1: s.c1, C2: s.c2, C3: w.as(claude, w.chief(claude, "s-c")) }, writer = cli[hears], holder = cli[has], { cycle, check } = merging(w, tools, cli);
    s.add(holder, "a");
    cycle(has);
    assert.equal(holder("log", "T1", "a decision of its own session", "--why", "w"), "logged");
    assert.equal(check(has), CLEAN, "its own lines never hold it");
    at(t, 1);
    assert.equal(writer("log", "T1", WAIT, ...SAID), waits(has, has === "C1" || other === claude ? "claude" : "codex"));
    const trail = w.rows("decisions").length;
    for (const side of ["claude", "none"]) holder("task", "T1", "set", `offer=${side}`);
    assert.equal(w.rows("decisions").length, trail + 2);
    assert.equal(check(has), bar(wrote(hears, WAIT, 1)), "with the words; the changes of the task that the tool wrote are no answer");
    writer("log", "T1", "and ask me on Friday", ...SAID);
    const both = `${wrote(hears, WAIT, 1)}; ${wrote(hears, "and ask me on Friday", 1)}`;
    assert.equal(check(has), bar(both), "each note, not only the newest");
    assert.equal(holder("log", "T1", "it waits until Friday", "--why", "the owner's word"), answered(both), "a line that did not know of the note shows it");
    assert.equal(check(has), CLEAN);
    at(t, 40);
    s.alive("C1", "C2", "C3");
    cli.C3("log", "T1", "the owner said: not on Monday", ...SAID);
    cli.C3("pickup", "T1", "--why", "take T1");
    assert.ok(check("C3").includes(bar(both, wrote("C3", "the owner said: not on Monday", 40))), "the answer of the session before is not the answer of this one, and its own note from before the take holds too");
    cli.C3("log", "T1", "it is Friday, and the owner said yes", ...SAID);
    assert.doesNotMatch(check("C3"), /open note/, "one line answers them all");
    w.set("tasks", "T1", { state: "merged" });
    assert.equal(writer("log", "T1", "thank you", ...SAID), "logged", "a note on an ended task asks for no answer");
    assert.doesNotMatch(check("C3"), /open note/);
  });
}

for (const [name, has, takes, other] of [["a Claude session, then a Codex session", "C1", "C2", codex], ["a Codex session, then a Claude session", "C2", "C1", codex], ["two Claude sessions", "C1", "C2", claude]]) {
  test(`F-T1581-78: ${name}: the owner tells the session that has the task to wait; that session stops, and the next one sees the words at the take and does not merge before it answers them`, (t) => {
    at(t, 0);
    const s = two(t, other), { w } = s, cli = { C1: s.c1, C2: s.c2 }, { cycle, check } = merging(w, { C1: claude, C2: other }, cli);
    s.add(cli[has], "a");
    cycle(has);
    cli[has]("log", "T1", WAIT, ...NOTE);
    cli[has]("log", "T1", "an ordinary line", "--why", "w");
    w.record(has, stopped);
    at(t, 1);
    const taken = cli[takes]("pickup", "T1").split("\n");
    assert.ok(taken.includes(`Before T1 merges, ${open(wrote(has, WAIT, 0))}`), `the take shows the words, and not the ordinary line: ${taken.join("\n")}`);
    at(t, 2);
    if (other === codex) cycle(takes, ["review-clean", "qa-pass"], "--cycle", "2");
    assert.equal(check(takes), bar(wrote(has, WAIT, 0)));
    assert.equal(cli[takes]("log", "T1", "the owner said: go on", ...SAID), answered(wrote(has, WAIT, 0)));
    assert.equal(check(takes), other === codex ? "T1 may merge: 2 clean cycles on this SHA" : CLEAN);
  });
}

for (const [name, id, other] of [["Claude", "C1", claude], ["Codex", "C2", codex]]) for (const state of ["reviewing", "verified"]) {
  test(`F-T1581-78: ${name}: a task in ${state}: the owner's words hold the merge of the session that wrote them, until its answer`, (t) => {
    at(t, 0);
    const s = two(t, other), { w } = s, cli = { C1: s.c1, C2: s.c2 }, { cycle, check } = merging(w, { C1: claude, C2: other }, cli), say = cli[id];
    s.add(say, "a");
    cycle(id);
    w.set("tasks", "T1", { state });
    say("log", "T1", "an ordinary line", "--why", "w");
    assert.equal(check(id), CLEAN);
    refused(w, () => say("log", "T1", WAIT, ...SAID, "--owner", "no"), /^Error: --owner takes only yes, on a task of a shared logbook: .* Nothing changed\.$/);
    refused(w, () => say("log", "-", WAIT, ...NOTE), /^Error: --owner takes only yes, on a task of a shared logbook: /);
    refused(w, () => say("log", "T1", "--owner", "yes"), /^Error: missing the decision$/);
    assert.equal(say("log", "T1", WAIT, ...NOTE), waits(id, name.toLowerCase()));
    say("log", "T1", "and ask me on Friday", ...NOTE);
    const both = `${wrote(id, WAIT, 0)}; ${wrote(id, "and ask me on Friday", 0)}`;
    assert.equal(check(id), bar(both), "a second note of the owner is no answer to the first one");
    assert.equal(say("log", "T1", "the owner said: go on", ...SAID), answered(both));
    assert.equal(check(id), CLEAN);
  });
}

for (const [name, other] of [["Codex", codex], ["Claude", claude]]) for (const [when, live, ...why] of [["its session stopped", stopped], ["the owner says so while its session lives", {}, "--why", "take T1"]]) {
  test(`T1581 with T1560: ${name} takes a task when ${when}: a report that waits is recorded first, once, under its own run, and only a run with no report ends as failed`, (t) => {
    at(t, 0);
    const s = two(t, other), { w, c1, c2 } = s, due = join(w.dir, "due"), c3 = w.as(claude, w.chief(claude, "s-c"));
    const keep = (run, role, kind, findings, sha = SHA) => claude.keepReport(w.project, { task: "T1", run, role, sha, text: reportFor(kind, { findings }).replace("BRANCH none", `BRANCH sage/t1 head ${sha}`), record: true }, w.env);
    s.add(c1, "a");
    w.set("tasks", "T1", { state: "reviewing", branch: "sage/t1", pr: "41" });
    c1("run", "add", "T1", "--role", "code-reviewer");
    keep("R1", "code-reviewer", "findings", undefined, "a".repeat(40));
    claude.recordReport(w.project, { run: "R1" }, w.env);
    w.set("findings", "T1", { triage: "fix" });
    w.set("tasks", "T1", { round: "1", keys: "F-T1-1" });
    for (const role of ["code-reviewer", "qa", "security-reviewer"]) c1("run", "add", "T1", "--role", role);
    c3("log", "T1", "the owner said: wait", "--why", "said in the chat");
    keep("R2", "code-reviewer", "review-clean", "\n- K1 low src/a.js:1 a long label\n- K2 low src/a.js:2 a long hint");
    keep("R4", "security-reviewer", "security-clean");
    fs.rmSync(join(due, "R4.json"));
    writeFileSync(join(due, "R4.json"), "{");
    w.record("C1", live);
    const recorded = () => [w.rows("runs").slice(1).map((r) => [r.id, r.status, r.chief]), w.rows("findings").map((f) => [f.key, f.run, f.status]), w.rows("ledger").map((v) => [v.run, v.kind, v.sha, v.cycle]), w.rows("decisions").filter((d) => d.decision === "F-T1-1 closed").length, readdirSync(due)];
    const once = [[["R2", "done", "C1"], ["R3", "failed", "C1"], ["R4", "running", "C1"]], [["F-T1-1", "R1", "closed"], ["F-T1-2", "R2", "open"], ["F-T1-3", "R2", "open"]], [["R2", "review-clean", SHA, "1"]], 1, ["R4.json"]];
    assert.match(c2("pickup", "T1", ...why), /^T1 taken by C2 /);
    assert.deepEqual(recorded(), once, "a damaged file stops no take, and its run does not end as lost");
    assert.throws(() => c2("merge-check", "--sha", SHA, "--pr", "41"), (e) => /never recorded: qa-pass\./.test(e.message) && /C3 wrote "the owner said: wait"/.test(e.message), "the new session sees the verdict, and the rows of the report answer no note");
    c2("run", "done", "R4", "--status", "failed", "--why", "its kept report is damaged");
    assert.deepEqual(recorded(), [once[0].with(2, ["R4", "failed", "C1"]), ...once.slice(1)]);
  });
}

test("T1581 test 8: a session of the version before reads and writes a logbook with takes and an offer mark, and nothing is lost", (t) => {
  const s = two(t), { w, c1, c2 } = s;
  for (const title of ["a", "b"]) s.add(c1, title);
  c1("task", "T2", "set", "offer=codex");
  c2("pickup", "T1", "--why", "take T1");
  const old = join(w.base, "before"), files = ["tasks", "decisions", "runs", "gates"], before = Object.fromEntries(files.map((table) => [table, w.rows(table)]));
  mkdirSync(old);
  execFileSync("tar", ["-x", "-C", old], { input: execFileSync("git", ["-C", fileURLToPath(new URL("..", import.meta.url)), "archive", "5cc2b40c", "plugins/sage"], { maxBuffer: 64 * 1024 * 1024 }) });
  const older = (chief, ...args) => {
    const r = spawnSync(process.execPath, [join(old, "plugins/sage/skills/sage/sage.mjs"), ...args, ...(chief ? ["--chief", chief] : []), "--project", w.project], { env: { ...w.env, NODE_TEST_CONTEXT: "child" }, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  assert.match(older("", "status"), /T1[\s\S]*T2/);
  older("C2", "task", "T1", "set", "priority=P1");
  older("C1", "task", "T2", "set", "priority=P0");
  older("C1", "log", "T2", "a line of the version before", "--why", "it writes");
  assert.deepEqual(w.rows("tasks").map((r) => [r.id, r.chief, r.offer, r.priority]), [["T1", "C2", "", "P1"], ["T2", "C1", "codex", "P0"]]);
  assert.deepEqual(w.rows("decisions").slice(0, before.decisions.length), before.decisions, "each decision row, with its typed cell, stays");
  assert.match(c2("pickup"), /T2 "[^"]+" \(not started\) · P0/, "this version reads what it wrote");
});

test("T1172 rule 4 (F-T1172-1): a crash between the tasks write and the runs write of a take: the next write settles it", (t) => {
  const s = two(t, claude), { w, c1, c2 } = s;
  s.add(c2, "a");
  c2("run", "add", "T1", "--role", "qa");
  const rename = fs.renameSync;
  let hit = false;
  t.mock.method(fs, "renameSync", (...args) => {
    if (!hit && String(args[1]) === join(w.dir, "runs.tsv")) {
      hit = true;
      throw Object.assign(Error("Injected pick-up stop"), { code: "EIO" });
    }
    return rename(...args);
  });
  syncBuiltinESMExports();
  try { assert.throws(() => c1("pickup", "T1", "--why", "take it"), /Injected pick-up stop/); } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
  assert.equal(hit, true, "the fault ran at the runs write");
  assert.deepEqual([row(w, "tasks", "T1").chief, row(w, "runs", "R1").status], ["C1", "running"], "half written: the task moved, the run did not");
  assert.match(c1("log", "-", "a note", "--why", "after the crash"), /logged/, "the next write settles the saved change first");
  assert.deepEqual([row(w, "tasks", "T1").chief, row(w, "runs", "R1").status], ["C1", "failed"]);
  assert.equal(w.rows("decisions").filter((d) => d.why === "pick-up").length, 1, "the settled write has its one decision row");
});

test("T1581: the old commands are gone, and each names sage pickup; an old takeover question records its answer and moves nothing", (t) => {
  const s = two(t), { w, c1, c2 } = s;
  s.add(c1, "a");
  for (const words of [["claim", "T1"], ["unclaim", "T1"], ["gate", "replace", "T1", "--to", "C2"], ["gate", "give", "T1", "--to", "C2"]]) refused(w, () => c1(...words), /is gone: a session that is free takes a free task with sage pickup <T>, and any task on the owner's word with sage pickup <T> --why/);
  assert.throws(() => c1("frobnicate", "T1"), (e) => /^unknown command "frobnicate"\. Commands: [^\n]+$/.test(e.message), "another unknown word gets the plain list only");
  c1("gate", "add", "T1", "--question", "Ship it?", "--options", "yes|no", "--recommend", "yes", "--message", QUESTION);
  w.set("gates", "G1", { kind: "replace", chief: "C2", options: "approve|decline", recommendation: "approve", question: "Hand T1 from C1 (claude) to C2 (codex)? Runs that end as failed: none. Approve: C2 owns T1. Decline: C1 stays the owning chief. Ref: T1 · C1 (claude) → C2 (codex) · runs none · fresh" });
  assert.match(claude.sage(["gate", "answer", "G1", "--option", "1", "--project", w.project], w.env), /^G1 answered · approve · nothing moved: this question is of an older sage\. To take T1 as the owner says, run sage pickup T1 --why/);
  assert.deepEqual([row(w, "tasks", "T1").chief, row(w, "gates", "G1").answer], ["C1", "approve"]);
  c2("pickup", "T1", "--why", "approve");
  assert.equal(row(w, "tasks", "T1").chief, "C2");
});

test("T1172 F-T1172-10, -12: a takeover that an older sage recorded with no typed cell still needs one fresh cycle between providers", (t) => {
  for (const [from, fresh] of [["codex", true], ["claude", false]]) {
    const s = two(t, from === "codex" ? codex : claude), { w, c1 } = s;
    s.add(c1, "a");
    for (const kind of ["checks-pass", "review-clean", "qa-pass"]) c1(...backed(["verdict", "T1", "--sha", SHA, "--kind", kind, "--pr", "41"], { cli: c1, keep: (fields) => claude.keepReport(w.project, fields, w.env) }));
    const file = join(w.dir, "decisions.tsv"), text = readFileSync(file, "utf8"), cols = text.split("\n")[0].split("\t");
    const cells = { at: new Date(Date.now() + MIN).toISOString(), task: "T1", decision: `Hand T1 from C2 (${from}) to C1 (claude)? Runs that end as failed: none. Approve: C1 owns T1. Decline: C2 stays the owning chief. Ref: T1 · C2 (${from}) → C1 (claude) · runs none → approve`, why: "the user's answer" };
    writeFileSync(file, text + cols.map((c) => cells[c] ?? "").join("\t") + "\n");
    const check = () => claude.sage(["merge-check", "--sha", SHA, "--pr", "41", "--project", w.project, "--chief", "C1"], w.env);
    if (fresh) assert.throws(check, /T1 came from a session of another provider/);
    else assert.equal(check(), "T1 may merge: 1 clean cycle on this SHA");
  }
});

test("T1172 F-T1172-4, -13, -20: the hook, the board and the list agree on which session is stopped", (t) => {
  const look = ({ role, ended, ...given }) => {
    const { w, c1, c2, add } = two(t, claude);
    add(c2, "a");
    if (role) c2("run", "add", "T1", "--role", role);
    w.record("C2", { ...given, ...(ended && { ended }) });
    const now = Date.now(), model = buildBoardModel(readBoardSources([{ id: "shared", path: w.env.SAGE_SHARED_HOME, label: "shared" }], { now }), { now: new Date(now).toISOString() });
    const chief = model.projects.find((p) => p.books.includes(`shared/${basename(w.dir)}`)).chiefs.find((c) => c.id === "C2");
    let taken = true;
    try { c1("pickup", "T1"); } catch { taken = false; }
    return [chief.session, claude.stoppedSessions(w.project, w.env).includes("s-b"), taken];
  };
  assert.deepEqual(look({ ago: 7 * HOUR }), ["quiet", false, false], "7 h quiet, and its program runs");
  assert.deepEqual(look({ ago: 8 * HOUR + MIN }), ["stopped", true, true], "8 h with no action, no agent and no question");
  assert.deepEqual(look({ ago: 9 * HOUR, role: "lead" }), ["live", false, false], "a running agent holds the session live");
  assert.deepEqual(look({ ago: 5 * MIN, ended: "off", role: "lead" }), ["live", false, false], "after the off phrase, its program and its lead still run");
  assert.deepEqual(look({ ago: 5 * MIN, ended: "off" }), ["stopped", true, true], "after the off phrase, with no agent");
});

function hookOf(w) {
  const bin = join(w.base, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), `#!/bin/sh\ncase "$*" in *headRefName*) printf '{"headRefName":"sage/t1-a","isCrossRepository":false}';; *) exec '${fileURLToPath(new URL("fixtures/fake-gh/gh", import.meta.url))}' "$@";; esac\n`, { mode: 0o755 });
  const env = { ...w.env, PATH: `${bin}:${w.env.PATH}`, SAGE_HOOKS_STATE: join(w.base, "hooks") };
  const send = (event, session) => {
    const r = spawnSync("node", LAUNCHER, { input: JSON.stringify({ session_id: session, cwd: w.project, ...event }), env, encoding: "utf8", timeout: 60_000 });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout) : undefined;
  };
  const merge = (session) => send({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: `gh pr merge 41 --squash --delete-branch --match-head-commit ${SHA}` } }, session)?.hookSpecificOutput?.permissionDecisionReason;
  return { merge, say: (prompt, session) => send({ hook_event_name: "UserPromptSubmit", prompt }, session) };
}

test("F-T1581-78: the merge hook of Claude refuses with the owner's words until the session that took the task answers them", (t) => {
  const s = two(t, claude), { w, c1, c2 } = s, { merge, say } = hookOf(w);
  for (const prompt of ["sage mode", "autopilot on"]) say(prompt, "s-b");
  s.add(c1, "a");
  merging(w, { C1: claude }, { C1: c1 }).cycle("C1");
  c1("log", "T1", WAIT, ...NOTE);
  c1("log", "T1", "an ordinary line", "--why", "w");
  w.record("C1", stopped);
  c2("pickup", "T1");
  assert.match(merge("s-b"), /T1: chief's step: answer each open note on T1\. C1 wrote "the owner said: do not merge T1 before Friday" \(said in the chat\) at \S+\. Read it/);
  c2("log", "T1", "the owner said: go on", ...SAID);
  assert.equal(merge("s-b"), undefined);
});

test("T1172 rule 8: autopilot does not travel: a task taken from a session with autopilot on does not merge by itself in the session that took it, whose autopilot is off", (t) => {
  const w = world(t), { merge, say } = hookOf(w);
  const a = w.chief(claude, "s-a"), b = w.chief(claude, "s-b");
  assert.deepEqual([a, b], ["C1", "C2"]);
  for (const prompt of ["sage mode", "autopilot on"]) say(prompt, "s-b");
  say("sage mode", "s-a");
  const c1 = w.as(claude, w.chief(claude, "s-a")), c2 = w.as(claude, w.chief(claude, "s-b"));
  c2("task", "add", "--name", tname(), "--title", "a", ...ADD);
  for (const kind of ["checks-pass", "review-clean", "qa-pass"]) c2(...backed(["verdict", "T1", "--sha", SHA, "--kind", kind, "--pr", "41"], { cli: c2, keep: (fields) => claude.keepReport(w.project, fields, w.env) }));
  assert.equal(merge("s-b"), undefined, "before the take, the session with autopilot on merges its own verified task");
  w.record("C1");
  w.record("C2", { ago: HOUR, ended: "prompt_input_exit", autopilot: true });
  assert.match(c1("pickup", "T1"), /^T1 taken by C1 \(claude\) from C2 \(claude\)/);
  assert.match(merge("s-a"), /autopilot is off, so the user merges/, "the taking session's own switch decides");
  assert.match(merge("s-b"), /T1 belongs to chief C1/, "the old session's autopilot no longer reaches the task");
});

const AT = "2026-11-20T09:25:00.000Z", hhmm = (at) => at.slice(11, 16);
const handover = (from, to, { at = AT, reason = "ended", tasks = [], lost = [], queued = [], gates = [], fromProvider = "claude" } = {}) =>
  ({ at, task: "", decision: `pick-up from ${from} to ${to}`, why: "pick-up", handover: JSON.stringify({ from, to, fromProvider, toProvider: "claude", reason, since: "", tasks, lost, queued, gates }) });
const CHIEFS = ["C1", "C2", "C3"].map((id) => ({ id, provider: "claude", at: "2026-11-01T00:00:00Z" }));
const notesOf = (decisions, now = AT, live = {}) => {
  const chiefs = boardChiefs({ rows: CHIEFS, live, pickups: pickupsOf(decisions), now });
  return Object.fromEntries(chiefs.map((c) => [c.id, sessionRow(c, now, hhmm, (at) => `${at.slice(0, 10)} ${hhmm(at)}`).sub.split(" · ").filter((part) => /^(picked up|passed on)/.test(part))]));
};

test("F-T1182-2, F-T1182-1, T1217: the board reads the pick-up rows of an older sage: one pick-up for one write, with its sources, its lost runs and its time; the chat digest leaves them out", (t) => {
  const { w } = two(t), file = join(w.dir, "decisions.tsv"), cols = ["at", "task", "decision", "why", "handover"], ids = (n) => Array.from({ length: n }, (_, i) => "T" + (i + 1));
  w.chief(claude, "s-c");
  for (const id of ["C1", "C2"]) w.record(id, stopped);
  w.record("C3");
  const time = new Date(Date.now() - MIN).toISOString().slice(0, 19) + "Z", rows = [handover("C1", "C3", { at: time, tasks: ids(69), lost: ["R1"] }), handover("C2", "C3", { at: time, tasks: ids(2), fromProvider: "codex" }), handover("", "C3", { at: time, reason: "free", tasks: ids(75), fromProvider: "" })];
  writeFileSync(file, [cols, ...rows.map((r) => cols.map((c) => r[c]))].map((cells) => cells.join("\t") + "\n").join(""));
  const now = Date.now(), model = buildBoardModel(readBoardSources([{ id: "shared", path: w.env.SAGE_SHARED_HOME, label: "shared" }], { now }), { now: new Date(now).toISOString() }), project = model.projects.find((p) => p.books.includes("shared/" + basename(w.dir)));
  const want = { at: time, to: "C3", toProvider: "claude", tasks: 146, lost: ["R1"], sources: [{ from: "C1", fromProvider: "claude", tasks: 69, gates: 0, queued: 0, passedOn: true }, { from: "C2", fromProvider: "codex", tasks: 2, gates: 0, queued: 0, passedOn: true }, { from: "", fromProvider: "", tasks: 75, gates: 0, queued: 0, passedOn: false }] };
  const shape = ({ at, to, toProvider, tasks, lost, sources }) => ({ at, to, toProvider, tasks, lost, sources });
  assert.deepEqual([(project.pickups ?? []).map(shape), (boardOverview(model).pickups ?? []).map(shape)], [[want], [want]], "the board model, and the board in the browser");
  const notes = Object.fromEntries(project.chiefs.map((c) => [c.id, { pickedUp: c.pickedUp ?? null, passedOn: c.passedOn ?? null }]));
  assert.deepEqual(notes, { C1: { pickedUp: null, passedOn: { at: time, to: "C3" } }, C2: { pickedUp: null, passedOn: { at: time, to: "C3" } }, C3: { pickedUp: { at: time, tasks: 146, gates: 0, queued: 0, lost: 1 }, passedOn: null } });
  assert.ok(!/Sessions|Pick-ups|picked up|passed on/.test(renderBoardText(model)), "the chat digest leaves both out");
});

test("F-T1186-1: a source that passed on only a question or only a lost run shows what moved, never 0 tasks", () => {
  const gateOnly = pickupsOf([handover("C1", "C3", { gates: ["G1"] })]), lostOnly = pickupsOf([handover("C2", "C3", { lost: ["R1"], fromProvider: "codex" })]);
  assert.equal(pickupLine(gateOnly[0], hhmm), "09:25 · Claude · C3 picked up 1 question: 1 question from Claude · C1 · no run lost");
  assert.equal(pickupLine(lostOnly[0], hhmm), "09:25 · Claude · C3 picked up no task: nothing open from Codex · C2 · 1 run lost: R1");
  const mixed = pickupsOf([handover("C1", "C3", { tasks: ["T1", "T2"] }), handover("C2", "C3", { lost: ["R1"], fromProvider: "codex" })]);
  assert.equal(pickupLine(mixed[0], hhmm), "09:25 · Claude · C3 picked up 2 tasks: 2 from Claude · C1 and nothing open from Codex · C2 · 1 run lost: R1", "the normal form stays for tasks");
  assert.deepEqual(notesOf([handover("C1", "C3", { gates: ["G1"] })]).C3, ["picked up 1 question at 09:25"], "the session note of the chief that took it");
});

test("F-T1186-2: a chief that unclaimed its tasks gets no passed-on note; a stopped chief does", () => {
  const notes = notesOf([handover("C1", "C3", { reason: "unclaimed", tasks: ["T1"] }), handover("C2", "C3", { tasks: ["T2"] })]);
  assert.deepEqual([notes.C1, notes.C2], [[], ["passed on to C3 at 09:25"]]);
});

test("F-T1186-4: a passed-on or picked-up note 12 h old or more shows its date, and a fresh one only its time", () => {
  const rows = [handover("C1", "C3", { tasks: ["T1"] })];
  assert.deepEqual(notesOf(rows, "2026-11-20T15:00:00.000Z"), { C1: ["passed on to C3 at 09:25"], C2: [], C3: ["picked up 1 task at 09:25"] });
  assert.deepEqual(notesOf(rows, "2026-11-22T10:00:00.000Z"), { C1: ["passed on to C3 at 2026-11-20 09:25"], C2: [], C3: ["picked up 1 task at 2026-11-20 09:25"] });
});

test("F-T1186-6: a repeated pick-up row counts once", () => {
  const row = handover("C1", "C3", { tasks: ["T1"], lost: ["R1", "R2"] }), [one] = pickupsOf([row, { ...row }]);
  assert.equal(pickupLine(one, hhmm), "09:25 · Claude · C3 picked up 1 task: 1 from Claude · C1 · 2 runs lost: R1, R2");
  assert.deepEqual(notesOf([row, { ...row }]).C3, ["picked up 1 task at 09:25, 2 runs lost"]);
});

test("F-T1186-8: a stopped chief's two groups, the tasks it held and the tasks it unclaimed before, both count", () => {
  const rows = [handover("C1", "C3", { tasks: ["T1"] }), handover("C1", "C3", { reason: "unclaimed", tasks: ["T2"] })], [one] = pickupsOf(rows);
  assert.ok(pickupLine(one, hhmm).startsWith("09:25 · Claude · C3 picked up 2 tasks: "), pickupLine(one, hhmm));
  assert.deepEqual(notesOf(rows), { C1: ["passed on to C3 at 09:25"], C2: [], C3: ["picked up 2 tasks at 09:25"] });
});

test("F-T1186-9: a chief that came back after its work passed on, and stopped again, shows no old passed-on note", () => {
  const rows = [handover("C1", "C3", { tasks: ["T1"] })], beat = (at) => ({ C1: { checkout: null, sageMode: true, autopilot: false, at: Date.parse(at), onAt: Date.parse(at) } }), now = "2026-11-20T20:00:00.000Z";
  assert.deepEqual(notesOf(rows, now, beat("2026-11-20T09:00:00.000Z")).C1, ["passed on to C3 at 09:25"], "it was last in sage mode before the pick-up");
  assert.deepEqual(notesOf(rows, now, beat("2026-11-20T10:00:00.000Z")).C1, [], "it was last in sage mode after the pick-up");
});

test("F-T1186-7: a pick-up from a chief to itself shows one note: the one for the chief that took the work", () => {
  assert.deepEqual(notesOf([handover("C3", "C3", { tasks: ["T1"] })]).C3, ["picked up 1 task at 09:25"]);
});
