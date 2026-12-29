import { useMemo } from "react";
import { CopyCommand, CopyRequest } from "./actions.jsx";
import { listLink, nowLink, taskLink, workLink } from "./address.js";
import { Ask, ChiefStopped, Due, SentLine, Unsent, subjectOf, unsentOf, useNeedsLink } from "./answers.jsx";
import { BLOCKED, TELLS, turnNotify, useNotifyChoice } from "./notify.js";
import { openPanel } from "./panel.js";
import { Got } from "./results.jsx";
import { useSeen } from "./seen.js";
import { controlsShown, inWords } from "./task.jsx";
import { ago, atLeast, clock, lookedAt, plural } from "./time.js";
import { Timeline, useAxis } from "./timeline.jsx";
import { Asked, Timed } from "./use-model.js";
import { sinceOf, unseen } from "../../sage-core/board-page.mjs";
import { CANNOT_TELL, FINISH_FROM, START_PHRASE, prName, questionText, rangeWords } from "../../sage-core/state-words.mjs";

const ROWS = 8, PROJECTS = 6, LATEST = 3, LONG_QUESTION = 60;

function Estimates({ moves }) {
  const known = moves.filter(card => card.finish?.high), [first] = known, last = known.reduce((a, b) => b.finish.high > a.finish.high ? b : a, first), none = moves.length - known.length;
  if (!first) return <p className="muted">No likely finish yet.</p>;
  return <>
    <p className="firstdone">Next done: {controlsShown(first.task.name)}, in <span title={FINISH_FROM}>{rangeWords(first.finish)}</span></p>
    <p className="muted">{known.length > 1 && <>The last with an estimate: {controlsShown(last.task.name)}, by {clock(last.finish.by, new Date())}. </>}{none > 0 && `${plural(none, "task has", "tasks have")} no estimate.`}</p>
  </>;
}

export const COUNTS = {
  __proto__: null,
  moves: [["moves"], "task moves", "tasks move"],
  asks: [["asks"], "task waits for you", "tasks wait for you"],
  still: [["still", "problem"], "task stands still", "tasks stand still"],
  started: [["rests", "unseen"], "more task is started", "more tasks are started"],
};
const countLink = (name, project) => workLink({ view: "list", project, q: name });
function Work({ page, shown, project, names }) {
  const { rows } = page, axis = useAxis(false), blind = unseen(shown, "runs");
  const of = name => rows.filter(card => COUNTS[name][0].includes(card.kind)), moves = of("moves"), still = of("still");
  const rest = Object.keys(COUNTS).map(name => [name, of(name).length]).filter(([name, count]) => count > (name === "moves" ? ROWS : 0));
  return (
    <section className="nc work" aria-labelledby="work-h" data-part="work">
      <div className="nh"><h2 id="work-h">Your work now{" "}{(moves.length > 0 || !blind && !rows.some(card => card.task.agents)) && <span className="count">{moves.length ? plural(moves.length, "task moves", "tasks move", blind) : "no task moves"}</span>}</h2><a className="lnk" href={listLink("work", project)}>See all on Work</a></div>
      {moves.length ? <><Estimates moves={moves} /><Timeline cards={moves.slice(0, ROWS)} axis={axis} names={names} /></>
        : isStill(page) ? <div className="rowsof">{still.slice(0, ROWS).map(({ task, quiet }) => <a key={task.key} className="qrow" href={taskLink(task.key)} data-task={task.key} data-nav><b>{controlsShown(task.name)}</b><span>{[names.get(task.project), quiet ?? "no agent"].filter(Boolean).map(controlsShown).join(" · ")}</span></a>)}</div>
        : (blind || !rest.length) && <p className="muted">{blind ? CANNOT_TELL : "Nothing is started."}</p>}
      {!isStill(page) && rest.length > 0 && <p className="rest">{rest.map(([name, count]) => <a key={name} href={countLink(name, project)}>{name === "moves" ? `See all ${count} tasks that move` : plural(count, ...COUNTS[name].slice(1))}</a>)}</p>}
    </section>
  );
}

function Since({ page, all, shown, project, names, now }) {
  const seen = useSeen(), link = useNeedsLink(), { done, questions, stopped } = sinceOf(page, seen ?? new Date(now).setHours(0, 0, 0, 0)), latest = page.done.slice(0, LATEST), results = listLink("results", project), noEnds = unseen(shown, "decisions");
  const counts = [[done.length, "task done", "tasks done", results, noEnds], [questions.length, "new question", "new questions", link({ q: questions[0]?.key }), unseen(shown, "gates")], [stopped.length, "project stopped", "projects stopped", link({ q: stopped[0]?.key }), false, "rd"]].filter(([count]) => count);
  return (
    <section className="nc got" aria-labelledby="since-h" data-part="since">
      <h2 id="since-h">{seen === null ? "Today" : <Timed>{now => `Since you looked, ${lookedAt(seen, now)}`}</Timed>}</h2>
      {counts.length ? <p className="sum">{counts.map(([count, one, many, href, some, tone]) => <a key={one} className={tone} href={href}><b>{atLeast(count, some)}</b> {count === 1 && !some ? one : many}</a>)}</p>
        : <p className="muted">{unseen(shown, "decisions", "gates") ? CANNOT_TELL : `${seen === null ? "Nothing yet today." : "Nothing new."}${latest.length === LATEST ? " These were the last three." : ""}`}</p>}
      {latest.length > 0 && <Got tasks={latest} all={all} names={names} now={now} />}
      <a className="lnk more" href={results}>{done.length > LATEST ? `See all ${atLeast(done.length, noEnds)}` : "See all results"}</a>
    </section>
  );
}

export function Waits({ all, item: { need, name }, task }) {
  const pr = task?.pr && !need.gate && (task.prUrl ? <a href={task.prUrl} target="_blank" rel="noopener noreferrer">{prName(task.pr)}</a> : prName(task.pr));
  return <p className="muted">{need.kind === "merge" ? inWords([need.question, ...need.more].join(" ")) : `${subjectOf(all, need) || controlsShown(name)} waits for this.`}{pr && <> Its pull request is {pr}.</>}</p>;
}

function Question({ item, all, rows, names }) {
  const { need } = item, task = need.task && rows.get(need.task.key), text = controlsShown(questionText(need, item.task));
  return <div data-nav tabIndex={-1}>
    <p className={text.length > LONG_QUESTION ? "q two" : "q"}>{text}</p>
    <p className="muted">{[names.get(item.project), subjectOf(all, need)].filter(Boolean).join(" · ")}{need.askedAt && <> · <Asked at={need.askedAt} /></>}</p>
    {!need.gate && <Waits all={all} item={item} task={task} />}
    <Due need={need} />
    <ChiefStopped need={need} all={all} />
    <Ask need={need} task={task} all={all} />
  </div>;
}

function Needs({ page, all, rows, project, names }) {
  const { questions: [first, ...others], problems } = page, link = useNeedsLink(), sent = all.answered.filter(item => !project || item.project === project), unsent = unsentOf(all, first ? [first.key] : []), still = isStill(page);
  if (!first && problems.length && !sent.length && !unsent.length) return null;
  return (
    <section className={`nc hero ${first ? "need" : still ? "bad" : "calm"}`} tabIndex={-1} data-home="" aria-label="Needs you" data-part="needs">
      {!still && <h2 className={first && "am"}>Needs you{" "}{first && <span className="count">{plural(others.length + 1, "question")}</span>}</h2>}
      {sent.map(item => <SentLine key={item.key} item={item} all={all} />)}
      <Unsent all={all} answers={unsent} />
      {first ? <Question key={first.need.key} item={first} all={all} rows={rows} names={names} /> : !problems.length && <Calm page={page} project={project} />}
      {others.length > 0 && <div className="rowsof">{others.map(({ key, need, task, project }) => <a key={key} className="qrow" href={link({ q: key })} data-nav><b>{controlsShown(questionText(need, task))}</b><span>{controlsShown(names.get(project))}{names.has(project) && " · "}{need.due ? <i className="am">{inWords(need.due)}</i> : need.askedAt && <Timed>{now => ago(need.askedAt, now)}</Timed>}</span></a>)}</div>}
    </section>
  );
}

function Problems({ problems: [first, ...others], names }) {
  const link = useNeedsLink(), more = others.length - LATEST;
  return (
    <section className="nc hero bad" tabIndex={-1} data-home="" aria-label="Problems" data-part="problems">
      <h2 className="rd">{controlsShown(first.say)}</h2>
      {first.more && <p>{controlsShown([first.more, first.wait].filter(Boolean).join(" "))}</p>}
      {first.copy && <p className="muted">{controlsShown(first.next ?? "Paste the request in the chief's chat.")}</p>}
      <div className="btns">{first.copy && <CopyRequest text={first.copy} shows />}<a className={first.copy ? "lnk" : "b calm"} href={link({ q: first.key })}>{first.count ? `See the ${first.count === 1 ? "task" : `${first.count} tasks`}` : "See what to do"}</a></div>
      {others.length > 0 && <div className="rowsof">{others.slice(0, LATEST).map(({ key, say, short, project }) => <a key={key} className="qrow" href={link({ q: key })} data-nav><b>{controlsShown(short ?? say)}</b><span>{controlsShown(names.get(project))}</span></a>)}</div>}
      {more > 0 && <a className="lnk more" href={link({ q: others[LATEST].key })}>See {plural(more, "more problem")}</a>}
    </section>
  );
}

function TellMe() {
  const choice = useNotifyChoice();
  return choice === "off" ? <div className="btns"><button type="button" className="b" onClick={() => turnNotify(true)}>Tell me when a question comes</button></div>
    : choice && <p className="muted" role="status">{choice === "on" ? TELLS : BLOCKED}</p>;
}

const GO_ON = "No agent works on any started task. Go on with the work, or tell me what stops it.";
export const isStill = ({ questions, problems, answered, blind, moving, still }) => !questions.length && !problems.length && !answered && !blind && !moving && still > 0;
export function Calm({ page, project }) {
  const { moving, still, blind, answered } = page, waiting = page.projects.filter(item => item.still);
  if (isStill(page)) return <>
    <p className="q">Nothing moves.</p>
    <p>No agent works on your {still === 1 ? "started task" : `${still} started tasks`}, and no question waits for you.</p>
    <p className="muted">Paste the request in {waiting.length === 1 ? `the chat of the chief of ${controlsShown(waiting[0].name)}` : "the chat of each chief"}.</p>
    <p className="req">{GO_ON}</p>
    <div className="btns"><CopyRequest text={GO_ON} /><a className="lnk" href={countLink("still", project)}>See the {still === 1 ? "task" : `${still} tasks`}</a></div>
  </>;
  return <>
    <p className="q">{blind ? "Nothing that the board can read needs you." : "Nothing needs you."}</p>
    {!blind && !answered && <p className="muted">{moving ? `${plural(moving, "task moves by itself", "tasks move by themselves")}.` : still ? `${plural(still, "task has", "tasks have")} no agent.` : "No task moves now."}</p>}
    <TellMe />
  </>;
}

function Projects({ projects, all }) {
  return (
    <section className="nc" aria-labelledby="projects-h" data-part="projects">
      <h2 id="projects-h">Projects</h2>
      <ul className="plist">{projects.slice(0, PROJECTS).map(({ key, name, questions, problem, moving, still, done }) => (
        <li key={key}><a href={nowLink(key)} data-project={key}>
          <b>{controlsShown(name)}</b>
          <span className="muted">{[[moving, "moves", "move"], [still, "with no agent"], [!unseen(all.projects.filter(item => item.key === key), "decisions") && done, "done today"]].filter(([count]) => count).map(([count, one, many = one], i) => i ? `${count} ${one}` : plural(count, `task ${one}`, `tasks ${many}`)).join(", ")}</span>
          {questions > 0 ? <span className="am">{plural(questions, "question")}</span> : problem && <span className="rd">{controlsShown(problem)}</span>}
        </a></li>
      ))}</ul>
      {projects.length > PROJECTS && <button type="button" className="lnk more" onClick={() => openPanel("projects")}>All {projects.length} projects</button>}
    </section>
  );
}

const NO_NAMES = new Map();
export function Now({ page, all, rows, project, now }) {
  const shown = all.projects.filter(item => project ? item.key === project : !item.archived), many = page.projects.length > 1 && !project, names = useMemo(() => many ? new Map(all.projects.map(item => [item.key, item.name])) : NO_NAMES, [many, all.projects]);
  return <div className="nowpage">
    <div><Needs page={page} all={all} rows={rows} project={project} names={names} />{page.problems.length > 0 && <Problems problems={page.problems} names={names} />}{many && <Projects projects={page.projects} all={all} />}</div>
    <div><Since page={page} all={all} shown={shown} project={project} names={names} now={now} /><Work page={page} shown={shown} project={project} names={names} /></div>
  </div>;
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
    { task: { name: "Search filters" }, kind: "moves", step: "Build", text: "45 min to 2 h 30 left", finish: { low: 45, high: 150 }, bars: [["Plan", 45, 30], ["Build", 30, null], ["Lead", 45, null]] },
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
      <div><section className="nc hero calm"><h2>Needs you</h2><p className="q muted">The board reads your projects.</p><p className="muted">This takes a few seconds.</p></section></div>
      <div><section className="nc got"><h2>Since you looked</h2><Lines count={3} /></section><section className="nc work"><h2>Your work now</h2><Lines count={6} /></section></div>
    </div>
  </div>
);
