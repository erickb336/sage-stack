import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { BOARD_PHRASES } from "../packages/sage-core/board-intent.mjs";
import { DEADLINE_SHARE, HOST_LIMITS } from "../packages/sage-core/host-limits.mjs";
import { ADMIT_LEASE_MS, CAPACITY_PHRASE, COUNT_KEYS, ROUND_CEILING } from "../packages/sage-core/logbook-fields.mjs";
import { PHRASES } from "../packages/sage-core/mode-policy.mjs";
import { FORMS, READ_FORMS } from "../packages/sage-core/state-forms.mjs";
import { withBlock } from "./dictionary.mjs";

export const GUIDE = "docs/guide";
export const tableStart = (name) => `<!-- The ${name} table comes from the code (scripts/guide-tables.mjs): change the code, then run npm run build. -->`;
export const tableEnd = (name) => `<!-- The end of the ${name} table. -->`;

const code = (s) => `\`${s}\``;
const cell = (s) => s.replace(/\|/g, "\\|");
const list = (items) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : items.join(""));
const table = (head, rows) => [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.map(cell).join(" | ")} |`)].join("\n");

function phrases() {
  const switches = Object.entries(PHRASES).map(([phrase, { what }]) => [code(phrase), `It ${what}.`]);
  const boards = BOARD_PHRASES.map(([a, b, what]) => [`${code(a)} or ${code(b)}`, `It shows ${what}.`]);
  return [
    "Send each switch phrase alone, as the whole message:",
    "",
    table(["Phrase", "What it does"], switches),
    "",
    "Put a board phrase at the start of a message:",
    "",
    table(["Phrase", "What it does"], boards),
    "",
    `In Codex, the message ${code(`${CAPACITY_PHRASE} <n>`)}, alone, raises the agent limit to ${code("<n>")}, at most ${COUNT_KEYS.max_agents.top}.`,
  ].join("\n");
}

const WHO = {
  read: "anyone, also an agent",
  any: "a chief",
  new: "a chief",
  milestone: "a chief",
  artifact: "a chief",
  free: "a chief, with no chief id",
  owner: "you, or the chief for you",
};
const SAMPLE = { "<T>": "T1", "<R>": "R1", "<M>": "M1", "<C>": "C1" };
function whoWith(row, form) {
  const pos = form.split(" ").slice(1).map((w) => SAMPLE[w] ?? w);
  const { kind } = typeof row.need === "function" ? row.need(pos) : row.need;
  return `${kind === "task" ? "the task's owning chief" : WHO[kind]}${row.lead ? `, or ${kind === "task" ? "its" : "the task's"} lead` : ""}`;
}
function whoRuns(row) {
  const alone = whoWith(row, row.form.replace(/\s*\[[^\]]*\]/g, "")), full = whoWith(row, row.form.replace(/[[\]]/g, ""));
  return full === alone ? alone : `${alone}; with ${code(/\[([^\]]*)\]/.exec(row.form)[1])}, ${full}`;
}

function commands() {
  return [
    `Any agent may run the read forms: ${list(READ_FORMS.map(code))}. Every other form writes the logbook: only the chief and a lead record there.`,
    "",
    table(["Command", "Who runs it"], FORMS.map((row) => [code(`sage ${row.form}`), whoRuns(row)])),
  ].join("\n");
}

function limits() {
  const settings = Object.entries(COUNT_KEYS).map(([key, c]) => [code(key), String(c.value), `${c.floor} to ${c.top}`, `${c.counts[0].toUpperCase()}${c.counts.slice(1)}.`]);
  const fixed = [
    ["Repair rounds that the chief gives itself on autopilot", `up to round ${ROUND_CEILING}`],
    ["Time for an admitted run's agent to start", `${ADMIT_LEASE_MS / 60_000} minutes`],
    ...Object.entries(HOST_LIMITS).map(([host, seconds]) => [`sage's deadline for one hook call in ${host === "claude" ? "Claude Code" : "Codex"}`, `${seconds * DEADLINE_SHARE} s of the host's ${seconds} s`]),
  ];
  return [
    "Settings: ask the chief, which runs `sage config <key>=<n>`. A value outside the range is refused. In Codex, `max_agents` has its own rule ([The agent limit](#the-agent-limit)).",
    "",
    table(["Setting", "Default", "Range", "What it counts"], settings),
    "",
    "Fixed limits: only a change of the code changes them.",
    "",
    table(["Limit", "Value"], fixed),
  ].join("\n");
}

export const TABLES = { phrases, commands, limits };

export function guideTables(root) {
  const out = new Map(), used = new Set();
  for (const name of readdirSync(join(root, GUIDE)).filter((f) => f.endsWith(".md")).sort()) {
    const file = `${GUIDE}/${name}`, text = readFileSync(join(root, file), "utf8");
    const found = Object.keys(TABLES).filter((t) => text.includes(tableStart(t)));
    for (const [, unknown] of text.matchAll(/<!-- The ([\w ]+) table comes from the code \(scripts\/guide-tables\.mjs\)/g)) if (!TABLES[unknown]) throw new Error(`${file}: there is no generated table "${unknown}"; the tables are ${Object.keys(TABLES).join(", ")}`);
    if (!found.length) continue;
    out.set(file, found.reduce((page, t) => withBlock(page, tableStart(t), tableEnd(t), TABLES[t](), `the ${t} table`, file), text));
    found.forEach((t) => used.add(t));
  }
  for (const t of Object.keys(TABLES)) if (!used.has(t)) throw new Error(`no page of ${GUIDE} has the ${t} table; put its lines ${tableStart(t)} and ${tableEnd(t)} on the page that gives it`);
  return out;
}
