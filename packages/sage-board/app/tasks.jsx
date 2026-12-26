import { memo, useEffect, useMemo, useState } from "react";
import { taskLink } from "./address.js";
import { ChiefDot, chiefName, controlsShown, ofChief } from "./task.jsx";
import { ago, atLeast, when } from "./time.js";
import { useNow } from "./use-model.js";
import { unseen } from "../../sage-core/board-page.mjs";
import { CANNOT_TELL, MARKS, MILESTONE_UNKNOWN, OBJECTS, PRIORITIES, STEPS, UNKNOWN, URGENCY as WORDS, prName, shown } from "../../sage-core/state-words.mjs";

const ENDED_WORDS = ["done", "stopped"];
const NONE = "—", SHOWN_CONFLICTS = 1;
const order = (list, value) => (list.indexOf(value) + 1 || list.length + 1);
const latest = task => Date.parse(task.doneAt ?? task.lastActivity) || 0;
const SORTS = { "": ["Priority first", (a, b) => b.needsYou - a.needsYou || order(PRIORITIES, a.priority) - order(PRIORITIES, b.priority) || number(a.id) - number(b.id)], newest: ["Newest first", (a, b) => latest(b) - latest(a) || number(b.id) - number(a.id)] };
const number = id => Number(String(id).replace(/^\D+/, "")) || 0;

const GROUPS = {
  milestone: { name: OBJECTS.milestone.label, of: task => task.milestone?.key ?? "", title: (task, unknown) => task.milestone?.title ?? (unknown ? MILESTONE_UNKNOWN : "No milestone") },
  priority: { name: "Priority", of: task => task.priority ?? "", title: task => task.priority ?? "No priority", rank: key => order(PRIORITIES, key) },
  chief: { name: OBJECTS.chief.label, of: task => chiefName(task.chief), title: task => chiefName(task.chief), rank: key => key.startsWith("No chief") ? 1 : 0 },
  state: { name: "State", of: task => task.word ?? "", title: task => task.word ?? `State ${UNKNOWN}`, rank: key => order(WORDS, key) },
};
const FILTERS = [
  ["chief", OBJECTS.chief.label, task => chiefName(task.chief)],
  ["provider", "Provider", task => task.chief?.provider ?? NONE],
  ["priority", "Priority", task => task.priority ?? NONE],
  ["kind", "Kind", task => task.kind ?? NONE],
  ["state", "State", task => task.word ?? NONE],
];

function StepMark({ status }) {
  const step = shown(STEPS[status]);
  return step.word === "needs you" || step.flag ? <><span aria-hidden="true">{step.mark} </span><span className="sr">{step.text}: </span></> : null;
}

const Row = memo(function Row({ task, project, at }) {
  const age = task.lastActivity ? ago(task.lastActivity, at) : null, shown = task.conflicts.slice(0, SHOWN_CONFLICTS), more = task.conflicts.length - shown.length;
  return (
    <li>
      <a className={`row${task.ended ? " ended" : ""}`} href={taskLink(task.key)} data-task={task.key}>
        {task.priority ? <span className={`badge prio ${task.priority.toLowerCase()}`}>{task.priority}</span> : <span />}
        <span className="title">
          <span className="text">{controlsShown(task.title)}</span>
          {(project || task.kind) && <span className="kind">{[project, task.kind].filter(Boolean).join(" · ")}</span>}
          {shown.length > 0 && <span className="badge warn" title={more ? `May conflict with ${task.conflicts.map(other => other.id).join(", ")}` : undefined}>may conflict · {shown.map(other => other.id).join(", ")}{more > 0 && ` +${more}`}</span>}
          {task.waits && !task.ended && <span className={`badge${task.cannotStart ? " warn" : ""}`} title={task.waits}>{task.cannotStart ? `${MARKS["cannot start"]} cannot start` : "waits"}</span>}
        </span>
        <span className="mono id">{task.id}</span>
        <span className={`badge word ${(task.word ?? UNKNOWN).replace(" ", "-")}`}>{task.word ?? UNKNOWN}</span>
        <span className="chief">{task.chief && !task.chief.old && <ChiefDot stopped={task.chief.stopped} />}{chiefName(task.chief)}{task.chief?.stopped && " (stopped)"}{task.chief?.waits && " (waits for you)"}</span>
        <span className={`step ${task.step?.status ?? ""}`}>{task.step && <StepMark status={task.step.status} />}{task.step?.label}</span>
        <span className="mono pr">{task.pr && prName(task.pr)}</span>
        <span className="age">{age ?? `age ${UNKNOWN}`}</span>
      </a>
    </li>
  );
});

function Group({ group, milestone, why, focus, open, shown, toggle, row }) {
  const ended = group.tasks.filter(task => task.ended), live = group.tasks.filter(task => !task.ended);
  return (
    <section className={`card group${focus ? " focus" : ""}`} data-group={group.key} aria-labelledby={`g-${group.id}`}>
      <div className="card-h">
        <h2 id={`g-${group.id}`}>{group.title}</h2>
        <span className="hint">{live.length || !ended.length ? `${live.length} open` : `${ended.length} ended`}</span>
        <span className="grow" />
        {milestone && <span className="hint">{milestone.merged} of {milestone.total} merged</span>}
      </div>
      {why}
      {live.length > 0 && <ul className="rows">{live.map(row)}</ul>}
      {ended.length > 0 && (
        <>
          {!shown && (
            <button type="button" className="more-ended" aria-expanded={open} onClick={toggle}>
              {open ? "Hide" : "Show"} {ended.length} ended {ended.length === 1 ? "task" : "tasks"} (merged, concluded or abandoned)
            </button>
          )}
          {(open || shown) && <ul className="rows">{ended.map(row)}</ul>}
        </>
      )}
    </section>
  );
}

const Why = ({ needs }) => needs.length > 0 && <div className="why" role="note">{needs.map(need => <p key={need.key}><b>{need.question}.</b> {need.more.join(" ")}</p>)}</div>;

const hashOf = (params, changes) => {
  const next = new URLSearchParams(params);
  for (const [key, value] of Object.entries(changes)) value ? next.set(key, value) : next.delete(key);
  return `#tasks${next.size ? `?${next}` : ""}`;
};

export function Tasks({ model, params, chief = null }) {
  const [opened, setOpened] = useState(() => new Set(history.state?.opened ?? []));
  useEffect(() => { history.replaceState({ ...history.state, opened: [...opened] }, ""); }, [opened]);
  const now = useNow();
  const focus = params.get("milestone"), sort = Object.hasOwn(SORTS, params.get("sort")) ? params.get("sort") : "", since = Date.parse(params.get("since") ?? "") || 0;
  const group = focus || !Object.hasOwn(GROUPS, params.get("group")) ? "milestone" : params.get("group");
  const filters = Object.fromEntries(FILTERS.map(([key]) => [key, params.get(key) ?? ""]));
  const go = changes => { location.hash = hashOf(location.hash.split("?")[1] ?? "", changes); };

  const { tasks, scope } = model, names = new Map(scope.length > 1 ? scope.map(item => [item.key, controlsShown(item.name)]) : []), noTasks = unseen(scope), noMilestones = unseen(scope, "milestones");
  const options = useMemo(() => Object.fromEntries(FILTERS.map(([key, , value]) => [key, [...new Set(tasks.map(value))].sort((a, b) => key === "state" ? order(WORDS, a) - order(WORDS, b) : a.localeCompare(b))])), [tasks]);
  const shown = useMemo(() => tasks.filter(task => ofChief(task, chief) && (!focus || task.milestone?.key === focus) && (!since || task.state === "merged" && Date.parse(task.doneAt) > since) && FILTERS.every(([key, , value]) => !filters[key] || value(task) === filters[key])), [tasks, chief, focus, since, ...Object.values(filters)]);
  const groups = useMemo(() => {
    const how = GROUPS[group], rank = new Map(model.milestones.map((milestone, i) => [milestone.key, i])), map = new Map();
    for (const task of shown) { const key = how.of(task); if (!map.has(key)) map.set(key, { key: key || "none", title: how.title(task, noMilestones), tasks: [] }); map.get(key).tasks.push(task); }
    const sortKey = item => group === "milestone" ? (item.key === "none" ? Infinity : rank.get(item.key) ?? 1e6 + number(item.key.split("/").at(-1))) : how.rank?.(item.key === "none" ? "" : item.key) ?? 0;
    const sorted = [...map.values()].sort((a, b) => (a.tasks.every(task => task.ended) - b.tasks.every(task => task.ended)) || sortKey(a) - sortKey(b) || a.title.localeCompare(b.title));
    for (const item of sorted) item.tasks.sort(SORTS[sort][1]);
    return sorted.map((item, i) => ({ ...item, id: i }));
  }, [shown, group, sort, model.milestones, noMilestones]);

  const open = shown.filter(task => !task.ended).length;
  const filtered = FILTERS.some(([key]) => filters[key]);
  const clear = () => go(Object.fromEntries(FILTERS.map(([key]) => [key, ""])));
  const toggle = key => setOpened(previous => { const next = new Set(previous); next.has(`${group}:${key}`) ? next.delete(`${group}:${key}`) : next.add(`${group}:${key}`); return next; });
  const milestones = new Map(model.milestones.map(milestone => [milestone.key, milestone]));
  const needsOf = key => model.needs.filter(need => need.milestone === key);
  const lost = focus && !groups.some(item => item.key === focus);
  const row = task => <Row key={task.key} task={task} project={names.get(task.project)} at={now} />;
  return (
    <>
      <div className="toolbar">
        <div className="seg" role="group" aria-label="Group by">
          <span className="lbl">Group by</span>
          {Object.entries(GROUPS).map(([key, item]) => <button type="button" key={key} aria-pressed={group === key} onClick={() => go({ group: key === "milestone" ? "" : key, milestone: "" })}>{item.name}</button>)}
        </div>
        <div className="seg" role="group" aria-label="Sort">
          <span className="lbl">Sort</span>
          {Object.entries(SORTS).map(([key, [name]]) => <button type="button" key={key} aria-pressed={sort === key} onClick={() => go({ sort: key })}>{name}</button>)}
        </div>
        <div className="seg" role="group" aria-label="Filter">
          <span className="lbl">Filter</span>
          {FILTERS.map(([key, label]) => (
            <label className={`filter${filters[key] ? " on" : ""}`} key={key}>{label}
              <select aria-label={`Filter by ${label.toLowerCase()}`} value={filters[key]} onChange={event => go({ [key]: event.target.value })}>
                <option value="">All</option>
                {options[key].map(value => <option key={value} value={value}>{value === NONE ? "None" : value}</option>)}
              </select>
            </label>
          ))}
          {filtered && <button type="button" className="clear" onClick={clear}>Clear filters</button>}
        </div>
        <span className="grow" />
        <span className="hint" role="status">{chief && `${chief.id}'s work · `}{atLeast(open, noTasks)} open · {atLeast(shown.length - open, noTasks)} ended</span>
      </div>
      {(focus || since > 0) && <p className="focus-note"><span className="badge">{focus ? milestones.get(focus)?.title ?? `${OBJECTS.milestone.label} ${focus.split("/").pop()}` : `Merged since ${when(new Date(since).toISOString())}`}</span>{since > 0 && ` ${shown.length} ${shown.length === 1 ? "task" : "tasks"}${sort ? " · newest first" : ""}`} <a href={hashOf(params, { milestone: "", since: "" })}>Show all tasks</a></p>}
      {lost && (
        <section className="card group focus lost" aria-labelledby="g-lost">
          <div className="card-h"><h2 id="g-lost">{milestones.get(focus)?.title ?? needsOf(focus)[0]?.question ?? "This milestone"}</h2></div>
          <Why needs={needsOf(focus)} />
          <p className="none">{tasks.some(task => task.milestone?.key === focus) ? "The filters hide the tasks of this milestone." : "The logbook links no task to this milestone."}</p>
        </section>
      )}
      {groups.length
        ? groups.map(item => {
          const focused = group === "milestone" && item.key === focus;
          return <Group key={item.key} group={item} milestone={group === "milestone" ? milestones.get(item.key) : null} why={focused && <Why needs={needsOf(focus)} />} focus={focused}
            open={opened.has(`${group}:${item.key}`)} shown={focused || since > 0 || ENDED_WORDS.includes(filters.state)} toggle={() => toggle(item.key)} row={row} />;
        })
        : !lost && <p className="empty card">{model.tasks.length ? "No task matches these filters." : noTasks ? CANNOT_TELL : "No tasks yet. A task starts when you ask the chief for a change."}</p>}
    </>
  );
}
