import { realpathSync } from "node:fs";
import { join } from "node:path";
import { boardLinkStop, chiefBeat, endDeadline, keepStartAnswers, startDeadline } from "../core/index.mjs";
import { readMode, tool } from "../skills/sage/sage.mjs";
import { briefAnswer } from "./brief-hook.mjs";
import { gateAnswer } from "./gate-hook.mjs";
import { messageCheck } from "./message-check.mjs";
import { reportGate } from "./report-gate.mjs";
import { answer } from "./sage-codex-hook.mjs";
import { startStatus } from "./session-start-hook.mjs";
import { markFile, modeDirectory, privateDirectory, readState, saveState, stateKey } from "./hook-state.mjs";
import { TIMEOUTS } from "./launch.mjs";

const mode = (input) => answer(input, process.env);
const stop = (input) => reportGate(input, process.env);
const BOARD_LINK_WAIT_MS = TIMEOUTS.Stop * 600;
const check = async (input) => {
  const reasons = [messageCheck(input, process.env), await boardLinkStop(input, { budgetMs: BOARD_LINK_WAIT_MS })].map((out) => out?.reason).filter(Boolean);
  return reasons.length ? { decision: "block", reason: reasons.join("\n\n") } : undefined;
};
const pushed = (input) => { try { tool.observePush(input.tool_input?.command, input.cwd, process.env); } catch {} };
export const ROUTES = {
  SessionStart: [["source", /^(?:startup|resume|clear)$/, startStatus], ["source", /^(?:compact|fork)$/, mode]],
  UserPromptSubmit: [[null, null, mode]],
  PreToolUse: [["tool_name", /^(?:Bash|apply_patch|mcp__(?:sage|terminal)__.+)$|(?:spawn|resume)_agent$|^(?:multi_agent_v1)?send_input$|(?:send_message|followup_task)$/, gateAnswer]],
  PermissionRequest: [["tool_name", /^Bash$/, gateAnswer]],
  PostToolUse: [["tool_name", /spawn_agent$/, briefAnswer], ["tool_name", /^Bash$/, pushed]],
  SubagentStart: [[null, null, briefAnswer]],
  SubagentStop: [[null, null, stop]],
  Stop: [[null, null, check]],
};

function routed(event, input, context) {
  for (const [field, pattern, hook] of ROUTES[event] ?? []) {
    const value = input?.[field];
    if (pattern && typeof value === "string" && !pattern.test(value)) continue;
    return hook(input, context);
  }
  return undefined;
}

function beat(input, env = process.env) {
  if (env.SAGE_HOOKS === "off" || !ROUTES[input?.hook_event_name] || typeof input.cwd !== "string" || !stateKey(input)) return;
  try {
    const session = { session_id: input.session_id }, dir = join(modeDirectory(env), "live"), file = join(dir, `${stateKey(session)}.json`);
    let last, pid;
    try { last = readState(file); } catch {}
    try { pid = readState(markFile(modeDirectory(env), input.session_id)).pid; } catch {}
    if (pid !== process.ppid) pid = undefined;
    const { sage, autopilot } = readMode({ session: input.session_id }, env);
    const next = chiefBeat({ last, mode: { sageMode: sage, autopilot }, now: Date.now(), project: input.cwd, native: input.session_id, provider: "codex", tool, env, pid });
    if (next === last) return;
    privateDirectory(dir);
    saveState(file, next);
  } catch {}
}

const PICKUPS = ["UserPromptSubmit", "PostToolUse"];
export function pickup(event, input, output, env = process.env) {
  if (env.SAGE_HOOKS === "off" || !PICKUPS.includes(event) || !input || "agent_id" in input || typeof input.cwd !== "string" || typeof input.session_id !== "string") return output;
  let lines;
  try {
    if (!readMode({ session: input.session_id }, env).sage) return output;
    lines = tool.pickupAnswers(realpathSync.native(input.cwd), input.session_id, env);
  } catch { return output; }
  if (!lines.length) return output;
  const note = [`sage: the owner answered on the board, and this hook applied ${lines.length === 1 ? "that answer" : "those answers"} for you at this turn. Tell the owner what each one did, and go on from it:`, ...lines.map((line) => `- ${line}`)].join("\n");
  const given = output?.hookSpecificOutput?.additionalContext;
  return { ...output, hookSpecificOutput: { hookEventName: event, additionalContext: given ? `${given}\n\n---\n\n${note}` : note } };
}

const TIMED = new Set(["PreToolUse", "PermissionRequest"]);
export async function dispatch(event, input, context) {
  if (TIMED.has(event)) startDeadline("codex", context?.started ?? Date.now());
  if (context?.launcherVersion) keepStartAnswers(join(modeDirectory(process.env), "cache"));
  try {
    const output = pickup(event, input, await routed(event, input, context));
    setImmediate(() => beat(input));
    return output;
  } finally {
    endDeadline();
  }
}
