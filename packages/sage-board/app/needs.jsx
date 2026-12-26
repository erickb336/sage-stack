import { useEffect, useMemo, useRef, useState } from "react";
import { CopyButton } from "./actions.jsx";
import { listLink, needsLink } from "./address.js";
import { RestoreButton } from "./archive.jsx";
import { Ask, SentLine, UndoButton, Unsent, bare, subjectOf } from "./answers.jsx";
import { FilePanel, Material, designOf } from "./material.jsx";
import { Calm, Waits } from "./now.jsx";
import { controlsShown, encodeKey, readLink } from "./task.jsx";
import { ago, clock, plural } from "./time.js";
import { answerOf, problemOf } from "./use-model.js";
import { ANSWERED_ON, isDesign, problemWords, questionText } from "../../sage-core/state-words.mjs";

const read = new Map();
const readGate = (key, signal) => fetch(`/app/gate/${encodeKey(key)}`, { signal }).then(answerOf).then(gate => { read.set(key, gate); return gate; });
export function useReadAhead(questions) {
  useEffect(() => { for (const { need } of questions ?? []) if (need.gate && !read.has(need.key)) readGate(need.key).catch(() => {}); }, [questions]);
}
function useGate(key, at) {
  const [state, setState] = useState({});
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    readGate(key, controller.signal).then(gate => setState({ key, gate }), error => controller.signal.aborted || setState({ key, gate: read.get(key), problem: problemOf(error) }));
    return () => controller.abort();
  }, [key, at]);
  return state.key === key ? state : { gate: read.get(key) };
}

function usePlace(q, items, all) {
  const answered = useMemo(() => new Set(all.answered.map(item => item.key)), [all.answered]), [was, setWas] = useState({ q: null, key: null, open: null, answered, order: "" });
  const order = items.map(item => item.key).join("\n"), before = was.order.split("\n");
  const isOpen = key => items.some(item => item.key === key), back = items.find(item => was.answered.has(item.key)), movesOn = was.open === "at once" || was.open && answered.has(was.key);
  let { key } = was;
  if (q !== was.q) key = q ?? items[0]?.key ?? null;
  else if (back) key = back.key;
  else if (!isOpen(key) && (!key || movesOn)) key = before.slice(before.indexOf(key) + 1).find(isOpen) ?? items[0]?.key ?? null;
  const item = items.find(item => item.key === key), open = item ? item.need?.gate ? "after my answer" : "at once" : key === was.key ? was.open : null;
  if (q !== was.q || key !== was.key || open !== was.open || answered !== was.answered || order !== was.order) setWas({ q, key, open, answered, order });
  return key;
}

const same = (a, b) => String(a).trim().toLowerCase() === b;
const isAnswers = block => block.t === "table" && same(block.head[0], "answer");
const answersIn = blocks => blocks.flatMap(block => isAnswers(block) ? [block] : block.t === "section" ? answersIn(block.body) : []);
function Blocks({ blocks }) {
  return blocks.map((block, i) => {
    if (block.t === "field") return <section key={i}><h3 className="lab">{block.label}</h3><p>{controlsShown(block.text)}</p></section>;
    if (block.t === "p") return <p key={i}>{controlsShown(block.text)}</p>;
    if (block.t === "section") return <section key={i}><h3 className="lab">{block.label}</h3><Blocks blocks={block.body} /></section>;
    if (block.t === "list" || block.t === "steps") return <ul key={i}>{block.items.map((item, k) => <li key={k}>{controlsShown(typeof item === "string" ? item : item.text)}</li>)}</ul>;
    if (block.t === "code" || block.t === "picture") return <pre key={i}>{(block.lines ?? []).join("\n")}</pre>;
    if (block.t === "table" && !isAnswers(block)) return <table key={i}><thead><tr>{block.head.map(cell => <th key={cell}>{cell}</th>)}</tr></thead><tbody>{block.rows.map((row, k) => <tr key={k}>{row.map((cell, c) => <td key={c}>{controlsShown(cell)}</td>)}</tr>)}</tbody></table>;
    return null;
  });
}

function Answered({ gate, archived }) {
  const onBoard = gate.answered?.via === "board";
  if (onBoard && !gate.answer) return <div className="sent"><span>You answered on the board at {clock(gate.answered.at)}: <b>{bare(gate.answered.answer)}</b>. {archived ? "The project is archived, so the answer waits until you restore it." : "The chief picks it up at its next step."}</span>{!archived && <UndoButton logbook={gate.logbook} gate={gate.id} />}</div>;
  if (onBoard && gate.picked?.chief) return <p>You answered on the board: <b>{bare(gate.answer)}</b>. {gate.picked.chief} picked it up at {clock(gate.picked.at)}, so it has no Undo now. To change it, tell the chief in its chat.</p>;
  const where = gate.answered?.via === "chat" ? `in ${gate.owner ?? "the chief"}'s chat` : ANSWERED_ON[gate.answered?.via] ?? "in a place that sage did not record";
  return <p>Answered first {where} at {clock(gate.answered?.at)}: <b>{bare(gate.answer)}</b>. The first answer wins. To change it, tell the chief in its chat.</p>;
}

const Head = ({ from, pill }) => <div className="nh"><span className="muted">{from.filter(Boolean).join(" · ")}</span>{pill && <span className="pill">{pill}</span>}</div>;

function Question({ item, gate, problem, all, task, project, archived, full, now }) {
  const { need } = item, blocks = gate?.message?.blocks ?? [], design = gate && designOf(gate);
  return <>
    <Head from={[item.name, item.task && subjectOf(all, need)]} pill={archived ? "project archived" : need.askedAt && `asked ${ago(need.askedAt, now)}`} />
    <h2 className="q">{controlsShown(questionText(need, item.task))}</h2>
    <Waits all={all} item={item} task={task} />
    {isDesign(need) && design && <div className="btns"><a className="b" href={needsLink({ project, q: need.key, file: "design" })}>Open the design</a></div>}
    <Ask need={need} task={task} project={project} archived={!!archived} full={full} />
    {archived && <div className="btns"><RestoreButton project={archived} /></div>}
    {problem && <p className="muted then" role="status">The board cannot read the rest of this question now.</p>}
    {gate?.message ? <div className="back"><Blocks blocks={blocks} /><p><a className="lnk" href={readLink(gate.task.key, "question", gate.id)}>Read the full question</a></p></div> : gate?.default && <p className="muted then">If you do not answer, the chief takes: {controlsShown(gate.default)}.</p>}
  </>;
}

function Closed({ gate, problem, task, archived, next, project }) {
  return <>
    <Head from={gate ? [gate.project, controlsShown(task?.name)] : []} pill={gate?.answer || gate?.answered ? "answered" : null} />
    <h2 className="q">{gate ? controlsShown(gate.message?.title ?? gate.text) : problem === "gone" ? "This question is not on the board." : problem ? "The board cannot read this question now." : "The board reads this question."}</h2>
    {gate && (gate.answer || gate.answered) && <Answered gate={gate} archived={archived} />}
    {next && <div className="btns"><a className="b" href={needsLink({ project, q: next.key })}>Go to the next question</a></div>}
  </>;
}

function Problem({ item }) {
  return <>
    <Head from={[item.name]} pill="problem" />
    <h2 className="q">{controlsShown(item.say)}</h2>
    {item.more && <p className="muted">{controlsShown(item.more)}</p>}
    {item.next && <p className="then"><b>{item.next}</b></p>}
    {item.copy && <><div className="req"><h3>Request for the chief</h3><p>{controlsShown(item.copy)}</p></div><div className="btns"><CopyButton text={item.copy} className="b calm">Copy the request</CopyButton></div></>}
  </>;
}

const Group = ({ name, children }) => children.length > 0 && <><h2 className="lab">{name}</h2><ul>{children}</ul></>;

export function Needs({ page, facts, all, project, q, file, elsewhere, now, theme, side }) {
  const { questions } = page, problems = page.problems.map(problem => ({ ...problem, say: problemWords(problem, { clock: facts.clock }).say })), items = [...questions, ...problems], key = usePlace(q, items, all), card = useRef(null), first = useRef(true);
  const item = items.find(item => item.key === key) ?? facts.asking.find(item => item.key === key), need = item?.say ? null : item?.need, asks = need?.gate || key && !item;
  const { gate, problem } = useGate(asks ? key : null, `${all.at} ${!!need}`), about = item ? item.about : gate?.task.key, task = facts.tasks.get(about);
  const archived = all.projects.find(entry => entry.archived && entry.key === (item ?? task)?.project);
  const table = useMemo(() => gate && answersIn(gate.message?.blocks ?? []), [gate]), full = { gate, reading: !gate && !problem, rows: gate ? { head: table[0]?.head, rows: table.flatMap(block => block.rows) } : problem ? { rows: [] } : null };
  const sent = all.answered.filter(item => !project || item.project === project);
  useEffect(() => { if (q && key !== q) side.move(needsLink({ project, q: key })); }, [q, key]);
  useEffect(() => {
    if (!first.current) {
      if (document.activeElement?.matches("body, main, .inbox *")) card.current.focus({ preventScroll: true });
      if (card.current.getBoundingClientRect().top < 0) card.current.scrollIntoView({ block: "start" });
    }
    first.current = false;
  }, [key]);
  const row = (item, text, tone) => <li key={item.key}><a className={`qi ${tone}`} href={needsLink({ project, q: item.key })} aria-current={item.key === key || undefined}><b>{controlsShown(text)}</b><span className="muted">{[item.name, item.need?.askedAt && ago(item.need.askedAt, now)].filter(Boolean).join(" · ")}</span></a></li>;
  return <div className={items.length + sent.length ? "inbox" : "inbox alone"}>
    <div>
      <Unsent all={all} />
      <section className={`nc hero ${item?.say ? "bad" : need ? "need" : key ? "calm" : "calm clear"}`} id="ask" ref={card} tabIndex={-1} data-home="#ask" data-nav={need ? "" : undefined} aria-label={key ? "The question" : "Needs you"}>
        {item?.say ? <Problem item={item} /> : need ? <Question key={key} item={item} gate={gate} problem={problem} all={all} task={task} project={project} archived={archived} full={full} now={now} />
          : key ? <Closed gate={gate} problem={problem} task={task} archived={archived} next={questions[0]} project={project} />
          : <><Calm moving={page.moving} still={page.still} blind={page.blind} />{elsewhere > 0 && <a className="lnk" href={listLink("needs")}>{plural(elsewhere, "question waits", "questions wait")} in other projects</a>}</>}
      </section>
    </div>
    {items.length + sent.length > 0 && <section className="nc qlist" aria-label="What needs you" data-home="#ask">
      <Group name="Questions, oldest first">{questions.map(item => row(item, questionText(item.need, item.task), "am"))}</Group>
      <Group name="Problems">{problems.map(item => row(item, item.say, "rd"))}</Group>
      <Group name="Answered, the chief picks it up">{sent.map(item => <li key={item.key}><SentLine item={item} all={all} /></li>)}</Group>
    </section>}
    {(about || gate?.material.items.length > 0) && !(asks && full.reading) && <Material gate={gate} q={key} about={about} isTask={!!task} subject={task ? controlsShown(task.name) : item && subjectOf(all, need ?? item.need ?? {})} project={project}>{gate?.material.items.length ? "To read first" : "Look closer"}</Material>}
    {file && gate && key === q && (file !== "design" || designOf(gate)) && <FilePanel key={file} file={file} gate={gate} question={controlsShown(gate.message?.title ?? gate.text)} need={need} archived={!!archived} full={full} project={project} theme={theme} side={side} />}
  </div>;
}
