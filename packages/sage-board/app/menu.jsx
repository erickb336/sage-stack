import { useEffect, useRef, useState } from "react";
import { PairBox, StopBoard, useAccess } from "./actions.jsx";
import { ArchivePage, RestoreButton, askArchive } from "./archive.jsx";
import { listLink } from "./address.js";
import { Dialog } from "./dialog.jsx";
import { Icon } from "./icons.jsx";
import { Jump } from "./jump.jsx";
import { KeyList } from "./keys.jsx";
import { BLOCKED, TELLS, turnNotify, useNotifyChoice } from "./notify.js";
import { closePanel, openPanel, usePanel } from "./panel.js";
import { Marked } from "./projects.jsx";
import { atLeast, clock, plural } from "./time.js";
import { unseen } from "../../sage-core/board-page.mjs";
import { WHAT_IS_THIS } from "../../sage-core/state-words.mjs";

const Item = ({ to, label, children }) => <button type="button" className="mi" onClick={() => openPanel(to)}><span>{label}{children && <small>{children}</small>}</span><span aria-hidden="true">›</span></button>;

function Menu({ all, theme, flip }) {
  const paired = useAccess() === "paired", archived = all?.projects.filter(project => project.archived).length, tells = useNotifyChoice();
  return <div className="mlist">
    <button type="button" className="mi" onClick={flip}><span>Light or dark</span><span className="mono">{theme}</span></button>
    {tells && <button type="button" className="mi" onClick={() => turnNotify(tells === "off")}><span>Tell me when a question comes<small>{tells === "blocked" ? BLOCKED : TELLS}</small></span><span className="mono">{tells}</span></button>}
    {all && <Item to="projects" label="Projects">{plural(all.projects.length - archived, "project")}{archived > 0 && `, ${archived} archived`}</Item>}
    <Item to="keys" label="Keys" />
    <Item to="pair" label="This browser">{paired ? "Paired. You can answer here." : "Only reads. Pair it to answer here."}</Item>
    {all && <Item to="about" label="About this board" />}
    <Item to="stop" label="Stop the board">The chiefs and their agents keep working</Item>
  </div>;
}

function Projects({ all, page, path, view }) {
  const [find, setFind] = useState(""), words = find.trim().toLowerCase(), paired = useAccess() === "paired";
  const own = new Map(page.projects.map(item => [item.key, item])), asks = project => project.archived ? project.needs : own.get(project.key).questions, found = all.projects.filter(project => project.name.toLowerCase().includes(words));
  const row = project => (
    <li key={project.key}>
      <a className="mi" href={listLink(path, project.key, view)} onClick={closePanel} data-project={project.key}><span><Marked {...own.get(project.key) ?? { name: project.name }} /><small className={asks(project) ? "am" : undefined}>{asks(project) ? plural(asks(project), "question") : unseen([project]) ? "" : plural(project.open, "open task")}</small></span></a>
      {project.archived ? <RestoreButton project={project} /> : <button type="button" className="lnk" aria-label={`Archive ${project.name}`} onClick={() => askArchive(project.key)}>Archive</button>}
    </li>
  );
  const live = [...own.keys()].flatMap(key => found.filter(project => project.key === key)), archived = found.filter(project => project.archived);
  return <>
    <input type="search" value={find} onChange={event => setFind(event.target.value)} placeholder="Find a project" aria-label="Find a project" />
    <ul className="mlist">{!words && <li><a className="mi" href={listLink(path, null, view)} onClick={closePanel}>All projects</a></li>}{live.map(row)}</ul>
    {!found.length && <p className="muted">No project matches.</p>}
    {archived.length > 0 && <><h3>Archived</h3><ul className="mlist">{archived.map(row)}</ul>{!paired && <p className="muted">Pair this browser to restore a project.</p>}</>}
  </>;
}

function About({ all, now }) {
  const [book] = all.agents;
  return <>
    <p>{WHAT_IS_THIS}</p>
    <dl className="kv">
      <div><dt>Reads</dt><dd>The records that the chiefs keep on this Mac. It asks no other site.</dd></div>
      <div><dt>Last read</dt><dd>{clock(all.at, now)}</dd></div>
      {book && <div><dt>Agent places</dt><dd>{atLeast(book.mac, unseen(all.projects, "runs"))} of {book.limit} in use on this Mac</dd></div>}
      {all.disk >= 0 && <div><dt>Space</dt><dd>{all.disk} MB in {plural(all.projects.length, "project")}</dd></div>}
    </dl>
  </>;
}

const PAGES = {
  menu: ["Menu", Menu],
  projects: ["Projects", Projects],
  keys: ["Keys", KeyList],
  pair: ["This browser", PairBox],
  about: ["About this board", About],
  stop: ["Stop the board?", () => <StopBoard keep={closePanel} />],
  archive: ["Archive", ArchivePage],
};

const NEEDS_READ = ["projects", "about", "archive"], WAITS = "The board reads your projects.", GONE = "This project is not on the board now.";

function MenuPage({ name, projectKey, all, ...rest }) {
  const heading = useRef(null), access = useAccess(), project = all?.projects.find(item => item.key === projectKey), [title, Page] = PAGES[name];
  useEffect(() => { heading.current.focus(); }, [name, access]);
  return (
    <Dialog label="panel-h" onClose={closePanel}>
      <div className="panel-top">{name === "menu" ? <span /> : <button type="button" className="b" onClick={() => openPanel("menu")}>‹ Menu</button>}<button type="button" className="icb" aria-label="Close" onClick={closePanel}><Icon name="close" /></button></div>
      <div className="panel-in"><h2 id="panel-h" ref={heading} tabIndex={-1}>{title}{name === "archive" && project && ` ${project.name}?`}</h2>{(name === "archive" ? project : all) || !NEEDS_READ.includes(name) ? <Page all={all} project={project} tasks={all?.tasks} {...rest} /> : <p className="muted">{all ? GONE : WAITS}</p>}</div>
    </Dialog>
  );
}

export function Panel(props) {
  const open = usePanel();
  useEffect(() => { addEventListener("hashchange", closePanel); return () => removeEventListener("hashchange", closePanel); }, []);
  return open && (open.name === "jump" ? props.all && <Jump all={props.all} facts={props.facts} page={props.page} /> : <MenuPage name={open.name} projectKey={open.key} {...props} />);
}
