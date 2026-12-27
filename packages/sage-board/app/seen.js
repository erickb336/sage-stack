import { useEffect, useSyncExternalStore } from "react";

const KEY = "board-seen", AWAY_MS = 5 * 60_000;
const read = name => { try { const at = window[name].getItem(KEY); return Number.isFinite(Date.parse(at)) ? at : null; } catch { return null; } };
const keep = (name, at) => { try { window[name].setItem(KEY, at); } catch {} };
const listeners = new Set(), listen = fn => { listeners.add(fn); return () => listeners.delete(fn); };
let seen = read("sessionStorage") ?? read("localStorage"), hiddenAt = null;
if (seen) keep("sessionStorage", seen);

function left(at) {
  seen = at;
  keep("sessionStorage", at); keep("localStorage", at);
  for (const fn of listeners) fn();
}

export const useSeen = () => useSyncExternalStore(listen, () => seen);
export function useLeaving() {
  useEffect(() => {
    const now = () => new Date().toISOString(), close = () => keep("localStorage", hiddenAt ?? now());
    const turn = () => {
      if (document.visibilityState === "hidden") { hiddenAt = now(); return; }
      if (hiddenAt && Date.now() - Date.parse(hiddenAt) >= AWAY_MS) left(hiddenAt);
      hiddenAt = null;
    };
    addEventListener("pagehide", close); document.addEventListener("visibilitychange", turn);
    return () => { removeEventListener("pagehide", close); document.removeEventListener("visibilitychange", turn); left(now()); };
  }, []);
}
