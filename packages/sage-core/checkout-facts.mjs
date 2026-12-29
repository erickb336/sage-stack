import { docsOnly } from "./docs-only.mjs";
import { lintBase } from "./lint.mjs";
import { defaultBranch, mergedTree, NO_DEFAULT_BRANCH, readLocalGit } from "./local-git.mjs";

export const CHECKOUT_FACTS = {
  lint(checkout, mergedInto) {
    try {
      const at = lintBase(checkout, mergedInto ?? undefined);
      return at.config || (!at.main && at.local) ? at : null;
    } catch (e) {
      return { error: e?.code ?? (typeof e?.status === "number" ? `git exit ${e.status}` : e?.message ?? String(e)) };
    }
  },
  docs: (checkout, sha, docsPaths, mergedInto) => docsOnly(checkout, sha, docsPaths ?? undefined, mergedInto ?? undefined),
  carry(checkout, from, head, found, mergedInto) {
    try {
      return cleanMergesOfMain(checkout, from, head, new Set(found), mergedInto);
    } catch (e) {
      return `git could not read it (${e?.code ?? (typeof e?.status === "number" ? `exit ${e.status}` : e?.signal ?? e?.message)})${e?.status === 128 ? ": the folder is not a git clone, or it lacks a head (fetch origin)" : ""}`;
    }
  },
};

const MOVED_BY_MAIN = /\n(?:index [^\n]*(?=\n--- )|@@ [^\n]*)/g;
const CONTEXT = /\n(?: [^\n]*(?:\n\\ [^\n]*)?|(?=\n))/g;

export function ownDiff(project, main, sha) {
  const base = readLocalGit(project, ["merge-base", main, sha]).toString().trim();
  const near = readLocalGit(project, ["diff-tree", "-r", "-p", "-U3", "--full-index", "--no-color", "--no-ext-diff", "--no-textconv", base, sha]).toString("latin1").replace(MOVED_BY_MAIN, "");
  return { own: near.replace(CONTEXT, ""), near };
}

function cleanMergesOfMain(project, from, head, found, mergedInto) {
  const out = (args, input) => readLocalGit(project, args, input).toString();
  const yes = (args) => {
    try {
      return out(args), true;
    } catch (e) {
      if (e?.status === 1) return false;
      throw e;
    }
  };
  const branch = defaultBranch(project);
  if (!branch) return NO_DEFAULT_BRANCH;
  const { name } = branch, main = mergedInto ?? branch.sha;
  const line = out(["rev-list", "--first-parent", "--parents", `${from}..${head}`]).trim().split("\n").filter(Boolean).map((l) => l.split(" "));
  if (!line.length) return `${head} is not a later commit than ${from}`;
  if (line.some(([, first], i) => first !== (line[i + 1]?.[0] ?? from))) return `${from} is not on the first-parent line of ${head} (a rebase or an amended commit)`;
  const skipped = out(["rev-list", `${from}..${head}`]).split("\n").find((commit) => found.has(commit));
  if (skipped) return `${skipped}, between them, has a findings or qa-fail verdict of the task, which the carry would skip`;
  for (const [commit, first, other, ...more] of line) {
    if (!other || more.length) return `${commit} is not a merge of two parents`;
    if (!yes(["merge-base", "--is-ancestor", other, main])) return `${commit} merges ${other}, which is not on ${name} (fetch origin if main moved)`;
    const tree = mergedTree(project, first, other, (merge) => merge.conflict ? "conflict" : merge.oldGit ? "old git" : merge.tree, other);
    if (tree === "conflict") return `${commit} merges ${other} with a conflict`;
    if (tree === "old git") return "this Git has no --attr-source option, so it cannot read the merge with the attributes of main (update Git)";
    if (tree !== out(["rev-parse", "--verify", `${commit}^{tree}`]).trim()) return `${commit} is not the clean merge of its parents (it resolves a conflict or adds an edit)`;
  }
  const [before, after] = [from, head].map((sha) => ownDiff(project, main, sha));
  if (!before.own) return `${from} has no diff of its own from ${name}`;
  return before.own === after.own ? { nearby: before.near !== after.near } : "the pull request's own diff changed (its changed lines, git diff -U0, are not the same)";
}
