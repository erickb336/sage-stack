import { lstatSync, readFileSync, readdirSync, writeSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isMainThread, parentPort, workerData } from "node:worker_threads";
import { AGENT_QUIET_MS, DONE_MS, applyParts, boardRead, readCache, readChange, readHookNotes, readBoardSources, readOutside, outsideRound, gitInOutsideReader, buildBoardModel, cardCache, boardOverview, jsonCell, logbookBytes, modelDelta, modelParts, modelText, taskPanel, fileKind, landingRule, pageTaskFolder } from "../sage-core/index.mjs";
import { filesAndAgents, findRow } from "./find.mjs";
import { guidesAnswer } from "./guides.mjs";
import { gateMaterial, shownBlocks } from "./material.mjs";
import { changedAt, listPages, pageTitle } from "./pages.mjs";
import { briefAbout, changeText, designsOf, failureOf, gateTitle, gotFiles, gotLine, guidePage, logbookDir, notFoundPage, readJson, readerPage, recordedPages, runAbout, runFiles } from "./reader.mjs";

const MARKDOWN = await import("./markdown.mjs").then(module => module.renderMarkdown, () => null);
export const GATE = /^G[1-9]\d*$/, LOGBOOK = /^([A-Za-z0-9_-]{1,80})\/([a-z0-9-]+-[0-9a-f]{6})$/;
const UNAVAILABLE = [{ source: "board", board: true, message: "The board snapshot is unavailable." }];
const JSON_TYPE = "application/json; charset=utf-8", PLAIN = "text/plain; charset=utf-8";
const bytes = text => new TextEncoder().encode(text).buffer;
const agentRows = model => {
  const all = [], walk = agent => { all.push(agent); for (const child of agent.children ?? []) walk(child); };
  for (const project of model?.agents?.projects ?? []) for (const agent of project.agents) walk(agent);
  return all;
};
const hookShape = notes => JSON.stringify([notes.present, notes.problem, notes.slots.map(slot => [slot.name, [...slot.marks].sort()]), notes.helpers]);
const json = (status, value) => ({ status, type: JSON_TYPE, body: JSON.stringify(value) });
const text = (status, words) => ({ status, type: PLAIN, body: `${words}\n` });

const TITLES = 8, DISK_REMEASURE_MS = 60_000, MB = 1_000_000;

export const folderIdentity = info => `${info.dev}:${info.ino}:${info.birthtimeMs}`;

function watchPlan(configured, ended) {
  const plans = new Map();
  const add = (path, child = null) => {
    const info = lstatSync(path);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("watch directory is unavailable");
    const plan = plans.get(path) ?? { path, identity: folderIdentity(info), children: [], all: false };
    if (child) { if (!plan.children.includes(child)) plan.children.push(child); } else plan.all = true;
    plans.set(path, plan);
  };
  const tree = (path, parts) => {
    if (ended()) return;
    add(path);
    for (const entry of readdirSync(path, { withFileTypes: true })) if (entry.isDirectory() && ["folder", "light"].includes(boardRead([...parts, entry.name]))) try { tree(join(path, entry.name), [...parts, entry.name]); } catch {}
  };
  for (const source of configured) {
    try { tree(source.path, []); } catch {}
    let ancestor = dirname(source.path);
    for (;;) {
      try { add(ancestor, source.path.slice(ancestor.length + (ancestor.endsWith(sep) ? 0 : 1)).split(sep)[0]); break; }
      catch { const parent = dirname(ancestor); if (parent === ancestor) break; ancestor = parent; }
    }
  }
  return [...plans.values()];
}

export function serve(port, { configured, providerRoots = [], reader = false, duringRead = null, holds = null, walks, closing = null, booted, plugin = null }) {
  const landing = landingRule(configured), render = reader ? MARKDOWN : null;
  const post = (message, transfer = []) => port.postMessage(message, transfer);
  const stop = slot => !isMainThread && holds && Atomics.exchange(holds, slot, 0) && process.exit(1);
  const hold = slot => {
    if (!holds || slot >= holds.length || !Atomics.load(holds, slot)) return;
    Atomics.add(holds, 1, 1); Atomics.notify(holds, 1);
    Atomics.wait(holds, slot, 1);
  };
  const ended = () => closing !== null && Atomics.load(closing, 0) === 1;
  const walkNumber = () => Atomics.add(walks, 0, 1) + 1;
  let read = null, built = null, model = null, shown = null, readAt = null, checkable = false, behind = false;
  const cache = readCache(), cards = cardCache(), outside = { known: new Map(), read: new Map(), model: new Map() };
  const jump = filesAndAgents(ended);
  let rows = null, hooks = {};
  const disk = new Map();
  function diskOf(sources) {
    const at = Date.now();
    let total = 0;
    for (const project of sources.flatMap(source => source.projects)) {
      if (!project.dir || ended()) continue;
      let kept = disk.get(project.dir);
      if (!kept || at - kept.at >= DISK_REMEASURE_MS) disk.set(project.dir, kept = { at, bytes: logbookBytes(project.dir, ended) });
      total += kept.bytes;
    }
    return Math.round(total / MB);
  }
  const got = new WeakMap();
  function gotOf(task) {
    const dir = logbookDir(configured, task), folder = pageTaskFolder(task.project.slice(task.project.indexOf("/") + 1), task.id), at = gotFiles(dir, folder, task).map(changedAt).join(), was = got.get(task);
    if (was?.at === at) return was.text;
    const text = gotLine(dir, folder, task);
    if (text) got.set(task, { at, text });
    return text;
  }
  let sent = null;
  const proposed = new Map();

  function planWatchers() {
    stop(3);
    read = built = model = shown = null;
    let folders = [];
    try { folders = watchPlan(configured, ended); } catch {}
    post({ type: "plan", plan: walkNumber(), folders, read: true });
  }

  function readAll(slot) {
    const [found, wanted] = outsideRound(outside.known, () => readBoardSources(configured, { duringRead: duringRead ?? (() => hold(slot)), providerRoots, cache, ended }));
    outside.read = wanted;
    for (const [index, source] of found.entries()) if (source.diagnostics.includes("ENOENT") && !lstatSync(configured[index].path, { throwIfNoEntry: false })) source.diagnostics = source.diagnostics.filter(message => message !== "ENOENT");
    return found;
  }

  function buildModel(from, now) {
    const [next, wanted] = outsideRound(outside.known, () => buildBoardModel(from, { now, landing, cards, booted }));
    outside.model = wanted;
    return next;
  }

  function readAndBuild({ now }) {
    let next, failed = false;
    readAt = now ?? new Date().toISOString();
    try {
      read = readAll(0);
      if (ended()) return;
      next = buildModel(read, readAt);
    } catch { failed = true; next = { ...buildBoardModel([], { now: readAt }), diagnostics: UNAVAILABLE }; }
    built = next; checkable = !failed && !next.changing.length; behind = false;
    report("full", failed);
  }

  function check({ now }) {
    if (!built || !checkable || behind) return post({ type: "checked" });
    let next;
    try { next = readAll(5); } catch { behind = true; return post({ type: "checked" }); }
    if (ended()) return;
    const change = readChange(cache, read, next);
    if (change === "cards") { behind = true; return post({ type: "checked" }); }
    if (change === "live") { read = next; built = buildModel(read, built.at); }
    readAt = now ?? new Date().toISOString();
    report(change, false);
  }

  function report(kind, failed) {
    if (ended()) return;
    const next = built;
    const shapes = Object.fromEntries((read ?? []).filter(source => source.hooks).map(source => [source.id, hookShape(source.hooks)]));
    post({ type: "built", kind, failed, diagnostics: next.diagnostics, changing: next.changing ?? [], hooks: shapes, outside: [...outside.read, ...outside.model] });
  }

  function publish({ seq, diagnostics, changing, own }) {
    hold(6);
    const key = JSON.stringify([diagnostics, changing, own]);
    if (shown?.built !== built || shown.key !== key) {
      const next = diagnostics.length ? { ...built, stale: true, oldRead: !own, diagnostics, changing }
        : changing.length && !own ? { ...built, stale: false, oldRead: "changing", changing: changing.map(item => ({ project: item.project, at: built.at })) }
        : { ...built, stale: false };
      const overview = { ...boardOverview(next), disk: diskOf(read ?? []) };
      overview.got = next.tasks.filter(task => ["merged", "concluded"].includes(task.state) && task.completedAt > Date.parse(next.at) - DONE_MS).map(task => ({ key: task.key, text: gotOf(task) }));
      for (const book of overview.agents) for (const run of book.runs) if (run.status === "failed") {
        if (ended()) return;
        const task = next.tasks.find(item => item.key === run.task.key), row = task?.runs.find(item => item.id === run.id), dir = task && logbookDir(configured, task);
        if (row) run.why = failureOf({ dir, task, run: row })?.text ?? null;
      }
      const designs = overview.needs.filter(need => need.design), same = need => designs.filter(other => other.task.key === need.task.key).length > 1;
      for (const need of designs) if (same(need)) need.version = versionOf(next.tasks.find(task => task.key === need.task.key), need.gate);
      const { at: _at, ...content } = overview, parts = modelParts(content), body = modelText(parts), tasks = {};
      for (const task of next.tasks) tasks[`${task.project.slice(task.project.indexOf("/") + 1)}/${task.id}`] ??= task.key;
      const facts = {
        shared: next.sources.filter(source => source.shared).map(source => source.id),
        projects: next.projects.map(project => ({ key: project.key, name: project.name, archived: !!project.archived, logbooks: project.logbooks ?? [] })),
        books: [...new Set(next.projects.flatMap(project => project.books ?? []).map(key => key.slice(key.indexOf("/") + 1)))],
        tasks,
      };
      const seed = agentRows(next).map(row => ({ source: row.source ?? null, logbook: row.logbook ?? null, runId: row.runId ?? null, slot: row.slot?.name ?? null, activity: row.activity }));
      shown = { built, key, model: next, parts, body, facts, seed, found: next.tasks.filter(task => !task.moved).map(findRow), next: overview.next };
    }
    model = shown.model;
    const event = bytes(`{"at":${JSON.stringify(readAt)},${shown.body.slice(1)}`), now = Date.now();
    let change = sent ? modelDelta(sent.parts, shown.parts, { from: sent.seq, at: readAt }) : { kind: "full" };
    if (change.kind === "delta" && change.text.length >= shown.body.length) change = { kind: "full" };
    if (change.kind !== "same") proposed.set(seq, shown.parts);
    const boundary = model.tasks.reduce((first, task) => {
      const at = task.completedAt === null ? NaN : task.completedAt + DONE_MS + 1;
      return Number.isFinite(at) && at > now ? Math.min(first, at) : first;
    }, Math.min(model.agents?.next > now ? model.agents.next : Infinity, shown.next > now ? shown.next : Infinity));
    post({ type: "published", seq, kind: change.kind, from: sent?.seq ?? null, delta: change.text ?? null, event, at: readAt, facts: shown.facts, rows: shown.seed, found: shown.found, boundary: Number.isFinite(boundary) ? boundary : null }, [event]);
  }

  function confirm({ seq, full = null, delta = null }) {
    const own = proposed.get(seq);
    for (const key of proposed.keys()) if (key <= seq) proposed.delete(key);
    if (own) sent = { seq, parts: own };
    else if (full) { const { at: _at, ...content } = JSON.parse(new TextDecoder().decode(full)); sent = { seq, parts: modelParts(content) }; }
    else { const change = delta && JSON.parse(delta); sent = change && sent?.seq === change.from ? { seq, parts: applyParts(sent.parts, change) } : null; }
  }

  function versionOf(task, gate) {
    const path = String(readJson(logbookDir(configured, task) ?? "", "gates", `${gate}.json`)?.design ?? "");
    return designsOf(pageTaskFolder(task.project.slice(task.project.indexOf("/") + 1), task.id)).find(({ name }) => `${path}/`.startsWith(`designs/${name}/`))?.label ?? null;
  }
  const titled = (folder, list) => { for (const page of list.pages.filter(({ name }) => ["page", "prototype"].includes(fileKind(name)) && !name.startsWith("designs/")).sort((a, b) => b.at - a.at).slice(0, TITLES)) page.title = pageTitle(folder, page.name); return list; };
  function taskAnswer(key) {
    const panel = model && taskPanel(model, key);
    if (!panel) return text(404, "This task is not on the board.");
    const task = model.tasks.find(item => item.key === key), dir = logbookDir(configured, task);
    const folder = pageTaskFolder(panel.logbook, task.id), files = { ...folder ? titled(folder, listPages(folder)) : { pages: null, more: false }, designs: designsOf(folder), recorded: recordedPages(task, folder) };
    const runs = panel.runs.map(run => ({ ...run, ...runFiles(dir, folder, task, run), ...(run.status === "failed" && { failure: failureOf({ dir, task, run: task.runs.find(item => item.id === run.id) }) }) }));
    const change = task.state === "merged" ? changeText(dir, folder, task, panel.runs) : undefined;
    return json(200, { ...panel, runs, files, brief: briefAbout(dir, task, panel.runs), ...(change !== undefined && { change }) });
  }

  function runAnswer(key, id) {
    const panel = model && taskPanel(model, key), run = panel?.runs.find(item => item.id === id);
    if (!run) return text(404, "This agent is not on the board.");
    const task = model.tasks.find(item => item.key === key), dir = logbookDir(configured, task), folder = pageTaskFolder(panel.logbook, task.id);
    return json(200, { at: panel.at, task: { key, name: panel.name, project: panel.project }, run: { ...run, ...runFiles(dir, folder, task, run), ...(run.status === "failed" && { failure: failureOf({ dir, task, run: task.runs.find(item => item.id === id) }) }) }, ...runAbout(dir, folder, task, run), log: panel.log.filter(event => event.who === id) });
  }

  function gateAnswer(key) {
    const at = key.lastIndexOf("/"), logbook = key.slice(0, at), id = key.slice(at + 1);
    const task = GATE.test(id) && model?.tasks.find(item => item.project === logbook && item.gateRows?.some(gate => gate.id === id));
    if (!task) return text(404, "This question is not on the board.");
    const gate = task.gateRows.find(row => row.id === id), source = configured.find(item => item.id === task.source);
    const dir = source && LOGBOOK.test(logbook) ? join(source.path, logbook.slice(logbook.indexOf("/") + 1)) : null, kept = dir ? readJson(dir, "gates", `${id}.json`) : null, message = kept?.message?.kind === "question" ? kept.message : null;
    const answered = jsonCell(gate.answered), picked = jsonCell(gate.picked), need = model.needsOwner.flatMap(item => item.reasons).find(reason => reason.key === key);
    return json(200, { key, id, logbook, task: { key: task.key, id: task.id, title: task.title }, project: task.projectName, default: gate.default || null, answer: gate.answer || null, answered: answered && { at: String(answered.at ?? ""), via: String(answered.via ?? ""), answer: answered.answer == null ? null : String(answered.answer) },
      picked: picked && { at: String(picked.at ?? ""), chief: String(picked.chief ?? "") }, owner: (gate.kind === "replace" && gate.chief) || task.owner?.id || gate.chief || null, text: need?.text ?? gateTitle(gate),
      message: message && { ...message, blocks: shownBlocks(message.blocks) }, material: gateMaterial({ model, dir, task, gate, message }) });
  }

  function guidesOf(key) {
    if (!model || key && !model.projects.some(project => project.key === key)) return text(404, "This project is not on the board.");
    return json(200, guidesAnswer({ plugin, model, dirOf: task => logbookDir(configured, task), key, now: Date.parse(readAt) }));
  }

  function readerAnswer(url, origin) {
    let page;
    try { page = guidePage({ plugin, url, origin, render }) ?? readerPage({ model, configured, url, origin, render }); } catch { return text(503, "The board cannot read this document now. Reload the page to try again."); }
    page ??= notFoundPage(url);
    return { status: page.status, type: "text/html; charset=utf-8", body: page.top + page.rest, policy: page.policy };
  }

  const answers = { task: ({ key }) => taskAnswer(key), run: ({ key, run }) => runAnswer(key, run), gate: ({ key }) => gateAnswer(key), guides: ({ key }) => guidesOf(key), find: async ({ words }) => json(200, await jump.find(words)), read: ({ url, origin }) => readerAnswer(url, origin) };
  async function ask({ id, kind, ...question }) {
    stop(2);
    let answer;
    try { answer = await answers[kind](question); }
    catch { answer = text(503, "The board snapshot is unavailable."); }
    const body = bytes(answer.body);
    post({ type: "answer", id, status: answer.status, kind: answer.type, body, policy: answer.policy ?? null }, [body]);
  }

  function seed(next) { ({ rows, hooks } = next); jump.hold(next.found); }

  function light({ hooks: ids, folders, at }) {
    if (!rows) return;
    let refresh = false;
    try {
      if (folders) {
        const walked = watchPlan(configured, ended), plan = walkNumber();
        hold(4);
        post({ type: "plan", plan, folders: walked });
      }
      for (const id of ids) {
        const notes = readHookNotes(configured.find(source => source.id === id).path);
        if (hooks[id] === undefined || hookShape(notes) !== hooks[id]) { refresh = true; continue; }
        for (const slot of notes.slots) for (const row of rows) if (row.source === id && row.slot === slot.name && row.activity !== slot.at) {
          if (row.activity === null || at - row.activity >= AGENT_QUIET_MS) refresh = true;
          row.activity = slot.at;
        }
      }
    } catch { refresh = true; }
    if (refresh) post({ type: "changed" });
  }

  const handlers = { outside: ({ values }) => { outside.known = new Map(values); }, build: planWatchers, read: readAndBuild, check, publish, sent: confirm, ask, seed, light, drop: () => { read = built = model = shown = null; }, close: () => port.close() };
  port.on("message", message => ended() ? port.close() : handlers[message.type](message));
  return { model: () => built, cards };
}

if (!isMainThread && workerData?.board) serve(parentPort, workerData.board);

export const OUTSIDE_READER = fileURLToPath(import.meta.url);
if (isMainThread && process.argv[1] === OUTSIDE_READER) {
  const due = JSON.parse(readFileSync(0, "utf8"));
  gitInOutsideReader();
  writeSync(1, "ready\n");
  for (const [key, kind] of due) writeSync(1, `${JSON.stringify([key, readOutside(kind, key)])}\n`);
}
