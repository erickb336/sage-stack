import { Fragment, useEffect, useMemo, useState } from "react";
import { Ask, leadOf, useNeedsLink } from "./answers.jsx";
import { inWords } from "./task.jsx";
import { pathOf, readAhead, useAnswer } from "./use-model.js";
import { nextStep, questionText } from "../../sage-core/state-words.mjs";

export function useReadAhead(questions) {
  useEffect(() => { for (const { need } of questions ?? []) if (need.gate) readAhead(pathOf("gate", need.key)); }, [questions]);
}

const same = (a, b) => String(a).trim().toLowerCase() === b;
const isAnswers = block => block.t === "table" && same(block.head[0], "answer");
const answersIn = blocks => blocks.flatMap(block => isAnswers(block) ? [block] : block.t === "section" ? answersIn(block.body) : []);

export function useGate(key, at, words, write) {
  const { data: gate, problem } = useAnswer(key && pathOf("gate", key), at), tables = useMemo(() => gate && answersIn(gate.message?.blocks ?? []), [gate]);
  return { gate, problem, full: { gate, reading: !gate && !problem, tables: gate ? tables : problem ? [] : null, words, write } };
}

const DEFAULT = ["Default", "If you do not answer"];
function plainly(block, beside) {
  const { t, label, text } = block, body = t === "section" && block.body.flatMap(part => plainly(part, beside));
  if (t === "page" || label === "Due" || isAnswers(block) && block.rows.every(row => beside.includes(row)) || body && !body.length) return [];
  return body ? [{ ...block, body }] : t === "field" ? [{ t: "p", text: DEFAULT.includes(label) ? `If you do not answer: ${text}` : text }] : [block];
}
function Blocks({ blocks }) {
  return blocks.map((block, i) => {
    if (block.t === "p") return <p key={i}>{inWords(block.text)}</p>;
    if (block.t === "section") return <Fragment key={i}><h4>{inWords(block.label)}</h4><Blocks blocks={block.body} /></Fragment>;
    if (block.t === "list" || block.t === "steps") return <ul key={i}>{block.items.map((item, k) => <li key={k}>{inWords(item.text ?? item)}{item.cmd && <pre>{item.cmd.join("\n")}</pre>}{item.see && <p className="muted">{inWords(item.see)}</p>}</li>)}</ul>;
    if (block.t === "code" || block.t === "picture") return <Fragment key={i}>{block.title && <p>{inWords(block.title)}</p>}<pre>{block.lines.join("\n")}</pre>{block.key && <p className="muted">{inWords(block.key)}</p>}</Fragment>;
    if (block.t === "table") return <table key={i}>{block.caption && <caption>{inWords(block.caption)}</caption>}<thead><tr>{block.head.map(cell => <th key={cell}>{inWords(cell)}</th>)}</tr></thead><tbody>{block.rows.map((row, k) => <tr key={k}>{row.map((cell, c) => <td key={c}>{inWords(cell)}{!c && k === block.pick && <> <span className="pill">the chief's pick</span></>}</td>)}</tr>)}</tbody></table>;
    return <p key={i} className="muted">The board cannot show one part of this question. Read it in the chief's chat.</p>;
  });
}
export function Why({ full, gate = full?.gate, need, spare = false }) {
  const blocks = gate?.message?.blocks ?? [], tables = answersIn(blocks), beside = need && !nextStep(need) ? need.options.map(option => leadOf(tables, option)?.row) : [];
  if (spare && tables.every(({ rows }) => rows.every(row => beside.includes(row)))) return null;
  const why = blocks.filter(({ label, text }) => need ? !need.due || text !== need.due : !DEFAULT.includes(label)).flatMap(block => plainly(block, full ? beside : []));
  return why.length > 0 && <section className="why"><h3 className="lab">Why it asks</h3><Blocks blocks={why} /></section>;
}
export function SpareWhy({ need, at }) {
  const { gate, full } = useGate(need.gate && need.key, at);
  return need.gate && full.reading ? <i hidden data-reading /> : <Why gate={gate} need={need} spare />;
}

export const AskBox = ({ item: { need, task }, all, archived, full, children }) => <div className="askbox" data-nav><p className="askq">{inWords(questionText(need, task))}</p><Why full={full} need={need} spare /><Ask need={need} all={all} archived={archived} full={full} />{children}</div>;

export function AskInPanel({ item, all, archived }) {
  const [words, write] = useState(null), link = useNeedsLink(), { gate, full } = useGate(item.need.key, all.at, words, write);
  return <AskBox item={item} all={all} archived={archived} full={full}>{gate?.message && <a className="lnk" href={link({ q: gate.key })}>Why it asks</a>}</AskBox>;
}
