import { Fragment, memo, useMemo, useState } from "react";
import { taskLink, workLink } from "./address.js";
import { span, tokens } from "./agent.jsx";
import { useLeaving, useSeen } from "./seen.js";
import { controlsShown } from "./task.jsx";
import { atLeast, clock, dayOf, plural } from "./time.js";
import { DAY, DONE_MS, unseen } from "../../sage-core/board-page.mjs";
import { CANNOT_TELL, andOf, cap } from "../../sage-core/state-words.mjs";

const ROWS = 8, SOME = 40, HOUR = 60;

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
  const recent = done.filter(task => Date.parse(task.doneAt) > Date.parse(now) - DONE_MS), seen = useSeenFrom(recent), groups = periods(now, Date.parse(all.weeks.at(-1)));
  const inPeriod = i => recent.filter(task => { const at = Date.parse(task.doneAt); return at >= groups[i][1] && (!i || at < groups[i - 1][1]); });
  return (
    <section className="nc got" aria-labelledby="got-h">
      <h2 id="got-h">What you got</h2>
      {groups.map(([name], i) => { const tasks = inPeriod(i); return (tasks.length > 0 || !i) && <Period key={name} name={name} tasks={tasks} blind={blind} all={all} names={names} seen={seen} now={now} />; })}
      <a className="kmore" href={workLink({ view: "list", project })}>Older tasks are in Work, List</a>
    </section>
  );
}

const sum = list => list.reduce((a, b) => a + b, 0), added = (starts, lists) => starts.map((_, i) => sum(lists.map(list => list[i])));
const partly = (words, some, missing) => !missing ? words : some ? `${words} or more` : "?";
const timeWords = minutes => minutes < HOUR ? span(minutes * 60_000) : `${Math.round(minutes / HOUR)} h`;
function ownCounts(starts, spent) {
  const own = spent.flatMap(item => item.own);
  return [...new Set(own.map(([name]) => name))].map(name => [name, added(starts, own.filter(item => item[0] === name).map(([, counts]) => counts))]);
}
const about = n => tokens(n < 1e7 ? Number(n.toPrecision(2)) : Math.round(n / 1e6) * 1e6);
function tokenWords(count, own, uncounted, noRuns) {
  const parts = [count > 0 && about(count), ...own.map(([name, n]) => n > 0 && `${about(n)} in ${cap(controlsShown(name))}`)].filter(Boolean);
  return !parts.length && uncounted ? "not counted" : partly(andOf(parts) || "0", parts.length, noRuns);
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
  const [chosen, choose] = useState(weeks.length - 1), week = [chosen, choose, weeks], minutes = added(weeks, spent.map(item => item.minutes)), counted = added(weeks, spent.map(item => item.tokens)), own = ownCounts(weeks, spent);
  const active = weeks.filter((_, i) => perWeek[i] || minutes[i]).length, unread = blind || noRuns;
  return (
    <section className="nc" aria-labelledby="weeks-h">
      <h2 id="weeks-h">Tasks done each week</h2>
      {active < 2 ? <><p className="stand">{unread ? CANNOT_TELL : "Not enough weeks yet."}</p>{!unread && <p className="muted">{active ? `${plural(sum(perWeek), "task")} done, and ${timeWords(sum(minutes))} of agent time, so far.` : "No task is done here in the last 8 weeks."} The weeks show from the second week with work.</p>}</> : <>
        <Chart label="Tasks done each week" values={perWeek} say={i => plural(perWeek[i], "task")} week={week} />
        <div className="wtwo">
          <Chart small label="Agent time" values={minutes} say={i => partly(timeWords(minutes[i]), minutes[i], noRuns)} week={week} />
          <Chart small label="Tokens" values={added(weeks, [counted, ...own.map(([, counts]) => counts)])} say={i => tokenWords(counted[i], own.map(([name, counts]) => [name, counts[i]]), minutes[i], noRuns)} week={week} />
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

export function Results({ all, facts, project, now }) {
  useLeaving();
  const scope = useMemo(() => all.projects.filter(item => project ? item.key === project : !item.archived), [all.projects, project]), names = new Map(scope.length > 1 ? scope.map(item => [item.key, item.name]) : []);
  const done = useMemo(() => { const own = new Set(scope.map(item => item.key)); return facts.cards.filter(card => card.end === "done" && own.has(card.task.project) && card.task.doneAt).map(card => card.task).sort((a, b) => Date.parse(b.doneAt) - Date.parse(a.doneAt)); }, [facts.cards, scope]);
  const starts = all.weeks.map(at => Date.parse(at)), inWeek = (tasks, i) => tasks.filter(({ doneAt }) => Date.parse(doneAt) >= starts[i] && !(Date.parse(doneAt) >= starts[i + 1])).length;
  const spent = all.spent.filter(item => scope.some(({ key }) => key === item.key));
  const rows = scope.map(item => {
    const own = spent.find(({ key }) => key === item.key), minutes = sum(own?.minutes ?? []), noRuns = unseen([item], "runs"), noEnds = unseen([item], "decisions"), count = done.filter(task => task.project === item.key && Date.parse(task.doneAt) >= starts[0]).length;
    return { key: item.key, name: item.name, count, minutes, unread: noRuns || noEnds, done: atLeast(count, noEnds), time: partly(timeWords(minutes), minutes, noRuns), tokens: tokenWords(sum(own?.tokens ?? []), (own?.own ?? []).map(([name, counts]) => [name, sum(counts)]), own?.uncounted, noRuns) };
  }).filter(row => row.count || row.minutes || row.unread).sort((a, b) => b.count - a.count || b.minutes - a.minutes);
  const blind = unseen(scope, "decisions");
  return (
    <div className="resultspage">
      <WhatYouGot done={done} blind={blind} all={all} names={names} project={project} now={now} />
      <div><Weeks perWeek={starts.map((_, i) => inWeek(done, i))} spent={spent} weeks={all.weeks} blind={blind} noRuns={unseen(scope, "runs")} />{rows.length > 0 && <Costs rows={rows} />}</div>
    </div>
  );
}
