import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { basename, dirname, join, posix } from "node:path";
import { BRIEF_FIELDS, KEPT_FILE_MAX, PAGE_MAX, REPORT_FIELDS, agentWord, briefSections, cap, chiefName, controlsShown, fieldsOf, fileKind, headingId, keptUsersText, optionsOf, pageFile, pageTaskFolder, pageType, plainFile, plainWords, prName, readReport, reportName, reportSays, runFailure, runWord, spentWords, taskPanel, withoutOutcome } from "../sage-core/index.mjs";
import { STARTERS, guideText, startText } from "./guides.mjs";

const marksShown = text => controlsShown(text, true);
const TEXT_MAX = 1 << 20, MD_MAX = 2 << 20, VERSIONS_MAX = 30, SHOTS_MAX = 8, PICTURES_MAX = 500;
const RUN = /^R[1-9]\d*$/, GATE = /^G[1-9]\d*$/, NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const DATA_PICTURE = /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+=*$/;
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const pad = n => String(n).padStart(2, "0");
const esc = text => marksShown(text).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const b64 = key => Buffer.from(key).toString("base64url");
function dedent(text) {
  const [first, ...rest] = String(text ?? "").split(/\r?\n/), indent = rest.reduce((least, line) => line.trim() ? Math.min(least, /^[ \t]*/.exec(line)[0].length) : least, Infinity);
  return [first.trim(), ...rest.map(line => line.slice(Number.isFinite(indent) ? indent : 0))].join("\n").trim();
}
const isPicture = file => fileKind(file) === "picture";
const firstLine = text => String(text ?? "").trim().split(/\r?\n/)[0] ?? "";
export const gateTitle = gate => { const first = String(gate.question ?? "").split(/\r?\n|\u2028/)[0].trim(); return gate.kind === "replace" ? /^[^?]*\?/.exec(first)?.[0] ?? first : first; };
const questionHref = (task, gate) => `/app/#needs?q=${encodeURIComponent(`${task.project}/${gate}`)}`;
export function oldQuestion(url) {
  const [, book, gate] = /^\/read\/([A-Za-z0-9_-]{1,512})\/question\/(G[1-9]\d*)(?:\?|$)/.exec(url) ?? [], key = gate && Buffer.from(book, "base64url").toString("utf8");
  return key?.includes("/") ? questionHref({ project: key.slice(0, key.lastIndexOf("/")) }, gate) : null;
}

export function readBrief(dir, taskId, run) {
  if (!RUN.test(run.id)) return {};
  const codex = /^[a-z-]+$/.test(run.role) ? `sage_${run.role.replaceAll("-", "_")}_${taskId.toLowerCase()}_${run.id.toLowerCase()}.json` : null;
  try {
    const text = dir ? readText(dir, "briefs", `${run.id}.md`) : undefined, kept = text === undefined && dir && codex ? readText(dir, "briefs", codex) : undefined;
    if (kept === undefined) return { text };
    const { text: own } = JSON.parse(kept) ?? {};
    if (typeof own !== "string") throw unread("The file has no brief text.");
    return { text: own };
  } catch (error) { return { problem: whyUnread(error) }; }
}

export function readRunReport(dir, folder, task, run) {
  if (!RUN.test(run.id)) return {};
  try {
    const text = (dir ? readText(dir, "reports", `${run.id}.md`) : undefined) ?? (folder ? pageFile(folder, `${run.id}-report.md`, true)?.bytes.toString("utf8") : undefined);
    const raw = text === undefined && dir ? readText(dir, "kept", `${run.id}.json`, KEPT_FILE_MAX) : undefined;
    if (raw === undefined) return { text };
    const kept = JSON.parse(raw);
    return kept?.task === task.id && kept.run === run.id && typeof kept.text === "string" ? { text: kept.text } : {};
  } catch (error) { return { problem: whyUnread(error) }; }
}
const rowsOf = (task, run) => (task.findings ?? []).filter(row => row.run === run.id || String(row.key).startsWith(`${run.id}-`));
export function runFiles(dir, folder, task, run) {
  const brief = readBrief(dir, task.id, run), report = readRunReport(dir, folder, task, run);
  return { brief: brief.text !== undefined || !!brief.problem, report: report.problem ? { says: "The board cannot read it." } : report.text === undefined ? null : reportSays(report.text, rowsOf(task, run)) };
}

const lastRun = (runs, role) => runs.filter(item => item.role === role).sort((a, b) => (Date.parse(b.started) || 0) - (Date.parse(a.started) || 0))[0];
const partsOf = text => Object.fromEntries(fieldsOf(text, REPORT_FIELDS).map(({ name, rest, lines }) => [name, dedent([rest, ...lines].join("\n"))]));
function reportFields(dir, folder, task, run) {
  const { text, problem = null } = run ? readRunReport(dir, folder, task, run) : {};
  return { ...text !== undefined && partsOf(text), problem };
}
const resultOf = (...of) => reportFields(...of).RESULT ?? "";
export const failureOf = ({ dir, task, run }) => runFailure(task, run, () => firstLine(resultOf(dir, null, task, run)).slice(0, 300) || null);
export function runAbout(dir, folder, task, run) {
  const { text, problem } = readBrief(dir, task.id, run), report = reportFields(dir, folder, task, run);
  return { goal: text === undefined ? null : dedent(briefSections(text).GOAL) || null, unread: problem ?? null, status: /^done$/i.test(report.STATUS ?? "") ? null : report.STATUS || null, result: withoutOutcome(report.RESULT) || null, reportUnread: report.problem, design: designVersions(folder).some(version => version.run === run.id) };
}
export function changeText(dir, folder, task, runs) {
  const users = keptUsersText(dir, task.id);
  if (users) return { from: "pr", text: users };
  const lead = lastRun(runs, "lead"), said = resultOf(dir, folder, task, lead);
  return said ? { from: "lead", run: lead.id, text: withoutOutcome(said) } : null;
}

const GOT_MAX = 200, GOT_READ = 20_000;
export function gotFiles(dir, folder, task) {
  const run = lastRun(task.runs, task.state === "concluded" ? "investigate" : "lead");
  return dir ? [join(dir, "for-users", `${task.id}.md`), ...run ? [join(dir, "reports", `${run.id}.md`), join(dir, "kept", `${run.id}.json`), ...folder ? [join(folder, `${run.id}-report.md`)] : []] : []] : [];
}
export function gotLine(dir, folder, task) {
  const text = changeText(dir, folder, task, task.runs)?.text ?? (task.state === "concluded" ? resultOf(dir, folder, task, lastRun(task.runs, "investigate")) : "");
  const lines = plainWords(text.slice(0, GOT_READ).replace(/^[ \t]*(?:#{1,6}[ \t]|\|).*$/gm, "")).split("\n").map(item => item.trim().replace(/^(?:[-*+]|\d+[.)])\s+/, "").trim()).filter(Boolean);
  const line = lines.find(item => !item.endsWith(":")) ?? lines[0] ?? "";
  return line.length > GOT_MAX ? `${line.slice(0, GOT_MAX).replace(/\s+\S*$/, "")}…` : line;
}

const CHECKERS = ["qa", "code-reviewer", "security-reviewer", "ux-reviewer", "evidence-review"];
const plain = text => String(text).toLowerCase().replace(/[`*_]/g, "").replace(/\s+/g, " ").replace(/[.;:]+$/, "").trim();
const criteriaOf = text => String(text ?? "").split(/\r?\n/).reduce((lines, line) => {
  const item = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
  if (item) lines.push(item[1].trim()); else if (line.trim()) lines.length && /^\s/.test(line) ? lines[lines.length - 1] += ` ${line.trim()}` : lines.push(line.trim());
  return lines;
}, []);
const NUMBER = String.raw`(\d{1,3}(?:,\d{3})+(?!\d)|\d+(?:[.,]\d+)?)`;
export function budgetOf(text) {
  const hours = new RegExp(`${NUMBER}\\s*(hours?|h|minutes?|min)\\b`, "i").exec(text ?? ""), tokens = new RegExp(`${NUMBER}\\s*([kKmM])?\\s*tokens?\\b`).exec(text ?? "");
  const n = value => Number(/^\d{1,3}(?:,\d{3})+$/.test(value) ? value.replaceAll(",", "") : value.replace(",", "."));
  return { ms: hours ? n(hours[1]) * (/^m/i.test(hours[2]) ? 60_000 : 3_600_000) : null, tokens: tokens ? n(tokens[1]) * ({ k: 1e3, m: 1e6 }[tokens[2]?.toLowerCase()] ?? 1) : null };
}

export function briefAbout(dir, task, runs) {
  const by = [...runs].filter(run => RUN.test(run.id)).sort((a, b) => (Date.parse(b.started) || 0) - (Date.parse(a.started) || 0));
  const lead = by.find(run => run.role === "lead");
  const tried = lead ? [lead] : by;
  for (const run of tried) {
    const { text, problem } = readBrief(dir, task.id, run);
    if (problem) return { why: `The board cannot read the goal of this task now. ${problem}` };
    if (text === undefined) continue;
    const sections = briefSections(text), reports = keptChecks(dir, task.id, runs);
    const criteria = criteriaOf(sections.ACCEPTANCE).map(line => ({ text: line, by: reports.find(report => report.text.includes(plain(line)))?.run ?? null }));
    return { goal: dedent(sections.GOAL) || null, criteria, budget: sections.BUDGET && by.filter(run => run.role === "lead").length < 2 ? budgetOf(sections.BUDGET) : null };
  }
  return {};
}

function keptChecks(dir, taskId, runs) {
  if (!dir) return [];
  return runs.filter(run => CHECKERS.includes(run.role) && RUN.test(run.id)).flatMap(run => {
    const data = readJson(dir, "kept", `${run.id}.json`);
    if (data?.task !== taskId || data.run !== run.id || typeof data.text !== "string") return [];
    if (!["PASS", "CLEAN"].includes(readReport(data.text).result)) return [];
    const said = fieldsOf(data.text, REPORT_FIELDS).filter(field => ["RESULT", "EVIDENCE"].includes(field.name)).flatMap(field => [field.rest, ...field.lines]);
    return [{ run: run.id, text: plain(said.join("\n")) }];
  });
}

export function logbookDir(configured, task) {
  const source = configured.find(item => item.id === task.source);
  return source && !task.old && task.project.startsWith(`${source.id}/`) ? join(source.path, task.project.slice(task.project.indexOf("/") + 1)) : null;
}

const LINK = "The file is a link, and the board does not open links.", NOT_NOW = "The board cannot read the file now. Reload this page to read it again.";
const unread = why => Object.assign(new Error(why), { why });
const whyUnread = error => error.why ?? (error instanceof SyntaxError ? "The file is not valid JSON." : NOT_NOW);
const real = path => { try { return realpathSync(path); } catch { return path; } };
function whyNot(file, max) {
  let info;
  try { info = lstatSync(file); } catch (error) { if (["ENOENT", "ENOTDIR"].includes(error.code)) return null; throw error; }
  return info.isDirectory() ? "It is a folder, not a file." : info.isSymbolicLink() || real(file) !== file ? LINK
    : !info.isFile() || info.nlink > 1 ? "The board opens only a regular file with one name." : info.size > max ? `The file is over ${max >> 20} MiB, so the reader does not show it.` : NOT_NOW;
}
function readText(dir, sub, name, max = TEXT_MAX) {
  const file = join(real(dirname(dir)), basename(dir), sub, name), got = plainFile(file, max, true), why = got ? null : whyNot(file, max);
  if (why) throw unread(why);
  return got?.bytes.toString("utf8");
}
export function readJson(dir, sub, name, max = TEXT_MAX) {
  try { const text = readText(dir, sub, name, max); return text === undefined ? undefined : JSON.parse(text); } catch { return null; }
}
const jsonOf = bytes => { try { return bytes && JSON.parse(bytes.toString("utf8")); } catch { return null; } };
const folderNames = dir => { try { return lstatSync(dir).isDirectory() ? readdirSync(dir).sort((a, b) => a.localeCompare(b, "en", { numeric: true })) : []; } catch { return []; } };

function when(at, now) {
  const date = new Date(at);
  if (!at || Number.isNaN(date.getTime())) return "time not recorded";
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return date.toDateString() === new Date(now).toDateString() ? clock : `${date.getDate()} ${MONTHS[date.getMonth()]} ${clock}`;
}
const plural = (n, word) => `${n} ${n === 1 ? word : `${word}s`}`;
const minutes = (from, to) => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 60000));

export function parseReaderUrl(url) {
  if (typeof url !== "string" || url.length > 2048) return null;
  const [path, query = "", ...more] = url.split("?");
  const match = /^\/read\/([A-Za-z0-9_-]{1,512})\/(brief|report|page|design|arena)(?:\/(.+))?$/.exec(path);
  if (more.length || !match) return null;
  const key = Buffer.from(match[1], "base64url").toString("utf8");
  if (b64(key) !== match[1] || /[\x00-\x1f\x7f]/.test(key)) return null;
  const [, , kind, arg = null] = match;
  if ((kind === "brief" || kind === "report") && !RUN.test(arg ?? "") || ["design", "arena"].includes(kind) && arg !== null) return null;
  if (kind === "page" && !(/^[\w./-]+$/.test(arg ?? "") && /\.md$/.test(arg) && pageType(arg))) return null;
  const params = new URLSearchParams(query), pick = (name, test) => test.test(params.get(name) ?? "") ? params.get(name) : null;
  return { key, kind, arg, theme: pick("theme", /^light$/) ?? "dark", view: pick("view", /^compare$/) ?? "today", v: pick("v", NAME), a: pick("a", NAME), b: pick("b", NAME), in: pick("in", /^board$/) };
}

export function readerUrl(key, kind, arg, view = {}) {
  const params = new URLSearchParams();
  for (const name of ["theme", "view", "v", "a", "b", "in"]) if (view[name] && !(name === "theme" && view[name] === "dark") && !(name === "view" && view[name] === "today")) params.set(name, view[name]);
  const query = params.toString();
  return `/read/${b64(key)}/${kind}${arg ? `/${arg}` : ""}${query ? `?${query}` : ""}`;
}

const versionNames = folder => folderNames(folder && join(folder, "designs")).filter(name => NAME.test(name) && !name.startsWith("."));
function designVersions(folder) {
  const root = folder && join(folder, "designs");
  return versionNames(folder).slice(-VERSIONS_MAX).flatMap(name => {
    const dir = join(root, name);
    try { if (!lstatSync(dir).isDirectory()) return []; } catch { return []; }
    const json = jsonOf(plainFile(join(dir, "version.json"), 256 * 1024, true)?.bytes), meta = json && typeof json === "object" && !Array.isArray(json) ? json : {};
    const files = folderNames(dir).filter(file => pageFile(folder, `designs/${name}/${file}`));
    const own = value => typeof value === "string" && files.includes(value) ? value : null;
    const text = value => typeof value === "string" && value.trim() ? value.trim().slice(0, 2000) : null;
    const shots = Array.isArray(meta.screenshots)
      ? meta.screenshots.map(item => typeof item === "string" ? { file: item, caption: null } : { file: item?.file, caption: text(item?.caption) }).filter(item => own(item.file) && isPicture(item.file))
      : files.filter(file => isPicture(file)).map(file => ({ file, caption: null }));
    const final = meta.final && typeof meta.final === "object" ? meta.final : null;
    return [{
      name, title: text(meta.title), about: text(meta.about), at: text(meta.at), run: RUN.test(meta.run ?? "") ? meta.run : null, today: meta.today === true,
      prototype: own(meta.prototype) ?? files.find(file => file === "index.html") ?? files.find(file => file.endsWith(".html")) ?? null,
      notes: own(meta.notes) ?? files.find(file => file.endsWith(".md")) ?? null, shots,
      gates: Array.isArray(meta.gates) ? meta.gates.filter(id => GATE.test(id)) : [],
      candidate: typeof meta.candidate === "string" && /^[A-Za-z0-9]{1,8}$/.test(meta.candidate) ? meta.candidate : null,
      angle: text(meta.angle), strong: text(meta.strong), weak: text(meta.weak),
      final: final && { base: text(final.base), why: text(final.why), grafted: Array.isArray(final.grafted) ? final.grafted.filter(item => typeof item === "string") : [],
        grafts: Array.isArray(final.grafts) ? final.grafts.map(text).filter(Boolean) : [], unused: Array.isArray(final.unused) ? final.unused.map(text).filter(Boolean) : [],
        gate: GATE.test(final.gate ?? "") ? final.gate : null,
        rubric: Array.isArray(final.scores?.rubric) ? final.scores.rubric.map(text).filter(Boolean) : [], max: Number.isInteger(final.scores?.max) ? final.scores.max : 5,
        scores: final.scores?.candidates && typeof final.scores.candidates === "object" ? final.scores.candidates : {} },
    }];
  });
}

export function pageBlockFile(block, logbook, taskId) {
  if (typeof block?.file === "string") return block.file;
  const folder = pageTaskFolder(logbook, taskId), path = typeof block?.path === "string" ? block.path : "";
  let real;
  try { real = realpathSync(path); } catch { real = posix.normalize(path); }
  return folder && real.startsWith(`${folder}/`) ? real.slice(folder.length + 1) : null;
}

const plainVersion = version => !version.candidate && !version.final;
const versionName = ({ name, title, candidate, final }) => final ? "Final" : candidate ? `Candidate ${candidate}` : /^v\d+$/.test(name) ? `Version ${name.slice(1)}` : title ?? name;
export function designsOf(folder) {
  const all = designVersions(folder), plain = all.filter(plainVersion).reverse(), newest = plain.find(version => version.today) ?? plain[0];
  const arena = all.filter(version => !plainVersion(version)).sort((a, b) => !!b.final - !!a.final || String(a.candidate).localeCompare(String(b.candidate)));
  return [...plain, ...arena].map(version => {
    const { name, title, about, angle, strong, weak, final, at, prototype, notes, shots } = version, label = versionName(version), file = own => own && `designs/${name}/${own}`;
    return { name, label, arena: !plainVersion(version), newest: version === newest, at, prototype: file(prototype), notes: file(notes), shots: shots.slice(0, SHOTS_MAX).map(shot => ({ ...shot, file: file(shot.file) })),
      text: [![name, label].includes(title) && title, about, angle, final?.why, strong && `Strong: ${strong}`, weak && `Weak: ${weak}`].filter(Boolean) };
  });
}

export function recordedPages(task, folder, only = null) {
  const newest = new Map();
  for (const row of task.decisionRows ?? []) {
    const match = /^page (.+) sha256 ([0-9a-f]{64})$/.exec(String(row.decision ?? "")), at = match ? match[1].lastIndexOf(`/${task.id}/`) : -1;
    const file = at < 0 ? "" : match[1].slice(at + task.id.length + 2);
    if (pageType(file) && (only === null || file === only)) { newest.delete(file); newest.set(file, { file, sha: match[2], at: row.at }); }
  }
  return [...newest.values()].map(item => {
    const bytes = folder ? pageFile(folder, item.file, true)?.bytes : null;
    return { ...item, state: !bytes ? "gone" : createHash("sha256").update(bytes).digest("hex") === item.sha ? "same" : "changed" };
  });
}

const CSS = `:root{--bg:#050608;--card:#111318;--pop:#14161c;--well:rgba(0,0,0,.36);--hover:rgba(255,255,255,.07);--line:rgba(255,255,255,.1);--line-2:rgba(255,255,255,.18);--text:#f2f3f7;--muted:#a3a7b4;--done:#6fe0c8;--need:#f3c25b;--fail:#ff8d8d;--fail-fill:rgba(255,120,120,.12);--focus:#f2f3f7;--font:ui-sans-serif,-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;--mono:ui-monospace,"SF Mono",Menlo,Consolas,monospace;color-scheme:dark}
:root[data-theme=light]{--bg:#eef0f5;--card:#fff;--pop:#fff;--well:rgba(20,24,40,.05);--hover:rgba(20,24,40,.05);--line:rgba(20,24,40,.13);--line-2:rgba(20,24,40,.22);--text:#14161d;--muted:#565c6b;--done:#0b6e5c;--need:#7a5200;--fail:#b3261e;--fail-fill:rgba(179,38,30,.08);--focus:#14161d;color-scheme:light}
*{box-sizing:border-box}html,body{margin:0;background:var(--bg);color:var(--text)}body{display:flow-root;font:15px/1.5 var(--font);overflow-wrap:anywhere;-webkit-font-smoothing:antialiased}a{color:inherit;text-underline-offset:3px}h1,h2,h3,p{margin:0}
:focus-visible{outline:2px solid var(--focus);outline-offset:2px;border-radius:6px}
.top{display:flex;align-items:center;flex-wrap:wrap;gap:12px;min-height:60px;padding:8px 24px;border-bottom:1px solid var(--line);color:var(--muted)}.top b{color:var(--text);font-weight:550}.top a{display:inline-flex;align-items:center;min-height:24px}.grow{flex:1}
main{max-width:1240px;margin:0 auto;padding:24px 24px 64px}h1{margin:16px 0;font-size:30px;font-weight:450;letter-spacing:-.022em;line-height:1.2}
.btn{display:inline-block;padding:4px 12px;border:1px solid var(--line);border-radius:12px;background:var(--hover);text-decoration:none}.btn[aria-current]{border-color:var(--text)}
.pill{display:inline-block;padding:2px 12px;border:1px solid var(--line);border-radius:99px;color:var(--muted);font:12px/1.5 var(--mono);white-space:nowrap}.pill.base{color:var(--done);border-color:var(--done)}
.note{margin:0 0 16px;padding:12px 16px;border:1px solid var(--line);border-radius:12px;background:var(--well)}.note.fail{border-color:var(--fail);background:var(--fail-fill)}.note.need{border-color:var(--need)}.note>.sec:first-child{margin-top:0}
.doc{display:grid;grid-template-columns:minmax(0,68ch) 220px;gap:40px}.says{margin-bottom:12px;font-size:18px;line-height:1.4}.said>:first-child:is(p){font-size:18px;line-height:1.4}.last{margin-top:24px;color:var(--muted);font:12px/1.8 var(--mono)}
.md h2,.part{margin:24px 0 8px;font-size:17px;font-weight:550;letter-spacing:-.01em;line-height:1.35}.md h3{margin:16px 0 8px;font-size:15px;font-weight:550}.md :is(h4,h5,h6){margin:16px 0 8px;font-size:14px}.md :is(p,ul,ol,table,pre){margin:0 0 12px}.md>:last-child{margin-bottom:0}.md :is(ul,ol){padding-left:22px}
.md table{border-collapse:collapse;display:block;overflow-x:auto;overflow-wrap:normal;font-size:14px}.md td+td code{overflow-wrap:anywhere}.md :is(th,td){border:1px solid var(--line);padding:4px 8px;text-align:left;vertical-align:top}.md .al-right{text-align:right}.md .al-center{text-align:center}.md :is(ul,ol) :is(ul,ol) :is(ul,ol) :is(ul,ol) :is(ul,ol) :is(ul,ol){padding-left:0;list-style-position:inside}.md pre,pre.md{border:1px solid var(--line);border-radius:12px;padding:12px;overflow-x:auto}:is(.md table,.md pre,pre.md){background:linear-gradient(90deg,var(--back) 40%,transparent) left/28px 100% local,linear-gradient(270deg,var(--back) 40%,transparent) right/28px 100% local,radial-gradient(farthest-side at 0 50%,var(--muted),transparent) left/8px 100% scroll,radial-gradient(farthest-side at 100% 50%,var(--muted),transparent) right/8px 100% scroll;background-repeat:no-repeat}.md :is(code,pre),pre{font-family:var(--mono);font-size:12.5px}
:root{--back:var(--bg)}img{max-width:100%;height:auto;border-radius:12px}.off{color:var(--muted);text-decoration:underline dotted}
.toc{position:sticky;top:16px;align-self:start;font-size:14px}.toc a{display:block;color:var(--muted);text-decoration:none;padding:3px 0;min-height:24px}.toc .l2{padding-left:12px}
.switch{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0 0 16px}.pair{display:grid;grid-template-columns:1fr 1fr;gap:16px}:is(.version,.card){min-width:0;padding:16px;border:1px solid var(--line);border-radius:20px;background:var(--card)}.version h2{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:0 0 8px;font-size:17px}
.gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px;margin:12px 0}.shot{margin:0}.shot figcaption{font-size:14px}
.decision{border-top:1px solid var(--line);padding:8px 0 0;margin-top:8px}.muted,.shot figcaption{color:var(--muted)}.mono{font-family:var(--mono);font-size:12.5px}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:16px;margin:0 0 24px}.card.base{border-color:var(--done)}.card h3{display:flex;justify-content:space-between;align-items:center;margin:0 0 8px}.score{font-size:20px;font-weight:550}
.wide{overflow-x:auto;margin:0 0 24px}.scores{border-collapse:collapse;width:100%}.scores td{white-space:nowrap}.scores :is(th,td){border-bottom:1px solid var(--line);padding:8px 12px;text-align:left}.scores svg{width:60px;height:6px;margin-right:8px;vertical-align:middle}.scores .t{fill:var(--line-2)}.scores .v{fill:var(--done)}
.sec{margin:24px 0 8px;color:var(--muted);font:12px var(--mono)}details{margin-top:16px}summary{cursor:pointer}summary+*{margin-top:8px}
.skip{position:absolute;left:-9999px;top:8px;z-index:10;background:var(--card);padding:8px 12px;border-radius:12px}.skip:focus{left:16px}.skel{display:grid;gap:16px}.skel i{display:block;height:14px;border-radius:6px;background:var(--hover)}.skel:has(~ .ready){display:none}
.inb{--back:var(--pop)}.inb,.inb body{background:var(--pop)}.inb main{max-width:none;padding:2px 0}.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}@media (prefers-reduced-motion:reduce){*{transition:none!important}}
@media (max-width:720px){main{padding:16px 16px 48px}.doc,.pair{grid-template-columns:minmax(0,1fr)}.doc .toc{order:-1;position:static}}`;
const STYLE_HASH = `'sha256-${createHash("sha256").update(CSS).digest("base64")}'`;

export function readerPolicy(origin, logbook, taskId, framed = false) {
  const pictures = origin && logbook && taskId ? `${origin}/pages/${logbook}/${taskId}/ ` : "";
  return `sandbox allow-same-origin${framed ? " allow-popups allow-popups-to-escape-sandbox" : ""}; default-src 'none'; script-src 'none'; style-src ${STYLE_HASH}; img-src ${pictures}data:; base-uri 'none'; form-action 'none'; frame-ancestors ${framed ? "'self'" : "'none'"}`;
}

function frame(view, { project, title, task, state }) {
  const flip = { ...view, theme: view.theme === "light" ? "dark" : "light" }, back = view.key && `/app/#work?open=${encodeURIComponent(view.key)}`;
  return `<!doctype html><html lang="en" data-theme="${view.theme}"${view.in ? ' class="inb"' : ""}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>${esc(title)} · sage board</title><style>${CSS}</style></head><body><a class="skip" href="#main">Skip to the content</a>
${view.in ? "" : `<header class="top"><a href="/app/">sage board</a><span aria-hidden="true">›</span><span>${esc(project)}</span><span aria-hidden="true">›</span><a href="${esc(back)}">${esc(task)}</a><span class="grow"></span><span>${esc(state)}</span><a class="btn" href="${esc(readerUrl(view.key, view.kind, view.arg, flip))}">Switch to the ${flip.theme} theme</a></header>
`}<main id="main">
<div class="skel" aria-hidden="true"><i></i><i></i><i></i></div>`;
}
const linksOut = html => html.replace(/<a\b([^>]*?) href="([^"]*)"/g, (all, attrs, href) => href.startsWith("#") || href.startsWith("/read/") && href.includes("in=board") ? all
  : `<a${attrs} target="_blank" rel="noopener noreferrer" href="${href}"`);

const END = "</main></body></html>\n";
const note = (text, kind = "") => `<div class="note ${kind}" role="${kind === "fail" ? "alert" : "note"}">${text}</div>`;

export function notFoundPage(url) {
  const theme = parseReaderUrl(url)?.theme ?? (/[?&]theme=light(?:&|$)/.test(String(url)) ? "light" : "dark");
  const rest = `<!doctype html><html lang="en" data-theme="${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Not on the board · sage board</title><style>${CSS}</style></head><body>
<header class="top"><a href="/app/">sage board</a></header><main id="main"><div class="ready"><h1>This document is not on the board</h1>${note("The address names no task, agent or file that the board reads now. The task may be in a project that the board does not show, or the address may be cut. <a href=\"/app/\">Open the board</a>", "need")}</div>${END}`;
  return { status: 404, policy: readerPolicy(), top: "", rest };
}

const heading = name => cap(name.toLowerCase()), PARTS = { QUESTIONS: "What it asks", EVIDENCE: "What it checked", "NOT VERIFIED": "Not checked" }, SEVERITY = { high: "Serious", medium: "Medium", low: "Small" };
const ROW_STATE = { __proto__: null, open: "Still open", closed: "Repaired", dismissed: "Set aside" }, stateOf = row => row?.movedTo ? "Moved to another task" : ROW_STATE[row?.status];
const PLACE = /^(`?\S*[./]\S*:\d[\d,-]*`?)[\s:—–-]+(\S.*)$/, PROOF = /^(?:[-*+]\s+)?(?:proof|saw|steps):|^`?\S*[./]\S*:\d[\d,-]*`?$/i, isNone = text => !text || /^none\.?$/i.test(text);
export function readerPage({ model, configured, url, origin, render }) {
  const view = parseReaderUrl(url);
  if (!view) return null;
  const task = model?.tasks.find(item => item.key === view.key), panel = task && taskPanel(model, view.key);
  if (!task || !panel) return null;
  const dir = logbookDir(configured, task), folder = pageTaskFolder(panel.logbook, task.id);
  const pagesBase = `/pages/${panel.logbook}/${task.id}/`, taskHref = `/app/#work?open=${encodeURIComponent(view.key)}`;
  const link = (kind, arg, extra = {}) => readerUrl(view.key, kind, arg, { theme: view.theme, ...(view.in && { in: view.in }), ...extra });
  const staleNote = model.stale ? note(`<b>The board cannot read the logbook now.</b> This is the copy that it read at ${esc(when(model.at, model.at))}.`, "fail") : "";
  const state = model.stale ? `Not updated since ${when(model.at, model.at)}` : `Read ${when(model.at, model.at)} · reload to read again`;
  const run = RUN.test(view.arg ?? "") ? task.runs.find(item => item.id === view.arg) : null;
  const last = (...items) => `<p class="last">${[`<a href="${esc(taskHref)}">Task ${esc(task.id)}</a>`, ...items].filter(Boolean).join(" · ")}</p>`;
  const picture = (file, alt, src = pagesBase + file) => { const image = `<img src="${esc(src)}" alt="${esc(alt)}" loading="lazy">`; return src.startsWith("data:") ? image : `<a href="${esc(src)}">${image}</a>`; };
  let pictures = 0;
  const markdown = (text, base = "") => { const out = render(text, {
    href: raw => {
      let url;
      try { url = decodeURIComponent(raw); } catch { return null; }
      if (/^https:\/\//i.test(raw)) return /[\s\x00-\x1f"<>\\]/.test(url) ? null : raw;
      if (/[\\\x00-\x1f]/.test(url)) return null;
      const [pathPart, fragment] = url.split("#"), path = pathPart.split("?")[0];
      if (!path) return fragment ? `#${headingId(fragment)}` : null;
      const target = posix.normalize(posix.join(base, path));
      if (target.startsWith("..") || target.startsWith("/") || !pageType(target)) return null;
      return target.endsWith(".md") ? `${link("page", target)}${fragment ? `#${headingId(fragment)}` : ""}` : pagesBase + target;
    },
    picture: (raw, alt) => {
      if (pictures >= PICTURES_MAX) return `<span class="off">Picture not shown: ${esc(alt || "no name")}. The reader shows the first ${PICTURES_MAX} pictures of a page.</span>`;
      if (DATA_PICTURE.test(raw)) return pictures++, picture("", alt, raw);
      let path;
      try { path = decodeURIComponent(String(raw)).split(/[?#]/)[0]; } catch { return null; }
      const target = posix.normalize(posix.join(base, path));
      if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(path) || target.startsWith("..") || target.startsWith("/") || !isPicture(target) || !folder || !pageFile(folder, target)) return null;
      return pictures++, picture(target, alt);
    },
  }); return { ...out, html: linkPages(marksShown(out.html)) }; };
  const own = folder && new RegExp(`${esc(folder).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/([\\w./-]*[\\w/])`, "g");
  const linkPages = html => {
    if (!own) return html;
    let inLink = 0;
    return html.split(/(<[^>]*>)/).map(part => {
      if (part.startsWith("<")) { if (/^<a\b/.test(part)) inLink++; else if (/^<\/a>/.test(part)) inLink = Math.max(0, inLink - 1); return part; }
      return inLink ? part : part.replace(own, (all, file) => pageType(file) && !posix.normalize(file).startsWith("..") ? `<a href="${esc(file.endsWith(".md") ? link("page", file) : pagesBase + file)}">${all}</a>` : all);
    }).join("");
  };
  const part = (name, text) => isNone(text) ? "" : `<h2 class="part">${name}</h2><div class="md">${markdown(text).html}</div>`;
  const agentLine = () => last(panel.pr && (panel.prUrl ? `<a href="${esc(panel.prUrl)}">${esc(prName(panel.pr))}</a>` : esc(prName(panel.pr))), `agent ${esc(run.id)}`, esc(run.model), esc(chiefName(run.chief, run.provider)));

  const missing = () => ({ title: "This agent is not on the board", body: note(`The task has no agent ${esc(view.arg)}.`, "fail"), missing: true });

  const pages = {
    brief() {
      if (!run) return missing();
      const { text, problem } = readBrief(dir, task.id, run), title = `What the ${agentWord(run.role)} was asked`;
      if (text === undefined) return { title, body: problem ? note(`<b>The board cannot read this file.</b> ${esc(problem)}`, "fail") : note("The board has no copy of what it was asked.") };
      const { GOAL, ...sections } = briefSections(text);
      return { title, body: `<div class="md said">${markdown(dedent(GOAL)).html}</div>${BRIEF_FIELDS.slice(1).map(name => part(heading(name), dedent(sections[name]))).join("")}${agentLine()}` };
    },
    report() {
      if (!run) return missing();
      const { text, problem } = readRunReport(dir, folder, task, run), title = reportName(run.role), who = agentWord(run.role);
      const asked = (task.gateRows ?? []).filter(gate => gate.run === run.id).map(gate => note(`<b>It asked you:</b> ${esc(gateTitle(gate))} <a href="${esc(questionHref(task, gate.id))}">Open the question</a>`, gate.answer || gate.ended ? "" : "need")).join("");
      if (text === undefined) return { title, body: asked + (problem ? note(`<b>The board cannot read this report.</b> ${esc(problem)}`, "fail") : run.status === "queued" ? note(`The ${esc(who)} waits for a free place. Its report comes when it ends.`, "need")
        : run.status === "running" ? note(`The ${esc(who)} works on it (${spentWords(minutes(run.started, model.at))}). Its report comes when it ends.`, "need") : note(`The ${esc(who)} left no report.`)) };
      const parts = partsOf(text), { RESULT = text, FINDINGS, BRANCH, ...more } = "RESULT" in parts ? parts : {}, { findings } = readReport(text), rows = rowsOf(task, run), { says, sentence } = reportSays(text, rows);
      const same = rows.length >= findings.length && new Set(rows.map(stateOf)).size === 1, lines = String(FINDINGS ?? "").split("\n"), first = lines.findIndex(line => /^\s*(?:[-*+]|\d+[.)])\s/.test(line)), rowFor = item => rows.find(row => row.summary === item.summary) ?? (same ? rows[0] : null);
      const each = findings.map((item, i) => { const [, where, said = item.summary] = PLACE.exec(item.summary) ?? [], proof = [where, ...item.details.filter(line => PROOF.test(line))].filter(Boolean), rest = item.details.filter(line => !PROOF.test(line));
        return `<h2 class="part">${findings.length > 1 ? `${i + 1}. ` : ""}${esc(cap(plainWords(said)))}</h2>${rest.length ? `<div class="md">${markdown(rest.join("\n")).html}</div>` : ""}${proof.length ? `<details><summary class="muted">How to see it</summary><pre class="md">${esc(proof.join("\n"))}</pre></details>` : ""}<p class="muted">${[SEVERITY[item.severity], stateOf(rowFor(item))].filter(Boolean).join(". ")}.</p>`; }).join("");
      const body = `${asked}${sentence ? "" : `<p class="says">It ${esc(says)}.</p>`}<div class="md${sentence ? " said" : ""}">${markdown(withoutOutcome(RESULT)).html}</div>${findings.length ? part("The problems", first > 0 ? lines.slice(0, first).join("\n").trim() : "") + each : part("The problems", FINDINGS)}${
        Object.entries(PARTS).map(([name, label]) => part(label, more[name])).join("")}${isNone(BRANCH) ? "" : `<details><summary>The branch and its files</summary><div class="md">${markdown(BRANCH).html}</div></details>`}${agentLine()}`;
      return { title, body };
    },
    page() {
      const file = view.arg, [recorded] = recordedPages(task, folder, file), got = folder ? pageFile(folder, file, true) : null, why = !got && folder ? whyNot(join(folder, file), PAGE_MAX) : null;
      const end = last(esc(file), recorded && esc(`recorded ${when(recorded.at, model.at)}, ${{ same: "the same now", changed: "changed since", gone: "gone now" }[recorded.state]}`), got && `<a href="${esc(pagesBase + file)}">Open the file</a>`), only = (text, kind = "need") => ({ title: file, body: note(text, kind) + end });
      if (why) return only(`<b>The board does not open this page.</b> ${esc(why)}`);
      if (!got) return only(recorded ? "<b>The file is gone.</b> The chief recorded it, and it is no longer in the folder of this task." : "<b>This page is not in the folder of this task.</b> It may be gone, or not written yet.");
      if (got.size > MD_MAX) return only("This page is over 2 MiB, so the board does not show it. Open the file instead.");
      let words;
      try { words = got.bytes.includes(0) ? null : new TextDecoder("utf-8", { fatal: true }).decode(got.bytes); } catch { words = null; }
      if (words === null) return only("<b>This file is not text,</b> so the board does not show it as a page.");
      if (!words.trim()) return only("<b>This page is empty.</b> The file has no text.");
      const { html, headings, title } = markdown(words, posix.dirname(file) === "." ? "" : posix.dirname(file)), top = headings.reduce((least, item) => Math.min(least, item.level), 6);
      const toc = !view.in && headings.length > 1 && `<nav class="toc" aria-label="Contents"><h2 class="sec">Contents</h2>${headings.filter(item => item.level <= top + 1).map(item => `<a class="l${item.level - top + 1}" href="#${esc(item.id)}">${esc(item.text)}</a>`).join("")}</nav>`;
      return { title: title ?? file, body: `${toc ? `<div class="doc"><article class="md">${html}</article>${toc}</div>` : `<article class="md">${html}</article>`}${end}` };
    },
    design() {
      const versions = designVersions(folder).filter(plainVersion), designer = task.runs.find(item => item.role === "designer" && item.status === "running");
      if (!versions.length) return { title: "The design", body: note(designer ? `The designer works on it (${spentWords(minutes(designer.started, model.at))}). Its design comes when it saves one.` : "This task has no design yet.", designer ? "need" : ""), missing: !designer };
      const today = versions.filter(item => item.today).at(-1) ?? versions.at(-1), byName = name => versions.find(item => item.name === name);
      const gates = task.gateRows ?? [];
      const card = version => {
        const decisions = version.gates.map(id => gates.find(gate => gate.id === id)).filter(Boolean);
        return `<section class="version" aria-label="${esc(version.name)}"><h2>${esc(version.title ?? version.name)} <span class="muted">· ${esc(version.at ? when(version.at, model.at) : "date not recorded")}</span>${version === today ? ` <span class="pill">Today</span>` : ""}${version.run ? ` <span class="muted mono">designer ${esc(version.run)}</span>` : ""}</h2>
${version.about ? `<p>${esc(version.about)}</p>` : ""}<p class="switch">${version.prototype ? `<a class="btn" href="${esc(`${pagesBase}designs/${version.name}/${version.prototype}`)}">Open the prototype<span class="sr"> of ${esc(version.name)}</span></a>` : `<span class="muted">No prototype in this version.</span>`}${version.notes ? ` <a href="${esc(link("page", `designs/${version.name}/${version.notes}`))}">Read the design notes<span class="sr"> of ${esc(version.name)}</span></a>` : ""}</p>
${version.shots.length ? `<div class="gallery">${version.shots.slice(0, SHOTS_MAX).map((shot, i) => `<figure class="shot">${picture(`designs/${version.name}/${shot.file}`, shot.caption ?? `Screenshot ${i + 1} of design ${version.title ?? version.name}`)}${shot.caption ? `<figcaption>${esc(shot.caption)}</figcaption>` : ""}</figure>`).join("")}</div>${version.shots.length > SHOTS_MAX ? `<p class="muted">${version.shots.length - SHOTS_MAX} more pictures are in the pages folder.</p>` : ""}` : `<p class="muted">No screenshots in this version.</p>`}
${decisions.length ? decisions.map(gate => `<div class="decision"><p><b>${esc(gate.id)}</b> · ${esc(firstLine(gate.question))}</p><p>${gate.answer ? `You answered: <b>${esc(gate.answer)}</b>${byName(gate.answer.trim()) ? ` · it chose ${esc(gate.answer.trim())}` : ""}` : gate.ended ? "Not answered: the task was merged on GitHub first." : "Open: no answer yet."}${optionsOf(gate).some(option => option !== gate.answer) ? ` <span class="muted">· the other options: ${esc(optionsOf(gate).filter(option => option !== gate.answer).join(", "))}</span>` : ""} <span class="muted">· asked ${esc(when(gate.at, model.at))}</span></p></div>`).join("") : `<p class="muted">No decision of yours is recorded on this version.</p>`}</section>`;
      };
      const chips = (current, name, extra) => `<div class="switch" role="group" aria-label="${esc(name)}">${versions.map(version => `<a class="btn" href="${esc(link("design", null, extra(version.name)))}"${version === current ? ` aria-current="true"` : ""}>${esc(version.name)}${version === today ? " · today" : ""}</a>`).join("")}</div>`;
      const mode = `<div class="switch" role="group" aria-label="View"><a class="btn" href="${esc(link("design", null, {}))}"${view.view === "today" ? ` aria-current="true"` : ""}>Today</a><a class="btn" href="${esc(link("design", null, { view: "compare" }))}"${view.view === "compare" ? ` aria-current="true"` : ""}>Compare two</a><span class="muted">${plural(versions.length, "version")} · ${plural(new Set(versions.flatMap(version => version.gates)).size, "decision")} by you</span></div>`;
      let body;
      if (view.view === "compare") {
        const right = byName(view.b) ?? today, left = byName(view.a) ?? versions[Math.max(0, versions.indexOf(today) - 1)];
        body = `${mode}<div class="pair"><div>${chips(left, "Left version", name => ({ view: "compare", a: name, b: right.name }))}${card(left)}</div><div>${chips(right, "Right version", name => ({ view: "compare", a: left.name, b: name }))}${card(right)}</div></div>`;
      } else {
        const shown = byName(view.v) ?? today;
        body = `${mode}${chips(shown, "Version", name => ({ v: name }))}${card(shown)}`;
      }
      const folders = versionNames(folder).length, cut = folders > VERSIONS_MAX ? note(`The pages folder holds ${folders} version folders. The reader shows the newest ${VERSIONS_MAX}, by name.`) : "";
      return { title: `Design of ${task.name}`, body: cut + body + last(`<a href="${esc(pagesBase)}">All its files</a>`) };
    },
    arena() {
      const versions = designVersions(folder), candidates = task.runs.filter(item => item.candidate && ["designer", "implementer"].includes(item.role));
      const finals = versions.filter(item => item.final), final = finals.length === 1 ? finals[0] : null;
      const judge = task.runs.filter(item => item.role === "arena-judge").at(-1);
      if (!candidates.length && !final) return { title: "The candidates", body: note(judge?.status === "running" ? `The judge works on it (${spentWords(minutes(judge.started, model.at))}). Its scores come when it ends.` : "This task has no candidates to compare.", judge?.status === "running" ? "need" : ""), missing: judge?.status !== "running" };
      const f = final?.final, best = (f?.rubric.length ?? 0) * (f?.max ?? 5);
      const assessed = candidates.map(run => {
        const matches = versions.filter(item => item.candidate === run.candidate && item.run === run.id && !item.final);
        const version = matches.length === 1 ? matches[0] : null, scores = f?.scores?.[run.candidate];
        const complete = f && version && (version.prototype || version.notes || version.shots.length) && run.status === "done"
          && judge?.status === "done" && final.run === judge.id && candidates.filter(item => item.candidate === run.candidate).length === 1
          && f.rubric.length > 0 && f.max > 0 && Array.isArray(scores) && scores.length === f.rubric.length
          && scores.every(n => Number.isInteger(n) && n >= 1 && n <= f.max);
        return { run, version, scores: complete ? scores : null, total: complete ? scores.reduce((sum, n) => sum + n, 0) : null };
      });
      const selected = name => assessed.find(item => item.run.candidate === name)?.scores;
      const selection = f?.base && selected(f.base) && f.grafted.every(selected);
      const use = item => !item.scores ? ["", "Not assessed"] : !selection ? ["", "Not assessed"] : f.base === item.run.candidate ? ["base", "Base"] : f.grafted.includes(item.run.candidate) ? ["grafted", "Grafted"] : ["", "Not used"];
      const shot = version => version.shots[0] ? picture(`designs/${version.name}/${version.shots[0].file}`, version.shots[0].caption ?? `Screenshot of ${version.title ?? version.name}`) : `<p class="muted">No picture.</p>`;
      const cards = `<h2 class="sec">Candidates</h2><div class="cards">${assessed.map((item, i) => {
        const { run, version, total } = item, [kind, word] = use(item);
        return `<section class="card ${kind}"><h3><span>${esc(run.candidate)} <span class="muted mono">${esc(run.id)}</span></span><span class="pill ${kind}">${word}</span></h3><p>State: ${esc(runWord(run.status).text)}</p>${version ? `${shot(version)}<p><b>${esc(version.angle ?? version.title ?? version.name)}</b></p>` : `<p class="muted">No saved version matches this candidate run.</p>`}${total !== null ? `<p><span class="score">${total}</span> of ${best}</p>` : `<p class="muted">Not assessed: missing or incomplete evidence.</p>`}${version?.strong ? `<p><span class="muted">Strong</span> ${esc(version.strong)}</p>` : ""}${version?.weak ? `<p><span class="muted">Weak</span> ${esc(version.weak)}</p>` : ""}${version?.prototype ? `<p><a href="${esc(`${pagesBase}designs/${version.name}/${version.prototype}`)}">Open the prototype of ${esc(run.candidate)}</a></p>` : ""}</section>`;
      }).join("") || `<p class="muted">No candidate is recorded.</p>`}</div>`;
      const bar = (n, max) => `<svg aria-hidden="true" viewBox="0 0 60 6"><rect class="t" width="60" height="6" rx="3"/><rect class="v" width="${Math.max(0, Math.min(60, Math.round(60 * n / max)))}" height="6" rx="3"/></svg>`;
      const scores = f?.rubric.length && candidates.length ? `<h2 class="sec">Scores</h2><div class="wide"><table class="scores"><thead><tr><th scope="col">Rubric</th>${assessed.map(({ run }) => `<th scope="col">${esc(run.candidate)} ${esc(run.id)}</th>`).join("")}</tr></thead><tbody>${f.rubric.map((line, row) => `<tr><th scope="row">${esc(line)}</th>${assessed.map(item => { const n = item.scores?.[row]; return `<td>${n !== undefined ? `${bar(n, f.max)}${n} of ${f.max}` : "not assessed"}</td>`; }).join("")}</tr>`).join("")}<tr><th scope="row">Total</th>${assessed.map(item => `<td>${item.total !== null ? `<b>${item.total}</b> of ${best}` : "not assessed"}</td>`).join("")}</tr></tbody></table></div>` : "";
      const gate = f?.gate && (task.gateRows ?? []).find(row => row.id === f.gate);
      const judged = final ? `<h2 class="sec">Final</h2><div class="version"><div class="pair"><div>${shot(final)}</div><div>${selection ? `<p><b>Base: candidate ${esc(f.base)}.</b> ${esc(f.why ?? "")}</p>${f.grafts.length ? `<h2 class="sec">Grafted in</h2><ul>${f.grafts.map(item => `<li>${esc(item)}</li>`).join("")}</ul>` : ""}${f.unused.length ? `<h2 class="sec">Not used</h2><ul>${f.unused.map(item => `<li>${esc(item)}</li>`).join("")}</ul>` : ""}` : note("Not assessed: the selection has missing or incomplete candidate evidence.")}${gate ? note(gate.answer ? `You answered ${esc(gate.id)}: <b>${esc(gate.answer)}</b>. <span class="muted">It was asked at ${esc(when(gate.at, model.at))}.</span>` : `${esc(gate.id)} ${gate.ended ? "is not answered, and no longer asked" : "waits for your answer"}: ${esc(firstLine(gate.question))}`, gate.answer || gate.ended ? "" : "need") : ""}${final.prototype ? `<p><a href="${esc(`${pagesBase}designs/${final.name}/${final.prototype}`)}">Open the final prototype</a></p>` : ""}</div></div></div>` : note("The judge's final is not saved yet.");
      return { title: `The candidates of ${task.name}`, body: `${cards}${scores}${judged}${last(judge && `judge ${esc(judge.id)}`, final?.at && `judged ${esc(when(final.at, model.at))}`, `<a href="${esc(pagesBase)}">All its files</a>`)}` };
    },
  };

  const page = pages[view.kind](), policy = readerPolicy(origin, panel.logbook, task.id, !!view.in), top = frame(view, { project: task.projectName, title: page.title, task: task.name, state });
  const rest = `<div class="ready">${staleNote}${view.in ? "" : `<h1>${esc(page.title)}</h1>`}${page.body}</div>${END}`;
  return { status: page.missing ? 404 : 200, policy, ...view.in ? { top: linksOut(top), rest: linksOut(rest) } : { top, rest } };
}

export function guidePage({ plugin, url, origin, render }) {
  const [, kind, name, light] = /^\/read\/(guide|start)\/([a-z0-9-]{1,80})\?in=board(&theme=light)?$/.exec(url) ?? [], view = { theme: light ? "light" : "dark", in: "board" };
  const guide = kind === "guide" && plugin?.list.find(item => item.name === name), role = kind === "start" && plugin && STARTERS.includes(name);
  if (!guide && !role) return null;
  const { title, text } = guide ? guideText(plugin, guide) : { title: "Start text", text: startText(plugin, name) };
  const body = text === null ? note("<b>The text is gone.</b> The file is not in sage's folder now. An update of sage may have removed it.", "need")
    : `<div class="md">${marksShown(render(text, { href: raw => /^https:\/\/[^\s\x00-\x1f"<>\\]+$/i.test(raw) ? raw : null, picture: () => null }).html)}</div>`;
  return { status: text === null ? 404 : 200, policy: readerPolicy(origin, null, null, true), top: linksOut(frame(view, { title })), rest: linksOut(`<div class="ready">${body}</div>${END}`) };
}
