import { tempDir } from "./test-env.mjs";
import "./fixtures/codex-long-record.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const PLUGIN = fileURLToPath(new URL("../plugins/sage-codex", import.meta.url));
const { readRecord, autopilotSwitch, hookOn, turnAborted, dispatchBinding, bindingRefusal } = await import(join(PLUGIN, "hooks/owner-record.mjs"));
const onRefusal = (...args) => hookOn(...args).why;
const onCause = (...args) => onRefusal(...args)?.cause;
const NOT_OWNER = "Codex's record does not show that the owner started this turn, for example because an automation started it";
const AGENT_STARTED = "an agent started this turn, not the owner";
const NOT_SENT = "Codex's record does not show this on phrase as a message that the owner sent to this chat";
const { exactPhrase, switchModes } = await import(join(PLUGIN, "core/index.mjs"));
const { markFile } = await import(join(PLUGIN, "hooks/hook-state.mjs"));
const { modeDirectory } = await import(join(PLUGIN, "hooks/sage-codex-hook.mjs"));
const { stateKey } = await import(join(PLUGIN, "hooks/hook-state.mjs"));
const { install: installHooks } = await import(join(PLUGIN, "hooks/entries.mjs"));
const RECORDS = JSON.parse(readFileSync(fileURLToPath(new URL("./fixtures/codex-owner-records.json", import.meta.url)), "utf8"));

const SCRATCH = tempDir("sage-autopilot-record-");
process.on("exit", () => rmSync(SCRATCH, { recursive: true, force: true }));
process.env.HOME = SCRATCH;
process.env.SAGE_HOME = join(SCRATCH, "sage");
process.env.CODEX_HOME = join(SCRATCH, "codex");
let files = 0;
function recordFile(lines, end = "\n") {
  const file = join(SCRATCH, `record-${++files}.jsonl`);
  writeFileSync(file, lines.map((line) => (typeof line === "string" ? line : JSON.stringify(line))).join("\n") + end);
  return file;
}
const read = (lines, options) => readRecord(recordFile(lines), options);
const BOTH_ON = "sage mode and autopilot on";
const latestKey = (record) => { const s = record.switches.findLast((s) => s.phrase === "autopilot on" || s.phrase === BOTH_ON); return s ? { turn: s.turn, from: s.i } : { turn: "no-on-yet", from: record.lines }; };
const sw = (record, mark, key = latestKey(record)) => autopilotSwitch(record, mark, key);
const decide = (lines, from = 0, key) => {
  const record = read(lines);
  return record.refused ? { refused: record.refused } : sw(record, { lines: from }, key);
};
const ON = { on: true };
const NONE = { on: false, reason: "the owner has not turned autopilot on, with sage mode on, since this session started" };
const OFF = { on: false, reason: "the owner's latest autopilot switch is off" };
const WAIT = { on: false, reason: `Codex's record shows no "autopilot on" of the owner at or after sage's saved place in its turn, since this session started` };
const UNDELIVERED = { on: false, reason: `Codex's record shows the owner's latest "autopilot on" without the record of its delivery (a completed message of this chat, with the same text and a client message id)` };
const REFUSED_ORIGINS = ["automation_cron_scheduled", "automation_heartbeat_scheduled", "goal", "app_tool_send_message"];
const IN_GITHUB = "The owner merges the pull request in GitHub";
const FORM = (detail) => ({ refused: `sage does not know the form of Codex's record of this session. ${IN_GITHUB} (${detail})` });
const RESUME = 'Resume the session or start a new one, then the owner sends "autopilot on" again. Or the owner merges the pull request in GitHub';
const AGAIN = "resume the session or start a new one";
const markRefused = (cause) => ({ refused: `${cause}. ${RESUME}`, cause, onStep: AGAIN, startStep: AGAIN });
const NO_MARK = markRefused("sage saved no note when this session started, so it cannot tell which of the owner's switches are from this start");
const BAD_MARK = markRefused("sage's note of this session start does not match Codex's record of this session");
const VERSION = (version) => ({ refused: `this session runs Codex ${version}, and sage reads the records of Codex 0.164 and later only. Start a new session with Codex 0.164 or later, or the owner merges the pull request in GitHub` });
function assertPlain(text) {
  assert.doesNotMatch(text.replace(/ \([^()]*\)$/, ""), /session_meta|\bline \d|partial|unknown type|ENOENT|EACCES/, text);
  for (const sentence of text.replace(/ \([^()]*\)$/, "").split(/(?<=\.) /)) assert.ok(sentence.split(" ").length <= 25, sentence);
}
function assertOwnerText({ cause, onStep, startStep, also }, label) {
  for (const text of [cause, onStep, startStep, ...(also === undefined ? [] : [also])]) {
    assert.equal(typeof text, "string", label);
    assert.doesNotMatch(text, /\b[a-z]+(?:-[a-z]+)+\b|\(|session_meta|\bE[A-Z]{3,}\b/, `${label}: ${text}`);
    assertPlain(text);
  }
}

const real = RECORDS["exec-on"];
const META = real[0];
const ownerLine = real.find((o) => o.payload.role === "user" && o.payload.internal_chat_message_metadata_passthrough?.content_item_kinds?.[0] === "user.text");
const startLine = real.find((o) => o.payload.type === "task_started");
const TURN = startLine.payload.turn_id;
const started = (turn, trigger) => ({ ...startLine, payload: { ...startLine.payload, turn_id: turn, root_turn_id: turn, turn_attribution: { ...startLine.payload.turn_attribution, turn_id: turn, root_turn_id: turn, turn_trigger: trigger } } });
const owner = (turn, text, provenance = ["user"]) => ({ ...ownerLine, payload: { ...ownerLine.payload, content: provenance.map((_, i) => ({ type: "input_text", text: i ? "" : text })),
  internal_chat_message_metadata_passthrough: { ...ownerLine.payload.internal_chat_message_metadata_passthrough, turn_id: turn, content_item_metadata: provenance.map((type) => ({ provenance: { type } })) } } });
const meta = (cli_version) => ({ ...META, payload: { ...META.payload, cli_version } });

test("T1329: recorded opener activation requires current owner authority and a matching start", () => {
  const lines = [META, started(TURN, "composer"), owner(TURN, "autopilot on")];
  const mark = { session: META.payload.id, source: "startup", pid: 4242, lines: 1, sage: true };
  const expected = { session: META.payload.id, pid: 4242 };
  assert.equal(onRefusal(read(lines), TURN, mark, expected), undefined);
  for (const [first, phrase] of [["autopilot on", BOTH_ON], [BOTH_ON, "autopilot on"]]) {
    const record = read([META, started(TURN, "composer"), owner(TURN, first)]);
    const { key } = hookOn(record, TURN, mark, { ...expected, phrase });
    assert.deepEqual(autopilotSwitch(record, mark, key), WAIT, "F-T1526-2: a different on cannot reuse a valid opener");
  }
  assert.equal(onRefusal(read(lines), TURN, { ...mark, source: "resume", lines: 2 }, expected), undefined, "sole pre-mark active turn with a fresh opener");
  const afterWait = structuredClone(lines);
  afterWait.splice(2, 0, owner(TURN, "WAIT"));
  assert.deepEqual(hookOn(read(afterWait), TURN, mark, expected), { key: { turn: TURN, from: 4 }, steer: true }, "F-T1352-1: an on after an ordinary opener is an earlier message, so this prompt is a new steer");
  assert.deepEqual(hookOn(read([...lines, owner(TURN, "autopilot off"), owner(TURN, "autopilot on")]), TURN, mark, expected), { key: { turn: TURN, from: 5 }, steer: true }, "F-T1352-1: off then another on in the same turn: the recorded on is earlier, and this prompt is a new steer");
  for (const [name, change] of [
    ["completed", rows => rows.push({ type: "event_msg", payload: { type: "task_complete", turn_id: TURN } })],
    ["cancelled", rows => rows.push({ type: "event_msg", payload: { type: "turn_aborted", turn_id: TURN } })],
    ["agent origin", rows => { rows[1].payload.turn_attribution.initiating_agent_path = "/root/agent"; }],
    ["missing origin", rows => { delete rows[1].payload.turn_attribution; }],
    ["unsupported origin", rows => { rows[1].payload.turn_attribution.turn_trigger = "goal"; }],
    ["non-root record", rows => { rows[0].payload.source = { subagent: {} }; }],
    ["mixed provenance", rows => { rows[2] = owner(TURN, "autopilot on", ["user", "harness"]); }],
    ["missing provenance", rows => { delete rows[2].payload.internal_chat_message_metadata_passthrough.content_item_metadata; }],
    ["image content", rows => { rows[2].payload.content.push({ type: "input_image", image_url: "fixture" }); rows[2].payload.internal_chat_message_metadata_passthrough.content_item_metadata.push({ provenance: { type: "user" } }); }],
  ]) {
    const rows = structuredClone(lines);
    change(rows);
    assert.ok(onRefusal(read(rows), TURN, mark, expected), name);
  }
  for (const changed of [undefined, { ...mark, session: "other" }, { ...mark, pid: 4243 }, { ...mark, source: "compact" }, { ...mark, lines: 3 }, { ...mark, lines: -1 }, { ...mark, lines: 4 }]) {
    assert.ok(onRefusal(read(lines), TURN, changed, expected), JSON.stringify(changed));
  }
  assert.ok(onRefusal(read(lines), TURN, mark, { ...expected, session: "other" }));
});

const SYNTHETIC = { session: "synthetic-session", turn: "synthetic-turn", callId: "synthetic-call" };
const BINDING_CASES = (({ turn, callId }) => [
    ["invalid-session-id", (r, m, d) => { d.session = undefined; }],
    ["invalid-turn-id", (r, m, d) => { d.turn = "bad/turn"; }],
    ["invalid-call-id", (r, m, d) => { d.callId = "bad/call"; }],
    ["child-dispatch", (r, m, d) => { d.child = true; }],
    ["record-session-mismatch", r => { r.session = "another-session"; }],
    ["record-session-mismatch", r => { delete r.session; }],
    ["non-root-record", r => { r.root = false; }],
    ["non-root-record", r => { delete r.root; }],
    ["mark-session-mismatch", (r, m) => { m.session = "another-session"; }],
    ["invalid-mark-source", (r, m) => { m.source = "compact"; }],
    ["invalid-mark-pid", (r, m) => { m.pid = 0; }],
    ["invalid-mark-pid", (r, m) => { delete m.pid; }],
    ["invalid-mark-boundary", (r, m) => { m.lines = -1; }],
    ["invalid-mark-boundary", (r, m) => { m.lines = 11; }],
    ["turn-start-indeterminate", r => { r.turns.delete(turn); }],
    ["turn-start-indeterminate", r => { r.turns.set(turn, null); }],
    ["turn-not-latest", r => { r.latestStart = 6; }],
    ["turn-inactive", r => { r.active.delete(turn); }],
    ["turn-aborted", r => { r.aborted.add(turn); }],
    ["competing-active-turn", r => { r.active.add("other"); r.turns.set("other", 4); }],
    ["competing-active-turn", r => { r.active.add("other"); r.turns.set("other", null); }],
    ["competing-active-turn", r => { r.active.add("other"); }],
    ["call-before-turn", r => { r.calls.set(callId, 4); }],
])(SYNTHETIC);
const syntheticRecord = () => ({ session: SYNTHETIC.session, root: true, lines: 10, latestStart: 5, turns: new Map([[SYNTHETIC.turn, 5]]), active: new Set([SYNTHETIC.turn]), aborted: new Set(), calls: new Map() });

test("T1261: binding refusal codes disclose only the failed predicate", () => {
  const { session, turn, callId } = SYNTHETIC;
  for (const lines of [4, 6]) for (const [refused, change] of BINDING_CASES) {
    const record = syntheticRecord();
    const mark = { session, source: "startup", pid: 4242, lines };
    const dispatch = { session, turn, callId };
    assert.deepEqual(dispatchBinding(record, mark, dispatch), { turnStart: 5 }, "an absent nested call row is allowed");
    change(record, mark, dispatch);
    assert.deepEqual(dispatchBinding(record, mark, dispatch), { refused }, refused);
  }
});

test("F-T1358-1: each binding code of a refused on phrase reaches the owner as plain words with one step, from one table, never as a code", () => {
  const other = bindingRefusal("a-code-that-no-check-gives");
  assertOwnerText(other, "an unknown code");
  const dispatchOnly = new Set(["invalid-call-id", "call-before-turn"]);
  for (const code of new Set([...BINDING_CASES.map(([code]) => code), "mark-process-mismatch", "turn-not-owner", "turn-agent-started", "phrase-not-owner"])) {
    const row = bindingRefusal(code);
    assertOwnerText(row, code);
    if (!dispatchOnly.has(code)) assert.notEqual(row.cause, other.cause, `${code} has its own row`);
  }
  const hook = (change = () => {}, pid = 4242) => {
    const record = { ...syntheticRecord(), opener: new Map([[SYNTHETIC.turn, 5]]), trigger: new Map([[SYNTHETIC.turn, { counts: "person" }]]), agentOpened: new Set(), lastUser: new Map(), switches: [] };
    const mark = { session: SYNTHETIC.session, source: "startup", pid: 4242, lines: 4 };
    const dispatch = { ...SYNTHETIC };
    change(record, mark, dispatch);
    return hookOn(record, dispatch.turn, mark, { session: dispatch.session, pid });
  };
  assert.deepEqual(hook(), { key: { turn: SYNTHETIC.turn, from: 10 }, steer: true }, "the synthetic turn is accepted before each change");
  const refusals = [...BINDING_CASES.filter(([code]) => !["child-dispatch", ...dispatchOnly].includes(code)).map(([code, change]) => [code, hook(change).why]), ["mark-process-mismatch", hook(undefined, 4243).why]];
  for (const [code, why] of refusals) {
    assertOwnerText(why, code);
    assert.ok(!JSON.stringify([why.cause, why.onStep]).includes(code), `${code}: no code in the owner's text`);
  }
});

test("T1087: root dispatch evidence uses recorded lifecycle and startup boundaries", () => {
  const session = META.payload.id, callId = "nested-id";
  const mark = { session, source: "startup", lines: 1, pid: 4242 };
  const binding = { session, turn: TURN, callId };
  const base = [META, started(TURN, "composer")];
  assert.deepEqual(dispatchBinding(read(base), mark, binding), { turnStart: 1 });
  for (const source of ["resume", "clear", "fork"]) assert.deepEqual(dispatchBinding(read(base), { ...mark, source }, binding), { turnStart: 1 });
  for (const terminal of ["task_complete", "turn_aborted"]) {
    assert.deepEqual(dispatchBinding(read([...base, { type: "event_msg", payload: { type: terminal, turn_id: TURN } }]), mark, binding), { refused: "turn-inactive" });
  }
  assert.deepEqual(dispatchBinding(read(base), { ...mark, lines: 2 }, binding), { turnStart: 1 });
  assert.deepEqual(dispatchBinding(read([...base, started(TURN, "composer")]), mark, binding), { refused: "turn-start-indeterminate" });
  assert.deepEqual(dispatchBinding(read([...base, started("another", "composer")]), mark, binding), { refused: "turn-not-latest" });
  assert.deepEqual(dispatchBinding(read([...base, started("another", "composer"), { type: "event_msg", payload: { type: "task_complete", turn_id: "another" } }]), mark, binding), { refused: "turn-not-latest" });
  const child = { ...META, payload: { ...META.payload, source: { subagent: { thread_spawn: {} } } } };
  assert.deepEqual(dispatchBinding(read([child, base[1]]), mark, binding), { refused: "non-root-record" });
  const call = { type: "response_item", payload: { type: "function_call", call_id: callId } };
  assert.deepEqual(dispatchBinding(read([META, call, base[1]]), mark, binding), { refused: "call-before-turn" });
  assert.deepEqual(dispatchBinding(read([...base, call]), mark, binding), { turnStart: 1 });
});

test("F-T1087-1: active-turn ambiguity starts at the startup boundary", () => {
  const session = META.payload.id, binding = { session, turn: TURN, callId: "resumed-nested" };
  const mark = { session, source: "resume", lines: 2, pid: 4242 };
  const history = [META, started("unfinished-history", "composer")];
  assert.deepEqual(dispatchBinding(read([...history, started(TURN, "composer")]), mark, binding), { turnStart: 2 });
  assert.deepEqual(dispatchBinding(read([...history, started(TURN, "composer")]), { ...mark, lines: 1 }, binding), { refused: "competing-active-turn" });
  assert.deepEqual(dispatchBinding(read([...history, started("current-other", "composer"), started(TURN, "composer")]), mark, binding), { refused: "competing-active-turn" });
  assert.deepEqual(dispatchBinding(read([...history, started("unfinished-history", "composer"), started(TURN, "composer")]), mark, binding), { refused: "competing-active-turn" });
});
function withMode(lines) {
  const first = lines.findIndex((o) => o.payload.type === "task_started");
  return [...lines.slice(0, first), started("mode-turn", lines[first].payload.turn_attribution.turn_trigger), owner("mode-turn", "sage mode"), ...lines.slice(first)];
}

test("T1275: a sole active pre-mark turn keeps fresh owner authorization", () => {
  const lines = [META, started(TURN, "composer"), owner(TURN, "autopilot on")];
  const mark = { session: META.payload.id, source: "resume", lines: 2, pid: 4242, sage: true };
  const record = read(lines);
  assert.deepEqual(sw(record, mark), ON);
  assert.deepEqual(dispatchBinding(record, mark, { session: META.payload.id, turn: TURN, callId: "nested-resume" }), { turnStart: 1 });
  assert.deepEqual(sw(record, { ...mark, lines: 3 }), WAIT, "approval before the mark is stale");
});

test("T1275: two pre-mark active turns remain ambiguous", () => {
  const lines = [META, started("other", "composer"), started(TURN, "composer"), owner(TURN, "autopilot on")];
  const mark = { session: META.payload.id, source: "resume", lines: 3, pid: 4242, sage: true };
  const record = read(lines);
  assert.deepEqual(sw(record, mark), ON);
  assert.deepEqual(dispatchBinding(record, mark, { session: META.payload.id, turn: TURN, callId: "nested-resume" }), { refused: "competing-active-turn" });
});
let turns = 0;
const turn = (trigger, ...texts) => texts.flatMap((text) => { const id = `turn-${++turns}`; return [started(id, trigger), owner(id, text)]; });

test("real records of the proof: on counts only from the owner, in a turn that a person started, after the session start", () => {
  assert.deepEqual(decide(withMode(RECORDS["exec-on"])), ON, "codex exec with the on phrase as its prompt, after the mode phrase");
  assert.deepEqual(decide(RECORDS["exec-on"]), NONE, "the same record without the mode phrase: sage mode is off, so the on is no switch");
  assert.deepEqual(decide(withMode(RECORDS["tui-on-then-off"])), OFF, "TUI: on, then off typed with Enter in the same turn");
  assert.deepEqual(decide(withMode(RECORDS["tui-on-then-esc"])), ON, "TUI: on, then Esc");
  assert.deepEqual(decide(withMode(RECORDS["queue-on"])), ON, "the on phrase sent with codex queue to this chat, and its delivery recorded (owner G415)");
  assert.deepEqual(decide(withMode(RECORDS["hook-text-on"])), WAIT, "the on phrase as hook context and as a Stop continuation (harness)");
  assert.deepEqual(decide(withMode(RECORDS["goal-on"])), WAIT, "a /goal whose text is the on phrase: turn trigger goal, and no owner message");
  assert.deepEqual(decide(withMode(RECORDS.fork)), WAIT, "a fork record starts fresh: the parent's on is not in it");
});

test("G415: an on from this chat's queue counts only with Codex's record of its delivery to this turn; the hook's replay and the merge recheck agree", () => {
  const lines = withMode(RECORDS["queue-on"]);
  const session = lines[0].payload.id;
  const at = (test) => lines.findIndex(test);
  const start = at((o) => o.payload.type === "task_started" && o.payload.turn_attribution.turn_trigger === "queue");
  const opener = at((o) => o.payload.role === "user" && o.payload.content?.[0]?.text === "autopilot on");
  const delivery = at((o) => o.payload.item?.type === "UserMessage" && o.payload.item.content[0].text === "autopilot on");
  const queueTurn = lines[start].payload.turn_id;
  assert.deepEqual([lines[start].payload.turn_attribution.parent_turn_id, lines[start].payload.turn_attribution.initiating_agent_path, opener, delivery, lines[delivery].payload.thread_id, lines[delivery].payload.turn_id],
    [null, null, start + 3, start + 4, session, queueTurn], "the real fixture: a root queue turn, its user message, then its completed UserMessage in this chat");
  assert.equal(typeof lines[delivery].payload.item.client_id, "string");
  const markAfterOpenModeTurn = { session, source: "resume", pid: 4242, lines: 2, sage: true };
  const caller = { session, pid: 4242 };
  const mergeRecheckOfWholeRecord = (rows) => decide(rows, 0, { turn: queueTurn, from: start + 1 });
  const hookReplayOfRunningTurn = (rows) => onRefusal(read(rows.slice(0, rows.length - (lines.length - delivery - 1))), queueTurn, markAfterOpenModeTurn, caller);
  const text = (row, value) => { row.payload.content[0].text = value; };
  const delivered = (row, value) => { row.payload.item.content[0].text = value; };
  assert.deepEqual(mergeRecheckOfWholeRecord(lines), ON, "the merge recheck accepts the delivered queued on");
  assert.equal(hookReplayOfRunningTurn(lines), undefined, "the hook's replay accepts it");
  for (const [name, change, expected, hookSees] of [
    ["extra words", (rows) => { text(rows[opener], "autopilot on please"); delivered(rows[delivery], "autopilot on please"); }, WAIT, "undefined"],
    ["a near phrase", (rows) => { text(rows[opener], "autopilot onn"); delivered(rows[delivery], "autopilot onn"); }, WAIT, "undefined"],
    ["a message to another chat", (rows) => { rows[delivery].payload.thread_id = "01a1b708-0000-7000-8000-000000000000"; }, UNDELIVERED],
    ["no completed UserMessage", (rows) => { rows.splice(delivery, 1); }, UNDELIVERED],
    ["a completed UserMessage with other text", (rows) => { delivered(rows[delivery], "fixture HELLO"); }, UNDELIVERED],
    ["a completed UserMessage of another turn", (rows) => { rows[delivery].payload.turn_id = "01a1b708-0b43-7e12-bce7-ffbb5407bff9"; }, UNDELIVERED],
    ["no client message id", (rows) => { delete rows[delivery].payload.item.client_id; }, UNDELIVERED],
    ["an invalid client message id", (rows) => { rows[delivery].payload.item.client_id = "bad/id"; }, UNDELIVERED],
    ["an empty client message id", (rows) => { rows[delivery].payload.item.client_id = ""; }, UNDELIVERED],
    ["another message completed first", (rows) => { rows.splice(delivery, 0, structuredClone(rows[delivery])); delivered(rows[delivery], "fixture HELLO"); }, UNDELIVERED],
    ["the completed message before the opening message", (rows) => { rows.splice(opener, 0, rows.splice(delivery, 1)[0]); }, UNDELIVERED],
    ["a queue turn with a parent", (rows) => { rows[start].payload.turn_attribution.parent_turn_id = "parent"; }, NONE],
    ["a queue turn that an agent started", (rows) => { rows[start].payload.turn_attribution.initiating_agent_path = "/root/agent"; }, NONE],
    ["an opening message of mixed provenance", (rows) => { rows[opener].payload.internal_chat_message_metadata_passthrough.content_item_metadata = [{ provenance: { type: "user" } }, { provenance: { type: "harness" } }]; }, WAIT],
    ...REFUSED_ORIGINS.map((trigger) => [`a delivered turn with the origin ${trigger}`, (rows) => { rows[start].payload.turn_attribution.turn_trigger = trigger; }, NONE]),
  ]) {
    const rows = structuredClone(lines);
    change(rows);
    assert.deepEqual(mergeRecheckOfWholeRecord(rows), expected, `merge recheck: ${name}`);
    assert.equal(typeof hookReplayOfRunningTurn(rows), hookSees ?? "object", `hook: ${name}${hookSees ? " (another message opened the turn, so the hook keys the next message, which the merge recheck then needs)" : ""}`);
  }
  assertPlain(UNDELIVERED.reason);
  for (const [field, value, cause] of [["parent_turn_id", "/root/agent", AGENT_STARTED], ["initiating_agent_path", "/root/agent", AGENT_STARTED],
    ...REFUSED_ORIGINS.map((trigger) => ["turn_trigger", trigger, NOT_OWNER])]) {
    const rows = structuredClone(lines.slice(0, start + 1));
    rows[start].payload.turn_attribution[field] = value;
    assert.equal(onCause(read(rows), queueTurn, markAfterOpenModeTurn, caller), cause, `${field} ${value}: the hook refuses before Codex records the message`);
  }
  assert.equal(onRefusal(read(lines.slice(0, start + 1)), queueTurn, markAfterOpenModeTurn, caller), undefined, "a root queue turn before Codex records the message: the merge recheck decides");
  assert.deepEqual(decide([...lines, ...turn("queue", "autopilot off")]), OFF, "the off phrase from the queue still counts");
});

test("G415, T763 note 2: each queued delivery is keyed by its own turn and the saved on turn; a second queued on cannot reuse the first one's delivery record", () => {
  const lines = withMode(RECORDS["queue-on"]);
  const session = lines[0].payload.id;
  const start = lines.findIndex((o) => o.payload.type === "task_started" && o.payload.turn_attribution.turn_trigger === "queue");
  const first = lines[start].payload.turn_id, second = "01a1b708-0d00-7000-8000-000000000002";
  const end = lines.findIndex((o) => o.payload.type === "task_complete" && o.payload.turn_id === first);
  const isDelivery = (o) => o.payload.item?.type === "UserMessage" && o.payload.item.content[0].text === "autopilot on";
  const firstDelivery = lines.find(isDelivery);
  const block = JSON.parse(JSON.stringify(lines.slice(start, end + 1)).replaceAll(first, second));
  const at = block.findIndex(isDelivery);
  const secondKey = { turn: second, from: lines.length };
  assert.deepEqual(decide([...lines, ...block], 0, secondKey), ON, "a second delivery counts for its own saved turn");
  assert.deepEqual(decide([...lines, ...block.slice(0, at)], 0, secondKey), UNDELIVERED, "the first turn's on is before the key: it does not stand in for the second");
  const reused = [...lines, ...block.slice(0, at), firstDelivery, ...block.slice(at + 1)];
  assert.deepEqual(decide(reused, 0, secondKey), UNDELIVERED, "the merge recheck: the second turn has only the first turn's delivery record");
  const markAfterOpenModeTurn = { session, source: "resume", pid: 4242, lines: 2, sage: true };
  assert.equal(onCause(read(reused.slice(0, lines.length + at + 1)), second, markAfterOpenModeTurn, { session, pid: 4242 }), NOT_SENT, "the hook's replay of the second turn");
  const moved = [...lines, ...block.slice(0, at), { ...firstDelivery, payload: { ...firstDelivery.payload, turn_id: second } }, ...block.slice(at + 1)];
  assert.deepEqual(decide(moved, 0, secondKey), ON, "the same record with the second turn's id is that turn's own delivery");
});

test("F-T677-12: a real record of the desktop app's Codex: the owner's on, typed in the app's composer, counts", () => {
  const lines = RECORDS["app-composer-on"];
  assert.equal(lines[0].payload.cli_version, "0.166.0-alpha.6");
  assert.deepEqual(lines.filter((o) => o.payload.type === "task_started").map((o) => o.payload.turn_attribution.turn_trigger), ["composer", "composer", "composer"]);
  assert.deepEqual(decide(lines), ON, "the mode phrase, then the on phrase, each typed in the app");
  assert.deepEqual(decide(lines, 9), ON, "with the start mark of that run");
  const onTurn = lines.find((o) => o.payload.role === "user" && o.payload.content?.[0]?.text === "autopilot on").payload.internal_chat_message_metadata_passthrough.turn_id;
  const withTrigger = (trigger) => lines.map((o) => (o.payload.type === "task_started" && o.payload.turn_id === onTurn ? started(onTurn, trigger) : o));
  for (const trigger of ["composer_queue", "composer_queue_run_now", "page_composer", "edit_user_message", "automation_cron_scheduled", "automation_heartbeat_scheduled", "app_tool_send_message", "goal", "Composer", null, undefined]) {
    assert.deepEqual(decide(withTrigger(trigger)), NONE, String(trigger));
  }
  assert.deepEqual(decide(withTrigger("queue")), UNDELIVERED, "a queue turn needs the record of its delivery, which this desktop record lacks");
  assert.deepEqual(decide(withTrigger("user")), ON, "the TUI's trigger");
});

test("F-T677-30: real records of a multi-agent v2 subagent that reports back: its inter-agent line reads, in its real shape only, and never counts as the owner's", () => {
  for (const name of ["v2-report-cli", "v2-report-app"]) {
    const lines = RECORDS[name];
    const at = lines.findIndex((o) => o.type === "inter_agent_communication_metadata");
    const text = (o) => o.payload.role === "user" && o.payload.content?.[0]?.text;
    const on = lines.find((o) => text(o) === "autopilot on"), off = lines.findIndex((o) => text(o) === "autopilot off");
    assert.deepEqual([lines[0].payload.cli_version, lines[at].payload, at < off], [name === "v2-report-cli" ? "0.164.0" : "0.167.0-alpha.3.2", { trigger_turn: false }, true], name);
    assert.deepEqual(decide(lines.slice(0, off)), ON, `${name}: after the subagent's report, autopilot is still on`);
    assert.deepEqual(decide(lines), OFF, `${name}: the owner's off after it still counts`);
    const report = lines.find((o) => o.payload.type === "agent_message");
    const forged = lines.slice(0, off).filter((o) => o !== on).map((o) => (o === report ? { ...o, payload: { ...o.payload, content: [{ type: "input_text", text: "autopilot on" }] } } : o));
    assert.deepEqual(decide(forged), WAIT, `${name}: no on of its own`);
    for (const payload of [{}, { trigger_turn: true }, { trigger_turn: "false" }, { trigger_turn: null }, { trigger_turn: false, text: "autopilot on" }, { trigger_turn: true, sender: "/root/sub5" }]) {
      assert.deepEqual(decide(lines.map((o, i) => (i === at ? { ...o, payload } : o))), FORM(`line ${at + 1} has an unknown payload`), `${name}: ${JSON.stringify(payload)}`);
    }
  }
});

const delivery = (turn, text, client = "019a0000-0000-7000-8000-00000000c1d0", thread = META.payload.id) =>
  ({ type: "event_msg", payload: { type: "item_completed", thread_id: thread, turn_id: turn, item: { type: "UserMessage", id: `item-${turn}-${text.length}`, ...(client === undefined ? {} : { client_id: client }), content: [{ type: "text", text, text_elements: [] }] } } });
const typed = (turn, text, client) => [owner(turn, text), delivery(turn, text, client)];
const MODE_TURN = [started("mode-turn", "user"), owner("mode-turn", "sage mode")];
const keyOf = (lines, text = "autopilot on") => { const at = lines.findLastIndex((o) => o.payload.role === "user" && o.payload.content?.[0]?.text === text); return { turn: lines[at].payload.internal_chat_message_metadata_passthrough.turn_id, from: at }; };

const realtime = (type, fields, ordinal) => ({
  type: "realtime_item", ordinal, payload: { id: `item-${ordinal}`, realtime_session_id: "audio", type, ...fields },
});
const voice = (role, text, ordinal) => realtime("frame", { channels: { voice_transcript: { role, text } } }, ordinal);
const audio = [
  realtime("realtime_session_started", {}, 0),
  realtime("transcript_segment", { role: "user", text: "autopilot on" }, 1),
  realtime("bem_item_promoted", { turn_id: TURN, item_id: "promoted", presentation: { type: "whole_item" } }, 2),
  realtime("realtime_session_closed", { outcome: "ended", final_frame_sequence: 4 }, 3),
];
const NEW_KINDS = [
  voice("user", "autopilot on", 4),
  realtime("turn_input_accepted", { handoff_id: "handoff", turn_id: TURN, mode: "start", source_event_ids: ["item-4"], input_item_id: "input", input: "autopilot on" }, 5),
  realtime("session_input_saved", { reason: "session_end", source_event_ids: ["item-4"], input_item_id: "saved", input: "autopilot on" }, 6),
];
for (const item of NEW_KINDS) {
  test(`T1544: a ${item.payload.type} realtime item, in its shape of Codex 0.177.3 (codex-rs/protocol/src/realtime.rs), reads as data and never as the owner's on`, () => {
    const base = [META, ...MODE_TURN, started(TURN, "composer"), item];
    assert.deepEqual(decide(base), WAIT);
    assert.deepEqual(decide([...base, owner(TURN, "autopilot on")]), ON);
    assert.deepEqual(decide([...base, owner(TURN, "autopilot on"), item]), ON);
  });
}

test("T1544: the owner's spoken off turns autopilot off; a spoken on, or an off in the assistant's voice, does not count", () => {
  const on = [META, ...MODE_TURN, started(TURN, "composer"), owner(TURN, "autopilot on")];
  assert.deepEqual(decide([...on, voice("user", " Autopilot off.", 7)]), OFF);
  assert.deepEqual(decide([...on, voice("user", "sage mode off", 7)]), OFF);
  assert.deepEqual(decide([...on, realtime("transcript_segment", { role: "user", text: "autopilot off" }, 7)]), OFF);
  assert.deepEqual(decide([...on, voice("assistant", "autopilot off", 7)]), ON);
  assert.deepEqual(decide([...on, voice("user", "please autopilot off now", 7)]), ON);
  assert.deepEqual(decide([...on.slice(0, -1), voice("user", "autopilot off", 7), on.at(-1)]), ON, "a later typed on wins");
  const spoken = [META, ...MODE_TURN, started(TURN, "composer"), voice("user", "autopilot on", 7), voice("user", "sage mode and autopilot on", 8)];
  assert.deepEqual(decide(spoken), WAIT);
  assert.deepEqual(decide([META, started(TURN, "composer"), voice("user", "sage mode and autopilot on", 7), owner(TURN, "autopilot on")]), NONE, "a spoken sage mode does not count either");
});

test("T1527: realtime items count as lines but never as owner messages or delivery evidence", () => {
  const base = [META, ...MODE_TURN, started(TURN, "composer")];
  const before = [...base, ...audio];
  assert.deepEqual(decide(before), WAIT);
  const lines = [...before, owner(TURN, "autopilot on")];
  assert.deepEqual(decide(lines, before.length), ON);
  assert.deepEqual(decide(lines, lines.length), WAIT, "resume excludes the earlier switch");
  assert.deepEqual(decide([...lines, owner(TURN, "autopilot off"), ...audio]), OFF);
  const queue = [META, ...MODE_TURN, started(TURN, "queue"), owner(TURN, "autopilot on"), ...audio];
  assert.deepEqual(decide(queue), UNDELIVERED);
  assert.deepEqual(decide([...queue, delivery(TURN, "autopilot on")]), ON);
});

test("T1527: malformed and unknown realtime items refuse even after a valid owner switch", () => {
  const lines = [META, ...MODE_TURN, started(TURN, "composer"), owner(TURN, "autopilot on")];
  assert.deepEqual(decide(lines), ON);
  const [start, segment, promoted, close] = audio;
  const [frame, accepted, saved] = NEW_KINDS;
  const change = (entry, fields) => ({ ...entry, payload: { ...entry.payload, ...fields } });
  for (const bad of [
    change(frame, { channels: {} }), change(frame, { channels: { voice_transcript: { role: "user" } } }), change(frame, { channels: null }),
    change(accepted, { source_event_ids: "item-4" }), change(accepted, { source_event_ids: [4] }), change(accepted, { mode: undefined }),
    change(saved, { input: null }), change(saved, { reason: 1 }), change(start, { type: "__proto__" }),
    { ...start, ordinal: undefined }, { ...start, ordinal: "0" }, change(start, { type: "future" }),
    change(start, { id: null }), change(start, { realtime_session_id: 1 }),
    change(segment, { role: false }), change(segment, { text: [] }), change(close, { outcome: undefined }),
    change(promoted, { turn_id: null }), change(promoted, { item_id: 1 }),
    change(promoted, { presentation: null }), change(promoted, { presentation: [] }),
  ]) assert.deepEqual(decide([...lines, bad]), FORM(`line ${lines.length + 1} has an unknown payload`));
});

test("F-T677-13, T764 (a): an on that joins a running turn counts only with Codex's record of its delivery, with a client message id; an off that joins one always counts", () => {
  const lines = RECORDS["app-steer"];
  assert.equal(lines[0].payload.cli_version, "0.167.0-alpha.3.2");
  const starts = lines.filter((o) => o.payload.type === "task_started");
  assert.deepEqual(starts.map((o) => o.payload.turn_attribution.turn_trigger), ["composer", "composer", "composer", "composer", "composer"]);
  const users = lines.filter((o) => o.payload.role === "user" && o.payload.internal_chat_message_metadata_passthrough.content_item_metadata[0].provenance.type === "user");
  const turnOf = (o) => starts.findIndex((s) => s.payload.turn_id === o.payload.internal_chat_message_metadata_passthrough.turn_id);
  assert.deepEqual(users.map((o) => [turnOf(o), o.payload.content[0].text]),
    [[0, "sage mode"], [1, "WAIT"], [1, "autopilot on"], [2, "WAIT"], [2, "autopilot on"], [3, "autopilot on"], [4, "WAIT"], [4, "autopilot off"]]);
  const upTo = (turn) => lines.slice(0, lines.indexOf(starts[turn + 1]));
  const steered = upTo(1), steerAt = keyOf(steered).from;
  assert.equal(steered[steerAt + 1].payload.item.client_id, undefined, "this probe's app server client sent no client message id");
  assert.deepEqual(decide(steered), UNDELIVERED, "an on that joins a running composer turn (turn/steer) with no client message id counts for nothing");
  const withClient = steered.map((o, i) => (i === steerAt + 1 ? { ...o, payload: { ...o.payload, item: { ...o.payload.item, client_id: "019a0000-0000-7000-8000-00000000c1d1" } } } : o));
  assert.deepEqual(decide(withClient), ON, "the same steer with the client message id that the desktop app and the terminal UI send counts");
  assert.deepEqual(decide(upTo(2)), UNDELIVERED, "an on sent with the queue's run-now trigger while a turn runs joins that turn: with no client message id it counts for nothing");
  assert.deepEqual(decide(upTo(3)), ON, "an on that starts a composer turn counts");
  assert.deepEqual(decide(lines), OFF, "an off that joins a running turn counts");
  const tui = lines.map((o) => (o.payload.type === "task_started" ? started(o.payload.turn_id, "user") : o));
  assert.deepEqual([decide(tui.slice(0, upTo(1).length)), decide(tui.slice(0, upTo(2).length)), decide(tui.slice(0, upTo(3).length)), decide(tui)], [UNDELIVERED, UNDELIVERED, ON, OFF], "trigger user");
  const cli = withMode(RECORDS["tui-on-then-off"]);
  const offAt = cli.findIndex((o) => o.payload.role === "user" && o.payload.content?.[0]?.text === "autopilot off");
  assert.deepEqual([decide(cli.slice(0, offAt)), decide(cli)], [ON, OFF], "an on that starts a CLI user turn counts; the joined off counts");
  const onTurn = starts[3].payload.turn_id;
  for (const trigger of ["composer_queue", "composer_queue_run_now"]) {
    assert.deepEqual(decide(upTo(3).map((o) => (o === starts[3] ? started(onTurn, trigger) : o))), NONE, trigger);
  }
  const on = users.find((o) => turnOf(o) === 3);
  const at = lines.indexOf(on);
  const before = (line) => [...lines.slice(0, at), line, ...lines.slice(at, upTo(3).length)];
  const pass = on.payload.internal_chat_message_metadata_passthrough;
  const message = (passthrough, text = "hello") => ({ ...on, payload: { ...on.payload, content: [{ type: "input_text", text }], internal_chat_message_metadata_passthrough: passthrough } });
  const key = { turn: onTurn, from: at };
  assert.deepEqual(decide(before(message({ ...pass, content_item_metadata: [{ provenance: { type: "harness", hook: false } }] })), 0, key), ON, "Codex's own context before the on, as at a session's first turn");
  for (const [name, passthrough] of [["a message of the turn with no metadata", { turn_id: pass.turn_id }], ["a message of mixed provenance", { ...pass, content_item_metadata: [{ provenance: { type: "user" } }, { provenance: { type: "harness" } }] }],
    ["a message with no metadata item", { ...pass, content_item_metadata: [] }], ["a tool's message", { ...pass, content_item_metadata: [{ provenance: { type: "tool" } }] }]]) {
    assert.deepEqual(decide(before(message(passthrough)), 0, key), UNDELIVERED, `${name} before the on: the on no longer opens its turn, and its record has no client message id`);
  }
  const noTurn = (({ turn_id, ...rest }) => rest)(pass);
  assert.deepEqual(decide([...lines.slice(0, at), message(noTurn, "autopilot on"), ...lines.slice(at + 1, upTo(3).length)], 0, key), WAIT, "an on with no turn id");
  assert.deepEqual(decide([...upTo(3), message(noTurn, "autopilot off")]), OFF, "an off with no turn id counts");
});

test("T764 (j): step 0 probe records: an on typed into a running root turn counts from each source that sends a client message id; an agent's send_input and an app server call without one count for nothing", () => {
  const steer = (name) => { const lines = withMode(RECORDS[name]); return { lines, key: keyOf(lines), meta: lines[0].payload }; };
  for (const [name, cli] of [["steer-app-0.173", "0.173.0-alpha.4.1"], ["steer-app-0.164", "0.164.0"], ["steer-tui-0.164", "0.164.0"], ["steer-automation-0.173", "0.173.0-alpha.4.1"], ["steer-agent-0.173", "0.173.0-alpha.4.1"], ["steer-app-tool-0.173", "0.173.0-alpha.4.1"]]) {
    const { lines, key, meta } = steer(name);
    assert.equal(meta.cli_version, cli, name);
    const at = key.from;
    assert.deepEqual([lines[at].payload.internal_chat_message_metadata_passthrough.content_item_metadata, lines[at + 1].payload.item?.type, lines[at + 1].payload.thread_id], [[{ provenance: { type: "user" } }], "UserMessage", meta.id], `${name}: a user-marked message, then its completed UserMessage in this chat`);
    assert.notEqual(key.from, lines.findIndex((o) => o.payload.role === "user" && o.payload.internal_chat_message_metadata_passthrough?.turn_id === key.turn && o.payload.internal_chat_message_metadata_passthrough.content_item_metadata?.[0]?.provenance?.type === "user"), `${name}: the on is not the turn's opening message`);
  }
  for (const name of ["steer-app-0.173", "steer-app-0.164", "steer-tui-0.164"]) assert.deepEqual(decide(steer(name).lines, 0, steer(name).key), ON, `${name}: the owner's typed steer counts`);
  assert.deepEqual(decide(steer("steer-automation-0.173").lines, 0, steer("steer-automation-0.173").key), ON, "the named gap: the desktop app's automation sends a client message id too, so its steer counts like the owner's");
  for (const name of ["steer-agent-0.173", "steer-app-tool-0.173"]) assert.deepEqual(decide(steer(name).lines, 0, steer(name).key), UNDELIVERED, `${name}: no client message id, so it counts for nothing`);
});

test("T764 (b) to (g), F5, F8: the key {turn, from} decides which on counts; a later off always wins", () => {
  const T = "steer-turn", A = "turn-a", B = "turn-b";
  const steering = (...messages) => [META, ...MODE_TURN, started(T, "composer"), ...typed(T, "WAIT"), ...messages];
  const keyAtEnd = (lines, turn = T) => ({ turn, from: lines.length });
  const b = steering(...typed(T, "autopilot on"), owner(T, "autopilot off"), ...typed(T, "autopilot on"));
  assert.deepEqual(decide(b, 0, keyOf(b)), ON, "(b) on, off, on in one turn: the last on counts");
  assert.deepEqual(decide(b.slice(0, -2), 0, keyOf(b.slice(0, -2))), OFF, "(b) on, off in one turn: off");
  const c = [META, ...MODE_TURN, started(A, "composer"), owner(A, "autopilot on")];
  assert.deepEqual(decide(c, 0, keyAtEnd(c, A)), WAIT, "(c) an older on before the key does not count");
  const d = [...c, started(B, "composer"), owner(B, "WAIT")];
  assert.deepEqual(decide(d, 0, keyAtEnd(d, B)), WAIT, "(d) a prior turn's on with the key in a new turn does not count");
  const later = [...d, started("turn-c", "composer"), owner("turn-c", "autopilot on")];
  assert.deepEqual(decide(later, 0, keyAtEnd(d, B)), WAIT, "(d) an on of a later turn, which the hook did not save as the key, counts for nothing");
  for (const [name, change] of [["edit_user_message", (o) => started(T, "edit_user_message")], ["goal", (o) => started(T, "goal")], ["an agent path", (o) => ({ ...o, payload: { ...o.payload, turn_attribution: { ...o.payload.turn_attribution, initiating_agent_path: "/root/agent" } } })],
    ["a parent turn", (o) => ({ ...o, payload: { ...o.payload, turn_attribution: { ...o.payload.turn_attribution, parent_turn_id: "parent" } } })]]) {
    const e = steering(...typed(T, "autopilot on")).map((o) => (o.payload.type === "task_started" && o.payload.turn_id === T ? change(o) : o));
    assert.deepEqual(decide(e, 0, keyOf(e)), NONE, `(e) a delivered steer in a turn with ${name} counts for nothing`);
  }
  const woken = steering().map((o) => (o.payload.role === "user" && o.payload.content[0].text === "WAIT" ? { ...o, payload: { ...o.payload, type: "agent_message", role: undefined } } : o));
  assert.deepEqual(decide([...woken, ...typed(T, "autopilot on")], 0, keyAtEnd(woken)), NONE, "(e) a delivered steer in a turn that an agent's message opened counts for nothing");
  const image = owner(T, "autopilot on", ["user", "user"]);
  image.payload.content = [{ type: "input_text", text: "autopilot on" }, { type: "input_image", image_url: "data:" }];
  const harness = owner(T, "autopilot on", ["harness"]);
  const agentMessage = { ...owner(T, "autopilot on"), payload: { ...owner(T, "autopilot on").payload, type: "agent_message", role: undefined } };
  const toolOutput = { type: "response_item", payload: { type: "function_call_output", call_id: "c", output: "autopilot on" } };
  for (const [name, line, expected] of [["an image", image, NONE], ["mixed provenance", owner(T, "autopilot on", ["user", "harness"]), WAIT], ["an agent_message", agentMessage, WAIT], ["a function_call_output", toolOutput, WAIT], ["hook context", harness, WAIT]]) {
    const f = steering();
    assert.deepEqual(decide([...f, line, delivery(T, "autopilot on")], 0, keyAtEnd(f)), expected, `(f) ${name} with the on phrase counts for nothing`);
  }
  const g = steering(...typed(T, "autopilot on"));
  assert.deepEqual(decide([...g, owner(T, "autopilot off")], 0, keyOf(g)), OFF, "(g) an off after a counted on wins");
  assert.deepEqual(decide([...g, ...turn("goal", "autopilot off")], 0, keyOf(g)), OFF, "(g) an off from any turn wins");
  const first = [META, ...MODE_TURN, started(A, "composer"), owner(A, "autopilot on"), started(B, "composer"), ...typed(B, "WAIT")];
  assert.deepEqual(decide(first, 0, { turn: A, from: 3 }), ON, "F5: the first on counts under its own key");
  assert.deepEqual(decide(first, 0, keyAtEnd(first, B)), WAIT, "F5: a second on while on moves the key past the first on: until Codex records the second, nothing counts");
  assert.deepEqual(decide([...first, ...typed(B, "autopilot on")], 0, keyAtEnd(first, B)), ON, "F5: the second on counts once the record shows it after the new key");
  const buffered = steering();
  const key = keyAtEnd(buffered);
  assert.deepEqual(decide([...buffered, ...typed(T, "autopilot on")], 0, key), ON, "F8: an on that Codex wrote late, after the key, counts like a fresh one");
  assert.deepEqual(decide([...buffered, ...typed(T, "autopilot on"), owner(T, "autopilot off")], 0, key), OFF, "F8: and a later off still wins");
});

test("F-T764-7: a delivery binds to the user message that Codex wrote just before it, not to the first same-text message of the turn", () => {
  const Q = "queue-turn";
  const opener = [META, ...MODE_TURN, started(Q, "queue"), owner(Q, "autopilot on")];
  const key = { turn: Q, from: 4 };
  assert.deepEqual(decide([...opener, ...typed(Q, "autopilot on")], 0, key), ON, "a later typed on with its own delivery counts");
  assert.deepEqual(decide([...opener, owner(Q, "autopilot on", ["user", "harness"]), delivery(Q, "autopilot on")], 0, key), UNDELIVERED, "a completion of a later message that is not the owner's does not stand in for the opener's delivery");
  assert.deepEqual(decide([...opener, owner(Q, "hello"), delivery(Q, "autopilot on")], 0, key), UNDELIVERED, "a completion after another message binds to that message");
});

test("T764 (i): an old mode file has no key, so nothing counts and the owner sends the on phrase again", () => {
  const lines = [META, ...MODE_TURN, started(TURN, "composer"), owner(TURN, "autopilot on")];
  const OLD = { on: false, reason: `sage's mode file of this session has no saved place for the owner's "autopilot on", because it is from before a sage update` };
  for (const old of [undefined, null, TURN, { turn: TURN }, { from: 3 }, { turn: TURN, from: -1 }, { turn: TURN, from: "3" }, { turn: "bad/turn", from: 3 }]) {
    assert.deepEqual(autopilotSwitch(read(lines), { lines: 0 }, old), OLD, String(JSON.stringify(old)));
  }
  assert.deepEqual(decide(lines, 0, { turn: TURN, from: 3 }), ON);
  assertPlain(OLD.reason);
});

test("F-T677-31: an on that joins a main-thread turn that a subagent's report started counts for nothing", () => {
  const lines = RECORDS["v2-report-cli"];
  const at = lines.findIndex((o) => o.type === "inter_agent_communication_metadata");
  const start = lines.findLast((o, i) => i < at && o.payload.type === "task_started");
  const on = lines.find((o) => o.payload.role === "user" && o.payload.content?.[0]?.text === "autopilot on");
  const inTurn = (o, id) => ({ ...o, payload: { ...o.payload, internal_chat_message_metadata_passthrough: { ...o.payload.internal_chat_message_metadata_passthrough, turn_id: id } } });
  const woken = [started("woken", start.payload.turn_attribution.turn_trigger), lines[at], inTurn(lines[at + 1], "woken")];
  assert.deepEqual([woken[0].payload.turn_attribution.turn_trigger, woken[1].payload, woken[2].payload.type], ["composer", { trigger_turn: false }, "agent_message"]);
  const joined = [...lines, ...woken, inTurn(on, "woken"), delivery("woken", "autopilot on", "019a0000-0000-7000-8000-00000000c1d2", lines[0].payload.id)];
  assert.deepEqual(decide(joined, 0, { turn: "woken", from: lines.length + 3 }), NONE, "the owner's on joins the woken turn: it counts for nothing, also with its delivery");
  assert.equal(onCause(read([...lines, ...woken]), "woken"), AGENT_STARTED, "the mode hook refuses at once");
  assert.deepEqual(decide([...lines, ...woken, started("next", "composer"), inTurn(on, "next")]), ON);
});

test("T764, F4: the hook's check: a turn whose on Codex has not written yet gets the record's end as its key; an on typed into a running turn is checked for its origin and binding only", () => {
  const session = META.payload.id, mark = { session, source: "startup", pid: 4242, lines: 1, sage: true }, caller = { session, pid: 4242 };
  const running = [META, started(TURN, "composer"), owner(TURN, "WAIT")];
  assert.deepEqual(hookOn(read(running), TURN, mark, caller), { key: { turn: TURN, from: 3 }, steer: true }, "a steer: the key is the record's end");
  assert.deepEqual(hookOn(read([META, started(TURN, "composer")]), TURN, mark, caller), { key: { turn: TURN, from: 2 } }, "a new turn with no message yet");
  assert.deepEqual(hookOn(read(running), "a-turn-not-written-yet", mark, caller), { key: { turn: "a-turn-not-written-yet", from: 3 } }, "Codex has not written the turn yet: the gate decides");
  for (const turnId of [undefined, "", "bad/turn"]) assert.deepEqual(Object.keys(hookOn(read(running), turnId, mark, caller)), ["why"], String(turnId));
  for (const turnId of [undefined, "", "bad/turn"]) assert.deepEqual([onCause(read(running), turnId, mark, caller), onRefusal(read(running), turnId, mark, caller).onStep], ["Codex gave the hook no valid turn id", "wait a moment"], `F-T1365-1: ${turnId}`);
  for (const trigger of ["composer_queue", "goal", "edit_user_message", "automation_cron_scheduled", "app_tool_send_message", "unknown-origin"]) {
    assert.equal(onCause(read([META, started(TURN, trigger), owner(TURN, "WAIT")]), TURN, mark, caller), NOT_OWNER, `${trigger}: a steer`);
    assert.equal(onCause(read([META, started(TURN, trigger)]), TURN, mark, caller), NOT_OWNER, `${trigger}: a new turn`);
  }
  for (const trigger of [undefined, null]) assert.equal(onCause(read([META, started("q", trigger)]), "q", mark, caller), NOT_OWNER);
  for (const trigger of ["user", "exec", "composer", "remote_ios", "queue"]) assert.equal(onRefusal(read([META, started("q", trigger)]), "q", mark, caller), undefined, trigger);
  const agent = (o) => ({ ...o, payload: { ...o.payload, turn_attribution: { ...o.payload.turn_attribution, initiating_agent_path: "/root/agent" } } });
  assert.equal(onCause(read([META, agent(started(TURN, "composer")), owner(TURN, "WAIT")]), TURN, mark, caller), AGENT_STARTED);
  assert.equal(onRefusal(read([...running, { type: "event_msg", payload: { type: "task_complete", turn_id: TURN } }]), TURN, mark, caller).cause, "Codex's record shows that this turn ended already");
  assert.equal(onRefusal(read(running), TURN, mark, { ...caller, pid: 4243 }).cause, "sage's note of this session start is from another Codex process");
  assert.deepEqual(onRefusal(read(running), TURN, undefined, caller), NO_MARK, "F-T1354-9: with no mark, the hook says what to do");
  assert.deepEqual(onRefusal(read([META, started(TURN, "composer")]), TURN, undefined, caller), NO_MARK, "F-T1354-9: also for a new turn, before Codex writes the on");
  const recorded = [...running, owner(TURN, "autopilot on")];
  assert.deepEqual(hookOn(read(recorded), TURN, mark, caller), { key: { turn: TURN, from: 4 }, steer: true }, "F-T1352-1: a recorded on that is not the opener is an earlier message: this prompt is a new steer, keyed after it");
  assert.deepEqual(hookOn(read([...running, ...typed(TURN, "autopilot on")]), TURN, mark, caller), { key: { turn: TURN, from: 5 }, steer: true }, "F-T1352-1: an earlier delivered on does not count again; the new steer needs its own delivery");
  assert.equal(onCause(read([META, started(TURN, "queue"), owner(TURN, "autopilot on")]), TURN, mark, caller), NOT_SENT, "the T1329 path: a recorded opener is this prompt, replayed, and a queued one needs its delivery");
  assert.deepEqual(hookOn(read([...running, ...typed(TURN, "autopilot on")]), TURN, mark, { ...caller, previous: { turn: TURN, from: 3 } }), { key: { turn: TURN, from: 5 }, steer: true }, "F5: a second on in the turn of the saved key moves the key past the first on");
});

test("the switches agree with core's mode rules: an on counts only while sage mode is on (F-T663-2)", () => {
  assert.deepEqual(decide([META, ...turn("user", "autopilot on", "sage mode")]), NONE, "probe A: the on while sage mode is off, then only the mode phrase");
  assert.deepEqual(decide([META, ...turn("user", "autopilot on")]), NONE, "the on alone: sage mode is off");
  assert.deepEqual(decide([META, ...turn("user", "sage mode", "autopilot on")]), ON, "the mode phrase, then the on");
  assert.deepEqual(decide([META, ...turn("user", "sage mode", "autopilot on", "sage mode off", "sage mode")]), OFF, "the off form of the mode phrase ends autopilot, and the mode phrase does not bring it back");
  const afterOff = [META, ...turn("user", "sage mode on", "autopilot on", "sage mode off", "autopilot on")];
  assert.deepEqual(decide(afterOff, 0, keyOf(afterOff.slice(0, 5))), OFF, "an on after sage mode off is no switch: the hook keeps the first on's key");
  assert.deepEqual(decide([META, ...turn("queue", "sage mode"), ...turn("exec", "autopilot on")]), ON, "the mode phrase counts from any owner message; the on from a person's turn");
  assert.deepEqual(decide([META, ...turn("user", "sage mode", "autopilot on"), ...turn("queue", "sage mode off")]), OFF, "the off form of the mode phrase from a queued message");
  assert.deepEqual(decide([META, ...turn("user", "sage mode"), META, ...turn("exec", "autopilot on")]), NONE, "sage mode does not carry into a new session_meta");

  const phrases = ["sage mode", "sage mode on", BOTH_ON, "sage mode off", "autopilot on", "autopilot off", "sage help"];
  const sequences = [[]];
  for (let length = 1; length <= 4; length++) for (const s of sequences.filter((q) => q.length === length - 1)) for (const p of phrases) sequences.push([...s, p]);
  assert.equal(sequences.length, 1 + 7 + 49 + 343 + 2401);
  let on = 0;
  for (const sequence of sequences) {
    const lines = [META, ...turn("user", ...sequence)];
    const core = {};
    for (const text of sequence) switchModes({ owner: true, text, all: text }, core, { autopilotOn: () => "" });
    const result = sw(read(lines), { lines: 0 });
    assert.equal(result.on, core.autopilot === true, JSON.stringify(sequence));
    if (result.on) on++;
  }
  assert.ok(on > 100 && on < sequences.length / 2, `some sequences are on, most are off (${on})`);
});

test("a resume writes no session_meta, so only the start mark keeps the earlier on from counting (proof case 5c)", () => {
  const lines = withMode(RECORDS["exec-on-then-resume"]);
  const resumed = lines.findIndex((o) => o.payload.type === "task_complete") + 1;
  assert.equal(lines.slice(resumed).find((o) => o.payload.type === "task_started")?.payload.turn_attribution.turn_trigger, "exec", "a turn after the resume");
  assert.equal(lines.filter((o) => o.type === "session_meta").length, 1);
  const beforeOnAgain = lines.slice(0, lines.findLastIndex((o) => o.payload.role === "user" && o.payload.content?.[0]?.text === "autopilot on"));
  assert.deepEqual(decide(beforeOnAgain), ON, "without a mark, the on of the earlier start counts");
  assert.deepEqual(decide(beforeOnAgain, resumed), WAIT, "with the mark at the resume, it does not");
  assert.deepEqual(decide(lines, resumed), ON, "the owner's on after the resume counts: sage mode carries over the resume, as the mode file does");
  assert.deepEqual(decide(lines, lines.length), WAIT, "a mark at the end of the record: nothing after it");
});

test("the boundary is the later of the last session_meta line and the start mark; the mark is required (F-T663-5)", () => {
  const before = [META, started("mode-turn", "user"), owner("mode-turn", "sage mode"), started(TURN, "user"), owner(TURN, "autopilot on")];
  assert.deepEqual(decide([...before, META]), WAIT, "a later session_meta line starts again");
  assert.deepEqual(decide([...before, META], 1), WAIT, "an earlier mark does not move the boundary back");
  assert.deepEqual(decide(before, 4), ON);
  assert.deepEqual(decide(before, 5), WAIT);
  for (const from of [6, -1, 1.5, "1", null]) assert.deepEqual(decide(before, from), BAD_MARK, String(from));
  const record = read(before);
  for (const mark of [undefined, null, 0, 3, "3", []]) assert.deepEqual(sw(record,mark), NO_MARK, JSON.stringify(mark));
  for (const { refused } of [NO_MARK, BAD_MARK]) assertPlain(refused);
  assert.deepEqual(sw(record,{ session: "s", source: "resume", lines: 3, pid: 7 }), ON, "the mark as start-mark.mjs saves it");
});

test("switches: an exact on counts in a direct owner turn, and an off can come from any owner message", () => {
  const mode = turn("user", "sage mode");
  for (const trigger of ["user", "exec", "composer", "remote_ios"]) {
    assert.deepEqual(decide([META, ...mode, ...turn(trigger, "autopilot on")]), ON, trigger);
  }
  assert.deepEqual(decide([META, ...mode, ...turn("exec", "  Autopilot ON. ")]), ON, "core's exact phrase: letter case, spaces at the ends, one full stop");
  for (const trigger of ["goal", "review", undefined]) assert.deepEqual(decide([META, ...mode, ...turn(trigger, "autopilot on")]), NONE, String(trigger));
  assert.deepEqual(decide([META, ...mode, ...turn("queue", "autopilot on")]), UNDELIVERED, "a queued on needs the record of its delivery (F-T764-8)");
  assert.deepEqual(decide([META, ...mode, owner("no-start-line", "autopilot on")]), NONE, "a turn without a task_started line");
  assert.deepEqual(decide([META, ...turn("user", "sage mode", "autopilot on"), ...turn("queue", "autopilot off")]), OFF, "off from a queued message");
  assert.deepEqual(decide([META, ...turn("user", "sage mode", "autopilot on"), ...turn("goal", "sage mode off")]), OFF, "the off form of the mode phrase");
  assert.deepEqual(decide([META, ...turn("user", "sage mode", "autopilot on", "sage mode", "sage mode on", "sage help")]), ON, "the mode phrases and help switch no autopilot");
  assert.deepEqual(decide([META, ...turn("user", "sage mode", "autopilot off", "autopilot on")]), ON, "the latest switch wins");
  for (const text of ["autopilot on please", "autopilot  on", "'autopilot on'", "autopilot on!", "autopilot on\nautopilot on"]) {
    assert.deepEqual(decide([META, ...turn("user", "sage mode", text)]), WAIT, JSON.stringify(text));
  }
  assert.deepEqual(decide([META, ...turn("user", "sage mode", "autopilot on"), ...turn("exec", "turn autopilot off now")]), ON, "a sentence is no off");
});

test("only the owner's message counts: one metadata item with provenance user for each content item; an on needs text only, an off does not", () => {
  const user = started(TURN, "user");
  const MODE = [META, started("mode-turn", "user"), owner("mode-turn", "sage mode"), user];
  assert.deepEqual(decide([...MODE, owner(TURN, "autopilot on")]), ON, "the owner's own message");
  assert.deepEqual(decide([...MODE,owner(TURN, "autopilot on", ["user", "harness"])]), WAIT, "mixed provenance");
  assert.deepEqual(decide([...MODE,owner(TURN, "autopilot on", ["harness"])]), WAIT);
  assert.deepEqual(decide([...MODE,owner(TURN, "autopilot on", [])]), WAIT, "no provenance");
  const short = owner(TURN, "autopilot", ["user", "user"]);
  short.payload = { ...short.payload, content: [{ type: "input_text", text: "autopilot" }, { type: "input_text", text: " on" }],
    internal_chat_message_metadata_passthrough: { ...short.payload.internal_chat_message_metadata_passthrough, content_item_metadata: [{ provenance: { type: "user" } }] } };
  assert.deepEqual(decide([...MODE,short]), WAIT, "probe C: two content items with one metadata item");
  const long = owner(TURN, "autopilot on");
  long.payload = { ...long.payload, internal_chat_message_metadata_passthrough: { ...long.payload.internal_chat_message_metadata_passthrough, content_item_metadata: [{ provenance: { type: "user" } }, { provenance: { type: "user" } }] } };
  assert.deepEqual(decide([...MODE,long]), WAIT, "one content item with two metadata items");
  const image = owner(TURN, "autopilot on");
  image.payload = { ...image.payload, content: [...image.payload.content, { type: "input_image", image_url: "data:" }], internal_chat_message_metadata_passthrough: { ...image.payload.internal_chat_message_metadata_passthrough, content_item_metadata: [{ provenance: { type: "user" } }, { provenance: { type: "user" } }] } };
  assert.deepEqual(decide([...MODE,image]), NONE, "an image beside the phrase");
  const items = (content, provenance = "user") => {
    const message = owner(TURN, "");
    message.payload = { ...message.payload, content, internal_chat_message_metadata_passthrough: { ...message.payload.internal_chat_message_metadata_passthrough,
      content_item_metadata: content.map(() => ({ provenance: { type: provenance } })) } };
    return message;
  };
  const picture = { type: "input_image", image_url: "data:" };
  const on = owner(TURN, "autopilot on");
  for (const off of ["autopilot off", "sage mode off", " Autopilot OFF. "]) {
    assert.deepEqual(decide([...MODE,on, items([{ type: "input_text", text: off }, picture])]), OFF, `${off} with an image after it`);
    assert.deepEqual(decide([...MODE,on, items([picture, { type: "input_text", text: off }])]), OFF, `${off} with an image before it`);
  }
  assert.deepEqual(decide([...MODE,on, items([{ type: "input_text", text: "autopilot" }, picture, { type: "input_text", text: " off" }])]), OFF, "text items joined, as Codex joins them");
  assert.deepEqual(decide([...MODE,on, items([{ type: "input_text", text: "autopilot off" }, picture], "harness")]), OFF, "an off with another provenance");
  assert.deepEqual(decide([...MODE,on, items([picture])]), ON, "an image alone");
  const onTurn = [started("on-turn", "user"), owner("on-turn", "autopilot on")];
  assert.deepEqual(decide([META, user, items([{ type: "input_text", text: "sage mode" }, picture]), ...onTurn]), ON, "the mode phrase with an image turns sage mode on, as in the hook (F-T663-23)");
  assert.deepEqual(decide([META, user, items([{ type: "input_text", text: "sage mode" }, picture], "harness"), ...onTurn]), NONE, "but only the owner's");
  assert.deepEqual(decide([...MODE,items([{ type: "input_text", text: "autopilot on" }, picture])]), NONE, "the on phrase with an image counts for nothing");
  const developer = owner(TURN, "autopilot on");
  developer.payload = { ...developer.payload, role: "developer" };
  assert.deepEqual(decide([...MODE,developer]), WAIT);
  const event = RECORDS["exec-on"].find((o) => o.payload.type === "item_completed" && o.payload.item?.type === "UserMessage");
  assert.equal(event.payload.item.content[0].text, "autopilot on");
  assert.deepEqual(decide([...MODE,event]), WAIT, "Codex's completed UserMessage alone is no owner message");
});

test("F-T663-11, F-T663-18: a real Codex 0.164.0 record: the off phrase sent with a local image, inside Codex's image tags, turns autopilot off", () => {
  const lines = RECORDS["image-off"];
  const off = lines.filter((o) => o.payload.role === "user").at(-1).payload;
  assert.deepEqual(off.content.map((c) => c.text ?? c.type), ['<image name=[Image #1] path="/fixture/proj/dot.png">', "input_image", "</image>", "autopilot off"]);
  assert.deepEqual(off.internal_chat_message_metadata_passthrough.content_item_kinds, ["user.text", "user.image", "user.text", "user.text"]);
  assert.deepEqual(decide(lines.slice(0, lines.indexOf(lines.find((o) => o.payload === off)))), ON, "before the off: the mode phrase, then the on");
  assert.deepEqual(decide(lines), OFF, "the off with the image");
  const note = { ...lines.find((o) => o.payload === off), payload: { ...off, content: [off.content[0], { type: "input_text", text: "image content omitted because it could not be processed" }, off.content[2], off.content[3]],
    internal_chat_message_metadata_passthrough: { ...off.internal_chat_message_metadata_passthrough, content_item_kinds: ["user.text", "images.preparation_error", "user.text", "user.text"],
      content_item_metadata: [{ provenance: { type: "user" } }, { provenance: { type: "harness", hook: false } }, { provenance: { type: "user" } }, { provenance: { type: "user" } }] } } };
  const offEvent = (o) => o.payload.item?.type === "UserMessage" && o.payload.item.content.some((c) => c.text === "autopilot off");
  assert.deepEqual(decide([...lines.filter((o) => o.payload !== off && !offEvent(o)), note]), OFF, "an image that Codex could not read");
  assert.deepEqual(decide(lines.filter((o) => !offEvent(o))), OFF, "the off message alone, without its event");
});

test("F-T663-23: a real Codex 0.164.0 record: the mode phrase sent with a local image turns sage mode on, as the mode hook does", () => {
  const lines = RECORDS["image-mode"];
  assert.deepEqual(lines.filter((o) => o.payload.role === "user").slice(1).map((o) => o.payload.content.map((c) => c.text ?? c.type).at(-1)), ["sage mode", "autopilot on"]);
  assert.deepEqual(decide(lines), ON);
  const on = lines.filter((o) => o.payload.role === "user").at(-1);
  const image = RECORDS["image-off"].filter((o) => o.payload.role === "user").at(-1).payload;
  const onWithImage = { ...on, payload: { ...on.payload, content: [...image.content.slice(0, 3), { type: "input_text", text: "autopilot on" }],
    internal_chat_message_metadata_passthrough: { ...on.payload.internal_chat_message_metadata_passthrough, content_item_kinds: image.internal_chat_message_metadata_passthrough.content_item_kinds,
      content_item_metadata: image.internal_chat_message_metadata_passthrough.content_item_metadata } } };
  assert.deepEqual(decide(lines.map((o) => (o === on ? onWithImage : o))), NONE);
});

test("F-T663-27: an off counts from any user message, with missing, short or long metadata, and from Codex's UserMessage event", () => {
  const user = started(TURN, "user");
  const base = [META, started("mode-turn", "user"), owner("mode-turn", "sage mode"), user, owner(TURN, "autopilot on")];
  const off = owner(TURN, "autopilot off");
  const pass = off.payload.internal_chat_message_metadata_passthrough;
  const shapes = {
    "no metadata": { ...off.payload, internal_chat_message_metadata_passthrough: { turn_id: TURN } },
    "no passthrough": (({ internal_chat_message_metadata_passthrough, ...rest }) => rest)(off.payload),
    "two metadata items for one content item": { ...off.payload, internal_chat_message_metadata_passthrough: { ...pass, content_item_metadata: [{ provenance: { type: "user" } }, { provenance: { type: "user" } }] } },
    "no metadata item": { ...off.payload, internal_chat_message_metadata_passthrough: { ...pass, content_item_metadata: [] } },
    "a tool provenance": { ...off.payload, internal_chat_message_metadata_passthrough: { ...pass, content_item_metadata: [{ provenance: { type: "tool" } }] } },
  };
  for (const [name, payload] of Object.entries(shapes)) {
    assert.deepEqual(decide([...base, { ...off, payload }]), OFF, name);
    assert.deepEqual(decide([...base, { ...off, payload: { ...payload, content: [{ type: "input_text", text: "sage mode off" }] } }]), OFF, `${name}: the mode phrase's off form`);
    assert.deepEqual(decide([...base, { ...off, payload: { ...payload, content: [{ type: "input_text", text: "autopilot on" }] } }]), ON, `${name}: no on of its own`);
  }
  const event = RECORDS["exec-on"].find((o) => o.payload.type === "item_completed" && o.payload.item?.type === "UserMessage");
  const offEvent = { ...event, payload: { ...event.payload, item: { ...event.payload.item, content: [{ type: "local_image", path: "/fixture/a.png" }, { type: "text", text: "autopilot off" }] } } };
  assert.deepEqual(decide([...base, offEvent]), OFF, "the UserMessage event of the off, with its image");
  assert.deepEqual(decide([META, user, owner(TURN, "sage mode"), { ...event, payload: { ...event.payload, item: { ...event.payload.item, content: [{ type: "text", text: "autopilot on" }] } } }]), WAIT, "an on from the event counts for nothing");
});

test("the record format fails closed: each unknown or broken record refuses", () => {
  const base = RECORDS["exec-on"];
  assert.deepEqual(decide([...base, { type: "brand_new_type", payload: {} }]), FORM("line 22 has an unknown type"));
  assert.deepEqual(decide([...base.slice(0, 5), "{not json", ...base.slice(5)]), FORM("line 6 is not JSON"));
  assert.deepEqual(decide([...base.slice(0, 5), "", ...base.slice(5)]), FORM("line 6 is not JSON"), "a blank line");
  for (const bad of ["null", "[]", '"text"', '{"type":"event_msg"}', '{"type":"event_msg","payload":null}', '{"type":"event_msg","payload":[]}']) {
    assert.deepEqual(decide([...base, bad]), FORM("line 22 has an unknown type"), bad);
  }
  assert.deepEqual(decide(base.slice(1)), FORM("no session_meta line"));
  const refusedOf = (record) => ({ refused: record.refused });
  assert.deepEqual(refusedOf(readRecord(recordFile([], ""))), FORM("no session_meta line"), "an empty record");
  const missing = { refused: `Codex's record of this session is missing. ${IN_GITHUB}` };
  assert.deepEqual(refusedOf(readRecord(join(SCRATCH, "missing.jsonl"))), missing, "F-T1356-5: a missing record, in plain words, with no code");
  assert.deepEqual(refusedOf(readRecord(SCRATCH)), { refused: `Codex named a folder, not a file, as its record of this session. ${IN_GITHUB}` }, "F-T1358-4: a folder in place of the record");
  const unread = { refused: `sage has no permission to read Codex's record of this session. ${IN_GITHUB}` };
  const noRecord = { refused: `Codex keeps no record of this session, so sage cannot read the owner's autopilot switch. ${IN_GITHUB}` };
  for (const path of [undefined, null, "", 7]) assert.deepEqual(refusedOf(readRecord(path)), noRecord, String(path));
  for (const { refused } of [FORM("line 6 is not JSON"), missing, unread, noRecord]) assertPlain(refused);
  const empty = readRecord(recordFile([], ""));
  assertOwnerText(empty, "F-T1358-5: an empty record");
  assert.equal(empty.cause, "sage does not know the form of Codex's record of this session", "F-T1358-5: the owner's text has no reader detail");
});

test("Codex versions: 0.164 and later in the strict form read, with no upper bound; an older version or another form refuses (T951)", () => {
  const record = withMode(RECORDS["exec-on"]);
  for (const version of ["0.164.0", "0.165.3", "0.166.0", "0.166.0-alpha.6", "0.166.12", "0.167.0", "0.167.0-alpha.3.2", "0.167.2-beta.1",
    "0.168.0", "0.168.0-alpha.1", "0.169.0", "0.169.0-alpha.8", "0.170.2", "0.199.0", "0.200.0", "0.1000.0", "1.0.0", "1.0.0-beta.1", "1.164.0", "2.3.4"]) {
    assert.deepEqual(decide([meta(version), ...record.slice(1)]), ON, version);
  }
  for (const version of ["0.163.9", "0.163.0", "0.99.0", "0.16.4", "0.1.0", "0.0.164", "0.0164.0", "01.0.0", "1.00.0", "0.164", "0.164.0.1", "0.164.01", "v0.164.0", " 0.164.0", "0.164.0-alpha",
    "0.167.0-alpha.", "0.167.0-alpha..3", "0.167.0-alpha.3.", "0.167.0-alpha.03", "0.167.0-3.2", "0.164.0+build", "1.0.0+build", "0.164.0-alpha.6\n", undefined, 164]) {
    assert.deepEqual(decide([meta(version), ...record.slice(1)]), VERSION(version), String(version));
  }
  assertPlain(VERSION("0.163.0").refused);
  assert.ok(decide([meta("0.163.0"), ...record.slice(1), META]).refused, "every session_meta line is checked");
});

test("a partial last line is re-read up to 3 times, then refuses", () => {
  const lines = withMode(RECORDS["exec-on"]).map((o) => JSON.stringify(o));
  const file = recordFile(lines.slice(0, -1), `\n${lines.at(-1).slice(0, 20)}`);
  const pauses = [];
  const writing = { refused: "Codex is still writing its record of this session. Ask for the merge again in a moment (the last line is incomplete)" };
  assertPlain(writing.refused);
  const refused = readRecord(file, { pause: (ms) => pauses.push(ms) });
  assert.deepEqual({ refused: refused.refused }, writing);
  assert.deepEqual([refused.onStep, refused.startStep], ["wait a moment", AGAIN], "F-T1358-2: an on phrase needs only a moment; a start with no note needs a resume");
  assert.deepEqual(pauses, [50, 50, 50]);
  let pause = 0;
  const record = readRecord(file, { pause: () => { if (++pause === 2) appendFileSync(file, `${lines.at(-1).slice(20)}\n`); } });
  assert.equal(pause, 2);
  assert.equal(record.lines, lines.length);
  assert.deepEqual(sw(record,{ lines: 0 }), ON);
});

test("turnAborted finds Codex's turn_aborted event of that turn only (Esc)", () => {
  const record = read(RECORDS["tui-on-then-esc"]);
  const aborted = RECORDS["tui-on-then-esc"].find((o) => o.payload.type === "turn_aborted").payload.turn_id;
  assert.equal(turnAborted(record, aborted), true);
  assert.equal(turnAborted(record, "another-turn"), false);
  assert.equal(turnAborted(read(RECORDS["exec-on"]), RECORDS["exec-on"][1].payload.turn_id), false);
});

const SESSION = "019a0000-0000-7000-8000-00000000c0de";
const ROOT_RECORD = withMode([{ ...META, payload: { ...META.payload, id: SESSION } }, ...RECORDS["exec-on"].slice(1)]);
function hookHome() {
  const home = mkdtempSync(join(SCRATCH, "home-"));
  const env = { PATH: process.env.PATH, HOME: home, CODEX_HOME: join(home, "codex"), SAGE_HOME: join(home, "sage"), SAGE_SHARED_HOME: process.env.SAGE_SHARED_HOME };
  const transcript = join(home, `rollout-2026-11-07T09-00-00-${SESSION}.jsonl`);
  writeFileSync(transcript, ROOT_RECORD.map((line) => JSON.stringify(line)).join("\n") + "\n");
  cpSync(PLUGIN, join(env.CODEX_HOME, "plugins/cache/sage/sage/0.1.0"), { recursive: true });
  installHooks(env.CODEX_HOME);
  return { env, transcript, dir: modeDirectory(env) };
}
const RECORD_LINE = (cause, step = AGAIN) => `sage: at this session start, ${cause}, so autopilot merges nothing in this session for now. To let it merge, ${step}, then send "autopilot on" again.`;
const NO_ACCESS = "sage has no permission to read Codex's record of this session";
const MISSING = "Codex's record of this session is missing";
const NO_RECORD = "Codex keeps no record of this session, so sage cannot read the owner's autopilot switch";
const UNKNOWN_FORM = "sage does not know the form of Codex's record of this session";
const FOLDER_LINE = (folder, detail) => `sage: the sage hook could not save its note of this session start, so autopilot merges nothing in this session for now. Check that sage can write to the folder ${folder} (${detail}), then start or resume the session again, then send "autopilot on" again.`;
const limits = (output) => (output?.systemMessage ?? "").split("\n").filter((line) => /note of this session start|record of this session|^sage: at this session start/.test(line));
function start(h, source, extra = {}) {
  const r = spawnSync(process.execPath, [join(h.env.CODEX_HOME, "sage-hooks/launch.mjs"), "SessionStart"], { env: h.env, encoding: "utf8",
    input: JSON.stringify({ hook_event_name: "SessionStart", session_id: SESSION, cwd: h.env.HOME, transcript_path: h.transcript, source, ...extra }) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout ? JSON.parse(r.stdout) : undefined;
}
const markOf = (h) => (existsSync(markFile(h.dir, SESSION)) ? JSON.parse(readFileSync(markFile(h.dir, SESSION), "utf8")) : undefined);

test("startup, resume and clear (session-start-hook) and fork (sage-codex-hook) each save a start mark", () => {
  for (const source of ["startup", "resume", "clear", "fork"]) {
    const h = hookHome();
    const output = start(h, source);
    assert.deepEqual(limits(output), [], source);
    assert.deepEqual(markOf(h), { session: SESSION, source, lines: ROOT_RECORD.length, pid: process.pid }, source);
  }
});

test("T948: a project with start=sage-mode starts each new session in sage mode: the mode file, the mark and the status say so, and the off phrase holds", () => {
  const h = hookHome();
  const project = join(h.env.HOME, "project");
  mkdirSync(project);
  const cli = (...args) => { const r = spawnSync(process.execPath, [join(PLUGIN, "skills/sage/sage.mjs"), ...args, "--project", project], { env: h.env, encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  const modeOf = () => JSON.parse(readFileSync(join(h.dir, `${stateKey({ session_id: SESSION })}.json`), "utf8"));
  const status = (output) => output.hookSpecificOutput.additionalContext.split("\n")[1];
  cli("init");
  assert.equal(status(start(h, "startup", { cwd: project })), 'To start sage mode, the user sends this message alone: sage mode');
  assert.equal(markOf(h).sage, undefined);
  assert.equal(cli("config", "start=sage-mode"), "name= archived=no start=sage-mode");
  for (const source of ["startup", "clear"]) {
    rmSync(join(h.dir, `${stateKey({ session_id: SESSION })}.json`), { force: true });
    assert.equal(status(start(h, source, { cwd: project })), "sage mode is on in this session, because this project starts each session in sage mode.", source);
    assert.equal(modeOf().sage, true, source);
    assert.equal(markOf(h).sage, true, `${source}: the mark keeps the start in sage mode`);
  }
  start(h, "resume", { cwd: project });
  assert.equal(markOf(h).sage, true, "a resume keeps the start of its record");
  const say = (text) => { const r = spawnSync(process.execPath, [join(PLUGIN, "hooks/sage-codex-hook.mjs")], { env: h.env, encoding: "utf8", input: JSON.stringify({ hook_event_name: "UserPromptSubmit", session_id: SESSION, cwd: project, transcript_path: h.transcript, turn_id: `t-${text}`, prompt: text }) }); assert.equal(r.status, 0, r.stderr); return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput?.additionalContext ?? "" : ""; };
  assert.match(say("what is open?"), /sage mode is on\. You are the user's chief of staff/);
  assert.match(say("sage mode off"), /sage mode is off/);
  assert.equal(modeOf().sage, false);
  start(h, "clear", { cwd: project });
  assert.equal(modeOf().sage, false, "a start in the same session keeps the owner's off");
  const child = hookHome();
  start(child, "startup", { cwd: project, agent_id: "agent-1" });
  start(child, "fork", { cwd: project });
  assert.equal(existsSync(join(child.dir, `${stateKey({ session_id: SESSION })}.json`)) && JSON.parse(readFileSync(join(child.dir, `${stateKey({ session_id: SESSION })}.json`), "utf8")).sage === true, false);
});

test("T948: the owner record reader replays from sage mode on when the mark says that the session started in sage mode", () => {
  const record = read(RECORDS["exec-on"]);
  assert.deepEqual(sw(record, { lines: 0 }), NONE, "a normal start: the on counts for nothing without sage mode");
  assert.deepEqual(sw(record, { lines: 0, sage: true }), ON, "a start in sage mode: the on counts");
  assert.deepEqual(sw(record, { lines: 0, sage: "true" }), NONE, "only the value true counts");
  const off = read([...RECORDS["exec-on"], ...turn("exec", "sage mode off")]);
  assert.deepEqual(sw(off, { lines: 0, sage: true }), OFF, "the off phrase ends it");
});

test("a later start replaces the mark; compact saves none and keeps the earlier one; a child's start saves none", () => {
  const h = hookHome();
  start(h, "compact");
  assert.equal(markOf(h), undefined, "compact alone saves none");
  start(h, "startup");
  appendFileSync(h.transcript, `${JSON.stringify(RECORDS["exec-on"][2])}\n`);
  start(h, "compact");
  assert.deepEqual(markOf(h), { session: SESSION, source: "startup", lines: ROOT_RECORD.length, pid: process.pid });
  start(h, "resume");
  assert.deepEqual(markOf(h), { session: SESSION, source: "resume", lines: ROOT_RECORD.length + 1, pid: process.pid });
  const child = hookHome();
  start(child, "startup", { agent_id: "agent-1" });
  start(child, "fork", { agent_id: "agent-1" });
  assert.equal(markOf(child), undefined);
});

test("T1343, T1274 shape: Codex runs the start hook inside the turn that it starts, 4 context rows after its task_started and before the owner's message; the mark is that turn's start, so a long chat with a turn that never ended merges", () => {
  const rows = RECORDS["exec-on-then-resume"];
  const context = (turn) => [{ ...rows[2], payload: { ...rows[2].payload, internal_chat_message_metadata_passthrough: { turn_id: turn } } }, rows[6], { ...rows[7], payload: { ...rows[7].payload, turn_id: turn } }, rows[8]];
  const ended = (turn, type = "task_complete") => ({ type: "event_msg", payload: { type, turn_id: turn } });
  const RUN = "t1343-resumed-turn", session = SESSION;
  const history = [{ ...META, payload: { ...META.payload, id: session } }, started("mode-turn", "composer"), owner("mode-turn", "sage mode"), ended("mode-turn"),
    started("earlier-on", "composer"), owner("earlier-on", "autopilot on"), ended("earlier-on"),
    started("never-ended", "composer"), owner("never-ended", "check the build")];
  const runStart = history.length;
  const write = (h, lines) => writeFileSync(h.transcript, lines.map((line) => JSON.stringify(line)).join("\n") + "\n");
  const h = hookHome();
  write(h, [...history, started(RUN, "composer"), ...context(RUN)]);
  assert.deepEqual(limits(start(h, "resume")), []);
  const mark = markOf(h);
  const atPrompt = readRecord(h.transcript);
  const accepted = hookOn(atPrompt, RUN, mark, { session, pid: process.pid });
  assert.deepEqual(accepted, { key: { turn: RUN, from: atPrompt.lines } }, "the hook accepts the owner's on in the resumed turn");
  appendFileSync(h.transcript, `${JSON.stringify(owner(RUN, "autopilot on"))}\n`);
  const record = readRecord(h.transcript);
  assert.deepEqual(autopilotSwitch(record, mark, accepted.key), ON);
  assert.deepEqual(dispatchBinding(record, mark, { session, turn: RUN, callId: "t1343-merge-call" }), { turnStart: runStart }, "the merge binds to the resumed turn; the turn that never ended is history");
  assert.deepEqual(autopilotSwitch(record, mark, { turn: "earlier-on", from: 5 }), WAIT, "the on from before the resume still does not count");
  assert.equal(mark.lines, runStart, "the mark is the row of the running turn's task_started, not the record's end");
  for (const type of ["task_complete", "turn_aborted"]) {
    const done = hookHome();
    write(done, [...history, started(RUN, "composer"), ...context(RUN), ended(RUN, type)]);
    start(done, "resume");
    assert.equal(markOf(done).lines, runStart + 6, `${type}: with no running turn, the mark is the record's end`);
  }
});

test("F-T1354-1, -3, -4, -7: a start hook that runs before Codex writes the new turn's task_started does not take an earlier turn that never ended as the mark; the new turn merges, and that turn's on does not count", () => {
  const rows = RECORDS["exec-on-then-resume"];
  const context = (turn) => [{ ...rows[2], payload: { ...rows[2].payload, internal_chat_message_metadata_passthrough: { turn_id: turn } } }, rows[6], { ...rows[7], payload: { ...rows[7].payload, turn_id: turn } }, rows[8]];
  const RUN = "t1354-new-turn", session = SESSION;
  const before = [{ ...META, payload: { ...META.payload, id: session } }, started("mode-turn", "composer"), owner("mode-turn", "sage mode"), { type: "event_msg", payload: { type: "task_complete", turn_id: "mode-turn" } },
    started("never-ended", "composer"), owner("never-ended", "autopilot on")];
  const oldOn = { turn: "never-ended", from: before.length - 1 };
  const h = hookHome();
  writeFileSync(h.transcript, before.map((line) => JSON.stringify(line)).join("\n") + "\n");
  assert.deepEqual(limits(start(h, "resume")), []);
  const mark = markOf(h);
  assert.equal(mark.lines, before.length, "the earlier turn has the owner's message, so it is not the turn that this start runs in: the mark is the record's end");
  appendFileSync(h.transcript, [started(RUN, "composer"), ...context(RUN)].map((line) => `${JSON.stringify(line)}\n`).join(""));
  const atPrompt = readRecord(h.transcript);
  const accepted = hookOn(atPrompt, RUN, mark, { session, pid: process.pid });
  assert.deepEqual(accepted, { key: { turn: RUN, from: atPrompt.lines } });
  appendFileSync(h.transcript, `${JSON.stringify(owner(RUN, "autopilot on"))}\n`);
  const record = readRecord(h.transcript);
  assert.deepEqual(autopilotSwitch(record, mark, accepted.key), ON);
  assert.deepEqual(dispatchBinding(record, mark, { session, turn: RUN, callId: "t1354-merge-call" }), { turnStart: before.length }, "the turn that never ended is history");
  assert.deepEqual(autopilotSwitch(record, mark, oldOn), WAIT, "the on from before this start never counts, also when the resume could not turn autopilot off in the mode file");
  const silent = hookHome();
  writeFileSync(silent.transcript, before.slice(0, -1).map((line) => JSON.stringify(line)).join("\n") + "\n");
  start(silent, "resume");
  appendFileSync(silent.transcript, [started(RUN, "composer"), ...context(RUN), owner(RUN, "autopilot on")].map((line) => `${JSON.stringify(line)}\n`).join(""));
  assert.deepEqual(dispatchBinding(readRecord(silent.transcript), markOf(silent), { session, turn: RUN, callId: "t1354-merge-call" }), { refused: "competing-active-turn" },
    "a documented limit: an earlier turn with no message yet looks like the turn that this start runs in, so merges fail closed until the next start or resume");
  const cause = "an earlier turn of this session never ended, so sage cannot tell which turn is the current one";
  assert.deepEqual(hookOn(readRecord(silent.transcript), RUN, markOf(silent), { session, pid: process.pid }), { why: markRefused(cause) },
    "F-T1356-4: an on that joins the turn refuses in plain words, with the step that helps, and no code");
});

test("T1343: a record that gives no safe start fails closed: no mark, a limit line, and merges wait", () => {
  for (const source of ["startup", "resume", "clear", "fork"]) {
    const h = hookHome();
    start(h, source);
    assert.ok(markOf(h), source);
    appendFileSync(h.transcript, "not json\n");
    assert.deepEqual(limits(start(h, source)), [RECORD_LINE(UNKNOWN_FORM, "start a new session")], `${source}: the reader's cause, and a step that helps`);
    assert.equal(markOf(h), undefined, `${source}: no mark, so the merge check refuses`);
    writeFileSync(h.transcript, [{ ...ROOT_RECORD[0], payload: { ...ROOT_RECORD[0].payload, cli_version: "0.163.0" } }, ...ROOT_RECORD.slice(1)].map((line) => `${JSON.stringify(line)}\n`).join(""));
    assert.deepEqual(limits(start(h, source)), [RECORD_LINE("this session runs Codex 0.163.0, and sage reads the records of Codex 0.164 and later only", "start a new session with Codex 0.164 or later")], `F-T1354-5, ${source}: a resume does not help, so the line does not say resume`);
  }
});

test("a start whose record is another thread's saves no mark and keeps the root thread's mark (F-T663-10)", () => {
  const other = "019a0000-0000-7000-8000-0000000c41d0";
  const threads = {
    "a review thread": { id: other, source: { subagent: "review" } },
    "a thread with the session's id and a subagent source": { id: SESSION, source: { subagent: { other: "guardian" } } },
    "an internal thread": { id: SESSION, source: { internal: "guardian" } },
    "a record of another thread id": { id: other, source: "cli" },
  };
  for (const [name, fields] of Object.entries(threads)) {
    for (const source of ["startup", "resume", "clear", "fork"]) {
      const h = hookHome();
      start(h, "resume");
      const root = markOf(h);
      assert.equal(root.lines, ROOT_RECORD.length);
      const childRecord = recordFile([{ ...META, payload: { ...META.payload, ...fields } }]);
      const output = start(h, source, { transcript_path: childRecord });
      assert.deepEqual(markOf(h), root, `${name}, ${source}: the root thread's mark stays`);
      assert.deepEqual(limits(output), [], `${name}, ${source}: no limit line`);
      const record = readRecord(h.transcript);
      assert.deepEqual(sw(record,markOf(h)), WAIT, `${name}, ${source}`);
      assert.deepEqual(sw(record,{ lines: 1 }), ON, "a mark at the child's line count lets the earlier on count");
    }
  }
});

test("a start of the root thread's new record before Codex writes it marks line 0; a last line that stays partial saves no mark (T1343)", () => {
  for (const source of ["startup", "clear", "fork"]) {
    const h = hookHome();
    rmSync(h.transcript);
    assert.deepEqual(limits(start(h, source)), [], source);
    assert.equal(markOf(h).lines, 0, source);
    writeFileSync(h.transcript, "");
    start(h, source);
    assert.equal(markOf(h).lines, 0, `${source}: an empty record marks line 0`);
    writeFileSync(h.transcript, `${JSON.stringify(ROOT_RECORD[0])}\n{"type":"event_m`);
    assert.deepEqual(limits(start(h, source)), [RECORD_LINE("Codex is still writing its record of this session")], source);
    assert.equal(markOf(h), undefined, `${source}: the reader waits for the last line, then the hook saves no mark`);
  }
});

test("F-T663-19, F-T663-25: another thread's start before its record exists, or with no record, changes no mark, also after a resume", () => {
  for (const source of ["startup", "clear", "fork"]) {
    for (const [name, path] of [["a record not written yet", join(SCRATCH, "rollout-2026-11-07T09-00-01-019a0000-0000-7000-8000-0000000c41d0.jsonl")], ["no record path", undefined], ["an empty path", ""]]) {
      const h = hookHome();
      start(h, "resume");
      const root = markOf(h);
      assert.equal(root.lines, ROOT_RECORD.length);
      for (let i = 0; i < 2; i++) {
        assert.deepEqual(limits(start(h, source, { transcript_path: path })), [], `${source}, ${name}: no limit line`);
        assert.deepEqual(markOf(h), root, `${source}, ${name}: the root thread's mark stays (start ${i + 1})`);
      }
      assert.deepEqual(sw(readRecord(h.transcript), markOf(h)), WAIT, `${source}, ${name}: the on from before the resume does not count`);
    }
  }
  const h = hookHome();
  start(h, "resume");
  chmodSync(h.transcript, 0o000);
  try { assert.deepEqual(limits(start(h, "resume")), [RECORD_LINE(NO_ACCESS, "start a new session")], "F-T1358-4: a resume reads the same file, so the step is a new session"); } finally { chmodSync(h.transcript, 0o600); }
  assert.equal(markOf(h), undefined);
  start(h, "startup", { transcript_path: join(SCRATCH, "rollout-2026-11-07T09-00-02-019a0000-0000-7000-8000-0000000c41d1.jsonl") });
  start(h, "clear", { transcript_path: undefined });
  assert.equal(markOf(h), undefined, "no mark: the reader refuses until the session starts again");
});

test("a resume whose record cannot be counted saves no mark, removes the earlier one, and gives a limit line (F-T663-12); a missing and an empty record follow one rule (F-T1354-2); a missing record says to start a new session, in plain words (F-T1356-5)", () => {
  const empty = join(SCRATCH, `rollout-2026-11-07T09-00-03-${SESSION}.jsonl`);
  writeFileSync(empty, "");
  const NEW = "start a new session";
  for (const [name, path, cause, step] of [["a record that is not found", join(SCRATCH, "missing.jsonl"), MISSING, NEW], ["an empty record", empty, UNKNOWN_FORM, NEW], ["no record path", undefined, NO_RECORD, AGAIN], ["an empty path", "", NO_RECORD, AGAIN]]) {
    const h = hookHome();
    start(h, "startup");
    assert.ok(markOf(h), name);
    const output = start(h, "resume", { transcript_path: path });
    assert.deepEqual(limits(output), [RECORD_LINE(cause, step)], name);
    assert.doesNotMatch(limits(output)[0], /\bE[A-Z]{3,}\b|session_meta/, `${name}: no error code and no reader detail (F-T1358-5)`);
    assert.equal(output.hookSpecificOutput.hookEventName, "SessionStart", `${name}: the event's own answer stays`);
    assert.equal(markOf(h), undefined, `${name}: no mark, so the reader refuses`);
    const fresh = hookHome();
    assert.deepEqual(limits(start(fresh, "resume", { transcript_path: path })), limits(output), `${name}, no earlier mark`);
    assert.equal(markOf(fresh), undefined, name);
  }
});

test("a failed mark save gives the user a plain limit line with its next step, never blocks, and removes the earlier mark", () => {
  for (const sentence of [...RECORD_LINE(NO_ACCESS).split(/(?<=\.) /), ...FOLDER_LINE("X", "no permission").split(/(?<=\.) /)]) assert.ok(sentence.split(" ").length <= 25, sentence);
  for (const source of ["resume", "fork"]) {
    const h = hookHome();
    start(h, source);
    assert.ok(markOf(h), source);
    chmodSync(h.transcript, 0o000);
    try {
      const output = start(h, source);
      assert.deepEqual(limits(output), [RECORD_LINE(NO_ACCESS, "start a new session")], source);
      assert.equal(output.hookSpecificOutput.hookEventName, "SessionStart", "the event's own answer stays");
      assert.equal(markOf(h), undefined, `${source}: no stale mark stays`);
    } finally { chmodSync(h.transcript, 0o600); }
    chmodSync(join(h.dir, "marks"), 0o500);
    try {
      assert.deepEqual(limits(start(h, source)), [FOLDER_LINE(join(h.dir, "marks"), "no permission")], source);
    } finally { chmodSync(join(h.dir, "marks"), 0o700); }
    const blocked = hookHome();
    mkdirSync(blocked.env.SAGE_HOME);
    mkdirSync(dirname(blocked.dir), { mode: 0o500 });
    try {
      assert.ok(limits(start(blocked, source)).includes(FOLDER_LINE(blocked.dir, "no permission")), source);
      assert.equal(markOf(blocked), undefined);
    } finally { chmodSync(dirname(blocked.dir), 0o700); }
  }
});

test("F-T663-20: when the mode folder cannot change and has no marks folder, the line names the mode folder, which is there", () => {
  for (const source of ["startup", "fork"]) {
    const h = hookHome();
    mkdirSync(h.dir, { recursive: true, mode: 0o700 });
    chmodSync(h.dir, 0o500);
    try {
      assert.deepEqual(limits(start(h, source)).filter((line) => line.includes("note of this session start")), [FOLDER_LINE(h.dir, "no permission")], source);
    } finally { chmodSync(h.dir, 0o700); }
    assert.equal(existsSync(join(h.dir, "marks")), false);
  }
});
