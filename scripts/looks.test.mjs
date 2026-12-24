import { gitRepo, tempDir } from "./test-env.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { QUESTION } from "./fixtures/question-message.mjs";
import * as claude from "../plugins/sage/skills/sage/sage.mjs";
import { tool as codex } from "../plugins/sage-codex/skills/sage/sage.mjs";
import { PAGE_MAX, pageFile, readBoardSources } from "../packages/sage-core/index.mjs";

const PROVIDERS = { claude: [claude, "sage"], codex: [codex, "sage-codex"] };

function world(t, provider = "claude") {
  const [{ sage, storeDir }, plugin] = PROVIDERS[provider], base = tempDir("sage-looks-", t);
  const env = { ...process.env, HOME: join(base, "home"), SAGE_HOME: join(base, "sage"), CLAUDE_CONFIG_DIR: join(base, "claude"), CODEX_HOME: join(base, "codex"), SAGE_SHARED_HOME: join(base, "shared"), SAGE_WORKTREES: join(base, "worktrees"), SAGE_TEST_PIDS: "{}" };
  const project = gitRepo(join(base, "northside-tool-library"));
  const run = (...args) => sage([...args, "--project", project], env);
  run("init");
  const logbook = storeDir(project, env), pages = join(env.SAGE_WORKTREES, basename(logbook), "pages");
  const task = () => run("task", "add", "--name", tname(), "--title", "A screen", "--size", "small", "--priority", "P2", "--kind", "ui").match(/^T\d+/)[0];
  const picture = (id, name, bytes) => {
    mkdirSync(join(pages, id, "updates"), { recursive: true });
    writeFileSync(join(pages, id, "updates", name), bytes);
    return `updates/${name}`;
  };
  const pair = (id, screen, change, said) => run("log", id, `Look: ${screen} · before ${picture(id, "R1-1.png", `${screen} before`)} · after ${picture(id, "R1-9.jpg", `${screen} after`)} · ${change}`, "--why", said);
  const show = () => {
    const r = spawnSync(process.execPath, [fileURLToPath(new URL(`../plugins/${plugin}/core/looks.mjs`, import.meta.url)), logbook], { env, encoding: "utf8", timeout: 30_000 });
    assert.equal(r.status, 0, r.stderr);
    const page = /^page: (.*?)(?: \(Page block: task (T\d+), file looks\.html\))?$/m.exec(r.stdout);
    return { out: r.stdout, file: page[1], task: page[2], html: readFileSync(page[1], "utf8") };
  };
  const table = (name, change) => writeFileSync(join(logbook, `${name}.tsv`), change(readFileSync(join(logbook, `${name}.tsv`), "utf8")));
  return { env, run, logbook, pages, task, picture, pair, show, table };
}
const images = (page) => [...page.matchAll(/<img alt="([^"]*)" src="data:([^;]+);base64,([^"]*)"/g)].map(([, alt, type, data]) => `${alt} · ${type} · ${Buffer.from(data, "base64")}`);
const screens = (page) => [...page.matchAll(/<h3>(.*?)<\/h3>/g)].map((m) => m[1]);

for (const provider of Object.keys(PROVIDERS)) {
  test(`${provider}: a kept pair stays on the taste page with both pictures and the owner's words after the pages folder is deleted`, (t) => {
    const w = world(t, provider), first = w.task(), second = w.task();
    assert.equal(w.pair(first, "Join form", "From 16 fields to 3.", "Only ask what you need."), "logged");
    w.pair(second, "Home <page>", "The search went first.", `Yes, <b>"calm"</b> & clear`);
    w.table("tasks", (text) => text.replace(/^(T1\t.*)\tframed\t/m, "$1\tmerged\t"));
    rmSync(w.pages, { recursive: true });
    const [{ projects: [read] }] = readBoardSources([{ id: "one", path: dirname(w.logbook) }]);
    assert.deepEqual([read.tables.tasks.length, read.diagnostics, read.warnings], [2, [], []], "the board reads a logbook with kept pictures as before");
    const { out, task, html } = w.show();
    assert.match(out, /^2 pairs · 0 taste lines$/m);
    assert.equal(task, first, "one task's folder holds the page, so its link stays the same");
    assert.deepEqual(screens(html), ["Home &#60;page&#62;", "Join form"], "newest first, and the words are text");
    assert.deepEqual(images(html), ["Home &#60;page&#62;, before · image/png · Home <page> before", "Home &#60;page&#62;, after · image/jpeg · Home <page> after", "Join form, before · image/png · Join form before", "Join form, after · image/jpeg · Join form after"]);
    assert.ok(html.includes("You said: “Yes, &#60;b&#62;&#34;calm&#34;&#60;/b&#62; &#38; clear”"), html);
    assert.match(html, /<h3>Home .*?<p class="m">[^<]* · not built yet<\/p>/s);
    assert.match(html, /<h3>Join form<\/h3><p class="m">[^<]* · built<\/p>/);
    assert.match(html, /<summary aria-label="Whole pictures of Join form, before and after">/, "the control has a name for a screen reader");
    assert.doesNotMatch(html, /<script|https?:|src="(?!data:)|href=|url\(/i, "no script, and nothing from outside");
  });

  test(`${provider}: a taste line reaches the designer and no other role, shows on the page with its source and mark, and leaves both when it is retired`, (t) => {
    const w = world(t, provider);
    w.run("standing", "add", "Taste: Few colours. · 2 picks: events 4 Dec, tool list 11 Dec · Marked: the sign-in page of 21 Dec is different", "--for", "designer");
    w.run("standing", "add", "Taste: Ask only what the library needs. · forms · the owner's words, 9 Dec", "--for", "designer");
    assert.match(w.run("standing", "--role", "designer"), /Few colours.*\n.*Ask only/);
    for (const role of ["implementer", "code-reviewer", "ux-reviewer", "qa", "pe", "arena-judge", "lead"]) assert.doesNotMatch(w.run("standing", "--role", role), /Taste/, role);
    w.run("standing", "add", "Taste: For every role.");
    w.run("standing", "add", "Taste differs from project to project.", "--for", "designer");
    assert.match(w.show().out, /^0 pairs · 2 taste lines$/m, "only an order for the designer that starts with Taste: is a line");
    assert.ok(w.show().html.includes("<li>Few colours.<small>2 picks: events 4 Dec, tool list 11 Dec</small><small><b>Marked:</b> the sign-in page of 21 Dec is different</small></li>\n<li>Ask only what the library needs.<small>forms · your words, 9 Dec</small></li>"));
    const order = /^(\d+)\. .*Few colours/m.exec(w.run("standing", "--all"))[1];
    w.run("standing", "retire", order, "--why", "two picks are different");
    assert.doesNotMatch(w.run("standing", "--role", "designer"), /Few colours/);
    assert.doesNotMatch(w.show().html, /Few colours/);
    for (let i = 0; i < 10; i++) w.run("standing", "add", `Taste: Line ${i}. · the owner's words, 9 Dec`, "--for", "designer");
    const { out, html } = w.show();
    assert.match(out, /11 taste lines, over the limit of 10: join two, or ask the owner which one goes out/);
    assert.match(html, /11 of 10 lines\./);
  });
}

test("a record of a pair with a wrong form, no task or a bad picture is refused with the reason, and changes nothing", (t) => {
  const w = world(t), id = w.task(), good = w.picture(id, "good.png", "good"), before = readFileSync(join(w.logbook, "decisions.tsv"), "utf8");
  const look = (after, on = id) => () => w.run("log", on, `Look: Home page · before ${good} · after ${after} · Less.`, "--why", "none");
  assert.throws(() => w.run("log", id, "Look: Home page, it is calm now", "--why", "x"), /in this form: Look: <screen> · before <picture> · after <picture> · <what changed>\. Nothing changed\./);
  assert.throws(look(good, "-"), /give the task id, not -/);
  assert.throws(look("updates/gone.png"), /the after picture .*updates\/gone\.png does not exist\. Nothing changed\./);
  assert.throws(look(w.picture(id, "large.png", Buffer.alloc(400_001, 1))), /has 401 KB, over the limit of 400 KB: save a smaller one\. Nothing changed\./);
  assert.throws(look(w.picture(id, "empty.png", "")), /is not a picture file/);
  assert.throws(look(w.picture(id, "note.txt", "text")), /is not a picture file \(png, jpg, webp, gif, svg\) in the project's pages folder/);
  assert.throws(look(good), /are the same\. Nothing changed\./);
  const secret = join(w.env.SAGE_WORKTREES, "secret.png");
  writeFileSync(secret, "secret");
  symlinkSync(secret, join(w.pages, id, "updates", "link.png"));
  for (const path of [secret, "../../../secret.png", "updates/link.png"]) assert.throws(look(path), /is not a picture file .*in the project's pages folder/, path);
  assert.equal(readFileSync(join(w.logbook, "decisions.tsv"), "utf8"), before);
  assert.equal(existsSync(join(w.logbook, "looks")), false);
});

test("27 records: the newest 12 pairs have pictures, the older ones follow in words, the page and the output name each unread one, and a new record of the same screen repairs it", (t) => {
  const w = world(t), id = w.task();
  for (let i = 1; i <= 27; i++) w.pair(id, `Screen ${i}`, `Change ${i}.`, i === 27 ? "none" : `Words ${i}`);
  const kept = readFileSync(join(w.logbook, "decisions.tsv"), "utf8"), after = /Look: Screen 20 · .*? · after (\S+)/.exec(kept)[1];
  rmSync(join(w.logbook, "looks", after));
  writeFileSync(join(w.logbook, "secret.png"), "secret");
  w.table("decisions", (text) => text.replace(/(Look: Screen 5 ·.*?before )\S+/, "$1../secret.png").replace(/Look: Screen 19 · [^\t]*/, "Look: Screen 19 · before gone.png"));
  const { out, html } = w.show();
  assert.deepEqual(screens(html), [27, 26, 25, 24, 23, 22, 21, 18, 17, 16, 15, 14].map((n) => `Screen ${n}`));
  assert.equal(images(html).length, 24);
  assert.match(html, /25 pairs/);
  assert.match(html, /The newest 12 pairs have pictures\. The 13 older ones follow in words\./);
  assert.match(html, /<p><b>Screen 13<\/b> · .*? Change 13\. You said: “Words 13”<\/p>/);
  assert.doesNotMatch(html, /You said: “none”/, "no words of the owner: the page claims none");
  assert.match(html, /<b>2 records that sage could not read:<\/b><p>“Screen 20”, [^<]*\. The after picture is missing\.<\/p><p>“Screen 19”, [^<]*\. The line is not in the form of a pair\.<\/p>/);
  assert.match(out, /^not read: "Screen 20" of T1, .*The after picture is missing\. To repair it, log the pair again with the same task and screen\.$/m);
  w.pair(id, "Screen 20", "Change 20, again.", "Words 20");
  const next = w.show();
  assert.doesNotMatch(next.out, /Screen 20/);
  assert.equal(screens(next.html)[0], "Screen 20");
  w.table("decisions", (text) => text.replace(/(Look: Screen 27 ·.*?before )\S+/, "$1../secret.png"));
  const escaped = w.show();
  assert.match(escaped.out, /"Screen 27" .*The before picture is missing/);
  assert.ok(!escaped.html.includes(Buffer.from("secret").toString("base64")), "a path in a record reads no file outside the kept pictures");
});

test("a decision that starts with Look: and was never a pair is no record, and a space before Look: still keeps the pair", (t) => {
  const w = world(t), id = w.task();
  w.pair(id, "Home page", "Less.", "none");
  w.table("decisions", (text) => `${text}2026-01-02T12:00:00Z\t${id}\tLook: make the pictures softer\tthe owner's words\n`);
  assert.match(w.show().out, /^1 pair · 0 taste lines$/m);
  assert.doesNotMatch(w.show().out, /not read/);
  w.run("log", id, `  Look: Tool page · before ${w.picture(id, "a.png", "a")} · after ${w.picture(id, "b.png", "b")} · One button.`, "--why", "none");
  const { out, html } = w.show();
  assert.doesNotMatch(out, /not read/);
  assert.deepEqual(screens(html), ["Tool page", "Home page"]);
});

test("a page with 24 pictures at the limit stays under the size that the board serves", (t) => {
  const w = world(t), id = w.task(), full = (n) => Buffer.alloc(400_000, n);
  for (let i = 0; i < 12; i++) w.run("log", id, `Look: Screen ${i} · before ${w.picture(id, `${i}-1.png`, full(2 * i))} · after ${w.picture(id, `${i}-2.png`, full(2 * i + 1))} · Less.`, "--why", "none");
  const { file, html } = w.show();
  assert.equal(images(html).length, 24);
  assert.ok(statSync(file).size < PAGE_MAX, String(statSync(file).size));
  assert.ok(pageFile(join(w.pages, id), "looks.html"), "the board serves it");
});

test("a project with no pair and no task still gets its page, and the page of an open task asks for no Page block", (t) => {
  const w = world(t), empty = w.show();
  assert.equal(empty.file, join(w.pages, "looks.html"));
  assert.match(empty.html, /northside-tool-library · 0 pairs.*No changed screen yet.*<h2>What you like<\/h2>.*<h2>Before and after, newest first<\/h2>/s);
  const id = w.task();
  assert.equal(w.show().file, join(w.pages, id, "looks.html"));
  assert.deepEqual(readdirSync(join(w.pages, id)), ["looks.html"]);
  assert.match(w.run("gate", "add", id, "--question", "Go on?", "--options", "yes|no", "--recommend", "yes", "--message", QUESTION), /^G1 /);
});

test("in sage mode, the Claude hook and the Codex gate let the chief make the page and keep a pair", async () => {
  const { handle } = await import(new URL("../plugins/sage/hooks/sage-hook.mjs", import.meta.url));
  const { gate } = await import(new URL("../plugins/sage-codex/hooks/gate-hook.mjs", import.meta.url));
  const logbook = join(process.env.SAGE_SHARED_HOME, "sample-shop-0a1b2c"), session = { hook_event_name: "PreToolUse", tool_name: "Bash", cwd: "/work/project" };
  const slots = { bind() {}, release() {}, drop() {}, reconcile() {}, runOf: () => undefined };
  const claudeSays = (command) => handle({ ...session, session_id: "s1", tool_input: { command } }, { sage: true, autopilot: false, start: false }, slots)?.hookSpecificOutput?.permissionDecisionReason;
  const codexSays = async (command) => (await gate({ ...session, session_id: "019a0000-0000-7000-8000-000000000001", turn_id: "t1", model: "m", permission_mode: "default", tool_use_id: "call_1", transcript_path: null, tool_input: { command } }, { mode: () => ({ sage: true, autopilot: false }), check: async () => ({ ok: true }) }))?.hookSpecificOutput?.permissionDecisionReason;
  assert.equal(claudeSays(`node /plugins/sage/core/looks.mjs ${logbook}`), undefined);
  assert.equal(await codexSays(`node /plugins/sage-codex/core/looks.mjs ${logbook}`), undefined);
  assert.equal(claudeSays(`node /plugins/sage/skills/sage/sage.mjs log T1 "Look: Home page · before updates/R1-1.png · after updates/R1-9.png · Less on it." --why "Yes, calm."`), undefined);
  assert.match(claudeSays(`cp /tmp/x.png ${logbook}/looks/x.png`) ?? "", /^sage: hard rule 1 /, "the kept pictures are logbook files");
});
