import { COLUMN_WORDS, HEADLINE, PRIORITIES, UNKNOWN, chiefMark, needRow, needWord } from "./state-words.mjs";

export const DAY = 86_400_000, DONE_MS = 7 * DAY;
const ROW_STATES = ["needs", "work", "waits", "done"];
export const time = value => {
  const at = typeof value === "number" ? value : Date.parse(value);
  return Number.isFinite(at) ? at : null;
};
const rank = priority => priority ? PRIORITIES.indexOf(priority) : PRIORITIES.length;
const number = id => Number(String(id).replace(/^\D+/, "")) || 0;

const stopped = run => run.look && (run.status !== "running" || run.flag?.level === "red");
function workingOf({ tasks, agents = [] }) {
  const off = new Map();
  for (const run of agents.flatMap(book => book.runs)) if (run.status === "running" && run.look && (stopped(run) || !tasks.find(task => task.key === run.task.key)?.chiefMayAct)) off.set(run.task.key, (off.get(run.task.key) ?? 0) + 1);
  return new Map(tasks.map(task => [task.key, Math.max(0, (task.agents ?? 0) - (off.get(task.key) ?? 0))]));
}

function levelsOf(model) {
  const { tasks: rows, needs = [], milestones = [], designs = [], projects, at: when } = model, at = time(when), asked = new Map();
  for (const [i, need] of needs.entries()) if (need.task && !asked.has(need.task.key)) asked.set(need.task.key, i);
  const agents = workingOf(model);
  const recent = row => row.row !== "done" || time(row.doneAt) > at - DONE_MS;
  const plan = (a, b) => rank(a.priority) - rank(b.priority) || number(a.id) - number(b.id);
  const ORDER = { needs: (a, b) => (asked.get(a.key) ?? needs.length) - (asked.get(b.key) ?? needs.length) || plan(a, b), work: plan, waits: plan, done: (a, b) => time(b.doneAt) - time(a.doneAt) || plan(a, b) };
  const keys = list => list.map(item => item.key);
  const level = (own, mine, shown = recent) => {
    const lists = Object.fromEntries(ROW_STATES.map(state => [state, keys(own.filter(row => row.row === state && shown(row)).sort(ORDER[state]))]));
    return { ...lists, agents: lists.work.reduce((n, key) => n + (agents.get(key) ?? 0), 0), designs: keys(designs.filter(mine)) };
  };
  const archived = new Set(projects.filter(project => project.archived).map(project => project.key)), live = item => !archived.has(item.project);
  return {
    all: { ...level(rows.filter(live), live), projects: keys(projects), milestones: keys(milestones.filter(live)) },
    projects: Object.fromEntries(projects.map(({ key }) => [key, { ...level(rows.filter(row => row.project === key), item => item.project === key), milestones: keys(milestones.filter(milestone => milestone.project === key)) }])),
    milestones: Object.fromEntries(milestones.map(({ key }) => [key, level(rows.filter(row => row.milestone?.key === key), item => item.milestone === key, () => true)])),
    loose: Object.fromEntries(projects.map(({ key }) => [key, level(rows.filter(row => row.project === key && !row.milestone), item => item.project === key && !item.milestone)])),
  };
}

export const pageLists = model => ({ levels: levelsOf(model) });

export const HEADLINE_RULES = [
  { rung: "behind", when: f => f.lost || !!f.model?.saved || !!f.model?.oldRead },
  { rung: "reading", when: f => !f.model },
  { rung: "start", when: f => !f.live.size && !f.problems.length },
  { rung: "question", when: f => f.questions.length > 0 },
  { rung: "problem", when: f => f.problems.length > 0 },
  { rung: "moving", when: f => f.agents > 0 },
  { rung: "quiet", when: () => true },
];
const utcClock = at => `${new Date(at).toISOString().slice(11, 16)} UTC`;

const liveOf = chiefs => chiefs.some(chief => chief.session === "live") ? true : chiefs.length && chiefs.every(chief => chiefMark(chief) !== UNKNOWN) ? false : null;
function chiefWorkOf(model, live) {
  const tasks = new Map(model.tasks.map(task => [task.key, task]));
  const work = (kind, project, task, by, rest) => {
    const book = task.key.slice(0, task.key.lastIndexOf("/")), own = (model.chiefs ?? []).filter(item => item.logbook === book), holder = tasks.get(task.key)?.chief?.id ?? null;
    const chief = own.find(item => item.id === (holder ?? by)) ?? null;
    return { kind, project, name: live.get(project).name, task, chief, live: liveOf(holder ? [chief].filter(Boolean) : own), ...rest };
  };
  return [
    ...(model.agents ?? []).filter(book => live.has(book.project)).flatMap(book => book.runs.filter(stopped).map(run => work("run", book.project, run.task, run.chief, { run }))),
    ...model.tasks.filter(task => task.repairs?.length && live.has(task.project)).map(task => work("repair", task.project, task, null, { repair: task.repairs[0] })),
  ].filter(item => tasks.get(item.task.key)?.chiefMayAct);
}
const movingOf = (level, working) => [...level.work, ...level.needs].filter(key => working.get(key) > 0);
const unread = project => project.unread?.length > 0;
const doneOf = (keys, tasks) => {
  const done = keys.map(key => tasks.get(key)).filter(task => task?.column === "done");
  return { count: done.length, last: done[0] ? { key: done[0].key, name: done[0].name, at: done[0].doneAt } : null };
};

function factsOf(model, { link = "live", lostAt = null, clock = utcClock, project = null } = {}) {
  const lost = link === "lost", since = !model ? null : lost && !model.stale && !model.saved ? lostAt ?? model.at : model.at;
  const facts = { model, lost, clock, project, since: time(since) === null ? null : since };
  if (!model) return facts;
  const live = new Map(model.projects.filter(item => project ? item.key === project : !item.archived).map(item => [item.key, item]));
  const levels = model.levels ?? levelsOf(model), tasks = new Map(model.tasks.map(task => [task.key, task])), agents = workingOf(model);
  const needs = (model.needs ?? []).filter(need => need.project == null || live.has(need.project)), on = rung => needs.filter(need => needRow(need).rung === rung);
  const item = need => ({ need, name: live.get(need.project)?.name ?? null, task: need.task?.name ?? need.task?.title ?? null, text: need.more?.[0] ?? null });
  const chiefWork = chiefWorkOf(model, live), kept = kind => chiefWork.filter(item => item.kind === kind && item.live === true).length, problems = [
    ...on("problem").map(need => ({ kind: needRow(need).unread ? "unread" : "need", ...item(need) })),
    ...[...live.values()].filter(project => unread(project) && !needs.some(need => need.project === project.key && needRow(need).unread)).map(project => ({ kind: "unread", name: project.name, text: project.problem })),
    ...chiefWork.filter(item => item.live !== true),
  ];
  if (model.boardProblems?.length && !problems.some(problem => problem.kind === "unread")) problems.unshift({ kind: "board", text: model.boardProblems[0], read: model.projects.length > 0 });
  const working = [...live.values()].map(project => {
    const keys = movingOf(levels.projects[project.key], agents);
    return { key: project.key, name: project.name, agents: keys.reduce((n, key) => n + agents.get(key), 0), task: tasks.get(keys[0])?.name, tasks: keys.length };
  }).filter(project => project.agents > 0);
  return { ...facts, live, questions: on("question").map(item), problems, restarts: kept("run"), repairs: kept("repair"),
    agents: working.reduce((n, project) => n + project.agents, 0), tasks: working.reduce((n, project) => n + project.tasks, 0), working, done: doneOf(project ? levels.projects[project]?.done ?? [] : levels.all.done, tasks) };
}

export function headlineOf(model, page) {
  const facts = factsOf(model, page), { rung } = HEADLINE_RULES.find(rule => rule.when(facts));
  return { rung, ...HEADLINE[rung](facts) };
}

export function projectRows(model) {
  const live = new Map(model.projects.filter(project => !project.archived).map(project => [project.key, project]));
  const levels = model.levels ?? levelsOf(model), tasks = new Map(model.tasks.map(task => [task.key, task])), chiefWork = chiefWorkOf(model, live), agents = workingOf(model);
  return [...live.values()].map(project => {
    const level = levels.projects[project.key], moving = movingOf(level, agents), first = tasks.get(moving[0]), needs = new Map(), own = chiefWork.filter(item => item.project === project.key);
    const mine = (model.needs ?? []).filter(need => need.project === project.key);
    for (const need of mine) needs.set(needWord(need), (needs.get(needWord(need)) ?? 0) + 1);
    const chiefs = (model.chiefs ?? []).filter(chief => chief.project === project.key).map(chief => ({ key: chief.key, id: chief.id, provider: chief.provider ?? null, mark: chiefMark(chief), tasks: chief.tasks ?? 0, quietSince: chiefMark(chief) === "quiet" ? chief.heartbeat ?? null : null }));
    const halted = (model.agents ?? []).flatMap(book => book.project === project.key ? book.runs.filter(stopped) : []), [halt] = halted;
    const shown = chiefs.filter(chief => ["live", "quiet"].includes(chief.mark) || chief.tasks > 0);
    return {
      key: project.key, name: project.name, chiefs: shown, folded: chiefs.length - shown.length,
      moves: first ? { key: first.key, name: first.name, column: COLUMN_WORDS[first.column] ?? null, agents: agents.get(first.key) } : null, more: Math.max(0, moving.length - 1),
      needs: [...needs].map(([word, count]) => ({ word, count })), stopped: halted.length,
      halt: halt ? { key: halt.task.key, name: halt.task.name, column: COLUMN_WORDS[tasks.get(halt.task.key)?.column] ?? null, failed: halt.status === "failed", at: halt.ended ?? null } : null,
      problem: unread(project) || mine.some(need => needRow(need).rung === "problem") || own.some(item => item.live !== true),
      done: doneOf(level.done, tasks), lastActivity: project.lastActivity ?? null,
    };
  });
}

const keyed = value => Array.isArray(value) && value.length > 0 && value.every(item => typeof item?.key === "string") && new Set(value.map(item => item.key)).size === value.length;
const texts = new WeakMap();
const recordText = item => texts.get(item) ?? texts.set(item, JSON.stringify(item)).get(item);
const partOf = value => keyed(value) ? new Map(value.map(item => [item.key, recordText(item)])) : JSON.stringify(value);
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
