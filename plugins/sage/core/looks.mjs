import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { logbookIdentity } from "./board-reader.mjs";
import { TASK_ID } from "./milestone-rules.mjs";
import { localTime } from "./move-text.mjs";
import { plainFile } from "./page-files.mjs";
import { LOGBOOK_FOLDER, realOf } from "./shared-root.mjs";
import { PICTURES, PICTURE_BUDGET, html, imageHtml, pageHtml } from "./updates.mjs";
import { pagesFolder } from "./worktrees.mjs";

export const LOOKS_PAGE = "looks.html";
const FOLDER = "looks", NEWEST = 12, MOST_LINES = 10;
const TYPES = Object.keys(PICTURES).join("|");
const LOOK = /^Look: (.+?) · before (.+?) · after (.+?) · (.+)$/;
const FORM = "Look: <screen> · before <picture> · after <picture> · <what changed>";
const KEPT = new RegExp(`^[0-9a-f]{16}\\.(?:${TYPES})$`);
const TASTE = /^\d+\. \[for: [^\]]*\bdesigner\b[^\]]*\] Taste: *(.+)$/;

export function keepLook({ dir, pages, task, decision, save, refuse }) {
  const [, screen, before, after, change] = LOOK.exec(decision.replace(/\s+/g, " ").trim()) ?? refuse(`a line that starts with "Look:" keeps a pair of pictures for the taste page, in this form: ${FORM}. Nothing changed.`);
  const copies = Object.entries({ before, after }).map(([side, name]) => {
    const file = realOf(resolve(pages, task, name)), type = new RegExp(`\\.(${TYPES})$`).exec(file)?.[1], bytes = statSync(file, { throwIfNoEntry: false })?.size;
    const picture = type && file.startsWith(realOf(pages) + sep) && plainFile(file, PICTURE_BUDGET, true)?.bytes;
    if (!picture?.length) refuse(`the ${side} picture ${file} ${bytes === undefined ? "does not exist" : bytes > PICTURE_BUDGET ? `has ${Math.ceil(bytes / 1000)} KB, over the limit of ${PICTURE_BUDGET / 1000} KB: save a smaller one` : `is not a picture file (${TYPES.replaceAll("|", ", ")}) in the project's pages folder ${pages}`}. Nothing changed.`);
    return { name: `${createHash("sha256").update(picture).digest("hex").slice(0, 16)}.${type}`, picture };
  });
  if (copies[0].name === copies[1].name) refuse("the before picture and the after picture are the same. Nothing changed.");
  mkdirSync(join(dir, FOLDER), { recursive: true, mode: 0o700 });
  for (const { name, picture } of copies) save(join(dir, FOLDER, name), picture);
  return `Look: ${screen} · before ${copies[0].name} · after ${copies[1].name} · ${change}`;
}

function table(file) {
  const [head, ...lines] = readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => line.split("\t"));
  return lines.map((cells) => Object.fromEntries(head.map((column, i) => [column, cells[i] ?? ""])));
}

function looksOf(dir) {
  const kept = new Map(), state = new Map(table(join(dir, "tasks.tsv")).map((task) => [task.id, task.state]));
  for (const { at, task, decision, why } of table(join(dir, "decisions.tsv")).filter((row) => /^Look:.* · before /.test(row.decision))) {
    const [, screen = decision.slice(5).split(" · ")[0].trim(), before, after, change] = LOOK.exec(decision) ?? [], key = `${task} ${screen.toLowerCase()}`;
    kept.delete(key);
    kept.set(key, { at, task, screen, names: { before, after }, change, said: /^none\.?$/i.test(why) ? "" : why, built: state.get(task) === "merged" });
  }
  const pairs = [], older = [], unread = [];
  for (const look of [...kept.values()].reverse()) {
    if (look.change && pairs.length === NEWEST) { older.push(look); continue; }
    const pictures = Object.entries(look.names).map(([side, name]) => ({ side, name, bytes: KEPT.test(name) && plainFile(join(dir, FOLDER, name), PICTURE_BUDGET, true)?.bytes }));
    const gone = pictures.filter(({ bytes }) => !bytes).map(({ side }) => side);
    if (look.change && !gone.length) pairs.push({ ...look, pictures });
    else unread.push({ ...look, why: !look.change ? "The line is not in the form of a pair." : gone.length === 2 ? "Both pictures are missing." : `The ${gone[0]} picture is missing.` });
  }
  return { pairs, older, unread };
}

function tasteOf(dir) {
  const orders = join(dir, "standing.md");
  return (existsSync(orders) ? readFileSync(orders, "utf8") : "").split("\n").flatMap((order) => {
    const [line, ...about] = TASTE.exec(order)?.[1].split(" · ") ?? [];
    return line ? [{ line, marks: about.filter((part) => part.startsWith("Marked: ")).map((part) => part.slice(8)), source: about.filter((part) => !part.startsWith("Marked: ")).join(" · ").replace(/\bthe owner's words\b/i, "your words") || "No source" }] : [];
  });
}

const CSS = `:root{color-scheme:light dark;--bg:#fafafa;--soft:#f0f0f3;--line:#dcdce1;--text:#18181b;--muted:#52525b}
@media (prefers-color-scheme:dark){:root{--bg:#111113;--soft:#1f1f23;--line:#38383f;--text:#ededf0;--muted:#a5a5ae}}
*{box-sizing:border-box}body{max-width:640px;margin:0 auto;padding:22px 16px 60px;font:16px/1.5 system-ui,sans-serif;background:var(--bg);color:var(--text);overflow-wrap:anywhere}
h1{font-size:1.3rem;margin:0}h2{font-size:1.05rem;margin:26px 0 8px}h3{font-size:1rem;margin:0}p{margin:4px 0}
.m,small,figcaption{display:block;color:var(--muted);font-size:.875rem}small::first-letter{text-transform:uppercase}
ol{margin:0;padding-left:28px}li{margin:0 0 8px}.box{background:var(--soft);border-radius:10px;padding:12px;margin:8px 0}
article{border-top:1px solid var(--line);padding:12px 0 8px;margin-top:8px}
summary{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:8px 0;align-items:start;cursor:pointer;list-style:none}summary::-webkit-details-marker{display:none}
figure{margin:0;min-width:0}figcaption{margin-bottom:4px}h2~p{margin:8px 0}img{display:block;width:100%;max-height:min(50vw,330px);object-fit:cover;object-position:top;border:1px solid var(--line);border-radius:8px}
details[open] summary{display:flex;flex-wrap:wrap;justify-content:center;margin:8px calc(50% - min(50vw - 16px,560px))}details[open] figure{min-width:min(100%,440px);max-width:100%}details[open] img{max-height:none}
.lead{font-size:2.2rem;font-weight:750;line-height:1.1;letter-spacing:-.02em;margin:30px 0 34px;text-wrap:balance}.lead~h2{font-size:1rem}.lead~p.box{background:none;padding:0;color:var(--muted)}`;
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const day = (at) => { const { day, date } = localTime(at), year = date.slice(0, 4); return year === String(new Date().getFullYear()) ? day : `${day} ${year}`; };
const about = (look) => `${day(look.at)} · ${look.built ? "built" : "not built yet"}`;
const said = (look) => (look.said ? `You said: “${html(look.said)}”` : "");

function looksHtml(name, { pairs, older, unread }, taste) {
  const pairHtml = (look) => `<article><h3>${html(look.screen)}</h3><p class="m">${about(look)}</p>
<details><summary aria-label="Whole pictures of ${html(look.screen)}, before and after">${look.pictures.map(({ side, name, bytes }) => `<figure><figcaption>${side === "before" ? "Before" : "After"}</figcaption>${imageHtml(`${look.screen}, ${side}`, name, bytes)}</figure>`).join("")}</summary></details>
<p>${html(look.change)}</p>${look.said ? `<p>${said(look)}</p>` : ""}</article>`;
  const rest = older.length === 1 ? "The older one follows in words." : `The ${older.length} older ones follow in words.`;
  return pageHtml(`Taste page · ${html(name)}`, CSS, [
    `<h1>Taste page</h1><p class="m">${html(name)} · ${count(pairs.length + older.length, "pair")}</p>`,
    !pairs.length && !taste.length && `<p class="lead">No changed screen yet</p>`,
    `<h2>What you like</h2>`,
    taste.length ? `<ol>${taste.map(({ line, source, marks }) => `<li>${html(line)}<small>${html(source)}</small>${marks.map((mark) => `<small><b>Marked:</b> ${html(mark)}</small>`).join("")}</li>`).join("\n")}</ol>`
      : `<p class="box">What you say you like will show here in short lines, such as “Few colours.”</p>`,
    taste.length >= MOST_LINES && `<p class="box">${taste.length} of ${MOST_LINES} lines. For a new line, two of these join into one, or sage asks you which one goes out.</p>`,
    `<h2>Before and after, newest first</h2>`,
    pairs.length ? `<p class="m">Select a pair to see its whole pictures.${older.length ? ` The newest ${NEWEST} pairs have pictures. ${rest}` : ""}</p>` : `<p class="box">Each changed screen will show here in two pictures, with your words about it.</p>`,
    ...pairs.map(pairHtml),
    older.length && `<h2>Older pairs, in words</h2>`,
    ...older.map((look) => `<p><b>${html(look.screen)}</b> · ${about(look)}. ${html(look.change)} ${said(look)}</p>`),
    unread.length && `<div class="box"><b>${count(unread.length, "record")} that sage could not read:</b>${unread.map((look) => `<p>“${html(look.screen)}”, ${day(look.at)}. ${look.why}</p>`).join("")}</div>`,
  ].filter(Boolean).join("\n"));
}

export function writeLooksPage(logbook, env = process.env) {
  const dir = realpathSync(logbook), looks = looksOf(dir), taste = tasteOf(dir);
  const task = table(join(dir, "tasks.tsv")).find(({ id }) => TASK_ID.test(id))?.id;
  const folder = join(pagesFolder(basename(dir), env), task ?? ""), page = join(folder, LOOKS_PAGE);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  writeFileSync(page, looksHtml(logbookIdentity(dir).displayName ?? basename(dir).slice(0, -7), looks, taste));
  return [`page: ${page}${task ? ` (Page block: task ${task}, file ${LOOKS_PAGE})` : ""}`,
    `${count(looks.pairs.length + looks.older.length, "pair")} · ${count(taste.length, "taste line")}${taste.length > MOST_LINES ? `, over the limit of ${MOST_LINES}: join two, or ask the owner which one goes out` : ""}`,
    ...looks.unread.map((look) => `not read: "${look.screen}" of ${look.task}, ${day(look.at)}. ${look.why} To repair it, log the pair again with the same task and screen.`)].join("\n");
}

if (fileURLToPath(import.meta.url) === realOf(process.argv[1] ?? "")) {
  const [logbook, ...rest] = process.argv.slice(2);
  if (!logbook || rest.length || !LOGBOOK_FOLDER.test(basename(resolve(logbook)))) {
    console.error("usage: node looks.mjs <the logbook folder that sage logbook prints>");
    process.exit(2);
  }
  console.log(writeLooksPage(logbook));
}
