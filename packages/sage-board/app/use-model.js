import { createContext, startTransition, useEffect, useState, useSyncExternalStore } from "react";
import { askedText, when } from "./time.js";
import { EACH, applyDelta } from "../../sage-core/board-page.mjs";

const RETRY_MS = 5000, ASK_AGAIN_MS = 1000, TICK_MS = 60_000;
export const PROJECT = /^(?:[A-Za-z0-9_-]{1,80}\/)?[a-z0-9-]+-[0-9a-f]{6}$/;

export const LinkLost = createContext(false), Filter = createContext(null);
export function mediaHook(query) {
  const media = matchMedia(query), listen = fn => { media.addEventListener("change", fn); return () => media.removeEventListener("change", fn); };
  return () => useSyncExternalStore(listen, () => media.matches);
}
const localName = chief => chief.named || !chief.startedAt ? chief : { ...chief, name: chief.name.replace(/\d{4}-\d\d-\d\d \d\d:\d\d UTC/, when(chief.startedAt)) };

let now = new Date().toISOString(), still = false;
const clocks = new Set(), listen = fn => { clocks.add(fn); return () => clocks.delete(fn); };
const tick = () => { if (still) return; now = new Date().toISOString(); for (const fn of clocks) fn(); };
const holdClock = lost => { if (still !== lost) { still = lost; tick(); } };
setInterval(tick, TICK_MS);
document.addEventListener("visibilitychange", tick);
export const useNow = () => useSyncExternalStore(listen, () => now);
export const useHour = () => useSyncExternalStore(listen, () => new Date(now).setMinutes(0, 0, 0));
export const useStep = () => useSyncExternalStore(listen, () => Math.floor(Date.parse(now) / 60_000 / EACH));
export const Timed = ({ children }) => children(useNow());
export const Asked = ({ at }) => askedText(at, useNow());

const answerOf = async response => response.ok ? response.json() : Promise.reject(response.status === 503 ? (await response.text()).trim() || 503 : response.status);
let liveRead = false;
const problemOf = error => error === 404 ? "gone" : !liveRead && (error === 503 || typeof error === "string") ? null : typeof error === "string" ? error : "read";

export const encodeKey = key => btoa(String.fromCharCode(...new TextEncoder().encode(key))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const pathOf = (kind, key, rest) => [kind, encodeKey(key), rest].filter(Boolean).join("/");
const KEPT = 60, kept = new Map();
export const ask = (path, signal) => fetch(`/app/${path}`, { signal }).then(answerOf);
function readAnswer(path, signal) {
  return ask(path, signal).then(read => { const data = reuseUnchanged(kept.get(path), read); kept.delete(path); kept.set(path, data); if (kept.size > KEPT) kept.delete(kept.keys().next().value); return data; });
}
export const heldAnswer = path => kept.get(path);
export const readAhead = path => { if (!kept.has(path)) readAnswer(path).catch(() => {}); };
export function useAnswer(path, at) {
  const [state, setState] = useState({});
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    readAnswer(path, controller.signal).then(data => setState({ path, data, problem: null }), error => controller.signal.aborted || setState({ path, data: kept.get(path) ?? null, problem: problemOf(error) }));
    return () => controller.abort();
  }, [path, at]);
  return state.path === path ? state : { data: kept.get(path) ?? null, problem: null };
}

const shownOf = held => ({ ...held, chiefs: held.chiefs.map(localName) });
const keyOf = item => typeof item?.key === "string" ? item.key : null;
function reuseUnchanged(was, now) {
  if (was === now || Object(was) !== was || Object(now) !== now || Array.isArray(was) !== Array.isArray(now)) return now;
  if (Array.isArray(now)) {
    const byKey = keyOf(now[0]) !== null && new Map(was.map(item => [keyOf(item), item]));
    let same = was.length === now.length;
    const next = now.map((item, i) => { const value = reuseUnchanged(byKey ? byKey.get(keyOf(item)) : was[i], item); same &&= value === was[i]; return value; });
    return same ? was : next;
  }
  const next = {};
  let same = Object.keys(was).length === Object.keys(now).length;
  for (const name in now) { next[name] = reuseUnchanged(was[name], now[name]); same &&= next[name] === was[name] && name in was; }
  return same ? was : next;
}
export function useSearch(kind, words) {
  const [found, setFound] = useState({ of: "", data: null });
  useEffect(() => {
    if (!words) return;
    const controller = new AbortController();
    let timer;
    const look = () => ask(`${kind}?q=${encodeURIComponent(words)}`, controller.signal).then(data => setFound({ of: words, data }), () => { if (!controller.signal.aborted) timer = setTimeout(look, ASK_AGAIN_MS); });
    look();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [words]);
  return found;
}
const APP = new URL(import.meta.url).pathname.split("/").pop(), RELOADED = "sage-board-reloaded";
const reloadFor = build => {
  try {
    if (sessionStorage.getItem(RELOADED) === build) return false;
    sessionStorage.setItem(RELOADED, build);
  } catch { return false; }
  location.reload();
  return true;
};

export function useModel(url) {
  const [state, setState] = useState({ model: null, link: "connecting", lostAt: null, notice: null });
  useEffect(() => {
    let source, timer, closed = false, held = null, id = null, build = null, shown = null;
    const show = (next, nextId = id) => {
      const model = shown = reuseUnchanged(shown, shownOf(next));
      held = next; id = nextId;
      holdClock(false);
      startTransition(() => setState(previous => ({ ...previous, model, link: "live", lostAt: null })));
    };
    const open = () => {
      held = null; id = null;
      source = new EventSource(url);
      source.addEventListener("open", () => { build = null; });
      source.addEventListener("app", event => { try { build = JSON.parse(event.data).script; } catch {} });
      source.addEventListener("model", event => {
        if (build !== APP && reloadFor(String(build))) return;
        let next;
        try { next = JSON.parse(event.data); show(next, event.lastEventId); } catch { return; }
        liveRead = !next.saved;
      });
      source.addEventListener("delta", event => {
        try {
          const delta = JSON.parse(event.data), [epoch] = event.lastEventId.split(".");
          const next = held && id === `${epoch}.${delta.from}` && applyDelta(held, delta);
          if (!next) throw new Error("this page cannot apply the delta");
          show(next, event.lastEventId);
        } catch { source.close(); open(); }
      });
      source.addEventListener("read", event => {
        if (!held) return;
        try { show({ ...held, at: JSON.parse(event.data).at }); } catch {}
      });
      source.addEventListener("notice", event => {
        let text = null;
        try { text = JSON.parse(event.data).text; } catch { return; }
        setState(previous => ({ ...previous, notice: typeof text === "string" ? text : null }));
      });
      source.addEventListener("error", () => {
        holdClock(true);
        setState(previous => ({ ...previous, link: "lost", lostAt: previous.lostAt ?? new Date().toISOString() }));
        if (source.readyState === EventSource.CLOSED && !closed) timer = setTimeout(open, RETRY_MS);
      });
    };
    open();
    return () => { closed = true; clearTimeout(timer); source.close(); };
  }, [url]);
  return state;
}
