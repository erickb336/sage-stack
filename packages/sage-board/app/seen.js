import { useEffect, useSyncExternalStore } from "react";

const KEY = "board-seen", AWAY_MS = 30 * 60_000, EACH_MS = 60_000;
const listeners = new Set(), listen = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const timeOf = at => Number.isFinite(at) ? at : null;
function kept(now) {
  try { const { mark, lastInView } = JSON.parse(localStorage.getItem(KEY)); return { mark: timeOf(mark), lastInView: timeOf(lastInView) }; } catch { return now; }
}
let record = kept({ mark: null, lastInView: null });

function look() {
  const { mark, lastInView } = kept(record), now = Date.now(), was = record.mark;
  record = { mark: lastInView !== null && now - lastInView >= AWAY_MS ? lastInView : mark, lastInView: now };
  try { localStorage.setItem(KEY, JSON.stringify(record)); } catch {}
  if (record.mark !== was) for (const fn of listeners) fn();
}

export const useSeen = () => useSyncExternalStore(listen, () => record.mark);
export function useLook() {
  useEffect(() => {
    const inView = () => { if (document.visibilityState === "visible") look(); }, timer = setInterval(inView, EACH_MS);
    inView();
    document.addEventListener("visibilitychange", look);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", look); };
  }, []);
}
