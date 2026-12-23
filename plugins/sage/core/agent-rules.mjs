import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { programName } from "./program-name.mjs";
import { readLocalGit } from "./local-git.mjs";
import { scratchTarget } from "./shell-write-policy.mjs";

const PS_LONG_VALUE = /^--(?:cols|columns|format|group|Group|lines|pid|ppid|quick-pid|rows|sid|sort|tty|user|User|width)$/;
export function psEnvironment(args) {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--") return false;
    if (/^-[^-]/.test(arg)) {
      for (let k = 1; k < arg.length; k++) {
        if (arg[k] === "E") return true;
        if ("CGgMNOopqstUu".includes(arg[k])) { if (k === arg.length - 1) i++; break; }
      }
    } else if (PS_LONG_VALUE.test(arg)) i++;
    else if (/^[A-Za-z]+$/.test(arg)) {
      if (arg.includes("e")) return true;
      if ("kOopqtU".includes(arg.at(-1))) i++;
    }
  }
  return false;
}
export const TEMP = [...new Set([tmpdir(), "/tmp", process.env.TMPDIR].filter(Boolean).map((d) => { try { return realpathSync.native(d); } catch { return resolve(d); } }))];
const gitRead = (folder, args) => readLocalGit(folder, args, undefined, { timeout: 1500 }).toString();
const marksOf = (folders) => Object.fromEntries([...new Set(folders.filter(Boolean))].flatMap((folder) => {
  try { return [[folder, createHash("sha256").update(gitRead(folder, ["status", "--porcelain=v2", "--branch"]).replace(/^# branch\.(?:upstream|ab) .*\n/gm, "")).digest("hex")]]; } catch { return []; }
}));
export function checkoutMarks(project, branch) {
  let trees = [];
  try { trees = gitRead(project, ["worktree", "list", "--porcelain"]).split("\n\n").map((block) => ({ path: /^worktree (.+)$/m.exec(block)?.[1], branch: /^branch (.+)$/m.exec(block)?.[1] })); } catch {}
  return marksOf([trees[0]?.path, branch && trees.find((tree) => tree.branch === `refs/heads/${branch}`)?.path]);
}
export function changedCheckouts(marks) {
  const now = marksOf(Object.keys(marks ?? {}));
  return Object.keys(now).filter((folder) => now[folder] !== marks[folder]);
}
export const sh = (text) => /^[\w./=:@%+,-]+$/.test(text) ? text : `'${text.replace(/'/g, "'\\''")}'`;
export const identityWords = ({ email, name }) => `${name ? `-c user.name=${sh(name)} ` : ""}-c user.email=${sh(email)}`;

export function realPluginHome({ word, args, vars = [] }, cwd, env, homes) {
  const name = programName(word).replace(/(?<=.)@.*$/, ""), { programs, folder: dot, setting } = homes.find((home) => home.programs.includes(name)) ?? {};
  if (!setting || !args.some((a) => /^plugins?$/.test(a))) return undefined;
  const home = resolve(env.HOME || homedir()), set = Object.fromEntries(vars.map((v) => [v.slice(0, v.indexOf("=")), v.slice(v.indexOf("=") + 1)]));
  const scratch = (value) => typeof value === "string" && isAbsolute(value) && resolve(value) !== home && !resolve(value).startsWith(`${home}/`) && scratchTarget(value, cwd, TEMP);
  if (scratch(set.HOME) && scratch((setting in set ? set[setting] : env[setting]) || join(set.HOME, dot))) return undefined;
  return `HOME=<scratch> ${setting}=<scratch>/${dot} ${programs[0]} plugin ...`;
}
