import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

const tree = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const commit = "tree " + tree + "\nauthor Sage <sage@example.test> 946684800 +0000\ncommitter Sage <sage@example.test> 946684800 +0000\n\nA reviewed fixture with no agent inputs.\n";
export const fixtureHead = createHash("sha1").update("commit " + Buffer.byteLength(commit) + "\0" + commit).digest("hex");

export function installMergeHead(project) {
  const git = (args, input = "") => execFileSync("git", ["-C",project,...args], {input,encoding:"utf8",stdio:["pipe","pipe","pipe"]}).trim();
  if (!existsSync(join(project,".git"))) git(["init","-q","-b","main"]);
  git(["hash-object","-w","-t","tree","--stdin"]);
  const head = git(["hash-object","-w","-t","commit","--stdin"],commit);
  if (head !== fixtureHead) throw Error("unexpected fixture commit");
  git(["update-ref","refs/remotes/origin/main",head]);
  return head;
}
