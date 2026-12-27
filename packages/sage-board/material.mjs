import { headingId, pageFile, pageTaskFolder, pageType } from "../sage-core/index.mjs";
import { listPages } from "./pages.mjs";
import { designsOf, pageBlockFile } from "./reader.mjs";

export const MAX = 8;
const RUN = /^R[1-9]\d*$/, TASK = /^T[1-9]\d*$/;
const ASKERS = ["designer", "pe", "investigate"];
const PICTURE = /\.(?:png|jpe?g|gif|webp|svg)$/i;
const time = at => Date.parse(at) || 0;
const kindOf = file => /\.md$/.test(file) ? "page" : /\.html$/.test(file) ? "prototype" : PICTURE.test(file) ? "picture" : "file";

const arenaTitle = designs => {
  const count = designs.filter(design => design.name !== designs.find(({ label }) => label === "Final")?.name).length;
  return `Arena · ${count} ${count === 1 ? "candidate" : "candidates"}${count < designs.length ? " and the final" : ""}`;
};

function fileItem(owner, logbook, file, extra) {
  if (!pageType(file)) return null;
  const folder = pageTaskFolder(logbook, owner.id), gone = !folder || !pageFile(folder, file);
  return { task: owner.id, file, kind: kindOf(file), title: file.split("/").at(-1), ...extra, ...(gone && { gone: true }) };
}

export function gateMaterial({ model, task, gate, message }) {
  const logbook = task.project.slice(task.project.indexOf("/") + 1), items = [], seen = new Set();
  const add = item => {
    const id = item && `${item.task}/${item.file ?? item.kind}`;
    if (id && !seen.has(id)) { seen.add(id); items.push({ id, ...item }); }
  };
  const blocks = [], walk = list => (Array.isArray(list) ? list : []).forEach(block => block?.t === "section" ? walk(block.body) : block?.t === "page" && blocks.push(block));
  walk(message?.blocks);
  for (const named of blocks) {
    const id = named.task ?? task.id, block = { ...named, file: pageBlockFile(named, logbook, id) };
    if (!block.file || !pageType(block.file)) continue;
    const owner = TASK.test(id) && model.tasks.find(item => item.project === task.project && item.id === id);
    const answer = typeof block.answer === "string" ? block.answer : undefined, part = typeof block.part === "string" && /\.md$/.test(block.file) ? block.part : undefined;
    const title = typeof block.title === "string" && block.title.trim() ? block.title.trim() : block.file;
    add(owner ? { ...fileItem(owner, logbook, block.file, { group: "named", answer, ...(part && { at: headingId(part) }) }), title }
      : { task: id, file: block.file, group: "named", kind: "page", unknown: true, title });
  }
  const folder = pageTaskFolder(logbook, task.id), designs = designsOf(folder), versions = designs.filter(version => !version.arena);
  if (designs.length) {
    const [newest] = versions.length ? versions.filter(version => version.newest) : designs;
    add({ task: task.id, group: "task", kind: "design", title: versions.length ? `Design · ${versions.length} ${versions.length === 1 ? "version" : "versions"}` : arenaTitle(designs) });
    if (newest.prototype) add({ ...fileItem(task, logbook, newest.prototype, { group: "task" }), title: `${newest.label} prototype` });
  }
  const pages = folder ? listPages(folder).pages.filter(page => /\.md$/.test(page.name) && !page.name.startsWith("designs/")) : [];
  for (const page of pages.sort((a, b) => b.at - a.at || a.name.localeCompare(b.name))) add(fileItem(task, logbook, page.name, { group: "task" }));
  const run = gate.run ? RUN.test(gate.run) && task.runs.find(run => run.id === gate.run) : [...task.runs].filter(item => ASKERS.includes(item.role) && RUN.test(item.id)).sort((a, b) => time(b.started) - time(a.started))[0];
  if (run) for (const kind of ["report", "brief"]) {
    add({ task: task.id, file: `${kind}/${run.id}`, group: "run", kind, title: `${kind === "report" ? "Report" : "Brief"} of ${run.id}` });
  }
  const shown = item => !item.gone && !item.unknown, asking = items.filter(item => item.group === "run"), present = items.filter(item => item.group !== "run" && shown(item)), kept = new Set(present.slice(0, MAX - asking.length));
  return { items: [...items.filter(item => item.group !== "run" && (kept.has(item) || !shown(item))), ...asking], more: present.length - kept.size };
}
