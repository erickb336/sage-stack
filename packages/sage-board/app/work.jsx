import { memo, useEffect, useMemo, useRef, useState } from "react";
import { listLink, milestoneLink, taskLink, workLink } from "./address.js";
import { Icon } from "./icons.jsx";
import { chiefName, controlsShown } from "./task.jsx";
import { ago, atLeast, plural } from "./time.js";
import { neverHidden, unseen } from "../../sage-core/board-page.mjs";
import { CANNOT_TELL, PRIORITIES, UP_NEXT, doesMore, doesNow, prName, questionText } from "../../sage-core/state-words.mjs";

const FOLD = 6, LONG = 12, LONG_FOLD = 5, LINES = 8, MORE_ROWS = 100, GROUPS = 12, MOVED_MS = 2000;
const COLUMNS = [["Up next", "next", "Next"], ["Plan", "plan", "Plan"], ["Build", "build", "Build"], ["Review", "review", "Review"], ["Done", "end", "Done"]];
export const TONE_OF_STEP = Object.fromEntries(COLUMNS.map(([step, tone]) => [step, tone]));
const PROBLEM = 1, NO_NAMES = new Map(), NO_MILESTONE = "No milestone", NO_PRIORITY = "No priority", DONE_TODAY = "Done today", onBoard = card => !card.task.ended || card.today;

function useKept(name, first) {
  const key = `board-work-${name}`, [value, setValue] = useState(() => { try { return JSON.parse(sessionStorage.getItem(key)) ?? first; } catch { return first; } });
  return [value, next => { setValue(next); try { sessionStorage.setItem(key, JSON.stringify(next)); } catch {} }];
}

const plain = text => ` ${text.toLowerCase().replace(/[\s·,.:;?!()“”"]+/g, " ").trim()}`;
const joined = texts => texts.filter(Boolean).map(plain).join(" |");
function indexOf(cards, context) {
  const states = new Set(), texts = cards.map(card => {
    const { task, step, today, end } = card, { project, tag, ask, same, text, quiet } = cardProps(card, context), waits = text === task.waits;
    const state = [stepGroup(card), end ? today && DONE_TODAY : step, !end && doesNow(task), tag, task.investigates && LOOKS, !waits && text, says(card) !== task.waits && says(card), quiet, task.pr && prName(task.pr), checksText(task), !task.milestone && NO_MILESTONE, !task.priority && NO_PRIORITY].filter(Boolean);
    for (const words of state) states.add(plain(words));
    return joined([...state, waits && text, task.name, task.id, project, task.milestone?.name, task.milestone?.id, task.priority, task.kind, chiefName(task.chief), task.pr && `pr${task.pr} #${task.pr}`, ask, same && sameText(same)]);
  });
  return { texts, states: [...states].join(" |") };
}
function partsOf(filter, states) {
  const words = plain(filter).trim().split(" "), parts = [];
  while (words.length) {
    let count = words.length;
    while (count > 1 && !states.includes(` ${words.slice(0, count).join(" ")}`)) count--;
    const part = words.splice(0, count).join(" ");
    parts.push(count > 1 ? ` ${part}` : part);
  }
  return parts;
}
function useFiltered(cards, context, filter) {
  const on = plain(filter) !== " ", index = useMemo(() => on ? indexOf(cards, context) : null, [cards, context.names, on]);
  return useMemo(() => {
    if (!index) return cards;
    const parts = partsOf(filter, index.states);
    return cards.filter((card, i) => parts.every(part => index.texts[i].includes(part)));
  }, [cards, index, filter]);
}

const placeText = (task, project) => [project, task.milestone?.name].filter(Boolean).map(controlsShown).join(" · ");
const LOOKS = "looks for the cause", sameText = name => `same file as ${name}`;
const looks = card => card.question ? "asks" : card.rank === PROBLEM ? "bad" : card.kind === "still" ? "still" : "";
const TONES = { asks: "am", bad: "rd" };
export const says = ({ text, working }) => text ?? (working > 0 ? `${plural(working, "agent")} at work` : "");

const Card = memo(function Card({ task, project, look, tag, tone, ask, same, text, quiet, open, stop, moved }) {
  return (
    <li><a className={`kc ${look}${moved ? " moved" : ""}`} href={taskLink(task.key)} data-task={task.key} data-nav tabIndex={stop ? 0 : -1} aria-current={open || undefined}>
      {tag && <span className={`ktag ${tone}`}>{tag}</span>}
      <b>{controlsShown(task.name)}</b>
      <span className="muted">{placeText(task, project)}</span>
      {ask && <span>{controlsShown(ask)}</span>}
      {task.investigates && <span className="muted">{LOOKS}</span>}
      {same && <span className="muted">{sameText(controlsShown(same))}</span>}
      <span className="kfoot"><span className="muted">{controlsShown(text)}{quiet && <><br />{quiet}</>}</span>{task.pr && <span className="lab">{prName(task.pr)}</span>}</span>
    </a></li>
  );
});

function sameFileAs(task, rows) {
  const [first, ...more] = task.ended ? [] : task.conflicts.map(item => rows.get(item.key)?.name).filter(Boolean);
  return first && more.length ? `${first} and ${more.length} more` : first;
}
function cardProps(card, { names, rows, now }) {
  const { task, tag, tone, quiet, question, problem } = card, askedAt = !problem && question?.need.askedAt;
  return { task, project: names.get(task.project), look: looks(card), tag, tone, ask: question && questionText(question.need, question.task), same: sameFileAs(task, rows), text: askedAt ? `asked ${ago(askedAt, now)}` : says(card), quiet };
}

function useMoved(cards) {
  const steps = useRef(null), [moved, setMoved] = useState(null);
  useEffect(() => {
    const before = steps.current, now = steps.current = new Map(cards.map(card => [card.task.key, card.step]));
    const card = before && cards.find(({ task, step }) => before.has(task.key) && before.get(task.key) !== step);
    if (card) setMoved({ key: card.task.key, text: `${card.task.name} moved to ${card.step}` });
  }, [cards]);
  useEffect(() => { const timer = moved && setTimeout(() => setMoved(null), MOVED_MS); return () => clearTimeout(timer); }, [moved]);
  return moved;
}

function milestoneLines(cards) {
  const lines = new Map();
  for (const { task } of cards) if (task.milestone) lines.set(task.milestone.key, { milestone: task.milestone, project: task.project, count: (lines.get(task.milestone.key)?.count ?? 0) + 1 });
  return [...lines.values()].sort((a, b) => b.count - a.count).slice(0, LINES);
}

function Column({ step, tone, cards, shown, all, setAll, context, scope, project, active }) {
  const name = step === "Done" ? DONE_TODAY : step, id = `col-${tone}`, asks = cards.filter(card => card.question).length, rest = cards.slice(shown.length), still = rest.filter(card => card.kind === "still").length;
  const unread = step === "Done" ? unseen(scope, "decisions") : unseen(scope), lines = step === UP_NEXT && cards.length > LONG && !all ? milestoneLines(rest) : [];
  return (
    <section className={`kcol ${tone}${active ? " on" : ""}`} aria-labelledby={id} data-column={step}>
      <header><h2 id={id}>{name}</h2><span className="lab">{asks > 0 && <span className="am">{asks} for you<span> · </span></span>}{atLeast(cards.length, unread)}</span></header>
      {cards.length ? <ul>{shown.map(card => <Card key={card.task.key} {...cardProps(card, context)} open={context.open === card.task.key} stop={context.stop === card.task.key} moved={context.moved?.key === card.task.key} />)}</ul>
        : <p className="muted kno">{unread ? CANNOT_TELL : step === "Done" ? "Nothing is done yet today." : "No task here."}</p>}
      {lines.length > 0 && <><p className="lab kthen">then, by milestone</p>{lines.map(({ milestone, project: of, count }) => <a key={milestone.key} className="kms" href={milestoneLink(milestone.key)}><b>{controlsShown(milestone.name)}{context.names.has(of) && <span className="muted">{controlsShown(context.names.get(of))}</span>}</b><span className="lab">{count}</span></a>)}</>}
      {(rest.length > 0 || all) && <button type="button" className="kmore" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show ${rest.length} more${still ? `, ${still} with no agent` : ""}`}</button>}
      {step === "Done" && <a className="kmore" href={listLink("stats", project)}>Earlier results</a>}
    </section>
  );
}

const foldOf = (step, cards) => Math.max(step === UP_NEXT && cards.length > LONG ? LONG_FOLD : FOLD, cards.filter(neverHidden).length);
const ARROWS = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
function arrow(event) {
  const by = ARROWS[event.key], card = event.target.closest("[data-task]");
  if (!by || !card || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const columns = [...event.currentTarget.querySelectorAll("ul")].map(list => [...list.querySelectorAll("[data-task]")]).filter(list => list[0].getClientRects().length > 0);
  const x = columns.findIndex(list => list.includes(card)), y = columns[x].indexOf(card), to = columns[x + by[0]];
  event.preventDefault();
  const next = to?.[Math.min(to.length - 1, y + by[1])];
  next?.focus({ preventScroll: true }); next?.scrollIntoView({ block: "nearest" });
}

function Board({ cards, moved, context, scope, project }) {
  const [unfolded, setUnfolded] = useKept("unfolded", []), [picked, pick] = useKept("column", null), [focused, setFocused] = useState(null);
  const columns = COLUMNS.map(([step, tone, short]) => { const own = cards.filter(card => card.step === step), fold = foldOf(step, own), all = own.length > fold && unfolded.includes(step); return { step, tone, short, all, cards: own, shown: all ? own : own.slice(0, fold) }; });
  const asks = columns.map(column => column.cards.some(card => card.question)), first = asks.includes(true) ? asks.indexOf(true) : [3, 2, 1, 0, 4].find(i => columns[i].cards.length) ?? 0, active = picked ?? first;
  const shown = columns.flatMap(column => column.shown), stop = shown.find(card => card.task.key === focused) ?? columns[active].shown[0] ?? shown[0];
  return <>
    <div className="ktabs" role="group" aria-label="Column">{columns.map(({ step, short, cards }, i) => <button type="button" key={step} aria-pressed={active === i} onClick={() => { pick(i); setFocused(null); }} aria-label={`${step === "Done" ? DONE_TODAY : step}, ${plural(cards.length, "task")}${asks[i] ? ", needs you" : ""}`}><b>{cards.length}</b>{short}{asks[i] && <i className="amdot" />}</button>)}</div>
    <div className="kan" role="group" aria-label="Task board. The arrow keys move between the cards." onKeyDown={arrow} onFocus={event => { const key = event.target.dataset.task; if (key) setFocused(key); }}>
      {columns.map((column, i) => <Column key={column.step} {...column} active={active === i} setAll={all => setUnfolded(all ? [...unfolded, column.step] : unfolded.filter(step => step !== column.step))} context={{ ...context, moved, stop: stop?.task.key }} scope={scope} project={project} />)}
    </div>
  </>;
}

const STEPS = ["Plan", "Build", "Review", "Done"];
export const barLook = card => looks(card) || TONE_OF_STEP[card.step];
export function StepBars({ task, step, look, children }) {
  const steps = task.investigates ? STEPS.slice(1) : STEPS, at = steps.indexOf(step);
  return <span className="bars">{steps.map((name, i) => <span key={name} className={i === at && !task.ended ? "at" : undefined}><i className={task.ended || i < at ? "past" : i === at ? look : undefined} />{children?.(name)}</span>)}</span>;
}

export const checksText = ({ ci, cycles: { clean, required }, state, ended }) => ended ? "" : [ci && `checks ${ci}`, state !== "repairing" && clean !== null && `${clean} of ${plural(required, "cycle")} clean`].filter(Boolean).join(" · ");
const Row = memo(function Row({ task, place, step, look, text, quiet, open }) {
  const more = doesMore(task);
  return (
    <li><a className="wr" href={taskLink(task.key)} data-task={task.key} data-nav aria-current={open || undefined}>
      <span><b>{controlsShown(task.name)}</b>{place && <span className="muted">{place}</span>}</span>
      <span className="wsteps">{!task.ended && step !== UP_NEXT && <><StepBars task={task} step={step} look={look} /><span className="muted">{step}{more && `, ${more}`}</span></>}</span>
      <span className={`wpr ${task.pr ? "muted" : "lab"}`}>{task.pr ? [prName(task.pr), checksText(task)].filter(Boolean).join(" · ") : [task.priority, task.kind].filter(Boolean).join(" · ")}</span>
      <span className={`wtext ${TONES[look] ?? "muted"}`}>{controlsShown(text)}{quiet && <><br />{quiet}</>}</span>
    </a></li>
  );
});

const MOVED = "Moved to the shared logbook";
const STEP_GROUPS = [
  ["Needs you", "am", card => card.question],
  [MOVED, "", card => card.end === "moved"],
  ["Stopped by you", "", card => card.end === "stopped"],
  [DONE_TODAY, "", card => card.today],
  ["Done earlier", "", card => card.end],
  ["Stopped or cannot start", "rd", card => card.rank === PROBLEM],
  ["Ready to merge", "", card => card.task.ready],
  ["No agent works on it now", "", card => card.kind === "still"],
  ["Fixing a problem", "rd", card => card.task.state === "repairing"],
  ["In review", "", card => card.step === "Review"],
  ["Building", "", card => card.step === "Build"],
  ["Planning", "", card => card.step === "Plan"],
  ["Not started", "", () => true],
];
const SHOWN_AS = ["Needs you", "Stopped or cannot start", "Ready to merge", "Fixing a problem", "In review", "Building", "Planning", "No agent works on it now", "Not started", DONE_TODAY, "Done earlier", "Stopped by you", MOVED];
const stepGroup = card => STEP_GROUPS.find(([, , fits]) => fits(card))[0];
const last = (list, value) => list.indexOf(value) + 1 || list.length + 1;
const GROUPINGS = {
  step: ["Step", stepGroup, (a, b) => SHOWN_AS.indexOf(a) - SHOWN_AS.indexOf(b)],
  milestone: ["Milestone", card => card.task.milestone?.key ?? "", (a, b) => (a === "") - (b === "")],
  priority: ["Priority", card => card.task.priority ?? NO_PRIORITY, (a, b) => last(PRIORITIES, a) - last(PRIORITIES, b)],
  chief: ["Chief", card => chiefName(card.task.chief), (a, b) => a.localeCompare(b)],
};
const TONE_OF_GROUP = Object.fromEntries(STEP_GROUPS.map(([name, tone]) => [name, tone]));

export const doneText = ({ own, done, total, stopped, moved }) => [(total > 0 || !own.length) && `${done} of ${plural(total, "task")} done`, stopped > 0 && `${stopped} stopped`, moved > 0 && `${moved} moved to the shared logbook`].filter(Boolean).join(", ");
function Group({ name, milestone, cards, limit, showMore, context }) {
  const shown = cards.slice(0, limit), place = milestone && context.names.get(cards[0].task.project);
  return (
    <section className="nc wgroup" aria-label={name}>
      <div className="nh"><h2 className={TONE_OF_GROUP[name]}>{controlsShown(name)}{place && <span className="muted"> · {controlsShown(place)}</span>}<span className="lab">{cards.length}</span></h2>{milestone && <a className="pill" href={milestoneLink(milestone.key)}>{doneText(context.progress(milestone.key))}</a>}</div>
      <ul>{shown.map(card => <Row key={card.task.key} task={card.task} place={milestone ? null : placeText(card.task, context.names.get(card.task.project))} step={card.step} look={barLook(card)} text={says(card)} quiet={card.quiet} open={context.open === card.task.key} />)}</ul>
      {cards.length > shown.length && <button type="button" className="kmore" onClick={() => showMore(shown.length + MORE_ROWS)}>Show {Math.min(MORE_ROWS, cards.length - shown.length)} more</button>}
    </section>
  );
}

function List({ cards, by, context }) {
  const [limits, setLimits] = useKept("rows", {}), [most, setMost] = useKept("groups", GROUPS), [, keyOf, order] = GROUPINGS[by];
  const groups = useMemo(() => { const found = new Map(); for (const card of cards) (found.get(keyOf(card)) ?? found.set(keyOf(card), []).get(keyOf(card))).push(card); return [...found].sort(([a], [b]) => order(a, b)); }, [cards, by]);
  return <>
    {groups.slice(0, most).map(([key, own]) => {
      const milestone = by === "milestone" ? own[0].task.milestone : null, id = `${by} ${key}`;
      return <Group key={id} name={by === "milestone" ? milestone?.name ?? NO_MILESTONE : key} milestone={milestone} cards={own} limit={limits[id] ?? FOLD} showMore={limit => setLimits({ ...limits, [id]: limit })} context={context} />;
    })}
    {groups.length > most && <button type="button" className="kmore" onClick={() => setMost(groups.length)}>Show {plural(groups.length - most, "more group")}</button>}
  </>;
}

export function Work({ facts, page, project, now }) {
  const [filter, setFilter] = useKept("filter", ""), [by, setBy] = useKept("group", "step"), { view, open } = page, moved = useMoved(facts.cards);
  const names = useMemo(() => new Map(facts.model.projects.map(item => [item.key, item.name])), [facts.model.projects]), scope = useMemo(() => project ? [project] : [...facts.live.values()], [project, facts.live]), own = useMemo(() => facts.cards.filter(card => project ? card.task.project === project.key : facts.live.has(card.task.project)), [facts, project]);
  const context = { open, rows: facts.tasks, now, names: project ? NO_NAMES : names, progress: facts.progress };
  const found = useFiltered(own, { ...context, names }, filter), cards = useMemo(() => view ? found : found.filter(onBoard), [found, view]), inList = filter.trim() ? found.length - cards.length : 0;
  const more = inList > 0 && <p className="in-list">{cards.length ? plural(inList, "more match is", "more matches are") : plural(inList, "match is", "matches are")} only in the list. <a className="lnk" href={workLink({ view: "list", project: project?.key, open })}>Open the list</a></p>;
  return <>
    <div className="tools">
      <div className="pills" role="group" aria-label="View">{[["Board"], ["List", "list"]].map(([name, to]) => <a key={name} className="pillopt" href={workLink({ view: to, project: project?.key, open })} aria-current={view === to ? "true" : undefined}>{name}</a>)}</div>
      {view && <div className="pills" role="group" aria-label="Group by">{Object.entries(GROUPINGS).map(([key, [name]]) => <button key={key} type="button" className="pillopt" aria-pressed={by === key} onClick={() => setBy(key)}>{name}</button>)}</div>}
      <label className="find"><Icon name="find" /><span className="sr">Filter</span><input type="search" value={filter} onChange={event => setFilter(event.target.value)} placeholder="Filter: a name, 32, P0, bug, Codex" autoComplete="off" /></label>
      <span className="lab" role="status">{atLeast(cards.filter(card => !card.task.ended).length, unseen(scope))} open</span>
    </div>
    <p className="sr" role="status">{moved?.text}</p>
    {filter.trim() && !cards.length ? <section className="nc none-found" data-home=".find input"><h2>{inList ? "No match on the board." : `No task${project ? ` of ${controlsShown(project.name)}` : ""} matches.`}</h2>{more}<button type="button" className="lnk" onClick={() => setFilter("")}>Clear the filter</button></section>
      : view ? <List cards={cards} by={by} context={context} /> : <>{more}<Board cards={cards} moved={moved} context={context} scope={scope} project={project?.key} /></>}
  </>;
}

export const WorkLoading = () => (
  <div role="status"><span className="sr">The board reads your projects. This takes a few seconds.</span>
    <div className="kan" aria-hidden="true">{COLUMNS.map(([step, tone]) => <section key={step} className={`kcol ${tone}${tone === "build" ? " on" : ""}`}><header><h2>{step === "Done" ? DONE_TODAY : step}</h2></header><i className="sk" /><i className="sk" /><i className="sk" /></section>)}</div>
  </div>
);
