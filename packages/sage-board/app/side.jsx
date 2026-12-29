import { Fragment, useContext, useState } from "react";
import { RunTime, otherCounts, span, tokens } from "./agent.jsx";
import { AgentPanel, History } from "./agent-panel.jsx";
import { CopyRequest } from "./actions.jsx";
import { AGENTS, DESIGN, isGuide, isWide, milestoneLink, opened, releaseLink, taskLink } from "./address.js";
import { Ask, ChiefStopped, Due, SentLine, Unsent, unsentOf } from "./answers.jsx";
import { Archived } from "./archive.jsx";
import { Dialog } from "./dialog.jsx";
import { GuideSide } from "./guides.jsx";
import { Frame, Problems, Section, Skeleton, Text } from "./frame.jsx";
import { AgentsOverTime, AgentsStrip } from "./lanes.jsx";
import { DesignPanel, FileLine, FilePanel } from "./material.jsx";
import { chiefName, controlsShown, inWords, readLink } from "./task.jsx";
import { clock, partly, plural } from "./time.js";
import { TaskTime } from "./timeline.jsx";
import { Asked, LinkLost, heldAnswer, pathOf, useAnswer } from "./use-model.js";
import { openedBefore } from "./use-page.js";
import { StepBars, barLook, checksText, doneText, says } from "./work.jsx";
import { unseen } from "../../sage-core/board-page.mjs";
import { CANNOT_TELL, MARKS, NO_AGENT, UNKNOWN, UP_NEXT, agentNote, agentWord, answerState, cap, designName, goOnRequest, prName, questionText, reportName } from "../../sage-core/state-words.mjs";

const BARS = 24, TASKS = 30, FILES = 5, REPORTS = 5;

function Answers({ all, facts, mine, archived }) {
  const questions = facts.asking.filter(({ need }) => mine(need));
  return <>
    {questions.map(item => <div className="askbox" key={item.need.key} data-need={item.need.key} data-nav>
      <p className="askq">{inWords(questionText(item.need, item.task))}</p>
      {item.need.askedAt && <p className="muted"><Asked at={item.need.askedAt} /></p>}
      <Due need={item.need} />
      <ChiefStopped need={item.need} all={all} />
      <Ask need={item.need} all={all} archived={archived} />
    </div>)}
    {all.answered.filter(mine).map(item => <SentLine key={item.key} item={item} all={all} />)}
    <Unsent all={all} answers={unsentOf(all, questions.map(({ key }) => key)).filter(({ need }) => mine(need))} />
  </>;
}

function RunLine({ run }) {
  const [note, tone] = agentNote(run) ?? [];
  return <li><a className="hp" href={taskLink(run.task.key, run.id)} data-run={run.id}>
    <span>{cap(agentWord(run.role))}</span><span className="lab"><RunTime run={run} /></span>
    {note && <span className={tone || "muted"}>{run.look && run.why ? cap(inWords(run.why)) : note}</span>}
  </a></li>;
}

function AtWork({ card, all, projectName, blind }) {
  const { task, quiet, kind } = card, runs = all.agents.flatMap(book => book.runs).filter(run => run.task.key === task.key && (["running", "queued"].includes(run.status) || run.look && kind !== "problem"));
  const still = kind === "still" && !runs.some(run => run.status === "queued");
  if (!runs.length && !blind && !still) return null;
  return <Section label={kind === "problem" && !task.agents && runs.length ? "Stopped agents" : "At work now"}>
    {blind ? <p>{CANNOT_TELL}</p> : still && <p>{cap(NO_AGENT)}.{quiet && ` The ${quiet.replace("activity", "activity was")}.`}</p>}
    {runs.length > 0 && <ul>{runs.map(run => <RunLine key={run.id} run={run} />)}</ul>}
    {!blind && still && <CopyRequest text={goOnRequest({ project: projectName, task, quiet })} />}
  </Section>;
}

function Purpose({ brief, title, request }) {
  return <Section label={PURPOSE}>
    {brief.goal ? <Text text={brief.goal} /> : <p>{controlsShown(title)}</p>}
    {brief.why && <p className="muted">{inWords(brief.why)}</p>}
    {brief.criteria?.length > 0 && <ul className="crit">{brief.criteria.map((line, i) => <li key={i} className={line.by ? "met" : undefined} title={line.by ? "An agent checked it" : undefined}>{inWords(line.text)}<span className="sr">{line.by ? ", checked" : ", not checked yet"}</span></li>)}</ul>}
    {request && <details><summary>What you asked for</summary><Text text={request} /></details>}
  </Section>;
}

function Reports({ detail, now }) {
  const [every, setEvery] = useState(false), reports = detail.runs.filter(run => run.report).sort((a, b) => Date.parse(b.ended) - Date.parse(a.ended)), shown = every ? reports : reports.slice(0, REPORTS);
  return reports.length > 0 && <Section label="Reports"><ul>{shown.map(({ id, role, ended, report }) => <li key={id}><a className="hp said" href={taskLink(detail.key, `report/${id}`)}>
    <span>{reportName(role)}<span className="muted">{ended && `, ${clock(ended, now)}`}</span></span><span className={report.good ? "gd" : "muted"}>{inWords(report.says)}</span>
  </a></li>)}</ul>{shown.length < reports.length && <button type="button" className="kmore" onClick={() => setEvery(true)}>Show {reports.length - shown.length} more</button>}</Section>;
}

function Around({ card, facts, detail }) {
  const { task } = card, before = task.waitsFor.map(wait => ({ ...wait, card: facts.byKey.get(wait.key) })), after = task.ended ? [] : facts.cards.filter(other => !other.task.ended && other.task.waitsFor.some(wait => wait.key === task.key));
  const line = (key, text, right) => <li key={text + key}><a className="hp" href={taskLink(key)}><span>{text}</span>{right && <span className="lab">{right}</span>}</a></li>;
  if (!before.length && !after.length && !detail.conflicts.length) return null;
  return <Section label="Before and after it">
    <ul>
      {before.map(({ key, id, card: other }) => other ? line(key, `${task.state === "framed" ? "Starts" : "Comes"} after ${controlsShown(other.task.name)}`, stepText(other)) : <li key={key} className="hp">Starts after {id}, which is not on the board</li>)}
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
    <p>{inWords(question)}</p><p className="muted">{answer ?? pending ? `You answered: ${inWords(answer ?? pending)}` : "Not answered"} · {clock(at, now)}</p>
  </li>)}</ul></details>;
}

function Cost({ cost, brief, blind }) {
  if (!blind && !cost.runs) return null;
  const of = (limit, show) => limit ? ` of ${show(limit)}` : "", { budget } = brief;
  return <details><summary>Cost</summary>{blind ? <p>{CANNOT_TELL}</p> : <dl className="kv">
    <div><dt>Agent time</dt><dd>{cost.timed ? `${span(cost.ms)}${of(budget?.ms, span)}` : UNKNOWN}</dd></div>
    <div><dt>Tokens</dt><dd>{cost.counted ? `${partly(tokens(cost.weighted), true, cost.uncounted)}${of(budget?.tokens, tokens)}, weighted` : "not measured"}{otherCounts(cost) && <span className="muted"><br />{otherCounts(cost)}</span>}</dd></div>
    <div><dt>Agents</dt><dd>{cost.runs}</dd></div>
  </dl>}</details>;
}

const GOT = { pr: "its pull request" };
const Change = ({ change }) => change ? <Section label={CHANGED}><Text text={change.text} /><p className="muted">From {GOT[change.from] ?? "the lead's report"}.</p></Section> : null;

const FileOf = ({ detail, name, title = name, state, at }) => <FileLine href={taskLink(detail.key, name)}>{controlsShown(title)}{state === "changed" && <span className="am">It changed after the chief recorded it at {clock(at, detail.at)}.</span>}</FileLine>;
const plainFiles = ({ files }) => (files.pages ?? []).filter(page => !page.name.startsWith("designs/")).sort((a, b) => b.at - a.at);
const recordOf = ({ files }, name) => files.recorded.find(page => page.file === name);
function Files({ detail }) {
  const { designs } = detail.files, versions = designs.filter(design => !design.arena).length, pages = plainFiles(detail);
  return (designs.length > 0 || pages.length > 0) && <Section label="Files"><ul>
    {designs.length > 0 && <FileLine href={taskLink(detail.key, DESIGN)}>{designName(versions, designs.length)}</FileLine>}
    {pages.slice(0, FILES).map(({ name, title }) => <FileOf key={name} detail={detail} name={name} title={title} {...recordOf(detail, name)} />)}
  </ul></Section>;
}

const CHANGED = "What changed for you", PURPOSE = "What it is for";
const RECORD = { changed: "changed after it was recorded", gone: "the file is gone", same: "recorded" };
const Group = ({ name, children }) => <><h3 className="lab">{name}</h3><ul>{children}</ul></>;
function Everything({ detail, now, blind }) {
  const { files, runs, artifacts, log, logMore } = detail, pages = files.pages ?? [], gone = files.recorded.filter(page => page.state === "gone");
  return <details><summary>All files and history</summary><div className="all">
    {pages.length > 0 && <Group name="Files">{pages.map(({ name, at }) => { const record = recordOf(detail, name); return <li key={name}><a href={taskLink(detail.key, name)}>{controlsShown(name)}</a> <span className="muted">{clock(at, now)}{record && `, ${RECORD[record.state]}`}</span></li>; })}</Group>}
    {gone.length > 0 && <Group name="Recorded, now gone">{gone.map(({ file, at }) => <li key={file}>{controlsShown(file)} <span className="muted">recorded {clock(at, now)}</span></li>)}</Group>}
    {files.more && <p className="muted">The list stops here. The folder holds more files.</p>}
    {pages.length > 0 && <p><a className="lnk" href={`/pages/${detail.logbook}/${detail.id}/`} target="_blank" rel="noopener noreferrer">Open the folder in its own tab ↗</a></p>}
    {artifacts.length > 0 && <Group name="Kept by the chief">{artifacts.map(({ id, url, label, path, at }) => <li key={id}>{url ? <a href={url} target="_blank" rel="noopener noreferrer">{controlsShown(label)} ↗</a> : controlsShown(label)} <span className="muted">{clock(at, now)}</span>{path && <span className="paths">{controlsShown(path)}</span>}</li>)}</Group>}
    {runs.some(run => run.role === "arena-judge") && <p><a className="lnk" href={readLink(detail.key, "arena")} target="_blank" rel="noopener noreferrer">The scores of the candidates ↗</a></p>}
    <h3 className="lab">History</h3>
    {log.length ? <History log={log} now={now} /> : <p className="muted">{blind ? CANNOT_TELL : "Nothing is recorded yet."}</p>}
    {logMore > 0 && <p className="muted">{plural(logMore, "older event is", "older events are")} not shown.</p>}
  </div></details>;
}

function Late({ card, facts, all, hidden, now }) {
  const { data: detail, problem } = useAnswer(pathOf("task", card.task.key), all.at), lost = useContext(LinkLost);
  if (!detail) return problem ? <p className="muted" role="alert">The board cannot read the rest of this task now. {lost ? "It is not running." : ["gone", "read"].includes(problem) ? "It tries again when the task changes." : problem}</p>
    : <Skeleton label={card.task.state === "merged" ? CHANGED : PURPOSE} />;
  return <>
    {problem && <p className="muted" role="status">The board could not refresh this task. It shows what it read last.</p>}
    <Change change={detail.change} />
    <Purpose {...detail} />
    <Reports detail={detail} now={now} />
    <Files detail={detail} />
    <AgentsStrip detail={detail} now={now} />
    <Around card={card} facts={facts} detail={detail} />
    <div className="folds"><Decided decisions={detail.decisions} now={now} /><Cost cost={detail.cost} brief={detail.brief} blind={hidden("runs")} />{card.task.repairs.some(({ kind }) => kind === "merge-refused") && <details><summary>What the merge check said</summary><div className="all"><Text text={card.task.merge} /></div></details>}<Everything detail={detail} now={now} blind={hidden("runs", "decisions", "findings", "ledger", "gates")} /></div>
    <Facts task={detail} />
  </>;
}

function Facts({ task }) {
  const pr = task.pr && (task.prUrl ? <a href={task.prUrl} target="_blank" rel="noopener noreferrer">{prName(task.pr)} on GitHub ↗</a> : prName(task.pr)), checks = task.pr && checksText(task);
  const parts = [`Task ${task.id}`, pr, checks, task.priority, task.kind, task.risk && `risk: ${task.risk}`, chiefName(task.chief)].filter(Boolean);
  return <p className="lab side-facts">{parts.map((part, i) => <Fragment key={i}> <span>{part}{i < parts.length - 1 && " ·"}</span></Fragment>)}</p>;
}

const stepText = ({ task, end, step }) => end ?? (step !== UP_NEXT ? step : task.state === "framed" ? "not started" : task.waits && "waits");
function saying({ task, end, kind, text, question, says }, answered) {
  if (answered && !question && kind !== "problem") return answerState(answered).says;
  return `${cap(controlsShown(end && !task.moved ? text : says))}.${task.merge && task.act.case === "review" ? ` ${inWords(task.merge)}` : ""}`;
}

function TaskPanel({ card, facts, all, side, now }) {
  const { task } = card, release = facts.releaseOf(task), project = all.projects.find(item => item.key === task.project), hidden = (...tables) => unseen([project], ...tables), mine = item => item.task?.key === task.key;
  const marks = { done: " ✓", now: " · now", failed: " · failed", stopped: " · stopped" };
  return (
    <Frame open={task.key} side={side} name={task.name} crumb={<>{controlsShown(project.name)}{release && <> › <a href={releaseLink(release.key)}>{MARKS.release} {controlsShown(release.name)}</a></>}{task.milestone && <> › <a href={milestoneLink(task.milestone.key)}>{controlsShown(task.milestone.name)}</a></>}</>}>
      <p>{saying(card, all.answered.findLast(mine))}</p>
      {task.moved && <a className="lnk" href={taskLink(task.moved)}>Open the live task</a>}
      {(!card.end || card.end === "done") && <StepBars task={task} step={card.step} look={barLook(card)}>{name => <>{name}{task.parts?.filter(([step]) => step === name).map(([, part, mark]) => <small key={part}>{part}{marks[mark]}</small>)}</>}</StepBars>}
      <TaskTime card={card} />
      <Answers all={all} facts={facts} mine={mine} archived={project.archived} />
      <Problems problems={facts.problemsOf(task.key)} clock={facts.clock} />
      <Archived project={project} />
      {!project.archived && <AtWork card={card} all={all} projectName={project.name} blind={!task.ended && hidden("runs")} />}
      <Late card={card} facts={facts} all={all} hidden={hidden} now={now} />
    </Frame>
  );
}

function TaskLine({ card }) {
  const step = stepText(card), said = [says(card), card.quiet].filter(text => text && text !== step).join(" · ");
  return <li><a className="hp" href={taskLink(card.task.key)}><span>{controlsShown(card.task.name)}</span><span className="lab">{step}</span>{said && <span className={card.question ? "am" : "muted"}>{controlsShown(said)}</span>}</a></li>;
}
function MilestonePanel({ open, group, release, facts, all, side }) {
  const [every, setEvery] = useState(false), { key } = group, progress = facts.progress(key), { own, total } = progress, project = all.projects.find(item => item.key === group.project);
  const milestones = release ? all.milestones.filter(item => release.milestones.includes(item.key)) : [], tasks = release ? own.filter(({ task }) => release.singles.includes(task.key)) : own, mine = item => [key, ...milestones.map(item => item.key)].includes(item.milestone);
  const bars = own.filter(card => !card.end || card.end === "done").sort((a, b) => (b.end === "done") - (a.end === "done")), shown = every ? tasks : tasks.slice(0, TASKS), of = release ?? facts.releaseOf({ milestone: { key } });
  return (
    <Frame open={open} side={side} name={release ? `${MARKS.release} ${group.name}` : group.name} crumb={<>{controlsShown(project.name)}{!release && of && <> › <a href={releaseLink(of.key)}>{MARKS.release} {controlsShown(of.name)}</a></>} › {release ? "Release" : "Milestone"}</>}>
      {group.goal ? <Text text={group.goal} /> : group.goal === null && <p className="muted">The logbook keeps no goal for this {release ? "release" : "milestone"}.</p>}
      {total > 0 && <span className="bars many" aria-hidden="true">{bars.slice(0, BARS).map(card => <span key={card.task.key}><i className={card.end ?? (card.step === UP_NEXT && !card.question ? undefined : barLook(card))} /></span>)}</span>}
      <p className="muted">{[doneText(progress), group.said].filter(Boolean).join(". ")}</p>
      <Answers all={all} facts={facts} mine={mine} archived={project.archived} />
      <Problems problems={facts.problemsOf(key)} clock={facts.clock} />
      <Archived project={project} />
      {milestones.length > 0 && <Section label="Its milestones"><ul>{milestones.map(item => <li key={item.key}><a className="hp" href={milestoneLink(item.key)}><span>{controlsShown(item.name)}</span><span className="lab">{doneText(facts.progress(item.key))}</span></a></li>)}</ul></Section>}
      {tasks.length > 0 && <Section label={milestones.length ? "Its other tasks" : "Its tasks"}><ul>{shown.map(card => <TaskLine key={card.task.key} card={card} />)}</ul></Section>}
      {shown.length < tasks.length && <button type="button" className="kmore" onClick={() => setEvery(true)}>Show {tasks.length - shown.length} more</button>}
    </Frame>
  );
}

function nameOf(open, facts, all) {
  const { task, thing, run, milestone, release } = opened(open);
  if (isGuide(open)) return "The guide";
  if (run) return cap(agentWord((all.agents.flatMap(book => book.runs).find(item => item.id === run && item.task.key === task) ?? heldAnswer(pathOf("run", task, run))?.run)?.role ?? `agent ${run}`));
  if (release) return `${MARKS.release} ${all.releases.find(item => item.key === release)?.name ?? "The release"}`;
  if (thing) return thing === AGENTS ? "Agents over time" : thing === DESIGN ? "The design" : "The file";
  return facts.byKey.get(task)?.task.name ?? all.milestones.find(item => item.key === milestone)?.name ?? "The task";
}

export function Side({ project, open, beside = false, facts, all, side, now, theme, question }) {
  const { task: key, thing, run, milestone, release } = opened(open), card = facts.byKey.get(key), from = openedBefore() ?? (question ? null : key), [first] = milestone ? facts.progress(milestone).own : [];
  if (isGuide(open)) return <Dialog beside={beside} label="side-h" home="" onClose={side.close}><GuideSide open={open} wanted={opened(open)} project={project} all={all} facts={facts} side={side} theme={theme} up={{ go: () => side.up(open.slice(0, open.lastIndexOf("."))) }} /></Dialog>;
  const group = milestone ? all.milestones.find(item => item.key === milestone) ?? (first && { ...first.task.milestone, project: first.task.project }) : all.releases.find(item => item.key === release);
  const up = from ? { name: nameOf(from, facts, all), go: () => side.up(from) } : { name: "The question", go: side.close }, shared = { open, up, card, facts, all, side, now };
  return <Dialog beside={beside} look={question || isWide(open) ? "wide" : ""} label="side-h" home={question ? "#ask" : ""} onClose={side.close}>
    {group ? <MilestonePanel key={open} open={open} group={group} release={release && group} facts={facts} all={all} side={side} />
      : !card ? <Frame open={open} side={side} name={`This ${milestone ? "milestone" : release ? "release" : "task"} is not on the board`} crumb=""><p className="muted">It may have moved. Find it by its name on the page Work.</p></Frame>
      : run ? <AgentPanel key={open} {...shared} id={run} />
      : thing === AGENTS ? <AgentsOverTime key={open} {...shared} />
      : thing === DESIGN ? <DesignPanel key={open} {...shared} archived={all.projects.find(item => item.key === card.task.project)?.archived}>{question}</DesignPanel>
      : thing ? <FilePanel key={open} {...shared} at={all.at} theme={theme}>{question}</FilePanel>
      : <TaskPanel card={card} facts={facts} all={all} side={side} now={now} />}
  </Dialog>;
}
