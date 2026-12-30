import { time } from "./board-page.mjs";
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

export const providerOf = (run, task) => { const { weighted, provider } = runMeasure(run); return provider ?? (weighted !== null ? "claude" : (run.provider ?? task.providerStandIn).toLowerCase()); };
