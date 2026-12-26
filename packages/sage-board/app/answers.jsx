import { useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { DesignPreview, PairLine, UndoButton, paired, post, useAccess } from "./actions.jsx";
import { questionLink, taskLink } from "./address.js";
import { controlsShown } from "./task.jsx";
import { clock } from "./time.js";
import { LinkLost } from "./use-model.js";
import { DESIGN_OPTIONS, WORDS_MAX, nextStep, withWords } from "../../sage-core/state-words.mjs";

const DOUBLE_CLICK_TIME = 500;
let sent = new Map(), sends = 0;
const listeners = new Set(), listen = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const put = (key, answer) => { sent = new Map(sent); if (answer) sent.set(key, answer); else sent.delete(key); listeners.forEach(fn => fn()); };
const useSent = () => useSyncExternalStore(listen, () => sent);
function useSettled() {
  const last = useSyncExternalStore(listen, () => sends), [settledAfter, settle] = useState(null);
  useEffect(() => { const timer = setTimeout(settle, DOUBLE_CLICK_TIME, last); return () => clearTimeout(timer); }, [last]);
  return settledAfter === last;
}

async function send(need, option, words) {
  const answer = { need, option, words, text: words === undefined ? need.options[option] : withWords(words), at: new Date().toISOString(), sending: true };
  sends++;
  put(need.key, answer);
  const result = await post("answer", { logbook: need.logbook, gate: need.gate, option: option + 1, digest: need.digest, ...(words !== undefined && { words }) });
  const { again, pending, first } = result.json;
  if (sent.get(need.key) === answer) put(need.key, { ...answer, sending: false, refused: result.ok || first === answer.text ? null : { again, pending, text: paired() ? result.text : "" } });
}

function withSent(model, answers) {
  const open = ({ need }) => model.needs.some(item => item.key === need.key);
  const shown = [...answers.values()].filter(answer => !answer.refused && open(answer)), unsent = [...answers.values()].filter(answer => answer.refused && !open(answer));
  if (!shown.length) return { ...model, unsent };
  const keys = new Set(shown.map(({ need }) => need.key));
  return { ...model, unsent, needs: model.needs.filter(need => !keys.has(need.key)),
    answered: [...model.answered, ...shown.map(({ need, text, at, sending }) => ({ key: need.key, gateId: need.gate, logbook: need.logbook, owner: need.owner, question: need.question, design: need.design, task: need.task, project: need.project, answer: text, at, sending }))] };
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

function NotSent({ answer, name, children }) {
  const { text, refused } = answer;
  return <div className="unsent" role="alert"><p><b>{refused.pending ? "Maybe not sent" : "Not sent"}: {text}{name && ` for ${controlsShown(name)}`}.</b> {refused.text}</p>{children}</div>;
}

export const Unsent = ({ answers }) => answers.map(answer => <NotSent key={answer.need.key} answer={answer} name={answer.need.task?.name}>
  <span className="btns"><a className="lnk" href={questionLink(answer.need.key)}>See the answer</a><button type="button" className="b" onClick={() => put(answer.need.key, null)}>Close</button></span></NotSent>);

export function AnswerButtons({ need, archived = false, onSent, children }) {
  const writes = useAccess(), lost = useContext(LinkLost), last = useSent().get(need.key), settled = useSettled(), [words, setWords] = useState(null);
  const off = !settled || lost || archived, choose = (option, text, asked = need) => { send(asked, option, text); onSent?.(); };
  const unsent = last?.refused && <NotSent answer={last}>{writes === "paired" && last.refused.again && <button type="button" className="b" disabled={off} onClick={() => choose(last.option, last.words, last.need)}>Try again</button>}</NotSent>;
  if (writes !== "paired") return <>{unsent}<PairLine />{children}</>;
  return <>
    {words !== null ? <div className="words">
      <label><b>{DESIGN_OPTIONS[1]}</b><br /><span className="muted">Your words go with your answer.</span><textarea value={words} maxLength={WORDS_MAX} rows={3} onChange={event => setWords(event.target.value)} /></label>
      <div className="btns"><button type="button" className="b first" disabled={off || !words.trim()} onClick={() => choose(need.options.indexOf(DESIGN_OPTIONS[1]), words)}>Send</button><button type="button" className="b" onClick={() => setWords(null)}>Back</button></div>
    </div>
    : <div className="btns">{orderOf(need).map(([option, i], place) => {
      const digit = !need.design && place < 3 ? place + 1 : undefined;
      return <button type="button" key={option} className={`b${option === need.recommendation ? " first" : ""}`} disabled={off} data-key={digit} onClick={() => need.design && option === DESIGN_OPTIONS[1] ? setWords("") : choose(i)}>{option}{digit && <kbd aria-hidden="true">{digit}</kbd>}</button>;
    })}{children}</div>}
    {lost && <p className="muted then">You can answer again when the link is back.</p>}
    {archived && <p className="muted then">Restore the project to answer.</p>}
    {unsent}
  </>;
}

export function SentLine({ item, project }) {
  return <p className="sent" role="status" data-answered={item.key}><span>Sent: <b>{item.answer}</b> for {controlsShown(item.task.name)}{project && ` in ${project}`}</span><UndoButton logbook={item.logbook} gate={item.gateId} disabled={item.sending} onDone={result => result.ok && put(item.key, null)} /></p>;
}

const Of = ({ task }) => task && <> · <a href={taskLink(task.key)}>{controlsShown(task.name)}</a></>;

export function Decide({ need, answered, archived = false, now, theme, task }) {
  const { key, question, design } = answered ?? need, box = useRef(null);
  const act = answered ? <SentLine item={answered} />
    : !need.gate ? null : need.options?.length ? <AnswerButtons need={need} archived={archived} onSent={() => box.current?.focus({ preventScroll: true })} /> : <div className="btns"><a className="b" href={questionLink(key)}>Open the question</a></div>;
  return (
    <section className={`lv-decide${answered ? " done" : ""}`} data-decide={key} data-need={answered ? undefined : key} data-nav tabIndex={-1} ref={box}>
      <p className="lbl2">{answered ? "Answered" : ["Needs you", need.askedAt ? `asked ${clock(need.askedAt, now)}` : need.gate && "time not recorded"].filter(Boolean).join(" · ")}<Of task={task} /></p>
      <h2>{question}</h2>
      {!answered && need.more.length > 0 && <p className="more">{need.more.join(" ")}</p>}
      {!answered && nextStep(need) && <p className="more">{nextStep(need)}</p>}
      {design ? <div className="two"><DesignPreview needKey={key} at={now} theme={theme} /><div>{act}</div></div> : act}
    </section>
  );
}
