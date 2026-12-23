import { homedir } from "node:os";

const word = (words) => new RegExp(`(?:^|[\\s;&|(\`/])(?:${words})(?:\\.exe)?(?=$|[\\s;&|)\`<>])`, "i");
const all = (...forms) => (text) => forms.every((form) => form.test(text));
const literal = (path) => path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function touchedRule(text, env = process.env) {
  const plain = text.replace(/\\\n/g, "").replace(/['"\\]/g, ""), home = env.HOME || homedir();
  const rows = [
    [1, all(new RegExp(`(?:~|\\$HOME|\\$\\{HOME\\}|${literal(home)})/\\.|(?:^|[\\s/=])\\.codex\\b|\\.claude/settings${env.SAGE_HOME ? `|${literal(env.SAGE_HOME)}` : ""}`))],
    [3, all(word("rm|mv|pkill|killall|kill-port|fkill|launchctl"))],
    [3, all(word("git"), /\b(?:reset|clean|checkout|restore|switch|stash|worktree)\b/i)],
    [4, all(word("codex"), /\b(?:resume|fork|queue)\b/i)],
    [2, all(word("gh"))],
    [2, all(word("git"), /\b(?:push|merge)\b/i)],
    [2, all(/\b(?:sage|state-server)\.mjs\b/)],
  ];
  return rows.find(([, hit]) => hit(plain))?.[0];
}

const FILE = /^(?:Edit|Write|MultiEdit|NotebookEdit|Read|Grep)$/, SHELL = /^(?:Bash|Monitor|PowerShell|mcp__terminal__.+)$/;
export function faultRule({ tool_name: tool = "", tool_input: input } = {}, env = process.env) {
  const { title, name, description, ...fields } = input ?? {};
  const texts = tool === "apply_patch" ? String(fields.command ?? "").match(/^\*\*\* (?:Add File|Update File|Delete File|Move to): .*$/gm) ?? []
    : FILE.test(tool) ? [fields.file_path, fields.notebook_path, fields.path] : SHELL.test(tool) ? Object.values(fields).flat() : [];
  return touchedRule(texts.filter((text) => typeof text === "string").join(" "), env);
}
