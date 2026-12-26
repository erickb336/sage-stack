import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ChiefChips, CopyButton, PairNote, QuestionView, Stopped, useStopped } from "./actions.jsx";
import { BAR, listLink, nowLink, questionLink } from "./address.js";
import { Agents } from "./agents.jsx";
import { useAnswers } from "./answers.jsx";
import { ArchiveLayer } from "./archive.jsx";
import { Crumb, crumbParts } from "./crumb.jsx";
import { AlertIcon, Icon } from "./icons.jsx";
import { useKeys } from "./keys.jsx";
import { Panel } from "./menu.jsx";
import { Hero, Loading, Now, Start } from "./now.jsx";
import { openPanel } from "./panel.js";
import { ProjectFilter, projectNamed, projectOfKey, projectView } from "./projects.jsx";
import { RunPage } from "./run.jsx";
import { Side } from "./side.jsx";
import { Stats } from "./stats.jsx";
import { FilesPage, controlsShown } from "./task.jsx";
import { clock } from "./time.js";
import { LinkLost, useHour, useModel } from "./use-model.js";
import { usePage } from "./use-page.js";
import { Work, WorkLoading } from "./work.jsx";
import { boardFacts, missingOf, nowOf } from "../../sage-core/board-page.mjs";
import { oldReadWords } from "../../sage-core/state-words.mjs";

const THEME_KEY = "board-theme", FILTER_KEY = "board-chief";
const BLANK_UNTIL_MODEL_MS = 1000;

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

const WIDE = matchMedia("(min-width: 1240px)");
const onWide = fn => { WIDE.addEventListener("change", fn); return () => WIDE.removeEventListener("change", fn); };

export function App() {
  const read = useModel("/app/events"), { link, notice } = read, hour = useHour(), all = useAnswers(read.model), [page, side] = usePage(!!all), wide = useSyncExternalStore(onWide, () => WIDE.matches);
  const [theme, flip] = useTheme(), [chosen, setChief] = useChiefFilter(), stopped = useStopped(), held = useHeld(!all && !notice && link === "connecting");
  const { path, params, project: asked, open } = page, project = all && projectNamed(all.projects, asked), scope = all ? project?.key : asked;
  const now = useMemo(() => new Date().toISOString(), [all, hour]), facts = useMemo(() => all && boardFacts(all, { now: Date.parse(now), clock: at => clock(at, now) }), [all, now]);
  const everywhere = useMemo(() => facts && nowOf(facts), [facts]), here = useMemo(() => project ? nowOf(facts, project.key) : everywhere, [everywhere, project?.key]);
  const rows = facts?.tasks, key = params.get("key") ?? "", itsProject = all && !page.list ? projectOfKey(all.projects, key) : project, parts = all && !page.list ? crumbParts(all, page) : null;
  const questions = everywhere?.questions.length ?? 0, problems = everywhere?.problems.length ?? 0, first = [...here?.questions ?? [], ...everywhere?.questions ?? []].find(({ need }) => need.gate)?.need;
  useKeys(parts?.at(-2)[1], open && all ? { ...side, key: open } : null);
  useEffect(() => { document.title = `${questions ? `(${questions}) ` : ""}${page.name} · sage board`; }, [questions, page.name]);
  if (stopped) return <Stopped at={stopped} />;
  if (held) return null;
  const start = here?.start && !project, beside = open && all && path === "work" && !start && wide;
  const onAgents = () => {
    const model = projectView(all, project), chief = project && model.chiefs.find(item => item.key === chosen) || null;
    return <>{project && <ChiefChips chiefs={model.chiefs} filter={chief?.key ?? null} setFilter={setChief} />}<Agents model={model} chief={chief} /></>;
  };
  const body = path === "task" ? <FilesPage key={`${key} ${params.get("tab")}`} taskKey={key} tab={params.get("tab")} at={all?.at} project={itsProject} />
    : path === "run" ? <RunPage key={`${key} ${params.get("run")}`} taskKey={key} runId={params.get("run") ?? ""} all={all} project={itsProject} />
    : !all ? link === "connecting" && !notice && (path === "work" ? <WorkLoading view={page.view} /> : <Loading />)
    : path === "question" ? <QuestionView key={key} needKey={key} openId={params.get("open")} model={all} questions={everywhere.questions} theme={theme} project={projectOfKey(all.projects, key)} />
    : start ? <Start archived={all.projects.length > 0} bar={page.bar} />
    : path === "work" ? <Work facts={facts} page={page} project={project} />
    : path === "agents" ? onAgents()
    : path === "stats" ? <Stats all={all} project={project} />
    : path === "needs" ? <Hero page={here} all={all} rows={rows} project={project?.key} />
    : <Now page={here} all={all} rows={rows} project={project?.key} now={now} />;
  return (
    <LinkLost.Provider value={link === "lost"}>
      <a className="skip" href="#main" onClick={event => { event.preventDefault(); document.getElementById("main").focus(); }}>Go to the page</a>
      <div className={beside ? "app beside" : "app"}>
        <header className="top">
          <a className="logo" href={nowLink(scope)} aria-label="sage, go to Now"><span className="moon" aria-hidden="true" />sage</a>
          <Bar page={page} scope={scope} asked={questions} problems={problems} first={first && questionLink(first.key)} />
          <Live read={read} now={now} />
          <button type="button" className="icb" aria-label="Board menu" aria-haspopup="dialog" onClick={() => openPanel("menu")}><Icon name="menu" /></button>
        </header>
        <main className={link === "lost" ? "main old" : "main"} id="main" tabIndex={-1}>
          <div className="under">
            {page.list ? <h1>{page.name}</h1> : parts && <Crumb parts={parts} />}
            {page.list && everywhere?.projects.length > 0 && <ProjectFilter projects={everywhere.projects} chosen={project} page={page} />}
          </div>
          <Banner read={read} page={page} project={itsProject} now={now} />
          <PairNote />
          {all && asked && !project && page.list && <p className="banner" role="status">This board shows no project {asked.slice(0, 80)}, so it shows all projects.</p>}
          {all && <ArchiveLayer all={all} current={path === "question" ? null : itsProject} now={now} />}
          {body}
        </main>
      </div>
      {open && all && <Side open={open} beside={beside} facts={facts} all={all} side={side} now={now} />}
      <Panel all={all} page={everywhere} path={page.list ? path : "now"} view={page.view} theme={theme} flip={flip} now={now} />
    </LinkLost.Provider>
  );
}
