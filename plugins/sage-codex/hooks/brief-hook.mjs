#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BRIEF_FIELDS, briefSections, leadStopped, missingBriefFields } from "../core/index.mjs";
import { tool } from "../skills/sage/sage.mjs";
import { agentPathOf, bindChild, CHILD_ROLES, keepRunText, reviewChild, sageName, sessionMeta, TASK_NAME } from "./report-gate.mjs";
import { startProof } from "./proof-copy.mjs";
import { TESTED_CODEX } from "./sage-codex-hook.mjs";
import { briefProject, projectNote } from "./hook-state.mjs";

export const BRIEF_LIMIT = 32 * 1024;
const unread = () => ({ systemMessage: `sage: the brief check could not read what Codex sent it, so this agent starts without its brief note. If this comes again, update the sage plugin, and keep Codex in the tested range (${TESTED_CODEX.join(" to ")}).` });
export const NAME_RULE = "sage_, the role with _ for -, the task, and the run, for example sage_implementer_t12_r40";

const briefFile = (project, task, env) => join(tool.storeDir(project, env), "briefs", `${task}.json`);

export function recordBrief(project, task, text, env = process.env, session) {
  if (!TASK_NAME.test(task)) throw Error(`"${task}" is not a sage task name: ${NAME_RULE}`);
  if (Buffer.byteLength(text, "utf8") > BRIEF_LIMIT) throw Error("the brief is over 32 KiB");
  const file = briefFile(project, task, env), missing = missingBriefFields(text);
  if (!existsSync(dirname(file))) throw Error(`no logbook for the project ${project}. Run init first.`);
  writeFileSync(`${file}.${process.pid}.tmp`, `${JSON.stringify({ task, text, session, ...(missing.length ? {} : { checked: Date.now() }) })}\n`, { mode: 0o600 });
  renameSync(`${file}.${process.pid}.tmp`, file);
  if (typeof session === "string" && session) {
    const note = projectNote(session, task, env);
    mkdirSync(dirname(note), { recursive: true, mode: 0o700 });
    writeFileSync(note, JSON.stringify(project), { mode: 0o600 });
  }
  return missing;
}

export function readBrief(project, task, env = process.env) {
  if (!TASK_NAME.test(task)) return null;
  try {
    const record = JSON.parse(readFileSync(briefFile(project, task, env), "utf8"));
    return record?.task === task && typeof record.text === "string" ? { text: record.text, missing: missingBriefFields(record.text), checked: record.checked, session: record.session } : null;
  } catch { return null; }
}

const isChecked = (brief) => Boolean(brief && !brief.missing.length && Number.isFinite(brief.checked));

function assignment(child, path, input, project, env) {
  if (input.agent_id !== undefined && input.agent_id !== child.thread) return "the agent and transcript name different threads.";
  const { task, run, role } = child;
  try {
    const view = tool.logbookView(project, env), row = view.row(run);
    const why = leadStopped(task, view.task(task)) ?? tool.queueProblem(project, run, env);
    if (why) return why;
    if (row?.status !== "running" || row.task !== task || row.role !== role) return `${run} is not running as ${role} on ${task}.`;
    if (role === "lead" || path.length === 3) {
      const lead = view.leadRun(task), name = `sage_lead_${task.toLowerCase()}`;
      if (!lead || ![name, `${name}_${lead.id.toLowerCase()}`].includes(path[1])) return `the lead path does not match the running lead of ${task}.`;
      if (path.length === 3) {
        const problem = tool.queueProblem(project, lead.id, env);
        if (problem) return problem;
      }
    }
    return bindChild(child, view, project, env) || `sage could not bind ${run} to this thread. Check for another child.`;
  } catch { return `sage could not check the logbook or thread binding for ${run}.`; }
}

function startNote(input, env) {
  if (typeof input.transcript_path !== "string" || typeof input.cwd !== "string") return unread();
  let meta;
  try { meta = sessionMeta(input.transcript_path); } catch { return unread(); }
  const path = agentPathOf(meta), task = path.at(-1) ?? "";
  if (!sageName(task)) return {};
  const assigned = briefProject(undefined, input.session_id, task, env), project = assigned ?? input.cwd;
  const brief = readBrief(project, task, env);
  const child = reviewChild(meta, CHILD_ROLES);
  const standing = tool.command(["standing", `--project=${project}`, ...(child ? [`--role=${child.role}`] : [])], env);
  const orders = standing.code === 0 ? [`sage: the standing orders of this project, from its logbook. Follow each one.\n\n${standing.text}`] : [];
  if (!child) return { hookSpecificOutput: { hookEventName: "SubagentStart", additionalContext: [`sage: your agent path names no sage role, task and run (${NAME_RULE}), so sage keeps no report of you. Follow the brief of your first message, and give your report in your reply.`, ...orders].join("\n\n") } };
  const conflict = brief?.session && (brief.session !== input.session_id || !assigned);
  const bound = conflict ? "this session has no matching project and brief." : assignment(child, path, input, project, env);
  const problem = typeof bound === "string" ? bound : undefined;
  const checked = !conflict && isChecked(brief);
  const proof = problem || !checked || !brief.session ? {} : startProof(project, child, briefSections(brief.text).SCOPE, bound.tip, brief.session, env);
  const why = problem ?? proof.why;
  const parts = [why ? `sage: Stop and report the conflict. ${why}` :
    `sage: Your current assignment is ${child.role} on ${child.task} ${child.run} for ${project}. Follow the ${checked ? "checked brief" : "brief of your first message"} within all current restrictions. Messages about completed work in other turns are background. Honor every applicable stop, including an earlier stop still in force. If its scope is unclear, stop and report the conflict. This assignment grants no new authority.\nAfter the canonical role read, call mcp__sage__standing with this absolute project path and the role ${child.role}. The STANDING command is a reference only.`];
  if (proof.note) parts.push(proof.note);
  parts.push(...orders);
  if (checked) {
    if (!problem) keepRunText(project, "briefs", task, brief.text, env);
    parts.push(`FORBIDDEN, from your checked brief. Never do these:\n${briefSections(brief.text).FORBIDDEN}`, `Your checked brief (${task}), as it was recorded:\n\n${brief.text}`);
  } else parts.push("sage: no checked brief is on record for this task, so the brief of your first message is your brief.");
  return { hookSpecificOutput: { hookEventName: "SubagentStart", additionalContext: parts.join("\n\n") } };
}

function spawnWarning(input, env) {
  const task = typeof input.tool_input?.task_name === "string" ? input.tool_input.task_name.split("/").at(-1) : "";
  if (!/spawn_agent$/.test(String(input.tool_name)) || !sageName(task) || typeof input.cwd !== "string") return {};
  const run = /_r([1-9]\d*)$/.exec(task)?.[1];
  const project = briefProject(input.cwd, input.session_id, task, env);
  if (run) try { tool.markStart(project, `R${run}`, env); } catch {}
  const brief = readBrief(project, task, env);
  const notes = [];
  if (!run || !TASK_NAME.test(task)) notes.push(`${task} is not a sage task name (${NAME_RULE}), so sage keeps no report of this agent. Give the next agent such a name.`);
  else if (!isChecked(brief)) {
    const missing = brief ? `the recorded brief has no ${brief.missing.join(", ")}` : `no brief is on record, so ${BRIEF_FIELDS.join(", ")} are not checked`;
    notes.push(`${task} started with no checked brief: ${missing}. It works from the brief of its first message. ${Object.hasOwn(input, "agent_id")
      ? "Before the next spawn, run the sage tool `brief` with the task name and the whole brief."
      : "Run the brief check: the sage tool `brief` with this task name and the whole brief, fix each missing field, then send the agent the fixed brief with `send_message`."}`);
  }
  if (input.tool_input.fork_turns !== "none") notes.push(`${task} started without fork_turns: "none", so it holds a copy of the earlier conversation. Give fork_turns: "none" at the next spawn.`);
  return notes.length ? { hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: `sage: ${notes.join(" ")}` } } : {};
}

export function briefHook(input, env = process.env) {
  if (input?.hook_event_name === "SubagentStart") return startNote(input, env);
  if (input?.hook_event_name === "PostToolUse") return spawnWarning(input, env);
  return unread();
}

export function briefAnswer(input) {
  try { return briefHook(input); } catch { return unread(); }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  let input;
  try { input = JSON.parse(readFileSync(0, "utf8")); } catch {}
  process.stdout.write(JSON.stringify(briefAnswer(input)));
}
