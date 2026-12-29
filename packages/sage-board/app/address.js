const q = encodeURIComponent;
const hashOf = (path, params) => { const text = Object.entries(params).filter(([, value]) => value).map(([name, value]) => `${name}=${q(value)}`).join("&"); return `#${path}${text ? `?${text}` : ""}`; };
export const nowLink = project => hashOf("now", { p: project });
export const needsLink = ({ project, q, open } = {}) => hashOf("needs", { p: project, q, open });
export const workLink = ({ view, project, q, open } = {}) => hashOf("work", { view, p: project, q, open });
const MILESTONE = "m.", RELEASE = "r.", GUIDE = "g.", START = "s.", GUIDES = "guides", IN_TASK = /^(.+?\/T[1-9]\d*)(?:\/(.+))?$/;
export const DESIGN = "design", AGENTS = "agents";
export const taskLink = (key, thing) => workLink({ open: thing ? `${key}/${thing}` : key });
export const milestoneLink = key => workLink({ open: MILESTONE + key });
export const releaseLink = key => workLink({ open: RELEASE + key });
const besideGuides = open => hashOf("agents", { view: GUIDES, open });
export const guideLink = (name, act) => besideGuides(GUIDE + name + (act ? `.${act}` : ""));
export const startLink = role => besideGuides(START + role);
export const isGuide = open => open.startsWith(GUIDE) || open.startsWith(START);
export const linkTo = open => isGuide(open) ? besideGuides(open) : workLink({ open });
export function opened(open) {
  if (open.startsWith(START)) return { start: open.slice(START.length) };
  if (open.startsWith(GUIDE)) { const [, name, act] = /^g\.(.*?)(?:\.(update|remove))?$/s.exec(open); return { guide: name, act }; }
  if (open.startsWith(MILESTONE)) return { milestone: open.slice(MILESTONE.length) };
  if (open.startsWith(RELEASE)) return { release: open.slice(RELEASE.length) };
  const [, task = open, thing = null] = IN_TASK.exec(open) ?? [];
  return { task, thing, run: /^R[1-9]\d*$/.test(thing) ? thing : null };
}
export const placeOfItem = ({ logbook }, item) => `${logbook}/${item.task}/${item.file ?? DESIGN}${item.at ? `#${item.at}` : ""}`;
export const isWide = open => opened(open).thing === DESIGN;
const VIEWS = { work: ["list", "time", "week", "order"], agents: [GUIDES] };
const ofQuestion = (q, file) => q && file && file !== DESIGN ? `${q.slice(0, q.lastIndexOf("/"))}/${file.replace(/\/arena$/, `/${DESIGN}`)}` : q && file;

const ADDRESSES = {
  now: {},
  needs: { to: params => params.get("file") && needsLink({ project: params.get("p"), q: params.get("q"), open: ofQuestion(params.get("q"), params.get("file")) }) },
  question: { to: params => needsLink({ q: params.get("key"), open: ofQuestion(params.get("key"), params.get("open")) }) },
  work: {},
  task: { to: params => taskLink(params.get("key")) },
  run: { to: params => taskLink(params.get("key"), params.get("run")) },
  agents: { to: params => params.get("project") && listLink("agents", params.get("project")) },
  results: {},
  stats: { to: params => listLink("results", params.get("show") ?? params.get("project")) },
  "": { to: params => nowLink(params.get("project")) },
  overview: { to: params => nowLink(params.get("project")) },
  project: { to: params => nowLink(params.get("key")) },
  tasks: { to: params => {
    const project = params.get("project"), task = params.get("task"), milestone = params.get("milestone");
    return params.get("since") ? listLink("results", project) : workLink({ view: "list", project, open: task ?? (milestone && MILESTONE + milestone) });
  } },
  "pull-requests": { to: params => workLink({ view: "list", project: params.get("project") }) },
  milestone: { to: params => params.get("key") ? milestoneLink(params.get("key")) : workLink({ view: "list", project: params.get("project") }) },
};
export const BAR = [["now", "Now"], ["needs", "Needs you"], ["work", "Work"], ["agents", "Agents"], ["results", "Results"]];
export const listLink = (path, project, view) => hashOf(path, { view, p: project });

function read(hash) {
  const [path, query = ""] = hash.replace(/^#\/?/, "").split("?");
  return path.includes("=") ? ["", new URLSearchParams(path)] : [Object.hasOwn(ADDRESSES, path) ? path : "", new URLSearchParams(query)];
}
export const movedTo = hash => { const [path, params] = read(hash); return ADDRESSES[path].to?.(params) || null; };
export function pageOf(hash) {
  const [path, params] = read(movedTo(hash) ?? hash);
  return { path, name: BAR.find(([id]) => id === path)[1], project: params.get("p"), view: VIEWS[path]?.find(view => view === params.get("view")), q: params.get("q"), open: params.get("open") };
}
export function withOpen(hash, open) {
  const { path, project, view, q } = pageOf(hash);
  return hashOf(path, { view, p: project, q, open });
}
