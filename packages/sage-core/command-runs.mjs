import { sh } from "./agent-rules.mjs";
import { programsRun } from "./command-reader.mjs";
import { programName } from "./program-name.mjs";
import { ghApiMethod, ghWords } from "./command-policy.mjs";

const line = (value) => typeof value === "string" ? value : Array.isArray(value) && value.every((word) => typeof word === "string") ? value.map(sh).join(" ") : "";
export function toolCommands(tool, input) {
  const { command, args, title, name, description, cwd, ...rest } = input ?? {};
  if (!/^mcp__terminal__/.test(tool)) return typeof command === "string" ? [command] : [];
  const programs = [command, ...Object.values(rest)].map(line).filter(Boolean), tail = line(args);
  return [...new Set(programs.length ? programs.map((program) => [program, tail].filter(Boolean).join(" ")) : [tail].filter(Boolean))];
}
const NODE_VALUE = /^(?:-e|--eval|-p|--print|-r|--require|--import|--loader|--experimental-loader|-C|--conditions|--input-type|--title)$/;
const TOOL_FILE = /(?:^|[/\\])sage\.mjs$/i;
export function stateToolRun(command, cwd) {
  const { programs } = programsRun(command, cwd, undefined, { contextEvidence: true });
  const found = [];
  for (const { run, wrapper, uncertainDirectory } of programs) {
    if (wrapper) continue;
    let script = run.word, args = run.args;
    if (/^(?:node|nodejs)$/.test(programName(run.word))) {
      let k = 0;
      for (; k < run.args.length && /^-./.test(run.args[k]) && run.args[k] !== "--"; k++) if (NODE_VALUE.test(run.args[k])) k++;
      if (run.args[k] === "--") k++;
      let j = k;
      while (j < run.args.length && !TOOL_FILE.test(run.args[j]) && /^--?[^=]+$/.test(run.args[j - 1] ?? "") && !run.args[j].startsWith("-")) j++;
      if (TOOL_FILE.test(run.args[j] ?? "")) k = j;
      [script, ...args] = run.args.slice(k);
    }
    if (TOOL_FILE.test(script ?? "")) found.push({ script, args, dir: uncertainDirectory ? undefined : run.dir });
  }
  return found;
}

export function ghRuns(command, cwd, path) {
  const { programs } = programsRun(command, cwd, path, { contextEvidence: true });
  return programs.filter(({ run, wrapper }) => !wrapper && programName(run.word) === "gh").map(({ run }) => {
    const [group, sub] = ghWords(run.args);
    return { group, sub, method: group === "api" ? ghApiMethod(run.args) : undefined, args: run.args };
  });
}
const GH_READS = new Set(["view", "list", "status", "checks", "diff", "watch"]);
export function agentGh({ group, sub, method, args = [] }) {
  if (args.length < 4 && args.at(-1) === "--help") return true;
  if (group === "auth") return sub === "status" && !args.some((a) => /^(?:-[^-]*t|--show-token)/.test(a));
  if (group === "api") return method === "GET";
  return group === "status" || group === "search" || GH_READS.has(sub) || (group === "pr" && ["create", "comment", "edit"].includes(sub));
}
export const agentGhWhy = (run) => `an agent runs gh reads (${[...GH_READS].join(", ")}, gh search, and gh api with GET) that print no token, and of the writes only gh pr create, comment and edit. ${JSON.stringify(["gh", run.group, run.group === "api" ? run.method : run.sub].filter(Boolean).join(" "))} is outside that list. Put the command in your report.`;
