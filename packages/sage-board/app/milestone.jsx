import { memo, useState } from "react";
import { looseLink, milestoneLink, nowLink, runLink, taskLink } from "./address.js";
import { Decide } from "./answers.jsx";
import { projectNamed } from "./projects.jsx";
import { Name, controlsShown } from "./task.jsx";
import { plural } from "./time.js";
import { DONE_MS, rowsByState } from "../../sage-core/board-page.mjs";
import { MARKS, prName } from "../../sage-core/state-words.mjs";

const DONE_SHOWN = 5;

const TaskRow = memo(function TaskRow({ row }) {
  return (
    <a className="lv-row" href={taskLink(row.key)} data-task={row.key} data-row={row.row} data-nav>
      <span className={`mk ${row.tone}`} data-m={row.mark} aria-hidden="true" />
      <span className="tt"><Name item={row} />: {controlsShown(row.says)}.</span>
      <span className="ref">{[row.id, row.pr && prName(row.pr)].filter(Boolean).join(" · ")}</span>
      {row.need && <span className="ask">{row.need}</span>}
      {row.flag && <span className="flag">{MARKS.problem} {controlsShown(row.flag)}</span>}
    </a>
  );
});

const RunRow = memo(function RunRow({ run }) {
  const { flag } = run, atWork = run.status === "running";
  return (
    <a className="lv-row ind" href={runLink(run.task.key, run.id)} data-run={run.id} data-task={run.task.key} data-nav>
      <span className={atWork ? "mk run" : "mk"} data-m={atWork ? MARKS["in progress"] : ""} aria-hidden="true" />
      <span className="tt"><Name item={run.task} /></span>
      <span className="meta">{run.task.id} · {run.role} {run.id}{flag && <> · <span className={`fl ${flag.level}`}>{flag.text}</span></>}{run.why && ` · ${run.why}`}</span>
    </a>
  );
});

function Part({ id, label, note, children }) {
  return <section className="lv-part" aria-labelledby={`lv-${id}`} data-part={id}><h2 id={`lv-${id}`}>{label} <span className="r">{note}</span></h2><div className="lv-list">{children}</div></section>;
}

function Tasks({ id, label, rows, most = Infinity }) {
  const [all, setAll] = useState(false);
  if (!rows.length) return null;
  const shown = all ? rows : rows.slice(0, most);
  return <>
    <Part id={id} label={label} note={`${rows.length}${shown.length < rows.length ? " · newest first" : ""}`}>{shown.map(row => <TaskRow key={row.key} row={row} />)}</Part>
    {shown.length < rows.length && <button type="button" className="btn lv-more" onClick={() => setAll(true)}>Show all {rows.length}</button>}
  </>;
}

function Lines({ milestone, rows }) {
  const layers = [];
  milestone.tasks.forEach((key, i) => { if (rows.has(key)) (layers[milestone.depths[i]] ??= []).push(rows.get(key)); });
  const lines = layers.filter(Boolean), label = i => i === 0 ? "First" : i === lines.length - 1 ? "Last" : "Then";
  const list = tasks => tasks.map(row => <TaskRow key={row.key} row={row} />);
  return <>
    <Part id="lines" label="Its tasks" note={`${milestone.tasks.length} · in "waits for" order`}>{lines.length > 1 ? lines.map((tasks, i) => <div className="lv-line" key={i}><span className="ln">{label(i)}</span><div>{list(tasks)}</div></div>) : list(lines[0] ?? [])}</Part>
    {lines.length > 1 && <p className="lv-fold">Each task is one line below the last task that it waits for. Tasks on one line can run side by side.</p>}
  </>;
}

const Segs = ({ milestone, rows }) => <span className="lv-segs" role="img" aria-label={`${milestone.merged} of ${milestone.total} tasks merged`}>{milestone.tasks.map(key => <i key={key} className={rows.get(key)?.tone} />)}</span>;

const REPAIR = "Ask the chief to repair the logbook.";
const unreadLine = book => book.overLimit ?? `The board cannot read the ${book.tables.join(", ")} ${book.tables.length === 1 ? "table" : "tables"} of the ${book.logbook} logbook. ${REPAIR}`;
function Unread({ project }) {
  if (!project.unread.length && !project.problem) return null;
  return <p className="lv-note bad" role="alert" data-part="failure">{project.unread.length ? project.unread.map(unreadLine).join(" ") : `${project.problem} ${REPAIR}`}</p>;
}

export function MilestonePage({ all, params, theme }) {
  const key = params.get("key"), milestone = all.milestones.find(item => item.key === key) ?? null;
  const project = milestone ? all.projects.find(item => item.key === milestone.project) : key ? null : projectNamed(all.projects, params.get("project"));
  if (!project) return <div className="lv"><h1>This milestone is not on the board</h1><p className="sub">It may have moved or been removed. <a href={nowLink()}>Go to Now</a></p></div>;
  const rows = new Map(all.tasks.map(row => [row.key, row])), recent = Date.parse(all.at) - DONE_MS;
  const own = milestone ? milestone.tasks.map(item => rows.get(item)).filter(Boolean) : all.tasks.filter(row => row.project === project.key && !row.milestone);
  const keys = new Set(own.map(row => row.key)), here = item => keys.has(item.task?.key) || milestone && item.milestone === milestone.key;
  const runs = all.agents.filter(book => book.project === project.key).flatMap(book => book.runs).filter(run => run.look && keys.has(run.task.key));
  const { needs, work, waits, done } = rowsByState(own);
  return (
    <div className="lv" data-level="milestone">
      {milestone ? <>
        <h1><Name item={milestone} /> <span className="id">{milestone.id}</span></h1>
        <p className="lede">{milestone.says.charAt(0).toUpperCase()}{milestone.says.slice(1)}. {milestone.need ? <span className="ask">{controlsShown(milestone.need)}</span> : "Nothing needs you."}</p>
        <p className="sub">Goal: {milestone.goal ? controlsShown(milestone.goal.replace(/[^.?!]$/, "$&.")) : "the logbook keeps no goal for this milestone."} Done when each task that is not abandoned is merged or concluded.</p>
        <Segs milestone={milestone} rows={rows} />
      </> : <><h1>No milestone</h1><p className="sub">The tasks of {project.name} that are in no milestone.</p></>}
      <Unread project={project} />
      {all.needs.filter(here).map(need => <Decide key={need.key} need={need} archived={project.archived} now={all.at} theme={theme} task={need.task} />)}
      {all.answered.filter(here).map(item => <Decide key={item.key} answered={item} now={all.at} theme={theme} task={item.task} />)}
      {runs.length > 0 && <Part id="work" label="At work" note={`${plural(runs.length, "run")} with a flag`}>{runs.map(run => <RunRow key={run.id} run={run} />)}</Part>}
      {milestone ? <Lines milestone={milestone} rows={rows} /> : <>
        <Tasks id="needs" label="Needs you" rows={needs} />
        <Tasks id="now" label="At work" rows={work} />
        <Tasks id="waits" label="Waits" rows={waits} />
        <Tasks id="done" label="Done in the last 7 days" rows={done.filter(row => Date.parse(row.doneAt) > recent)} most={DONE_SHOWN} />
      </>}
    </div>
  );
}

export function crumbParts(all, page) {
  const { path, params } = page, key = params.get("key"), task = ["task", "run"].includes(path) ? all.tasks.find(row => row.key === key) : null;
  const need = path === "question" ? all.needs.find(item => item.key === key) : null, milestone = path === "milestone" ? all.milestones.find(item => item.key === key) : task?.milestone;
  const project = task || need || milestone?.project ? all.projects.find(item => item.key === (task ?? need ?? milestone).project) : path === "milestone" ? projectNamed(all.projects, params.get("project")) : null;
  return [["Now", nowLink(page.project)], project && [project.name, nowLink(project.key)],
    path === "question" ? ["Question"] : milestone ? [milestone.name, milestoneLink(milestone.key)] : project && ["No milestone", looseLink(project.key)],
    task && [task.name, taskLink(task.key)], path === "run" && [params.get("run") || "Run"]].filter(Boolean);
}
