import { CopyCommand, CopyRequest, useAccess } from "./actions.jsx";
import { listLink, milestoneLink, nowLink, taskLink } from "./address.js";
import { Ask, ChiefStopped, Due, SentLine, Unsent, hasPick, subjectOf, unsentOf, useNeedsLink } from "./answers.jsx";
import { openPanel } from "./panel.js";
import { Got, useSeenFrom } from "./results.jsx";
import { controlsShown, inWords } from "./task.jsx";
import { ago, atLeast, plural } from "./time.js";
import { Timeline, useAxis } from "./timeline.jsx";
import { Asked, Timed } from "./use-model.js";
import { stoppedFor, unseen } from "../../sage-core/board-page.mjs";
import { CANNOT_TELL, FINISH_FROM, START_PHRASE, UP_NEXT, andOf, finishWords, isDesign, prName, questionText, rangeOf, rangeWords } from "../../sage-core/state-words.mjs";

const ROWS = 8, PROJECTS = 4, LATEST = 3, SOON = 2;

function shownRows(rows) {
  const still = rows.filter(row => row.kind === "still"), rest = rows.filter(row => row.kind !== "still");
  const first = rest.slice(0, still.length ? ROWS - 1 : ROWS);
  return [...first, ...still.slice(0, ROWS - first.length)];
}

function Work({ page, shown, project }) {
  const { rows, moving, still, next, done } = page, noRuns = unseen(shown, "runs"), axis = useAxis(false);
  const counts = [[UP_NEXT, atLeast(next, unseen(shown))], ["Done today", atLeast(done.length, unseen(shown, "decisions")), "gd"]];
  if (still) counts.unshift(["No agent", atLeast(still, noRuns)]);
  return (
    <section className="nc work" aria-labelledby="work-h" data-part="work">
      <div className="nh"><h2 id="work-h">Your work now</h2><a className="pill" href={listLink("work", project)}>{rows.length > ROWS ? `all ${rows.length}` : "all work"}</a></div>
      {rows.length ? <Timeline cards={shownRows(rows)} axis={axis} /> : <p className="muted">{unseen(shown) ? CANNOT_TELL : project ? "Nothing moves in this project." : "Nothing moves."}</p>}
      <dl className="counts"><div><dt>Tasks moving</dt><dd className="big">{atLeast(moving, noRuns)}</dd></div>{counts.map(([label, count, tone]) => <div key={label}><dt>{label}</dt><dd className={tone}>{count}</dd></div>)}</dl>
    </section>
  );
}

const Big = ({ finish }) => { const [[low, unit], [high, last]] = rangeOf(finish); return <>{low}{unit !== last && <small> {unit} </small>}–{high} <small>{last}</small></>; };
const NO_RANGE = [["problem", "has a problem", "have a problem"], ["asks", "waits for you", "wait for you"], ["sent", "has your answer", "have your answer"], ["none", "has no estimate yet", "have no estimate yet"], ["longer", "takes longer than usual", "take longer than usual"], ["held", "is on hold", "are on hold"], ["merges", "merges by itself", "merge by themselves"], ["checks", "waits for its last checks", "wait for their last checks"], ["review", "waits for review", "wait for review"], ["refused", "has a problem to fix", "have a problem to fix"], ["offered", "waits for another chat", "wait for another chat"], ["still", "waits for an agent", "wait for an agent"]];
const whyNoRange = ({ task, kind, question, finish }) => kind === "asks" && !question ? "sent" : kind === "moves" ? finish ? "longer" : "none" : kind === "rests" ? task.act.case : kind === "still" && task.state === "held" ? "held" : kind;
function noRangeWords(rows) {
  const parts = [];
  for (const [why, one, many] of NO_RANGE) { const count = rows.filter(row => whyNoRange(row) === why).length; if (count) parts.push(`${parts.length ? count : plural(count, "task")} ${count === 1 ? one : many}`); }
  return andOf(parts);
}
function Next({ page: { rows, soon: [first, ...others], moving }, shown, project }) {
  const last = rows.map(row => row.task.lastActivity).filter(Boolean).sort().at(-1), blind = unseen(shown, "runs") || rows.some(row => row.finish?.unknown);
  return (
    <section className="nc next" aria-labelledby="next-h" data-part="next">
      <h2 id="next-h">Next to finish</h2>
      {first ? <>
        <a href={taskLink(first.task.key)} data-task={first.task.key} data-nav><span className="big" title={FINISH_FROM} aria-hidden="true"><Big finish={first.finish} /></span><span className="sr">{finishWords(first.finish)}: </span><span className="muted">{controlsShown(first.task.name)}, {first.more ?? `now in ${first.step.toLowerCase()}`}</span></a>
        {others.slice(0, SOON).map(({ task, finish, more }) => <a key={task.key} className="hp" href={taskLink(task.key)} data-task={task.key} data-nav><span>{controlsShown(task.name)}</span><span className="muted">{rangeWords(finish)}</span>{more && <span className="muted">{more}</span>}</a>)}
      </> : blind ? <p className="muted">{CANNOT_TELL}</p>
        : !rows.length ? <><p className="stand">No likely finish yet.</p><p className="muted">It shows when an agent starts.</p></>
        : <><p className="stand">{moving ? "No likely finish yet." : "No agent works now."}</p><p className="muted">{!moving && "So no task has a likely finish. "}{noRangeWords(rows)}.{!moving && last && <> The last activity was <Timed>{now => ago(last, now)}</Timed>.</>}</p><a className="lnk" href={listLink("work", project, "list")}>See these tasks</a></>}
    </section>
  );
}

export function Waits({ all, item: { need, name }, task, pick }) {
  const pr = task?.pr && !need.gate && (task.prUrl ? <a href={task.prUrl} target="_blank" rel="noopener noreferrer">{prName(task.pr)}</a> : prName(task.pr));
  return <p className="muted">{need.kind === "merge" ? inWords([need.question, ...need.more].join(" ")) : `${subjectOf(all, need) || controlsShown(name)} waits for this.`}{pr && <> Its pull request is {pr}.</>}{pick && " The first answer is the chief's pick."}</p>;
}

const Pill = ({ count, at }) => (count > 1 || at) && <span className="pill">{count > 1 && `1 of ${count}`}{count > 1 && at && " · "}{at && <Asked at={at} />}</span>;

function Question({ item, all, count, rows }) {
  const { need } = item, task = need.task && rows.get(need.task.key), paired = useAccess() === "paired", text = questionText(need, item.task);
  return <div data-nav tabIndex={-1}>
    <div className="nh"><h2 className="am">Needs you</h2><Pill count={count} at={need.askedAt} /></div>
    <p className="q">{controlsShown(text)}</p>
    <Waits all={all} item={item} task={task} pick={paired && need.gate && !isDesign(need) && hasPick(need)} />
    <Due need={need} />
    <ChiefStopped need={need} all={all} />
    <Ask need={need} task={task} all={all} />
  </div>;
}

function Problem({ problem, count, rows }) {
  const { say, more, copy, next, about, wait, count: tasks, key } = problem, link = useNeedsLink();
  return <>
    <div className="nh"><h2 className="rd">A problem</h2><Pill count={count} /></div>
    <p className="q">{controlsShown(say)}</p>
    {more && <p>{controlsShown(more)}{wait && ` ${controlsShown(wait)}`}</p>}
    {next && <p className="muted">{controlsShown(next)}</p>}
    <div className="btns">{copy && <CopyRequest text={copy} />}{tasks && <a className="lnk" href={link({ q: key })}>See the {tasks === 1 ? "task" : `${tasks} tasks`}</a>}{about && (rows.has(about) ? <a className="lnk" href={taskLink(about)}>Open the task</a> : <a className="lnk" href={milestoneLink(about)}>Open the milestone</a>)}</div>
  </>;
}

const GO_ON = "No agent works on the started tasks. Go on with them, or tell me what stops them.";
export const isStill = ({ questions, problems, answered, blind, moving, still }) => !questions.length && !problems.length && !answered && !blind && !moving && still > 0;
export function Calm({ page, project }) {
  const { moving, still, blind, rows, answered } = page, waiting = page.projects.filter(item => item.still);
  if (isStill(page)) return <>
    <p className="q">Nothing moves.</p>
    <p>No agent works on your {plural(still, "started task")}, and no question waits for you.</p>
    <p className="muted">Paste the request in {waiting.length === 1 ? `the chat of the chief of ${controlsShown(waiting[0].name)}` : "the chat of each chief"}.</p>
    <div className="btns"><CopyRequest text={GO_ON} /><a className="lnk" href={listLink("work", project, "list")}>See the {still === 1 ? "task" : `${still} tasks`}</a></div>
  </>;
  return <>
    <p className="q">{blind ? "Nothing that the board can read needs you." : "Nothing needs you."}</p>
    {!blind && !answered && <p className="muted">{moving ? `${plural(moving, "task moves on its", "tasks move on their")} own.` : rows.length ? `${plural(rows.length, "started task")}: ${noRangeWords(rows)}.` : "Nothing is started."}</p>}
  </>;
}

function Hero({ page, all, rows, project }) {
  const { questions, problems } = page, sent = all.answered.filter(item => !project || item.project === project);
  const kind = questions.length ? "need" : problems.length || isStill(page) ? "bad" : "calm", stop = questions.length && stoppedFor(all, questions[0].need), also = kind === "need" && problems.find(item => item.key !== stop?.key);
  return (
    <section className={`nc hero ${kind}`} tabIndex={-1} data-home="" aria-label={kind === "bad" ? "A problem" : "Needs you"} data-part="needs">
      {kind === "need" ? <Question key={questions[0].need.key} item={questions[0]} all={all} count={questions.length} rows={rows} />
        : problems.length ? <Problem problem={problems[0]} count={problems.length} rows={rows} /> : <>{kind === "calm" && <h2>Needs you</h2>}<Calm page={page} project={project} /></>}
      <Unsent all={all} answers={unsentOf(all, questions.slice(0, 1).map(({ key }) => key))} />
      {sent.map(item => <SentLine key={item.key} item={item} all={all} />)}
      {also && <p className="rd then">Also: {controlsShown(also.say)}</p>}
    </section>
  );
}

function Projects({ projects, all }) {
  const many = projects.length > PROJECTS, shown = projects.slice(0, PROJECTS);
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

function GotToday({ page: { done, projects }, all, shown, project, now }) {
  const seen = useSeenFrom(done), names = new Map(project ? [] : projects.map(item => [item.key, item.name]));
  return (
    <section className="nc got" aria-labelledby="got-h" data-part="got">
      <div className="nh"><h2 id="got-h">What you got today</h2><a className="pill" href={listLink("results", project)}>all results</a></div>
      {done.length ? <Got tasks={done.slice(0, LATEST)} all={all} names={names} seen={seen} now={now} /> : <p className="muted">{unseen(shown, "decisions") ? CANNOT_TELL : "Nothing yet today."}</p>}
    </section>
  );
}

export function Now({ page, all, rows, project, now }) {
  const shown = all.projects.filter(item => project ? item.key === project : !item.archived);
  return <div className="nowpage"><Hero page={page} all={all} rows={rows} project={project} /><Work page={page} shown={shown} project={project} /><Next page={page} shown={shown} project={project} /><Projects projects={page.projects} all={all} /><GotToday page={page} all={all} shown={shown} project={project} now={now} /></div>;
}

export function Start({ archived, bar }) {
  return <>
    <section className="nc" aria-labelledby="start-h" data-part="start">
      <h2 id="start-h">Start</h2>
      <p className="q">{archived ? "Every project is archived. Restore one, or start a new one in a chat." : "No project yet. Start one in a chat."}</p>
      {archived && <div className="btns"><button type="button" className="b" onClick={() => openPanel("projects")}>See the archived projects</button></div>}
      <ol className="start">
        <li><b>Send this as the whole message</b><p className="muted">In Claude Code or Codex, in your project's folder.</p><CopyCommand text={START_PHRASE} /></li>
        <li><b>Ask for a change in your words</b><p className="muted">“Add a share button to a list.”</p></li>
        <li><b>Come back here</b><p className="muted">Your task shows in a few seconds. A question for you comes first.</p></li>
      </ol>
    </section>
    {!archived && <div className="examples">{(bar === "now" ? ["work", "needs"] : [bar]).map(name => <Example key={name} name={name} />)}</div>}
  </>;
}

const EXAMPLES = {
  work: { title: "Your work now", tasks: [
    { task: { name: "Shared lists" }, kind: "asks", step: "Plan", text: "waits for you", bars: [["Plan", 155, 140], ["Lead", 155, null], ["Wait", 140, null]] },
    { task: { name: "Faster search" }, kind: "moves", step: "Review", text: "15 to 45 min left", finish: { low: 15, high: 45 }, bars: [["Plan", 95, 80], ["Build", 80, 35], ["Review", 35, null], ["Lead", 95, null]] },
    { task: { name: "Search filters" }, kind: "moves", step: "Build", text: "45 min to 2.5 h left", finish: { low: 45, high: 150 }, bars: [["Plan", 45, 30], ["Build", 30, null], ["Lead", 45, null]] },
  ] },
  needs: { title: "Needs you", text: "Can a viewer copy a shared list into their own lists?", more: "When a task needs a decision, it asks you here. You answer with one click." },
  agents: { title: "Agents at work", rows: [["Faster search", "Builder, 18 min"], ["Price labels", "Code reviewer, 6 min"]] },
  results: { title: "What you got today", rows: [["Order emails", "Buyers get one email for each order."], ["Dark mode", "The app follows the setting of the phone."]] },
};
function Example({ name }) {
  const { title, tasks, rows = [], text, more } = EXAMPLES[name], axis = useAxis(false), ago = minutes => minutes && Math.round(Date.now() / 60_000) - minutes;
  return (
    <section className="nc" aria-labelledby={`ex-${name}`} data-example={name}>
      <div className="nh"><h2 id={`ex-${name}`} className={text && "am"}>{title}</h2><span className="ex">EXAMPLE</span></div>
      {tasks && <Timeline axis={axis} cards={tasks.map(card => ({ ...card, bars: card.bars.map(([mark, from, to]) => [mark, ago(from), ago(to)]) }))} />}
      {rows.length > 0 && <div className="nrows">{rows.map(([task, says, tone = "muted"]) => <div className="nrow" key={task}><b>{task}</b><span className={tone}>{says}</span></div>)}</div>}
      {text && <><p className="q">{text}</p><p className="muted">{more}</p></>}
    </section>
  );
}

export const Lines = ({ count }) => Array.from({ length: count }, (_, i) => <i className="sk" key={i} />);
export const Loading = () => (
  <div role="status"><span className="sr">The board reads your projects. This takes a few seconds.</span>
    <div className="nowpage" aria-hidden="true">
      <section className="nc hero calm"><h2>Needs you</h2><p className="q muted">The board reads your projects.</p><p className="muted">This takes a few seconds.</p></section>
      <section className="nc work"><h2>Your work now</h2><Lines count={8} /></section>
      <section className="nc"><h2>Next to finish</h2><Lines count={3} /></section>
      <section className="nc"><h2>Projects</h2><Lines count={3} /></section>
      <section className="nc got"><h2>What you got today</h2><Lines count={2} /></section>
    </div>
  </div>
);
