const q = encodeURIComponent;
const hashOf = (path, params) => { const text = Object.entries(params).filter(([, value]) => value).map(([name, value]) => `${name}=${q(value)}`).join("&"); return `#${path}${text ? `?${text}` : ""}`; };
export const nowLink = project => hashOf("now", { p: project });
export const questionLink = (key, open) => hashOf("question", { key, open });
export const runLink = (task, run) => hashOf("run", { key: task, run });
export const workLink = ({ view, project, open } = {}) => hashOf("work", { view, p: project, open });
const MILESTONE = "m.";
export const taskLink = key => workLink({ open: key });
export const milestoneLink = key => workLink({ open: MILESTONE + key });
export const openedMilestone = open => open.startsWith(MILESTONE) ? open.slice(MILESTONE.length) : null;
const VIEWS = ["list", "time", "week", "order"];
export const FILE_TABS = ["artifacts", "log"];
export const filesLink = (key, tab = FILE_TABS[0]) => hashOf("task", { key, tab });

const ADDRESSES = {
  now: { bar: "now", list: "p" },
  needs: { bar: "needs", list: "p" },
  question: { bar: "needs" },
  work: { bar: "work", list: "p" },
  task: { bar: "work", to: params => FILE_TABS.includes(params.get("tab")) ? null : taskLink(params.get("key")) },
  run: { bar: "work" },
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
  return { path, params, bar, name: BAR.find(([id]) => id === bar)[1], list: !!list, project: list ? params.get(list) : null, view: VIEWS.find(view => view === params.get("view")), open: list ? params.get("open") : null };
}
export function withOpen(hash, open) {
  const { path, project, view } = pageOf(hash);
  return `${listLink(path, project, view)}${open ? `${project || view ? "&" : "?"}open=${q(open)}` : ""}`;
}
