import { memo, useMemo, useState } from "react";
import { taskLink, workLink } from "./address.js";
import { tokens } from "./agent.jsx";
import { useSeen } from "./seen.js";
import { atLeast, clock, dayOf, partly, plural } from "./time.js";
import { DONE_MS, unseen } from "../../sage-core/board-page.mjs";
import { CANNOT_TELL, LONG_TIME, andOf, cap, spentWords } from "../../sage-core/state-words.mjs";

const ROWS = 8, SOME = 40;

const GotRow = memo(function GotRow({ task, place, text, at, isNew }) {
  return (
    <li><a href={taskLink(task.key)} data-task={task.key} data-nav><b className={isNew ? "new" : undefined}>{task.name}{isNew && <span className="sr">, new</span>}</b><time dateTime={task.doneAt}>{at}</time>
      {(place || text) && <p>{[place, text].filter(Boolean).join(" · ")}</p>}</a></li>
  );
});
export const Got = ({ tasks, all, names, now, at = task => clock(task.doneAt, now) }) => {
  const texts = new Map(all.got.map(item => [item.key, item.text])), seen = useSeen();
  return <ul>{tasks.map(task => <GotRow key={task.key} task={task} place={names.get(task.project)} text={texts.get(task.key)} at={at(task)} isNew={seen !== null && Date.parse(task.doneAt) > seen} />)}</ul>;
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
  const recent = done.filter(({ at }) => at > Date.parse(now) - DONE_MS), groups = periods(now, Date.parse(all.weeks.at(-1)));
  const inPeriod = i => recent.filter(({ at }) => at >= groups[i][1] && (!i || at < groups[i - 1][1])).map(({ task }) => task);
  return (
    <section className="nc got" aria-labelledby="got-h">
      <h2 id="got-h">What you got</h2>
      {groups.map(([name], i) => { const tasks = inPeriod(i); return (tasks.length > 0 || !i) && <Period key={name} name={name} tasks={tasks} blind={blind} all={all} names={names} now={now} />; })}
      <a className="kmore" href={workLink({ view: "list", project })}>Older tasks</a>
    </section>
  );
}

const sum = list => list.reduce((a, b) => a + b, 0);
const rounded = n => n < 1e7 ? Number(n.toPrecision(2)) : Math.round(n / 1e6) * 1e6, wholeHours = minutes => minutes < LONG_TIME ? Math.floor(minutes) : minutes - minutes % 60;
const tokenParts = ({ counted, own }) => [counted > 0 && [tokens(counted), ""], ...own.map(([name, n]) => n > 0 && [tokens(n), ` in ${cap(name)}`])].filter(Boolean);
const tokenWords = row => { const parts = tokenParts(row); return !parts.length && row.uncounted ? "not counted" : partly(andOf(parts.map(part => part.join(""))) || "0", parts.length, row.noRuns); };
function tokenTotal(week) {
  const [first, ...more] = tokenParts(week);
  return first ? [`tokens${first[1]}${more.length ? `, and ${andOf(more.map(part => part.join("")))}` : ""}`, partly(first[0], true, week.noRuns)] : ["tokens", tokenWords(week)];
}
const timeWords = ({ minutes, noRuns }) => partly(minutes > LONG_TIME && minutes % 60 ? `${spentWords(minutes)} ${String(minutes % 60).padStart(2, "0")}` : spentWords(minutes), minutes, noRuns);
const doneWords = ({ done, noEnds }) => atLeast(done, noEnds);

function weekOf(scope, spent, done, starts, i) {
  const rows = scope.map(item => {
    const own = spent.find(({ key }) => key === item.key);
    return { key: item.key, name: item.name, done: done.filter(({ task, at }) => task.project === item.key && at >= starts[i] && !(at >= starts[i + 1])).length, minutes: wholeHours(own?.minutes[i] ?? 0), counted: rounded(own?.tokens[i] ?? 0),
      own: (own?.own ?? []).map(([name, counts]) => [name, rounded(counts[i])]), uncounted: own?.uncounted[i] ?? 0, noRuns: unseen([item], "runs"), noEnds: unseen([item], "decisions") };
  }).filter(row => row.done || row.minutes || tokenParts(row).length || row.uncounted || row.noRuns || row.noEnds).sort((a, b) => b.done - a.done || b.minutes - a.minutes);
  const total = part => sum(rows.map(row => row[part])), own = rows.flatMap(row => row.own), some = part => rows.some(row => row[part]);
  return { rows, done: total("done"), minutes: total("minutes"), counted: total("counted"), uncounted: total("uncounted"), noRuns: some("noRuns"), noEnds: some("noEnds"), own: [...new Set(own.map(([name]) => name))].map(name => [name, sum(own.filter(item => item[0] === name).map(([, n]) => n))]) };
}

function Weeks({ weeks, starts, chosen, choose }) {
  const most = Math.max(...weeks.map(({ done }) => done), 1), last = starts.length - 1;
  return (
    <section className="nc" aria-labelledby="weeks-h">
      <h2 id="weeks-h">Tasks done each week</h2>
      <div className="wbars" role="group" aria-labelledby="weeks-h">{weeks.map((week, i) => <button key={starts[i]} type="button" aria-pressed={i === chosen} aria-label={`Week of ${dayOf(starts[i])}: ${plural(week.done, "task", "tasks", week.noEnds)}${i === last ? ", so far" : ""}`} onClick={() => choose(starts[i])}>
        <span>{doneWords(week)}</span><i style={{ height: `${week.done / most * 100}%` }} /></button>)}</div>
      <div className="wdays" aria-hidden="true">{starts.map((start, i) => <span key={start}>{i === last ? "so far" : dayOf(start)}</span>)}</div>
    </section>
  );
}

function Week({ week, start, isLast, many }) {
  const { rows, uncounted } = week;
  return (
    <section className="nc" aria-labelledby="week-h">
      <h2 id="week-h">{isLast ? "This week, so far" : `Week of ${dayOf(start)}`}</h2>
      <dl className="three">{[["tasks done", doneWords(week)], ["agent time", timeWords(week)], tokenTotal(week)].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {many && rows.length > 0 && <table className="costs"><thead><tr><th scope="col">Project</th><th scope="col">Done</th><th scope="col">Agent time</th><th scope="col">Tokens</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.key} data-project={row.key}><th scope="row">{row.name}</th><td>{doneWords(row)}</td><td>{timeWords(row)}</td><td>{tokenWords(row)}</td></tr>)}</tbody>
      </table>}
      {uncounted > 0 && <p className="muted">Some agents do not report tokens, so the real number is higher.</p>}
    </section>
  );
}

export function Results({ all, facts, project, now }) {
  const [picked, choose] = useState(null), scope = useMemo(() => all.projects.filter(item => project ? item.key === project : !item.archived), [all.projects, project]), names = new Map(scope.length > 1 ? scope.map(item => [item.key, item.name]) : []);
  const done = useMemo(() => { const own = new Set(scope.map(item => item.key)); return facts.cards.filter(card => card.end === "done" && own.has(card.task.project) && card.at).sort((a, b) => b.at - a.at); }, [facts.cards, scope]);
  const weeks = useMemo(() => { const starts = all.weeks.map(at => Date.parse(at)); return starts.map((_, i) => weekOf(scope, all.spent, done, starts, i)); }, [all.weeks, all.spent, scope, done]), last = weeks.length - 1, chosen = all.weeks.includes(picked) ? all.weeks.indexOf(picked) : last;
  return (
    <div className="resultspage">
      <WhatYouGot done={done} blind={unseen(scope, "decisions")} all={all} names={names} project={project} now={now} />
      <div><Weeks weeks={weeks} starts={all.weeks} chosen={chosen} choose={choose} /><Week week={weeks[chosen]} start={all.weeks[chosen]} isLast={chosen === last} many={scope.length > 1} /></div>
    </div>
  );
}
