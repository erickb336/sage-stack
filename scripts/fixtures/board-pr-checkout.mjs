import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { USERS_FOLDER } from "../../packages/sage-core/pull-request.mjs";
import { writeTasksLogbook } from "./board-app.mjs";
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
export function writeShowcaseLogbook(dir, now, worktrees) {
  const book = writePrLogbook(dir, now, { worktrees, agents: true, about: true, documents: true, failedRuns: false });
  mkdirSync(join(book, USERS_FOLDER));
  for (const [task, text] of Object.entries(GOT)) writeFileSync(join(book, USERS_FOLDER, `${task}.md`), `${text}\n`);
  mkdirSync(join(book, "briefs"), { recursive: true });
  writeFileSync(join(book, "briefs", "R30.md"), BRIEF);
  return book;
}
