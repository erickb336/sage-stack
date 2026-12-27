const MIN = 60_000;
const ORDINAL = ["th", "st", "nd", "rd"];
export const ordinal = n => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ORDINAL[n % 10] ?? "th"}`;
export function span(ms) {
  if (!Number.isFinite(ms)) return "time not recorded";
  const m = Math.max(0, Math.floor(ms / MIN));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
export const tokens = n => n === null || n === undefined ? "tokens not recorded" : n < 1000 ? `${n}` : n < 1e6 ? `${Math.round(n / 1000)} k` : `${(n / 1e6).toFixed(2).replace(/\.?0+$/, "")} M`;
export const runTokens = run => run.weighted != null ? `${tokens(run.weighted)} weighted` : run.own != null ? `${tokens(run.own)} ${run.provider} own count` : run.peak != null ? `peak context ${tokens(run.peak)}` : run.ended ? "not measured" : null;
export const otherCounts = m => [m.peak == null ? null : `largest peak context ${tokens(m.peak)}`, ...Object.entries(m.providers ?? {}).filter(([, o]) => o.counted).map(([p, o]) => `${p} own count ${tokens(o.tokens)} in ${o.counted} run${o.counted === 1 ? "" : "s"}, not added in`)].filter(Boolean).join(" · ");
export const age = (run, now) => span((run.ended ? Date.parse(run.ended) : now) - Date.parse(run.started));
