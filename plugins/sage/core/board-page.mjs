import { FREE, HEADLINE, NO_AGENT, PRIORITIES, UP_NEXT, answerState, cardTag, caseRow, caseSays, doesMore, endOf, finishWords, hasStopped, missingWords, needRow, problemWords, stepOf, stoppedAt } from "./state-words.mjs";

const NO_BARS = [], MINUTE = 60_000;
export const EACH = 5, DAY = 86_400_000, DONE_MS = 7 * DAY;
export const time = value => {
  const at = typeof value === "number" ? value : typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(at) ? at : null;
};
const rank = priority => priority ? PRIORITIES.indexOf(priority) : PRIORITIES.length;
const number = id => Number(String(id).replace(/^\D+/, "")) || 0;
const byPlan = (a, b) => rank(a.priority) - rank(b.priority) || number(a.id) - number(b.id);
const newestFirst = (a, b) => time(b.doneAt) - time(a.doneAt) || byPlan(a, b);

const stopped = run => run.look && (run.status !== "running" || run.flag?.level === "red");

const RULES = [
  ["behind", f => !!f.model.oldRead],
  ["start", f => !f.live.size && !f.problems.length],
  ["question", f => f.questions.length > 0],
  ["problem", f => f.problems.length > 0],
  ["moving", f => f.agents > 0],
  ["quiet", () => true],
];

const FILE_KIND = { __proto__: null, md: "page", html: "prototype", png: "picture", jpg: "picture", gif: "picture", webp: "picture", svg: "picture", pdf: "pdf", txt: "text" };
export const fileKind = file => FILE_KIND[file.slice(file.lastIndexOf(".") + 1)] ?? null;

const bookOf = key => key.slice(0, key.lastIndexOf("/"));
export function chiefOf(model, book, id) {
  const chief = id ? (model.chiefs ?? []).find(item => item.key === `${book}/${id}`) ?? null : null;
  return { chief, at: chief?.stopped ? stoppedAt(chief) : null };
}
export function stoppedFor(model, need) {
  const task = need.task && model.tasks.find(item => item.key === need.task.key), project = model.projects.find(item => item.key === (need.project ?? task?.project)), id = need.owner ?? task?.chief?.id, book = need.logbook ?? bookOf(need.task?.key ?? need.key), { chief, at } = chiefOf(model, book, id);
  return project && (at || !id && task?.act.chief === "none") ? { key: `${book}/${id ?? "none"}`, name: project.name, chief, at, folder: chief?.folder ?? project.folder } : null;
}
function stoppedWork(model, live) {
  const found = new Map();
  for (const task of model.tasks) if (live.has(task.project) && hasStopped(task.act)) {
    const book = bookOf(task.key), key = `${book}/${task.chief?.id ?? "none"}`, run = (model.agents ?? []).find(item => item.key === book)?.runs.findLast(run => run.task.key === task.key && stopped(run)) ?? null;
    (found.get(key) ?? found.set(key, []).get(key)).push({ task, run, quiet: run ? null : quietFor(task, time(model.at)) });
  }
  return [...found].map(([key, tasks]) => {
    const [{ task }] = tasks, { key: project, name, folder } = live.get(task.project), { chief } = chiefOf(model, bookOf(task.key), task.chief?.id), state = task.act.chief;
    return { kind: "chief", key, about: null, project, name, chief, state: state === "stopped" && !chief ? null : state, folder: chief?.folder ?? folder, tasks: tasks.sort((a, b) => byPlan(a.task, b.task)),
      other: model.chiefs.find(item => item.logbook === bookOf(task.key) && item.session === "live")?.name ?? null };
  });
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

const taskProblem = (task, name) => ({ kind: "task", key: `${task.key}/task`, about: task.key, project: task.project, name, task });
const notRead = problem => ["source", "unread", "board"].includes(problem.kind);
function factsOf(model) {
  const live = new Map(model.projects.filter(item => !item.archived).map(item => [item.key, item])), tasks = new Map(model.tasks.map(task => [task.key, task]));
  const names = new Map(model.projects.map(item => [item.key, item.name])), inLive = need => need.project == null || live.has(need.project), needs = (model.needs ?? []).filter(inLive), on = (rung, of = needs) => of.filter(need => needRow(need).rung === rung);
  const item = need => ({ key: need.key, need, about: need.task?.key ?? need.milestone ?? null, project: need.project ?? null, name: names.get(need.project) ?? null, task: need.task?.name ?? need.task?.title ?? null, text: need.more?.[0] ?? null });
  const problems = [
    ...on("problem").filter(need => need.kind === "source").map(need => ({ kind: "source", ...item(need) })),
    ...[...live.values()].map(project => ({ kind: "unread", project: project.key, name: project.name, blind: unseen([project], ...NEED_FACTS), kinds: unreadKinds(needs, project) })).filter(({ project, kinds }) => kinds.length || live.get(project).unread?.length),
    ...on("problem").filter(need => !needRow(need).unread).map(need => ({ kind: "need", ...item(need) })),
    ...stoppedWork(model, live),
    ...model.tasks.filter(task => live.has(task.project) && task.act.case === "odd").map(task => taskProblem(task, live.get(task.project).name)),
  ];
  if (model.boardProblems?.length && !problems.some(notRead)) problems.unshift({ kind: "board", project: null, read: model.projects.length > 0 });
  const asking = on("question", model.needs ?? []).map(item);
  const onlyInItsPanel = [...(model.milestones ?? []).filter(({ key, need }) => need && !problems.some(problem => problem.about === key)).map(({ need }) => ({ kind: "need", ...item(need) })),
    ...model.tasks.filter(task => task.act.case === "never").map(task => taskProblem(task, names.get(task.project)))];
  return { model, live, tasks, asking, questions: asking.filter(({ need }) => inLive(need)), problems, problemsOf: key => [...problems, ...onlyInItsPanel].filter(problem => problem.about === key || problem.tasks?.some(({ task }) => task.key === key)) };
}

export function headlineOf(model, clock) {
  const facts = factsOf(model), working = [...facts.live.values()].map(project => {
    const own = model.tasks.filter(task => task.project === project.key && ["work", "needs"].includes(task.row) && isWorked(task)).sort((a, b) => (a.row === "needs") - (b.row === "needs") || byPlan(a, b));
    return { name: project.name, agents: own.reduce((n, task) => n + task.agents, 0), task: own[0]?.name, tasks: own.length };
  }).filter(project => project.tasks > 0);
  const shown = { ...facts, clock, working, agents: working.reduce((n, project) => n + project.agents, 0), tasks: working.reduce((n, project) => n + project.tasks, 0) };
  return HEADLINE[RULES.find(([, when]) => when(shown))[0]](shown);
}

function quietFor(task, now) {
  const days = Math.floor((now - (time(task.lastActivity) ?? now)) / DAY);
  return days >= 1 ? `${days} ${days === 1 ? "day" : "days"}` : null;
}
const KINDS = { __proto__: null, asked: "asks", merge: "asks", unsure: "asks", odd: "problem", left: "problem", stuck: "problem", held: "rests", offered: "rests", refused: "rests", review: "rests", merges: "rests", checks: "rests", works: "moves", idle: "still" };
const RESTS = ["held", "odd"], isWorked = task => task.agents > 0 && !RESTS.includes(task.act.case);
function leftOf(finish, now) {
  const from = Math.floor(now / MINUTE / EACH) * EACH;
  return finish && (finish.high > from ? { low: Math.max(EACH, finish.low - from), high: finish.high - from, by: finish.high * MINUTE } : { longer: true });
}
function stateOf(task, kind, { answer, finish, clock, at, step, bars, quiet }) {
  if (kind === "moves") { const open = bars.find(([mark, , to]) => mark === step && to === null); return finishWords(finish) ?? `in ${step}${open ? ` since ${clock(open[1] * MINUTE)}` : ""}`; }
  if (kind === "asks") return "waits for you";
  if (answer && kind !== "problem") return answerState(answer).row;
  if (kind === "still") return `${NO_AGENT}${quiet ? ` for ${quiet}` : ""}`;
  if (kind === "unseen") return "agents not known";
  if (kind === "moved") return "moved to the shared logbook";
  if (kind === "stopped") return "stopped by you";
  if (kind === "done") return task.doneAt ? `done ${clock(task.doneAt)}` : "done, time not recorded";
  return caseRow(task, { at }) ?? FREE;
}

const NEEDS_YOU = 0, PROBLEM = 1, REPAIR = 2, MOVES = 3, NO_ONE = 4, NEXT = 5, ENDED = 6, MOVED = 7;
export const neverHidden = card => card.rank <= REPAIR;
const rankOf = (task, kind, asked) => asked ? NEEDS_YOU : task.moved ? MOVED : task.ended ? ENDED : kind === "problem" || task.act.case === "never" ? PROBLEM : task.state === "repairing" ? REPAIR : kind === "still" ? NO_ONE : kind === "next" ? NEXT : MOVES;
const byActivity = (a, b) => b.at - a.at;
const byFinish = (a, b) => (a.finish?.high ?? Infinity) - (b.finish?.high ?? Infinity) || (a.finish?.low ?? 0) - (b.finish?.low ?? 0);
function byCard(a, b) {
  return a.rank - b.rank || (a.rank === NEEDS_YOU ? a.turn - b.turn : a.rank === NEXT ? rank(a.task.priority) - rank(b.task.priority) || b.waiters - a.waiters
    : a.rank === NO_ONE ? byActivity(b, a) : byFinish(a, b) || byActivity(a, b)) || number(a.task.id) - number(b.task.id);
}

export function boardFacts(model, { now = Date.now(), clock }) {
  const facts = factsOf(model), { live } = facts, finishes = new Map(model.finishes.map(item => [item.key, item])), times = new Map(model.times.map(item => [item.key, item.bars])), midnight = new Date(now).setHours(0, 0, 0, 0);
  const asked = new Map(), answered = new Map(model.answered.map(item => [item.task.key, item]));
  for (const [i, { about }] of facts.asking.entries()) if (about && !asked.has(about)) asked.set(about, i);
  const noRuns = new Set(model.projects.filter(item => unseen([item], "runs")).map(item => item.key)), waiters = new Map();
  const stopOf = task => { const { at } = chiefOf(model, bookOf(task.key), task.chief?.id); return at && clock(at); };
  for (const wait of model.tasks.filter(task => !task.ended).flatMap(task => task.waitsFor)) if (!wait.met) waiters.set(wait.key, (waiters.get(wait.key) ?? 0) + 1);
  const cards = model.tasks.map(task => {
    const end = endOf(task), turn = asked.get(task.key), asks = turn !== undefined, answer = answered.get(task.key), step = stepOf(task), own = KINDS[task.act.case] ?? "rests";
    const kind = asks ? "asks" : end ?? (own === "problem" ? own : isWorked(task) ? "moves" : answer ? "rests" : own === "still" && noRuns.has(task.project) ? "unseen" : own === "rests" && step === UP_NEXT ? "next" : own), at = task.act.case === "left" ? stopOf(task) : null, [tag, tone] = end && !asks || answer && !asks ? [null, ""] : cardTag(task);
    const finish = kind === "moves" ? leftOf(finishes.get(task.key), now) ?? null : null, bars = times.get(task.key) ?? NO_BARS, quiet = kind === "still" ? quietFor(task, now) : null, today = end === "done" && time(task.doneAt) >= midnight;
    return { task, end, kind, today, step, rank: rankOf(task, kind, asks), turn, waiters: waiters.get(task.key) ?? 0, at: task.ended ? time(task.doneAt) ?? 0 : time(task.lastActivity) ?? now,
      tag, tone, text: stateOf(task, kind, { answer, finish, clock, at, step, bars, quiet }), says: caseSays(task, { at, name: live.get(task.project)?.name }), more: ["moves", "unseen", "still", "next"].includes(kind) ? doesMore(task) : null, finish, bars, gap: asks ? "Wait" : kind === "problem" ? "Stopped" : kind === "still" ? "None" : null, quiet, question: asks ? facts.asking[turn] : null };
  }).sort(byCard);
  const byMilestone = new Map();
  for (const card of cards) { const key = card.task.milestone?.key; if (key) (byMilestone.get(key) ?? byMilestone.set(key, []).get(key)).push(card); }
  const byRelease = new Map((model.releases ?? []).map(({ key, milestones, singles }) => [key, cards.filter(({ task }) => milestones.includes(task.milestone?.key) || singles.includes(task.key))]));
  const progress = key => { const own = byMilestone.get(key) ?? byRelease.get(key) ?? [], count = end => own.filter(card => card.end === end).length, stopped = count("stopped"), moved = count("moved"); return { own, stopped, moved, total: own.length - stopped - moved, done: count("done") }; };
  const releaseOf = ({ key, milestone }) => (model.releases ?? []).find(({ milestones, singles }) => milestones.includes(milestone?.key) || singles.includes(key)) ?? null;
  return { ...facts, cards, releaseOf, byKey: new Map(cards.map(card => [card.task.key, card])), progress, clock };
}

const TIME_ORDER = ["problem", "asks", "moves", "rests", "unseen", "still"], placeInTime = card => TIME_ORDER.indexOf(card.kind) + 1 || TIME_ORDER.length + 1;
export const byTime = (a, b) => placeInTime(a) - placeInTime(b) || byFinish(a, b);
const problemOf = (problem, clock) => problem ? problemWords(problem, { clock }).short?.toLowerCase() ?? "a problem" : null;
const byNeed = (a, b) => (b.questions > 0) - (a.questions > 0) || !!b.problem - !!a.problem || (b.moving > 0) - (a.moving > 0) || a.name.localeCompare(b.name);
export function nowOf(facts, project = null) {
  const { model, live, cards, clock } = facts, shown = cards.filter(card => live.has(card.task.project) || card.task.project === project), counts = new Map([...live.keys()].map(key => [key, { moves: 0, still: 0, today: 0 }]));
  for (const { task, kind, today } of shown) { const of = counts.get(task.project), name = today ? "today" : kind; if (name in (of ?? {})) of[name]++; }
  const mine = project ? shown.filter(card => card.task.project === project) : shown;
  const rows = mine.filter(card => TIME_ORDER.includes(card.kind)).sort(byTime);
  const some = list => project ? list.filter(item => item.project === null || item.project === project) : list;
  return {
    start: !live.size && !facts.problems.length,
    rows, moving: rows.filter(card => card.kind === "moves").length, still: rows.filter(card => card.kind === "still").length,
    done: mine.filter(card => card.end === "done").map(card => card.task).sort(newestFirst),
    questions: some(facts.questions), blind: some(facts.problems).some(item => notRead(item) && item.blind !== false), problems: some(facts.problems).filter(item => !notRead(item)).map(item => ({ ...item, ...problemWords(item, { clock, named: !project && live.size > 1 }) })),
    answered: some(model.answered).length > 0,
    projects: [...live.values()].map(({ key, name }) => ({ key, name, questions: facts.questions.filter(item => item.project === key).length, problem: problemOf(facts.problems.find(item => item.project === key), clock), moving: counts.get(key).moves, still: counts.get(key).still, done: counts.get(key).today })).sort(byNeed),
  };
}

export function sinceOf({ done, questions, problems }, from) {
  const later = at => time(at) > from, stopped = problems.filter(({ chief }) => (chief?.stopped || chief?.silent) && later(stoppedAt(chief)));
  return { done: done.filter(task => later(task.doneAt)), questions: questions.filter(({ need }) => later(need.askedAt)), stopped };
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

export function byLead(runs) {
  const from = run => time(run.started) ?? Infinity, groups = [];
  for (const run of [...runs].sort((a, b) => from(a) - from(b) || (b.role === "lead") - (a.role === "lead") || number(a.id) - number(b.id))) {
    const lead = run.role === "lead" ? run : groups.findLast(({ lead }) => lead && from(run) < Infinity && from(run) <= (time(lead.ended) ?? Infinity))?.lead ?? null, group = lead ? groups.find(group => group.lead === lead) : groups.at(-1);
    if (group && group.lead === lead) group.runs.push(run); else groups.push({ lead, runs: [run] });
  }
  return groups;
}

const SHOWN = 9, WORDS = 8;
const wordsOf = text => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

export function placeOf({ name, from, id = "", exact = [id], known, ...rest }) {
  const spaced = text => ` ${wordsOf(text ?? "").join(" ")} `, words = spaced(name), own = `${words}${id} ${id.slice(1)} `;
  return { ...rest, name, from, exact, words, own, all: `${own}${spaced(from)}`, known: known && spaced(known) };
}

export function matchesOf(places, text) {
  const words = wordsOf(text).slice(0, WORDS), one = text.toLowerCase().replace(/[\s#-]+/g, ""), start = ` ${words.join(" ")}`;
  if (!words.length) return [];
  const parts = text => words.filter(word => !text.includes(` ${word} `)).length, has = text => words.every(word => text.includes(word));
  const rank = ({ exact, pr, words: name, own, all, first, known }) => exact.includes(one) ? 1 : pr === one ? 2 : !has(all) || known && has(known) ? null
    : first ? 0 : 3 + [all, own, name].reduce((sum, text) => sum * 10 + parts(text), 0) * 10 + (name.startsWith(start) ? 0 : words.every(word => name.includes(` ${word}`)) ? 1 : 2);
  return places.map(place => [rank(place), place]).filter(([at]) => at !== null).sort(([a], [b]) => a - b).map(([, place]) => place);
}
export function find(places, text) {
  const matches = matchesOf(places, text), found = text.trim() ? matches.slice(0, SHOWN) : places.slice(0, SHOWN), groups = [...new Set(found.map(({ group }) => group))];
  return [groups.flatMap(group => found.filter(place => place.group === group)), matches.length];
}
