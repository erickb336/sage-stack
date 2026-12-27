import { useEffect, useRef, useState } from "react";
import { CopyButton } from "./actions.jsx";
import { Icon } from "./icons.jsx";
import { neighbours } from "./keys.jsx";
import { controlsShown, inWords } from "./task.jsx";
import { plainWords, problemWords } from "../../sage-core/state-words.mjs";

export const Section = ({ label, children }) => <section><h3 className="lab">{label}</h3>{children}</section>;
export const Skeleton = ({ label }) => <Section label={label}><span className="sr" role="status">Reading…</span><i className="sk" /><i className="sk" /></Section>;

const listed = text => plainWords(text).split(/\n(?=\s*(?:[-*+]|\d+[.)]) )|\n\s*\n/).filter(item => item.trim()).map(item => item.replace(/^\s*[-*+] /, ""));
export const Text = ({ text }) => listed(text).map((line, i) => <p key={i}>{inWords(line)}</p>);

export function Problems({ problems, clock, label }) {
  return problems.map(item => ({ ...item, ...problemWords(item, { clock }) })).map(problem => <div className="askbox bad" key={problem.run?.id ?? problem.need?.key ?? problem.kind}>
    {label && <h3 className="lab">{label}</h3>}
    <p className="askq">{inWords(problem.say)}</p>
    {problem.more && <p className="muted">{inWords(problem.more)}</p>}
    {problem.next && <p><b>{problem.next}</b></p>}
    {problem.copy && <CopyButton text={problem.copy} className="b">Copy a request for the chief</CopyButton>}
  </div>);
}

export function backToPlace(box) {
  const { scroll = 0, focus, nth } = history.state?.panel ?? {}, link = focus && [...document.querySelectorAll("a[href]")].filter(link => link.getAttribute("href") === focus)[nth];
  if (!box.contains(link ?? null)) return false;
  link.closest("details")?.setAttribute("open", "");
  link.focus({ preventScroll: true });
  box.scrollTop = scroll;
  return true;
}

export function Frame({ open, crumb, up, name, note, side, children }) {
  const heading = useRef(null), top = useRef(null), stepped = useRef(false), [[previous, next], setNeighbours] = useState([]);
  useEffect(() => {
    const box = top.current.closest("dialog");
    if (!backToPlace(box)) { box.scrollTop = 0; if (!stepped.current) heading.current.focus(); }
    stepped.current = false;
  }, [open]);
  useEffect(() => { const found = neighbours(open); if (found[0] !== previous || found[1] !== next) setNeighbours(found); });
  const step = (key, label, icon) => <button type="button" className="icb" aria-label={label} disabled={!key} onClick={() => { stepped.current = true; side.swap(key); }}><Icon name={icon} /></button>;
  return <>
    <div className="panel-top" ref={top}>{up ? <button type="button" className="b up" onClick={up.go}><span>‹ {controlsShown(up.name)}</span></button> : <p className="side-of">{crumb}</p>}<span className="sr" role="status">{controlsShown(name)}</span><span className="side-steps">{(previous || next) && <>{step(previous, "Previous task", "up")}{step(next, "Next task", "down")}</>}<button type="button" className="icb" aria-label="Close" onClick={side.close}><Icon name="close" /></button></span></div>
    <div className="panel-in side" key={open}><h2 id="side-h" ref={heading} tabIndex={-1}>{controlsShown(name)}</h2>{note}{children}</div>
  </>;
}
