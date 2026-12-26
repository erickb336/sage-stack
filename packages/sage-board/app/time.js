const at24h = date => date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export const when = at => new Date(at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
export const atLeast = (count, some) => !some ? count : count ? `${count}+` : "?";
export function clock(at, now = at) {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "a time not recorded";
  return date.toDateString() === new Date(now).toDateString() ? at24h(date) : `${date.toLocaleDateString([], { day: "numeric", month: "short" })} ${at24h(date)}`;
}
export function ago(from, to) {
  const minutes = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 60000));
  if (!Number.isFinite(minutes)) return null;
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 1440)} days ago`;
}
