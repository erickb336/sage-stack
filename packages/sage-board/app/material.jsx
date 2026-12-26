import { useState } from "react";
import { filesLink, milestoneLink, needsLink, taskLink } from "./address.js";
import { Ask } from "./answers.jsx";
import { Dialog } from "./dialog.jsx";
import { Icon } from "./icons.jsx";
import { controlsShown } from "./task.jsx";
import { SCRIPT_PAGE_NOTE } from "../../sage-core/state-words.mjs";

const SANDBOX = { reader: "allow-same-origin allow-popups allow-popups-to-escape-sandbox", script: "allow-scripts", plain: "" };
const DESIGNS = ["design", "prototype", "arena", "picture"];
const pagesPath = gate => `/pages/${gate.logbook.slice(gate.logbook.indexOf("/") + 1)}/${gate.task.id}/`;
export const designOf = ({ material: { items } }) => DESIGNS.map(kind => items.find(item => item.kind === kind && item.src && !item.gone)).find(Boolean) ?? null;
function fileOf(gate, id) {
  if (id === "design") return designOf(gate);
  const found = gate.material.items.find(item => item.id === id);
  if (found || !id.startsWith(`${gate.task.id}/`)) return found ?? null;
  const file = id.slice(gate.task.id.length + 1), src = pagesPath(gate) + file;
  return /^[\w./-]+\.html$/.test(file) && !file.includes("..") ? { file, frame: "script", title: file.split("/").at(-1), src, open: src } : null;
}

const Line = ({ href, icon, children }) => <li><a className="file" href={href}><Icon name={icon} /><span>{children}</span></a></li>;
export function Material({ gate, q, about, isTask, subject, project, children }) {
  const { items = [], more = 0 } = gate?.material ?? {};
  return <section className="nc mat" aria-labelledby="mat-h">
    <h2 id="mat-h">{children}</h2>
    <ul>
      {items.map(item => item.src && !item.gone ? <Line key={item.id} href={needsLink({ project, q, file: item.id })} icon="file">{controlsShown(item.title)}</Line>
        : <li key={item.id} className="file muted"><Icon name="file" /><span>{controlsShown(item.title)}, {item.gone ? "the file is gone" : "not on this board"}</span></li>)}
      {more > 0 && <Line href={filesLink(gate.task.key)} icon="file">{more} more files</Line>}
      {about && <Line href={isTask ? taskLink(about) : milestoneLink(about)} icon="work">The {isTask ? "task" : "milestone"}: {subject}</Line>}
    </ul>
  </section>;
}

function Frame({ item, gate, project, theme, side, setTitle }) {
  const src = item.frame === "reader" && theme === "light" ? `${item.src}&theme=light` : item.src;
  const loaded = event => {
    const doc = event.target.contentDocument;
    if (!doc) return;
    const at = doc.location.pathname + doc.location.search, part = item.at && doc.getElementById(item.at), first = at === src.split("#")[0];
    setTitle(first ? null : doc.querySelector("h1")?.textContent || doc.title || null);
    if (first && part) doc.scrollingElement.scrollTop += part.getBoundingClientRect().top - 8;
    doc.addEventListener("click", click => {
      const link = click.target.closest?.("a[href]"), url = link && new URL(link.getAttribute("href"), doc.location.href);
      if (!url || url.origin !== location.origin) return;
      const own = url.pathname.startsWith(pagesPath(gate)) && url.pathname.endsWith(".html");
      if (url.pathname === "/app/" && new URLSearchParams(url.hash.split("?")[1]).get("q") === gate.key) { click.preventDefault(); side.close(); }
      else if (own) { click.preventDefault(); side.over(needsLink({ project, q: gate.key, file: `${gate.task.id}/${decodeURIComponent(url.pathname.slice(pagesPath(gate).length))}` })); }
    }, true);
  };
  return item.frame === "picture" ? <img src={src} alt={item.title} />
    : /\.pdf$/i.test(item.file) ? <p className="muted">The board does not show a PDF inside the page. Open it in its own tab.</p>
    : <iframe key={src} src={src} sandbox={SANDBOX[item.frame]} referrerPolicy="no-referrer" title={item.title} onLoad={loaded} />;
}

export function FilePanel({ file, gate, question, need, archived, full, project, theme, side }) {
  const item = fileOf(gate, file), [title, setTitle] = useState(null), shown = item?.src && !item.gone;
  return <Dialog look="wide" label="file-h" home="#ask" onClose={side.close}>
    <div className="panel-top"><button type="button" className="b" onClick={side.close}>‹ The question</button><button type="button" className="icb" aria-label="Close" onClick={side.close}><Icon name="close" /></button></div>
    <div className="panel-in">
      <h2 id="file-h">{controlsShown(title ?? item?.title ?? "This file is not on the board")}</h2>
      {shown ? <>
        {item.frame === "script" && <p className="muted">{SCRIPT_PAGE_NOTE}</p>}
        <Frame item={item} gate={gate} project={project} theme={theme} side={side} setTitle={setTitle} />
        <a className="lnk" href={item.open} target="_blank" rel="noopener noreferrer">Open in its own tab ↗</a>
      </> : <p className="muted">The file is gone, or it moved.</p>}
      {need && <div className="askbox" data-nav><p className="askq">{question}</p><Ask need={need} project={project} archived={archived} full={full} /></div>}
    </div>
  </Dialog>;
}
