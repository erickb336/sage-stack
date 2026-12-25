#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { accessSync, constants, existsSync, linkSync, mkdirSync, readdirSync, realpathSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CAPACITY_PHRASE, commitIdentity, createCommandPolicy, faultRule, hardRule, hardText, PR, programName, programsRun, programWord, toolCommands, readModeFile, readTime, ROLE_LOGBOOK, setCommitIdentity, sharedRoot, stableOn, stateToolRun } from "../core/index.mjs";
import { modeFile, readMode, tool } from "../skills/sage/sage.mjs";
import { briefProject, markFile, privateDirectory, readState } from "./hook-state.mjs";
import { patchTargets } from "../runtime/patch-targets.mjs";
import { agentPathOf, sageName, sessionMeta, TASK_NAME } from "./report-gate.mjs";
import { modeDirectory } from "./sage-codex-hook.mjs";
import { autopilotSwitch, capacityOwner, capacityRefusal, dispatchBinding, NEW_ON, readRecord, RECORD_RANGE, RECORD_VERSION } from "./owner-record.mjs";
import { ASK_INSTALL } from "./entries.mjs";
import { mergeCommand, permitFile, permitFolder } from "../skills/sage/merge.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const policy = createCommandPolicy({ prPattern: PR });

const UNREADABLE = "sage: the hook could not read this tool call, so it refuses it. Codex may have changed its hook input: update the sage plugin, or tell the user.";
const OWNER_MERGE = "in Codex, only sage's merge command merges, on autopilot, as the chief's instructions say. Without autopilot, the owner merges the pull request in GitHub";
const CHILD_LOGBOOK = `sage: ${ROLE_LOGBOOK}`;
const V1_REFUSED = "in sage mode, no thread uses multi-agent v1's send_input, because Codex can deliver it to the main thread as the user's typed message. sage sends with multi-agent v2.";

const SAGE_TOOL = /^mcp__sage__(.+)$/;
const SPAWN = /(?:spawn|resume)_agent$/;
const SEND_INPUT = /^(?:(?:multi_agent_v1)?send_input|(?!mcp__).*(?:send_message|followup_task))$/;
const V1_SEND = /^(?:multi_agent_v1)?send_input$/;
const uuidOf = (value) => {
  const id = value.trim().toLowerCase().replace(/^urn:uuid:/, "").replace(/^\{(.*)\}$/, "$1").replaceAll("-", "");
  return /^[0-9a-f]{32}$/.test(id) ? id : null;
};
function sendsToRoot(target, session) {
  if (typeof target !== "string") return true;
  const id = uuidOf(target);
  if (id || target.trim() === session) return target.trim() === session || id === uuidOf(session);
  return `/${target.trim()}`.replace(/\/+/g, "/").replace(/(.)\/$/, "$1") === "/root";
}

export const callerRefusal = (caller, name, argv) => (caller.role === "child" && name !== "report_compare" && !(argv && tool.readsOnly(argv)) ? CHILD_LOGBOOK : undefined);

const text = (value) => typeof value === "string" && value.length > 0 && value.length <= 4096;
const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

export { readMode };

export function taskRole(name) {
  const task = TASK_NAME.exec(name);
  return task ? task[1].replaceAll("_", "-") : null;
}

const ROOT_THREAD = { child: false };
export function threadOf(f) {
  let meta;
  if (f.transcript !== null) try { meta = sessionMeta(f.transcript); } catch {}
  if (!meta) return f.child ? { child: true } : f.transcript !== null ? { child: true, unread: true } : ROOT_THREAD;
  const source = record(meta.source) ? meta.source.subagent ?? meta.source.internal : undefined;
  if (source === undefined && !f.child && meta.id === f.session) return ROOT_THREAD;
  if (source === undefined ? f.child : record(source) && record(source.thread_spawn)) return { child: true, parts: agentPathOf(meta) };
  const name = typeof source === "string" ? source : record(source) ? (typeof source.other === "string" ? source.other : Object.keys(source)[0]) : undefined;
  return { child: true, ...(/^[a-z][\w-]{0,39}$/i.test(name ?? "") ? { codex: name.replaceAll("_", " ") } : {}) };
}

const underSage = (t) => (t.codex ? true : t.parts?.some(sageName));

const isLead = (name) => taskRole(name) === "lead";
const taskParts = (name) => /_t(\d+)(?:_r(\d+))?$/.exec(name).slice(1);
const leadOf = (name) => {
  const [task, run] = taskParts(name);
  return { task: `T${task}`, ...(run ? { run: `R${run}` } : {}) };
};
const recordsAsLead = (t) => t.parts?.length === 2 && t.parts[0] === "root" && isLead(t.parts[1]);
function callerOf(t, cwd) {
  if (!t.child) return { role: "chief" };
  return recordsAsLead(t) ? { role: "lead", ...leadOf(t.parts[1]), project: real(tool.projectRoot(cwd)) } : { role: "child" };
}
const QUEUE_WAIT = "Codex has no wake for a waiting thread: after a run ends, call spawn_agent again with the same task name. The gate names the run's place again, or lets it start. A chief's hook names the admission at the chief's next turn.";
function startRefusal(name, { cwd, session }, chief, env) {
  if (typeof name !== "string" || !sageName(name)) return undefined;
  try {
    const project = briefProject(cwd, session, name, env), run = /_r([1-9]\d*)$/.exec(name)?.[1], queued = run && tool.queueProblem(project, `R${run}`, env);
    if (queued) return deny("agent-queue", `sage: ${queued}${/ is queued, /.test(queued) ? ` ${QUEUE_WAIT}` : ""}`);
    if (isLead(name)) {
      const lead = leadOf(name), running = tool.logbookView(project, env).leadRun(lead.task);
      if (!running || (lead.run && running.id !== lead.run)) return deny("lead-no-run", `sage: ${lead.task} has no running lead run${lead.run ? ` ${lead.run}` : ""}. Record it first with the sage tool run_add (task ${lead.task}, role lead), then spawn the lead with that run's id in its task name.`);
    }
    if (chief) setCommitIdentity(project, tool.storeDir(project, env));
  } catch (error) { process.stderr.write(`sage: the gate could not check this start (${error?.message ?? error}). The agent starts.\n`); }
  return undefined;
}

const sageRoot = (env) => dirname(dirname(modeDirectory(env)));
const logbookRoots = (env) => { try { return [sageRoot(env), sharedRoot(env)]; } catch { return []; } };
const real = (file) => { try { return realpathSync.native(file); } catch { return undefined; } };
async function toolArgv(name, input) {
  try {
    const { TOOLS, argvFor } = await import(pathToFileURL(join(ROOT, "mcp/tools.mjs")).href);
    return Object.hasOwn(TOOLS, name) ? argvFor(name, input) : undefined;
  } catch { return undefined; }
}
const proofFile = (env, id) => join(modeDirectory(env), "proofs", `${createHash("sha256").update(id).digest("hex")}.json`);
const comparisonHash = input => createHash("sha256").update(JSON.stringify([input?.project, input?.task, input?.run, input?.sha256])).digest("hex");
const configHash = input => createHash("sha256").update(JSON.stringify([input?.project, Object.entries(input?.settings ?? {}).sort()])).digest("hex");
const LIMIT_REQUEST = `a shell command does not raise the agent limit. The owner sends one direct message, for example “${CAPACITY_PHRASE} 12”, and the chief calls the config tool with that number`;

const markOf = (request, env) => { try { return readState(markFile(modeDirectory(env), request.session)); } catch { return undefined; } };
export function verifyCapacity(request, env) {
  try { return capacityOwner(readRecord(request.transcript), markOf(request, env), request); } catch { return false; }
}

function capacityProof(f, env, pid) {
  const { project, settings } = f.input, keys = Object.keys(settings ?? {});
  if (!tool.capacityWrite(["config", ...keys.map(k => k + "=")])) return;
  const target = settings[keys[0]];
  if (keys.length !== 1 || keys[0] !== "max_agents") throw Error("max_agents goes alone in its config call. Set the other keys in another call");
  const { identity } = tool.capacityPlace(f.cwd, project, env);
  const request = { identity, target, pid, session: f.session, cwd: f.cwd, turn: f.turn, callId: f.toolUseId, transcript: f.transcript };
  if (!verifyCapacity(request, env)) throw Error(capacityRefusal(readRecord(request.transcript), markOf(request, env), request));
  return request;
}
export function writeProof({ tool_use_id: id, session_id: session, tool_name: tool, tool_input: input }, env = process.env, caller) {
  if (!text(id)) throw Error("the call has no tool_use_id");
  const file = proofFile(env, id);
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, JSON.stringify({ session, tool, caller, ...(tool === "mcp__sage__report_compare" ? { comparison: comparisonHash(input) } : {}),
    ...(tool === "mcp__sage__config" ? { config: configHash(input) } : {}) }), { mode: 0o600 });
}
const callerForm = (c) => record(c) && (c.role === "chief" || c.role === "child" || (c.role === "lead" && /^T[1-9]\d*$/.test(c.task) && text(c.project) && (c.run === undefined || /^R[1-9]\d*$/.test(c.run))));
export function takeProof(meta, name, env = process.env, input) {
  if (!record(meta) || !text(meta.callId)) return null;
  const file = proofFile(env, meta.callId);
  let proof;
  try { proof = JSON.parse(readFileSync(file, "utf8")); rmSync(file); } catch { return null; }
  const seen = proof?.tool === `mcp__sage__${name}` && proof.session === meta.sessionId
    && (name !== "config" || proof.config === configHash(input))
    && (!proof.caller?.capacity || (proof.caller.capacity.callId === meta.callId
      && (meta.turnId === undefined || proof.caller.capacity.turn === meta.turnId)
      && (meta.threadId === undefined || meta.threadId === meta.sessionId)))
    && (name !== "report_compare" || proof.comparison === comparisonHash(input));
  return seen && callerForm(proof.caller) ? proof.caller : null;
}
export const NO_GATE = `sage's gate is not running. If sage's hooks are not installed yet, tell the user. To install them, ${ASK_INSTALL}. Then the user trusts them with /hooks in the Codex CLI (or the app's hook review), and you try again.`;

export async function checkMerge({ pr, sha }, cwd, env = process.env, session) {
  try {
    const { tool } = await import("../skills/sage/sage.mjs");
    const verdict = tool.mergeAnswer(sha, env, { pr, project: realpathSync.native(cwd), session });
    return verdict?.ok === true ? { ok: true } : { ok: false, reason: `sage: the merge check refuses: ${verdict?.reason}` };
  } catch (error) {
    return { ok: false, reason: `sage: the merge check could not run (${error?.message ?? error}), so it refuses every merge. Tell the user.` };
  }
}

const MERGE_SCRIPT = join(ROOT, "skills/sage/merge.mjs");
function runsMerge(command, cwd, env) {
  if (!/merge\.mjs/.test(command)) return false;
  let runs;
  try { runs = programsRun(command, cwd, env.PATH ?? ""); } catch { return command.includes(MERGE_SCRIPT); }
  const own = real(MERGE_SCRIPT), isOwn = (p, file) => file !== undefined && real(resolve(p.dir ?? cwd, file)) === own;
  return runs.some((p) => isOwn(p, p.file ?? p.word) || (/^(?:node|nodejs)$/i.test(programName(p.word)) && isOwn(p, p.args.find((word) => !word.startsWith("-")))));
}
function mergeForm(command) {
  const [, pr, sha] = /^"[^"]+" "[^"]+" ([1-9]\d*) ([0-9a-f]{40})$/.exec(command) ?? [];
  return pr && command === mergeCommand(pr, sha) ? { pr, sha } : undefined;
}
const MERGE_FORM = `run sage's merge command in its one form, alone: ${mergeCommand("<pr>", "<head sha>")}`;
const AUTOPILOT_OFF = `sage: autopilot is off, so the owner merges. Report the pull request as ready. To turn autopilot on while sage mode is on, the owner sends "autopilot on" alone, ${NEW_ON}`;
const READY = "Report the pull request as ready: the owner merges it in GitHub";
const writableRoots = (cwd, env, temporary) => [projectRoot(cwd), cwd, env.TMPDIR, ...temporary].filter(Boolean).map((dir) => real(dir) ?? resolve(dir));
export const TEMPORARY = ["/tmp", "/private/tmp", "/var/tmp"];
const inside = (path, roots) => roots.some((root) => { const at = relative(root, path); return at === "" || (!at.startsWith("..") && !isAbsolute(at)); });
const trustedPath = (roots, env) => (env.PATH ?? "").split(":").filter((dir) => { const at = isAbsolute(dir) && real(dir); return at && !inside(at, roots); }).join(":");
function trustedGh(roots, env) {
  for (const dir of trustedPath(roots, env).split(":")) {
    const file = real(join(dir, "gh"));
    try { if (file && !inside(file, roots) && statSync(file).isFile()) { accessSync(file, constants.X_OK); return file; } } catch {}
  }
  return undefined;
}
function runningCodex(roots, env) {
  const dirs = (env.PATH ?? "").split(":").filter((dir) => basename(dir).startsWith("codex-arg0"));
  if (dirs.length === 0) return undefined;
  for (const dir of dirs) {
    const binary = real(join(dir, "apply_patch"));
    if (!binary || inside(binary, roots)) continue;
    try {
      const out = execFileSync(binary, ["--version"], { env, encoding: "utf8", timeout: readTime(5000, "apply_patch --version"), maxBuffer: 2 ** 20, stdio: ["ignore", "pipe", "ignore"] });
      return /^codex-cli (\S+)\s*$/.exec(out)?.[1] ?? null;
    } catch { return null; }
  }
  return null;
}
function repositoryOf(gh, cwd, env) {
  try {
    const name = execFileSync(gh, ["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"], { argv0: "gh", cwd, env: { ...env, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1" }, encoding: "utf8", timeout: readTime(3000, "gh repo view"), maxBuffer: 2 ** 20, stdio: ["ignore", "pipe", "ignore"] }).trim();
    return /^[A-Za-z0-9][A-Za-z0-9-]*\/(?!\.\.?$)[A-Za-z0-9_.][A-Za-z0-9_.-]*$/.test(name) ? name : undefined;
  } catch { return undefined; }
}
const PERMIT_AGE = 300_000;
function savePermit(file, permit) {
  const dir = dirname(file);
  privateDirectory(dir);
  for (const name of readdirSync(dir)) {
    try { if (Date.now() - statSync(join(dir, name)).mtimeMs > PERMIT_AGE) rmSync(join(dir, name), { force: true }); } catch {}
  }
  const temporary = `${file}.${randomUUID()}`;
  writeFileSync(temporary, JSON.stringify(permit), { flag: "wx", mode: 0o600 });
  try { linkSync(temporary, file); } finally { rmSync(temporary, { force: true }); }
}
function permitted(f) {
  let names;
  try { names = readdirSync(permitFolder); } catch { return false; }
  return names.some((name) => {
    if (!/^[0-9a-f]{64}\.json$/.test(name)) return false;
    let permit;
    try { permit = readState(join(permitFolder, name)); } catch { return false; }
    const age = Date.now() - permit?.time;
    return permit?.session === f.session && permit.turn === f.turn && permit.command === f.command && permit.cwd === f.cwd && age >= 0 && age <= PERMIT_AGE;
  });
}

async function admit(f, merge, { env, check, ppid, temporary }) {
  const mode = modeFile(f.session, env);
  const { state } = readModeFile(readState, mode);
  if (state.sage !== true || state.autopilot !== true) return AUTOPILOT_OFF;
  const roots = writableRoots(f.cwd, env, temporary);
  const version = runningCodex(roots, env);
  if (version === undefined) return `sage: sage cannot tell which Codex runs this session, because Codex's own folder is not on the hook's PATH. A login profile, such as ~/.zprofile, that sets PATH without its earlier value drops it: keep the earlier value there (export PATH="<folder>:$PATH"), then ask for the merge again. ${READY}`;
  if (!RECORD_VERSION.test(version ?? "")) return `sage: ${version ? `this session runs Codex ${version}` : "sage cannot tell which Codex runs this session"}, and autopilot merges only in Codex ${RECORD_RANGE}. ${READY}`;
  const codexRecord = readRecord(f.transcript ?? "");
  if (codexRecord.refused) return `sage: ${codexRecord.refused}`;
  let mark;
  const startFile = markFile(modeDirectory(env), f.session);
  try { mark = readState(startFile); } catch { mark = undefined; }
  if (record(mark) && mark.pid !== ppid) return `sage: sage's note of this session start is from another Codex process, so autopilot merges nothing in this session for now. ${READY}, or resume the session and send "autopilot on" again`;
  const owner = autopilotSwitch(codexRecord, mark, state.key);
  if (owner.refused) return `sage: ${owner.refused}`;
  if (!owner.on) return `sage: ${owner.reason}. ${READY}. To turn autopilot on, the owner sends "autopilot on" alone, ${NEW_ON}`;
  const binding = dispatchBinding(codexRecord, mark, { session: f.session, turn: f.turn, callId: f.toolUseId, child: f.child });
  if (binding.refused) return `sage: this merge dispatch has no matching active root turn (${binding.refused}). Investigate this reason before another merge attempt.`;
  if (inside(real(process.execPath) ?? process.execPath, roots)) return `sage: node runs from a folder that Codex's sandbox can write (${process.execPath}), so autopilot merges nothing. ${READY}`;
  const gh = trustedGh(roots, env);
  if (!gh) return `sage: sage found no gh outside the folders that Codex's sandbox can write, so autopilot merges nothing. ${READY}`;
  const path = trustedPath(roots, env);
  const repo = repositoryOf(gh, f.cwd, { ...env, PATH: path });
  if (!repo) return "sage: gh could not name the GitHub repository of this folder, so sage refuses the merge. Try again, or tell the user";
  const verdict = await check(merge, f.cwd, { ...env, PATH: path }, f.session);
  if (verdict?.ok !== true) return verdict?.reason ?? "sage: the merge check refuses";
  const file = permitFile(f.toolUseId);
  if (!file) return `sage: this copy of sage is not installed as a Codex plugin, so it has no merge permits. ${READY}`;
  try {
    savePermit(file, { session: f.session, callId: f.toolUseId, ...binding, key: state.key, repo, pr: merge.pr, sha: merge.sha, command: f.command, cwd: f.cwd, turn: f.turn, transcript: f.transcript, mark, startFile, mode, gh, path, time: Date.now() });
  } catch (error) {
    return `sage: the gate could not save the merge permit of this call (${error?.code ?? error?.message ?? error}), so it refuses the merge. Check the folder ${dirname(file)}`;
  }
  return undefined;
}
const ALLOW = { hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } } };
const allowedDescription = (description) => description === undefined || (typeof description === "string" && !description.startsWith("network-access "));

const RULES = new WeakMap();
const deny = (rule, reason, hard) => {
  const out = { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason.replace(/\.$/, "") } };
  RULES.set(out, { rule, hard });
  return out;
};
const UNREAD_THREAD = "The hook could not read Codex's record of this thread, so it treats this thread as an agent. If it is not one, tell the user.";
const refuse = (thread, rule, reason, hard) => deny(rule, thread.unread ? `${reason} ${UNREAD_THREAD}` : reason, hard);
const kept = (hard, rule, reason) => deny(rule, `sage: ${hardText(hard, reason.replace(/^sage: /, ""))}`, hard);
function fault(input, error, env = process.env, mode = readMode) {
  const hard = faultRule(input, env), f = fieldsOf(input), why = `sage: the hook could not check this call (${error?.message ?? error})`;
  if (hard && !(f && !f.child && !mode(f, env).sage)) return deny("hook-error", `${why}, and the call can touch hard rule ${hard}, so the hook refuses it. Update the sage plugin, or tell the user.`, hard);
  process.stderr.write(`${why}. The call goes on.\n`);
  return undefined;
}
const UNREAD_REQUEST = { systemMessage: "sage: the hook could not read this approval request, so Codex asks you." };

function fieldsOf(input) {
  if (!record(input) || !["PreToolUse", "PermissionRequest"].includes(input.hook_event_name)) return undefined;
  const { session_id, cwd, tool_name, tool_input } = input;
  if (!text(session_id) || !text(cwd) || !isAbsolute(cwd) || typeof tool_name !== "string") return undefined;
  const shell = ["Bash", "apply_patch"].includes(tool_name);
  if (!shell && !SPAWN.test(tool_name) && !SEND_INPUT.test(tool_name) && !SAGE_TOOL.test(tool_name) && !TERMINAL.test(tool_name)) return undefined;
  if (Object.hasOwn(input, "agent_id") && typeof input.agent_id !== "string") return undefined;
  if (!record(tool_input) || (shell && typeof tool_input.command !== "string")) return undefined;
  const transcript = typeof input.transcript_path === "string" ? input.transcript_path : null;
  return { event: input.hook_event_name, session: session_id, cwd, tool: tool_name, input: tool_input, command: tool_input.command, child: Object.hasOwn(input, "agent_id"), transcript, turn: input.turn_id, toolUseId: input.tool_use_id };
}

function projectRoot(cwd) {
  for (let dir = cwd; dir !== dirname(dir); dir = dirname(dir)) if (existsSync(join(dir, ".git"))) return dir;
  return cwd;
}

const PLUGIN_HOMES = [{ programs: ["claude", "claude-code"], folder: ".claude", setting: "CLAUDE_CONFIG_DIR" }, { programs: ["codex"], folder: ".codex", setting: "CODEX_HOME" }];
function hardCaller(thread, cwd, env) {
  if (!thread.child) return { role: "chief" };
  if (recordsAsLead(thread)) return { role: "lead", ...leadOf(thread.parts[1]) };
  const leaf = thread.parts?.findLast(sageName) ?? "", [, task, run] = /_t([1-9]\d*)_r([1-9]\d*)$/.exec(leaf) ?? [];
  return { role: (!thread.codex && taskRole(leaf)) || "agent", task: task && `T${task}`, run: run && `R${run}`, branch: () => run && tool.logbookView(cwd, env).row(`R${run}`)?.branch };
}
function hardCheck(act, f, thread, env, sage) {
  const found = hardRule(act, { ...hardCaller(thread, f.cwd, env), folder: f.cwd, env, pluginHomes: PLUGIN_HOMES, roots: logbookRoots(env), folders: { claude: env.CLAUDE_CONFIG_DIR, codex: env.CODEX_HOME }, plugin: ROOT, off: !sage && !(thread.child && underSage(thread) !== false), ask: false,
    pushHooks: { owner: (dir, branch) => tool.branchBar(real(dir) ?? dir, branch, f.session, env), identity: (dir) => commitIdentity(tool.storeDir(dir, env)), stable: (dir) => stableOn(tool.storeDir(dir, env)) } });
  return found && refuse(thread, found.rule, `sage: ${found.reason}`, found.hard);
}
const TERMINAL = /^mcp__terminal__/;
const IN_SHELL = `sage's merge command runs only in the shell tool, where Codex asks for its permit, not in a terminal tool. Run it in the shell tool, alone: ${mergeCommand("<pr>", "<head sha>")}`;
async function mergeSteps(f, command, cwd, thread, deps, terminal) {
  if (policy.mergeRun(command, cwd)) return kept(2, "owner-merge", OWNER_MERGE);
  if (!runsMerge(command, cwd, deps.env)) return undefined;
  const agent = hardCheck({ kind: "merge" }, f, thread, deps.env, true);
  if (agent) return agent;
  const merge = mergeForm(command);
  if (!merge) return kept(2, "merge-form", MERGE_FORM);
  if (terminal) return kept(2, "merge-terminal", IN_SHELL);
  const why = await admit(f, merge, deps);
  return why ? kept(2, "merge-check", why) : null;
}
function raisesCapacity(command, cwd) {
  try { return stateToolRun(command, cwd).some((run) => tool.capacityWrite(run.args)); } catch { return false; }
}
export async function gate(input, { mode = readMode, check = checkMerge, env = process.env, ppid = process.ppid, temporary = TEMPORARY } = {}) {
  if (typeof input?.tool_name === "string" && TERMINAL.test(input.tool_name)) {
    const f = fieldsOf(input);
    if (!f) return input?.hook_event_name === "PermissionRequest" ? UNREAD_REQUEST : deny("hook-input-unread", UNREADABLE);
    if (f.event === "PermissionRequest") return undefined;
    const thread = threadOf(f), at = typeof input.tool_input?.cwd === "string" && input.tool_input.cwd ? resolve(f.cwd, input.tool_input.cwd) : f.cwd, sage = mode(f, env).sage;
    for (const command of toolCommands(f.tool, f.input)) {
      const why = await mergeSteps(f, command, at, thread, { env, check, ppid, temporary }, true) ?? hardCheck({ kind: "shell", command, cwd: at }, f, thread, env, sage);
      if (why) return why;
    }
    return undefined;
  }
  if (typeof input?.tool_name === "string" && /^mcp__/.test(input.tool_name) && !SAGE_TOOL.test(input.tool_name)) return undefined;
  const f = fieldsOf(input);
  if (!f && input?.hook_event_name === "PermissionRequest") return UNREAD_REQUEST;
  if (!f) return typeof input?.tool_name === "string" && !/^(?:Bash|apply_patch)$/.test(input.tool_name) ? undefined : deny("hook-input-unread", UNREADABLE);
  const thread = threadOf(f);
  if (f.event === "PermissionRequest") return f.tool === "Bash" && !thread.child && mergeForm(f.command) && allowedDescription(f.input.description) && permitted(f) ? ALLOW : undefined;
  const merge = f.tool === "Bash" ? await mergeSteps(f, f.command, f.cwd, thread, { env, check, ppid, temporary }, false) : undefined;
  if (merge !== undefined) return merge ?? undefined;
  const sageTool = SAGE_TOOL.exec(f.tool);
  if (sageTool) {
    const caller = callerOf(thread, f.cwd), argv = caller.role === "chief" ? undefined : await toolArgv(sageTool[1], f.input);
    const hard = argv && hardCheck({ kind: "state", argv }, f, thread, env, true);
    if (hard) return hard;
    const why = callerRefusal(caller, sageTool[1], argv);
    if (why) return refuse(thread, "state-tool-caller", why);
    if (sageTool[1] === "config") {
      try { caller.capacity = capacityProof(f, env, ppid); }
      catch (error) { return kept(4, "capacity-request", error.message); }
    }
    try { writeProof(input, env, caller); } catch (error) { return deny("proof-unsaved", `sage: the gate could not save its proof of this call (${error?.message ?? error}), so the sage server would refuse it. Check the folder ${modeDirectory(env)}`); }
    return undefined;
  }
  if (SEND_INPUT.test(f.tool)) {
    if (V1_SEND.test(f.tool) && mode(f, env).sage) return kept(4, "send-input-v1", V1_REFUSED);
    const targets = V1_SEND.test(f.tool) ? [f.input.target, f.input.id].filter((target) => target !== undefined) : [f.input.target];
    return hardCheck({ kind: "send", owner: targets.some((target) => sendsToRoot(target, f.session)) }, f, thread, env, true);
  }
  if (SPAWN.test(f.tool)) {
    const on = thread.child ? underSage(thread) !== false : mode(f, env).sage;
    return on && f.tool.endsWith("spawn_agent") ? startRefusal(f.input.task_name, f, !thread.child, env) : undefined;
  }
  if (f.tool === "apply_patch") {
    let paths = [];
    try { if (Object.keys(f.input).length === 1) paths = patchTargets(f.command); } catch {}
    if (!paths.length) return fault(input, "it could not read this patch", env, mode);
    return hardCheck({ kind: "write", paths, cwd: f.cwd }, f, thread, env, mode(f, env).sage);
  }
  const hard = hardCheck({ kind: "shell", command: f.command, cwd: f.cwd }, f, thread, env, mode(f, env).sage);
  if (hard) return hard;
  if (!thread.child && raisesCapacity(f.command, f.cwd)) return kept(4, "capacity-request", LIMIT_REQUEST);
  return undefined;
}

function keepRefusal(input, out, env = process.env) {
  try {
    const f = fieldsOf(input), thread = f ? threadOf(f) : { child: "agent_id" in (input ?? {}) }, name = thread.parts?.findLast(sageName) ?? "";
    const [, task, run] = /_t([1-9]\d*)_(r[1-9]\d*)$/.exec(name) ?? [];
    const { rule, hard } = RULES.get(out), command = typeof input.tool_input?.command === "string" && input.tool_name !== "apply_patch" ? input.tool_input.command : TERMINAL.test(input.tool_name ?? "") ? toolCommands(input.tool_name, input.tool_input)[0] : undefined;
    tool.keepRefusal(input.cwd, { provider: "codex", event: input.hook_event_name, tool: input.tool_name, rule, hard, program: command === undefined ? "" : programWord(command, input.cwd, env.PATH ?? ""), role: thread.child ? taskRole(name) ?? "" : "main", task: task && `T${task}`, run: run?.toUpperCase() }, env);
  } catch {}
}

export async function gateAnswer(input) {
  try {
    const out = await gate(input);
    if (RULES.has(out ?? {})) keepRefusal(input, out);
    return out;
  } catch (error) {
    return input?.hook_event_name === "PermissionRequest" ? UNREAD_REQUEST : fault(input, error);
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let input;
  try {
    input = JSON.parse(readFileSync(0, "utf8"));
  } catch {}
  const output = await gateAnswer(input);
  if (output) process.stdout.write(JSON.stringify(output));
}
