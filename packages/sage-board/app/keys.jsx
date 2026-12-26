import { useEffect, useRef } from "react";
import { useAccess } from "./actions.jsx";
import { openPanel } from "./panel.js";

const KEYS = [
  ["1 2 3", "Answer the selected question"],
  ["j k", "Select the next, the previous"],
  ["Enter o", "Open"],
  ["u", "One step back"],
  ["g then i", "Needs you"],
  ["g then p", "Projects"],
  ["?", "This list"],
  ["Esc", "Close"],
];
const G_WAIT = 1500;
const typing = el => !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
const shown = el => el.getClientRects().length > 0;
const rows = () => [...document.querySelectorAll(".main [data-nav]")].filter(shown);
export const rowOf = el => el?.closest?.(".main [data-nav]") ?? null;

export function selectRow(row, came = false) {
  if (!row) return;
  document.querySelectorAll(".came").forEach(el => el !== row && el.classList.remove("came"));
  row.focus({ preventScroll: true });
  row.scrollIntoView({ block: "nearest" });
  if (came) row.classList.add("came");
}

export function useKeys(up) {
  const now = useRef({ g: 0 });
  now.current.up = up;
  useEffect(() => {
    const press = event => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || typing(event.target) || document.querySelector("dialog[open]")) return;
      const { key } = event, g = Date.now() - now.current.g < G_WAIT, row = rowOf(document.activeElement);
      now.current.g = key === "g" && !g ? Date.now() : 0;
      if (g && key === "i") return document.querySelector(".nav [data-bar=needs]").click();
      if (g && key === "p") return openPanel("projects");
      if (key === "?") return openPanel("keys");
      if (key === "j" || key === "k") {
        const all = rows(), i = all.indexOf(row);
        return selectRow(all[i < 0 ? (key === "j" ? 0 : all.length - 1) : Math.max(0, Math.min(all.length - 1, i + (key === "j" ? 1 : -1)))]);
      }
      if (key === "u" && now.current.up) { location.hash = now.current.up; return; }
      if (row && (key === "o" || (key === "Enter" && !document.activeElement.matches("a, button")))) { event.preventDefault(); return (row.matches("a, button") ? row : row.querySelector("a"))?.click(); }
      if (/^[1-3]$/.test(key) && !event.repeat) row?.querySelector(`[data-key="${key}"]`)?.click();
    };
    addEventListener("keydown", press);
    return () => removeEventListener("keydown", press);
  }, []);
}

export function KeyList() {
  const writes = useAccess();
  return <>
    <dl className="kv">{KEYS.map(([keys, what]) => <div key={keys}><dt>{keys.split(" ").map(one => one === "then" ? " then " : <kbd key={one}>{one}</kbd>)}</dt><dd>{what}</dd></div>)}</dl>
    <p className="muted">They work when no text field has the focus. The numbers show on the answers while they work: select the question with j or Tab.{writes === "unpaired" && " An answer needs a paired browser."}</p>
  </>;
}
