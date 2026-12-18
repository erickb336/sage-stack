import { spawnSync } from "node:child_process";
import { isAbsolute, resolve } from "node:path";
import { programsRun } from "./command-reader.mjs";
import { GIT_VALUE, gitSubcommand, programName, unreadable } from "./command-policy.mjs";
import { identityWords, sh } from "./agent-rules.mjs";
import { GH_READ_MS, GIT_READ_MS, PUSH_DRY_RUN_MS, readTime, SlowRead, timedOut } from "./host-limits.mjs";
import { ghReadLimit } from "./pull-request.mjs";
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
  { ...process.env, LC_ALL: "C", GIT_DIR: undefined, GIT_WORK_TREE: undefined, GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1", GIT_TERMINAL_PROMPT: "0" }, GIT_READS[sub] ?? `the read of git ${sub}`);
export const readGh = (args) => {
  const r = timedRun("gh", args, ghReadLimit(process.env, GH_READ_MS), { ...process.env, GH_HOST: undefined, GH_REPO: undefined }, "the read of the default branch from GitHub");
  return r.status === 0 ? r.stdout : undefined;
};
const MOST_COMMITS = 1000;
const REPORT = "report it: an agent tells the chief, and the chief tells the user";
const shown = (email) => JSON.stringify(email.length > 80 ? `${email.slice(0, 80)}…` : email).slice(1, -1).replace(/[\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
const anonymous = (url) => url.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/]*@/i, "$1").replace(/^[^/:@]+@(?=[^/]*:)/, "");
const DRY_RUN = ["--dry-run", "--porcelain", "--no-quiet", "--no-verify", "--recurse-submodules=check", "--receive-pack=git-receive-pack", "--dry-run"];
const REF_LINE = /^([ +\-*=!])\t([^\t]*):([^\t]*)\t/;
const FORCE = "sage mode never force-pushes. Push a new commit instead.";
const LATE = "the hook checks a push before its command starts, so a program before the push in the same command (such as a commit) could change what it sends. Nothing was sent. Run git push as a command of its own; a cd before it and a pipe after it are fine.";
const OPTIONS = "the hook cannot check these options safely before the dry run. Nothing was sent. Use git push -u <remote> <branch>.";
const UNKNOWN = "the hook cannot verify this destination before the dry run. Nothing was sent. Use a GitHub remote of this checkout, by name.";
const INCOMPLETE = "git's dry run gave an incomplete list of refs. Nothing was sent. Check the remote and push the task's branch by name.";
const FLAG = /^(-[qvnud46]+|--(all|branches|tags|delete|set-upstream|porcelain|quiet|verbose|atomic|progress|prune|(no-)?(dry-run|verify|follow-tags)|recurse-submodules=no|push-option=.+))$/;
const FORCED = /^(-[^-]*f|--(force|mirror))/;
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
    let later = false;
    try {
      for (const { run, wrapper, uncertainDirectory } of programs) {
        if (wrapper) continue;
        const push = programName(run.word) === "git" && /^push$/i.test(gitSubcommand(run.args, 0));
        const why = push ? (later ? LATE : pushWhy(run.args, uncertainDirectory ? undefined : run.dir ?? cwd, hooks)) : sendsOtherwise(run.word, run.args);
        if (why) return why;
        later ||= programName(run.word) !== "cd";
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
    for (; !/^push$/i.test(words[k]); k += GIT_VALUE.test(words[k]) ? 2 : 1) {
      if (words[k] === "-C" || words[k] === "--no-pager") continue;
      if (words[k] !== "-c" || !/^(?:user\.(?:email|name)|push\.(?:default|followTags))=/i.test(words[k + 1])) return OPTIONS;
    }
    const before = words.slice(0, k), rest = words.slice(k + 1), end = rest.includes("--") ? rest.indexOf("--") : rest.length;
    const read = (args) => { const r = runGit(cwd, [...before, ...args], args[0]); return r.status === 0 ? r.stdout : undefined; };
    const names = [], kept = [];
    for (let i = 0; i < end; i++) {
      if (rest[i] === "-o" || rest[i] === "--push-option") {
        if (++i >= end) return OPTIONS;
        continue;
      }
      if (!rest[i].startsWith("--push-option=")) kept.push(rest[i]);
      if (!rest[i].startsWith("-")) names.push(rest[i]);
      else if (FORCED.test(rest[i])) return FORCE;
      else if (!FLAG.test(rest[i])) return OPTIONS;
    }
    names.push(...rest.slice(end + 1));
    let [destination, ...refspecs] = names;
    if (refspecs.some((r) => r.startsWith("+"))) return FORCE;
    const settings = read(["config", "-z", "--list"]);
    if (settings === undefined) return UNKNOWN;
    const entries = settings.split("\0").filter(Boolean).map((s) => s.split(/\n(.*)/s));
    const all = (key) => entries.filter(([name]) => name === key).map(([, value]) => value);
    const urls = (name) => all(`remote.${name}.pushurl`).length ? all(`remote.${name}.pushurl`) : all(`remote.${name}.url`);
    if (destination === undefined) {
      const current = read(["symbolic-ref", "--short", "HEAD"])?.trim();
      if (!current) return UNKNOWN;
      destination = all(`branch.${current}.pushremote`).at(-1) ?? all("remote.pushdefault").at(-1) ?? all(`branch.${current}.remote`).at(-1) ?? "origin";
    }
    const named = entries.flatMap(([key, value]) => value === destination ? /^remote\.(.+)\.(push)?url$/.exec(key)?.[1] ?? [] : []);
    const remote = gitHubRepository(destination) ? named.find((name) => urls(name).includes(destination)) : destination;
    if (!remote || !/^[\w][\w.-]*$/.test(remote)) return UNKNOWN;
    if (!refspecs.length && (all(`remote.${remote}.push`).some((r) => r.startsWith("+")) || all(`remote.${remote}.mirror`).some((v) => !/^(false|no|off|0|)$/i.test(v ?? "true")))) return FORCE;
    const repos = urls(remote).map(gitHubRepository);
    if (!repos.length || repos.some((r) => !r)) return UNKNOWN;
    const targets = read(["remote", "get-url", "--push", "--all", remote])?.trimEnd().split("\n");
    if (targets?.length !== repos.length || targets.some((url, i) => !isAbsolute(url) && gitHubRepository(url) !== repos[i])) return UNKNOWN;
    const dry = runGit(cwd, [...before, "-c", "push.pushOption=", "push", ...kept, ...DRY_RUN, ...rest.slice(end)], "push", PUSH_DRY_RUN_MS);
    if (dry.status !== 0) {
      const behind = dry.stdout.split("\n").map((line) => /^!\t[^\t]*:refs\/heads\/([^\t]+)\t\[rejected\] \((?:non-fast-forward|fetch first)\)$/.exec(line)?.[1]).filter(Boolean);
      if (behind.length) return `${behind.join(", ")} on ${remote} has commits that this branch does not have: the two diverged, so git's dry run of this push failed, and the hook refuses the push. Nothing was sent. Run git -C ${sh(cwd)} pull --no-rebase ${remote} ${behind[0]} to merge them, then push again. Never force-push.`;
      return "git's dry run of this push failed, so the hook refuses the push. Nothing was sent. Check the branch, upstream and remote.";
    }
    const dir = read(["rev-parse", "--show-toplevel"])?.trim();
    if (!dir) return UNKNOWN;
    const sent = [];
    let started = 0, complete = 0, refs = 0;
    for (const line of dry.stdout.split("\n")) {
      if (line.startsWith("To ")) {
        if (started !== complete || line.slice(3) !== anonymous(targets[started++] ?? "")) return INCOMPLETE;
        refs = 0;
        continue;
      }
      if (line === "Done" && refs && started === complete + 1) { complete++; continue; }
      if (!line || line.startsWith("Would set upstream of ")) continue;
      const [, flag, from, to] = REF_LINE.exec(line) ?? [];
      if (!flag || flag === "!" || !to || started === complete) return INCOMPLETE;
      refs++;
      if (flag === "=") continue;
      if (flag === "+") return FORCE;
      const branch = /^refs\/heads\/(.+)$/.exec(to)?.[1];
      if (branch === undefined) return `this push sends ${to}, which is not a branch. Nothing was sent. sage mode pushes branches only; a release makes its tag with gh release create. When git follows tags (--follow-tags, or the git setting push.followTags), push with --no-follow-tags.`;
      sent.push({ remote, branch, from, remove: flag === "-" });
    }
    if (complete !== targets.length) return INCOMPLETE;
    if (!sent.length) return undefined;
    if (sent.some(({ branch }) => /^(?:main|master)$/i.test(branch))) return mainReason;
    for (const { branch } of sent) {
      if (branch.toLowerCase() !== STABLE || !stable) continue;
      try { if (stable(dir)) return TO_STABLE; } catch (e) {
        if (e instanceof SlowRead) throw e;
        return `the hook cannot read the project's setting stable (${e?.message ?? e}), so it cannot tell if ${STABLE} is the branch that users install, and it refuses the push. Nothing was sent. ${capital(REPORT)}.`;
      }
    }
    return ownerWhy(dir, sent, owner) ?? authorWhy(dir, sent.filter((s) => !s.remove), identity, read) ?? defaultWhy(remote, repos, sent, read);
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
  function gitHubDefault(path) {
    let out;
    try { out = ghReader(["api", "--hostname", "github.com", path, "--jq", ".default_branch"]); } catch (e) {
      if (e instanceof SlowRead) return undefined;
      throw e;
    }
    if (out !== undefined && typeof out !== "string") throw new TypeError("readGh must return gh's output or undefined");
    const name = out?.trim();
    return name && !/[\s\x00-\x1f\x7f]/.test(name) ? name : undefined;
  }
  function defaultWhy(remote, repos, sent, read) {
    const known = read(["symbolic-ref", "--quiet", `refs/remotes/${remote}/HEAD`])?.trim(), prefix = `refs/remotes/${remote}/`;
    const names = [...new Set(repos)].map((r) => gitHubDefault(`repos/${r}`));
    const found = names.every(Boolean) ? [...new Set(names)] : [known?.startsWith(prefix) ? known.slice(prefix.length) : undefined];
    if (found.length > 1) return `${remote} sends to repositories with different default branches (${found.join(", ")}).`;
    const branch = sent.find((s) => found[0] && s.branch.toLowerCase() === found[0].toLowerCase())?.branch;
    return branch && `${branch} is the default branch of ${remote}: ${mainReason}`;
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
