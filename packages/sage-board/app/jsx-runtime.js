import * as react from "react/jsx-runtime";
import { controlsShown } from "../../sage-core/state-words.mjs";

const TEXTS = ["title", "aria-label", "alt", "placeholder"];
const shown = (text, keepLines) => typeof text === "string" ? controlsShown(text, keepLines) : Array.isArray(text) ? text.map(part => shown(part, keepLines)) : text;
const marked = make => (type, props, key) => {
  if (typeof type === "function" || typeof type === "object") return make(type, props, key);
  const own = { ...props };
  if ("children" in own) own.children = shown(own.children, type === "pre");
  for (const name of TEXTS) if (name in own) own[name] = shown(own[name]);
  return make(type, own, key);
};
export const { Fragment } = react, jsx = marked(react.jsx), jsxs = marked(react.jsxs);
