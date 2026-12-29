import { useEffect, useMemo, useState } from "react";
import { CopyButton, CopyRequest, PairNote, Stopped, useStopped } from "./actions.jsx";
import { BAR, isGuide, isWide, listLink, nowLink } from "./address.js";
import { Agents } from "./agents.jsx";
import { useAnswers } from "./answers.jsx";
import { ArchiveLayer } from "./archive.jsx";
import { useReadAhead } from "./gate.jsx";
import { AlertIcon, Icon } from "./icons.jsx";
import { JumpButton } from "./jump.jsx";
import { useKeys } from "./keys.jsx";
import { Panel } from "./menu.jsx";
import { Needs } from "./needs.jsx";
import { Loading, Now, Start } from "./now.jsx";
import { useNotify } from "./notify.js";
import { openPanel, useHeldPlace } from "./panel.js";
import { ProjectFilter, projectNamed } from "./projects.jsx";
import { Results } from "./results.jsx";
import { useLook } from "./seen.js";
import { Side } from "./side.jsx";
import { controlsShown } from "./task.jsx";
import { clock } from "./time.js";
import { Filter, LinkLost, mediaHook, useModel, useStep } from "./use-model.js";
import { usePage } from "./use-page.js";
import { Work, WorkLoading } from "./work.jsx";
import { boardFacts, missingOf, nowOf } from "../../sage-core/board-page.mjs";
import { oldReadWords } from "../../sage-core/state-words.mjs";

const THEME_KEY = "board-theme";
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
    : link === "lost" ? ["bad", "not running"]
    : model.saved ? ["wait", <>from {time(model.at)}<span className="wide">, updates now</span></>]
    : behind(model) ? ["bad", `not updated since ${time(model.at)}`] : ["", "live"];
  return <span className={`live ${tone}`} role="status"><i aria-hidden="true" /><span>{text}</span></span>;
}

function Banner({ read, project, now }) {
  const { model, link, notice } = read, time = at => clock(at, now);
  const text = notice ? notice
    : link === "lost" ? <><b>The board is not running.</b> {model && <>You see it as it was at {time(dataAt(read))}. </>}To start it, type <b>show board</b> in a chief's chat.{model && " Answers wait until then."}</>
    : !model ? null
    : model.oldRead && <><b>Not updated since {time(model.at)}.</b> {oldReadWords(model.oldRead)}</>;
  const missing = model ? missingOf(model, project) : [];
  return text || missing.length > 0 ? <div className="banner fail" role="alert"><AlertIcon /><div>{text}{link === "lost" && !notice && <> <CopyButton text="show board" /></>}{missing.map(({ head, text, copy }) => <div className="miss" key={head}><p><b>{controlsShown(head)}</b> {controlsShown(text)}</p>{copy && <CopyRequest text={copy} />}</div>)}</div></div> : null;
}

function useHeld(waiting) {
  const [held, setHeld] = useState(true);
  useEffect(() => { if (!waiting) return; const timer = setTimeout(() => setHeld(false), BLANK_UNTIL_MODEL_MS); return () => clearTimeout(timer); }, [waiting]);
  return held && waiting;
}

function Bar({ page, scope, asked, problems }) {
  return (
    <nav className="nav" aria-label="Pages">{BAR.map(([id, name]) => (
      <a key={id} href={listLink(id, scope)} data-bar={id} aria-current={id === page.path ? "page" : undefined}>
        <Icon name={id} />{name}
        {id === "needs" && asked + problems > 0 && <span className={asked ? "ct" : "ct bad"}>{asked || problems}<span className="sr">{asked ? " question" : " problem"}{(asked || problems) !== 1 && "s"}</span></span>}
      </a>
    ))}</nav>
  );
}

const useWide = mediaHook("(min-width: 1240px)");

export function App() {
  const read = useModel("/app/events"), { link, notice } = read, step = useStep(), all = useAnswers(read.model), [page, side] = usePage(!!all), wide = useWide();
  const [theme, flip] = useTheme(), stopped = useStopped(), held = useHeld(!all && !notice && link === "connecting");
  const { path, project: asked, open } = page, project = all && projectNamed(all.projects, asked), scope = all ? project?.key : asked;
  const now = useMemo(() => new Date().toISOString(), [all, step]), facts = useMemo(() => all && boardFacts(all, { now: Date.parse(now), clock: at => clock(at, now) }), [all, now]);
  const everywhere = useMemo(() => facts && nowOf(facts), [facts]), here = useMemo(() => project ? nowOf(facts, project.key) : everywhere, [everywhere, project?.key]);
  const questions = everywhere?.questions.length ?? 0, problems = everywhere?.problems.length ?? 0;
  useReadAhead(everywhere?.questions);
  useLook();
  useHeldPlace(page);
  useNotify(everywhere?.questions);
  useKeys(open && all ? { ...side, key: open } : null);
  useEffect(() => { document.title = `${questions ? `(${questions}) ` : ""}${page.name} · sage board`; }, [questions, page.name]);
  if (stopped) return <Stopped at={stopped} />;
  if (held) return null;
  const start = here?.start && !project && !page.q && !all.refused.length, beside = open && all && (path === "work" || isGuide(open)) && !start && wide && !isWide(open);
  const body = !all ? link === "connecting" && !notice && (path === "work" ? <WorkLoading view={page.view} /> : <Loading />)
    : start ? <Start archived={all.projects.length > 0} bar={path} />
    : path === "work" ? <Work facts={facts} page={page} project={project} />
    : path === "agents" ? <Agents key={project?.key} view={page.view} all={all} facts={facts} project={project?.key} now={now} />
    : path === "results" ? <Results key={project?.key} all={all} facts={facts} project={project?.key} now={now} />
    : path === "needs" ? <Needs key={project?.key} page={here} facts={facts} all={all} project={project?.key} q={page.q} open={open} elsewhere={questions - here.questions.length} theme={theme} side={side} now={now} />
    : <Now page={here} all={all} rows={facts.tasks} project={project?.key} now={now} />;
  return (
    <LinkLost.Provider value={link === "lost"}><Filter.Provider value={scope}>
      <a className="skip" href="#main" onClick={event => { event.preventDefault(); document.getElementById("main").focus(); }}>Go to the page</a>
      <div className={beside ? "app beside" : "app"}>
        <header className="top">
          <a className="logo" href={nowLink(scope)} aria-label="sage, go to Now"><span className="moon" aria-hidden="true" />sage</a>
          <Bar page={page} scope={scope} asked={questions} problems={problems} />
          <Live read={read} now={now} />
          <JumpButton />
          <button type="button" className="icb" aria-label="Board menu" aria-haspopup="dialog" onClick={() => openPanel("menu")}><Icon name="menu" /></button>
        </header>
        <main className={link === "lost" ? "main old" : "main"} id="main" tabIndex={-1}>
          <div className="under">
            <h1>{page.name}</h1>
            {everywhere?.projects.length > 0 && <ProjectFilter projects={everywhere.projects} chosen={project} page={page} />}
          </div>
          <Banner read={read} project={project} now={now} />
          <PairNote />
          {all && asked && !project && <p className="banner" role="status">This board shows no project {asked.slice(0, 80)}, so it shows all projects.</p>}
          {all && <ArchiveLayer all={all} current={project} now={now} />}
          {body}
        </main>
      </div>
      {open && all && (path !== "needs" || start) && <Side open={open} beside={beside} facts={facts} all={all} side={side} now={now} theme={theme} project={project?.key} />}
      <Panel all={all} facts={facts} page={everywhere} path={path} view={page.view} theme={theme} flip={flip} now={now} />
    </Filter.Provider></LinkLost.Provider>
  );
}
