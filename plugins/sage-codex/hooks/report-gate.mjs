#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { closeSync, existsSync, fstatSync, linkSync, mkdirSync, openSync, readFileSync, readSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { REPORT_FIELDS, TEAM, VERDICT_ROLES, briefSections, leadStopped, missingBriefFields, missingFields, proofAssignment, stopReason } from "../core/index.mjs";
import { tool } from "../skills/sage/sage.mjs";
import { briefProject, modeDirectory, readState, saveState } from "./hook-state.mjs";
import { finishProof } from "./proof-copy.mjs";

const UNREAD = "sage: the report check could not read this agent's stop, so it did not check its report.";

export const TASK_NAME = /^sage_([a-z]+(?:_[a-z]+)*)_t[1-9]\d*(?:_r[1-9]\d*)?$/;
export const sageName = (name) => /^sage_/i.test(name);

export const META_BYTES = 1 << 20;

export function sessionMeta(path) {
  const chunk = Buffer.alloc(META_BYTES + 1), fd = openSync(path, "r");
  let size;
  try { size = readSync(fd, chunk, 0, chunk.length, 0); } finally { closeSync(fd); }
  const end = chunk.subarray(0, size).indexOf(10);
  if (end < 0 && size > META_BYTES) throw Error("no session_meta in the first line");
  const meta = JSON.parse(chunk.subarray(0, end < 0 ? size : end).toString("utf8"));
  if (meta?.type !== "session_meta" || meta.payload === null || typeof meta.payload !== "object") throw Error("no session_meta");
  return meta.payload;
}

export const agentPathOf = (meta) => String(meta.agent_path ?? "").split("/").filter(Boolean);

const RUN_NAME = /_t([1-9]\d*)(?:_r([1-9]\d*))?$/;
export function keepRunText(project, kind, name, text, env = process.env) {
  const [, task, run] = RUN_NAME.exec(String(name)) ?? [], [, said, saidTask] = /^Run (R[1-9]\d*) · task (T[1-9]\d*)(?![\w/])/.exec(String(text ?? "").split("\n", 1)[0]) ?? [];
  const named = run ? { run: `R${run}`, task: `T${task}` } : said && (!task || saidTask === `T${task}`) && { run: said, task: saidTask };
  if (!named || typeof text !== "string" || typeof project !== "string") return;
  try { tool.keepRunText(project, { kind, ...named, text }, env); } catch {}
}

const REPORT_ROLES = { implementer: "implementer", arena_judge: "arena-judge", pe: "pe", designer: "designer", investigate: "investigate", evidence_review: "evidence-review", code_reviewer: "code-reviewer", security_reviewer: "security-reviewer", ux_reviewer: "ux-reviewer", qa: "qa" };
export const CHILD_ROLES = { ...REPORT_ROLES, lead: "lead" };
export function reviewChild(meta, roles = REPORT_ROLES) {
  const path = agentPathOf(meta), [, role, number, run] = /^sage_([a-z_]+)_t([1-9]\d*)_(r[1-9]\d*)$/.exec(path.at(-1) ?? "") ?? [];
  const underLead = path.length === 3 && TEAM.has(roles[role]) && new RegExp(`^sage_lead_t${number}(?:_r[1-9]\\d*)?$`).test(path[1]);
  if (!Object.hasOwn(roles, role) || (path.length !== 2 && !underLead) || path[0] !== "root" || typeof meta.id !== "string" || !meta.id) return undefined;
  return { role: roles[role], task: `T${number}`, run: run.toUpperCase(), thread: meta.id };
}
const REVIEW_NAME = /^sage_(?:code_reviewer|security_reviewer|ux_reviewer|qa)(?:_|$)/i;
const bindingOf = (cwd, run, env) => join(tool.storeDir(cwd, env), "kept", `${run}.child`);
function childProjectFile({ thread, role, task, run }, env) {
  const key = createHash("sha256").update(JSON.stringify([thread, role, task, run])).digest("hex");
  return join(modeDirectory(env), "children", key + ".json");
}

function claim(path, record, key, late) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${randomUUID()}`;
  writeFileSync(temporary, JSON.stringify(record), { flag: "wx", mode: 0o600 });
  try {
    linkSync(temporary, path);
    return true;
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  } finally { rmSync(temporary, { force: true }); }
  try { return readState(path)?.[key] === record[key]; } catch (error) {
    const start = JSON.stringify({ [key]: record[key] }).slice(0, -1), cut = late && error instanceof SyntaxError && readFileSync(path, "utf8");
    if (typeof cut !== "string" || !(cut.startsWith(start) || start.startsWith(cut))) throw error;
    if (!claim(`${path}.late`, record, key)) return false;
    saveState(path, record);
    return true;
  }
}

function bindChild(child, view, cwd, env, late) {
  if (!claim(childProjectFile(child, env), { project: cwd }, "project", late)) return false;
  const tip = late || child.role === "lead" ? "" : branchHead(cwd, child.run, env, view);
  const file = bindingOf(cwd, child.run, env);
  if (!claim(file, { thread: child.thread, tip, late }, "thread", late)) return false;
  const bound = readState(file);
  return { tip: bound.tip === tip ? tip : "" };
}

export const briefFile = (project, task, env) => join(tool.storeDir(project, env), "briefs", `${task}.json`);

export function readBrief(project, task, env = process.env) {
  if (!TASK_NAME.test(task)) return null;
  try {
    const record = JSON.parse(readFileSync(briefFile(project, task, env), "utf8"));
    return record?.task === task && typeof record.text === "string" ? { text: record.text, missing: missingBriefFields(record.text), checked: record.checked, session: record.session } : null;
  } catch { return null; }
}
export const isChecked = (brief) => Boolean(brief && !brief.missing.length && Number.isFinite(brief.checked));

export function assignedTo(path, input, env) {
  const task = path.at(-1) ?? "", noted = briefProject(undefined, input.session_id, task, env), project = noted ?? input.cwd, brief = readBrief(project, task, env);
  return { project, brief, conflict: typeof project !== "string" || Boolean(brief?.session && (brief.session !== input.session_id || !noted)) };
}

export function assignment(child, path, input, { project, conflict }, env, late) {
  if (conflict) return "this session has no matching project and brief.";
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
    return bindChild(child, view, project, env, late) || `sage could not bind ${run} to this thread. Check for another child.`;
  } catch { return `sage could not check the logbook or thread binding for ${run}.`; }
}

function boundTo(child, env) {
  try {
    const { project } = readState(childProjectFile(child, env));
    if (typeof project !== "string" || !isAbsolute(project)) throw Error("the child's project is missing");
    return { ...readState(bindingOf(project, child.run, env)), project };
  } catch (error) {
    if (error.code === "ENOENT" || error instanceof SyntaxError) return undefined;
    throw error;
  }
}
const WRITERS = ["implementer", "arena-judge", "designer"];
function branchHead(cwd, run, env, view = tool.logbookView(cwd, env)) {
  const row = view.row(run);
  const branch = WRITERS.includes(row?.role) ? row.branch : view.task(row?.task)?.branch;
  if (!branch) return "";
  const clean = Object.fromEntries(Object.entries(env).filter(([key]) => !key.startsWith("GIT_")));
  const r = spawnSync("git", ["-C", cwd, "rev-parse", "--verify", "--quiet", `refs/heads/${branch}^{commit}`], { encoding: "utf8", timeout: 3000, maxBuffer: 2 ** 20, stdio: ["ignore", "pipe", "ignore"], env: clean });
  const sha = String(r.stdout ?? "").trim();
  return r.status === 0 && /^[0-9a-f]{40}$/.test(sha) ? sha : "";
}
function keep(meta, name, text, env, input) {
  const child = reviewChild(meta, CHILD_ROLES);
  if (!child) return;
  try {
    let bound = boundTo(child, env);
    if (!bound) {
      const path = agentPathOf(meta), late = assignment(child, path, input, assignedTo(path, input, env), env, true);
      if (typeof late === "string") return child.role === "lead" ? undefined : `sage: ${child.run}'s report is not kept: sage has no complete start of this agent, and ${late}`;
      bound = boundTo(child, env);
    }
    const { project, late } = bound;
    if (bound.thread !== child.thread) return `sage: ${child.run}'s report is not kept: this agent is not the child that started for ${child.run}.`;
    const brief = readBrief(project, name, env);
    if (isChecked(brief) && !existsSync(join(tool.storeDir(project, env), "briefs", `${child.run}.md`))) keepRunText(project, "briefs", name, brief.text, env);
    const proof = child.role === "qa" ? finishProof(project, child, input, env) : {};
    keepRunText(project, "reports", name, text, env);
    keepTokens(child, input.agent_transcript_path, project, env);
    if (child.role === "lead" || typeof text !== "string") return proof.warning;
    if (late && child.role === "qa" && (proof.valid === false || proofAssignment(briefSections(brief?.text ?? "").SCOPE ?? "", child.task)))
      return `sage: ${child.run}'s report is kept, but it backs no triage: sage's hook missed the start of this agent, so it made no proof copy. End ${child.run} (run_done), and run the proof check again under a new run.`;
    if (proof.valid === false) return proof.warning ?? "sage: this proof report has no valid outcomes for its setup. It backs no triage.";
    const head = branchHead(project, child.run, env);
    if (proof.valid && (proof.head !== bound.tip || proof.head !== head))
      return "sage: the proof head no longer matches the assigned branch. This report backs no triage.";
    const sha = WRITERS.includes(child.role) || (!late && bound.tip === head) ? head : "";
    const problem = tool.stopReport(project, { role: child.role, task: child.task, run: child.run, sha, text, record: !late }, env);
    const missed = !problem && late && VERDICT_ROLES.includes(child.role) && `sage: ${child.run}'s report is kept, but sage recorded no verdict: its hook missed the start of this agent, so it saw no commit. End ${child.run} (run_done), with its findings and its verdict on the commit that the report names.`;
    return [proof.warning, problem || missed].filter(Boolean).join(" ");
  } catch (error) { return `sage: ${child.run}'s report is not kept: ${error?.message ?? error}`; }
}

export const TAIL_BYTES = 8 << 20;
export const PRICE_WEIGHTS = { input: 1, cache_write: 1, cache_read: 0.1, output: 8 };
const count = (value) => (Number.isSafeInteger(value) && value > 0 ? value : 0);
export function spendOf(usage) {
  const cache_read = count(usage.cached_input_tokens), cache_write = count(usage.cache_write_input_tokens), output = count(usage.output_tokens);
  const spend = { input: Math.max(0, count(usage.input_tokens) - cache_read - cache_write), cache_write, cache_read, output };
  return { ...spend, weighted: Math.round(Object.entries(spend).reduce((sum, [key, n]) => sum + n * PRICE_WEIGHTS[key], 0)) };
}
export function tokenTotal(path, thread) {
  let text;
  try {
    const fd = openSync(path, "r");
    try {
      const size = fstatSync(fd).size, start = Math.max(0, size - TAIL_BYTES), chunk = Buffer.alloc(size - start);
      text = chunk.subarray(0, readSync(fd, chunk, 0, chunk.length, start)).toString("utf8");
      if (start) text = text.slice(text.indexOf("\n") + 1);
    } finally { closeSync(fd); }
  } catch (error) { return { reason: `the session record cannot be read (${error?.code ?? "unknown error"})` }; }
  const lines = text.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].trim()) continue;
    let line;
    try { line = JSON.parse(lines[i]); } catch { return { reason: "a line of the session record is not JSON" }; }
    if (line?.type !== "token_usage_record" || line.payload?.thread_id !== thread) continue;
    const total = line.payload.thread_token_usage?.total_tokens;
    return Number.isSafeInteger(total) && total > 0 && total < 1e12 ? { tokens: String(total), spend: spendOf(line.payload.thread_token_usage) }
      : { reason: `the last token_usage_record of the session record has no total_tokens of 1 to 12 digits (${JSON.stringify(total) ?? "none"})` };
  }
  return { reason: `the session record has no token_usage_record line of this agent in its last ${TAIL_BYTES >> 20} MiB` };
}
function keepTokens(child, path, cwd, env) {
  const { tokens, spend, reason } = tokenTotal(path, child.thread);
  try { if (spend) tool.keepSpend(cwd, { run: child.run, spend }, env); } catch {}
  try {
    tool.keepUsage(cwd, { role: child.role, task: child.task, run: child.run, tokens, source: "Codex session record: thread_token_usage.total_tokens of the agent's last token_usage_record line",
      evidence: reason ? `unavailable: ${reason}` : `the record of thread ${child.thread}, read at SubagentStop` }, env);
  } catch {}
}

export function reportGate(input, env = process.env) {
  const message = input?.last_assistant_message;
  if (input?.hook_event_name !== "SubagentStop" || typeof input.stop_hook_active !== "boolean"
    || !(message === null || typeof message === "string") || typeof input.agent_transcript_path !== "string") return { systemMessage: UNREAD };
  let task, meta;
  try { meta = sessionMeta(input.agent_transcript_path); task = agentPathOf(meta).at(-1) ?? ""; } catch { return { systemMessage: UNREAD }; }
  const missing = sageName(task) ? missingFields(REPORT_FIELDS, message ?? "") : [];
  const reason = !missing.length && !input.stop_hook_active && REVIEW_NAME.test(task) ? stopReason(message, { who: "the report check" }) : undefined;
  if (reason) return { decision: "block", reason };
  const unkept = !missing.length || input.stop_hook_active ? keep(meta, task, message, env, input) : undefined;
  if (!missing.length) return unkept ? { systemMessage: unkept } : {};
  if (input.stop_hook_active) return { systemMessage: [`sage: the agent ${task} ended without a full report (no ${missing.join(", ")}). The chief reads it as it is.`, unkept].filter(Boolean).join(" ") };
  return { decision: "block", reason: `sage: your report has no ${missing.join(", ")}. End with the sage report: ${REPORT_FIELDS.join(", ")}, each at the start of a line that is not in a list or a code block, with "none" where a field has nothing.` };
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  let input;
  try { input = JSON.parse(readFileSync(0, "utf8")); } catch { input = undefined; }
  process.stdout.write(JSON.stringify(reportGate(input)));
}
