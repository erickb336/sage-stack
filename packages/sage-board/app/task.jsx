import { useEffect, useRef, useState } from "react";
import { unseen } from "../../sage-core/board-page.mjs";
import { CANNOT_TELL, OBJECTS, UNKNOWN, chiefName as nameOf, markKept, shown } from "../../sage-core/state-words.mjs";
import { FILE_TABS, filesLink, runLink } from "./address.js";
import { clock } from "./time.js";
import { answerOf, problemOf } from "./use-model.js";

export const Name = ({ item }) => <span className={item.named === false ? "tn fb" : "tn"} title={item.named === false ? "A name from the title: the chief has not named it yet" : undefined}>{controlsShown(item.name)}</span>;
export const ofChief = (task, chief) => !chief || task.chief?.id === chief.id && task.key === `${chief.logbook}/${task.id}`;
export const chiefName = chief => chief ? chief.old ?? nameOf(chief.id ?? `chief ${UNKNOWN}`, chief.provider) : "No chief";
export const chiefState = key => Object.hasOwn(OBJECTS.chief.states, key) ? shown(OBJECTS.chief.states[key]).text : UNKNOWN;
export const chiefSub = chief => { const head = `${nameOf(null, chief.provider)} · `, tail = ` · ${chief.id}`, name = chief.name.startsWith(head) ? chief.name.slice(head.length) : chief.name; return name.endsWith(tail) ? name.slice(0, -tail.length) : name; };
const liveness = stopped => stopped === false ? "live" : stopped ? "stopped" : "unknown";
const CHIEF_FACT = { live: "chief active", stopped: "chief stopped", unknown: "chief state unknown" };
export function ChiefDot({ stopped }) {
  const state = liveness(stopped);
  return state === "stopped" ? <span className="dot" aria-hidden="true" /> : <span className={`dot ${state}`} role="img" aria-label={`Chief ${chiefState(state)}`} title={`Chief ${chiefState(state)}`} />;
}
const hex = c => c.codePointAt(0).toString(16).padStart(4, "0");
export const controlsShown = text => String(text ?? "").replace(/\u{1f3f4}[\u{e0030}-\u{e0039}\u{e0061}-\u{e007a}]{2,6}\u{e007f}|[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu, (c, at, all) =>
  c.length > 2 || markKept(c, all.slice(Math.max(0, at - 40), at), all.slice(at + c.length, at + c.length + 2)) ? c
  : ({ "\n": "\\n", "\r": "\\r", "\t": "\\t" })[c] ?? (c.length > 1 ? `\\u{${hex(c)}}` : `\\u${hex(c)}`));
export const encodeKey = key => btoa(String.fromCharCode(...new TextEncoder().encode(key))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export function readLink(key, kind, arg) {
  const query = new URLSearchParams(document.documentElement.dataset.theme === "light" ? { theme: "light" } : {}).toString();
  return `/read/${encodeKey(key)}/${kind}${arg ? `/${arg}` : ""}${query ? `?${query}` : ""}`;
}
const TAB_NAMES = { artifacts: "Files", log: "History" };

export function useTask(key, at) {
  const [state, setState] = useState({ key, data: null, problem: null });
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/app/task/${encodeKey(key)}`, { signal: controller.signal })
      .then(answerOf)
      .then(data => setState({ key, data, problem: null }))
      .catch(error => { if (!controller.signal.aborted) setState(previous => ({ key, data: previous.key === key ? previous.data : null, problem: problemOf(error) })); });
    return () => controller.abort();
  }, [key, at]);
  return state.key === key ? state : { data: null, problem: null };
}


export function FilesPage({ taskKey, tab: asked, at, project }) {
  const { data: task, problem } = useTask(taskKey, at), [tab, setTab] = useState(FILE_TABS.includes(asked) ? asked : FILE_TABS[0]), heading = useRef(null), tabs = useRef(new Map());
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [taskKey]);
  const pick = next => { setTab(next); history.replaceState(history.state, "", filesLink(taskKey, next)); };
  const move = event => {
    if (!["ArrowRight", "ArrowLeft"].includes(event.key)) return;
    event.preventDefault();
    const next = FILE_TABS.find(name => name !== tab);
    pick(next); tabs.current.get(next).focus();
  };
  const hidden = (...tables) => !!project && unseen([project], ...tables), noEvents = hidden("runs", "decisions", "findings", "ledger", "gates");
  return (
    <article className="taskpage">
      <h1 ref={heading} tabIndex={-1}>{task ? controlsShown(task.name) : problem === "gone" ? "This task is not on the board" : problem ? "The board cannot read this task now" : "Reading the task"}</h1>
      {problem && <p className={task ? "stale" : "none"} role="alert">{problem === "gone" ? "The logbook has no task with this name now." : problem === "read" ? "It tries again when the logbook changes." : problem}</p>}
      {task && <section className="card records">
        <div className="tabs" role="tablist" aria-label="Files and history" onKeyDown={move}>
          {FILE_TABS.map(name => <button type="button" role="tab" key={name} id={`tab-${name}`} ref={el => { tabs.current.set(name, el); }} aria-selected={tab === name} aria-controls="tab-panel" tabIndex={tab === name ? 0 : -1} onClick={() => pick(name)}>{TAB_NAMES[name]}</button>)}
        </div>
        <div id="tab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>{tab === "log" ? <Log task={task} hidden={noEvents} /> : <Artifacts task={task} hidden={hidden} />}</div>
      </section>}
    </article>
  );
}

function hasArena(task) {
  return task.files.designs.arena || task.runs.some(run => run.role === "arena-judge" || run.candidate && ["designer", "implementer"].includes(run.role));
}

function Artifacts({ task, hidden }) {
  const { files } = task, base = `/pages/${task.logbook}/${task.id}/`, read = (kind, arg) => readLink(task.key, kind, arg);
  const arena = hasArena(task);
  const empty = !task.runs.length && !task.artifacts.length && !files.pages?.length && !files.kept.length && !files.briefs.length && !files.reports.length && !files.designs.versions && !arena && !files.recorded.length;
  const fileLink = name => /\.md$/.test(name) ? <a href={read("page", name)}>{name}</a> : <a href={`${base}${name}`} target="_blank" rel="noopener noreferrer">{name}</a>;
  return (
    <div>
      {empty && <p className="none">{hidden("runs") ? CANNOT_TELL : "No artifact is recorded for this task yet."}</p>}
      {(files.designs.versions > 0 || arena) && <>
        <h4>Design</h4>
        <ul className="files">
          {files.designs.versions > 0 && <li><a href={read("design")}>Design · {files.designs.versions} {files.designs.versions === 1 ? "version" : "versions"}</a><span className="faint">today, or two side by side</span></li>}
          {arena && <li><a href={read("arena")}>Arena · candidates, scores and the judge's final</a></li>}
        </ul>
      </>}
      {task.runs.length > 0 && <>
        <h4>Briefs and reports</h4>
        <ul className="files">{task.runs.map(run => <li key={run.id}><a href={runLink(task.key, run.id)} data-run={run.id}>{run.id} · {run.role}</a><span>{run.brief ? <a href={read("brief", run.id)}>Brief<span className="sr"> of {run.id}</span></a> : <span className="faint">No brief</span>} · {run.report ? <a href={read("report", run.id)}>Report<span className="sr"> of {run.id}</span></a> : <span className="faint">{run.status === "running" ? "Report when it ends" : "No report"}</span>}</span></li>)}</ul>
      </>}
      {files.pages?.length > 0 && <>
        <h4>Pages folder</h4>
        <ul className="files">{files.pages.map(page => <li key={page.name}>{fileLink(page.name)}<span className="faint">{Math.max(1, Math.round(page.size / 1024))} KB</span></li>)}</ul>
        {files.more && <p className="none">The list stops here: the folder holds more files.</p>}
        <p><a href={base} target="_blank" rel="noopener noreferrer">Open the pages index</a></p>
      </>}
      {files.recorded.length > 0 && <>
        <h4>Recorded pages</h4>
        <ul className="files">{files.recorded.map((page, i) => <li key={i}>{page.state !== "gone" ? fileLink(page.file) : /\.md$/.test(page.file) ? <a href={read("page", page.file)}>{page.file}</a> : <span>{page.file}</span>}<span className={page.state === "same" ? "faint" : "need"}>{{ same: "the same as recorded", changed: "changed since it was recorded", gone: "gone from the pages folder" }[page.state]} · {clock(page.at, task.at)}</span></li>)}</ul>
      </>}
      {task.artifacts.length > 0 && <>
        <h4>Recorded artifacts</h4>
        <ul className="files">{task.artifacts.map(item => (
          <li key={item.id}>
            {item.url ? <a href={item.url} target="_blank" rel="noopener noreferrer">{controlsShown(item.label)}</a> : <span>{controlsShown(item.label)}</span>}
            <span className="faint">{[item.type, item.run, clock(item.at, task.at), item.path && (item.verified ? "in the logbook · digest checked" : "in the logbook · not checked")].filter(Boolean).join(" · ")}</span>
            {item.path && <code>{controlsShown(item.path)}</code>}
          </li>
        ))}</ul>
      </>}
      {files.kept.length > 0 && <>
        <h4>Kept reports</h4>
        <ul className="files">{files.kept.map(item => (
          <li key={item.run}>
            <a href={read("report", item.run)}>{item.run} · {item.role}{item.status && ` · ${controlsShown(item.status)}`}</a>
            {item.result && <span className="detail">{controlsShown(item.result)}</span>}
            <span className="faint">{[clock(item.at, task.at), item.sha && `on ${item.sha.slice(0, 7)}`].filter(Boolean).join(" · ")}</span>
          </li>
        ))}</ul>
      </>}
      {[["Brief files", files.briefs, files.unlisted.briefs], ["Report files", files.reports, files.unlisted.reports]].map(([name, list, more]) => list.length > 0 && (
        <div key={name}>
          <h4>{name}</h4>
          <ul className="files">{list.map(item => <li key={item.name}><code>{controlsShown(item.name)}</code>{item.run && <span className="faint">{item.run}</span>}</li>)}</ul>
          {more > 0 && <p className="none">The list stops here: the logbook holds {more} more {more === 1 ? "file" : "files"} for this task.</p>}
        </div>
      ))}
    </div>
  );
}

function Log({ task, hidden }) {
  if (!task.log.length) return <p className="none">{hidden ? CANNOT_TELL : "No event recorded."}</p>;
  return (
    <>
      <ol className="log">{task.log.map((event, i) => <li key={i}><span className="t">{clock(event.at, task.at)}</span><span className="who">{event.who}</span><span>{controlsShown(event.text)}</span></li>)}</ol>
      {task.logMore > 0 && <p className="none">{task.logMore} older events are not shown.</p>}
    </>
  );
}
