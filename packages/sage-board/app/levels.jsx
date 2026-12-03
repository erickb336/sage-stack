import { memo, useEffect, useRef, useState } from "react";
import { goNeeds } from "./keys.jsx";
import { DesignPreview, PairBox, PairNote, UndoButton, chiefLabel, markSeen, post, useAccess, useSeen } from "./actions.jsx";
import { Start, ago, plural } from "./overview.jsx";
import { projectNamed, useMenu } from "./projects.jsx";
import { Name, Tag, controlsShown, milestoneLevelLink, questionLink, runLink, taskLink } from "./task.jsx";
import { DESIGN_OPTIONS, MARKS, WORDS_MAX, prName, rowMark } from "../../sage-core/state-words.mjs";

const q = encodeURIComponent;
export { milestoneLevelLink };
export const projectLink = key => `#project?key=${q(key)}`;
export const looseLink = project => `#milestone?project=${q(project)}`;
export const LEVELS = ["", "project", "milestone", "task", "run"];
const KIND = { "": "All projects", project: "Project", milestone: "Milestone", task: "Task", run: "Run" };
const DONE_SHOWN = 5, DAY = 86_400_000;
const time = at => Number.isFinite(Date.parse(at)) ? Date.parse(at) : null;
export const clock = (at, now) => {
  if (time(at) === null) return "a time not recorded";
  const date = new Date(at), hm = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return now && date.toDateString() === new Date(now).toDateString() ? hm : `${date.toLocaleDateString([], { day: "numeric", month: "short" })} ${hm}`;
};

export function placeOf(all, page) {
  const key = page.params.get("key"), named = name => projectNamed(all.projects, name);
  if (page.hash === "" && !page.params.get("project")) return { level: "" };
  if (page.hash === "" || page.hash === "project") return { level: "project", project: named(key ?? page.params.get("project")), asked: key ?? page.params.get("project") };
  if (page.hash === "milestone" && key) {
    const milestone = all.milestones.find(item => item.key === key) ?? null;
    return { level: "milestone", milestone, project: milestone && all.projects.find(item => item.key === milestone.project), asked: key };
  }
  if (page.hash === "milestone") return { level: "milestone", loose: true, project: named(page.params.get("project")), asked: page.params.get("project") };
  const row = all.tasks.find(item => item.key === key) ?? null, project = row && all.projects.find(item => item.key === row.project);
  return { level: page.hash, row, project, milestone: row?.milestone && all.milestones.find(item => item.key === row.milestone.key), loose: !!row && !row.milestone, run: page.params.get("run") };
}

export function crumbParts(all, page) {
  const place = all ? placeOf(all, page) : { level: page.hash };
  const parts = [["All projects", "#", "projects"]];
  if (place.project) parts.push([place.project.name, projectLink(place.project.key), "projects"]);
  else if (place.level === "project") parts.push([KIND.project]);
  if (place.milestone) parts.push([place.milestone.name, milestoneLevelLink(place.milestone.key), "milestones"]);
  else if (place.loose && place.project) parts.push(["No milestone", looseLink(place.project.key), "milestones"]);
  else if (place.level === "milestone") parts.push([KIND.milestone]);
  if (["task", "run"].includes(place.level)) parts.push([place.row?.name ?? KIND.task, place.row && taskLink(place.row.key)]);
  if (place.level === "run") parts.push([place.run || KIND.run]);
  return { parts, place };
}
export const upLink = parts => parts.slice(0, -1).reverse().find(([, href]) => href)?.[1] ?? null;

const needText = n => `${n} ${n === 1 ? "needs" : "need"} you`;
const projectCount = (all, project) => project.needs ? needText(project.needs) : all.levels.projects[project.key]?.work.length ? `${all.levels.projects[project.key].work.length} at work` : "";
const milestoneItems = (all, key) => [
  ...(all.levels.projects[key]?.milestones ?? []).map(id => all.milestones.find(item => item.key === id)).filter(Boolean).map(milestone => ({ key: milestone.key, name: controlsShown(milestone.name), href: milestoneLevelLink(milestone.key), n: `${milestone.merged} of ${milestone.total}` })),
  { key: "loose", name: "No milestone", href: looseLink(key), n: `${openCount(all.levels.loose[key])} open` },
];
const projectItems = all => all.projects.filter(project => !project.archived).map(project => ({ key: project.key, name: controlsShown(project.name), href: projectLink(project.key), n: projectCount(all, project) || (["quiet", "older"].includes(project.list) ? "quiet" : ""), need: project.needs > 0 }));
export const liveNeeds = all => all.needs.filter(need => need.project === null || !all.projects.find(project => project.key === need.project)?.archived);

function Menu({ label, items, current, kind, children }) {
  const [open, setOpen, box] = useMenu(), list = useRef(null);
  useEffect(() => { if (open) (list.current.querySelector("[aria-current]") ?? list.current.querySelector("a"))?.focus(); }, [open]);
  const move = event => {
    const links = [...list.current.querySelectorAll("a")], i = links.indexOf(document.activeElement);
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: links.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault(); links[(to + links.length) % links.length]?.focus();
  };
  return (
    <span className="lv-mb" ref={box}>
      <button type="button" className="lv-mbtn" data-menu={kind} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? `menu-${kind}` : undefined} aria-label={label} onClick={() => setOpen(!open)}>{children}</button>
      {open && <div className="menu pick-menu lv-menu" role="menu" id={`menu-${kind}`} aria-label={label} ref={list} onKeyDown={move}>
        {items.map(item => <a key={item.key} role="menuitem" href={item.href} aria-current={item.key === current ? "true" : undefined}><b>{item.name}</b><span className={item.need ? "need" : "faint"}>{item.n}</span></a>)}
      </div>}
    </span>
  );
}

export function Crumb({ all, page }) {
  const { parts, place } = crumbParts(all, page);
  const menu = (kind, i) => all && (kind === "projects" ? <Menu kind="projects" label={i ? "Other projects" : "Projects"} items={projectItems(all)} current={place.project?.key} />
    : <Menu kind="milestones" label="Other milestones" items={milestoneItems(all, place.project.key)} current={place.milestone?.key ?? "loose"} />);
  return (
    <nav className="crumb lv-crumb" aria-label="Where you are">
      {parts.map(([label, href, kind], i) => <span key={i} className="lv-cp">{i === parts.length - 1 ? <b aria-current="page">{controlsShown(label)}</b> : <a href={href}>{controlsShown(label)}</a>}{kind && menu(kind, i)}{i < parts.length - 1 && <i aria-hidden="true">›</i>}</span>)}
    </nav>
  );
}

export function PhoneBar({ all, up }) {
  const n = all ? liveNeeds(all).length : 0;
  return (
    <nav className="pbar" aria-label="Phone bar">
      {up ? <a href={up} aria-label="Up one level">↑ Up</a> : <button type="button" disabled aria-label="Up one level">↑ Up</button>}
      <button type="button" className={n ? "need" : ""} onClick={goNeeds}>{n ? <Mark row="needs" /> : null}{n ? needText(n) : "Nothing needs you"}</button>
      {all && <Menu kind="projects" label="Find a project" items={projectItems(all)}>Find</Menu>}
    </nav>
  );
}

const shownProjects = all => all.projects.filter(project => ["needs", "active"].includes(project.list));
export function Tree({ all, page }) {
  if (!all) return <div className="tree" role="navigation" aria-label="Projects" aria-busy="true"><a href="#">All projects</a></div>;
  const place = placeOf(all, page), open = place.project?.key;
  const quiet = all.projects.filter(project => ["quiet", "older"].includes(project.list)), archived = all.projects.filter(project => project.list === "archived");
  const node = project => {
    return [
      <a key={project.key} className={`d1${open === project.key && place.level === "project" ? " on" : ""}`} href={projectLink(project.key)} data-project={project.key} aria-current={open === project.key && place.level === "project" ? "page" : undefined}>
        <span className="nm">{controlsShown(project.name)}</span>
        <span className={`n${project.needs ? " need" : ""}`}>{project.needs > 0 && <Mark row="needs" />}{projectCount(all, project)}</span>
      </a>,
      ...open === project.key ? [
        ...milestoneItems(all, project.key).map(item => (
          <a key={item.key} className={`d2${place.level === "milestone" && (place.milestone?.key ?? (place.loose && "loose")) === item.key ? " on" : ""}`} href={item.href}><span className="nm">{item.name}</span><span className="n">{item.n}</span></a>)),
      ] : [],
    ];
  };
  const fold = (label, list) => list.length > 0 && <details open={list.some(project => project.key === open)}><summary>{label} · {list.length}</summary>{list.map(node)}</details>;
  return (
    <div className="tree" role="navigation" aria-label="Projects">
      <a href="#" className={place.level === "" ? "on" : ""} aria-current={place.level === "" ? "page" : undefined}>All projects</a>
      {shownProjects(all).map(node)}
      {fold("Quiet", quiet)}
      {fold("Archived", archived)}
    </div>
  );
}

const openCount = level => level ? level.needs.length + level.work.length + level.waits.length : 0;
export const Mark = ({ row, state }) => { const { mark, tone } = rowMark(row === "done" && state === "abandoned" ? "stopped" : row); return <span className={`mk ${tone}`} data-m={mark} aria-hidden="true" />; };
const Dot = () => <span className="new" title="New since you looked"><span className="sr">new: </span></span>;
const ref = (...parts) => <span className="ref">{parts.filter(Boolean).join(" · ")}</span>;

const TaskRow = memo(function TaskRow({ row, project, fresh, indent, inMilestone }) {
  return (
    <a className={`lv-row${indent ? " ind" : ""}`} href={taskLink(row.key)} data-task={row.key} data-row={row.row} data-nav>
      <span className={`mk ${row.tone}`} data-m={row.mark} aria-hidden="true" />
      <span className="tt">{fresh && <Dot />}<Name item={row} />: {controlsShown(row.says)}.{!inMilestone && row.milestone && <> <Tag milestone={row.milestone} /></>}</span>
      {ref(row.id, row.pr && prName(row.pr), project)}
      {row.need && <span className="ask">{row.need}</span>}
      {row.flag && <span className="flag">{MARKS.problem} {controlsShown(row.flag)}</span>}
    </a>
  );
});

const Flag = ({ flag }) => <span className={`fl ${flag.level}`}>{flag.text}</span>;
const RunRow = memo(function RunRow({ run, project }) {
  const { flag } = run;
  return (
    <a className="lv-row ind" href={runLink(run.task.key, run.id)} data-run={run.id} data-task={run.task.key} data-nav>
      {run.status === "running" ? <Mark row="work" /> : <span className="mk" aria-hidden="true" />}
      <span className="tt"><Name item={run.task} /></span>
      <span className="meta">{project && `${project} · `}{run.task.id} · {run.role} {run.id}{flag && <> · <Flag flag={flag} /></>}{run.why && ` · ${run.why}`}</span>
    </a>
  );
});

function Answer({ need, writes, archived }) {
  const [said, setSaid] = useState(null), [busy, setBusy] = useState(false);
  const can = writes === "paired" && !archived && !busy && !said?.ok;
  const answer = async i => {
    setBusy(true);
    setSaid({ ...await post("answer", { logbook: need.logbook, gate: need.gate, option: i + 1, digest: need.digest }), option: need.options[i] });
    setBusy(false);
  };
  if (said?.ok) return <p className="lv-ans" role="status">You chose <b>{said.option}</b>. Recorded in the logbook. It waits for the chief to pick it up. <UndoButton logbook={need.logbook} gate={need.gate} onDone={done => done.ok && setSaid(null)} /></p>;
  return <>
    <div className="lv-acts">
      {need.options.map((option, i) => <button type="button" key={option} className={`btn${option === need.recommendation ? " primary" : ""}`} disabled={!can} onClick={() => answer(i)} data-option={i + 1}>{option}{option === need.recommendation && " (recommended)"}</button>)}
      <a className="lv-open" href={questionLink(need.key)}>Open</a>
      {archived ? <span className="faint">Restore the project to answer.</span> : writes === "unpaired" ? <span className="faint">Pair this browser to answer here, or answer in the chief's chat.</span> : writes === "off" ? <span className="faint">Answer in the chief's chat.</span> : null}
    </div>
    {said && <p className="refused" role="alert">Not recorded. {said.text}</p>}
  </>;
}

const MERGE_NEXT = { merge: "Next: merge it in the chief's chat.", "merge-check": "Next: merge it in the chief's chat. The chief runs the merge check first.", "merge-refused": "Next: ask the chief in its chat to repair it." };
const asked = (need, now) => need.askedAt ? `asked ${clock(need.askedAt, now)}` : need.gate ? "time not recorded" : null;
const WithDesign = ({ need, at, theme, children }) => need.design ? <div className="two"><DesignPreview needKey={need.key} at={at} theme={theme} />{children}</div> : children;

export function Decide({ need, answered, archived = false, now, theme }) {
  const writes = useAccess(), [said, setSaid] = useState(null), [busy, setBusy] = useState(false), [words, setWords] = useState(null);
  const done = answered ? { option: answered.answer, logbook: answered.logbook, gate: answered.gateId } : said?.ok ? { option: said.option, logbook: need.logbook, gate: need.gate } : null;
  const shown = answered ?? need, { key, question, design } = shown;
  if (done) return (
    <section className="lv-decide done" data-decide={key}>
      <p className="lbl2">Answered</p><h2>{question}</h2>
      <WithDesign need={shown} at={now} theme={theme}><p className="lv-ans" role="status"><span>You chose <b>{done.option}</b>. Recorded in the logbook. It waits for the chief to pick it up; you can undo until then.</span> <UndoButton logbook={done.logbook} gate={done.gate} onDone={result => result.ok && setSaid(null)} /></p></WithDesign>
    </section>
  );
  const can = writes === "paired" && !archived && !busy;
  const send = async (i, text) => {
    setBusy(true);
    setSaid({ ...await post("answer", { logbook: need.logbook, gate: need.gate, option: i + 1, digest: need.digest, ...(text !== undefined && { words: text }) }), option: text === undefined ? need.options[i] : `${need.options[i]}: ${text}` });
    setBusy(false);
  };
  const choices = !need.gate ? null : !need.options?.length ? <div className="lv-acts"><a className="lv-open" href={questionLink(need.key)}>Open the question</a></div>
    : words !== null ? <div className="lv-words">
      <label><b>{DESIGN_OPTIONS[1]}</b>: type your words. They go with your choice, as one answer.<textarea value={words} maxLength={WORDS_MAX} rows={3} onChange={event => setWords(event.target.value)} /></label>
      <div className="lv-acts"><button type="button" className="btn primary" disabled={!can || !words.trim()} onClick={() => send(need.options.indexOf(DESIGN_OPTIONS[1]), words)}>Send</button><button type="button" className="btn" onClick={() => setWords(null)}>Cancel</button></div>
    </div>
    : <div className="lv-acts">
      {need.options.map((option, i) => <button type="button" key={option} className={`btn${option === need.recommendation ? " primary" : ""}`} disabled={!can} onClick={() => need.design && option === DESIGN_OPTIONS[1] ? setWords("") : send(i)} data-option={need.design ? undefined : i + 1}>{option}{option === need.recommendation && " (recommended)"}</button>)}
      {archived && <span className="faint">Restore the project to answer.</span>}
    </div>;
  return (
    <section className="lv-decide" data-decide={need.key} data-nav tabIndex={-1} data-design={design ? "" : undefined}>
      <p className="lbl2">{["Needs you", asked(need, now)].filter(Boolean).join(" · ")}</p>
      <h2>{need.question}</h2>
      {need.more.length > 0 && <p className="more">{need.more.join(" ")}</p>}
      {MERGE_NEXT[need.kind] && <p className="more">{MERGE_NEXT[need.kind]}</p>}
      <WithDesign need={shown} at={now} theme={theme}>{design ? <div><p className="faint">A design question has three fixed choices, so sage knows when you approve. Your words go with {DESIGN_OPTIONS[1]}.</p>{choices}</div> : choices}</WithDesign>
      {said && !said.ok && <p className="refused" role="alert">Not recorded. {said.text}</p>}
      {need.gate && writes !== "paired" && <PairBox id={`pair-${need.gate}`} />}
    </section>
  );
}

const NeedRow = memo(function NeedRow({ need, archived, projectName, byProject, fresh, now, here }) {
  const writes = useAccess();
  const link = need.task ? taskLink(need.task.key) : need.milestone ? milestoneLevelLink(need.milestone) : null;
  const where = [need.task?.id, byProject && projectName, asked(need, now)].filter(Boolean).join(" · ");
  return (
    <div className="lv-need" data-need={need.key} data-nav tabIndex={-1} data-design={need.design ? "" : undefined}>
      <Mark row="needs" />
      <span className="tt">{fresh && <Dot />}{link ? <a href={link} data-open>{need.task ? <Name item={need.task} /> : need.question}</a> : need.question}{need.task?.milestone && need.task.milestone.key !== here && <> <Tag milestone={need.task.milestone} /></>}</span>
      {where && <span className="meta">{where}</span>}
      <div className="body">
        {need.task && <p className="q">{need.question}</p>}
        {need.more.length > 0 && <p className="more">{need.more.join(" ")}</p>}
        {MERGE_NEXT[need.kind] && <p className="more">{MERGE_NEXT[need.kind]}</p>}
        {need.gate && need.design ? <div className="lv-acts"><a className="btn primary" href={taskLink(need.task.key)}>Open the design to answer</a><span className="faint">A design answer needs its page: 3 fixed choices there.</span></div>
          : need.gate && need.options?.length ? <Answer need={need} writes={writes} archived={archived} />
          : link && <div className="lv-acts"><a className="lv-open" href={link}>Open</a></div>}
      </div>
    </div>
  );
});

const AnsweredRow = memo(function AnsweredRow({ item, projectName, chief, byProject, now, here }) {
  return (
    <div className="lv-need answered" data-answered={item.key} data-nav tabIndex={-1}>
      <Mark row="done" />
      <span className="tt"><a href={taskLink(item.task.key)} data-open><Name item={item.task} /></a>{item.task.milestone && item.task.milestone.key !== here && <> <Tag milestone={item.task.milestone} /></>}</span>
      <span className="meta">{[item.task.id, byProject && projectName, `answered ${clock(item.at, now)}`].filter(Boolean).join(" · ")}</span>
      <div className="body"><p className="lv-ans">You chose <b>{item.answer}</b>. It waits for {chief} to pick it up. <UndoButton logbook={item.logbook} gate={item.gateId} /></p></div>
    </div>
  );
});

function NeedsPart({ all, needs, answered, byProject, since, now, here }) {
  const writes = useAccess();
  if (!needs.length && !answered.length) return <p className="lv-fold" data-part="needs">Nothing needs you{byProject ? " in any project" : " here"}.</p>;
  const fresh = need => since !== null && time(need.askedAt) > since, projectOf = key => all.projects.find(item => item.key === key);
  return (
    <section className="lv-part" aria-labelledby="lv-needs" data-part="needs">
      <h2 id="lv-needs">Needs you <span className="r">{needs.length} · oldest first</span></h2>
      <div className="lv-list">
        {needs.map(need => <NeedRow key={need.key} need={need} archived={need.project !== null && !!projectOf(need.project)?.archived} projectName={projectOf(need.project)?.name} byProject={byProject} fresh={fresh(need)} now={now} here={here} />)}
        {answered.map(item => <AnsweredRow key={item.key} item={item} projectName={projectOf(item.project)?.name} chief={chiefLabel(all.chiefs, item.logbook, item.owner)} byProject={byProject} now={now} here={here} />)}
      </div>
      {writes === "unpaired" && needs.some(need => need.gate && need.options?.length && !need.design) && <PairBox id="lv-pair" />}
    </section>
  );
}

function WorkPart({ all, keys, rows, byProject, books }) {
  const [opened, setOpened] = useState(() => new Set());
  const agentsOf = key => books.reduce((n, book) => n + book.runs.filter(run => run.status === "running" && run.task.key === key).length, 0);
  const flagged = books.flatMap(book => book.runs.filter(run => run.look).map(run => ({ run, project: book.project })));
  if (!keys.length && !flagged.length) return null;
  const head = <h2 id="lv-work">At work <span className="r">{keys.length ? `${plural(keys.reduce((n, key) => n + agentsOf(key), 0), "agent")} on ${plural(keys.length, "task")}` : plural(flagged.length, "run") + " with a flag"}</span></h2>;
  if (!byProject) return (
    <section className="lv-part" aria-labelledby="lv-work" data-part="work">{head}
      <div className="lv-list">
        {keys.map(key => rows.get(key)).filter(Boolean).map(row => <TaskRow key={row.key} row={row} />)}
        {flagged.map(({ run }) => <RunRow key={`${run.task.key}/${run.id}`} run={run} />)}
      </div>
    </section>
  );
  const projects = all.projects.filter(project => !project.archived && (all.levels.projects[project.key]?.work.length || flagged.some(item => item.project === project.key)));
  const toggle = key => setOpened(previous => { const next = new Set(previous); next.has(key) ? next.delete(key) : next.add(key); return next; });
  return (
    <section className="lv-part" aria-labelledby="lv-work" data-part="work">{head}
      <div className="lv-list">{projects.map(project => {
        const own = all.levels.projects[project.key].work, mine = flagged.filter(item => item.project === project.key);
        const calm = books.filter(book => book.project === project.key).flatMap(book => book.runs.filter(run => run.status === "running" && run.flag && !run.look).map(run => run.flag.text));
        const flags = [...new Set([...mine.map(item => item.run.flag?.text), ...calm].filter(Boolean))];
        return [
          <button type="button" key={project.key} className="lv-wp" aria-expanded={opened.has(project.key)} onClick={() => toggle(project.key)} data-work={project.key} data-nav>
            <Mark row="work" /><span className="tt">{project.name}</span>
            <span className="meta">{plural(own.length, "task")} · {plural(all.levels.projects[project.key].agents, "agent")} · {flags.length ? flags.join(" · ") : <span className="faint">no flag</span>}</span>
            <span className="chev" aria-hidden="true">{opened.has(project.key) ? "▾" : "▸"}</span>
          </button>,
          ...mine.map(({ run }) => <RunRow key={`${run.task.key}/${run.id}`} run={run} />),
          ...opened.has(project.key) ? own.map(key => rows.get(key)).filter(Boolean).map(row => <TaskRow key={row.key} row={row} indent />) : [],
        ];
      })}</div>
    </section>
  );
}

const tonesOf = (milestone, rows) => milestone.tasks.map(key => rows.get(key)?.tone).join(" ");
const Segs = ({ milestone, tones, inLink }) => <span className="lv-segs" {...inLink ? { "aria-hidden": true } : { role: "img", "aria-label": `${milestone.merged} of ${milestone.total} tasks merged` }}>{milestone.tasks.map((key, i) => <i key={key} className={tones.split(" ")[i]} />)}</span>;
const MilestoneRow = memo(function MilestoneRow({ milestone, tones, project }) {
  return (
    <a className="lv-row" href={milestoneLevelLink(milestone.key)} data-milestone={milestone.key} data-nav>
      <span className={`mk ${milestone.tone}`} data-m={milestone.mark} aria-hidden="true" />
      <span className="tt"><Name item={milestone} />: {controlsShown(milestone.says)}.</span>
      {ref(milestone.id, project)}
      {milestone.need && <span className="ask">{controlsShown(milestone.need)}</span>}
      <Segs milestone={milestone} tones={tones} inLink />
    </a>
  );
});
function ProgressPart({ milestones, rows, names, byProject, loose }) {
  if (!milestones.length && !loose) return null;
  return (
    <section className="lv-part" aria-labelledby="lv-progress" data-part="progress">
      <h2 id="lv-progress">Milestones <span className="r">{milestones.length}</span></h2>
      <div className="lv-list">
        {milestones.map(milestone => <MilestoneRow key={milestone.key} milestone={milestone} tones={tonesOf(milestone, rows)} project={byProject && names.get(milestone.project)} />)}
        {loose && <a className="lv-row" href={looseLink(loose.project)} data-milestone="none" data-nav><span className="mk" aria-hidden="true" /><span className="tt"><span className="tn">No milestone</span>: {plural(loose.open, "open task")}.</span></a>}
      </div>
    </section>
  );
}

function Lines({ milestone, rows }) {
  const layers = [];
  milestone.tasks.forEach((key, i) => { (layers[milestone.depths[i]] ??= []).push(key); });
  const lines = layers.filter(Boolean), label = i => i === 0 ? "First" : i === lines.length - 1 ? "Last" : "Then";
  const list = keys => keys.map(key => rows.get(key)).filter(Boolean).map(row => <TaskRow key={row.key} row={row} inMilestone />);
  return (
    <section className="lv-part" aria-labelledby="lv-lines" data-part="lines">
      <h2 id="lv-lines">Its tasks <span className="r">{milestone.tasks.length} · in "waits for" order</span></h2>
      <div className="lv-list">{lines.length > 1 ? lines.map((keys, i) => <div className="lv-line" key={i}><span className="ln">{label(i)}</span><div>{list(keys)}</div></div>) : list(lines[0] ?? [])}</div>
      {lines.length > 1 && <p className="lv-fold">Each task is one line below the last task that it waits for. Tasks on one line do not wait for each other, so they can run side by side. Merged tasks of any age stay here.</p>}
    </section>
  );
}

function ListPart({ id, label, keys, rows, names, byProject, fresh, all: everything }) {
  const [all, setAll] = useState(!!everything);
  if (!keys.length) return null;
  const shown = all ? keys : keys.slice(0, DONE_SHOWN);
  return (
    <section className="lv-part" aria-labelledby={`lv-${id}`} data-part={id}>
      <h2 id={`lv-${id}`}>{label} <span className="r">{keys.length}{shown.length < keys.length ? " · newest first" : ""}</span></h2>
      <div className="lv-list">{shown.map(key => rows.get(key)).filter(Boolean).map(row => <TaskRow key={row.key} row={row} project={byProject && names.get(row.project)} fresh={fresh?.(row)} />)}</div>
      {shown.length < keys.length && <button type="button" className="btn lv-more" onClick={() => setAll(true)}>Show all {keys.length}</button>}
    </section>
  );
}

function Since({ all, live, needs, books, since, previous, now }) {
  const from = since ?? time(now) - DAY;
  const merged = all.tasks.filter(row => live(row.project) && row.state === "merged" && time(row.doneAt) > from).length;
  const asked = needs.filter(need => time(need.askedAt) > from).length;
  const flags = books.reduce((n, book) => n + book.look, 0);
  return (
    <div className="lv-since" data-part="since">
      <span>{previous ? <>Since you looked at {clock(previous, now)}</> : "In the last 24 hours"}: <b>{merged} merged</b> · <b>{plural(asked, "new question")}</b> · <b>{flags} with a flag now</b></span>
      {previous && <button type="button" className="btn" onClick={markSeen}>Mark seen</button>}
    </div>
  );
}

const REPAIR = "Ask the chief to repair the logbook.";
const unreadLine = (book, name) => `${name}: ${book.overLimit ?? `the board cannot read the ${book.tables.join(", ")} ${book.tables.length === 1 ? "table" : "tables"} of its ${book.logbook} logbook. ${REPAIR}`}`;
function Unread({ projects, names }) {
  const bad = projects.filter(project => project.unread?.length || project.problem);
  if (!bad.length) return null;
  return <div className="lv-note bad" role="alert" data-part="failure">{bad.map(project => <p key={project.key}>{project.unread?.length ? project.unread.map(book => unreadLine(book, names.get(project.key))).join(" ") : `${names.get(project.key)}: ${project.problem} ${REPAIR}`} The rest of the board is current.</p>)}</div>;
}


export function Loading({ hash }) {
  return (
    <div className="lv" aria-busy="true">
      <p className="kind">{KIND[hash] ?? KIND[""]}</p>
      <h1>The board is reading the logbooks</h1>
      <p className="sub">This takes a few seconds after the board starts. The page fills in by itself.</p>
      {["Needs you", "At work", "Milestones"].map(label => <section className="lv-part" key={label}><h2>{label}</h2><i className="skel w6" /><i className="skel" /><i className="skel w4" /></section>)}
    </div>
  );
}

const cap = text => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
const Missing = ({ kind, text }) => <div className="lv"><p className="kind">{kind}</p><h1>{text}</h1><p className="sub">It may have moved or been removed. <a href="#">All projects</a></p></div>;

export function LevelPage({ all, page, now }) {
  const previous = useSeen(), place = placeOf(all, page);
  const names = new Map(all.projects.map(project => [project.key, project.name])), rows = new Map(all.tasks.map(row => [row.key, row]));
  const since = previous && time(previous);
  if (place.level === "project" && !place.project) return <Missing kind="Project" text="This project is not on the board" />;
  if (place.level === "milestone" && !place.project) return <Missing kind="Milestone" text="This milestone is not on the board" />;
  const top = place.level === "", project = place.project;
  const live = key => top ? !all.projects.find(item => item.key === key)?.archived : key === project.key;
  const scope = top ? all.levels.all : place.loose ? all.levels.loose[project.key] : place.milestone ? all.levels.milestones[place.milestone.key] : all.levels.projects[project.key];
  const inScope = new Set([...scope.needs, ...scope.work, ...scope.waits, ...scope.done]);
  const inPlace = (key, task, milestone) => top ? key === null || live(key) : place.level === "project" ? key === project.key : task ? inScope.has(task) : !!place.milestone && milestone === place.milestone.key;
  const needs = top ? liveNeeds(all) : all.needs.filter(need => inPlace(need.project, need.task?.key, need.milestone));
  const answered = all.answered.filter(item => inPlace(item.project, item.task.key));
  const books = all.agents.filter(book => top ? live(book.project) : book.project === project.key).map(book => ({ ...book, runs: book.runs.filter(run => top || place.level === "project" || inScope.has(run.task.key)) }));
  const milestones = top ? all.levels.all.milestones : place.level === "project" ? all.levels.projects[project.key].milestones : [];
  const shownMilestones = milestones.map(key => all.milestones.find(item => item.key === key)).filter(Boolean);
  const loose = place.level === "project" ? { project: project.key, open: openCount(all.levels.loose[project.key]) } : null;
  const freshDone = row => since !== null && time(row.doneAt) > since;
  const empty = place.milestone ? [] : [
    !scope.work.length && !books.some(book => book.runs.some(run => run.look)) && "no agent at work",
    ["", "project"].includes(place.level) && !shownMilestones.length && !loose?.open && "no milestone",
    !top && !scope.waits.length && "nothing waits",
    !scope.done.length && "nothing done in the last 7 days",
  ].filter(Boolean);
  const quiet = all.projects.filter(item => ["quiet", "older"].includes(item.list)).length, archived = all.projects.filter(item => item.archived).length;
  const head = top ? <><p className="kind">All projects</p><h1>All projects</h1><p className="sub">{plural(shownProjects(all).length, "project")} with work · {quiet} quiet · {archived} archived</p></>
    : place.level === "project" ? <><p className="kind">Project</p><h1>{project.name}</h1><p className="sub">{plural(project.open, "open task")}{project.lastActivity && ` · active ${ago(project.lastActivity, now)}`}{project.archived && " · archived"}</p></>
    : place.loose ? <><p className="kind">Milestone</p><h1>No milestone</h1><p className="sub">The tasks of {project.name} that are in no milestone.</p></>
    : <><p className="kind">Milestone · {project.name}</p><h1><Name item={place.milestone} /> <span className="id">{place.milestone.id}</span></h1>
      <p className="lede">{cap(place.milestone.says)}. {place.milestone.need ? <span className="ask">{controlsShown(place.milestone.need)}</span> : "Nothing needs you."}</p>
      <p className="sub">Goal: {place.milestone.goal ? controlsShown(place.milestone.goal.replace(/[^.?!]$/, "$&.")) : "the logbook keeps no goal for this milestone."} Done when each task that is not abandoned is merged or concluded.</p>
      <Segs milestone={place.milestone} tones={tonesOf(place.milestone, rows)} /></>;
  if (top && !all.projects.length) return <div className="lv">{head}<PairNote /><Start started={false} /></div>;
  return (
    <div className="lv" data-level={top ? "all" : place.level}>
      {head}
      <PairNote />
      <Unread projects={top ? all.projects.filter(item => !item.archived) : [project]} names={names} />
      {top && <Since all={all} live={live} needs={needs} books={books} since={since} previous={previous} now={now} />}
      {(!place.milestone || needs.length + answered.length > 0) && <NeedsPart all={all} needs={needs} answered={answered} byProject={top} since={since} now={now} here={place.milestone?.key} />}
      {place.milestone ? <>
        <WorkPart all={all} keys={[]} rows={rows} byProject={false} books={books} />
        <Lines milestone={place.milestone} rows={rows} />
      </> : <>
        <div className="lv-two">
          <WorkPart all={all} keys={scope.work} rows={rows} byProject={top} books={books} />
          <ProgressPart milestones={shownMilestones} rows={rows} names={names} byProject={top} loose={loose?.open ? loose : null} />
        </div>
        {empty.length > 0 && <p className="lv-fold" data-part="fold">Here: {empty.join(" · ")}.</p>}
        {!top && <ListPart id="waits" label="Waits" keys={scope.waits} rows={rows} names={names} all />}
        <ListPart id="done" label="Done in the last 7 days" keys={scope.done} rows={rows} names={names} byProject={top} fresh={freshDone} />
      </>}
      {place.level === "project" && <p className="lv-fold lv-more-pages">More for this project: <a href={`#overview?project=${q(project.key)}`}>chiefs and archive</a> · <a href={`#tasks?project=${q(project.key)}`}>Tasks</a> · <a href={`#agents?project=${q(project.key)}`}>Agents</a> · <a href={`#pull-requests?project=${q(project.key)}`}>Pull requests</a> · <a href={`#stats?project=${q(project.key)}`}>Stats</a></p>}
    </div>
  );
}
