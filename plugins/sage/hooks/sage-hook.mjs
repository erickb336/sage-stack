#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { chmodSync, closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, readlinkSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, unlinkSync, utimesSync, watch, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const stateTool = await import("../skills/sage/sage.mjs").catch((error) => ({ error }));
const core = await import("../core/index.mjs").catch((error) => ({ error }));
const modePolicy = await import("./mode-policy.mjs").catch((error) => ({ error }));
const filePolicy = await import("./file-policy.mjs").catch((error) => ({ error }));
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const commandReader = await import("./command-reader.mjs").catch((error) => ({ error }));
const spendReader = await import("./transcript-spend.mjs").catch((error) => ({ error }));
const TOOL = join(ROOT, "skills/sage/sage.mjs");
const BOARD = join(ROOT, "board/cli.mjs");
const FIRST_FORM = "gh api --hostname github.com -X POST repos/<owner>/<repo>/git/refs -f ref=refs/heads/main -f sha=<full commit id>";
const MOVE_FORM = "gh repo edit github.com/<owner>/<repo> --default-branch main";
const MOVE_NOTE = ` When the first push to a blank GitHub repository made a task's branch the default branch, the main session creates main with that form, then moves the default branch with ${MOVE_FORM}, as a command of its own that asks the user. An agent reports this to the chief.`;
const TO_MAIN = `work reaches main only through a pull request. Push the task's branch and open a pull request. (Only the first creation of main in a blank GitHub repository asks the user, from the main session, as a command of its own: ${FIRST_FORM}, for a commit with no parent that is already on GitHub. After it, the chief tries to turn on branch protection for that branch.)${MOVE_NOTE}`;
const commandPolicy = await import("./command-policy.mjs")
  .then((module) => ({ ...module,
    commands: module.createCommandPolicy({ prPattern: stateTool.PR ?? null }),
    pushes: module.createPushPolicy({ mainReason: TO_MAIN, moveNote: MOVE_NOTE }),
  }))
  .catch((error) => ({ error }));
const SP = String.raw`[^\S\r\n  ]`;
const FILE_TOOLS = /^(Edit|Write|MultiEdit|NotebookEdit)$/;
const AGENT_TOOLS = /^(Agent|Task)$/;
const HANDBACK = "SubagentHandback";
const LEAD_CHILDREN = new Set(["sage:implementer", "sage:code-reviewer", "sage:security-reviewer", "sage:ux-reviewer", "sage:qa"]);
const LEAD_HELPERS = 9;
const WAIT = join(ROOT, "hooks/wait.mjs");
const WAIT_MS = 9 * 60_000;
const CHANGED_NOTE = "A changed checkout is a finding of that run: a read-only agent may change no checkout, and the hook lets a command pass when it cannot tell where the command writes. The checkout's HEAD or git status differs from its state at the run's start. Another agent or the owner may have made the change: look with git -C <path> status and git -C <path> log -1, then add a finding to that run. This check does not see a new edit of a file that was already changed, an ignored file, a new file in a folder that git already shows as untracked, or a change that was undone before the stop.";
const GATES_WAIT_MS = 24 * 60 * 60_000;
const BOARD_LINK_WAIT_MS = 20_000;
const waitStep = (task) => `${nodeCommand(WAIT, task ?? "<T>")} in the project's folder, as a Bash command of its own with the timeout 600000`;
const slotStep = (runs, background) => `${nodeCommand(WAIT, ["--slot", ...runs].join(" "))} in the project's folder, as a Bash command of its own ${background ? "in the background (run_in_background true)" : "with the timeout 600000"}`;
const SHELL_TOOLS = /^(?:Bash|Monitor|PowerShell|mcp__terminal__.+)$/;
const BACKGROUND_TOOLS = /^(?:Bash|Monitor|PowerShell)$/;
const CHIEF = /(^|:)chief-of-staff$/;
const OURS = /^sage:/i;
const reservedName = (name) => /^(?:main|lead-t\d+)$/i.test(String(name ?? "").trim());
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

function handleEvent(input, state, slots) {
  const event = input.hook_event_name;
  const stoppedSessions = () => {
    try { return stateTool.stoppedSessions(realpathSync.native(input.cwd)); } catch { return []; }
  };
  if (modePolicy.error) state.autopilot = false;
  if (event === "PreToolUse" && SHELL_TOOLS.test(input.tool_name ?? "") && (commandReader.error || commandPolicy.error)) {
    return deny(event, "command-modules-missing", "the command modules could not load, so the hook refuses this command. Restore the complete plugin and try again.");
  }
  const main = !agentEvent(input);
  if (main && CHIEF.test(input.agent_type ?? "") && !(state.sage === false && state.off === "owner")) state.sage = true;
  if (main && !("start" in state)) {
    try { state.start = core.startsInSageMode(stateTool.storeDir(input.cwd ?? process.cwd())); } catch { state.start = false; }
    if (state.start === true && state.sage === undefined) state.sage = true;
  }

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
  if (event === "SubagentStop") {
    const briefed = ours && input.agent_id && briefOfTranscript(input.agent_transcript_path);
    if (briefed) try { slots.bindByBriefRun(input.agent_id, input.agent_type, briefed); } catch {}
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
  if (!main && ours && input.agent_id) slots.touch(input.agent_id, input.agent_type);
  if (event === "SubagentStart") return void (ours && slots.bind(input.agent_id, input.agent_type));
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
    const helper = slots.helperFor(input.agent_id), run = helper?.run ?? slots.runOf(input.agent_id)?.run, text = input.last_assistant_message;
    if (ours) keepRunText(input.cwd, "reports", run, text);
    if (input.agent_type === "sage:lead" && typeof text === "string" && core.missingFields(REPORT_FIELDS, text).length) return void keepSpend(input, undefined, run);
    const head = helper && headOf(helper.folder, helper.task);
    if (helper) try { keepActor(input, helper.folder, helper, head); } catch {}
    let changed = [];
    try { if (helper?.checkouts) changed = core.changedCheckouts(helper.checkouts); } catch {}
    const watch = changed.length ? { changed } : {};
    const review = !helper || REVIEWERS.includes(helper.role);
    const sha = review ? (helper?.tip && head === helper.tip ? head : "") : head || "";
    const release = (notKept) => slots.release(input.agent_id, helper && { ...(review ? core.readReport(text) : { result: core.readReport(text).result, severities: [] }), sha, ...watch, ...(notKept && { notKept }) }, helper?.key);
    let stop, problem = "";
    try {
      stop = !helper ? directStop(input, slots) : typeof text === "string" && (review || text.includes("Instruction {") || logbookOf(helper.folder).row(helper.run)?.status !== "running") && { ...helper, sha, record: review && !changed.length };
    } catch (error) { problem = `sage: the report of this ${input.agent_type} is not kept: ${error?.message ?? error}`; }
    if (stop) problem = stateTool.stopReport(stop.folder, { ...stop, text }, process.env, release);
    else release(problem);
    if (ours) keepSpend(input, helper?.folder, run);
    return problem ? { systemMessage: problem } : undefined;
  }
  if (["PostToolUse", "PostToolUseFailure"].includes(event) && AGENT_TOOLS.test(input.tool_name ?? "") && !main && (typeof input.agent_id !== "string" || !input.agent_id)) return undefined;
  if (event === "PostToolUse" && !main && BACKGROUND_TOOLS.test(input.tool_name ?? "")) try { slots.ownTask(input.agent_id, input.tool_response?.backgroundTaskId ?? input.tool_response?.taskId); } catch {}
  if (event === "PostToolUse" && input.tool_name === "Bash") try { stateTool.observePush(input.tool_input?.command, input.cwd); } catch {}
  if (event === "PostToolUse" && input.tool_name === "Bash" && input.agent_type === "sage:lead") return void leadWrote(input, slots);
  if (event === "PostToolUse" && input.tool_name === "Bash" && main) {
    chiefEnded(input, slots);
    const asked = state.sage && ASKED.exec(outText(input))?.[1];
    if (asked) state.asked = [...new Set([...(state.asked ?? []), asked])];
    const picked = pickupNote(input, state);
    return picked ? context(event, picked) : undefined;
  }
  if (event === "PostToolUse" && AGENT_TOOLS.test(input.tool_name ?? "")) return void slots.result(input.tool_use_id, main ? undefined : input.agent_id, input.tool_response);
  if (event === "PostToolUseFailure" && AGENT_TOOLS.test(input.tool_name ?? "")) return void slots.drop(input.tool_use_id, main ? undefined : input.agent_id);
  if (event === "PreToolUse" && main && input.tool_name === "AskUserQuestion" && state.sage && state.autopilot && !input.stop_hook_active && input.session_id && input.cwd) {
    let live;
    try { live = stateTool.hasLiveRun(realpathSync.native(input.cwd), input.session_id); } catch {}
    if (live) return deny(event, "question-card", "Use the text form for this question. A card holds your turn. A run of yours still needs this turn.");
  }
  if (event === "PreToolUse" && input.tool_name === "TaskStop") {
    const { task_id, shell_id } = input.tool_input ?? {}, id = task_id ?? shell_id;
    if (!main && input.agent_type === "sage:lead") return deny(event, "lead-task-stop", "a lead stops no task, also no shell task: only the main session stops one. Wait for the helper's stop, or ask the sage (SendMessage to main) to stop it.");
    if (!main && task_id !== undefined && shell_id !== undefined && task_id !== shell_id) return deny(event, "task-stop-ids", "TaskStop gives task_id and shell_id with different values. Give only task_id.");
    const name = agentName(id);
    if (!main && (/^(r\d+|lead-t\d+|main)$/.test(name) || slots.holds(id))) return deny(event, "agent-stops-agent", `an agent stops no agent: only the main session does, and ${id} is an agent. Stop only your own shell tasks; report to your lead or the sage what needs a stop.`);
    if (!main) return slots.ownsTask(input.agent_id, id) ? undefined : deny(event, "task-stop-not-own", `an agent stops only its own background task, so the stop of ${quoted(String(id ?? ""))} is refused: the hook saw no start of that task by this agent. Stop a task with the id from the result of your own Bash call with run_in_background true (its backgroundTaskId) or of your own Monitor call. A task of another agent or of the sage stays: report to your lead or the sage what needs a stop.`);
    if (!/^lead-t[1-9]\d*$/i.test(String(id ?? ""))) return void slots.release(id);
    const task = `T${String(id).slice("lead-t".length)}`;
    if (slots.unnamedLead(task)) return deny(event, "lead-unnamed", `the lead of ${task} started with no name field, so Claude Code knows it only by its agent id. Stop it with TaskStop and the agent id from its start's result.`);
    return void slots.stopLead(task);
  }
  if (event === "PreToolUse" && !main && (state.sage || ours) && input.tool_name === "SendMessage" && input.tool_input?.to !== "main") {
    return deny(event, "agent-message", "an agent sends a message only to main, because a message can wake a stopped agent. Start a fresh child with a full brief, or report to the sage.");
  }
  if (event === "PreToolUse" && main && state.sage && input.tool_name === "SendMessage" && slots.endedLead(input.tool_input?.to)) {
    return deny(event, "message-ended-lead", `${input.tool_input.to} has ended or holds no lead slot, so a message would wake it with no slot, and the hook would refuse its writes. End its lead run, record a new one (${stateCommand("run add <T> --role lead")}) and start a fresh lead with the note in its brief.`);
  }
  const checked = event === "PreToolUse" ? (main ? chiefProblem(input) : agentWriteProblem(input, slots)) : undefined;
  const done = event === "PreToolUse" && main && /\bsage\.mjs["']? run done (R[1-9]\d*)\b/.exec(input.tool_input?.command)?.[1];
  if (done) chiefStops(input, slots, (start) => start.run === done);
  const notChief = event === "PreToolUse" && main && !checked ? chiefIdProblem(input) : undefined;
  if (typeof notChief === "string") return deny(event, "chief-id", notChief);
  const filled = checked?.tool_input ?? notChief?.tool_input, why = typeof checked === "string" ? checked : undefined;
  if (filled) {
    FILLED.set(input, filled);
    input = { ...input, tool_input: filled };
  }
  if (why && main) return deny(event, "logbook-write-chief", `${why} Only sage.mjs changes the logbook: run the state tool's command for this change (node <path to skills/sage/sage.mjs> ...), as a command of its own. If no command does it, ask the user.`);
  if (why && input.agent_type === "sage:lead") return deny(event, "logbook-write-lead", `${why} A lead writes the logbook only with ${LEAD_FORM}. Report to the sage what else the logbook needs.`);
  if (why) return deny(event, "logbook-write-agent", `${why} Only the chief writes the logbook. An agent may run only ${READ_FORM}. Report what the logbook needs, and the chief records it.`);
  const board = event === "PreToolUse" ? boardProblem(input, main) : undefined;
  if (board) return deny(event, "board", board);
  const agent =(ours || (!main && state.sage)) && !CHIEF.test(input.agent_type ?? "");
  if (event === "PreToolUse" && agent && SHELL_TOOLS.test(input.tool_name ?? "")) {
    const ti = input.tool_input ?? {};
    const cwd = /^mcp__terminal__/.test(input.tool_name) && typeof ti.cwd === "string" ? ti.cwd : input.cwd ?? process.cwd();
    const commands = runFields(ti);
    if (state.sage) for (const command of commands) {
      const result = gitGate(event, command, state, cwd, false);
      if (result?.hookSpecificOutput?.permissionDecision === "deny") return result;
    }
    const problem = commands.map(command => agentProblem(command, cwd)).find(Boolean);
    if (problem) return deny(event, "agent-command", problem);
    const write = state.sage && ours ? readOnlyWrite(input.agent_type, commands, cwd) ?? helperRemoval(input, commands, cwd, slots) : undefined;
    if (write) return deny(event, "read-only-write", write);
  }
  const file = event === "PreToolUse" && agent && state.sage && ours && FILE_TOOLS.test(input.tool_name ?? "") ? readOnlyFile(input) : undefined;
  if (file) return deny(event, "read-only-file", file);
  const tool = input.tool_name ?? "";
  const ti = input.tool_input ?? {};
  const spawned = String(ti.subagent_type ?? "").toLowerCase();
  const spawnName = String(ti.name ?? "").trim() ? String(ti.name) : String(ti.description ?? "").trim().split(/\s+/)[0];
  if (event === "PreToolUse" && !main && (state.sage || ours) && AGENT_TOOLS.test(tool) && reservedName(spawnName)) {
    return deny(event, "reserved-name", 'an agent never names a spawn "main" or "lead-T<n>", because those names must reach only the main session and its leads. Give it another name.');
  }
  const spawnChecked = event === "PreToolUse" && AGENT_TOOLS.test(tool) && OURS.test(spawned) && (main ? state.sage : state.sage || ours);
  const queued = spawnChecked ? queueRefusal(input, ti, main) : undefined;
  if (queued) {
    if (main) state.queue = true;
    return deny(event, "agent-queue", queued);
  }
  let helperKey;
  const nestedSpawn = event === "PreToolUse" && !main && AGENT_TOOLS.test(tool) && (state.sage || ours || OURS.test(spawned));
  if (nestedSpawn) {
    if (input.agent_type !== "sage:lead") return deny(event, "spawn-not-lead", "only a lead may start an agent. Report to the sage.");
    if (typeof input.agent_id !== "string" || !input.agent_id) return deny(event, "spawn-identity", "the spawn has no valid caller identity, so its slot cannot be checked. Report to the sage.");
    const lead = slots.leadOf(input.agent_id);
    if (!lead) return deny(event, "spawn-no-slot", "this lead holds no bound lead slot, so it starts no agent. Report to the sage.");
    if (!LEAD_CHILDREN.has(spawned)) return deny(event, "spawn-role", "a lead starts only an implementer, code reviewer, security reviewer, UX reviewer or QA agent. Report to the sage.");
    const why = leadSpawnProblem(lead, spawned, spawnName, slots, ti.prompt);
    if (typeof why === "string") return deny(event, "spawn-refused", `${why} Report to the sage.`);
    if (why?.stopped) return deny(event, "spawn-stopped", why.stopped);
    helperKey = why?.helper && { ...why.helper, session: input.session_id, transcript: input.transcript_path };
  }
  const chiefAgent = !main && CHIEF.test(input.agent_type ?? "");
  if (event === "PreToolUse" && FILE_TOOLS.test(tool) && (state.sage || chiefAgent)) {
    if (filePolicy.error) return deny(event, "file-policy-missing", "the file policy cannot load, so this file change is refused. Reinstall or update the sage plugin.");
    if (filePolicy.chiefEditDenied({ sage: Boolean(state.sage) || chiefAgent, chief: main || chiefAgent }) && !chiefMemoryWrite(input)) {
      if (chiefAgent) return deny(event, "chief-agent-file", "you are a chief agent, so you do not change files yourself, in any mode. Give this change to a sage:implementer.");
      const why = filePaths(ti).map((path) => { try { return core.chiefFileProblem(path, input.cwd ?? process.cwd()); } catch { return "the sage core cannot load, so the hook refuses this file change of the chief. Reinstall or update the sage plugin."; } }).find(Boolean);
      if (why) return deny(event, "file-policy", why);
    }
  }
  if (event !== "PreToolUse" || (!state.sage && !nestedSpawn)) return undefined;
  let leadMark;
  if (main && AGENT_TOOLS.test(tool) && spawned === "sage:lead") {
    if (!/^lead-T\d+$/.test(spawnName)) return deny(event, "lead-name", 'the sage starts a lead only with the name lead-T<n> of its task: start the description with lead-T<n> and a space, for example "lead-T12 fix the form" (or give the name lead-T<n> when the Agent tool has a name field).');
    if (ti.run_in_background === false) return deny(event, "lead-foreground", "a lead always starts in the background: leave run_in_background out, or set it to true.");
    const task = spawnName.slice("lead-".length);
    let project, view;
    try {
      if (stateTool.error) throw stateTool.error;
      project = realpathSync.native(input.cwd);
      view = logbookOf(project);
    } catch (e) {
      return deny(event, "lead-logbook-unread", `the hook could not read the logbook for ${task} (${e?.message ?? e}), so it starts no lead. Fix the logbook, or tell the user.`);
    }
    const run = view.leadRun(task);
    if (!run) return deny(event, "lead-no-run", `${task} has no running lead run in the logbook of ${project}. Record it first, as a command of its own: ${stateCommand(`run add ${task} --role lead`)}. A lead starts only from a session opened in the project's folder or one of its worktrees, so that the lead's logbook is the one that the session uses (F-T284-7).`);
    leadMark = { task, logbook: digest(view.dir), run: run.id, folder: project, named: Boolean(String(ti.name ?? "").trim()) };
    slots.prune(view.endedLeadRuns().map((r) => digest(`${leadMark.logbook}:${r.id}`)), task);
  }
  if (AGENT_TOOLS.test(tool) && OURS.test(spawned)) {
    const missing = core.missingFields(BRIEF_FIELDS, ti.prompt);
    if (missing.length) return deny(event, "brief-fields", `the brief has no ${missing.join(", ")}. Every brief has all of ${BRIEF_FIELDS.join(", ")}, each at the start of a line that is not in a list or a code block. A tiny task may keep each field to one line.`);
    let project;
    try {
      if (stateTool.error) throw stateTool.error;
      project = input.cwd ? stateTool.projectName(input.cwd) : "other";
    } catch (e) {
      return deny(event, "state-tool-missing", `the state tool cannot load (${e?.message ?? e}), so sage starts no new agent: reinstall or update the sage plugin, and tell the user.`);
    }
    const r = slots.take(project, input.tool_use_id ?? (main && spawned !== "sage:lead" ? String(Date.now()) : undefined), { role: spawned, caller: main ? undefined : input.agent_id, input: ti, lead: leadMark, helper: helperKey, brief: main && spawned !== "sage:lead" ? briefMark(ti.prompt, spawned, input.cwd) : undefined, gone: stoppedSessions() });
    if (r.refused) {
      const helperWait = `Wait for one of your helpers to stop: run ${waitStep(main ? undefined : slots.leadOf(input.agent_id)?.task)}, then start this helper again.`;
      if (r.refused === "identity") return deny(event, "slot-identity", "the spawn has no valid, distinct caller and tool-use identity, so its slot cannot be checked. Report to the sage.");
      if (r.refused === "ended") return deny(event, "slot-ended", "this lead or spawn already ended, so it cannot start another agent. Report to the sage.");
      if (r.refused === "children") return deny(event, "slot-children", `this lead already has ${LEAD_HELPERS} children. ${helperWait}`);
      if (r.refused === "helper") return deny(event, "slot-helper", `${helperKey.run} already has its helper: one run is backed by one child (F-T284-9). Report to the sage.`);
      const fresh = () => `run each of these as a command of its own: ${stateCommand(`run done ${r.run ?? "<its lead run>"} --status failed --why "its session ended"`)}, then ${stateCommand(`run add ${leadMark.task} --role lead`)}, then start the lead again.`;
      const stop = () => slots.unnamedLead(leadMark.task) ? "by its agent id, from its start's result: it started with no name field, so a stop by its name is refused" : `by its agent id or by its name lead-${leadMark.task}`;
      if (r.refused === "task" && r.elsewhere) return deny(event, "slot-elsewhere", `a lead of ${leadMark.task} holds a slot in another session, for the lead run ${r.run ?? "of its start"} (F-T273-5), and a TaskStop in this session cannot stop it. If that session ended (a restart or a crash), the slot frees by itself after an hour with no event of that lead or its helpers: start this lead again then. To start a fresh lead now, ${fresh()}`);
      if (r.refused === "task") return deny(event, "slot-task", `a lead named lead-${leadMark.task} already holds a slot, in this session or for this logbook (F-T273-5, F-T273-16). Wait for it to end, or stop it with TaskStop (${stop()}), before you start a fresh lead.${r.run ? ` If its agent no longer runs (after a restart, TaskStop finds no task), ${fresh()}` : ""}`);
      return deny(event, "slot-mark", `the hook could not mark the agent's slot (${r.error}), so it refuses this spawn. Tell the user.`);
    }
    const [, run, task] = BRIEF_LINE.exec(String(ti.prompt ?? "").split("\n", 1)[0]) ?? [];
    keepRunText(input.cwd, "briefs", leadMark?.run ?? helperKey?.run ?? run, ti.prompt, leadMark?.task ?? helperKey?.task ?? task);
    if (main) try { core.setCommitIdentity(input.cwd, stateTool.storeDir(input.cwd)); } catch {}
  }
  if (SHELL_TOOLS.test(tool)) {
    const cwd = /^mcp__terminal__/.test(tool) && ti.cwd !== undefined ? ti.cwd : input.cwd ?? process.cwd();
    if (typeof cwd !== "string" || !cwd) return deny(event, "command-folder", "the command folder is not a path, so the hook cannot check this command.");
    if (main && [...new Set(commandFields(ti))].filter(command => firstUpload(command) || firstMove(command)).length > 1) {
      return deny(event, "first-upload-many", "the input names more than one first-upload command. Send one command so the user approves one destination.");
    }
    let answer;
    for (const command of new Set(runFields(ti))) {
      const result = gitGate(event, command, state, cwd, main, input.session_id ?? null);
      if (result?.hookSpecificOutput?.permissionDecision === "deny") return result;
      answer ??= result;
    }
    const chief = main ? runFields(ti).map((command) => { try { return core.chiefShellProblem(command, cwd); } catch { return "the sage core cannot load, so the hook refuses this shell command of the chief. Reinstall or update the sage plugin."; } }).find(Boolean) : undefined;
    if (chief) return deny(event, "chief-command", chief);
    return answer;
  }
  return undefined;
}

function pushProblem(command, cwd, extra) {
  if (commandPolicy.error) return "the command policy cannot load, so this push is refused.";
  return commandPolicy.pushes.pushProblem(command, cwd, extra);
}
const gitThen = (text, word) => new RegExp(`\\b${word}\\b`, "i").test(/\bgit\b([\s\S]*)/i.exec(text)?.[1] ?? "");
const pushText = (text) => gitThen(text, "push");
const bare = (text) => text.replace(/\\\n/g, "").replace(/['"\\]/g, "");

function firstUpload(command) {
  if (!/^[\w./= -]+$/.test(command)) return undefined;
  const words = command.trim().split(/ +/);
  if (words[0] !== "gh" || words[1] !== "api") return undefined;
  const f = {};
  for (let k = 2; k < words.length; k++) {
    const w = words[k];
    let key;
    let value;
    if (w === "--hostname") [key, value] = ["host", words[++k]];
    else if (w === "-X" || w === "--method") [key, value] = ["method", words[++k]];
    else if (w.startsWith("--method=")) [key, value] = ["method", w.slice(9)];
    else if (w === "-f") [, key, value] = /^(ref|sha)=(.*)$/.exec(words[++k] ?? "") ?? [];
    else if (!w.startsWith("-")) [key, value] = ["endpoint", w];
    if (!key || key in f || value === undefined) return undefined;
    f[key] = value;
  }
  const [, owner, repo] = /^repos\/((?!\.+\/)[\w.-]+)\/((?!\.+\/)[\w.-]+)\/git\/refs$/.exec(f.endpoint ?? "") ?? [];
  const [, branch] = /^refs\/heads\/(main|master)$/.exec(f.ref ?? "") ?? [];
  if (!repo || !branch || f.host !== "github.com" || f.method !== "POST" || !/^[0-9a-f]{40}$/.test(f.sha ?? "")) return undefined;
  return { owner, repo, branch, sha: f.sha };
}

function githubGet(path) {
  if (core.error) throw core.error;
  const what = `gh api ${path}`, timeout = core.readTime(core.GH_READ_MS, what);
  const env = { ...process.env, GH_HOST: undefined, GH_REPO: undefined, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1" };
  const r = spawnSync("gh", ["api", "--hostname", "github.com", "--include", path], { encoding: "utf8", timeout, killSignal: "SIGKILL", maxBuffer: 256 * 2 ** 20, stdio: ["ignore", "pipe", "ignore"], env });
  if (r.error) throw r.error.code === "ETIMEDOUT" ? core.timedOut(what, core.GH_READ_MS, timeout) : r.error;
  const status = /^HTTP\/\S+ (\d{3})/.exec(r.stdout)?.[1];
  if (!status) throw new Error("gh gave no HTTP status");
  const at = r.stdout.search(/\r?\n\r?\n/);
  return { status: Number(status), body: at < 0 ? "" : r.stdout.slice(at).trim() };
}

const quoted = (name) => `"${[...String(name).replace(/(?! )[\p{Cc}\p{Cf}\p{Z}"'`‘-‟＂]/gu, "")].slice(0, 60).join("")}"`;
const quotedWord = (word) => {
  const text = [...String(word).replace(/(?! )[\p{Cc}\p{Cf}\p{Z}"'`‘-‟＂]/gu, "")];
  return `"${text.length <= 160 ? text.join("") : `${text.slice(0, 60).join("")}…${text.slice(-90).join("")}`}"`;
};

function json({ status, body }) {
  if (status !== 200) return {};
  try {
    return JSON.parse(body);
  } catch {
    throw new Error("GitHub's answer was not JSON");
  }
}

const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

function firstCreation({ owner, repo, branch, sha }) {
  const where = `github.com/${owner}/${repo}`;
  const no = (why) => ({ decision: "deny", reason: `this command creates ${branch} on ${where}, and the hook asks the user only when GitHub shows that it is the first creation of ${branch} at one root commit: ${why}. ${TO_MAIN}` });
  try {
    const api = `repos/${owner}/${repo}/git`;
    const ref = githubGet(`${api}/ref/heads/${branch}`);
    if (ref.status !== 404) return no(`GitHub answered ${ref.status} for ${branch}, not 404 (no such branch)`);
    const commit = githubGet(`${api}/commits/${sha}`);
    const c = json(commit);
    if (c.sha !== sha || !/^[0-9a-f]{40}$/.test(c.tree?.sha ?? "")) return no(`GitHub has no commit ${sha} in ${owner}/${repo} (answer ${commit.status}). Push it on a task branch first`);
    if (!String(c.url).toLowerCase().startsWith(`https://api.github.com/repos/${owner}/${repo}/`.toLowerCase())) return no(`GitHub answered for another repository than ${owner}/${repo}, as for a renamed or moved repository. Use its current name`);
    if (!Array.isArray(c.parents)) return no(`GitHub's answer for commit ${sha} has no list of parents`);
    if (c.parents.length) return no(`commit ${sha} has a parent, so it is not one root commit`);
    const tree = c.tree.sha === EMPTY_TREE ? { status: 200, body: '{"tree":[]}' } : githubGet(`${api}/trees/${c.tree.sha}?recursive=1`);
    const t = json(tree);
    if (!Array.isArray(t.tree)) return no(`GitHub did not give the files of commit ${sha} (answer ${tree.status})`);
    const files = t.tree.filter((e) => e.type === "blob").length;
    const top = t.tree.map((e) => String(e.path)).filter((p) => !p.includes("/"));
    const more = top.length > 10 ? ` and ${t.truncated ? "more" : `${top.length - 10} more`}` : t.truncated ? " and more" : "";
    const names = top.length ? `; top level: ${top.slice(0, 10).map(quoted).join(", ")}${more}` : "";
    const count = files || t.truncated ? `${t.truncated ? "more than " : ""}${files} file${files === 1 && !t.truncated ? "" : "s"}` : "no files";
    return { decision: "ask", reason: `this is the first creation of ${branch} on ${where}: GitHub has no ${branch}, and commit ${sha} is one root commit with ${count}${names}. The user must approve it. After this, sage tries to turn on branch protection for ${branch} (GitHub offers it for public repos, and for private repos on paid plans).` };
  } catch (e) {
    return no(`the check on GitHub failed (${e.message})`);
  }
}

function firstMove(command) {
  const [, owner, repo, branch] = /^gh repo edit github\.com\/((?!\.+\/)[\w.-]+)\/((?!\.+\/)[\w.-]+) --default-branch (main|master)$/.exec(command.trim()) ?? [];
  return repo && { owner, repo, branch };
}
const MOVE_MOST = { commits: 20, branches: 5, pulls: 3 };
function moveCheck({ owner, repo, branch }) {
  const where = `github.com/${owner}/${repo}`;
  const no = (why) => ({ decision: "deny", reason: `this command moves the default branch of ${where} to ${branch}, and the hook asks the user only when GitHub shows that ${branch} is one root commit, that another branch is the default branch, and that the repository is nearly empty: ${why}.` });
  try {
    const about = json(githubGet(`repos/${owner}/${repo}`));
    if (typeof about.default_branch !== "string" || !about.default_branch) return no("GitHub gave no default branch");
    if (String(about.full_name).toLowerCase() !== `${owner}/${repo}`.toLowerCase()) return no(`GitHub answered for another repository than ${owner}/${repo}, as for a renamed or moved repository. Use its current name`);
    if (/^(?:main|master)$/i.test(about.default_branch)) return no(`the default branch is already ${quoted(about.default_branch)}`);
    const sha = json(githubGet(`repos/${owner}/${repo}/git/ref/heads/${branch}`)).object?.sha;
    if (!/^[0-9a-f]{40}$/.test(sha ?? "")) return no(`GitHub has no ${branch}. Create it first: ${FIRST_FORM}`);
    const { parents } = json(githubGet(`repos/${owner}/${repo}/git/commits/${sha}`));
    if (!Array.isArray(parents)) return no(`GitHub's answer for commit ${sha} has no list of parents`);
    if (parents.length) return no(`commit ${sha} has a parent, so ${branch} has history`);
    const count = {};
    for (const [name, path, most] of [
      [`commits on ${quoted(about.default_branch)}`, `commits?sha=${encodeURIComponent(about.default_branch)}&`, MOVE_MOST.commits],
      ["branches", "branches?", MOVE_MOST.branches],
      ["open pull requests", "pulls?state=open&", MOVE_MOST.pulls],
    ]) {
      const list = json(githubGet(`repos/${owner}/${repo}/${path}per_page=${most + 1}`));
      if (!Array.isArray(list)) return no(`GitHub gave no list of ${name}`);
      if (list.length > most) return no(`the repository has more than ${most} ${name}, so it has history`);
      count[name] = list.length;
    }
    const counts = Object.entries(count).map(([name, n]) => `${n} ${name}`).join(", ");
    return { decision: "ask", reason: `this moves the default branch of ${where} from ${quoted(about.default_branch)} to ${branch}: ${branch} is one root commit, ${sha}, and GitHub shows ${counts}. The user must approve it. After it, the task's branch can be pushed and can open a pull request into ${branch}.` };
  } catch (e) {
    return no(`the check on GitHub failed (${e.message})`);
  }
}

const READ_FORM = `node <path to skills/sage/sage.mjs> <${core.READ_LIST}> [--project <path>]`;
const PLAIN = /^[\w./=:@,+-]+(?:[ \t]+[\w./=:@,+-]+)*$/;
const fields = (v) => (typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(fields) : []);
const fold = (text) => text.normalize("NFKC").toLowerCase();
function rootsOf(strict) {
  let raw;
  try {
    raw = stateTool.sageRoot(process.env);
    const roots = [raw, core.sharedRoot(process.env)];
    roots.forEach(canonical);
    return roots;
  } catch (e) {
    if (strict) throw e;
    return raw ? [raw] : [];
  }
}
const from = (cwd, path) => (isAbsolute(path) ? path : `${isAbsolute(cwd) ? cwd : resolve(cwd)}/${path}`);
const filePaths = (ti) => { const paths = [ti.file_path, ti.notebook_path].filter((path) => path !== undefined); return paths.length ? paths : [""]; };
function underRoot(input) {
  const roots = [stateTool.sageRoot(process.env), core.sharedRoot(process.env)].map(canonical);
  for (const given of filePaths(input.tool_input ?? {})) {
    const path = canonical(from(input.cwd ?? process.cwd(), String(given)));
    const root = roots.find((r) => path === r || path.startsWith(r + sep));
    if (root) return `the sage root ${root} (${path})`;
  }
  return undefined;
}
function chiefMemoryWrite(input) {
  const path = input.tool_input?.file_path;
  if (!/^(?:Write|Edit|MultiEdit)$/.test(input.tool_name ?? "") || typeof path !== "string" || path.split(/[/\\]/).includes("..")) return false;
  try {
    const config = resolve(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"));
    const file = resolve(from(input.cwd ?? process.cwd(), path));
    const [projects, project, memory, name, ...rest] = file.slice(config.length + 1).split(sep);
    if (!file.startsWith(config + sep) || projects !== "projects" || memory !== "memory" || rest.length || !/^[^/\\]+\.md$/.test(name ?? "")) return false;
    const real = realpathSync.native(config), parts = ["projects", project, "memory"];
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
function chiefProblem(input) {
  if (FILE_TOOLS.test(input.tool_name ?? "")) {
    try {
      const at = underRoot(input);
      return at && `the chief never writes under ${at} with a file tool.`;
    } catch {
      return undefined;
    }
  }
  if (!SHELL_TOOLS.test(input.tool_name ?? "")) return undefined;
  const word = shellWrite(input.tool_input ?? {}, input.cwd ?? process.cwd());
  return word === undefined ? undefined : `the chief never writes, moves or removes a logbook file from the shell (${quotedWord(word)} is in the sage root or the shared root, or holds one).`;
}
const shellWrite = (ti, cwd) => runFields(ti).map((text) => core.logbookWrite(text, cwd, rootsOf(false))).find((word) => word !== undefined);
const TASK = /^T[1-9]\d*$/;
const TEAM = ["implementer", "code-reviewer", "security-reviewer", "ux-reviewer", "qa"];
const REVIEWERS = [...TEAM.slice(1), "evidence-review"];
const LEAD_READ_MAX = 4 * 1024 * 1024;
const digest = (text) => createHash("sha256").update(text).digest("hex");
const LEAD_FORM = "node <path to skills/sage/sage.mjs> and a command of a lead's list on its own task, as one plain command from Bash in the project's folder, with no --project and no SAGE_PROJECT, while its lead run runs";
const leadKey = (lead) => digest(`${lead.logbook}:${lead.run}`);
const helperOf = (lead, run) => `${leadKey(lead)}.${run}`;
const ownRun = (ctx, id) => /^R[1-9]\d*$/.test(id) && ctx.slots.helper(helperOf(ctx.lead, id)).owned;
function keepActor(input, folder, { role, task, run }, sha) {
  let outputs = [];
  if (role === "qa" && input.last_assistant_message?.includes("Instruction {")) {
    const records = transcriptRecords(input.agent_transcript_path, true);
    const commands = new Map(records.flatMap(record => recordParts(record)
      .filter(part => part.type === "tool_use" && part.name === "Bash").map(part => [part.id, { command: part.input?.command, started: Date.parse(record.timestamp) }])));
    outputs = records.flatMap(record => record.type !== "user" ? [] : recordParts(record)
      .filter(part => part.type === "tool_result" && !part.is_error && commands.has(part.tool_use_id))
      .map(part => ({ ...commands.get(part.tool_use_id), cwd: record.cwd, stdout: record.toolUseResult?.stdout })));
  }
  stateTool.keepRunActor(folder, { run, task, role, sha, actor: "claude/" + input.agent_id, outputs });
}

function directStop(input, slots) {
  const role = String(input.agent_type ?? "").replace(/^sage:/, ""), mark = slots.runOf(input.agent_id);
  if (!OURS.test(input.agent_type ?? "") || !mark || mark.shared || [input.cwd, input.last_assistant_message].some((v) => typeof v !== "string")) return;
  const folder = realpathSync.native(input.cwd), view = logbookOf(folder), run = view.row(mark.run);
  if (run?.role !== role) return;
  const head = headOf(folder, run.task);
  try { keepActor(input, folder, { run: run.id, task: run.task, role }, head); } catch {}
  if (run.status === "running" && !REVIEWERS.includes(role) && !input.last_assistant_message.includes("Instruction {")) return;
  const lead = view.leadRun(run.task);
  if (lead && slots.helper(helperOf({ logbook: digest(view.dir), run: lead.id }, mark.run)).owned) return;
  return { folder, task: run.task, run: run.id, role, sha: mark.tip === head ? head : "", record: true };
}
function headOf(folder, task) {
  try {
    const branch = logbookOf(folder).task(task)?.branch;
    return branch ? stateTool.branchTip(folder, branch) : "";
  } catch {
    return "";
  }
}
function leadSpawnProblem(lead, spawned, given, slots, prompt) {
  let view;
  try {
    view = logbookOf(lead.folder);
  } catch (e) {
    return `the hook could not read the logbook of this lead (${e?.message ?? e}), so it starts no agent.`;
  }
  if (digest(view.dir) !== lead.logbook) return "this lead's folder no longer gives its logbook, so it starts no agent.";
  if (view.leadRun(lead.task)?.id !== lead.run) return `${lead.task}'s lead run ${lead.run} no longer runs, so this lead starts no agent (F-T284-11).`;
  const task = view.task(lead.task), stopped = core.leadStopped(lead.task, task);
  if (stopped) return { stopped };
  const [, lineRun, lineTask] = BRIEF_LINE.exec(String(prompt ?? "").split("\n", 1)[0]) ?? [];
  if (lineTask && lineTask !== lead.task) return `the brief's first line names ${lineTask}, and this lead runs ${lead.task}: a lead helps only with its own task.`;
  if (lineRun && /^R[1-9]\d*$/.test(String(given ?? "")) && given !== lineRun) return `the helper's name ${given} and the brief's first line ${lineRun} name two runs: give both the same run id.`;
  const name = lineRun ?? given;
  if (!/^R[1-9]\d*$/.test(String(name ?? ""))) return `a lead names each helper by its run id (R<n>, the id that run add printed), and ${JSON.stringify(String(name ?? "").slice(0, 40))} is not one.`;
  const run = view.row(name), role = spawned.slice("sage:".length);
  if (run?.task !== lead.task || run.status !== "running" || run.role !== role || String(run.round) !== String(task.round)) {
    return `${name} is not a running ${role} run of ${lead.task} in its current round, so a child of that name cannot help with it (F-T284-9).`;
  }
  if (!ownRun({ lead, slots }, name)) return `${name} is not a run that this lead added: a lead helps only with its own runs, and the sage ends the others (F-T289-8, F-T289-16).`;
  let checkouts;
  try { if (core.roleEditDenied({ sage: true, role })) checkouts = core.checkoutMarks(lead.folder, task.branch); } catch {}
  return { helper: { key: helperOf(lead, name), folder: lead.folder, task: lead.task, role, run: name, tip: headOf(lead.folder, lead.task), checkouts } };
}
function leadEndProblem(request, view, ctx) {
  if (request.command !== "run done") return undefined;
  const run = view.row(request.run);
  if (!ownRun(ctx, run.id)) return `${run.id} is not a run that this lead added: the chief ends it (F-T289-8, F-T289-16).`;
  const key = helperOf(ctx.lead, run.id), look = () => ctx.slots.helper(key), heard = () => Array.isArray(look().stopped?.severities);
  if (heard() || (missedStop({ ...look().started, key }), heard())) return undefined;
  const { started, stopped } = look();
  const left = started && !stopped ? ctx.slots.lease(key) : 0;
  if (left > 0) return `${run.id}'s helper has not stopped, or its own transcript shows no finished report, and its slot holds its lease for about ${Math.ceil(left / 60_000)} more minute(s): wait for its stop, or ask your chief to end ${run.id} (F-T289-31).`;
  return ["failed", "blocked"].includes(request.status) ? undefined : `${run.id}'s helper gave no report, so ${run.id} ends only as failed or blocked (F-T289-3, F-T289-20).`;
}
const logbookOf = (cwd) => stateTool.logbookView(realpathSync.native(cwd), process.env, { max: LEAD_READ_MAX });
function leadWrote(input, slots) {
  try {
    const lead = slots.leadOf(input.agent_id), command = String(input.tool_input?.command ?? "").trim();
    const [node, path, cmd, sub, task, ...rest] = command.split(/[ \t]+/);
    if (!lead || !PLAIN.test(command) || node !== "node" || cmd !== "run" || sub !== "add" || task !== lead.task || typeof input.cwd !== "string") return;
    if (canonical(resolve(input.cwd, path)) !== canonical(TOOL)) return;
    const asked = (name) => rest.flatMap((w, k) => (w === `--${name}` ? [rest[k + 1]] : w.startsWith(`--${name}=`) ? [w.slice(name.length + 3)] : []));
    const out = String((typeof input.tool_response === "string" ? input.tool_response : input.tool_response?.stdout) ?? "").trim();
    const view = logbookOf(input.cwd);
    if (digest(view.dir) !== lead.logbook) return;
    const [, id, role] = /^(R[1-9]\d*) (?:running|is queued, place [1-9]\d*) · (\S+) on (T[1-9]\d*)(?: |$)/.exec(out) ?? [];
    const run = id && view.row(id), roles = asked("role");
    if (roles.length === 1 && roles[0] === role && run?.task === lead.task && run.role === role && TEAM.includes(role) && ["running", "queued"].includes(run.status)) slots.own(helperOf(lead, id));
  } catch {}
}
function leadProblem(input, cmd, pos, opt, slots) {
  const lead = slots?.leadOf(input.agent_id);
  if (!lead) return "this lead holds no bound lead slot with a task (the sage starts a lead in the background with the name lead-T<n>), so it writes nothing.";
  const own = lead.task;
  if (input.tool_name !== "Bash") return "a lead writes the logbook only from Bash, because the hook knows the folder of a Bash command.";
  if (opt.project !== undefined || process.env.SAGE_PROJECT !== undefined) return "a lead's write takes no --project and no SAGE_PROJECT: the state tool then finds the logbook from the command's folder, as the hook does.";
  if (typeof input.cwd !== "string" || !isAbsolute(input.cwd)) return "the event has no absolute folder, so the hook cannot find the logbook that this write changes.";
  const view = logbookOf(input.cwd);
  if (digest(view.dir) !== lead.logbook) return `this command's folder gives another logbook than the one of ${own}'s lead (F-T273-1). Run it in the project's folder or one of its worktrees.`;
  if (view.leadRun(own)?.id !== lead.run) return `${own}'s lead run ${lead.run} no longer runs, so this lead writes nothing (F-T273-4).`;
  const request = stateTool.leadRequest(cmd, pos, opt), why = stateTool.leadProblem(view, { id: lead.run, task: own }, request, input.cwd);
  if (why) return why;
  if (view.shared && (opt.chief !== undefined || (opt.lead !== undefined && opt.lead !== lead.run))) return `a lead writes as its own lead run ${lead.run}, which the hook adds: leave out --lead and --chief.`;
  return leadEndProblem(request, view, { lead, slots }) ?? (view.shared && opt.lead === undefined ? { fill: `--lead=${lead.run}` } : undefined);
}
const READ_WAY = `To run a read command of the state tool, run node <path to skills/sage/sage.mjs> with a read form (${core.READ_LIST}), with the path of the copy that this hook loads; to read the file, use cat <path> or git show <sha>:<path>.`;
function optionsOf(args) {
  const pos = [], opt = Object.create(null);
  let twice;
  for (let k = 0; k < args.length; k++) {
    const [name, ...value] = args[k].slice(2).split("=");
    if (!args[k].startsWith("--")) pos.push(args[k]);
    else [twice, opt[name]] = [twice ?? (Object.hasOwn(opt, name) ? name : undefined), value.length ? value.join("=") : args[++k]];
  }
  return { pos, opt, twice };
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
    const view = logbookOf(opt.project ?? env.SAGE_PROJECT ?? input.cwd), run = view.row(pos[1]), logbook = digest(view.dir);
    if (!run || run.status === "running") return;
    if (run.role === "lead") return void slots.prune([leadKey({ logbook, run: run.id })], run.task);
    if (!TEAM.includes(run.role)) return;
    const leads = [view.leadRun(run.task), ...view.endedLeadRuns().filter((r) => r.task === run.task)].filter(Boolean);
    slots.endHelpers(leads.map((lead) => helperOf({ logbook, run: lead.id }, run.id)));
  } catch {}
}
function reportProblem(input, text) {
  if (typeof text !== "string") return false;
  const missing = core.missingFields(REPORT_FIELDS, text);
  if (missing.length) return `sage: your report has no ${missing.join(", ")}. End with the report of the sage:report skill: ${REPORT_FIELDS.join(", ")}, each at the start of a line that is not in a list or a code block, with "none" where a field has nothing.${input.agent_type === "sage:lead" ? " A lead that waits for its own background work may end its turn again instead: the work's notice wakes it, and it keeps its lead slot until its report." : ""}`;
  const role = input.agent_type.slice("sage:".length).toLowerCase();
  return REVIEWERS.includes(role) && core.stopReason(text, input.cwd ?? process.cwd(), { who: "the hook", proof: TEAM.slice(1).includes(role) });
}
function keepSpend(input, folder = input.cwd, run) {
  if (stateTool.error || spendReader.error) return;
  try {
    const spend = typeof folder === "string" && run && spendReader.transcriptSpend(input.agent_transcript_path);
    if (spend) stateTool.keepSpend(realpathSync.native(folder), { run, spend });
  } catch {}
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
    if (now.pending.length) return [...now.pending.map((p) => `${p.id}${p.task ? ` (${p.task})` : ""} has the owner's answer "${p.answer}" from the board, at ${p.at}.`), `Run ${stateCommand("status")} now, as a command of its own: this hook applies the answer then, and tells you what it did.`].join("\n");
    if (gone.length) return `${gone.join(", ")} ${gone.length === 1 ? "has" : "have"} an answer now. Go on with your work.`;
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
    const line = (r) => [`${r.run} stopped`, r.role, !Array.isArray(r.severities) ? "no report" : sages.includes(r) ? "a report that the hook cannot read" : r.result || "no RESULT", ...(r.severities?.length ? [`findings ${r.severities.join(",")}`] : []), `sha ${r.sha ? r.sha.slice(0, 7) : "none"}`, ...(r.changed?.length ? [`changed ${r.changed.join(", ")}`] : []), ...[r.notKept ?? view.due(r.run)].filter(Boolean)].join(" · ");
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
      const verdict = (r) => ((v) => (v ? `verdict ${v.kind}, cycle ${v.cycle}${fixed(r)}` : "no verdict yet"))(view.verdicts(task).find((v) => v.run === r.run));
      list.forEach((r) => slots.tell(`${key}.${r.run}.recorded`));
      return list.length ? [...list.map((r) => `${line(r)} · recorded: ${keys(r)} · ${verdict(r)}`), "The state tool recorded each of these runs from its report: its end, its findings and its verdict. Do not record them again."] : [];
    };
    if (stopped.length) return [...recorded(), ...stopped.map(line), "End each of these runs (run done), with its findings and its verdict, then go on.", ...(stopped.some((r) => r.changed?.length) ? [CHANGED_NOTE] : []), ...once()].join("\n");
    if (!live.length) return [...recorded(), `No helper of ${lead.id} runs.`, ...told(sages, "The sage ends each of these runs, whose reports the hook cannot read: do not end them. Name each one in FINDINGS of your report as a gap, and end blocked.")].join("\n");
    if (Date.now() - started >= ms) return [`${live.join(", ")} still run${live.length === 1 ? "s" : ""} after ${Math.round(ms / 60_000)} minutes: run this command again.`, ...recorded(), ...once()].join("\n");
    await new Promise((done) => {
      let watcher;
      const end = () => { watcher?.close(); clearTimeout(timer); done(); };
      const timer = setTimeout(end, Math.min(5_000, Math.max(0, ms - (Date.now() - started))));
      try { watcher = watch(join(dir, "helpers"), end); } catch {}
    });
  }
}
function agentWriteProblem(input, slots) {
  const file = FILE_TOOLS.test(input.tool_name ?? "");
  if (!file && !SHELL_TOOLS.test(input.tool_name ?? "")) return undefined;
  try {
    return agentCheck(input, file, slots);
  } catch (e) {
    return `the hook could not check this agent's ${file ? "file change" : "command"} (${e?.message ?? e}), so it refuses it.`;
  }
}
function agentCheck(input, file, slots) {
  const ti = input.tool_input ?? {};
  const roots = rootsOf(true);
  if (file) {
    const at = underRoot(input);
    return at && `an agent never writes under ${at}.`;
  }
  if (ti.dangerouslyDisableSandbox) return "an agent never runs a command outside the sandbox (dangerouslyDisableSandbox).";
  const cwd = input.cwd ?? process.cwd();
  const texts = runFields(ti);
  for (const text of texts) {
    let runs;
    try {
      runs = core.stateToolRun(text, cwd);
    } catch (e) {
      if (/sage\.mjs/i.test(bare(text))) return `${core.unreadable(e, "the state tool")} ${READ_WAY}`;
      continue;
    }
    for (const run of runs) {
      if (canonical(from(run.dir ?? cwd, run.script)) !== canonical(TOOL)) return `an agent runs only the copy of the state tool that this hook loads, and ${quoted(run.script)} is not that copy. ${READ_WAY}`;
      const [cmd, ...args] = run.args, { pos, opt, twice } = optionsOf(args);
      if (stateTool.readsOnly(run.args)) continue;
      if (input.agent_type !== "sage:lead") return `"${[cmd, ...pos.slice(0, 1)].join(" ")}" writes the logbook, or is not a read command of the state tool.`;
      const command = String(ti.command ?? "").trim(), [node, path = ""] = command.split(/[ \t]+/);
      const plain = texts.length === 1 && runs.length === 1 && PLAIN.test(command) && node === "node" && /(?:^|\/)skills\/sage\/sage\.mjs$/.test(path) && !path.split("/").includes("..");
      if (!plain || canonical(resolve(cwd, path)) !== canonical(TOOL)) return `a lead runs a write of the state tool only as one plain command, with nothing before or after it, and only the copy that this hook loads. ${READ_WAY}`;
      const why = twice ? `--${twice} is given twice (T275).` : leadProblem(input, cmd, pos, opt, slots);
      return why?.fill ? { tool_input: { ...ti, command: `${command} ${why.fill}` } } : why;
    }
  }
  const word = texts.map((t) => core.logbookWrite(t, cwd, roots)).find((w) => w !== undefined);
  return word === undefined ? undefined : `an agent never writes, moves or removes a logbook file from the shell: ${quotedWord(word)} is in the sage root or the shared root, or holds one.`;
}
function boardProblem(input, chief) {
  const tool = input.tool_name ?? "", ti = input.tool_input ?? {}, home = process.env.HOME || homedir();
  if (core.error) return /sage-board/i.test(fields(ti).join("\n")) ? `the board config rule (T229) could not load (${core.error?.message ?? core.error}), so a call that names the board config is refused.` : undefined;
  let cwd = typeof input.cwd === "string" && input.cwd ? input.cwd : process.cwd();
  if (/^(?:Read|Write|Edit|MultiEdit|NotebookEdit)$/.test(tool)) {
    const path = [ti.file_path, ti.notebook_path].find((p) => typeof p === "string" && p);
    return path ? core.boardPathProblem(path, cwd, { home }) : undefined;
  }
  if (tool === "Grep" || tool === "Glob") return core.boardPathProblem(typeof ti.path === "string" && ti.path ? ti.path : ".", cwd, { home, search: true });
  if (!SHELL_TOOLS.test(tool)) return undefined;
  const terminal = /^mcp__terminal__/.test(tool) && typeof ti.cwd === "string" && ti.cwd ? ti.cwd : undefined;
  if (terminal) cwd = from(cwd, terminal.replace(/^~(?=\/|$)/, home));
  const uncertain = terminal !== undefined && /[$`~]/.test(terminal.replace(/^~(?=\/|$)/, ""));
  for (const text of runFields(terminal ? { ...ti, cwd: undefined } : ti)) {
    const why = core.boardCommandProblem(text, cwd, { home, uncertain, chief });
    if (why) return why;
  }
  return undefined;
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

function commandFields(ti) {
  return fields(Array.isArray(ti.command) ? { ...ti, command: ti.command.join(" ") } : ti);
}

const runFields = (ti) => commandFields({ ...ti, description: undefined });

function gitGate(event, command, state, cwd, main, session) {
  const first = main ? firstUpload(command) : undefined;
  if (first) {
    const { decision, reason } = firstCreation(first);
    return decision === "deny" ? deny(event, "first-upload", reason) : decide(event, decision, reason);
  }
  const move = main ? firstMove(command) : undefined;
  if (move) {
    const { decision, reason } = moveCheck(move);
    return decision === "deny" ? deny(event, "default-branch-move", reason) : decide(event, decision, reason);
  }
  const owner = session === undefined ? undefined : (dir, branch) => stateTool.branchBar(realpathSync.native(dir), branch, session);
  const identity = (dir) => core.commitIdentity(stateTool.storeDir(dir)), stable = (dir) => core.stableOn(stateTool.storeDir(dir));
  const push = pushProblem(command, cwd, { owner, identity, stable });
  if (push) return deny(event, "push", push);
  const merge = mergeRun(command, cwd);
  if (!merge) return undefined;
  if (merge.problem) return deny(event, "merge-form", merge.problem);
  if (!main) return deny(event, "agent-merge", "an agent never merges. Report the pull request as ready.");
  if (!state.autopilot) return deny(event, "autopilot-off", 'autopilot is off, so the user merges. Report the pull request as ready. The user turns it on with the message "autopilot on", alone.');
  if (stateTool.error) return deny(event, "merge-check-error", `the merge check refuses: it could not run (${stateTool.error?.message ?? stateTool.error}), so it refuses every merge. Tell the user.`);
  let verdict;
  try {
    if (stateTool.error) throw stateTool.error;
    verdict = stateTool.mergeAnswer(merge.sha, process.env, { pr: merge.pr, project: realpathSync.native(cwd), session });
  } catch (e) {
    verdict = { reason: `it could not run (${e?.message ?? e}), so it refuses every merge. Tell the user.` };
  }
  return verdict?.ok === true ? undefined : deny(event, "merge-check", `the merge check refuses: ${verdict?.reason}`);
}

const PLUGIN_HOMES = [{ programs: ["claude", "claude-code"], folder: ".claude", setting: "CLAUDE_CONFIG_DIR" }, { programs: ["codex"], folder: ".codex", setting: "CODEX_HOME" }];
export function agentProblem(command, cwd, path = process.env.PATH ?? "") {
  const rules = { pluginHomes: PLUGIN_HOMES };
  try {
    programsRun(command, cwd, path);
  } catch (e) {
    if (/\bgh(?:\.exe)?\b/i.test(bare(command))) return `${core.unreadable(e, "gh")} An agent runs gh reads, and of the writes only gh pr create, comment and edit.`;
    return core.agentCommandProblem(command, cwd, path, rules);
  }
  const gh = core.ghRuns(command, cwd, path).find((run) => !core.agentGh(run));
  if (gh) return core.agentGhWhy(gh);
  return core.agentCommandProblem(command, cwd, path, rules);
}

function readOnlyRole(agentType) {
  const role = String(agentType).replace(/^sage:/i, "").toLowerCase();
  try { return { role, denied: core.roleEditDenied({ sage: true, role }), known: true }; } catch { return { role, denied: true }; }
}
const scratchOf = (role, cwd) => core.readOnlyScratch?.(role, () => stateTool.pagesRoot(realpathSync.native(cwd), process.env));
export function readOnlyWrite(agentType, commands, cwd) {
  const { role, denied, known } = readOnlyRole(agentType);
  if (!denied) return undefined;
  let place = { readOnly: true };
  try { if (known && role !== "lead") place = core.readOnlyPlace(rootsOf(true), process.env, { claude: process.env.CLAUDE_CONFIG_DIR, codex: process.env.CODEX_HOME }); } catch {}
  const scratch = scratchOf(role, cwd);
  for (const command of commands) {
    let write;
    try { write = core.commandWritePart(command, cwd, scratch, place); } catch { write = { part: command }; }
    if (write === undefined) continue;
    try { return core.readOnlyShell(role, write); } catch { return `in sage mode, the ${role} agent changes no files, also not from the shell, and the sage core cannot load, so the hook refuses this command. Reinstall or update the sage plugin.`; }
  }
  return undefined;
}
function helperRemoval(input, commands, cwd, slots) {
  const { role } = readOnlyRole(input.agent_type);
  let run;
  try { run = slots.runOf(input.agent_id)?.run; } catch {}
  try { return core.helperRemovalProblem(role, commands, cwd, run); } catch { return `in sage mode, the ${role} agent removes a folder tree only in its own run's scratch folder, and the sage core cannot load, so the hook refuses this command. Reinstall or update the sage plugin.`; }
}
export function readOnlyFile(input) {
  const { role, denied } = readOnlyRole(input.agent_type);
  if (!denied) return undefined;
  const ti = input.tool_input ?? {}, cwd = input.cwd ?? process.cwd(), paths = [ti.file_path, ti.notebook_path].filter((p) => p !== undefined);
  try { return core.readOnlyFile(role, input.tool_name, paths, cwd, scratchOf(role, cwd)); } catch { return `in sage mode, the ${role} agent changes no project files, and the sage core cannot load, so the hook refuses this ${input.tool_name}. Reinstall or update the sage plugin.`; }
}

export function programsRun(command, cwd, path = process.env.PATH ?? "", options) {
  if (commandReader.error) throw commandReader.error;
  return commandReader.programsRun(command, cwd, path, options);
}

export function mergeRun(command, cwd = process.cwd()) {
  if (commandPolicy.error) return { problem: "the command policy cannot load, so the merge is refused." };
  return sharedCommands.mergeRun(command, cwd);
}
const mentionsMerge = (text) => commandPolicy.error || commandPolicy.mentionsMerge(text);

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
    `sage: sage mode is on. You are the user's chief of staff until the user sends the message "sage mode off", alone.`,
    `${spaceNote(tool)}The state tool: ${nodeCommand(tool, "<command> --project <path>")}. Each shell call starts fresh, so write this full command every time; do not keep it in a variable. Load these skills now: ${skills.join(", ")}.`,
    `The sage plugin's folder: ${folder}. A reference path in these instructions and in the sage skill, such as \`core/references/<name>.md\` or \`skills/sage/references/<name>.md\`, is in that folder: read the file there when its trigger holds.`,
    m[2].trim(),
  ].join("\n\n");
}

const context = (event, text) => ({ hookSpecificOutput: { hookEventName: event, additionalContext: text } });
const safe = (raw) => String(raw ?? "").replace(/[^\w.-]/g, "_").slice(0, 128);
const agentName = (raw) => String(raw ?? "").normalize("NFKC").replace(/\p{Cf}/gu, "").trim().toLowerCase();

const decide = (event, decision, reason) => ({ hookSpecificOutput: { hookEventName: event, permissionDecision: decision, permissionDecisionReason: `sage: ${String(reason).replace(/\p{Cc}/gu, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)}` } });
const RULES = new WeakMap();
const deny = (event, rule, reason) => {
  const out = decide(event, "deny", reason);
  RULES.set(out, rule);
  return out;
};
function keepRefusal(input, out, slots) {
  try {
    const helper = slots.helperFor(input.agent_id), lead = !helper && slots.leadOf(input.agent_id), mine = helper || lead || undefined;
    const role = helper ? helper.role : lead ? "lead" : agentEvent(input) ? String(input.agent_type ?? "").replace(OURS, "") : "main";
    stateTool.keepRefusal(realpathSync.native(mine?.folder ?? input.cwd), { provider: "claude", event: input.hook_event_name, tool: input.tool_name, rule: RULES.get(out), role: /^[a-z][a-z-]{0,31}$/.test(role) ? role : "", task: mine?.task, run: mine?.run });
  } catch {}
}

const BRIEF_LINE = /^Run (R[1-9]\d{0,8}) · task (T[1-9]\d*)(?![\w/])/;
function briefMark(prompt, role, cwd) {
  const [, run, task] = BRIEF_LINE.exec(String(prompt ?? "").split("\n", 1)[0]) ?? [];
  if (!run) return { run: undefined };
  try {
    const folder = realpathSync.native(cwd), row = logbookOf(folder).row(run);
    if (row && row.task !== task) return { run: undefined };
    const reviews = row && row.role === role.replace(/^sage:/, "") && REVIEWERS.includes(row.role) && row.status === "running";
    return { run, tip: reviews ? headOf(folder, row.task) : "" };
  } catch {
    return { run };
  }
}
const briefRun = (prompt) => BRIEF_LINE.exec(String(prompt ?? "").split("\n", 1)[0])?.[1];
function transcriptRecords(path, fromEnd) {
  if (typeof path !== "string" || !isAbsolute(path) || !path.endsWith(".jsonl")) return [];
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
    const stat = fstatSync(fd), length = Math.min(stat.size, fromEnd ? 1 << 20 : 1 << 16);
    if (!stat.isFile()) return [];
    const chunk = Buffer.alloc(length), lines = chunk.subarray(0, readSync(fd, chunk, 0, length, fromEnd ? stat.size - length : 0)).toString("utf8").split("\n");
    if (fromEnd && length < stat.size) lines.shift();
    return (fromEnd ? lines.reverse() : lines.slice(0, 1)).flatMap((line) => { try { return [JSON.parse(line)]; } catch { return []; } });
  } catch {
    return [];
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
const recordParts = (record) => Array.isArray(record?.message?.content) ? record.message.content : [];
function briefOfTranscript(path) {
  const first = transcriptRecords(path, false)[0], content = first?.message?.content;
  const [, run, task] = BRIEF_LINE.exec(String((typeof content === "string" ? content : recordParts(first).find((part) => part?.type === "text")?.text) ?? "").split("\n", 1)[0]) ?? [];
  return run && { run, task };
}
function handbackStands(path, id) {
  const failed = new Set();
  let later = false;
  for (const record of transcriptRecords(path, true)) {
    const parts = recordParts(record);
    for (const part of parts) if (part?.type === "tool_result" && part.is_error) failed.add(part.tool_use_id);
    if (parts.some((part) => part?.type === "tool_use" && part.id === id)) return !later && !failed.has(id);
    later ||= record?.type === "assistant";
  }
  return true;
}
function endedText(path, agent) {
  const [last, before] = transcriptRecords(path, true).filter((r) => ["user", "assistant"].includes(r?.type));
  if (last?.agentId !== agent) return undefined;
  if (last.message?.stop_reason === "end_turn") return recordParts(last).map((part) => part?.text ?? "").join("\n").trim();
  const handed = recordParts(last).find((part) => part?.type === "tool_result" && !part.is_error);
  return recordParts(before).find((part) => part?.name === HANDBACK && part.id === handed?.tool_use_id)?.input?.message;
}
function missedStop(helper, dir = stateDir()) {
  const { session, transcript, agent, role, folder, run, task, key } = helper;
  if (![session, transcript, agent].every((v) => typeof v === "string")) return;
  const path = `${transcript.replace(/(?:\/subagents\/agent-[^/]+)?\.jsonl$/, "")}/subagents/agent-${agent}.jsonl`, brief = briefOfTranscript(path);
  const text = brief?.run === run && brief.task === task ? endedText(path, agent) : undefined;
  if (typeof text !== "string") return;
  const slots = { ...slotsFor(join(dir, "slots"), safe(session), Date.now(), session), helperFor: () => (key ? helper : undefined) };
  try { handleEvent({ hook_event_name: "SubagentStop", session_id: session, cwd: folder, agent_id: agent, agent_type: `sage:${role}`, agent_transcript_path: path, stop_hook_active: false, last_assistant_message: text }, {}, slots); } catch {}
}
const chiefStops = (input, slots, ended) => slots.runStarts().filter(ended).forEach((start) => missedStop({ session: input.session_id, transcript: input.transcript_path, folder: input.cwd, ...start }));
const spawnRuns = new WeakMap();
const spawnRun = (input, ti, given) => {
  if (!spawnRuns.has(input)) spawnRuns.set(input, briefRun(ti.prompt) ?? (/^R[1-9]\d*$/.test(given) ? given : pendingSpawn(input, ti, given)));
  return spawnRuns.get(input);
};
function pendingSpawn(input, ti, given) {
  const role = String(ti.subagent_type ?? "").toLowerCase().replace(/^sage:/, "");
  const tasks = role === "lead" ? [/^lead-(T[1-9]\d*)$/.exec(given)?.[1]] : [...new Set(`${given} ${ti.description ?? ""} ${String(ti.prompt ?? "").split("\n", 1)[0]}`.match(/\bT[1-9]\d*\b/g))];
  return tasks.length === 1 && tasks[0] && !stateTool.error ? stateTool.pendingRun(realpathSync.native(input.cwd), tasks[0], role) : undefined;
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

export function slotsFor(dir, session, now = Date.now(), rawSession = session, leadRuns = liveLeadRun) {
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
  const reclaimable = (slots, gone) => {
    const goneScopes = new Set(gone.filter(native => native !== rawSession).map(hash));
    const age = slot => has(slot, "possible-launch") || mark(slot, "agent-") !== undefined || mark(slot, "bound-") !== undefined ? STALE.agent : STALE.pending;
    const stale = new Set(slots.filter(slot => now - statSync(join(dir, slot)).mtimeMs > age(slot)));
    const parents = new Set(slots.filter(slot => !stale.has(slot)).map(slot => mark(slot, "parent-")).filter(Boolean));
    const running = slot => {
      if (!inSession(slot) || mark(slot, "role-") !== "sage_lead" || !has(slot, "ok") || stopped(mark(slot, "bound-") ?? "", true)) return false;
      try { return leadRuns(readFileSync(join(dir, slot, "folder"), "utf8"), mark(slot, "task-"), mark(slot, "run-")); }
      catch { return false; }
    };
    return slots.filter(slot => (goneScopes.size && goneScopes.has(mark(slot, "scope-")))
      || (stale.has(slot) && !parents.has(mark(slot, "bound-")) && !running(slot)));
  };
  const matching = (slot, role) => !role || !mark(slot, "role-") || mark(slot, "role-") === safe(String(role).toLowerCase());
  const pendingFor = role => ofSession().filter(slot => {
    if (!has(slot, "ok") || mark(slot, "pending-") === undefined || !matching(slot, role)) return false;
    const saved = marks(slot), prefixes = ["project-", "session-", "tool-", "pending-"];
    if (saved.length === 5 && saved.includes("ok") && prefixes.every(prefix => saved.filter(name => name.startsWith(prefix) && name.length > prefix.length).length === 1)
      && mark(slot, "tool-") === mark(slot, "pending-")) {
      add(slot, `call-legacy-${randomUUID()}`);
    }
    return true;
  });
  const observationOf = agent => {
    const name = `observed-${hash(agent)}`;
    if (!noted(name)) return;
    const value = JSON.parse(readFileSync(join(events, name), "utf8"));
    if (!value || !Array.isArray(value.calls) || !value.calls.every(call => typeof call === "string") || typeof value.legacyOnly !== "boolean") throw Error("the agent observation cannot be read");
    return value;
  };
  const observe = (agent, role) => {
    const prior = observationOf(agent);
    if (prior) return prior;
    const pending = pendingFor(role);
    const value = { calls: pending.map(slot => mark(slot, "call-")).filter(Boolean), legacyOnly: pending.every(slot => !has(slot, "exact")) };
    note(`observed-${hash(agent)}`, JSON.stringify(value));
    return value;
  };
  const ownsAgent = (slot, agent) => has(slot, "exact") || mark(slot, "bound-") !== undefined ? mark(slot, "bound-") === hash(agent) : mark(slot, "agent-") === id(agent);
  const release = (agent, report, helper) => {
    if (!valid(agent)) return;
    note(`ended-${hash(agent)}`);
    const own = ofSession().filter((slot) => ownsAgent(slot, agent));
    for (const key of new Set([helper, ...own.map((slot) => mark(slot, "helper-"))])) {
      if (key && (report || helperNote(`stopped-${key}`) === undefined)) note(`stopped-${key}`, JSON.stringify({ ...parsed(helperNote(`started-${key}`)), ...report }), helpers);
    }
    own.forEach(free);
  };
  const renew = (slots) => {
    const parents = new Set(slots.map(slot => mark(slot, "parent-")).filter(Boolean));
    for (const slot of [...slots, ...ofSession().filter(slot => parents.has(mark(slot, "bound-")))]) utimesSync(join(dir, slot), new Date(now), new Date(now));
  };
  const bindTo = (slot, agent) => {
    const pending = mark(slot, "pending-");
    if (!pending) return false;
    note(`binding-${hash(agent)}`, mark(slot, "call-"));
    renameSync(join(dir, slot, `pending-${pending}`), join(dir, slot, `bound-${hash(agent)}`));
    if (mark(slot, "role-") === "sage_lead") note(`lead-${hash(agentName(agent))}`);
    if (!has(slot, "exact")) add(slot, `agent-${id(agent)}`);
    add(slot, `folded-${hash(agentName(agent))}`);
    const key = mark(slot, "helper-");
    if (key) note(`started-${key}`, JSON.stringify({ ...parsed(helperNote(`started-${key}`)), agent }), helpers);
    return true;
  };
  const lease = (key) => Math.max(0, ...list().filter((slot) => mark(slot, "helper-") === key).map((slot) => STALE.agent - (now - statSync(join(dir, slot)).mtimeMs)));
  const touch = (agent, role) => {
    if (!valid(agent) || stopped(agent)) return;
    const own = ofSession().filter(slot => ownsAgent(slot, agent));
    if (own.length) return renew(own);
    if (noted(`binding-${hash(agent)}`)) return;
    const observation = observe(agent, role);
    const candidates = pendingFor(role).filter(slot => observation.calls.includes(mark(slot, "call-")));
    if (observation.legacyOnly && !candidates.some(slot => has(slot, "possible-launch"))) return;
    for (const slot of candidates) add(slot, "possible-launch");
    renew(candidates);
  };
  return {
    take: transaction((project, toolUseId, { role: raw, caller, input, lead, helper, brief, gone = [] } = {}) => {
      const role = raw === undefined ? undefined : String(raw).toLowerCase();
      mkdirSync(dir, { recursive: true });
      for (const slot of reclaimable(list(), gone)) free(slot);
      const exact = caller !== undefined || role === "sage:lead";
      if (exact && (!valid(rawSession) || !valid(toolUseId) || (caller !== undefined && !valid(caller)))) return { refused: "identity" };
      const tu = valid(toolUseId) ? toolUseId : String(now);
      const call = callKey(tu, caller), owner = callerKey(caller);
      if (noted(`closed-${call}`) || (exact && caller !== undefined && stopped(caller))) return { refused: "ended" };
      const prior = ofSession().find(slot => mark(slot, "call-") === call);
      if (prior) return has(prior, "ok") && mark(prior, "project-") === project && mark(prior, "role-") === safe(role) && mark(prior, "caller-") === owner && (!(exact || mark(prior, "bound-") !== undefined) || mark(prior, "input-") === hash(input))
        ? { ok: true } : { refused: "identity" };
      const sameName = slot => mark(slot, "task-") === lead.task && mark(slot, "role-") === "sage_lead";
      if (role === "sage:lead" && lead) {
        const mine = new Set(ofSession());
        const held = list().find(slot => sameName(slot) && mark(slot, "logbook-") === lead.logbook) ?? [...mine].find(sameName);
        if (held) return { refused: "task", elsewhere: !mine.has(held), run: mark(held, "logbook-") === lead.logbook ? mark(held, "run-") : undefined };
      }
      if (helper && helperNote(`started-${helper.key}`) !== undefined) return { refused: "helper" };
      let mine;
      for (let k = 1; !mine; k++) {
        try { mkdirSync(join(dir, `slot-${k}`)); mine = `slot-${k}`; }
        catch (error) { if (error.code !== "EEXIST") throw error; }
      }
      try {
        const initial = [`project-${project}`, `session-${session}`, `tool-${id(tu)}`, `pending-${id(tu)}`, `call-${call}`, `caller-${owner}`, `scope-${scope}`, `input-${hash(input)}`];
        if (role) initial.push(`role-${safe(role)}`);
        if (role === "sage:lead" && lead) initial.push(`task-${lead.task}`, `logbook-${lead.logbook}`);
        if (role === "sage:lead" && lead?.named) initial.push("named");
        const run = role === "sage:lead" && lead ? lead.run : helper ? helper.run : brief === undefined ? briefRun(input?.prompt) : brief.run;
        if (run) initial.push(`run-${run}`);
        const task = role === "sage:lead" ? undefined : helper ? helper.task : run && BRIEF_LINE.exec(String(input?.prompt ?? "").split("\n", 1)[0])?.[2];
        if (task) initial.push(`task-${task}`);
        if (helper) initial.push(`helper-${helper.key}`);
        if (exact) initial.push("exact");
        if (caller !== undefined) initial.push(`parent-${hash(caller)}`);
        for (const m of initial) add(mine, m);
        if (role === "sage:lead" && lead?.folder) writeFileSync(join(dir, mine, "folder"), lead.folder);
        if (brief?.tip) writeFileSync(join(dir, mine, "tip"), brief.tip);
        const others = list().filter(slot => slot !== mine);
        if (caller !== undefined && others.filter(slot => (mark(slot, "scope-") ?? scope) === scope && (mark(slot, "caller-") ?? owner) === owner).length >= LEAD_HELPERS) { free(mine); return { refused: "children" }; }
        add(mine, "ok");
        if (helper) note(`started-${helper.key}`, JSON.stringify({ ...helper, key: undefined }), helpers);
        utimesSync(join(dir, mine), new Date(now), new Date(now));
        return { ok: true };
      } catch (error) {
        free(mine);
        return { refused: "mark", error: error?.message ?? String(error) };
      }
    }),
    bind: transaction((agent, role) => {
      if (!valid(agent) || stopped(agent) || ofSession().some(slot => ownsAgent(slot, agent)) || noted(`binding-${hash(agent)}`) || noted(`started-${hash(agent)}`)) return;
      const observation = observe(agent, role);
      note(`started-${hash(agent)}`);
      touch(agent, role);
      const pending = pendingFor(role).filter(slot => observation.calls.includes(mark(slot, "call-")));
      if (!observation.legacyOnly) return void (observation.calls.length === 1 && pending.length === 1 && mark(pending[0], "helper-") && bindTo(pending[0], agent));
      if (pending.some(slot => has(slot, "exact"))) return;
      const slot = pending[0];
      if (slot) renameSync(join(dir, slot, `pending-${mark(slot, "pending-")}`), join(dir, slot, `agent-${id(agent)}`));
    }),
    result: transaction((tool, caller, response) => {
      if (!valid(tool) || (caller !== undefined && !valid(caller))) return;
      const slot = ofSession().find(slot => mark(slot, "call-") === callKey(tool, caller));
      if (!slot && noted(`closed-${callKey(tool, caller)}`) && valid(response?.agentId)) return void note(`ended-${hash(response.agentId)}`);
      if (!slot || (!has(slot, "exact") && mark(slot, "agent-") !== undefined && mark(slot, "bound-") === undefined)) return;
      add(slot, "possible-launch");
      if (!response || typeof response !== "object" || Array.isArray(response) || !valid(response.agentId) || !["completed", "async_launched"].includes(response.status)) return;
      const agent = response.agentId, bound = mark(slot, "bound-");
      const call = mark(slot, "call-"), binding = `binding-${hash(agent)}`;
      if (noted(binding) && readFileSync(join(events, binding), "utf8") !== call) return;
      const observation = observationOf(agent);
      if (observation && !observation.calls.includes(call)) return;
      if (bound !== undefined && bound !== hash(agent)) return;
      if (bound === undefined && (ofSession().some(other => other !== slot && ownsAgent(other, agent)) || !bindTo(slot, agent))) return;
      if (response.status === "completed") note(`ended-${hash(agent)}`);
      if (stopped(agent)) release(agent);
      else utimesSync(join(dir, slot), new Date(now), new Date(now));
    }),
    release: transaction(release, (holder, agent, report) => valid(agent) && note(hash(agent), JSON.stringify({ agent, report: report ?? null }), endsNoted)),
    bindByBriefRun: transaction((agent, role, { run, task }) => {
      if (!valid(agent) || !run || stopped(agent) || ofSession().some(slot => ownsAgent(slot, agent)) || noted(`binding-${hash(agent)}`)) return;
      const calls = observationOf(agent)?.calls ?? [];
      const mine = pendingFor(role).filter(slot => calls.includes(mark(slot, "call-")) && mark(slot, "run-") === run && mark(slot, "task-") === task);
      if (mine.length === 1) bindTo(mine[0], agent);
    }),
    ownTask: (agent, task) => void (valid(agent) && valid(task) && note(`task-${hash([agent, task])}`)),
    ownsTask: (agent, task) => valid(agent) && valid(task) && noted(`task-${hash([agent, task])}`),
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
      const slot = ofSession().find(slot => mark(slot, "call-") === callKey(tool, caller))
        ?? (caller === undefined ? ofSession().find(slot => !has(slot, "exact") && mark(slot, "pending-") === id(tool)) : undefined);
      if (slot && (has(slot, "exact") || (mark(slot, "pending-") !== undefined && !has(slot, "possible-launch")))) {
        if (mark(slot, "helper-")) rmSync(join(helpers, `started-${mark(slot, "helper-")}`), { force: true });
        if (mark(slot, "bound-")) note(`ended-${mark(slot, "bound-")}`);
        free(slot);
      }
    }),
    touch: transaction(touch, skipWhenBusy),
    unheard: (prefix) => keysOf("started-", prefix).filter((key) => !Array.isArray(parsed(helperNote(`stopped-${key}`))?.severities)).map(startOf),
    runStarts: () => ofSession().filter((slot) => mark(slot, "run-")).map((slot) => {
      const key = mark(slot, "helper-");
      return key ? startOf(key) : { agent: mark(slot, "agent-"), role: mark(slot, "role-")?.replace(/^sage_/, ""), run: mark(slot, "run-"), task: mark(slot, "task-") };
    }),
    helper: (key) => ({ owned: helperNote(`owned-${key}`) !== undefined, started: parsed(helperNote(`started-${key}`)), stopped: parsed(helperNote(`stopped-${key}`)) }),
    told: (key) => helperNote(`told-${key}`) !== undefined,
    tell: (key) => note(`told-${key}`, "", helpers),
    own: (key) => note(`owned-${key}`, "", helpers),
    lease,
    running: (prefix) => keysOf("started-", `${prefix}.`).filter((key) => helperNote(`stopped-${key}`) === undefined && lease(key) > 0).map((key) => key.slice(prefix.length + 1)).sort((a, b) => a.slice(1) - b.slice(1)),
    endHelpers: transaction((keys) => {
      for (const key of keys) {
        const started = helperNote(`started-${key}`);
        if (started !== undefined && helperNote(`stopped-${key}`) === undefined) note(`stopped-${key}`, JSON.stringify(parsed(started)), helpers);
      }
    }),
    endedLead: (to) => {
      const name = agentName(to), live = (slot) => mark(slot, "role-") === "sage_lead" && has(slot, "ok") && !stopped(mark(slot, "bound-") ?? "", true);
      if (/^lead-t[1-9]\d*$/.test(name)) return !ofSession().some((slot) => live(slot) && mark(slot, "task-") === `T${name.slice("lead-t".length)}`);
      return Boolean(name) && noted(`lead-${hash(name)}`) && !ofSession().some((slot) => live(slot) && mark(slot, "folded-") === hash(name));
    },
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
      const slot = valid(agent) && ofSession().find((slot) => ownsAgent(slot, agent) && mark(slot, "helper-"));
      return slot ? { key: mark(slot, "helper-"), ...parsed(helperNote(`started-${mark(slot, "helper-")}`)) } : undefined;
    },
    runOf(agent) {
      const slots = ofSession().filter((slot) => has(slot, "ok"));
      const slot = valid(agent) && !stopped(agent) && slots.find((slot) => ownsAgent(slot, agent));
      const run = slot && mark(slot, "run-");
      let tip = "";
      try { tip = readFileSync(join(dir, slot, "tip"), "utf8"); } catch {}
      return /^R[1-9]\d*$/.test(run ?? "") ? { run, tip: /^[0-9a-f]{40}$/.test(tip) ? tip : "", shared: slots.some((other) => other !== slot && mark(other, "run-") === run) } : undefined;
    },
    holds: (agent) => {
      const name = valid(agent) && agentName(agent);
      return Boolean(name) && ofSession().some((slot) => ownsAgent(slot, agent) || mark(slot, "folded-") === hash(name) || mark(slot, "agent-")?.toLowerCase() === id(name));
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
      let folder;
      try { folder = slot && readFileSync(join(dir, slot, "folder"), "utf8"); } catch {}
      const lead = slot && { task: mark(slot, "task-"), logbook: mark(slot, "logbook-"), run: mark(slot, "run-"), folder };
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

function liveLeadRun(folder, task, run) {
  try { return logbookOf(folder).leadRun(task)?.id === run; } catch { return false; }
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
  let input;
  try {
    input = JSON.parse(readFileSync(0, "utf8"));
    if (input?.hook_event_name === "PreToolUse") core.startDeadline?.("claude", Date.now() - process.uptime() * 1000);
    core.keepStartAnswers?.(join(stateDir(), "cache"));
    if (EDGES.includes(input?.hook_event_name)) {
      sessionEdge(input);
      process.exit(0);
    }
    const session = safe(input.session_id ?? "unknown");
    const file = join(stateDir(), `${session}.json`);
    let state = {}, fd;
    try { fd = openSync(file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | (constants.O_NOFOLLOW ?? 0)); } catch (error) { if (error.code !== "ENOENT") throw error; }
    if (fd !== undefined) {
      try {
        const stat = fstatSync(fd);
        if (!stat.isFile() || stat.nlink !== 1) throw Error(`the hook state ${file} is not a regular file with one link`);
        if (stat.size > 1 << 20) throw Error(`the hook state ${file} is over 1 MB`);
        const text = readFileSync(fd, "utf8");
        try { state = JSON.parse(text); } catch {}
      } finally {
        closeSync(fd);
      }
    }
    if (!state || typeof state !== "object" || Array.isArray(state)) state = {};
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
    let output = handle(input, state, slotsFor(join(stateDir(), "slots"), session, Date.now(), input.session_id ?? null));
    if (JSON.stringify(state) !== before) keep();
    const linked = await core.boardLinkStop?.(input, { budgetMs: BOARD_LINK_WAIT_MS });
    if (linked) output = { ...output, decision: "block", reason: [output?.reason, linked.reason].filter(Boolean).join("\n\n") };
    if (output) process.stdout.write(JSON.stringify(output));
    beat(input, state, session);
  } catch (e) {
    let commands;
    try { commands = commandFields(input?.tool_input ?? {}); } catch {}
    const tools = (re) => re.test(input?.tool_name ?? "");
    const agentWrite = agentEvent(input) && (tools(FILE_TOOLS) || tools(SHELL_TOOLS));
    const chiefFile = !agentEvent(input) && CHIEF.test(input?.agent_type ?? "") && tools(FILE_TOOLS);
    let chiefWrite;
    try {
      chiefWrite = tools(SHELL_TOOLS) && shellWrite(input.tool_input ?? {}, input.cwd ?? process.cwd()) !== undefined;
    } catch {
      chiefWrite = tools(SHELL_TOOLS);
    }
    if (input?.hook_event_name === "PreToolUse" && ((!commands && tools(SHELL_TOOLS)) || commands?.some(command => mentionsMerge(command) || pushText(command)) || agentWrite || chiefFile || chiefWrite || tools(AGENT_TOOLS) || (agentEvent(input) && tools(/^SendMessage$/)))) {
      process.stdout.write(JSON.stringify(deny("PreToolUse", "hook-error", `the hook could not check this command (${e?.message ?? e}), so it refuses it. Tell the user.`)));
    } else if (input && ["SubagentStart", "SubagentStop", "PostToolUse", "PostToolUseFailure", "Stop"].includes(input.hook_event_name)) {
      process.stderr.write(`sage: agent slots could not be updated (${e?.message ?? e}); reserved capacity stays charged.\n`);
    }
  }
}
