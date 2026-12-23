import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { programsRun } from "./command-reader.mjs";
import { gitSubcommand, programName, unreadable } from "./command-policy.mjs";
import { readLocalGit } from "./local-git.mjs";
import { literalNames, scratchTarget } from "./shell-write-policy.mjs";

const fold = (text) => text.normalize("NFKC").toLowerCase();
const bare = (text) => text.replace(/\\\n/g, "").replace(/['"\\]/g, "");
const gitThen = (text, word) => new RegExp(`\\b${word}\\b`, "i").test(/\bgit\b([\s\S]*)/i.exec(text)?.[1] ?? "");
const quoted = (name) => `"${[...String(name).replace(/(?! )[\p{Cc}\p{Cf}\p{Z}"'`‘-‟＂]/gu, "")].slice(0, 60).join("")}"`;

const NO_STASH = "an agent never runs git stash: every worktree of a repo shares one stash list, so another agent can pop or drop your work. To test old code, use git worktree add --detach <scratch> <sha>, or git show <sha>:<path> into your scratch folder.";
const UNIX_PROCESS = "pkill|kill|killall|top|htop|fuser|pidof|kill-port|fkill|launchctl";
const POWERSHELL_PROCESS = "get-process|stop-process|gps|spps";
const isProcess = (name = "") => {
  const bare = programName(name.replace(/(?<=.)@.*$/, ""));
  return new RegExp(`^(?:${UNIX_PROCESS}|${POWERSHELL_PROCESS})$`, "i").test(bare);
};
export const NO_PROCESS = (word) => `an agent never signals or controls a real process, so ${quoted(word)} is refused: an agent only looks at the processes, with lsof, pgrep or ps. Code that you test never reads or signals the real process list (standing order 14): put a fake ps or kill in a folder under the temp folder (/tmp, or the folder that TMPDIR names) and put that folder first on PATH: a fake in any other folder is refused. The fake ps prints a start time in the past (for example "Sat Jan  1 00:00:00 2000"). Run a fake kill by its path: a bare kill is the shell's builtin. Use literal paths: the hook does not expand variables. To stop your own server or background job, run it as a background task and stop that task. A process that you started with & (or nohup, disown or setsid) is no task, and no agent can stop it: name its command and port in your report, so that the chief stops it.`;
const NO_ENVIRONMENT = (word) => `an agent prints no process environment, so ${quoted(word)} with this option is refused: the environment of a process can hold a token (standing order 40). Run ps without E in an option and without e in an option word with no dash, for example ps aux, ps -ef, ps -p <pid> or ps -o pid,command.`;
const PS_LONG_VALUE = /^--(?:cols|columns|format|group|Group|lines|pid|ppid|quick-pid|rows|sid|sort|tty|user|User|width)$/;
function psEnvironment(args) {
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
const inTemp = (file) => !!file && TEMP.some((t) => file.startsWith(`${t}/`));
const PROCESS_TEXT = new RegExp(`(?:^|[\\s;&|(\`'"/<>])(?:${UNIX_PROCESS}|${POWERSHELL_PROCESS})(?:\\.exe)?(?=$|[\\s;&|)\`'"<>])`, "im");

export const sh = (text) => /^[\w./=:@%+,-]+$/.test(text) ? text : `'${text.replace(/'/g, "'\\''")}'`;
export const identityWords = ({ email, name }) => `${name ? `-c user.name=${sh(name)} ` : ""}-c user.email=${sh(email)}`;

const pluginNames = (homes) => homes.map(({ programs }) => programs[0]).join(" or ");
const pluginFix = (homes) => `Set the homes in the same command, as literal folders under the temp folder (or $TMPDIR), outside your home: ${homes.map(({ programs, folder, setting }) => `HOME=<scratch> ${setting}=<scratch>/${folder} ${programs[0]} plugin ...`).join(", or ")}. An export, a sourced env file, a bash -c inside or a variable that the hook cannot read does not count.`;
const NO_PLUGIN = (homes, word, why) => `an agent runs a ${pluginNames(homes)} plugin command only with a scratch home, so ${quoted(word)} is refused: ${why}. With the real home, it changes the owner's installed plugins and marketplace clones. ${pluginFix(homes)}`;
function pluginHomeProblem(command, cwd, path, env, homes) {
  const text = fold(command);
  if (!text.includes("plugin") || !homes.some(({ programs }) => programs.some((p) => text.includes(p)))) return undefined;
  let runs;
  try {
    runs = programsRun(literalNames(command, { TMPDIR: env.TMPDIR }), cwd, path);
  } catch (e) {
    return /\bplugins?\b/i.test(bare(command)) ? `${unreadable(e, `a ${pluginNames(homes)} plugin command`)} ${pluginFix(homes)}` : undefined;
  }
  const home = resolve(env.HOME || homedir());
  const scratch = (value) => typeof value === "string" && isAbsolute(value) && resolve(value) !== home && !resolve(value).startsWith(`${home}/`) && scratchTarget(value, cwd, TEMP);
  for (const { word, args, vars = [] } of runs) {
    const name = programName(word).replace(/(?<=.)@.*$/, ""), { folder: dot, setting } = homes.find(({ programs }) => programs.includes(name)) ?? {};
    if (!setting || !args.some((a) => /^plugins?$/.test(a))) continue;
    const set = Object.fromEntries(vars.map((v) => [v.slice(0, v.indexOf("=")), v.slice(v.indexOf("=") + 1)]));
    const folder = (setting in set ? set[setting] : env[setting]) || join(set.HOME ?? home, dot);
    const shown = [word, ...args].join(" ");
    if (!("HOME" in set)) return NO_PLUGIN(homes, shown, "the command does not set HOME, so it runs with your real home");
    if (!scratch(set.HOME)) return NO_PLUGIN(homes, shown, `HOME=${set.HOME} is not a literal folder under the temp folder, outside your home and the project`);
    if (!scratch(folder)) return NO_PLUGIN(homes, shown, `its ${setting} would be ${folder}, which is not a literal folder under the temp folder, outside your home and the project`);
  }
  return undefined;
}

export function agentCommandProblem(command, cwd, path = process.env.PATH ?? "", { env = process.env, pluginHomes = [] } = {}) {
  const plugin = pluginHomeProblem(command, cwd, path, env, pluginHomes);
  if (plugin) return plugin;
  let runs;
  try {
    runs = programsRun(command, cwd, path);
  } catch (e) {
    const text = bare(command), program = PROCESS_TEXT.exec(text)?.[0].replace(/^\W/, "");
    const [what, why] = gitThen(text, "stash") ? ["git stash", NO_STASH] : program ? [`a process program (${quoted(program)})`, NO_PROCESS(program)] : [];
    return why && `${unreadable(e, what)} ${why[0].toUpperCase()}${why.slice(1)}`;
  }
  for (const { word, file, args } of runs) {
    const name = programName(word);
    if (name === "git" && /^stash$/i.test(gitSubcommand(args, 0))) return NO_STASH;
    if ((isProcess(name) || isProcess(file ?? "")) && !inTemp(file)) return NO_PROCESS(word);
    if ([name, programName(file ?? "")].some((n) => /^ps$/i.test(n)) && !inTemp(file) && psEnvironment(args)) return NO_ENVIRONMENT(word);
  }
  return undefined;
}
