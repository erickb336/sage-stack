import { listLink } from "./address.js";
import { openPanel } from "./panel.js";
import { controlsShown } from "./task.jsx";
import { plural } from "./time.js";
import { PROJECT } from "./use-model.js";

export const projectNamed = (projects, name) => !PROJECT.test(name ?? "") ? null
  : projects.find(project => project.key === name) ?? projects.find(project => project.books.some(book => book.endsWith(`/${name}`))) ?? null;
export const projectOfKey = (projects, key) => projects.find(project => project.books.includes(String(key ?? "").slice(0, String(key ?? "").lastIndexOf("/")))) ?? null;

const MOST = 4, FIRST = 3;
function shownPills(projects, chosen) {
  const ordered = [...projects].sort((a, b) => (b.questions > 0) - (a.questions > 0)), pills = projects.length > MOST ? ordered.slice(0, FIRST) : projects;
  return !chosen || pills.some(item => item.key === chosen.key) ? pills : [...pills.slice(0, FIRST - 1), chosen];
}

export function ProjectFilter({ projects, chosen, page: { path, view } }) {
  const pills = shownPills(projects, chosen), more = projects.length - pills.filter(item => projects.includes(item)).length;
  const pill = ({ key = null, name, questions = 0 }) => (
    <a key={key} className="pillopt" href={listLink(path, key, view)} aria-current={(chosen?.key ?? null) === key ? "true" : undefined} data-project={key ?? "all"}>
      {questions > 0 && <i className="amdot" aria-hidden="true" />}{controlsShown(name)}{questions > 0 && <span className="sr">, needs you</span>}
    </a>
  );
  return (
    <div className="pills scope" role="group" aria-label="Project">
      {pill({ name: "All" })}{pills.map(pill)}
      {more > 0 && <button type="button" className="pillopt" onClick={() => openPanel("projects")}>+{more} more</button>}
      <button type="button" className="onebtn" aria-label="Choose a project" onClick={() => openPanel("projects")}>{chosen ? controlsShown(chosen.name) : plural(projects.length, "project")} ▾</button>
    </div>
  );
}
