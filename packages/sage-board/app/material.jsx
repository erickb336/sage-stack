import { useEffect, useRef, useState } from "react";
import { DESIGN, opened, pageOf, placeOfItem, taskLink } from "./address.js";
import { SentLine, useNeedsLink } from "./answers.jsx";
import { Frame, backToPlace } from "./frame.jsx";
import { AskInPanel } from "./gate.jsx";
import { Icon } from "./icons.jsx";
import { inWords, readLink } from "./task.jsx";
import { clock } from "./time.js";
import { pathOf, useAnswer } from "./use-model.js";
import { fileKind } from "../../sage-core/board-page.mjs";
import { SCRIPT_PAGE_NOTE, agentWord, isDesign, reportName } from "../../sage-core/state-words.mjs";

const SANDBOX = { __proto__: null, reader: "allow-same-origin allow-popups allow-popups-to-escape-sandbox", prototype: "allow-scripts" };
const OWN = /^(brief|report)\/(R[1-9]\d*)$/, SAFE = /^(?!.*\.\.)[\w./-]+$/, IN_READER = /^\/read\/[^/]+\/page\/(.+)$/;
const OWN_NAMES = { brief: role => `What the ${role} was asked`, report: () => "Report" };
const pagesPath = (key = "") => { const [, book, task] = key.split("/"); return `/pages/${book}/${task}/`; };

function shapeOf(key, thing) {
  const [file, at] = thing.split("#"), [, kind, run] = OWN.exec(file) ?? [], pages = pagesPath(key) + file;
  if (!SAFE.test(file)) return null;
  const reader = kind ? readLink(key, kind, run) : fileKind(file) === "page" && readLink(key, "page", file);
  return { file, at, kind, run, src: reader ? `${reader}?in=board` : pages, open: reader && at ? `${reader}#${at}` : reader || pages, frame: reader ? "reader" : fileKind(file) };
}

export const designOf = ({ material: { items } }) => ["design", "prototype", "picture"].map(kind => items.find(item => item.kind === kind)).find(Boolean) ?? null;

const fileOf = open => { const { task, thing } = opened(open), [file] = thing?.split("#") ?? []; return file && `${task}/${file.startsWith("designs/") ? DESIGN : file}`; };
export const isMaterial = (gate, open) => gate.material.items.some(item => fileOf(placeOfItem(gate, item)) === fileOf(open));

export const FileLine = ({ href, icon = "file", children }) => <li><a className="file" href={href}><Icon name={icon} /><span>{children}</span></a></li>;
export function Material({ gate, q }) {
  const { items, more } = gate.material, link = useNeedsLink();
  return <section className="nc mat" aria-labelledby="mat-h">
    <h2 id="mat-h">To read first</h2>
    <ul>
      {items.map(item => <FileLine key={item.id} href={link({ q, open: placeOfItem(gate, item) })}>{item.title}</FileLine>)}
      {more > 0 && <FileLine href={taskLink(gate.task.key)}>{more} more files</FileLine>}
    </ul>
  </section>;
}

export function Shown({ item, name, version, taskKey, theme, side }) {
  const src = item.frame === "reader" && theme === "light" ? `${item.src}&theme=light` : item.src, size = useRef(null);
  useEffect(() => () => size.current?.disconnect(), []);
  const loaded = ({ target: frame }) => {
    const doc = item.frame === "reader" && frame.contentDocument, box = frame.closest("dialog");
    if (!doc) return;
    const fit = () => { frame.style.height = `${Math.ceil(doc.body.getBoundingClientRect().height)}px`; }, show = id => { const part = doc.getElementById(id); if (part) box.scrollTop += frame.getBoundingClientRect().top + part.getBoundingClientRect().top - box.firstElementChild.getBoundingClientRect().bottom - 8; };
    size.current?.disconnect();
    (size.current = new ResizeObserver(fit)).observe(doc.body);
    fit();
    if (!backToPlace(box) && item.at) show(item.at);
    doc.addEventListener("click", click => {
      const link = click.target.closest?.("a[href]"), url = link && new URL(link.href);
      if (!url || url.origin !== location.origin) return;
      const { q, open } = url.pathname === "/app/" ? pageOf(url.hash) : {}, pages = pagesPath(taskKey), file = IN_READER.exec(url.pathname)?.[1] ?? (url.pathname.startsWith(pages) && url.pathname.slice(pages.length));
      if (link.getAttribute("href").startsWith("#")) show(url.hash.slice(1));
      else if (q) q === pageOf(location.hash).q ? side.close() : location.hash = url.hash;
      else if (open || file) side.open(open ?? `${taskKey}/${decodeURIComponent(file)}${url.hash}`);
      else return;
      click.preventDefault();
    }, true);
    doc.addEventListener("keydown", ({ key }) => { if (key === "Escape") side.close(); });
  };
  return item.frame === "picture" ? <img src={src} alt={name} />
    : item.frame === "pdf" ? <p className="muted">The board does not show a PDF inside the page. Open it in its own tab.</p>
    : <iframe key={`${src} ${version}`} className={item.frame === "reader" ? "whole" : undefined} src={src} sandbox={SANDBOX[item.frame] ?? ""} referrerPolicy="no-referrer" title={name} onLoad={loaded} />;
}
const OwnTab = ({ href, children = "Open in its own tab" }) => <a className="lnk" href={href} target="_blank" rel="noopener noreferrer">{children} ↗</a>;

function madeBy(item, detail, run, page) {
  const at = clock(run ? item.kind === "report" ? run.ended : run.started : page?.at, detail.at);
  return run ? `${detail.name} · ${at} · ${item.kind === "report" ? "by" : "for"} the ${agentWord(run.role)}` : `${detail.name} · ${at}`;
}

export function FilePanel({ open, up, at, theme, side, children }) {
  const { task: key, thing } = opened(open), item = shapeOf(key, thing), { data: detail } = useAnswer(pathOf("task", key), at);
  const recorded = detail?.files.recorded.find(page => page.file === item?.file), design = item && detail?.files.designs.find(design => [design.prototype, design.notes].includes(item.file)), run = item?.run && detail?.runs.find(run => run.id === item.run), page = detail?.files.pages?.find(page => page.name === item?.file);
  const here = item && (!detail || (item.kind ? run : detail.files.more || page)), name = !here ? "This file is not on the board" : (item.kind ? run && item.kind === "report" ? reportName(run.role) : OWN_NAMES[item.kind](agentWord(run?.role ?? "agent")) : design ? `${design.label} ${design.notes === item.file ? "notes" : "prototype"}` : page?.title ?? item.file.split("/").at(-1));
  return <Frame open={open} up={up} side={side} name={name} note={here && <p className="muted">{detail ? madeBy(item, detail, run, page) : " "}</p>}>
    {here ? <>
      {recorded?.state === "changed" && <p className="am">It changed after the chief recorded it at {clock(recorded.at, detail.at)}. You see the new page.</p>}
      {item.frame === "prototype" && <p className="muted">{SCRIPT_PAGE_NOTE}</p>}
      <Shown item={item} name={name} version={page?.at ?? run?.ended} taskKey={key} theme={theme} side={side} />
      <OwnTab href={item.open} />
    </> : <p className="muted">The file is gone, or it moved.{recorded && ` The chief recorded it at ${clock(recorded.at, detail.at)}.`}</p>}
    {children}
  </Frame>;
}

function Version({ design, taskKey, every, at }) {
  const pages = pagesPath(taskKey), shots = every ? design.shots : design.shots.slice(0, 1);
  return <figure className="ver">
    <figcaption><b>{design.label}</b> <span className="muted">{[design.at && clock(design.at, at), design.newest && "newest"].filter(Boolean).join(" · ")}</span></figcaption>
    {shots.map(shot => <a key={shot.file} href={taskLink(taskKey, shot.file)}><img src={pages + shot.file} alt={shot.caption ?? `Picture of ${design.label}`} loading="lazy" />{every && shot.caption && <span className="muted">{shot.caption}</span>}</a>)}
    {!shots.length && (design.prototype ? <iframe src={pages + design.prototype} sandbox={SANDBOX.prototype} referrerPolicy="no-referrer" loading="lazy" title={`Prototype of ${design.label}`} /> : <p className="muted">It has no picture.</p>)}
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
          {designs.length > 1 && <div className="pills" role="group" aria-label="Versions"><button type="button" className="pillopt" aria-pressed={!one} onClick={() => choose(null)}>Side by side</button>{designs.map(design => <button type="button" key={design.name} className="pillopt" aria-pressed={design === one} onClick={() => choose(design.name)}>{design.label}</button>)}</div>}
          {first?.prototype && <OwnTab href={pagesPath(key) + first.prototype}>Open the prototype</OwnTab>}
        </div>
        {shown.some(design => !design.shots.length && design.prototype) && <p className="muted">{SCRIPT_PAGE_NOTE}</p>}
        <div className={shown.length > 1 ? "vers" : "vers one"}>{shown.map(design => <Version key={design.name} design={design} taskKey={key} every={!!one || designs.length === 1} at={detail.at} />)}</div>
        <OwnTab href={readLink(key, (one ?? designs[0]).arena ? "arena" : "design")} />
      </>}
    {children ?? <>
      {asked && <AskInPanel key={asked.need.key} item={asked} all={all} archived={archived} />}
      {all.answered.filter(item => item.task?.key === key).map(item => <SentLine key={item.key} item={item} all={all} />)}
    </>}
  </Frame>;
}
