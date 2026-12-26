const q = encodeURIComponent;
const hashOf = (path, params) => { const text = Object.entries(params).filter(([, value]) => value).map(([name, value]) => `${name}=${q(value)}`).join("&"); return `#${path}${text ? `?${text}` : ""}`; };
export const nowLink = project => hashOf("now", { p: project });
export const needsLink = ({ project, q, open } = {}) => hashOf("needs", { p: project, q, open });
export const workLink = ({ view, project, open } = {}) => hashOf("work", { view, p: project, open });
// open=<task key> | <task key>/R<n> | <task key>/design | <task key>/brief/R<n> | <task key>/report/R<n> | <task key>/<file of its pages folder>[#part] | m.<milestone key> | r.<project key>/<release>
const MILESTONE = "m.", RELEASE = "r.", IN_TASK = /^(.+?\/T[1-9]\d*)(?:\/(.+))?$/;
export const DESIGN = "design";
export const taskLink = (key, thing) => workLink({ open: thing ? `${key}/${thing}` : key }), runLink = taskLink;
export const milestoneLink = key => workLink({ open: MILESTONE + key });
export const releaseLink = key => workLink({ open: RELEASE + key });
export function opened(open) {
  if (open.startsWith(MILESTONE)) return { milestone: open.slice(MILESTONE.length) };
  if (open.startsWith(RELEASE)) return { release: open.slice(RELEASE.length) };
  const [, task = open, thing = null] = IN_TASK.exec(open) ?? [];
  return { task, thing, run: /^R[1-9]\d*$/.test(thing) ? thing : null };
}
export const isWide = open => opened(open).thing === DESIGN;
const VIEWS = ["list", "time", "week", "order"];
const ofQuestion = (q, file) => q && file && file !== DESIGN ? `${q.slice(0, q.lastIndexOf("/"))}/${file.replace(/\/arena$/, `/${DESIGN}`)}` : q && file;

const ADDRESSES = {
  now: { bar: "now", list: "p" },
  needs: { bar: "needs", list: "p", to: params => params.get("file") && needsLink({ project: params.get("p"), q: params.get("q"), open: ofQuestion(params.get("q"), params.get("file")) }) },
  question: { to: params => needsLink({ q: params.get("key"), open: ofQuestion(params.get("key"), params.get("open")) }) },
  work: { bar: "work", list: "p" },
  task: { to: params => taskLink(params.get("key")) },
  run: { to: params => taskLink(params.get("key"), params.get("run")) },
  agents: { bar: "agents", list: "project" },
  stats: { bar: "results", list: "project", to: params => params.get("show") && listLink("stats", params.get("show")) },
  "": { to: params => nowLink(params.get("project")) },
  overview: { to: params => nowLink(params.get("project")) },
  project: { to: params => nowLink(params.get("key")) },
  tasks: { to: params => {
    const project = params.get("project"), task = params.get("task"), milestone = params.get("milestone");
    return params.get("since") ? listLink("stats", project) : workLink({ view: "list", project, open: task ?? (milestone && MILESTONE + milestone) });
  } },
  "pull-requests": { to: params => workLink({ view: "list", project: params.get("project") }) },
  milestone: { to: params => params.get("key") ? milestoneLink(params.get("key")) : workLink({ view: "list", project: params.get("project") }) },
};
export const BAR = [["now", "Now", "now"], ["needs", "Needs you", "needs"], ["work", "Work", "work"], ["agents", "Agents", "agents"], ["results", "Results", "stats"]];
export const listLink = (path, project, view) => hashOf(path, { view, [ADDRESSES[path].list]: project });

function read(hash) {
  const [path, query = ""] = hash.replace(/^#\/?/, "").split("?");
  return path.includes("=") ? ["", new URLSearchParams(path)] : [Object.hasOwn(ADDRESSES, path) ? path : "", new URLSearchParams(query)];
}
export const movedTo = hash => { const [path, params] = read(hash); return ADDRESSES[path].to?.(params) || null; };
export function pageOf(hash) {
  const [path, params] = read(movedTo(hash) ?? hash), { bar, list } = ADDRESSES[path];
  return { path, params, bar, name: BAR.find(([id]) => id === bar)[1], project: params.get(list), view: VIEWS.find(view => view === params.get("view")), q: params.get("q"), open: params.get("open") };
}
export function withOpen(hash, open) {
  const { path, project, view, q } = pageOf(hash);
  return hashOf(path, { view, [ADDRESSES[path].list]: project, q, open });
}
