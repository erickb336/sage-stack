import { useEffect, useMemo, useState } from "react";
import { Ask } from "./answers.jsx";
import { inWords } from "./task.jsx";
import { pathOf, readAhead, useAnswer } from "./use-model.js";
import { questionText } from "../../sage-core/state-words.mjs";

export function useReadAhead(questions) {
  useEffect(() => { for (const { need } of questions ?? []) if (need.gate) readAhead(pathOf("gate", need.key)); }, [questions]);
}

const same = (a, b) => String(a).trim().toLowerCase() === b;
export const isAnswers = block => block.t === "table" && same(block.head[0], "answer");
const answersIn = blocks => blocks.flatMap(block => isAnswers(block) ? [block] : block.t === "section" ? answersIn(block.body) : []);

export function useGate(key, at, words, write) {
  const { data: gate, problem } = useAnswer(key && pathOf("gate", key), at), table = useMemo(() => gate && answersIn(gate.message?.blocks ?? []), [gate]);
  const rows = gate ? { head: table[0]?.head, rows: table.flatMap(block => block.rows) } : problem ? { rows: [] } : null;
  return { gate, problem, full: { gate, reading: !gate && !problem, rows, words, write } };
}

export function AskInPanel({ item, all, archived }) {
  const [words, write] = useState(null), { full } = useGate(item.need.key, all.at, words, write);
  return <div className="askbox" data-nav><p className="askq">{inWords(questionText(item.need, item.task))}</p><Ask need={item.need} all={all} archived={archived} full={full} /></div>;
}
