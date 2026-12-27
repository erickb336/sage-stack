import { age, ordinal, runTokens, span } from "./agent.jsx";
import { DESIGN, taskLink } from "./address.js";
import { Frame, Problems, Section, Skeleton, Text } from "./frame.jsx";
import { FileLine } from "./material.jsx";
import { chiefName, controlsShown, inWords } from "./task.jsx";
import { clock } from "./time.js";
import { Timed, pathOf, useAnswer } from "./use-model.js";
import { unseen } from "../../sage-core/board-page.mjs";
import { agentDoes, agentNote, agentWord, cap, runWord } from "../../sage-core/state-words.mjs";

const isLost = run => run.status === "running" && run.flag?.level === "red", hasEnded = run => isLost(run) || !["running", "queued"].includes(run.status);
const sentence = text => text.replace(/[^.!?…]$/, "$&.");
function State({ run, failure, now }) {
  const why = failure ?? run.why, [, tone] = agentNote(run) ?? [], since = <Timed>{now => age(run, Date.parse(now))}</Timed>, does = agentDoes(run.role);
  return <p className={tone || "muted"}>{run.status === "queued" ? `It waits for a free place, ${ordinal(run.place ?? 0)} in the queue.`
    : isLost(run) ? `It stopped, and left no report.${why ? ` ${sentence(cap(inWords(why)))}` : ""}`
    : run.status === "running" ? <>At work for {since}.{why && ` ${sentence(cap(inWords(why)))}`}</>
    : run.status === "failed" ? `It stopped at ${clock(run.ended, now)}, after ${age(run)}. ${why ? sentence(cap(inWords(why))) : "It left no reason."}`
    : `${run.status === "done" ? "Done" : cap(runWord(run.status).text)} at ${clock(run.ended, now)}, after ${age(run)}.`}{does && <span className="muted"> {does}</span>}</p>;
}

function Next({ run, problems, card, clock }) {
  if (problems.length) return <Problems problems={problems} clock={clock} label="What next" />;
  const say = card.end ? null : run.status === "failed" ? "Nothing for you to do. The chief decides who goes on with this step." : run.status === "running" && ["red", "amber"].includes(run.flag?.level) ? "Ask the chief in its chat to look at it, or wait. The board never stops an agent." : null;
  return say && <Section label="What next"><p>{say}</p></Section>;
}

function Late({ about, task, chief, now }) {
  const { run, goal, unread, status, result, reportUnread, design, log } = about, ended = hasEnded(run);
  const files = [run.brief && ["brief", "What it was asked, in full"], run.report && ["report", "Its report, in full"], design && [DESIGN, "Its design"]].filter(Boolean);
  return <>
    {(goal || unread) && <Section label="What it was asked to do">{goal ? <Text text={goal} /> : <p className="muted">{`The board cannot read what it was asked. ${unread}`}</p>}</Section>}
    {result ? <Section label="Its result"><Text text={result} />{status && <p className="muted">It reported: {inWords(status)}</p>}</Section> : reportUnread ? <Section label="Its result"><p className="muted">The board cannot read its report. {reportUnread}</p></Section> : ended && !run.report && !isLost(run) && <Section label="Its result"><p className="muted">It ended with no report in the logbook.</p></Section>}
    <Section label="Files">{files.length > 0 && <ul>{files.map(([thing, name]) => <FileLine key={thing} href={taskLink(task.key, thing === DESIGN ? DESIGN : `${thing}/${run.id}`)}>{name}</FileLine>)}</ul>}{!ended && <p className="muted">Its report comes here when it ends.</p>}{ended && !files.length && <p className="muted">The logbook keeps no file of this agent.</p>}</Section>
    <div className="folds">
      <details><summary>Cost</summary><dl className="kv"><div><dt>Agent time</dt><dd>{run.status === "queued" ? "not started" : <Timed>{now => span((run.ended ? Date.parse(run.ended) : Date.parse(now)) - Date.parse(run.started))}</Timed>}</dd></div><div><dt>Tokens</dt><dd>{runTokens(run) ?? "counted when it ends"}</dd></div></dl></details>
      {log.length > 0 && <details><summary>History</summary><History log={log} now={now} /></details>}
    </div>
    <p className="lab side-facts">{[`Agent ${run.id}`, run.model, chief ? chiefName(chief) : run.chief].filter(Boolean).map((part, i, all) => <span key={part}>{controlsShown(part)}{i < all.length - 1 && " · "}</span>)}</p>
  </>;
}

export const History = ({ log, now }) => <ol className="log">{log.map((event, i) => <li key={i}><span className="lab">{clock(event.at, now)}</span><span>{inWords(event.text)}</span></li>)}</ol>;

export function AgentPanel({ open, up, id, card, facts, all, side, now }) {
  const { task } = card, blind = unseen([all.projects.find(item => item.key === task.project)], "runs"), { data: about, problem } = useAnswer(pathOf("run", task.key, id), all.at), live = all.agents.flatMap(book => book.runs).find(run => run.id === id && run.task.key === task.key);
  const run = about ? { ...about.run, ...live } : live, problems = facts.problemsOf(task.key).filter(item => item.run?.id === id), name = run ? cap(agentWord(run.role)) : `Agent ${id}`;
  return <Frame open={open} up={up} side={side} name={run || problem !== "gone" ? name : blind ? "The board cannot read this agent now" : "This agent is not on the board"}>
    {run && <State run={run} failure={about?.run.failure?.text} now={now} />}
    {run && <Next run={run} problems={problems} card={card} clock={facts.clock} />}
    {about ? <Late about={{ ...about, run }} task={task} chief={all.chiefs.find(({ id, logbook }) => id === run.chief && task.key === `${logbook}/${task.id}`)} now={now} /> : problem === "gone" ? <p className="muted">{blind ? "The board cannot read the agents of this project." : `The task has no agent ${id}.`}</p> : problem ? <p className="muted" role="alert">The board cannot read the rest of this agent now.</p> : <Skeleton label="What it was asked to do" />}
  </Frame>;
}
