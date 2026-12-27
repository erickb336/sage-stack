import { useEffect, useMemo, useState } from "react";
import { milestoneLink, releaseLink, taskLink } from "./address.js";
import { Dialog } from "./dialog.jsx";
import { Icon } from "./icons.jsx";
import { MOD, closePanel, openPanel } from "./panel.js";
import { controlsShown } from "./task.jsx";
import { plural } from "./time.js";
import { ask } from "./use-model.js";
import { says } from "./work.jsx";
import { find, placeOf } from "../../sage-core/board-page.mjs";
import { MARKS, agentWord, cap } from "../../sage-core/state-words.mjs";

const LETTERS = 120, ASK_AGAIN_MS = 1000, LOOKING = "Looking for files…";

function placesOf({ cards }, { projects, milestones, releases, agents }) {
  const names = new Map(projects.map(project => [project.key, project.name]));
  const place = (group, key, name, project, href, more) => placeOf({ group, key: `${group} ${key}`, name: controlsShown(name), from: names.get(project), href, ...more });
  return [
    ...cards.filter(({ task }) => !task.moved).map(({ task: { key, id, pr, name, project } }) => place("Tasks", key, name, project, taskLink(key), { id: id.toLowerCase(), exact: [id.toLowerCase(), id.slice(1), `pr${pr}`], pr, task: key })),
    ...milestones.map(({ key, id, name, project }) => place("Milestones", key, name, project, milestoneLink(key), { id: id.toLowerCase() })),
    ...releases.map(({ key, name, project }) => place("Releases", key, `${MARKS.release} ${name}`, project, releaseLink(key))),
    ...agents.flatMap(book => book.runs.filter(run => run.status !== "failed").map(run => place("Agents", `${run.task.key} ${run.id}`, `${cap(agentWord(run.role))}, ${run.task.name}`, book.project, taskLink(run.task.key, run.id), { id: run.id.toLowerCase() }))),
  ];
}

function useFound(text) {
  const words = text.trim(), [{ places, of }, setFound] = useState({ places: [], of: "" });
  useEffect(() => {
    if (!words) return;
    const controller = new AbortController();
    let timer;
    const look = () => ask(`find?q=${encodeURIComponent(words)}`, controller.signal).then(found => setFound({ of: words, places: found.map(({ group, key, name, from }) => placeOf({ group, key: `${group} ${key}`, name: controlsShown(name), from, href: taskLink(key), id: key.split("/").at(-1).toLowerCase() })) }), () => { if (!controller.signal.aborted) timer = setTimeout(look, ASK_AGAIN_MS); });
    look();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [words]);
  return [useMemo(() => words ? find(places, words)[0] : [], [places, words]), words !== "" && of !== words];
}

export function Jump({ all, facts }) {
  const [text, setText] = useState(""), [at, setAt] = useState(0), places = useMemo(() => placesOf(facts, all), [all.tasks, all.projects, all.milestones, all.releases, all.agents]), [held, matches] = useMemo(() => find(places, text), [places, text]), [files, looks] = useFound(text), found = [...held, ...files], chosen = Math.min(at, found.length - 1);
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
      <input autoFocus type="text" role="combobox" aria-label="Jump to a task, a milestone, a release, an agent or a file" aria-expanded={found.length > 0} aria-controls="jump-list" aria-autocomplete="list" aria-activedescendant={found.length ? `jump-${chosen}` : undefined}
        placeholder="A name or a number" autoComplete="off" spellCheck="false" maxLength={LETTERS} value={text} onChange={event => { setText(event.target.value); setAt(0); }} onKeyDown={press} />
      <button type="button" className="esc" aria-label="Close" onClick={closePanel}><kbd>Esc</kbd><Icon name="close" /></button></div>
    <div id="jump-list" role="listbox" aria-label="Results">{found.map(({ key, group, name, from, task, href }, i) => { const beside = controlsShown([from, task && says(facts.byKey.get(task))].filter(Boolean).join(" · ")); return <div key={key}>
      {group !== found[i - 1]?.group && <p className="lab" aria-hidden="true">{group}</p>}
      <a role="option" id={`jump-${i}`} tabIndex={-1} aria-selected={i === chosen} aria-label={`${name}, ${beside}`} href={href} onClick={closePanel} ref={i === chosen ? row => row?.scrollIntoView({ block: "nearest" }) : undefined}><span>{name}</span><span className="muted">{beside}</span></a>
    </div>; })}</div>
    {!found.length && <p className="muted none-found">{looks ? LOOKING : "Nothing matches. Try a name, or a number like 32."}</p>}
    <p className={matches > held.length && text.trim() ? "muted none-found" : "sr"} role="status">{matches > held.length && text.trim() ? `${held.length} of ${matches} results. Type more to find the others.` : looks && !found.length ? LOOKING : plural(found.length, "result")}</p>
  </Dialog>;
}

export const JumpButton = () => <button type="button" className="jump-b" aria-label="Jump to anything" aria-haspopup="dialog" aria-keyshortcuts="Meta+K Control+K" onClick={() => openPanel("jump")}><Icon name="find" /><span>Jump to anything</span><kbd aria-hidden="true">{MOD}K</kbd></button>;
