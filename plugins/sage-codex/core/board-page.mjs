import { HEADLINE, NO_AGENT, PRIORITIES, UNKNOWN, UP_NEXT, chiefMark, doesNow, missingWords, needRow, problemWords, stepOf } from "./state-words.mjs";

export const DAY = 86_400_000, DONE_MS = 7 * DAY;
export const time = value => {
  const at = typeof value === "number" ? value : Date.parse(value);
  return Number.isFinite(at) ? at : null;
};
const rank = priority => priority ? PRIORITIES.indexOf(priority) : PRIORITIES.length;
const number = id => Number(String(id).replace(/^\D+/, "")) || 0;
const byPlan = (a, b) => rank(a.priority) - rank(b.priority) || number(a.id) - number(b.id);
const newestFirst = (a, b) => time(b.doneAt) - time(a.doneAt) || byPlan(a, b);

const stopped = run => run.look && (run.status !== "running" || run.flag?.level === "red");
function workingOf({ tasks, agents = [] }) {
  const rows = new Map(tasks.map(task => [task.key, task])), working = new Map(tasks.map(task => [task.key, task.agents ?? 0]));
  for (const { status, look, flag, task } of agents.flatMap(book => book.runs)) if (status === "running" && look && (flag?.level === "red" || !rows.get(task.key)?.chiefMayAct)) working.set(task.key, Math.max(0, (working.get(task.key) ?? 0) - 1));
  return working;
}

const ROW_ORDER = { needs: byPlan, work: byPlan, waits: byPlan, done: newestFirst };
export const rowsByState = rows => Object.fromEntries(Object.entries(ROW_ORDER).map(([state, order]) => [state, rows.filter(row => row.row === state).sort(order)]));

const RULES = [
  ["behind", f => !!f.model.oldRead],
  ["start", f => !f.live.size && !f.problems.length],
  ["question", f => f.questions.length > 0],
  ["problem", f => f.problems.length > 0],
  ["moving", f => f.agents > 0],
  ["quiet", () => true],
];

const liveOf = chiefs => chiefs.some(chief => chief.session === "live") ? true : chiefs.length && chiefs.every(chief => chiefMark(chief) !== UNKNOWN) ? false : null;
function leftWork(model, live, tasks) {
  const work = (kind, project, task, by, rest) => {
    const book = task.key.slice(0, task.key.lastIndexOf("/")), own = (model.chiefs ?? []).filter(item => item.logbook === book), holder = tasks.get(task.key)?.chief?.id ?? null;
    const chief = own.find(item => item.id === (holder ?? by)) ?? null;
    return { kind, name: live.get(project).name, task, chief, live: liveOf(holder ? [chief].filter(Boolean) : own), project, ...rest };
  };
  return [
    ...(model.agents ?? []).filter(book => live.has(book.project)).flatMap(book => book.runs.filter(stopped).map(run => work("run", book.project, run.task, run.chief, { run }))),
    ...model.tasks.filter(task => task.repairs?.length && live.has(task.project)).map(task => work("repair", task.project, task, null, { repair: task.repairs[0] })),
  ].filter(item => item.live !== true && tasks.get(item.task.key)?.chiefMayAct);
}
export const unseen = (projects, ...tables) => projects.some(project => project.unread?.some(book => book.tables.some(table => table === "tasks" || tables.includes(table))));
const unreadKinds = (needs, project) => needs.filter(need => need.project === project.key && needRow(need).unread).map(need => need.kind);
const NEED_FACTS = ["runs", "findings", "ledger", "gates", "milestones"];
export function missingOf(model, project = null) {
  const { boardProblems = [], needs = [], oldRead, projects } = model, some = projects.length > 0;
  return [
    ...boardProblems.length && !oldRead ? [{ head: some ? "The board may be out of date." : "The board cannot read the logbooks.", text: some ? "It cannot see each change at once, so it reads the logbooks from time to time." : "It tries again when they change." }] : [],
    ...needs.filter(need => need.kind === "source").map(need => ({ head: `${need.question}.`, text: "This page leaves out their projects. Check that the board can read the folder." })),
    ...(project ? [project] : projects.filter(item => !item.archived)).map(item => missingWords(item, unreadKinds(needs, item))).filter(Boolean),
  ];
}

const notRead = problem => ["source", "unread", "board"].includes(problem.kind);
function factsOf(model) {
  const live = new Map(model.projects.filter(item => !item.archived).map(item => [item.key, item])), tasks = new Map(model.tasks.map(task => [task.key, task])), agents = workingOf(model);
  const needs = (model.needs ?? []).filter(need => need.project == null || live.has(need.project)), on = rung => needs.filter(need => needRow(need).rung === rung);
  const item = need => ({ need, project: need.project ?? null, name: live.get(need.project)?.name ?? null, task: need.task?.name ?? need.task?.title ?? null, text: need.more?.[0] ?? null });
  const problems = [
    ...on("problem").filter(need => need.kind === "source").map(need => ({ kind: "source", ...item(need) })),
    ...[...live.values()].map(project => ({ kind: "unread", project: project.key, name: project.name, blind: unseen([project], ...NEED_FACTS), kinds: unreadKinds(needs, project) })).filter(({ project, kinds }) => kinds.length || live.get(project).unread?.length),
    ...on("problem").filter(need => !needRow(need).unread).map(need => ({ kind: "need", ...item(need) })),
    ...leftWork(model, live, tasks),
  ];
  if (model.boardProblems?.length && !problems.some(notRead)) problems.unshift({ kind: "board", project: null, read: model.projects.length > 0 });
  return { model, live, tasks, agents, questions: on("question").map(item), problems };
}

export function headlineOf(model, clock) {
  const facts = factsOf(model), working = [...facts.live.values()].map(project => {
    const own = model.tasks.filter(task => task.project === project.key && ["work", "needs"].includes(task.row) && facts.agents.get(task.key) > 0).sort((a, b) => (a.row === "needs") - (b.row === "needs") || byPlan(a, b));
    return { name: project.name, agents: own.reduce((n, task) => n + facts.agents.get(task.key), 0), task: own[0]?.name, tasks: own.length };
  }).filter(project => project.tasks > 0);
  const shown = { ...facts, clock, working, agents: working.reduce((n, project) => n + project.agents, 0), tasks: working.reduce((n, project) => n + project.tasks, 0) };
  return HEADLINE[RULES.find(([, when]) => when(shown))[0]](shown);
}

const KIND_ORDER = ["problem", "asks", "moves", "unseen", "still"];
const problemOf = ({ kind, run }, clock) => kind === "run" ? `stopped ${run.ended ? clock(run.ended) : "with no report"}` : kind === "repair" ? "waits for a repair" : "has a problem";
const quietDays = (task, now) => Math.floor((now - (time(task.lastActivity) ?? now)) / DAY);

export function nowOf(model, { project = null, now = Date.now(), clock }) {
  const facts = factsOf(model), { live, agents } = facts, midnight = new Date(now).setHours(0, 0, 0, 0);
  const problems = new Map(facts.problems.map(item => [item.task?.key ?? item.need?.task?.key, item])), asked = new Map(), answered = new Set(model.answered.map(item => item.task.key));
  for (const [i, { need }] of facts.questions.entries()) if (need.task && !asked.has(need.task.key)) asked.set(need.task.key, i);
  const noRuns = new Set([...live.values()].filter(item => unseen([item], "runs")).map(item => item.key));
  const countOf = task => task.ended ? task.state !== "abandoned" && time(task.doneAt) >= midnight ? "today" : null
    : agents.get(task.key) > 0 ? "moves" : stepOf(task) === UP_NEXT ? "next" : noRuns.has(task.project) ? "unseen" : "still";
  const kindOf = (task, count) => task.row === "done" ? null : problems.has(task.key) ? "problem" : asked.has(task.key) || answered.has(task.key) ? "asks" : count;
  const textOf = (task, kind) => kind === "problem" ? problemOf(problems.get(task.key), clock) : kind === "asks" ? asked.has(task.key) ? "waits for you" : "answer sent"
    : kind === "moves" || kind === "unseen" ? doesNow(task) : [doesNow(task), NO_AGENT, quietDays(task, now) >= 1 && `last activity ${quietDays(task, now)} ${quietDays(task, now) === 1 ? "day" : "days"} ago`].filter(Boolean).join(" · ");
  const tasks = model.tasks.filter(task => live.has(task.project) || task.project === project).map(task => { const count = countOf(task); return { task, count, kind: kindOf(task, count) }; }), counts = new Map([...live.keys()].map(key => [key, { moves: 0, still: 0, today: 0 }]));
  for (const { task, count } of tasks) if (count in (counts.get(task.project) ?? {})) counts.get(task.project)[count]++;
  const order = { asks: (a, b) => (asked.get(a.key) ?? Infinity) - (asked.get(b.key) ?? Infinity) || byPlan(a, b), still: (a, b) => (time(a.lastActivity) ?? now) - (time(b.lastActivity) ?? now) };
  const own = (part, value) => tasks.filter(item => item[part] === value && (!project || item.task.project === project)).map(item => item.task);
  const mine = list => project ? list.filter(item => item.project === null || item.project === project) : list;
  return {
    start: !live.size && !facts.problems.length,
    rows: KIND_ORDER.flatMap(kind => own("kind", kind).sort(order[kind] ?? byPlan).map(task => ({ key: task.key, name: task.name, kind, text: textOf(task, kind), step: stepOf(task) }))),
    moving: own("count", "moves").length, still: own("count", "still").length, next: own("count", "next").length,
    done: own("count", "today").sort(newestFirst),
    questions: mine(facts.questions), blind: mine(facts.problems).some(item => notRead(item) && item.blind !== false), problems: mine(facts.problems).filter(item => !notRead(item)).map(item => ({ ...item, ...problemWords(item, { clock, named: !project && live.size > 1 }) })),
    projects: [...live.values()].sort((a, b) => a.name.localeCompare(b.name)).map(({ key, name }) => ({ key, name, questions: facts.questions.filter(item => item.project === key).length, problem: facts.problems.some(item => item.project === key), moving: counts.get(key).moves, still: counts.get(key).still, done: counts.get(key).today })),
  };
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
