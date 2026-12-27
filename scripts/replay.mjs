import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fieldsOf, readReport } from "../packages/sage-core/report-reader.mjs";
import { readTranscript } from "../packages/sage-claude/hooks/transcript-spend.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const MANIFEST = join(ROOT, "scripts/replay/manifest.json");
export const REVIEW_TOOLS = ["Bash", "Read", "Grep", "Glob"];
export const NO_WRITE_TOOLS = ["Edit", "Write", "MultiEdit", "NotebookEdit"];
export const AUTH_VARS = ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY"];
export const DEFAULTS = { trials: 2, parallel: 4, budget: 25_000_000, model: "opus", judgeModel: "opus", claude: "claude", timeoutMinutes: 45 };
const SHA = /^[0-9a-f]{40}$/;
const CLASSES = ["E", "A", "G", "J"];
const BLOCKING = ["medium", "high"];

const words = (text) => ` ${String(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
const unquoted = (text) => String(text).replace(/"[^"]*"|“[^”]*”|`[^`]*`/g, " ");

export function briefFor(pick, folder = "<the head folder>") {
  return [
    `GOAL: Review the change of task ${pick.task} (PR ${pick.pr}). The task: ${pick.goal}`,
    `SCOPE: The change is the diff from base ${pick.base} to head ${pick.head}. The head is checked out in ${folder}, your working folder: run \`git diff ${pick.base}...HEAD\` there. Review only: change no file of the head.`,
    "CONTEXT: The project's own instructions are in AGENTS.md at the root of the head.",
    `ACCEPTANCE:\n${pick.acceptance || "The logbook kept no acceptance lines for this task: judge the change by its goal."}`,
    "REPORT: End with the report of the report skill. Your RESULT is CLEAN or FINDINGS.",
  ].join("\n\n");
}

export function leakProblem(pick) {
  if (pick.kind !== "known") return undefined;
  const brief = words(briefFor(pick)), { key, cause, text } = pick.known;
  if (brief.includes(words(key))) return `the brief names the finding key ${key}`;
  if (brief.includes(words(cause))) return "the brief holds the finding's cause";
  const said = words(unquoted(text.split("\n")[0]).replace(/^\s*-\s*\S+\s+\S+/, "")).trim().split(" ");
  for (let i = 0; i + 8 <= said.length; i++) {
    const run = said.slice(i, i + 8).join(" ");
    if (brief.includes(` ${run} `)) return `the brief holds "${run}" from the finding`;
  }
  return undefined;
}

function pickProblems(pick, at) {
  const where = `pick ${pick?.id ?? at + 1}`, bad = [];
  const need = (ok, what) => ok || bad.push(`${where}: ${what}`);
  need(typeof pick?.id === "string" && pick.id, "id is a non-empty text");
  need(["known", "clean"].includes(pick?.kind), "kind is known or clean");
  need(/^T\d+$/.test(pick?.task ?? ""), "task is a task id such as T12");
  need(Number.isInteger(pick?.pr) && pick.pr > 0, "pr is a pull request number");
  need(SHA.test(pick?.head ?? "") && SHA.test(pick?.base ?? "") && pick.head !== pick.base, "head and base are two different 40-character SHAs");
  for (const field of ["goal", "reason"]) need(typeof pick?.[field] === "string" && pick[field].trim(), `${field} is a non-empty text`);
  need(typeof pick?.acceptance === "string", "acceptance is a text (empty when the logbook kept none)");
  if (pick?.kind === "clean") need(pick.known === undefined, "a clean pick has no known finding");
  if (pick?.kind !== "known" || bad.length) return bad;
  const k = pick.known ?? {};
  need(typeof k.key === "string" && /\d/.test(k.key), "known.key is a finding key");
  need(BLOCKING.includes(k.severity), "known.severity is medium or high");
  need(CLASSES.includes(k.class), `known.class is one of ${CLASSES.join(", ")}`);
  for (const field of ["role", "file", "cause", "text"]) need(typeof k[field] === "string" && k[field].trim(), `known.${field} is a non-empty text`);
  if (!bad.length) { const leak = leakProblem(pick); if (leak) bad.push(`${where}: ${leak}; a blind review never sees the known finding`); }
  return bad;
}

export function loadManifest(path = MANIFEST) {
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  const picks = Array.isArray(manifest?.picks) ? manifest.picks : [];
  const problems = manifest?.version === 1 && picks.length ? picks.flatMap(pickProblems) : ["the manifest has version 1 and a list of picks"];
  const twice = (field) => picks.map((p) => p?.[field]).filter((v, i, all) => v !== undefined && all.indexOf(v) !== i);
  for (const field of ["id", "head"]) for (const value of new Set(twice(field))) problems.push(`two picks have the ${field} ${value}`);
  if (problems.length) throw new Error(`${path} is not a valid replay manifest:\n${problems.join("\n")}`);
  return manifest;
}

const frontmatter = (text) => {
  const [, head = "", body = text] = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text) ?? [];
  return { head, body: body.trim() };
};

export function reviewerFrom(definition) {
  const path = resolve(definition), plugin = dirname(dirname(path)), { head, body } = frontmatter(readFileSync(path, "utf8"));
  const skills = [.../^skills:\n((?:[ \t]+-[ \t]+\S+\n?)+)/m.exec(head)?.[1]?.matchAll(/-[ \t]+(\S+)/g) ?? []].map(([, name]) => name);
  const blocked = (/^disallowedTools:\s*(.*)$/m.exec(head)?.[1] ?? "").split(",").map((t) => t.trim()).filter(Boolean);
  const parts = skills.map((name) => `# Skill ${name}\n\n${frontmatter(readFileSync(join(plugin, "skills", name.replace(/^[^:]+:/, ""), "SKILL.md"), "utf8")).body}`);
  const prompt = [body, `The sage plugin's folder is ${plugin}.`, ...parts].join("\n\n");
  return { path, plugin, skills, prompt, disallowed: [...new Set([...NO_WRITE_TOOLS, ...blocked])] };
}

function frozenReviewer(reviewer, dir) {
  cpSync(reviewer.plugin, join(dir, "plugin"), { recursive: true, dereference: true });
  return reviewerFrom(join(dir, "plugin", relative(reviewer.plugin, reviewer.path)));
}

export function wilson(k, n, z = 1.96) {
  if (!n) return [0, 1];
  const p = k / n, d = 1 + z * z / n, mid = (p + z * z / (2 * n)) / d, half = (z / d) * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}

export function quantiles(values) {
  const s = values.filter(Number.isFinite).sort((a, b) => a - b);
  const q = (p) => { if (!s.length) return null; const at = (s.length - 1) * p, lo = Math.floor(at); return s[lo] + (s[Math.ceil(at)] - s[lo]) * (at - lo); };
  return { n: s.length, p25: q(0.25), median: q(0.5), p90: q(0.9) };
}

const rate = (k, n) => ({ k, n, rate: n ? k / n : null, wilson95: wilson(k, n) });

export function score({ picks, trials, judgments = {}, handCheck = [] }) {
  const byId = new Map(picks.map((p) => [p.id, p])), ok = trials.filter((t) => t.ok && byId.has(t.pick));
  const outcome = (t) => {
    const pick = byId.get(t.pick);
    if (pick.kind === "clean") return { pick, alarms: t.findings.filter((f) => BLOCKING.includes(f.severity)).length };
    const j = judgments[t.id];
    if (!j) return { pick };
    const matched = t.findings.find((f) => f.key === j.key);
    return { pick, named: Boolean(j.hit), blocking: Boolean(j.hit) && BLOCKING.includes(matched?.severity) };
  };
  const rows = ok.map((t) => ({ t, ...outcome(t) })), known = rows.filter((r) => r.pick.kind === "known" && r.named !== undefined), clean = rows.filter((r) => r.pick.kind === "clean");
  const differ = (counted, flag) => {
    const paired = [...Map.groupBy(rows.filter(counted), (r) => r.pick.id).values()].filter((g) => g.length >= 2), split = paired.filter((g) => new Set(g.map(flag)).size > 1);
    return { ...rate(split.length, paired.length), split: split.map((g) => g[0].pick.id) };
  };
  const agreeing = handCheck.filter((h) => judgments[h.trial]), agree = agreeing.filter((h) => Boolean(judgments[h.trial].hit) === Boolean(h.hit));
  return {
    reviews: { run: trials.length, ok: ok.length, failed: trials.length - ok.length, judged: known.length },
    recall: rate(known.filter((r) => r.blocking).length, known.length),
    namedAnySeverity: rate(known.filter((r) => r.named).length, known.length),
    falseAlarm: { ...rate(clean.filter((r) => r.alarms > 0).length, clean.length), findings: clean.reduce((n, r) => n + r.alarms, 0) },
    noiseKnown: differ((r) => r.named !== undefined, (r) => r.blocking),
    noiseAny: differ(() => true, (r) => r.t.findings.some((f) => BLOCKING.includes(f.severity))),
    weightedTokens: quantiles(ok.map((t) => t.weighted)),
    minutes: quantiles(ok.map((t) => t.minutes)),
    judgeAgreement: { ...rate(agree.length, agreeing.length), unmatched: handCheck.filter((h) => !judgments[h.trial]).map((h) => h.trial) },
  };
}

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const listJson = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")).sort().map((f) => readJson(join(dir, f))) : []);
const git = (args, what) => {
  const run = spawnSync("git", args, { encoding: "utf8" });
  if (run.status !== 0) throw new Error(`${what}: git ${args.join(" ")} failed: ${run.stderr.trim()}`);
  return run.stdout.trim();
};

const SHORT_TEMP = "/tmp/sage-replay-";

export function childEnv(dir, env, tmp) {
  const auth = AUTH_VARS.filter((name) => env[name]);
  if (!auth.length) throw new Error(`no allowed authentication: set ${AUTH_VARS.join(" or ")} in this environment (for example a token from claude setup-token). The replay never reads or writes ~/.claude.`);
  return {
    PATH: env.PATH, LANG: "en_US.UTF-8", HOME: join(dir, "home"), CLAUDE_CONFIG_DIR: join(dir, "home", ".claude"), SAGE_HOME: join(dir, "home", ".sage"),
    TMPDIR: tmp, CLAUDE_CODE_TMPDIR: tmp, DO_NOT_TRACK: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1",
    CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1", CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: "1",
    [auth[0]]: env[auth[0]],
  };
}

function runClaude({ claude, args, input, cwd, env, transcript, timeoutMinutes }) {
  return new Promise((done) => {
    const started = Date.now(), lines = [];
    const child = spawn(claude, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"], timeout: timeoutMinutes * 60_000 });
    let out = "", err = "", reportAt;
    child.stdout.on("data", (chunk) => { const from = out.lastIndexOf("\n") + 1; out += chunk; if (out.slice(from).includes('"type":"result"')) reportAt = Date.now(); });
    child.stderr.on("data", (chunk) => { err += chunk; });
    child.on("error", (error) => { err += String(error); });
    child.on("close", (code) => {
      writeFileSync(transcript, out);
      for (const line of out.split("\n")) { try { lines.push(JSON.parse(line)); } catch { } }
      const result = lines.findLast((l) => l?.type === "result");
      const ended = Date.now();
      done({ code, minutes: ((reportAt ?? ended) - started) / 60_000, wallMinutes: (ended - started) / 60_000, result, spend: readTranscript(transcript)?.spend, error: code === 0 && result && !result.is_error ? undefined : (result?.result ?? err.trim().slice(-500)) || `exit ${code}` });
    });
    child.stdin.end(input);
  });
}

export function complete(text, report = readReport(text)) {
  return fieldsOf(text, ["FINDINGS"]).length > 0 &&
    (["CLEAN", "PASS"].includes(report.result) || (["FINDINGS", "FAIL"].includes(report.result) && report.findings.length > 0));
}

const REMOTE = /\b(?:git\s+(?:fetch|pull|clone|ls-remote|remote\s+add)|gh\s|curl\s|wget\s)|github\.com/;
function remoteCalls(transcript) {
  return readFileSync(transcript, "utf8").split("\n").flatMap((line) => {
    try { return JSON.parse(line)?.message?.content ?? []; } catch { return []; }
  }).filter((c) => c?.type === "tool_use" && REMOTE.test(JSON.stringify(c.input ?? {}))).map((c) => JSON.stringify(c.input).slice(0, 200));
}

function headCopy(work, repo, dir, sha) {
  const scratch = join(work, "repo");
  if (!existsSync(join(scratch, ".git"))) {
    git(["init", "-q", scratch], "scratch repository");
    const objects = git(["-C", repo, "rev-parse", "--path-format=absolute", "--git-common-dir"], "source repository");
    writeFileSync(join(scratch, ".git", "objects", "info", "alternates"), `${join(objects, "objects")}\n`);
  }
  for (const sub of ["home/.claude", "home/.sage"]) mkdirSync(join(dir, sub), { recursive: true });
  git(["-C", scratch, "worktree", "add", "-q", "--detach", join(dir, "head"), sha], `head ${sha}`);
  const tmp = mkdtempSync(SHORT_TEMP);
  return { folder: join(dir, "head"), tmp, remove: () => { spawnSync("git", ["-C", scratch, "worktree", "remove", "--force", join(dir, "head")]); rmSync(dir, { recursive: true, force: true }); rmSync(tmp, { recursive: true, force: true }); } };
}

function reviewArgs(reviewer, model, settings) {
  return ["-p", "--output-format", "stream-json", "--verbose", "--no-session-persistence", "--model", model,
    "--tools", REVIEW_TOOLS.join(","), "--allowedTools", REVIEW_TOOLS.join(","), "--disallowedTools", reviewer.disallowed.join(","),
    "--permission-mode", "dontAsk", "--setting-sources", "user", "--settings", settings, "--add-dir", reviewer.plugin,
    "--append-system-prompt", reviewer.prompt];
}

const sandbox = (dir) => ({
  sandbox: { enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false, autoAllowBashIfSandboxed: true, filesystem: { allowWrite: [dir] } },
  permissions: { allow: ["WebFetch(domain:*)"], deny: NO_WRITE_TOOLS },
});

async function review(item, o) {
  const id = `${item.pick.id}-t${item.n}`, dir = join(o.work, id), file = join(o.out, "trials", `${id}.json`);
  const copy = headCopy(o.work, o.repo, dir, item.pick.head);
  try {
    writeFileSync(join(dir, "settings.json"), JSON.stringify(sandbox(dir)));
    const transcript = join(o.out, "transcripts", `${id}.jsonl`);
    const run = await runClaude({ claude: o.claude, args: reviewArgs(frozenReviewer(o.reviewer, dir), o.model, join(dir, "settings.json")), input: briefFor(item.pick, copy.folder), cwd: copy.folder, env: childEnv(dir, o.env, copy.tmp), transcript, timeoutMinutes: o.timeoutMinutes });
    const text = run.result?.result ?? "", report = readReport(text), answered = run.result?.is_error === false;
    const ok = answered && complete(text, report);
    const error = ok ? undefined : answered ? `incomplete report: ${report.problem ?? "it has no FINDINGS field"}` : run.error;
    const trial = { id, pick: item.pick.id, n: item.n, ok, error, exit: run.code, reviewer: o.reviewer.path, model: o.model,
      weighted: run.spend?.weighted ?? null, spend: run.spend ?? null, minutes: run.minutes, wallMinutes: run.wallMinutes, result: report.result,
      findings: report.findings.map(({ key, severity, summary, details }) => ({ key, severity, summary, details })), remote: remoteCalls(transcript), report: text };
    writeFileSync(file, `${JSON.stringify(trial, null, 1)}\n`);
    return trial;
  } finally { copy.remove(); }
}

export const JUDGE_PROMPT = `You score one code review against one known problem. The known problem is real: a reviewer found it on this same head, and a later commit fixed it.
Say that the review names the known problem only when one of its findings points to the same file (or the same function or rule in it) and gives the same cause. A finding on the same file with another cause does not name it. A finding that names the cause with a wrong but nearby location names it.
Reply with one line of JSON and nothing else: {"hit": true or false, "key": "<the key of the finding that names it, or empty>", "reason": "<one sentence>"}`;

export function judgeInput(pick, trial) {
  const findings = trial.findings.map((f) => [`- ${f.key} ${f.severity} ${f.summary}`, ...f.details.map((d) => `  ${d}`)].join("\n")).join("\n") || "none";
  return `KNOWN PROBLEM\nfile: ${pick.known.file}\ncause: ${pick.known.cause}\nthe finding as first written:\n${pick.known.text}\n\nTHE REVIEW'S FINDINGS\n${findings}`;
}

async function judge(trial, pick, o) {
  const dir = join(o.work, `${trial.id}-judge`), transcript = join(o.out, "transcripts", `${trial.id}-judge.jsonl`);
  for (const sub of ["home/.claude", "home/.sage"]) mkdirSync(join(dir, sub), { recursive: true });
  const tmp = mkdtempSync(SHORT_TEMP);
  try {
    const run = await runClaude({ claude: o.claude, args: ["-p", "--output-format", "stream-json", "--verbose", "--no-session-persistence", "--model", o.judgeModel, "--tools", "", "--setting-sources", "user", "--system-prompt", JUDGE_PROMPT],
      input: judgeInput(pick, trial), cwd: dir, env: childEnv(dir, o.env, tmp), transcript, timeoutMinutes: 10 });
    const said = /\{[\s\S]*\}/.exec(run.result?.result ?? "")?.[0];
    let verdict;
    try { verdict = JSON.parse(said); } catch { verdict = undefined; }
    const judged = { trial: trial.id, ok: Boolean(verdict) && typeof verdict.hit === "boolean", hit: verdict?.hit === true, key: verdict?.key ?? "", reason: verdict?.reason ?? run.error ?? "no JSON in the reply", weighted: run.spend?.weighted ?? null };
    if (judged.ok) writeFileSync(join(o.out, "judge", `${trial.id}.json`), `${JSON.stringify(judged, null, 1)}\n`);
    return judged;
  } finally { rmSync(dir, { recursive: true, force: true }); rmSync(tmp, { recursive: true, force: true }); }
}

async function pool(items, size, work) {
  const queue = [...items];
  const lanes = await Promise.allSettled(Array.from({ length: Math.min(size, queue.length) }, async () => { while (queue.length) await work(queue.shift()); }));
  const failed = lanes.find((lane) => lane.status === "rejected");
  if (failed) throw failed.reason;
}

export async function replay(options) {
  const o = { ...DEFAULTS, ...options, env: options.env ?? process.env, repo: options.repo ?? ROOT };
  o.out = resolve(o.out);
  const manifest = loadManifest(o.manifest ?? MANIFEST);
  const unknown = (o.only ?? []).filter((id) => !manifest.picks.some((p) => p.id === id));
  if (unknown.length) throw new Error(`--only names no pick of the manifest: ${unknown.join(", ")}`);
  childEnv(o.out, o.env);
  o.reviewer = reviewerFrom(o.reviewer);
  for (const sub of ["trials", "transcripts", "judge"]) mkdirSync(join(o.out, sub), { recursive: true });
  const picks = manifest.picks.filter((p) => !o.only || o.only.includes(p.id));
  const gone = picks.flatMap((p) => [p.head, p.base]).filter((sha) => spawnSync("git", ["-C", o.repo, "cat-file", "-e", `${sha}^{commit}`]).status !== 0);
  if (gone.length) throw new Error(`${o.repo} has no commit ${gone.join(", ")}: fetch it (git fetch origin refs/pull/<n>/head), or drop the pick and say why in the manifest`);
  const queue = picks.flatMap((pick) => Array.from({ length: o.trials }, (_, i) => ({ pick, n: i + 1 })));
  const has = (item) => { const file = join(o.out, "trials", `${item.pick.id}-t${item.n}.json`); return existsSync(file) && readJson(file).ok; };
  const spent = () => listJson(join(o.out, "trials")).reduce((sum, t) => sum + (t.weighted ?? 0), 0);
  const half = Math.ceil(queue.length / 2);
  let stop;
  o.work = mkdtempSync(join(o.out, "work-"));
  const step = async (item) => {
    if (stop || has(item)) return;
    if (spent() >= o.budget) { stop = `spent ${spent()} weighted tokens, at or over the budget of ${o.budget}`; return; }
    await review(item, o);
  };
  try {
    await pool(queue.slice(0, half), o.parallel, step);
    const done = queue.filter(has).length, projected = done ? Math.round((spent() / done) * queue.length) : 0;
    if (!stop && half < queue.length && projected > o.budget) stop = `${done} reviews spent ${spent()} weighted tokens, so ${queue.length} reviews would spend about ${projected}, over the budget of ${o.budget}`;
    await pool(queue.slice(half), o.parallel, step);
    const byId = new Map(picks.map((p) => [p.id, p])), judged = new Set(listJson(join(o.out, "judge")).map((j) => j.trial));
    const toJudge = listJson(join(o.out, "trials")).filter((t) => t.ok && byId.get(t.pick)?.kind === "known" && !judged.has(t.id));
    await pool(toJudge, o.parallel, (t) => judge(t, byId.get(t.pick), o));
  } finally { rmSync(o.work, { recursive: true, force: true }); }
  return scoreFolder({ out: o.out, manifest: o.manifest, stop, budget: o.budget, reviewer: o.reviewer.path });
}

export function scoreFolder({ out, manifest = MANIFEST, handCheck, stop, budget, reviewer }) {
  if (!existsSync(join(out, "trials"))) throw new Error(`${resolve(out)} has no trials folder: give the --out folder of a replay run`);
  const { picks } = loadManifest(manifest), trials = listJson(join(out, "trials"));
  const judgments = Object.fromEntries(listJson(join(out, "judge")).map((j) => [j.trial, j]));
  const hand = handCheck ? readJson(handCheck) : existsSync(join(out, "hand-check.json")) ? readJson(join(out, "hand-check.json")) : [];
  const scores = { reviewer: reviewer ?? trials[0]?.reviewer ?? null, manifest: resolve(manifest), picks: picks.length, stop: stop ?? null, budget: budget ?? null,
    spentWeighted: trials.reduce((s, t) => s + (t.weighted ?? 0), 0), judgeWeighted: Object.values(judgments).reduce((s, j) => s + (j.weighted ?? 0), 0),
    remoteCalls: trials.filter((t) => t.remote?.length).map((t) => t.id), ...score({ picks, trials, judgments, handCheck: hand }) };
  writeFileSync(join(out, "scores.json"), `${JSON.stringify(scores, null, 1)}\n`);
  return scores;
}

const pct = (r) => (r.n ? `${r.k} of ${r.n} (${(100 * r.rate).toFixed(0)}%, 95% range ${r.wilson95.map((v) => (100 * v).toFixed(0)).join(" to ")}%)` : "none scored");
const spread = (q, unit) => (q.n ? `p25 ${q.p25.toFixed(2)}, median ${q.median.toFixed(2)}, p90 ${q.p90.toFixed(2)} ${unit} (${q.n} reviews)` : "none");
export function scoreLines(s) {
  return [
    `reviews: ${s.reviews.ok} ok of ${s.reviews.run} run, ${s.reviews.judged} judged${s.stop ? `; stopped: ${s.stop}` : ""}`,
    `recall (named at medium or high): ${pct(s.recall)}`,
    `named at any severity: ${pct(s.namedAnySeverity)}`,
    `false alarms (clean reviews with a medium or high finding): ${pct(s.falseAlarm)}; ${s.falseAlarm.findings} such findings`,
    `heads whose two reviews differ on the known problem at medium or high: ${pct(s.noiseKnown)}`,
    `heads whose two reviews differ on any medium or high finding (the stop rule's measure): ${pct(s.noiseAny)}`,
    `weighted tokens per review: ${spread({ ...s.weightedTokens, ...Object.fromEntries(["p25", "median", "p90"].map((k) => [k, s.weightedTokens[k] / 1e6])) }, "M")}`,
    `minutes per review: ${spread(s.minutes, "min")}`,
    `judge agreement with the hand-check: ${pct(s.judgeAgreement)}${s.judgeAgreement.unmatched?.length ? `; ${s.judgeAgreement.unmatched.length} hand-check trials match no judged trial: ${s.judgeAgreement.unmatched.join(", ")}` : ""}`,
    `spent: ${(s.spentWeighted / 1e6).toFixed(2)} M weighted tokens on reviews, ${(s.judgeWeighted / 1e6).toFixed(2)} M on the judge`,
  ];
}

const USAGE = `usage:
  node scripts/replay.mjs run --reviewer <agent definition .md> --out <folder> [--manifest <file>] [--only <id,id>] [--trials ${DEFAULTS.trials}] [--parallel ${DEFAULTS.parallel}] [--budget ${DEFAULTS.budget}] [--model ${DEFAULTS.model}] [--judge-model ${DEFAULTS.judgeModel}] [--timeout-minutes ${DEFAULTS.timeoutMinutes}] [--claude <program>]
  node scripts/replay.mjs score --out <folder> [--manifest <file>] [--hand-check <file>]
  node scripts/replay.mjs check [--manifest <file>]`;

const OPTIONS = {
  run: ["reviewer", "out", "manifest", "only", "trials", "parallel", "budget", "model", "judge-model", "timeout-minutes", "claude"],
  score: ["out", "manifest", "hand-check"],
  check: ["manifest"],
};

export function parseArgs(argv) {
  const [command, ...rest] = argv, o = {};
  const NUMBERS = ["trials", "parallel", "budget", "timeoutMinutes"];
  if (!OPTIONS[command]) throw new Error(USAGE);
  for (let i = 0; i < rest.length; i += 2) {
    const name = /^--([a-z-]+)$/.exec(rest[i])?.[1], value = rest[i + 1];
    if (!name || value === undefined) throw new Error(`${rest[i]} is not an option with a value\n${USAGE}`);
    if (!OPTIONS[command].includes(name)) throw new Error(`--${name} is not an option of ${command}\n${USAGE}`);
    const key = name.replace(/-(\w)/g, (_, c) => c.toUpperCase());
    o[key] = NUMBERS.includes(key) ? Number(value) : key === "only" ? value.split(",") : value;
    if (NUMBERS.includes(key) && !(o[key] > 0)) throw new Error(`--${name} takes a positive number`);
  }
  if ((command !== "check" && !o.out) || (command === "run" && !o.reviewer)) throw new Error(USAGE);
  return { command, ...o };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { command, ...o } = parseArgs(process.argv.slice(2));
    if (command === "check") console.log(`${loadManifest(o.manifest ?? MANIFEST).picks.length} picks: the manifest is valid and no brief holds its known finding`);
    else console.log(scoreLines(command === "run" ? await replay(o) : scoreFolder(o)).join("\n"));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
