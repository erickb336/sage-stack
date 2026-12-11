import "./test-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { renderMessage } from "../packages/sage-core/message-checks.mjs";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const TOOLS = { claude: at("../plugins/sage/skills/sage/sage.mjs"), codex: at("../plugins/sage-codex/skills/sage/sage.mjs") };
const MARK = "ZQX-MARKER";

function world(t) {
  const dir = mkdtempSync(join(tmpdir(), "sage-misses-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = { ...process.env, HOME: join(dir, "home"), SAGE_HOME: join(dir, "sage") };
  delete env.SAGE_HOOKS_STATE;
  mkdirSync(env.HOME, { recursive: true });
  const misses = (tool) => spawnSync(process.execPath, [TOOLS[tool], "misses"], { cwd: dir, env, encoding: "utf8", timeout: 60_000 });
  return { dir, env, misses };
}

const line = (row) => JSON.stringify(row);
const FIXTURES = {
  ".hooks/message-misses.jsonl": [
    line({ at: "2026-12-08T10:00:00Z", kind: "question", problems: ["raw ids", "missing: Due"], stopped: true }),
    line({ at: "2026-12-08T10:01:00Z", kind: "question", problems: ["raw ids"], stopped: false }),
    line({ at: "2026-12-08T11:00:00Z", kind: null, problems: ["hidden ask"], stopped: true }),
    `{"at": "2026-12-08T12:00:00Z", "kind": "${MARK}-1 a broken line with the words of a message`,
    line({ at: "2026-12-08T13:00:00Z", kind: `${MARK}-2 kind`, problems: [`${MARK}-3 the owner's words in place of a reason`], stopped: true }),
    line({ at: "2026-12-08T14:00:00Z", kind: "report", stopped: true, text: `${MARK}-4 a message text field` }),
    line({ at: "2026-12-08T15:00:00Z", kind: "report", problems: [], stopped: false }),
    `${MARK}-5 plain words of a message`,
    line(`${MARK}-6 a JSON string, not a row`),
  ].join("\n") + "\n",
  ".hooks/codex/message-misses.jsonl": [
    line({ at: "2026-12-09T10:00:00Z", kind: "progress", problems: ["tree marks", "missing: Next"], stopped: true }),
    line({ at: "2026-12-09T10:01:00Z", kind: "progress", problems: [`missing: ${MARK}-7 part words`], stopped: false }),
  ].join("\n") + "\n",
  ".hooks/shape-misses.jsonl": [
    line({ at: "2026-11-20T10:00:00Z", kind: "question", problems: ["missing: What I need from you", "raw ids"] }),
    line({ at: "2026-11-20T10:00:00Z", kind: "question", problems: ["inline label: Due"] }),
  ].join("\n") + "\n",
};

const EXPECTED = (root) => `Messages to the owner that the message check caught, counted by reason. A message with two reasons counts once under each. This command reads only the reason names: it prints, copies and keeps no message text.

${root}/.hooks/message-misses.jsonl · 9 lines · 4 stopped, 2 not stopped · 3 unreadable
| reason | stopped | not stopped |
| --- | --- | --- |
| (no reason in the line) | 1 | 1 |
| raw ids | 1 | 1 |
| (not a reason of this sage) | 1 | 0 |
| hidden ask | 1 | 0 |
| missing: Due | 1 | 0 |

${root}/.hooks/shape-misses.jsonl · 2 lines · 0 stopped, 2 not stopped
| reason | stopped | not stopped |
| --- | --- | --- |
| inline label: Due | 0 | 1 |
| missing: (a part name of an older sage) | 0 | 1 |
| raw ids | 0 | 1 |

${root}/.hooks/codex/message-misses.jsonl · 2 lines · 1 stopped, 1 not stopped
| reason | stopped | not stopped |
| --- | --- | --- |
| missing: (a part name of an older sage) | 0 | 1 |
| missing: Next | 1 | 0 |
| tree marks | 1 | 0 |`;

const digest = (dir) => {
  const hash = createHash("sha256");
  const walk = (folder) => { for (const name of readdirSync(folder).sort()) { const path = join(folder, name); if (statSync(path).isDirectory()) walk(path); else hash.update(`${path}\n`).update(readFileSync(path)); } };
  walk(dir);
  return hash.digest("hex");
};

test("misses counts the caught messages by reason in both providers' hook folders, and no word of a message reaches its output, its errors or a file", (t) => {
  const w = world(t);
  for (const [name, text] of Object.entries(FIXTURES)) {
    mkdirSync(join(w.env.SAGE_HOME, name, ".."), { recursive: true });
    writeFileSync(join(w.env.SAGE_HOME, name), text);
  }
  const before = digest(w.dir);
  for (const tool of ["claude", "codex"]) {
    const r = w.misses(tool);
    assert.equal(r.status, 0, `${tool}: ${r.stderr}`);
    assert.equal(r.stdout.trimEnd(), EXPECTED(w.env.SAGE_HOME), tool);
    assert.equal(r.stderr, "", tool);
    assert.ok(!`${r.stdout}${r.stderr}`.includes(MARK), `${tool}: a word of a message reached the output`);
    if (tool === "claude") t.diagnostic(`misses:\n${r.stdout}`);
  }
  assert.equal(digest(w.dir), before, "misses wrote, moved or removed no file");
});

test("misses says that there is nothing to count when no hook folder holds a count file, and a folder in place of a file is named, not read", (t) => {
  const w = world(t);
  let r = w.misses("claude");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /No message-misses\.jsonl or shape-misses\.jsonl in .*: nothing to count\.\n$/);
  mkdirSync(join(w.env.SAGE_HOME, ".hooks", "message-misses.jsonl"), { recursive: true });
  r = w.misses("claude");
  assert.match(r.stdout, /\/\.hooks\/message-misses\.jsonl · not counted: not a regular file/);
});

test("misses refuses a word after it", (t) => {
  const w = world(t);
  const r = spawnSync(process.execPath, [TOOLS.claude, "misses", "all"], { cwd: w.dir, env: w.env, encoding: "utf8", timeout: 60_000 });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /misses takes no words/);
});

test("a message that the Claude hook really stops is counted by its reason, with no word of it in the count", (t) => {
  const w = world(t);
  const state = join(w.dir, "state");
  const env = { ...w.env, SAGE_HOOKS_STATE: state };
  mkdirSync(join(w.dir, "project"));
  const send = (event) => {
    const r = spawnSync("node", [at("../plugins/sage/hooks/launcher.mjs"), "sage-hook.mjs"], {
      input: JSON.stringify({ session_id: "s1", transcript_path: join(w.dir, "t.jsonl"), cwd: join(w.dir, "project"), prompt_id: "p1", permission_mode: "default", ...event }),
      encoding: "utf8", env, timeout: 60_000, killSignal: "SIGKILL",
    });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout) : undefined;
  };
  send({ hook_event_name: "UserPromptSubmit", prompt: "sage mode" });
  const question = renderMessage(JSON.parse(readFileSync(at("./fixtures/messages/02-question.json"), "utf8"))).text;
  const missed = question.replace(/\n\n### Due\n\n[\s\S]*?(?=\n\n)/, "").replace("Should sage stop", `Should T77 stop ${MARK}`);
  assert.ok(missed.includes(MARK));
  const out = send({ hook_event_name: "Stop", effort: {}, stop_hook_active: false, last_assistant_message: missed, background_tasks: [], session_crons: [] });
  assert.equal(out?.decision, "block");
  const r = spawnSync(process.execPath, [TOOLS.claude, "misses"], { cwd: w.dir, env, encoding: "utf8", timeout: 60_000 });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes(`${state}/message-misses.jsonl · 1 line · 1 stopped, 0 not stopped\n| reason | stopped | not stopped |\n| --- | --- | --- |\n| missing: Due | 1 | 0 |\n| raw ids | 1 | 0 |`), r.stdout);
  assert.ok(!`${r.stdout}${r.stderr}`.includes(MARK) && !r.stdout.includes("T77"));
});
