import { memo, useRef } from "react";
import { CopyButton, CopyCommand, PairLine, useAccess, useSeen } from "./actions.jsx";
import { listLink, milestoneLink, nowLink, questionLink, taskLink } from "./address.js";
import { AnswerButtons, SentLine, hasPick } from "./answers.jsx";
import { openPanel } from "./panel.js";
import { controlsShown } from "./task.jsx";
import { ago, atLeast, clock, plural } from "./time.js";
import { unseen } from "../../sage-core/board-page.mjs";
import { CANNOT_TELL, START_PHRASE, isDesign, prName, questionText } from "../../sage-core/state-words.mjs";

const ROWS = 8, PROJECTS = 4, GOT = 3;
const TONE = { asks: "am", problem: "rd" };

const Row = memo(function Row({ taskKey, name, kind, text, step }) {
  return <a className="nrow" href={taskLink(taskKey)} data-task={taskKey} data-nav><b>{controlsShown(name)}</b><span className={TONE[kind] ?? "muted"}>{text}</span><span className="sr">, now in {step}</span></a>;
});

function shownRows(rows) {
  const still = rows.filter(row => row.kind === "still"), rest = rows.filter(row => row.kind !== "still");
  const first = rest.slice(0, still.length ? ROWS - 1 : ROWS);
  return [...first, ...still.slice(0, ROWS - first.length)];
}

function Work({ page, shown, project }) {
  const { rows, moving, still, next, done } = page, noRuns = unseen(shown, "runs");
  const counts = [["Not started", atLeast(next, unseen(shown))], ["Done today", atLeast(done.length, unseen(shown, "decisions")), "gd"]];
  if (still) counts.unshift(["No agent", atLeast(still, noRuns)]);
  return (
    <section className="nc work" aria-labelledby="work-h" data-part="work">
      <div className="nh"><h2 id="work-h">Your work now</h2><a className="pill" href={listLink("tasks", project)}>{rows.length > ROWS ? `all ${rows.length}` : "all work"}</a></div>
      <div className="nrows">{rows.length ? shownRows(rows).map(row => <Row key={row.key} taskKey={row.key} name={row.name} kind={row.kind} text={row.text} step={row.step} />) : <p className="muted">{unseen(shown) ? CANNOT_TELL : project ? "Nothing moves in this project." : "Nothing moves."}</p>}</div>
      <dl className="counts"><div><dt>Tasks moving</dt><dd className="big">{atLeast(moving, noRuns)}</dd></div>{counts.map(([label, count, tone]) => <div key={label}><dt>{label}</dt><dd className={tone}>{count}</dd></div>)}</dl>
    </section>
  );
}

const MERGE = { merge: "Merge it in the chief's chat", "merge-check": "Merge it in the chief's chat. The chief runs the merge check first" };
function Asked({ item, task, onSent }) {
  const { need } = item, writes = useAccess(), full = need.gate && <a className="lnk" href={questionLink(need.key)}>{writes === "paired" ? "See the costs first" : "Read the full question"}</a>;
  if (MERGE[need.kind]) return <div className="btns"><b>{MERGE[need.kind]}</b><a className="lnk" href={taskLink(task.key)}>See the checks first</a></div>;
  if (need.gate && isDesign(need)) return <div className="btns"><a className="b first" href={task ? taskLink(task.key) : questionLink(need.key)} data-key="1">Open the design to answer</a></div>;
  if (!need.gate) return <div className="btns">{(task || need.milestone) && <a className="b" href={task ? taskLink(task.key) : milestoneLink(need.milestone)}>Open the {task ? "task" : "milestone"}</a>}</div>;
  if (!need.options?.length) return <div className="btns">{full}</div>;
  return writes === "paired" ? <AnswerButtons key={need.key} need={need} onSent={onSent}>{full}</AnswerButtons> : <><PairLine />{full}</>;
}

function Question({ item, count, rows, now, onSent }) {
  const { need } = item, task = need.task && rows.get(need.task.key), paired = useAccess() === "paired", text = questionText(need, item.task);
  return <>
    <div className="nh"><h2 className="am">Needs you</h2><span className="pill">{[`1 of ${count}`, need.askedAt && `asked ${ago(need.askedAt, now)}`].filter(Boolean).join(" · ")}</span></div>
    <p className="q">{controlsShown(text)}</p>
    <p className="muted">{task && <>{controlsShown(task.name)} waits for this.{task.pr && MERGE[need.kind] && <> Its pull request is {task.prUrl ? <a href={task.prUrl} target="_blank" rel="noopener noreferrer">{prName(task.pr)}</a> : prName(task.pr)}.</>}</>}{paired && need.gate && !isDesign(need) && hasPick(need) && " The first answer is the chief's pick."}</p>
    <Asked item={item} task={task} onSent={onSent} />
  </>;
}

function Problem({ problem, count }) {
  const { say, more, copy } = problem, task = problem.task?.key ?? problem.need?.task?.key, milestone = problem.need?.milestone;
  return <>
    <div className="nh"><h2 className="rd">A problem</h2><span className="pill">1 of {count}</span></div>
    <p className="q">{controlsShown(say)}</p>
    {more && <p className="muted">{controlsShown(more)}</p>}
    <div className="btns">{copy && <CopyButton text={copy} className="b calm">Copy a request for the chief</CopyButton>}{task ? <a className="lnk" href={taskLink(task)}>Open the task</a> : milestone && <a className="lnk" href={milestoneLink(milestone)}>Open the milestone</a>}</div>
  </>;
}

const GO_ON = "No agent works now. Go on with the started tasks, or tell me what stops them.";
function Calm({ moving, still }) {
  return <>
    <h2>Needs you</h2>
    <p className="q">Nothing needs you.</p>
    {moving || !still ? <p className="muted">{moving ? `${plural(moving, "task moves on its", "tasks move on their")} own.` : "Nothing is started."}</p> : <>
      <p className="muted">But nothing moves: no agent works on your {plural(still, "started task")}.</p>
      <div className="btns"><CopyButton text={GO_ON} className="b calm">Copy a request for the chief</CopyButton></div>
    </>}
  </>;
}

export function Hero({ page, all, rows, project, now }) {
  const box = useRef(null), { questions, problems } = page, last = all.answered.filter(item => !project || item.project === project).at(-1);
  const kind = questions.length ? "need" : problems.length ? "bad" : "calm";
  return (
    <section className={`nc hero ${kind}`} ref={box} tabIndex={-1} aria-label={kind === "bad" ? "A problem" : "Needs you"} data-part="needs">
      {kind === "need" ? <Question key={questions[0].need.key} item={questions[0]} count={questions.length} rows={rows} now={now} onSent={() => box.current.focus({ preventScroll: true })} />
        : kind === "bad" ? <Problem problem={problems[0]} count={problems.length} /> : <Calm moving={page.moving} still={page.still} />}
      {last && <SentLine key={last.key} item={last} />}
      {kind === "need" && problems.length > 0 && <p className="rd then">Also: {controlsShown(problems[0].say)}</p>}
    </section>
  );
}

const weight = project => project.questions * 100 + project.problem * 50 + project.moving;
function Projects({ projects, all }) {
  const many = projects.length > PROJECTS, shown = many ? [...projects].sort((a, b) => weight(b) - weight(a)).slice(0, PROJECTS) : projects;
  return (
    <section className="nc" aria-labelledby="projects-h" data-part="projects">
      <h2 id="projects-h">Projects</h2>
      <ul className="plist">{shown.map(project => (
        <li key={project.key}><a href={nowLink(project.key)} data-project={project.key}>
          <span><b>{controlsShown(project.name)}</b><span className="muted">{[project.moving && `${project.moving} moving`, project.still && `${project.still} with no agent`, !unseen(all.projects.filter(item => item.key === project.key), "decisions") && `${project.done} done today`].filter(Boolean).join(", ")}</span></span>
          {project.questions > 0 ? <span className="am">{plural(project.questions, "question")}</span> : project.problem && <span className="rd">a problem</span>}
        </a></li>
      ))}</ul>
      {many && <button type="button" className="lnk" onClick={() => openPanel("projects")}>All {projects.length} projects</button>}
    </section>
  );
}

function Got({ page, all, shown: scope, project, now }) {
  const seen = useSeen(), texts = new Map(all.got.map(item => [item.key, item.text])), names = new Map(page.projects.map(item => [item.key, item.name]));
  const shown = page.done.slice(0, GOT), fresh = seen === null ? 0 : page.done.filter(task => Date.parse(task.doneAt) > Date.parse(seen)).length;
  const row = task => (
    <li key={task.key}><a href={taskLink(task.key)} data-task={task.key} data-nav><b>{controlsShown(task.name)}</b><time dateTime={task.doneAt}>{clock(task.doneAt, now)}</time>
      <p>{[!project && names.get(task.project), controlsShown(texts.get(task.key))].filter(Boolean).join(" · ")}</p></a></li>
  );
  return (
    <section className="nc got" aria-labelledby="got-h" data-part="got">
      <div className="nh"><h2 id="got-h">What you got today</h2><a className="pill" href={listLink("stats", project)}>all results</a></div>
      {shown.length ? <ul>{shown.slice(0, fresh).map(row)}{fresh > 0 && fresh < shown.length && <li className="seen">you looked here at {clock(seen, now)}</li>}{shown.slice(fresh).map(row)}</ul> : <p className="muted">{unseen(scope, "decisions") ? CANNOT_TELL : "Nothing yet today."}</p>}
    </section>
  );
}

export function Now({ page, all, rows, project, now }) {
  const shown = all.projects.filter(item => project ? item.key === project : !item.archived);
  return <div className="nowpage"><Work page={page} shown={shown} project={project} /><Hero page={page} all={all} rows={rows} project={project} now={now} /><Projects projects={page.projects} all={all} /><Got page={page} all={all} shown={shown} project={project} now={now} /></div>;
}

export function Start({ archived }) {
  return (
    <section className="nc" aria-labelledby="start-h" data-part="start">
      <h2 id="start-h">Start</h2>
      <p className="q">{archived ? "Every project is archived. Restore one, or start a new one in a chat." : "No project yet. Start one in a chat."}</p>
      {archived && <button type="button" className="b" onClick={() => openPanel("projects")}>See the archived projects</button>}
      <ol className="start">
        <li><span aria-hidden="true">1</span><b>Send this as the whole message</b><p className="muted">In Claude Code or Codex, in your project's folder.</p><CopyCommand text={START_PHRASE} /></li>
        <li><span aria-hidden="true">2</span><b>Ask for a change in your words</b><p className="muted">“Add a share button to a list.”</p></li>
        <li><span aria-hidden="true">3</span><b>Come back here</b><p className="muted">Your task shows in a few seconds. A question for you comes first.</p></li>
      </ol>
    </section>
  );
}

const EXAMPLES = [["Shared lists", "waits for you", "am"], ["Faster search", "in Build", "muted"], ["Price labels", "in Review", "muted"]];
export const Examples = () => (
  <div className="examples">
    <section className="nc" aria-labelledby="ex-work"><div className="nh"><h2 id="ex-work">Your work now</h2><span className="ex">EXAMPLE</span></div>
      <div className="nrows">{EXAMPLES.map(([name, text, tone]) => <div className="nrow" key={name}><b>{name}</b><span className={tone}>{text}</span></div>)}</div></section>
    <section className="nc" aria-labelledby="ex-needs"><div className="nh"><h2 id="ex-needs" className="am">Needs you</h2><span className="ex">EXAMPLE</span></div>
      <p className="q">Can a viewer copy a shared list into their own lists?</p><p className="muted">When a task needs a decision, it asks you here. You answer with one click.</p></section>
  </div>
);

const Lines = ({ count }) => Array.from({ length: count }, (_, i) => <i className="sk" key={i} />);
export const Loading = () => (
  <div role="status"><span className="sr">The board reads your projects. This takes a few seconds.</span>
    <div className="nowpage" aria-hidden="true">
      <section className="nc work"><h2>Your work now</h2><Lines count={8} /></section>
      <section className="nc hero calm"><h2>Needs you</h2><p className="q muted">The board reads your projects.</p><p className="muted">This takes a few seconds.</p></section>
      <section className="nc"><h2>Projects</h2><Lines count={3} /></section>
      <section className="nc got"><h2>What you got today</h2><Lines count={2} /></section>
    </div>
  </div>
);
