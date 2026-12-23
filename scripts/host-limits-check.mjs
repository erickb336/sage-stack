import { DEADLINE_SHARE, HOST_LIMITS } from "../packages/sage-core/host-limits.mjs";

const SHELL_TOOLS = ["Bash", "Monitor", "PowerShell", "mcp__terminal__run"], FILE_WRITES = ["Edit", "Write", "MultiEdit", "NotebookEdit"];

export function hostLimitProblems(claudeHooks, codexTimeouts, codexShare) {
  const problems = [], preToolUse = claudeHooks.PreToolUse ?? [];
  for (const g of preToolUse) for (const h of g.hooks) if (h.timeout !== HOST_LIMITS.claude) problems.push(`hooks/claude.json PreToolUse ${g.matcher}: timeout ${h.timeout}, but the host-limit table of sage-core (host-limits.mjs) says ${HOST_LIMITS.claude} s for Claude`);
  const shell = preToolUse.find((g) => SHELL_TOOLS.every((name) => new RegExp(`^(?:${g.matcher})$`).test(name)));
  if (!shell?.hooks.length || !shell.hooks.every((h) => h.onFailure === "block")) problems.push('hooks/claude.json PreToolUse: the shell tools (Bash, Monitor, PowerShell, mcp__terminal__) need one entry of their own with "onFailure": "block"');
  const writes = preToolUse.find((g) => FILE_WRITES.every((name) => new RegExp(`^(?:${g.matcher})$`).test(name)));
  if (!writes?.hooks.length || !writes.hooks.every((h) => h.onFailure === "block") || ["Read", "Agent"].some((name) => new RegExp(`^(?:${writes.matcher})$`).test(name))) problems.push('hooks/claude.json PreToolUse: the file writes (Edit, Write, MultiEdit, NotebookEdit) need one entry of their own with "onFailure": "block" (hard rule 1 fails closed), apart from the reads and the agent tools');
  for (const event of ["PreToolUse", "PermissionRequest"]) if (codexTimeouts[event] !== HOST_LIMITS.codex) problems.push(`sage-codex hooks/launch.mjs: TIMEOUTS.${event} is ${codexTimeouts[event]}, but the host-limit table of sage-core (host-limits.mjs) says ${HOST_LIMITS.codex} s for Codex`);
  if (codexShare !== DEADLINE_SHARE) problems.push(`sage-codex hooks/launch.mjs: DEADLINE_SHARE is ${codexShare}, but sage-core's host-limits.mjs says ${DEADLINE_SHARE}`);
  return problems;
}
