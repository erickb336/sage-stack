import { existsSync, lstatSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PHRASES, readModeFile, startsInSageMode } from "../core/index.mjs";
import { privateDirectory, readState, saveState, stateKey } from "./hook-state.mjs";
import { sessionMeta } from "./report-gate.mjs";
import { autopilotSwitch, RECORD_RANGE, RECORD_VERSION, validKey } from "./owner-record.mjs";
import { modeDirectory } from "./sage-codex-hook.mjs";
import { saveStartMark } from "./start-mark.mjs";
import { ASK_INSTALL, hookState, stableWarning } from "./entries.mjs";
import { LAUNCHER_VERSION, launcherFolder } from "./launch.mjs";
import { tool } from "../skills/sage/sage.mjs";

const ON_PHRASE = Object.keys(PHRASES).find((phrase) => PHRASES[phrase].sage === true);
const RESET_UNAVAILABLE = 'sage: the hook could not turn autopilot off in the saved mode of this session. Autopilot still merges nothing until the owner sends "autopilot on" again in this session.';
const REMINDER = 'Autopilot is off. To turn it back on, send "autopilot on" alone in this chat.';

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

function codexVersion(transcriptPath) {
  try {
    const version = sessionMeta(transcriptPath).cli_version;
    return typeof version === "string" && /^\d+\.\d+/.test(version) ? version : null;
  } catch { return null; }
}

const scalar = (value) => (/^\+?(?:0|[1-9](?:_?\d)*)$/.test(value) ? Number(value.replace(/[+_]/g, "")) : { true: true, false: false }[value]);

function tomlValues(text) {
  const path = (key) => key.split(".").map((part) => part.trim().replace(/^"(.*)"$|^'(.*)'$/, "$1$2"));
  const pair = (text) => /^([^=]+?)\s*=\s*(.+)$/.exec(text.trim());
  const values = new Map();
  const read = (key, value) => {
    const inline = /^\{(.*)\}$/.exec(value.trim()), one = scalar(value.trim());
    if (!inline) return void (one !== undefined && values.set(key.join("."), one));
    let depth = 0, start = 0;
    for (let i = 0; i <= inline[1].length; i++) {
      const c = inline[1][i];
      if (c === "{" || c === "[") depth++;
      else if (c === "}" || c === "]") depth--;
      else if (i === inline[1].length || (c === "," && !depth)) {
        const p = pair(inline[1].slice(start, i));
        if (p) read([...key, ...path(p[1])], p[2]);
        start = i + 1;
      }
    }
  };
  let table = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/(^|\s)#.*$/, "").trim();
    const header = /^\[\s*([^[\]]+?)\s*\]$/.exec(line), p = pair(line);
    if (header) table = path(header[1]);
    else if (line.startsWith("[")) table = null;
    else if (table && p) read([...table, ...path(p[1])], p[2]);
  }
  const canonical = "agents.max_concurrent_threads_per_session";
  if (!values.has(canonical) && values.has("agents.max_threads")) values.set(canonical, values.get("agents.max_threads"));
  return values;
}

function configFiles(codexHome, cwd) {
  const user = join(codexHome, "config.toml"), up = [];
  for (let dir = resolve(cwd); ; dir = dirname(dir)) {
    up.push(dir);
    if (existsSync(join(dir, ".git"))) break;
    if (dir === dirname(dir)) { up.length = 1; break; }
  }
  return [user, ...up.reverse().map((dir) => join(dir, ".codex", "config.toml")).filter((file) => file !== user)];
}

function separateConfigs(files) {
  const checked = new Set();
  const settings = new Set();
  for (const file of files) {
    const name = resolve(file).normalize().toLowerCase();
    if (settings.has(name)) return false;
    settings.add(name);
    for (let dir = dirname(file); !checked.has(dir); dir = dirname(dir)) {
      const parent = lstatSync(dir, { throwIfNoEntry: false });
      if (parent && !parent.isDirectory()) return false;
      checked.add(dir);
    }
    const entry = lstatSync(file, { throwIfNoEntry: false });
    if (entry && (!entry.isFile() || entry.nlink !== 1)) return false;
  }
  return true;
}

function agentLimit(values, need) {
  const V2 = "features.multi_agent_v2.max_concurrent_threads_per_session", get = (key) => values.get(key);
  const agentsKey = "agents.max_concurrent_threads_per_session";
  const agentsFix = `set max_concurrent_threads_per_session = ${need} under [agents]`;
  const agents = get(agentsKey) !== undefined ? { allowed: get(agentsKey), from: `${agentsKey} = ${get(agentsKey)}`, fix: agentsFix } : undefined;
  const v2 = get(V2) !== undefined ? { allowed: Math.max(get(V2) - 1, 0), from: `${V2} = ${get(V2)}, which counts the chief's own thread`, fix: `set max_concurrent_threads_per_session = ${need + 1} under [features.multi_agent_v2]` }
    : agents ?? { allowed: 3, from: "Codex's default of 4 threads, the chief's own included", fix: agentsFix };
  const v1 = agents ?? { allowed: 6, from: "Codex's default of 6 agents in multi-agent v1", fix: agentsFix };
  if (v1 === v2 || get("features.multi_agent_v2") === true || get("features.multi_agent_v2.enabled") === true) {
    return { allowed: v2.allowed, from: v2.from, fixes: [v2.fix] };
  }
  const [low, other] = v1.allowed < v2.allowed ? [v1, v2] : [v2, v1];
  const mode = limit => limit === v2 ? "v2/v3" : "v1";
  const fixes = v1.fix === v2.fix ? [v1.fix] : [v1, v2].filter(limit => limit.allowed < need).map(limit => `for ${mode(limit)}, ${limit.fix}`);
  return { allowed: low.allowed, from: `${low.from} in ${mode(low)}, ${other.allowed} agents in ${mode(other)}`, fixes };
}

export function capacityEstimate(cwd, codexHome, need, warnOnly = false) {
  const layer = file => {
    try { return [...tomlValues(readFileSync(file, "utf8"))]; }
    catch (e) { if (e.code === "ENOENT") return []; throw e; }
  };
  try {
    const files = configFiles(codexHome, cwd);
    if (!separateConfigs(files)) return warnOnly ? undefined : `sage: Codex capacity unknown. The agent cap is ${need}. A settings path may be linked or shared. Check the settings in a new session here.`;
    const [user, ...project] = files;
    const own = layer(user), alone = agentLimit(new Map(own), need);
    const { allowed, from, fixes } = agentLimit(new Map([...own, ...project.flatMap(layer)]), need);
    if (warnOnly && Math.min(allowed, alone.allowed) >= need) return;
    const trust = alone.from === from ? "" : ` if trusted, otherwise ${alone.allowed} agents (${alone.from})`;
    const scope = project.findLast(file => existsSync(file)) ?? project[0];
    const action = allowed < need && scope ? ` If you reach the thread limit in this trusted checkout, ${fixes.map(fix => `${fix} in ${scope}`).join(" or ")}, then start a new session.`
      : alone.allowed < need ? " Check which settings Codex loads in a new session here." : "";
    return `sage: Codex config estimate: ${allowed} agents (${from})${trust}. The agent cap is ${need}. Overrides, profiles and managed settings can change capacity.${action}`;
  } catch { return warnOnly ? undefined : `sage: Codex capacity unknown. The agent cap is ${need}. Check the settings in a new session here.`; }
}

function threadWarning(input, codexHome, env) {
  const cwd = input.cwd ?? process.cwd();
  let logbook;
  try { logbook = tool.storeDir(cwd, env); } catch {}
  return capacityEstimate(cwd, codexHome, tool.config(env, logbook).max_agents, true);
}

function sageOn(input, env) {
  try { return readModeFile(readState, join(modeDirectory(env), `${stateKey(input)}.json`)).state.sage === true; } catch { return false; }
}

function startMode(input, env) {
  if (!["startup", "clear"].includes(input.source) || typeof input.session_id !== "string" || !input.session_id || "agent_id" in input) return {};
  let on;
  try { on = startsInSageMode(tool.storeDir(input.cwd ?? process.cwd(), env)); } catch { on = false; }
  if (!on) return {};
  try {
    const dir = modeDirectory(env);
    privateDirectory(dir);
    const file = join(dir, `${stateKey(input)}.json`);
    const { state, damaged } = readModeFile(readState, file);
    if (damaged || state.sage === false) return {};
    if (state.sage === undefined) saveState(file, { ...state, sage: true, given: false });
    return { on: true };
  } catch {
    return { warning: `sage: this project starts each session in sage mode, but the hook could not save the mode of this session, so sage mode is off. To start sage mode, send this message alone: ${ON_PHRASE}` };
  }
}

function resetAutopilot(input, env) {
  if (!["startup", "resume", "clear"].includes(input.source)) return {};
  if (typeof input.session_id !== "string" || !input.session_id || "agent_id" in input) return { warning: RESET_UNAVAILABLE };
  try {
    const dir = modeDirectory(env);
    privateDirectory(dir);
    const file = join(dir, `${stateKey(input)}.json`);
    const { state, damaged } = readModeFile(readState, file);
    if (damaged) return { warning: RESET_UNAVAILABLE };
    const forget = input.source !== "resume" && "reminder" in state;
    if (forget) delete state.reminder;
    if (forget || state.autopilot === true) saveState(file, { ...state, autopilot: false });
    return { state };
  } catch { return { warning: RESET_UNAVAILABLE }; }
}

function remind(input, state, record) {
  if (state?.sage !== true || !state.reminder || !validKey(state.key)) return false;
  const { reminder, key } = state;
  if (typeof input.cwd !== "string" || !isAbsolute(input.cwd) || reminder.cwd !== input.cwd || state.transcript !== input.transcript_path) return false;
  if (!record.root || !record.main || record.fork || record.session !== input.session_id) return false;
  if (typeof reminder.sage !== "boolean" || !Number.isInteger(record.turns.get(key.turn))) return false;
  return autopilotSwitch(record, reminder, key).on === true;
}

export function sessionStatus(input, { pluginRoot, codexHome, launcherVersion, env = process.env }) {
  if (input?.hook_event_name !== "SessionStart") return undefined;
  const { warning: resetWarning, state } = resetAutopilot(input, env);
  const start = startMode(input, env);
  let reminder;
  const onResume = record => { if (remind(input, state, record)) reminder = REMINDER; };
  const markWarning = ["startup", "resume", "clear"].includes(input.source) ? saveStartMark(modeDirectory(env), input, start.on === true, onResume) : undefined;
  const plugin = readJson(join(pluginRoot, ".codex-plugin/plugin.json")).version;
  const version = codexVersion(input.transcript_path);
  const hooks = hookState(codexHome, env), total = hooks.events.length;
  const limits = [reminder, resetWarning, start.warning, markWarning].filter(Boolean);
  const stale = hooks.events.filter((e) => e.state !== "ok").length, untrusted = hooks.present - hooks.trusted;
  if (stale) limits.push(`sage: ${stale} of the ${total} sage hook entries in ${hooks.file} ${stale === 1 ? "is" : "are"} missing or changed, so some sage rules do not run. To fix them, ${ASK_INSTALL}`);
  const [is, they, them] = untrusted === 1 ? ["is", "it does", "it"] : ["are", "they do", "them"];
  if (untrusted) limits.push(`sage: ${untrusted} of the ${total} sage hooks ${is} not trusted or turned off, so ${they} not run. To trust ${them} or turn ${them} on, type /hooks in the Codex CLI.`);
  if (!(launcherVersion >= LAUNCHER_VERSION)) limits.push(`sage: the sage hook launcher in ${launcherFolder(codexHome)} is older than this sage version. To update it, ${ASK_INSTALL}`);
  const stable = stableWarning(codexHome);
  if (stable) limits.push(stable);
  if (!version) limits.push(`sage: the hook could not read the Codex version, so some sage rules may not run. Autopilot merges in Codex ${RECORD_RANGE}.`);
  else if (!RECORD_VERSION.test(version)) limits.push(`sage: this session runs Codex ${version}. Autopilot merges only in Codex ${RECORD_RANGE}.`);
  const threads = threadWarning(input, codexHome, env);
  if (threads) limits.push(threads);
  const status = [
    `sage ${plugin} is installed. Codex ${version ?? "version unknown"}. sage hooks: ${hooks.trusted} of ${total} are trusted (by their trust records; Codex checks each hash).`,
    sageOn(input, env) ? `sage mode is on in this session${start.on ? ", because this project starts each session in sage mode" : ""}.` : `To start sage mode, the user sends this message alone: ${ON_PHRASE}`,
    ...(reminder ? [] : ['Autopilot is off at each start of a session. To turn it on, the user sends "autopilot on" alone, while sage mode is on.']),
    ...limits,
  ].join("\n");
  return { ...(limits.length ? { systemMessage: limits.join("\n") } : {}), hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: status } };
}

export function startStatus(input, { codexHome, launcherVersion }) {
  try { return sessionStatus(input, { pluginRoot: join(dirname(fileURLToPath(import.meta.url)), ".."), codexHome, launcherVersion }); } catch { return undefined; }
}
