import { REPO } from "./pull-request.mjs";

export const STABLE = "stable";

const SHA = /^[0-9a-f]{40}$/;
const PULL = /\(#([1-9]\d*)\)\s*$|^Merge pull request #([1-9]\d*) from /;
const REVERTS = /^This reverts commit ([0-9a-f]{40})\b/gm;
const BLOCKS = ["medium", "high"];
const REVIEWED = ["merged"];
const CI_PASS = ["success", "neutral", "skipped"];
const UNREAD = ["unread", "unknown"];
const SHOWN = 10;
const short = (sha) => sha.slice(0, 7);

function changeOf({ sha, message }, byPr, open) {
  const m = PULL.exec(message.split("\n")[0]), pr = m?.[1] ?? m?.[2], onPr = (pr && byPr.get(pr)) || [];
  const label = `${short(sha)}${pr ? ` PR ${pr}` : ""}${onPr.length ? ` ${onPr.map((t) => t.id).join(", ")}` : ""}`;
  const unreviewed = onPr.find((t) => !REVIEWED.includes(t.state)), flagged = onPr.find((t) => open.has(t.id));
  const why = !pr ? "no pull request number in its subject, so no task. Next: tell the owner, who moves stable past it by hand or reverts it"
    : !onPr.length ? `no task of the logbook has this pull request. Next: set it on its task (task <T> set pr=${pr}), or tell the owner`
    : unreviewed ? `${unreviewed.id} is ${unreviewed.state}, not merged after its reviews` : flagged ? `${flagged.id} has an open medium or high finding` : null;
  return { sha, label, why };
}

export function stableTarget(mainCommits, tasks, findings, ci) {
  const byPr = new Map();
  for (const t of tasks) if (t.pr) byPr.set(String(t.pr), [...(byPr.get(String(t.pr)) ?? []), t]);
  const open = new Set(findings.filter((f) => f.status === "open" && BLOCKS.includes(f.severity)).map((f) => f.task));
  const at = new Map(mainCommits.map((c, i) => [c.sha, i])), revertsOf = mainCommits.map(() => []);
  mainCommits.forEach(({ reverts = [] }, i) => { for (const sha of reverts) if (at.get(sha) < i) revertsOf[at.get(sha)].push(i); });
  const undone = (i, t) => revertsOf[i].some((r) => r <= t && !undone(r, t));
  const changes = mainCommits.map((c, i) => ({ ...changeOf(c, byPr, open), reverted: undone(i, mainCommits.length - 1) }));
  for (let t = changes.length - 1; t >= 0; t--) {
    if (!changes.slice(0, t + 1).every((c, i) => undone(i, t) || (!c.why && !c.reverted))) continue;
    changes[t].ci = ci(changes[t].sha);
    if (changes[t].ci === "pass") return { index: t, sha: changes[t].sha, changes };
    if (UNREAD.includes(changes[t].ci)) break;
  }
  return { index: -1, sha: null, changes };
}

function waitWhy(c) {
  if (c.reverted) return `reverted by a later commit; stable passes it only with its revert`;
  if (c.why) return c.why;
  if (c.ci) return c.ci === "none" ? "no CI check ran on main for it" : c.ci === "unread" ? "gh could not read CI on main for it. Check gh auth status, then run sage stable again" : `CI on main: ${c.ci}`;
  return "waits for an earlier commit";
}

export function readCi(gh) {
  return (sha) => {
    let runs;
    try { runs = gh(["api", `${REPO}/commits/${sha}/check-runs?per_page=100`, "--paginate", "--jq", ".check_runs[] | {status, conclusion} | @json"], `gh api commits/${short(sha)}/check-runs`); } catch { return "unread"; }
    if (!Array.isArray(runs) || runs.some((r) => typeof r?.status !== "string")) return "unknown";
    if (!runs.length) return "none";
    if (runs.some((r) => r.status !== "completed")) return "pending";
    return runs.every((r) => CI_PASS.includes(r.conclusion)) ? "pass" : "fail";
  };
}

function plan({ git, ci, tasks, findings, refuse }) {
  const tip = (name) => { try { return git(["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${name}^{commit}`]).trim(); } catch { return undefined; } };
  const main = tip("main") ?? refuse("this checkout has no origin/main. Run git fetch origin, then try again. Nothing changed.");
  const stable = tip(STABLE) ?? refuse(`origin has no ${STABLE} branch in this checkout (refs/remotes/origin/${STABLE}). The owner makes it once, at main's tip, with a rule that blocks a force push and a delete. Then run git fetch origin. Nothing changed.`);
  try { git(["merge-base", "--is-ancestor", stable, main]); } catch { refuse(`${STABLE} ${short(stable)} is not in main's history, so it cannot move forward on main. Tell the owner. Nothing changed.`); }
  const out = git(["log", "-z", "--first-parent", "--reverse", "--format=%H%n%B", `${stable}..${main}`]);
  const commits = withExactReverts(git, out.split("\0").map((r) => r.replace(/^\n/, "")).filter(Boolean).map((r) => ({ sha: r.slice(0, 40), message: r.slice(41) })));
  return { main, stable, commits, ...stableTarget(commits, tasks, findings, ci) };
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
  const ahead = p.changes.length, waiting = p.changes.slice(p.index + 1);
  const head = `${STABLE} ${short(p.stable)} · main ${short(p.main)} · ${ahead} commit${ahead === 1 ? "" : "s"} on main after ${STABLE}, from the last fetch of origin`;
  const target = p.sha ? `target ${p.sha}: ${p.index + 1} commit${p.index ? "s" : ""} forward. The chief moves it with: sage stable move --sha ${p.sha}` : `target: ${STABLE} stays at ${short(p.stable)}`;
  const lines = waiting.slice(0, SHOWN).map((c) => `waits: ${c.label}: ${waitWhy(c)}`);
  if (waiting.length > SHOWN) lines.push(`waits: and ${waiting.length - SHOWN} more commits`);
  return [head, target, ...lines].join("\n");
}

export const stableView = (input) => describe(plan(input));

export function stableMove({ git, ci, tasks, findings, refuse, sha }) {
  if (!SHA.test(sha ?? "")) refuse(`stable move needs --sha with the full 40-character SHA that sage stable prints as the target. Nothing changed.`);
  try {
    git(["fetch", "--quiet", "--no-tags", "origin", "+refs/heads/main:refs/remotes/origin/main", `+refs/heads/${STABLE}:refs/remotes/origin/${STABLE}`]);
  } catch (e) {
    refuse(`git fetch of main and ${STABLE} from origin failed (${String(e?.stderr ?? e?.message ?? e).trim().split("\n")[0]}), so ${STABLE} does not move. Nothing changed.`);
  }
  const p = plan({ git, ci, tasks, findings, refuse });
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
