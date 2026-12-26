import { Fragment, useEffect, useRef, useState } from "react";
import { otherCounts, span, stateText, tokens } from "./agent.jsx";
import { CopyButton } from "./actions.jsx";
import { filesLink, milestoneLink, openedMilestone, runLink, taskLink } from "./address.js";
import { SentLine, Unsent } from "./answers.jsx";
import { RestoreButton } from "./archive.jsx";
import { Dialog } from "./dialog.jsx";
import { Icon } from "./icons.jsx";
import { neighbours } from "./keys.jsx";
import { Asked } from "./now.jsx";
import { chiefName, controlsShown, useTask } from "./task.jsx";
import { ago, clock, plural } from "./time.js";
import { StepBars, barLook, checksText, doneText, says } from "./work.jsx";
import { unseen } from "../../sage-core/board-page.mjs";
import { AGENT_WORD, CANNOT_TELL, NO_AGENT, UNKNOWN, UP_NEXT, cap, goOnRequest, prName, problemWords, questionText } from "../../sage-core/state-words.mjs";

const BARS = 24, TASKS = 30;
const Section = ({ label, children }) => <section><h3 className="lab">{label}</h3>{children}</section>;

function Frame({ open, crumb, name, side, children }) {
  const heading = useRef(null), top = useRef(null), stepped = useRef(false), [[previous, next], setNeighbours] = useState([]);
  useEffect(() => { top.current.parentElement.scrollTop = 0; if (!stepped.current) heading.current.focus(); stepped.current = false; }, [open]);
  useEffect(() => { const found = neighbours(open); if (found[0] !== previous || found[1] !== next) setNeighbours(found); });
  const step = (key, label, icon) => <button type="button" className="icb" aria-label={label} disabled={!key} onClick={() => { stepped.current = true; side.swap(key); }}><Icon name={icon} /></button>;
  return <>
    <div className="panel-top" ref={top}><p className="side-of">{crumb}</p><span className="sr" role="status">{name}</span><span className="side-steps">{(previous || next) && <>{step(previous, "Previous task", "up")}{step(next, "Next task", "down")}</>}<button type="button" className="icb" aria-label="Close" onClick={side.close}><Icon name="close" /></button></span></div>
    <div className="panel-in side" key={open}><h2 id="side-h" ref={heading} tabIndex={-1}>{controlsShown(name)}</h2>{children(() => heading.current.focus({ preventScroll: true }))}</div>
  </>;
}

function Answers({ all, facts, mine, archived, now, onSent }) {
  const questions = facts.asking.filter(({ need }) => mine(need));
  return <>
    {questions.map(item => <div className="askbox" key={item.need.key} data-need={item.need.key} data-nav>
      <p className="askq">{controlsShown(questionText(item.need, item.task))}</p>
      {item.need.askedAt && <p className="muted">asked {ago(item.need.askedAt, now)}</p>}
      <Asked item={item} archived={archived} onSent={onSent} />
    </div>)}
    {all.answered.filter(mine).map(item => <SentLine key={item.key} item={item} />)}
    <Unsent answers={all.unsent.filter(({ need }) => mine(need))} />
  </>;
}

function Problems({ problems }) {
  return problems.map(problem => <div className="askbox bad" key={problem.run?.id ?? problem.need?.key ?? problem.kind}>
    <p className="askq">{controlsShown(problem.say)}</p>
    {problem.more && <p className="muted">{controlsShown(problem.more)}</p>}
    {problem.next && <p><b>{problem.next}</b></p>}
    {problem.copy && <CopyButton text={problem.copy} className="b">Copy a request for the chief</CopyButton>}
  </div>);
}

const Archived = ({ project }) => project.archived && <div className="btns"><p>This project is archived, so its work waits.</p><RestoreButton project={project} /></div>;

const RunLine = ({ run, now }) => (
  <li><a className="hp" href={runLink(run.task.key, run.id)} data-run={run.id}>
    <span>{cap(AGENT_WORD[run.role] ?? run.role)}</span><span className="lab">{run.status === "queued" ? stateText(run) : run.ended ? clock(run.ended, now) : span(Date.parse(now) - Date.parse(run.started))}</span>
    {run.status !== "queued" && run.look && <span className={run.flag?.level === "red" ? "rd" : "am"}>{controlsShown([stateText(run), run.why].filter(Boolean).join(". "))}</span>}
  </a></li>
);

function AtWork({ card, all, projectName, blind, now }) {
  const { task, quiet, kind, problem } = card, runs = all.agents.flatMap(book => book.runs).filter(run => run.task.key === task.key && (["running", "queued"].includes(run.status) || run.look && !problem));
  const still = kind === "still" && !runs.some(run => run.status === "queued");
  if (!runs.length && !blind && !still) return null;
  return <Section label="At work now">
    {blind ? <p>{CANNOT_TELL}</p> : still && <p>{cap(NO_AGENT)}.{quiet && ` The ${quiet.replace("activity", "activity was")}.`}</p>}
    {runs.length > 0 && <ul>{runs.map(run => <RunLine key={run.id} run={run} now={now} />)}</ul>}
    {!blind && still && <CopyButton text={goOnRequest({ project: projectName, task, quiet })} className="b">Copy a request for the chief</CopyButton>}
  </Section>;
}

const listed = text => text.split(/\r?\n(?=\s*[-*+] )|\r?\n\s*\r?\n/).filter(item => item.trim()).map(item => item.replace(/^\s*[-*+] /, "").replace(/\s*\n\s*/g, " "));
const Text = ({ text }) => listed(text).map((line, i) => <p key={i}>{controlsShown(line)}</p>);
function Purpose({ detail, blind }) {
  const { brief, title, request } = detail;
  return <Section label="What it is for">
    {brief.goal ? <Text text={brief.goal} /> : <p>{controlsShown(title)}</p>}
    {!brief.goal && <p className="muted">{blind && brief.state === "none" ? CANNOT_TELL : controlsShown(brief.why ?? `The brief of ${brief.run} names no goal.`)}</p>}
    {brief.criteria?.length > 0 && <ul className="crit">{brief.criteria.map((line, i) => <li key={i} className={line.by ? "met" : undefined} title={line.by ? `Checked by ${line.by}` : undefined}>{controlsShown(line.text)}<span className="sr">{line.by ? ", checked" : ", not checked yet"}</span></li>)}</ul>}
    {request && <details><summary>What you asked for</summary><Text text={request} /></details>}
  </Section>;
}

function Around({ card, facts, detail }) {
  const { task } = card, before = task.waitsFor.map(wait => ({ ...wait, card: facts.byKey.get(wait.key) })), after = task.ended ? [] : facts.cards.filter(other => !other.task.ended && other.task.waitsFor.some(wait => wait.key === task.key));
  const line = (key, text, right) => <li key={text + key}><a className="hp" href={taskLink(key)}><span>{text}</span>{right && <span className="lab">{right}</span>}</a></li>;
  if (!before.length && !after.length && !detail.conflicts.length) return null;
  return <Section label="Before and after it">
    <ul>
      {before.map(({ key, id, card: other }) => other ? line(key, `${card.step === UP_NEXT && !card.end ? "Starts" : "Comes"} after ${controlsShown(other.task.name)}`, stepText(other)) : <li key={key} className="hp">Starts after {id}, which is not on the board</li>)}
      {after.map(({ task: other }) => line(other.key, `${controlsShown(other.name)} waits for it`))}
    </ul>
    {detail.conflicts.map(({ key, id, paths }) => <div key={key}>
      <a className="hp" href={taskLink(key)}><span>{controlsShown(facts.byKey.get(key)?.task.name ?? id)} changes the same {paths.length > 1 ? `${paths.length} files` : "file"}</span></a>
      <ul className="paths">{paths.slice(0, 20).map(path => <li key={path}>{controlsShown(path)}</li>)}{paths.length > 20 && <li>and {paths.length - 20} more</li>}</ul>
    </div>)}
    {detail.conflicts.length > 0 && <p className="muted">Only a note: the second one to merge may need one more step.</p>}
  </Section>;
}

function Decided({ decisions, now }) {
  const answered = decisions.filter(item => !item.waits);
  return answered.length > 0 && <details><summary>Your answers</summary><ul>{answered.map(({ id, question, answer, pending, at }) => <li key={id}>
    <p>{controlsShown(question)}</p><p className="muted">{answer ?? pending ? `You answered: ${controlsShown(answer ?? pending)}` : "Not answered"} · {clock(at, now)}</p>
  </li>)}</ul></details>;
}

const hours = ms => span(ms).replace(/ 0 min$/, "");
function Cost({ cost, brief, blind }) {
  if (!blind && !cost.runs) return null;
  const of = (limit, show) => limit ? ` of ${show(limit)}` : "", { budget } = brief;
  return <details><summary>Cost</summary>{blind ? <p>{CANNOT_TELL}</p> : <dl className="kv">
    <div><dt>Agent time</dt><dd>{cost.timed ? `${hours(cost.ms)}${of(budget?.ms, hours)}` : UNKNOWN}</dd></div>
    <div><dt>Tokens</dt><dd>{cost.counted ? `${tokens(cost.weighted)}${of(budget?.tokens, tokens)}, weighted` : "not measured"}{otherCounts(cost) && <span className="muted"><br />{otherCounts(cost)}</span>}</dd></div>
    <div><dt>Agents</dt><dd>{cost.runs}</dd></div>
  </dl>}</details>;
}

const GOT = { pr: "its pull request", report: "the lead's report" };
function Change({ detail: { change } }) {
  return change !== undefined && <Section label="What changed for you">{change ? <><Text text={change.text} /><p className="muted">From {GOT[change.from] ?? GOT.report}.</p></> : <p>The logbook keeps no text of this change.</p>}</Section>;
}

function Late({ card, facts, all, hidden, now }) {
  const { data: detail, problem } = useTask(card.task.key, all.at);
  if (!detail) return problem ? <p className="muted" role="alert">The board cannot read the rest of this task now. {["gone", "read"].includes(problem) ? "It tries again when the logbook changes." : problem}</p>
    : <Section label="What it is for"><i className="sk" /><i className="sk" /></Section>;
  return <>
    {problem && <p className="muted" role="status">The board could not refresh this task. It shows what it read last.</p>}
    <Change detail={detail} />
    <Purpose detail={detail} blind={hidden("runs")} />
    <Around card={card} facts={facts} detail={detail} />
    <div className="folds"><Decided decisions={detail.decisions} now={now} /><Cost cost={detail.cost} brief={detail.brief} blind={hidden("runs")} /><a className="fold" href={filesLink(card.task.key)}>Files and history<span aria-hidden="true">›</span></a></div>
    <Facts task={detail} />
  </>;
}

function Facts({ task }) {
  const pr = task.pr && (task.prUrl ? <a href={task.prUrl} target="_blank" rel="noopener noreferrer">{prName(task.pr)} on GitHub ↗</a> : prName(task.pr)), checks = task.pr && checksText(task);
  const parts = [`Task ${task.id}`, pr, checks, task.priority, task.kind, task.risk && `risk: ${task.risk}`, chiefName(task.chief)].filter(Boolean);
  return <p className="lab side-facts">{parts.map((part, i) => <Fragment key={i}> <span>{part}{i < parts.length - 1 && " ·"}</span></Fragment>)}</p>;
}

const stepText = ({ end, step }) => end ?? (step === UP_NEXT ? "not started" : step);
function saying({ task, end, text }, sent) {
  if (sent) return "Your answer is sent. The chief goes on when it picks it up.";
  return `${cap(controlsShown(end && !task.moved ? text : task.says))}.${task.merge ? ` ${controlsShown(task.merge)}` : ""}`;
}

function TaskPanel({ card, facts, all, side, now }) {
  const { task } = card, project = all.projects.find(item => item.key === task.project), hidden = (...tables) => unseen([project], ...tables), mine = item => item.task?.key === task.key;
  const problems = facts.problems.filter(item => (item.task ?? item.need?.task)?.key === task.key).map(item => ({ ...item, ...problemWords(item, { clock: facts.clock }) }));
  const marks = { done: " ✓", now: " · now", failed: " · failed" };
  return (
    <Frame open={task.key} side={side} name={task.name} crumb={<>{controlsShown(project.name)}{task.milestone && <> › <a href={milestoneLink(task.milestone.key)}>{controlsShown(task.milestone.name)}</a></>}</>}>{focus => <>
      <p>{saying(card, all.answered.some(mine))}</p>
      {task.moved && <a className="lnk" href={taskLink(task.moved)}>Open the live task</a>}
      {(!card.end || card.end === "done") && <StepBars task={task} step={card.step} look={barLook(card)}>{name => <>{name}{task.parts?.filter(([step]) => step === name).map(([, part, mark]) => <small key={part}>{part}{marks[mark]}</small>)}</>}</StepBars>}
      <Answers all={all} facts={facts} mine={mine} archived={project.archived} now={now} onSent={focus} />
      <Problems problems={problems} />
      <Archived project={project} />
      {!project.archived && <AtWork card={card} all={all} projectName={project.name} blind={!task.ended && hidden("runs")} now={now} />}
      <Late card={card} facts={facts} all={all} hidden={hidden} now={now} />
    </>}</Frame>
  );
}

function MilestonePanel({ milestone, facts, all, side, now }) {
  const [every, setEvery] = useState(false), { need, key } = milestone, progress = facts.progress(key), { own, total } = progress, project = all.projects.find(item => item.key === milestone.project), mine = item => item.milestone === key;
  const problems = need ? [{ need, ...problemWords({ kind: "need", need, text: need.more[0], name: project.name }, { clock: facts.clock }) }] : [];
  const bars = own.filter(card => !card.end || card.end === "done").sort((a, b) => (b.end === "done") - (a.end === "done")), shown = every ? own : own.slice(0, TASKS);
  return (
    <Frame open={key} side={side} name={milestone.name} crumb={`${controlsShown(project.name)} › Milestone`}>{focus => <>
      {milestone.goal ? <Text text={milestone.goal} /> : milestone.goal === null && <p className="muted">The logbook keeps no goal for this milestone.</p>}
      {total > 0 && <span className="bars many" aria-hidden="true">{bars.slice(0, BARS).map(card => <span key={card.task.key}><i className={card.end ?? (card.step === UP_NEXT && !card.question ? undefined : barLook(card))} /></span>)}</span>}
      <p className="muted">{doneText(progress)}</p>
      <Answers all={all} facts={facts} mine={mine} archived={project.archived} now={now} onSent={focus} />
      <Problems problems={problems} />
      <Archived project={project} />
      <Section label="Its tasks"><ul>{shown.map(card => <li key={card.task.key}><a className="hp" href={taskLink(card.task.key)}><span>{controlsShown(card.task.name)}</span><span className="lab">{stepText(card)}</span><span className={card.question ? "am" : "muted"}>{controlsShown([says(card), card.quiet].filter(Boolean).join(" · "))}</span></a></li>)}</ul></Section>
      {shown.length < own.length && <button type="button" className="kmore" onClick={() => setEvery(true)}>Show {own.length - shown.length} more</button>}
    </>}</Frame>
  );
}

export function Side({ open, beside, facts, all, side, now }) {
  const key = openedMilestone(open), card = facts.byKey.get(open), [first] = key ? facts.progress(key).own : [], milestone = key && (all.milestones.find(item => item.key === key) ?? (first && { ...first.task.milestone, project: first.task.project, need: all.needs.find(need => need.kind === "missing" && need.milestone === key) }));
  return <Dialog beside={beside} label="side-h" onClose={side.close}>
    {card ? <TaskPanel card={card} facts={facts} all={all} side={side} now={now} />
      : milestone ? <MilestonePanel key={open} milestone={milestone} facts={facts} all={all} side={side} now={now} />
      : <Frame open={open} side={side} name={`This ${key ? "milestone" : "task"} is not on the board`} crumb="">{() => <p className="muted">It may have moved. Find it by its name on the page Work.</p>}</Frame>}
  </Dialog>;
}
