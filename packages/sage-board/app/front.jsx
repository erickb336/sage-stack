import { memo, useState } from "react";
import { CopyCommand, PairBox, PairNote, UndoButton, chiefLabel, markSeen, useAccess, useSeen } from "./actions.jsx";
import { ago, plural } from "./overview.jsx";
import { Answer, ListPart, MERGE_NEXT, Unread, clock, projectLink } from "./levels.jsx";
import { controlsShown, milestoneLevelLink, questionLink, taskLink } from "./task.jsx";
import { COLUMN_WORDS, MARKS, WHAT_IS_THIS, chiefName } from "../../sage-core/state-words.mjs";

const TONE = { question: "need", problem: "fail", behind: "fail", moving: "run" };
const ROW = [["problem", "fail"], ["needs you", "need"], ["in progress", "run"], ["not started", ""]];
const KEY_LINE = [[MARKS["needs you"], "needs you"], [MARKS["in progress"], "moves"], [MARKS.problem, "problem"], [MARKS["not started"], "quiet"]];
const STAGES = [...new Set(Object.values(COLUMN_WORDS))].join(" → ");
const FOLDED = ["quiet", "older"];
const rankOf = row => row.problem ? 0 : row.needs.length ? 1 : row.moves ? 2 : 3;
const counted = ({ word, count }) => plural(count, word);

function needLink(need) {
  if (!need) return null;
  if (need.gate) return questionLink(need.key);
  return need.task ? taskLink(need.task.key) : need.milestone ? milestoneLevelLink(need.milestone) : null;
}

function CopyButton({ label, text, open }) {
  const [copied, setCopied] = useState(null);
  const copy = () => Promise.resolve().then(() => navigator.clipboard.writeText(text)).then(() => setCopied(true), () => setCopied(false));
  return <>
    <button type="button" className="btn primary" onClick={copy} title={text} data-open={open ? "" : undefined}>{copied ? "Copied" : label}</button>
    {copied === false && <p className="refused" role="alert">This browser did not let the board copy. The text: {text}</p>}
  </>;
}

const answerable = need => !!need?.gate && need.options?.length > 0 && !need.design;
function Action({ head, all, asked, done, setDone, archived }) {
  const writes = useAccess(), { action } = head, need = action?.key ? all?.needs.find(item => item.key === action.key) : null;
  if (answerable(asked)) return <Answer key={asked.key} need={asked} writes={writes} archived={archived} />;
  if (!action) return null;
  const go = href => href && <div className="lv-acts"><a className="btn primary" href={href} data-open>{action.label}</a></div>;
  if (action.kind === "open") return go(needLink(need));
  if (action.kind === "open-design") return go(need?.task ? taskLink(need.task.key) : needLink(need));
  if (action.kind === "open-project") return go(projectLink(action.key));
  if (action.kind === "copy") return head.rung === "start" ? <CopyCommand text={action.text} /> : <div className="lv-acts"><CopyButton label={action.label} text={action.text} open={!head.open} />{head.open && <a className="lv-open" href={taskLink(head.open.key)} data-open>{controlsShown(head.open.label)}</a>}</div>;
  if (action.kind === "done") return <div className="lv-acts"><button type="button" className="btn primary" aria-expanded={done} onClick={() => setDone(!done)}>{action.label}</button></div>;
  const names = new Map(all.projects.map(project => [project.key, project.name]));
  return (
    <details className="lv-saw">
      <summary className="btn" data-open>{action.label}</summary>
      <Unread projects={all.projects.filter(project => !project.archived)} names={names} />
      {all.problems.length > 0 && <ul>{all.problems.map(problem => <li key={problem}>{controlsShown(problem)}</li>)}</ul>}
    </details>
  );
}

function Answered({ all }) {
  const archived = new Set(all.projects.filter(project => project.archived).map(project => project.key));
  return all.answered.filter(item => !archived.has(item.project)).map(item => (
    <p className="lv-ok" key={item.key} data-answered={item.key} role="status">
      <span>{MARKS.done} You chose <b>{item.answer}</b> for {controlsShown(item.task.name)}. It waits for {chiefLabel(all.chiefs, item.logbook, item.owner)} to pick it up.</span> <UndoButton logbook={item.logbook} gate={item.gateId} />
    </p>
  ));
}

const jumpToDone = () => { const part = document.querySelector("main [data-part=done]"); part?.scrollIntoView({ block: "start" }); part?.querySelector("[data-nav]")?.focus({ preventScroll: true }); };

export function Headline({ head, all, now, project = null }) {
  const [done, setDone] = useState(false), need = head.rung === "question" ? head.key : null, needs = need || head.rung === "problem";
  const asked = need ? all?.needs.find(item => item.key === need) : null;
  const more = [head.more, head.at && `Asked ${ago(head.at, now)}.`].filter(Boolean).join(" ");
  const [then, ...rest] = head.then?.split(": ") ?? [];
  const Say = project ? "h2" : "h1";
  return <>
    {all && !project && <Answered all={all} />}
    <section className={`lv-head ${TONE[head.rung] ?? "calm"}`} data-part={needs ? "needs" : "headline"} data-rung={head.rung} aria-labelledby="lv-say">
      <div className="lv-hd" data-nav={needs ? "" : undefined} data-need={need ?? undefined} data-design={head.action?.kind === "open-design" ? "" : undefined} tabIndex={needs ? -1 : undefined}>
        <p className="lbl2"><span className="m" aria-hidden="true">{head.mark}</span>{head.label}</p>
        <Say id="lv-say" className="lv-say">{controlsShown(head.say)}</Say>
        {more && <p className="ctx">{controlsShown(more)}</p>}
        {MERGE_NEXT[asked?.kind] && <p className="ctx lv-next">{MERGE_NEXT[asked.kind]}</p>}
        {all ? <Action head={head} all={all} asked={asked} done={project ? undefined : done} setDone={project ? jumpToDone : setDone} archived={!!project && !!all.projects.find(item => item.key === project)?.archived} /> : <i className="skel w4 btn-skel" />}
        {head.steps && <ol className="lv-steps">{head.steps.map(step => <li key={step.title}><b>{step.title}</b><span>{step.text}</span></li>)}</ol>}
        {then && <p className="lv-then"><span>{then}:</span> {controlsShown(rest.join(": "))}</p>}
      </div>
    </section>
    {answerable(asked) && <PairBox id="lv-pair" />}
    {done && !project && <ListPart id="done" label="Done in the last 7 days" keys={all.levels.all.done} rows={new Map(all.tasks.map(row => [row.key, row]))} names={new Map(all.projects.map(project => [project.key, project.name]))} byProject all />}
  </>;
}

const Chiefs = ({ row, now }) => (
  <small className="lv-chiefs">
    {row.chiefs.map(chief => <span key={chief.key} className={`ch ${chief.mark}`}>{chiefName(null, chief.provider) || "Chief"} · {chief.mark}{chief.quietSince && ` ${ago(chief.quietSince, now)}`}</span>)}
    {row.folded > 0 && <span className="ch ended">{row.chiefs.length ? "and " : ""}{row.folded} ended</span>}
    {!row.chiefs.length && !row.folded && <span className="ch unknown">no chief</span>}
  </small>
);

function Moves({ row, unread, milestone, now }) {
  if (unread) return <span><b className="bad">Not read</b><small>{controlsShown(unread)}</small></span>;
  const stopped = row.stopped > 0 && <small className="bad">{plural(row.stopped, "agent")} stopped</small>;
  const { halt } = row;
  if (!row.moves && halt) return <span><b className="bad">{controlsShown(halt.name)}: {halt.failed ? "failed" : "stopped"}{halt.column && ` in ${halt.column}`}</b><small>{halt.failed && halt.at ? `ended ${clock(halt.at, now)}` : "no report"}</small>{row.stopped > 1 && stopped}</span>;
  if (!row.moves) return <span><span className="faint">Nothing moves.</span><small>{row.lastActivity ? `last work ${ago(row.lastActivity, now)}` : "no work recorded"}</small></span>;
  const { name, column, agents } = row.moves;
  return (
    <span>
      {controlsShown(name)}{column && <>: <b>{column}</b></>}, {plural(agents, "agent")}{row.more > 0 && ` and ${plural(row.more, "more task")}`}
      <small>{milestone ? <><span className="lv-bar" aria-hidden="true"><i style={{ width: `${Math.round(100 * milestone.merged / Math.max(1, milestone.total))}%` }} /></span>{milestone.merged} of {milestone.total} tasks merged</> : "no milestone"}</small>
      {stopped}
    </span>
  );
}

const ProjectRow = memo(function ProjectRow({ row, unread, milestone, now }) {
  const [mark, tone] = ROW[rankOf(row)];
  return (
    <a className="lv-prow" href={projectLink(row.key)} data-project-row={row.key} data-nav>
      <span className="pn"><span className={`mk ${tone}`} data-m={MARKS[mark]} aria-hidden="true" /><b title={row.name}>{controlsShown(row.name)}</b><Chiefs row={row} now={now} /></span>
      <span className="mv"><span className="cap">Moves</span><Moves row={row} unread={unread} milestone={milestone} now={now} /></span>
      <span><span className="cap">Needs you</span>{row.needs.length ? <span><b className="need">{row.needs.map(counted).join(", ")}</b>{unread && <small className="bad">maybe more</small>}</span> : unread ? <b className="bad">unknown</b> : <span className="faint">nothing</span>}</span>
      <span><span className="cap">Done</span>{unread && !row.done.count ? <b className="bad">unknown</b> : row.done.count ? <span><span className="ok">{row.done.count} done</span><small>last: {controlsShown(row.done.last.name)}</small></span> : <span className="faint">none</span>}</span>
      <span className="chev" aria-hidden="true">›</span>
    </a>
  );
});

const HEAD = <div className="lv-th" aria-hidden="true"><span>Projects</span><span>Moves now</span><span>Needs you</span><span>Done · 7 days</span><span /></div>;
function ProjectTable({ all, now, behind }) {
  const projects = new Map(all.projects.map(project => [project.key, project])), tasks = new Map(all.tasks.map(task => [task.key, task]));
  const rows = [...all.projectRows].sort((a, b) => rankOf(a) - rankOf(b)), archived = all.projects.filter(project => project.archived);
  const folded = rows.filter(row => rankOf(row) === 3 && FOLDED.includes(projects.get(row.key)?.list));
  const unreadOf = key => { const project = projects.get(key); return project?.unread?.length ? project.problem ?? "the board cannot read its logbook" : null; };
  const milestoneOf = row => { const key = row.moves && tasks.get(row.moves.key)?.milestone?.key; return key ? all.milestones.find(item => item.key === key) : null; };
  const line = row => <ProjectRow key={row.key} row={row} unread={unreadOf(row.key)} milestone={milestoneOf(row)} now={now} />;
  return (
    <section className={`lv-table${behind ? " old" : ""}`} aria-label="Projects" data-part="projects">
      {behind && rows.length > 0 && <p className="lv-stale">{behind} These rows show the board's last read.</p>}
      {rows.length > 0 && HEAD}
      {rows.filter(row => !folded.includes(row)).map(line)}
      {folded.length > 0 && <details className="lv-fold-rows"><summary>{plural(folded.length, "quiet project")}</summary>{folded.map(line)}</details>}
      {archived.length > 0 && <details className="lv-fold-rows"><summary>{plural(archived.length, "archived project")}</summary>
        {archived.map(project => <a key={project.key} className="lv-row" href={projectLink(project.key)} data-project={project.key}><span className="mk" aria-hidden="true" /><span className="tt">{controlsShown(project.name)}</span><span className="chev" aria-hidden="true">›</span></a>)}</details>}
    </section>
  );
}

function Seen({ all, now }) {
  const previous = useSeen(), since = previous && Date.parse(previous);
  if (!since) return null;
  const done = all.levels.all.done.filter(key => Date.parse(all.tasks.find(task => task.key === key)?.doneAt) > since).length;
  return <p className="lv-seen">Done since you looked at {clock(previous, now)}: {plural(done, "task")} <button type="button" className="btn" onClick={markSeen}>Mark seen</button></p>;
}

const SKELETON = [0, 1, 2];
export function Front({ all, head, now }) {
  return (
    <div className="lv lv-front" data-level="all">
      <p className="lv-what"><b>What is this?</b> {WHAT_IS_THIS}</p>
      <PairNote />
      <Headline head={head} all={all} now={now} />
      {all?.projects.length > 0 && <ProjectTable all={all} now={now} behind={head.rung === "behind" ? head.say : null} />}
      {!all && <section className="lv-table" aria-busy="true">{HEAD}{SKELETON.map(i => <p className="lv-prow" key={i}><i className="skel w4" /><i className="skel" /><i className="skel w4" /><i className="skel w4" /></p>)}</section>}
      {all?.projects.length > 0 && <>
        <Seen all={all} now={now} />
        <p className="lv-key">{KEY_LINE.map(([mark, word]) => <span key={word}>{mark} {word}</span>)}<span>Each task goes {STAGES}</span></p>
      </>}
    </div>
  );
}
