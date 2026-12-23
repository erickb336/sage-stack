import { spawnSync } from "node:child_process";
import { isAbsolute, resolve } from "node:path";
import { programsRun } from "./command-reader.mjs";
import { GIT_VALUE, gitSubcommand, programName, unreadable } from "./command-policy.mjs";
import { identityWords, sh } from "./agent-rules.mjs";
import { GH_READ_MS, GIT_READ_MS, PUSH_DRY_RUN_MS, readTime, SlowRead, timedOut } from "./host-limits.mjs";
import { ghReadLimit } from "./pull-request.mjs";
import { gitChanges, literalNames } from "./shell-write-policy.mjs";
import { STABLE } from "./stable.mjs";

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
const DRY_RUN = ["--dry-run", "--porcelain", "--no-quiet", "--no-verify", "--recurse-submodules=check", "--receive-pack=git-receive-pack", "--dry-run"];
const REF_LINE = /^([ +\-*=])\t([^\t]*):([^\t]*)\t/;
const FORCE = "sage mode never force-pushes. Push a new commit instead.";
const UNSEEN = "the hook cannot see which branch this push sends, so it refuses the push. Nothing was sent. Name the branch: git push -u origin <branch>.";
const TAG = "this push sends a tag. Nothing was sent. sage mode pushes branches only; a release makes its tag with gh release create. When git follows tags (--follow-tags, or the git setting push.followTags), push with --no-follow-tags.";
const SETTING = /^(?:user\.(?:email|name)|push\.(?:default|followTags)|remote\.[\w-]+\.push)=/i;
const FLAG = /^(-[qvnud46]+|--(all|branches|tags|delete|set-upstream|porcelain|quiet|verbose|atomic|progress|prune|(no-)?(dry-run|verify|follow-tags)|recurse-submodules=no|push-option=.+))$/;
const FORCED = /^(-[^-o]*f|--(force|mi))/, DELETE = /^(-[^-o]*d|--delete$)/;
const MAIN = /^(?:main|master)$/i, MOVES = /^(?:checkout|switch|branch|config|remote|symbolic-ref)$/i;
const UNREAD = /^(?:[^:+][^:]*:)?(?:refs\/)?(?:heads\/)?\$[^:/]*$/;
const LOCAL = (url) => /^file:/i.test(url) || !/^[^/]*:/.test(url);
const TO_STABLE = `${STABLE} is the branch that users install: it moves only forward, past reviewed changes, through the state tool's stable move, which only the chief runs. Push the task's branch and open a pull request.`;

export function createPushPolicy({ readGh: ghReader = readGh, mainReason = "work reaches main only through a pull request. Push the task's branch and open a pull request.", moveNote = "" } = {}) {
  if (typeof ghReader !== "function") throw new TypeError("readGh must be a function");
  if (typeof mainReason !== "string" || !mainReason.trim() || mainReason.length > 2048 || /[\x00-\x1f\x7f]/.test(mainReason)) throw new TypeError("mainReason must be a bounded message without control characters");
  const pushText = (text) => /\bpush\b/i.test(/\bgit\b([\s\S]*)/i.exec(text)?.[1] ?? "");
  const bare = (text) => text.replace(/\\\n/g, "").replace(/['"\\]/g, "");
  function pushProblem(command, cwd, hooks = {}) {
    let programs;
    try {
      ({ programs } = programsRun(literalNames(command, { HOME: process.env.HOME, TMPDIR: process.env.TMPDIR }), cwd, undefined, { contextEvidence: true }));
    } catch (e) {
      return pushText(bare(command)) ? `${unreadable(e, "a push")} Write the push as a plain git push.` : undefined;
    }
    const earlier = { run: false, moved: false, tags: [] };
    for (const { run, wrapper, uncertainDirectory, folders } of programs) {
      if (wrapper) continue;
      const sub = programName(run.word) === "git" ? gitSubcommand(run.args, 0).toLowerCase() : "";
      const why = sub === "push" ? pushWhy(run, folders, uncertainDirectory, hooks, earlier) : sendsOtherwise(run.word, run.args);
      if (why) return why;
      earlier.run ||= programName(run.word) !== "cd";
      earlier.moved ||= MOVES.test(sub) && gitChanges(run.args);
      if (sub === "tag") earlier.tags.push(...run.args);
    }
    return undefined;
  }
  function pushWhy(run, [cwd, ...others], unseenFolder, hooks, earlier) {
    const { args: words, literals } = run;
    let k = 0, known = true, remove = false, unseenBranch = false;
    const before = [];
    for (; !/^push$/i.test(words[k]); k += GIT_VALUE.test(words[k]) ? 2 : 1) {
      known &&= words[k] === "-C" || words[k] === "--no-pager" || (words[k] === "-c" && SETTING.test(words[k + 1]));
      const folder = words[k] === "-C" && !literals?.[k + 1] ? words[k + 1].replace(/^~(?=\/|$)/, process.env.HOME ?? "~") : undefined;
      if (folder?.includes("$")) unseenFolder = "unread";
      else before.push(...(folder ? ["-C", folder] : words.slice(k, k + (GIT_VALUE.test(words[k]) ? 2 : 1))));
    }
    const elsewhere = unseenFolder === "unread" && others.length ? pushWhy(run, others, unseenFolder, hooks, earlier) : undefined;
    if (elsewhere) return elsewhere;
    const rest = words.slice(k + 1), end = rest.includes("--") ? rest.indexOf("--") : rest.length;
    const names = [], kept = [];
    for (let i = 0; i < end; i++) {
      if (rest[i] === "-o" || rest[i] === "--push-option") { i++; continue; }
      if (names.length && !remove && !literals?.[k + 1 + i] && UNREAD.test(rest[i].replace(/\$\{[^}]*\}/g, "$"))) {
        unseenBranch = true;
        rest[i] = "HEAD";
      }
      if (!rest[i].startsWith("--push-option=")) kept.push(rest[i]);
      if (!rest[i].startsWith("-")) names.push(rest[i]);
      else if (FORCED.test(rest[i])) return FORCE;
      else known &&= FLAG.test(rest[i]);
      remove ||= DELETE.test(rest[i]);
    }
    names.push(...rest.slice(end + 1));
    const [given, ...refspecs] = names;
    if (refspecs.some((r) => r.startsWith("+"))) return FORCE;
    const literal = refspecs.map((r) => ({ from: r.includes(":") ? r.slice(0, r.indexOf(":")) : r, to: r.slice(r.indexOf(":") + 1), remove: remove || r.startsWith(":") }));
    if (kept.includes("--tags") || literal.some(({ to }) => to === "tag" || to.startsWith("refs/tags/") || earlier.tags.includes(to))) return TAG;
    const nameless = refspecs.every((r) => /^(?:HEAD|@)$/.test(r));
    if (nameless && earlier.moved) return UNSEEN;
    const branches = (list) => list.map((ref) => ({ ...ref, branch: ref.to.replace(/^(?:refs\/)?heads\//, "") }));
    if (branches(literal).some(({ branch }) => MAIN.test(branch))) return mainReason;
    if (cwd === undefined || !isAbsolute(cwd) || (unseenFolder && !nameless)) return undefined;
    const read = (args) => { const r = runGit(cwd, [...before, ...args], args[0]); return r.status === 0 ? r.stdout : undefined; };
    let place, facts, slow = false;
    const quick = (args) => { try { return slow ? undefined : read(args); } catch (e) { if (!(e instanceof SlowRead)) throw e; slow = true; } };
    if (unseenFolder && quick(["rev-parse", "--git-dir"]) === undefined) return UNSEEN;
    try {
      place = destinationOf(given, refspecs, read);
      if (place === FORCE) return FORCE;
      if (place?.local) return undefined;
      facts = known && place?.repos.every(Boolean) ? dryRun(cwd, [...before, "-c", "push.pushOption=", "push", ...kept, ...DRY_RUN, ...rest.slice(end)], place.repos.length, earlier.run) : undefined;
    } catch (e) {
      if (!(e instanceof SlowRead)) throw e;
      if (nameless) return UNSEEN;
      slow = true;
    }
    if (facts?.some(({ flag }) => flag === "+")) return FORCE;
    if (facts?.some(({ to }) => !to.startsWith("refs/heads/"))) return TAG;
    const current = nameless && !facts ? quick(["symbolic-ref", "--short", "HEAD"])?.trim() : undefined;
    const sent = branches(facts ?? (nameless ? (current ? [{ from: current, to: current }] : []) : literal)).filter(({ branch }) => branch);
    const unseen = unseenFolder || unseenBranch;
    if (!sent.length) return unseen && !facts ? UNSEEN : undefined;
    if (sent.some(({ branch }) => MAIN.test(branch))) return unseen ? UNSEEN : mainReason;
    const dir = quick(["rev-parse", "--show-toplevel"])?.trim() || cwd, setting = (look, ...args) => { try { return look?.(dir, ...args); } catch { return undefined; } };
    if (sent.some(({ branch }) => branch.toLowerCase() === STABLE) && setting(hooks.stable)) return TO_STABLE;
    for (const { branch } of sent) {
      const bar = setting(hooks.owner, branch);
      if (bar) return bar;
    }
    return authorWhy(dir, place?.remote ?? "origin", sent.filter((s) => !s.remove), setting(hooks.identity), quick) ?? defaultWhy(place, sent, quick);
  }
  function destinationOf(given, refspecs, read) {
    const settings = read(["config", "-z", "--list"]);
    if (settings === undefined) return undefined;
    const entries = settings.split("\0").filter(Boolean).map((s) => s.split(/\n(.*)/s));
    const all = (key) => entries.filter(([name]) => name === key).map(([, value]) => value);
    const urls = (name) => all(`remote.${name}.pushurl`).length ? all(`remote.${name}.pushurl`) : all(`remote.${name}.url`);
    const current = given === undefined ? read(["symbolic-ref", "--short", "HEAD"])?.trim() : undefined;
    const destination = given ?? all(`branch.${current}.pushremote`).at(-1) ?? all("remote.pushdefault").at(-1) ?? all(`branch.${current}.remote`).at(-1) ?? "origin";
    const remote = entries.flatMap(([key, value]) => (value === destination ? /^remote\.(.+)\.(?:push)?url$/.exec(key)?.[1] ?? [] : [])).find((name) => urls(name).includes(destination)) ?? destination;
    if (!refspecs.length && (all(`remote.${remote}.push`).some((r) => r.startsWith("+")) || all(`remote.${remote}.mirror`).some((v) => !/^(false|no|off|0|)$/i.test(v ?? "true")))) return FORCE;
    const found = urls(remote), known = found.length > 0;
    return { remote: known ? remote : undefined, repos: (known ? found : [destination]).map(gitHubRepository), local: (known ? found : [destination]).every(LOCAL) };
  }
  function dryRun(cwd, words, targets, later) {
    const { status, stdout } = runGit(cwd, words, "push", PUSH_DRY_RUN_MS), lines = stdout.split("\n");
    const rows = lines.flatMap((line) => {
      const [, flag, from, to] = REF_LINE.exec(line) ?? [];
      return !flag || (flag === "=" && !(later && to.startsWith("refs/heads/"))) ? [] : [{ flag, from, to, remove: flag === "-" }];
    });
    return rows.length || (status === 0 && lines.filter((line) => line === "Done").length === targets) ? rows : undefined;
  }
  function authorWhy(dir, remote, sent, wanted, read) {
    if (typeof wanted?.email !== "string" || !wanted.email) return undefined;
    const same = (email) => email.toLowerCase() === wanted.email.toLowerCase();
    for (const { branch, from } of sent) {
      const commits = (read(["log", `--max-count=${MOST_COMMITS + 1}`, "--topo-order", "--no-show-signature", "--format=%H %P%x00%ae%x00%ce", from, "--not", `--remotes=${remote}`, "--"]) ?? "").split("\n").filter(Boolean).map((line) => {
        const [ids, author = "", committer = ""] = line.split("\0"), [sha, ...parents] = ids.split(" ").filter(Boolean);
        return { sha, parents, emails: { author, committer } };
      });
      const fetch = `First, if ${remote} may hold some of them already, run git -C ${sh(dir)} fetch ${remote} and push again. A commit that this checkout has not fetched counts as new.`;
      const bad = commits.length > MOST_COMMITS ? [] : commits.filter((c) => !Object.values(c.emails).every(same));
      if (!bad.length) continue;
      const who = (c) => {
        const wrong = new Map();
        for (const [role, email] of Object.entries(c.emails)) if (!same(email)) wrong.set(shown(email), [...wrong.get(shown(email)) ?? [], role]);
        return [...wrong].map(([email, roles]) => `${roles.join(" and ")} ${email}`).join(", ");
      };
      const named = `${bad.slice(0, 5).map((c) => `${c.sha.slice(0, 7)} (${who(c)})`).join(", ")}${bad.length > 5 ? ` and ${bad.length - 5} more` : ""}`;
      const said = `this push sends ${bad.length} commit${bad.length === 1 ? "" : "s"} on ${branch} whose email is not the project's no-reply identity ${wanted.email} (the logbook setting commit_email): ${named}. Nothing was sent. ${fetch} If the push is still refused:`;
      const linear = commits.every((c, i) => c.parents.length === 1 && (i === commits.length - 1 || c.parents[0] === commits[i + 1].sha));
      if (!linear) return `${said} the new commits are not one straight line (they hold a merge commit or a root commit), so there is no rewrite line: a rebase would also rewrite main's commits. R${REPORT.slice(1)}.`;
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
  function sendsOtherwise(word, args) {
    const name = programName(word), words = args.filter((a) => !a.startsWith("-"));
    if (name === "git") return gitSubcommand(args, 0).toLowerCase() === "subtree" && args.some((a) => /^push$/i.test(a)) && MAIN.test(words.at(-1)) ? mainReason : undefined;
    if (name !== "gh" || words[0] !== "repo") return undefined;
    if (words[1] === "sync" && words.length > 2) return "gh repo sync writes a branch on GitHub outside a pull request, so sage mode refuses it. Ask the user.";
    if (words[1] === "edit" && args.some((a) => /^--default-branch/.test(a))) return `gh repo edit --default-branch moves the default branch, and only the user does that.${moveNote}`;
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
  function defaultWhy({ remote = "origin", repos = [] } = {}, sent, read) {
    const prefix = `refs/remotes/${remote}/`, known = read(["symbolic-ref", "--quiet", `${prefix}HEAD`])?.trim().slice(prefix.length);
    const names = repos.map((repo) => repo && gitHubDefault(`repos/${repo}`)), found = names.length && names.every(Boolean) ? names : [known];
    const branch = sent.find((s) => found.some((name) => name && s.branch.toLowerCase() === name.toLowerCase()))?.branch;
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
