import { memo, useEffect, useMemo, useRef, useState } from "react";
import { post, useAccess } from "./actions.jsx";
import { listLink, taskLink } from "./address.js";
import { span } from "./agent.jsx";
import { Dialog } from "./dialog.jsx";
import { Icon } from "./icons.jsx";
import { controlsShown, ofChief } from "./task.jsx";
import { atLeast, clock, plural, when } from "./time.js";
import { Timed } from "./use-model.js";
import { Guides } from "./guides.jsx";
import { says } from "./work.jsx";
import { byTime, unseen } from "../../sage-core/board-page.mjs";
import { CANNOT_TELL, CHIEF_LOOK, MARKS, UNKNOWN, agentNote, agentWord, cap, chiefMark, chiefName, pickupNotes, stoppedAt } from "../../sage-core/state-words.mjs";

const TASKS = 12, ROWS = 6, SOME = 40, CHIEFS = 5, FILTER_KEY = "board-chief", NAME_MAX = 60;
const NO_NOTE = [null, ""], noteOf = run => agentNote(run) ?? NO_NOTE, inTrouble = run => noteOf(run)[1] === "rd";

const Agent = memo(function Agent({ run }) {
  const [note, tone] = noteOf(run);
  return (
    <a className="hp" href={taskLink(run.task.key, run.id)} data-run={run.id} data-nav>
      <span>{controlsShown(cap(agentWord(run.role)))}{run.candidate && <span className="muted"> · candidate {controlsShown(run.candidate)}</span>}</span>
      <span className="lab">{run.status !== "queued" && <Timed>{now => run.ended ? clock(run.ended, now) : span(Date.parse(now) - Date.parse(run.started))}</Timed>}</span>
      {note && <span className={tone || "muted"}>{note}</span>}
    </a>
  );
});

const Head = memo(function Head({ task, step, place, text, tone }) {
  return (
    <a className="ahead" href={taskLink(task.key)} data-task={task.key} data-nav>
      <h2>{controlsShown(task.name)}</h2><span className="pill">{step}</span>
      <span className="muted">{place && `${controlsShown(place)} · `}<span className={tone}>{controlsShown(text)}</span></span>
    </a>
  );
});

function TaskCard({ card, runs, bad, place }) {
  const [most, setMost] = useState(ROWS), hidden = runs.length - most;
  return (
    <section className={bad ? "nc bad" : "nc"} aria-label={controlsShown(card.task.name)}>
      <Head task={card.task} step={card.step} place={place} text={says(card)} tone={card.question ? "am" : card.kind === "problem" ? "rd" : undefined} />
      {runs.slice(0, most).map(run => <Agent key={run.key} run={run} />)}
      {hidden > 0 && <button type="button" className="kmore" onClick={() => setMost(most + SOME)}>Show {plural(Math.min(SOME, hidden), "more agent")}{hidden > SOME && ` of ${hidden}`}</button>}
    </section>
  );
}

const urgency = item => item.bad ? 0 : item.card.question ? 1 : 2;
const byRole = (a, b) => (b.role === "lead") - (a.role === "lead") || inTrouble(b) - inTrouble(a);
function atWork(all, facts, inScope) {
  const byTask = new Map();
  for (const run of all.agents.flatMap(book => book.runs)) (byTask.get(run.task.key) ?? byTask.set(run.task.key, []).get(run.task.key)).push(run);
  const items = [...byTask].map(([key, runs]) => ({ card: facts.byKey.get(key), runs: [...runs].sort(byRole), bad: runs.some(inTrouble) })).filter(({ card }) => inScope(card.task));
  const waits = items.filter(({ runs }) => runs.every(run => run.status === "queued"));
  return { waits, cards: items.filter(item => !waits.includes(item)).sort((a, b) => urgency(a) - urgency(b) || byTime(a.card, b.card)) };
}

function useChiefFilter() {
  const [filter, setFilter] = useState(() => { try { return sessionStorage.getItem(FILTER_KEY); } catch { return null; } });
  const set = value => { setFilter(value); try { value ? sessionStorage.setItem(FILTER_KEY, value) : sessionStorage.removeItem(FILTER_KEY); } catch {} };
  return [filter, set];
}

const isStopped = chief => ["stopped", "ended"].includes(chiefMark(chief));
const lookOf = chief => chief.waitsForOwner ? [`${MARKS["needs you"]} waits for you`, "am"] : CHIEF_LOOK[chiefMark(chief)];
const titleOf = chief => controlsShown(chief.named ? chief.given : chiefName(chief.id, chief.provider));
const tasksOf = ({ open, blind }) => `${atLeast(open, blind)} ${open === 1 && !blind ? "task" : "tasks"}`;
const mergesOf = chief => chief.autopilot === null ? null : chief.autopilot ? "merges by itself" : "merges after your yes";

function Chief({ item, now, chosen, choose, more }) {
  const { chief, place } = item, [look, tone] = lookOf(chief), pickups = pickupNotes(chief, at => clock(at, now));
  return (
    <li>
      <button type="button" className="chf" aria-pressed={chosen} data-chief={chief.key} onClick={() => choose(chosen ? null : chief.key)}>
        <span className="nh"><b>{titleOf(chief)}</b><span className={`lab ${tone}`}>{look}</span></span>
        <span className="muted">{[chief.named && chiefName(chief.id, chief.provider), place && controlsShown(place), tasksOf(item), isStopped(chief) ? `since ${clock(stoppedAt(chief), now)}` : mergesOf(chief)].filter(Boolean).join(" · ")}</span>
        {pickups && <span className="muted">{cap(pickups)}</span>}
      </button>
      <button type="button" className="lnk" aria-label={`More and rename: ${titleOf(chief)}`} aria-haspopup="dialog" onClick={() => more(chief.key)}>More and rename</button>
    </li>
  );
}

function Rename({ chief }) {
  const [name, setName] = useState(chief.given), [said, setSaid] = useState(null);
  if (useAccess() !== "paired") return <p className="muted">Pair this browser to rename the chief. The board menu says how.</p>;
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
  const { chief, place } = item, heading = useRef(null), [look, tone] = lookOf(chief), pickups = pickupNotes(chief, at => clock(at, now));
  useEffect(() => { heading.current.focus(); }, []);
  const facts = [
    ["State", <><span className={tone}>{look}</span>{isStopped(chief) && ` since ${clock(stoppedAt(chief), now)}. Any free session can take its tasks.`}</>],
    chief.named && ["Chief", chiefName(chief.id, chief.provider)],
    place && ["Project", controlsShown(place)],
    ["Started", chief.startedAt ? when(chief.startedAt) : UNKNOWN],
    ["Last act", chief.heartbeat ? clock(chief.heartbeat, now) : UNKNOWN],
    ["Tasks", `${tasksOf(item)} open`],
    mergesOf(chief) && ["Merges", `${chief.autopilot ? "By itself, when all checks pass" : "After your yes"}. You change this in its chat.`],
    pickups && ["Tasks moved", cap(pickups)],
  ].filter(Boolean);
  return (
    <Dialog label="chief-h" onClose={onClose}>
      <div className="panel-top"><span className="muted">Chief</span><button type="button" className="icb" aria-label="Close" onClick={onClose}><Icon name="close" /></button></div>
      <div className="panel-in"><h2 id="chief-h" ref={heading} tabIndex={-1}>{titleOf(chief)}</h2>
        <dl className="kv">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        <Rename chief={chief} />
        <div className="btns"><button type="button" className="b" onClick={() => { choose(chosen ? null : chief.key); onClose(); }}>{chosen ? "Show all tasks" : "Show only its tasks"}</button></div>
      </div>
    </Dialog>
  );
}

function Chiefs({ chiefs, chosen, choose, more, now, blind }) {
  const [all, setAll] = useState(false), shown = all ? chiefs : chiefs.slice(0, CHIEFS), hidden = chiefs.length - shown.length;
  return (
    <section className="nc chiefs" aria-labelledby="chiefs-h">
      <h2 id="chiefs-h">Chiefs</h2>
      {chiefs.length ? <ul>{shown.map(item => <Chief key={item.chief.key} item={item} now={now} chosen={chosen === item.chief.key} choose={choose} more={more} />)}</ul> : <p className="muted">{blind ? CANNOT_TELL : "No chief works here now."}</p>}
      {hidden > 0 && <button type="button" className="kmore" onClick={() => setAll(true)}>Show {plural(hidden, "more chief")}</button>}
    </section>
  );
}

function Nobody({ still, blind, chief, project }) {
  const [say, more] = blind ? [CANNOT_TELL] : chief ? [`No agent works for ${titleOf(chief)} now.`] : ["No agent works here now.", still ? `${plural(still, "started task waits", "started tasks wait")} for an agent.` : "Agents start when a chief starts a task."];
  return <section className="nc"><p className="stand">{say}</p>{more && <p className="muted">{more}</p>}{still > 0 && !blind && <a className="lnk" href={listLink("work", project, "list")}>See your work</a>}</section>;
}

function AtWork({ all, facts, project, now }) {
  const [filter, choose] = useChiefFilter(), [opened, setOpened] = useState(null), [most, setMost] = useState(TASKS);
  const inScope = item => project ? item.project === project : facts.live.has(item.project), scope = all.projects.filter(item => inScope({ project: item.key })), blind = unseen(scope, "runs");
  const names = new Map(scope.length > 1 ? scope.map(item => [item.key, item.name]) : []), own = facts.cards.filter(card => !card.end && inScope(card.task));
  const chiefs = all.chiefs.filter(inScope).map(chief => ({ chief, place: names.get(chief.project), open: own.filter(card => ofChief(card.task, chief)).length, blind: unseen(scope.filter(item => item.key === chief.project)) }))
    .filter(({ chief, open }) => open || chief.agents || !isStopped(chief)).sort((a, b) => isStopped(a.chief) - isStopped(b.chief));
  const find = key => chiefs.find(({ chief }) => chief.key === key), chief = find(filter)?.chief ?? null, about = find(opened);
  const { cards, waits } = useMemo(() => atWork(all, facts, task => inScope(task) && ofChief(task, chief)), [all.agents, facts, project, chief?.key]), hidden = cards.length - most;
  const [book] = all.agents, full = book && book.mac >= book.limit && waits.length;
  return <>
    {full > 0 && <p className="banner" role="status"><span><b>{plural(full, "task waits", "tasks wait")} for a free agent.</b> {book.mac} of {book.limit} agents work on this Mac now. {full === 1 ? "It" : "Each one"} starts by itself when a place is free.</span></p>}
    <div className="agentspage">
      <Chiefs chiefs={chiefs} chosen={chief?.key} choose={choose} more={setOpened} now={now} blind={unseen(scope)} />
      <div>
        {chief && <p className="only">Only the tasks of {titleOf(chief)}. <button type="button" className="lnk" onClick={() => choose(null)}>Show all tasks</button></p>}
        {cards.length ? <div className="acards">{cards.slice(0, most).map(({ card, runs, bad }) => <TaskCard key={card.task.key} card={card} runs={runs} bad={bad} place={names.get(card.task.project)} />)}</div>
          : <Nobody still={own.filter(card => card.count === "still").length} blind={blind} chief={chief} project={project} />}
        {hidden > 0 && <button type="button" className="kmore" onClick={() => setMost(most + SOME)}>Show {plural(Math.min(SOME, hidden), "more task")}{hidden > SOME && ` of ${hidden}`}</button>}
      </div>
    </div>
    {about && <ChiefPanel key={opened} item={about} now={now} chosen={opened === chief?.key} choose={choose} onClose={() => setOpened(null)} />}
  </>;
}

export function Agents({ view, ...page }) {
  const link = to => listLink("agents", page.project, to), guides = view === "guides";
  return <>
    <div className="tools"><div className="pills" role="group" aria-label="View"><a className="pillopt" href={link()} aria-current={guides ? undefined : "true"}>At work</a><a className="pillopt" href={link("guides")} aria-current={guides ? "true" : undefined}>Guides</a></div></div>
    {guides ? <Guides all={page.all} project={page.project} /> : <AtWork {...page} />}
  </>;
}
