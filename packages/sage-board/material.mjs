import { LONG_WIDTH, agentWord, designName, fileKind, frameLines, headingId, pageFile, pageTaskFolder, pageType } from "../sage-core/index.mjs";
import { listPages, pageTitle } from "./pages.mjs";
import { designsOf, pageBlockFile, runFiles } from "./reader.mjs";

export const MAX = 8;
const RUN = /^R[1-9]\d*$/, TASK = /^T[1-9]\d*$/;
const ASKERS = ["designer", "pe", "investigate"];
const time = at => Date.parse(at) || 0;

const SHAPE = {
  __proto__: null,
  section: block => ({ ...block, body: shownBlocks(block.body) }),
  picture: block => block.frame === undefined ? block : { ...block, lines: frameLines(block.frame, LONG_WIDTH).lines },
  toggle: ({ after, today }) => ({ t: "section", label: "After and today", body: [after, today].flatMap((side, i) => side.map(item => ({ t: "picture", title: `${i ? "Today" : "After"}: ${item.title}`, lines: item.lines }))) }),
  changes: ({ rows }) => ({ t: "table", head: ["Place", "Today", "After", "Why"], rows: rows.map(({ where, today, after, why }) => [where, today, after, why]) }),
};
const LISTS = { __proto__: null, section: ["body"], table: ["head", "rows"], list: ["items"], steps: ["items"], code: ["lines"], picture: ["lines"] };
const fits = block => (LISTS[block.t] ?? []).every(name => Array.isArray(block[name])) && (block.t !== "table" || block.rows.every(Array.isArray));
export const shownBlocks = blocks => (Array.isArray(blocks) ? blocks : []).map(block => { const shown = SHAPE[block?.t]?.(block) ?? block; return shown?.t && fits(shown) ? shown : { t: "unknown" }; });

function fileItem(owner, logbook, file, extra) {
  const folder = pageType(file) && pageTaskFolder(logbook, owner.id);
  return folder && pageFile(folder, file) ? { task: owner.id, file, kind: fileKind(file), ...extra } : null;
}

export function gateMaterial({ model, dir, task, gate, message }) {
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
    add(owner && fileItem(owner, logbook, block.file, { answer, ...(part && { at: headingId(part) }), ...(typeof block.title === "string" && block.title.trim() && { title: block.title.trim() }) }));
  }
  const folder = pageTaskFolder(logbook, task.id), designs = designsOf(folder), versions = designs.filter(version => !version.arena);
  if (designs.length) {
    const [newest] = versions.length ? versions.filter(version => version.newest) : designs;
    add({ task: task.id, kind: "design", title: designName(versions.length, designs.length) });
    if (newest.prototype) add(fileItem(task, logbook, newest.prototype, { title: "The prototype" }));
  }
  const pages = folder ? listPages(folder).pages.filter(page => /\.md$/.test(page.name) && !page.name.startsWith("designs/")) : [];
  for (const page of pages.sort((a, b) => b.at - a.at || a.name.localeCompare(b.name))) add(fileItem(task, logbook, page.name));
  const run = gate.run ? RUN.test(gate.run) && task.runs.find(run => run.id === gate.run) : [...task.runs].filter(item => ASKERS.includes(item.role) && RUN.test(item.id)).sort((a, b) => time(b.started) - time(a.started))[0];
  if (run && runFiles(dir, folder, task, run).report) add({ task: task.id, file: `report/${run.id}`, kind: "report", title: `What the ${agentWord(run.role)} found` });
  const asking = items.filter(item => item.kind === "report"), others = items.filter(item => item.kind !== "report"), kept = others.slice(0, MAX - asking.length).map(item => ({ ...item, title: item.title ?? pageTitle(pageTaskFolder(logbook, item.task), item.file) }));
  return { items: [...kept, ...asking], more: others.length - kept.length };
}
