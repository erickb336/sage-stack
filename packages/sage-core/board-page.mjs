import { PRIORITIES } from "./state-words.mjs";

const DAY = 86_400_000, DONE_DAYS = 7;
const ROW_STATES = ["needs", "work", "waits", "done"];
const time = value => {
  const at = typeof value === "number" ? value : Date.parse(value);
  return Number.isFinite(at) ? at : null;
};
const rank = priority => priority ? PRIORITIES.indexOf(priority) : PRIORITIES.length;
const number = id => Number(String(id).replace(/^\D+/, "")) || 0;

function levelsOf({ tasks: rows, needs, milestones, designs, projects, at: when }) {
  const at = time(when), asked = new Map();
  for (const [i, need] of needs.entries()) if (need.task && !asked.has(need.task.key)) asked.set(need.task.key, i);
  const agents = new Map(rows.map(row => [row.key, row.agents]));
  const recent = row => row.row !== "done" || time(row.doneAt) > at - DONE_DAYS * DAY;
  const plan = (a, b) => rank(a.priority) - rank(b.priority) || number(a.id) - number(b.id);
  const ORDER = { needs: (a, b) => (asked.get(a.key) ?? needs.length) - (asked.get(b.key) ?? needs.length) || plan(a, b), work: plan, waits: plan, done: (a, b) => time(b.doneAt) - time(a.doneAt) || plan(a, b) };
  const keys = list => list.map(item => item.key);
  const level = (own, mine, shown = recent) => {
    const lists = Object.fromEntries(ROW_STATES.map(state => [state, keys(own.filter(row => row.row === state && shown(row)).sort(ORDER[state]))]));
    return { ...lists, agents: lists.work.reduce((n, key) => n + agents.get(key), 0), designs: keys(designs.filter(mine)) };
  };
  const archived = new Set(projects.filter(project => project.archived).map(project => project.key)), live = item => !archived.has(item.project);
  return {
    all: { ...level(rows.filter(live), live), projects: keys(projects), milestones: keys(milestones.filter(live)) },
    projects: Object.fromEntries(projects.map(({ key }) => [key, { ...level(rows.filter(row => row.project === key), item => item.project === key), milestones: keys(milestones.filter(milestone => milestone.project === key)) }])),
    milestones: Object.fromEntries(milestones.map(({ key }) => [key, level(rows.filter(row => row.milestone?.key === key), item => item.milestone === key, () => true)])),
    loose: Object.fromEntries(projects.map(({ key }) => [key, level(rows.filter(row => row.project === key && !row.milestone), item => item.project === key && !item.milestone)])),
  };
}

function searchRows({ tasks: rows, designs, projects }) {
  const archived = new Set(projects.filter(project => project.archived).map(project => project.key));
  const hit = (kind, key, id, label, project, rank, at, extra) => ({ kind, key, id, label, project, rank: archived.has(project) ? 2 : rank, at: at ?? null, ...extra });
  return [
    ...rows.map(row => hit("task", row.key, row.id, row.title, row.project, row.row === "done" ? 1 : 0, row.lastActivity, { row: row.row, name: row.name, named: row.named })),
    ...designs.map(design => hit("design", design.key, design.id, design.title, design.project, 1, design.at)),
    ...projects.map(project => hit("project", project.key, null, project.name, project.key, 0, project.lastActivity)),
  ].sort((a, b) => a.rank - b.rank || (time(b.at) ?? 0) - (time(a.at) ?? 0) || a.key.localeCompare(b.key));
}

export const pageLists = model => ({ levels: levelsOf(model), search: searchRows(model) });

const keyed = value => Array.isArray(value) && value.length > 0 && value.every(item => typeof item?.key === "string") && new Set(value.map(item => item.key)).size === value.length;
const partOf = value => keyed(value) ? new Map(value.map(item => [item.key, JSON.stringify(item)])) : JSON.stringify(value);
const textOf = part => typeof part === "string" ? part : `[${[...part.values()].join(",")}]`;
export const modelParts = content => new Map(Object.entries(content).filter(([, value]) => value !== undefined).map(([name, value]) => [name, partOf(value)]));
export const modelText = parts => `{${[...parts].map(([name, part]) => `${JSON.stringify(name)}:${textOf(part)}`).join(",")}}`;
const same = (a, b) => a.length === b.length && a.every((item, i) => item === b[i]);

export function modelDelta(held, parts, { from, at }) {
  if (!same([...held.keys()], [...parts.keys()])) return { kind: "full" };
  const set = [], upsert = [], remove = [], order = [], counts = [];
  for (const [name, part] of parts) {
    const was = held.get(name), field = JSON.stringify(name);
    if (typeof part === "string" || typeof was === "string") { if (textOf(part) !== textOf(was)) set.push(`${field}:${textOf(part)}`); continue; }
    counts.push(`${field}:${part.size}`);
    const changed = [...part].filter(([key, text]) => was.get(key) !== text), gone = [...was.keys()].filter(key => !part.has(key));
    const given = [...[...was.keys()].filter(key => part.has(key)), ...changed.map(([key]) => key).filter(key => !was.has(key))];
    if (changed.length) upsert.push(`${field}:[${changed.map(([, text]) => text).join(",")}]`);
    if (gone.length) remove.push(`${field}:${JSON.stringify(gone)}`);
    if (!same(given, [...part.keys()])) order.push(`${field}:${JSON.stringify([...part.keys()])}`);
  }
  if (!set.length && !upsert.length && !remove.length && !order.length) return { kind: "same" };
  return { kind: "delta", text: `{"from":${from},"at":${JSON.stringify(at)},"set":{${set}},"upsert":{${upsert}},"remove":{${remove}},"order":{${order}},"counts":{${counts}}}` };
}

function applyList(items, name, delta, item) {
  const upserts = delta.upsert[name], removals = delta.remove[name], order = delta.order[name];
  if (!upserts && !removals && !order) return items;
  const next = new Map(items);
  for (const key of removals ?? []) next.delete(key);
  for (const record of upserts ?? []) next.set(record.key, item(record));
  return order ? new Map(order.map(key => [key, next.get(key)])) : next;
}

export const applyParts = (parts, delta) => new Map([...parts].map(([name, part]) => [name,
  Object.hasOwn(delta.set, name) ? partOf(delta.set[name]) : typeof part === "string" ? part : applyList(part, name, delta, record => JSON.stringify(record))]));

export function applyDelta(model, delta) {
  const next = {};
  for (const [name, value] of Object.entries(model)) {
    if (name === "at") next.at = delta.at;
    else if (Object.hasOwn(delta.set, name)) next[name] = delta.set[name];
    else if (Object.hasOwn(delta.counts, name)) {
      if (!Array.isArray(value)) return null;
      const before = new Map(value.map(item => [item.key, item])), list = applyList(before, name, delta, record => record);
      next[name] = list === before ? value : [...list.values()];
      if (next[name].length !== delta.counts[name] || next[name].includes(undefined)) return null;
    } else next[name] = value;
  }
  return next;
}
