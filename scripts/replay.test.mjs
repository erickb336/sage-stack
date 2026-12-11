import "./test-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { briefFor, loadManifest, replay, score, scoreFolder, wilson } from "./replay.mjs";

const scratch = () => mkdtempSync(join(tmpdir(), "sage-replay-"));
const SHA_A = "a".repeat(40), SHA_B = "b".repeat(40), SHA_C = "c".repeat(40);
const KNOWN = {
  id: "K1", kind: "known", task: "T1", pr: 1, head: SHA_A, base: SHA_C, goal: "Read the rows file", acceptance: "1. Every row of the file is read.", reason: "a reviewer found it",
  known: { key: "F-T1-1", severity: "medium", role: "code-reviewer", class: "J", file: "a.mjs", cause: "the parser drops the last row", text: "- F1 medium a.mjs:2 the loop stops one row early, so the parser drops the last row of every file" },
};
const CLEAN = { id: "C1", kind: "clean", task: "T2", pr: 2, head: SHA_B, base: SHA_C, goal: "Rename a label", acceptance: "", reason: "merged clean" };
const manifestFile = (picks) => { const file = join(scratch(), "manifest.json"); writeFileSync(file, JSON.stringify({ version: 1, picks })); return file; };

test("the shipped manifest loads: 20 known heads over several classes and roles, and 5 clean heads", () => {
  const { picks } = loadManifest();
  const known = picks.filter((p) => p.kind === "known");
  assert.equal(known.length, 20);
  assert.equal(picks.filter((p) => p.kind === "clean").length, 5);
  assert.ok(new Set(known.map((p) => p.known.class)).size >= 3);
  assert.ok(new Set(known.map((p) => p.known.role)).size >= 3);
});

test("a manifest refuses a pick with a missing cause, a bad SHA or a head that another pick has", () => {
  const noCause = { ...KNOWN, known: { ...KNOWN.known, cause: "" } };
  assert.throws(() => loadManifest(manifestFile([noCause])), /pick K1: known\.cause is a non-empty text/);
  assert.throws(() => loadManifest(manifestFile([{ ...CLEAN, head: "abc" }])), /pick C1: head and base are two different 40-character SHAs/);
  assert.throws(() => loadManifest(manifestFile([KNOWN, { ...CLEAN, head: SHA_A }])), /two picks have the head a{40}/);
  assert.equal(loadManifest(manifestFile([KNOWN, CLEAN])).picks.length, 2);
});

test("a manifest refuses a pick whose brief leaks the known finding", () => {
  const leaks = [
    { ...KNOWN, goal: "Read the rows file (see F-T1-1)" },
    { ...KNOWN, acceptance: "Fix it: the parser drops the last row." },
    { ...KNOWN, acceptance: "Check that the loop stops one row early, so the parser works." },
  ];
  for (const pick of leaks) assert.throws(() => loadManifest(manifestFile([pick])), /pick K1: the brief (names the finding key|holds)/);
  assert.doesNotMatch(briefFor(KNOWN), /drops the last row|F-T1-1/);
  const quoting = { ...KNOWN, acceptance: "1. every row of the rows file is read in order, also the last one", known: { ...KNOWN.known, text: '- F1 medium a.mjs:2 this breaks "every row of the rows file is read in order, also the last one" because the loop stops early' } };
  assert.equal(loadManifest(manifestFile([quoting])).picks.length, 1);
});

test("wilson gives the 95% score interval", () => {
  const round = (pair) => pair.map((v) => Number(v.toFixed(4)));
  assert.deepEqual(round(wilson(0, 10)), [0, 0.2775]);
  assert.deepEqual(round(wilson(5, 10)), [0.2366, 0.7634]);
  assert.deepEqual(round(wilson(10, 10)), [0.7225, 1]);
});

test("scoring: a hit at medium counts, a miss and a hit named only as low do not; a medium on a clean head is a false alarm, a low is not", () => {
  const knownB = { ...KNOWN, id: "K2", head: SHA_B };
  const f = (key, severity) => ({ key, severity, summary: "s", details: [] });
  const trials = [
    { id: "K1-t1", pick: "K1", ok: true, findings: [f("F1", "medium")], weighted: 100, minutes: 1 },
    { id: "K1-t2", pick: "K1", ok: true, findings: [f("F1", "low")], weighted: 300, minutes: 3 },
    { id: "K2-t1", pick: "K2", ok: true, findings: [], weighted: 200, minutes: 2 },
    { id: "K2-t2", pick: "K2", ok: false, findings: [], weighted: null, minutes: 9 },
    { id: "C1-t1", pick: "C1", ok: true, findings: [f("F1", "high"), f("F2", "medium")], weighted: 400, minutes: 4 },
    { id: "C1-t2", pick: "C1", ok: true, findings: [f("F1", "low")], weighted: 500, minutes: 5 },
  ];
  const judgments = { "K1-t1": { hit: true, key: "F1" }, "K1-t2": { hit: true, key: "F1" }, "K2-t1": { hit: false, key: "" } };
  const s = score({ picks: [KNOWN, knownB, CLEAN], trials, judgments, handCheck: [{ trial: "K1-t1", hit: true }, { trial: "K2-t1", hit: true }] });
  assert.deepEqual([s.recall.k, s.recall.n], [1, 3]);
  assert.deepEqual([s.namedAnySeverity.k, s.namedAnySeverity.n], [2, 3]);
  assert.deepEqual([s.falseAlarm.k, s.falseAlarm.n, s.falseAlarm.findings], [1, 2, 2]);
  assert.deepEqual([s.noise.k, s.noise.n, s.noise.split], [2, 2, ["K1", "C1"]]);
  assert.deepEqual([s.reviews.ok, s.reviews.failed], [5, 1]);
  assert.equal(s.weightedTokens.median, 300);
  assert.deepEqual([s.judgeAgreement.k, s.judgeAgreement.n], [1, 2]);
});

function fixtureRepo() {
  const dir = scratch(), g = (...args) => spawnSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { encoding: "utf8" }).stdout.trim();
  g("init", "-q");
  writeFileSync(join(dir, "a.mjs"), "export const rows = [];\n");
  g("add", "."); g("commit", "-q", "-m", "base");
  const base = g("rev-parse", "HEAD");
  writeFileSync(join(dir, "a.mjs"), "export const rows = (text) => text.split('\\n').slice(0, -1);\n");
  g("commit", "-q", "-am", "known head");
  const known = g("rev-parse", "HEAD");
  g("checkout", "-q", base);
  writeFileSync(join(dir, "a.mjs"), "export const rows = [\"label\"];\n");
  g("commit", "-q", "-am", "clean head");
  return { dir, base, known, clean: g("rev-parse", "HEAD") };
}

function fakeClaude(output, { exit = 0, waiting = false } = {}) {
  const dir = scratch(), log = join(dir, "calls.jsonl"), file = join(dir, "claude");
  writeFileSync(file, `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2), stdin = fs.readFileSync(0, "utf8"), judge = args.includes("--system-prompt");
const head = fs.existsSync("a.mjs") ? fs.readFileSync("a.mjs", "utf8") : "";
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args, stdin, cwd: process.cwd(), head, home: process.env.HOME, env: Object.keys(process.env).sort(), background: process.env.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS, judge }) + "\\n");
let text;
if (judge) text = JSON.stringify(stdin.split("THE REVIEW'S FINDINGS")[1].includes("drops the last row") ? { hit: true, key: "F1", reason: "same file and cause" } : { hit: false, key: "", reason: "not named" });
else {
  const finding = stdin.includes("task T1 ") ? (/-t1\\/head$/.test(process.cwd()) ? "- F1 medium a.mjs:1 the slice drops the last row" : "- F1 low a.mjs:1 a name is short") : "- F1 medium a.mjs:1 the label is not translated";
  text = ${waiting} && stdin.includes("task T2 ") ? "The tests are still running in the background. I'll write the report when they finish." : ["STATUS done", "RESULT FINDINGS", "EVIDENCE read the diff", "FINDINGS", finding, "  proof: git diff", "  saw: \`slice\`", "QUESTIONS none", "NOT VERIFIED none", "BRANCH none"].join("\\n");
}
const usage = { input_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: ${output} };
console.log(JSON.stringify({ type: "assistant", message: { id: "m1", usage, content: [{ type: "tool_use", name: "Bash", input: { command: "git diff" } }] } }));
console.log(JSON.stringify({ type: "result", is_error: false, result: text }));
process.exitCode = ${exit};
`);
  chmodSync(file, 0o755);
  const calls = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
  return { file, calls };
}

function fixture(output = 1000, fake = {}) {
  const repo = fixtureRepo(), plugin = scratch();
  mkdirSync(join(plugin, "agents")); mkdirSync(join(plugin, "skills", "report"), { recursive: true });
  writeFileSync(join(plugin, "agents", "reviewer.md"), "---\nname: reviewer\ndisallowedTools: Skill, Agent\nskills:\n  - sage:report\n---\n\n# Reviewer body\n\nFind problems.\n");
  writeFileSync(join(plugin, "skills", "report", "SKILL.md"), "---\nname: report\n---\n\n# Report skill body\n");
  const picks = [{ ...KNOWN, head: repo.known, base: repo.base }, { ...CLEAN, head: repo.clean, base: repo.base }];
  return { repo, reviewer: join(plugin, "agents", "reviewer.md"), manifest: manifestFile(picks), out: scratch(), fake: fakeClaude(output, fake), env: { PATH: process.env.PATH, CLAUDE_CODE_OAUTH_TOKEN: "test-token", CLAUDE_CODE_SESSION_ID: "host-session" } };
}

test("a replay reviews each head blind in a scratch copy, judges the known heads, scores them, and a rerun does no review again", async () => {
  const f = fixture();
  const run = () => replay({ manifest: f.manifest, reviewer: f.reviewer, out: f.out, repo: f.repo.dir, claude: f.fake.file, env: f.env, parallel: 4 });
  const s = await run();
  const calls = f.fake.calls(), reviews = calls.filter((c) => !c.judge);
  assert.equal(reviews.length, 4);
  assert.equal(calls.filter((c) => c.judge).length, 2);
  for (const c of reviews) {
    assert.ok(c.cwd.startsWith(f.out) && c.home.startsWith(f.out), "the review runs and keeps its home in the output folder");
    assert.deepEqual(c.env.filter((name) => name.startsWith("CLAUDE_")), ["CLAUDE_CODE_DISABLE_BACKGROUND_TASKS", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CONFIG_DIR"]);
    assert.equal(c.background, "1", "a review cannot start background work, so it cannot end its turn to wait for it");
    assert.ok(c.args.includes("--no-session-persistence"));
    const banned = c.args[c.args.indexOf("--disallowedTools") + 1].split(",");
    for (const tool of ["Edit", "Write", "Skill", "Agent"]) assert.ok(banned.includes(tool), `${tool} is not allowed`);
    const prompt = c.args[c.args.indexOf("--append-system-prompt") + 1];
    assert.match(prompt, /# Reviewer body[\s\S]*# Report skill body/);
    assert.doesNotMatch(c.stdin, /drops the last row|F-T1-1/);
  }
  assert.match(reviews.find((c) => c.stdin.includes("task T1 ")).head, /slice\(0, -1\)/);
  assert.deepEqual([s.recall.k, s.recall.n, s.falseAlarm.k, s.falseAlarm.n, s.noise.k, s.noise.n], [1, 2, 2, 2, 1, 2]);
  assert.equal(s.spentWeighted, 4 * (10 + 5 * 1000));
  assert.equal(s.weightedTokens.median, 10 + 5 * 1000);
  assert.ok(!existsSync(join(f.out, "work")), "the scratch head copies are gone");
  assert.equal(readdirSync(join(f.out, "transcripts")).length, 6);
  await run();
  assert.equal(f.fake.calls().length, 6);
  writeFileSync(join(f.out, "trials", "C1-t2.json"), JSON.stringify({ id: "C1-t2", pick: "C1", n: 2, ok: false, error: "401", findings: [], weighted: null }));
  await run();
  assert.deepEqual(f.fake.calls().slice(6).map((c) => [c.judge, /-t2\/head$/.test(c.cwd), c.stdin.includes("task T2 ")]), [[false, true, true]]);
  writeFileSync(join(f.out, "hand.json"), JSON.stringify([{ trial: "K1-t1", hit: true }, { trial: "K1-t2", hit: true }]));
  const scored = scoreFolder({ out: f.out, manifest: f.manifest, handCheck: join(f.out, "hand.json") });
  assert.deepEqual([scored.judgeAgreement.k, scored.judgeAgreement.n], [1, 2]);
});

test("a review that wrote its report and was then stopped counts; one that ended its turn to wait for a test run does not", async () => {
  const f = fixture(1000, { exit: 143, waiting: true });
  await replay({ manifest: f.manifest, reviewer: f.reviewer, out: f.out, repo: f.repo.dir, claude: f.fake.file, env: f.env, trials: 1 });
  const trial = (id) => JSON.parse(readFileSync(join(f.out, "trials", `${id}.json`), "utf8"));
  assert.deepEqual([trial("K1-t1").ok, trial("K1-t1").result, trial("K1-t1").findings.map((x) => x.severity)], [true, "FINDINGS", ["medium"]]);
  assert.deepEqual([trial("C1-t1").ok, trial("C1-t1").error], [false, "The tests are still running in the background. I'll write the report when they finish."]);
});

test("a replay stops at half when the projected total is over the budget, and before a review when the budget is spent", async () => {
  const f = fixture(1_000_000);
  const s = await replay({ manifest: f.manifest, reviewer: f.reviewer, out: f.out, repo: f.repo.dir, claude: f.fake.file, env: f.env, budget: 12_000_000 });
  assert.equal(f.fake.calls().filter((c) => !c.judge).length, 2);
  assert.match(s.stop, /4 reviews would spend about 20000040, over the budget of 12000000/);
  const g = fixture(1_000_000);
  const t = await replay({ manifest: g.manifest, reviewer: g.reviewer, out: g.out, repo: g.repo.dir, claude: g.fake.file, env: g.env, budget: 4_000_000, parallel: 1 });
  assert.equal(g.fake.calls().filter((c) => !c.judge).length, 1);
  assert.match(t.stop, /at or over the budget of 4000000/);
});

test("a replay with no allowed authentication refuses before it starts a review", async () => {
  const f = fixture();
  await assert.rejects(replay({ manifest: f.manifest, reviewer: f.reviewer, out: f.out, repo: f.repo.dir, claude: f.fake.file, env: { PATH: process.env.PATH } }), /no allowed authentication: set CLAUDE_CODE_OAUTH_TOKEN or ANTHROPIC_API_KEY/);
  assert.equal(f.fake.calls().length, 0);
});
