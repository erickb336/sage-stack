const HOUR = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }, DAY = { day: "numeric", month: "short" };
const hour = new Intl.DateTimeFormat([], HOUR), day = new Intl.DateTimeFormat([], DAY), full = new Intl.DateTimeFormat([], { ...DAY, ...HOUR });

export const when = at => full.format(new Date(at));
export const dayOf = at => day.format(new Date(at));
export const plural = (count, one, many = `${one}s`, some) => `${atLeast(count, some)} ${count === 1 && !some ? one : many}`;
export const partly = (words, some, missing) => !missing ? words : some ? `${words} or more` : "?";
export const atLeast = (count, some) => !some ? count : count ? `${count}+` : "?";
export function clock(at, now = at) {
  const date = new Date(at ?? NaN);
  if (Number.isNaN(date.getTime())) return "a time not recorded";
  return date.toDateString() === new Date(now).toDateString() ? hour.format(date) : `${day.format(date)} ${hour.format(date)}`;
}
export function lookedAt(at, now) {
  const date = new Date(at), yesterday = new Date(now);
  if (date.toDateString() === yesterday.toDateString()) return ago(date.toISOString(), now);
  yesterday.setDate(yesterday.getDate() - 1);
  return date.toDateString() === yesterday.toDateString() ? `yesterday ${hour.format(date)}` : clock(date, now);
}
export function ago(from, to) {
  const minutes = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 60000));
  if (!Number.isFinite(minutes)) return null;
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 1440)} days ago`;
}
export const askedText = (at, now) => `asked ${ago(at, now)}`;
