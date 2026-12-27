import { useState } from "react";
import { DESIGN, milestoneLink, opened, pageOf, placeOfItem, taskLink } from "./address.js";
import { SentLine, useNeedsLink } from "./answers.jsx";
import { Frame } from "./frame.jsx";
import { AskInPanel } from "./gate.jsx";
import { Icon } from "./icons.jsx";
import { controlsShown, inWords, readLink } from "./task.jsx";
import { clock } from "./time.js";
import { pathOf, useAnswer } from "./use-model.js";
import { SCRIPT_PAGE_NOTE, agentWord, cap, isDesign } from "../../sage-core/state-words.mjs";

const SANDBOX = { reader: "allow-same-origin allow-popups allow-popups-to-escape-sandbox", script: "allow-scripts", plain: "" };
const OWN = /^(brief|report)\/(R[1-9]\d*)$/, SAFE = /^(?!.*\.\.)[\w./-]+$/, PICTURE = /\.(?:png|jpe?g|gif|webp|svg)$/i;
const OWN_NAMES = { brief: "What it was asked, in full", report: "Its report, in full" };
const pagesPath = key => { const [, book, task] = key.split("/"); return `/pages/${book}/${task}/`; };

function shapeOf(key, thing) {
  const [file, at] = thing.split("#"), [, kind, run] = OWN.exec(file) ?? [], pages = pagesPath(key) + file;
  if (!SAFE.test(file)) return null;
  const reader = kind ? readLink(key, kind, run) : /\.md$/.test(file) && readLink(key, "page", file);
  return { file, at, kind, run, name: OWN_NAMES[kind] ?? file.split("/").at(-1), src: reader ? `${reader}?in=board` : pages, open: reader && at ? `${reader}#${at}` : reader || pages,
    frame: reader ? "reader" : /\.html$/.test(file) ? "script" : PICTURE.test(file) ? "picture" : /\.pdf$/i.test(file) ? "pdf" : "plain" };
}

const isGone = item => item.gone || item.unknown;
export const designOf = ({ material: { items } }) => ["design", "prototype", "picture"].map(kind => items.find(item => item.kind === kind && !isGone(item))).find(Boolean) ?? null;

const fileOf = open => { const { task, thing } = opened(open), [file] = thing?.split("#") ?? []; return file && `${task}/${file.startsWith("designs/") ? DESIGN : file}`; };
export const isMaterial = (gate, open) => gate.material.items.some(item => fileOf(placeOfItem(gate, item)) === fileOf(open));

export const FileLine = ({ href, icon = "file", children }) => <li><a className="file" href={href}><Icon name={icon} /><span>{children}</span></a></li>;
export function Material({ gate, q, about, isTask, subject, children }) {
  const { items = [], more = 0 } = gate?.material ?? {}, link = useNeedsLink();
  return <section className="nc mat" aria-labelledby="mat-h">
    <h2 id="mat-h">{children}</h2>
    <ul>
      {items.map(item => isGone(item) ? <li key={item.id} className="file muted"><Icon name="file" /><span>{controlsShown(item.title)}, {item.gone ? "the file is gone" : "not on this board"}</span></li>
        : <FileLine key={item.id} href={link({ q, open: placeOfItem(gate, item) })}>{controlsShown(item.title)}</FileLine>)}
      {more > 0 && <FileLine href={taskLink(gate.task.key)}>{more} more files</FileLine>}
      {about && <FileLine href={isTask ? taskLink(about) : milestoneLink(about)} icon="work">The {isTask ? "task" : "milestone"}: {subject}</FileLine>}
    </ul>
  </section>;
}

function Shown({ item, taskKey, theme, side, setTitle }) {
  const src = item.frame === "reader" && theme === "light" ? `${item.src}&theme=light` : item.src;
  const loaded = event => {
    const doc = event.target.contentDocument;
    if (!doc) return;
    const part = item.at && doc.getElementById(item.at), first = doc.location.pathname + doc.location.search === src;
    setTitle(first ? null : doc.querySelector("h1")?.textContent || doc.title || null);
    if (first && part) doc.scrollingElement.scrollTop += part.getBoundingClientRect().top - 8;
    doc.addEventListener("click", click => {
      const link = click.target.closest?.("a[href]"), url = link && new URL(link.getAttribute("href"), doc.location.href), pages = pagesPath(taskKey);
      if (!url || url.origin !== location.origin) return;
      const { q, open } = url.pathname === "/app/" ? pageOf(url.hash) : {}, page = url.pathname.startsWith(pages) && url.pathname.endsWith(".html") && url.pathname.slice(pages.length);
      if (q && q === pageOf(location.hash).q) { click.preventDefault(); side.close(); }
      else if (open || page) { click.preventDefault(); side.open(open ?? `${taskKey}/${decodeURIComponent(page)}`); }
    }, true);
  };
  return item.frame === "picture" ? <img src={src} alt={controlsShown(item.name)} />
    : item.frame === "pdf" ? <p className="muted">The board does not show a PDF inside the page. Open it in its own tab.</p>
    : <iframe key={src} src={src} sandbox={SANDBOX[item.frame]} referrerPolicy="no-referrer" title={controlsShown(item.name)} onLoad={loaded} />;
}
const OwnTab = ({ href, children = "Open in its own tab" }) => <a className="lnk" href={href} target="_blank" rel="noopener noreferrer">{children} ↗</a>;

function madeBy(item, detail) {
  const run = item.run && detail.runs.find(run => run.id === item.run), page = detail.files.pages?.find(page => page.name === item.file);
  return [run ? `${cap(agentWord(run.role))} ${run.id}, for ${detail.name}` : `Made for ${detail.name}`, clock(run ? (item.kind === "report" ? run.ended : run.started) : page?.at ?? undefined, detail.at)].join(", ");
}

export function FilePanel({ open, up, at, theme, side, children }) {
  const { task: key, thing } = opened(open), item = shapeOf(key, thing), { data: detail } = useAnswer(pathOf("task", key), at), [title, setTitle] = useState(null);
  const recorded = detail?.files.recorded.find(page => page.file === item?.file), design = detail?.files.designs.find(design => design.prototype === item?.file), run = item?.run && detail?.runs.find(run => run.id === item.run);
  const here = item && (!detail || (item.kind ? run : detail.files.more || detail.files.pages?.some(page => page.name === item.file)));
  return <Frame open={open} up={up} side={side} name={title ?? (design ? `${design.label} prototype` : item?.name) ?? "This file is not on the board"} note={here && <p className="muted">{detail ? controlsShown(madeBy(item, detail)) : " "}</p>}>
    {here ? <>
      {recorded?.state === "changed" && <p className="am">It changed after the chief recorded it at {clock(recorded.at, detail.at)}. You see the new page.</p>}
      {item.frame === "script" && <p className="muted">{SCRIPT_PAGE_NOTE}</p>}
      <Shown item={item} taskKey={key} theme={theme} side={side} setTitle={setTitle} />
      <OwnTab href={item.open} />
    </> : <p className="muted">The file is gone, or it moved.{recorded && ` The chief recorded it at ${clock(recorded.at, detail.at)}.`}</p>}
    {children}
  </Frame>;
}

function Version({ design, taskKey, every, at }) {
  const pages = pagesPath(taskKey), shots = every ? design.shots : design.shots.slice(0, 1);
  return <figure className="ver">
    <figcaption><b>{controlsShown(design.label)}</b> <span className="muted">{[design.at && clock(design.at, at), design.newest && "newest"].filter(Boolean).join(" · ")}</span></figcaption>
    {shots.map(shot => <a key={shot.file} href={taskLink(taskKey, shot.file)}><img src={pages + shot.file} alt={controlsShown(shot.caption ?? `Picture of ${design.label}`)} loading="lazy" />{every && shot.caption && <span className="muted">{controlsShown(shot.caption)}</span>}</a>)}
    {!shots.length && (design.prototype ? <iframe src={pages + design.prototype} sandbox={SANDBOX.script} referrerPolicy="no-referrer" loading="lazy" title={`Prototype of ${controlsShown(design.label)}`} /> : <p className="muted">It has no picture.</p>)}
    {design.text.map((line, i) => <p key={i} className="muted">{inWords(line)}</p>)}
    {design.notes && <a className="lnk" href={taskLink(taskKey, design.notes)}>Read its notes</a>}
  </figure>;
}

export function DesignPanel({ open, up, card, facts, all, archived, side, children }) {
  const { task: key } = opened(open), { data: detail, problem } = useAnswer(pathOf("task", key), all.at), [chosen, choose] = useState(null), name = `Design of ${card?.task.name ?? "this task"}`;
  const designs = detail?.files.designs ?? [], plain = designs.filter(design => !design.arena), one = designs.find(design => design.name === chosen);
  const shown = one ? [one] : plain.length ? plain.slice(0, 2).reverse() : designs, [first] = one ? shown : plain.length ? plain.filter(design => design.newest) : designs;
  const asked = facts.asking.find(({ need, about }) => about === key && isDesign(need));
  return <Frame open={open} up={up} side={side} name={name}>
    {!detail ? problem ? <p className="muted" role="alert">The board cannot read this design now.</p> : <div className="vers"><i className="sk" /><i className="sk" /></div>
      : !designs.length ? <p className="muted">This task has no design yet.</p> : <>
        <div className="vers-top">
          {designs.length > 1 && <div className="pills" role="group" aria-label="Versions"><button type="button" className="pillopt" aria-pressed={!one} onClick={() => choose(null)}>Side by side</button>{designs.map(design => <button type="button" key={design.name} className="pillopt" aria-pressed={design === one} onClick={() => choose(design.name)}>{controlsShown(design.label)}</button>)}</div>}
          {first?.prototype && <OwnTab href={pagesPath(key) + first.prototype}>Open the prototype</OwnTab>}
        </div>
        {shown.some(design => !design.shots.length && design.prototype) && <p className="muted">{SCRIPT_PAGE_NOTE}</p>}
        <div className={shown.length > 1 ? "vers" : "vers one"}>{shown.map(design => <Version key={design.name} design={design} taskKey={key} every={!!one || designs.length === 1} at={detail.at} />)}</div>
        <OwnTab href={readLink(key, (one ?? designs[0]).arena ? "arena" : "design")} />
      </>}
    {children ?? <>
      {asked && <AskInPanel key={asked.need.key} item={asked} at={all.at} archived={archived} />}
      {all.answered.filter(item => item.task?.key === key).map(item => <SentLine key={item.key} item={item} all={all} />)}
    </>}
  </Frame>;
}
