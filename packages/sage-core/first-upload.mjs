import { spawnSync } from "node:child_process";
import { GH_READ_MS, readTime, timedOut } from "./host-limits.mjs";

const quoted = (name) => `"${[...String(name).replace(/(?! )[\p{Cc}\p{Cf}\p{Z}"'`‘-‟＂]/gu, "")].slice(0, 60).join("")}"`;
export const FIRST_FORM = "gh api --hostname github.com -X POST repos/<owner>/<repo>/git/refs -f ref=refs/heads/main -f sha=<full commit id>";
export const MOVE_FORM = "gh repo edit github.com/<owner>/<repo> --default-branch main";
export const MOVE_NOTE = ` When the first push to a blank GitHub repository made a task's branch the default branch, the main session creates main with that form, then moves the default branch with ${MOVE_FORM}, as a command of its own that asks the user. An agent reports this to the chief.`;
export const TO_MAIN = `work reaches main only through a pull request. Push the task's branch and open a pull request. (Only the first creation of main in a blank GitHub repository asks the user, from the main session, as a command of its own: ${FIRST_FORM}, for a commit with no parent that is already on GitHub. After it, the chief tries to turn on branch protection for that branch.)${MOVE_NOTE}`;

export function firstUpload(command) {
  if (!/^[\w./= -]+$/.test(command)) return undefined;
  const words = command.trim().split(/ +/);
  if (words[0] !== "gh" || words[1] !== "api") return undefined;
  const f = {};
  for (let k = 2; k < words.length; k++) {
    const w = words[k];
    let key;
    let value;
    if (w === "--hostname") [key, value] = ["host", words[++k]];
    else if (w === "-X" || w === "--method") [key, value] = ["method", words[++k]];
    else if (w.startsWith("--method=")) [key, value] = ["method", w.slice(9)];
    else if (w === "-f") [, key, value] = /^(ref|sha)=(.*)$/.exec(words[++k] ?? "") ?? [];
    else if (!w.startsWith("-")) [key, value] = ["endpoint", w];
    if (!key || key in f || value === undefined) return undefined;
    f[key] = value;
  }
  const [, owner, repo] = /^repos\/((?!\.+\/)[\w.-]+)\/((?!\.+\/)[\w.-]+)\/git\/refs$/.exec(f.endpoint ?? "") ?? [];
  const [, branch] = /^refs\/heads\/(main|master)$/.exec(f.ref ?? "") ?? [];
  if (!repo || !branch || f.host !== "github.com" || f.method !== "POST" || !/^[0-9a-f]{40}$/.test(f.sha ?? "")) return undefined;
  return { owner, repo, branch, sha: f.sha };
}

function githubGet(path) {
  const what = `gh api ${path}`, timeout = readTime(GH_READ_MS, what);
  const env = { ...process.env, GH_HOST: undefined, GH_REPO: undefined, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1" };
  const r = spawnSync("gh", ["api", "--hostname", "github.com", "--include", path], { encoding: "utf8", timeout, killSignal: "SIGKILL", maxBuffer: 256 * 2 ** 20, stdio: ["ignore", "pipe", "ignore"], env });
  if (r.error) throw r.error.code === "ETIMEDOUT" ? timedOut(what, GH_READ_MS, timeout) : r.error;
  const status = /^HTTP\/\S+ (\d{3})/.exec(r.stdout)?.[1];
  if (!status) throw new Error("gh gave no HTTP status");
  const at = r.stdout.search(/\r?\n\r?\n/);
  return { status: Number(status), body: at < 0 ? "" : r.stdout.slice(at).trim() };
}

function json({ status, body }) {
  if (status !== 200) return {};
  try {
    return JSON.parse(body);
  } catch {
    throw new Error("GitHub's answer was not JSON");
  }
}

const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

export function firstCreation({ owner, repo, branch, sha }) {
  const where = `github.com/${owner}/${repo}`;
  const no = (why) => ({ decision: "deny", reason: `this command creates ${branch} on ${where}, and the hook asks the user only when GitHub shows that it is the first creation of ${branch} at one root commit: ${why}. ${TO_MAIN}` });
  try {
    const api = `repos/${owner}/${repo}/git`;
    const ref = githubGet(`${api}/ref/heads/${branch}`);
    if (ref.status !== 404) return no(`GitHub answered ${ref.status} for ${branch}, not 404 (no such branch)`);
    const commit = githubGet(`${api}/commits/${sha}`);
    const c = json(commit);
    if (c.sha !== sha || !/^[0-9a-f]{40}$/.test(c.tree?.sha ?? "")) return no(`GitHub has no commit ${sha} in ${owner}/${repo} (answer ${commit.status}). Push it on a task branch first`);
    if (!String(c.url).toLowerCase().startsWith(`https://api.github.com/repos/${owner}/${repo}/`.toLowerCase())) return no(`GitHub answered for another repository than ${owner}/${repo}, as for a renamed or moved repository. Use its current name`);
    if (!Array.isArray(c.parents)) return no(`GitHub's answer for commit ${sha} has no list of parents`);
    if (c.parents.length) return no(`commit ${sha} has a parent, so it is not one root commit`);
    const tree = c.tree.sha === EMPTY_TREE ? { status: 200, body: '{"tree":[]}' } : githubGet(`${api}/trees/${c.tree.sha}?recursive=1`);
    const t = json(tree);
    if (!Array.isArray(t.tree)) return no(`GitHub did not give the files of commit ${sha} (answer ${tree.status})`);
    const files = t.tree.filter((e) => e.type === "blob").length;
    const top = t.tree.map((e) => String(e.path)).filter((p) => !p.includes("/"));
    const more = top.length > 10 ? ` and ${t.truncated ? "more" : `${top.length - 10} more`}` : t.truncated ? " and more" : "";
    const names = top.length ? `; top level: ${top.slice(0, 10).map(quoted).join(", ")}${more}` : "";
    const count = files || t.truncated ? `${t.truncated ? "more than " : ""}${files} file${files === 1 && !t.truncated ? "" : "s"}` : "no files";
    return { decision: "ask", reason: `this is the first creation of ${branch} on ${where}: GitHub has no ${branch}, and commit ${sha} is one root commit with ${count}${names}. The user must approve it. After this, sage tries to turn on branch protection for ${branch} (GitHub offers it for public repos, and for private repos on paid plans).` };
  } catch (e) {
    return no(`the check on GitHub failed (${e.message})`);
  }
}

export function firstMove(command) {
  const [, owner, repo, branch] = /^gh repo edit github\.com\/((?!\.+\/)[\w.-]+)\/((?!\.+\/)[\w.-]+) --default-branch (main|master)$/.exec(command.trim()) ?? [];
  return repo && { owner, repo, branch };
}
const MOVE_MOST = { commits: 20, branches: 5, pulls: 3 };
export function moveCheck({ owner, repo, branch }) {
  const where = `github.com/${owner}/${repo}`;
  const no = (why) => ({ decision: "deny", reason: `this command moves the default branch of ${where} to ${branch}, and the hook asks the user only when GitHub shows that ${branch} is one root commit, that another branch is the default branch, and that the repository is nearly empty: ${why}.` });
  try {
    const about = json(githubGet(`repos/${owner}/${repo}`));
    if (typeof about.default_branch !== "string" || !about.default_branch) return no("GitHub gave no default branch");
    if (String(about.full_name).toLowerCase() !== `${owner}/${repo}`.toLowerCase()) return no(`GitHub answered for another repository than ${owner}/${repo}, as for a renamed or moved repository. Use its current name`);
    if (/^(?:main|master)$/i.test(about.default_branch)) return no(`the default branch is already ${quoted(about.default_branch)}`);
    const sha = json(githubGet(`repos/${owner}/${repo}/git/ref/heads/${branch}`)).object?.sha;
    if (!/^[0-9a-f]{40}$/.test(sha ?? "")) return no(`GitHub has no ${branch}. Create it first: ${FIRST_FORM}`);
    const { parents } = json(githubGet(`repos/${owner}/${repo}/git/commits/${sha}`));
    if (!Array.isArray(parents)) return no(`GitHub's answer for commit ${sha} has no list of parents`);
    if (parents.length) return no(`commit ${sha} has a parent, so ${branch} has history`);
    const count = {};
    for (const [name, path, most] of [
      [`commits on ${quoted(about.default_branch)}`, `commits?sha=${encodeURIComponent(about.default_branch)}&`, MOVE_MOST.commits],
      ["branches", "branches?", MOVE_MOST.branches],
      ["open pull requests", "pulls?state=open&", MOVE_MOST.pulls],
    ]) {
      const list = json(githubGet(`repos/${owner}/${repo}/${path}per_page=${most + 1}`));
      if (!Array.isArray(list)) return no(`GitHub gave no list of ${name}`);
      if (list.length > most) return no(`the repository has more than ${most} ${name}, so it has history`);
      count[name] = list.length;
    }
    const counts = Object.entries(count).map(([name, n]) => `${n} ${name}`).join(", ");
    return { decision: "ask", reason: `this moves the default branch of ${where} from ${quoted(about.default_branch)} to ${branch}: ${branch} is one root commit, ${sha}, and GitHub shows ${counts}. The user must approve it. After it, the task's branch can be pushed and can open a pull request into ${branch}.` };
  } catch (e) {
    return no(`the check on GitHub failed (${e.message})`);
  }
}
