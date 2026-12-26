import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, writeSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isMainThread, parentPort, workerData } from "node:worker_threads";
import { AGENT_QUIET_MS, DAY, DONE_MS, applyParts, boardRead, readActions, readCache, readChange, readHookNotes, readBoardSources, readOutside, outsideRound, gitInOutsideReader, buildBoardModel, cardCache, boardOverview, boardStats, logbookBytes, modelDelta, modelParts, modelText, taskPanel, landingRule, optionsOf, pageTaskFolder } from "../sage-core/index.mjs";
import { readJson } from "./access.mjs";
import { gateMaterial } from "./material.mjs";
import { failureOf, taskFiles } from "./pages.mjs";
import { briefAbout, changeText, designSummary, gateTitle, gotLine, logbookDir, notFoundPage, readerPage, recordedPages, runFiles } from "./reader.mjs";

const MARKDOWN = await import("./markdown.mjs").then(module => module.renderMarkdown, () => null);
export const GATE = /^G[1-9]\d*$/, LOGBOOK = /^([A-Za-z0-9_-]{1,80})\/([a-z0-9-]+-[0-9a-f]{6})$/;
const UNAVAILABLE = [{ source: "board", board: true, message: "The board snapshot is unavailable." }];
const JSON_TYPE = "application/json; charset=utf-8", PLAIN = "text/plain; charset=utf-8";
const digest = text => createHash("sha256").update(text).digest("base64");
const bytes = text => new TextEncoder().encode(text).buffer;
const jsonCell = text => { try { const value = JSON.parse(text || "null"); return value && typeof value === "object" && !Array.isArray(value) ? value : null; } catch { return null; } };
const agentRows = model => {
  const all = [], walk = agent => { all.push(agent); for (const child of agent.children ?? []) walk(child); };
  for (const project of model?.agents?.projects ?? []) for (const agent of project.agents) walk(agent);
  return all;
};
const hookShape = notes => JSON.stringify([notes.present, notes.problem, notes.slots.map(slot => [slot.name, [...slot.marks].sort()]), notes.helpers]);
const json = (status, value) => ({ status, type: JSON_TYPE, body: JSON.stringify(value) });
const text = (status, words) => ({ status, type: PLAIN, body: `${words}\n` });

const DISK_REMEASURE_MS = 60_000;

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

export function serve(port, { configured, providerRoots = [], reader = false, duringRead = null, holds = null, walks, closing = null, booted }) {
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
  let read = null, built = null, model = null, shown = null, counted = null, readAt = null, checkable = false, behind = false;
  const cache = readCache(), cards = cardCache(), outside = { known: new Map(), read: new Map(), model: new Map() };
  let rows = null, hooks = {}, activity = new Map();
  const disk = new Map();
  function diskOf(sources) {
    const at = Date.now(), sizes = new Map();
    for (const project of sources.flatMap(source => source.projects)) {
      if (!project.dir || ended()) continue;
      let kept = disk.get(project.dir);
      if (!kept || at - kept.at >= DISK_REMEASURE_MS) disk.set(project.dir, kept = { at, bytes: logbookBytes(project.dir, ended) });
      sizes.set(project.key, kept.bytes);
    }
    return sizes;
  }
  let sent = null;
  const proposed = new Map();

  function planWatchers() {
    stop(3);
    read = built = model = shown = counted = null;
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
    if (counted?.built !== next) {
      const keys = [null, ...next.projects.map(project => project.key)], sizes = diskOf(read ?? []), numbers = keys.map(key => boardStats(next, key, sizes));
      counted = { built: next, keys, texts: numbers.map(item => JSON.stringify(item)), digest: digest(JSON.stringify(numbers.map(item => ({ ...item, at: null })))) };
    }
    const stats = counted.keys.map((key, i) => [key, bytes(counted.texts[i])]);
    const shapes = Object.fromEntries((read ?? []).filter(source => source.hooks).map(source => [source.id, hookShape(source.hooks)]));
    post({ type: "built", kind, failed, diagnostics: next.diagnostics, changing: next.changing ?? [], digest: counted.digest, stats, hooks: shapes, outside: [...outside.read, ...outside.model] }, stats.map(([, body]) => body));
  }

  function publish({ seq, diagnostics, changing, own, stats }) {
    hold(6);
    const key = JSON.stringify([diagnostics, changing, own, stats]);
    if (shown?.built !== built || shown.key !== key) {
      const next = diagnostics.length ? { ...built, stale: true, oldRead: !own, diagnostics, changing }
        : changing.length && !own ? { ...built, stale: false, oldRead: "changing", changing: changing.map(item => ({ project: item.project, at: built.at })) }
        : { ...built, stale: false };
      const overview = { ...boardOverview(next), stats }, folderOf = task => pageTaskFolder(task.project.slice(task.project.indexOf("/") + 1), task.id);
      overview.got = next.tasks.filter(task => ["merged", "concluded"].includes(task.state) && task.completedAt > Date.parse(next.at) - DAY).map(task => ({ key: task.key, text: gotLine(logbookDir(configured, task), folderOf(task), task) }));
      for (const book of overview.agents) for (const run of book.runs) if (run.status === "failed" || run.role === "arena-judge") {
        if (ended()) return;
        const task = next.tasks.find(item => item.key === run.task.key), row = task?.runs.find(item => item.id === run.id), dir = task && logbookDir(configured, task);
        if (row && run.status === "failed") run.why = failureOf({ dir, task, run: row })?.text ?? null;
        if (row && run.role === "arena-judge") run.report = runFiles(dir, folderOf(task), task, row).report;
      }
      const { at: _at, ...content } = overview, parts = modelParts(content), body = modelText(parts), tasks = {};
      for (const task of next.tasks) tasks[`${task.project.slice(task.project.indexOf("/") + 1)}/${task.id}`] ??= task.key;
      const facts = {
        shared: next.sources.filter(source => source.shared).map(source => source.id),
        projects: next.projects.map(project => ({ key: project.key, name: project.name, archived: !!project.archived, logbooks: project.logbooks ?? [] })),
        books: [...new Set(next.projects.flatMap(project => project.books ?? []).map(key => key.slice(key.indexOf("/") + 1)))],
        tasks,
      };
      const seed = agentRows(next).map(row => ({ source: row.source ?? null, logbook: row.logbook ?? null, runId: row.runId ?? null, slot: row.slot?.name ?? null, activity: row.activity }));
      shown = { built, key, model: next, parts, body, facts, seed, next: overview.next };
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
    post({ type: "published", seq, kind: change.kind, from: sent?.seq ?? null, delta: change.text ?? null, event, at: readAt, facts: shown.facts, rows: shown.seed, boundary: Number.isFinite(boundary) ? boundary : null }, [event]);
  }

  function confirm({ seq, full = null, delta = null }) {
    const own = proposed.get(seq);
    for (const key of proposed.keys()) if (key <= seq) proposed.delete(key);
    if (own) sent = { seq, parts: own };
    else if (full) { const { at: _at, ...content } = JSON.parse(new TextDecoder().decode(full)); sent = { seq, parts: modelParts(content) }; }
    else { const change = delta && JSON.parse(delta); sent = change && sent?.seq === change.from ? { seq, parts: applyParts(sent.parts, change) } : null; }
  }

  function taskAnswer(key) {
    const panel = model && taskPanel(model, key);
    if (!panel) return text(404, "This task is not on the board.");
    const task = model.tasks.find(item => item.key === key), dir = logbookDir(configured, task);
    const folder = pageTaskFolder(panel.logbook, task.id), files = { ...taskFiles({ dir, logbook: panel.logbook, task: task.id, runs: panel.runs }), designs: designSummary(panel.logbook, task.id), recorded: recordedPages(task, folder) };
    const runs = panel.runs.map(run => ({ ...run, ...runFiles(dir, folder, task, run), ...(run.status === "failed" && { failure: failureOf({ dir, task, run: task.runs.find(item => item.id === run.id) }) }) }));
    const change = task.state === "merged" ? changeText(dir, folder, task, panel.runs) : undefined;
    return json(200, { ...panel, runs, files, brief: briefAbout(dir, task, panel.runs), ...(change !== undefined && { change }) });
  }

  function gateAnswer(key) {
    const at = key.lastIndexOf("/"), logbook = key.slice(0, at), id = key.slice(at + 1);
    const task = GATE.test(id) && model?.tasks.find(item => item.project === logbook && item.gateRows?.some(gate => gate.id === id));
    if (!task) return text(404, "This question is not on the board.");
    const gate = task.gateRows.find(row => row.id === id), source = configured.find(item => item.id === task.source);
    let kept = null;
    try { kept = source && LOGBOOK.test(logbook) ? readJson(join(source.path, logbook.slice(logbook.indexOf("/") + 1), "gates"), `${id}.json`, 1 << 20) : null; } catch {}
    const answered = jsonCell(gate.answered), picked = jsonCell(gate.picked), need = model.needsOwner.flatMap(item => item.reasons).find(reason => reason.key === key);
    return json(200, { key, id, logbook, task: { key: task.key, id: task.id, title: task.title }, project: task.projectName, question: String(gate.question ?? ""), options: optionsOf(gate),
      recommendation: gate.recommendation || null, default: gate.default || null, at: gate.at || null, answer: gate.answer || null, answered: answered && { at: String(answered.at ?? ""), via: String(answered.via ?? ""), answer: answered.answer == null ? null : String(answered.answer) },
      picked: picked && { at: String(picked.at ?? ""), chief: String(picked.chief ?? "") }, digest: need?.digest ?? null, owner: (gate.kind === "replace" && gate.chief) || task.owner?.id || gate.chief || null, takeover: gate.kind === "replace", text: need?.text ?? gateTitle(gate),
      message: kept?.message?.kind === "question" ? kept.message : null, run: /^R[1-9]\d*$/.test(gate.run ?? "") ? gate.run : null,
      material: gateMaterial({ model, task, gate, message: kept?.message?.kind === "question" ? kept.message : null }) });
  }

  function readerAnswer(url, origin) {
    let page;
    try { page = readerPage({ model, configured, url, origin, render }); } catch { return text(503, "The board cannot read this document now. Reload the page to try again."); }
    page ??= notFoundPage(url);
    return { status: page.status, type: "text/html; charset=utf-8", body: page.top + page.rest, policy: page.policy };
  }

  function actionsAnswer(url) {
    const mark = url.indexOf("?"), path = mark === -1 ? url : url.slice(0, mark), query = new URLSearchParams(mark === -1 ? "" : url.slice(mark + 1));
    const run = /^\/api\/actions\/(R[1-9]\d{0,8})$/.exec(path)?.[1], book = [...query.keys()].join(" ") === "logbook" ? LOGBOOK.exec(query.get("logbook")) : null;
    const project = run && book && read?.find(source => source.id === book[1])?.projects.find(item => item.key === book[0] && !item.old);
    if (!project?.tables.runs?.some(item => item.id === run)) return text(404, "This run is not on the board.");
    const dir = join(configured.find(source => source.id === book[1]).path, book[2]);
    try { return json(200, { logbook: book[0], run, ...readActions(dir, run) }); } catch (error) {
      return ["ELOOP", "ENOTDIR"].includes(error.code) ? text(403, "The board does not open links: this run's action file or its folder is a link or not a plain file.") : text(503, "The board cannot read this run's actions now. Try again.");
    }
  }

  function ask({ id, kind, key, url, origin }) {
    stop(2);
    let answer;
    try { answer = kind === "task" ? taskAnswer(key) : kind === "gate" ? gateAnswer(key) : kind === "read" ? readerAnswer(url, origin) : actionsAnswer(url); }
    catch { answer = text(503, "The board snapshot is unavailable."); }
    const body = bytes(answer.body);
    post({ type: "answer", id, status: answer.status, kind: answer.type, body, policy: answer.policy ?? null }, [body]);
  }

  function seed({ rows: next, hooks: shapes }) {
    const known = activity, books = new Set();
    rows = next; hooks = shapes; activity = new Map();
    for (const row of rows) if (row.logbook && row.runId) {
      const key = `${row.logbook}/${row.runId}`;
      activity.set(key, { activity: row.activity, now: known.get(key)?.now ?? null });
      if (!known.has(key)) books.add(row.logbook);
    }
    post({ type: "activity", all: Object.fromEntries(activity), books: [...books] });
  }

  function light({ hooks: ids, books, folders, at }) {
    if (!rows) return;
    const changes = {};
    let refresh = false;
    const update = (key, change) => {
      const entry = activity.get(key), next = { ...entry, ...change };
      if (JSON.stringify(next) !== JSON.stringify(entry)) { activity.set(key, next); changes[key] = next; }
    };
    try {
      if (folders) {
        const walked = watchPlan(configured, ended), plan = walkNumber();
        hold(4);
        post({ type: "plan", plan, folders: walked });
      }
      for (const id of ids) {
        const notes = readHookNotes(configured.find(source => source.id === id).path);
        if (hooks[id] === undefined || hookShape(notes) !== hooks[id]) { refresh = true; continue; }
        for (const slot of notes.slots) for (const row of rows.filter(row => row.source === id && row.slot === slot.name)) {
          const key = row.logbook && row.runId ? `${row.logbook}/${row.runId}` : null, was = key ? activity.get(key)?.activity : row.activity;
          if (was === undefined || was === slot.at) continue;
          if (was === null || at - was >= AGENT_QUIET_MS) refresh = true;
          if (key) update(key, { activity: slot.at });
        }
      }
      for (const book of books) {
        const source = configured.find(item => book.startsWith(`${item.id}/`)), dir = join(source.path, book.slice(source.id.length + 1));
        for (const key of activity.keys()) if (key.startsWith(`${book}/`) && /^R[1-9]\d*$/.test(key.slice(book.length + 1))) {
          if (ended()) return;
          let now = null;
          try { now = readActions(dir, key.slice(book.length + 1), 1).actions[0] ?? null; } catch {}
          update(key, { now });
        }
      }
    } catch { refresh = true; }
    post({ type: "activity", changes, refresh });
  }

  const handlers = { outside: ({ values }) => { outside.known = new Map(values); }, build: planWatchers, read: readAndBuild, check, publish, sent: confirm, ask, seed, light, drop: () => { read = built = model = shown = counted = null; }, close: () => port.close() };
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
