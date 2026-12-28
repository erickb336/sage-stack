#!/usr/bin/env node
import { createHash, randomUUID } from "node:crypto";
import { chmodSync, closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, readlinkSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, unlinkSync, utimesSync, watch, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const stateTool = await import("../skills/sage/sage.mjs").catch((error) => ({ error }));
const core = await import("../core/index.mjs").catch((error) => ({ error }));
const faultRule = core.faultRule ?? (await import(new URL("../core/fault-rule.mjs", import.meta.url).href).catch(() => ({}))).faultRule ?? ((input) => (/\b(?:merge|push)\b/.test(input?.tool_input?.command) ? 2 : undefined));
const modePolicy = await import("./mode-policy.mjs").catch((error) => ({ error }));
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const commandReader = await import("./command-reader.mjs").catch((error) => ({ error }));
const spendReader = await import("./transcript-spend.mjs").catch((error) => ({ error }));
const TOOL = join(ROOT, "skills/sage/sage.mjs");
const BOARD = join(ROOT, "board/cli.mjs");
const commandPolicy = await import("./command-policy.mjs")
  .then((module) => ({ ...module,
    commands: module.createCommandPolicy({ prPattern: stateTool.PR ?? null }),
  }))
  .catch((error) => ({ error }));
const SP = String.raw`[^\S\r\n  ]`;
const FILE_TOOLS = /^(Edit|Write|MultiEdit|NotebookEdit)$/;
const AGENT_TOOLS = /^(Agent|Task)$/;
const HANDBACK = "SubagentHandback";
const WAIT = join(ROOT, "hooks/wait.mjs");
const WAIT_MS = 9 * 60_000;
const CHANGED_NOTE = "A changed checkout is a finding of that run: a read-only agent may change no checkout, and the hook lets a command pass when it cannot tell where the command writes. The checkout's HEAD or git status differs from its state at the run's start. Another agent or the owner may have made the change: look with git -C <path> status and git -C <path> log -1, then add a finding to that run. This check does not see a new edit of a file that was already changed, an ignored file, a new file in a folder that git already shows as untracked, or a change that was undone before the stop.";
const GATES_WAIT_MS = 24 * 60 * 60_000;
const BOARD_LINK_WAIT_MS = 20_000;
const waitStep = (task) => `${nodeCommand(WAIT, task ?? "<T>")} in the project's folder, as a Bash command of its own with the timeout 600000`;
const slotStep = (runs, background) => `${nodeCommand(WAIT, ["--slot", ...runs].join(" "))} in the project's folder, as a Bash command of its own ${background ? "in the background (run_in_background true)" : "with the timeout 600000"}`;
const SHELL_TOOLS = /^(?:Bash|Monitor|PowerShell|mcp__terminal__.+)$/;
const CHIEF = /(^|:)chief-of-staff$/;
const OURS = /^sage:/i;
const leadFileCall = (input) => /^sage:lead$/i.test(input?.agent_type ?? "") && FILE_TOOLS.test(input.tool_name ?? "");
const agentEvent = (input) => "agent_id" in (input ?? {}) || (OURS.test(input?.agent_type ?? "") && !CHIEF.test(input.agent_type));
export const BRIEF_FIELDS = ["GOAL", "SCOPE", "CONTEXT", "DECISIONS", "ACCEPTANCE", "VERIFY", "BUDGET", "FORBIDDEN", "REPORT", "STANDING"];
export const REPORT_FIELDS = ["STATUS", "RESULT", "EVIDENCE", "FINDINGS", "QUESTIONS", "NOT VERIFIED", "BRANCH"];

const FRAMES = [
  [/<task-notification>/g, /<\/task-notification>/g],
  [/<agent-message[\s>]/g, /<\/agent-message>/g],
  [new RegExp(`^${SP}*Another Claude session sent a message:`, "gm"), new RegExp(`^${SP}*That "other Claude session"[^\\n]*`, "gm")],
  [/<system-reminder>/g, /<\/system-reminder>/g],
  [/<cross-session-message[\s>]/g, /<\/cross-session-message>/g],
];
const BODIES = {
  queued: (frame) => /^<system-reminder>\s*The user sent a new message while you were working:\n([\s\S]*)\n\nThis is how Claude Code surfaces messages[^<]*<\/system-reminder>$/.exec(frame)?.[1],
  session: (frame) => /^<cross-session-message[^>]*>\n([\s\S]*)\n<\/cross-session-message>$/.exec(frame)?.[1],
  agent: (frame) => /<agent-message[^>]*>\n(?:\[Subagent hand-back\][^\n]*\n)?([\s\S]*)\n<\/agent-message>/.exec(frame)?.[1].replace(/^  /gm, ""),
  notification: (frame) => /<task-notification>[\s\S]*?<result>([\s\S]*?)<\/result>/.exec(frame)?.[1],
};
const bodyOf = (frame) => Object.entries(BODIES).map(([kind, read]) => ({ kind, text: read(frame) })).find((m) => m.text !== undefined);
const MARKERS = /\[Subagent hand-back\]|\[SYSTEM NOTIFICATION/i;
export function promptOf(input) {
  const all = input.prompt ?? "";
  const edges = FRAMES.flatMap(([open, close], kind) => [
    ...[...all.matchAll(open)].map((m) => [m.index, kind, 1]),
    ...[...all.matchAll(close)].map((m) => [m.index + m[0].length, kind, 0]),
  ]).sort((a, b) => a[0] - b[0] || a[2] - b[2]);
  const frames = [];
  const stack = [];
  for (const [at, kind, open] of edges) {
    if (open) {
      if (!stack.length) frames.push([at, all.length]);
      stack.push(kind);
    } else if (stack.pop() !== kind) return { owner: false, text: "", all };
    else if (!stack.length) frames.at(-1)[1] = at;
  }
  if (stack.length) return { owner: false, text: "", all };
  const text = frames.length ? `${all.slice(0, frames[0][0])}\n${all.slice(frames.at(-1)[1])}` : all;
  return { owner: !MARKERS.test(text), text, framed: frames.map(([s, e]) => bodyOf(all.slice(s, e))).filter(Boolean), all };
}

function switchModes(prompt, state, cwd) {
  if (modePolicy.error) {
    state.autopilot = false;
    return ["sage: the mode policy cannot load. Autopilot is off. Reinstall or update the sage plugin."];
  }
  return modePolicy.switchModes(prompt, state, { autopilotOn: () => {
    let logbook;
    try { logbook = stateTool.storeDir(cwd); } catch {}
    const c = stateTool.config(process.env, logbook);
    const broken = Object.keys(c).find((k) => c[k] === "invalid");
    const [small, large, risky] = [{}, { size: "large" }, { risk: "auth" }].map((task) => stateTool.cyclesFor(task, c));
    if (broken) return `sage: autopilot is on. ${broken} in config.json is not a number: no merge until it is fixed (sage config ${broken}=<n>).`;
    return `sage: autopilot is on. A pull request merges on its head SHA after ${small} clean cycle${small === 1 ? "" : "s"} for a small task, ${large} for a large task and ${risky} for a task with a risk flag; a large task with a risk flag needs the larger count. A task with no review or QA in its route needs only checks-pass; a tiny task with an added review needs ${small}. Merge with gh pr merge <n> --squash --delete-branch --match-head-commit <sha>.${core.protectionNote?.(state, cwd) ?? ""}`;
  } });
}

function boardText(intent, cwd) {
  if (stateTool.error) return "sage: the owner asked for the board, but the state tool cannot load, so there is no board. Tell the owner so, and record no answer.";
  return core.boardNote(intent, cwd, { state: stateCommand, ensure: nodeCommand(BOARD, "board --ensure --link"), prefix: SPACE_NOTE, choice: "a choice card (AskUserQuestion), but in the text form while a run of yours is active, because the card holds your turn" });
}


export function handle(input, state, slots) {
  spawnRuns.delete(input);
  const out = handleEvent(input, state, slots);
  if (RULES.has(out ?? {})) keepRefusal(input, out, slots);
  if (AGENT_TOOLS.test(input.tool_name ?? "") && (input.hook_event_name === "PostToolUse" || (input.hook_event_name === "PreToolUse" && out?.hookSpecificOutput?.permissionDecision !== "deny"))) noteStart(input);
  const said = queueNote(input, state, out, slots), filled = FILLED.get(input);
  return filled && said?.hookSpecificOutput?.permissionDecision !== "deny" ? { ...said, hookSpecificOutput: { ...said?.hookSpecificOutput, hookEventName: "PreToolUse", updatedInput: filled } } : said;
}
const FILLED = new WeakMap();

const QUEUED = /^R[1-9]\d* is queued, place \d+ /m;
const slotWaits = (tasks) => new Set((Array.isArray(tasks) ? tasks.filter(busy) : []).flatMap((task) => /--slot((?:\s+R[1-9]\d*)+)/.exec(task?.command)?.[1].trim().split(/\s+/) ?? []));
const outText = (input) => String((typeof input.tool_response === "string" ? input.tool_response : input.tool_response?.stdout) ?? "");
function queueNote(input, state, out, slots) {
  const event = input.hook_event_name;
  if (agentEvent(input) || !state.sage || !["UserPromptSubmit", "PostToolUse", "Stop"].includes(event) || stateTool.error) return out;
  if (event === "PostToolUse" && input.tool_name === "Bash" && QUEUED.test(outText(input))) state.queue = true;
  if (!state.queue || out?.decision === "block") return out;
  let q;
  try { q = stateTool.chiefQueue(realpathSync.native(input.cwd ?? process.cwd()), input.session_id); } catch { return out; }
  const told = new Set(state.admitted ?? []);
  if (!q.queued.length && !q.admitted.length) delete state.queue;
  const byLead = (r) => !!r.lead && slots.helper(helperOf({ logbook: digest(q.dir), run: r.lead }, r.id)).owned;
  const fresh = q.admitted.filter((r) => !told.has(r.id) && (event !== "Stop" || !byLead(r)));
  const notes = fresh.map((r) => byLead(r)
    ? `sage: ${r.id} (${r.role} on ${r.task}) is admitted from the queue. lead-${r.task} added it, so the lead starts its agent: you do nothing.`
    : `sage: ${r.id} (${r.role} on ${r.task}) is admitted from the queue: start its agent now, by ${r.until}, or the run ends as failed and loses its place.`);
  const live = slotWaits(input.background_tasks), mine = q.queued.filter((r) => !byLead(r) && !live.has(r.id)), waits = mine.map((r) => r.id), wait = waits.join(",");
  if (event === "Stop" && !wait) delete state.waited;
  if (event === "Stop" && !notes.length && waits.length && state.waited !== wait) {
    state.waited = wait;
    notes.push(`sage: ${waits.join(", ")} ${waits.length === 1 ? "is" : "are"} queued (place ${mine.map((r) => r.place).join(", ")}). Before you stop, run ${slotStep(waits, true)}. It ends when ${waits.length === 1 ? "it is" : "one of them is"} admitted, and its end wakes you to start the agent.`);
  }
  if (!notes.length) return out;
  state.admitted = [...told, ...fresh.map((r) => r.id)].slice(-50);
  if (event === "Stop") return out ?? { decision: "block", reason: notes.join("\n") };
  const given = out?.hookSpecificOutput?.additionalContext;
  return context(event, [given, ...notes].filter(Boolean).join("\n\n---\n\n"));
}

function startMode(input, state) {
  if (CHIEF.test(input.agent_type ?? "") && !(state.sage === false && ["owner", "damaged"].includes(state.off))) state.sage = true;
  if ("start" in state) return;
  try { state.start = core.startsInSageMode(stateTool.storeDir(input.cwd ?? process.cwd())); } catch { state.start = false; }
  if (state.start === true && state.sage === undefined) state.sage = true;
}
function modeAfterDamage(input, state) {
  startMode(input, state);
  return { sage: false, off: state.sage || state.off === "damaged" ? "damaged" : "owner", autopilot: false };
}
const refusalState = (input, state) => (input.hook_event_name === "PreToolUse" && state.off === "damaged" ? { ...state, sage: true, autopilot: false } : state);
function handleEvent(input, state, slots) {
  const event = input.hook_event_name;
  const stoppedSessions = () => {
    try { return stateTool.stoppedSessions(realpathSync.native(input.cwd)); } catch { return []; }
  };
  if (modePolicy.error) state.autopilot = false;
  const main = !agentEvent(input);
  if (main) startMode(input, state);

  if (event === "UserPromptSubmit") {
    if (!main) return undefined;
    const prompt = promptOf(input);
    const notes = switchModes(prompt, state, input.cwd);
    const asked = prompt.owner && !core.error && core.parseBoardIntent(prompt.text);
    if (asked) notes.push(boardText(asked, input.cwd));
    if (state.sage && !state.given) {
      state.given = true;
      notes.unshift(chiefText());
      const others = sessionsNote(input);
      if (others) notes.push(others);
    }
    const picked = pickupNote(input, state);
    if (picked) notes.push(picked);
    return notes.length ? context(event, notes.join("\n\n---\n\n")) : undefined;
  }
  if (event === "PostCompact") {
    state.given = false;
    return undefined;
  }
  const ours = OURS.test(input.agent_type ?? "");
  if (event === "PreToolUse" && input.tool_name === HANDBACK) {
    if (!ours || !input.agent_id) return undefined;
    const message = typeof input.tool_input?.message === "string" ? input.tool_input.message : "", reason = reportProblem(input, message);
    if (slots.refusedHandback(input.agent_id) || !reason) return void (message && slots.handback(input.agent_id, { id: input.tool_use_id, message }));
    slots.refusedHandback(input.agent_id, true);
    return deny(event, "report-unreadable", reason.replace(/^sage: /, ""));
  }
  const untied = !main && ours && input.agent_id ? tieAgent(input, state, slots, stoppedSessions) : undefined;
  if (event === "SubagentStart") return undefined;
  if (event === "SubagentStop") {
    const lead = input.agent_type === "sage:lead" && slots.leadOf(input.agent_id);
    const ended = lead && (() => { try { return logbookOf(lead.folder).leadRun(lead.task)?.id !== lead.run; } catch { return false; } })();
    const live = lead && !ended ? slots.running(leadKey(lead)) : [];
    if (live.length) return { decision: "block", reason: `sage: your helper${live.length === 1 ? "" : "s"} ${live.join(", ")} still run${live.length === 1 ? "s" : ""}, and a lead does not end while a helper runs. Run ${waitStep(lead.task)}: it returns at once with each helper that stopped and whose run you end, else when a helper stops or none runs, and after ${WAIT_MS / 60_000} minutes at the latest. It names once each run whose report the hook cannot read: the sage ends that run, so do not end it, and name it in FINDINGS of your report. Then go on with your steps.` };
    const saved = ours && input.agent_id ? slots.handback(input.agent_id) : undefined;
    const handed = saved && handbackStands(input.agent_transcript_path, saved.id) ? saved.message : undefined;
    if (handed !== undefined) input = { ...input, last_assistant_message: handed };
    const reason = ours && handed === undefined && !input.stop_hook_active && reportProblem(input, input.last_assistant_message);
    if (reason) return { decision: "block", reason };
  }
  if (event === "Stop" && main && Array.isArray(input.background_tasks)) {
    const live = input.background_tasks.map((t) => t?.id);
    chiefStops(input, slots, (start) => !start.key && !live.includes(start.agent));
    slots.reconcile(live);
  }
  if (event === "Stop" && main && state.sage) {
    let miss;
    try { miss = core.messageStop(input, stateDir()); } catch {}
    const picked = pickupNote(input, state);
    const wait = !picked && !input.stop_hook_active && gatesWaitNote(input, state);
    const reason = [miss?.reason, picked, wait].filter(Boolean).join("\n\n");
    if (reason) return { decision: "block", reason };
  }
  if (event === "SubagentStop") {
    const helper = slots.helperFor(input.agent_id), { run, folder = input.cwd } = helper ?? slots.runOf(input.agent_id) ?? {}, text = input.last_assistant_message?.trim?.();
    if (ours) keepRunText(folder, "reports", run, text);
    if (input.agent_type === "sage:lead" && typeof text === "string" && core.missingFields(REPORT_FIELDS, text).length) return void keepRecord(input, undefined, run);
    const head = helper && headOf(helper.folder, helper.task), lost = untied && lostHelper(input, untied, slots);
    let changed = [];
    try { if (helper?.checkouts) changed = core.changedCheckouts(helper.checkouts); } catch {}
    const watch = changed.length ? { changed } : {};
    const review = !helper || REVIEWERS.includes(helper.role);
    const sha = review ? (helper?.tip && head === helper.tip ? head : "") : head || "";
    const release = (notKept) => slots.release(input.agent_id, lost ? { ...lost, notKept: notKept || LOST_REPORT } : helper && { ...(review ? core.readReport(text) : { result: core.readReport(text).result, severities: [] }), sha, ...watch, ...(notKept && { notKept }) }, helper?.key ?? lost?.key);
    let stop, problem = "";
    try {
      stop = !helper ? ours && directStop(input, slots) : typeof text === "string" && (review || logbookOf(helper.folder).row(helper.run)?.status !== "running") && { ...helper, sha, record: review && !changed.length && !helper.late };
    } catch (error) { problem = `sage: the report of this ${input.agent_type} is not kept: ${error?.message ?? error}`; }
    if (stop) problem = stateTool.stopReport(stop.folder, { ...stop, text }, process.env, release);
    else release(problem);
    if (ours) keepRecord(input, folder, run);
    if (problem) slots.tell(stopText(input));
    else if (stop?.late && review) problem = `sage: ${stop.run}'s report is kept: ${LATE_TIE}. End ${stop.run} (run done), with its findings and its verdict.`;
    return problem ? { systemMessage: problem } : undefined;
  }
  if (["PostToolUse", "PostToolUseFailure"].includes(event) && AGENT_TOOLS.test(input.tool_name ?? "") && !main && (typeof input.agent_id !== "string" || !input.agent_id)) return undefined;
  if (event === "PostToolUse" && input.tool_name === "Bash") try { stateTool.observePush(input.tool_input?.command, input.cwd); } catch {}
  if (event === "PostToolUse" && input.tool_name === "Bash" && input.agent_type === "sage:lead") return void leadWrote(input, slots);
  if (event === "PostToolUse" && input.tool_name === "Bash" && main) {
    chiefEnded(input, slots);
    const asked = state.sage && ASKED.exec(outText(input))?.[1];
    if (asked) state.asked = [...new Set([...(state.asked ?? []), asked])];
    const picked = pickupNote(input, state);
    return picked ? context(event, picked) : undefined;
  }
  if (event === "PostToolUse" && AGENT_TOOLS.test(input.tool_name ?? "")) {
    const response = input.tool_response, ended = response?.status === "completed" && response.agentId, result = (given) => slots.result(input.tool_use_id, main ? undefined : input.agent_id, given);
    if (ended) result({ ...response, status: "async_launched" }), chiefStops(input, slots, (start) => start.agent === ended);
    const unread = ended && slots.runStarts().find((start) => start.agent === ended && !start.key && REVIEWERS.includes(start.role))?.run;
    result(response);
    return unread ? { systemMessage: `sage: no report of ${unread} is kept: its agent ended, but the agent's transcript shows no finished report. If ${unread} gets no verdict, end ${unread} and run the check again under a new run.` } : undefined;
  }
  if (event === "PostToolUseFailure" && AGENT_TOOLS.test(input.tool_name ?? "")) return void slots.drop(input.tool_use_id, main ? undefined : input.agent_id);
  if (event === "PreToolUse" && input.tool_name === "TaskStop") {
    const id = input.tool_input?.task_id ?? input.tool_input?.shell_id, [, lead] = /^lead-t([1-9]\d*)$/i.exec(String(id ?? "")) ?? [], own = !main && slots.leadOf(input.agent_id);
    if (!main) return void (own && slots.runStarts().filter((start) => start.key?.startsWith(`${leadKey(own)}.`) && [start.agent, start.run].includes(id)).forEach((start) => slots.release(start.agent)));
    if (!lead) return void slots.release(id);
    return void (slots.unnamedLead(`T${lead}`) || slots.stopLead(`T${lead}`));
  }
  const hard = event === "PreToolUse" ? hardCheck(input, state, main, slots) : undefined;
  if (hard?.hookSpecificOutput?.permissionDecision === "deny") return hard;
  if (event !== "PreToolUse" || core.error) return undefined;
  if ((main || input.agent_type === "sage:lead") && SHELL_TOOLS.test(input.tool_name ?? "")) try { chiefStops(input, slots, () => true); } catch {}
  const chief = main ? chiefIdProblem(input) : undefined, filled = main ? chief?.tool_input : leadFill(input, slots);
  if (typeof chief === "string") return deny(event, "chief-id", chief);
  if (filled) FILLED.set(input, filled);
  const spawned = String(input.tool_input?.subagent_type ?? "").toLowerCase();
  if (AGENT_TOOLS.test(input.tool_name ?? "") && OURS.test(spawned) && (state.sage || (!main && ours))) return startAnswer(input, state, main, slots, spawned, stoppedSessions);
  if (main && state.sage) for (const { kind, command, cwd } of hardActs(filled ? { ...input, tool_input: filled } : input)) {
    const refused = kind === "shell" && gitGate(event, command, state, cwd, input.session_id ?? null);
    if (refused) return refused;
  }
  return hard;
}

const tasksOf = (ti) => [ti.name, ti.description, String(ti.prompt ?? "").split("\n", 1)[0]].flatMap((text) => String(text ?? "").match(/\bT[1-9]\d*\b/g) ?? []);
function startAnswer(input, state, main, slots, spawned, stoppedSessions, missed) {
  const event = "PreToolUse", ti = input.tool_input ?? {}, queued = queueRefusal(input, ti, main), caller = main ? undefined : input.agent_id;
  if (queued) {
    if (main) state.queue = true;
    return deny(event, "agent-queue", queued);
  }
  let lead, helper, brief;
  try {
    if (stateTool.error) throw stateTool.error;
    if (spawned === "sage:lead") {
      const project = realpathSync.native(input.cwd), view = logbookOf(project), tasks = tasksOf(ti), task = tasks.find((name) => view.leadRun(name)) ?? tasks[0] ?? "T<n>", run = view.leadRun(task);
      if (!run) return deny(event, "lead-no-run", `${task} has no running lead run in the logbook of ${project}. Record it first: ${stateCommand(`run add ${task} --role lead`)}. Then start the lead with the name or the description lead-${task}, from a session in the project's folder or one of its worktrees (F-T284-7).`);
      lead = { task, logbook: digest(view.dir), run: run.id, folder: project, named: ti.name === `lead-${task}` };
      slots.prune(view.endedLeadRuns().map((r) => digest(`${lead.logbook}:${r.id}`)), task);
    } else if (!main) helper = leadHelper(input, ti, spawned.slice("sage:".length), slots);
    if (!lead && !helper) brief = briefMark(ti.prompt, spawned, input.cwd, spawnGiven(ti));
    if (missed && (lead ? lead.run !== missed.run : !main && !helper)) return undefined;
    if (missed && !lead && !missed.beforeFirstCall()) Object.assign(helper ?? brief, { tip: "", late: true });
    const r = slots.take(input.cwd ? stateTool.projectName(input.cwd) : "other", input.tool_use_id, { role: spawned, caller, transcript: main ? input.transcript_path : agentFile(input.transcript_path, caller), input: ti, lead, helper, brief, agent: missed?.agent, gone: stoppedSessions() });
    if (r.refused === "helper") return deny(event, "slot-helper", `${helper.run} already has its helper: one run is backed by one child (F-T284-9). For another helper, add a new run.`);
    if (r.refused === "task") {
      const fresh = `run each of these as a command of its own: ${stateCommand(`run done ${r.run ?? "<its lead run>"} --status failed --why "its session ended"`)}, then ${stateCommand(`run add ${lead.task} --role lead`)}, then start the lead again.`;
      if (r.elsewhere) return deny(event, "slot-elsewhere", `a lead of ${lead.task} holds a slot in another session, for the lead run ${r.run ?? "of its start"} (F-T273-5), and a TaskStop in this session cannot stop it. If that session ended (a restart or a crash), the slot frees by itself after an hour with no event of that lead or its helpers: start this lead again then. To start a fresh lead now, ${fresh}`);
      const stop = slots.unnamedLead(lead.task) ? "by its agent id, from its start's result, because it started with no name field" : `by its agent id or by its name lead-${lead.task}`;
      return deny(event, "slot-task", `a lead named lead-${lead.task} already holds a slot, in this session or for this logbook (F-T273-5, F-T273-16). Wait for it to end, or stop it with TaskStop (${stop}), before you start a fresh lead.${r.run ? ` If its agent no longer runs (after a restart, TaskStop finds no task), ${fresh}` : ""}`);
    }
    if (r.refused) throw Error(r.error ?? `its ${r.refused} does not match`);
  } catch (e) {
    if (missed) return undefined;
    process.stderr.write(`sage: the hook could not record this start (${e?.message ?? e}). The agent starts, but the hook may not keep its report.\n`);
  }
  const { run, task } = lead ?? helper ?? brief ?? {};
  keepRunText(input.cwd, "briefs", run, ti.prompt, task);
  if (main) try { core.setCommitIdentity(input.cwd, stateTool.storeDir(input.cwd)); } catch {}
  return undefined;
}

function tieAgent(input, state, slots, stoppedSessions) {
  const path = input.agent_transcript_path ?? agentFile(input.transcript_path, input.agent_id), brief = slots.bind(input.agent_id, input.agent_type, () => briefOfTranscript(path));
  if (!brief?.run || stateTool.error) return undefined;
  const { run, task, text } = brief, role = input.agent_type.toLowerCase(), start = { ...input, hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: { subagent_type: role, prompt: text } };
  try {
    if (brief.tied) {
      if (existsSync(join(stateTool.storeDir(input.cwd), "briefs", `${run}.md`))) return undefined;
      keepRunText(input.cwd, "briefs", run, text, task);
      return void noteStart(start);
    }
    const view = logbookOf(input.cwd), row = view.row(run), lead = view.leadRun(task);
    if (row?.status !== "running" || row.task !== task || `sage:${row.role}` !== role) return undefined;
    const { agentType, toolUseId, name, description, parentAgentId: caller } = JSON.parse(readFileSync(path.replace(/\.jsonl$/, ".meta.json"), "utf8"));
    const owned = lead && slots.helper(helperOf({ logbook: digest(view.dir), run: lead.id }, run)).owned;
    if (agentType === input.agent_type && typeof toolUseId === "string" && [name, description, caller].every((v) => ["string", "undefined"].includes(typeof v)) && (caller !== undefined || (state.sage && !owned))) {
      Object.assign(start, { agent_id: caller, tool_use_id: toolUseId });
      Object.assign(start.tool_input, { name, description });
      startAnswer(start, state, caller === undefined, slots, role, stoppedSessions, { agent: input.agent_id, run, beforeFirstCall: () => beforeFirstCall(input, path) });
      noteStart(start);
    }
  } catch {}
  return slots.tied(input.agent_id) ? undefined : brief;
}
function beforeFirstCall({ hook_event_name: event, tool_use_id: id }, path) {
  const calls = transcriptRecords(path, 1 << 26).flatMap(recordParts).filter((part) => part?.type === "tool_use");
  return event === "SubagentStart" ? !calls.length : event === "PreToolUse" && calls.length > 0 && calls.every((call) => call.id === id);
}

const quoted = (name) => `"${[...String(name).replace(/(?! )[\p{Cc}\p{Cf}\p{Z}"'`‘-‟＂]/gu, "")].slice(0, 60).join("")}"`;
const commandsOf = (input) => core.toolCommands(input.tool_name, input.tool_input);
const fold = (text) => text.normalize("NFKC").toLowerCase();
function rootsOf() {
  let raw;
  try {
    raw = stateTool.sageRoot(process.env);
    const roots = [raw, core.sharedRoot(process.env)];
    roots.forEach(canonical);
    return roots;
  } catch { return raw ? [raw] : []; }
}
const from = (cwd, path) => (isAbsolute(path) ? path : `${isAbsolute(cwd) ? cwd : resolve(cwd)}/${path}`);
const filePaths = (ti) => { const paths = [ti.file_path, ti.notebook_path].filter((path) => path !== undefined); return paths.length ? paths : [""]; };
function chiefMemoryWrite(input) {
  const path = input.tool_input?.file_path;
  if (!/^(?:Write|Edit|MultiEdit)$/.test(input.tool_name ?? "") || typeof path !== "string" || path.split(/[/\\]/).includes("..")) return false;
  try {
    const config = resolve(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"));
    const file = resolve(from(input.cwd ?? process.cwd(), path));
    const parts = file.slice(config.length + 1).split(sep), name = parts.pop();
    const own = parts.length === 1 ? parts[0] === "plans" : parts.length === 3 && parts[0] === "projects" && parts[2] === "memory";
    if (!file.startsWith(config + sep) || !own || !/^[^/\\]+\.md$/.test(name ?? "")) return false;
    const real = realpathSync.native(config);
    for (let k = parts.length; k > 0; k--) {
      let at;
      try { at = realpathSync.native(join(config, ...parts.slice(0, k))); } catch { continue; }
      if (at !== join(real, ...parts.slice(0, k))) return false;
      break;
    }
    let st;
    try { st = lstatSync(file); } catch { return true; }
    return st.isFile() && st.nlink === 1;
  } catch {
    return false;
  }
}
const TASK = /^T[1-9]\d*$/;
const TEAM = ["implementer", "code-reviewer", "security-reviewer", "ux-reviewer", "qa"];
const REVIEWERS = [...TEAM.slice(1), "evidence-review"];
const LEAD_READ_MAX = 4 * 1024 * 1024;
const digest = (text) => createHash("sha256").update(text).digest("hex");
const leadKey = (lead) => digest(`${lead.logbook}:${lead.run}`);
const helperOf = (lead, run) => `${leadKey(lead)}.${run}`;
const keptText = (folder, run) => { try { return JSON.parse(readFileSync(join(logbookOf(folder).dir, "kept", `${run}.json`), "utf8")).text; } catch { return undefined; } };
const stopText = (input) => digest(`${input.agent_id} ${input.last_assistant_message?.trim?.()}`);
function directStop(input, slots) {
  const role = String(input.agent_type ?? "").replace(/^sage:/, ""), mark = slots.runOf(input.agent_id), text = input.last_assistant_message?.trim?.();
  const lost = !mark && REVIEWERS.includes(role) && briefOfTranscript(input.agent_transcript_path)?.run;
  if (lost && (!slots.stopped(input.agent_id) || !(core.readReport(text).unreadable || slots.told(stopText(input)) || keptText(input.cwd, lost) === text))) throw Error(`${lost}, the run of its brief, holds no slot for this agent, for example because ${lost} or its lead's run ended first, or because this agent stopped before. If ${lost} gets no verdict, end ${lost} and run the check again under a new run.`);
  if (!mark || [mark.folder ?? input.cwd, input.last_assistant_message].some((v) => typeof v !== "string")) return;
  if (mark.shared) throw Error(`another agent works on ${mark.run} too, and a run takes the report of one agent only. ${mark.run} takes the report of that agent when it stops. If it gives none, run the check again under a new run.`);
  const folder = mark.folder ?? realpathSync.native(input.cwd), view = logbookOf(folder), run = view.row(mark.run);
  if (run?.role !== role || run.task !== mark.task) return;
  const head = headOf(folder, run.task);
  if (run.status === "running" && !REVIEWERS.includes(role)) return;
  const lead = view.leadRun(run.task);
  if (lead && slots.helper(helperOf({ logbook: digest(view.dir), run: lead.id }, mark.run)).owned) return;
  return { folder, task: run.task, run: run.id, role, sha: mark.tip === head ? head : "", record: !mark.late, late: mark.late };
}
const LOST_REPORT = "the hook has no start of its agent, so it kept no report", LATE_TIE = "the hook missed its start, so it saw no commit and recorded nothing: the verdict goes on the commit that the report names";
function lostHelper(input, { run, task }, slots) {
  try {
    const view = logbookOf(input.cwd), row = view.row(run), lead = view.leadRun(task), key = lead && helperOf({ logbook: digest(view.dir), run: lead.id }, run), { owned, started, stopped } = key ? slots.helper(key) : {};
    return owned && !started?.agent && !stopped && row?.status === "running" && row.task === task && `sage:${row.role}` === input.agent_type ? { key, run, task, role: row.role } : undefined;
  } catch { return undefined; }
}
function headOf(folder, task) {
  try {
    const branch = logbookOf(folder).task(task)?.branch;
    return branch ? stateTool.branchTip(folder, branch) : "";
  } catch {
    return "";
  }
}
function leadHelper(input, ti, role, slots) {
  const lead = slots.leadOf(input.agent_id), name = lead && spawnRun(input, ti, spawnGiven(ti));
  if (!name) return undefined;
  const view = logbookOf(lead.folder), task = view.task(lead.task), run = view.row(name);
  if (digest(view.dir) !== lead.logbook || view.leadRun(lead.task)?.id !== lead.run || run?.task !== lead.task || run.status !== "running" || run.role !== role || String(run.round) !== String(task.round) || !slots.helper(helperOf(lead, name)).owned) return undefined;
  let checkouts;
  try { if (core.roleEditDenied({ sage: true, role })) checkouts = core.checkoutMarks(lead.folder, task.branch); } catch {}
  return { key: helperOf(lead, name), folder: lead.folder, task: lead.task, role, run: name, tip: headOf(lead.folder, lead.task), checkouts, session: input.session_id, transcript: input.transcript_path };
}
const logbookOf = (cwd) => stateTool.logbookView(realpathSync.native(cwd), process.env, { max: LEAD_READ_MAX });
const LEAD_RUN = /^(R[1-9]\d*) (?:running|is queued, place [1-9]\d*) · (\S+) on (T[1-9]\d*)(?= |$)/gm;
function leadWrote(input, slots) {
  try {
    const lead = slots.leadOf(input.agent_id), adds = lead && core.stateToolRun(input.tool_input.command, input.cwd).some(({ args: [cmd, ...args] }) => cmd === "run" && optionsOf(args).pos[0] === "add");
    const view = adds && logbookOf(lead.folder);
    if (!view || digest(view.dir) !== lead.logbook) return;
    for (const [, id, role, task] of outText(input).matchAll(LEAD_RUN)) {
      const run = view.row(id);
      if (task === lead.task && run?.task === task && run.role === role && TEAM.includes(role) && ["running", "queued"].includes(run.status)) slots.own(helperOf(lead, id));
    }
  } catch {}
}
function leadFill(input, slots) {
  try {
    const lead = input.agent_type === "sage:lead" && input.tool_name === "Bash" && slots.leadOf(input.agent_id), { command } = input.tool_input ?? {};
    const writes = (text) => core.stateToolRun(text, input.cwd).filter((run) => !stateTool.readsOnly(run.args));
    const [write, ...more] = lead ? writes(command) : [];
    if (!write || more.length) return undefined;
    const [cmd, ...args] = write.args, { opt } = optionsOf(args), own = `--lead=${lead.run}`;
    if ("lead" in opt || "chief" in opt || !logbookOf(lead.folder).shared) return undefined;
    const filled = command.replace(new RegExp(`\\.mjs["']?[ \\t]+${cmd}(?=\\s|$)`), (text) => `${text} ${own}`);
    return writes(filled)[0]?.args.join("\n") === [cmd, own, ...args].join("\n") ? { ...input.tool_input, command: filled } : undefined;
  } catch { return undefined; }
}
function optionsOf(args) {
  const pos = [], opt = Object.create(null);
  for (let k = 0; k < args.length; k++) {
    const [name, ...value] = args[k].slice(2).split("=");
    if (!args[k].startsWith("--")) pos.push(args[k]);
    else opt[name] = value.length ? value.join("=") : args[++k];
  }
  return { pos, opt };
}
function chiefWriteWords(input) {
  let commands;
  try {
    commands = core.shellCommands(String(input.tool_input?.command ?? ""), { provenance: true });
  } catch {
    return undefined;
  }
  const [one, ...more] = commands.filter((c) => !c.host);
  if (!one || more.length) return undefined;
  const literal = commands.length === 1 && one.wordLiterals.every(Boolean) && !one.redirects.length && !one.bodies.length && !one.heredoc;
  const env = { ...process.env }, words = [...one.words], set = (w) => (env[w.slice(0, w.indexOf("="))] = w.slice(w.indexOf("=") + 1));
  for (let k = 0; one.syntax[k]?.assignment; k++) set(words.shift());
  if (words[0] === "env") for (words.shift(); ; ) {
    if (words[0] === "-u" && words[1]) delete env[words.splice(0, 2)[1]];
    else if (/^[A-Za-z_]\w*=/.test(words[0] ?? "")) set(words.shift());
    else break;
  }
  const [node, path, ...rest] = words;
  return node === "node" && /(?:^|\/)skills\/sage\/sage\.mjs$/.test(path) && canonical(resolve(input.cwd ?? process.cwd(), path)) === canonical(TOOL) ? { words: rest, env, literal } : undefined;
}
function chiefIdProblem(input) {
  if (input.tool_name !== "Bash") return undefined;
  const { words, env } = chiefWriteWords(input) ?? {};
  if (!words?.length) return undefined;
  const [cmd, ...args] = words, { pos, opt } = optionsOf(args), kind = core.writerClass(cmd, pos, opt).kind, answers = cmd === "gate" && pos[0] === "answer";
  if (core.namesNoChief(kind) || (kind === "owner" && !answers)) return undefined;
  let id;
  try {
    id = stateTool.chiefFor(realpathSync.native(resolve(input.cwd ?? process.cwd(), opt.project ?? env.SAGE_PROJECT ?? ".")), input.session_id, env, answers);
  } catch {
    return undefined;
  }
  if (!id || opt.chief === id) return undefined;
  if (opt.chief !== undefined) return `this session is chief ${id}, not ${quoted(opt.chief)}: give --chief ${id}, or leave it out and the hook adds it.`;
  const tool_input = { ...input.tool_input, command: `${String(input.tool_input.command).trimEnd()} --chief=${id}` };
  return chiefWriteWords({ ...input, tool_input })?.words.join("\n") === [...words, `--chief=${id}`].join("\n") ? { tool_input } : undefined;
}
function chiefEnded(input, slots) {
  try {
    const { words, env, literal } = chiefWriteWords(input) ?? {};
    const plain = (w, k) => /^[\w./=:@,+-]+$/.test(w) || words[k - 1] === "--why" || w.startsWith("--why=");
    if (!literal || words[0] !== "run" || !words.every(plain)) return;
    const { pos, opt } = optionsOf(words.slice(1));
    if (pos[0] !== "done" || !/^R[1-9]\d*$/.test(pos[1] ?? "")) return;
    const view = logbookOf(opt.project ?? env.SAGE_PROJECT ?? input.cwd), run = view.row(pos[1]);
    if (run?.role === "lead" && run.status !== "running") slots.prune([leadKey({ logbook: digest(view.dir), run: run.id })], run.task);
  } catch {}
}
function reportProblem(input, text) {
  if (typeof text !== "string") return false;
  const missing = core.missingFields(REPORT_FIELDS, text);
  if (missing.length) return `sage: your report has no ${missing.join(", ")}. End with the report of the sage:report skill: ${REPORT_FIELDS.join(", ")}, each at the start of a line that is not in a list or a code block, with "none" where a field has nothing.${input.agent_type === "sage:lead" ? " A lead that waits for its own background work may end its turn again instead: the work's notice wakes it, and it keeps its lead slot until its report." : ""}`;
  const role = input.agent_type.slice("sage:".length).toLowerCase();
  return REVIEWERS.includes(role) && core.stopReason(text, { who: "the hook", proof: TEAM.slice(1).includes(role) });
}
function keepRecord(input, folder = input.cwd, run) {
  if (stateTool.error || spendReader.error || typeof folder !== "string" || !run) return;
  let record;
  try { record = spendReader.readTranscript(input.agent_transcript_path); } catch {}
  try { if (record) stateTool.keepSpend(realpathSync.native(folder), { run, spend: record.spend }); } catch {}
  try { stateTool.keepGuides(realpathSync.native(folder), { run, role: input.agent_type.replace(OURS, "").toLowerCase(), root: ROOT, opened: record?.opened }); } catch {}
}
function keepRunText(cwd, kind, run, text, task) {
  if (!run || typeof text !== "string" || stateTool.error) return;
  try { stateTool.keepRunText(realpathSync.native(cwd), { kind, run, task, text }); } catch {}
}
function pickupNote(input, state) {
  if (!state.sage || stateTool.error || typeof input.cwd !== "string" || typeof input.session_id !== "string") return "";
  let lines;
  try { lines = stateTool.pickupAnswers(realpathSync.native(input.cwd), input.session_id, process.env); } catch { return ""; }
  return lines.length ? [`sage: the owner answered on the board, and this hook applied ${lines.length === 1 ? "that answer" : "those answers"} for you. Tell the owner what each one did, and go on from it:`, ...lines.map((line) => `- ${line}`)].join("\n") : "";
}
const ASKED = /^(G[1-9]\d*) open · /m;
const busy = (task) => task?.status === undefined || ["running", "pending"].includes(task.status);
function gatesWaitNote(input, state) {
  if (!Array.isArray(input.background_tasks) || input.background_tasks.some(busy) || stateTool.error || typeof input.cwd !== "string") return "";
  let own;
  try { own = stateTool.ownGates(realpathSync.native(input.cwd), { native: input.session_id }, process.env); } catch { return ""; }
  const legacy = own.me === "", open = legacy ? own.open.filter((id) => state.asked?.includes(id)) : own.open, key = open.join(",");
  if (legacy) state.asked = (state.asked ?? []).filter((id) => own.open.includes(id) || own.pending.some((p) => p.id === id));
  if (!key) delete state.gatesTold;
  if (!key || state.gatesTold === key) return "";
  state.gatesTold = key;
  const when = `${open.join(", ")} ${open.length === 1 ? "waits" : "wait"} for the owner, and no agent or command of yours runs, so nothing wakes you when the owner answers on the board. Before you end the turn, start the gates wait`;
  return `sage: ${when}, as a Bash command of its own with run_in_background true and the timeout 7200000, in the project's folder: ${nodeCommand(WAIT, `--gates ${legacy ? key : own.me}`)}. It ends when an answer comes, and then this hook applies a board answer at your next step. It does not end every few minutes: it ends with no answer only after a day, or when Claude Code stops it. Then start it again, in the background with the timeout 7200000, and send the owner no message.`;
}
export async function waitForGates(chief, cwd, { ms = GATES_WAIT_MS, every = 5_000 } = {}) {
  const usage = "usage: node wait.mjs --gates [C<n>], in the project's folder; a shared logbook needs your chief id, for example node wait.mjs --gates C1; a logbook that is not shared takes the ids of the gates that you asked, for example node wait.mjs --gates G3,G4";
  const ids = /^G[1-9]\d*(?:,G[1-9]\d*)*$/.test(chief ?? "") ? chief.split(",") : undefined;
  if (chief !== undefined && !ids && !/^C[1-9]\d*$/.test(chief)) return usage;
  const folder = realpathSync.native(cwd), all = () => stateTool.ownGates(folder, chief === undefined || ids ? {} : { chief }, process.env);
  const mine = (own) => (ids ? { ...own, open: own.open.filter((id) => ids.includes(id)), pending: own.pending.filter((p) => ids.includes(p.id)) } : own);
  const gateIds = (own) => [...own.open, ...own.pending.map((p) => p.id)];
  const known = all(), first = mine(known), started = Date.now();
  if (first.me === undefined) return usage;
  for (;;) {
    const seen = all(), now = mine(seen), gone = first.open.filter((id) => !now.open.includes(id) && !now.pending.some((p) => p.id === id));
    const fresh = ids ? gateIds(seen).filter((id) => !gateIds(known).includes(id)) : [];
    if (now.pending.length) return [...now.pending.map((p) => `${p.id}${p.task ? ` (${p.task})` : ""} has the owner's answer "${p.answer}" from the board, at ${p.at}.`), `Run ${stateCommand("status")} now, as a command of its own: this hook applies the answer then, and tells you what it did.`,
      ...(now.open.length ? [`Then, while sage mode is on, start this wait again, in the background with the timeout 7200000: ${now.open.join(", ")} still ${now.open.length === 1 ? "waits" : "wait"} for the owner.`] : [])].join("\n");
    if (gone.length) return [...gone.map((id) => now.said(id) ?? `${id} has an answer now.`), "Go on with your work."].join("\n");
    if (fresh.length) return `${fresh.join(", ")} opened while this wait ran, and it watches only ${ids.join(", ")}. Start it again now, in the background with the timeout 7200000, and send the owner no message: add each new question that you asked, for example --gates ${[...ids, ...fresh].join(",")}, and leave out a question of another session.`;
    if (!now.open.length) return "No gate of yours waits for the owner, so there is nothing to wait for.";
    if (Date.now() - started >= ms) return `No answer yet to ${now.open.join(", ")}: this wait saw no change. Run this command again, in the background with the timeout 7200000, and send the owner no message about it: the owner gets a message only when something changed.`;
    await new Promise((done) => setTimeout(done, Math.min(every, Math.max(0, ms - (Date.now() - started)))));
  }
}
export async function waitForSlot(runs, cwd, { ms = WAIT_MS } = {}) {
  if (!runs.length || !runs.every((run) => /^R[1-9]\d*$/.test(run))) return "usage: node wait.mjs --slot <R> [<R> ...], in the project's folder, for example node wait.mjs --slot R12";
  const started = Date.now(), project = realpathSync.native(cwd);
  for (;;) {
    try { stateTool.sweepQueue(project); } catch {}
    const q = stateTool.queueOf(project), view = logbookOf(project), out = runs.filter((id) => !q.queued.some((r) => r.id === id));
    if (out.length) return out.map((id) => {
      const row = view.row(id), open = q.admitted.find((r) => r.id === id);
      return open ? `${id} (${open.role} on ${open.task}) is admitted: start its agent now, by ${open.until}, or the run ends as failed.` : stateTool.queueProblem(project, id) ?? `${id} is ${row ? row.status : "not in the logbook"}, not queued.`;
    }).join("\n");
    if (Date.now() - started >= ms) return `${q.queued.filter((r) => runs.includes(r.id)).map((r) => `${r.id} place ${r.place}`).join(", ")} still queued after ${Math.round(ms / 60_000)} minutes: run this command again.`;
    await new Promise((done) => {
      let watcher;
      const end = () => { watcher?.close(); clearTimeout(timer); done(); };
      const timer = setTimeout(end, Math.min(5_000, Math.max(0, ms - (Date.now() - started))));
      try { watcher = watch(q.dir, (event, name) => /^\.lock(?:\.|$)/.test(name ?? "") || end()); } catch {}
    });
  }
}
export async function waitForHelpers(task, cwd, { ms = WAIT_MS, dir = stateDir() } = {}) {
  if (!TASK.test(String(task ?? ""))) return "usage: node wait.mjs <T>, in the project's folder, for example node wait.mjs T12";
  const started = Date.now();
  for (;;) {
    try { stateTool.recordReport(cwd); } catch {}
    const { dir: book, leadRun } = logbookOf(cwd), lead = leadRun(task);
    if (!lead) return `${task} has no running lead run in the logbook of this folder, so there is no helper to wait for.`;
    const key = leadKey({ logbook: digest(book), run: lead.id }), slots = slotsFor(join(dir, "slots"), "wait");
    for (const helper of slots.unheard(`${key}.`)) missedStop(helper, dir);
    const view = logbookOf(cwd), open = slots.stops(key).filter((r) => view.row(r?.run)?.status === "running").sort((a, b) => a.run.slice(1) - b.run.slice(1));
    const sages = open.filter((r) => Array.isArray(r.severities) && r.unreadable && REVIEWERS.includes(r.role));
    const stopped = open.filter((r) => !sages.includes(r)), live = slots.running(key);
    const line = (r) => [`${r.run} stopped`, r.role, !Array.isArray(r.severities) ? "no report" : sages.includes(r) ? "a report that the hook cannot read" : r.result || "no RESULT", ...(r.severities?.length ? [`findings ${r.severities.join(",")}`] : []), `sha ${r.sha ? r.sha.slice(0, 7) : "none"}`, ...(r.changed?.length ? [`changed ${r.changed.join(", ")}`] : []), ...[r.notKept ?? view.due(r.run), r.late && REVIEWERS.includes(r.role) && LATE_TIE].filter(Boolean)].join(" · ");
    const told = (list, what) => (list.forEach((r) => slots.tell(`${key}.${r.run}`)), list.length ? [...list.map(line), what] : []);
    const once = () => told(sages.filter((r) => !slots.told(`${key}.${r.run}`)), "The sage ends each run whose report the hook cannot read: do not end it, and name it in FINDINGS of your report as a gap. The wait names it only this once.");
    const recorded = () => {
      const list = slots.stops(key).filter((r) => REVIEWERS.includes(r?.role) && view.recordedAtStop(r.run) && !slots.told(`${key}.${r.run}.recorded`)).sort((a, b) => a.run.slice(1) - b.run.slice(1));
      const keys = (r) => {
        const rows = view.findings(task), again = (r.findings ?? []).filter((f) => rows.some((g) => g.key === f.key && g.run !== r.run));
        return [...rows.filter((f) => f.run === r.run).map((f) => `${f.key} ${f.severity}`), ...again.map((f) => `${f.key} ${f.severity} again`)].join(", ") || "no finding";
      };
      const fixed = (r) => ((all) => [[all.filter((f) => f.closed), "fixed: ", " closed"], [all.filter((f) => !f.closed), "not confirmed: ", `, for the next round (sage round ${task})`]]
        .filter(([list]) => list.length).map(([list, before, after]) => ` · ${before}${list.map((f) => f.key).join(", ")}${after}`).join(""))(view.fixes(task, r.run));
      const verdict = (r) => ((v) => (v ? `verdict ${v.kind}, cycle ${v.cycle}${fixed(r)}` : / (?:medium|high)\b/.test(keys(r)) ? "no verdict yet" : "no verdict"))(view.verdicts(task).find((v) => v.run === r.run));
      list.forEach((r) => slots.tell(`${key}.${r.run}.recorded`));
      return list.length ? [...list.map((r) => `${line(r)} · recorded: ${keys(r)} · ${verdict(r)}`), "The state tool recorded each of these runs from its report: its end, its findings and its verdict. Do not record them again."] : [];
    };
    if (stopped.length) return [...recorded(), ...stopped.map(line), "End each of these runs (run done), with its findings and its verdict, then go on.", ...(stopped.some((r) => r.changed?.length) ? [CHANGED_NOTE] : []), ...once()].join("\n");
    if (!live.length) return [...recorded(), `No helper of ${lead.id} runs.`, ...told(sages, "The sage ends each of these runs, whose reports the hook cannot read: do not end them. Name each one in FINDINGS of your report as a gap, and end blocked.")].join("\n");
    const quiet = live.filter((run) => !slots.lease(`${key}.${run}`)).map((run) => `${run} was quiet for over an hour, as in one long command. Wait again, unless its agent died: then run ${stateCommand(`run done ${run} --status failed --why "its agent died"`)}.`);
    if (Date.now() - started >= ms) return [`${live.join(", ")} still run${live.length === 1 ? "s" : ""} after ${Math.round(ms / 60_000)} minutes: run this command again.`, ...quiet, ...recorded(), ...once()].join("\n");
    await new Promise((done) => {
      let watcher;
      const end = () => { watcher?.close(); clearTimeout(timer); done(); };
      const timer = setTimeout(end, Math.min(5_000, Math.max(0, ms - (Date.now() - started))));
      try { watcher = watch(join(dir, "helpers"), end); } catch {}
    });
  }
}
const READ_TOOLS = /^(?:Read|Grep)$/;
function hardCaller(input, main, slots) {
  if (main || CHIEF.test(input.agent_type ?? "")) return { role: "chief", subagent: !main };
  const helper = slots.helperFor(input.agent_id);
  if (!helper && input.agent_type === "sage:lead") {
    const lead = slots.leadOf(input.agent_id) ?? {};
    return { role: "lead", ...lead, project: lead.folder, branch: () => logbookOf(lead.folder).task(lead.task)?.branch, builder: () => {
      const view = logbookOf(lead.folder);
      if (digest(view.dir) !== lead.logbook || view.leadRun(lead.task)?.id !== lead.run) throw Error("this lead run has ended");
      return view.builder(lead.task);
    } };
  }
  const { role = OURS.test(input.agent_type ?? "") ? String(input.agent_type).slice(5).toLowerCase() : "agent", run, task, folder = input.cwd } = helper ?? slots.runOf(input.agent_id) ?? briefOfTranscript(agentFile(input.transcript_path, input.agent_id)) ?? {};
  return { role, run, task, branch: () => run && logbookOf(folder).row(run)?.branch };
}
function hardActs(input) {
  const tool = input.tool_name ?? "", ti = input.tool_input ?? {}, cwd = input.cwd ?? process.cwd();
  if (SHELL_TOOLS.test(tool)) {
    const at = /^mcp__terminal__/.test(tool) && typeof ti.cwd === "string" && ti.cwd ? from(cwd, ti.cwd) : cwd;
    return commandsOf(input).map((command) => ({ kind: "shell", command, cwd: at }));
  }
  if (FILE_TOOLS.test(tool)) return [{ kind: "write", paths: filePaths(ti), cwd }];
  if (READ_TOOLS.test(tool)) return [{ kind: "read", paths: [tool === "Grep" ? ti.path || cwd : ti.file_path], cwd, search: tool === "Grep" }];
  return [];
}
function hardCheck(input, state, main, slots) {
  const event = input.hook_event_name, tool = input.tool_name ?? "", off = !state.sage && !(!main && OURS.test(input.agent_type ?? ""));
  if (![FILE_TOOLS, SHELL_TOOLS, READ_TOOLS].some((tools) => tools.test(tool))) return undefined;
  if (core.error) return off ? undefined : fault(input, core.error);
  const memory = (main || CHIEF.test(input.agent_type ?? "")) && chiefMemoryWrite(input) ? [dirname(from(input.cwd ?? process.cwd(), input.tool_input.file_path))] : [];
  const session = input.session_id ?? null;
  let caller;
  try { caller = hardCaller(input, main, slots); } catch { caller = { role: main ? "chief" : "agent" }; }
  const ctx = {
    ...caller, folder: input.cwd, env: process.env, roots: rootsOf(), folders: { claude: process.env.CLAUDE_CONFIG_DIR, codex: process.env.CODEX_HOME }, plugin: ROOT, pluginHomes: PLUGIN_HOMES, own: memory, off, ask: true,
    pushHooks: { owner: session === undefined ? undefined : (dir, branch) => stateTool.branchBar(realpathSync.native(dir), branch, session), identity: (dir) => core.commitIdentity(stateTool.storeDir(dir)), stable: (dir) => core.stableOn(stateTool.storeDir(dir)) },
  };
  const acts = hardActs(input);
  if (main && !off && acts.filter(({ command }) => command && (core.firstUpload(command) || core.firstMove(command))).length > 1)
    return deny(event, "first-upload-many", core.hardText(4, "the input names more than one first-upload command. Send one command so the user approves one destination."), 4);
  let asked;
  try {
    for (const act of acts) {
      const found = core.hardRule(act, ctx);
      if (found?.decision === "deny") return deny(event, found.rule, found.reason, found.hard);
      if (found) asked ??= decide(event, found.decision, found.reason);
      const place = leadFileCall(input) && core.leadFiles(act, ctx);
      if (place) return deny(event, "lead-files", place);
    }
  } catch (e) {
    return off ? undefined : fault(input, e);
  }
  return asked;
}
function fault(input, error) {
  const hard = faultRule(input), why = `the hook could not check this call (${error?.message ?? error})`;
  if (hard) return deny("PreToolUse", "hook-error", `${why}, and the call can touch hard rule ${hard}, so the hook refuses it. Reinstall or update the sage plugin, and tell the user.`, hard);
  if (leadFileCall(input)) return deny("PreToolUse", "lead-files", `${why}, so a lead changes no file. Put this in your report.`);
  process.stderr.write(`sage: ${why}. The call goes on.\n`);
}

const canonical = (path) => fold(real(path));
function real(path, strict = false) {
  let rest = [];
  if (!strict && path.length > 4096) [path, rest] = [path.slice(0, path.lastIndexOf("/", 4096)) || "/", path.slice(path.lastIndexOf("/", 4096) + 1).split("/")];
  for (let hops = 0; ; ) {
    try {
      return join(realpathSync.native(path), ...rest);
    } catch (error) {
      if (strict && !["ENOENT", "ELOOP"].includes(error.code)) throw error;
      let link = false;
      try {
        link = lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink();
      } catch (error) {
        if (strict && !["ENOENT", "ELOOP"].includes(error.code)) throw error;
      }
      if (link) {
        if (++hops > 64) throw new Error(`too many links in ${path}`);
        path = from(dirname(path), readlinkSync(path));
      } else if (dirname(path) === path) return join(path, ...rest);
      else [path, rest] = [dirname(path), [basename(path), ...rest]];
    }
  }
}

function gitGate(event, command, state, cwd, session) {
  const merge = mergeRun(command, cwd);
  if (!merge) return undefined;
  if (merge.problem) return deny(event, "merge-form", core.hardText(2, merge.problem), 2);
  if (!state.autopilot) return deny(event, "autopilot-off", core.hardText(2, 'autopilot is off, so the user merges. Report the pull request as ready. The user turns it on with the message "autopilot on", alone.'), 2);
  let verdict;
  try {
    if (stateTool.error) throw stateTool.error;
    verdict = stateTool.mergeAnswer(merge.sha, process.env, { pr: merge.pr, project: realpathSync.native(cwd), session });
  } catch (e) {
    verdict = { reason: `it could not run (${e?.message ?? e}), so it refuses every merge. Tell the user.` };
  }
  return verdict?.ok === true ? undefined : deny(event, "merge-check", core.hardText(2, `the merge check refuses: ${verdict?.reason}`), 2);
}

const PLUGIN_HOMES = [{ programs: ["claude", "claude-code"], folder: ".claude", setting: "CLAUDE_CONFIG_DIR" }, { programs: ["codex"], folder: ".codex", setting: "CODEX_HOME" }];
export function programsRun(command, cwd, path = process.env.PATH ?? "", options) {
  if (commandReader.error) throw commandReader.error;
  return commandReader.programsRun(command, cwd, path, options);
}

export function mergeRun(command, cwd = process.cwd()) {
  if (commandPolicy.error) throw commandPolicy.error;
  return sharedCommands.mergeRun(command, cwd);
}

const sharedCommands = commandPolicy.commands;
const nodeCommand = (script, args) => (/\s/.test(script) ? `node "${script}" ${args}` : `node ${script} ${args}`);
export const stateCommand = (args) => nodeCommand(TOOL, args);
const spaceNote = (path) => (/\s/.test(path) ? "The plugin path has a space: when the sandbox is on, it needs a plugin path without spaces. " : "");
const SPACE_NOTE = spaceNote(TOOL);
export function shellCommands(src) {
  if (commandReader.error) throw commandReader.error;
  return commandReader.shellCommands(src);
}

export function chiefText(folder = ROOT) {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(readFileSync(join(ROOT, "agents/chief-of-staff.md"), "utf8"));
  const skills = [...m[1].matchAll(/^\s+-\s+(\S+)\s*$/gm)].map((x) => x[1]);
  const tool = join(folder, "skills/sage/sage.mjs");
  return [
    `sage: sage mode is on. You are the user's chief of staff until the user sends the message "sage mode off", alone. When this text is cut, read all of it from the file that the app names, before any other work.`,
    `${spaceNote(tool)}The state tool: ${nodeCommand(tool, "<command> --project <path>")}. Each shell call starts fresh, so write this full command every time; do not keep it in a variable. Load these skills now: ${skills.join(", ")}.`,
    `The sage plugin's folder: ${folder}. A reference path in these instructions and in the sage skill, such as \`core/references/<name>.md\` or \`skills/sage/references/<name>.md\`, is in that folder: read the file there when its trigger holds.`,
    m[2].trim(),
  ].join("\n\n");
}

const context = (event, text) => ({ hookSpecificOutput: { hookEventName: event, additionalContext: text } });
const safe = (raw) => String(raw ?? "").replace(/[^\w.-]/g, "_").slice(0, 128);

const decide = (event, decision, reason) => ({ hookSpecificOutput: { hookEventName: event, permissionDecision: decision, permissionDecisionReason: `sage: ${String(reason).replace(/\p{Cc}/gu, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)}` } });
const RULES = new WeakMap();
const deny = (event, rule, reason, hard) => {
  const out = decide(event, "deny", reason);
  RULES.set(out, { rule, hard });
  return out;
};
function keepRefusal(input, out, slots) {
  try {
    const helper = slots.helperFor(input.agent_id), lead = !helper && slots.leadOf(input.agent_id), mine = helper || lead || undefined;
    const role = helper ? helper.role : lead ? "lead" : agentEvent(input) ? String(input.agent_type ?? "").replace(OURS, "") : "main";
    const { rule, hard } = RULES.get(out), command = SHELL_TOOLS.test(input.tool_name ?? "") && !core.error ? commandsOf(input)[0] : undefined;
    const program = command === undefined ? "" : core.programWord(command, input.cwd ?? process.cwd());
    stateTool.keepRefusal(realpathSync.native(mine?.folder ?? input.cwd), { provider: "claude", event: input.hook_event_name, tool: input.tool_name, rule, hard, program, role: /^[a-z][a-z-]{0,31}$/.test(role) ? role : "", task: mine?.task, run: mine?.run });
  } catch {}
}

const BRIEF_LINE = /^Run (R[1-9]\d{0,8}) · task (T[1-9]\d*)(?![\w/])/;
function briefMark(prompt, role, cwd, given) {
  const [, line, task] = BRIEF_LINE.exec(String(prompt ?? "").split("\n", 1)[0]) ?? [], run = line ?? /^R[1-9]\d{0,8}$/.exec(given)?.[0];
  if (!run) return {};
  try {
    const folder = realpathSync.native(cwd), view = logbookOf(folder), row = view.row(run), own = row?.role === role.replace(/^sage:/, "");
    if (line ? row && row.task !== task : !own) return {};
    return { run, task: task ?? row.task, folder, ran: own ? leadKey({ logbook: digest(view.dir), run }) : undefined, tip: own && REVIEWERS.includes(row.role) && row.status === "running" ? headOf(folder, row.task) : "" };
  } catch {
    return { run: line, task };
  }
}
const promptMark = (prompt) => digest(String(prompt ?? "").trim());
const briefRun = (prompt) => BRIEF_LINE.exec(String(prompt ?? "").split("\n", 1)[0])?.[1];
function transcriptRecords(path, head) {
  if (typeof path !== "string" || !isAbsolute(path) || !path.endsWith(".jsonl")) return [];
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
    const stat = fstatSync(fd), length = Math.min(stat.size, head ?? 1 << 20), at = head ? 0 : stat.size - length;
    if (!stat.isFile()) return [];
    const chunk = Buffer.alloc(length), lines = chunk.subarray(0, readSync(fd, chunk, 0, length, at)).toString("utf8").split("\n");
    if (at) lines.shift();
    return (head ? lines : lines.reverse()).flatMap((line) => { try { return [JSON.parse(line)]; } catch { return []; } });
  } catch {
    return [];
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
const recordParts = (record) => Array.isArray(record?.message?.content) ? record.message.content : [];
function briefOfTranscript(path, head = 1 << 16) {
  const first = transcriptRecords(path, head).find((record) => record?.type === "user"), content = first?.message?.content;
  if (!first && head < 1 << 26) return briefOfTranscript(path, head << 5);
  const prompt = typeof content === "string" ? content : recordParts(first).find((part) => part?.type === "text")?.text;
  const [, run, task] = BRIEF_LINE.exec(String(prompt ?? "").split("\n", 1)[0]) ?? [];
  return prompt && { run, task, prompt: promptMark(prompt), text: prompt };
}
const ownBrief = (brief, { run, task, prompt }) => brief.run ? brief.run === run && brief.task === task : brief.prompt === prompt;
function handbackStands(path, id) {
  const failed = new Set();
  let later = false;
  for (const record of transcriptRecords(path)) {
    const parts = recordParts(record);
    for (const part of parts) if (part?.type === "tool_result" && part.is_error) failed.add(part.tool_use_id);
    if (parts.some((part) => part?.type === "tool_use" && part.id === id)) return !later && !failed.has(id);
    later ||= record?.type === "assistant";
  }
  return true;
}
function endedText(path, agent) {
  const [last, before] = transcriptRecords(path).filter((r) => ["user", "assistant"].includes(r?.type));
  if (last?.agentId !== agent) return undefined;
  const said = recordParts(last).map((part) => part?.text ?? "").join("\n");
  if (last.message?.stop_reason === "end_turn") return core.missingFields(REPORT_FIELDS, said).length ? undefined : said;
  const handed = recordParts(last).find((part) => part?.type === "tool_result" && !part.is_error);
  return recordParts(before).find((part) => part?.name === HANDBACK && part.id === handed?.tool_use_id)?.input?.message;
}
const stoppedCalls = (path) => transcriptRecords(path).flatMap(recordParts).filter((part) => part?.type === "tool_result" && part.is_error).map((part) => part.tool_use_id);
const agentFile = (transcript, agent) => `${String(transcript).replace(/(?:\/subagents\/agent-[^/]+)?\.jsonl$/, "")}/subagents/agent-${agent}.jsonl`;
function missedStop(helper, dir = stateDir()) {
  const { session, transcript, agent, role, folder, key } = helper;
  if (![session, transcript, agent].every((v) => typeof v === "string")) return;
  const path = agentFile(transcript, agent), text = endedText(path, agent), brief = typeof text === "string" && briefOfTranscript(path);
  if (!brief || !ownBrief(brief, helper)) return;
  const own = slotsFor(join(dir, "slots"), safe(session), Date.now(), session);
  const slots = { ...own, helperFor: () => (key ? helper : undefined), handback: (id, saved = own.handback(id)) => (saved && own.handback(id, saved), saved) };
  try { handleEvent({ hook_event_name: "SubagentStop", session_id: session, cwd: folder, agent_id: agent, agent_type: `sage:${role}`, agent_transcript_path: path, stop_hook_active: false, last_assistant_message: text }, {}, slots); } catch {}
}
const chiefStops = (input, slots, ended) => slots.runStarts().filter(ended).forEach((start) => missedStop({ session: input.session_id, transcript: input.transcript_path, ...start }));
const spawnRuns = new WeakMap();
const spawnRun = (input, ti, given) => {
  if (!spawnRuns.has(input)) spawnRuns.set(input, briefRun(ti.prompt) ?? (/^R[1-9]\d*$/.test(given) ? given : pendingSpawn(input, ti)));
  return spawnRuns.get(input);
};
function pendingSpawn(input, ti) {
  const role = String(ti.subagent_type ?? "").toLowerCase().replace(/^sage:/, ""), all = tasksOf(ti), tasks = role === "lead" ? all.slice(0, 1) : [...new Set(all)];
  return tasks.length === 1 && !stateTool.error ? stateTool.pendingRun(realpathSync.native(input.cwd), tasks[0], role) : undefined;
}
const spawnGiven = (ti) => String(ti.name ?? "").trim() || String(ti.description ?? "").trim().split(/\s+/)[0];
function queueRefusal(input, ti, main) {
  let run, why;
  try {
    run = spawnRun(input, ti, spawnGiven(ti));
    why = run && !stateTool.error && stateTool.queueProblem(realpathSync.native(input.cwd), run);
  } catch { return undefined; }
  if (!why || !/ is queued, /.test(why)) return why || undefined;
  return `${why} ${main ? `The hook tells you when it is admitted. To wait, run ${slotStep([run], true)}. It ends when ${run} is admitted.` : `Run ${slotStep([run])}: it returns when ${run} is admitted. Then start this helper again.`}`;
}
function noteStart(input) {
  const ti = input.tool_input ?? {};
  try {
    const run = OURS.test(String(ti.subagent_type ?? "")) && spawnRun(input, ti, spawnGiven(ti));
    if (run && !stateTool.error) stateTool.markStart(realpathSync.native(input.cwd), run);
  } catch {}
}

const HOOK_TIME_LIMIT_MS = 10_000, LOCK_AGE_MS = 3 * HOOK_TIME_LIMIT_MS, skipWhenBusy = () => {};
const LOCK_OWNER = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.json$/;

function lockHolder(path) {
  let info, names = [], owner;
  try { info = lstatSync(path); if (info.isDirectory()) names = readdirSync(path); }
  catch (error) { if (error.code === "ENOENT") return { free: true }; throw error; }
  if (names.length === 1 && LOCK_OWNER.test(names[0])) try { owner = JSON.parse(readFileSync(join(path, names[0]), "utf8")); } catch {}
  const at = Number.isFinite(owner?.at) ? owner.at : info.mtimeMs;
  return { folder: info.isDirectory(), names, pid: owner?.pid, host: owner?.host, age: Math.abs(Date.now() - at) };
}

function holderGone(holder) {
  if (holder.age > LOCK_AGE_MS) return true;
  if (holder.host !== hostname() || !Number.isInteger(holder.pid) || holder.pid <= 0) return false;
  try { process.kill(holder.pid, 0); return false; }
  catch (error) { return error.code === "ESRCH"; }
}

function removeSeenLock(path, { folder, names }) {
  if (!folder) { try { unlinkSync(path); } catch {} return; }
  for (const name of names) rmSync(join(path, name), { recursive: true, force: true });
  try { rmdirSync(path); } catch {}
}

export function slotsFor(dir, session, now = Date.now(), rawSession = session, viewOf = logbookOf) {
  const STALE = { pending: 10 * 60_000, agent: 60 * 60_000 };
  const id = (raw) => safe(raw) || undefined;
  const valid = (raw) => typeof raw === "string" && raw.length > 0;
  const hash = (value) => createHash("sha256").update(JSON.stringify(value) ?? "null").digest("hex");
  const callerKey = (caller) => caller === undefined ? "main" : hash(caller);
  const callKey = (tool, caller) => hash([rawSession, caller ?? null, tool]);
  const scope = hash(rawSession);
  const events = join(dir, "..", "slot-events", scope);
  const lock = join(dir, "..", "slots.lock");
  const num = (slot) => Number(slot.slice(5));
  const list = () => {
    try { return readdirSync(dir).filter(d => /^slot-\d+$/.test(d)).sort((a, b) => num(a) - num(b)); }
    catch (error) { if (error.code === "ENOENT") return []; throw error; }
  };
  const marks = (slot) => {
    try { return readdirSync(join(dir, slot)); }
    catch { return []; }
  };
  const mark = (slot, prefix) => marks(slot).find(m => m.startsWith(prefix))?.slice(prefix.length);
  const has = (slot, name) => marks(slot).includes(name);
  const ofRun = (slot, { run, task }) => mark(slot, "run-") === run && mark(slot, "task-") === task;
  const textIn = (slot, name) => { try { return readFileSync(join(dir, slot, name), "utf8"); } catch { return undefined; } };
  const add = (slot, name) => writeFileSync(join(dir, slot, name), "");
  const inSession = slot => has(slot, "exact") || mark(slot, "bound-") !== undefined ? mark(slot, "scope-") === scope : mark(slot, "session-") === session;
  const ofSession = () => list().filter(inSession);
  const noted = (name) => {
    try { return statSync(join(events, name)).isFile(); }
    catch (error) { if (error.code === "ENOENT") return false; throw error; }
  };
  const note = (name, value = "", where = events) => {
    mkdirSync(where, { recursive: true });
    writeFileSync(join(where, name), value);
    utimesSync(join(where, name), new Date(now), new Date(now));
  };
  const stopped = (agent, hashed = false) => noted(`ended-${hashed ? agent : hash(agent)}`);
  const helpers = join(dir, "..", "helpers");
  const helperNote = (name) => {
    try { return readFileSync(join(helpers, name), "utf8"); }
    catch (error) { if (error.code === "ENOENT") return undefined; throw error; }
  };
  const keysOf = (kind, prefix = "") => {
    try { return readdirSync(helpers).filter((name) => name.startsWith(kind + prefix)).map((name) => name.slice(kind.length)); }
    catch (error) { if (error.code === "ENOENT") return []; throw error; }
  };
  const startOf = (key) => ({ ...parsed(helperNote(`started-${key}`)), key });
  const parsed = (text) => { try { return text === undefined ? undefined : JSON.parse(text); } catch { return {}; } };
  const free = (slot) => {
    const call = mark(slot, "call-");
    if ((has(slot, "exact") || mark(slot, "bound-") !== undefined) && has(slot, "ok") && call) note(`closed-${call}`, "", join(dir, "..", "slot-events", mark(slot, "scope-") ?? scope));
    try { rmdirSync(join(dir, slot)); }
    catch { rmSync(join(dir, slot), { recursive: true, force: true }); }
  };
  const endsNoted = join(events, "ended-while-lock-busy");
  const applyEndsNoted = () => {
    let names;
    try { names = readdirSync(endsNoted); }
    catch (error) { if (error.code === "ENOENT") return; throw error; }
    for (const name of names) {
      let value;
      try { value = JSON.parse(readFileSync(join(endsNoted, name), "utf8")); } catch {}
      if (valid(value?.agent)) release(value.agent, value.report ?? undefined);
      rmSync(join(endsNoted, name), { force: true });
    }
  };
  const busy = (holder) => {
    const who = holder.pid !== undefined ? `pid ${holder.pid} has held it for ${(holder.age / 1000).toFixed(1)} s` : holder.free ? "other hooks took it first each time" : "it has no owner file";
    throw Error(`the agent-slot lock is busy (${who}), so no agent can start or end until the slot state is available. The hook frees the lock folder ${lock} by itself as soon as its holder has ended, or when it is older than ${LOCK_AGE_MS / 1000} s; if it stays, the user removes it with: rm -r "${lock}"`);
  };
  const transaction = (fn, whenBusy = busy) => (...args) => {
    const parent = dirname(lock), token = randomUUID(), file = `${token}.json`, temporary = `${lock}.${token}`;
    mkdirSync(parent, { recursive: true });
    mkdirSync(temporary);
    let held = false, holder;
    try {
      chmodSync(temporary, 0o700);
      writeFileSync(join(temporary, file), JSON.stringify({ pid: process.pid, host: hostname(), at: Date.now() }));
      for (let attempt = 0; attempt < 400 && !held; attempt++) {
        holder = lockHolder(lock);
        if (holder.free) {
          try { renameSync(temporary, lock); held = true; continue; }
          catch (error) { if (!["EEXIST", "ENOTEMPTY", "ENOTDIR"].includes(error.code)) throw error; }
        } else if (holderGone(holder)) { removeSeenLock(lock, holder); continue; }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
      }
    } finally {
      if (!held) rmSync(temporary, { recursive: true, force: true });
    }
    if (!held) return whenBusy(holder, ...args);
    try {
      for (const name of readdirSync(parent)) {
        if (!name.startsWith(`${basename(lock)}.`)) continue;
        const left = lockHolder(join(parent, name));
        if (!left.free && holderGone(left)) removeSeenLock(join(parent, name), left);
      }
      applyEndsNoted();
      return fn(...args);
    } finally {
      removeSeenLock(lock, { folder: true, names: [file] });
    }
  };
  const views = new Map();
  const statusIn = (folder, run) => {
    try {
      if (folder && !views.has(folder)) views.set(folder, viewOf(folder));
      return views.get(folder)?.row(run)?.status;
    } catch (error) { return error.code === "ENOENT" ? undefined : "running"; }
  };
  const statusOf = (slot) => statusIn(textIn(slot, "folder"), mark(slot, "run-"));
  const runEnded = (slot) => !["running", "queued", undefined].includes(statusOf(slot));
  const left = (slot) => ((mark(slot, "agent-") ?? mark(slot, "bound-")) === undefined ? STALE.pending : STALE.agent) - (now - statSync(join(dir, slot)).mtimeMs);
  const reclaimable = (slots, gone, lead) => {
    const goneScopes = new Set(gone.filter(native => native !== rawSession).map(hash));
    const stale = new Set(slots.filter(slot => left(slot) < 0));
    const parents = new Set(slots.filter(slot => !stale.has(slot)).map(slot => mark(slot, "parent-")).filter(Boolean));
    const running = slot => (inSession(slot) || mark(slot, "task-") !== lead?.task || mark(slot, "logbook-") !== lead?.logbook) && mark(slot, "role-") === "sage_lead" && has(slot, "ok") && !stopped(mark(slot, "bound-") ?? "", true) && statusOf(slot) === "running";
    return slots.filter(slot => (goneScopes.size && goneScopes.has(mark(slot, "scope-")))
      || (stale.has(slot) && !parents.has(mark(slot, "bound-")) && !running(slot)) || (mark(slot, "pending-") !== undefined && runEnded(slot)));
  };
  const matching = (slot, role) => !role || !mark(slot, "role-") || mark(slot, "role-") === safe(String(role).toLowerCase());
  const pendingFor = role => ofSession().filter(slot => has(slot, "ok") && mark(slot, "pending-") !== undefined && matching(slot, role));
  const ownsAgent = (slot, agent) => has(slot, "exact") || mark(slot, "bound-") !== undefined ? mark(slot, "bound-") === hash(agent) : mark(slot, "agent-") === id(agent);
  const placeIn = (slot) => ({ key: mark(slot, "helper-"), run: mark(slot, "run-"), task: mark(slot, "task-"), folder: textIn(slot, "folder"), tip: textIn(slot, "tip"), late: has(slot, "late") });
  const placeOf = (agent) => {
    if (!valid(agent) || stopped(agent)) return undefined;
    const slot = ofSession().find((slot) => has(slot, "ok") && ownsAgent(slot, agent));
    if (slot) return { ...placeIn(slot), slot };
    try { return JSON.parse(readFileSync(join(events, `place-${hash(agent)}`), "utf8")); } catch { return undefined; }
  };
  const release = (agent, report, helper = placeOf(agent)?.key) => {
    if (!valid(agent)) return;
    note(`ended-${hash(agent)}`);
    const own = ofSession().filter((slot) => ownsAgent(slot, agent));
    for (const key of new Set([helper, ...own.map((slot) => mark(slot, "helper-"))])) {
      if (key && (report || helperNote(`stopped-${key}`) === undefined)) note(`stopped-${key}`, JSON.stringify({ ...parsed(helperNote(`started-${key}`)), ...report }), helpers);
    }
    own.forEach(free);
  };
  const runs = join(dir, "..", "slot-events", "runs");
  const bindTo = (slot, agent) => {
    const pending = mark(slot, "pending-");
    if (!pending) return false;
    note(`binding-${hash(agent)}`, mark(slot, "call-"));
    note(`place-${hash(agent)}`, JSON.stringify(placeIn(slot)));
    renameSync(join(dir, slot, `pending-${pending}`), join(dir, slot, `bound-${hash(agent)}`));
    if (!has(slot, "exact")) add(slot, `agent-${id(agent)}`);
    const key = mark(slot, "helper-"), ran = textIn(slot, "ran");
    if (ran) note(ran, "", runs);
    if (key) note(`started-${key}`, JSON.stringify({ ...parsed(helperNote(`started-${key}`)), agent }), helpers);
    return true;
  };
  const lease = (key) => Math.max(0, ...list().filter((slot) => mark(slot, "helper-") === key && !runEnded(slot)).map(left));
  const quietHelper = ({ agent, parent, folder, run }) => agent && parent && list().some((slot) => mark(slot, "bound-") === parent) && statusIn(folder, run) === "running";
  return {
    take: transaction((project, toolUseId, { role: raw, caller, transcript, input, lead, helper, brief, agent, gone = [] } = {}) => {
      const role = raw === undefined ? undefined : String(raw).toLowerCase();
      mkdirSync(dir, { recursive: true });
      const halfMade = agent ? list().filter(slot => !has(slot, "ok")) : [];
      for (const slot of [...halfMade, ...reclaimable(list(), gone, lead)]) free(slot);
      const exact = caller !== undefined || role === "sage:lead";
      if (exact && (!valid(rawSession) || !valid(toolUseId) || (caller !== undefined && !valid(caller)))) return { refused: "identity" };
      const tu = valid(toolUseId) ? toolUseId : String(now);
      const call = callKey(tu, caller), owner = callerKey(caller);
      if (noted(`closed-${call}`) || (exact && caller !== undefined && stopped(caller))) return { refused: "ended" };
      const prior = ofSession().find(slot => mark(slot, "call-") === call);
      if (prior) return has(prior, "ok") && mark(prior, "project-") === project && mark(prior, "role-") === safe(role) && mark(prior, "caller-") === owner && (!(exact || mark(prior, "bound-") !== undefined) || mark(prior, "input-") === hash(input))
        ? { ok: true } : { refused: "identity" };
      const open = ofSession().filter(slot => mark(slot, "pending-") !== undefined && mark(slot, "caller-") === owner), noAgent = open.length ? stoppedCalls(transcript) : [];
      for (const slot of open) if (noAgent.includes(mark(slot, "tool-"))) free(slot);
      const sameName = slot => mark(slot, "task-") === lead.task && mark(slot, "role-") === "sage_lead";
      if (role === "sage:lead" && lead) {
        const mine = new Set(ofSession());
        const held = list().find(slot => sameName(slot) && mark(slot, "logbook-") === lead.logbook) ?? [...mine].find(sameName);
        if (held) return { refused: "task", elsewhere: !mine.has(held), run: mark(held, "logbook-") === lead.logbook ? mark(held, "run-") : undefined };
      }
      if (helper && (startOf(helper.key).agent || list().some((slot) => mark(slot, "helper-") === helper.key))) return { refused: "helper" };
      const ran = lead ? leadKey(lead) : brief?.ran;
      if (agent && ran && existsSync(join(runs, ran))) return { refused: "agent" };
      let mine;
      for (let k = 1; !mine; k++) {
        try { mkdirSync(join(dir, `slot-${k}`)); mine = `slot-${k}`; }
        catch (error) { if (error.code !== "EEXIST") throw error; }
      }
      try {
        const prompt = promptMark(input?.prompt), initial = [`project-${project}`, `session-${session}`, `tool-${id(tu)}`, `pending-${id(tu)}`, `call-${call}`, `caller-${owner}`, `scope-${scope}`, `input-${hash(input)}`, `prompt-${prompt}`];
        if (role) initial.push(`role-${safe(role)}`);
        if (role === "sage:lead" && lead) initial.push(`task-${lead.task}`, `logbook-${lead.logbook}`);
        if (role === "sage:lead" && lead?.named) initial.push("named");
        const run = role === "sage:lead" && lead ? lead.run : helper ? helper.run : brief === undefined ? briefRun(input?.prompt) : brief.run;
        if (run) initial.push(`run-${run}`);
        const task = role === "sage:lead" ? undefined : (helper ?? brief)?.task ?? (run && BRIEF_LINE.exec(String(input?.prompt ?? "").split("\n", 1)[0])?.[2]);
        if (task) initial.push(`task-${task}`);
        if (helper) initial.push(`helper-${helper.key}`);
        if (exact) initial.push("exact");
        if (caller !== undefined) initial.push(`parent-${hash(caller)}`);
        for (const m of initial) add(mine, m);
        const folder = (lead ?? helper ?? brief)?.folder;
        if (folder) writeFileSync(join(dir, mine, "folder"), folder);
        if (brief?.tip) writeFileSync(join(dir, mine, "tip"), brief.tip);
        if (ran) writeFileSync(join(dir, mine, "ran"), ran);
        if ((helper ?? brief)?.late) add(mine, "late");
        if (helper) note(`started-${helper.key}`, JSON.stringify({ ...helper, key: undefined, prompt, parent: hash(caller) }), helpers);
        if (helper) rmSync(join(helpers, `stopped-${helper.key}`), { force: true });
        add(mine, "ok");
        if (agent) bindTo(mine, agent);
        utimesSync(join(dir, mine), new Date(now), new Date(now));
        return { ok: true };
      } catch (error) {
        free(mine);
        return { refused: "mark", error: error?.message ?? String(error) };
      }
    }),
    bind: transaction((agent, role, brief) => {
      if (!valid(agent) || stopped(agent)) return;
      const own = ofSession().filter(slot => ownsAgent(slot, agent)), parents = own.map(slot => mark(slot, "parent-")).filter(Boolean);
      for (const slot of [...own, ...ofSession().filter(slot => parents.includes(mark(slot, "bound-")))]) utimesSync(join(dir, slot), new Date(now), new Date(now));
      if (own.length || noted(`binding-${hash(agent)}`)) return;
      const named = brief();
      if (!named) return;
      const [newest, ...others] = pendingFor(role).filter(slot => ownBrief(named, { run: mark(slot, "run-"), task: mark(slot, "task-"), prompt: mark(slot, "prompt-") })).sort((a, b) => left(b) - left(a));
      const twins = named.run ? [] : [...others.map(slot => mark(slot, "run-")), ...keysOf("started-").map(startOf).filter(start => start.prompt === named.prompt && !start.agent && `sage:${start.role}` === String(role).toLowerCase()).map(start => start.run)];
      return { ...named, tied: !!newest && twins.every(run => run === mark(newest, "run-")) && bindTo(newest, agent) };
    }, skipWhenBusy),
    result: transaction((tool, caller, response) => {
      if (!valid(tool) || (caller !== undefined && !valid(caller))) return;
      const slot = ofSession().find(slot => mark(slot, "call-") === callKey(tool, caller));
      if (!slot && noted(`closed-${callKey(tool, caller)}`) && valid(response?.agentId)) return void note(`ended-${hash(response.agentId)}`);
      if (!slot || !response || typeof response !== "object" || Array.isArray(response) || !valid(response.agentId) || !["completed", "async_launched"].includes(response.status)) return;
      const agent = response.agentId, bound = mark(slot, "bound-");
      const call = mark(slot, "call-"), binding = `binding-${hash(agent)}`;
      if (noted(binding) && readFileSync(join(events, binding), "utf8") !== call) return;
      if (bound !== undefined && bound !== hash(agent)) return;
      if (bound === undefined && (ofSession().some(other => other !== slot && ownsAgent(other, agent)) || !bindTo(slot, agent))) return;
      if (response.status === "completed") note(`ended-${hash(agent)}`);
      if (stopped(agent)) release(agent);
      else utimesSync(join(dir, slot), new Date(now), new Date(now));
    }),
    release: transaction(release, (holder, agent, report) => valid(agent) && note(hash(agent), JSON.stringify({ agent, report: report ?? null }), endsNoted)),
    refusedHandback: (agent, refuse) => {
      if (!valid(agent)) return false;
      const name = `handback-${hash(agent)}`, was = noted(name);
      if (refuse) note(name);
      else rmSync(join(events, name), { force: true });
      return was;
    },
    handback: (agent, saved) => {
      if (!valid(agent)) return undefined;
      const name = `handed-${hash(agent)}`;
      if (saved) return void note(name, JSON.stringify(saved));
      let text;
      try { text = readFileSync(join(events, name), "utf8"); } catch { return undefined; }
      rmSync(join(events, name), { force: true });
      const value = parsed(text);
      return typeof value?.message === "string" ? value : undefined;
    },
    drop: transaction((tool, caller) => {
      const slot = ofSession().find(slot => mark(slot, "call-") === callKey(tool, caller));
      if (slot && (has(slot, "exact") || mark(slot, "pending-") !== undefined)) {
        if (mark(slot, "helper-")) rmSync(join(helpers, `started-${mark(slot, "helper-")}`), { force: true });
        if (mark(slot, "bound-")) note(`ended-${mark(slot, "bound-")}`);
        free(slot);
      }
    }),
    unheard: (prefix) => keysOf("started-", prefix).filter((key) => !Array.isArray(parsed(helperNote(`stopped-${key}`))?.severities)).map(startOf),
    runStarts: () => ofSession().filter((slot) => mark(slot, "run-")).map((slot) => {
      const key = mark(slot, "helper-");
      return key ? startOf(key) : { agent: mark(slot, "agent-"), role: mark(slot, "role-")?.replace(/^sage_/, ""), run: mark(slot, "run-"), task: mark(slot, "task-"), prompt: mark(slot, "prompt-"), folder: textIn(slot, "folder") };
    }),
    helper: (key) => ({ owned: helperNote(`owned-${key}`) !== undefined, started: parsed(helperNote(`started-${key}`)), stopped: parsed(helperNote(`stopped-${key}`)) }),
    told: (key) => helperNote(`told-${key}`) !== undefined,
    tell: (key) => note(`told-${key}`, "", helpers),
    own: (key) => note(`owned-${key}`, "", helpers),
    lease,
    stopped,
    tied: (agent) => !!placeOf(agent),
    running: (prefix) => keysOf("started-", `${prefix}.`).filter((key) => helperNote(`stopped-${key}`) === undefined && (lease(key) > 0 || quietHelper(startOf(key)))).map((key) => key.slice(prefix.length + 1)).sort((a, b) => a.slice(1) - b.slice(1)),
    prune: transaction((leads, task) => {
      const ended = (slot) => mark(slot, "role-") === "sage_lead" && mark(slot, "task-") === task && leads.includes(leadKey({ logbook: mark(slot, "logbook-"), run: mark(slot, "run-") }));
      const gone = new Set(list().filter(ended).map((slot) => mark(slot, "bound-")).filter(Boolean));
      for (const slot of list()) {
        const key = mark(slot, "helper-");
        if (!ended(slot) && !gone.has(mark(slot, "parent-")) && !(key && mark(slot, "task-") === task && leads.some((lead) => key.startsWith(`${lead}.`)))) continue;
        if (mark(slot, "bound-")) note(`ended-${mark(slot, "bound-")}`, "", join(dir, "..", "slot-events", mark(slot, "scope-") ?? scope));
        free(slot);
      }
      for (const name of keysOf("")) if (leads.some((lead) => name.slice(name.indexOf("-") + 1).startsWith(`${lead}.`))) rmSync(join(helpers, name), { force: true });
    }),
    stops: (prefix) => keysOf("stopped-", prefix).map((key) => parsed(helperNote(`stopped-${key}`))),
    helperFor(agent) {
      const key = placeOf(agent)?.key, start = key && startOf(key);
      return start?.run ? start : undefined;
    },
    runOf(agent) {
      const { slot, run, task, folder, tip, late } = placeOf(agent) ?? {}, slots = ofSession().filter((slot) => has(slot, "ok"));
      return /^R[1-9]\d*$/.test(run ?? "") ? { run, task, folder, tip: /^[0-9a-f]{40}$/.test(tip ?? "") ? tip : "", late, shared: slots.some((other) => other !== slot && ofRun(other, { run, task }) && mark(other, "pending-") === undefined) } : undefined;
    },
    unnamedLead: (task) => ofSession().some(slot => mark(slot, "role-") === "sage_lead" && mark(slot, "task-") === task && !has(slot, "named")),
    stopLead: transaction((task) => {
      for (const slot of ofSession().filter(slot => mark(slot, "role-") === "sage_lead" && mark(slot, "task-") === task)) {
        const bound = mark(slot, "bound-");
        if (bound) note(`ended-${bound}`);
        free(slot);
      }
    }),
    leadOf(agent) {
      if (!valid(agent) || stopped(agent)) return undefined;
      const slot = ofSession().find(slot => has(slot, "ok") && mark(slot, "role-") === "sage_lead" && mark(slot, "bound-") === hash(agent));
      const lead = slot && { task: mark(slot, "task-"), logbook: mark(slot, "logbook-"), run: mark(slot, "run-"), folder: textIn(slot, "folder") };
      return lead && TASK.test(lead.task ?? "") && /^[0-9a-f]{64}$/.test(lead.logbook ?? "") && /^R[1-9]\d*$/.test(lead.run ?? "") ? lead : undefined;
    },
    reconcile: transaction((liveIds) => {
      const ids = liveIds.filter(valid);
      for (const slot of ofSession()) {
        if (mark(slot, "parent-") !== undefined) continue;
        const agent = mark(slot, "agent-");
        if (agent !== undefined && !ids.map(id).includes(agent)) free(slot);
      }
    }),
  };
}

const BEATS = ["PreToolUse", "PostToolUse", "UserPromptSubmit", "Stop"];
function beat(input, state, session) {
  if (!BEATS.includes(input.hook_event_name) || stateTool.error || core.error || typeof input.session_id !== "string" || typeof input.cwd !== "string") return;
  const file = join(stateDir(), "live", `${session}.json`), temp = `${file}.${randomUUID()}`, sageMode = state.sage === true;
  try {
    let last;
    try { last = JSON.parse(readFileSync(file, "utf8")); } catch { last = state.live; }
    const next = core.chiefBeat({ last, mode: { sageMode, autopilot: sageMode && state.autopilot === true }, now: Date.now(), project: input.cwd, native: input.session_id, provider: "claude", tool: stateTool, env: process.env, pid: process.ppid });
    if (next === last) return;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(temp, JSON.stringify(next), { flag: "wx" });
    renameSync(temp, file);
  } catch {} finally { rmSync(temp, { force: true }); }
}

function sessionsNote(input) {
  try { return stateTool.error || core.error ? "" : core.sessionsLine(stateTool.sessionsHere(input.cwd ?? process.cwd(), input.session_id, process.env)); } catch { return ""; }
}

const ENDS = ["prompt_input_exit", "logout", "other"];
function sessionEdge(input) {
  if (stateTool.error || core.error || typeof input.session_id !== "string" || typeof input.cwd !== "string") return;
  const edge = { project: input.cwd, native: input.session_id, pid: process.ppid, now: Date.now(), tool: stateTool, env: process.env };
  if (input.hook_event_name === "SessionEnd" && input.reason === "clear") core.clearNote(edge);
  else if (input.hook_event_name === "SessionEnd" && ENDS.includes(input.reason)) core.chiefEnd({ ...edge, reason: input.reason });
  else if (input.hook_event_name === "SessionStart" && input.source === "clear") {
    const chief = core.clearLink(edge);
    if (chief && core.readLiveRecord(stateTool.locate(input.cwd).dir, chief)?.sageMode === true) keepSageMode(input.session_id);
  }
  else if (input.hook_event_name === "SessionStart" && input.source === "resume") core.chiefResume(edge);
}
const EDGES = ["SessionStart", "SessionEnd"];
function keepSageMode(native) {
  const file = join(stateDir(), `${safe(native)}.json`), temp = `${file}.${randomUUID()}`;
  let state = {};
  try { state = JSON.parse(readFileSync(file, "utf8")); } catch {}
  if (!state || typeof state !== "object" || Array.isArray(state)) state = {};
  try {
    mkdirSync(stateDir(), { recursive: true });
    writeFileSync(temp, JSON.stringify({ ...state, sage: true }), { flag: "wx" });
    renameSync(temp, file);
  } catch {} finally { rmSync(temp, { force: true }); }
}

const stateDir = () => process.env.SAGE_HOOKS_STATE || join(process.env.SAGE_HOME || join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "sage"), ".hooks");

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url) && process.env.SAGE_HOOKS !== "off") {
  let input, state, said, doing = "read";
  try {
    input = JSON.parse(readFileSync(0, "utf8"));
    if (input?.hook_event_name === "PreToolUse") core.startDeadline?.("claude", Date.now() - process.uptime() * 1000);
    core.keepStartAnswers?.(join(stateDir(), "cache"));
    if (EDGES.includes(input?.hook_event_name)) {
      sessionEdge(input);
      process.exit(0);
    }
    if (input.hook_event_name === "UserPromptSubmit" && !agentEvent(input) && !modePolicy.error) {
      const { owner, text } = promptOf(input);
      if (owner && text.trim()) said = text;
    }
    const session = safe(input.session_id ?? "unknown");
    const file = join(stateDir(), `${session}.json`);
    let fd, text;
    try { fd = openSync(file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | (constants.O_NOFOLLOW ?? 0)); } catch (error) { if (error.code !== "ENOENT") throw error; }
    if (fd !== undefined) {
      try {
        const stat = fstatSync(fd);
        if (!stat.isFile() || stat.nlink !== 1) throw Error(`the hook state ${file} is not a regular file with one link`);
        if (stat.size > 1 << 20) throw Error(`the hook state ${file} is over 1 MB`);
        text = readFileSync(fd, "utf8");
        try { state = JSON.parse(text); } catch {}
      } finally {
        closeSync(fd);
      }
    }
    if (!state || typeof state !== "object" || Array.isArray(state)) state = text === undefined ? {} : { damaged: true };
    const keep = () => {
      mkdirSync(stateDir(), { recursive: true });
      const tmp = `${file}.${process.pid}`, save = () => writeFileSync(tmp, JSON.stringify(state), { flag: "wx" });
      try { save(); } catch (error) {
        if (error.code !== "EEXIST") throw error;
        const old = lstatSync(tmp);
        if (!old.isFile() || old.nlink !== 1 || (process.getuid && old.uid !== process.getuid())) throw Error(`${tmp} is not the hook's own temporary file`);
        rmSync(tmp);
        save();
      }
      renameSync(tmp, file);
    };
    const before = JSON.stringify(state);
    let output;
    if (said && (state.damaged || modePolicy.readModeFile(() => state).damaged)) {
      state = modeAfterDamage(input, state);
      keep();
      output = { systemMessage: modePolicy.MODE_DAMAGED, ...context(input.hook_event_name, modePolicy.MODE_DAMAGED_NOTE) };
    } else {
      doing = "save";
      output = handle(input, refusalState(input, state), slotsFor(join(stateDir(), "slots"), session, Date.now(), input.session_id ?? null));
      if (JSON.stringify(state) !== before) keep();
    }
    doing = undefined;
    const linked = await core.boardLinkStop?.(input, { budgetMs: BOARD_LINK_WAIT_MS });
    if (linked) output = { ...output, decision: "block", reason: [output?.reason, linked.reason].filter(Boolean).join("\n\n") };
    if (output) process.stdout.write(JSON.stringify(output));
    beat(input, state, session);
  } catch (e) {
    if (input?.hook_event_name === "PreToolUse") {
      const refused = state && !refusalState(input, state).sage && !OURS.test(input.agent_type ?? "") ? undefined : fault(input, e);
      if (refused) process.stdout.write(JSON.stringify(refused));
    } else if (input && ["SubagentStart", "SubagentStop", "PostToolUse", "PostToolUseFailure", "Stop"].includes(input.hook_event_name)) {
      process.stderr.write(`sage: agent slots could not be updated (${e?.message ?? e}); reserved capacity stays charged.\n`);
    } else if (said && (doing === "read" || (doing && modePolicy.switchOf(said)))) {
      const file = doing === "read" ? `${safe(input.session_id ?? "unknown")}.json` : undefined;
      process.stdout.write(JSON.stringify({ systemMessage: modePolicy.modeFault({ dir: stateDir(), file, message: said, what: doing }) }));
    }
  }
}
