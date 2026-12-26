import { milestoneLink, nowLink, taskLink } from "./address.js";
import { controlsShown } from "./task.jsx";

const LAST = { question: () => "Question", run: params => params.get("run") || "Run", task: () => "Files and history" };
export function crumbParts(all, { path, params, project: chosen }) {
  const key = params.get("key"), task = all.tasks.find(row => row.key === key), need = path === "question" ? all.needs.find(item => item.key === key) : null, milestone = task?.milestone;
  const project = all.projects.find(item => item.key === (task ?? need)?.project);
  return [["Now", nowLink(chosen)], project && [project.name, nowLink(project.key)], milestone && [milestone.name, milestoneLink(milestone.key)], task && [task.name, taskLink(task.key)], [LAST[path](params)]].filter(Boolean);
}

export const Crumb = ({ parts }) => (
  <nav className="crumb" aria-label="Where you are">{parts.map(([name, href], i) => href ? <span key={i}><a href={href}>{controlsShown(name)}</a><span aria-hidden="true"> ›</span></span> : <b key={i} aria-current="page">{controlsShown(name)}</b>)}</nav>
);
