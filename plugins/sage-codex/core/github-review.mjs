import { SlowRead } from "./host-limits.mjs";
import { REPO, headCommit, lateMerge, pullView } from "./pull-request.mjs";

const WRITE = ["admin", "write"];
const DECIDES = ["APPROVED", "CHANGES_REQUESTED", "DISMISSED"];
const key = (login) => String(login).toLowerCase();
const named = (value) => typeof value === "string" && value !== "";

export function reviewsOf(gh, pr) {
  const list = gh(["api", `${REPO}/pulls/${pr}/reviews?per_page=100`, "--paginate", "--jq", ".[] | {login: .user.login, state, commit: .commit_id} | @json"], `gh api pulls/${pr}/reviews`);
  if (!Array.isArray(list) || list.some((r) => !named(r?.state) || (r.login !== null && !named(r.login)))) throw new Error(`GitHub gave no list of the reviews of PR ${pr}`);
  return list;
}

export function lastPusher(gh, ref, sha) {
  const list = gh(["api", `${REPO}/activity?ref=${encodeURIComponent(`refs/heads/${ref}`)}&per_page=100`, "--jq", "[.[] | {after, actor: .actor.login}]"], "gh api activity");
  if (!Array.isArray(list)) throw new Error(`GitHub gave no activity of the branch ${ref}`);
  const actor = list.find((push) => push?.after === sha)?.actor;
  if (!named(actor)) throw new Error(`GitHub's activity of the branch ${ref} names no person who pushed ${sha.slice(0, 7)}`);
  return actor;
}

export function permissionOf(gh, login) {
  const level = gh(["api", `${REPO}/collaborators/${encodeURIComponent(login)}/permission`, "--jq", "{permission}"], "gh api collaborators")?.permission;
  if (!named(level)) throw new Error(`GitHub gave no permission of ${login}`);
  return level;
}

export function approvalWait(pr, sha, gh) {
  if (!pr) return { ok: false, reason: "this project waits for a teammate's approval on GitHub (team_review=yes), and only a check with --pr reads it. Check again with --pr <the pull request's number>." };
  const head = String(sha).toLowerCase(), short = head.slice(0, 7);
  if (!gh) return { ok: false, review: true, reason: `waits for review: this check does not read GitHub, so it does not know if a teammate approved PR ${pr} on head ${short}. The merge check reads the approval before the merge.` };
  try {
    const { ref } = pullView(gh, pr) ?? {};
    if (!named(ref)) throw new Error(`GitHub gave no head branch of PR ${pr}`);
    const commit = headCommit(gh, head) ?? {};
    const others = [...new Map([lastPusher(gh, ref, head), commit.author, commit.committer].filter(named).map((login) => [key(login), login])).values()];
    const latest = new Map();
    for (const review of reviewsOf(gh, pr)) if (review.login && DECIDES.includes(review.state)) latest.set(key(review.login), review);
    const skipped = [], unread = [];
    for (const { login, state, commit: on } of latest.values()) {
      if (state !== "APPROVED") continue;
      if (key(on) !== head) { skipped.push(`${login} approved an older head ${String(on).slice(0, 7)}`); continue; }
      if (others.some((other) => key(other) === key(login))) { skipped.push(`${login} pushed or wrote the head`); continue; }
      let level;
      try { level = permissionOf(gh, login); } catch (e) { if (e instanceof SlowRead) throw e; unread.push(e?.message ?? e); continue; }
      if (WRITE.includes(level)) return { ok: true, reason: `${login}, with ${level} access, approved head ${short} on GitHub` };
      skipped.push(`${login} has ${level} access, not write`);
    }
    if (unread.length) throw new Error(unread[0]);
    return { ok: false, review: true, reason: `waits for review: no approval on head ${short} by someone other than ${others.join(" or ")}${skipped.length ? ` (not counted: ${skipped.join("; ")})` : ""}. A teammate with write access approves PR ${pr} on GitHub; then check again.` };
  } catch (e) {
    if (e instanceof SlowRead) return { ok: false, reason: lateMerge(e) };
    return { ok: false, reason: `the merge check could not read the approvals of PR ${pr} from GitHub (${e?.message ?? e}), so it holds the merge: it never merges without them. Check that gh is logged in, then check again.` };
  }
}
