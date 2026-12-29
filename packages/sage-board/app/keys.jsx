import { useEffect, useRef, useState } from "react";
import { useAccess } from "./actions.jsx";
import { MAC, MOD, openPanel } from "./panel.js";

const KEYS = [
  [`${MOD}K`, "Jump to anything"],
  ["/", "Go to the filter of Work. On another page, jump"],
  ["1 2 3", "Choose that answer"],
  ["j k", "Next, previous"],
  ["← ↑ ↓ →", "Move between the cards of the board"],
  ["Enter or o", "Open. On a question, Enter goes to the first answer"],
  ["Esc or u", "Close, or one step back"],
  ["g n", "Now"],
  ["g i", "Needs you"],
  ["g w", "Work"],
  ["g a", "Agents"],
  ["g r", "Results"],
  ["g p", "Projects"],
  ["?", "This list"],
];
const PAGE = { n: "now", i: "needs", w: "work", a: "agents", r: "results" };
const LETTERS_KEY = "board-keys", root = document.documentElement;
try { root.dataset.keys = localStorage.getItem(LETTERS_KEY) ?? "on"; } catch {}
const setLetters = value => { root.dataset.keys = value; try { localStorage.setItem(LETTERS_KEY, value); } catch {} };
const G_WAIT = 1500;
const typing = el => !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
const shown = el => el.getClientRects().length > 0;
const atQuestion = () => { const card = document.getElementById("ask"); card?.focus({ preventScroll: true }); return card; };
export const rows = () => [...document.querySelectorAll(".main [data-nav]")].filter(shown);
export const rowOf = el => el?.closest?.(".main [data-nav], .panel [data-nav]") ?? null;
export function neighbours(key) {
  const keys = [...new Set([...document.querySelectorAll(".main [data-task][data-nav]")].filter(shown).map(row => row.dataset.task))], at = keys.indexOf(key);
  return at < 0 ? [] : [keys[at - 1], keys[at + 1]];
}

export function selectRow(row, came = false) {
  if (!row) return;
  document.querySelectorAll(".came").forEach(el => el !== row && el.classList.remove("came"));
  row.focus({ preventScroll: true });
  row.scrollIntoView({ block: "nearest" });
  if (came) row.classList.add("came");
}

export function useKeys(side) {
  const now = useRef({ g: 0 });
  now.current.side = side;
  useEffect(() => {
    const press = event => {
      const { key } = event, mod = MAC ? event.metaKey : event.ctrlKey;
      if (event.repeat && /^(?:[1-3o]|Enter)$/.test(key) && !typing(event.target)) event.preventDefault();
      if (event.defaultPrevented || event.altKey) return;
      if (mod && key.toLowerCase() === "k") { event.preventDefault(); return openPanel("jump"); }
      if (event.ctrlKey || event.metaKey || typing(event.target) || key.length === 1 && root.dataset.keys === "off") return;
      const over = [...document.querySelectorAll("dialog[open]:not([data-home=''])")].at(-1), choose = place => {
        const answer = /^[1-3]$/.test(key) && place?.querySelector(`[data-key="${key}"]`);
        if (answer) { event.preventDefault(); answer.click(); }
      };
      if (key === "/") { event.preventDefault(); const filter = !over && document.querySelector(".find input"); return filter ? filter.focus() : openPanel("jump"); }
      if (over) return choose(over);
      const open = now.current.side, g = Date.now() - now.current.g < G_WAIT, row = rowOf(document.activeElement);
      now.current.g = key === "g" && !g ? Date.now() : 0;
      if (g && PAGE[key]) return document.querySelector(`.nav [data-bar=${PAGE[key]}]`).click();
      if (g && key === "p") return openPanel("projects");
      if (key === "?") return openPanel("keys");
      if (open && (key === "u" || key === "Escape")) { event.preventDefault(); return open.close(); }
      if (key === "j" || key === "k") {
        const step = key === "j" ? 1 : -1, asked = [...document.querySelectorAll(".qi")];
        if (open) { const to = neighbours(open.key)[step === 1 ? 1 : 0]; return to && open.swap(to); }
        if (asked.length) { atQuestion(); return asked[asked.findIndex(link => link.ariaCurrent) + step]?.click(); }
        const all = rows(), i = all.indexOf(row);
        return selectRow(all[i < 0 ? (step === 1 ? 0 : all.length - 1) : Math.max(0, Math.min(all.length - 1, i + step))]);
      }
      const asked = row?.matches(".qi[aria-current]") ? document.getElementById("ask") : row === document.activeElement && !row?.matches("a, button") ? row : null, answer = key === "Enter" && asked?.querySelector("[data-key='1']:enabled");
      if (answer) { event.preventDefault(); return answer.focus(); }
      if (row && (key === "o" || (key === "Enter" && !document.activeElement.matches("a, button")))) { event.preventDefault(); return (row.matches("a, button") ? row : row.querySelector("a"))?.click(); }
      choose(row ?? (open ? document.querySelector("dialog[open] .opts") : /^[1-3]$/.test(key) ? atQuestion() : null));
    };
    addEventListener("keydown", press);
    return () => removeEventListener("keydown", press);
  }, []);
}

export function KeyList() {
  const writes = useAccess(), [letters, setShown] = useState(root.dataset.keys !== "off");
  const turn = event => { setShown(event.target.checked); setLetters(event.target.checked ? "on" : "off"); };
  return <>
    <dl className="kv">{KEYS.map(([keys, what]) => <div key={keys}><dt>{keys.split(" ").map(one => one === "or" ? " or " : <kbd key={one}>{one}</kbd>)}</dt><dd>{what}</dd></div>)}</dl>
    <label className="mi"><span>Single-letter keys<small>Turn them off when you use voice control</small></span><input type="checkbox" role="switch" checked={letters} onChange={turn} /></label>
    <p className="muted">They work when no text field has the focus. On Now, the numbers show on the answers when you select the question with j or Tab.{writes === "unpaired" && " An answer needs a paired browser."}</p>
  </>;
}
