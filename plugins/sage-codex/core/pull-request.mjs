import { spawnSync } from "node:child_process";
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";
import { GH_READ_MS, GIT_READ_MS, readTime, SlowRead, timedOut } from "./host-limits.mjs";
import { readLocalGit } from "./local-git.mjs";

export const PR = /^[1-9][0-9]*$/;
const ghReadLimit = (env, cap) => {
  const ms = Number(env.SAGE_GH_READ_MS);
  return Number.isSafeInteger(ms) && ms > 0 ? ms : cap;
};
export const lateMerge = (e) => `${e.message}. Nothing merged. Run the merge again in a minute; if it fails again, tell the user.`;

export function pullRequestHead(pr, cwd, env = process.env) {
  if (!/^\d+$/.test(String(pr ?? "")) || !BigInt(pr)) throw new Error("the merge names no pull request number");
  pr = String(BigInt(pr));
  const cap = ghReadLimit(env, GH_READ_MS), timeout = readTime(cap, `gh pr view ${pr}`);
  const r = spawnSync("gh", ["pr", "view", pr, "--json", "headRefName,isCrossRepository"], { cwd, encoding: "utf8", timeout, killSignal: "SIGKILL", maxBuffer: 2 ** 20, stdio: ["ignore", "pipe", "ignore"], env: { ...env, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1" } });
  if (r.error) throw r.error.code === "ETIMEDOUT" ? timedOut(`gh pr view ${pr}`, cap, timeout) : r.error;
  if (r.status !== 0) throw new Error(`gh pr view ${pr} failed`);
  const view = JSON.parse(r.stdout);
  if (view?.isCrossRepository !== false) throw new Error(`PR ${pr} is not a branch of this repository`);
  if (typeof view.headRefName !== "string" || !view.headRefName) throw new Error("gh gave no head branch");
  return view.headRefName;
}

export const USERS_FOLDER = "for-users";
export const USERS_MAX = 64 * 1024;
export const USERS_TITLE = "What changes for users";
const USERS_HEADING = /^ {0,3}(#{1,6})[ \t]+what change[sd] for (?:users|you)[ \t]*:?[ \t]*#*[ \t]*$/i;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]|$)/, FENCE = /^ {0,3}(`{3,}|~{3,})/;

export function usersPart(body) {
  const lines = String(body ?? "").split(/\r?\n/), start = lines.findIndex((line) => USERS_HEADING.test(line));
  if (start < 0) return "";
  const level = USERS_HEADING.exec(lines[start])[1].length, part = [];
  let fence = null;
  for (const line of lines.slice(start + 1)) {
    const mark = FENCE.exec(line)?.[1];
    if (mark && (!fence || (mark[0] === fence[0] && mark.length >= fence.length))) fence = fence ? null : mark;
    else if (!fence && (HEADING.exec(line)?.[1].length ?? 7) <= level) break;
    part.push(line);
  }
  const text = part.join("\n").trim();
  return Buffer.byteLength(text) > USERS_MAX ? "" : text;
}

export function pullRequestBody(pr, repository, cwd, env = process.env) {
  if (!PR.test(String(pr ?? ""))) throw new Error("the task names no pull request number");
  const timeout = ghReadLimit(env, 5000);
  const r = spawnSync("gh", ["pr", "view", String(pr), "--repo", repository, "--json", "body"], { cwd, encoding: "utf8", timeout, killSignal: "SIGKILL", maxBuffer: 2 ** 22, stdio: ["ignore", "pipe", "ignore"], env: { ...env, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1" } });
  if (r.error) throw new Error(r.error.code === "ETIMEDOUT" ? `gh did not answer in ${timeout / 1000} seconds` : r.error.message);
  if (r.status !== 0) throw new Error(`gh pr view ${pr} failed`);
  const body = JSON.parse(r.stdout)?.body;
  if (typeof body !== "string") throw new Error("gh gave no body");
  return body;
}

export function keptUsersText(logbook, task) {
  if (!/^T[1-9]\d*$/.test(String(task))) return null;
  let fd;
  try {
    if (!lstatSync(join(logbook, USERS_FOLDER)).isDirectory()) return null;
    fd = openSync(join(logbook, USERS_FOLDER, `${task}.md`), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const info = fstatSync(fd);
    if (!info.isFile() || info.size > USERS_MAX) return null;
    const bytes = Buffer.alloc(info.size), read = readSync(fd, bytes, 0, info.size, 0);
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, read)).trim() || null;
  } catch { return null; }
  finally { if (fd !== undefined) closeSync(fd); }
}

const MERGES_MAX = 100, FILES_MAX = 3000, PAGES_MS = 15000, SHA = /^[0-9a-f]{40}$/;
export const REPO = "repos/{owner}/{repo}";
const ghRead = (cwd, env) => (args, what = `gh ${args.slice(0, 2).join(" ")}`) => {
  const { GH_HOST, GH_REPO, ...rest } = env;
  const cap = ghReadLimit(env, args.includes("--paginate") ? PAGES_MS : GH_READ_MS), timeout = readTime(cap, what);
  const r = spawnSync("gh", args, { cwd, encoding: "utf8", timeout, killSignal: "SIGKILL", maxBuffer: 2 ** 24, stdio: ["ignore", "pipe", "pipe"], env: { ...rest, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1" } });
  if (r.error) throw r.error.code === "ETIMEDOUT" ? timedOut(what, cap, timeout) : r.error;
  if (r.status !== 0) throw new Error(`gh ${args.slice(0, 2).join(" ")} failed: ${(r.stderr || r.stdout).trim().split("\n")[0]}`);
  return args.includes("--paginate") ? r.stdout.split("\n").filter(Boolean).map((line) => JSON.parse(line)) : JSON.parse(r.stdout);
};
const localRead = (cwd) => (args, input) => readLocalGit(cwd, args, input, { timeout: GIT_READ_MS }).toString();
const isTime = (text) => typeof text === "string" && !Number.isNaN(Date.parse(text));

function changedFiles(gh, n, count) {
  const list = gh(["api", `${REPO}/pulls/${n}/files?per_page=100`, "--paginate", "--jq", ".[] | .filename | @json"], `gh api pulls/${n}/files`);
  if (!Array.isArray(list) || list.some((path) => typeof path !== "string")) throw new Error(`GitHub gave no list of the changed files of PR ${n}`);
  if (count !== undefined && list.length < count) throw new Error(`GitHub listed only ${list.length} of the ${count} changed files of PR ${n}`);
  if (count === undefined && list.length >= FILES_MAX) throw new Error(`PR ${n} has ${FILES_MAX} or more changed files, and GitHub lists only ${FILES_MAX}`);
  return list;
}

class Refused extends Error {}
function laterFiles(read, base, after) {
  const git = (args, input) => {
    try { return read(args, input); } catch (e) {
      if (e instanceof SlowRead) throw e;
      throw new Refused(`the merge check cannot read the files of the later merges into main from git in this checkout (git ${args[0]}: ${String(e?.stderr ?? "").trim().split("\n")[0] || e?.message || e}), so it refuses the merge. Nothing merged. Tell the user.`);
    }
  };
  if (git(["rev-parse", "--is-shallow-repository"]).trim() !== "false") throw new Refused("this checkout is shallow, so it cannot read the files of the later merges into main. Nothing merged. Run git fetch --unshallow origin, then merge again.");
  const found = git(["cat-file", "--batch-check=%(objectname) %(objecttype)"], [base, ...after].map((m) => `${m.sha}\n`).join("")).split("\n");
  const missing = [base, ...after].find((m, i) => found[i] !== `${m.sha} commit`);
  if (missing) throw new Refused(`this checkout does not have main's merge ${missing.sha.slice(0, 7)} (PR ${missing.number}), so it cannot read the files of the later merges. Nothing merged. Run git fetch origin, then merge again.`);
  const owner = new Map(after.map((m) => [m.sha, m.number])), files = new Map(after.map((m) => [m.number, []]));
  let open = [], commit;
  const close = () => { if (owner.has(commit)) files.get(owner.get(commit)).push(...open.splice(0)); };
  for (const word of git(["log", "--first-parent", "--diff-merges=first-parent", "--no-renames", "--name-only", "-z", "--format=%x01%H", "--topo-order", "--reverse", `^${base.sha}`, ...after.map((m) => m.sha), "--"]).split("\0")) {
    const token = word.replace(/^\n/, "");
    if (!token.startsWith("\x01")) { if (token) open.push(token); continue; }
    close();
    commit = token.slice(1);
  }
  close();
  return after.map((m) => ({ n: m.number, files: files.get(m.number) }));
}

export const pullView = (gh, pr) => gh(["api", `${REPO}/pulls/${pr}`, "--jq", "{base: .base.ref, changed: .changed_files, ref: .head.ref, state, merged: .merged_at, by: .merged_by.login, commit: .merge_commit_sha, head: .head.sha, main: .base.repo.default_branch}"]);
export function pullMerge(gh, pr) {
  const view = pullView(gh, pr), named = (text) => typeof text === "string" && text !== "";
  if (!["open", "closed"].includes(view?.state) || !named(view.base) || !named(view.main)) throw new Error(`GitHub gave no state, base branch or default branch of PR ${pr}`);
  if (view.merged && !(isTime(view.merged) && SHA.test(view.commit ?? "") && SHA.test(view.head ?? ""))) throw new Error(`GitHub gave no time, merge commit or head commit of the merge of PR ${pr}`);
  return view;
}
export const headCommit = (gh, sha) => gh(["api", `${REPO}/commits/${sha}`, "--jq", "{date: .commit.committer.date, author: .author.login, committer: .committer.login}"]);

export function githubReads(cwd, env = process.env, repository) {
  const read = ghRead(cwd, env), kept = new Map();
  return (given, what) => {
    const args = repository ? given.map((arg) => arg.replace(REPO, `repos/${repository}`)) : given;
    const key = JSON.stringify(args);
    if (!kept.has(key)) kept.set(key, read(args, what));
    return kept.get(key);
  };
}

export const EVALS_FOLDER = "docs/evals/";
export function evalPagePull(pr, cwd, env = process.env) {
  const gh = ghRead(cwd, env);
  const view = gh(["api", `${REPO}/pulls/${pr}`, "--jq", '{state, merged: .merged_at, changed: .changed_files, text: ((.title // "") + "\\n" + (.body // ""))}'], `gh api pulls/${pr}`);
  if (!["open", "closed"].includes(view?.state) || !Number.isInteger(view.changed) || typeof view.text !== "string") throw new Error(`GitHub gave no state, count of changed files or title of PR ${pr}`);
  return { state: view.merged ? "merged" : view.state, text: view.text, pages: changedFiles(gh, pr, view.changed).filter((path) => path.startsWith(EVALS_FOLDER)) };
}

export function mainOverlap(pr, sha, cwd, env = process.env, gh = ghRead(cwd, env), git = localRead(cwd), mergedAt) {
  let base, since, closed, after, hits;
  try {
    const view = pullView(gh, pr);
    since = headCommit(gh, sha).date;
    if (typeof view?.base !== "string" || !Number.isInteger(view.changed) || !isTime(since)) throw new Error("GitHub gave no base branch, count of changed files or commit time");
    base = view.base;
    closed = gh(["api", `${REPO}/pulls?state=closed&base=${encodeURIComponent(base)}&sort=updated&direction=desc&per_page=${MERGES_MAX}`, "--jq", "[.[] | {number, merged: .merged_at, updated: .updated_at, sha: .merge_commit_sha}]"]);
    if (!Array.isArray(closed) || closed.some((m) => !Number.isInteger(m?.number) || !isTime(m.updated) || (m.merged !== null && !isTime(m.merged)))) throw new Error("GitHub gave a closed pull request with no number, update time or merge time");
    if (closed.length >= MERGES_MAX && closed.every((m) => Date.parse(m.updated) >= Date.parse(since))) return `${MERGES_MAX} or more pull requests into ${base} closed or changed after the head ${sha.slice(0, 7)} of PR ${pr}, so the merge check refuses: CI may never have run on a head that holds their merges. Merge ${base} into the branch, wait for CI to pass on the new head, then check again.`;
    const merges = closed.filter((m) => m.merged && m.number !== Number(pr) && !(Date.parse(m.merged) > Date.parse(mergedAt))).sort((a, b) => Date.parse(a.merged) - Date.parse(b.merged) || a.number - b.number);
    after = merges.filter((m) => Date.parse(m.merged) >= Date.parse(since));
    if (!after.length) return "";
    const before = merges.findLast((m) => Date.parse(m.merged) < Date.parse(since));
    const mine = new Set(changedFiles(gh, pr, view.changed));
    const local = before && [before, ...after].every((m) => SHA.test(m.sha ?? ""));
    hits = (local ? laterFiles(git, before, after) : after.map((m) => ({ n: m.number, files: changedFiles(gh, m.number) })))
      .map((m) => ({ n: m.n, files: [...new Set(m.files.filter((p) => mine.has(p)))] })).filter((m) => m.files.length).sort((a, b) => a.n - b.n);
  } catch (e) {
    if (e instanceof Refused) return e.message;
    if (e instanceof SlowRead) return lateMerge(e);
    return `the merge check cannot read from GitHub which merges into the base branch came after the last CI of PR ${pr} (${e?.message ?? e}), so it refuses the merge. Check that gh is logged in, then check again.`;
  }
  if (!hits.length) return "";
  return `PR ${pr} changes files that ${hits.length === 1 ? "a merge" : "merges"} into ${base} after its last CI also changed: ${hits.map((m) => `PR ${m.n} (${m.files.join(", ")})`).join("; ")}. CI never ran on a head that holds both changes. Merge ${base} into the branch, wait for CI to pass on the new head, record checks-pass on it, then check again.`;
}

export { ghReadLimit };
