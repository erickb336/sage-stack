import { memo, useEffect, useMemo, useRef, useState } from "react";
import { listLink, milestoneLink, taskLink, workLink } from "./address.js";
import { Icon } from "./icons.jsx";
import { COUNTS, Lines } from "./now.jsx";
import { chiefName, controlsShown } from "./task.jsx";
import { askedText, atLeast, plural } from "./time.js";
import { Timeline, useAxis } from "./timeline.jsx";
import { Asked } from "./use-model.js";
import { byTime, neverHidden, unseen } from "../../sage-core/board-page.mjs";
import { CANNOT_TELL, FREE, PRIORITIES, UP_NEXT, cap, doesMore, doesNow, prName, questionText } from "../../sage-core/state-words.mjs";

const FOLD = 6, LONG = 12, LONG_FOLD = 5, LINES = 8, MORE_ROWS = 100, GROUPS = 12, TIME_ROWS = 20, SOME = 40, MOVED_MS = 2000, FILTER_MAX = 80;
const COLUMNS = [["Up next", "next", "Next"], ["Plan", "plan", "Plan"], ["Build", "build", "Build"], ["Review", "review", "Review"], ["Done", "end", "Done"]];
export const TONE_OF_STEP = Object.fromEntries(COLUMNS.map(([step, tone]) => [step, tone]));
const PROBLEM = 1, NO_NAMES = new Map(), NO_MILESTONE = "No milestone", NO_PRIORITY = "No priority", DONE_TODAY = "Done today";

export function useKept(name, first) {
  const key = `board-work-${name}`, [value, setValue] = useState(() => { try { return JSON.parse(sessionStorage.getItem(key)) ?? first; } catch { return first; } });
  return [value, next => { setValue(next); try { sessionStorage.setItem(key, JSON.stringify(next)); } catch {} }];
}

export const plain = text => ` ${text.toLowerCase().replace(/[\s·,.:;?!()“”"]+/g, " ").trim()}`;
const joined = texts => texts.filter(Boolean).map(plain).join(" |");
function indexOf(cards, context) {
  const states = new Set(), texts = cards.map(card => {
    const { task, step, today, end } = card, { place, tag, ask, same, text, askedAt, quiet } = cardProps(card, context), waits = text === task.waits;
    const state = [stepGroup(card), end ? today && DONE_TODAY : step, !end && doesNow(task), tag, task.investigates && LOOKS, !waits && !card.finish?.high && text, quiet, task.pr && prName(task.pr), checksText(task), !task.milestone && NO_MILESTONE, !task.priority && NO_PRIORITY].filter(Boolean);
    for (const words of state) states.add(plain(words));
    return joined([...state, waits && text, askedAt && askedText(askedAt, new Date().toISOString()), task.name, task.id, place, task.milestone?.id, task.priority, task.kind, chiefName(task.chief), task.pr && `pr${task.pr} #${task.pr}`, ask, same && sameText(same)]);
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
export const says = ({ more, text }) => [more, text].filter(Boolean).join(" · ");
const looks = card => card.question ? "asks" : card.rank === PROBLEM ? "bad" : card.kind === "still" ? "still" : "";
const TONES = { asks: "am", bad: "rd" };

const Card = memo(function Card({ task, place, look, tag, tone, ask, same, elsewhere, text, askedAt, quiet, open, stop, moved }) {
  return (
    <li><a className={`kc ${look}${moved ? " moved" : ""}`} href={taskLink(task.key)} data-task={task.key} data-nav tabIndex={stop ? 0 : -1} aria-current={open || undefined}>
      {tag && <span className={`ktag ${tone}`}>{tag}</span>}
      <b>{controlsShown(task.name)}</b>
      {place && <span className="muted">{place}</span>}
      {ask && <span>{controlsShown(ask)}</span>}
      {task.investigates && <span className="muted">{LOOKS}</span>}
      {same && <span className="muted">{sameText(controlsShown(same))}</span>}
      {elsewhere && <span className="muted">{controlsShown(elsewhere)}</span>}
      {(text || task.pr) && <span className="kfoot"><span className="muted">{askedAt ? <Asked at={askedAt} /> : controlsShown(text)}{quiet && <><br />{quiet}</>}</span>{task.pr && <span className="lab">{prName(task.pr)}</span>}</span>}
    </a></li>
  );
});

function sameFileAs(task, rows) {
  const [first, ...more] = task.ended ? [] : task.conflicts.map(item => rows.get(item.key)?.name).filter(Boolean);
  return first && more.length ? `${first} and ${more.length} more` : first;
}
function cardProps(card, { names, rows }) {
  const { task, tag, tone, text, quiet, question } = card;
  return { task, place: placeText(task, names.get(task.project)), look: looks(card) || (tone === "gd" ? "good" : ""), tag, tone, ask: question && questionText(question.need, question.task), same: sameFileAs(task, rows), text, askedAt: question?.need.askedAt, quiet };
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

const countOf = cards => cards.filter(card => !card.end || card.today).length;
function Column({ step, tone, cards, shown, all, setAll, context, scope, project, active }) {
  const name = step === "Done" ? DONE_TODAY : step, id = `col-${tone}`, asks = cards.filter(card => card.question).length, rest = cards.slice(shown.length), still = rest.filter(card => card.kind === "still").length;
  const unread = step === "Done" ? unseen(scope, "decisions") : unseen(scope), lines = step === UP_NEXT && cards.length > LONG && !all ? milestoneLines(rest) : [];
  return (
    <section className={`kcol ${tone}${active ? " on" : ""}`} aria-labelledby={id} data-column={step}>
      <header><h2 id={id}>{name}</h2><span className="lab">{asks > 0 && <span className="am">{asks} for you<span> · </span></span>}{atLeast(countOf(cards), unread)}</span></header>
      {cards.length ? <ul>{shown.map(card => <Card key={card.task.key} {...cardProps(card, context)} open={context.open === card.task.key} stop={context.stop === card.task.key} moved={context.moved?.key === card.task.key} />)}</ul>
        : <p className="muted kno">{unread ? CANNOT_TELL : step === "Done" ? "Nothing is done yet today." : "No task here."}</p>}
      {lines.length > 0 && <><p className="lab kthen">then, by milestone</p>{lines.map(({ milestone, project: of, count }) => <a key={milestone.key} className="kms" href={milestoneLink(milestone.key)}><b>{controlsShown(milestone.name)}{context.names.has(of) && <span className="muted">{controlsShown(context.names.get(of))}</span>}</b><span className="lab">{count}</span></a>)}</>}
      {(rest.length > 0 || all) && <button type="button" className="kmore" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show ${rest.length} more${still ? `, ${still} with no agent` : ""}`}</button>}
      {step === "Done" && <a className="kmore" href={listLink("results", project)}>Earlier results</a>}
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
    <div className="ktabs" role="group" aria-label="Column">{columns.map(({ step, short, cards }, i) => <button type="button" key={step} aria-pressed={active === i} onClick={() => { pick(i); setFocused(null); }} aria-label={`${step === "Done" ? DONE_TODAY : step}, ${plural(countOf(cards), "task")}${asks[i] ? ", needs you" : ""}`}><b>{countOf(cards)}</b>{short}{asks[i] && <i className="amdot" />}</button>)}</div>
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
      <span className="wsteps">{!task.ended && <>{step !== UP_NEXT && <StepBars task={task} step={step} look={look} />}<span className="muted">{[step !== UP_NEXT && step, more].filter(Boolean).join(", ")}</span></>}</span>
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
  ["On hold", "", card => card.task.act.case === "held"],
  ["Ready to merge", "", card => card.tone === "gd" && card.tag],
  ["Fixing a problem", "", card => card.task.state === "repairing"],
  ["No agent works on it now", "", card => card.kind === "still"],
  ["In review", "", card => card.step === "Review"],
  ["Building", "", card => card.step === "Build"],
  ["Planning", "", card => card.step === "Plan"],
  [UP_NEXT, "", () => true],
];
const SHOWN_AS = ["Needs you", "Stopped or cannot start", "Ready to merge", "Fixing a problem", "In review", "Building", "Planning", "No agent works on it now", "On hold", UP_NEXT, DONE_TODAY, "Done earlier", "Stopped by you", MOVED];
const stepGroup = card => STEP_GROUPS.find(([, , fits]) => fits(card))[0];
const last = (list, value) => list.indexOf(value) + 1 || list.length + 1;
const GROUPINGS = {
  step: ["Step", stepGroup, (a, b) => SHOWN_AS.indexOf(a) - SHOWN_AS.indexOf(b)],
  milestone: ["Milestone", card => card.task.milestone?.key ?? "", (a, b) => (a === "") - (b === "")],
  priority: ["Priority", card => card.task.priority ?? NO_PRIORITY, (a, b) => last(PRIORITIES, a) - last(PRIORITIES, b)],
  chief: ["Chief", card => chiefName(card.task.chief), (a, b) => a.localeCompare(b)],
};
const TONE_OF_GROUP = new Map(STEP_GROUPS);

export const doneText = ({ own, done, total, stopped, moved }) => [(total > 0 || !own.length) && `${done} of ${plural(total, "task")} done`, stopped > 0 && `${stopped} stopped`, moved > 0 && `${moved} moved to the shared logbook`].filter(Boolean).join(", ");
const GroupHead = ({ name, count, milestone, place, context }) => <div className="nh"><h2 className={TONE_OF_GROUP.get(name)}>{controlsShown(name)}{place && <span className="muted"> · {controlsShown(place)}</span>}{count && <span className="lab">{count}</span>}</h2>{milestone && <a className="pill" href={milestoneLink(milestone.key)}>{doneText(context.progress(milestone.key))}</a>}</div>;
function Group({ name, milestone, cards, limit, showMore, context }) {
  const shown = cards.slice(0, limit), place = milestone && context.names.get(cards[0].task.project);
  return (
    <section className="nc wgroup" aria-label={name}>
      <GroupHead name={name} count={cards.length} milestone={milestone} place={place} context={context} />
      <ul>{shown.map(card => <Row key={card.task.key} task={card.task} place={milestone ? null : placeText(card.task, context.names.get(card.task.project))} step={card.step} look={barLook(card)} text={card.text} quiet={card.quiet} open={context.open === card.task.key} />)}</ul>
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

const More = ({ hidden, more = 0, set }) => (hidden > 0 || more > 0) && <button type="button" className="kmore" onClick={() => set(hidden ? more + SOME : 0)}>{hidden ? `Show ${Math.min(SOME, hidden)} more` : "Show fewer"}</button>;

function Time({ cards, axis, of, names, open }) {
  const [rows, setRows] = useKept("time", {}), more = rows[of] ?? 0, shown = cards.slice(0, TIME_ROWS + more);
  return <section className="nc" aria-label="Work over time">
    <Timeline cards={shown} axis={axis} names={names} open={open} />
    <More hidden={cards.length - shown.length} more={more} set={more => setRows({ ...rows, [of]: more })} />
  </section>;
}

const isFree = card => card.text === FREE, isAlone = card => isFree(card) && !card.waiters, unmet = card => card.task.waitsFor.filter(wait => !wait.met);
const groupOf = ({ task }) => task.milestone?.key ?? task.project, placeOf = ({ task }) => task.milestone?.name ?? "no milestone";
const firstOf = ([first, ...more]) => first && more.length ? `${first}, and ${more.length} more` : first;
function chainsOf(cards) {
  const chains = new Map(), depths = new Map(), done = new Set();
  for (const card of cards) (chains.get(groupOf(card)) ?? chains.set(groupOf(card), new Map()).get(groupOf(card))).set(card.task.key, card);
  const depthOf = (first, chain) => {
    const walk = [first];
    while (walk.length) {
      const card = walk.at(-1);
      if (done.has(card)) { walk.pop(); continue; }
      const before = unmet(card).map(wait => chain.get(wait.key)).filter(Boolean);
      if (depths.has(card)) { depths.set(card, Math.max(0, ...before.map(other => depths.get(other) + 1))); done.add(card); }
      else { depths.set(card, 0); walk.push(...before.filter(other => !depths.has(other))); }
    }
    return depths.get(first);
  };
  return [...chains].map(([key, chain]) => { const steps = []; for (const card of chain.values()) (steps[depthOf(card, chain)] ??= []).push(card); return { key, steps: steps.filter(Boolean) }; }).sort((a, b) => b.steps.length - a.steps.length || a.key.localeCompare(b.key, "en", { numeric: true }));
}

function foldSteps(steps, more) {
  return steps.map((own, i) => {
    const first = Math.min(own.length, i < LONG ? foldOf(null, own) : own.filter(neverHidden).length), next = Math.min(more, own.length - first);
    more -= next;
    return own.slice(0, first + next);
  }).filter(own => own.length);
}

function Order({ cards, facts, context, unread, on }) {
  const [rows, setRows] = useKept("order", {}), [most, setMost] = useKept("chains", GROUPS);
  const free = cards.filter(isFree), alone = free.filter(isAlone), first = free.length - alone.length, chains = useMemo(() => chainsOf(cards.filter(card => !isAlone(card))), [cards]);
  const waiting = useMemo(() => { const found = new Map(); for (const card of facts.cards) if (!card.task.ended) for (const { key } of unmet(card)) (found.get(key) ?? found.set(key, []).get(key)).push(card); return found; }, [facts.cards]);
  const elsewhere = card => [firstOf(unmet(card).map(wait => facts.byKey.get(wait.key)).filter(other => other && groupOf(other) !== groupOf(card)).map(other => `${other.task.name} is in ${placeOf(other)}`)),
    firstOf((waiting.get(card.task.key) ?? []).filter(other => groupOf(other) !== groupOf(card)).map(other => `${other.task.name} in ${placeOf(other)} waits for it`))].filter(Boolean).join(". ");
  const show = (card, more) => <Card key={card.task.key} {...cardProps(card, context)} {...isFree(card) && { tone: "gd", text: "" }} {...more} elsewhere={elsewhere(card)} open={context.open === card.task.key} stop />;
  const part = (key, steps) => { const shown = foldSteps(steps, rows[key] ?? 0); return [shown, <More hidden={steps.flat().length - shown.flat().length} more={rows[key]} set={more => setRows({ ...rows, [key]: more })} />]; }, [[freeShown = []], moreFree] = part("free", [alone]);
  return <div className="order">
    {(free.length > 0 || !on) && <section className="nc wide" aria-label={cap(FREE)}>
      <div className="nh"><h2 className="gd">{cap(FREE)}<span className="lab">{atLeast(free.length, unread)}</span></h2>{first > 0 && <span className="muted">{alone.length ? `${first} of them` : "Each one"} {alone.length && first > 1 ? "start" : "starts"} a chain below</span>}</div>
      {!free.length && <p className="muted">{unread ? CANNOT_TELL : "No task is free to start now."}</p>}
      {alone.length > 0 && <ul className="free">{freeShown.map(card => show(card))}</ul>}
      {moreFree}
      {!chains.length && !on && !unread && <p className="muted">No task waits for another one or for you.</p>}
    </section>}
    {chains.slice(0, most).map(({ key, steps }) => {
      const [{ task }] = steps[0], { milestone } = task, place = context.names.get(task.project), [shown, more] = part(key, steps);
      return <section key={key} className={`nc ${["", "", "two"][steps.length] ?? "wide"}`} aria-label={controlsShown(milestone?.name ?? NO_MILESTONE)}>
        <GroupHead name={milestone?.name ?? NO_MILESTONE} milestone={milestone} place={place} context={context} />
        <div className="chain">{shown.map((own, i) => <ul key={i}>{own.map(card => show(card, { place: "", ...isFree(card) && { tag: cap(FREE) } }))}</ul>)}</div>
        {more}
      </section>;
    })}
    {chains.length > most && <button type="button" className="kmore wide" onClick={() => setMost(most + GROUPS)}>Show {plural(Math.min(GROUPS, chains.length - most), "more milestone")}</button>}
  </div>;
}

const ALL = () => true, started = card => !card.task.ended && (card.kind !== "next" || card.bars.some(([mark]) => mark !== "Wait")) || !!card.question;
const VIEWS = {
  board: ["Board", card => !card.task.ended || card.today || card.question],
  list: ["List", ALL],
  time: ["Time", started],
  week: [null, (card, axis) => started(card) || card.end === "done" && card.bars.length > 0 && card.at >= axis.start],
  order: ["Order", card => !card.task.ended && (card.step === UP_NEXT || !!card.task.waits || !!card.question || card.kind === "asks" || card.waiters > 0)],
};
const RANGES = { time: "7 hours", week: "7 days" };
export function Work({ facts, page, project }) {
  const only = COUNTS[page.q], [kept, setFilter] = useKept("filter", ""), filter = only ? "" : kept.slice(0, FILTER_MAX), on = plain(filter) !== " ", [by, setBy] = useKept("group", "step"), { view = "board", open } = page, axis = useAxis(view === "week"), moved = useMoved(facts.cards);
  const names = useMemo(() => new Map(facts.model.projects.map(item => [item.key, item.name])), [facts.model.projects]), scope = useMemo(() => project ? [project] : [...facts.live.values()], [project, facts.live]), own = useMemo(() => facts.cards.filter(card => (project ? card.task.project === project.key : facts.live.has(card.task.project)) && (!only || only[0].includes(card.kind))), [facts, project, only]);
  const context = { open, rows: facts.tasks, names: project ? NO_NAMES : names, progress: facts.progress };
  const found = useFiltered(own, { ...context, names }, filter), cards = useMemo(() => found.filter(card => VIEWS[view][1](card, axis)), [found, view, axis]), inList = on ? found.length - cards.length : 0;
  const link = to => workLink({ view: to !== "board" && to, project: project?.key, open }), place = VIEWS[view][0] ? view : "time";
  const more = inList > 0 && <p className="in-list">{cards.length ? plural(inList, "more match is", "more matches are") : plural(inList, "match is", "matches are")} only in the list. <a className="lnk" href={link("list")}>Open the list</a></p>;
  return <>
    <div className="tools">
      <div className="pills" role="group" aria-label="View">{Object.entries(VIEWS).map(([to, [name]]) => name && <a key={to} className="pillopt" href={link(to)} aria-current={place === to ? "true" : undefined}>{name}</a>)}</div>
      {place === "time" && <div className="pills" role="group" aria-label="Time shown">{Object.entries(RANGES).map(([to, name]) => <a key={to} className="pillopt" href={link(to)} aria-current={view === to ? "true" : undefined}>{name}</a>)}</div>}
      {view === "list" && <div className="pills" role="group" aria-label="Group by">{Object.entries(GROUPINGS).map(([key, [name]]) => <button key={key} type="button" className="pillopt" aria-pressed={by === key} onClick={() => setBy(key)}>{name}</button>)}</div>}
      {only ? <p className="find"><Icon name="find" />{plural(own.length, ...only.slice(1))}<a className="lnk" href={link("list")}>Clear the filter</a></p> : <label className="find"><Icon name="find" /><span className="sr">Filter</span><input type="search" value={filter} maxLength={FILTER_MAX} onChange={event => setFilter(event.target.value)} placeholder="Filter: a name, 32, P0, bug, Codex" autoComplete="off" /></label>}
      <span className="lab" role="status">{atLeast(found.filter(card => !card.task.ended).length, unseen(scope))} open</span>
    </div>
    <p className="sr" role="status">{moved?.text}</p>
    {on && !cards.length ? <section className="nc none-found" data-home=".find input"><h2>{inList ? "No match in this view." : `No task${project ? ` of ${controlsShown(project.name)}` : ""} matches.`}</h2>{more}<button type="button" className="lnk" onClick={() => setFilter("")}>Clear the filter</button></section>
      : <>{more}{view === "list" ? <List cards={cards} by={by} context={context} /> : view === "order" ? <Order cards={cards} facts={facts} context={context} unread={unseen(scope)} on={on} />
        : view === "board" ? <Board cards={cards} moved={moved} context={context} scope={scope} project={project?.key} />
        : cards.length ? <Time cards={[...cards].sort(byTime)} axis={axis} of={`${view} ${project?.key} ${filter}`} names={facts.live.size > 1 ? context.names : NO_NAMES} open={open} /> : <section className="nc none-found"><h2>{unseen(scope) ? CANNOT_TELL : "No task is started."}</h2></section>}</>}
  </>;
}

export const WorkLoading = ({ view }) => (
  <div role="status"><span className="sr">The board reads your projects. This takes a few seconds.</span>
    {view ? <section className="nc" aria-hidden="true"><Lines count={8} /></section> : <div className="kan" aria-hidden="true">{COLUMNS.map(([step, tone]) => <section key={step} className={`kcol ${tone}${tone === "build" ? " on" : ""}`}><header><h2>{step === "Done" ? DONE_TODAY : step}</h2></header><Lines count={3} /></section>)}</div>}
  </div>
);
