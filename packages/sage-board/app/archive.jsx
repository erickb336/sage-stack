import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { PairBox, linkProject, post, useAccess } from "./actions.jsx";
import { AlertIcon } from "./icons.jsx";
import { closePanel, openPanel } from "./panel.js";
import { ago, plural } from "./time.js";

const UNDO_MS = 10_000;
let state = { busy: null, note: null };
const listeners = new Set();
const set = change => { state = { ...state, ...change }; listeners.forEach(fn => fn()); };
const useArchive = () => useSyncExternalStore(fn => { listeners.add(fn); return () => listeners.delete(fn); }, () => state);
let undoTimer;

export const askArchive = key => { set({ note: null }); openPanel("archive", key); };
const day = at => new Date(at).toLocaleDateString([], { day: "numeric", month: "short" });

const logbookNames = (labels = []) => labels.length ? `The ${labels.join(" and ")} ${labels.length === 1 ? "logbook" : "logbooks"}` : "A logbook";
const noteFromBoard = (note, shown) => {
  if (note.kind !== "partial") return note.text;
  const archived = shown?.archived ?? note.project.archived, agree = note.logbooks === 2 ? "both agree" : "every logbook agrees";
  return `${logbookNames(note.failed)} of ${note.project.name} did not save. ${archived === (note.again === "archive")
    ? `The board shows the project as ${archived ? "archived" : "restored"}. Try again so that ${agree}.`
    : `The project stays ${archived ? "archived" : "shown"} until ${agree}.`}`;
};

async function send(kind, project) {
  if (state.busy) return;
  clearTimeout(undoTimer);
  set({ busy: project.key, note: null });
  const result = await post(kind, { project: project.key }), { landed = 0, logbooks = 1, failed, pending } = result.json;
  const word = kind === "archive" ? "Archive" : "Restore";
  const note = result.ok ? { kind: kind === "archive" ? "archived" : "restored", project }
    : pending ? { kind: "pending", project, text: result.text, head: `Maybe not ${kind === "archive" ? "archived" : "restored"}.` }
    : landed ? { kind: "partial", project, again: kind, logbooks, failed, head: `${kind === "archive" ? "Archived" : "Restored"} in ${landed} of ${logbooks} logbooks.` }
    : { kind: "failed", project, again: kind, text: result.text, head: `${word} did not save.` };
  set({ busy: null, note });
  if (kind === "restore" || note.kind !== "failed") closePanel();
  if (result.ok) undoTimer = setTimeout(() => state.note === note && set({ note: null }), UNDO_MS);
}

export const RestoreHint = () => <button type="button" className="btn" onClick={() => openPanel("pair")}>Pair this browser to restore it</button>;
export function RestoreButton({ project, primary, after }) {
  const { busy } = useArchive(), writes = useAccess();
  if (writes !== "paired") return null;
  return <button type="button" className={`btn${primary ? " primary" : ""}`} disabled={!!busy} aria-label={busy === project.key ? undefined : `Restore ${project.name}`} onClick={() => { send("restore", project); after?.(); }}>{busy === project.key ? "Restoring…" : "Restore"}</button>;
}

export const Archived = ({ project }) => project.archived && <div className="btns"><p>This project is archived, so its work waits.</p><RestoreButton project={project} /></div>;

function Kept({ project }) {
  const { tasks = 0, milestones = 0, findings = 0, answers = 0 } = project.kept ?? {};
  return <p className="kept">{[plural(tasks, "task"), plural(milestones, "milestone"), plural(findings, "finding"), plural(answers, "answer")].join(" · ")}<br /><span className="hint">The logbook keeps all of it.</span></p>;
}

export function ArchivePage({ project, tasks }) {
  const { busy, note } = useArchive(), writes = useAccess(), prs = tasks.filter(task => task.project === project.key && task.pr && !task.ended).length;
  const warnings = [
    project.agents > 0 && `${plural(project.agents, "agent runs", "agents run")} now. Each finishes its current run. Then the chief starts nothing new.`,
    prs > 0 && `${plural(prs, "pull request stays", "pull requests stay")} open on GitHub. Nothing closes or merges them.`,
    project.needs > 0 && `${plural(project.needs, "question waits", "questions wait")} for you. ${project.needs === 1 ? "It waits" : "They wait"} in the archive.`,
  ].filter(Boolean);
  const failed = note?.project.key === project.key && note.again === "archive" ? note : null;
  if (writes !== "paired") return <><p>This browser cannot write to the logbook yet. Pair it here, then archive. Or ask the chief in the chat to archive {project.name}.</p><PairBox /></>;
  return <>
    <p>It moves to the archived list. The chief starts nothing in it. Restore brings it back where it was.</p>
    <Kept project={project} />
    {warnings.map(text => <p key={text} role="note">{text}</p>)}
    {busy === project.key ? <p role="status">Archiving {project.name}. Writing to its logbook.</p>
      : <div className="btns"><button type="button" className="b" onClick={() => openPanel("projects")}>Cancel</button><button type="button" className="b calm" disabled={!!busy} onClick={() => send("archive", project)}>{failed ? "Try again" : "Archive"}</button></div>}
    {failed && <p className="refused" role="alert">{failed.head && <b>{failed.head} </b>}{noteFromBoard(failed, project)}</p>}
  </>;
}

function Note({ note, shown }) {
  const { project } = note, button = useRef(null);
  useEffect(() => { button.current?.focus(); }, [note]);
  if (note.kind === "restored") return <div className="banner" role="status" tabIndex={-1} ref={button}><div><b>{project.name} is restored.</b> The chief can start work in it again, and you can answer its questions here.</div></div>;
  if (note.kind === "archived") return (
    <div className="banner" role="status"><div><b>{project.name} is archived.</b> It is in the Archived list. <button type="button" className="btn" ref={button} onClick={() => send("restore", project)}>Undo</button></div></div>
  );
  return (
    <div className={`banner ${note.kind === "pending" ? "" : "fail"}`} role="alert"><AlertIcon />
      <div>{note.head && <b>{note.head} </b>}{noteFromBoard(note, shown)}{note.again && <> <button type="button" className="btn" ref={button} onClick={() => send(note.again, project)}>Try again</button></>}</div>
    </div>
  );
}

function Banner({ project, projects, now }) {
  const writes = useAccess(), fromChat = linkProject && projects.find(item => item.key === linkProject || item.books.some(book => book.endsWith(`/${linkProject}`)))?.key === project.key;
  const since = project.archivedAt ? <>Archived on {day(project.archivedAt)}, {ago(project.archivedAt, now)}.</> : "Archived.";
  return (
    <div className="banner archived" role="status" data-archived={project.key}>
      <div>
        {fromChat ? <b>The chat that sent this link works in {project.name}, and {project.name} is archived.</b> : <b>{since}</b>}{" "}
        <span className="hint">{fromChat ? "Restore it here, or ask the chief." : `${project.agents ? `${plural(project.agents, "agent finishes its", "agents finish their")} current run, and nothing new starts.` : "Nothing runs here."} The logbook is whole. Answers and other writes wait until Restore.`}</span>
        <p className="row-btns">{writes === "paired" ? <RestoreButton project={project} primary /> : <RestoreHint />}</p>
      </div>
    </div>
  );
}

function Mixed({ project }) {
  const writes = useAccess(), { busy } = useArchive(), { archived, shown } = project.mixed, are = list => list.length > 1 ? "are" : "is";
  return (
    <div className="banner fail" role="status" data-mixed={project.key}><AlertIcon />
      <div><b>{logbookNames(archived)} of {project.name} {are(archived)} archived, and {logbookNames(shown).replace("The", "the")} {are(shown)} not.</b> The project stays shown until {archived.length + shown.length > 2 ? "every logbook agrees" : "both agree"}.
        {writes === "paired" && ["Archive", "Restore"].map(word => <span key={word}> <button type="button" className="btn" disabled={!!busy} onClick={() => send(word.toLowerCase(), project)}>{word}</button></span>)}
      </div>
    </div>
  );
}

export function ArchiveLayer({ all, current, now }) {
  const { note, busy } = useArchive();
  return <>
    {note && <Note note={note} shown={all.projects.find(item => item.key === note.project.key)} />}
    {current?.archived && <Banner project={current} projects={all.projects} now={now} />}
    {current?.mixed && !current.archived && busy !== current.key && note?.project.key !== current.key && <Mixed project={current} />}
  </>;
}
