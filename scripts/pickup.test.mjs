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
import { backed, reportFor } from "./verdict-backing.mjs";
import { HOLD_QUESTION, QUESTION } from "./fixtures/question-message.mjs";
import { fixtureHead as SHA, installMergeHead } from "./fixtures/merge-head.mjs";

const ADD = ["--size", "small", "--priority", "P2"], HOUR = 3_600_000, STARTED = Date.parse("2026-11-17T08:00:00.000Z");
const GH_LIMIT_THAT_NO_LOAD_REACHES = { SAGE_GH_READ_MS: String(60_000) };
const LAUNCHER = [fileURLToPath(new URL("../plugins/sage/hooks/launcher.mjs", import.meta.url)), "sage-hook.mjs"];

function world(t, pids = {}) {
  const base = tempDir("sage-pickup-", t);
  const env = homeEnv(base, { SAGE_WORKTREES: join(base, "worktrees"), ...GH_LIMIT_THAT_NO_LOAD_REACHES, SAGE_TEST_PIDS: JSON.stringify(pids), SAGE_TEST_BOOT: String(STARTED - HOUR) });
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
const NO_WAIT = (id) => `The words of this take start no wait. When they also say to wait with the merge of ${id}, write them again: sage log ${id} "<the owner's words>" --why "<reason>" --owner yes.`;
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
  refused(w, () => c2("pickup", "T5"), new RegExp("T5 belongs to chief C1 \\(claude\\), not to C2\\. Nothing changed\\. T5 \"[^\"]+\" \\(not started\\) is not free: its last change was at " + clock(0) + " UTC, so it is free at " + clock(30) + " UTC at the earliest\\. When the owner says in your chat to take it now: sage pickup T5 --why \"<the owner's words>\"\\. To pass on the owner's words: sage log T5 \"<the words>\" --why \"<reason>\"\\. Add --owner yes only when the words say to wait with T5 or its merge\\.$"));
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
      assert.match(lines[0], /^G1 \(T1\): the owner answered "yes" on the board at [^\n]*: G1 answered · yes · T1 was with C1, whose session stopped: [^\n]+$/);
      assert.ok(lines[0].endsWith(state === "verified" ? ": it is not free: it waits for the owner's merge, because autopilot is off in its session. When the owner says in your chat to take it: sage pickup T1 --why \"<the owner's words>\"" : ": to go on with it, run sage pickup T1"), lines[0]);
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
    for (const [id, ...why] of [["T2"], ["T3", "--why", "take it"]]) assert.deepEqual(c2("pickup", id, ...why).split("\n").slice(2, 4), [NOTES(id), ...(why.length ? [NO_WAIT(id)] : other === codex ? [FRESH] : [])], `${id}: no word of the owner before this take, no line`);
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

test("F-T1581-2: after another session takes 1 of a stopped chief's 3 tasks, the board counts the 2 tasks that it still has", (t) => {
  const s = two(t), { w, c1, c2 } = s;
  for (const title of ["a", "b", "c"]) s.add(c1, title);
  w.record("C1", stopped);
  c2("pickup", "T1");
  const now = Date.now(), overview = boardOverview(buildBoardModel(readBoardSources([{ id: "shared", path: w.env.SAGE_SHARED_HOME, label: "shared" }], { now }), { now: new Date(now).toISOString() }));
  const chief = overview.chiefs.find((c) => c.id === "C1");
  assert.deepEqual([chief.stopped, chief.tasks], [true, 2]);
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

const WAIT = "the owner said: do not merge T1 before Friday", CLEAN = "T1 may merge: 1 clean cycle on this SHA", SAID = ["--why", "said in the chat"], NOTE = [...SAID, "--owner", "yes"], DONE = [...SAID, "--owner", "done"];
const wrote = (id, words, minutes) => `${id} wrote "${words}" (said in the chat) at ${ran(minutes)}`;
const open = (...notes) => `answer each open note on T1. ${notes.join("; ")}. Read it, do what it asks, then write your answer: sage log T1 "<answer>" --why "<reason>".`, bar = (...notes) => `T1: chief's step: ${open(...notes)}`;
const END = (id = "T1") => `sage log ${id} "<why the wait ends>" --why "<reason>" --owner done.`, wait = (...notes) => `end the owner's "wait" on T1. ${notes.join("; ")}. Do this only when its condition is met or the owner agrees: ${END()}`;
const stays = (id = "T1") => `The owner's "wait" on ${id} stays. When its condition is met or the owner agrees, the session that has ${id} ends it: ${END(id)}`, ended = (notes) => `logged. The owner's "wait" on T1 ends: ${notes}.`;
const waits = (id, provider) => `logged. The merge of T1 now waits until the session that has it answers this note (chief ${id} (${provider})).`, kept = (id, provider) => `logged. The merge of T1 now waits, and no other session takes it without the owner's words, until the session that has it (chief ${id} (${provider})) ends the wait: ${END()}`, answered = (notes) => `logged. It counts as your answer to this: ${notes}. Do what it asks before T1 merges.`;
const ENDS = /sage log (T\d+) "<why the wait ends>" --why "<reason>" --owner (done:[0-9a-f]{8})/g, printed = (text) => [...text.matchAll(ENDS)].map(([, id, mark]) => ["log", id, "<why the wait ends>", "--why", "<reason>", "--owner", mark]);
const each = (text, ...notes) => { const marks = printed(text).map((words) => words.at(-1)); assert.equal(new Set(marks).size, notes.length, text); return notes.map((note, i) => `${note}: ${END().replace(/done\.$/, marks[i])}`).join("; "); };
const tried = (call) => { try { return call(); } catch (e) { return e.message; } };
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
  test(`F-T1581-78: ${name}: the owner tells the session that has the task to wait; that session stops, and the next one takes it only with the owner's words, sees the wait at the take and does not merge before it ends the wait`, (t) => {
    at(t, 0);
    const s = two(t, other), { w } = s, cli = { C1: s.c1, C2: s.c2 }, { cycle, check } = merging(w, { C1: claude, C2: other }, cli);
    s.add(cli[has], "a");
    cycle(has);
    cli[has]("log", "T1", WAIT, ...NOTE);
    assert.equal(cli[has]("log", "T1", "an ordinary line", "--why", "w"), `logged. ${stays()}`);
    w.record(has, stopped);
    at(t, 1);
    refused(w, () => cli[takes]("pickup", "T1"), / is not free: the owner said "the owner said: do not merge T1 before Friday" on /);
    const taken = cli[takes]("pickup", "T1", "--why", "take T1").split("\n");
    assert.ok(taken.includes(`Before T1 merges, ${wait(wrote(has, WAIT, 0))}`), `the take shows the words, and not the ordinary line: ${taken.join("\n")}`);
    at(t, 2);
    if (other === codex) cycle(takes, ["review-clean", "qa-pass"], "--cycle", "2");
    const held = `T1: chief's step: ${wait(wrote(has, WAIT, 0))}`;
    assert.equal(check(takes), held);
    assert.equal(cli[takes]("log", "T1", "next: run QA on Friday", ...SAID), `logged. ${stays()}`);
    assert.equal(check(takes), held, "an ordinary line ends no wait");
    assert.equal(cli[takes]("log", "T1", "the owner said: go on", ...DONE), ended(wrote(has, WAIT, 0)));
    assert.equal(check(takes), other === codex ? "T1 may merge: 2 clean cycles on this SHA" : CLEAN);
  });
}

for (const [name, id, other] of [["Claude", "C1", claude], ["Codex", "C2", codex]]) for (const state of ["reviewing", "verified"]) {
  test(`F-T1581-78: ${name}: a task in ${state}: the owner's words hold the merge of the session that wrote them, until it ends the wait`, (t) => {
    at(t, 0);
    const s = two(t, other), { w } = s, cli = { C1: s.c1, C2: s.c2 }, { cycle, check } = merging(w, { C1: claude, C2: other }, cli), say = cli[id];
    s.add(say, "a");
    cycle(id);
    w.set("tasks", "T1", { state });
    say("log", "T1", "an ordinary line", "--why", "w");
    assert.equal(check(id), CLEAN);
    refused(w, () => say("log", "T1", WAIT, ...SAID, "--owner", "no"), /^Error: --owner takes only yes or done, on a task of a shared logbook\. Use yes only when the owner says to wait: .* Nothing changed\.$/);
    for (const mark of [NOTE, DONE]) refused(w, () => say("log", "-", WAIT, ...mark), /^Error: --owner takes only yes or done, on a task of a shared logbook\. /);
    refused(w, () => say("log", "T1", "go on", ...DONE), /^Error: T1 has no open "wait" of the owner, so there is nothing to end\. Nothing changed\.$/);
    refused(w, () => say("log", "T1", "--owner", "yes"), /^Error: missing the decision$/);
    assert.equal(say("log", "T1", WAIT, ...NOTE), kept(id, name.toLowerCase()));
    say("log", "T1", "and ask me on Friday", ...NOTE);
    const all = () => { const text = check(id); return `end each "wait" of the owner on T1 with its own line, only when its own condition is met or the owner agrees. ${each(text, wrote(id, WAIT, 0), wrote(id, "and ask me on Friday", 0))}.`; };
    assert.equal(check(id), `T1: chief's step: ${all()}`, "a second note of the owner does not end the first one");
    const stay = () => `Each "wait" of the owner on T1 stays. When its condition is met or the owner agrees, the session that has T1 ends it: ${each(check(id), wrote(id, WAIT, 0), wrote(id, "and ask me on Friday", 0))}.`;
    const writer = id === "C1" ? "C2" : "C1", noted = wrote(writer, "look at the log", 0);
    assert.equal(cli[writer]("log", "T1", "look at the log", ...SAID), `${waits(id, name.toLowerCase())} ${stay()}`);
    assert.equal(check(id), `${bar(noted)} Also ${all()}`);
    assert.equal(say("log", "T1", "Understood. I will wait with it.", ...SAID), `${answered(noted)} ${stay()}`, "a line answers the note of another session, and ends no wait");
    assert.equal(check(id), `T1: chief's step: ${all()}`);
    cli[writer]("log", "T1", "look again", ...SAID);
    say(...printed(check(id))[1]);
    assert.equal(check(id), `T1: chief's step: ${wait(wrote(id, WAIT, 0))}`, "with one open wait, all is as before");
    cli[writer]("log", "T1", "look again", ...SAID);
    assert.equal(say("log", "T1", "the owner said: go on", ...DONE), `${ended(wrote(id, WAIT, 0))} ${answered(wrote(writer, "look again", 0)).slice("logged. ".length)}`);
    assert.equal(check(id), CLEAN);
    refused(w, () => say("log", "T1", "go on", ...DONE), / has no open "wait" of the owner/);
    say("log", "T1", "wait again", ...NOTE);
    assert.equal(check(id), `T1: chief's step: ${wait(wrote(id, "wait again", 0))}`, "a later word starts a new wait, and an ended one stays ended");
    w.set("tasks", "T1", { state: "merged" });
    refused(w, () => say("log", "T1", "go on", ...DONE), / has no open "wait" of the owner/);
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
  c1("gate", "add", "T1", "--question", "Ship it?", "--options", "yes|no", "--recommend", "yes", "--message", QUESTION);
  for (const id of ["G1", "G2"]) w.set("gates", id, { kind: "replace", chief: "C2", options: "approve|decline", recommendation: "approve", question: "Hand T1 from C1 (claude) to C2 (codex)? Runs that end as failed: none. Approve: C2 owns T1. Decline: C1 stays the owning chief. Ref: T1 · C1 (claude) → C2 (codex) · runs none · fresh" });
  assert.match(c1("status"), / · G1 An older sage asked to move T1 to another chief\. An answer moves nothing\. \(default: /, "F-T1668-2");
  assert.equal(claude.sage(["gate", "answer", "G2", "--option", "2", "--project", w.project], w.env), "G2 answered · decline · nothing moved: this question is of an older sage.", "F-T1668-3");
  assert.match(claude.sage(["gate", "answer", "G1", "--option", "1", "--project", w.project], w.env), /^G1 answered · approve · nothing moved: this question is of an older sage\. To take T1 as the owner says, run sage pickup T1 --why/);
  assert.deepEqual([row(w, "tasks", "T1").chief, row(w, "gates", "G1").answer], ["C1", "approve"]);
  c2("pickup", "T1", "--why", "approve");
  assert.equal(row(w, "tasks", "T1").chief, "C2");
});

for (const [name, other] of [["Claude and Codex", codex], ["two Claude sessions", claude]]) test(`T1589: ${name}: the list never offers a task that the owner said to wait with, whoever wrote the words, until the session that has it ends the wait`, (t) => {
  at(t, 0);
  const s = two(t, other), { w, c1, c2 } = s, day = (minute) => `on ${ran(minute).slice(0, 10)} UTC`, SAYS = "wait with this one", why = () => `the owner said "${SAYS}" ${day(0)}, so it waits for the owner's word`;
  const free = () => [...c2("pickup").matchAll(/^\d+\. (T\d+)/gm)].map((m) => m[1]), line = (id) => c2("pickup").split("\nNot free yet:\n")[1]?.split("\n").find((l) => l.startsWith(`- ${id} "`)), minutes = (n) => { at(t, n); s.alive("C1", "C2"); };
  for (const title of ["its own session heard it", "another session heard it", "a note of another session", "nobody has it", "not started"]) s.add(c1, title);
  for (const id of ["T1", "T2", "T3", "T4"]) w.set("tasks", id, { state: "building" });
  w.set("tasks", "T4", { chief: "" });
  c1("log", "T1", SAYS, ...NOTE);
  for (const id of ["T2", "T5"]) assert.match(c2("log", id, SAYS, ...NOTE), /, and no other session takes it without the owner's words, until the session that has it \(.*\) ends the wait: /);
  assert.equal(c2("log", "T4", SAYS, ...NOTE), `logged. The merge of T4 now waits, and no session takes it without the owner's words, until the session that takes it (no session has it now) ends the wait: ${END("T4")}`, "F-T1668-11");
  assert.doesNotMatch(c2("log", "T3", SAYS, ...SAID), /takes it/);
  c2("log", "T1", "a later note of its own", ...SAID);
  for (const words of ["Understood. I will wait with it.", "next: run QA when the owner says"]) for (const id of ["T1", "T2"]) assert.equal(c1("log", id, words, ...SAID).split("The owner's")[1], stays(id).slice("The owner's".length));
  minutes(40);
  const held = (...ids) => { for (const id of ids) { assert.ok(line(id)?.endsWith(` · ${why()}`), c2("pickup")); refused(w, () => c2("pickup", id), (e) => e.message.includes(` is not free: ${why()}. When the owner says in your chat to take it now: sage pickup ${id} --why "<the owner's words>".`)); } };
  assert.deepEqual(free(), ["T3"], "a note of another session keeps no task");
  held("T1", "T2", "T4", "T5");
  assert.doesNotMatch(c2("pickup"), /did not start/, "the task that did not start shows its words, not only a count");
  w.record("C1", stopped);
  assert.deepEqual(free(), ["T3"], "also when the session that has the task stopped");
  held("T1", "T2", "T4", "T5");
  assert.match(c2("pickup", "T4", "--why", "go on with T4"), /^T4 taken by C2 [^\n]*; the owner said: go on with T4\.\n/);
  s.alive("C1");
  const theirs = (id, whose) => refused(w, () => c2("log", id, "go on", ...DONE), (e) => e.message.endsWith(`${whose} Nothing changed. Only the session that has ${id} ends the owner's "wait". When the owner says in your chat to take it: sage pickup ${id} --why "<the owner's words>". Then end the wait: ${END(id)} To pass on the owner's words and take nothing: sage log ${id} "<the words>" --why "<reason>".`));
  theirs("T1", "T1 belongs to chief C1 (claude), not to C2.");
  for (const id of ["T1", "T2"]) c1("log", id, "the owner said: go on", ...DONE);
  c2("log", "T4", "it goes on", ...DONE);
  refused(w, () => c2("pickup", "T1"), new RegExp(`is not free: its last change was at ${clock(40)} UTC, so it is free at ${clock(70)} UTC`));
  minutes(75);
  assert.deepEqual(free().sort(), ["T1", "T2", "T3", "T4"], "an ended wait keeps nothing");
  assert.match(c2("pickup", "T1"), /^T1 taken by C2 /);
  const long = "x".repeat(299) + "\u{1F438}tail";
  c1("log", "T2", "and then wait", ...NOTE);
  c1("log", "T2", long, ...NOTE);
  assert.ok(line("T2").includes(`the owner said "and then wait" ${day(75)} and "${"x".repeat(299)}\u{1F438}…" ${day(75)}, so it waits`), `${line("T2")}: each open note, at most 300 characters of it`);
});

for (const [name, other] of [["Claude and Codex", codex], ["two Claude sessions", claude]]) test(`F-T1589-24: ${name}: a session that follows the refusal of a take passes on "make the button blue", and the task stays free under today's rules`, (t) => {
  at(t, 0);
  const s = two(t, other), { w, c1, c2 } = s, WORDS = "make the button blue";
  s.add(c1, "a", "--priority", "P1");
  const said = (() => { try { return c2("pickup", "T1"); } catch (e) { return e.message; } })();
  const [, id, more] = said.match(/To pass on the owner's words: sage log (T1) "<the words>" --why "<reason>"([^.]*)\./);
  assert.equal(c2("log", id, WORDS, ...SAID, ...more.split(" ").filter(Boolean)), waits("C1", "claude"), "the words reach the session that has the task, and start no wait");
  assert.ok(c2("log", "T1").includes(WORDS));
  at(t, 31);
  s.alive("C1", "C2");
  assert.match(c2("pickup"), /^1\. T1 "/m, "the list offers the task");
  assert.match(c2("pickup", "T1"), /^T1 taken by C2 /, "a free session takes it with no words of the owner");
});

const FRIDAY = "wait until Friday", LAWYER = "wait until the lawyer has read it";
for (const [name, has, hears, other] of [["a Claude session has the task, a Codex session hears the second wait", "C1", "C2", codex], ["a Codex session has the task, a Claude session hears the second wait", "C2", "C1", codex], ["two Claude sessions", "C1", "C2", claude]]) test(`F-T1668-1: ${name}: the end of one wait of the owner leaves the other, for the merge, the list, the take and the session that takes the task`, (t) => {
  at(t, 0);
  const s = two(t, other), { w } = s, tools = { C1: claude, C2: other, C3: claude }, cli = { C1: s.c1, C2: s.c2, C3: w.as(claude, w.chief(claude, "s-c")) }, { cycle, check } = merging(w, tools, cli), holder = cli[has];
  s.add(holder, "a");
  cycle(has);
  holder("log", "T1", FRIDAY, ...NOTE);
  at(t, 1);
  const second = cli[hears]("log", "T1", LAWYER, ...NOTE), friday = wrote(has, FRIDAY, 0), lawyer = wrote(hears, LAWYER, 1);
  at(t, 2);
  const before = bytes(w.dir), answer = tried(() => holder("log", "T1", "it is Friday", ...DONE)), [first] = printed(answer);
  if (first) {
    assert.deepEqual(bytes(w.dir), before, "the refusal changes nothing");
    assert.equal(answer, `T1 has 2 open waits of the owner, and one line ends one of them. Nothing changed. End only one whose own condition is met, or that the owner agrees to end: ${each(answer, friday, lawyer)}.`);
    const done = holder(...first);
    assert.equal(done, `${ended(friday)} T1 still waits for other words of the owner. End each one only when its own condition is met or the owner agrees: ${each(done, lawyer)}.`);
  }
  assert.equal(check(has), `T1: chief's step: ${wait(lawyer)}`, "the lawyer's wait still stops the merge");
  assert.ok(second.endsWith(` ends each wait: ${each(second, friday, lawyer)}.`), second);
  refused(w, () => holder(...first), (e) => e.message.startsWith(`T1 has no open "wait" with the code "${first.at(-1).slice(5)}". Nothing changed. End only one`) && e.message.endsWith(`: ${each(e.message, lawyer)}.`));
  at(t, 40);
  s.alive("C1", "C2", "C3");
  assert.ok(cli.C3("pickup").includes(`the owner said "${LAWYER}" on ${ran(1).slice(0, 10)} UTC, so it waits for the owner's word`));
  refused(w, () => cli.C3("pickup", "T1"), (e) => e.message.includes(`is not free: the owner said "${LAWYER}" on `) && !e.message.includes(FRIDAY));
  cli[hears]("log", "T1", FRIDAY, ...NOTE);
  const again = wrote(hears, FRIDAY, 40), theirs = tried(() => cli.C3("log", "T1", "go on", ...DONE));
  assert.ok(theirs.includes(`Then end only the one that is over: ${each(theirs, lawyer, again)}. To pass on the owner's words and take nothing: sage log T1 "<the words>" --why "<reason>".`), theirs);
  const taken = cli.C3("pickup", "T1", "--why", "take it, but do not merge it yet");
  assert.ok(taken.includes(`\nBefore T1 merges, end each "wait" of the owner on T1 with its own line, only when its own condition is met or the owner agrees. ${each(taken, lawyer, again)}.`), taken);
  assert.ok(taken.split("\n").includes(NO_WAIT("T1")), "F-T1668-5");
  const [ofLawyer, ofFriday] = printed(taken);
  assert.ok(cli.C3(...ofFriday).startsWith(ended(again)));
  assert.equal(cli.C3(...ofLawyer), ended(lawyer));
  assert.doesNotMatch(check("C3"), /"wait"/);
  refused(w, () => cli.C3("log", "T1", "go on", ...DONE), / has no open "wait" of the owner/);
});

for (const [name, other] of [["Claude and Codex", codex], ["two Claude sessions", claude]]) test(`T1668: ${name}: waits with the same words in the same second end one by one, a line on another task ends none, and blank words start and end none`, (t) => {
  at(t, 0);
  const s = two(t, other), { w, c1, c2 } = s, open = (id = "T1") => printed(tried(() => c1("log", id, "go on", "--why", "w", "--owner", "done:"))).map((words) => words.at(-1));
  for (const title of ["a", "b"]) s.add(c1, title);
  for (const blank of ["", " ", "\t \u200b"]) refused(w, () => c1("log", "T1", blank, ...NOTE), /^Error: missing the decision$/);
  for (let i = 0; i < 3; i++) c2("log", "T1", FRIDAY, ...NOTE);
  c1("log", "T2", FRIDAY, ...NOTE);
  const marks = open();
  assert.equal(new Set(marks).size, 3);
  for (const words of [["--owner", "done"], ["--owner", "done:"], ["--owner", "done:1"], ["--owner", open("T2")[0]]]) refused(w, () => c1("log", "T1", "go on", "--why", "w", ...words), /Nothing changed\. End only one/);
  refused(w, () => c1("log", "T1", " ", "--why", "w", "--owner", marks[0]), /^Error: missing the decision$/);
  c1("log", "T1", "go on", "--why", "w", "--owner", marks[1]);
  refused(w, () => c1("log", "T1", "go on", "--why", "w", "--owner", marks[1]), / has no open "wait" with the code /);
  c2("log", "T1", FRIDAY, ...NOTE);
  assert.deepEqual([open().length, open().slice(0, 2), open().includes(marks[1])], [3, [marks[0], marks[2]], false], "a new wait never gets the code of an ended one");
  for (const mark of open()) c1("log", "T1", "go on", "--why", "w", "--owner", mark);
  refused(w, () => c1("log", "T1", "go on", ...DONE), /^Error: T1 has no open "wait" of the owner/);
  assert.equal(open("T2").length, 1, "F-T1668-8: the ends on T1 leave the wait on T2");
  for (let i = 0; i < 2; i++) {
    assert.ok(c1("log", "T2", "go on", ...DONE).startsWith("logged. The owner's \"wait\" on T2 ends: "), "F-T1668-12: each later wait ends too");
    refused(w, () => c1("log", "T2", "go on", ...DONE), / has no open "wait" of the owner/);
    c1("log", "T2", LAWYER, ...NOTE);
  }
});

test("T1668: a mark of the sage before ends each wait before it, and an ended task has no open wait for any session", (t) => {
  at(t, 0);
  const s = two(t, claude), { w, c1, c2 } = s, { check } = merging(w, { C1: claude }, { C1: c1 }), file = join(w.dir, "decisions.tsv");
  s.add(c1, "a");
  for (const words of [FRIDAY, LAWYER]) c1("log", "T1", words, ...NOTE);
  const cols = readFileSync(file, "utf8").split("\n")[0].split("\t"), old = { at: ran(0), task: "T1", decision: "go on", why: "chat", by: "own C1", handover: '{"owner":"done"}' };
  writeFileSync(file, `${readFileSync(file, "utf8")}${cols.map((c) => old[c] ?? "").join("\t")}\n`);
  refused(w, () => c1("log", "T1", "go on", ...DONE), / has no open "wait" of the owner/);
  c1("log", "T1", "wait again", ...NOTE);
  assert.ok(c1("log", "T1", "go on", ...DONE).startsWith(ended(wrote("C1", "wait again", 0))));
  assert.equal(w.rows("decisions").at(-1).handover, '{"owner":"done"}', "with one open wait, the mark is the one of before");
  c1("log", "T1", FRIDAY, ...NOTE);
  at(t, 40);
  s.alive("C1", "C2");
  assert.match(tried(() => c2("pickup", "T1")), /the owner said "wait until Friday"/);
  for (const state of ["merged", "concluded", "abandoned"]) {
    w.set("tasks", "T1", { state });
    refused(w, () => c1("log", "T1", "go on", ...DONE), /^Error: T1 has no open "wait" of the owner/);
    assert.doesNotMatch(check("C1"), /"wait"/);
  }
  assert.match(c2("pickup", "T1"), /^T1 taken by C2 /, "F-T1668-9");
});

test("F-T1668-10: on a logbook that is not shared, the refusal of a wait names the lines that keep the owner's words and hold the task, and both work", (t) => {
  const base = tempDir("sage-pickup-", t), env = homeEnv(base, { SAGE_WORKTREES: join(base, "worktrees") }), project = join(base, "project");
  mkdirSync(project);
  const say = (...args) => claude.sage([...args, "--project", project], env);
  say("init");
  say("task", "add", "--name", tname(), "--title", "a", ...ADD);
  const w = { dir: claude.storeDir(project, env) }, row = () => claude.read(w.dir, "tasks")[0];
  refused(w, () => say("log", "T1", FRIDAY, ...NOTE), /This logbook is not shared\. Keep the owner's words with sage log T1 "<the words>" --why "<reason>": that line holds no merge\. In building, sage task T1 set state=held holds it\. In a later state nothing holds it, so do not merge before the owner agrees\. Leave --owner out /);
  assert.equal(say("log", "T1", "<the words>", "--why", "<reason>"), "logged");
  const file = join(w.dir, "tasks.tsv");
  writeFileSync(file, readFileSync(file, "utf8").replace("\tframed\t", "\tbuilding\t"));
  say("task", "T1", "set", "state=held");
  assert.equal(row().state, "held");
  assert.throws(() => say("merge-check", "--sha", SHA), /./);
});

test("T1589: an owner's note of an older sage has no mark, so any later line of its session still answers it", (t) => {
  at(t, 0);
  const s = two(t), { w, c1, c2 } = s, { cycle, check } = merging(w, { C1: claude }, { C1: c1 }), file = join(w.dir, "decisions.tsv");
  s.add(c1, "a");
  cycle("C1");
  c1("log", "T1", WAIT, ...NOTE);
  writeFileSync(file, readFileSync(file, "utf8").replace(/\t[^\t\n]*owner[^\t\n]*yes[^\t\n]*(?=\n|\t)/, "\t"));
  assert.equal(check("C1"), bar(wrote("C1", WAIT, 0)));
  refused(w, () => c1("log", "T1", "go on", ...DONE), / has no open "wait" of the owner/);
  assert.equal(c1("log", "T1", "the owner said: go on", ...SAID), answered(wrote("C1", WAIT, 0)));
  assert.equal(check("C1"), CLEAN);
});

test("T1589: the owner's answer on the board to a stopped session's question does not send the next session to a task that waits for the owner's word", (t) => {
  const s = two(t), { w, c1 } = s;
  s.add(c1, "a");
  c1("gate", "add", "T1", "--question", "Ship it?", "--options", "yes|no", "--recommend", "yes", "--message", QUESTION);
  c1("log", "T1", "wait with T1", ...NOTE);
  w.record("C1", stopped);
  claude.sage(["gate", "answer", "G1", "--option", "1", "--via", "board", "--project", w.project], w.env);
  assert.match(codex.pickupAnswers(w.project, "s-b", w.env)[0], /whose session stopped: it is not free: the owner said "wait with T1" on \S+ UTC, so it waits for the owner's word\. When the owner says in your chat to take it: sage pickup T1 --why/);
});

test("T1589: the rows and questions of an older sage's takeover are plain text: the trail shows them, the board says that an answer moves nothing, and no fresh cycle comes from them", (t) => {
  const s = two(t), { w, c1 } = s, ASK = "Hand T1 from C2 (codex) to C1 (claude)? Runs that end as failed: none. Approve: C1 owns T1. Decline: C2 stays the owning chief. Ref: T1 · C2 (codex) → C1 (claude) · runs none · fresh";
  s.add(c1, "a");
  merging(w, { C1: claude }, { C1: c1 }).cycle("C1");
  c1("gate", "add", "T1", "--question", "Ship it?", "--options", "yes|no", "--recommend", "yes", "--message", QUESTION);
  w.set("gates", "G1", { kind: "replace", chief: "C1", options: "approve|decline", recommendation: "approve", question: ASK });
  for (const mark of [NOTE, DONE]) c1("log", "T1", "a wait that ended", ...mark);
  const file = join(w.dir, "decisions.tsv"), text = readFileSync(file, "utf8"), cols = text.split("\n")[0].split("\t"), time = ran(1);
  const rows = [{ task: "T1", decision: `${ASK} → approve`, why: "the user's answer" }, { task: "", decision: "pick-up from C2 to C1", why: "pick-up", handover: JSON.stringify({ from: "C2", to: "C1", tasks: ["T9"], lost: ["R1"], gates: [] }) }, { task: "T1", decision: "a damaged cell", why: "w", handover: "{" }];
  writeFileSync(file, text + rows.map((r) => cols.map((c) => ({ at: time, ...r })[c] ?? "").join("\t") + "\n").join(""));
  assert.deepEqual(w.rows("decisions").slice(-3).map((d) => d.handover ?? ""), rows.map((r) => r.handover ?? ""), "the old typed cell and the damaged cell are in the logbook");
  assert.equal(merging(w, { C1: claude }, { C1: c1 }).check("C1"), CLEAN);
  assert.ok(claude.sage(["log", "T1", "--project", w.project], w.env).includes(`${ASK} → approve`));
  assert.match(c1("pickup"), /^No task is free now\./);
  const now = Date.now(), model = buildBoardModel(readBoardSources([{ id: "shared", path: w.env.SAGE_SHARED_HOME, label: "shared" }], { now }), { now: new Date(now).toISOString() }), [need] = boardOverview(model).needs;
  assert.deepEqual([need.question, need.recommendation, need.options, need.owner], ["An older sage asked to move this task to another chief. An answer only closes the question and moves nothing. To move the task, tell any chat to take it.", null, ["approve", "decline"], "C1"], "an open one promises no move");
  assert.match(renderBoardText(model), /An answer only closes the question and moves nothing\./);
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

test("F-T1581-78: the merge hook of Claude refuses with the owner's words until the session that took the task ends the wait", (t) => {
  const s = two(t, claude), { w, c1, c2 } = s, { merge, say } = hookOf(w);
  for (const prompt of ["sage mode", "autopilot on"]) say(prompt, "s-b");
  s.add(c1, "a");
  merging(w, { C1: claude }, { C1: c1 }).cycle("C1");
  c1("log", "T1", WAIT, ...NOTE);
  c1("log", "T1", "an ordinary line", "--why", "w");
  w.record("C1", stopped);
  c2("pickup", "T1", "--why", "take T1");
  c2("log", "T1", "Understood. I will wait with it.", ...SAID);
  assert.match(merge("s-b"), /T1: chief's step: end the owner's "wait" on T1\. C1 wrote "the owner said: do not merge T1 before Friday" \(said in the chat\) at \S+\. Do this only when /);
  c2("log", "T1", "the owner said: go on", ...DONE);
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
