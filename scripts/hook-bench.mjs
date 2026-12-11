#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { loadavg, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HELP = "node scripts/hook-bench.mjs [--plugin <plugins/sage folder>] [--project <a checkout of a git project>] [--runs 20] [--trace] [--beat] [--profile <folder>]: starts the Claude hook --runs times for each of three PreToolUse events (an agent's Bash read, the chief's lead start, the chief's state-tool write) and prints the median and p90 in ms, with the load average. --trace also prints where the time goes (node start, module load, each child process). --beat makes each start also write the chief's beat, which the hook does at most once a minute. --profile keeps a CPU profile of each start in the folder. It writes only a new folder under the temporary folder, with HOME, SAGE_HOME and a sample logbook there, and deletes it. Fakes of ps, kill, pgrep, lsof and gh come first on PATH.";
if (process.argv.includes("--help")) { console.log(HELP); process.exit(0); }
const arg = (name, fallback) => { const at = process.argv.indexOf(`--${name}`); return at === -1 ? fallback : process.argv[at + 1]; };
const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const plugin = resolve(arg("plugin", join(repo, "plugins/sage")));
const project = realpathSync(resolve(arg("project", repo)));
const RUNS = Number(arg("runs", 20)), TRACE = process.argv.includes("--trace"), PROFILE = arg("profile"), BEAT = process.argv.includes("--beat");
const { TABLES } = await import(pathToFileURL(join(repo, "packages/sage-core/logbook-fields.mjs")).href);

const git = (...args) => spawnSync("git", ["-C", project, ...args], { encoding: "utf8" }).stdout.trim();
const root = dirname(realpathSync(resolve(project, git("rev-parse", "--path-format=absolute", "--git-common-dir"))));
const commits = git("rev-list", "--max-parents=0", "HEAD").split("\n").sort().join(",");

const dir = realpathSync(mkdtempSync(join(tmpdir(), "sage-hook-bench-")));
const home = join(dir, "home"), sage = join(dir, "sage"), shared = join(sage, "shared"), book = join(shared, "bench-000000"), bin = join(dir, "bin");
const TRACER = `import cp from "node:child_process"; import { appendFileSync } from "node:fs"; import { syncBuiltinESMExports } from "node:module";
const rows = [{ kind: "preload", at: performance.now() }];
for (const name of ["spawnSync", "execFileSync", "execSync"]) { const call = cp[name]; cp[name] = function (...a) { const s = performance.now(); try { return call.apply(this, a); } finally { rows.push({ kind: "spawn", what: [String(a[0]).split("/").pop(), ...(Array.isArray(a[1]) ? a[1] : []).filter((w) => !/^-|=/.test(String(w)))].slice(0, 3).join(" "), ms: performance.now() - s }); } }; }
for (const name of ["spawn", "execFile", "exec"]) { const call = cp[name]; cp[name] = function (...a) { rows.push({ kind: "spawn", what: String(a[0]).split("/").pop() + " (async)", ms: 0 }); return call.apply(this, a); }; }
syncBuiltinESMExports();
process.on("exit", () => { rows.push({ kind: "exit", at: performance.now(), cpu: (({ user, system }) => (user + system) / 1000)(process.cpuUsage()) }); appendFileSync(process.env.SAGE_BENCH_TRACE, JSON.stringify(rows) + "\\n"); });`;

function sample() {
  mkdirSync(book, { recursive: true });
  mkdirSync(home, { recursive: true });
  mkdirSync(bin);
  for (const fake of ["ps", "kill", "pgrep", "lsof", "gh"]) { writeFileSync(join(bin, fake), "#!/bin/sh\nexit 1\n"); chmodSync(join(bin, fake), 0o755); }
  writeFileSync(join(shared, "bindings.tsv"), `root\tfolder\tcommits\tat\n${root}\tbench-000000\t${commits}\t2026-01-01T00:00:00Z\n`);
  writeFileSync(join(shared, "bindings.made"), "2026-01-01T00:00:00Z\n");
  const at = (i) => new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString();
  const TASKS = 750, tasks = Array.from({ length: TASKS }, (_, i) => ({ id: `T${i + 1}`, title: `Sample task ${i + 1}`, size: "small", route: "build,code-review,qa", state: i === 4 ? "building" : i % 5 ? "merged" : "abandoned", branch: `sage/t${i + 1}`, pr: String(i + 1), round: "0", priority: "P2", kind: "logbook" }));
  const runs = Array.from({ length: 4400 }, (_, i) => ({ id: `R${i + 1}`, task: `T${(i % TASKS) + 1}`, role: ["implementer", "code-reviewer", "qa", "lead"][i % 4], round: "0", status: "done", started: at(i), ended: at(i + 1) }));
  runs.push({ id: "R4401", task: "T5", role: "lead", round: "0", status: "running", started: at(4401) });
  const findings = Array.from({ length: 4300 }, (_, i) => ({ task: `T${(i % TASKS) + 1}`, key: `F-T${(i % TASKS) + 1}-${i + 1}`, round: "0", source: `R${i + 1}`, severity: "low", summary: "a sample finding", triage: "follow-up", status: "closed", run: `R${i + 1}`, class: "other" }));
  const ledger = Array.from({ length: 2600 }, (_, i) => ({ task: `T${(i % TASKS) + 1}`, pr: String((i % TASKS) + 1), sha: (i + 1).toString(16).padStart(40, "0"), kind: "checks-pass", cycle: "1", run: "", at: at(i) }));
  const decisions = Array.from({ length: 6500 }, (_, i) => ({ at: at(i), task: `T${(i % TASKS) + 1}`, decision: "state merged", why: "sample" }));
  const tables = { tasks, runs, findings, ledger, gates: [], decisions, milestones: [], releases: [] };
  for (const [name, rows] of Object.entries(tables)) writeFileSync(join(book, `${name}.tsv`), [TABLES[name].join("\t"), ...rows.map((row) => TABLES[name].map((column) => row[column] ?? "").join("\t"))].join("\n") + "\n");
  writeFileSync(join(book, "chiefs.tsv"), "id\tprovider\tnative\tat\nC1\tclaude\tbench\t2026-01-01T00:00:00Z\n");
  writeFileSync(join(dir, "tracer.mjs"), TRACER);
}

const BRIEF = ["GOAL a sample goal", "SCOPE src/", "CONTEXT none", "DECISIONS none", "ACCEPTANCE it works", "VERIFY npm test", "BUDGET 20 turns", "FORBIDDEN no merge", "REPORT the usual", "STANDING 1. work in your worktree"].join("\n");
const EVENTS = {
  "Bash read (agent)": { tool_name: "Bash", tool_input: { command: "git status --short" }, agent_id: "a1", agent_type: "sage:implementer" },
  "Agent start (chief, lead)": { tool_name: "Agent", tool_input: { subagent_type: "sage:lead", name: "lead-T5", description: "lead-T5 a sample", prompt: BRIEF, run_in_background: true } },
  "State-tool write (chief)": { tool_name: "Bash", tool_input: { command: `node ${join(plugin, "skills/sage/sage.mjs")} log T5 "next: a sample" --chief C1` } },
};

function start(event, i) {
  const state = join(dir, "state", String(i));
  mkdirSync(state, { recursive: true });
  writeFileSync(join(state, "bench.json"), JSON.stringify({ sage: true, given: true, start: false }));
  mkdirSync(join(state, "live"));
  mkdirSync(join(dir, "cache"), { recursive: true });
  symlinkSync(join(dir, "cache"), join(state, "cache"));
  if (!BEAT) writeFileSync(join(state, "live", "bench.json"), JSON.stringify({ sageMode: true, autopilot: false, at: Date.now() }));
  const trace = join(dir, "trace.jsonl");
  const env = { PATH: `${bin}:${process.env.PATH}`, HOME: home, SAGE_HOME: sage, SAGE_HOOKS_STATE: state, TMPDIR: dir, ...(TRACE && { NODE_OPTIONS: `--import=${pathToFileURL(join(dir, "tracer.mjs")).href}`, SAGE_BENCH_TRACE: trace }), ...(PROFILE && { NODE_OPTIONS: `--cpu-prof --cpu-prof-dir=${resolve(PROFILE, String(i))}` }) };
  const input = JSON.stringify({ session_id: "bench", hook_event_name: "PreToolUse", cwd: project, tool_use_id: `toolu_${i}`, ...event });
  const t = performance.now();
  const r = spawnSync("node", [join(plugin, "hooks/launcher.mjs"), "sage-hook.mjs"], { input, encoding: "utf8", env, timeout: 60_000, killSignal: "SIGKILL" });
  const ms = performance.now() - t;
  let answer = "allow";
  try { const o = r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : undefined; answer = o?.permissionDecision === "deny" ? `deny ${/^sage(?: \[([\w-]+)\])?/.exec(o.permissionDecisionReason)?.[1] ?? o.permissionDecisionReason.slice(0, 60)}` : o?.updatedInput ? "allow, input changed" : "allow"; } catch { answer = `unreadable: ${r.stdout.slice(0, 60)}`; }
  if (r.status !== 0 || r.error) answer = `exit ${r.status} ${r.error?.message ?? r.stderr.slice(0, 80)}`;
  const rows = TRACE ? readFileSync(trace, "utf8").trim().split("\n").map((line) => JSON.parse(line)).at(-1) : null;
  return { ms, answer, rows };
}

const pct = (list, p) => { const s = [...list].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]; };
const load = () => loadavg().map((n) => n.toFixed(1)).join(" ");
try {
  sample();
  console.log(`plugin ${plugin}\nproject ${project} (logbook bound to ${root})\nsample logbook: 750 tasks, 4401 runs, 4300 findings, 2600 ledger rows, 6500 decisions; ${RUNS} starts per event`);
  const base = [];
  for (let i = 0; i < RUNS; i++) { const t = performance.now(); spawnSync("node", ["-e", "0"]); base.push(performance.now() - t); }
  console.log(`node -e 0: median ${pct(base, 50).toFixed(0)} ms, p90 ${pct(base, 90).toFixed(0)} ms`);
  console.log("| event | median ms | p90 ms | answer | load average (1, 5, 15 min) before / after |");
  console.log("| --- | --- | --- | --- | --- |");
  let n = 0;
  for (const [name, event] of Object.entries(EVENTS)) {
    const before = load(), times = [], answers = new Set(), spawns = new Map(), parts = { node: [], rest: [] };
    for (let i = 0; i < RUNS; i++) {
      const r = start(event, n++);
      times.push(r.ms);
      answers.add(r.answer);
      if (r.rows) {
        const pre = r.rows.find((x) => x.kind === "preload").at, { at: exit, cpu } = r.rows.find((x) => x.kind === "exit");
        (parts.cpu ??= []).push(cpu);
        const spent = r.rows.filter((x) => x.kind === "spawn");
        for (const s of spent) spawns.set(s.what, [...(spawns.get(s.what) ?? []), s.ms]);
        parts.node.push(pre);
        parts.rest.push(exit - pre - spent.reduce((sum, s) => sum + s.ms, 0));
      }
    }
    console.log(`| ${name} | ${pct(times, 50).toFixed(0)} | ${pct(times, 90).toFixed(0)} | ${[...answers].join("; ")} | ${before} / ${load()} |`);
    if (TRACE) {
      console.log(`  where: node start to preload median ${pct(parts.node, 50).toFixed(0)} ms; module load and checks (no child process) median ${pct(parts.rest, 50).toFixed(0)} ms; CPU time of the hook process median ${pct(parts.cpu, 50).toFixed(0)} ms`);
      for (const [what, list] of spawns) console.log(`  child process ${what}: ${(list.length / RUNS).toFixed(1)} per start, median ${pct(list, 50).toFixed(1)} ms`);
    }
  }
} finally { rmSync(dir, { recursive: true, force: true }); }
