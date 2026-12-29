import { REPORT_FIELDS } from "./report.mjs";
import { cap, plainWords } from "./state-words.mjs";

const SP = String.raw`[^\S\r\n  ]`;
const LINE_END = /(\r\n|[\n\r\v\f\u0085\u2028\u2029])/;
export function fieldsOf(text, names) {
  const out = [];
  for (const { line, fenced } of linesOf(text)) {
    const name = fenced || /^\s/.test(line) || LIST_ITEM.test(line) ? undefined : names.find((n) => new RegExp(`^(?:[*_#|>-]|${SP})*${n}\\b`).test(line));
    if (name) out.push({ name, line: line.slice(0, 80), rest: restOf(line, name), lines: [] });
    else out.at(-1)?.lines.push(line);
  }
  return out;
}
function restOf(line, name) {
  const at = line.indexOf(name), [marks = ""] = /[*_]+/.exec(line.slice(0, at)) ?? [], after = line.slice(at + name.length).replace(/^[\s|:]+/, ""), closed = marks && after.startsWith(marks);
  return trimEnd(closed ? after.slice(marks.length).replace(/^[\s|:]+/, "") : after, marks && !closed ? /[\s*_|]/ : /[\s|]/);
}
export function missingFields(names, text) {
  const given = new Set(fieldsOf(text, names).map((field) => field.name));
  return names.filter((name) => !given.has(name));
}
export function linesOf(text) {
  let fence;
  const parts = String(text ?? "").split(LINE_END);
  return parts.filter((_, k) => k % 2 === 0).map((line, k) => {
    const mark = (k === 0 || /^[\r\n]/.test(parts[2 * k - 1])) && /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    const opens = !fence && mark && !(mark[1][0] === "`" && mark[2].includes("`"));
    const closes = fence && mark && mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim();
    const fenced = Boolean(fence || opens);
    if (opens) fence = mark[1];
    else if (closes) fence = undefined;
    return { line, fenced };
  });
}
const LINE_MAX = 4096;
const LIST_ITEM = /^[-*+][ \t]|^\d+[.)][ \t]/;
function trimEnd(text, away) {
  let end = text.length;
  while (end > 0 && away.test(text[end - 1])) end--;
  return text.slice(0, end);
}
export const FINDING_FORM = "- <key> <severity> <summary>";
export const RESULT_WORDS = ["CLEAN", "PASS", "FINDINGS", "FAIL"];
const SEVERE = /^(?:high|medium|low|critical|severe|blocker)(?![a-z])/i;
const LABEL = /\b(?:high|medium|low|critical|severe|blocker)[*_)\]]*:/i;
const MARKS = /^(?:[^\p{L}\p{N}\s]+[ \t]*|(?:\p{L}|\p{N}+)[.)][ \t]+)+/u;
function unmarked(word = "") {
  let start = 0, end = word.length;
  while (start < end && "([*_`".includes(word[start])) start++;
  while (end > start && ")]*_`:,.-".includes(word[end - 1])) end--;
  return word.slice(start, end);
}
function wordsOf(text, item) {
  const [key, ...rest] = (item ? text.slice(item[0].length) : text).split(/[ \t]+/);
  const at = rest.findIndex((w) => !/^[-–—:|]+$/.test(w));
  return { key: unmarked(key), word: unmarked(rest[at]), summary: rest.slice(at + 1).join(" ") };
}
const KEY = /^(?=.*\p{L})(?=.*\p{N})[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u;
function hiddenHead(text) {
  const plain = text.normalize("NFKC").replace(/\p{Cf}/gu, ""), { key, word } = wordsOf(plain, MARKS.exec(plain));
  return SEVERE.test(key) || SEVERE.test(word) || LABEL.test(plain) || Boolean(KEY.test(key) && stated(plain));
}
function lineOf(text) {
  const item = /^(?:[-*+]|\d+[.)])[ \t]+/.exec(text), { key, word, summary } = wordsOf(text, item);
  if (item && /\d/.test(key) && !SEVERE.test(key) && /^(?:high|medium|low)$/i.test(word) && !LABEL.test(summary)) return { severity: word.toLowerCase(), key, summary: summary.replace(/^[-–—:|]+[ \t]*/, "") };
  return { severe: hiddenHead(text) };
}
const LEVELS = ["none", "low", "medium", "high"];
const LEVEL = { low: 1, medium: 2, high: 3, critical: 3, severe: 3, blocker: 3 };
const QUOTED = /(?<![\p{L}\p{N}])(?:`[^`]*`|"[^"]*"|“[^”]*”)(?![\p{L}\p{N}])/gu;
const STATED = /(?<!(?<![\p{L}\p{N}])(?:not|no)\s+(?:an?\s+)?)(?<![\p{L}\p{N}])(?:low|medium|high|critical|severe|blocker)(?![\p{L}\p{N}])/gu;
function stated(line) {
  const text = line.normalize("NFKC").replace(/\p{Cf}/gu, "").toLowerCase()
    .replace(QUOTED, (span) => (Object.hasOwn(LEVEL, unmarked(span.slice(1, -1).trim())) ? span : " "));
  let top;
  for (const [word] of text.matchAll(STATED)) if (top === undefined || LEVEL[word] > LEVEL[top]) top = word;
  return top;
}
const NONE_LINE = /^(?:[-*+][ \t]+)?none\.?$/i;
const FINDINGS_AT = new RegExp(`^(?:[*_#|>]|${SP})*FINDINGS\\b`);
const findingsLine = (line) => FINDINGS_AT.test(line.trimStart().replace(/^(?:[-*+]|\d+[.)])[ \t]+/, ""));
export function readReport(text, { requireComplete = false } = {}) {
  const fields = fieldsOf(text, REPORT_FIELDS), of = (name) => fields.filter((f) => f.name === name);
  const incomplete = requireComplete && REPORT_FIELDS.find(name => !of(name).some(f => [f.rest, ...f.lines].some(line => line.trim())));
  const [r] = of("RESULT"), [f] = of("FINDINGS");
  const another = linesOf(text).filter(({ line, fenced }) => !fenced && findingsLine(line))[1]?.line;
  const twice = REPORT_FIELDS.find((name) => of(name).length > 1) ?? (another === undefined ? undefined : "FINDINGS");
  const said = r && [r.rest, ...r.lines].map((line) => line.trimStart().slice(0, LINE_MAX).trim()).find(Boolean);
  const result = (/^[^A-Za-z]*([A-Za-z]+)/.exec(said ?? "")?.[1] ?? "").toUpperCase();
  const severities = [], findings = [], heads = [];
  let none = false, long = false, odd;
  for (const line of f ? [f.rest, ...f.lines] : []) {
    if (line.length > LINE_MAX) { long = true; continue; }
    const text = line.trim(), indented = /^\s/.test(line), { severity, severe, key, summary } = lineOf(text);
    if (!text) continue;
    if (!severity && findings.length && !NONE_LINE.test(text)) findings.at(-1).details.push(text);
    if (severity) severities.push(severity), findings.push({ key, severity, summary, details: [] }), heads.push([text, LEVEL[severity]]);
    else if (NONE_LINE.test(text)) none = true;
    else if (!(indented && severities.length && !severe)) odd ??= text;
    else proofLine(findings.at(-1), text);
  }
  const seen = heads.map(([text, own]) => [text, own, stated(text)]).find(([, own, word]) => LEVEL[word] > own);
  const problem = twice ? `${twice} is given twice, the second time in the line ${JSON.stringify((of(twice)[1]?.line ?? another).trim().slice(0, 80))}` : incomplete ? `${incomplete} is missing or empty` : !r ? "it has no RESULT" : !f ? "it has no FINDINGS" :
    !RESULT_WORDS.includes(result) && !(result === "INCOMPLETE" && notRun(text)) ? result === "INCOMPLETE" ? 'RESULT is INCOMPLETE, but EVIDENCE has no line "- <key> could not run" that names the check' : `RESULT starts with ${JSON.stringify((said ?? "").slice(0, 80))}, not with one of ${RESULT_WORDS.join(", ")}` :
    long ? `a line under FINDINGS is longer than ${LINE_MAX} characters` : odd !== undefined ? `a line under FINDINGS is not none alone and not a finding in the form ${FINDING_FORM}: ${JSON.stringify(odd.slice(0, 80))}` :
    none && severities.length ? "FINDINGS has none and findings" : !none && !severities.length ? "FINDINGS is empty" :
    none && ["FINDINGS", "FAIL"].includes(result) ? `RESULT is ${result}, but FINDINGS is none` :
    seen ? `the line ${JSON.stringify(seen[0].slice(0, 80))} under FINDINGS has the severity word ${JSON.stringify(seen[2])} above the severity of its finding (${LEVELS[seen[1]]}): write that finding as its own line ${FINDING_FORM}, or put quoted output in backticks` : undefined;
  return { result, severities, findings, unreadable: Boolean(problem), ...(problem && { problem }) };
}

const GIVEN = /^(\W*)(?:done|ready|clean|pass(?:ed)?|findings|fail)\b([*_]*)[ \t]*(?:[.:,;·—–-]+([*_]*)\s*|\n+|$)/i, SENTENCE = /.+?(?:[.!?](?=\s|$)|$)/g, COUNTS = /^(?:\d+ (?:high|medium|low)\b(?:[,;·]| and)? ?)+(?:[.:]\s*|\n+|$)/i, ADDRESS = /https?:\/\/|\b[0-9a-f]{20,}\b/;
export const withoutOutcome = text => cap(String(text ?? "").trim().replace(GIVEN, (all, before, closed, closes) => closed || closes ? "" : before).replace(COUNTS, "").trim());
export function firstSentence(text) {
  const said = plainWords(withoutOutcome(text)).split("\n").map(line => line.trim()).filter(line => line && !line.startsWith("|")).flatMap(line => line.match(SENTENCE)).map(item => item.trim());
  return cap(said.find(item => !ADDRESS.test(item)) ?? said[0] ?? "");
}
const OUTCOME = { __proto__: null, PASS: "passed", FAIL: "did not pass" }, UNCLEAR = { __proto__: null, CLEAN: "says that all is well", FINDINGS: "found problems" }, STATES = [["closed", "repaired"], ["dismissed", "set aside"], ["moved", "moved to another task"]];
export function reportSays(text, rows = []) {
  const { result, findings, unreadable } = readReport(text), count = Math.max(findings.length, rows.length), outcome = OUTCOME[result];
  if (!RESULT_WORDS.includes(result)) {
    const said = fieldsOf(text, REPORT_FIELDS).filter(({ name }) => name === "RESULT").flatMap(({ rest, lines }) => [rest, ...lines]).join("\n").trim(), first = firstSentence(said);
    return first ? { says: first, sentence: true } : { says: said ? `says ${said.split("\n")[0]}` : "gives no result" };
  }
  const small = !unreadable && [...findings, ...rows].every(({ severity }) => severity === "low") ? "small " : "";
  const found = count ? `found ${count} ${small}problem${count === 1 ? "" : "s"}` : unreadable ? UNCLEAR[result] : outcome ? null : "found no problem";
  const states = STATES.map(([status, word]) => [rows.filter(row => (row.movedTo ? "moved" : row.status) === status).length, word]).filter(([n]) => n), all = states.length === 1 && states[0][0] === count;
  const now = all ? [["", "both "][count - 1] ?? "all "] + states[0][1] : states.map(([n, word]) => `${n} ${word}`).join(", ");
  return { says: [[outcome, found].filter(Boolean).join(" and "), now, unreadable && "but its report is not clear"].filter(Boolean).join(", "), good: !count && !unreadable && result !== "FAIL" };
}

function proofLine(finding, text) {
  const [, name, value] = /^(?:[-*+][ \t]+)?(proof|saw|steps):[ \t]*(\S.*)$/i.exec(text) ?? [];
  if (name && !Object.hasOwn(finding, name.toLowerCase())) finding[name.toLowerCase()] = value.trim().replace(/^`([^`]+)`$/, "$1").trim();
}
function proofProblem(text) {
  for (const { key, severity, proof, saw, steps } of readReport(text).findings.filter((f) => f.severity !== "low")) {
    if (!proof) return `${key} is ${severity} and has no proof line`;
    const shot = /^screenshot[ \t]+\S/i.test(proof);
    if (shot ? !steps : !saw) return `${key}'s proof has no ${shot ? "steps" : "saw"} line`;
  }
  return undefined;
}
const PROOF_RULE = "Under each medium or high finding, give its proof on indented lines: proof: <one command, run from the repository root of the head> and saw: <the one output line that shows the problem>, or proof: screenshot <path> and steps: <the url and the actions>. Use an existing test or fixture on this head with a path relative to the repository root. QA repeats the action on a fresh copy after the project's dependency install. A source match proves only a source claim. Write only to the current run's permitted scratch folder. Never depend on a previous run's files. Name long logs as supporting evidence only. Run no process program and no inline code (such as node -e or sh -c) in it, and git only to read its own copy (status, log, show, diff, rev-parse, ls-files, grep, cat-file or blame): the proof check does not run another proof. A low finding needs no proof. Put output such as a test name in backticks. This stop gate stops you once.";
const READ_RULE = `Give each field once, at the start of a line that is not in a list or a code block. Start RESULT with ${RESULT_WORDS.join(", ")}. Under FINDINGS write none alone, or one line for each finding in the form ${FINDING_FORM}, where the key has a digit (K1) and the severity is high, medium or low, with any detail on indented lines under it that do not start with a severity word. A line whose first word after any marks is a key, and that has a severity word, is a finding line, at any indent. A finding line has no severity word above its own severity, also in a sentence: write that problem as its own finding line. A finding's severity comes only from its finding line, so a severity word in a detail line is text. Only a span in backticks or double quotes and a word after not or no are text. RESULT FINDINGS or FAIL needs a finding.`;
export function stopReason(text, { who, proof = true }) {
  const { problem } = readReport(text), unproved = proof ? proofProblem(text) : undefined;
  return [problem && `sage: ${who} cannot read your report: ${problem}. ${READ_RULE}`, unproved && `sage: ${unproved}. ${PROOF_RULE}`].filter(Boolean).join(" ") || undefined;
}
const keyLine = (outcome) => new RegExp(/^[ \t]*(?:(?:[-*+|]|\d+[.)])[ \t]+)*[`*_[(]*([^\s`*_[\]():|]+)[`*_\])]*:?[ \t]+(?:[-–—:|][ \t]+)?[`*_]*/.source + String.raw`(${outcome})(?![\p{L}\p{N}])`, "iu");
const PROOF_LINE = keyLine(String.raw`not[ \t]+reproduced|reproduced|could[ \t]+not[ \t]+run`);
const FIX_LINE = keyLine(String.raw`not[ \t]+fixed|fixed`);
const evidenceOf = (text) => fieldsOf(text, REPORT_FIELDS).filter((f) => f.name === "EVIDENCE").flatMap((f) => [f.rest, ...f.lines]).map((line) => line.slice(0, LINE_MAX));
function outcomes(text, form, strict) {
  const results = new Map();
  let malformed;
  for (const line of evidenceOf(text)) {
    const [, key, outcome] = form.exec(line) ?? [];
    if (!/\d/.test(key)) { if (strict) malformed ??= /^(?:[-*+]\s+)*(F-T\d+-\d+)\b/.exec(line)?.[1]; }
    else if (!results.has(key)) results.set(key, outcome.toLowerCase().replace(/[ \t]+/g, " "));
    else if (strict) results.set(key, undefined);
  }
  if (malformed && results.size) results.set(malformed, undefined);
  return results;
}
export const proofResults = (text) => outcomes(text, PROOF_LINE, true);
export const fixResults = (text) => outcomes(text, FIX_LINE, false);
export const notRun = (text) => evidenceOf(text).map((line) => PROOF_LINE.exec(line) ?? []).find(([line, key, outcome]) => /^could/i.test(outcome) && (/\d/.test(key) || /^[ \t]*[-*+|][ \t]/.test(line)))?.[1];
export const unreadFix = (text, key) => evidenceOf(text).find((line) => {
  const words = line.split(/[^\w-]+/);
  return words.includes(key) && words.includes("fixed") && !words.includes("not");
})?.trim().slice(0, 80);

export function branchCommits(text) {
  const branch = fieldsOf(text, REPORT_FIELDS).filter((f) => f.name === "BRANCH").flatMap((f) => [f.rest, ...f.lines]).join("\n");
  const full = /(?<![0-9a-f])[0-9a-f]{40}(?![0-9a-f])/gi;
  const named = [...new Set((branch.match(full) ?? []).map((s) => s.toLowerCase()))];
  const heads = [...branch.matchAll(/\bhead\b[^\n]{0,40}?(?<![0-9a-f])([0-9a-f]{40})(?![0-9a-f])/gi)].map(match => match[1].toLowerCase());
  return { named, heads };
}

export function validProof(text, results, assignment) {
  const outcomes = [...results.values()];
  if (!outcomes.length || outcomes.includes(undefined)) return false;
  const report = readReport(text, { requireComplete: true });
  if (report.unreadable || report.findings.length || report.result !== (outcomes.includes("could not run") ? "INCOMPLETE" : "PASS")) return false;
  const status = fieldsOf(text, REPORT_FIELDS).find(field => field.name === "STATUS");
  if (status?.rest !== "done") return false;
  if (!assignment) return true;
  const { keys, head, ready } = assignment, { heads } = branchCommits(text);
  return Array.isArray(keys) && keys.length === results.size && new Set(keys).size === keys.length &&
    keys.every(key => results.has(key)) && heads.length > 0 && heads.every(sha => sha === head) &&
    (ready === true || outcomes.every(value => value === "could not run"));
}
