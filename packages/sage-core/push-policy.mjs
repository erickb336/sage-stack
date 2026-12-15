import { spawnSync } from "node:child_process";
import { isAbsolute, resolve } from "node:path";
import { programsRun } from "./command-reader.mjs";
import { GIT_VALUE, gitSubcommand, programName, unreadable } from "./command-policy.mjs";
import { identityWords, sh } from "./agent-rules.mjs";
import { GH_READ_MS, GIT_READ_MS, PUSH_DRY_RUN_MS, readTime, SlowRead, timedOut } from "./host-limits.mjs";
import { STABLE } from "./stable.mjs";

const capital = (text) => text[0].toUpperCase() + text.slice(1);

export function gitHubRepository(url) {
  const m = /^(?:(?:https|ssh):\/\/(?:[^@\/\s?#%]+@)?(?:ssh\.)?github\.com(?::\d+)?\/|[^@\/\s:?#%]+@(?:ssh\.)?github\.com:)([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/i.exec(url ?? "");
  return m && !/^\.+$/.test(m[1]) && !/^\.+$/.test(m[2]) ? `${m[1]}/${m[2]}` : undefined;
}

function timedRun(program, args, cap, env, what) {
  const timeout = readTime(cap, what);
  const r = spawnSync(program, args, { encoding: "utf8", timeout, killSignal: "SIGKILL", maxBuffer: 2 ** 24, stdio: ["ignore", "pipe", "pipe"], env });
  if (r.error?.code === "ETIMEDOUT") throw timedOut(what, cap, timeout);
  return r.error ? { status: 1, stdout: "", stderr: r.error.message } : r;
}
const GIT_READS = { config: "the read of the push's settings (git config)", log: "the read of the new commits (git log)", push: "git's dry run of the push (git push --dry-run)" };
const runGit = (dir, words, sub, cap = GIT_READ_MS) => timedRun("git", ["-C", dir, ...words], cap,
  { ...process.env, GIT_DIR: undefined, GIT_WORK_TREE: undefined, GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1", GIT_TERMINAL_PROMPT: "0" }, GIT_READS[sub] ?? `the read of git ${sub}`);
export const readGh = (args) => {
  const r = timedRun("gh", args, GH_READ_MS, { ...process.env, GH_HOST: undefined, GH_REPO: undefined }, "the read of the default branch from GitHub");
  return r.status === 0 ? r.stdout : undefined;
};
const MOST_COMMITS = 1000;
const REPORT = "report it: an agent tells the chief, and the chief tells the user";
const shown = (email) => JSON.stringify(email.length > 80 ? `${email.slice(0, 80)}…` : email).slice(1, -1).replace(/[\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
const anonymous = (url) => url.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/]*@/i, "$1").replace(/^[^/:@]+@(?=[^/]*:)/, "");
const DRY_RUN = ["--dry-run", "--porcelain", "--no-verify", "--recurse-submodules=check", "--dry-run"];
const REF_LINE = /^([ +\-*=!])\t([^\t]*):([^\t]*)\t/;
const FORCE = "sage mode never force-pushes. Push a new commit instead.";
const TO_STABLE = `${STABLE} is the branch that users install: it moves only forward, past reviewed changes, through the state tool's stable move, which only the chief runs. Push the task's branch and open a pull request.`;

export function createPushPolicy({ readGh: ghReader = readGh, mainReason = "work reaches main only through a pull request. Push the task's branch and open a pull request.", moveNote = "" } = {}) {
  if (typeof ghReader !== "function") throw new TypeError("readGh must be a function");
  if (typeof mainReason !== "string" || !mainReason.trim() || mainReason.length > 2048 || /[\x00-\x1f\x7f]/.test(mainReason)) throw new TypeError("mainReason must be a bounded message without control characters");
  const pushText = (text) => /\bpush\b/i.test(/\bgit\b([\s\S]*)/i.exec(text)?.[1] ?? "");
  const bare = (text) => text.replace(/\\\n/g, "").replace(/['"\\]/g, "");
  function pushProblem(command, cwd, hooks = {}) {
    let programs;
    try {
      ({ programs } = programsRun(command, cwd, undefined, { contextEvidence: true }));
    } catch (e) {
      return pushText(bare(command)) ? `${unreadable(e, "a push")} Write the push as a plain git push.` : undefined;
    }
    defaults.clear();
    try {
      for (const { run, wrapper, uncertainDirectory } of programs) {
        if (wrapper) continue;
        const why = programName(run.word) === "git" && /^push$/i.test(gitSubcommand(run.args, 0))
          ? pushWhy(run.args, uncertainDirectory ? undefined : run.dir ?? cwd, hooks) : sendsOtherwise(run.word, run.args);
        if (why) return why;
      }
    } catch (e) {
      if (!(e instanceof SlowRead)) throw e;
      return `the hook could not check this push in time (${e.message}), so it refuses the push. Nothing was sent. Push again in a minute. If it is refused again, ${REPORT}.`;
    }
    return undefined;
  }
  function pushWhy(words, cwd, { owner, identity, stable }) {
    if (cwd === undefined || !isAbsolute(cwd)) return "the hook cannot tell which checkout this push runs in, after a cd that it cannot follow (cd $X, cd -). Name the checkout with git -C <dir>.";
    let k = 0;
    for (; !/^push$/i.test(words[k]); k += GIT_VALUE.test(words[k]) ? 2 : 1);
    const before = words.slice(0, k), rest = words.slice(k + 1), end = rest.includes("--") ? rest.indexOf("--") : rest.length;
    const read = (args) => { const r = runGit(cwd, [...before, ...args], args[0]); return r.status === 0 ? r.stdout : undefined; };
    const dry = runGit(cwd, [...before, "push", ...rest.slice(0, end), ...DRY_RUN, ...rest.slice(end)], "push", PUSH_DRY_RUN_MS);
    if (dry.status !== 0) {
      const said = dry.stderr.split("\n").filter((l) => /^(?:fatal|error): /.test(l)).join(" ") || dry.stderr.trim().split("\n")[0] || `exit ${dry.status}`;
      return `git's dry run of this push failed, so the hook refuses the push. Nothing was sent. Git says: ${said.slice(0, 400)}`;
    }
    const dir = read(["rev-parse", "--show-toplevel"])?.trim() || resolve(cwd);
    const remotes = new Map((read(["remote", "-v"]) ?? "").split("\n").map((l) => /^(\S+)\t(.*) \(push\)$/.exec(l)).filter(Boolean).map(([, name, url]) => [anonymous(url), name]));
    const sent = [];
    let remote;
    for (const line of dry.stdout.split("\n")) {
      if (line.startsWith("To ")) {
        remote = remotes.get(line.slice(3));
        if (remote === undefined) return `this push goes to ${line.slice(3)}, which is not a remote of this checkout (git remote -v), so the hook cannot tell its default branch. Nothing was sent. Push to a remote of the checkout, by its name.`;
      }
      const [, flag, from, to] = REF_LINE.exec(line) ?? [];
      if (!flag || flag === "=") continue;
      if (flag === "+") return FORCE;
      const branch = /^refs\/heads\/(.+)$/.exec(to)?.[1];
      if (branch === undefined) return `this push sends ${to}, which is not a branch. Nothing was sent. sage mode pushes branches only; a release makes its tag with gh release create. When git follows tags (--follow-tags, or the git setting push.followTags), push with --no-follow-tags.`;
      sent.push({ remote, branch, from, remove: flag === "-" });
    }
    if (!sent.length) return undefined;
    const settings = read(["config", "-z", "--list"]);
    if (settings === undefined) return `the hook cannot read git's settings for this checkout, so it cannot tell where the push goes, and it refuses the push. Nothing was sent. Check that ${dir} is a git checkout (git -C ${sh(dir)} config --list), then push again.`;
    const entries = settings.split("\0").filter(Boolean).map((s) => (s.includes("\n") ? [s.slice(0, s.indexOf("\n")), s.slice(s.indexOf("\n") + 1)] : [s, "true"]));
    const all = (key) => entries.filter(([name]) => name === key).map(([, value]) => value);
    for (const { remote, branch } of sent) {
      if (/^(?:main|master)$/i.test(branch)) return mainReason;
      const target = remoteDefault(remote, all);
      if (target.why) return target.why;
      if (branch.toLowerCase() === target.name.toLowerCase()) return `${branch} is the default branch of ${remote}: ${mainReason}`;
      if (branch.toLowerCase() !== STABLE || !stable) continue;
      try { if (stable(dir)) return TO_STABLE; } catch (e) {
        if (e instanceof SlowRead) throw e;
        return `the hook cannot read the project's setting stable (${e?.message ?? e}), so it cannot tell if ${STABLE} is the branch that users install, and it refuses the push. Nothing was sent. ${capital(REPORT)}.`;
      }
    }
    return ownerWhy(dir, sent, owner) ?? authorWhy(dir, sent.filter((s) => !s.remove), identity, read);
  }
  function authorWhy(dir, sent, identity, read) {
    if (!sent.length || !identity) return undefined;
    let wanted;
    try { wanted = identity(dir); } catch (e) {
      if (e instanceof SlowRead) throw e;
      return `the hook cannot read the project's setting commit_email (${e?.message ?? e}), so it cannot check the emails of the new commits, and it refuses the push. Nothing was sent. ${capital(REPORT)}.`;
    }
    if (typeof wanted?.email !== "string" || !wanted.email) return undefined;
    const same = (email) => email.toLowerCase() === wanted.email.toLowerCase();
    for (const { remote, branch, from } of sent) {
      const out = read(["log", `--max-count=${MOST_COMMITS + 1}`, "--topo-order", "--no-show-signature", "--format=%H %P%x00%ae%x00%ce", from, "--not", `--remotes=${remote}`, "--"]);
      if (out === undefined) return `the hook cannot read the new commits of ${branch} (git log ${from} --not --remotes=${remote}), so it cannot check their emails, and it refuses the push. Nothing was sent. ${capital(REPORT)}.`;
      const commits = out.split("\n").filter(Boolean).map((line) => {
        const [ids, author = "", committer = ""] = line.split("\0"), [sha, ...parents] = ids.split(" ").filter(Boolean);
        return { sha, parents, emails: { author, committer } };
      });
      const fetch = `First, if ${remote} may hold some of them already, run git -C ${sh(dir)} fetch ${remote} and push again. A commit that this checkout has not fetched counts as new.`;
      if (commits.length > MOST_COMMITS) return `this push sends more than ${MOST_COMMITS.toLocaleString("en")} new commits on ${branch}, so the hook does not check their emails, and it refuses the push. ${fetch} If it is still refused, the user pushes it.`;
      const bad = commits.filter((c) => !Object.values(c.emails).every(same));
      if (!bad.length) continue;
      const who = (c) => {
        const wrong = new Map();
        for (const [role, email] of Object.entries(c.emails)) if (!same(email)) wrong.set(shown(email), [...wrong.get(shown(email)) ?? [], role]);
        return [...wrong].map(([email, roles]) => `${roles.join(" and ")} ${email}`).join(", ");
      };
      const named = `${bad.slice(0, 5).map((c) => `${c.sha.slice(0, 7)} (${who(c)})`).join(", ")}${bad.length > 5 ? ` and ${bad.length - 5} more` : ""}`;
      const said = `this push sends ${bad.length} commit${bad.length === 1 ? "" : "s"} on ${branch} whose email is not the project's no-reply identity ${wanted.email} (the logbook setting commit_email): ${named}. Nothing was sent. ${fetch} If the push is still refused:`;
      const linear = commits.every((c, i) => c.parents.length === 1 && (i === commits.length - 1 || c.parents[0] === commits[i + 1].sha));
      if (!linear) return `${said} the new commits are not one straight line (they hold a merge commit or a root commit), so there is no rewrite line: a rebase would also rewrite main's commits. ${capital(REPORT)}.`;
      const current = read(["rev-parse", "--abbrev-ref", "HEAD"])?.trim();
      const local = /^refs\/heads\/(.+)$/.exec(from)?.[1] ?? current;
      const home = read(["worktree", "list", "--porcelain", "-z"])?.split("\0\0").map((entry) => entry.split("\0")).find((lines) => lines.includes(`branch refs/heads/${local}`))?.[0]?.replace(/^worktree /, "");
      const at = home ?? dir;
      const away = home !== undefined ? (home === dir ? "" : ` ${local} is checked out in ${home}, so the line runs there.`)
        : current === local ? "" : ` The line checks out ${local}, so ${dir} stays on ${local} after it${current && current !== "HEAD" ? `: switch back with git -C ${sh(dir)} switch ${sh(current)}` : ""}.`;
      return `${said} the rewrite line at the end is only for your own commits that a wrong local email made. Never rewrite a commit by another person, because the line makes you its author: the user pushes such a commit, so ${REPORT}.${away} Rewrite the new commits with that identity, then push again: git -C ${sh(at)} ${identityWords(wanted)} rebase --keep-empty --exec 'git commit --amend --no-edit --reset-author --allow-empty --allow-empty-message' ${commits.at(-1).parents[0]} ${sh(local)}`;
    }
    return undefined;
  }
  function ownerWhy(dir, sent, owner) {
    if (!owner) return undefined;
    for (const { branch } of sent) {
      let bar;
      try {
        bar = owner(dir, branch);
      } catch (e) {
        if (e instanceof SlowRead) throw e;
        bar = `the hook cannot tell which chief owns ${branch} (${e?.message ?? e}), so it refuses the push. Nothing was sent. Push again in a minute. If it is refused again, ${REPORT}.`;
      }
      if (bar) return bar;
    }
    return undefined;
  }
  function sendsOtherwise(word, args) {
    const name = programName(word);
    if (name === "git") return gitSubcommand(args, 0).toLowerCase() === "subtree" && args.some((a) => /^push$/i.test(a)) ? "git subtree push sends commits that the hook cannot check. Push the task's branch with git push." : undefined;
    if (name !== "gh") return undefined;
    const words = args.filter((a) => !a.startsWith("-"));
    if (words[0] === "repo" && words[1] === "sync") return "gh repo sync writes a branch on GitHub outside a pull request, so sage mode refuses it. Ask the user.";
    if (words[0] === "repo" && words[1] === "edit" && args.some((a) => /^--default-branch/.test(a))) return `gh repo edit --default-branch moves the default branch, and only the user does that.${moveNote}`;
    return undefined;
  }
  const defaults = new Map();
  function gitHubDefault(path) {
    if (!defaults.has(path)) {
      const out = ghReader(["api", "--hostname", "github.com", path, "--jq", ".default_branch"]);
      if (out !== undefined && typeof out !== "string") throw new TypeError("readGh must return gh's output or undefined");
      const name = out?.trim();
      defaults.set(path, name && !/[\s\x00-\x1f\x7f]/.test(name) ? name : undefined);
    }
    return defaults.get(path);
  }
  function remoteDefault(remote, values) {
    const urls = values(`remote.${remote}.pushurl`).length ? values(`remote.${remote}.pushurl`) : values(`remote.${remote}.url`);
    const repos = urls.map(gitHubRepository);
    if (!repos.length || repos.some((r) => !r)) return { why: `${remote} is not a GitHub repository URL that the hook can read (https://github.com/<owner>/<name>), so it cannot tell its default branch.` };
    const names = [...new Set(repos.map((r) => gitHubDefault(`repos/${r}`)))];
    if (names.some((n) => !n)) return { why: `the hook cannot read the default branch of ${repos.join(", ")} from GitHub (gh api), so it refuses the push. Check that gh is logged in.` };
    if (names.length > 1) return { why: `${remote} sends to repositories with different default branches (${names.join(", ")}).` };
    return { name: names[0] };
  }

  return Object.freeze({ pushProblem });
}

export function pushedBranches(command, cwd) {
  if (typeof command !== "string" || !/\bpush\b/i.test(command)) return [];
  let programs;
  try { ({ programs } = programsRun(command, cwd, undefined, { contextEvidence: true })); } catch { return []; }
  const sent = [];
  for (const { run, wrapper, uncertainDirectory } of programs) {
    if (wrapper || uncertainDirectory || programName(run.word) !== "git" || !/^push$/i.test(gitSubcommand(run.args, 0))) continue;
    const words = run.args, names = [];
    let dir = run.dir ?? cwd, k = 0, remove = false;
    for (; !/^push$/i.test(words[k]); k += GIT_VALUE.test(words[k]) ? 2 : 1) if (words[k] === "-C") dir = resolve(dir, words[k + 1]);
    for (k++; k < words.length; k++) {
      if (words[k] === "-o" || words[k] === "--push-option") k++;
      else if (words[k] === "--delete" || words[k] === "-d") remove = true;
      else if (!words[k].startsWith("-")) names.push(words[k]);
    }
    if (!remove && typeof dir === "string" && isAbsolute(dir)) for (const name of names.slice(1)) sent.push({ dir, branch: name.slice(name.indexOf(":") + 1).replace(/^(?:refs\/)?(?:heads\/)?/i, "") });
  }
  return sent;
}
