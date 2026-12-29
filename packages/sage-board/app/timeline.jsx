import { memo, useMemo } from "react";
import { span } from "./agent.jsx";
import { taskLink } from "./address.js";
import { controlsShown } from "./task.jsx";
import { clock } from "./time.js";
import { useHour, useNow } from "./use-model.js";
import { FINISH_FROM } from "../../sage-core/state-words.mjs";

const MINUTE = 60_000, HOUR = 60 * MINUTE, HOURS = 7, NEAR = 45 * MINUTE, WEEK = 8, DAY_NAME = new Intl.DateTimeFormat([], { weekday: "short" });
const MARKS = [["Plan", "Plan"], ["Build", "Build"], ["Review", "Review"], ["Wait", "Waits for you"], ["Stopped", "Stopped"], ["Lead", "Lead"], ["None", "No agent"], ["Finish", "Likely finish"]];
const TONES = { asks: "am", problem: "rd" };

function axisOf(week, hour) {
  const at = new Date(hour), day = i => new Date(at.getFullYear(), at.getMonth(), at.getDate() + i).getTime(), start = week ? day(-6) : hour - 3 * HOUR, end = week ? day(2) : start + HOURS * HOUR;
  const labels = week ? Array.from({ length: WEEK }, (_, i) => [day(i - 6), i === 6 ? "today" : DAY_NAME.format(day(i - 6))]) : Array.from({ length: HOURS + 1 }, (_, i) => start + i * HOUR).map(when => [when, clock(when)]);
  const place = when => (when - start) / (end - start) * 100;
  return { week, hour, start, place, wide: minutes => minutes * MINUTE / (end - start) * 100, labels: labels.map(([when, text]) => ({ when, text, left: `${place(when)}%` })) };
}

export function useAxis(week) {
  const hour = useHour();
  return useMemo(() => axisOf(week, hour), [week, hour]);
}

function marksOf({ bars, gap, low, high, longer, moves, at }, { place, wide }) {
  const ends = bars.map(([, , to]) => to ?? Infinity), last = ends.length ? Math.max(...ends) : at;
  const marks = (gap && last !== Infinity ? [...bars, [gap, last, null]] : bars).map(([mark, from, to]) => ({ mark, left: place(from * MINUTE), right: to === null ? null : place(to * MINUTE) })).filter(({ left, right }) => left < 100 && (right === null || right > 0));
  return !moves || longer ? marks : [...marks, high ? { mark: "Finish", low: wide(low), high: wide(high) } : { mark: "Fade" }];
}

const NOW = "calc(100% - var(--now))";
const Mark = ({ mark, left, right, low, high }) => mark === "Finish" ? <><i className="soon" style={{ right: `calc(100% - var(--now) - ${low}%)` }} /><i className={mark} style={{ left: `calc(var(--now) + ${low}%)`, right: `calc(100% - var(--now) - ${high}%)` }} /></>
  : mark === "Fade" ? <i className="soon fade" /> : <i className={left < 0 ? `${mark} cut` : mark} style={{ left: `${Math.max(0, left)}%`, right: right === null ? NOW : `${Math.max(0, 100 - right)}%` }} />;
function Track({ card, axis }) {
  const marks = marksOf(card, axis), beyond = marks.some(({ high }) => axis.place(Date.now()) + high > 100);
  return <span className="tk" aria-hidden="true"><span className={beyond ? "beyond" : undefined}>{marks.map((mark, i) => <Mark key={i} {...mark} />)}</span><i className="nw" /></span>;
}

function barWords(bars, now) {
  return MARKS.flatMap(([mark, name]) => {
    const own = bars.filter(([kind]) => kind === mark), open = own.find(([, , to]) => to === null), spent = own.reduce((sum, [, from, to]) => sum + (to === null ? 0 : to - from), 0);
    return spent > 0 || open ? `${name} ${[spent > 0 && span(spent * MINUTE), open && `since ${clock(open[1] * MINUTE, now)}`].filter(Boolean).join(" and again ")}` : [];
  }).join(", ");
}

const barProps = ({ bars, gap, finish, kind, at }) => ({ bars, gap, low: finish?.low, high: finish?.high, longer: finish?.longer, moves: kind === "moves", at: Math.round(at / MINUTE) });
const tookOf = (kind, bars) => { const ended = bars.filter(([, , to]) => to !== null); return kind === "done" && ended.length > 0 && `took ${span((Math.max(...ended.map(([, , to]) => to)) - Math.min(...ended.map(([, from]) => from))) * MINUTE)}`; };
const rowProps = ({ task, kind, step, more, text, quiet, ...card }, names) => ({ taskKey: task.key, name: task.name, place: names?.get(task.project), tone: TONES[kind] ?? (kind === "moves" ? "" : "muted"), step, more, text, quiet: tookOf(kind, card.bars) || quiet, ...barProps({ kind, ...card }) });
const Row = memo(function Row({ taskKey, name, place, tone, step, more, text, quiet, axis, open, ...card }) {
  const Tag = taskKey ? "a" : "div";
  return <Tag className="trow" {...taskKey && { href: taskLink(taskKey), "data-task": taskKey, "data-nav": true }} aria-current={open || undefined}>
    <span className="hd"><b>{controlsShown(name)}</b>{place && <span className="proj">{controlsShown(place)}</span>}<span className={tone} title={card.high && FINISH_FROM}>{more && <span className="muted">{controlsShown(more)} · </span>}{controlsShown([text, quiet].filter(Boolean).join(" · "))}</span></span>
    <Track card={card} axis={axis} />
    <span className="sr">, now in {step}. {barWords(card.bars, axis.hour)}</span>
  </Tag>;
});

function Clocked({ axis, name, children }) {
  const now = useNow();
  return <div className={name} style={{ "--now": `${axis.place(Date.parse(now))}%` }}>{children}</div>;
}

export function TaskTime({ card }) {
  const axis = useAxis(false), { end, kind, more, text, bars, finish } = card, words = [...kind === "moves" ? [more, text] : [], barWords(bars, axis.hour), tookOf(kind, bars)].filter(Boolean).join(" · ");
  return words && <div className="ptime">
    {!end && <Clocked axis={axis}><Track card={barProps(card)} axis={axis} /></Clocked>}
    <p className="muted" title={finish?.high && FINISH_FROM}>{words}</p>
  </div>;
}

export const Legend = ({ marks }) => <p className="leg" aria-hidden="true">{MARKS.filter(([mark]) => marks.has(mark)).map(([mark, name]) => <span key={mark}><i className={mark} />{name}</span>)}</p>;
function Axis({ axis }) {
  const now = useNow(), near = when => !axis.week && Math.abs(when - Date.parse(now)) < NEAR;
  return <div className="axis lab" aria-hidden="true">{axis.labels.map(({ when, text, left }) => !near(when) && <span key={when} style={{ left }}>{text}</span>)}{!axis.week && <b>{clock(now)}</b>}</div>;
}
export function Timeline({ cards, axis, names, open }) {
  const shown = cards.map(card => ({ ...rowProps(card, names), key: card.task.key ?? card.task.name })), marks = new Set(shown.flatMap(card => marksOf(card, axis)).map(({ mark }) => mark));
  return <><Legend marks={marks} /><Clocked axis={axis} name={axis.week ? "tl week" : "tl"}>
    <Axis axis={axis} />
    <div className="grid" aria-hidden="true">{axis.labels.slice(1, axis.week ? undefined : -1).map(({ when, left }) => <i key={when} style={{ left }} />)}</div>
    {shown.map(({ key, ...row }) => <Row key={key} {...row} axis={axis} open={open === key} />)}
  </Clocked></>;
}
