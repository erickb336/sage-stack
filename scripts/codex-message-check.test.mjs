import "./test-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { ROOT } from "./build.mjs";
import { renderMessage } from "../plugins/sage-codex/core/index.mjs";
import { OWNER_PORT } from "./fixtures/owner-board-guard.mjs";

const PLUGIN = join(ROOT, "plugins/sage-codex");
const fixture = (name) => JSON.parse(readFileSync(join(ROOT, "scripts/fixtures/messages", name), "utf8"));
const QUESTION = renderMessage(fixture("02-question.json"), { pagePath: (name) => `/pages/T1/${name}` }).text;
const MISSED = QUESTION.replace(/\n\n### Due\n\n[\s\S]*?(?=\n\n)/, "").replace("### Where\n\n", "### Where\n\nT4242 waits. ");

const OLD = { Where: "Where this is", Approve: "What you approve", Choice: "The one real choice in it", Default: "If you do not answer", Due: "Needed by", "Weak points": "The bad side of my pick", Next: "After you answer" };
const OLD_QUESTION = Object.entries(OLD).reduce((text, [now, before]) => text.replace(`### ${now}\n`, `### ${before}\n`), QUESTION).replaceAll("   - Next: ", "   - What happens next: ");
const SHORT = ["Where", "Approve", "Choice", "Default", "Due", "Next"];

let sessions = 0, turns = 0;
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "sage-codex-message-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const codex = join(dir, ".codex");
  mkdirSync(join(codex, "plugins/cache/sage/sage"), { recursive: true });
  cpSync(PLUGIN, join(codex, "plugins/cache/sage/sage/0.1.0"), { recursive: true });
  const { SAGE_HOME, CODEX_HOME, ...inherited } = process.env;
  const env = { ...inherited, HOME: dir, CODEX_HOME: codex, SAGE_HOME: join(dir, "sage-home") };
  const installed = spawnSync(process.execPath, [join(codex, "plugins/cache/sage/sage/0.1.0/skills/sage/sage.mjs"), "hooks", "install"], { cwd: dir, env, encoding: "utf8" });
  assert.equal(installed.status, 0, installed.stderr);
  const session = `019b${String(++sessions).padStart(4, "0")}-0000-7000-8000-000000000000`;
  const base = { session_id: session, transcript_path: null, cwd: dir, model: "fixture", permission_mode: "default" };
  const launch = (event, fields) => {
    const r = spawnSync(process.execPath, [join(codex, "sage-hooks/launch.mjs"), event], { cwd: dir, env, input: JSON.stringify({ ...base, hook_event_name: event, ...fields }), encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout) : undefined;
  };
  const prompt = (text) => launch("UserPromptSubmit", { turn_id: `turn-${++turns}`, prompt: text });
  const stop = (message, again = false) => launch("Stop", { turn_id: `turn-${turns}`, stop_hook_active: again, last_assistant_message: message });
  const note = (output) => output?.hookSpecificOutput?.additionalContext;
  const misses = join(dir, "sage-home/.hooks/codex/message-misses.jsonl");
  return { dir, prompt, stop, note, misses, launch, count: () => (existsSync(misses) ? readFileSync(misses, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []) };
}

test("the chief gets the presentation skill and message tool on entry and after compaction, and Stop catches an untyped reply once", (t) => {
  const s = setup(t), first = s.note(s.prompt("sage mode"));
  const restored = s.note(s.launch("SessionStart", { source: "compact" }));
  const reply = "---\n\nThe export failed.\n\nTwo answers are pending.\n- Keep the file.\n- Try the copy.";
  assert.equal(s.stop(reply)?.decision, "block");
  assert.equal(s.stop(reply, true), undefined);
  const incident = renderMessage(fixture("06-incident.json")).text;
  assert.equal(s.stop(incident), undefined);
  assert.equal(s.stop(incident.replace("### Cause", ""))?.decision, "block");
  assert.deepEqual(s.count().map((m) => m.problems), [["missing kind"], ["missing kind"], ["missing: Cause"]]);
  for (const text of [first, restored]) {
    assert.match(text, /The tools are [^.]*`message`/);
    assert.ok(text.includes(join(s.dir, ".codex/plugins/cache/sage/sage/0.1.0/skills/presentation/SKILL.md")));
  }
});

test("sage's entries include Stop: hooks install writes it, and the launcher runs the check at Stop", (t) => {
  const s = setup(t);
  const hooks = JSON.parse(readFileSync(join(s.dir, ".codex/hooks.json"), "utf8")).hooks;
  assert.deepEqual(hooks.Stop, [{ hooks: [{ type: "command", command: `node "${join(s.dir, ".codex/sage-hooks/launch.mjs")}" Stop`, timeout: 10 }] }]);
});

test("a chief message that names its kind and misses its shape is stopped once, with the kind and each problem, and each miss is one count line with no message text", (t) => {
  const s = setup(t), start = Date.now();
  assert.match(s.note(s.prompt("sage mode")), /You are the user's chief of staff/);
  assert.deepEqual(s.stop(MISSED), { decision: "block", reason: [
    'sage: the owner reads your last message cold, and it names the kind "question" on its first line, but misses the shape of that kind:',
    "- raw ids in the message: T4242. Name the work in words; put its ids in the Ref line",
    '- a question needs "Due"',
    "Write the whole message again now, with each problem fixed: the presentation skill gives each kind's parts, and sage's message command prints a message in its kind's shape. This check stops a message once: your next message ends the turn as it is.",
  ].join("\n") });
  assert.equal(s.stop(MISSED, true), undefined, "the stop after the block goes through: never twice in a row");
  assert.equal(s.note(s.prompt("ok, go on")), undefined, "no note at the next prompt");
  const lines = s.count();
  assert.deepEqual(lines.map((l) => l.stopped), [true, false], "F-T1386-11: each message that misses is one line, and only the stopped one says so");
  assert.deepEqual(Object.keys(lines[0]), ["at", "kind", "problems", "stopped"]);
  assert.ok(Date.parse(lines[0].at) >= start && Date.parse(lines[0].at) <= Date.now(), "the time of the miss");
  assert.deepEqual(lines[0], { at: lines[0].at, kind: "question", problems: ["raw ids", "missing: Due"], stopped: true });
  assert.doesNotMatch(readFileSync(s.misses, "utf8"), /T4242|waits/, "no word of the message");
});

test("T1378: a chief message with no kind line is checked: a raw id, a pairing link or a hidden ask stops it once; the rewrite ends the turn", (t) => {
  const s = setup(t);
  s.prompt("sage mode");
  for (const [message, names] of [["Nothing has changed: T12 waits for G7.", ["raw ids"]],
    ["The board runs again: http://127.0.0.1:4/app/#pair=abc", ["pairing link"]],
    ["The design is ready. Want me to start the build?", ["hidden ask"]]]) {
    const out = s.stop(message);
    assert.equal(out?.decision, "block", message);
    assert.match(out.reason, /breaks sage's rules for a message to the owner/);
    assert.equal(s.stop(message, true), undefined, `once: ${message}`);
    assert.deepEqual(s.count().at(-1).problems, names);
  }
  assert.equal(s.stop("The design is ready.\n\n### Needs you\n\nWant me to start the build?\n\nRef: T12"), undefined, "the rewrite passes");
});

test("F-T1378-7: a message that breaks a rule and holds a board link that does not work: one stop gives both reasons, and the stop that it started passes", (t) => {
  const s = setup(t);
  s.prompt("sage mode");
  const message = `Nothing has changed: T12 waits. The board: http://127.0.0.1:${OWNER_PORT}/app/`;
  const out = s.stop(message);
  assert.equal(out?.decision, "block");
  const [miss, link, ...rest] = out.reason.split("\n\n");
  assert.match(miss, /^sage: the owner reads your last message cold[\s\S]*\n- raw ids in the message: T12\./);
  assert.ok(link.startsWith(`sage: a board link in your message does not work: http://127.0.0.1:${OWNER_PORT}/app/. The board has no config yet.`), link);
  assert.deepEqual(rest, []);
  assert.equal(s.stop(message, true), undefined, "never two stops in a row");
  assert.equal(s.count().length, 2, "each stop that breaks a rule is counted");
});

test("T1093: a chief message with the labels from before the short labels is stopped once, and the reason names each short label", (t) => {
  const s = setup(t);
  s.prompt("sage mode");
  assert.match(OLD_QUESTION, /### Where this is\n[\s\S]*### Needed by\n/);
  const { reason } = s.stop(OLD_QUESTION);
  assert.deepEqual(reason.split("\n").filter((line) => line.startsWith("- ")), SHORT.map((label) => `- a question needs "${label}"`));
});

test("a message that fits its kind's shape, a plain message that breaks no rule, and a turn with no message are not stopped and not counted", (t) => {
  const s = setup(t);
  s.prompt("sage mode");
  assert.equal(s.stop(QUESTION), undefined);
  assert.equal(s.stop("Done: the build passed.\n├─ next"), undefined);
  assert.equal(s.stop(null), undefined, "Codex gives null for a turn with no message");
  assert.deepEqual(s.count(), []);
});

test("out of sage mode there is no chief, so a miss is not stopped and not counted", (t) => {
  const s = setup(t);
  assert.equal(s.stop(MISSED), undefined);
  assert.deepEqual(s.count(), [], "not the chief's message");
  s.prompt("sage mode");
  s.prompt("sage mode off");
  assert.equal(s.stop(MISSED), undefined);
});

test("a count that cannot be written still stops the message once, and a message that is not text stops nothing", (t) => {
  const s = setup(t);
  s.prompt("sage mode");
  mkdirSync(s.misses);
  assert.equal(s.stop(MISSED)?.decision, "block", "a count that cannot be written still stops the message");
  assert.equal(s.stop({ not: "text" }), undefined);
});

test("F-T1386-5: the count goes only into a private folder: a hooks folder that others can write gets no line, and the message is still stopped once", (t) => {
  const s = setup(t);
  s.prompt("sage mode");
  chmodSync(dirname(s.misses), 0o777);
  assert.equal(s.stop(MISSED)?.decision, "block");
  assert.equal(existsSync(s.misses), false, "no line in a folder that others can write");
  chmodSync(dirname(s.misses), 0o700);
  assert.equal(s.stop(MISSED)?.decision, "block");
  assert.equal(s.count().length, 1, "a private folder gets its line");
});
