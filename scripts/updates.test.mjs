import "./test-env.mjs";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

process.env.SAGE_HOME = join(process.env.HOME, ".sage");
const PLUGINS = { claude: "../plugins/sage/core/updates.mjs", codex: "../plugins/sage-codex/core/updates.mjs" };
const pagesOf = (t) => {
  const root = mkdtempSync(join(tmpdir(), "sage-updates-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return join(root, "sage-worktrees", "sage-abc", "pages", "T1");
};
const save = (pages, name, line, seconds) => {
  mkdirSync(join(pages, "updates"), { recursive: true });
  writeFileSync(join(pages, "updates", `${name}.png`), "\x89PNG sample picture");
  writeFileSync(join(pages, "updates", `${name}.txt`), `${line}\n`);
  if (seconds !== undefined) utimesSync(join(pages, "updates", `${name}.txt`), seconds, seconds);
};
const T0 = 1_765_720_000;
const watch = (script, ...args) => spawnSync(process.execPath, [fileURLToPath(new URL(script, import.meta.url)), ...args], { encoding: "utf8", timeout: 30_000 });
const since = (out) => /^next: --since (\S+)$/m.exec(out)[1];

for (const [provider, script] of Object.entries(PLUGINS)) {
  test(`${provider}: the chief's waiting watcher ends at an agent's note, with its line and its picture, while the agent works`, async (t) => {
    const pages = pagesOf(t);
    const child = spawn(process.execPath, [fileURLToPath(new URL(script, import.meta.url)), pages, "--wait"], { env: { ...process.env, SAGE_WAIT_MS: "20000" } });
    let out = "", ended = false;
    child.stdout.on("data", (chunk) => { out += chunk; });
    const exit = new Promise((done) => child.on("exit", (code) => { ended = true; done(code); }));
    t.after(() => child.kill());
    await new Promise((done) => setTimeout(done, 1500));
    assert.equal(ended, false, "with no note yet, the watcher still waits (the folder does not exist yet)");
    save(pages, "R12-1", "The first screen renders: the task list with 3 sample tasks");
    assert.equal(await exit, 0);
    assert.match(out, /^R12-1 · \d\d:\d\d · The first screen renders: the task list with 3 sample tasks$/m);
    assert.ok(out.includes(`picture: ${join(pages, "updates", "R12-1.png")} (Page block file: updates/R12-1.png)`), out);
    assert.match(out, /^next: --since \d+(\.\d+)?$/m);
  });

  test(`${provider}: --since shows only the notes after the last one seen, oldest first, and a note with no picture says so`, async (t) => {
    const pages = pagesOf(t);
    save(pages, "R12-1", "The first screen renders", T0);
    const first = watch(script, pages);
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stdout, /^R12-1 · /m);
    const none = watch(script, pages, "--since", since(first.stdout));
    assert.equal(none.stdout, `no new update\nnext: --since ${since(first.stdout)}\n`, "nothing new: the same --since comes back");
    save(pages, "R12-2", "The empty state works", T0 + 2);
    writeFileSync(join(pages, "updates", "R13-1.txt"), "A designer's first sketch\n");
    utimesSync(join(pages, "updates", "R13-1.txt"), T0 + 1, T0 + 1);
    const next = watch(script, pages, "--since", since(first.stdout));
    assert.deepEqual(next.stdout.split("\n").filter((line) => /^R1\d-/.test(line)).map((line) => line.split(" · ")[0]), ["R13-1", "R12-2"], "oldest note first, by its time, not by its name");
    assert.match(next.stdout, /^R13-1 · .*A designer's first sketch\n {2}picture: none$/m);
    assert.equal(since(next.stdout), String((T0 + 2) * 1000), "the next --since is the time of the newest note");
  });

  test(`${provider}: the watcher writes the owner's phone page: every update so far, newest first, each picture embedded, and a text line for a picture over the limit`, async (t) => {
    const { PICTURE_BUDGET } = await import(new URL(script, import.meta.url));
    const pages = pagesOf(t), dir = join(pages, "updates");
    save(pages, "R12-1", "The first screen renders", T0);
    writeFileSync(join(dir, "R12-1.png"), "first sample picture");
    const first = watch(script, pages);
    assert.ok(first.stdout.includes(`page: ${join(dir, "index.html")} (Page block file: updates/index.html)`), first.stdout);
    save(pages, "R12-2", "The empty state <works> & \"says\" so", T0 + 2);
    writeFileSync(join(dir, "R12-2.png"), "second sample picture");
    save(pages, "R13-1", "A designer's large sketch", T0 + 1);
    writeFileSync(join(dir, "R13-1.png"), Buffer.alloc(PICTURE_BUDGET + 1, 1));
    const next = watch(script, pages, "--since", since(first.stdout));
    assert.match(next.stdout, /^page: /m, "a new note writes the page again");
    const page = readFileSync(join(dir, "index.html"), "utf8");
    assert.deepEqual([...page.matchAll(/<h2>(.*?)<\/h2>/g)].map((m) => m[1]), ["The empty state &#60;works&#62; &#38; &#34;says&#34; so", "A designer&#39;s large sketch", "The first screen renders"], "newest first, every update so far, the note's text escaped");
    const pictures = [...page.matchAll(/<img [^>]*src="([^"]*)"/g)].map((m) => m[1]);
    assert.deepEqual(pictures, ["second sample picture", "first sample picture"].map((text) => `data:image/png;base64,${Buffer.from(text).toString("base64")}`), "each picture within the limit is in the page itself");
    assert.match(page.split("<article>")[2], /^<h2>A designer.*<p class="note">The picture is \d+ KB, over the page's limit of \d+ KB for one picture: open updates\/R13-1\.png in the pages folder\.<\/p><\/article>/, "a picture over the limit gets a text line in its place");
    assert.doesNotMatch(page, /<script|https?:|src="(?!data:)|href=/i, "the page loads nothing from outside and runs no script");
    assert.match(page, /<meta name="viewport" content="width=device-width/, "the page fits a phone's width");
  });
}

test("the watcher refuses an unknown argument or a --since that is not a number, with its usage", () => {
  for (const args of [[], ["/tmp/x", "--since"], ["/tmp/x", "--since", "soon"], ["/tmp/x", "--follow"]]) {
    const r = watch(PLUGINS.claude, ...args);
    assert.equal(r.status, 2, args.join(" "));
    assert.match(r.stderr, /^usage: node updates\.mjs/);
  }
});

const CWD = "/work/project";
test("in sage mode, the Claude hook lets the implementer and the designer save an update in the pages folder, and the chief start its watcher in the background", async () => {
  const { handle } = await import(new URL("../plugins/sage/hooks/sage-hook.mjs", import.meta.url));
  const slots = { bind() {}, release() {}, drop() {}, touch() {}, reconcile() {}, runOf: () => ({ run: "R12" }) };
  const pages = join(process.env.HOME, "sage-worktrees", "sage-abc", "pages", "T1");
  const refusal = (tool_name, tool_input, agent) => handle({ hook_event_name: "PreToolUse", tool_name, tool_input, cwd: CWD, session_id: "s1", ...agent }, { sage: true, autopilot: false, start: false }, slots)?.hookSpecificOutput?.permissionDecisionReason;
  for (const agent_type of ["sage:implementer", "sage:designer"]) {
    const agent = { agent_id: "a1", agent_type };
    assert.equal(refusal("Write", { file_path: join(pages, "updates", "R12-1.txt"), content: "The first screen renders\n" }, agent), undefined, `${agent_type}: the note`);
    assert.equal(refusal("Bash", { command: `cp /tmp/R12/shot.png ${pages}/updates/R12-1.png` }, agent), undefined, `${agent_type}: the picture`);
  }
  const watcher = `node /plugins/sage/core/updates.mjs ${pages} --since 1765720000000.5 --wait`;
  assert.equal(refusal("Bash", { command: watcher, run_in_background: true, timeout: 3600000 }, {}), undefined, "the chief's watcher");
  assert.match(refusal("Write", { file_path: join(CWD, "a.txt"), content: "x" }, { agent_id: "a1", agent_type: "sage:ux-reviewer" }) ?? "", /changes no project files/, "the hook still reads these calls: a read-only role's write is refused");
});

test("in sage mode, the Codex gate lets the implementer and the designer save an update in the pages folder, and the chief run its watcher", async (t) => {
  const { gate } = await import(new URL("../plugins/sage-codex/hooks/gate-hook.mjs", import.meta.url));
  const deps = { mode: () => ({ sage: true, autopilot: false }), check: async () => ({ ok: true }) };
  const pages = join(process.env.HOME, "sage-worktrees", "sage-abc", "pages", "T1");
  const base = { session_id: "019a0000-0000-7000-8000-000000000001", turn_id: "t1", cwd: CWD, model: "m", permission_mode: "default", hook_event_name: "PreToolUse", tool_use_id: "call_1" };
  const child = (name) => {
    const file = join(mkdtempSync(join(tmpdir(), "sage-updates-record-")), "rollout.jsonl");
    t.after(() => rmSync(join(file, ".."), { recursive: true, force: true }));
    writeFileSync(file, `${JSON.stringify({ type: "session_meta", payload: { id: "child", session_id: base.session_id, agent_path: `/root/${name}`, source: { subagent: { thread_spawn: { depth: 1 } } } } })}\n`);
    return { agent_id: "agent-1", agent_type: "worker", transcript_path: file };
  };
  const refusal = async (tool_name, command, extra = {}) => (await gate({ ...base, transcript_path: null, tool_name, tool_input: { command }, ...extra }, deps))?.hookSpecificOutput?.permissionDecisionReason;
  const note = `*** Begin Patch\n*** Add File: ${join(pages, "updates", "R12-1.txt")}\n+The first screen renders\n*** End Patch`;
  for (const name of ["sage_implementer_t1_r12", "sage_designer_t1_r12"]) {
    assert.equal(await refusal("apply_patch", note, child(name)), undefined, `${name}: the note`);
    assert.equal(await refusal("Bash", `cp /tmp/R12/shot.png ${pages}/updates/R12-1.png`, child(name)), undefined, `${name}: the picture`);
  }
  assert.equal(await refusal("Bash", `node /plugins/sage-codex/core/updates.mjs ${pages} --since 1765720000000.5`), undefined, "the chief's watcher");
  assert.match(await refusal("apply_patch", note.replace(join(pages, "updates", "R12-1.txt"), "src/a.js"), child("sage_ux_reviewer_t1_r13")) ?? "", /changes no project files/, "the gate still reads these calls: a read-only role's edit is refused");
});
