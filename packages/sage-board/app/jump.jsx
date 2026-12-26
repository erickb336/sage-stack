import { useMemo, useState } from "react";
import { milestoneLink, runLink, taskLink } from "./address.js";
import { Dialog } from "./dialog.jsx";
import { Icon } from "./icons.jsx";
import { MOD, closePanel, openPanel } from "./panel.js";
import { controlsShown } from "./task.jsx";
import { plural } from "./time.js";
import { says } from "./work.jsx";
import { agentWord, cap } from "../../sage-core/state-words.mjs";

const SHOWN = 9, LETTERS = 120, WORDS = 8;
const wordsOf = text => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

function placesOf({ cards }, { projects, milestones, agents }) {
  const names = new Map(projects.map(project => [project.key, project.name]));
  const place = (group, key, name, project, href, { id = "", exact = [id], pr, task } = {}) => {
    const words = ` ${wordsOf(name).join(" ")} `, own = `${words}${id} ${id.slice(1)} `, from = names.get(project);
    return { group, key: `${group} ${key}`, name: controlsShown(name), from, task, href, words, own, all: `${own}${wordsOf(from ?? "").join(" ")} `, exact, pr };
  };
  return [
    ...cards.filter(({ task }) => !task.moved).map(({ task: { key, id, pr, name, project } }) => place("Tasks", key, name, project, taskLink(key), { id: id.toLowerCase(), exact: [id.toLowerCase(), id.slice(1), `pr${pr}`], pr, task: key })),
    ...milestones.map(({ key, id, name, project }) => place("Milestones", key, name, project, milestoneLink(key), { id: id.toLowerCase() })),
    ...agents.flatMap(book => book.runs.filter(run => run.status === "running").map(run => place("Agents", `${run.task.key} ${run.id}`, `${cap(agentWord(run.role))}, ${run.task.name}`, book.project, runLink(run.task.key, run.id)))),
  ];
}

function find(places, text) {
  const words = wordsOf(text).slice(0, WORDS), one = words.join(""), start = ` ${words.join(" ")}`;
  if (!one) return [text.trim() ? [] : places.slice(0, SHOWN), 0];
  const parts = text => words.filter(word => !text.includes(` ${word} `)).length;
  const rank = ({ exact, pr, words: name, own, all }) => exact.includes(one) ? 0 : pr === one ? 1 : !words.every(word => all.includes(word)) ? null
    : 2 + [all, own, name].reduce((sum, text) => sum * 10 + parts(text), 0) * 10 + (name.startsWith(start) ? 0 : words.every(word => name.includes(` ${word}`)) ? 1 : 2);
  const matches = places.map(place => [rank(place), place]).filter(([at]) => at !== null).sort(([a], [b]) => a - b).map(([, place]) => place), found = matches.slice(0, SHOWN), groups = [...new Set(found.map(({ group }) => group))];
  return [groups.flatMap(group => found.filter(place => place.group === group)), matches.length];
}

export function Jump({ all, facts }) {
  const [text, setText] = useState(""), [at, setAt] = useState(0), places = useMemo(() => placesOf(facts, all), [all.tasks, all.projects, all.milestones, all.agents]), [found, matches] = useMemo(() => find(places, text), [places, text]), chosen = Math.min(at, found.length - 1);
  const press = event => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") { event.preventDefault(); return closePanel(); }
    if (!found.length || !step && event.key !== "Enter") return;
    event.preventDefault();
    if (step) setAt((chosen + step + found.length) % found.length); else document.getElementById(`jump-${chosen}`).click();
  };
  return <Dialog look="jump" label="jump-h" onClose={closePanel}>
    <h2 id="jump-h" className="sr">Jump to anything</h2>
    <div className="jump-top"><Icon name="find" />
      <input autoFocus type="text" role="combobox" aria-label="Jump to a task, a milestone or an agent" aria-expanded={found.length > 0} aria-controls="jump-list" aria-autocomplete="list" aria-activedescendant={found.length ? `jump-${chosen}` : undefined}
        placeholder="A name or a number" autoComplete="off" spellCheck="false" maxLength={LETTERS} value={text} onChange={event => { setText(event.target.value); setAt(0); }} onKeyDown={press} />
      <button type="button" className="esc" aria-label="Close" onClick={closePanel}><kbd>Esc</kbd><Icon name="close" /></button></div>
    <div id="jump-list" role="listbox" aria-label="Results">{found.map(({ key, group, name, from, task, href }, i) => { const beside = controlsShown([from, task && says(facts.byKey.get(task))].filter(Boolean).join(" · ")); return <div key={key}>
      {group !== found[i - 1]?.group && <p className="lab" aria-hidden="true">{group}</p>}
      <a role="option" id={`jump-${i}`} tabIndex={-1} aria-selected={i === chosen} aria-label={`${name}, ${beside}`} href={href} onClick={closePanel} ref={i === chosen ? row => row?.scrollIntoView({ block: "nearest" }) : undefined}><span>{name}</span><span className="muted">{beside}</span></a>
    </div>; })}</div>
    {!found.length && <p className="muted none-found">Nothing matches. Try a name, or a number like 32.</p>}
    <p className={matches > SHOWN ? "muted none-found" : "sr"} role="status">{matches > SHOWN ? `${SHOWN} of ${matches} results. Type more to find the others.` : plural(found.length, "result")}</p>
  </Dialog>;
}

export const JumpButton = () => <button type="button" className="jump-b" aria-label="Jump to anything" aria-haspopup="dialog" aria-keyshortcuts="Meta+K Control+K" onClick={() => openPanel("jump")}><Icon name="find" /><span>Jump to anything</span><kbd aria-hidden="true">{MOD}K</kbd></button>;
