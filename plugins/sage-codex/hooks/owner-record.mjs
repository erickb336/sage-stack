import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { CAPACITY_PHRASE, capacityFault, capacityNumber, capacityTarget, exactPhrase, PHRASES, switchModes } from "../core/index.mjs";

export const RECORD_BUDGET = Object.freeze({ chunk: 64 * 1024, entry: 64 * 1024 * 1024, values: 16 * 1024 * 1024, facts: 200_000, milliseconds: 6000 });
export const RECORD_VERSION = /^(?:0\.(?:16[4-9]|1[7-9]\d|[2-9]\d\d|[1-9]\d{3,})|[1-9]\d*\.(?:0|[1-9]\d*))\.(?:0|[1-9]\d*)(?:-[a-z]+(?:\.(?:0|[1-9]\d*))+)?$/;
export const RECORD_RANGE = "0.164 and later";
const ORIGINS = Object.freeze({ user: "person", exec: "person", composer: "person", remote_ios: "person", queue: "queue",
  composer_queue: false, composer_queue_run_now: false, page_composer: false, edit_user_message: false,
  automation_cron_scheduled: false, automation_heartbeat_scheduled: false, app_tool_send_message: false, goal: false });
const RETRIES = 3;
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const str = (v) => typeof v === "string";
const voice = (v) => isObject(v) && str(v.role) && str(v.text);
const sourced = (p) => str(p.input_item_id) && str(p.input) && Array.isArray(p.source_event_ids) && p.source_event_ids.every(str);
const REALTIME = { realtime_session_started: () => true, realtime_session_closed: (p) => str(p.outcome), transcript_segment: voice,
  frame: (p) => isObject(p.channels) && voice(p.channels.voice_transcript),
  bem_item_promoted: (p) => str(p.turn_id) && str(p.item_id) && isObject(p.presentation),
  turn_input_accepted: (p) => str(p.handoff_id) && str(p.turn_id) && str(p.mode) && sourced(p),
  session_input_saved: (p) => str(p.reason) && sourced(p) };
const any = () => true;
const PAYLOADS = { session_meta: any, response_item: any, event_msg: any, turn_context: any, compacted: any, world_state: any, token_usage_record: any,
  inter_agent_communication_metadata: ({ payload: p }) => Object.keys(p).join() === "trigger_turn" && p.trigger_turn === false,
  realtime_item: ({ ordinal, payload: p }) => Number.isFinite(ordinal) && str(p.id) && str(p.realtime_session_id)
    && Object.hasOwn(REALTIME, p.type) && REALTIME[p.type](p) };
const spokenOff = (p) => {
  const v = p.type === "frame" ? p.channels.voice_transcript : p.type === "transcript_segment" ? p : undefined;
  const phrase = v?.role === "user" && exactPhrase(v.text);
  return phrase && PHRASES[phrase].autopilot === false ? { phrase, text: v.text } : undefined;
};
const detached = (value) => typeof value === "string" ? Buffer.from(value, "utf16le").toString("utf16le")
  : value && typeof value === "object" ? JSON.parse(JSON.stringify(value)) : value;
const TURN_ORIGINS = Object.freeze({ person: Object.freeze({ counts: "person" }), queue: Object.freeze({ counts: "queue" }),
  "turn-not-owner": Object.freeze({ counts: false, code: "turn-not-owner" }), "turn-agent-started": Object.freeze({ counts: false, code: "turn-agent-started" }) });

function origin(attribution) {
  const trigger = isObject(attribution) ? attribution.turn_trigger : undefined;
  const base = typeof trigger === "string" && Object.hasOwn(ORIGINS, trigger) && ORIGINS[trigger];
  if (!base) return TURN_ORIGINS["turn-not-owner"];
  return TURN_ORIGINS[attribution.initiating_agent_path != null || attribution.parent_turn_id != null ? "turn-agent-started" : base];
}
export const dispatchId = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,256}$/.test(value);

const refusal = (cause, step, detail) => ({ refused: `${cause}. ${step}${detail ? ` (${detail})` : ""}` });
const unreadable = (cause, step, onStep, startStep = onStep) => (detail) => ({ ...refusal(cause, step, detail), cause, onStep, startStep });
export const onAgain = (step, phrase = "autopilot on") => `${step}, then send "${phrase}" again`;
const IN_GITHUB = "The owner merges the pull request in GitHub";
export const RESUME_OR_NEW = "resume the session or start a new one";
const NEW_SESSION = "start a new session";
const WAIT = "wait a moment";
const MAIN_THREAD = "go to the main thread of the session";
const TURN_END = "wait until this turn ends";
const NEW_LABEL = "If you sent this phrase yourself as a new message, tell the chief, so that the chief can report Codex's new label";
const UNREAD = unreadable("sage cannot read Codex's record of this session", "Ask for the merge again. If it refuses again, the owner merges the pull request in GitHub", RESUME_OR_NEW);
const MISSING = unreadable("Codex's record of this session is missing", IN_GITHUB, NEW_SESSION);
const NO_ACCESS = unreadable("sage has no permission to read Codex's record of this session", IN_GITHUB, NEW_SESSION);
const A_FOLDER = unreadable("Codex named a folder, not a file, as its record of this session", IN_GITHUB, NEW_SESSION);
const FILE_ERRORS = new Map([
  ["ENOENT", { words: "missing", refusal: MISSING }],
  ["EACCES", { words: "no permission", refusal: NO_ACCESS }],
  ["EPERM", { words: "no permission", refusal: NO_ACCESS }],
  ["EISDIR", { words: "a folder", refusal: A_FOLDER }],
]);
export const fileError = (error) => FILE_ERRORS.get(error?.code)?.words ?? (error?.code ? `file error ${error.code}` : String(error?.message ?? error));
const FORM = unreadable("sage does not know the form of Codex's record of this session", IN_GITHUB, NEW_SESSION);
const RESUME = 'Resume the session or start a new one, then the owner sends "autopilot on" again. Or the owner merges the pull request in GitHub';
const NO_MARK = unreadable("sage saved no note when this session started, so it cannot tell which of the owner's switches are from this start", RESUME, RESUME_OR_NEW);
const BAD_MARK = unreadable("sage's note of this session start does not match Codex's record of this session", RESUME, RESUME_OR_NEW);
export const NEW_ON = "also while Codex works: it counts once Codex's record shows it";

const BINDING = {
  "invalid-session-id": unreadable("Codex gave the hook no valid session id", RESUME, NEW_SESSION),
  "invalid-turn-id": unreadable("Codex gave the hook no valid turn id", RESUME, WAIT),
  "child-dispatch": unreadable("the phrase came from a subagent's thread", RESUME, MAIN_THREAD),
  "record-session-mismatch": unreadable("Codex's record names another session", RESUME, NEW_SESSION),
  "non-root-record": unreadable("Codex's record is the record of a subagent's thread, not of the session's main thread", RESUME, MAIN_THREAD),
  "mark-session-mismatch": BAD_MARK,
  "invalid-mark-source": BAD_MARK,
  "invalid-mark-pid": BAD_MARK,
  "invalid-mark-boundary": BAD_MARK,
  "mark-process-mismatch": unreadable("sage's note of this session start is from another Codex process", RESUME, RESUME_OR_NEW),
  "turn-start-indeterminate": unreadable("Codex's record shows the start of this turn more than once, so sage cannot tell where the turn started", RESUME, RESUME_OR_NEW),
  "turn-not-latest": unreadable("Codex's record shows a later turn after this one, so sage cannot tell which turn is the current one", RESUME, RESUME_OR_NEW),
  "turn-inactive": unreadable("Codex's record shows that this turn ended already", RESUME, WAIT),
  "turn-aborted": unreadable("Codex stopped this turn, for example because the owner pressed Esc", RESUME, WAIT),
  "competing-active-turn": unreadable("an earlier turn of this session never ended, so sage cannot tell which turn is the current one", RESUME, RESUME_OR_NEW),
  "turn-not-owner": () => ({ ...unreadable("Codex's record does not show that the owner started this turn, for example because an automation started it", RESUME, TURN_END)(), also: NEW_LABEL }),
  "turn-agent-started": unreadable("an agent started this turn, not the owner", RESUME, TURN_END),
  "phrase-not-owner": unreadable("Codex's record does not show this on phrase as a message that the owner sent to this chat", RESUME, TURN_END),
};
const OTHER_BINDING = unreadable("sage cannot tell that this on phrase is in the current turn of this session", RESUME, RESUME_OR_NEW);
export const bindingRefusal = (code) => (BINDING[code] ?? OTHER_BINDING)();

const RESOURCE = unreadable("Codex's record exceeds sage's safe reading budget", "Start a new session, or the owner merges the pull request in GitHub", NEW_SESSION);

function scan(path, project, { read, now, deadline, budget }) {
  let fd;
  try {
    fd = openSync(path, "r");
    const size = fstatSync(fd).size;
    const bytes = Buffer.alloc(budget.chunk);
    if (size) {
      if (read(fd, bytes, 0, 1, size - 1) !== 1) return UNREAD("the record got shorter while sage read it");
      if (bytes[0] !== 10) return { incomplete: true };
    }
    let offset = 0, length = 0, parts = [], lines = 0;
    while (offset < size) {
      if (now() >= deadline) return RESOURCE("scan deadline");
      const n = read(fd, bytes, 0, Math.min(bytes.length, size - offset), offset);
      if (n <= 0) return UNREAD("the record got shorter while sage read it");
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
        if (!isObject(entry) || !Object.hasOwn(PAYLOADS, entry.type) || !isObject(entry.payload)) return FORM(`line ${lines + 1} has an unknown type`);
        if (!PAYLOADS[entry.type](entry)) return FORM(`line ${lines + 1} has an unknown payload`);
        if (entry.type === "session_meta" && !RECORD_VERSION.test(String(entry.payload.cli_version))) {
          return unreadable(`this session runs Codex ${entry.payload.cli_version}, and sage reads the records of Codex ${RECORD_RANGE} only`, "Start a new session with Codex 0.164 or later, or the owner merges the pull request in GitHub", "start a new session with Codex 0.164 or later")();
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
    return FILE_ERRORS.get(error?.code)?.refusal() ?? UNREAD(fileError(error));
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export function readRecord(path, { pause = sleep, read = readSync, now = () => performance.now(), budget: overrides = {} } = {}) {
  if (typeof path !== "string" || !path) return unreadable("Codex keeps no record of this session, so sage cannot read the owner's autopilot switch", IN_GITHUB, RESUME_OR_NEW)();
  const budget = { ...RECORD_BUDGET, ...overrides };
  const deadline = now() + budget.milliseconds;
  for (let attempt = 0; ; attempt++) {
    const record = { trigger: new Map(), opener: new Map(), agentOpened: new Set(), lastUser: new Map(), calls: new Map(), aborted: new Set(), switches: [], start: 0, turns: new Map(), active: new Set() };
    let values = 0, facts = 0, asked;
    const retain = (...items) => {
      const bytes = items.reduce((sum, item) => sum + (typeof item === "string" ? item.length * 2 : isObject(item) || Array.isArray(item) ? JSON.stringify(item).length * 2 : 8), 64);
      if (facts + 1 > budget.facts) return RESOURCE(`projection exceeds ${budget.facts} facts`);
      if (values + bytes > budget.values) return RESOURCE(`projection exceeds ${budget.values} value bytes`);
      facts++;
      values += bytes;
    };
    const project = (entry, i) => {
      const p = entry.payload;
      if (entry.type === "realtime_item") {
        const off = spokenOff(p);
        if (!off) return;
        const failed = retain(off.phrase, off.text); if (failed) return failed;
        record.switches.push({ i, phrase: off.phrase, text: detached(off.text), textOnly: true });
        return;
      }
      if (entry.type === "session_meta") {
        const failed = retain(p.id); if (failed) return failed;
        record.session = detached(p.id);
        record.fork = p.forked_from_id != null;
        record.root = !(isObject(p.source) && (Object.hasOwn(p.source, "subagent") || Object.hasOwn(p.source, "internal")));
        record.start = i + 1;
        record.capacity = record.capacityFault = record.asked = asked = undefined;
        record.main = (p.agent_path == null || p.agent_path === "/root") && (p.session_id == null || p.session_id === p.id);
        record.turns.clear();
        record.active.clear();
      }
      if (entry.type === "event_msg" && p.type === "task_started") {
        if (!dispatchId(p.turn_id)) return FORM("invalid task_started turn id");
        if (!record.turns.has(p.turn_id)) { const failed = retain(p.turn_id, p.turn_id, p.turn_id); if (failed) return failed; }
        record.turns.set(detached(p.turn_id), record.turns.has(p.turn_id) ? null : i);
        record.latestStart = i;
        record.direct = ["user", "composer", "remote_ios"].includes(p.turn_attribution?.turn_trigger)
          && (p.turn_attribution.turn_id === undefined || p.turn_attribution.turn_id === p.turn_id);
        record.active.add(detached(p.turn_id));
        record.trigger.set(detached(p.turn_id), origin(p.turn_attribution));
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
      const said = entry.type === "response_item" && (user || p.type === "agent_message") && typeof turn === "string" && !context;
      if (said && !record.opener.has(turn)) {
        const failed = retain(turn, turn, turn); if (failed) return failed;
        record.opener.set(detached(turn), i);
        if (!user) record.agentOpened.add(detached(turn));
      }
      const message = userMessage(entry);
      if (entry.type === "response_item" && ((user && !context) || p.type === "agent_message")) {
        const kinds = p.internal_chat_message_metadata_passthrough?.content_item_kinds;
        const target = message?.owner && message.textOnly && p.content.length === 1
          && Array.isArray(kinds) && kinds.length === 1 && kinds[0] === "user.text" && capacityTarget(message.text);
        record.capacity = target ? { i, target } : undefined;
        record.capacityFault = message?.owner ? capacityFault(message.text) : undefined;
      }
      if (message?.owner && /\d/.test(message.text)) {
        asked = detached({ i, turn, text: message.text, number: capacityNumber(message.text), again: Boolean(capacityTarget(message.text)) });
      }
      if (message?.delivery && asked?.turn === p.turn_id) asked.delivery = { text: message.text, thread: p.thread_id, client: p.item.client_id };
      if (asked && ownerSent(record, asked)) record.asked = asked;
      if (message?.delivery && record.capacity && capacityTarget(message.text) !== record.capacity.target) record.capacity = undefined;
      if (entry.type === "event_msg" && p.type === "user_message" && record.capacity
        && capacityTarget(p.message) !== record.capacity.target) record.capacity = undefined;
      const phrase = message && exactPhrase(message.text);
      if (said && user) record.lastUser.set(detached(turn), { i, phrase });
      if (message?.delivery) {
        const delivered = record.switches.findLast((s) => s.turn === p.turn_id && s.i === record.lastUser.get(p.turn_id)?.i);
        if (delivered && !delivered.delivery) {
          const failed = retain(message.text, p.thread_id, p.item.client_id); if (failed) return failed;
          delivered.delivery = detached({ text: message.text, thread: p.thread_id, client: p.item.client_id });
        }
      }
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
    if (attempt === RETRIES) return unreadable("Codex is still writing its record of this session", "Ask for the merge again in a moment", WAIT, RESUME_OR_NEW)("the last line is incomplete");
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

export function capacityOwner(record, mark, request) {
  const { turn, pid, target, callId } = request;
  if (!record.capacity || !record.main || !record.direct || mark?.pid !== pid || record.capacity.target !== target) return false;
  const binding = dispatchBinding(record, mark, request), { i } = record.capacity;
  return !binding.refused && binding.turnStart >= mark.lines && i > binding.turnStart
    && turnCounts(record, turn) === "person" && record.opener.get(turn) === i
    && (!record.calls.has(callId) || callInRecord(record, callId, i + 1));
}

function capacityForm(record, { turn, target }) {
  const { number, again } = record.asked?.turn === turn ? record.asked : {};
  const n = number ?? (["string", "number"].includes(typeof target) ? capacityTarget(`${CAPACITY_PHRASE} ${target}`) : undefined);
  return { form: `${CAPACITY_PHRASE} ${n ?? "<n>"}`, own: n ? "" : ", with the owner's own number in place of <n>", again };
}

export function capacityRefusal(record, mark, request) {
  const { turn, pid, target } = request;
  const code = () => dispatchBinding(record, mark, request).refused ?? (mark.pid !== pid ? "mark-process-mismatch" : undefined)
    ?? (record.agentOpened.has(turn) ? "turn-agent-started" : record.trigger.get(turn)?.code);
  const unbound = record.refused ? record : markRefusal(record, mark) ?? (code() && bindingRefusal(code()));
  const { form, own, again } = capacityForm(record, request);
  if (unbound) return `${unbound.cause}. The owner can ${again ? onAgain(unbound.onStep, form) : `${unbound.onStep}, then send "${form}"${own}`}`;
  if (record.direct && record.capacityFault) return `${record.capacityFault}. The owner sends one message with only this form: “${form}”${own}`;
  if (record.capacity && record.capacity.target !== target) return `the owner's message asks for ${record.capacity.target}, and the call has another number. Call config again with ${record.capacity.target}`;
  return `sage does not see the request as one direct message that started this turn: a queued message, a message during a turn, and one with a picture or a file do not count. When no turn runs, the owner sends only “${form}”${own}`;
}

export const validKey = (key) => isObject(key) && dispatchId(key.turn) && Number.isInteger(key.from) && key.from >= 0;
const NONE = "the owner has not turned autopilot on, with sage mode on, since this session started";

export function hookOn(record, turn, mark, { session, pid, previous, phrase = "autopilot on" } = {}) {
  if (!dispatchId(turn)) return { why: bindingRefusal("invalid-turn-id") };
  if (!record.root) return { why: bindingRefusal("non-root-record") };
  const notOwner = record.agentOpened.has(turn) ? "turn-agent-started" : record.trigger.get(turn)?.code;
  if (notOwner) return { why: bindingRefusal(notOwner) };
  const unmarked = markRefusal(record, mark);
  if (unmarked) return { why: unmarked };
  if (!record.opener.has(turn)) return { key: { turn, from: record.lines } };
  const last = record.lastUser.get(turn);
  const recordedOpener = previous?.turn !== turn && last?.phrase === phrase && last.i === record.opener.get(turn);
  const code = turnBinding(record, mark, { session, turn }).refused ?? (mark.pid !== pid ? "mark-process-mismatch" : undefined);
  if (code) return { why: bindingRefusal(code) };
  if (!recordedOpener) return { key: { turn, from: record.lines }, steer: true };
  const key = { turn, from: last.i };
  const replay = autopilotSwitch(record, mark, key);
  return replay.on ? { key } : { why: bindingRefusal("phrase-not-owner") };
}

const delivered = (record, { text, delivery }) => dispatchId(record.session) && delivery?.thread === record.session && delivery.text === text && dispatchId(delivery.client);

const turnCounts = (record, turn) => !record.agentOpened.has(turn) && record.trigger.get(turn)?.counts;

function ownerSent(record, s) {
  const counts = turnCounts(record, s.turn);
  return Boolean(counts) && ((counts === "person" && record.opener.get(s.turn) === s.i) || delivered(record, s));
}

const ownerOn = (record, s) => s.textOnly && ownerSent(record, s);

function markRefusal(record, mark) {
  if (!isObject(mark)) return NO_MARK();
  if (!Number.isInteger(mark.lines) || mark.lines < 0 || mark.lines > record.lines) return BAD_MARK();
  return undefined;
}

export function autopilotSwitch(record, mark, key) {
  const unmarked = markRefusal(record, mark);
  if (unmarked) return unmarked;
  const from = mark.lines;
  if (!validKey(key)) return { on: false, reason: `sage's mode file of this session has no saved place for the owner's "autopilot on", because it is from before a sage update` };
  const state = mark.sage === true ? { sage: true } : {};
  let counted = false, latest;
  for (const s of record.switches) {
    if (s.i < record.start) continue;
    const change = PHRASES[s.phrase];
    if (change?.autopilot) {
      const current = s.turn === key.turn && s.i >= key.from && s.i >= from;
      if (current) latest = s;
      if (!ownerOn(record, s)) continue;
      if (!current) {
        if (change.sage) state.sage = true;
        continue;
      }
    }
    switchModes({ owner: true, text: s.phrase, all: s.phrase }, state, { autopilotOn: () => "" });
    counted ||= state.autopilot === true;
  }
  if (state.autopilot === true) return { on: true };
  if (!latest) return { on: false, reason: `Codex's record shows no "autopilot on" of the owner at or after sage's saved place in its turn, since this session started` };
  if (ownerOn(record, latest)) return { on: false, reason: counted ? "the owner's latest autopilot switch is off" : NONE };
  if (latest.textOnly && turnCounts(record, latest.turn) && !delivered(record, latest)) {
    return { on: false, reason: `Codex's record shows the owner's latest "autopilot on" without the record of its delivery (a completed message of this chat, with the same text and a client message id)` };
  }
  return { on: false, reason: NONE };
}

export const turnAborted = (record, turn) =>
  record.aborted.has(turn);
