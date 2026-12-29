import { useEffect, useSyncExternalStore } from "react";
import { needsLink } from "./address.js";
import { inWords } from "./task.jsx";
import { controlsShown, questionText } from "../../sage-core/state-words.mjs";

const CHOICE = "board-notify", TOLD = "board-told", IN_VIEW = "sage-board-in-view", TELL = "sage-board-tell", TOLD_MAX = 500, TEXT_MAX = 200, EACH_MS = 60_000;
const can = "Notification" in window && !!navigator.locks;
const read = name => { try { return localStorage.getItem(name); } catch { return null; } };
const keep = (name, value) => { try { localStorage.setItem(name, value); } catch {} };
const toldKeys = () => { try { const keys = JSON.parse(read(TOLD)); return Array.isArray(keys) ? keys : []; } catch { return []; } };

const listeners = new Set(), changed = () => listeners.forEach(fn => fn());
const listen = fn => { listeners.add(fn); addEventListener("storage", fn); return () => { listeners.delete(fn); removeEventListener("storage", fn); }; };
const choice = () => !can ? null : read(CHOICE) !== "on" ? "off" : { granted: "on", denied: "blocked" }[Notification.permission] ?? "off";
export const TELLS = "A new question gives a notification when no board tab is in view. Keep one tab open.";
export const BLOCKED = "The browser blocks notifications from this page. Allow them for this page in the settings of the browser.";
export const useNotifyChoice = () => useSyncExternalStore(listen, choice);

let questions = [];
const askedAs = ({ key, need }) => need.gate ? key : `${key} ${need.askedAt}`;
function told() {
  const open = questions.map(askedAs), was = toldKeys(), fresh = questions.filter(item => !was.includes(askedAs(item)));
  if (fresh.length) keep(TOLD, JSON.stringify([...was.filter(key => !open.includes(key)), ...open].slice(-TOLD_MAX)));
  return fresh;
}
export async function turnNotify(on) {
  if (on) { await Notification.requestPermission(); told(); }
  keep(CHOICE, on ? "on" : "off");
  changed();
}

export function noticeOf(fresh) {
  const [{ key, name, need, task }] = fresh, one = fresh.length === 1, projects = [...new Set(fresh.map(item => item.name).filter(Boolean))].join(", ");
  const plain = text => [...controlsShown(inWords(text))].slice(0, TEXT_MAX).join("");
  return { title: plain(one ? `${name ?? "The board"} needs you` : `${fresh.length} new questions`), body: plain(one ? questionText(need, task) : projects), hash: needsLink({ q: key }) };
}
function send({ title, body, hash }) {
  const notice = new Notification(title, { body, tag: hash });
  notice.onclick = () => { window.focus(); location.hash = hash; notice.close(); };
}

const tell = () => choice() === "on" && navigator.locks.request(TELL, async () => {
  const { held } = await navigator.locks.query(), fresh = choice() === "on" ? told() : [];
  if (fresh.length && !held.some(({ name }) => name === IN_VIEW)) send(noticeOf(fresh));
});

export function useNotify(open) {
  useEffect(() => { if (open) questions = open; }, [open]);
  useEffect(() => {
    if (!can) return;
    let leave = null;
    const turn = async () => {
      if (document.visibilityState === "visible") {
        if (leave) return;
        const gone = new Promise(done => { leave = done; });
        navigator.locks.request(IN_VIEW, { mode: "shared" }, () => gone);
        return;
      }
      await tell();
      if (document.visibilityState !== "visible") { leave?.(); leave = null; }
    }, timer = setInterval(tell, EACH_MS);
    turn();
    document.addEventListener("visibilitychange", turn);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", turn); leave?.(); };
  }, []);
}
