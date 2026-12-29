import { UNKNOWN, chiefName as nameOf, controlsShown, plainWords } from "../../sage-core/state-words.mjs";
import { encodeKey } from "./use-model.js";

export { controlsShown };
export const ofChief = (task, chief) => !chief || task.chief?.id === chief.id && task.key === `${chief.logbook}/${task.id}`;
export const chiefName = chief => chief ? chief.old ?? nameOf(chief.id ?? `chief ${UNKNOWN}`, chief.provider) : "No chief";
export const inWords = text => controlsShown(plainWords(text).split("\n").map(line => line.trim()).filter(Boolean).join(" "));
export const readLink = (key, kind, arg) => `/read/${encodeKey(key)}/${kind}${arg ? `/${arg}` : ""}`;
