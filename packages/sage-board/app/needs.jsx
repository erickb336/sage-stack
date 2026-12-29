import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { CopyRequest } from "./actions.jsx";
import { RestoreButton } from "./archive.jsx";
import { DESIGN, listLink, milestoneLink, opened, placeOfItem, taskLink } from "./address.js";
import { Ask, ChiefStopped, Due, SentLine, UndoButton, Unsent, bare, subjectOf, unsentOf, useNeedsLink } from "./answers.jsx";
import { isAnswers, useGate } from "./gate.jsx";
import { Material, designOf, isMaterial } from "./material.jsx";
import { Calm, Waits, isStill } from "./now.jsx";
import { Side } from "./side.jsx";
import { inWords } from "./task.jsx";
import { ago, clock, plural } from "./time.js";
import { Asked, Timed, mediaHook } from "./use-model.js";
import { stoppedFor } from "../../sage-core/board-page.mjs";
import { ANSWERED_ON, isDesign, openChat, problemWords, questionText } from "../../sage-core/state-words.mjs";

const DEFAULT = ["Default", "If you do not answer"];
function usePlace({ q, file, writes, items, all }) {
  const answered = useMemo(() => new Set(all.answered.map(item => item.key)), [all.answered]), [was, setWas] = useState({ q: null, file: null, key: null, open: null, last: null, chosen: false, answered, order: "" });
  const order = items.map(item => item.key).join("\n"), before = was.order.split("\n");
  const isOpen = key => items.some(item => item.key === key), asks = key => items.some(item => item.key === key && !item.say), after = before.slice(before.indexOf(was.key) + 1), back = items.find(item => was.answered.has(item.key)), movesOn = was.open === "at once" || was.open && answered.has(was.key);
  const here = all.answered.some(item => item.key === was.key && "sending" in item), stays = was.key && ([was.q, was.key].includes(q) || !q && was.file) && (writes === was.key || (file || was.file) && !here);
  let { key } = was;
  if (!stays) {
    if (q !== was.q) key = q ?? items[0]?.key ?? null;
    else if (back && !was.chosen) key = back.key;
    else if (!isOpen(key) && (!key || movesOn)) key = after.find(asks) ?? (asks(items[0]?.key) ? items[0].key : after.find(isOpen) ?? items[0]?.key ?? null);
  }
  const item = items.find(item => item.key === key), open = item ? item.need?.gate ? "after my answer" : "at once" : key === was.key ? was.open : null;
  const moved = key !== was.key && answered.has(was.key);
  const place = { q, file, key, open, last: moved ? was.key : was.last, chosen: !moved && (q === was.q ? was.chosen : !!q && q !== was.key), ...stays ? { answered: was.answered, order: was.order } : { answered, order } };
  if (Object.keys(place).some(name => place[name] !== was[name])) setWas(place);
  return place;
}

function plainly(block) {
  const { t, label, text } = block, body = t === "section" && block.body.flatMap(plainly);
  if (t === "page" || label === "Due" || isAnswers(block) || body && !body.length) return [];
  return body ? [{ ...block, body }] : t === "field" ? [{ t: "p", text: DEFAULT.includes(label) ? `If you do not answer: ${text}` : text }] : [block];
}
function Blocks({ blocks }) {
  return blocks.map((block, i) => {
    if (block.t === "p") return <p key={i}>{inWords(block.text)}</p>;
    if (block.t === "section") return <Fragment key={i}><h4>{inWords(block.label)}</h4><Blocks blocks={block.body} /></Fragment>;
    if (block.t === "list" || block.t === "steps") return <ul key={i}>{block.items.map((item, k) => <li key={k}>{inWords(item.text ?? item)}{item.cmd && <pre>{item.cmd.join("\n")}</pre>}{item.see && <p className="muted">{inWords(item.see)}</p>}</li>)}</ul>;
    if (block.t === "code" || block.t === "picture") return <Fragment key={i}>{block.title && <p>{inWords(block.title)}</p>}<pre>{block.lines.join("\n")}</pre>{block.key && <p className="muted">{inWords(block.key)}</p>}</Fragment>;
    if (block.t === "table") return <table key={i}>{block.caption && <caption>{inWords(block.caption)}</caption>}<thead><tr>{block.head.map(cell => <th key={cell}>{inWords(cell)}</th>)}</tr></thead><tbody>{block.rows.map((row, k) => <tr key={k}>{row.map((cell, c) => <td key={c}>{inWords(cell)}</td>)}</tr>)}</tbody></table>;
    return <p key={i} className="muted">The board cannot show one part of this question. Read it in the chief's chat.</p>;
  });
}

function Answered({ gate, archived, all }) {
  const onBoard = gate.answered?.via === "board", stop = stoppedFor(all, { logbook: gate.logbook, owner: gate.owner, task: gate.task });
  if (onBoard && !gate.answer) return <div className="sent"><span>You answered on the board at {clock(gate.answered.at)}: <b>{bare(gate.answered.answer)}</b>. {archived ? "The project is archived, so the answer waits until you restore it." : stop ? `Nothing starts until ${openChat(stop.folder)}.` : "The chief picks it up at its next step."}</span>{!archived && <UndoButton logbook={gate.logbook} gate={gate.id} />}</div>;
  if (onBoard && gate.picked?.chief) return <p>You answered on the board: <b>{bare(gate.answer)}</b>. {gate.picked.chief} picked it up at {clock(gate.picked.at)}, so it has no Undo now. To change it, tell the chief in its chat.</p>;
  const where = gate.answered?.via === "chat" ? `in ${gate.owner ?? "the chief"}'s chat` : ANSWERED_ON[gate.answered?.via] ?? "in a place that sage did not record";
  return <p>Answered first {where} at {clock(gate.answered?.at)}: <b>{bare(gate.answer)}</b>. The first answer wins. To change it, tell the chief in its chat.</p>;
}

const Head = ({ from, on, pill }) => <div className="nh"><span className="muted">{from.filter(Boolean).join(" · ")}{on && <>{from.some(Boolean) && " · "}<a href={on.href}>{on.name}</a></>}</span>{pill && <span className="pill">{pill}</span>}</div>;

function Question({ item, gate, problem, all, task, on, archived, full, told }) {
  const { need } = item, why = (gate?.message?.blocks ?? []).filter(block => !need.due || block.text !== need.due).flatMap(plainly), design = gate && designOf(gate), link = useNeedsLink();
  return <>
    <Head from={[item.name, !on && subjectOf(all, need)]} on={on} pill={archived ? "project archived" : need.askedAt && <Asked at={need.askedAt} />} />
    <h2 className="q">{inWords(questionText(need, item.task))}</h2>
    <Waits all={all} item={item} task={task} />
    <Due need={need} instead={gate?.default} />
    <ChiefStopped need={need} all={all} />
    {why.length > 0 && <section className="why"><h3 className="lab">Why it asks</h3><Blocks blocks={why} /></section>}
    {isDesign(need) && design && <div className="btns"><a className="b" href={link({ q: need.key, open: DESIGN })}>Open the design</a></div>}
    <Ask need={need} task={task} all={all} archived={!!archived} full={full} />
    {told}
    {archived && <div className="btns"><RestoreButton project={archived} /></div>}
    {problem && <p className="muted then" role="status">The board cannot read the rest of this question now.</p>}
    {gate?.default && !gate.message && !need.due && <p className="muted then">If you do not answer, the chief takes: {inWords(gate.default)}.</p>}
  </>;
}

function Closed({ gate, problem, on, told, next }) {
  const link = useNeedsLink();
  return <>
    <Head from={[gate?.project]} on={on} pill={told ? "answered" : null} />
    <h2 className="q">{gate ? inWords(gate.message?.title ?? gate.text) : problem === "gone" ? "This question is not on the board." : problem ? "The board cannot read this question now." : "The board reads this question."}</h2>
    {told}
    {next && <div className="btns"><a className="b" href={link({ q: next.key })}>Go to the next question</a></div>}
  </>;
}

function Problem({ item, on }) {
  return <>
    <Head from={[item.name, item.chief?.name]} on={on} />
    <h2 className="q">{inWords(item.say)}</h2>
    {item.more && <p className="muted">{inWords(item.more)}</p>}
    {item.rows && <ul className="stops">{item.rows.map(({ key, name, said }) => <li key={key}><a href={taskLink(key)}>{name}</a><span className="muted">{said}</span></li>)}</ul>}
    {item.next && <p className="then">{inWords(item.next)}</p>}
    {item.copy && <><p className="req">{item.copy}</p><div className="btns"><CopyRequest text={item.copy} /></div></>}
  </>;
}

const Group = ({ name, children }) => children.length > 0 && <><h2 className="lab">{name}</h2><ul>{children}</ul></>;

const useStacked = mediaHook("(max-width: 948px)");

export function Needs({ page, facts, all, project, q, open: asked, elsewhere, theme, side, now }) {
  const { questions } = page, problems = page.problems.map(problem => ({ ...problem, ...problemWords(problem, { clock: facts.clock }) })), items = [...questions, ...problems];
  const [draft, setDraft] = useState(null), { key, last } = usePlace({ q, file: asked, writes: draft?.item.key, items, all }), card = useRef(null), first = useRef(true), link = useNeedsLink(), stacked = useStacked();
  const live = items.find(item => item.key === key) ?? facts.asking.find(item => item.key === key), writes = draft?.item.key === key, item = live ?? (writes ? draft.item : undefined), need = item?.say ? null : item?.need, asks = need?.gate || key && !item;
  const { gate, problem, full } = useGate(asks ? key : null, `${all.at} ${!!live}`, writes ? draft.text : null, text => setDraft(text === null ? null : { item, text })), about = item ? item.about : gate?.task.key, task = facts.tasks.get(about), milestone = all.milestones.find(item => item.key === about);
  const on = task ? { href: taskLink(about), name: task.name } : milestone && { href: milestoneLink(about), name: milestone.name };
  const archived = all.projects.find(entry => entry.archived && entry.key === (item ?? task)?.project);
  const reading = asks && full.reading, design = gate && designOf(gate), open = asked !== DESIGN || !q ? asked : gate ? design ? placeOfItem(gate, design) : `${gate.task.key}/${DESIGN}` : reading ? null : asked;
  const waitsForIt = q && open && opened(open).thing && (reading || gate && isMaterial(gate, open));
  const told = !live && gate && (gate.answer || gate.answered) && <Answered gate={gate} archived={archived} all={all} />;
  const sent = all.answered.filter(item => !project || item.project === project), unsent = unsentOf(all, live ? [key] : []), under = stacked && !unsent.length && sent.find(item => item.key === last);
  useEffect(() => { if (q && key !== q) side.move(link({ q: key })); }, [q, key]);
  useEffect(() => {
    if (!first.current) {
      if (document.activeElement?.matches("body, main, .inbox *")) card.current.focus({ preventScroll: true });
      if (card.current.getBoundingClientRect().top < 0) card.current.scrollIntoView({ block: "start" });
    }
    first.current = false;
  }, [key]);
  const row = (item, text, tone) => <li key={item.key}><a className={`qi ${tone}`} href={link({ q: item.key })} aria-current={item.key === key || undefined}><b>{inWords(text)}</b><span className="muted">{item.name}{item.need?.due ? <>{item.name && " · "}<span className="am">{inWords(item.need.due)}</span></> : item.need?.askedAt && <>{item.name && " · "}<Timed>{now => ago(item.need.askedAt, now)}</Timed></>}{item.count && ` · ${plural(item.count, "task")}`}</span></a></li>;
  return <div className={`inbox${items.length + sent.length ? "" : " alone"}${stacked ? " stacked" : ""}`}>
    <div>
      <section className={`nc hero ${item?.say || !key && isStill(page) ? "bad" : need ? "need" : key ? "calm" : "calm clear"}`} id="ask" ref={card} tabIndex={-1} data-home="#ask" data-nav={need ? "" : undefined} aria-label={key ? "The question" : "Needs you"}>
        {item?.say ? <Problem item={item} on={on} /> : need ? <Question key={key} item={item} gate={gate} problem={problem} all={all} task={task} on={on} archived={archived} full={full} told={told} />
          : key ? <Closed gate={gate} problem={problem} on={on} told={told} next={questions[0]} />
          : <><Calm page={page} project={project} />{elsewhere > 0 && <a className="lnk" href={listLink("needs")}>{plural(elsewhere, "question waits", "questions wait")} in other projects</a>}</>}
      </section>
      {(under || unsent.length > 0) && <div className="last">{under ? <SentLine item={under} all={all} /> : <Unsent all={all} answers={unsent} />}</div>}
    </div>
    {items.length + sent.length > 0 && <section className="nc qlist" aria-label="What needs you" data-home="#ask">
      <Group name="Questions">{questions.map(item => row(item, questionText(item.need, item.task), "am"))}</Group>
      <Group name="Problems">{problems.map(item => row(item, item.short ?? item.say, "rd"))}</Group>
      <Group name="Answered">{sent.filter(item => item !== under).map(item => <li key={item.key}><SentLine item={item} all={all} /></li>)}</Group>
    </section>}
    {gate?.material.items.length > 0 && <Material gate={gate} q={key} />}
    {open && (!q || key === q) && <Side open={open} facts={facts} all={all} side={side} now={now} theme={theme} question={waitsForIt ? <>
      {gate && need && <div className="askbox" data-nav><p className="askq">{inWords(questionText(need, item.task))}</p><Ask need={need} all={all} archived={!!archived} full={full} /></div>}
      {told}
    </> : null} />}
  </div>;
}
