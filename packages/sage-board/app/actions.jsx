import { useState, useSyncExternalStore } from "react";
import { nowLink } from "./address.js";
import { controlsShown } from "../../sage-core/state-words.mjs";
import { PROJECT } from "./use-model.js";
import { clock } from "./time.js";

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

export function CopyButton({ text, shows = false, className = "btn", children = "Copy" }) {
  const [copied, setCopied] = useState(null);
  const copy = () => Promise.resolve().then(() => navigator.clipboard.writeText(text)).then(() => setCopied(true), () => setCopied(false));
  return <>
    <button type="button" className={className} onClick={copy}>{copied ? "Copied" : children}</button>
    {copied && shows && <p className="req">{text}</p>}
    {copied === false && <p className="refused" role="alert">This browser did not let the board copy. Select this text and copy it: <span className="picked">{text}</span></p>}
  </>;
}
export const CopyRequest = ({ text, shows }) => <CopyButton key={text} text={controlsShown(text)} shows={shows} className="b calm">Copy the request</CopyButton>;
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
