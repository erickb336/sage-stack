const q = encodeURIComponent;
export const nowLink = project => `#now${project ? `?p=${q(project)}` : ""}`;
export const questionLink = key => `#question?key=${q(key)}`;
export const runLink = (task, run) => `#run?key=${q(task)}&run=${q(run)}`;
export const taskLink = (key, tab) => `#task?key=${q(key)}${tab && tab !== "about" ? `&tab=${tab}` : ""}`;
export const milestoneLink = key => `#milestone?key=${q(key)}`;
export const looseLink = project => `#milestone?project=${q(project)}`;

const ADDRESSES = {
  now: { bar: "now", list: "p" },
  needs: { bar: "needs", list: "p" },
  question: { bar: "needs" },
  tasks: { bar: "work", list: "project", to: params => params.get("task") && taskLink(params.get("task")) },
  "pull-requests": { bar: "work", list: "project" },
  milestone: { bar: "work" },
  task: { bar: "work" },
  run: { bar: "work" },
  agents: { bar: "agents", list: "project" },
  stats: { bar: "results", list: "project", to: params => params.get("show") && `#stats?project=${q(params.get("show"))}` },
  "": { to: params => nowLink(params.get("project")) },
  overview: { to: params => nowLink(params.get("project")) },
  project: { to: params => nowLink(params.get("key")) },
};
export const BAR = [["now", "Now", "now"], ["needs", "Needs you", "needs"], ["work", "Work", "tasks"], ["agents", "Agents", "agents"], ["results", "Results", "stats"]];
export const listLink = (path, project) => `#${path}${project ? `?${ADDRESSES[path].list}=${q(project)}` : ""}`;

function read(hash) {
  const [path, query = ""] = hash.replace(/^#\/?/, "").split("?");
  return path.includes("=") ? ["", new URLSearchParams(path)] : [Object.hasOwn(ADDRESSES, path) ? path : "", new URLSearchParams(query)];
}
export const movedTo = hash => { const [path, params] = read(hash); return ADDRESSES[path].to?.(params) || null; };
export function pageOf(hash) {
  const [path, params] = read(movedTo(hash) ?? hash), { bar, list } = ADDRESSES[path];
  return { path, params, bar, name: BAR.find(([id]) => id === bar)[1], list: !!list, project: list ? params.get(list) : null };
}
