import "./test-env.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BARS, armOf, chances, decide, resultLine } from "../plugins/sage/core/scorecard.mjs";
import { argvFor } from "../plugins/sage-codex/mcp/tools.mjs";

const TOOL = fileURLToPath(new URL("../plugins/sage/skills/sage/sage.mjs", import.meta.url));
const OUTPUT = process.env.SCORECARD_LOG;

const BASE_30_DAYS = { repair: 0.448, findings: 0.368, ciFail: 0.311, after: 0.019 };
const STOP_LINES_OF_T1425 = {
  repair: [[10, 4, 10], [20, 9, 18], [30, 13, 25], [50, 22, 37], [100, 45, 67], [200, 90, 121]],
  findings: [[10, 4, 19], [20, 7, 25], [30, 11, 32], [50, 18, 43], [100, 37, 69], [200, 74, 117]],
  ciFail: [[10, 3, 10], [20, 6, 16], [30, 9, 21], [50, 16, 31], [100, 31, 53], [200, 62, 92]],
  after: [[10, 0, 5], [20, 0, 7], [30, 1, 9], [50, 1, 10], [100, 2, 12], [200, 4, 16]],
};

test("T1428: the harm stop gives T1425's stop lines in counts (data/stop-rule.json, the base arm at its 30-day base; a count bar's squares are count × (1 + base)) at 10, 20, 30, 50, 100 and 200 PRs in each arm, for each bar", () => {
  for (const bar of BARS) for (const [n, base, stopAt] of STOP_LINES_OF_T1425[bar.key]) {
    assert.equal(Math.round(BASE_30_DAYS[bar.key] * n), base, `${bar.key} at ${n}: the base arm at its base`);
    const arm = (k) => ({ sum: k, squares: bar.kind === "count" ? k * (1 + BASE_30_DAYS[bar.key]) : k, n });
    assert.ok(chances(bar, arm(stopAt), arm(base)).worse >= bar.harm, `${bar.key} at ${n}: ${stopAt} in the trial arm stops`);
    assert.ok(chances(bar, arm(stopAt - 1), arm(base)).worse < bar.harm, `${bar.key} at ${n}: ${stopAt - 1} in the trial arm does not stop`);
  }
});

test("T1428: two trials split the tasks independently, and each splits them about in half", () => {
  const ids = Array.from({ length: 4000 }, (_, i) => `T${i + 1}`), cells = { "base base": 0, "base trial": 0, "trial base": 0, "trial trial": 0 };
  for (const id of ids) cells[`${armOf("T1433", id)} ${armOf("T1434", id)}`]++;
  for (const [cell, n] of Object.entries(cells)) assert.ok(n > 900 && n < 1100, `${cell}: ${n} of 4000, about a quarter`);
  assert.equal(armOf("T1433", "T77"), armOf("T1433", "T77"), "the same task and trial always get the same arm");
});

const pr = (v) => ({ at: 0, repair: 0, findings: 0, ciFail: 0, after: 0, ...v });
const prs = (n, v) => Array.from({ length: n }, () => pr(v));
const builds = (n, minutes, tokens = 40000) => Array.from({ length: n }, (_, i) => ({ at: i, minutes: minutes + (i % 5), tokens: tokens + 100 * (i % 7) }));
const data = (base, trial, b = [], t = []) => ({ tasks: { base: base.length, trial: trial.length }, prs: { base, trial }, builds: { base: b, trial: t } });
const line = (d) => resultLine({ task: "T9", sizes: ["small", "tiny"], risk: "any", started: "2026-12-11T00:00:00Z" }, "Brief budget", d, decide(d));

test("T1428: a harm stop comes at the first check of 10 PRs in each arm where a bar is surely worse, and the line names the bar and its chance", () => {
  const d = data([...prs(10, {}), ...prs(10, {})], [...prs(10, {}), ...prs(10, { repair: 1 })]);
  assert.equal(decide(d).result, "harm stop");
  assert.equal(decide(d).at, 20, "the first 10 PRs of each arm are the same, so the stop comes at 20");
  assert.match(line(d), /^T9 Brief budget: harm stop at 20 PRs in each arm: repair rounds worse in the trial arm, chance \d+\.\d\d% \(estimate\) · measured, base and trial: 20 and 20 PRs merged of 20 and 20 tasks · repair rounds 0% and 50% harm · /);
});

test("T1428: keep needs all four bars held at a hold check and lower build minutes; with no speed gain, the trial is dropped at 630 PRs", () => {
  const fast = data(prs(160, {}), prs(160, {}), builds(40, 30), builds(40, 15));
  assert.deepEqual([decide(fast).result, decide(fast).at, decide(fast).states], ["keep", 160, ["held", "held", "held", "held"]]);
  assert.match(line(fast), /: keep at 160 PRs in each arm: all four bars held, and the build minutes are lower \(one-sided 5%\) · /);
  const same = data(prs(160, {}), prs(160, {}), builds(40, 30), builds(40, 30));
  assert.equal(decide(same).result, "trial", "held, but no speed gain yet: the trial goes on");
  const end = data(prs(630, {}), prs(630, {}), builds(40, 30), builds(40, 30));
  assert.equal(decide(end).result, "drop");
  assert.match(line(end), /: drop at 630 PRs in each arm: the build minutes are not lower · /);
});

test("T1428: a bar that does not hold by 630 PRs in each arm drops the trial, and the line names it", () => {
  const worse = (n) => Array.from({ length: 630 }, (_, i) => pr({ repair: i % 100 < n ? 1 : 0 }));
  const d = data(worse(45), worse(50), builds(40, 30), builds(40, 15));
  assert.equal(decide(d).result, "drop");
  assert.match(line(d), /: drop at 630 PRs in each arm: repair rounds did not hold · /);
});

test("T1428: the trial is dropped when, after 30 builds in each arm, base ÷ trial output tokens is under 0.87", () => {
  const d = data(prs(20, {}), prs(20, {}), builds(30, 30, 40000), builds(30, 20, 60000));
  assert.equal(decide(d).result, "drop");
  assert.match(line(d), /: drop: output tokens base ÷ trial 0\.67 after 30 builds in each arm \(measured; the floor is 0\.87\) · /);
  assert.equal(decide(data(prs(20, {}), prs(20, {}), builds(29, 30, 40000), builds(29, 20, 60000))).result, "trial", "before 30 builds in each arm, no token drop");
});

test("T1428: a trial that goes on names each bar's state and the next check; failed CI that GitHub did not give is not read, never 0%", () => {
  const d = data(prs(13, { ciFail: null }), prs(12, { ciFail: null }), builds(3, 30), builds(2, 20));
  assert.equal(line(d), "T9 Brief budget: trial · measured, base and trial: 13 and 12 PRs merged of 13 and 12 tasks · repair rounds 0% and 0% holding · medium or high verdicts a PR 0.00 and 0.00 holding · failed CI not read and not read not read · after the merge 0% and 0% holding · build minutes 31 and 21, output tokens 40k and 40k (medians) · next check at 20 PRs in each arm, hold check at 160");
  assert.doesNotMatch(line(d), /\b[RGF]\d+\b/, "no raw id but the task id");
});

function scratchLogbookWithFakeGh(t) {
  const dir = mkdtempSync(join(tmpdir(), "sage-scorecard-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const project = join(dir, "project"), answers = join(dir, "gh.json"), log = join(dir, "gh.log");
  execFileSync("git", ["init", "-q", "-b", "main", project]);
  const env = { ...process.env, HOME: join(dir, "home"), SAGE_HOME: join(dir, "sage"), SAGE_TEST_GH: answers };
  const run = (...args) => spawnSync(process.execPath, [TOOL, ...args, "--project", project], { encoding: "utf8", env, timeout: 60_000 });
  const said = [];
  const cli = (...args) => {
    const r = run(...args);
    assert.equal(r.status, 0, `sage ${args.join(" ")}: ${r.stderr}`);
    said.push(`$ sage ${args.join(" ")}\n${r.stdout.trim()}`);
    return r.stdout.trim();
  };
  const refused = (...args) => {
    const r = run(...args);
    assert.equal(r.status, 1, `sage ${args.join(" ")} is refused: ${r.stdout}`);
    said.push(`$ sage ${args.join(" ")}\n(refused) ${r.stderr.trim()}`);
    return r.stderr.trim();
  };
  const add = (name, size = "small", risk) => cli("task", "add", "--name", name, "--title", name, "--size", size, "--priority", "P2", ...(risk ? ["--risk", risk] : []));
  const gh = (value) => writeFileSync(answers, JSON.stringify({ log, ...value }));
  cli("init");
  const book = cli("logbook");
  const table = (name) => { const [head, ...rows] = readFileSync(join(book, `${name}.tsv`), "utf8").trimEnd().split("\n"); const cols = head.split("\t"); return { cols, rows: rows.map((r) => Object.fromEntries(cols.map((c, i) => [c, r.split("\t")[i] ?? ""]))) }; };
  const save = (name, { cols: had, rows }) => { const cols = [...new Set([...had, ...rows.flatMap(Object.keys)])]; writeFileSync(join(book, `${name}.tsv`), [cols.join("\t"), ...rows.map((r) => cols.map((c) => r[c] ?? "").join("\t"))].join("\n") + "\n"); };
  return { project, log, book, said, run, cli, refused, add, gh, table, save };
}
const hour = (h) => new Date(Date.now() - h * 36e5).toISOString().slice(0, 19) + "Z";

test("T1428: trial start, the arm at framing, trial list and scorecard work on a scratch logbook with a fake gh", (t) => {
  const { project, log, book, said, run, cli, add, gh, table, save } = scratchLogbookWithFakeGh(t);
  add("Brief budget");
  add("Lighter model");
  assert.doesNotMatch(add("Framed before"), /trial/, "a task framed before a trial starts is in neither arm");
  assert.match(cli("trial", "start", "T1"), /^trial T1 started · it covers small and tiny tasks, with or without a risk flag: each one framed from now on gets its arm at framing; a task framed before now is in neither arm$/);
  assert.match(cli("trial", "start", "T2", "--risk", "none"), /^trial T2 started · it covers small and tiny tasks, with no risk flag: /);
  assert.equal(run("trial", "start", "T1").status, 1, "a trial runs once");
  const flagged = add("Flagged task", "small", "data");
  assert.match(flagged, / · trial T1: (base|trial) arm, so brief it with(out)? the change of T1$/, "a task with a risk flag joins a trial for any task");
  assert.doesNotMatch(flagged, /trial T2/, "and stays out of a trial for tasks with no risk flag");
  assert.doesNotMatch(add("Large task", "large"), /trial/, "a size that the trial does not cover is in neither arm");
  const arms = new Map();
  for (let i = 0; i < 40; i++) {
    const out = add(`Small ${i}`), id = /^(T\d+) framed/.exec(out)[1];
    arms.set(id, [...out.matchAll(/trial (T[12]): (base|trial) arm/g)].map((m) => m[2]));
    assert.equal(arms.get(id).length, 2, `${id} gets an arm of each trial`);
  }
  const alike = [...arms.values()].filter(([a, b]) => a === b).length;
  assert.ok(alike >= 6 && alike <= 34, `the two trials split apart: ${alike} of 40 tasks have the same arm in both`);
  const list = cli("trial", "list").split("\n");
  assert.match(list[0], /^T1 Brief budget · started \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ · covers small and tiny tasks, with or without a risk flag · tasks in each arm: base (\d+), trial (\d+) · running$/);
  const [, b1, t1] = /base (\d+), trial (\d+)/.exec(list[0]);
  assert.equal(Number(b1) + Number(t1), 41, "the flagged task and the 40 small tasks; not the task framed before, nor the large one");
  assert.match(list[1], /^T2 Lighter model · .* · covers small and tiny tasks, with no risk flag · tasks in each arm: base \d+, trial \d+ · running$/);

  const t1Arm = new Map(table("decisions").rows.flatMap((d) => (/^trial T1 arm (base|trial)$/.exec(d.decision) ? [[d.task, d.decision.split(" ").at(-1)]] : [])));
  const tasks = table("tasks"), decisions = table("decisions"), runs = table("runs");
  let n = 0;
  for (const task of tasks.rows.filter((r) => t1Arm.has(r.id))) {
    const arm = t1Arm.get(task.id);
    Object.assign(task, { state: "merged", branch: `claude/${task.id.toLowerCase()}`, pr: String(100 + ++n), round: arm === "trial" ? "1" : "0" });
    decisions.rows.push({ at: hour(480), task: task.id, decision: "state merged", why: "task set" });
    runs.rows.push({ id: `R${n}`, task: task.id, role: "implementer", round: "0", status: "done", started: hour(481), ended: hour(481 - (arm === "trial" ? 0.25 : 0.5)), spend_output: "40000" });
  }
  const ledger = table("ledger"), [firstBase] = tasks.rows.filter((r) => t1Arm.get(r.id) === "base"), [firstTrial] = tasks.rows.filter((r) => t1Arm.get(r.id) === "trial");
  for (const kind of ["findings", "qa-fail", "review-clean"]) ledger.rows.push({ task: firstBase.id, pr: firstBase.pr, sha: "a".repeat(40), kind, cycle: "1", run: "", at: hour(2.5) });
  save("tasks", tasks); save("decisions", decisions); save("runs", runs); save("ledger", ledger);
  const fix = /^(T\d+) framed/.exec(cli("task", "add", "--name", "A fix", "--title", "A fix", "--size", "tiny", "--priority", "P1", "--kind", "bug-fix"))[1];
  cli("task", fix, "set", `cause=PR ${firstTrial.pr}`);
  const later = table("decisions");
  Object.assign(later.rows.find((d) => d.task === fix && d.decision === "task added"), { at: hour(470) });
  save("decisions", later);
  const [, secondTrial] = tasks.rows.filter((r) => t1Arm.get(r.id) === "trial"), git = (...args) => execFileSync("git", ["-C", project, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args]);
  git("commit", "-q", "--allow-empty", "-m", `Revert "Small task (#${firstBase.pr})" (#${secondTrial.pr})`);
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  const nb = tasks.rows.filter((r) => t1Arm.get(r.id) === "base").length, nt = tasks.rows.filter((r) => t1Arm.get(r.id) === "trial").length;
  gh({ failedBranches: tasks.rows.filter((r) => t1Arm.get(r.id) === "base").map((r) => r.branch) });
  const card = cli("scorecard").split("\n");
  assert.match(card[0], new RegExp(String.raw`^T1 Brief budget: harm stop at 10 PRs in each arm: repair rounds worse in the trial arm, chance \d+\.\d\d% \(estimate\) · measured, base and trial: \d+ and \d+ PRs merged of \d+ and \d+ tasks · repair rounds 0% and 100% harm · medium or high verdicts a PR ${(2 / nb).toFixed(2)} and 0.00 holding · failed CI 100% and 0% holding · after the merge ${Math.round(100 / nb)}% and ${Math.round(100 / nt)}% holding · build minutes 30 and 15, output tokens 40k and 40k \(medians\)$`));
  assert.match(card[1], /^T2 Lighter model: (trial|harm stop) · /, "T2 has its own split, so T1's harm is not its own");
  assert.deepEqual(readFileSync(log, "utf8").trim().split("\n"), [`actions/runs?event=pull_request&status=failure&created=${encodeURIComponent(">=")}${list[0].slice(list[0].indexOf("started ") + 8, list[0].indexOf("started ") + 18)}&per_page=100`], "one read of GitHub's failed runs");

  assert.match(cli("trial", "stop", "T1", "--why", "a harm stop"), /^trial T1 ended/);
  assert.doesNotMatch(add("After the stop"), /trial T1/, "a task framed after the stop gets no arm of it");
  assert.match(cli("scorecard").split("\n")[0], / · ended \d{4}-\d\d-\d\d: a harm stop$/);
  if (OUTPUT) appendFileSync(OUTPUT, `${said.join("\n\n")}\n`);
});

test("T1428 flow: refused trial commands change nothing; no trials, and a trial with no merged PR, read no GitHub; every framing prints the arm; a size change keeps the arm; a damaged trials.json adds no task", (t) => {
  const { log, book, said, cli, refused, add, table, save } = scratchLogbookWithFakeGh(t);
  assert.equal(cli("scorecard"), "no trials");
  assert.equal(cli("trial", "list"), "no trials");
  add("Speed change");
  assert.match(refused("trial", "start", "T1", "--sizes", "medium"), /--sizes takes tiny, small or large/);
  assert.match(refused("trial", "start", "T1", "--sizes", ""), /--sizes takes tiny, small or large/);
  assert.match(refused("trial", "start", "T1", "--risk", "some"), /--risk takes any .* or none/);
  assert.match(refused("trial", "stop", "T1", "--why", "done"), /T1 has no running trial/);
  assert.match(refused("trial", "stop", "T99", "--why", "done"), /T99/);
  assert.equal(cli("trial", "list"), "no trials", "a refused start writes no trial");
  cli("trial", "start", "T1");
  assert.match(refused("trial", "start", "T1"), /a trial runs once/);
  assert.match(refused("trial", "stop", "T1"), /--why/);
  assert.match(cli("trial", "list"), / · running$/, "a stop with no reason does not end the trial");

  const [a, b] = [add("First"), add("Second")].map((out) => /^(T\d+) framed .* · trial T1: (base|trial) arm/.exec(out).slice(1));
  const tasks = table("tasks");
  tasks.rows.find((r) => r.id === a[0]).size = "large";
  save("tasks", tasks);
  const arms = () => table("decisions").rows.filter((d) => /^trial T1 arm /.test(d.decision)).map((d) => `${d.task} ${d.decision}`);
  assert.deepEqual(arms(), [`${a[0]} trial T1 arm ${a[1]}`, `${b[0]} trial T1 arm ${b[1]}`], "a task keeps the arm of its framing when its size changes");
  const n = { base: 0, trial: 0 };
  for (const [, arm] of [a, b]) n[arm]++;
  assert.match(cli("trial", "list"), new RegExp(`tasks in each arm: base ${n.base}, trial ${n.trial} · running$`));
  assert.equal(cli("scorecard"), `T1 Speed change: trial · measured, base and trial: 0 and 0 PRs merged of ${n.base} and ${n.trial} tasks · repair rounds none and none holding · medium or high verdicts a PR none and none holding · failed CI none and none holding · after the merge none and none holding · build minutes none and none, output tokens none and none (medians) · next check at 10 PRs in each arm, hold check at 160`);
  assert.throws(() => readFileSync(log), /ENOENT/, "with no merged PR in an arm, the scorecard reads nothing from GitHub");

  cli("finding", "add", b[0], "--source", "owner", "--severity", "low", "--summary", "a later fix");
  assert.match(cli("finding", "move", b[0], `F-${b[0]}-1`, "--to", "Later fix", "--why", "after the merge"), /moved to (T\d+) as F-T\d+-1 · T\d+ framed · small · route [^·]+ · P2 · trial T1: (base|trial) arm, so brief it with(out)? the change of T1/, "finding move --to prints the arm of the task that it frames");

  const before = ["tasks", "decisions"].map((name) => readFileSync(join(book, `${name}.tsv`), "utf8"));
  writeFileSync(join(book, "trials.json"), "{ not json");
  assert.match(refused("task", "add", "--name", "Damaged", "--title", "Damaged", "--size", "small", "--priority", "P2"), /trials\.json is damaged, so sage cannot read the trials\. Nothing changed\./);
  assert.deepEqual(["tasks", "decisions"].map((name) => readFileSync(join(book, `${name}.tsv`), "utf8")), before, "nothing changed: no task row and no decision row");
  if (OUTPUT) appendFileSync(OUTPUT, `${said.join("\n\n")}\n`);
});

function cleanFastTrialOf160MergedPRsAnArm(t, mergedDaysAgo) {
  const s = scratchLogbookWithFakeGh(t), days = mergedDaysAgo;
  s.add("Speed change");
  s.cli("trial", "start", "T1");
  const tasks = s.table("tasks"), decisions = s.table("decisions"), runs = s.table("runs"), route = tasks.rows[0].route;
  for (let i = 0; i < 320; i++) {
    const id = `T${i + 2}`, arm = i % 2 ? "trial" : "base";
    tasks.rows.push({ id, title: `Small ${i}`, size: "small", risk: "", route, state: "merged", branch: `claude/${id.toLowerCase()}`, pr: String(100 + i), round: "0" });
    decisions.rows.push({ at: hour(days * 24 + 2), task: id, decision: "task added", why: "framed" }, { at: hour(days * 24 + 2), task: id, decision: `trial T1 arm ${arm}`, why: "the split" }, { at: hour(days * 24), task: id, decision: "state merged", why: "task set" });
    const minutes = (arm === "trial" ? 15 : 30) + (i % 5);
    runs.rows.push({ id: `R${i + 1}`, task: id, role: "implementer", round: "0", status: "done", started: hour(days * 24 + 1), ended: new Date(Date.parse(hour(days * 24 + 1)) + minutes * 6e4).toISOString().slice(0, 19) + "Z", spend_output: "40000" });
  }
  s.save("tasks", tasks); s.save("decisions", decisions); s.save("runs", runs);
  return s;
}
const CLEAN = "repair rounds 0% and 0% held · medium or high verdicts a PR 0.00 and 0.00 held";

test("T1428 flow: failed CI that GitHub does not give in full is not read, and the trial never keeps: gh fails, gives garbage, or lists fewer runs than its count (its cap of 1,000)", (t) => {
  const { gh, cli, said } = cleanFastTrialOf160MergedPRsAnArm(t, 30);
  gh({ failedBranches: [] });
  assert.equal(cli("scorecard"), `T1 Speed change: keep at 160 PRs in each arm: all four bars held, and the build minutes are lower (one-sided 5%) · measured, base and trial: 160 and 160 PRs merged of 160 and 160 tasks · ${CLEAN} · failed CI 0% and 0% held · after the merge 0% and 0% held · build minutes 32 and 17, output tokens 40k and 40k (medians)`, "the control: a full list keeps");
  gh({ runPages: [{ total: 150, branches: Array(100).fill("claude/elsewhere") }, { total: 150, branches: Array(50).fill(null) }] });
  assert.match(cli("scorecard"), /^T1 Speed change: keep at 160 /, "a full list over two pages keeps too");
  const cases = {
    "gh fails": { fail: "actions/runs" },
    "gh gives text that is not JSON": { runsText: "502 Bad Gateway\n" },
    "gh gives JSON that is not a page": { runsText: "5\n" },
    "gh gives a page with no count": { runsText: `${JSON.stringify({ branches: ["claude/t2"] })}\n` },
    "gh gives no page": { runsText: "" },
    "GitHub lists 1,000 of its 1,500 failed runs": { runPages: Array.from({ length: 10 }, () => ({ total: 1500, branches: Array(100).fill("claude/elsewhere") })) },
  };
  for (const [what, answer] of Object.entries(cases)) {
    gh(answer);
    assert.equal(cli("scorecard"), `T1 Speed change: trial · measured, base and trial: 160 and 160 PRs merged of 160 and 160 tasks · ${CLEAN} · failed CI not read and not read not read · after the merge 0% and 0% held · build minutes 32 and 17, output tokens 40k and 40k (medians) · next check at 170 PRs in each arm, hold check at 320`, what);
  }
  if (OUTPUT) appendFileSync(OUTPUT, `${said.join("\n\n")}\n`);
});

test("T1428 flow: the bar after the merge counts a PR only after the 14 days that follow its merge, so a trial of PRs merged 3 days ago does not keep yet", (t) => {
  const { gh, cli, said } = cleanFastTrialOf160MergedPRsAnArm(t, 3);
  gh({ failedBranches: [] });
  assert.equal(cli("scorecard"), `T1 Speed change: trial · measured, base and trial: 160 and 160 PRs merged of 160 and 160 tasks · ${CLEAN} · failed CI 0% and 0% held · after the merge none and none holding · build minutes 32 and 17, output tokens 40k and 40k (medians) · next check at 170 PRs in each arm, hold check at 320`);
  if (OUTPUT) appendFileSync(OUTPUT, `${said.join("\n\n")}\n`);
});

test("T1428: Codex's trial tool gives the same command as Claude's", () => {
  assert.deepEqual(argvFor("trial", { project: "/p", action: "start", task: "T5", sizes: "small", risk: "none" }), ["trial", "start", "T5", "--sizes=small", "--risk=none", "--project=/p"]);
  assert.deepEqual(argvFor("trial", { project: "/p", action: "stop", task: "T5", why: "kept" }), ["trial", "stop", "T5", "--why=kept", "--project=/p"]);
});

test("T1433: the chief's brief guidance keys on the arm that the framing line prints: in the trial arm of T1433, BUDGET names the files, the test and a line budget; in the base arm it stays as the template says; the lead passes them on (Claude and Codex)", async (t) => {
  const { cli, add, table, save } = scratchLogbookWithFakeGh(t);
  add("Brief budget");
  const tasks = table("tasks");
  tasks.rows[0].id = "T1433";
  save("tasks", tasks);
  cli("trial", "start", "T1433");
  const printed = new Map();
  for (let i = 0; printed.size < 2 && i < 30; i++) {
    const [, line, arm] = / · (trial T1433: (base|trial) arm)/.exec(add(`Small ${i}`)) ?? assert.fail("a small task framed in the trial prints its arm of T1433");
    printed.set(arm, `\`${line}\``);
  }
  const { handle } = await import("../plugins/sage-codex/hooks/sage-codex-hook.mjs");
  const built = (rel) => readFileSync(fileURLToPath(new URL(`../plugins/${rel}`, import.meta.url)), "utf8");
  const chiefs = {
    claude: built("sage/agents/chief-of-staff.md"),
    codex: handle({ hook_event_name: "UserPromptSubmit", session_id: "t1433", prompt: "sage mode" }, {}).hookSpecificOutput.additionalContext,
  };
  for (const [provider, text] of Object.entries(chiefs)) {
    const paragraph = text.split(/\n\s*\n/).find((p) => p.includes(printed.get("trial"))) ?? assert.fail(`${provider}: the chief's text names the trial arm as the framing line prints it, ${printed.get("trial")}`);
    const trialRule = paragraph.slice(paragraph.indexOf(printed.get("trial")), paragraph.indexOf(printed.get("base")));
    for (const part of [/\bBUDGET\b/, /\bfiles\b/, /\btest\b/, /\bline budget\b/]) assert.match(trialRule, part, `${provider}: in the trial arm, the brief's BUDGET names the files, the test and a line budget`);
    assert.match(paragraph, new RegExp(`${printed.get("base").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^.]*BUDGET stays as the template says`), `${provider}: in the base arm, BUDGET stays as today`);
  }
  assert.match(built("sage/agents/lead.md"), /the implementer's run: [^\n]*, and the sage's brief for the task\./, "claude: the lead gives the implementer the chief's brief whole, with its BUDGET");
  assert.match(built("sage-codex/core/roles/lead.md"), /BUDGET names files, a test and a line budget, put them in its BUDGET unchanged/, "codex: the lead, which writes the implementer's brief, passes the trial arm's BUDGET on");
  assert.match(built("sage-codex/skills/sage/references/briefs.md"), /^BUDGET .*trial arm of T1433.*files, the test and a line budget/m, "codex: the brief reference's BUDGET line points to the trial arm");
});
