import { memo, useEffect, useMemo, useRef, useState } from "react";
import { post, useAccess } from "./actions.jsx";
import { listLink, taskLink } from "./address.js";
import { RunTime, span } from "./agent.jsx";
import { useNeedsLink } from "./answers.jsx";
import { Dialog } from "./dialog.jsx";
import { Icon } from "./icons.jsx";
import { ofChief } from "./task.jsx";
import { clock, plural, when } from "./time.js";
import { Guides } from "./guides.jsx";
import { says } from "./work.jsx";
import { byTime, unseen } from "../../sage-core/board-page.mjs";
import { CANNOT_TELL, CHIEF_LOOK, MARKS, UNKNOWN, agentNote, agentWord, andOf, cap, chiefMark, chiefName, isStopped as hasStopped, stoppedAt } from "../../sage-core/state-words.mjs";

const TASKS = 12, ROWS = 6, SOME = 40, CHIEFS = 12, FILTER_KEY = "board-chief", NAME_MAX = 60;
const NO_NOTE = [null, ""], noteOf = run => agentNote(run) ?? NO_NOTE, inTrouble = run => noteOf(run)[1] === "rd";

const Agent = memo(function Agent({ run }) {
  const [note, tone] = noteOf(run);
  return (
    <a className="hp" href={taskLink(run.task.key, run.id)} data-run={run.id} data-nav>
      <span>{cap(agentWord(run.role))}{run.candidate && <span className="muted"> · candidate {run.candidate}</span>}</span>
      <span className="lab"><RunTime run={run} /></span>
      {note && <span className={tone || "muted"}>{note}</span>}
    </a>
  );
});

const Head = memo(function Head({ task, step, place, text, tone }) {
  return (
    <a className="ahead" href={taskLink(task.key)} data-task={task.key} data-nav>
      <h2>{task.name}</h2><span className="muted">{step}</span>
      <span className="muted">{place && `${place} · `}<span className={tone}>{text}</span></span>
    </a>
  );
});

function TaskCard({ card, runs, bad, place }) {
  const [most, setMost] = useState(ROWS), hidden = runs.length - most;
  return (
    <section className={bad ? "nc bad" : "nc"} aria-label={card.task.name}>
      <Head task={card.task} step={card.step} place={place} text={says(card)} tone={card.question ? "am" : card.kind === "problem" ? "rd" : undefined} />
      {runs.slice(0, most).map(run => <Agent key={run.key} run={run} />)}
      {hidden > 0 && <button type="button" className="kmore" onClick={() => setMost(most + SOME)}>Show {plural(Math.min(SOME, hidden), "more agent")}{hidden > SOME && ` of ${hidden}`}</button>}
    </section>
  );
}

const urgency = item => item.bad ? 0 : item.card.question ? 1 : 2;
const byRole = (a, b) => (b.role === "lead") - (a.role === "lead") || a.key.localeCompare(b.key, "en", { numeric: true });
function atWork(all, facts, inScope) {
  const byTask = new Map();
  for (const run of all.agents.flatMap(book => book.runs)) (byTask.get(run.task.key) ?? byTask.set(run.task.key, []).get(run.task.key)).push(run);
  const items = [...byTask].map(([key, runs]) => ({ card: facts.byKey.get(key), runs: [...runs].sort(byRole), bad: runs.some(inTrouble) })).filter(({ card }) => inScope(card.task));
  const waits = items.filter(({ card, runs }) => runs.every(run => run.status === "queued") && card.kind !== "problem");
  return { waits, cards: items.filter(item => !waits.includes(item)).sort((a, b) => urgency(a) - urgency(b) || byTime(a.card, b.card)) };
}

function useSeats(cards, facts, inView) {
  const [seats, setSeats] = useState([]), now = new Map(cards.map(item => [item.card.task.key, item])), kept = seats.filter(key => { const card = facts.byKey.get(key); return now.has(key) || card?.end === null && inView(card.task); }), next = [...kept, ...[...now.keys()].filter(key => !kept.includes(key))];
  if (next.join() !== seats.join()) setSeats(next);
  return next.map(key => now.get(key) ?? { card: facts.byKey.get(key), runs: [], bad: false });
}

function useChiefFilter() {
  const [filter, setFilter] = useState(() => { try { return sessionStorage.getItem(FILTER_KEY); } catch { return null; } });
  const set = value => { setFilter(value); try { value ? sessionStorage.setItem(FILTER_KEY, value) : sessionStorage.removeItem(FILTER_KEY); } catch {} };
  return [filter, set];
}

const isStopped = chief => ["stopped", "ended"].includes(chiefMark(chief));
const lookOf = chief => chief.waitsForOwner ? [`${MARKS["needs you"]} waits for you`, "am"] : CHIEF_LOOK[chiefMark(chief)];
const tasksOf = ({ open, blind }) => plural(open, "task", "tasks", blind);
const asks = chief => chief.autopilot === false && !chief.silent && !isStopped(chief);

function Chief({ item, now, chosen, more }) {
  const { chief, title, call, stop } = item, [look, tone] = lookOf(chief);
  return (
    <li><button type="button" className="chf" aria-current={chosen || undefined} aria-haspopup="dialog" data-chief={chief.key} data-nav onClick={() => more(chief.key)}>
      <span className="nh"><b>{title}</b><span className={`lab ${tone}`}>{look}{chiefMark(chief) === "quiet" && ` ${span(Date.parse(now) - Date.parse(chief.heartbeat))}`}</span></span>
      <span className="muted">{[call, asks(chief) && "asks before a merge", stop ? `${plural(stop.count, "task waits", "tasks wait")}` : tasksOf(item)].filter(Boolean).join(" · ")}</span>
    </button></li>
  );
}

function Rename({ chief }) {
  const [name, setName] = useState(chief.given), [said, setSaid] = useState(null);
  if (useAccess() !== "paired") return <p className="muted">Pair this browser to rename the chief. The menu says how.</p>;
  const save = async event => { event.preventDefault(); setSaid(await post("name", { logbook: chief.logbook, chief: chief.id, name })); };
  return (
    <form onSubmit={save} className="rename">
      <label>Name <input value={name} maxLength={NAME_MAX} onChange={event => setName(event.target.value)} placeholder="Empty: the default name" autoComplete="off" /></label>
      <button type="submit" className="b">Rename</button>
      {said && <p className={said.ok ? "done" : "refused"} role="status">{said.text}</p>}
    </form>
  );
}

function ChiefPanel({ item, now, chosen, choose, onClose }) {
  const { chief, title } = item, heading = useRef(null), [look, tone] = lookOf(chief);
  useEffect(() => { heading.current.focus(); }, []);
  const facts = [
    ["State", <><span className={tone}>{look}</span>{isStopped(chief) && ` since ${clock(stoppedAt(chief), now)}. Any free session can take its tasks, but not one that waits for your word.`}</>],
    ["Chief", [chief.named && chief.given, chiefName(chief.id, chief.provider)].filter(Boolean).join(" · ")],
    ["Started", chief.startedAt ? when(chief.startedAt) : UNKNOWN],
    ["Last active", chief.heartbeat ? clock(chief.heartbeat, now) : UNKNOWN],
    ["Tasks", `${tasksOf(item)} open`],
    chief.autopilot !== null && !chief.silent && ["Merges", `${chief.autopilot ? "By itself, when all checks pass" : "After your yes"}. You change this in its chat.`],
  ].filter(Boolean);
  return (
    <Dialog label="chief-h" onClose={onClose}>
      <div className="panel-top"><span className="muted">Chief</span><button type="button" className="icb" aria-label="Close" onClick={onClose}><Icon name="close" /></button></div>
      <div className="panel-in"><h2 id="chief-h" ref={heading} tabIndex={-1}>{title}</h2>
        <dl className="kv">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        <Rename chief={chief} />
        <div className="btns"><button type="button" className="b" onClick={() => { choose(chosen ? null : chief.key); onClose(); }}>{chosen ? "Show all tasks" : "Show only its tasks"}</button></div>
      </div>
    </Dialog>
  );
}

function Chiefs({ chiefs, chosen, more, now, blind }) {
  const [all, setAll] = useState(false), shown = all ? chiefs : chiefs.slice(0, CHIEFS), hidden = chiefs.length - shown.length;
  return (
    <section className="nc chiefs" aria-labelledby="chiefs-h">
      <h2 id="chiefs-h">Chiefs{" "}{chiefs.length > 0 && <span className="count">{chiefs.length}</span>}</h2>
      {chiefs.length ? <ul>{shown.map(item => <Chief key={item.chief.key} item={item} now={now} chosen={chosen === item.chief.key} more={more} />)}</ul> : <p className="muted">{blind ? CANNOT_TELL : "No chief works here now."}</p>}
      {hidden > 0 && <button type="button" className="kmore" onClick={() => setAll(true)}>Show {plural(hidden, "more chief")}</button>}
    </section>
  );
}

function Stops({ stops }) {
  const link = useNeedsLink();
  return stops.map(({ key, say, wait }) => <section key={key} className="nc bad" aria-label={say}><div className="nh"><h2>{say}</h2><a className="lnk" href={link({ q: key })} data-nav>What to do</a></div><p className="muted">{wait}</p></section>);
}

function mergesSay(chiefs) {
  const works = chiefs.filter(({ chief }) => !isStopped(chief)), asking = works.filter(({ chief }) => asks(chief));
  return !works.length || works.some(({ chief }) => chief.autopilot === null || chief.silent) ? "" : !asking.length ? " Merges are automatic." : asking.length === works.length ? " Each merge waits for your yes." : ` Merges are automatic, but not in ${andOf([...new Set(asking.map(({ chief, title, call }) => works.some(other => !asks(other.chief) && other.chief.project === chief.project) ? `${title} (${call})` : title))])}.`;
}

function Nobody({ still, blind, chief, project }) {
  const [say, more] = blind ? [CANNOT_TELL] : chief ? [`No agent works for ${chief.title} now.`] : ["No agent works here now.", still ? `${plural(still, "started task waits", "started tasks wait")} for an agent.` : "Agents start when a chief starts a task."];
  return <section className="nc"><p className="stand">{say}</p>{more && <p className="muted">{more}</p>}{still > 0 && !blind && <a className="lnk" href={listLink("work", project, "list")}>See your work</a>}</section>;
}

function AtWork({ page, views, all, facts, project, now }) {
  const [filter, choose] = useChiefFilter(), [opened, setOpened] = useState(null), [most, setMost] = useState(TASKS);
  const inScope = item => project ? item.project === project : facts.live.has(item.project), scope = all.projects.filter(item => inScope({ project: item.key })), blind = unseen(scope, "runs");
  const names = new Map(scope.length > 1 ? scope.map(item => [item.key, item.name]) : []), own = facts.cards.filter(card => !card.end && inScope(card.task)), stops = page.problems.filter(({ kind, state }) => kind === "chief" && state === "stopped");
  const chiefs = all.chiefs.filter(inScope).map(chief => ({ chief, title: scope.find(item => item.key === chief.project).name, call: chief.named ? `${chief.given} · ${chiefName(null, chief.provider)}` : chiefName(all.chiefs.some(other => other !== chief && other.project === chief.project && !isStopped(other)) ? chief.id : null, chief.provider),
    open: own.filter(card => ofChief(card.task, chief)).length, stop: stops.find(({ key }) => key === chief.key), blind: unseen(scope.filter(item => item.key === chief.project)) }))
    .filter(({ chief, open }) => open || chief.agents || !isStopped(chief)).sort((a, b) => isStopped(b.chief) - isStopped(a.chief) || a.title.localeCompare(b.title) || a.chief.key.localeCompare(b.chief.key, "en", { numeric: true }));
  const find = key => chiefs.find(({ chief }) => chief.key === key), only = find(filter), about = find(opened), chief = only?.chief ?? null;
  const inView = task => inScope(task) && ofChief(task, chief) && !stops.some(({ rows }) => rows.some(({ key }) => key === task.key));
  const { cards: working, waits } = useMemo(() => atWork(all, facts, inView), [all.agents, facts, page.problems, project, chief?.key]), cards = useSeats(working, facts, inView), hidden = cards.length - most, busy = working.map(({ runs }) => runs.filter(run => run.status === "running" && !hasStopped(run)).length).filter(Boolean), agents = busy.reduce((a, b) => a + b, 0);
  const [book] = all.agents, full = book && book.mac >= book.limit && waits.length;
  return <>
    <div className="tools">{views}<span className="muted">{!blind && `${agents ? `${plural(agents, "agent")} on ${plural(busy.length, "task")}.` : ""}${mergesSay(chiefs)}`}</span></div>
    {full > 0 && <p className="banner" role="status"><span><b>{plural(full, "task waits", "tasks wait")} for a free agent,</b> because {plural(book.limit, "agent")} is the most that you allow at once, in all projects together. {full === 1 ? "It" : "Each one"} starts by itself.</span></p>}
    <div className="agentspage">
      <Chiefs chiefs={chiefs} chosen={chief?.key} more={setOpened} now={now} blind={unseen(scope)} />
      <div>
        <Stops stops={stops} />
        {only && <p className="only">Only the tasks of the chief of {only.title}. <button type="button" className="lnk" onClick={() => choose(null)}>Show all tasks</button></p>}
        {cards.length ? <div className="acards">{cards.slice(0, most).map(({ card, runs, bad }) => <TaskCard key={card.task.key} card={card} runs={runs} bad={bad} place={names.get(card.task.project)} />)}</div>
          : <Nobody still={own.filter(card => card.kind === "still").length} blind={blind} chief={only} project={project} />}
        {hidden > 0 && <button type="button" className="kmore" onClick={() => setMost(most + SOME)}>Show {plural(Math.min(SOME, hidden), "more task")}{hidden > SOME && ` of ${hidden}`}</button>}
      </div>
    </div>
    {about && <ChiefPanel key={opened} item={about} now={now} chosen={opened === chief?.key} choose={choose} onClose={() => setOpened(null)} />}
  </>;
}

export function Agents({ view, ...rest }) {
  const link = to => listLink("agents", rest.project, to), guides = view === "guides";
  const views = <div className="pills" role="group" aria-label="View"><a className="pillopt" href={link()} aria-current={guides ? undefined : "true"}>At work</a><a className="pillopt" href={link("guides")} aria-current={guides ? "true" : undefined}>Guides</a></div>;
  return guides ? <><div className="tools">{views}</div><Guides all={rest.all} project={rest.project} /></> : <AtWork {...rest} views={views} />;
}
