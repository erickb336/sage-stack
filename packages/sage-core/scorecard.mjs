import { createHash } from "node:crypto";

export const BARS = [
  { key: "repair", label: "repair rounds", kind: "rate", margin: 0.07, harm: 0.999, hold: 0.99 },
  { key: "findings", label: "medium or high verdicts a PR", kind: "count", margin: 0.12, harm: 0.999, hold: 0.99 },
  { key: "ciFail", label: "failed CI", kind: "rate", margin: 0.1, harm: 0.999, hold: 0.975 },
  { key: "after", label: "after the merge", kind: "rate", margin: 0.03, harm: 0.995, hold: 0.99 },
];
export const LOOK = 10, HOLDS = [160, 320, 480, 630], END = 630, TOKEN_BUILDS = 30, TOKEN_FLOOR = 0.87, FIX_DAYS = 14;
const Z5 = 1.645, DAY = 864e5;
export const ARM_ROW = /^trial (T[1-9]\d*) arm (base|trial)$/;
export const inBuilderTrial = (decisions, task) => decisions.filter((d) => d.task === task && /^own C[1-9]\d*$/.test(d.by ?? "")).map((d) => ARM_ROW.exec(d.decision)?.[2]).findLast(Boolean) === "trial";
export const armRow = (trial, arm) => `trial ${trial} arm ${arm}`;

export const armOf = (trial, task) => (createHash("sha256").update(`${trial}\n${task}`).digest()[0] & 1 ? "trial" : "base");
export const covers = (trial, task) => trial.sizes.includes(task.size) && (trial.risk === "any" || !task.risk);
export const coverText = (trial) => `covers ${trial.sizes.join(" and ")} tasks, ${trial.risk === "any" ? "with or without a risk flag" : "with no risk flag"}`;

function phi(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp((-z * z) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}
function posterior(kind, { sum, squares, n }) {
  if (kind === "rate") { const a = 1 + sum, b = 1 + n - sum; return [a / (a + b), (a * b) / ((a + b) ** 2 * (a + b + 1))]; }
  const m = sum / n, v = n > 1 ? (squares - n * m * m) / (n - 1) : m;
  return [m, Math.max(v, m, 1e-9) / n];
}
export function chances(bar, trial, base) {
  const [mt, vt] = posterior(bar.kind, trial), [mb, vb] = posterior(bar.kind, base), sd = Math.sqrt(vt + vb), d = mt - mb;
  return { worse: phi(d / sd), within: phi((bar.margin - d) / sd) };
}
const NOT_COUNTED_YET = undefined, NOT_READ = null;
const counted = (prs, key) => prs.map((p) => p[key]).filter((x) => x !== NOT_COUNTED_YET);
const sums = (prs, key) => { const v = counted(prs, key); return { sum: v.reduce((s, x) => s + x, 0), squares: v.reduce((s, x) => s + x ** 2, 0), n: v.length }; };

export function failedBranches(pages) {
  const whole = Array.isArray(pages) && pages.length > 0 && pages.every((p) => Number.isInteger(p?.total) && Array.isArray(p.branches) && p.branches.every((b) => b === null || typeof b === "string"));
  if (!whole) return null;
  const branches = pages.flatMap((p) => p.branches);
  return branches.length < Math.max(...pages.map((p) => p.total)) ? null : new Set(branches);
}

export function trialData({ tasks, decisions, ledger, runs }, trial, { failed, reverts, now = Date.now() }) {
  const arms = new Map(), merged = new Map(), added = new Map();
  for (const d of decisions) {
    const m = ARM_ROW.exec(d.decision);
    if (m && m[1] === trial.task) arms.set(d.task, m[2]);
    if (d.decision === "state merged") merged.set(d.task, Date.parse(d.at));
    if (d.decision === "task added" && !added.has(d.task)) added.set(d.task, Date.parse(d.at));
  }
  const fixes = tasks.filter((t) => t.cause && added.has(t.id));
  const findings = (id) => ledger.filter((l) => l.task === id && (l.kind === "findings" || l.kind === "qa-fail")).length;
  const after = (t, at) => (t.pr && reverts.has(t.pr)) || fixes.some((f) => (f.cause === t.id || (t.pr && f.cause === `PR ${t.pr}`)) && added.get(f.id) > at && added.get(f.id) <= at + FIX_DAYS * DAY);
  const out = { tasks: { base: 0, trial: 0 }, prs: { base: [], trial: [] }, builds: { base: [], trial: [] } };
  for (const t of tasks) {
    const arm = arms.get(t.id);
    if (!arm) continue;
    out.tasks[arm]++;
    const at = merged.get(t.id);
    if (t.state === "merged" && at) out.prs[arm].push({ at, repair: Number(t.round) > 0 ? 1 : 0, findings: findings(t.id), ciFail: failed ? (failed.has(t.branch) ? 1 : 0) : NOT_READ, after: at + FIX_DAYS * DAY > now ? NOT_COUNTED_YET : after(t, at) ? 1 : 0 });
  }
  for (const r of runs) {
    const arm = arms.get(r.task), minutes = (Date.parse(r.ended) - Date.parse(r.started)) / 6e4;
    if (arm && r.role === "implementer" && r.status === "done" && String(r.round || "0") === "0" && minutes > 0)
      out.builds[arm].push({ at: Date.parse(r.started), minutes, tokens: Number(r.spend_output) || null });
  }
  for (const arm of ["base", "trial"]) { out.prs[arm].sort((a, b) => a.at - b.at); out.builds[arm].sort((a, b) => a.at - b.at); }
  return out;
}

const logs = (values) => values.map(Math.log);
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const variance = (a) => { const m = mean(a); return a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1); };
const median = (a) => { const b = [...a].sort((x, y) => x - y), i = (b.length - 1) / 2; return b.length ? (b[Math.floor(i)] + b[Math.ceil(i)]) / 2 : null; };
function speedShows(base, trial) {
  if (base.length < 2 || trial.length < 2) return false;
  const b = logs(base.map((x) => x.minutes)), t = logs(trial.map((x) => x.minutes));
  return (mean(b) - mean(t)) / Math.sqrt(variance(b) / b.length + variance(t) / t.length) >= Z5;
}
function tokenRatio(base, trial) {
  const b = base.filter((x) => x.tokens).slice(0, TOKEN_BUILDS), t = trial.filter((x) => x.tokens).slice(0, TOKEN_BUILDS);
  return b.length < TOKEN_BUILDS || t.length < TOKEN_BUILDS ? null : Math.exp(mean(logs(b.map((x) => x.tokens))) - mean(logs(t.map((x) => x.tokens))));
}

export function decide({ prs, builds }) {
  const n = Math.min(prs.base.length, prs.trial.length);
  const read = BARS.map((bar) => [...prs.base, ...prs.trial].every((p) => p[bar.key] !== NOT_READ));
  const look = (m) => BARS.map((bar, i) => (read[i] ? chances(bar, sums(prs.trial.slice(0, m), bar.key), sums(prs.base.slice(0, m), bar.key)) : null));
  const states = BARS.map((_, i) => (read[i] ? "holding" : "not read"));
  const card = (result, at, reason) => ({ result, at, reason, n, states });
  for (let m = LOOK; m <= Math.min(n, END); m += LOOK) {
    const c = look(m), i = c.findIndex((x, j) => x && x.worse >= BARS[j].harm);
    if (i >= 0) { states[i] = "harm"; return card("harm stop", m, { bar: BARS[i], chance: c[i].worse }); }
  }
  const ratio = tokenRatio(builds.base, builds.trial);
  if (ratio !== null && ratio < TOKEN_FLOOR) return card("drop", null, { tokens: ratio });
  for (const m of HOLDS.filter((h) => h <= n)) look(m).forEach((c, i) => { if (c && c.within >= BARS[i].hold) states[i] = "held"; });
  const held = states.every((s) => s === "held"), fast = speedShows(builds.base, builds.trial);
  if (held && fast) return card("keep", HOLDS.filter((h) => h <= n).at(-1), {});
  if (n >= END) return card("drop", END, held ? { slow: true } : { unheld: BARS.filter((_, i) => states[i] !== "held") });
  return card("trial", null, {});
}

const pct = (x) => `${Math.round(x * 100)}%`;
const shown = (bar, prs) => { const v = counted(prs, bar.key); return v.includes(NOT_READ) ? "not read" : !v.length ? "none" : bar.kind === "rate" ? pct(mean(v)) : mean(v).toFixed(2); };
const minutesOf = (builds) => (builds.length ? `${Math.round(median(builds.map((b) => b.minutes)))}` : "none");
const tokensOf = (builds) => { const t = builds.map((b) => b.tokens).filter(Boolean); return t.length ? `${Math.round(median(t) / 1000)}k` : "none"; };
const names = (bars) => bars.map((b) => b.label).join(" and ");

export function resultLine(trial, name, data, card) {
  const { prs, builds, tasks } = data, ended = trial.ended ? ` · ended ${trial.ended.slice(0, 10)}: ${trial.why}` : "";
  const why = card.result === "harm stop" ? ` at ${card.at} PRs in each arm: ${card.reason.bar.label} worse in the trial arm, chance ${(Math.floor(card.reason.chance * 1e4) / 100).toFixed(2)}% (estimate)`
    : card.result === "keep" ? ` at ${card.at} PRs in each arm: all four bars held, and the build minutes are lower (one-sided 5%)`
      : card.result === "drop" ? (card.reason.tokens !== undefined ? `: output tokens base ÷ trial ${card.reason.tokens.toFixed(2)} after ${TOKEN_BUILDS} builds in each arm (measured; the floor is ${TOKEN_FLOOR})`
        : card.reason.slow ? ` at ${END} PRs in each arm: the build minutes are not lower` : ` at ${END} PRs in each arm: ${names(card.reason.unheld)} did not hold`) : "";
  const bars = BARS.map((bar, i) => `${bar.label} ${shown(bar, prs.base)} and ${shown(bar, prs.trial)} ${card.states[i]}`).join(" · ");
  const speed = `build minutes ${minutesOf(builds.base)} and ${minutesOf(builds.trial)}, output tokens ${tokensOf(builds.base)} and ${tokensOf(builds.trial)} (medians)`;
  const next = card.result !== "trial" || trial.ended ? "" : ` · next check at ${(Math.floor(card.n / LOOK) + 1) * LOOK} PRs in each arm${HOLDS.some((h) => h > card.n) ? `, hold check at ${HOLDS.find((h) => h > card.n)}` : ""}`;
  return `${trial.task} ${name}: ${card.result}${why} · measured, base and trial: ${prs.base.length} and ${prs.trial.length} PRs merged of ${tasks.base} and ${tasks.trial} tasks · ${bars} · ${speed}${next}${ended}`;
}
