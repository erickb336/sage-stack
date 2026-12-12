import "./test-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { renderMessage, textProblems } from "../packages/sage-core/message-checks.mjs";

const PLUGIN = fileURLToPath(new URL("../plugins/sage", import.meta.url));
const fixture = (name) => JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/messages/${name}`, import.meta.url)), "utf8"));
const QUESTION = renderMessage(fixture("02-question.json")).text;
const MISSED = QUESTION.replace(/\n\n### Due\n\n[\s\S]*?(?=\n\n)/, "").replace("Should sage stop", "Should T77 stop");

const OLD = { Where: "Where this is", Approve: "What you approve", Choice: "The one real choice in it", Default: "If you do not answer", Due: "Needed by", "Weak points": "The bad side of my pick", Next: "After you answer" };
const OLD_QUESTION = Object.entries(OLD).reduce((text, [now, before]) => text.replace(`### ${now}\n`, `### ${before}\n`), QUESTION).replaceAll("   - Next: ", "   - What happens next: ");
const SHORT = ["Where", "Approve", "Choice", "Default", "Due", "Next"];

function session(plugin = PLUGIN) {
  const dir = mkdtempSync(join(tmpdir(), "sage-shape-"));
  mkdirSync(join(dir, "project"));
  const env = { ...process.env, HOME: join(dir, "home"), SAGE_HOME: join(dir, "sage"), SAGE_HOOKS_STATE: join(dir, "state") };
  const send = (event) => {
    const r = spawnSync("node", [join(plugin, "hooks/launcher.mjs"), "sage-hook.mjs"], {
      input: JSON.stringify({ session_id: "s1", transcript_path: join(dir, "t.jsonl"), cwd: join(dir, "project"), prompt_id: "p1", permission_mode: "default", ...event }),
      encoding: "utf8", env, timeout: 60_000, killSignal: "SIGKILL",
    });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout) : undefined;
  };
  const prompt = (text) => send({ hook_event_name: "UserPromptSubmit", prompt: text })?.hookSpecificOutput?.additionalContext;
  const stop = (message, again = false) => send({ hook_event_name: "Stop", effort: {}, stop_hook_active: again, last_assistant_message: message, background_tasks: [], session_crons: [] });
  const misses = () => {
    const file = join(dir, "state", "message-misses.jsonl");
    return existsSync(file) ? readFileSync(file, "utf8").trimEnd().split("\n").map((line) => JSON.parse(line)) : [];
  };
  return { dir, send, prompt, stop, misses };
}

const problemLines = (reason) => reason.split("\n").filter((line) => line.startsWith("- "));

test("the chief gets the presentation skill on entry and after compaction, and Stop catches an untyped reply once", () => {
  const s = session(), first = s.prompt("sage mode");
  s.send({ hook_event_name: "PostCompact" });
  const restored = s.prompt("continue");
  const reply = "---\n\nThe export failed.\n\nTwo answers are pending.\n- Keep the file.\n- Try the copy.";
  assert.equal(s.stop(reply)?.decision, "block");
  assert.equal(s.stop(reply, true), undefined);
  const incident = renderMessage(fixture("06-incident.json")).text;
  assert.equal(s.stop(incident), undefined);
  assert.equal(s.stop(incident.replace("### Cause", ""))?.decision, "block");
  assert.deepEqual(s.misses().map((m) => m.problems), [["missing kind"], ["missing kind"], ["missing: Cause"]]);
  for (const text of [first, restored]) {
    assert.match(text, /skills\/presentation\/SKILL\.md/);
    assert.ok(text.includes(PLUGIN));
  }
});

test("a chief's message that names its kind and misses its shape is stopped once, with the kind and each problem, and is counted with no text of the message", () => {
  const s = session();
  assert.match(s.prompt("sage mode"), /sage mode is on/);
  const problems = textProblems(MISSED);
  assert.ok(problems.some((p) => /needs "Due"/.test(p)) && problems.some((p) => /raw ids/.test(p)), "the fixture misses two ways");
  const out = s.stop(MISSED);
  assert.equal(out.decision, "block");
  assert.match(out.reason, /^sage: the owner reads your last message cold, and it names the kind "question"/, "the reason names the kind");
  assert.deepEqual(problemLines(out.reason), problems.map((p) => `- ${p}`), "the reason names each problem");
  assert.equal(s.stop(MISSED, true), undefined, "the stop after the block goes through: never twice in a row");
  assert.equal(s.prompt("go on"), undefined, "no note at the next prompt");
  const [miss, ...more] = s.misses();
  assert.deepEqual(more.map((m) => m.stopped), [false], "F-T1386-11: each message that misses is counted, and only the first one says that it was stopped");
  assert.deepEqual(Object.keys(miss), ["at", "kind", "problems", "stopped"]);
  assert.equal(miss.stopped, true);
  assert.ok(Math.abs(Date.parse(miss.at) - Date.now()) < 10 * 60_000, "the time of the miss");
  assert.equal(miss.kind, "question");
  assert.deepEqual(miss.problems, ["raw ids", "missing: Due"]);
  const line = readFileSync(join(s.dir, "state", "message-misses.jsonl"), "utf8");
  assert.ok(!line.includes("T77") && !line.includes("Should"), "no id and no words of the message");
});

test("T1378: a chief's message with no kind line is checked: a raw id, a pairing link or a hidden ask stops it once; the rewrite ends the turn", () => {
  const s = session();
  s.prompt("sage mode");
  for (const [message, names] of [["Nothing has changed: T12 waits for G7.", ["raw ids"]],
    ["The board runs again: http://127.0.0.1:4/app/#pair=abc", ["pairing link"]],
    ["The design is ready. Want me to start the build?", ["hidden ask"]]]) {
    const out = s.stop(message);
    assert.equal(out?.decision, "block", message);
    assert.match(out.reason, /breaks sage's rules for a message to the owner/);
    assert.equal(problemLines(out.reason).length, names.length, message);
    assert.equal(s.stop(message, true), undefined, `once: ${message}`);
    assert.deepEqual(s.misses().at(-1), { at: s.misses().at(-1).at, kind: null, problems: names, stopped: false });
  }
  assert.equal(s.stop("The design is ready.\n\n### Needs you\n\nWant me to start the build?\n\nRef: T12"), undefined, "the rewrite passes");
});

test("T1093: a chief's message with the labels from before the short labels is stopped once, and the reason names each short label", () => {
  const s = session();
  s.prompt("sage mode");
  assert.match(OLD_QUESTION, /### Where this is\n[\s\S]*### Needed by\n/);
  const out = s.stop(OLD_QUESTION);
  assert.equal(out.decision, "block");
  assert.deepEqual(problemLines(out.reason), SHORT.map((label) => `- a question needs "${label}"`));
});

test("a chief's message that fits its shape, or a plain message that breaks no rule, is not stopped and not counted", () => {
  const s = session();
  s.prompt("sage mode");
  for (const message of [QUESTION, "Done: the build passed, and ├─ is a tree mark.", "Starting the lead for the new words now."]) {
    assert.equal(s.stop(message), undefined, message.split("\n", 1)[0]);
    assert.equal(s.prompt("go on"), undefined);
  }
  assert.deepEqual(s.misses(), []);
});

test("F-T1386-11: an agent's message is not the chief's: SubagentStop with a message that breaks every rule is not stopped by the message check and not counted", () => {
  const s = session();
  s.prompt("sage mode");
  const out = s.send({ hook_event_name: "SubagentStop", agent_id: "a1", agent_type: "general-purpose", agent_transcript_path: join(s.dir, "a1.jsonl"), stop_hook_active: false, last_assistant_message: "T12 waits for G7. Shall I merge it? http://127.0.0.1:4/app/#pair=abc" });
  assert.doesNotMatch(JSON.stringify(out ?? {}), /owner reads your last message cold/);
  assert.deepEqual(s.misses(), []);
  assert.equal(s.stop("T12 waits for G7.")?.decision, "block", "the chief's own Stop is still checked");
});

test("out of sage mode, a message that misses its shape is not stopped: only the chief's messages are checked", () => {
  const s = session();
  assert.equal(s.prompt("hello"), undefined);
  assert.equal(s.stop(MISSED), undefined);
  assert.equal(s.prompt("go on"), undefined);
  assert.deepEqual(s.misses(), []);
});

test("an error in the check stops nothing", () => {
  const plugin = mkdtempSync(join(tmpdir(), "sage-plugin-"));
  cpSync(PLUGIN, plugin, { recursive: true });
  const checks = join(plugin, "core/message-checks.mjs"), text = readFileSync(checks, "utf8");
  assert.ok(text.includes("export function messageMiss(text) {"));
  writeFileSync(checks, text.replace("export function messageMiss(text) {", 'export function messageMiss(text) {\n  throw new Error("a broken check");'));
  const s = session(plugin);
  assert.match(s.prompt("sage mode"), /sage mode is on/);
  assert.equal(s.stop(MISSED), undefined, "no block");
  assert.deepEqual(s.misses(), []);
  const real = session();
  real.prompt("sage mode");
  assert.match(real.stop(MISSED).reason, /the kind "question"/);
});

test("F-T1004-2: a message with thousands of problems gives a reason of 20 problems and the count of the rest, and the session's hook state stays readable", () => {
  const s = session();
  s.prompt("sage mode");
  const many = `PROGRESS\n\nThe build moved on\n\n${"```\n├\n```\n".repeat(12_000)}`;
  const all = textProblems(many);
  assert.ok(all.length > 12_000);
  const out = s.stop(many);
  assert.ok(statSync(join(s.dir, "state", "s1.json")).size < 64 * 1024, "the hook state stays small");
  assert.deepEqual(problemLines(out.reason), [...all.slice(0, 20).map((p) => `- ${p}`), `- and ${all.length - 20} more`]);
  const [{ problems: names }] = s.misses();
  assert.equal(names[0], "picture");
  assert.equal(new Set(names).size, names.length, "the count names each kind of problem once");
});

test("F-T1004-2: the raw-id problem lists at most 20 ids, and the count of the rest", () => {
  const s = session();
  s.prompt("sage mode");
  const ids = Array.from({ length: 5_000 }, (_, i) => `T${i + 1}`);
  const [line, ...rest] = problemLines(s.stop(QUESTION.replace("Should sage stop", `Should ${ids.join(" ")} stop`)).reason);
  assert.deepEqual(rest, []);
  assert.equal(line, `- raw ids in the message: ${ids.slice(0, 20).join(", ")} and 4980 more. Name the work in words; put its ids in the Ref line`);
});

test("F-T1004-5: a picture with very many problems gives a reason and a count, not an error", () => {
  const s = session();
  s.prompt("sage mode");
  const wide = `PROGRESS\n\nThe build moved on\n\nThe flow\n\`\`\`\n${`${"x".repeat(47)}\n`.repeat(200_000)}\`\`\`\n`;
  const lines = problemLines(s.stop(wide).reason);
  assert.equal(lines.length, 21);
  assert.equal(lines[0], "- picture 1: line 1 is 47 columns: a picture has at most 46");
  assert.match(lines[20], /^- and \d+ more$/);
  assert.equal(s.misses().length, 1);
  assert.equal(s.misses()[0].problems[0], "picture");
});
