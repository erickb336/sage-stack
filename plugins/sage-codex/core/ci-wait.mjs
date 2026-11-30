import { spawnSync } from "node:child_process";
import { readLocalGit } from "./local-git.mjs";
import { gitRemote } from "./shared-root.mjs";

const BUCKETS = { pass: "pass", skipping: "pass", fail: "fail", cancel: "unknown", pending: "pending" };
const RANK = ["fail", "pending", "unknown"];
const CONTROL = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?)?|[\x00-\x08\x0a-\x1f\x7f-\x9f]/g;
const JOB = /^https:\/\/([^/\s]+)\/([^/\s]+)\/([^/\s]+)\/actions\/runs\/\d+\/job\/(\d+)(?:[/?#]|$)/;
const STAMP = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z ?/;
const LOG_LINES = 30;
const NEXT = {
  pass: "CI passed on this head: start the reviews and QA on it.",
  fail: "CI failed on this head: start no review. Read the end of each failed job's log under its line, also for a failure that this pull request did not cause. Then repair it: record checks-fail on this head, add a finding with source checks, triage it fix and run round (the CI repair of your lead steps).",
  "fail, not reviewing": "CI failed on this head, and a CI repair starts only from reviewing (this task is at another state, such as repairing): end blocked, with the failed checks in EVIDENCE and Left: the checks.",
  none: "The pull request has no checks, so the project has no CI: go on, and say so in your report.",
  unknown: "End blocked, with this output in EVIDENCE and Left: the checks.",
};

const ghRead = (cwd, env) => (args) => {
  const r = spawnSync("gh", args, { cwd, env: { ...env, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1" }, encoding: "utf8", timeout: 30_000, killSignal: "SIGKILL", maxBuffer: 2 ** 26, stdio: ["ignore", "pipe", "pipe"] });
  return { status: r.error ? -1 : r.status, stdout: r.stdout ?? "", stderr: r.error ? r.error.message : r.stderr ?? "" };
};
const firstLine = (r) => (r.stderr || r.stdout).trim().split("\n")[0].replace(CONTROL, "");
const named = (name) => JSON.stringify(name.replace(CONTROL, ""));

export function readChecks(pr, sha, gh) {
  const view = gh(["pr", "view", pr, "--json", "headRefOid"]);
  let head;
  try { head = JSON.parse(view.stdout).headRefOid; } catch {}
  if (view.status !== 0 || typeof head !== "string") return { state: "unknown", text: `gh pr view ${pr} failed: ${firstLine(view)}` };
  if (head.toLowerCase() !== sha.toLowerCase()) return { state: "head", text: `PR ${pr}'s head is ${head.slice(0, 7)}, not the branch's head ${sha.slice(0, 7)}` };
  const checks = gh(["pr", "checks", pr]);
  const rows = checks.stdout.split("\n").map((line) => line.split("\t")).filter((cells) => cells.length > 1 && cells[0]).map(([name, bucket, , link]) => [name, bucket, link ?? ""]);
  if (!rows.length) return /no checks reported/i.test(checks.stderr) ? { state: "none", rows } : { state: "unknown", text: `gh pr checks ${pr} failed: ${firstLine(checks)}` };
  const states = rows.map(([, bucket]) => BUCKETS[bucket] ?? "pending"), state = RANK.find((s) => states.includes(s)) ?? "pass";
  return { state, rows, text: state === "unknown" ? `a check was cancelled: ${rows.filter(([, bucket]) => bucket === "cancel").map(([name]) => named(name)).join(", ")}` : undefined };
}

export async function waitForChecks(pr, sha, gh, { origin = null, repairs = true, ms = 540_000, every = Math.min(15_000, ms / 20), grace = Math.min(60_000, ms / 2), now = Date.now, sleep = (t) => new Promise((done) => setTimeout(done, t)) } = {}) {
  const started = now();
  for (;;) {
    const look = readChecks(pr, sha, gh), spent = now() - started;
    const done = ["pass", "fail", "unknown"].includes(look.state) || (look.state === "none" && spent >= grace);
    if (done || spent >= ms) {
      const state = done ? look.state : "runs", remote = gitRemote(origin);
      const next = done ? NEXT[state === "fail" && !repairs ? "fail, not reviewing" : state] : `${look.text ?? "CI still runs"} after ${Math.round(ms / 60_000)} minutes: run this command again.`;
      return [`CI ${state} · PR ${pr} · ${sha}`, ...(look.rows ?? []).flatMap((row) => checkLines(row, { pr, gh, origin: remote })), ...(look.state === "unknown" ? [look.text] : []), next].join("\n");
    }
    await sleep(Math.max(0, Math.min(every, ms - spent)));
  }
}

function checkLines([name, bucket, link], { pr, gh, origin }) {
  const line = `${named(name)} ${bucket}`, elsewhere = `so the wait reads no log: see its link in gh pr checks ${pr}`;
  if (bucket !== "fail") return [line];
  const job = JOB.exec(link);
  if (!job) return [`${line} · not a GitHub Actions job, ${elsewhere}`];
  if (!origin || job.slice(1, 4).join("/").toLowerCase() !== [origin.host, origin.owner, origin.repo].join("/").toLowerCase()) return [`${line} · job ${job[4]} is not in the repository of origin, ${elsewhere}`];
  const log = gh(["api", "--hostname", origin.host, `repos/${origin.owner}/${origin.repo}/actions/jobs/${job[4]}/logs`, "--allow-escape-sequences"]);
  if (log.status !== 0) return [`${line} · job ${job[4]} · the wait cannot read its log: ${firstLine(log)}`];
  return [`${line} · job ${job[4]} · the end of its log:`, ...logEnd(log.stdout).map((text) => `    ${text}`)];
}

function logEnd(log) {
  const lines = log.split("\n").map((text) => text.replace(STAMP, "").replace(CONTROL, "")).filter((text) => text.trim());
  const error = lines.findLastIndex((text) => text.startsWith("##[error]"));
  return lines.slice(0, error < 0 ? lines.length : error + 1).slice(-LOG_LINES);
}

export async function waitForCi(tool, project, task, { env = process.env, ms, gh = ghRead(project, env) } = {}) {
  const row = tool.logbookView(project, env).task(task);
  if (!row) return `the logbook has no task ${task}.`;
  if (!row.pr || !row.branch) return `${task} has no ${row.pr ? "branch" : "PR"} in the logbook yet, so there is no CI to wait for. Set it first with task set ${row.pr ? "branch" : "pr"}=.`;
  const sha = tool.branchTip(project, row.branch, env);
  if (!sha) return `the head of ${row.branch} cannot be read in this folder, so there is no CI to wait for. Report it to your chief.`;
  let origin = null;
  try { origin = readLocalGit(project, ["config", "--get", "remote.origin.url"]).toString().trim(); } catch {}
  return waitForChecks(row.pr, sha, gh, { origin, repairs: row.state === "reviewing", ...(ms ? { ms } : {}) });
}
