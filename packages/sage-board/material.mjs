import { lstatSync } from "node:fs";
import { join } from "node:path";
import { headingId, pageFile, pageTaskFolder, pageType } from "../sage-core/index.mjs";
import { listPages } from "./pages.mjs";
import { designVersions, pageBlockFile, readerUrl } from "./reader.mjs";

export const MAX = 8;
const RUN = /^R[1-9]\d*$/, TASK = /^T[1-9]\d*$/;
const ASKERS = ["designer", "pe", "investigate"];
const PICTURE = /\.(?:png|jpe?g|gif|webp|svg)$/i;
const time = at => Date.parse(at) || 0;
const modified = (folder, name) => { try { return lstatSync(join(folder, name)).mtimeMs; } catch { return 0; } };

function fileItem(owner, logbook, file, extra) {
  if (!pageType(file)) return null;
  const folder = pageTaskFolder(logbook, owner.id), gone = !folder || !pageFile(folder, file), at = extra.part ? headingId(extra.part) : null;
  const name = file.split("/").at(-1), pages = `/pages/${logbook}/${owner.id}/${file}`;
  const shape = /\.md$/.test(file) ? { kind: "page", frame: "reader", src: readerUrl(owner.key, "page", file, { in: "board" }), open: `${readerUrl(owner.key, "page", file)}${at ? `#${at}` : ""}`, ...(at && { at }) }
    : /\.html$/.test(file) ? { kind: "prototype", frame: "script", src: pages, open: pages }
    : PICTURE.test(file) ? { kind: "picture", frame: "picture", src: pages, open: pages }
    : { kind: "file", frame: "plain", src: pages, open: pages };
  return { task: owner.id, file, title: name, ...shape, ...extra, ...(gone && { gone: true }) };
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
    add(owner ? { ...fileItem(owner, logbook, block.file, { group: "named", answer, part }), title }
      : { task: id, file: block.file, group: "named", kind: "page", frame: null, title });
  }
  const folder = pageTaskFolder(logbook, task.id), all = designVersions(folder), versions = all.filter(version => !version.candidate && !version.final), final = all.filter(version => version.final).at(-1);
  if (versions.length) {
    const today = versions.filter(version => version.today).at(-1) ?? versions.at(-1);
    add({ task: task.id, group: "task", kind: "design", frame: "reader", title: `Design · ${versions.length} ${versions.length === 1 ? "version" : "versions"}`,
      src: readerUrl(task.key, "design", null, { in: "board" }), open: readerUrl(task.key, "design", null) });
    if (today.prototype) add({ ...fileItem(task, logbook, `designs/${today.name}/${today.prototype}`, { group: "task" }), title: `${today.title ?? today.name} prototype` });
  }
  if (final && !versions.length) {
    const candidates = all.filter(version => version.candidate).length;
    add({ task: task.id, group: "task", kind: "arena", frame: "reader", title: `Arena · ${candidates} ${candidates === 1 ? "candidate" : "candidates"} and the final`,
      src: readerUrl(task.key, "arena", null, { in: "board" }), open: readerUrl(task.key, "arena", null) });
    if (final.prototype) add({ ...fileItem(task, logbook, `designs/${final.name}/${final.prototype}`, { group: "task" }), title: `${final.title ?? final.name} prototype` });
  }
  const pages = folder ? listPages(folder).pages.filter(page => /\.md$/.test(page.name) && !page.name.startsWith("designs/")) : [];
  for (const page of pages.map(page => ({ ...page, at: modified(folder, page.name) })).sort((a, b) => b.at - a.at || a.name.localeCompare(b.name))) {
    add(fileItem(task, logbook, page.name, { group: "task" }));
  }
  const run = gate.run ? RUN.test(gate.run) && task.runs.find(run => run.id === gate.run) : [...task.runs].filter(item => ASKERS.includes(item.role) && RUN.test(item.id)).sort((a, b) => time(b.started) - time(a.started))[0];
  if (run) for (const kind of ["report", "brief"]) {
    add({ task: task.id, file: `${kind}/${run.id}`, group: "run", kind, frame: "reader", title: `${kind === "report" ? "Report" : "Brief"} of ${run.id}`,
      src: readerUrl(task.key, kind, run.id, { in: "board" }), open: readerUrl(task.key, kind, run.id) });
  }
  const shown = item => !item.gone && item.frame !== null, asking = items.filter(item => item.group === "run"), present = items.filter(item => item.group !== "run" && shown(item)), kept = new Set(present.slice(0, MAX - asking.length));
  return { items: [...items.filter(item => item.group !== "run" && (kept.has(item) || !shown(item))), ...asking], more: present.length - kept.size };
}
