import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, readdirSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { createHash } from "node:crypto";
import { validateObservations } from "./observations.mjs";
import { logbookSettings } from "./logbook-fields.mjs";
import { MILESTONE_ID, TASK_ID, checkMilestones, renameRows } from "./milestone-rules.mjs";
import { BINDING_COLUMNS, LOGBOOK_FOLDER, bindingRow, checkoutLine, githubRemote, gone, linkedRows, ownerOf, plainName } from "./shared-root.mjs";
import { CHIEF, chiefsWhole } from "./chiefs.mjs";
import { LIVE_FOLDER, NAMES_FILE, chiefNames, liveRecord } from "./chief-live.mjs";
import { MOVES } from "./shared-root.mjs";
import { DESIGNS_FOLDER, MANIFEST } from "./design-copy.mjs";
import { CHECKOUT_FACTS } from "./checkout-facts.mjs";
import { USERS_FOLDER } from "./pull-request.mjs";

const parseJson = text => { try { return JSON.parse(text); } catch { throw new Error("invalid JSON"); } };
const MAX_FILE = 4 * 1024 * 1024;
const MAX_LOGBOOK_READ = 16 * 1024 * 1024;
const OVER_LIMIT = "logbook read limit exceeded";
const TASK_STATES = new Set("framed designing awaiting-you briefed building held reviewing repairing replan verifying verified pr-ready merged concluded abandoned".split(" "));
const TABLES = {
  tasks: "id title size risk route state branch pr round keys",
  runs: "id task role round candidate branch status tokens report started ended",
  findings: "task key round source severity summary triage reason status",
  ledger: "task pr sha kind cycle run at",
  gates: "id task question options recommendation default answer at",
  decisions: "at task decision why",
  milestones: "id name goal pilot gate at",
  releases: "name goal at",
};

let round = null;
const goOn = () => { if (round?.ended?.()) throw new Error("the board stopped during the read"); };
export const readCache = () => ({ kept: new Map(), changed: new Set(), reads: 0 });
const OUTSIDE = {
  gone: path => gone({ root: path }),
  remotes: path => { try { return parsed(path, null, githubRemotes); } catch (error) { return ["ENOENT", "ENOTDIR"].includes(error.code) ? {} : null; } },
  ...Object.fromEntries(Object.entries(CHECKOUT_FACTS).map(([kind, read]) => [kind, key => read(...JSON.parse(key).slice(1))])),
};
export const readOutside = (kind, key) => OUTSIDE[kind](key);
const PLACE = { gone: path => path.replace(/\/\.git$/, ""), remotes: path => dirname(dirname(path)) };
export const outsidePlace = (kind, key) => PLACE[kind]?.(key) ?? JSON.parse(key)[1];
let outsideReads = null;
export function outsideRound(known, work) {
  outsideReads = { known, wanted: new Map(), uses: 0, misses: 0 };
  try { return [work(), outsideReads.wanted]; } finally { outsideReads = null; }
}
export const outsideCounts = () => ({ uses: outsideReads?.uses ?? 0, misses: outsideReads?.misses ?? 0 });
function outside(kind, key, fallback) {
  if (!outsideReads) return readOutside(kind, key);
  outsideReads.wanted.set(key, kind);
  outsideReads.uses++;
  if (outsideReads.known.has(key)) return outsideReads.known.get(key);
  outsideReads.misses++;
  return fallback;
}
export const checkoutFact = (kind, args, fallback) => outside(kind, JSON.stringify([kind, ...args]), fallback);
const goneAt = path => outside("gone", path, false);
const goneRow = row => goneAt(row.root), checkoutGone = ({ root }) => goneAt(join(root, ".git"));
function touch(path, entry, old) {
  if (!round) return entry;
  round.touched.set(path, entry);
  if (entry !== old) round.cache.changed.add(entry.kind);
  return entry;
}
const note = (path, kind, value) => { const old = round?.cache.kept.get(path); return touch(path, old?.value === value ? old : { kind, value }, old); };

function regularBytes(file, budget) {
  goOn();
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = fstatSync(fd);
    if (!before.isFile() || before.size > MAX_FILE) throw new Error("not a bounded regular file");
    if (budget && before.size > budget.remaining) { budget.over = true; throw new Error(OVER_LIMIT); }
    if (budget) budget.remaining -= before.size;
    const id = `${before.dev}:${before.ino}:${before.size}:${before.mtimeMs}`, old = round?.cache.kept.get(file);
    if (old?.id === id) return touch(file, old, old);
    const buffer = Buffer.alloc(Math.min(MAX_FILE + 1, before.size + 1));
    let bytes = 0, count;
    while (bytes < buffer.length && (count = readSync(fd, buffer, bytes, buffer.length - bytes, null)) > 0) bytes += count;
    if (bytes > MAX_FILE) throw new Error("file exceeds the read limit");
    const data = buffer.subarray(0, bytes);
    const after = fstatSync(fd);
    if (bytes !== before.size || before.size !== after.size || before.mtimeMs !== after.mtimeMs) throw new Error("file changed during the read");
    if (round) round.cache.reads++;
    if (old?.bytes?.equals(data)) return touch(file, Object.assign(old, { id }), old);
    return touch(file, { id, bytes: data, kind: kindOf(file) }, old);
  } finally { closeSync(fd); }
}

function parsed(file, budget, parse, { raw = false, since } = {}) {
  const entry = regularBytes(file, budget);
  if (!entry.parsed || since !== undefined && !(since >= entry.parsed.since)) {
    try { entry.parsed = { value: parse(raw ? entry.bytes : new TextDecoder("utf-8", { fatal: true }).decode(entry.bytes)), since }; }
    catch (error) { entry.parsed = since === undefined ? { error } : null; throw error; }
  }
  if (entry.parsed.error) throw entry.parsed.error;
  return entry.parsed.value;
}

const table = (file, name, budget, expected) => parsed(file, budget, text => tableRows(text, name, expected));
function tableRows(text, name, expected = TABLES[name]) {
  const [[header] = [], ...lines] = text.replace(/^\uFEFF/, "").split(/\r?\n/).map((line, i) => [line, i + 1]).filter(([line]) => line);
  const columns = header?.split("\t") ?? [];
  if (new Set(columns).size !== columns.length || !expected.split(" ").every(c => columns.includes(c))) throw new Error("damaged table header");
  const identities = new Set();
  const rows = lines.map(([line, number]) => {
    const cells = line.split("\t");
    if (cells.length !== columns.length) throw new Error(`line ${number} has ${cells.length} cell${cells.length === 1 ? "" : "s"}, and its header has ${columns.length}`);
    const row = Object.fromEntries(columns.map((column, i) => [column, cells[i]]));
    if (name === "tasks") {
      if (!TASK_ID.test(row.id) || identities.has(row.id) || !TASK_STATES.has(row.state)) throw new Error("damaged task identity or state");
      identities.add(row.id);
      if (row.milestone && !MILESTONE_ID.test(row.milestone)) row.milestone = "?";
    }
    return row;
  });
  return name === "milestones" ? checkMilestones(rows, lines.map(([, number]) => number)) : rows;
}

function sheet(text) {
  const [header = "", ...lines] = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean);
  const cols = header.split("\t");
  return { cols, lines, rows: lines.map(line => Object.fromEntries(cols.map((column, i) => [column, line.split("\t")[i] ?? ""]))) };
}
const exact = (sheet, columns) => sheet.cols.join("\t") === columns.join("\t") && sheet.lines.every(line => line.split("\t").length === columns.length);
const damaged = () => new Error("damaged table");

const REPOSITORY = String.raw`([A-Za-z0-9][A-Za-z0-9-]*)\/([\w-][\w.-]*?)`;
export const githubRepository = value => new RegExp(String.raw`^https:\/\/github\.com\/${REPOSITORY}$`).test(value) ? value : null;

function githubRemotes(config) {
  const found = { origin: null, upstream: null };
  let remote = null;
  for (const line of config.split(/\r?\n/)) {
    const section = /^\s*\[([^\]]*)\]/.exec(line);
    if (section) { remote = /^remote\s+"(origin|upstream)"$/.exec(section[1].trim())?.[1] ?? null; continue; }
    const url = remote && !found[remote] && /^\s*url\s*=\s*(\S+)\s*$/.exec(line)?.[1];
    const repository = url && githubRemote(url);
    if (repository) found[remote] = `https://github.com/${repository}`;
  }
  return found;
}

export function logbookIdentity(directory, budget = null, into = { diagnostics: [], warnings: [] }, bound = undefined) {
  const found = { checkout: undefined, repository: null, upstream: null, archived: false };
  if (bound !== undefined) found.checkout = bound ?? undefined;
  else try { found.checkout = parsed(join(directory, "checkout.txt"), budget, checkoutLine); }
  catch (error) { if (error.code !== "ENOENT") into.diagnostics.push(`checkout: ${error.code ?? error.message}`); }
  const config = isAbsolute(found.checkout ?? "") ? join(found.checkout, ".git", "config") : null;
  const remotes = config ? outside("remotes", config, null) : {};
  if (!remotes) found.remoteUnread = true;
  found.repository = remotes?.origin ?? null;
  found.upstream = remotes?.upstream ?? null;
  try {
    const settings = parsed(join(directory, "config.json"), budget, text => logbookSettings(parseJson(text)));
    if (settings.name !== null) found.displayName = settings.name;
    found.archived = settings.archived;
    into.warnings.push(...settings.warnings);
  } catch (error) { if (error.code !== "ENOENT") into.warnings.push(`config: ${error.code ?? error.message}`); }
  if (found.checkout === undefined) delete found.checkout;
  return found;
}

const MAX_SLOTS = 64, MAX_MARKS = 64, MAX_NOTES = 4096;
function folder(path) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isDirectory()) throw Object.assign(new Error("not a folder"), { code: stat.isSymbolicLink() ? "ELOOP" : "ENOTDIR" });
  return readdirSync(path);
}
const SLOT = /^slot-[1-9]\d{0,3}$/, HELPER_NOTE = /^(started|stopped)-([0-9a-f]{64})\.(R[1-9]\d*)$/;
const hookNote = ([inner, name, mark, ...deeper]) => inner === undefined || inner === "slots" && (name === undefined || SLOT.test(name) && !deeper.length) || inner === "helpers" && (name === undefined || HELPER_NOTE.test(name) && mark === undefined);
export function readHookNotes(root) {
  const notes = { present: false, slots: [], helpers: [], problem: null };
  try {
    const hooks = join(root, ".hooks");
    if (folder(hooks) === null) return notes;
    const names = folder(join(hooks, "slots"));
    if (names === null) return notes;
    notes.present = true;
    const slots = names.filter(name => SLOT.test(name));
    if (slots.length > MAX_SLOTS) throw Object.assign(new Error("too many slots"), { code: "E2BIG" });
    for (const name of slots) {
      const path = join(hooks, "slots", name), stat = lstatSync(path, { throwIfNoEntry: false });
      if (!stat?.isDirectory()) continue;
      let marks;
      try { marks = readdirSync(path); } catch (error) { if (error.code === "ENOENT") continue; throw error; }
      if (marks.length > MAX_MARKS) throw Object.assign(new Error("too many marks"), { code: "E2BIG" });
      notes.slots.push({ name, marks, at: stat.mtimeMs });
    }
    const helpers = folder(join(hooks, "helpers")) ?? [];
    if (helpers.length > MAX_NOTES) throw Object.assign(new Error("too many notes"), { code: "E2BIG" });
    for (const name of helpers) {
      const note = HELPER_NOTE.exec(name);
      if (!note) continue;
      const at = note[1] === "stopped" ? lstatSync(join(hooks, "helpers", name), { throwIfNoEntry: false })?.mtimeMs ?? null : null;
      notes.helpers.push({ lead: note[2], run: note[3], stopped: note[1] === "stopped", at });
    }
  } catch (error) { Object.assign(notes, { slots: [], helpers: [], problem: error.code ?? error.message }); }
  return notes;
}

const ACTION_TAIL = 8 * 1024, ACTION_KEYS = "v at run tool kind target call mark";
const ACTION_KINDS = new Set("file search command web agent message mcp other end".split(" ")), ACTION_MARKS = new Set(["ok", "refused", "failed", "end"]);
const actionOf = (line, run) => {
  let record;
  try { record = JSON.parse(line); } catch { return null; }
  const fine = record && typeof record === "object" && !Array.isArray(record) && Object.keys(record).sort().join(" ") === ACTION_KEYS.split(" ").sort().join(" ")
    && record.v === 1 && typeof record.at === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(record.at) && !Number.isNaN(Date.parse(record.at))
    && record.run === run && typeof record.tool === "string" && /^[A-Za-z][\w.:-]{0,63}$/.test(record.tool) && ACTION_KINDS.has(record.kind)
    && (record.target === null || typeof record.target === "string" && record.target.length <= 80 && !/[\p{Cc}\p{Cf}]/u.test(record.target))
    && typeof record.call === "string" && /^[0-9a-f]{8}$/.test(record.call) && ACTION_MARKS.has(record.mark);
  return fine ? record : null;
};
export function readActions(logbook, run, limit = 20) {
  if (!/^R[1-9]\d*$/.test(run)) throw new TypeError("an action file belongs to one run, R<n>");
  const dir = join(logbook, "actions"), found = { actions: [], dropped: 0 };
  const plain = (stat, what) => { if (stat && (!stat.isDirectory() || stat.isSymbolicLink())) throw Object.assign(new Error(`${what} is not a folder`), { code: stat.isSymbolicLink() ? "ELOOP" : "ENOTDIR" }); return stat; };
  const identity = () => { const book = plain(lstatSync(logbook), "the logbook"), stat = plain(lstatSync(dir, { throwIfNoEntry: false }), "actions"); return stat && `${book.dev}:${book.ino}/${stat.dev}:${stat.ino}`; };
  const before = identity();
  if (!before) return found;
  let fd;
  try { fd = openSync(join(dir, `${run}.jsonl`), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); }
  catch (error) { if (error.code === "ENOENT") return found; throw error; }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1) throw Object.assign(new Error("the action file is not one regular file"), { code: "ELOOP" });
    if (identity() !== before) throw Object.assign(new Error("actions changed during the read"), { code: "ELOOP" });
    const start = Math.max(0, stat.size - ACTION_TAIL), buffer = Buffer.alloc(stat.size - start);
    let bytes = 0, count;
    while (bytes < buffer.length && (count = readSync(fd, buffer, bytes, buffer.length - bytes, start + bytes)) > 0) bytes += count;
    const lines = buffer.subarray(0, bytes).toString("utf8").split("\n");
    if (start > 0) lines.shift();
    lines.pop();
    for (const line of lines) { const record = actionOf(line, run); if (record) found.actions.push(record); else found.dropped++; }
    found.actions = found.actions.slice(-limit);
    return found;
  } finally { closeSync(fd); }
}

const SOURCE_FILES = new Set(["config.json", "bindings.tsv"]);
export const PARTS = [
  ...[...Object.keys(TABLES), "programs", "chiefs", "sources"].map(name => ({ name: `${name}.tsv`, kind: "cards" })),
  ...["observations.json", "instruction-evidence.json", "checkout.txt", "config.json", "moved.json", DESIGNS_FOLDER].map(name => ({ name, kind: "cards" })),
  { name: NAMES_FILE, kind: "live" },
  { name: LIVE_FOLDER, files: [CHIEF, ".json"], kind: "live" },
  { name: "kept", files: [/^R[1-9]\d*$/, ".json"], kind: "publish" },
  { name: "reports", files: [/^R[1-9]\d*$/, ".md"], kind: "publish" },
  { name: USERS_FOLDER, files: [/^T[1-9]\d*$/, ".md"], kind: "publish" },
  { name: "review-pending.json", kind: "transaction" },
  ...["usage-requests", "replace-requests"].map(name => ({ name, files: [/./, ""], kind: "transaction" })),
];
const PART = new Map(PARTS.map(part => [part.name, part]));
const kindOf = path => {
  const [book, folder, name] = path.split(sep).slice(-3), inner = PART.get(folder);
  const part = LOGBOOK_FOLDER.test(folder) ? PART.get(name) : LOGBOOK_FOLDER.test(book) && inner?.files && named(inner.files, name) ? inner : null;
  return part?.kind === "live" ? "live" : "cards";
};
const named = ([id, end], name) => name.endsWith(end) && id.test(name.slice(0, -end.length));
export function boardRead(parts) {
  const [top, inner, name, ...deeper] = parts;
  if (top === undefined) return "folder";
  if (top === ".hooks") return hookNote(parts.slice(1)) ? "light" : null;
  if (LOGBOOK_FOLDER.test(top) && inner === "actions") return "light";
  if (top === MOVES) return inner === undefined ? "folder" : name === undefined && named([LOGBOOK_FOLDER, ".json"], inner) ? "read" : null;
  if (!LOGBOOK_FOLDER.test(top)) return inner === undefined && SOURCE_FILES.has(top) ? "read" : null;
  if (inner === undefined) return "folder";
  const part = PART.get(inner), kind = part?.kind === "publish" ? "publish" : "read";
  if (!part || part.kind === "transaction") return null;
  if (name === undefined) return part.files ? "folder" : kind;
  return !deeper.length && part.files && named(part.files, name) ? kind : null;
}

export const SHARED = "shared";
export const hookProvider = source => source.hookProvider ?? source.provider ?? null;
const MAX_ATTEMPTS = 3, MAX_OLD = 16;
function fingerprint(directory) {
  const stat = path => { try { const s = lstatSync(path); return `${s.ino}:${s.size}:${s.mtimeMs}`; } catch (error) { return error.code; } };
  const names = path => { try { const list = readdirSync(path); return list.length > 65536 ? `${list.length}` : list.sort(); } catch (error) { return error.code; } };
  return JSON.stringify([stat(directory), ...PARTS.filter(part => part.kind !== "publish").map(({ name, files, kind }) => {
    const path = join(directory, name), list = files ? names(path) : null;
    return !files ? stat(path) : kind === "transaction" || !Array.isArray(list) ? list : list.filter(file => named(files, file)).map(file => `${file}=${stat(join(path, file))}`);
  })]);
}
const CHANGED = /changed during the read$/;
export function readChange(cache, before, after) {
  const problems = read => JSON.stringify(read.map(source => [source.id, source.diagnostics, source.projects.map(project => [project.key, project.diagnostics, !!project.changing])]));
  if (cache.changed.has("cards") || problems(before) !== problems(after)) return "cards";
  return cache.changed.has("live") ? "live" : "same";
}
export const changedPart = message => message === "project changed during the read" ? "the whole logbook"
  : message.startsWith("artifact ") ? message.split(":")[0] : { observations: "observations.json", checkout: "checkout.txt" }[message.split(":")[0]] ?? `${message.split(":")[0]}.tsv`;

function readLogbook(directory, project, budget, { now, bound, chiefs = true, duringRead, attempt }) {
  const before = lstatSync(directory);
  const evidenceFile = join(directory, "instruction-evidence.json");
  try {
    const evidence = lstatSync(evidenceFile, { throwIfNoEntry: false });
    project.instructionEvidenceVersion = evidence ? `${evidence.ino}:${evidence.size}:${evidence.mtimeMs}` : null;
  } catch (error) { project.instructionEvidenceVersion = error.code; }
  note(evidenceFile, "cards", project.instructionEvidenceVersion);
  let none = false;
  for (const name of Object.keys(TABLES)) {
    try { project.tables[name] = table(join(directory, `${name}.tsv`), name, budget); }
    catch (error) {
      if (name === "releases" && error.code === "ENOENT") project.tables.releases = [];
      else if (name === "milestones" && error.code === "ENOENT" && !(project.tables.tasks ?? []).some(task => task.milestone || (task.program && !lstatSync(join(directory, "programs.tsv"), { throwIfNoEntry: false })))) project.tables.milestones = [], none = true;
      else project.diagnostics.push(`${name}: ${error.code ?? error.message}`);
    }
  }
  let programs;
  try { programs = table(join(directory, "programs.tsv"), "programs", budget, TABLES.milestones); }
  catch (error) { if (error.code !== "ENOENT") project.diagnostics.push(`programs: ${error.code ?? error.message}`); }
  if (programs) {
    const [tasks = [], decisions = [], gates = [], milestones] = ["tasks", "decisions", "gates", "milestones"].map(name => project.tables[name]);
    Object.assign(project.tables, renameRows({ tasks, decisions, gates, milestones: none ? undefined : milestones, programs }, ""));
    try { checkMilestones(project.tables.milestones); }
    catch (error) { delete project.tables.milestones; project.diagnostics.push(`milestones: ${error.message}`); }
  }
  const moved = (project.tables.tasks ?? []).filter(task => task.moved), gone = new Set(moved.map(task => task.milestone).filter(Boolean));
  if (moved.length) project.tables.tasks = project.tables.tasks.filter(task => !task.moved).map(task => gone.has(task.milestone) ? { ...task, milestone: "" } : task);
  if (gone.size && project.tables.milestones) project.tables.milestones = project.tables.milestones.filter(milestone => !gone.has(milestone.id));
  project.chiefs = [];
  if (chiefs) try {
    project.chiefs = parsed(join(directory, "chiefs.tsv"), budget, text => { const found = sheet(text); if (!chiefsWhole(found.cols, found.lines, found.rows)) throw damaged(); return found.rows; });
  } catch (error) { if (error.code !== "ENOENT") { project.chiefs = null; project.diagnostics.push(`chiefs: ${error.code ?? error.message}`); } }
  project.chiefLive = {}, project.chiefNames = {};
  if (project.chiefs?.length) {
    try {
      const files = new Set(folder(join(directory, LIVE_FOLDER)) ?? []);
      for (const { id } of project.chiefs.filter(row => files.has(`${row.id}.json`))) {
        try {
          project.chiefLive[id] = parsed(join(directory, LIVE_FOLDER, `${id}.json`), budget, text => {
            const record = liveRecord(parseJson(text));
            if (!record) throw new Error("not a JSON object");
            return record;
          });
        } catch (error) { project.warnings.push(`${LIVE_FOLDER}/${id}.json: ${error.code ?? error.message}`); }
      }
    } catch (error) { project.warnings.push(`${LIVE_FOLDER}: ${error.code ?? error.message}`); }
    try {
      const { names, bad } = parsed(join(directory, NAMES_FILE), budget, text => chiefNames(parseJson(text)));
      project.chiefNames = names;
      project.warnings.push(...bad.map(problem => `${NAMES_FILE}: ${problem}`));
    } catch (error) { if (error.code !== "ENOENT") project.warnings.push(`${NAMES_FILE}: ${error.code ?? error.message}`); }
  }
  try { project.observations = parsed(join(directory, "observations.json"), budget, text => validateObservations(parseJson(text), { now }), { since: now }); }
  catch (error) {
    project.observations = { version: 1, records: [] };
    if (error.code !== "ENOENT") project.diagnostics.push(`observations: ${error.code ?? error.message}`);
  }
  Object.assign(project, logbookIdentity(directory, budget, project, bound));
  if (bound !== undefined) {
    const checkouts = [...new Set((project.tables.runs ?? []).map(run => run.checkout).filter(path => path && isAbsolute(path)))];
    project.goneCheckouts = checkouts.slice(0, 64).filter(root => checkoutGone({ root }));
    project.uncheckedCheckouts = checkouts.slice(64);
  }
  project.contents = {};
  for (const record of project.observations.records.filter(record => record.kind === "artifact" && record.data.path)) {
    try {
      if (!(project.tables.tasks ?? []).some(task => task.id === record.task)) throw new Error("artifact has no recorded task");
      const parts = record.data.path.split("/");
      const parents = parts.slice(0, -1).map((_, i) => join(directory, ...parts.slice(0, i + 1)));
      const identities = parents.map(path => { const stat = lstatSync(path); if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("artifact parent is not a directory"); return `${stat.dev}:${stat.ino}`; });
      const { sha256, content, problem } = parsed(join(directory, ...parts), budget, data => ({ sha256: createHash("sha256").update(data).digest("hex"), ...artifactContent(parts.at(-1), data) }), { raw: true });
      if (sha256 !== record.data.sha256) throw new Error("artifact digest does not match");
      for (const [i, path] of parents.entries()) { const stat = lstatSync(path); if (`${stat.dev}:${stat.ino}` !== identities[i] || !stat.isDirectory()) throw new Error("artifact parent changed during the read"); }
      if (problem) throw problem;
      project.contents[record.id] = content;
    } catch (error) { project.diagnostics.push(`artifact ${record.id}: ${error.code ?? error.message}`); }
  }
  try { project.designs = approvedDesigns(directory, budget, project); } catch (error) { project.designs = []; project.warnings.push(`${DESIGNS_FOLDER}: ${error.code ?? error.message}`); }
  duringRead?.(project.key, attempt);
  const after = lstatSync(directory);
  if (after.dev !== before.dev || after.ino !== before.ino || !after.isDirectory() || after.isSymbolicLink()) {
    project.tables = {}; project.contents = {}; project.observations = { version: 1, records: [] }; project.diagnostics.push("project changed during the read");
  }
  return project;
}

function artifactContent(name, data) {
  if (/\.(md|txt)$/i.test(name)) { try { return { content: { kind: "text", text: new TextDecoder("utf-8", { fatal: true }).decode(data), verified: true } }; } catch (problem) { return { problem }; } }
  const mime = data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? "image/png" : data[0] === 255 && data[1] === 216 && data[2] === 255 ? "image/jpeg" : data.subarray(0, 4).toString("ascii") === "RIFF" && data.subarray(8, 12).toString("ascii") === "WEBP" ? "image/webp" : null;
  return { content: mime ? { kind: "image", verified: true, dataUrl: `data:${mime};base64,${data.toString("base64")}` } : { kind: "attachment", verified: true } };
}

const realFolder = path => { const stat = lstatSync(path, { throwIfNoEntry: false }); return !!stat?.isDirectory() && !stat.isSymbolicLink(); };
function approvedDesigns(directory, budget, project) {
  const root = join(directory, DESIGNS_FOLDER), rows = [];
  if (!realFolder(root)) return rows;
  for (const task of readdirSync(root).filter(name => TASK_ID.test(name) && realFolder(join(root, name))).sort()) {
    for (const gate of readdirSync(join(root, task)).filter(name => /^G[1-9]\d*$/.test(name)).sort()) {
      const file = `${DESIGNS_FOLDER}/${task}/${gate}/${MANIFEST}`;
      try {
        if (!realFolder(join(root, task, gate))) throw new Error("not a folder");
        rows.push(parsed(join(directory, file), budget, text => {
          const kept = parseJson(text);
          if (kept?.task !== task || kept.gate !== gate || typeof kept.design !== "string" || typeof kept.answer !== "string" || !Number.isFinite(Date.parse(kept.at)) || !Array.isArray(kept.files)) throw new Error("damaged manifest");
          return { task, gate, design: kept.design, answer: kept.answer, at: kept.at, files: kept.files.length };
        }));
      } catch (error) { project.warnings.push(`${file}: ${error.code ?? error.message}`); }
    }
  }
  return rows;
}

function consistentRead(directory, base, options) {
  for (let attempt = 1; ; attempt++) {
    goOn();
    const budget = { remaining: MAX_LOGBOOK_READ, over: false }, before = fingerprint(directory);
    const project = readLogbook(directory, { ...base, tables: {}, diagnostics: [], warnings: [] }, budget, { ...options, attempt });
    if (budget.over) {
      const fits = message => !message.endsWith(OVER_LIMIT);
      Object.assign(project, { overLimit: MAX_LOGBOOK_READ, diagnostics: project.diagnostics.filter(fits), warnings: project.warnings.filter(fits) });
    }
    const changed = project.diagnostics.filter(message => CHANGED.test(message)).map(changedPart);
    const dropped = changed.includes("the whole logbook") ? ["the whole logbook"] : [...new Set(changed)];
    if (!dropped.length && fingerprint(directory) === before) return project;
    if (attempt === MAX_ATTEMPTS) return Object.assign(project, { diagnostics: project.diagnostics.filter(message => !CHANGED.test(message)), changing: { at: new Date(options.now).toISOString(), ...(dropped.length && { dropped }) } });
  }
}

function bindingsOf(root) {
  try {
    const rows = parsed(join(root, "bindings.tsv"), null, text => {
      const found = sheet(text);
      if (!exact(found, BINDING_COLUMNS) || !found.rows.every(bindingRow) || new Set(found.rows.map(row => row.root)).size !== found.rows.length) throw damaged();
      return found.rows;
    });
    return { rows, problem: null };
  } catch (error) { return { rows: [], problem: error.code === "ENOENT" ? null : `bindings: ${error.code ?? error.message}` }; }
}

function linkedCheckouts(rows, folder) {
  const { linked, foreign } = linkedRows(rows, folder, goneRow);
  return { checkouts: linked.map(row => ({ root: row.root, gone: checkoutGone(row) })), foreignCheckouts: foreign.map(row => plainName(basename(row.root))) };
}

const OLD_PROVIDERS = ["claude", "codex"];
function oldSources(directory, roots, project) {
  let found;
  try { found = parsed(join(directory, "sources.tsv"), null, sheet); }
  catch (error) { if (error.code !== "ENOENT") project.notes.push(`sources: ${error.code ?? error.message}`); return []; }
  if (!exact(found, ["provider", "path", "at"]) || found.rows.length > MAX_OLD) { project.notes.push("sources: damaged table"); return []; }
  return found.rows.flatMap((row, i) => {
    const path = isAbsolute(row.path) ? resolve(row.path) : null, root = path && roots.find(item => item.path === dirname(path));
    const provider = root && (root.provider ?? (roots.some(other => other.provider === row.provider) ? null : row.provider));
    const named = root && provider === row.provider && /^[a-z0-9-]+-[0-9a-f]{6}$/.test(basename(path)) && OLD_PROVIDERS.includes(row.provider);
    try {
      const stat = named ? lstatSync(path, { throwIfNoEntry: false }) : null;
      if (stat?.isDirectory() && !stat.isSymbolicLink() && lstatSync(join(path, "moved.json"), { throwIfNoEntry: false })?.isFile()) return [{ provider: row.provider, path, root, at: row.at }];
      project.notes.push(`sources: line ${i + 2} does not name a moved logbook of its provider under a provider root`);
    } catch (error) { project.notes.push(`sources: line ${i + 2} names a folder that the board cannot read (${error.code ?? error.message})`); }
    return [];
  });
}

export function readBoardSources(sources, { now = Date.now(), logbookKey = null, providerRoots = [], duringRead = null, cache = null, ended = null } = {}) {
  if (!Array.isArray(sources) || sources.length > 32) throw new TypeError("board sources must be an array of at most 32 roots");
  if (logbookKey !== null && !/^[a-zA-Z0-9_-]{1,80}\/[a-z0-9-]+-[0-9a-f]{6}$/.test(logbookKey)) throw new TypeError("invalid logbook key");
  const ids = new Set(), identities = new Set(), moved = new Set();
  const roots = [];
  for (const item of [...sources.filter(source => source?.id !== SHARED).map(source => ({ id: source.id, path: source.path, provider: source.provider })), ...providerRoots.map(root => ({ id: null, ...root }))]) {
    if (!isAbsolute(item?.path ?? "")) continue;
    const path = resolve(item.path), known = roots.find(root => root.path === path), provider = item.provider ?? null;
    if (!known) roots.push({ id: item.id, path, provider });
    else known.provider ??= provider;
  }
  for (const source of sources) {
    if (!source || !/^[a-zA-Z0-9_-]{1,80}$/.test(source.id ?? "") || ids.has(source.id) || !isAbsolute(source.path ?? "")) throw new TypeError("each board source needs a unique id and an absolute path");
    ids.add(source.id);
  }
  const readSource = source => {
    const shared = source.id === SHARED;
    const result = { id: source.id, label: source.label ?? source.id, provider: source.provider ?? null, ...(source.hookProvider && { hookProvider: source.hookProvider }), ...(shared && { shared: true }), config: {}, projects: [], diagnostics: [], hooks: { present: false, slots: [], helpers: [], problem: null } };
    if (logbookKey !== null && !logbookKey.startsWith(`${source.id}/`)) return result;
    try {
      const root = lstatSync(source.path, { throwIfNoEntry: !shared });
      if (!root) return result;
      if (shared && (!root.isDirectory() || root.isSymbolicLink())) return Object.assign(result, { notes: [`The shared root is ${root.isSymbolicLink() ? "a link" : "not a folder"}, so the board reads no shared project there.`] });
      if (!root.isDirectory() || root.isSymbolicLink()) throw new Error("source is not a directory");
      const identity = `${root.dev}:${root.ino}`;
      if (identities.has(identity)) throw new Error("duplicate physical source");
      identities.add(identity);
      try {
        result.config = parsed(join(source.path, "config.json"), null, text => {
          const config = parseJson(text);
          if (!config || typeof config !== "object" || Array.isArray(config)) throw new Error("config is not an object");
          return config;
        });
      } catch (error) { if (error.code !== "ENOENT") result.diagnostics.push(`config: ${error.code ?? error.message}`); }
      const entries = readdirSync(source.path, { withFileTypes: true }).filter(entry => LOGBOOK_FOLDER.test(entry.name) && (logbookKey === null || `${source.id}/${entry.name}` === logbookKey)).sort((a,b) => a.name.localeCompare(b.name));
      if (entries.length > 4096) throw new Error("board project count exceeds 4096");
      note(`${source.path}${sep}`, "cards", entries.map(entry => `${entry.name}${entry.isDirectory() ? sep : ""}${entry.isSymbolicLink() ? "@" : ""}`).join("\n"));
      const bindings = shared && entries.length ? bindingsOf(source.path) : null;
      for (const entry of entries) {
        if (!shared && moved.has(join(resolve(source.path), entry.name))) continue;
        const base = { key: `${source.id}/${entry.name}`, source: source.id, name: entry.name, dir: join(source.path, entry.name), logbook: createHash("sha256").update(join(source.path, entry.name)).digest("hex"), ...(shared && { shared: true }) };
        if (!entry.isDirectory() || entry.isSymbolicLink()) { result.projects.push({ ...base, tables: {}, diagnostics: ["project is not a directory"], warnings: [] }); continue; }
        const directory = join(source.path, entry.name);
        const owner = shared ? ownerOf(bindings.rows, entry.name, goneRow) : undefined;
        const project = consistentRead(directory, base, { now, bound: shared ? owner?.root ?? null : undefined, duringRead });
        if (bindings?.problem) project.diagnostics.push(bindings.problem);
        if (shared) Object.assign(project, linkedCheckouts(bindings.rows, entry.name));
        result.projects.push(project);
        if (!shared) continue;
        project.notes = [];
        const olds = oldSources(directory, roots, project);
        const movedAt = olds.map(old => old.at).filter(at => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(at ?? "") && !Number.isNaN(Date.parse(at))).sort()[0];
        const move = join(source.path, MOVES, `${entry.name}.json`);
        if (movedAt && !note(move, "cards", !!lstatSync(move, { throwIfNoEntry: false })).value) project.movedAt = movedAt;
        for (const old of olds) {
          const folder = basename(old.path), key = `${old.root.id ?? `old-${old.provider}`}/${folder}`;
          if (moved.has(old.path) || result.projects.some(other => other.key === key)) { project.notes.push(`sources: ${folder} is named twice`); continue; }
          moved.add(old.path);
          try { result.projects.push(consistentRead(old.path, { key, source: source.id, name: folder, dir: old.path, logbook: createHash("sha256").update(old.path).digest("hex"), old: { provider: old.provider, of: base.key } }, { now, chiefs: false, duringRead })); }
          catch (error) { project.notes.push(`sources: ${folder} cannot be read (${error.code ?? error.message})`); }
        }
      }
      if (logbookKey === null) {
        const hooks = result.hooks = readHookNotes(source.path);
        note(join(source.path, ".hooks"), "cards", JSON.stringify([hooks.present, hooks.problem, hooks.slots.map(slot => [slot.name, [...slot.marks].sort()]), hooks.helpers]));
        note(join(source.path, ".hooks", "slots"), "live", JSON.stringify(hooks.slots.map(slot => slot.at)));
      }
      const after = lstatSync(source.path);
      if (after.dev !== root.dev || after.ino !== root.ino || !after.isDirectory()) throw new Error("source changed during the read");
    } catch (error) { result.diagnostics.push(error.code ?? error.message); result.projects = []; }
    return result;
  };
  round = cache && { ended, cache: Object.assign(cache, { changed: new Set(), reads: 0 }), touched: new Map() };
  try {
    const sharedFirst = sources.map(source => source.id === SHARED ? readSource(source) : null);
    return sources.map((source, i) => sharedFirst[i] ?? readSource(source));
  } finally {
    if (round) {
      for (const [path, entry] of cache.kept) if (!round.touched.has(path)) cache.changed.add(entry.kind);
      cache.kept = round.touched;
    }
    round = null;
  }
}
