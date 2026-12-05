import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { exactPhrase, PHRASES, switchModes } from "../core/index.mjs";

export const RECORD_BUDGET = Object.freeze({ chunk: 64 * 1024, entry: 64 * 1024 * 1024, values: 16 * 1024 * 1024, facts: 200_000, milliseconds: 6000 });
export const RECORD_VERSION = /^(?:0\.(?:16[4-9]|1[7-9]\d|[2-9]\d\d|[1-9]\d{3,})|[1-9]\d*\.(?:0|[1-9]\d*))\.(?:0|[1-9]\d*)(?:-[a-z]+(?:\.(?:0|[1-9]\d*))+)?$/;
export const RECORD_RANGE = "0.164 and later";
const TYPES = new Set(["session_meta", "response_item", "event_msg", "turn_context", "compacted", "world_state", "token_usage_record", "inter_agent_communication_metadata"]);
const interAgent = (p) => Object.keys(p).join() === "trigger_turn" && p.trigger_turn === false;
const PERSON = new Set(["user", "exec", "composer", "remote_ios"]);
const TRIGGERS = new Set([...PERSON, "composer_queue", "composer_queue_run_now", "page_composer", "edit_user_message", "automation_cron_scheduled", "automation_heartbeat_scheduled", "app_tool_send_message", "queue", "goal"]);
const ATTRIBUTION = ["turn_id", "parent_turn_id", "initiating_agent_path", "root_turn_id"];
const RETRIES = 3;
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const detached = (value) => typeof value === "string" ? Buffer.from(value, "utf16le").toString("utf16le")
  : value && typeof value === "object" ? JSON.parse(JSON.stringify(value)) : value;
const kind = (value) => value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
const span = (length) => length <= 8 ? "1 to 8" : length <= 32 ? "9 to 32" : "more than 32";

function origin(attribution) {
  if (!isObject(attribution)) return { person: null, why: "origin is missing", shape: `turn_attribution ${attribution === undefined ? "absent" : kind(attribution)}` };
  const trigger = attribution.turn_trigger;
  const value = !Object.hasOwn(attribution, "turn_trigger") ? "absent" : typeof trigger !== "string" ? kind(trigger)
    : TRIGGERS.has(trigger) ? `"${trigger}"` : trigger ? `another string of ${span(trigger.length)} characters` : "empty string";
  const fields = ATTRIBUTION.map((key) => `${key} ${Object.hasOwn(attribution, key) ? kind(attribution[key]) : "absent"}`);
  const others = Object.keys(attribution).filter((key) => key !== "turn_trigger" && !ATTRIBUTION.includes(key)).length;
  const agent = attribution.initiating_agent_path != null;
  const child = ["remote_ios", "queue"].includes(trigger) && attribution.parent_turn_id != null;
  const person = trigger == null ? null : PERSON.has(trigger) && !agent && !child;
  const queue = trigger === "queue" && !agent && !child;
  const why = person === null ? "origin is missing" : child ? "has a parent turn" : PERSON.has(trigger) || trigger === "queue" ? "was started by an agent" : "origin is unsupported or unknown";
  return { person, queue, why, shape: `turn_trigger ${value}; ${fields.join(", ")}; ${others ? "other fields" : "no other fields"}` };
}
export const dispatchId = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,256}$/.test(value);

const refusal = (cause, step, detail) => ({ refused: `${cause}. ${step}${detail ? ` (${detail})` : ""}` });
const IN_GITHUB = "The owner merges the pull request in GitHub";
const UNREAD = (detail) => refusal("sage cannot read Codex's record of this session", "Ask for the merge again. If it refuses again, the owner merges the pull request in GitHub", detail);
const FORM = (detail) => refusal("sage does not know the form of Codex's record of this session", IN_GITHUB, detail);
const RESUME = "Resume the session, then the owner turns autopilot on again. Or the owner merges the pull request in GitHub";
export const NEW_ON = "as a new message while Codex is idle (press Esc first if Codex is busy)";

const RESOURCE = (detail) => refusal("Codex's record exceeds sage's safe reading budget", "Start a new session, or the owner merges the pull request in GitHub", detail);

function scan(path, project, { read, now, deadline, budget }) {
  let fd;
  try {
    fd = openSync(path, "r");
    const size = fstatSync(fd).size;
    const bytes = Buffer.alloc(budget.chunk);
    if (size) {
      if (read(fd, bytes, 0, 1, size - 1) !== 1) return UNREAD("short read before the captured endpoint");
      if (bytes[0] !== 10) return { incomplete: true };
    }
    let offset = 0, length = 0, parts = [], lines = 0;
    while (offset < size) {
      if (now() >= deadline) return RESOURCE("scan deadline");
      const n = read(fd, bytes, 0, Math.min(bytes.length, size - offset), offset);
      if (n <= 0) return UNREAD("short read before the captured endpoint");
      offset += n;
      let from = 0;
      for (let end; from < n; from = end + 1) {
        end = bytes.indexOf(10, from);
        if (end < 0 || end >= n) end = n;
        const piece = bytes.subarray(from, end);
        length += piece.length;
        if (length > budget.entry) return RESOURCE(`entry exceeds ${budget.entry} bytes`);
        if (end === n) {
          parts.push(Buffer.from(piece));
          break;
        }
        if (now() >= deadline) return RESOURCE("scan deadline");
        const line = parts.length ? Buffer.concat([...parts, piece], length) : piece;
        let entry;
        try { entry = JSON.parse(line.toString("utf8")); } catch { return FORM(`line ${lines + 1} is not JSON`); }
        if (!isObject(entry) || !TYPES.has(entry.type) || !isObject(entry.payload)) return FORM(`line ${lines + 1} has an unknown type`);
        if (entry.type === "inter_agent_communication_metadata" && !interAgent(entry.payload)) return FORM(`line ${lines + 1} has an unknown payload`);
        if (entry.type === "session_meta" && !RECORD_VERSION.test(String(entry.payload.cli_version))) {
          return refusal(`this session runs Codex ${entry.payload.cli_version}, and sage reads the records of Codex ${RECORD_RANGE} only`, "Start a new session with Codex 0.164 or later, or the owner merges the pull request in GitHub");
        }
        const failed = project(entry, lines++);
        if (failed) return failed;
        if (now() >= deadline) return RESOURCE("scan deadline");
        parts = [];
        length = 0;
      }
    }
    return { lines };
  } catch (error) {
    return UNREAD(error.code ?? error.message);
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export function readRecord(path, { pause = sleep, read = readSync, now = () => performance.now(), budget: overrides = {} } = {}) {
  if (typeof path !== "string" || !path) return refusal("Codex keeps no record of this session, so sage cannot read the owner's autopilot switch", IN_GITHUB);
  const budget = { ...RECORD_BUDGET, ...overrides };
  const deadline = now() + budget.milliseconds;
  for (let attempt = 0; ; attempt++) {
    const record = { trigger: new Map(), origins: new Map(), opener: new Map(), calls: new Map(), aborted: new Set(), switches: [], start: 0, turns: new Map(), active: new Set() };
    let values = 0, facts = 0;
    const retain = (...items) => {
      const bytes = items.reduce((sum, item) => sum + (typeof item === "string" ? item.length * 2 : isObject(item) || Array.isArray(item) ? JSON.stringify(item).length * 2 : 8), 64);
      if (facts + 1 > budget.facts) return RESOURCE(`projection exceeds ${budget.facts} facts`);
      if (values + bytes > budget.values) return RESOURCE(`projection exceeds ${budget.values} value bytes`);
      facts++;
      values += bytes;
    };
    const project = (entry, i) => {
      const p = entry.payload;
      if (entry.type === "session_meta") {
        const failed = retain(p.id); if (failed) return failed;
        record.session = detached(p.id);
        record.root = !(isObject(p.source) && (Object.hasOwn(p.source, "subagent") || Object.hasOwn(p.source, "internal")));
        record.start = i + 1;
        record.turns.clear();
        record.active.clear();
      }
      if (entry.type === "event_msg" && p.type === "task_started") {
        if (!dispatchId(p.turn_id)) return FORM("invalid task_started turn id");
        const from = origin(p.turn_attribution);
        if (!record.origins.has(from.shape)) { const failed = retain(from.shape); if (failed) return failed; record.origins.set(from.shape, from); }
        if (!record.turns.has(p.turn_id)) { const failed = retain(p.turn_id, p.turn_id, p.turn_id); if (failed) return failed; }
        record.turns.set(detached(p.turn_id), record.turns.has(p.turn_id) ? null : i);
        record.latestStart = i;
        record.active.add(detached(p.turn_id));
        record.trigger.set(detached(p.turn_id), record.origins.get(from.shape));
      }
      if (entry.type === "event_msg" && ["task_complete", "turn_aborted"].includes(p.type)) {
        if (!dispatchId(p.turn_id)) return FORM("invalid terminal turn id");
        record.active.delete(p.turn_id);
      }
      if (entry.type === "event_msg" && p.type === "turn_aborted" && !record.aborted.has(p.turn_id)) {
        const failed = retain(p.turn_id); if (failed) return failed;
        record.aborted.add(detached(p.turn_id));
      }
      if (entry.type === "response_item" && /call$/.test(p.type)) {
        if (!record.calls.has(p.call_id)) { const failed = retain(p.call_id); if (failed) return failed; }
        record.calls.set(detached(p.call_id), i);
      }
      const user = p.type === "message" && p.role === "user";
      const { turn_id: turn, content_item_metadata: meta } = p.internal_chat_message_metadata_passthrough ?? {};
      const context = user && Array.isArray(meta) && meta.length > 0 && meta.every((item) => item?.provenance?.type === "harness");
      if (entry.type === "response_item" && (user || p.type === "agent_message") && typeof turn === "string" && !context && !record.opener.has(turn)) {
        const failed = retain(turn); if (failed) return failed;
        record.opener.set(detached(turn), i);
      }
      const message = userMessage(entry);
      if (message?.delivery) {
        const opened = record.switches.findLast((s) => s.turn === p.turn_id && s.i === record.opener.get(p.turn_id));
        if (opened && !opened.delivery) {
          const failed = retain(message.text, p.thread_id, p.item.client_id); if (failed) return failed;
          opened.delivery = detached({ text: message.text, thread: p.thread_id, client: p.item.client_id });
        }
      }
      const phrase = message && exactPhrase(message.text);
      if (phrase && (message.owner || PHRASES[phrase]?.autopilot === false)) {
        const failed = retain(phrase, turn, message.text); if (failed) return failed;
        record.switches.push({ i, turn: detached(turn), phrase, text: detached(message.text), textOnly: message.textOnly });
      }
    };
    const result = scan(path, project, { read, now, deadline, budget });
    if (!result.incomplete) {
      if (result.refused) return result;
      if (!record.start) return FORM("no session_meta line");
      return { ...record, lines: result.lines };
    }
    if (attempt === RETRIES) return refusal("Codex is still writing its record of this session", "Ask for the merge again in a moment", "the last line is incomplete");
    pause(50);
  }
}

const IMAGE_TAG = /^(?:<image name=\[Image #\d+\](?: path=".*")?>|<\/image>)$/s;

function userMessage(entry) {
  const p = entry.payload;
  if (entry.type === "event_msg" && p.type === "item_completed" && p.item?.type === "UserMessage" && Array.isArray(p.item.content)) {
    return { text: p.item.content.filter((item) => item?.type === "text" && typeof item.text === "string").map((item) => item.text).join(""), owner: false, delivery: true };
  }
  if (entry.type !== "response_item" || p.type !== "message" || p.role !== "user" || !Array.isArray(p.content)) return null;
  const { content_item_metadata: meta, content_item_kinds: kinds } = p.internal_chat_message_metadata_passthrough ?? {};
  const text = (item) => item?.type === "input_text" && typeof item.text === "string" && !IMAGE_TAG.test(item.text);
  return {
    text: p.content.filter((item, i) => text(item) && [undefined, "user.text"].includes(Array.isArray(kinds) ? kinds[i] : undefined)).map((item) => item.text).join(""),
    owner: p.content.length > 0 && Array.isArray(meta) && meta.length === p.content.length && meta.every((item) => item?.provenance?.type === "user"),
    textOnly: p.content.every(text),
  };
}

export const callInRecord = (record, callId, from) =>
  record.calls.has(callId) && record.calls.get(callId) >= from;

function turnBinding(record, mark, { session, turn, child = false }) {
  if (!dispatchId(session)) return { refused: "invalid-session-id" };
  if (!dispatchId(turn)) return { refused: "invalid-turn-id" };
  if (child) return { refused: "child-dispatch" };
  if (record.session !== session) return { refused: "record-session-mismatch" };
  if (!record.root) return { refused: "non-root-record" };
  if (mark?.session !== session) return { refused: "mark-session-mismatch" };
  if (!["startup", "resume", "clear", "fork"].includes(mark.source)) return { refused: "invalid-mark-source" };
  if (!Number.isInteger(mark.pid) || mark.pid <= 0) return { refused: "invalid-mark-pid" };
  if (!Number.isInteger(mark.lines) || mark.lines < 0 || mark.lines > record.lines) return { refused: "invalid-mark-boundary" };
  const start = record.turns.get(turn);
  if (!Number.isInteger(start)) return { refused: "turn-start-indeterminate" };
  if (start !== record.latestStart) return { refused: "turn-not-latest" };
  if (!record.active.has(turn)) return { refused: "turn-inactive" };
  if (record.aborted.has(turn)) return { refused: "turn-aborted" };
  for (const active of record.active) {
    const began = record.turns.get(active);
    if (active !== turn && (!Number.isInteger(began) || !(began < mark.lines && mark.lines <= start))) return { refused: "competing-active-turn" };
  }
  return { turnStart: start };
}

export function dispatchBinding(record, mark, { session, turn, callId, child = false }) {
  if (!dispatchId(session)) return { refused: "invalid-session-id" };
  if (!dispatchId(turn)) return { refused: "invalid-turn-id" };
  if (!dispatchId(callId)) return { refused: "invalid-call-id" };
  const binding = turnBinding(record, mark, { session, turn, child });
  if (binding.refused) return binding;
  if (record.calls.has(callId) && !callInRecord(record, callId, Math.max(mark.lines, binding.turnStart))) return { refused: "call-before-turn" };
  return binding;
}

export function onRefusal(record, turn, mark, { session, pid } = {}) {
  const { trigger, opener } = record;
  const from = trigger.get(turn);
  const originReason = from && !from.person && !from.queue ? `the recorded turn ${from.why}, so sage cannot establish a fresh owner activation (recorded origin: ${from.shape})` : undefined;
  if (!opener.has(turn)) return originReason;
  const prefix = "the recorded opening message does not establish a fresh owner activation";
  if (originReason) return `${prefix}: ${originReason}`;
  const binding = turnBinding(record, mark, { session, turn });
  if (binding.refused) return `${prefix} (${binding.refused})`;
  if (mark.pid !== pid) return `${prefix} (mark-process-mismatch)`;
  const replay = autopilotSwitch(record, mark, turn);
  return replay.on ? undefined : `${prefix}: ${replay.refused ?? replay.reason}`;
}

function ownerOn(record, from, { i, turn, text, textOnly, delivery }) {
  const origin = record.trigger.get(turn);
  if (!textOnly || i < from || record.opener.get(turn) !== i) return false;
  return origin?.person === true || (origin?.queue === true && delivery?.thread === record.session && delivery.text === text && dispatchId(delivery.client));
}

export function autopilotSwitch(record, mark, onTurn) {
  if (!isObject(mark)) return refusal("sage saved no note when this session started, so it cannot tell which of the owner's switches are from this start", RESUME);
  const from = mark.lines;
  if (!Number.isInteger(from) || from < 0 || from > record.lines) return refusal("sage's note of this session start does not match Codex's record of this session", RESUME);
  const state = mark.sage === true ? { sage: true } : {};
  let counted = false, countedTurn;
  for (const s of record.switches) {
    if (s.i < record.start) continue;
    const change = PHRASES[s.phrase];
    if (change?.autopilot === true && !ownerOn(record, from, s)) continue;
    switchModes({ owner: true, text: s.phrase, all: s.phrase }, state, { autopilotOn: () => "" });
    counted ||= state.autopilot === true;
    if (change?.autopilot === true && state.autopilot === true) countedTurn = s.turn;
  }
  if (state.autopilot === true && countedTurn === onTurn) return { on: true };
  if (state.autopilot === true) return { on: false, reason: `the owner's latest "autopilot on" did not count, because only an on that is the whole message and starts a new turn counts` };
  return { on: false, reason: counted ? "the owner's latest autopilot switch is off" : "the owner has not turned autopilot on, with sage mode on, since this session started" };
}

export const turnAborted = (record, turn) =>
  record.aborted.has(turn);
