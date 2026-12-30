import { useMemo, useState } from "react";
import { BAR, listLink, milestoneLink, nowLink, releaseLink, taskLink } from "./address.js";
import { Dialog } from "./dialog.jsx";
import { Icon } from "./icons.jsx";
import { MOD, closePanel, openPanel } from "./panel.js";
import { dayOf, plural } from "./time.js";
import { useSearch } from "./use-model.js";
import { find, placeOf } from "../../sage-core/board-page.mjs";
import { MARKS, agentWord, cap } from "../../sage-core/state-words.mjs";

const LETTERS = 120, LOOKING = "Looking for files…";

function placesOf({ cards }, page, { projects, milestones, releases, agents }) {
  const names = new Map(projects.map(project => [project.key, project.name]));
  const place = (group, key, name, project, href, more) => placeOf({ group, key: `${group} ${key}`, name: name, from: names.get(project), href, ...more }), state = new Map(page.projects.map(item => [item.key, item.problem]));
  return [
    ...cards.filter(({ task }) => !task.moved).map(({ task: { key, id, pr, name, project } }) => place("Tasks", key, name, project, taskLink(key), { id: id.toLowerCase(), exact: [id.toLowerCase(), id.slice(1), `pr${pr}`], pr, task: key })),
    ...milestones.map(({ key, id, name, project }) => place("Milestones", key, name, project, milestoneLink(key), { id: id.toLowerCase() })),
    ...releases.map(({ key, name, project }) => place("Releases", key, `${MARKS.release} ${name}`, project, releaseLink(key))),
    ...agents.flatMap(book => book.runs.filter(run => run.status !== "failed").map(run => place("Agents", `${run.task.key} ${run.id}`, `${cap(agentWord(run.role))}, ${run.task.name}`, book.project, taskLink(run.task.key, run.id), { id: run.id.toLowerCase() }))),
    ...projects.map(({ key, name, open, archived }) => place("Projects", key, name, null, nowLink(key), { first: true, bad: state.get(key), beside: archived ? "archived" : plural(open, "open task") })),
    ...[...BAR.map(([path, name]) => [name, path]), ["Guides", "agents", "guides"]].map(([name, path, view]) => place("Pages", name, name, null, listLink(path, null, view), { first: true })),
  ];
}

function useFound(text) {
  const words = text.trim(), { of, data } = useSearch("find", words), places = useMemo(() => (data?.places ?? []).map(({ group, key, name, from, at }) => placeOf({ group, key: `${group} ${key}`, name: name, from, beside: at ? `${from} · ${dayOf(at)}` : from, href: taskLink(key), id: key.split("/").at(-1).toLowerCase() })), [data]), looks = words !== "" && of !== words;
  return [useMemo(() => words ? find(places, words)[0] : [], [places, words]), looks, looks ? 0 : data?.total ?? 0];
}

const Beside = ({ bad, beside }) => <span className="muted">{bad && <span className="rd">{bad}</span>}{bad && beside && " · "}{beside}</span>;
export function Jump({ all, facts, page }) {
  const [text, setText] = useState(""), [at, setAt] = useState(0), places = useMemo(() => placesOf(facts, page, all), [all.tasks, all.projects, all.milestones, all.releases, all.agents]), [held, matches] = useMemo(() => find(places, text), [places, text]), [files, looks, more] = useFound(text), found = [...held, ...files], hidden = text.trim() ? matches - held.length + Math.max(0, more - files.length) : 0, chosen = Math.min(at, found.length - 1);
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
      <input autoFocus type="text" role="combobox" aria-label="Jump to a project, a page, a task, a result or a file" aria-expanded={found.length > 0} aria-controls="jump-list" aria-autocomplete="list" aria-activedescendant={found.length ? `jump-${chosen}` : undefined}
        placeholder="A name, a number or a result" autoComplete="off" spellCheck="false" maxLength={LETTERS} value={text} onChange={event => { setText(event.target.value); setAt(0); }} onKeyDown={press} />
      <button type="button" className="esc" aria-label="Close" onClick={closePanel}><kbd>Esc</kbd><Icon name="close" /></button></div>
    <div id="jump-list" role="listbox" aria-label="Results">{found.map(({ key, group, name, from, task, bad, href, beside = [from, facts.byKey.get(task)?.step].filter(Boolean).join(" · ") }, i) => <div key={key}>
      {group !== found[i - 1]?.group && <p className="lab" aria-hidden="true">{group}</p>}
      <a role="option" id={`jump-${i}`} tabIndex={-1} aria-selected={i === chosen} aria-label={[name, bad, beside].filter(Boolean).join(", ")} href={href} onClick={closePanel} ref={i === chosen ? row => row?.scrollIntoView({ block: "nearest" }) : undefined}><span>{name}</span><Beside bad={bad} beside={beside} /></a>
    </div>)}</div>
    {!found.length && <p className="muted none-found">{looks ? LOOKING : "Nothing matches. Try a name, or a number like 32."}</p>}
    <p className={hidden ? "muted none-found" : "sr"} role="status">{hidden ? `${hidden} more. Type more letters.` : looks && !found.length ? LOOKING : plural(found.length, "result")}</p>
  </Dialog>;
}

export const JumpButton = () => <button type="button" className="jump-b" aria-label="Jump to anything" aria-haspopup="dialog" aria-keyshortcuts="Meta+K Control+K" onClick={() => openPanel("jump")}><Icon name="find" /><span>Jump to anything</span><kbd aria-hidden="true">{MOD}K</kbd></button>;
