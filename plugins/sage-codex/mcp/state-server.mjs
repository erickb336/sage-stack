#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { createHash } from "node:crypto";
import { isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer, serveStdio, z } from "../runtime/mcp-sdk.mjs";
import { tool } from "../skills/sage/sage.mjs";
import { BRIEF_FIELDS } from "../core/index.mjs";
import { BRIEF_LIMIT, NAME_RULE, recordBrief } from "../hooks/brief-hook.mjs";
import { callerRefusal, NO_GATE, takeProof, verifyCapacity } from "../hooks/gate-hook.mjs";
import { capacityEstimate } from "../hooks/session-start-hook.mjs";
import { TASK_NAME } from "../hooks/report-gate.mjs";
import { TOOLS, argvFor, id, task } from "./tools.mjs";
import { readPlan, requiredDocuments } from "./required-reads.mjs";

export { TOOLS, argvFor };

export function createStateServer({ env = process.env } = {}) {
  const serverStartedAt = new Date().toISOString();
  const server = new McpServer({ name: "sage", version: "0.1.0" });
  const registerTool = (name, spec, run) => server.registerTool(name, spec, async (input, extra) => {
    const caller = takeProof(extra?.mcpReq?._meta, name, env, input);
    const why = caller ? callerRefusal(caller, name, input, env, Object.hasOwn(TOOLS, name) ? argvFor(name, input) : undefined) : NO_GATE;
    return why ? { isError: true, content: [{ type: "text", text: why }] } : run(input, caller, extra?.mcpReq?._meta?.sessionId);
  });
  const project = z.string().refine(isAbsolute, "an absolute path").describe("the absolute path of the project's checkout");
  for (const [name, spec] of Object.entries(TOOLS)) {
    registerTool(name, {
      description: spec.describe,
      inputSchema: z.object({ project, ...spec.input }).strict(),
      annotations: { readOnlyHint: !spec.pos && tool.readsOnly(spec.argv({})), destructiveHint: false },
    }, async (input, caller, native) => {
      if (name === "pages" && input.record !== undefined && (input.run !== undefined || input.text !== undefined))
        return { isError: true, content: [{ type: "text", text: "sage: pages takes record or inline run and text, not both. Nothing saved." }] };
      if (name === "pages" && input.record === undefined && input.run !== undefined && input.text?.trim()
        && Buffer.byteLength(input.text) <= 16 * 1024 * 1024) {
        try {
          const { status } = tool.compareRetainedReport({ project: input.project, task: input.task, run: input.run,
            sha256: createHash("sha256").update(input.text, "utf8").digest("hex") }, env);
          if (status === "mismatch" || status === "damaged") return { isError: true, content: [{ type: "text", text: status === "mismatch"
            ? `sage: ${input.run} text does not match the retained report. Nothing saved. Give the helper's exact report, including Markdown, spaces and newlines.`
            : `sage: ${input.run} retained report is damaged. Nothing saved. Report this limitation; do not replace the retained report.` }] };
        } catch (error) {
          if (!/^Invalid retained report comparison (?:input|task or run association)\.$/.test(error.message))
            return { isError: true, content: [{ type: "text", text: `sage: ${error.message}` }] };
        }
      }
      const { capacity } = caller;
      const { code, text, saved } = tool.command(argvFor(name, input), env, { project: input.project, native, leadTask: caller.role === "lead" ? caller.task : undefined,
        capacity, verifyCapacity: () => verifyCapacity(capacity, env) });
      const estimate = saved ? "\n" + capacityEstimate(capacity.cwd, env.CODEX_HOME ?? resolve(env.HOME, ".codex"), saved) : "";
      return { ...(code ? { isError: true } : {}), content: [{ type: "text", text: text + estimate }] };
    });
  }
  registerTool("report_compare", {
    description: "Chief only. With sha256, compare a retained report and return only match, mismatch, missing or damaged. Omit sha256 to check the run record, retained report and inline page after an interruption. Neither read proves child liveness, review or approval.",
    inputSchema: z.object({ project, task, run: id("R", "the run id"), sha256: z.string().regex(/^[0-9a-f]{64}$/).optional().describe("SHA256 of the exact UTF-8 report text, without normalization") }).strict(),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async input => {
    try {
      const result = tool.compareRetainedReport(input, env);
      if (input.sha256 === undefined) result.serverStartedAt = serverStartedAt;
      return { content: [{ type: "text", text: JSON.stringify(result) }] };
    }
    catch (error) { return { isError: true, content: [{ type: "text", text: `sage: ${error.message}` }] }; }
  });
  registerTool("brief", {
    description: `Check a role agent's brief before you spawn it: it names each missing field of ${BRIEF_FIELDS.join(", ")}, and keeps the brief for the agent's start note. Fix the brief and run it again until no field is missing, then spawn the agent with the same task name and brief. The gate starts a sage_ agent only in the 30 minutes after its brief is checked.`,
    inputSchema: z.object({ project, task_name: z.string().regex(TASK_NAME, NAME_RULE).describe("the task_name of the spawn"),
      brief: z.string().max(BRIEF_LIMIT).describe("the whole brief, each field at the start of a line"),
      required_documents: requiredDocuments }).strict(),
    annotations: { readOnlyHint: false, destructiveHint: false },
  }, async ({ project: folder, task_name: task, brief, required_documents }, caller, session) => {
    let missing, plan;
    try {
      plan = readPlan(required_documents);
      missing = recordBrief(folder, task, plan + brief, env, session);
    } catch (error) { return { isError: true, content: [{ type: "text", text: `sage: ${error.message}` }] }; }
    const text = missing.length
      ? `sage: the brief of ${task} has no ${missing.join(", ")}. Every brief has all of ${BRIEF_FIELDS.join(", ")}, each at the start of a line that is not in a list or a code block, with a colon, two spaces or a tab after its name (GOAL: …, GOAL   …), or its name alone on the line. Add them, then run brief again.`
      : `brief ${task} checked: all ${BRIEF_FIELDS.length} fields. Spawn the agent with this task name and this brief.` +
        (plan ? ` Include this checked plan immediately before GOAL:\n\n${plan}` : "");
    return { ...(missing.length ? { isError: true } : {}), content: [{ type: "text", text }] };
  });
  return server;
}

let entry;
try { if (process.argv[1]) entry = realpathSync(process.argv[1]); } catch {}
if (entry === fileURLToPath(import.meta.url)) serveStdio(() => createStateServer());
