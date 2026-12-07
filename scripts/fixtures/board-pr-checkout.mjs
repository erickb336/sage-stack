import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { writeTasksLogbook } from "./board-app.mjs";
import { editTable } from "./logbook-edit.mjs";
import { installMergeHead } from "./merge-head.mjs";

export function writePrLogbook(dir, now, { worktrees = join(dir, "worktrees"), ...options } = {}) {
  const root = join(dir, "logbooks");
  const book = writeTasksLogbook(root, worktrees, now, { ...options, prs: true });
  const checkout = join(dir, "sample-app");
  mkdirSync(checkout);
  const sha = installMergeHead(checkout);
  writeFileSync(join(root, "bindings.tsv"), `root\tfolder\tcommits\tat\n${checkout}\t${basename(book)}\t${sha}\t${now}\n`);
  editTable(book, "ledger", rows => rows.map(row => row.pr === "14" ? { ...row, sha } : row));
  const file = join(book, "observations.json");
  const observations = JSON.parse(readFileSync(file, "utf8"));
  observations.records.find(row => row.kind === "pr" && row.data.number === 14).data.head = sha;
  writeFileSync(file, JSON.stringify(observations));
  return book;
}
