import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { BOARD_LINE } from "./board-intent.mjs";
import { DECISION_ROW } from "./board-render.mjs";
import { CHIEF } from "./chiefs.mjs";
import { BATCH, KINDS, INCIDENT_STATUS, LONG_WIDTH, TREE, WIDTH, messageText, partsOf, pictureProblems, prepareMessage } from "./message.mjs";
import { PAGE_POLICY, messagePage } from "./message-page.mjs";
import { GATE_ID, MILESTONE_ID, TASK_ID } from "./milestone-rules.mjs";
import { PR } from "./pull-request.mjs";
import { pictureSvg } from "./picture.mjs";
import { HEADLINE_LABELS, oneOf } from "./state-words.mjs";

const bare = (re) => re.source.replace(/^\^|\$$/g, "");
const PRODUCT = String.raw`(?!\s+(?:Mac|MacBook|iMac|chips?|Pro|Max|Ultra|servers?|chords?)\b)`;
const RAW_ID = new RegExp(`(?<![\\w-])(?:${bare(TASK_ID)}|(?:${[MILESTONE_ID, GATE_ID, CHIEF].map(bare).join("|")})(?![\\w-])${PRODUCT}|R[1-9]\\d*|F-T[1-9]\\d*-[1-9]\\d*|PR ?#?${bare(PR)})(?![\\w-])`, "g");
const CODE_SPAN = /`(?:[^`\n]|\n(?!\s*\n))*`/g;
const HEADS = Object.entries(KINDS).map(([kind, k]) => [kind, k.head]);
const BOX_MARK = /[─-╿]/u;
const FENCE = /^\s*(`{3,}|~{3,})/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const SHOWN = 20;
const PICK = /\(my\s+pick\)/i;
const PAIR_LINK = /#pair=/i;
const LINK_OR_PATH = /[a-z][a-z+.-]*:\/\/[^\s)>\]]*|(?<![\w.~\/-])(?:~|\.\.?)?\/[^\s)>\]?]*|(?<![\w.~\/-])(?:[\w.-]+\/)+(?:[\w-][\w.-]*\.[a-z\d]+)?(?![\w\/-])/gi;
const QUOTED = /"[^"\n]*"|“[^”\n]*”/g;
const ASKED = /\?(?!.*[✓✔✅☑✗✘✖❌❎])[*_)\s\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D]*$/u;
const ANSWERS_HEAD = /^(?:answer|option|choice)s?$/i;
const REF_LINE = /^(?:\*\*)?Ref:/, REF_PART = /\s(?:\*\*)?Ref:(?:\*\*)? .*$/;
const NEW_BLOCK = /^\s*(?:$|[-*+] |\d+[.)] |#|>|\|)/;

const after = (lines, i, re) => lines.findIndex((l, j) => j > i && re.test(l));
const PORT = String.raw`[1-9]\d{0,4}`, PATH = String.raw`(?:/[\w@%+=,./-]*|'/[^'#:\n]*')`;
const SLOT = { A: String.raw`http://127\.0\.0\.1:${PORT}/app/#pair=[\w-]+(?:&project=[\w.%/-]+)?`, P: PORT, C: String.raw`node ${PATH} board --port ${PORT}(?: --config ${PATH})?` };
const { started, running, problem, ready, unreachable, listens } = BOARD_LINE;
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const START_LINE = new RegExp(`^(?:${[true, false].flatMap((link) => [ready(started, "\0A", link), ready(running, "\0A", link), problem + unreachable("\0A", link), problem + listens("\0P", "\0A", link, "\0C")])
  .map((line) => escaped(line).replace(/\0([APC])/g, (_, slot) => SLOT[slot])).join("|")})$`);
const startLine = (line) => START_LINE.test(line.trimEnd());
const CHAT_BOARD = /^sage board · /;
const LABEL = Object.entries(HEADLINE_LABELS).filter(([rung]) => rung !== "reading")
  .map(([rung, label]) => escaped(label) + (rung === "question" ? `(?:${escaped(oneOf("\0")).replace("\0", "(?:[2-9]|[1-9]\\d+)")})?` : "")).join("|");
const HEADLINE_LINE = new RegExp(`^(?:${LABEL}): \\S`);
const boardHead = (lines, i) => CHAT_BOARD.test(lines[i]) || HEADLINE_LINE.test(lines[i]) && lines[i + 1]?.trim() === "" && CHAT_BOARD.test(lines[i + 2] ?? "");
const VIEWS = [
  { name: "chat board", head: boardHead, last: (lines, i) => {
    let end = after(lines, i, /^More: http/);
    if (end < 0) return undefined;
    for (const next of [(line) => REF_LINE.test(line), startLine]) {
      const k = after(lines, end, /\S/);
      if (k >= 0 && next(lines[k])) end = k;
    }
    return end;
  } },
  { name: "task view", head: (lines, i) => /^\*\*(?:\\.|[^*\\])*\*\* T[1-9]\d*(?: · |$)/.test(lines[i]), last: (lines, i) => {
    let end = after(lines, i, /^\*\*Latest decisions\*\*$/);
    if (end < 0) return undefined;
    while (end + 1 < lines.length && DECISION_ROW.test(lines[end + 1])) end++;
    return end;
  } },
  { name: "unknown task", head: (lines, i) => /^sage: Unknown task T[1-9]\d*\. Nearest recorded ids: (?:none|T[1-9]\d*(?:, T[1-9]\d*)*)\. No task was opened\.$/.test(lines[i]), last: (lines, i) => i },
];

const firstLine = (lines) => lines.find((l) => l.trim() && !RULE.test(l)) ?? "";
const headingText = (line) => line.trim().replace(/^#+\s*|\*\*/g, "");

export function kindOf(text) {
  const first = headingText(firstLine(Array.isArray(text) ? text : String(text).split("\n")));
  const hit = HEADS.find(([, head]) => first === head || (head === "INCIDENT" && INCIDENT_STATUS.some((s) => first === `${head} · ${s}`)));
  return hit ? hit[0] : null;
}

function partsOfText(text) {
  const lines = String(text).split("\n"), out = { lines: [], pictures: [], code: [] };
  for (let i = 0; i < lines.length; i++) {
    const last = VIEWS.find((v) => v.head(lines, i))?.last(lines, i);
    if (last !== undefined) {
      out.lines.push("");
      i = last;
      continue;
    }
    const open = FENCE.exec(lines[i]);
    if (!open) { out.lines.push(lines[i]); continue; }
    const body = [], titled = i > 0 && lines[i - 1].trim() !== "";
    for (i++; i < lines.length && !lines[i].trim().startsWith(open[1]); i++) body.push(lines[i]);
    (titled || body.some((l) => BOX_MARK.test(l)) ? out.pictures : out.code).push(body);
    out.lines.push("");
  }
  return out;
}

function ownWords(lines) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (REF_LINE.test(lines[i])) continue;
    if (REF_PART.test(lines[i])) { out.push(lines[i].replace(REF_PART, "")); continue; }
    if (/^Page · /.test(lines[i])) {
      while (i + 1 < lines.length && lines[i + 1].trim()) i++;
      continue;
    }
    out.push(lines[i]);
  }
  return out;
}

const labelAt = (line, label) => {
  if (/^\s/.test(line)) return false;
  const l = line.trim().replace(/^#+\s*/, "").replace(/^- /, "").replace(/^[\p{Extended_Pictographic}\uFE0F]+\s*/u, ""), bare = l.replace(/\*\*/g, "");
  return bare === label || bare.startsWith(`${label}:`) || l.startsWith(`**${label}**`);
};

function answers(lines) {
  const out = [];
  let open = false;
  for (const l of lines) {
    const item = /^(\d+)\. /.exec(l), more = open && /^\s+\S/.test(l);
    if (item) out.push({ n: Number(item[1]), text: l });
    else if (more) out.at(-1).text += `\n${l}`;
    open = !!item || more;
  }
  return out;
}

const HEADING = /^#{1,6} /;
function questions(lines) {
  const heads = lines.flatMap((l, i) => (HEADING.test(l) && BATCH.test(l.replace(/^#+\s*/, "")) ? [i] : []));
  if (!heads.length) return [{ name: "", lines }];
  return heads.map((i) => {
    const end = lines.findIndex((l, j) => j > i && HEADING.test(l));
    return { name: ` in "${lines[i].replace(/^#+\s*/, "")}"`, lines: lines.slice(i + 1, end < 0 ? undefined : end) };
  });
}

export const textProblems = (text, options) => namedProblems(text, options).problems.map(([, problem]) => problem);

export const PART_PROBLEMS = ["missing", "out of order", "bold label", "inline label"];
export const PROBLEM_NAMES = new Set(["pairing link", "picture", "tree marks", "raw ids", "hidden ask", "missing kind", "missing status", "missing picture", "no pick", "pick not first", "table",
  ...Object.keys(KINDS).flatMap((kind) => partsOf(kind).flatMap((part) => PART_PROBLEMS.map((name) => `${name}: ${part.name}`)))]);

const asks = (lines) => lines.some((l, i) => !/^\s*(?:#|>|\|)/.test(l) && !/^\s*\*\*[^*]*\*\*:?\s*$/.test(l)
  && ASKED.test(l.replace(CODE_SPAN, "").replace(LINK_OR_PATH, "").replace(QUOTED, "").trimEnd()) && (i + 1 === lines.length || NEW_BLOCK.test(lines[i + 1])));

const PART_LABELS = new Set(Object.keys(KINDS).flatMap(partsOf).map((p) => p.name).filter((name) => /^[A-Z]/.test(name)));
const CARD_LABELS = Object.keys(KINDS).filter((kind) => KINDS[kind].card)
  .map((kind) => partsOf(kind).filter((p) => p.need && PART_LABELS.has(p.name)).map((p) => p.name));

function needsKind(own, pictures) {
  const first = firstLine(own);
  const labels = own.filter((l) => HEADING.test(l)).map((l) => headingText(l).replace(/:$/, "")).filter((l) => PART_LABELS.has(l));
  if (HEADING.test(first) && CARD_LABELS.some((parts) => labelAt(first, parts[0]) && parts.every((name) => labels.includes(name)))) return false;
  if (labels.length >= 2 || (labels.length && pictures.length)) return true;

  const rule = RULE.test(own.find((l) => l.trim()) ?? "");
  let paragraphs = 0, items = 0, separateList = false, previous = "";
  for (const [i, line] of own.entries()) {
    if (!line.trim() || RULE.test(line)) continue;
    const start = !i || !own[i - 1].trim() || RULE.test(own[i - 1]);
    if (/^\s*(?:[-*+]|\d+[.)])\s+\S/.test(line)) {
      items++;
      if (start) separateList = true;
    } else if (start && !NEW_BLOCK.test(line) && !HEADING.test(previous)) paragraphs++;
    previous = line;
  }
  return (rule && paragraphs >= 3) || (items >= 2 && (paragraphs >= 2 || (rule && separateList && paragraphs >= 1)));
}

function namedProblems(text, { width = WIDTH } = {}) {
  const { lines, pictures, code } = partsOfText(text), kind = kindOf(lines), problems = [];
  if ([...lines, ...pictures.flat(), ...code.flat()].some((l) => PAIR_LINK.test(l))) problems.push(["pairing link", "the message holds a board pairing link (#pair=): it pairs a browser with the board, so it goes only right after the chat board, in the reply to the owner's board phrase. Take it out"]);
  if (kind) pictures.forEach((pic, k) => { for (const p of pictureProblems(pic, width)) problems.push(["picture", `picture ${k + 1}: ${p}`]); });
  if (kind && lines.some((l) => TREE.test(l))) problems.push(["tree marks", "the message has tree marks (├ └ ┬ ┴ ┼ ┤ ┌ ┐ ┘): draw boxes inside boxes, or write a list"]);
  const own = ownWords(lines);
  const ids = [...new Set([own.join("\n").replace(CODE_SPAN, "").replace(LINK_OR_PATH, ""), ...(kind ? pictures.flat() : [])].flatMap((l) => [...l.matchAll(RAW_ID)].map((m) => m[0])))];
  const some = ids.length > SHOWN ? `${ids.slice(0, SHOWN).join(", ")} and ${ids.length - SHOWN} more` : ids.join(", ");
  if (ids.length) problems.push(["raw ids", `raw ids in the message: ${some}. Name the work in words; put its ids in the Ref line`]);
  const long = lines.some((l) => /^Main point:/.test(l)) && lines.some((l) => /^Page · /.test(l));
  if (!kind) {
    if (long || needsKind(own, pictures)) problems.push(["missing kind", "this reply has several parts. After any divider, give the kind, the title and the kind's ### headings. For a choice use QUESTION with your pick first and the default. For progress or a report, say what the owner must do under ### Needs you"]);
    if (asks(own) && !lines.some((l) => labelAt(l, "Needs you"))) problems.push(["hidden ask", 'the message asks the owner something, but has no "Needs you" part: end it with ### Needs you and the question, its options with your pick first, and the default; or send it as a question']);
    return { kind, problems };
  }
  if (kind === "incident" && headingText(firstLine(lines)) === KINDS.incident.head) problems.push(["missing status", `add the incident status after the kind, one of ${INCIDENT_STATUS.join(", ")}`]);
  if (long) return { kind, problems };
  let at = 0;
  for (const part of partsOf(kind).filter((p) => p.need)) {
    if (!/^[A-Z]/.test(part.name)) {
      if (part.name === "picture" && !pictures.length) problems.push(["missing picture", `a ${kind} needs a picture, in a fenced block`]);
      continue;
    }
    const found = lines.findIndex((l, i) => i >= at && labelAt(l, part.name));
    if (found >= 0) at = found + 1;
    else if (lines.some((l) => labelAt(l, part.name))) problems.push([`out of order: ${part.name}`, `"${part.name}" is out of order in a ${kind}`]);
    else problems.push([`missing: ${part.name}`, `a ${kind} needs "${part.name}"`]);
  }
  if (KINDS[kind].pick) {
    for (const q of questions(lines)) {
      const picked = answers(q.lines).find((a) => PICK.test(a.text));
      if (!PICK.test(q.lines.join("\n"))) problems.push(["no pick", `a ${kind} marks your pick with "(my pick)"${q.name}`]);
      else if (picked && picked.n !== 1) problems.push(["pick not first", `a ${kind} gives your pick first: answer ${picked.n}${q.name} says "(my pick)", so make it answer 1`]);
    }
  }
  const bold = (l, name) => l.trim().replace(/:?(\*\*):?$/, "$1") === `**${name}**`;
  for (const part of partsOf(kind).filter((p) => /^[A-Z]/.test(p.name))) {
    if (lines.some((l) => /^#{1,6} /.test(l) && labelAt(l, part.name))) continue;
    const label = lines.find((l) => /^(?:[^\s#-]|-\s+\*\*)/.test(l) && labelAt(l, part.name));
    if (label === undefined) continue;
    problems.push(bold(label, part.name)
      ? [`bold label: ${part.name}`, `"${part.name}" is a bold line: use a ### heading, with its text under it`]
      : [`inline label: ${part.name}`, `"${part.name}" is in the line: use a ### heading on its own line, with its text under it`]);
  }
  const answersRow = (l) => TABLE_ROW.test(l) && (PICK.test(l) || ANSWERS_HEAD.test(l.split("|")[1].trim().replace(/\*\*/g, "")));
  if (KINDS[kind].pick && lines.some(answersRow)) problems.push(["table", `a ${kind} gives its answers as a numbered list, not a table: put what happens next and the cost under each answer`]);
  return { kind, problems };
}

export function messageMiss(text) {
  const { kind, problems } = namedProblems(text);
  if (!problems.length) return undefined;
  const more = problems.length - SHOWN;
  return {
    kind,
    names: [...new Set(problems.map(([name]) => name))],
    note: [`sage: the owner reads your last message cold, and it ${kind ? `names the kind "${kind}" on its first line, but misses the shape of that kind` : "breaks sage's rules for a message to the owner"}:`,
      ...problems.slice(0, SHOWN).map(([, problem]) => `- ${problem}`),
      ...(more > 0 ? [`- and ${more} more`] : []),
      "Write the whole message again now, with each problem fixed: the presentation skill gives each kind's parts, and sage's message command prints a message in its kind's shape. This check stops a message once: your next message ends the turn as it is."].join("\n"),
  };
}

export function messageStop(input, dir, privateFolder = (path) => mkdirSync(path, { recursive: true, mode: 0o700 })) {
  const miss = typeof input?.last_assistant_message === "string" && messageMiss(input.last_assistant_message);
  if (!miss) return undefined;
  const stopped = input.stop_hook_active !== true;
  try {
    privateFolder(dir);
    appendFileSync(join(dir, "message-misses.jsonl"), `${JSON.stringify({ at: new Date().toISOString(), kind: miss.kind, problems: miss.names, stopped })}\n`, { mode: 0o600 });
  } catch {}
  return stopped ? { decision: "block", reason: miss.note } : undefined;
}

const unescape = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const LOADS = /\s(?:src|srcset|href|action|formaction|poster|data|xlink:href|background)\s*=|^<(?:link|iframe|object|embed|img|image|use|base|frame|audio|video|source|track|form)\b/i;
const EVENT = /\son[a-z]+\s*=/i, REFRESH = /^<meta\s+http-equiv="refresh"/i;
const withoutValues = (tag) => tag.replace(/"[^"]*"|'[^']*'/g, '""');

export function pageProblems(html) {
  const problems = [];
  const tags = String(html).match(/<[a-z][^>]*>/gi) ?? [], styles = (html.match(/<style\b[^>]*>([\s\S]*?)<\/style>/gi) ?? []).join("");
  const loads = [...tags.filter((t) => LOADS.test(withoutValues(t)) || REFRESH.test(t)), ...(/@import|url\(/i.test(styles) ? ["a style that loads a file"] : [])];
  if (loads.length) problems.push(`the page loads from outside itself: ${[...new Set(loads)].join(", ")}`);
  const policy = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(html)?.[1];
  if (policy !== PAGE_POLICY) problems.push("the page's Content-Security-Policy is not sage's: nothing loads, and only the page's own style and its one script run");
  const scripts = tags.filter((t) => /^<script\b/i.test(t)).length, sheets = tags.filter((t) => /^<style\b/i.test(t)).length;
  if (scripts > 1 || sheets > 1) problems.push(`the page has ${scripts} scripts and ${sheets} styles: at most one of each, the ones that its policy names`);
  if (tags.some((t) => EVENT.test(withoutValues(t)))) problems.push("the page has an event attribute (on…=): its one script is the only code");
  const text = /<details class="text-form"><summary>[^<]*<\/summary><pre>([\s\S]*?)<\/pre><\/details>/.exec(html)?.[1];
  if (text === undefined) return [...problems, "the page has no plain-text form of its message, so no image can be checked against its text"];
  const plain = unescape(text), wide = /<main class="long">/.test(html);
  for (const p of textProblems(plain, { width: wide ? LONG_WIDTH : WIDTH })) problems.push(`the text form: ${p}`);
  const drawn = new Set(partsOfText(plain).pictures.map((lines) => pictureSvg(lines).replace(/ aria-label="[^"]*"/, "")));
  const images = [...html.matchAll(/<svg class="pic"[\s\S]*?<\/svg>/g)].map((m) => m[0].replace(/ aria-label="[^"]*"/, ""));
  const strays = images.filter((svg) => !drawn.has(svg)).length;
  if (strays) problems.push(`${strays} of the page's ${images.length} images are not drawn from a picture of its text form`);
  if (images.length < drawn.size) problems.push("a picture of the text form has no image on the page");
  return problems;
}

export function renderMessage(input, { pagePath = (name) => name, pageUrl = () => undefined, down = () => undefined } = {}) {
  const { problems, msg, width } = prepareMessage(input);
  if (problems.length) return { problems };
  const has = (kinds) => msg.blocks.some(function walk(b) { return kinds.includes(b.t) || (b.t === "section" && b.body.some(walk)); });
  const pictured = msg.long !== undefined || has(["picture", "toggle"]);
  const name = `${msg.kind.replace(/ /g, "-")}-${createHash("sha256").update(JSON.stringify(msg)).digest("hex").slice(0, 8)}.html`;
  const page = pictured ? { title: msg.title, url: pageUrl(name), path: pagePath(name), name } : undefined;
  const text = messageText(msg, { width, page, down: page || has(["page"]) ? down() : undefined });
  const html = page && messagePage(msg, messageText(msg, { width, full: true, today: true }));
  const found = [...textProblems(text), ...(html ? pageProblems(html) : [])];
  return found.length ? { problems: found } : { text, page: page && { ...page, html } };
}
