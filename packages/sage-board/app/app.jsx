import { useEffect, useMemo, useRef, useState } from "react";
import { ChiefChips, CopyButton, PairNote, QuestionView, Stopped, useStopped } from "./actions.jsx";
import { BAR, listLink, movedTo, nowLink, pageOf, questionLink } from "./address.js";
import { Agents } from "./agents.jsx";
import { Decide, Unsent, useAnswers } from "./answers.jsx";
import { ArchiveLayer } from "./archive.jsx";
import { AlertIcon, Icon } from "./icons.jsx";
import { rowOf, selectRow, useKeys } from "./keys.jsx";
import { Panel } from "./menu.jsx";
import { MilestonePage, crumbParts } from "./milestone.jsx";
import { Hero, Loading, Now, Start } from "./now.jsx";
import { openPanel } from "./panel.js";
import { ProjectFilter, projectNamed, projectOfKey, projectView } from "./projects.jsx";
import { Pulls } from "./pulls.jsx";
import { RunPage } from "./run.jsx";
import { Stats } from "./stats.jsx";
import { TaskPage, controlsShown } from "./task.jsx";
import { Tasks } from "./tasks.jsx";
import { clock } from "./time.js";
import { LinkLost, useModel, useNow } from "./use-model.js";
import { missingOf, nowOf } from "../../sage-core/board-page.mjs";
import { oldReadWords } from "../../sage-core/state-words.mjs";

const THEME_KEY = "board-theme", FILTER_KEY = "board-chief";
const BLANK_UNTIL_MODEL_MS = 1000;

function pageHere(before) {
  const moved = movedTo(location.hash);
  if (moved) history.replaceState(history.state, "", moved);
  const page = pageOf(location.hash);
  return page.list ? page : { ...page, project: before?.project ?? null };
}
const same = href => [...document.querySelectorAll("a[href]")].filter(link => link.getAttribute("href") === href);
const plainClick = event => !event.button && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

const rowLeadingTo = from => rowOf([...document.querySelectorAll(".main [data-nav][href]")].filter(row => [from, from.split("&")[0]].includes(row.getAttribute("href"))).sort((a, b) => b.getAttribute("href").length - a.getAttribute("href").length)[0]);

function useHashPage(ready) {
  const [page, setPage] = useState(pageHere), places = useRef(new Map()), left = useRef(null), shown = useRef(null);
  useEffect(() => {
    history.scrollRestoration = "manual";
    let last = location.hash;
    const changed = () => {
      const next = pageHere();
      if (next.path === "task" && typeof history.state?.from !== "string") history.replaceState({ ...history.state, from: last.replace(/^#\/?/, "") }, "");
      if (next.path !== pageOf(last).path && typeof history.state?.focus !== "string") scrollTo(0, 0);
      left.current = last; last = location.hash; setPage(pageHere);
    };
    const placeOfShownPage = () => { if (shown.current === location.hash) places.current.set(location.hash, scrollY); };
    const keep = event => {
      const link = event.target.closest?.('a[href^="#"], a[href^="/read/"]');
      if (link && plainClick(event) && link.target !== "_blank") history.replaceState({ ...history.state, scroll: scrollY, focus: link.getAttribute("href"), nth: same(link.getAttribute("href")).indexOf(link) }, "");
    };
    const themed = event => {
      const link = event.target.closest?.('a[href^="/read/"]');
      if (!link) return;
      const url = new URL(link.href);
      if (document.documentElement.dataset.theme === "light") url.searchParams.set("theme", "light"); else url.searchParams.delete("theme");
      link.href = `${url.pathname}${url.search}${url.hash}`;
    };
    const opens = ["click", "auxclick", "contextmenu"];
    addEventListener("hashchange", changed); addEventListener("scroll", placeOfShownPage, { passive: true }); document.addEventListener("click", keep, true);
    for (const name of opens) document.addEventListener(name, themed, true);
    return () => { removeEventListener("hashchange", changed); removeEventListener("scroll", placeOfShownPage); document.removeEventListener("click", keep, true); for (const name of opens) document.removeEventListener(name, themed, true); };
  }, []);
  useEffect(() => {
    const kept = history.state, from = left.current;
    shown.current = location.hash;
    if (page.path === "task" || !ready) return;
    left.current = null;
    if (typeof kept?.focus === "string") {
      scrollTo(0, kept.scroll);
      const link = same(kept.focus)[kept.nth];
      link?.focus({ preventScroll: true }); rowOf(link)?.classList.add("came");
    } else if (from && rowLeadingTo(from)) {
      if (places.current.has(location.hash)) scrollTo(0, places.current.get(location.hash));
      selectRow(rowLeadingTo(from), true);
    }
  }, [page, ready]);
  return page;
}

function useTheme() {
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark"; } catch { return "dark"; }
  });
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  const flip = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    try { localStorage.setItem(THEME_KEY, next); } catch {}
  };
  return [theme, flip];
}

const behind = model => model.oldRead || model.boardProblems.length > 0;
const dataAt = ({ model, lostAt }) => behind(model) || model.saved ? model.at : lostAt;
function Live({ read, now }) {
  const { model, link, notice } = read, time = at => clock(at, now);
  const [tone, text] = !model ? link === "connecting" && !notice ? ["wait", "reading"] : ["bad", "no read to show"]
    : link === "lost" ? ["bad", `not updated since ${time(dataAt(read))}`]
    : model.saved ? ["wait", <>from {time(model.at)}<span className="wide">, updates now</span></>]
    : behind(model) ? ["bad", `not updated since ${time(model.at)}`] : ["", "live"];
  return <span className={`live ${tone}`} role="status"><i aria-hidden="true" /><span>{text}</span></span>;
}

function Banner({ read, page, project, now }) {
  const { model, link, notice } = read, time = at => clock(at, now);
  const text = notice ? notice
    : !model ? link !== "connecting" && <><b>The board cannot reach its server on this Mac.</b> It tries again every few seconds. If this lasts, check that the board service runs.</>
    : link === "lost" ? <><b>The board lost its link to this Mac's server.</b> You see the last read, from {time(dataAt(read))}. It tries again by itself. Answers wait until the link is back.</>
    : model.oldRead && page.bar !== "results" && <><b>Not updated since {time(model.at)}.</b> {oldReadWords(model.oldRead)}</>;
  const missing = model ? missingOf(model, project) : [];
  return text || missing.length > 0 ? <div className="banner fail" role="alert"><AlertIcon /><div>{text}{missing.map(({ head, text, copy }) => <div className="miss" key={head}><p><b>{controlsShown(head)}</b> {controlsShown(text)}</p>{copy && <CopyButton text={copy}>Copy a request for the chief</CopyButton>}</div>)}</div></div> : null;
}

function useHeld(waiting) {
  const [held, setHeld] = useState(true);
  useEffect(() => { const timer = setTimeout(() => setHeld(false), BLANK_UNTIL_MODEL_MS); return () => clearTimeout(timer); }, []);
  return held && waiting;
}

function useChiefFilter() {
  const [filter, setFilter] = useState(() => { try { return sessionStorage.getItem(FILTER_KEY); } catch { return null; } });
  const set = value => { setFilter(value); try { value ? sessionStorage.setItem(FILTER_KEY, value) : sessionStorage.removeItem(FILTER_KEY); } catch {} };
  return [filter, set];
}

function Bar({ page, scope, asked, problems, first }) {
  return (
    <nav className="nav" aria-label="Pages">{BAR.map(([id, name, path]) => (
      <a key={id} href={id === "needs" && first ? first : listLink(path, scope)} data-bar={id} aria-current={id === page.bar ? "page" : undefined}>
        <Icon name={id} />{name}
        {id === "needs" && asked + problems > 0 && <span className={asked ? "ct" : "ct bad"}>{asked || problems}<span className="sr">{asked ? " question" : " problem"}{(asked || problems) !== 1 && "s"}</span></span>}
      </a>
    ))}</nav>
  );
}

const WORK = [["tasks", "Tasks"], ["pull-requests", "Pull requests"]];
const WorkLists = ({ page, scope }) => <nav className="pills" aria-label="Work">{WORK.map(([path, name]) => <a key={path} className="pillopt" href={listLink(path, scope)} aria-current={path === page.path ? "page" : undefined}>{name}</a>)}</nav>;

const Crumb = ({ parts }) => (
  <nav className="crumb" aria-label="Where you are">{parts.map(([name, href], i) => i === parts.length - 1 ? <b key={i} aria-current="page">{controlsShown(name)}</b> : <span key={i}><a href={href}>{controlsShown(name)}</a><span aria-hidden="true"> ›</span></span>)}</nav>
);

export function App() {
  const read = useModel("/app/events"), { link, notice } = read, now = useNow(), all = useAnswers(read.model), page = useHashPage(!!all);
  const [theme, flip] = useTheme(), [chosen, setChief] = useChiefFilter(), stopped = useStopped(), held = useHeld(!all && !notice && link === "connecting");
  const { path, params, project: asked } = page, project = all && projectNamed(all.projects, asked), scope = all ? project?.key : asked;
  const model = useMemo(() => all && projectView(all, project), [all, project]);
  const everywhere = useMemo(() => all && nowOf(all, { now: Date.parse(now), clock: at => clock(at, now) }), [all, now]);
  const here = useMemo(() => project ? nowOf(all, { project: project.key, now: Date.parse(now), clock: at => clock(at, now) }) : everywhere, [everywhere, project?.key]);
  const rows = useMemo(() => new Map(all?.tasks.map(task => [task.key, task])), [all?.tasks]);
  const key = params.get("key") ?? "", itsProject = all && !page.list ? projectOfKey(all.projects, key) ?? projectNamed(all.projects, params.get("project")) : project;
  const parts = all && !page.list ? crumbParts(all, page) : null, chief = project && model.chiefs.find(item => item.key === chosen) || null;
  const questions = everywhere?.questions.length ?? 0, problems = everywhere?.problems.length ?? 0, first = [...here?.questions ?? [], ...everywhere?.questions ?? []].find(({ need }) => need.gate)?.need;
  useKeys(parts?.slice(0, -1).at(-1)?.[1] ?? null);
  useEffect(() => { document.title = `${questions ? `(${questions}) ` : ""}${page.name} · sage board`; }, [questions, page.name]);
  if (stopped) return <Stopped at={stopped} />;
  if (held) return null;
  const item = path === "task" ? <TaskPage key={key} taskKey={key} tab={params.get("tab")} at={all?.at} project={itsProject} from={history.state?.from}>
    {all?.needs.filter(need => need.task?.key === key).map(need => <Decide key={need.key} need={need} archived={projectOfKey(all.projects, key)?.archived} now={all.at} theme={theme} />)}
    {all?.answered.filter(answer => answer.task.key === key).map(answer => <Decide key={answer.key} answered={answer} now={all.at} theme={theme} />)}
    {all && <Unsent answers={all.unsent.filter(({ need }) => need.task?.key === key)} />}
  </TaskPage> : path === "run" ? <RunPage key={`${key} ${params.get("run")}`} taskKey={key} runId={params.get("run") ?? ""} all={all} project={itsProject} /> : null;
  const body = item ? item
    : !all ? link === "connecting" && !notice && <Loading />
    : path === "question" ? <QuestionView key={key} needKey={key} openId={params.get("open")} model={all} questions={everywhere.questions} theme={theme} project={projectOfKey(all.projects, key)} />
    : path === "milestone" ? <MilestonePage all={all} params={params} theme={theme} />
    : here.start && !project ? <Start archived={all.projects.length > 0} bar={page.bar} />
    : path === "tasks" ? <Tasks model={model} params={params} chief={chief} />
    : path === "pull-requests" ? <Pulls model={model} chief={chief} />
    : path === "agents" ? <Agents model={model} chief={chief} />
    : path === "stats" ? <Stats all={all} project={project} />
    : path === "needs" ? <Hero page={here} all={all} rows={rows} project={project?.key} now={now} />
    : <Now page={here} all={all} rows={rows} project={project?.key} now={now} />;
  return (
    <LinkLost.Provider value={link === "lost"}>
      <a className="skip" href="#main" onClick={event => { event.preventDefault(); document.getElementById("main").focus(); }}>Go to the page</a>
      <div className="app">
        <header className="top">
          <a className="logo" href={nowLink(scope)} aria-label="sage, go to Now"><span className="moon" aria-hidden="true" />sage</a>
          <Bar page={page} scope={scope} asked={questions} problems={problems} first={first && questionLink(first.key)} />
          <Live read={read} now={now} />
          <button type="button" className="icb" aria-label="Board menu" aria-haspopup="dialog" onClick={() => openPanel("menu")}><Icon name="menu" /></button>
        </header>
        <main className={link === "lost" ? "main old" : "main"} id="main" tabIndex={-1}>
          <div className="under">
            {page.list ? <><h1>{page.name}</h1>{page.bar === "work" && <WorkLists page={page} scope={scope} />}</> : parts && <Crumb parts={parts} />}
            {page.list && everywhere?.projects.length > 0 && <ProjectFilter projects={everywhere.projects} chosen={project} path={path} />}
          </div>
          <Banner read={read} page={page} project={itsProject} now={now} />
          <PairNote />
          {all && asked && !project && page.list && <p className="banner" role="status">This board shows no project {asked.slice(0, 80)}, so it shows all projects.</p>}
          {all && <ArchiveLayer all={all} current={path === "question" ? null : itsProject} now={now} />}
          {model && project && page.list && page.bar !== "now" && page.bar !== "results" && page.bar !== "needs" && <ChiefChips chiefs={model.chiefs} filter={chief?.key ?? null} setFilter={setChief} />}
          {body}
        </main>
      </div>
      <Panel all={all} page={everywhere} path={page.list ? path : "now"} theme={theme} flip={flip} now={now} />
    </LinkLost.Provider>
  );
}
