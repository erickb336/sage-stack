import { useEffect, useState } from "react";
import { applyDelta, pageLists } from "../../sage-core/board-page.mjs";

const RETRY_MS = 5000, TICK_MS = 60_000;
export const PROJECT = /^(?:[A-Za-z0-9_-]{1,80}\/)?[a-z0-9-]+-[0-9a-f]{6}$/;

export const when = at => new Date(at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const localName = chief => chief.named || !chief.startedAt ? chief : { ...chief, name: chief.name.replace(/\d{4}-\d\d-\d\d \d\d:\d\d UTC/, when(chief.startedAt)) };

export function useNow() {
  const [now, setNow] = useState(() => new Date().toISOString());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date().toISOString()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export const answerOf = async response => response.ok ? response.json() : Promise.reject(response.status === 503 ? (await response.text()).trim() || 503 : response.status);
let liveRead = false;
export const problemOf = error => error === 404 ? "gone" : !liveRead && (error === 503 || typeof error === "string") ? null : typeof error === "string" ? error : "read";

const shownOf = held => ({ ...held, chiefs: (held.chiefs ?? []).map(localName), ...pageLists(held) });

export function useModel(url) {
  const [state, setState] = useState({ model: null, link: "connecting", lostAt: null, notice: null });
  useEffect(() => {
    let source, timer, closed = false, held = null, id = null;
    const show = () => setState(previous => ({ ...previous, model: shownOf(held), link: "live", lostAt: null }));
    const open = () => {
      held = null; id = null;
      source = new EventSource(url);
      source.addEventListener("model", event => {
        try { held = JSON.parse(event.data); } catch { return; }
        id = event.lastEventId; liveRead = !held.saved;
        show();
      });
      source.addEventListener("delta", event => {
        let next = null;
        try {
          const delta = JSON.parse(event.data), [epoch] = event.lastEventId.split(".");
          if (held && id === `${epoch}.${delta.from}`) next = applyDelta(held, delta);
        } catch {}
        if (!next) { source.close(); return open(); }
        held = next; id = event.lastEventId;
        show();
      });
      source.addEventListener("read", event => {
        if (!held) return;
        held = { ...held, at: JSON.parse(event.data).at };
        show();
      });
      source.addEventListener("notice", event => {
        let text = null;
        try { text = JSON.parse(event.data).text; } catch { return; }
        setState(previous => ({ ...previous, notice: typeof text === "string" ? text : null }));
      });
      source.addEventListener("error", () => {
        setState(previous => ({ ...previous, link: "lost", lostAt: previous.lostAt ?? new Date().toISOString() }));
        if (source.readyState === EventSource.CLOSED && !closed) timer = setTimeout(open, RETRY_MS);
      });
    };
    open();
    return () => { closed = true; clearTimeout(timer); source.close(); };
  }, [url]);
  return state;
}
