import { execFileSync } from "node:child_process";
import { isAbsolute, resolve } from "node:path";
import { programsRun } from "./command-reader.mjs";
import { GIT_VALUE, gitSubcommand, programName, unreadable } from "./command-policy.mjs";
import { identityWords, sh } from "./agent-rules.mjs";
import { GH_READ_MS, GIT_READ_MS, readTime, SlowRead, timedOut } from "./host-limits.mjs";

const capital = (text) => text[0].toUpperCase() + text.slice(1);

export function gitHubRepository(url) {
  const m = /^(?:(?:https|ssh):\/\/(?:[^@\/\s?#%]+@)?(?:ssh\.)?github\.com(?::\d+)?\/|[^@\/\s:?#%]+@(?:ssh\.)?github\.com:)([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/i.exec(url ?? "");
  return m && !/^\.+$/.test(m[1]) && !/^\.+$/.test(m[2]) ? `${m[1]}/${m[2]}` : undefined;
}

function timedRead(program, args, cap, env, what) {
  const timeout = readTime(cap, what);
  try {
    return execFileSync(program, args, { encoding: "utf8", timeout, maxBuffer: 2 ** 24, stdio: ["ignore", "pipe", "ignore"], env });
  } catch (e) {
    if (e?.code === "ETIMEDOUT") throw timedOut(what, cap, timeout);
    return undefined;
  }
}
const GIT_READS = { config: "the read of the push's settings (git config)", log: "the read of the new commits (git log)", "rev-parse": "the read of the checkout's branch (git rev-parse)" };
export const readGit = (dir, args) => timedRead("git", ["-C", dir, ...args], GIT_READ_MS, { ...process.env, GIT_DIR: undefined, GIT_WORK_TREE: undefined, GIT_NO_LAZY_FETCH: "1" }, GIT_READS[args[0]] ?? `the read of git ${args[0]}`);
export const readGh = (args) => timedRead("gh", args, GH_READ_MS, { ...process.env, GH_HOST: undefined, GH_REPO: undefined }, "the read of the default branch from GitHub");
const MOST_COMMITS = 1000;
const REPORT = "report it: an agent tells the chief, and the chief tells the user";

export function createPushPolicy({ readGit: gitReader = readGit, readGh: ghReader = readGh, mainReason = "work reaches main only through a pull request. Push the task's branch and open a pull request.", moveNote = "" } = {}) {
  if (typeof gitReader !== "function") throw new TypeError("readGit must be a function");
  if (typeof ghReader !== "function") throw new TypeError("readGh must be a function");
  if (typeof mainReason !== "string" || !mainReason.trim() || mainReason.length > 2048 || /[\x00-\x1f\x7f]/.test(mainReason)) throw new TypeError("mainReason must be a bounded message without control characters");
  const PUSH_FORM = 'git [-C <dir>] push [-u] [--no-follow-tags] [-o <option>] <remote> <branch>, with the name of a remote of the checkout and the literal name of the task\'s branch: not the default branch, main or master, HEAD, @, a pattern, a variable, or a refspec with ":" or "+". To delete a branch: git push --delete <remote> <branch>';
  const pushText = (text) => /\bpush\b/i.test(/\bgit\b([\s\S]*)/i.exec(text)?.[1] ?? "");
  const bare = (text) => text.replace(/\\\n/g, "").replace(/['"\\]/g, "");
  const refuse = (why) => `${why} Push only with ${PUSH_FORM}.`;
  function pushProblem(command, cwd, { owner, identity } = {}) {
    let programs;
    try {
      ({ programs } = programsRun(command, cwd, undefined, { contextEvidence: true }));
    } catch (e) {
      return pushText(bare(command)) ? refuse(unreadable(e, "a push")) : undefined;
    }
    defaults.clear();
    try {
      for (const { run, wrapper, uncertainDirectory } of programs) {
        if (wrapper) continue;
        if (programName(run.word) === "git" && /^push$/i.test(gitSubcommand(run.args, 0))) {
          const form = pushForm(run.args, uncertainDirectory ? undefined : run.dir ?? cwd);
          if (typeof form === "string") return refuse(form);
          const bar = ownerWhy(form, owner) ?? authorWhy(form, identity);
          if (bar) return bar;
        }
        const send = sendsOtherwise(run.word, run.args);
        if (send) return send.alone ? send.why : refuse(send);
      }
    } catch (e) {
      if (!(e instanceof SlowRead)) throw e;
      return `the hook could not check this push in time (${e.message}), so it refuses the push. Nothing was sent. Push again in a minute. If it is refused again, ${REPORT}.`;
    }
    return undefined;
  }
  function sentObjects(dir, remote, name) {
    const newCommits = (ref) => gitOut(dir, ["log", `--max-count=${MOST_COMMITS + 1}`, "--topo-order", "--no-show-signature", "--format=%H %P%x00%ae%x00%ce", ref, "--not", `--remotes=${remote}`, "--"]);
    let out = newCommits(`refs/heads/${name}`), tag = false;
    if (out === undefined) [out, tag] = [newCommits(`refs/tags/${name}`), true];
    if (out === undefined) return `the hook cannot read the new commits of ${name} (git log ${name} --not --remotes=${remote}), so it cannot check their emails, and it refuses the push. Check that ${name} is a local branch or tag of ${dir}.`;
    const commits = out.split("\n").filter(Boolean).map((line) => {
      const [ids, author = "", committer = ""] = line.split("\0"), [sha, ...parents] = ids.split(" ").filter(Boolean);
      return { label: sha.slice(0, 7), sha, parents, emails: { author, committer } };
    });
    if (commits.length > MOST_COMMITS || !tag) return { tag, commits, objects: commits };
    const refs = gitOut(dir, ["for-each-ref", "--format=%(objecttype)%00%(refname:strip=2)%00%(taggeremail)", "refs/tags"]);
    if (refs === undefined) return `the hook cannot read the tags of ${dir} (git for-each-ref refs/tags), so it cannot check the email of the tag that the push sends, and it refuses the push.`;
    const tags = refs.split("\n").map((line) => line.split("\0")).filter(([type, ref]) => type === "tag" && ref === name)
      .map(([, ref, tagger]) => ({ label: `tag ${ref}`, name: ref, emails: { tagger: tagger.replace(/^<(.*)>$/, "$1") } }));
    return { tag, commits, objects: [...commits, ...tags] };
  }
  function authorWhy({ dir, remote, branches, remove, current }, identity) {
    if (remove || !identity) return undefined;
    let wanted;
    try { wanted = identity(dir); } catch (e) {
      if (e instanceof SlowRead) throw e;
      return `the hook cannot read the project's setting commit_email (${e?.message ?? e}), so it cannot check the emails of the new commits, and it refuses the push. Nothing was sent. ${capital(REPORT)}.`;
    }
    if (typeof wanted?.email !== "string" || !wanted.email) return undefined;
    const same = (email) => email.toLowerCase() === wanted.email.toLowerCase();
    for (const branch of branches) {
      const sent = sentObjects(dir, remote, branch);
      if (typeof sent === "string") return sent;
      const { tag, commits, objects } = sent;
      const fetch = `First, if ${remote} may hold some of them already, run git -C ${sh(dir)} fetch ${remote} and push again. A commit that this checkout has not fetched counts as new.`;
      if (commits.length > MOST_COMMITS) return `this push sends more than ${MOST_COMMITS.toLocaleString("en")} new commits on ${branch}, so the hook does not check their emails, and it refuses the push. ${fetch} If it is still refused, the user pushes it.`;
      const bad = objects.filter((o) => !Object.values(o.emails).every(same));
      if (!bad.length) continue;
      const who = (o) => {
        const wrong = new Map();
        for (const [role, email] of Object.entries(o.emails)) if (!same(email)) wrong.set(email, [...wrong.get(email) ?? [], role]);
        return [...wrong].map(([email, roles]) => `${roles.join(" and ")} ${email}`).join(", ");
      };
      const named = `${bad.slice(0, 5).map((o) => `${o.label} (${who(o)})`).join(", ")}${bad.length > 5 ? ` and ${bad.length - 5} more` : ""}`;
      const count = (n, word) => n && `${n} ${word}${n === 1 ? "" : "s"}`, tags = bad.filter((o) => o.name);
      const counted = [count(bad.length - tags.length, "commit"), count(tags.length, "tag")].filter(Boolean).join(" and ");
      const sends = `this push sends ${counted} on ${branch} whose email is not the project's no-reply identity ${wanted.email} (the logbook setting commit_email): ${named}. Nothing was sent.`;
      const said = `${sends} ${fetch} If the push is still refused:`;
      if (tag) {
        const ofCommits = bad.length > tags.length ? ` ${fetch} If the push is still refused: ${branch} is a tag, so there is no rewrite line. ${capital(REPORT)}.` : "";
        const ofTag = tags.length ? ` A fetch does not change the tagger email. Make the tag again with that identity, then push it again by name: git -C ${sh(dir)} ${identityWords(wanted)} tag -f -a -m <message> ${sh(branch)} ${sh(`${branch}^{}`)}. If you did not make the tag, ${REPORT}.` : "";
        return `${sends}${ofCommits}${ofTag} A branch push with --no-follow-tags sends no tags, so the task's branch can go without them: git -C ${sh(dir)} push --no-follow-tags ${remote} <branch>.`;
      }
      const linear = commits.every((c, i) => c.parents.length === 1 && (i === commits.length - 1 || c.parents[0] === commits[i + 1].sha));
      if (!linear) return `${said} the new commits are not one straight line (they hold a merge commit or a root commit), so there is no rewrite line: a rebase would also rewrite main's commits. ${capital(REPORT)}.`;
      const home = gitOut(dir, ["worktree", "list", "--porcelain"])?.split("\n\n").map((entry) => entry.split("\n")).find((lines) => lines.includes(`branch refs/heads/${branch}`))?.[0]?.replace(/^worktree /, "");
      const at = home ?? dir;
      const away = home !== undefined ? (home === dir ? "" : ` ${branch} is checked out in ${home}, so the line runs there.`)
        : current === undefined || current === branch ? "" : ` The line checks out ${branch}, so ${dir} stays on ${branch} after it${current !== "HEAD" ? `: switch back with git -C ${sh(dir)} switch ${sh(current)}` : ""}.`;
      return `${said} the rewrite line at the end is only for your own commits that a wrong local email made. Never rewrite a commit by another person, because the line makes you its author: the user pushes such a commit, so ${REPORT}.${away} Rewrite the new commits with that identity, then push again: git -C ${sh(at)} ${identityWords(wanted)} rebase --keep-empty --exec 'git commit --amend --no-edit --reset-author --allow-empty --allow-empty-message' ${commits.at(-1).parents[0]} ${sh(branch)}`;
    }
    return undefined;
  }
  function ownerWhy({ dir, branches }, owner) {
    if (!owner) return undefined;
    for (const name of branches) {
      let bar;
      try {
        bar = owner(dir, name);
      } catch (e) {
        if (e instanceof SlowRead) throw e;
        bar = `the hook cannot tell which chief owns ${name} (${e?.message ?? e}), so it refuses the push.`;
      }
      if (bar) return bar;
    }
    return undefined;
  }
  function sendsOtherwise(word, args) {
    const name = programName(word);
    if (name === "git") return gitSubcommand(args, 0).toLowerCase() === "subtree" && args.some((a) => /^push$/i.test(a)) ? "git subtree push sends commits outside the push form." : undefined;
    if (name !== "gh") return undefined;
    const words = args.filter((a) => !a.startsWith("-"));
    if (words[0] === "repo" && words[1] === "sync") return { alone: true, why: "gh repo sync writes a branch on GitHub outside a pull request, so sage mode refuses it. Ask the user." };
    if (words[0] === "repo" && words[1] === "edit" && args.some((a) => /^--default-branch/.test(a))) return { alone: true, why: `gh repo edit --default-branch moves the default branch, and only the user does that.${moveNote}` };
    return undefined;
  }
  function gitOut(dir, args) {
    const out = gitReader(dir, args);
    if (out !== undefined && typeof out !== "string") throw new TypeError("readGit must return git's output or undefined");
    return out;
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
  const MAIN_REF = /^(?:refs\/)?(?:heads\/)?(?:main|master)$/i;
  const LITERAL = /^(?!-)(?!(?:.*\/)?HEAD$)[^$`*?[\]:+~^\\{}<>|&;!@'"()]+$/i;
  const PUSH_OPTIONS = /^(?:-u|--set-upstream|--no-follow-tags|-q|--quiet|--no-verify|--delete|-d|-n|--dry-run|-o.*|--push-option=.*)$/;
  const longOption = (word, names) => {
    const name = word.split("=")[0];
    return name.length > 3 && names.some((n) => n.startsWith(name));
  };
  const FORCE = "sage mode never force-pushes. Push a new commit instead.";
  const followsTags = (dir, words) => `a push that follows tags (--follow-tags, or the git setting push.followTags) also sends annotated tags that it does not name, and the hook checks the email of a tag only when the push names it, so it refuses the push. Nothing was sent. Run the same push without the tags that it does not name: git -C ${sh(dir)} push --no-follow-tags ${words.filter((w) => !/^--(?:no-)?follow-tags$/.test(w)).map(sh).join(" ")}. Push a tag by its name in the same form: git -C ${sh(dir)} push --no-follow-tags <remote> <tag>.`;
  function pushForm(words, dir) {
    let force = false;
    let main = false;
    let remove = false;
    let other;
    let follows = false;
    const names = [];
    let k = 0;
    for (; !/^push$/i.test(words[k]); k++) {
      if (words[k] === "-C") dir = dir === undefined && !isAbsolute(words[k + 1] ?? "") ? undefined : resolve(dir ?? "/", words[k + 1]);
      else other ??= `"${words[k]}" is not part of the push form.`;
      if (GIT_VALUE.test(words[k])) k++;
    }
    const pushed = words.slice(k + 1);
    for (k++; k < words.length; k++) {
      const w = words[k];
      if (w.startsWith("--") ? longOption(w, ["--force", "--force-with-lease", "--force-if-includes"]) : /^-[^-o]*f/.test(w) || w.startsWith("+")) force = true;
      else if (longOption(w, ["--mirror", "--all", "--branches"]) || (!w.startsWith("-") && MAIN_REF.test(w.slice(w.indexOf(":") + 1)))) main = true;
      else if (w === "--delete" || w === "-d") remove = true;
      else if (w === "-o" || w === "--push-option") k++;
      else if (w === "--follow-tags") follows = true;
      else if (w.startsWith("-") ? !PUSH_OPTIONS.test(w) : names.length && !LITERAL.test(w)) other ??= `"${w}" is not part of the push form.`;
      if (!w.startsWith("-")) names.push(w);
    }
    if (force) return FORCE;
    if (main) return mainReason;
    if (other) return other;
    if (names.length < 2) return "name the remote and the branch: a push with no branch pushes what the checkout's settings say, which can be main.";
    if (dir === undefined) return "the hook cannot tell which checkout this push runs in, after a cd that it cannot follow (cd $X, cd -). Name the checkout with git -C <dir>.";
    if (follows) return followsTags(dir, pushed);
    const [remote, ...branches] = names;
    const settings = gitOut(dir, ["config", "-z", "--list"]);
    if (settings === undefined) return "the hook cannot read git's settings for this checkout, so it cannot tell where the push goes.";
    const values = (key) => settings.split("\0").filter((s) => s.startsWith(`${key}\n`)).map((s) => s.slice(key.length + 1));
    if (!/^[\w.-]+$/.test(remote) || !values(`remote.${remote}.url`).length) return `push to a remote of this checkout (git remote -v), not to "${remote}".`;
    const target = remoteDefault(remote, values);
    if (target.why) return target.why;
    const head = target.name.toLowerCase();
    const sent = { dir, remote, remove, branches: branches.map((name) => name.replace(/^(?:refs\/)?(?:heads\/)?/i, "")) };
    const onDefault = sent.branches.find((to) => to.toLowerCase() === head);
    if (onDefault) return `${onDefault} is the default branch of ${remote}: ${mainReason}`;
    const follow = settings.split("\0").filter((s) => s === "push.followtags" || s.startsWith("push.followtags\n")).at(-1);
    if (follow !== undefined && !/^push\.followtags\n(?:false|no|off|0|)$/i.test(follow) && !pushed.includes("--no-follow-tags")) return followsTags(dir, pushed);
    if (remove) return sent;
    const branch = gitOut(dir, ["rev-parse", "--abbrev-ref", "HEAD"])?.trim();
    if (branch !== undefined && (!branch || /[\x00-\x20\x7f]/.test(branch))) throw new TypeError("readGit must return a branch name for rev-parse");
    return branch && (MAIN_REF.test(branch) || branch.toLowerCase() === head) ? `this checkout is on ${branch}. Push from the task's worktree, on the task's branch.` : { ...sent, current: branch };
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
