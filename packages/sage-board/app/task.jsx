import { OBJECTS, UNKNOWN, chiefName as nameOf, markKept, plainWords, shown } from "../../sage-core/state-words.mjs";
import { encodeKey } from "./use-model.js";

export const Name = ({ item }) => <span className={item.named === false ? "tn fb" : "tn"} title={item.named === false ? "A name from the title: the chief has not named it yet" : undefined}>{controlsShown(item.name)}</span>;
export const ofChief = (task, chief) => !chief || task.chief?.id === chief.id && task.key === `${chief.logbook}/${task.id}`;
export const chiefName = chief => chief ? chief.old ?? nameOf(chief.id ?? `chief ${UNKNOWN}`, chief.provider) : "No chief";
export const chiefState = key => Object.hasOwn(OBJECTS.chief.states, key) ? shown(OBJECTS.chief.states[key]).text : UNKNOWN;
export const chiefSub = chief => { const head = `${nameOf(null, chief.provider)} · `, tail = ` · ${chief.id}`, name = chief.name.startsWith(head) ? chief.name.slice(head.length) : chief.name; return name.endsWith(tail) ? name.slice(0, -tail.length) : name; };
const liveness = stopped => stopped === false ? "live" : stopped ? "stopped" : "unknown";
const CHIEF_FACT = { live: "chief active", stopped: "chief stopped", unknown: "chief state unknown" };
export function ChiefDot({ stopped }) {
  const state = liveness(stopped);
  return state === "stopped" ? <span className="dot" aria-hidden="true" /> : <span className={`dot ${state}`} role="img" aria-label={`Chief ${chiefState(state)}`} title={`Chief ${chiefState(state)}`} />;
}
const hex = c => c.codePointAt(0).toString(16).padStart(4, "0");
export const controlsShown = text => String(text ?? "").replace(/\u{1f3f4}[\u{e0030}-\u{e0039}\u{e0061}-\u{e007a}]{2,6}\u{e007f}|[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu, (c, at, all) =>
  c.length > 2 || markKept(c, all.slice(Math.max(0, at - 40), at), all.slice(at + c.length, at + c.length + 2)) ? c
  : ({ "\n": "\\n", "\r": "\\r", "\t": "\\t" })[c] ?? (c.length > 1 ? `\\u{${hex(c)}}` : `\\u${hex(c)}`));
export const inWords = text => controlsShown(plainWords(text).replace(/\s*\n\s*/g, " "));
export const readLink = (key, kind, arg) => `/read/${encodeKey(key)}/${kind}${arg ? `/${arg}` : ""}`;
