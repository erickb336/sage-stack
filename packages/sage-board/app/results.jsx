import { Fragment, memo, useMemo, useState } from "react";
import { taskLink, workLink } from "./address.js";
import { span, tokens } from "./agent.jsx";
import { useLeaving, useSeen } from "./seen.js";
import { controlsShown } from "./task.jsx";
import { atLeast, clock, dayOf, partly, plural } from "./time.js";
import { DONE_MS, unseen } from "../../sage-core/board-page.mjs";
import { CANNOT_TELL, UNKNOWN, WENT_DAYS, WENT_NEWEST, andOf, cap } from "../../sage-core/state-words.mjs";

const ROWS = 8, SOME = 40, HOUR = 60, ENOUGH = 10, NO_AGENTS = "No agent worked on these tasks.";

const GotRow = memo(function GotRow({ task, place, text, at }) {
  return (
    <li><a href={taskLink(task.key)} data-task={task.key} data-nav><b>{controlsShown(task.name)}</b><time dateTime={task.doneAt}>{at}</time>
      {(place || text) && <p>{[place, text].filter(Boolean).map(controlsShown).join(" · ")}</p>}</a></li>
  );
});
export function useSeenFrom(tasks) {
  const seen = useSeen(), first = seen ? tasks.findIndex(task => Date.parse(task.doneAt) <= Date.parse(seen)) : -1;
  return first > 0 ? { key: tasks[first].key, at: seen } : null;
}
export const Got = ({ tasks, all, names, seen, now, at = task => clock(task.doneAt, now) }) => {
  const texts = new Map(all.got.map(item => [item.key, item.text]));
  return <ul>{tasks.map(task => <Fragment key={task.key}>{seen?.key === task.key && <li className="seen">you looked here at {clock(seen.at, now)}</li>}<GotRow task={task} place={names.get(task.project)} text={texts.get(task.key)} at={at(task)} /></Fragment>)}</ul>;
};

function periods(now, monday) {
  const midnight = new Date(now).setHours(0, 0, 0, 0), yesterday = new Date(midnight).setDate(new Date(midnight).getDate() - 1);
  return [["Today", midnight], ["Yesterday", yesterday], ["This week", Math.min(monday, yesterday)], ["Last week", -Infinity]];
}
function Period({ name, tasks, blind, ...rest }) {
  const [most, setMost] = useState(ROWS), hidden = tasks.length - most, days = ["This week", "Last week"].includes(name);
  return <>
    <h3 className="lab">{name}</h3>
    {tasks.length ? <Got tasks={tasks.slice(0, most)} {...rest} at={task => days ? dayOf(task.doneAt) : clock(task.doneAt, task.doneAt)} /> : <p className="muted">{blind ? CANNOT_TELL : "Nothing yet today."}</p>}
    {hidden > 0 && <button type="button" className="kmore" onClick={() => setMost(most + SOME)}>Show {Math.min(SOME, hidden)} more</button>}
  </>;
}

function WhatYouGot({ done, blind, all, names, project, now }) {
  const recent = done.filter(({ at }) => at > Date.parse(now) - DONE_MS), seen = useSeenFrom(recent.map(({ task }) => task)), groups = periods(now, Date.parse(all.weeks.at(-1)));
  const inPeriod = i => recent.filter(({ at }) => at >= groups[i][1] && (!i || at < groups[i - 1][1])).map(({ task }) => task);
  return (
    <section className="nc got" aria-labelledby="got-h">
      <h2 id="got-h">What you got</h2>
      {groups.map(([name], i) => { const tasks = inPeriod(i); return (tasks.length > 0 || !i) && <Period key={name} name={name} tasks={tasks} blind={blind} all={all} names={names} seen={seen} now={now} />; })}
      <a className="kmore" href={workLink({ view: "list", project })}>Older tasks are in Work, List</a>
    </section>
  );
}

const sum = list => list.reduce((a, b) => a + b, 0), added = (starts, lists) => starts.map((_, i) => sum(lists.map(list => list[i])));
const timeWords = minutes => minutes < HOUR ? span(minutes * 60_000) : `${Math.round(minutes / HOUR)} h`;
function ownCounts(starts, spent) {
  const own = spent.flatMap(item => item.own);
  return [...new Set(own.map(([name]) => name))].map(name => [name, added(starts, own.filter(item => item[0] === name).map(([, counts]) => counts))]);
}
const about = n => tokens(n < 1e7 ? Number(n.toPrecision(2)) : Math.round(n / 1e6) * 1e6);
function tokenWords(count, own, uncounted, noRuns) {
  const parts = [count > 0 && about(count), ...own.map(([name, n]) => n > 0 && `${about(n)} in ${cap(controlsShown(name))}`)].filter(Boolean);
  return !parts.length && uncounted ? "not counted" : partly(andOf(parts) || "0", parts.length, noRuns || uncounted);
}

function Chart({ label, values, say, week, small }) {
  const most = Math.max(...values, 1), [chosen, choose, starts] = week;
  const bar = value => <i style={{ height: `${value / most * 100}%` }} />;
  return small ? <div><h3 className="lab">{label}, week of {dayOf(starts[chosen])}</h3><p className="stand">{say(chosen)}</p>{values.some(Boolean) && <div className="wbars small" aria-hidden="true">{values.map((value, i) => <span key={starts[i]} className={i === chosen ? "on" : undefined}>{bar(value)}</span>)}</div>}</div>
    : <>
      <div className="wbars" role="group" aria-label={label}>{values.map((value, i) => <button key={starts[i]} type="button" aria-pressed={i === chosen} aria-label={`Week of ${dayOf(starts[i])}: ${say(i)}`} onClick={() => choose(i)}>{i === chosen && <span>{value}</span>}{bar(value)}</button>)}</div>
      <div className="wdays" aria-hidden="true">{starts.map((start, i) => <span key={start}>{i % 2 === 1 && dayOf(start)}</span>)}</div>
    </>;
}

function Weeks({ perWeek, spent, weeks, blind, noRuns }) {
  const [chosen, choose] = useState(weeks.length - 1), week = [chosen, choose, weeks], minutes = added(weeks, spent.map(item => item.minutes)), counted = added(weeks, spent.map(item => item.tokens)), uncounted = added(weeks, spent.map(item => item.uncounted)), own = ownCounts(weeks, spent);
  const active = weeks.filter((_, i) => perWeek[i] || minutes[i]).length, unread = blind || noRuns;
  return (
    <section className="nc" aria-labelledby="weeks-h">
      <h2 id="weeks-h">Tasks done each week</h2>
      {active < 2 ? <><p className="stand">{unread ? CANNOT_TELL : "Not enough weeks yet."}</p>{!unread && <p className="muted">{active ? `${plural(sum(perWeek), "task")} done, and ${timeWords(sum(minutes))} of agent time, so far.` : "No task is done here in the last 8 weeks."} The weeks show from the second week with work.</p>}</> : <>
        <Chart label="Tasks done each week" values={perWeek} say={i => plural(perWeek[i], "task")} week={week} />
        <div className="wtwo">
          <Chart small label="Agent time" values={minutes} say={i => partly(timeWords(minutes[i]), minutes[i], noRuns)} week={week} />
          <Chart small label="Tokens" values={added(weeks, [counted, ...own.map(([, counts]) => counts)])} say={i => tokenWords(counted[i], own.map(([name, counts]) => [name, counts[i]]), uncounted[i], noRuns)} week={week} />
        </div>
      </>}
    </section>
  );
}

function Costs({ rows }) {
  return (
    <section className="nc" aria-labelledby="costs-h">
      <h2 id="costs-h">What {rows.length > 1 ? "each" : "this"} project got and cost, 8 weeks</h2>
      <table className="costs"><thead><tr><th scope="col">Project</th><th scope="col">Done</th><th scope="col">Agent time</th><th scope="col">Tokens</th></tr></thead>
        <tbody>{rows.map(({ key, name, done, time, tokens }) => <tr key={key} data-project={key}><th scope="row">{controlsShown(name)}</th><td>{done}</td><td>{time}</td><td>{tokens}</td></tr>)}</tbody>
      </table>
    </section>
  );
}

const Finding = ({ name, value, children }) => <li><h3>{name}</h3>{value.length ? <p className="stand">{value.map(([number, of]) => <span key={of}><b>{number}</b> {of}</span>)}</p> : <p>Not enough records yet.</p>}{children}</li>;
const enough = (some, all) => all > 0 && some * 2 >= all;
const each = n => n.toLocaleString("en-US"), agentsIn = n => `${each(n)} ${n === 1 ? "agent" : "agents"}`;

function TokensToChecks({ went }) {
  const names = [...new Set(went.flatMap(({ tokens }) => tokens.map(([name]) => name)))].sort();
  const providers = names.map(name => { const own = went.flatMap(({ tokens }) => tokens.filter(([of]) => of === name).map(([, spent]) => spent)), of = part => sum(own.map(spent => spent[part])), all = of("all"), share = part => Math.round(of(part) / all * 100); return { name: name === UNKNOWN ? "other agents" : cap(controlsShown(name)), agents: of("agents"), counted: of("counted"), all, checks: share("checks"), builds: share("builds") }; });
  const known = ({ agents, counted }) => counted >= ENOUGH && enough(counted, agents), shown = providers.filter(item => known(item) && item.all > 0), rest = providers.filter(item => !shown.includes(item)), inEach = name => providers.length > 1 ? ` in ${name}` : "";
  return <Finding name="Tokens that went to checks" value={shown.map(({ name, checks }) => [checks, `of 100${inEach(name)}`])}>
    {shown.length > 0 && <p>Checks are reviews and tests. Builds used {andOf(shown.map(({ name, builds }) => `${builds}${inEach(name)}`))}.</p>}
    <p className="muted">{shown.length > 0 && `Counted from ${andOf(shown.map(({ name, agents, counted }) => `${each(counted)} of ${agentsIn(agents)}${inEach(name)}`))}.`}{rest.map(item => ` No share for ${item.name}: ${known(item) ? "its agents used 0 tokens" : `${each(item.counted)} of ${agentsIn(item.agents)} have a token count`}.${item.counted < ENOUGH ? ` This shows from ${ENOUGH}.` : ""}`)}{!providers.length && NO_AGENTS}</p>
  </Finding>;
}

function HowItWent({ all, facts, scope }) {
  const readable = scope.filter(item => !unseen([item], "runs", "decisions")), left = scope.filter(item => !readable.includes(item)), went = all.went.filter(({ key }) => readable.some(item => item.key === key));
  const of = part => sum(went.map(item => item[part])), tasks = of("tasks"), led = of("led"), helped = of("helped"), agents = of("agents"), timed = of("timed");
  const newest = went.flatMap(item => item.newest).map(key => facts.byKey.get(key)).filter(Boolean).sort((a, b) => b.at - a.at).slice(0, WENT_NEWEST);
  return (
    <section className="nc went" aria-labelledby="went-h">
      <div className="nh"><h2 id="went-h">How the work went</h2><span className="pill">{WENT_DAYS} days</span></div>
      {!readable.length && scope.length > 0 ? <p className="stand">{CANNOT_TELL}</p> : tasks < ENOUGH ? <><p className="stand">Not enough tasks yet.</p><p className="muted">{plural(tasks, "task")} ended here in {WENT_DAYS} days. A finding shows from {ENOUGH} tasks.</p></> : <ul>
        <Finding name="Tasks that needed 2 or more leads" value={led >= ENOUGH ? [[of("again"), `of ${led}`]] : []}>
          <p className="muted">{led >= ENOUGH ? `Counted from the ${led} ended tasks that had a lead.` : `${led} of the ${tasks} ended tasks had a lead. This shows from ${ENOUGH}.`}</p>
          {led >= ENOUGH && newest.length < of("again") && <p>The newest {newest.length} are:</p>}
          {led >= ENOUGH && newest.length > 0 && <div className="btns">{newest.map(({ task }) => <a key={task.key} className="pill" href={taskLink(task.key)}>{controlsShown(task.name)}</a>)}</div>}
        </Finding>
        <TokensToChecks went={went} />
        <Finding name="Lead time with no helper at work" value={helped >= ENOUGH && enough(timed, agents) ? [[Math.round(of("alone") / of("ms") * 100), "min of 100"]] : []}>
          {!agents ? <p className="muted">{NO_AGENTS}</p> : !enough(timed, agents) ? <p className="muted">{each(timed)} of {agentsIn(agents)} have a start and an end time.</p>
            : helped < ENOUGH ? <p className="muted">{plural(helped, "lead")} had a helper. This shows from {ENOUGH}.</p>
            : <p className="muted">Counted from the {helped} leads that had a helper.</p>}
        </Finding>
      </ul>}
      {left.length > 0 && readable.length > 0 && <p className="muted">Not counted: {andOf(left.map(({ name }) => controlsShown(name)))}. The board cannot read all of {left.length > 1 ? "them" : "it"}.</p>}
    </section>
  );
}

export function Results({ all, facts, project, now }) {
  useLeaving();
  const scope = useMemo(() => all.projects.filter(item => project ? item.key === project : !item.archived), [all.projects, project]), names = new Map(scope.length > 1 ? scope.map(item => [item.key, item.name]) : []);
  const done = useMemo(() => { const own = new Set(scope.map(item => item.key)); return facts.cards.filter(card => card.end === "done" && own.has(card.task.project) && card.at).sort((a, b) => b.at - a.at); }, [facts.cards, scope]);
  const starts = all.weeks.map(at => Date.parse(at)), inWeek = i => done.filter(({ at }) => at >= starts[i] && !(at >= starts[i + 1])).length;
  const spent = all.spent.filter(item => scope.some(({ key }) => key === item.key));
  const rows = scope.map(item => {
    const own = spent.find(({ key }) => key === item.key), minutes = sum(own?.minutes ?? []), noRuns = unseen([item], "runs"), noEnds = unseen([item], "decisions"), count = done.filter(({ task, at }) => task.project === item.key && at >= starts[0]).length;
    return { key: item.key, name: item.name, count, minutes, unread: noRuns || noEnds, done: atLeast(count, noEnds), time: partly(timeWords(minutes), minutes, noRuns), tokens: tokenWords(sum(own?.tokens ?? []), (own?.own ?? []).map(([name, counts]) => [name, sum(counts)]), sum(own?.uncounted ?? []), noRuns) };
  }).filter(row => row.count || row.minutes || row.unread).sort((a, b) => b.count - a.count || b.minutes - a.minutes);
  const blind = unseen(scope, "decisions");
  return (
    <div className="resultspage">
      <WhatYouGot done={done} blind={blind} all={all} names={names} project={project} now={now} />
      <div><Weeks perWeek={starts.map((_, i) => inWeek(i))} spent={spent} weeks={all.weeks} blind={blind} noRuns={unseen(scope, "runs")} />{rows.length > 0 && <Costs rows={rows} />}</div>
      <HowItWent all={all} facts={facts} scope={scope} />
    </div>
  );
}
