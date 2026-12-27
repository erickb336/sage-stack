import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { USERS_FOLDER } from "../../packages/sage-core/pull-request.mjs";
import { writeTasksLogbook } from "./board-app.mjs";
import { guideLine } from "./guide-record.mjs";
import { editTable } from "./logbook-edit.mjs";
import { installMergeHead } from "./merge-head.mjs";

export function bindCheckout(root, checkout, folder, at) {
  mkdirSync(checkout);
  const sha = installMergeHead(checkout);
  writeFileSync(join(root, "bindings.tsv"), `root\tfolder\tcommits\tat\n${checkout}\t${folder}\t${sha}\t${at}\n`);
  return sha;
}

export function writePrLogbook(dir, now, { worktrees = join(dir, "worktrees"), ...options } = {}) {
  const root = join(dir, "logbooks");
  const book = writeTasksLogbook(root, worktrees, now, { ...options, prs: true });
  const sha = bindCheckout(root, join(dir, "sample-app"), basename(book), now);
  editTable(book, "ledger", rows => rows.map(row => row.pr === "14" ? { ...row, sha } : row));
  const file = join(book, "observations.json");
  const observations = JSON.parse(readFileSync(file, "utf8"));
  observations.records.find(row => row.kind === "pr" && row.data.number === 14).data.head = sha;
  writeFileSync(file, JSON.stringify(observations));
  return book;
}

const GOT = { T1: "Each install gets the same files.", T9: "Two people can edit one list. The board keeps both changes." };
const BRIEF = `ROLE        Lead
GOAL        Two projects share one limit, so no project takes all the agents.
ACCEPTANCE
- A project that waits gets the next free agent
- The board shows who waits
- A change of the limit works at once
BUDGET      2 hours of agent time and 3 M tokens
REPORT      The report.
`;
const PAST = ["import", "search page", "labels", "sharing link", "photo size", "empty list", "undo", "print view", "short names", "reminders", "time zones", "keyboard keys"];
function addTimes(book, now) {
  const at = hours => new Date(Date.parse(now) - hours * 3_600_000).toISOString();
  const past = PAST.map((name, i) => ({ id: `T${60 + i}`, name: `Sample ${name}`, end: 26 + i * 11, build: 0.4 + i * 0.25, review: 0.2 + i * 0.12 }));
  editTable(book, "tasks", rows => [...rows, ...[...past.map(task => ({ ...task, state: "merged" })), { id: "T42", name: "Sample dark theme", state: "framed" }].map(({ id, name, state }) => ({ ...rows[0], id, title: name, state, priority: "P2", milestone: "" }))]);
  editTable(book, "runs", rows => [...rows, ...past.flatMap(({ id, end, build, review }, i) => [["designer", build + review + 0.3, build + review, 420_000], ["implementer", build + review, review, 1_500_000], ["code-reviewer", review, 0, 900_000], ["lead", build + review + 0.4, 0, 700_000], ...i % 5 ? [] : [["lead", build + review + 1.2, build + review + 0.6, 300_000]]].map(([role, from, to, spend], n) => ({ id: `R${100 + i * 5 + n}`, task: id, role, round: "0", status: "done", chief: "C1", spend_weighted: String(spend), started: at(end + from), ended: at(end + to) })))]);
  editTable(book, "decisions", rows => [...rows, ...past.map(({ id, end }) => ({ at: at(end), task: id, decision: "state merged", why: "sample" }))]);
}
export function writeShowcaseLogbook(dir, now, worktrees = join(dir, "worktrees")) {
  const book = writePrLogbook(dir, now, { worktrees, agents: true, about: true, documents: true, failedRuns: false });
  rmSync(join(worktrees, "sample-app-abc123", "pages", "T3", "hostile.md"));
  addTimes(book, now);
  editTable(book, "runs", rows => { writeFileSync(join(book, "guides.jsonl"), rows.filter(run => run.ended).map(guideLine).join("")); return rows; });
  mkdirSync(join(book, USERS_FOLDER));
  for (const [task, text] of Object.entries(GOT)) writeFileSync(join(book, USERS_FOLDER, `${task}.md`), `${text}\n`);
  mkdirSync(join(book, "briefs"), { recursive: true });
  writeFileSync(join(book, "briefs", "R30.md"), BRIEF);
  return book;
}
