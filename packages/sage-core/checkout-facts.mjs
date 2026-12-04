import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { docsOnly } from "./docs-only.mjs";
import { instructionExposure } from "./instruction-inputs.mjs";
import { lintBase } from "./lint.mjs";
import { readLocalGit } from "./local-git.mjs";

export const CHECKOUT_FACTS = {
  instructions: instructionExposure,
  lint(checkout) {
    try {
      const at = lintBase(checkout);
      return at.config || (!at.main && at.local) ? at : null;
    } catch (e) {
      return { error: e?.code ?? (typeof e?.status === "number" ? `git exit ${e.status}` : e?.message ?? String(e)) };
    }
  },
  docs: (checkout, sha, docsPaths) => docsOnly(checkout, sha, docsPaths ?? undefined),
  carry(checkout, from, head, reviewed) {
    try {
      return cleanMergesOfMain(checkout, from, head, new Set(reviewed));
    } catch (e) {
      return `git could not read it (${e?.code ?? (typeof e?.status === "number" ? `exit ${e.status}` : e?.signal ?? e?.message)})${e?.status === 128 ? ": the folder is not a git clone, or it lacks origin/main or a head (fetch origin)" : ""}`;
    }
  },
};

function cleanMergesOfMain(project, from, head, reviewed) {
  const out = (args, input) => readLocalGit(project, args, input).toString();
  const yes = (args) => {
    try {
      return out(args), true;
    } catch (e) {
      if (e?.status === 1) return false;
      throw e;
    }
  };
  const main = out(["rev-parse", "--verify", "--end-of-options", "refs/remotes/origin/main^{commit}"]).trim();
  const line = out(["rev-list", "--first-parent", "--parents", `${from}..${head}`]).trim().split("\n").filter(Boolean).map((l) => l.split(" "));
  if (!line.length) return `${head} is not a later commit than ${from}`;
  if (line.some(([, first], i) => first !== (line[i + 1]?.[0] ?? from))) return `${from} is not on the first-parent line of ${head} (a rebase or an amended commit)`;
  const skipped = out(["rev-list", `${from}..${head}`]).split("\n").find((commit) => reviewed.has(commit));
  if (skipped) return `${skipped}, between them, has a review or QA verdict of the task, which the carry would skip`;
  for (const [commit, first, other, ...more] of line) {
    if (!other || more.length) return `${commit} is not a merge of two parents`;
    if (!yes(["merge-base", "--is-ancestor", other, main])) return `${commit} merges ${other}, which is not on origin/main (fetch origin if main moved)`;
    const tree = (() => {
      const write = mkdtempSync(join(tmpdir(), "sage-merge-tree-"));
      try {
        const objects = { write, read: out(["rev-parse", "--path-format=absolute", "--git-path", "objects"]).trim() };
        return readLocalGit(project, [`--attr-source=${other}`, "-c", "core.attributesFile=/dev/null", "merge-tree", "--write-tree", "--no-messages", first, other], undefined, { objects }).toString().split("\n")[0];
      } catch (e) {
        if (e?.status === 1) return "conflict";
        if (e?.status === 129) return "old git";
        throw e;
      } finally { rmSync(write, { recursive: true, force: true }); }
    })();
    if (tree === "conflict") return `${commit} merges ${other} with a conflict`;
    if (tree === "old git") return "this Git has no --attr-source option, so it cannot read the merge with the attributes of main (update Git)";
    if (tree !== out(["rev-parse", "--verify", `${commit}^{tree}`]).trim()) return `${commit} is not the clean merge of its parents (it resolves a conflict or adds an edit)`;
  }
  const patchId = (sha) => {
    const base = out(["merge-base", main, sha]).trim();
    const diff = readLocalGit(project, ["diff-tree", "-r", "-p", "--binary", "--no-color", "--no-ext-diff", "--no-textconv", base, sha]);
    return out(["patch-id", "--stable"], diff).split(" ")[0];
  };
  const [before, after] = [patchId(from), patchId(head)];
  if (!before) return `${from} has no diff of its own from origin/main`;
  return before === after ? "" : "the pull request's own diff changed (its patch-id is not the same)";
}
