import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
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

export const writeShowcaseLogbook = (dir, now, worktrees) => writePrLogbook(dir, now, { worktrees, agents: true, about: true, documents: true, failedRuns: false });
