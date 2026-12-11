export const STABLE = "stable";
export const STABLE_OFF = `the ${STABLE} rule is off for this project, so sage moves no ${STABLE} branch, and the hook leaves pushes to it alone. The owner turns it on with sage config ${STABLE}=yes.`;

const MAIN = "main";
const SHA = /^[0-9a-f]{40}$/;
const REVERTS = /^This reverts commit ([0-9a-f]{40})\b/gm;
const CI_PASS = ["success", "neutral", "skipped"];
const UNREAD = ["unread", "unknown"];
const SHOWN = 10;
const BY_HAND = "docs/guide/how-it-works.md, Move stable by hand";
const short = (sha) => sha.slice(0, 7);
const firstLine = (e) => String(e?.message ?? e).trim().split("\n")[0];

export function stableTarget(commits, review, ci) {
  const at = new Map(commits.map((c, i) => [c.sha, i])), revertsOf = commits.map(() => []);
  commits.forEach(({ reverts = [] }, i) => { for (const sha of reverts) if (at.get(sha) < i) revertsOf[at.get(sha)].push(i); });
  const undone = (i, t) => revertsOf[i].some((r) => r <= t && !undone(r, t));
  const changes = commits.map((c, i) => ({ sha: c.sha, reverted: undone(i, commits.length - 1) }));
  const why = (i) => ("why" in changes[i] ? changes[i] : Object.assign(changes[i], review(changes[i].sha))).why;
  for (let t = changes.length - 1; t >= 0; t--) {
    if (!changes.slice(0, t + 1).every((c, i) => undone(i, t) || (!c.reverted && !why(i)))) continue;
    changes[t].ci = ci(changes[t].sha);
    if (changes[t].ci === "pass") return { index: t, sha: changes[t].sha, changes, why };
    if (UNREAD.includes(changes[t].ci)) break;
  }
  return { index: -1, sha: null, changes, why };
}

export function reviewOf(gh, repo, clean, git) {
  let down = false;
  return (sha) => {
    if (down) return { why: "not read: gh failed on an earlier commit" };
    let pulls;
    try {
      pulls = gh(["api", `repos/${repo}/commits/${sha}/pulls`, "--jq", "[.[] | {number, merged: .merged_at, base: .base.ref, head: .head.sha, merge: .merge_commit_sha}]"], `gh api commits/${short(sha)}/pulls`);
      if (!Array.isArray(pulls)) throw new Error("GitHub gave no list of pull requests");
    } catch (e) {
      down = true;
      return { why: `gh could not read from GitHub which pull request it came from (${firstLine(e)}). Next: check gh auth status and the network, wait for a rate limit to pass, then run sage stable again` };
    }
    const merged = pulls.filter((p) => p?.merged && p.base === MAIN && p.merge === sha && Number.isSafeInteger(p.number) && SHA.test(p.head ?? ""));
    if (merged.length !== 1) return { why: `GitHub links it to no pull request merged into ${MAIN}, so sage never reviewed it. Next: tell the owner, who reverts it in a reviewed pull request or moves ${STABLE} past it by hand (${BY_HAND})` };
    const { number: pr, head } = merged[0], verdict = clean(head, pr, git(["rev-parse", "--verify", "--end-of-options", `${sha}^1`]).trim());
    return { pr, why: verdict.ok ? null : `PR ${pr} merged its head ${short(head)}, which is not reviewed clean: ${verdict.reason.replace(/\s*\n\s*/g, " ")} Next: run its reviews on ${short(head)} and record them, or tell the owner, who reverts it or moves ${STABLE} past it by hand (${BY_HAND})` };
  };
}

function waitWhy(c) {
  if (c.reverted) return `reverted by a later commit; ${STABLE} passes it only with its revert`;
  if (c.why) return c.why;
  if (c.ci) return c.ci === "none" ? `no CI check ran on ${MAIN} for it` : c.ci === "unread" ? `gh could not read CI on ${MAIN} for it. Check gh auth status, then run sage stable again` : `CI on ${MAIN}: ${c.ci}`;
  return "waits for an earlier commit";
}

export function readCi(gh, repo) {
  return (sha) => {
    let runs;
    try { runs = gh(["api", `repos/${repo}/commits/${sha}/check-runs?per_page=100`, "--paginate", "--jq", ".check_runs[] | {status, conclusion} | @json"], `gh api commits/${short(sha)}/check-runs`); } catch { return "unread"; }
    if (!Array.isArray(runs) || runs.some((r) => typeof r?.status !== "string")) return "unknown";
    if (!runs.length) return "none";
    if (runs.some((r) => r.status !== "completed")) return "pending";
    return runs.every((r) => CI_PASS.includes(r.conclusion)) ? "pass" : "fail";
  };
}

function plan({ git, gh, repo, clean, refuse }) {
  try {
    git(["fetch", "--quiet", "--no-tags", "origin", `+refs/heads/${MAIN}:refs/remotes/origin/${MAIN}`, `+refs/heads/${STABLE}:refs/remotes/origin/${STABLE}`]);
  } catch (e) {
    refuse(`git fetch of ${MAIN} and ${STABLE} from origin failed (${firstLine(e?.stderr || e)}), so ${STABLE} stays. When origin has no ${STABLE} branch yet, the owner makes it once, at ${MAIN}'s tip (${BY_HAND}). Nothing changed.`);
  }
  const tip = (name) => git(["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${name}^{commit}`]).trim();
  const [main, stable] = [tip(MAIN), tip(STABLE)];
  try { git(["merge-base", "--is-ancestor", stable, main]); } catch { refuse(`${STABLE} ${short(stable)} is not in ${MAIN}'s history, so it cannot move forward on ${MAIN}. Tell the owner. Nothing changed.`); }
  const out = git(["log", "-z", "--first-parent", "--reverse", "--format=%H%n%B", `${stable}..${main}`]);
  const commits = withExactReverts(git, out.split("\0").map((r) => r.replace(/^\n/, "")).filter(Boolean).map((r) => ({ sha: r.slice(0, 40), message: r.slice(41) })));
  return { main, stable, ...stableTarget(commits, reviewOf(gh, repo, clean, git), readCi(gh, repo)) };
}

function withExactReverts(git, commits) {
  const inRange = new Set(commits.map((c) => c.sha));
  const patchId = (from, to) => git(["patch-id", "--stable"], git(["diff-tree", "-p", "--no-color", "--no-ext-diff", from, to])).split(" ")[0];
  return commits.map((c) => {
    const named = [...new Set(Array.from(c.message.matchAll(REVERTS), (m) => m[1]))].filter((sha) => inRange.has(sha) && sha !== c.sha);
    const own = named.length ? patchId(`${c.sha}^`, c.sha) : "";
    return { ...c, reverts: own ? named.filter((sha) => patchId(sha, `${sha}^`) === own) : [] };
  });
}

function describe(p) {
  const ahead = p.changes.length, after = p.index + 1, waiting = p.changes.slice(after, after + SHOWN);
  const head = `${STABLE} ${short(p.stable)} · ${MAIN} ${short(p.main)} · ${ahead} commit${ahead === 1 ? "" : "s"} on ${MAIN} after ${STABLE}, fetched from origin now`;
  const target = p.sha ? `target ${p.sha}: ${after} commit${p.index ? "s" : ""} forward. The chief moves it with: sage stable move --sha ${p.sha}` : `target: ${STABLE} stays at ${short(p.stable)}`;
  const lines = waiting.map((c, i) => {
    if (!c.reverted) p.why(after + i);
    return `waits: ${short(c.sha)}${c.pr ? ` PR ${c.pr}` : ""}: ${waitWhy(c)}`;
  });
  if (ahead - after > SHOWN) lines.push(`waits: and ${ahead - after - SHOWN} more commits`);
  return [head, target, ...lines].join("\n");
}

export const stableView = (input) => describe(plan(input));

export function stableMove({ sha, ...input }) {
  const { git, refuse } = input;
  if (!SHA.test(sha ?? "")) refuse(`stable move needs --sha with the full 40-character SHA that sage stable prints as the target. Nothing changed.`);
  const p = plan(input);
  if (!p.sha && sha === p.stable) return `${STABLE} is already at ${short(sha)}, the newest commit that the rule passes. Nothing changed.\n${describe(p)}`;
  if (!p.sha) refuse(`${short(sha)} is not the target: no commit after ${STABLE} ${short(p.stable)} passes the rule yet, so ${STABLE} stays. Nothing changed.\n${describe(p)}`);
  if (p.sha !== sha) refuse(`${short(sha)} is not the target of the rule: the target is ${p.sha}. Nothing changed.\n${describe(p)}`);
  try { git(["merge-base", "--is-ancestor", p.stable, sha]); } catch { refuse(`${short(sha)} does not come after ${STABLE} ${short(p.stable)}, and ${STABLE} moves only forward. Nothing changed.`); }
  let pushed;
  try {
    pushed = git(["push", "--porcelain", "--no-follow-tags", "--no-verify", "origin", `${sha}:refs/heads/${STABLE}`]);
  } catch (e) {
    const said = `${e?.stdout ?? ""}\n${e?.stderr ?? e?.message ?? e}`.split("\n").map((l) => l.trim());
    const why = said.find((l) => /^!\t/.test(l))?.split("\t").slice(2).join(" ") || said.find((l) => /rejected|denied|error|fatal|refus/i.test(l)) || said.filter(Boolean).at(-1);
    refuse(`git push of ${short(sha)} to ${STABLE} failed (${why}). A push that is not a forward move is refused by git, with no force. Run sage stable again. Nothing changed.`);
  }
  if (/^=\t/m.test(pushed)) return `${STABLE} on origin is already at ${short(sha)}: another move put it there after the fetch. Nothing changed.`;
  return `${STABLE} moved ${short(p.stable)} → ${short(sha)}: ${p.index + 1} commit${p.index ? "s" : ""}. Users get it at their next update.`;
}
