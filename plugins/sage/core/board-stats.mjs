import { folderProblems, isOpen } from "./board-model.mjs";
import { projectNames } from "./board-overview.mjs";
import { WORDS } from "./state-words.mjs";
import { runMeasure } from "./usage.mjs";

const STATS_WEEKS = 8;
const DAY = 86400000, WEEK = 7 * DAY;
const time = value => typeof value === "number" ? value : Number.isFinite(Date.parse(value)) ? Date.parse(value) : null;
const title = text => text.charAt(0).toUpperCase() + text.slice(1);
const mondayOf = at => { const day = new Date(at); day.setUTCHours(0, 0, 0, 0); return day.getTime() - ((day.getUTCDay() + 6) % 7) * DAY; };
const hours = ms => Math.round(ms / 360000) / 10;
const LEFT_OUT_BY_TABLE = { runs: "the agent time and tokens", decisions: "the merges", gates: "the questions" };
const and = list => list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : list[0];
const leftOut = tables => tables.includes("tasks") ? "every task" : and(Object.keys(LEFT_OUT_BY_TABLE).filter(name => tables.includes(name)).map(name => LEFT_OUT_BY_TABLE[name])) ?? null;

const zero = () => ({ merged: 0, undated: 0, open: 0, ms: 0, runs: 0, noTime: 0, words: new Map(), rounds: new Map(),
  perWeek: { merged: Array(STATS_WEEKS).fill(0), ms: Array(STATS_WEEKS).fill(0), weighted: Array.from({ length: STATS_WEEKS }, () => []) },
  measure: { weighted: 0, counted: 0, uncounted: 0, peak: null, providers: { __proto__: null } } });
const EMPTY = zero();
const add = (map, key, n = 1) => map.set(key, (map.get(key) ?? 0) + n);
const addProvider = (providers, name, own) => {
  const p = providers[name] ??= { tokens: 0, counted: 0, uncounted: 0 };
  p.tokens += own.tokens; p.counted += own.counted; p.uncounted += own.uncounted;
};
const addPeak = (measure, peak) => { if (peak !== null && (measure.peak === null || peak > measure.peak)) measure.peak = peak; };
function fold(into, part) {
  for (const key of ["merged", "undated", "open", "ms", "runs", "noTime"]) into[key] += part[key];
  for (const [word, n] of part.words) add(into.words, word, n);
  for (const [round, n] of part.rounds) add(into.rounds, round, n);
  for (const key of ["merged", "ms"]) part.perWeek[key].forEach((n, w) => { into.perWeek[key][w] += n; });
  part.perWeek.weighted.forEach((counts, w) => into.perWeek.weighted[w].push(...counts));
  const { measure } = part, total = into.measure;
  total.weighted += measure.weighted; total.counted += measure.counted; total.uncounted += measure.uncounted;
  addPeak(total, measure.peak);
  for (const [name, own] of Object.entries(measure.providers)) addProvider(total.providers, name, own);
  return into;
}

const kept = new WeakMap();
function cardPart(task, first, at) {
  const hit = kept.get(task);
  if (hit && hit.first === first && hit.from <= at && at < hit.until) return hit.part;
  let from = -Infinity, until = Infinity;
  const week = ms => {
    if (ms === null || ms < first) return -1;
    if (ms > at) { until = Math.min(until, ms); return -1; }
    from = Math.max(from, ms);
    return Math.floor((ms - first) / WEEK);
  };
  const part = zero(), { measure } = part;
  if (isOpen(task)) { part.open++; add(part.words, task.word ?? "unknown"); }
  if (task.state === "merged") {
    const w = week(task.completedAt);
    if (task.completedAt === null) part.undated++;
    if (w >= 0) { part.merged++; part.perWeek.merged[w]++; add(part.rounds, Number(task.round) || 0); }
  }
  for (const run of task.runs) {
    const start = time(run.started), end = time(run.ended), w = week(end);
    if (w < 0) continue;
    part.runs++;
    if (start !== null && end >= start) { part.ms += end - start; part.perWeek.ms[w] += end - start; } else part.noTime++;
    const m = runMeasure(run);
    part.perWeek.weighted[w].push(m.weighted);
    if (m.provider) { addProvider(measure.providers, m.provider, m.own === null ? { tokens: 0, counted: 0, uncounted: 1 } : { tokens: m.own, counted: 1, uncounted: 0 }); continue; }
    if (m.weighted === null) measure.uncounted++; else { measure.weighted += m.weighted; measure.counted++; }
    addPeak(measure, m.peak);
  }
  const shown = part.open || part.undated || part.merged || part.runs ? part : EMPTY;
  kept.set(task, { first, from, until, part: shown });
  return shown;
}

const folds = new WeakMap();
function projectParts(model, first, at) {
  if (folds.has(model)) return folds.get(model);
  const projects = new Map();
  for (const task of model.tasks) {
    const part = cardPart(task, first, at);
    if (part !== EMPTY) fold(projects.get(task.group) ?? projects.set(task.group, zero()).get(task.group), part);
  }
  folds.set(model, projects);
  return projects;
}

function repairs(counts) {
  let merged = 0, repaired = 0, rounds = 0;
  for (const [n, count] of counts) { merged += count; rounds += n * count; if (n > 0) repaired += count; }
  return merged ? { share: Math.round(repaired / merged * 100), mean: Math.round(rounds / merged * 10) / 10 } : null;
}

const notMeasured = counts => counts.length > 0 && counts.every(n => n === null);
const tokensOf = counts => notMeasured(counts) ? null : counts.reduce((sum, n) => sum + (n ?? 0), 0);
export function boardStats(model, project = null, disk = new Map()) {
  const at = time(model.at), first = mondayOf(at) - (STATS_WEEKS - 1) * WEEK;
  const shown = (model.projects ?? []).filter(item => project === null || item.key === project);
  if (project !== null && !shown.length) return null;
  const names = projectNames(model), byProject = projectParts(model, first, at), total = zero();
  const open = Object.fromEntries(WORDS.filter(word => !["done", "stopped"].includes(word)).map(word => [word, 0])), rounds = [0, 0, 0, 0];
  let needs = 0, bytes = 0;
  const projects = shown.map(item => {
    const part = byProject.get(item.key) ?? zero(), row = { key: item.key, name: names.get(item.key), archived: !!item.archived, merged: part.merged, open: part.open, needs: (item.needsOwner ?? 0) - (item.problems ?? 0), tokens: tokensOf(part.perWeek.weighted.flat()), disk: (item.books ?? []).reduce((n, book) => n + (disk.get(book) ?? 0), 0) };
    const doneTimesUnread = item.unread?.some(book => book.tables.includes("decisions"));
    fold(total, doneTimesUnread ? { ...part, undated: 0 } : part); needs += row.needs; bytes += row.disk;
    return { ...row, hours: hours(part.ms) };
  });
  for (const [word, n] of total.words) open[word] = (open[word] ?? 0) + n;
  for (const [n, count] of total.rounds) if (Math.min(n, 3) in rounds) rounds[Math.min(n, 3)] += count;
  const gaps = [...(model.sources ?? []).filter(source => folderProblems(source).length).map(source => ({ what: `every project in the ${title(source.label ?? source.id)} logbook folder` })),
    ...shown.flatMap(item => (item.unread ?? []).filter(book => leftOut(book.tables)).map(book => ({ project: names.get(item.key), what: `${leftOut(book.tables)} of ${names.get(item.key)} (${book.logbook} logbook)` })))];
  return {
    at: model.at, project, weeks: Array.from({ length: STATS_WEEKS }, (_, i) => new Date(first + i * WEEK).toISOString().slice(0, 10)),
    logbooks: shown.reduce((n, item) => n + (item.books?.length ?? 0), 0), gaps,
    empty: !shown.some(item => item.tasks > 0) && !gaps.length,
    total: { merged: total.merged, undated: total.undated, open: total.open, needs, hours: hours(total.ms), tokens: tokensOf(total.perWeek.weighted.flat()), runs: total.runs, measure: total.measure, noTime: total.noTime, rounds: repairs(total.rounds), disk: bytes },
    perWeek: { merged: total.perWeek.merged, hours: total.perWeek.ms.map(hours), tokens: total.perWeek.weighted.map(tokensOf) },
    open: Object.entries(open).filter(([word, count]) => count || word !== "unknown").map(([word, count]) => ({ word, count })),
    rounds: ["0", "1", "2", "3 or more"].map((label, i) => ({ label, count: rounds[i] })),
    projects,
  };
}
