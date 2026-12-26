import { useEffect, useState, useSyncExternalStore } from "react";
import { nowLink } from "./address.js";
import { PROJECT } from "./use-model.js";
import { UNKNOWN, chiefName, runWord } from "../../sage-core/state-words.mjs";
import { chiefState, chiefSub } from "./task.jsx";
import { clock, when } from "./time.js";

const TOKEN_KEY = "board-token";
const stored = { get: () => { try { return localStorage.getItem(TOKEN_KEY) ?? ""; } catch { return ""; } }, set: value => { try { value ? localStorage.setItem(TOKEN_KEY, value) : localStorage.removeItem(TOKEN_KEY); } catch {} } };
const on = document.querySelector('meta[name="sage-writes"]')?.content === "on";
const PAIR_COMMAND = document.querySelector('meta[name="sage-pair"]')?.content ?? "";
const access = { writes: !on ? "off" : stored.get() ? "paired" : "unpaired" };
const listeners = new Set();
const useShared = (set, read) => useSyncExternalStore(fn => { set.add(fn); return () => set.delete(fn); }, read);
const setAccess = writes => { access.writes = writes; listeners.forEach(fn => fn()); };
addEventListener("storage", event => { if (on && (event.key === TOKEN_KEY || event.key === null)) setAccess(stored.get() ? "paired" : "unpaired"); });
export let linkProject = null;
let linkNote = { outcome: null };
const noteListeners = new Set();
const setNote = (outcome, detail) => { linkNote = { outcome, detail }; noteListeners.forEach(fn => fn()); };
function readLink() {
  const [, link, project] = /^#pair=([\w-]{1,64})(?:&project=([^&]*))?$/.exec(location.hash) ?? [];
  if (!link) return;
  history.replaceState(null, "", `${location.pathname}${location.search}${nowLink(PROJECT.test(project ?? "") ? project : null)}`);
  linkProject = PROJECT.test(project ?? "") ? project : null;
  if (!on) return;
  setNote("loading");
  post("pair", { link }).then(({ json, text }) => {
    if (json.token) { stored.set(json.token); setAccess("paired"); }
    setNote(json.outcome ?? "error", json.at ?? text);
  });
}
readLink();
addEventListener("hashchange", readLink);
const clocks = text => String(text).replace(/\b\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?Z\b/g, at => clock(at));
export const paired = () => access.writes === "paired";
export const useAccess = () => useShared(listeners, () => access.writes);

export async function post(path, body) {
  try {
    const token = stored.get(), response = await fetch(`/api/${path}`, { method: "POST", headers: { "Content-Type": "application/json", "X-Sage-Token": token }, body: JSON.stringify(body) });
    const json = await response.json().catch(() => ({}));
    if (path !== "pair" && (response.status === 401 || response.status === 403 && json.problem)) {
      if (response.status === 403 && stored.get() === token) stored.set("");
      setAccess(response.status === 403 && stored.get() ? "paired" : "unpaired");
    }
    return { ok: response.ok && json.ok !== false, text: clocks(json.text ?? json.problem ?? (response.ok ? "" : `The board could not save this (${response.status}).`)), json };
  } catch { return { ok: false, text: "The board could not reach your Mac.", json: { pending: true, again: true } }; }
}

const NEW_LINK = "To pair this browser: type show board in a chief's chat, and click the new link.";
const NOTES = {
  loading: ["note", "Pairing this browser…"],
  paired: ["done", "This browser is paired. You can now answer questions and send from the board. The link is used up."],
  already: ["note", "This browser is paired already. Nothing changed. The link no longer pairs any browser."],
  used: ["refused", at => `Another browser on this Mac used this link at ${clock(at)}. This browser still reads only. ${NEW_LINK}`],
  replaced: ["refused", () => `A newer link replaced this one. ${NEW_LINK}`],
  expired: ["refused", at => `This link expired at ${clock(at)}: a link works for 10 minutes. ${NEW_LINK}`],
  refused: ["refused", () => `The board does not know this link: it is not a link of this board, or it is older than the board's last 8 links. ${NEW_LINK}`],
  error: ["refused", text => `The board could not pair this browser: ${text}`],
};
export function PairNote() {
  const [unpaired, setUnpaired] = useState(null), { outcome, detail } = useShared(noteListeners, () => linkNote);
  if (!outcome) return null;
  const [kind, text] = NOTES[outcome] ?? NOTES.error;
  const unpair = async () => { const result = await post("unpair", {}); if (result.ok) { stored.set(""); setAccess("unpaired"); } setUnpaired(result); };
  return (
    <div className={`card pair-note ${kind}`} role="status">
      <p>{typeof text === "function" ? text(detail) : text} <button type="button" className="btn" onClick={() => setNote(null)}>Close</button></p>
      {kind === "refused" && outcome !== "error" && <p>Not you? <button type="button" className="btn" disabled={unpaired?.ok} onClick={unpair}>Unpair every browser</button> Every browser then reads only, until you pair it again.</p>}
      {unpaired && <p className={unpaired.ok ? "done" : "refused"} role="alert">{unpaired.text}</p>}
    </div>
  );
}

export function CopyButton({ text, className = "btn", children = "Copy" }) {
  const [copied, setCopied] = useState(null);
  const copy = () => Promise.resolve().then(() => navigator.clipboard.writeText(text)).then(() => setCopied(true), () => setCopied(false));
  return <>
    <button type="button" className={className} onClick={copy}>{copied ? "Copied" : children}</button>
    {copied === false && <p className="refused" role="alert">This browser did not let the board copy. Select this text and copy it: <span className="picked">{text}</span></p>}
  </>;
}
export const CopyCommand = ({ text }) => <div className="pair-cmd"><code>{text}</code><CopyButton text={text} /></div>;

export function PairLine() {
  if (useAccess() === "off") return <p className="muted">This board only reads. Answer in the chief's chat.</p>;
  return <div className="pair-line"><p>This browser only reads. Pair it once, then answer here. Send this in a chief's chat, and click the link that it sends:</p><CopyCommand text="show board" /></div>;
}

export function PairBox() {
  const writes = useAccess(), [code, setCode] = useState(""), [problem, setProblem] = useState(null);
  if (writes === "paired") return <p>This browser is paired. You can answer questions, rename a chief and archive a project here.</p>;
  if (writes === "off") return <PairLine />;
  const pair = async event => {
    event.preventDefault();
    const result = await post("pair", { code });
    if (result.json.token) { stored.set(result.json.token); setAccess("paired"); }
    else setProblem(result.text);
  };
  return (
    <form className="pair" onSubmit={pair}>
      <PairLine />
      <h3>No chat open?</h3>
      <p>Run this in Terminal on this Mac. It prints a code. Type the code here.</p>
      <CopyCommand text={PAIR_COMMAND} />
      <label>Pairing code <input value={code} onChange={event => setCode(event.target.value)} autoComplete="off" spellCheck="false" placeholder="ABCD-EFGH" /></label>
      <button type="submit" className="b calm" disabled={!code.trim()}>Pair</button>
      {problem && <p className="refused" role="alert">{problem}</p>}
    </form>
  );
}

const stop = { at: null, listeners: new Set() };
export const useStopped = () => useShared(stop.listeners, () => stop.at);
const AGAIN = "To open it again, type show board in a chief's chat.";
export function StopBoard({ keep }) {
  const writes = useAccess(), [said, setSaid] = useState(null);
  if (writes !== "paired") return <p>Ask the chief to stop the board. This browser only reads.</p>;
  const send = async () => {
    const result = await post("stop", {});
    setSaid(result);
    if (result.ok) { stop.at = new Date().toISOString(); stop.listeners.forEach(fn => fn()); }
  };
  return <>
    <p>It stops for each browser on this Mac. The chiefs and their agents keep working. {AGAIN}</p>
    <div className="btns"><button type="button" className="b" onClick={keep}>Keep it open</button><button type="button" className="b calm" onClick={send}>Stop the board</button></div>
    {said && !said.ok && <p className="refused" role="alert">{said.text}</p>}
  </>;
}
export const Stopped = ({ at }) => (
  <main className="stopped-page"><section className="card" role="status"><h1>The board stopped</h1><p>You stopped it at {clock(at)}. The chiefs and their agents keep working.</p><p>{AGAIN} You can close this tab.</p></section></main>
);

const SEEN_KEY = "board-seen", AWAY_MS = 5 * 60_000;
const keep = (name, value) => { try { if (value !== undefined) window[name].setItem(SEEN_KEY, value); return window[name].getItem(SEEN_KEY); } catch { return null; } };
const time = value => Number.isFinite(Date.parse(value)) ? value : "", session = keep("sessionStorage");
const seen = { previous: time(session ?? keep("localStorage")), listeners: new Set() };
keep("sessionStorage", seen.previous);
let away = null, timer;
addEventListener("pagehide", () => keep("localStorage", new Date().toISOString()));
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") { const at = new Date().toISOString(); timer = setTimeout(() => { away = keep("localStorage", at); }, AWAY_MS); return; }
  clearTimeout(timer);
  if (away) { seen.previous = keep("sessionStorage", away); away = null; seen.listeners.forEach(fn => fn()); }
});
export const useSeen = () => useShared(seen.listeners, () => seen.previous || null);

const dot = chief => chief.stopped ? "stopped" : chief.waitsForOwner ? "waits" : chief.session ?? "unknown";
const STATE = { live: chiefState("live"), quiet: chiefState("quiet"), stopped: chiefState("stopped"), waits: chiefState("waits"), unknown: UNKNOWN };

function ChiefMenu({ chief, onFilter, close }) {
  const [name, setName] = useState(chief.named ? chief.given : ""), [said, setSaid] = useState(null);
  const writes = useAccess();
  const save = async event => {
    event.preventDefault();
    const result = await post("name", { logbook: chief.logbook, chief: chief.id, name });
    setSaid(result);
  };
  return (
    <div className="menu" role="dialog" aria-label={chiefName(chief.id, chief.provider)}>
      <p className="menu-h"><span className={`dot ${dot(chief)}`} aria-hidden="true" />{chiefName(chief.id, chief.provider)}<span className="grow" />{STATE[dot(chief)]}</p>
      <dl className="facts">
        <dt>Started</dt><dd>{chief.startedAt ? when(chief.startedAt) : UNKNOWN}</dd>
        <dt>Last event</dt><dd>{chief.heartbeat ? clock(chief.heartbeat) : UNKNOWN}</dd>
        <dt>Agents</dt><dd>{chief.agents} {runWord("running").text}</dd>
        <dt>Autopilot</dt><dd>{chief.autopilot === null ? UNKNOWN : chief.autopilot ? "on" : "off"} · you switch it in the chief's chat</dd>
      </dl>
      {writes === "paired" ? (
        <form onSubmit={save} className="rename">
          <label>Name <input value={name} maxLength={60} onChange={event => setName(event.target.value)} placeholder="Empty: the default name" /></label>
          <button type="submit" className="btn">Rename</button>
          {said && <p className={said.ok ? "done" : "refused"} role="status">{said.text}</p>}
        </form>
      ) : <p className="hint">Pair this browser to rename the chief.</p>}
      <button type="button" className="btn" onClick={() => { onFilter(chief.key); close(); }}>Show only {chief.id}'s work</button>
    </div>
  );
}

export function ChiefChips({ chiefs, filter, setFilter }) {
  const [open, setOpen] = useState(null), [unfolded, setUnfolded] = useState(false);
  useEffect(() => {
    if (!open) return;
    const key = event => { if (event.key === "Escape") setOpen(null); };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [open]);
  if (!chiefs.length) return null;
  return (
    <div className={`chips${unfolded ? " unfolded" : ""}`} role="group" aria-label="Chiefs">
      <button type="button" className="chip fold" aria-expanded={unfolded} onClick={() => setUnfolded(!unfolded)}>
        {chiefs.map(chief => <span key={chief.key}><span className={`dot ${dot(chief)}`} aria-hidden="true" />{chief.id} · <span className="state">{dot(chief) === "live" && chief.autopilot !== null ? `autopilot ${chief.autopilot ? "on" : "off"}` : STATE[dot(chief)]}</span> </span>)}{unfolded ? "▴" : "▾"}
      </button>
      <button type="button" className="chip all" aria-pressed={!filter} onClick={() => setFilter(null)}>All chiefs</button>
      {chiefs.map(chief => (
        <span className="chip-wrap" key={chief.key}>
          <button type="button" className="chip" aria-pressed={filter === chief.key} data-chief={chief.key} onClick={() => setFilter(filter === chief.key ? null : chief.key)}
            title={`${STATE[dot(chief)]} · show only this chief's work`}>
            <span className={`dot ${dot(chief)}`} aria-hidden="true" /><b>{chiefName(chief.id, chief.provider)}</b> <span className="faint">{chiefSub(chief)}</span>
            <span className="state">{STATE[dot(chief)]}{dot(chief) === "live" && chief.autopilot !== null && ` · autopilot ${chief.autopilot ? "on" : "off"}`}</span>
          </button>
          <button type="button" className="chip caret" aria-expanded={open === chief.key} aria-label={`More about ${chief.id}`} onClick={() => setOpen(open === chief.key ? null : chief.key)}>▾</button>
          {open === chief.key && <ChiefMenu chief={chief} onFilter={setFilter} close={() => setOpen(null)} />}
        </span>
      ))}
    </div>
  );
}
