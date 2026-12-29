import { useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { PairLine, paired, post, useAccess } from "./actions.jsx";
import { DESIGN, needsLink, placeOfItem, taskLink } from "./address.js";
import { controlsShown, inWords } from "./task.jsx";
import { clock } from "./time.js";
import { Filter, LinkLost } from "./use-model.js";
import { stoppedFor } from "../../sage-core/board-page.mjs";
import { DESIGN_OPTIONS, WORDS_MAX, answerNames, answerState, isDesign, nextStep, openChat, stoppedHead, withWords } from "../../sage-core/state-words.mjs";

const DOUBLE_CLICK_TIME = 500;
let sent = new Map(), sentAt = -Infinity;
const isDoubleClick = event => event.detail > 1 || performance.now() - sentAt < DOUBLE_CLICK_TIME;
const listeners = new Set(), listen = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const put = (key, answer) => { sent = new Map(sent); if (answer) sent.set(key, answer); else sent.delete(key); listeners.forEach(fn => fn()); };
const useSent = () => useSyncExternalStore(listen, () => sent);

async function send(need, option, words) {
  const answer = { need, option, words, text: words === undefined ? need.options[option] : withWords(words), at: new Date().toISOString(), sending: true };
  sentAt = performance.now();
  put(need.key, answer);
  const result = await post("answer", { logbook: need.logbook, gate: need.gate, option: option + 1, digest: need.digest, ...(words !== undefined && { words }) });
  const { again, pending, first } = result.json;
  if (sent.get(need.key) === answer) put(need.key, { ...answer, sending: false, refused: result.ok || first === answer.text ? null : { again, pending, text: paired() ? result.text : "" } });
}

export function useNeedsLink() {
  const project = useContext(Filter);
  return params => needsLink({ project, ...params });
}

export const subjectOf = (model, { milestone, task }) => controlsShown((model.milestones.find(item => item.key === milestone) ?? task)?.name);
function withSent(model, answers) {
  const asked = new Set(model.projects.filter(project => !project.archived).map(project => project.key)), open = ({ need }) => asked.has(need.project) && model.needs.some(item => item.key === need.key);
  const shown = [...answers.values()].filter(answer => !answer.refused && open(answer)), refused = [...answers.values()].filter(answer => answer.refused);
  if (!shown.length) return { ...model, refused };
  const keys = new Set(shown.map(({ need }) => need.key));
  return { ...model, refused, needs: model.needs.filter(need => !keys.has(need.key)),
    answered: [...model.answered, ...shown.map(({ need, text, at, sending }) => ({ key: need.key, gateId: need.gate, logbook: need.logbook, task: need.task, milestone: need.milestone, project: need.project, owner: need.owner, answer: text, at, sending }))] };
}

export function useAnswers(model) {
  const answers = useSent();
  useEffect(() => {
    if (!model) return;
    for (const [key, { text, sending, refused }] of answers) if (!sending && !model.needs.some(need => need.key === key) && (!refused || model.answered.some(item => item.key === key && item.answer === text))) put(key, null);
  }, [model, answers]);
  return useMemo(() => model && withSent(model, answers), [model, answers]);
}

const orderOf = need => need.options.map((option, i) => [option, i]).sort(([a], [b]) => (b === need.recommendation) - (a === need.recommendation));
export const hasPick = need => !!need.options?.includes(need.recommendation);

export const bare = text => controlsShown(text).replace(/\.$/, "");
function NotSent({ answer, name, children }) {
  const { text, refused } = answer;
  return <div className="unsent" role="alert"><p><b>{refused.pending ? "Maybe not sent" : "Not sent"}: {bare(text)}{name && ` for ${name}`}.</b> {controlsShown(refused.text)}</p>{children}</div>;
}

export const unsentOf = ({ refused }, shown) => refused.filter(({ need }) => !shown.includes(need.key));
export function Unsent({ all, answers }) {
  const link = useNeedsLink();
  return answers.map(answer => <NotSent key={answer.need.key} answer={answer} name={subjectOf(all, answer.need)}>
    <span className="btns"><a className="lnk" href={link({ q: answer.need.key })}>See the answer</a><button type="button" className="b" onClick={() => put(answer.need.key, null)}>Close</button></span></NotSent>);
}

function Leads({ need, option, rows, gate }) {
  const row = rows?.rows.find(([name]) => answerNames(name, option)), letter = String.fromCharCode(65 + need.options.indexOf(option)), same = name => [option, letter].some(text => text.trim().toLowerCase() === name.trim().toLowerCase());
  const link = useNeedsLink(), drawn = gate?.material.items.find(item => item.answer && same(item.answer));
  return <>
    {rows ? row && <dl>{row.slice(1).map((cell, i) => <div key={i}><dt>{inWords(rows.head[i + 1])}</dt><dd>{inWords(cell)}</dd></div>)}</dl> : <><i className="sk" /><i className="sk" /></>}
    {drawn && <a className="lnk" href={link({ q: need.key, open: placeOfItem(need, drawn) })}>See it in {controlsShown(drawn.title)}</a>}
  </>;
}

function Choices({ need, archived, full, children }) {
  const writes = useAccess(), lost = useContext(LinkLost), last = useSent().get(need.key), words = full?.words ?? null;
  const canAnswer = writes === "paired" && !archived, off = lost || full?.reading, choose = (event, option, text, asked = need) => { if (isDoubleClick(event)) return; send(asked, option, text); full?.write(null); };
  const button = (option, i, place, label) => {
    const digit = place < 3 ? place + 1 : undefined;
    return <button type="button" key={option} className={`b${option === need.recommendation ? " first" : ""}`} disabled={off} data-key={digit} aria-label={label && `${label}: ${controlsShown(option)}`} onClick={event => isDesign(need) && option === DESIGN_OPTIONS[1] ? isDoubleClick(event) || full.write("") : choose(event, i)}>{label ?? controlsShown(option)}{digit && <kbd aria-hidden="true">{digit}</kbd>}</button>;
  };
  const refused = last?.refused && <NotSent answer={last}>{canAnswer && last.refused.again && <button type="button" className="b" disabled={off} onClick={event => choose(event, last.option, last.words, last.need)}>Try again</button>}</NotSent>;
  if (isDesign(need) && !full) return <>{refused}<div className="btns">{children}</div></>;
  return <>
    {refused}
    {words !== null && canAnswer ? <div className="words">
      <label><b>{DESIGN_OPTIONS[1]}</b><br /><span className="muted">Your words go with your answer.</span><textarea autoFocus value={words} maxLength={WORDS_MAX} rows={3} onChange={event => full.write(event.target.value)} /></label>
      <div className="btns"><button type="button" className="b first" disabled={off || !words.trim()} onClick={event => choose(event, need.options.indexOf(DESIGN_OPTIONS[1]), words)}>Send</button><button type="button" className="b" onClick={() => full.write(null)}>Back</button></div>
    </div>
      : full ? <ul className="opts">{orderOf(need).map(([option, i], place) => <li key={option} className={option === need.recommendation ? "pick" : undefined}>
        <div><h3>{controlsShown(option)}{option === need.recommendation && <span className="pill">the chief's pick</span>}</h3><Leads need={need} option={option} rows={full.rows} gate={full.gate} /></div>{canAnswer && button(option, i, place, "Choose")}
      </li>)}</ul>
      : canAnswer && <div className="btns">{orderOf(need).map(([option, i], place) => button(option, i, place))}{children}</div>}
    {archived ? <p className="muted then">Restore the project to answer.</p>
      : writes !== "paired" ? <PairLine />
      : lost ? <p className="muted then">You can answer again when the link is back.</p>
      : full && words === null && <p className="muted then">One click sends it. You can undo until the chief picks it up.</p>}
    {!canAnswer && children}
  </>;
}

export function Ask({ need, task, all, archived = false, full }) {
  const writes = useAccess(), next = nextStep(need, stoppedFor(all, need)), link = useNeedsLink();
  const design = need.gate && isDesign(need) && !full;
  const more = design ? <a className="b first" href={link({ q: need.key, open: DESIGN })}>Open the design to answer</a>
    : need.gate && !full && <a className="lnk" href={link({ q: need.key })}>{writes === "paired" && !next ? "See the costs first" : "Read the full question"}</a>;
  if (next && !design) return <div className="btns"><b>{next}</b>{more || !full && task && <a className="lnk" href={taskLink(task.key)}>{task.pr ? "See the checks first" : "Open the task"}</a>}</div>;
  return <Choices key={need.key} need={need} archived={archived} full={full}>{more}</Choices>;
}

export function UndoButton({ logbook, gate, disabled = false, onDone }) {
  const [said, setSaid] = useState(null), [busy, setBusy] = useState(false), lost = useContext(LinkLost);
  const undo = async event => { if (event.detail > 1) return; setBusy(true); const result = await post("undo", { logbook, gate }); setSaid(result); onDone?.(result); if (!result.ok) setBusy(false); };
  return <>
    <button type="button" className="btn" disabled={disabled || busy || lost} onClick={undo}>{busy ? "Taking it back" : "Undo"}</button>
    {said && !said.ok && <span className="refused" role="alert">{said.text}</span>}
  </>;
}

export function Due({ need, instead }) {
  return need.due ? <p className="due">Due: {inWords(need.due)}{/[.…]$/.test(need.due) ? "" : "."}{instead && <> Without your answer: “{bare(instead)}”.</>}</p> : null;
}
export function ChiefStopped({ need, all }) {
  const stop = stoppedFor(all, need);
  return stop && <p className="warnline"><b>{controlsShown(stoppedHead(stop, at => clock(at, all.at)))}</b>{!nextStep(need) && ` Your answer will be saved, but nothing starts until ${controlsShown(openChat(stop.folder))}.`}</p>;
}

export function SentLine({ item, all }) {
  const stop = !item.sending && stoppedFor(all, item);
  return <p className="sent" role="status" data-answered={item.key}><span>{stop ? <><b>Saved.</b> {subjectOf(all, item)}: you chose “{bare(item.answer)}”. Nothing starts until {controlsShown(openChat(stop.folder))}.</> : <>{answerState(item).line}: <b>{controlsShown(item.answer)}</b> for {subjectOf(all, item)}</>}</span><UndoButton logbook={item.logbook} gate={item.gateId} disabled={item.sending} onDone={result => result.ok && put(item.key, null)} /></p>;
}
