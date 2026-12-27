import { DAY, time } from "./board-page.mjs";
import { lengthOf, union, without } from "./board-time.mjs";
import { ENDED } from "./milestone-rules.mjs";
import { WENT_DAYS, WENT_NEWEST, markOf } from "./state-words.mjs";
import { runMeasure } from "./usage.mjs";

const WEEKS = 8, MINUTE = 60_000;
const none = () => Array(WEEKS).fill(0);
export function mondays(at) {
  const day = new Date(at), monday = day.getDate() - (day.getDay() + 6) % 7;
  return Array.from({ length: WEEKS + 1 }, (_, i) => new Date(day.getFullYear(), day.getMonth(), monday + 7 * (i + 1 - WEEKS)).getTime());
}

export function spentOf(tasks, at) {
  const all = mondays(at), starts = all.slice(0, WEEKS), projects = new Map();
  for (const task of tasks) for (const run of task.runs) {
    const from = time(run.started), to = time(run.ended), week = to === null || to > at ? -1 : starts.findLastIndex(start => start <= to);
    if (week < 0) continue;
    const spent = projects.get(task.group) ?? projects.set(task.group, { ms: none(), tokens: none(), own: new Map(), uncounted: none() }).get(task.group), { weighted, own, provider } = runMeasure(run);
    if (from !== null) spent.ms[week] += Math.max(0, to - from);
    if (weighted !== null) spent.tokens[week] += weighted;
    else if (own !== null) (spent.own.get(provider) ?? spent.own.set(provider, none()).get(provider))[week] += own;
    else spent.uncounted[week]++;
  }
  return {
    weeks: starts.map(start => new Date(start).toISOString()),
    spent: [...projects].map(([key, { ms, own, ...spent }]) => ({ key, minutes: ms.map(n => Math.round(n / MINUTE)), own: [...own], ...spent })),
    until: all.at(-1),
  };
}

const WEIGHTED_BY = "claude";
const providerFrom = (run, task, { weighted, provider }) => provider ?? (weighted !== null ? WEIGHTED_BY : (run.provider ?? task.providerStandIn).toLowerCase());
export const providerOf = (run, task) => providerFrom(run, task, runMeasure(run));
const whole = run => { const from = time(run.started), to = time(run.ended); return from !== null && to !== null && to >= from && [from, to]; };

export function wentOf(tasks, at) {
  const projects = new Map(), ended = tasks.filter(task => !task.moved && ENDED.includes(task.state) && task.completedAt > at - WENT_DAYS * DAY && task.completedAt <= at).sort((a, b) => b.completedAt - a.completedAt);
  for (const task of ended) {
    const went = projects.get(task.group) ?? projects.set(task.group, { key: task.group, tasks: 0, led: 0, again: 0, newest: [], agents: 0, timed: 0, helped: 0, ms: 0, alone: 0, tokens: new Map() }).get(task.group);
    const runs = task.runs.filter(run => run.status !== "queued"), leads = [], helpers = [];
    for (const run of runs) (run.role === "lead" ? leads : helpers).push(whole(run));
    const ledIn = leads.filter(Boolean), helpedIn = helpers.filter(Boolean);
    went.tasks++; went.agents += runs.length; went.timed += ledIn.length + helpedIn.length;
    if (leads.length) went.led++;
    if (leads.length > 1 && went.again++ < WENT_NEWEST) went.newest.push(task.key);
    for (const [from, to] of ledIn) {
      const beside = union(helpedIn.filter(([start, end]) => start < to && end > from));
      if (to === from || !beside.length) continue;
      went.helped++; went.ms += to - from; went.alone += lengthOf(without([[from, to]], beside), from, to);
    }
    for (const run of runs) {
      const measure = runMeasure(run), { weighted, own } = measure, name = providerFrom(run, task, measure), count = weighted ?? own, step = markOf(run);
      const spent = went.tokens.get(name) ?? went.tokens.set(name, { agents: 0, counted: 0, all: 0, checks: 0, builds: 0 }).get(name);
      spent.agents++;
      if (count === null) continue;
      spent.counted++; spent.all += count;
      if (step === "Review") spent.checks += count; else if (step === "Build") spent.builds += count;
    }
  }
  return { went: [...projects.values()].map(({ tokens, ...went }) => ({ ...went, tokens: [...tokens] })), leaves: ended.length ? ended.at(-1).completedAt + WENT_DAYS * DAY : Infinity };
}
