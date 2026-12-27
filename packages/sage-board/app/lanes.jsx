import { Fragment, memo, useLayoutEffect, useRef, useState } from "react";
import { AGENTS, opened, taskLink } from "./address.js";
import { age, span } from "./agent.jsx";
import { Frame, Section, Skeleton } from "./frame.jsx";
import { controlsShown } from "./task.jsx";
import { clock, plural } from "./time.js";
import { Legend } from "./timeline.jsx";
import { Timed, pathOf, useAnswer, useNow } from "./use-model.js";
import { byLead, time } from "../../sage-core/board-page.mjs";
import { agentNote, agentWord, cap, isStopped, markOf } from "../../sage-core/state-words.mjs";

const MINUTE = 60_000, EACH = 12, LANES = 20, SOME = 40, ROWS = 8;
const works = run => run.status === "running" && !isStopped(run), drawn = runs => runs.filter(run => run.status !== "queued" && time(run.started) !== null);

function scaleOf(runs) {
  const own = drawn(runs), from = Math.min(...own.map(run => time(run.started)));
  return own.length ? { from, to: own.some(works) ? null : Math.max(...own.map(run => time(run.ended) ?? time(run.started))) } : null;
}
function Scale({ from, to, labels, children }) {
  const now = Date.parse(useNow()), end = Math.max(to ?? now, from + MINUTE), middle = (from + end) / 2;
  return <div style={{ "--all": (end - from) / MINUTE }}>
    {labels && <div className="axis lab" aria-hidden="true"><span style={{ left: 0 }}>{clock(from, now)}</span><span style={{ left: "50%" }}>{clock(middle, from)}</span><span style={{ left: "100%" }}>{to === null ? "now" : clock(end, middle)}</span></div>}
    {children}
  </div>;
}
function Bars({ runs, from }) {
  return <span className="lt">{drawn(runs).map(run => {
    const to = time(run.ended), known = to !== null || works(run);
    return <i key={run.id} className={known ? markOf(run) : "None"} style={{ "--a": (time(run.started) - from) / MINUTE, ...to !== null && { "--b": (to - from) / MINUTE } }} />;
  })}</span>;
}

function stateOf(run) {
  const [note, tone] = agentNote(run) ?? [], took = run.status === "queued" || isStopped(run) ? null : time(run.started) === null ? "start not recorded" : works(run) ? <Timed>{now => age(run, Date.parse(now))}</Timed> : time(run.ended) === null ? "end not recorded" : age(run);
  return [tone, [works(run) && "at work", note, took].filter(Boolean)];
}
const Words = ({ tone, parts }) => <span className={`lab ${tone ?? ""}`}>{parts.map((part, i) => <Fragment key={i}>{i > 0 && " · "}{part}</Fragment>)}</span>;
const between = run => time(run.started) !== null && run.status !== "queued" && ` from ${clock(run.started)}${time(run.ended) === null ? "" : ` to ${clock(run.ended, run.started)}`}`;

const Lane = memo(function Lane({ taskKey, run, name, helps, repair, from, stop }) {
  const [tone, parts] = stateOf(run);
  return <li className={helps ? "helps" : undefined} data-run={run.id}>
    {repair && <p className="lab">Repair {run.round}</p>}
    <a className="lane" href={taskLink(taskKey, run.id)} data-lane={run.id} tabIndex={stop ? 0 : -1}>
      <span className="hd"><b>{name}{run.candidate && <span className="muted"> · candidate {controlsShown(run.candidate)}</span>}</b><Words tone={tone} parts={parts} /></span>
      <span className="sr">{[between(run), run.round > 0 && ` in repair ${run.round}`].filter(Boolean).join(",")}</span>
      <span aria-hidden="true"><Bars runs={[run]} from={from} /></span>
    </a>
  </li>;
});

function Lanes({ taskKey, runs, name, from, stop }) {
  let round = 0;
  return <ul>{runs.map(run => {
    const repair = run.round > round;
    if (repair) round = run.round;
    return <Lane key={run.id} taskKey={taskKey} run={run} name={run.role === "lead" ? name : cap(controlsShown(agentWord(run.role)))} helps={runs[0].role === "lead" && run.role !== "lead"} repair={repair} from={from} stop={stop === run.id} />;
  })}</ul>;
}

function Lead({ name, lead, runs, from, open, stop, toggle }) {
  const [tone, parts] = lead ? stateOf(lead) : [], { from: first, to } = scaleOf(runs) ?? {}, helpers = plural(runs.length - (lead ? 1 : 0), lead ? "helper" : "agent");
  const took = first === undefined ? [] : [to === null ? <Timed>{now => span(Date.parse(now) - first)}</Timed> : span(to - first)];
  return <button type="button" className="lane lead" aria-expanded={open} data-lane={`lead ${runs[0].id}`} tabIndex={stop ? 0 : -1} onClick={toggle}>
    <span className="hd"><b>{name}</b><Words tone={tone} parts={lead ? [...parts.slice(0, -1), helpers, parts.at(-1)] : [helpers, ...took]} /></span>
    <span aria-hidden="true">{lead && <Bars runs={[lead]} from={from} />}{runs.length > 1 && <Bars runs={runs.filter(run => run !== lead)} from={from} />}</span>
  </button>;
}

function useKept(of) {
  const [kept, setKept] = useState(() => history.state?.lanes?.of === of ? history.state.lanes : {});
  return [kept, next => { const lanes = { of, ...next }; setKept(lanes); history.replaceState({ ...history.state, lanes }, ""); }];
}
function move(event) {
  const by = { ArrowUp: -1, ArrowDown: 1 }[event.key], lanes = [...event.currentTarget.querySelectorAll("[data-lane]")], at = lanes.indexOf(event.target);
  if (!by || at < 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  event.preventDefault();
  const next = lanes[at + by];
  next?.focus({ preventScroll: true }); next?.scrollIntoView({ block: "nearest" });
}

function AllLanes({ taskKey, runs, of }) {
  const groups = byLead(runs), leads = groups.flatMap(({ lead }) => lead ?? []), many = runs.length > EACH, all = scaleOf(runs), box = useRef(null), first = useRef(null);
  const [kept, keep] = useKept(of), [focused, setFocused] = useState(null), openId = "open" in kept ? kept.open : groups.at(-1).runs[0].id, most = LANES + (kept.more ?? 0);
  const shown = groups.map(({ lead, runs }) => { const id = runs[0].id, open = !many || id === openId; return { id, lead, runs, open, lanes: open ? runs.slice(0, many ? most : EACH) : [], name: lead ? `Lead${leads.length > 1 ? ` ${leads.indexOf(lead) + 1}` : ""}` : "Without a lead" }; });
  const keys = shown.flatMap(({ id, lanes }) => [...many ? [`lead ${id}`] : [], ...lanes.map(run => run.id)]), stop = keys.includes(focused) ? focused : keys[0], under = leads.length ? groups.reduce((sum, { lead, runs }) => sum + (lead ? runs.length : 0), 0) : 0;
  useLayoutEffect(() => { if (first.current) box.current.querySelector(`[data-lane="${first.current}"]`)?.focus(); first.current = null; }, [most]);
  const scaled = (own, labels, children) => own ? <Scale {...own} labels={labels}>{children}</Scale> : children;
  return <>
    <p>{plural(runs.length, "agent")}{under > 0 && `${under < runs.length ? `, ${under} of them` : ""} under ${plural(leads.length, "lead")}`}.</p>
    <div className="lanes" role="group" aria-label="Agents over time. The up and down arrow keys move between the lanes." ref={box} onKeyDown={move} onFocus={event => event.target.dataset.lane && setFocused(event.target.dataset.lane)}>
      {scaled(all, true, shown.map(({ id, lead, runs, open, lanes, name }) => {
        const own = many ? scaleOf(runs) : all, list = <Lanes taskKey={taskKey} runs={lanes} name={many ? "Lead" : name} from={own?.from} stop={stop} />;
        return <Fragment key={id}>
          {many && <Lead name={name} lead={lead} runs={runs} from={all?.from} open={open} stop={stop === `lead ${id}`} toggle={() => keep({ open: open ? null : id })} />}
          {!many ? list : open && <div className="open">{scaled(own, true, list)}
            {runs.length > lanes.length && <button type="button" className="kmore" data-lane="more" tabIndex={-1} onClick={() => { first.current = runs[lanes.length].id; keep({ open: id, more: most - LANES + SOME }); }}>Show {plural(Math.min(SOME, runs.length - lanes.length), "more agent")}</button>}
          </div>}
        </Fragment>;
      }))}
    </div>
    <Legend marks={new Set(drawn(runs).map(markOf))} />
  </>;
}

export function AgentsOverTime({ open, up, all, side }) {
  const { task: key } = opened(open), { data: detail, problem } = useAnswer(pathOf("task", key), all.at);
  return <Frame open={open} up={up} side={side} name="Agents over time">
    {detail ? detail.runs.length ? <AllLanes taskKey={key} runs={detail.runs} of={open} /> : <p className="muted">No agent has worked on this task yet.</p>
      : problem ? <p className="muted" role="alert">The board cannot read the agents of this task now.</p> : <Skeleton label="Agents" />}
  </Frame>;
}

function rowsOf(runs) {
  const rows = [];
  for (const run of drawn(runs).sort((a, b) => time(a.started) - time(b.started))) {
    const row = rows.find(own => time(own.at(-1).ended) !== null && time(own.at(-1).ended) <= time(run.started));
    if (row) row.push(run); else rows.push([run]);
  }
  return rows.slice(0, ROWS);
}
export function AgentsStrip({ detail: { key, runs }, now }) {
  const scale = scaleOf(runs), leads = runs.filter(run => run.role === "lead").length;
  return runs.length > 0 && <Section label="Agents over time"><a className="strip" href={taskLink(key, AGENTS)}>
    <span className="hd"><b>{plural(runs.length, "agent")}{leads > 1 && `, ${leads} leads`}</b>{scale && <span className="lab">{clock(scale.from, now)} to {scale.to === null ? "now" : clock(scale.to, scale.from)}</span>}</span>
    {scale && <span aria-hidden="true"><Scale {...scale}>{rowsOf(runs).map(row => <Bars key={row[0].id} runs={row} from={scale.from} />)}</Scale></span>}
    <span className="muted">See each agent</span>
  </a></Section>;
}
