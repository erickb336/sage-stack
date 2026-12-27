import { memo, useState } from "react";
import { CopyButton } from "./actions.jsx";
import { AGENTS, guideLink, startLink, taskLink } from "./address.js";
import { Icon } from "./icons.jsx";
import { Frame, Section, Skeleton } from "./frame.jsx";
import { controlsShown, inWords } from "./task.jsx";
import { dayOf, plural } from "./time.js";
import { pathOf, useAnswer } from "./use-model.js";
import { plain, useKept } from "./work.jsx";
import { GUIDE_KINDS, NOT_COUNTED, NO_USE, agentWord, cap, guideNote, guideRequest, guideScope, guideTotal, noGuideUse } from "../../sage-core/state-words.mjs";

const ROWS = 6, ROLES = 3, FILTER_MAX = 80, KINDS = Object.keys(GUIDE_KINDS), CHIEF = "chief-of-staff";
const LOOKS = { used: "used", uncounted: "uncounted", new: "new" }, lookOf = guide => LOOKS[guide.state] ?? "none", ORDER = ["used", "uncounted", "none", "new"];
export const starterWord = role => role === CHIEF ? "chief" : agentWord(role);
const useGuides = (project, all) => useAnswer(project ? pathOf("guides", project) : "guides", all.saved || all.agents);
const byUse = (a, b) => b.used - a.used;
const getsIt = ({ roles, atStart }) => atStart ? "Agents start with it" : roles.slice(0, ROLES).map(role => cap(starterWord(role))).join(", ") + (roles.length > ROLES ? ` and ${roles.length - ROLES} more` : "");
const Bars = ({ values, className = "" }) => { const most = Math.max(...values, 1); return <span className={`gspark ${className}`} aria-hidden="true">{values.map((value, i) => <i key={i} style={{ height: value ? `${Math.max(12, value / most * 100)}%` : 0 }} />)}</span>; };

const Row = memo(function Row({ guide, most }) {
  const { name, title, state, why, kind, used, started, weeks } = guide, note = state === "used" ? getsIt(guide) : state === "unknown" ? cap(GUIDE_KINDS[kind]) : state === "new" ? guideNote(guide, dayOf)[1] : why ?? getsIt(guide);
  return (
    <li data-guide={name}><a className={used ? "gr" : "gr bare"} href={guideLink(name)} data-nav>
      <span><b>{controlsShown(title)}</b>{note && <span className="muted">{note}</span>}</span>
      {used > 0 && <><span className="guse" aria-hidden="true"><i style={{ width: `${started / most * 100}%` }} /><i className="opened" style={{ width: `${(used - started) / most * 100}%` }} /></span><span className="gnum">{used}<span className="sr"> {used === 1 ? "agent" : "agents"}</span></span>{weeks.length > 1 && <Bars values={weeks} />}</>}
    </a></li>
  );
});

function Group({ name, guides, most, every, open, className = "" }) {
  const shown = every ? guides : guides.slice(0, ROWS), hidden = guides.length - shown.length;
  return guides.length > 0 && (
    <section className={`nc guides-of ${className}`} aria-label={name} data-home={`[data-guide="${guides[ROWS]?.name}"] a`}>
      <h2>{name} <span className="lab">{guides.length}</span></h2>
      <ul>{shown.map(guide => <Row key={guide.name} guide={guide} most={most} />)}</ul>
      {hidden > 0 && <button type="button" className="kmore" onClick={open}>Show {hidden} more</button>}
    </section>
  );
}

function Total({ use, guides }) {
  const [number, text] = guideTotal({ ...use, guides }, dayOf), count = look => guides.filter(guide => lookOf(guide) === look).length;
  return (
    <section className="nc gtotal" aria-label="All guides">
      <div><p className="big">{number} <small>of {guides.length}</small></p><p>{text}</p></div>
      <div className="gmap" role="img" aria-label={`${plural(count("used"), "guide")} in use, ${count("uncounted")} not counted, ${count("none")} with no use, ${count("new")} new`}>
        {KINDS.map(kind => <span key={kind}><span>{guides.filter(guide => guide.kind === kind).sort((a, b) => ORDER.indexOf(lookOf(a)) - ORDER.indexOf(lookOf(b)) || byUse(a, b)).map(guide => <i key={guide.name} className={lookOf(guide)} />)}</span><span className="lab">{kind}</span></span>)}
      </div>
      <p className="leg"><span><i className="used" />In use</span><span><i className="uncounted" />Not counted</span><span><i className="none" />No use</span><span><i className="new" />New</span></p>
    </section>
  );
}

const Starts = ({ starts, titles }) => (
  <section className="nc guides-of" aria-labelledby="starts-h">
    <h2 id="starts-h">What each agent starts with</h2><p className="muted">The text of its role and its principles. Its task comes after it.</p>
    <div className="gstarts">{starts.map(({ role, words, principles }) => <a key={role} className="hp" href={startLink(role)} data-nav><span>{cap(starterWord(role))}</span>{words !== null && <span className="lab">{words} words</span>}<span className="muted">{principles.map(name => titles.get(name)).join(" · ")}</span></a>)}</div>
  </section>
);

const Unread = ({ problem }) => problem === null || problem === undefined ? <section className="nc" role="status"><span className="sr">Reading…</span><i className="sk" /><i className="sk" /><i className="sk" /></section>
  : <section className="nc" role="status"><p className="stand">The board cannot read the guides now.</p><p className="muted">Reload the page to try again.</p></section>;
const NoList = () => <section className="nc"><p className="stand">This board has no list of guides.</p><p className="muted">It runs from a copy that has no plugin folder. Open the board from sage's plugin: type show board in a chief's chat.</p></section>;

export function Guides({ all, project }) {
  const { data: use, problem } = useGuides(project, all), [kept, setFilter] = useKept("guides", ""), [every, setEvery] = useKept("guide-rows", []);
  if (!use) return <Unread problem={problem} />;
  if (!use.guides) return <NoList />;
  const filter = kept.slice(0, FILTER_MAX), words = plain(filter), on = words !== " ", nothing = noGuideUse(use, dayOf), most = Math.max(...use.guides.map(guide => guide.used), 1);
  const found = !on ? use.guides : use.guides.filter(guide => plain([guide.title, guide.name, guide.kind, ...guide.roles.map(starterWord)].join(" ")).includes(words));
  const group = (name, guides, className) => <Group key={name} name={name} guides={guides} most={most} every={on || every.includes(name)} open={() => setEvery([...every, name])} className={className} />;
  const inState = state => found.filter(guide => guide.state === state);
  return <>
    <div className="gtools">
      <label className="find"><Icon name="find" /><span className="sr">Filter the guides</span><input type="search" value={filter} maxLength={FILTER_MAX} onChange={event => setFilter(event.target.value)} placeholder="Filter: a name, principle, Tester" autoComplete="off" /></label>
      {!nothing && <p className="lab">{guideScope(use, dayOf)}</p>}
    </div>
    <p className="sr" role="status">{on && plural(found.length, "guide")}</p>
    {!found.length ? <section className="nc none-found" data-home=".find input"><h2>No guide matches.</h2><button type="button" className="lnk" onClick={() => setFilter("")}>Clear the filter</button></section>
      : <div className="gpage">
        {!on && (nothing ? <section className="nc"><p className="stand">{nothing[0]}</p><p className="muted">{nothing[1]}</p></section> : <Total use={use} guides={use.guides} />)}
        {nothing ? KINDS.map(kind => group(kind, found.filter(guide => guide.kind === kind))) : <>
          {Object.entries(NO_USE).map(([state, name]) => group(name, inState(state), "unused"))}
          {inState("used").length > 0 && <p className="leg"><span><i className="used" />Agents that started with it</span><span><i className="opened" />Agents that only opened it</span>{use.weeks.length > 1 && <span>Small bars: each week, {use.weeks.length} weeks</span>}</p>}
          {KINDS.map(kind => group(kind, inState("used").filter(guide => guide.kind === kind).sort(byUse)))}
          {group(NOT_COUNTED, inState("uncounted"), "unused")}
        </>}
        {!on && <Starts starts={use.starts} titles={new Map(use.guides.map(guide => [guide.name, guide.title]))} />}
      </div>}
  </>;
}

const ReadText = ({ kind, name, title, theme }) => <iframe src={`/read/${kind}/${name}?in=board${theme === "light" ? "&theme=light" : ""}`} sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer" title={title} />;
const OTHER = { claude: ["Claude", "Codex"], codex: ["Codex", "Claude"] };
const ForProvider = ({ provider }) => <p className="muted">This is the text for {OTHER[provider][0]}. This board does not show the text for {OTHER[provider][1]}.</p>;

function Request({ act, guide, use, open, side, up }) {
  const [text, setText] = useState(() => guideRequest(act, guide, use, dayOf));
  return (
    <Frame open={open} side={side} up={up} name={act === "remove" ? "Remove it?" : "Update it?"}>
      <p>The board changes nothing. It writes this request, and you send it in a chief's chat.</p>
      {act === "remove" && guide.used > 0 && <p className="rd">Agents still use it: {guide.used} {use.since ? `since ${dayOf(use.since)}` : "in 30 days"}.</p>}
      <label className="grequest"><span className="lab">Your request. You can change it.</span><textarea value={text} rows={9} onChange={event => setText(event.target.value)} /></label>
      <div className="btns"><CopyButton text={text} className="b calm">Copy the request</CopyButton><button type="button" className="b" onClick={up.go}>Cancel</button></div>
    </Frame>
  );
}

function Used({ guide, use }) {
  return <>
    <Section label={use.since ? `Use since ${dayOf(use.since)}` : "Use in 30 days"}>
      <div className="gcounts">{!guide.atStart && <p><b className="big">{guide.started}</b>{guide.started === 1 ? "agent" : "agents"} started with it</p>}<p><b className="big">{guide.opened}</b>{guide.opened === 1 ? "agent" : "agents"} opened it</p></div>
      <p className="muted">{guideScope(use, dayOf)} A count does not show that it helped.</p>
    </Section>
    {use.weeks.length > 1 && guide.weeks.some(Boolean) && <Section label={`Each week, ${use.weeks.length} weeks`}><Bars values={guide.weeks} className="wide" /><p className="nh lab"><span>{dayOf(use.weeks[0])}</span><span>this week</span></p></Section>}
  </>;
}

function GuidePanel({ guide, use, open, side, facts, theme }) {
  const note = guideNote(guide, dayOf), tasks = guide.tasks.filter(([key]) => facts.byKey.has(key)), more = guide.taskCount - tasks.length;
  return (
    <Frame open={open} side={side} name={guide.title} crumb={cap(GUIDE_KINDS[guide.kind])}>
      {guide.about && <p>{inWords(guide.about)}</p>}
      {note && (use.counted > 0 || guide.why) && <div className="askbox plain"><h3 className="lab">{note[0]}</h3><p>{cap(note[1])}</p></div>}
      {use.counted > 0 && guide.state !== "uncounted" && <Used guide={guide} use={use} />}
      <Section label="Who gets it at the start">{guide.roles.length ? <div className="btns">{guide.roles.map(role => <a key={role} className="pill" href={startLink(role)}>{cap(starterWord(role))}</a>)}</div>
        : <p>{guide.atStart ? "Agents start with it. The record does not count that." : guide.kind === "Principles" ? "No role." : "No role. An agent or the chief opens it when it needs it."}</p>}</Section>
      {guide.taskCount > 0 && <Section label="Tasks that used it"><ul>{tasks.map(([key, count]) => <li key={key}><a className="hp" href={taskLink(key, AGENTS)}><span>{controlsShown(facts.byKey.get(key).task.name)}</span><span className="lab">{plural(count, "agent")}</span></a></li>)}</ul>{more > 0 && <p className="muted">{tasks.length ? `and ${plural(more, "older task")}` : plural(more, "older task")}</p>}</Section>}
      {use.ownWork ? <div className="btns"><a className="b" href={guideLink(guide.name, "update")}>Update it</a><a className="b" href={guideLink(guide.name, "remove")}>Remove it</a></div> : <p className="muted">This text comes with sage.</p>}
      <Section label="Its text, as an agent gets it"><ForProvider provider={use.provider} />{guide.gone ? <p>The text is gone. The file is not in sage's folder now.</p> : <ReadText kind="guide" name={guide.name} title={`The text of ${guide.title}`} theme={theme} />}</Section>
    </Frame>
  );
}

function StartPanel({ start, use, open, side, theme }) {
  const word = starterWord(start.role), titles = new Map(use.guides.map(guide => [guide.name, guide.title]));
  return (
    <Frame open={open} side={side} name={`What the ${word} starts with`} crumb="Start text">
      <p>{start.words === null ? "Its role" : `${start.words} words: its role`}, then {plural(start.principles.length, "principle")}. After it, the agent gets its task.</p>
      <div className="btns">{start.principles.map(name => <a key={name} className="pill" href={guideLink(name)}>{controlsShown(titles.get(name))}</a>)}</div>
      <ForProvider provider={use.provider} />
      {start.words === null ? <p>The text is gone. A file of it is not in sage's folder now.</p> : <ReadText kind="start" name={start.role} title={`What the ${word} starts with`} theme={theme} />}
    </Frame>
  );
}

export function GuideSide({ open, wanted, project, all, facts, side, theme, up }) {
  const { data: use, problem } = useGuides(project, all), { guide: name, act, start: role } = wanted;
  if (!use && !problem) return <Frame open={open} side={side} name={role ? `What the ${starterWord(role)} starts with` : "A guide"}><Skeleton label="Its text" /></Frame>;
  const guide = name && use?.guides?.find(item => item.name === name), start = role && use?.guides && use.starts.find(item => item.role === role);
  if (guide && act && use.ownWork) return <Request key={open} act={act} guide={guide} use={use} open={open} side={side} up={{ ...up, name: guide.title }} />;
  if (guide) return <GuidePanel guide={guide} use={use} open={open} side={side} facts={facts} theme={theme} />;
  if (start) return <StartPanel start={start} use={use} open={open} side={side} theme={theme} />;
  return <Frame open={open} side={side} name={use ? "Not found" : "The board cannot read the guides now"}><p className="muted">{use ? "sage has no guide with this name now." : "Reload the page to try again."}</p></Frame>;
}
