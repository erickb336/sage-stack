import "./test-env.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import * as claude from "../plugins/sage/skills/sage/sage.mjs";
import { delivery, edit, picker, readKey, region, schedule, world } from "./fixtures/preview.mjs";

const tool = fileURLToPath(new URL("../plugins/sage/skills/sage/sage.mjs", import.meta.url));
const bytes = file => readFileSync(file, "utf8");
const snapshot = dir => readdirSync(dir, { recursive: true }).sort().map(path => {
  const file = join(dir, path);
  return [path, statSync(file).isFile() ? readFileSync(file) : null];
});

test("Claude CLI and core preserve a selection, an older reply and two identical pages in separate revisions", t => {
  const { call } = world(t);
  const a = call(picker), original = bytes(a.path);
  assert.equal(fileURLToPath(a.url), a.path);
  assert.match(a.preview, /^P/);
  assert.match(a.digest, /^[a-f0-9]{64}$/);
  assert.deepEqual(a.observed, { visible: ["or", "me"], selected: "me", label: "Portland", detail: "Maine", destination: "place" });
  assert.deepEqual(a.earlier, []);
  assert.equal(statSync(a.path).mode & 0o777, 0o400);
  assert.equal(statSync(dirname(a.path)).mode & 0o777, 0o700);
  assert.ok(!original.includes("<img"));
  const script = /<script>([\s\S]*?)<\/script>/.exec(original)[1];
  assert.ok(original.includes("default-src 'none'"));
  assert.ok(original.includes("script-src 'sha256-" + createHash("sha256").update(script).digest("base64") + "'"));
  const b = call(region(a));
  assert.deepEqual(b.observed.visible, ["me"]);
  const c = call({ ...edit(b, "restore", { revert: true }, picker.check), base: a.digest });
  assert.equal(bytes(c.path), original);
  assert.notEqual(c.digest, a.digest);
  assert.notEqual(c.path, a.path);
  assert.deepEqual(c.earlier.map(row => row.path), [a.path, b.path]);
  assert.deepEqual(call({ ...readKey("last"), preview: a.preview }), c);
  assert.deepEqual(call(readKey("region")), b);
  const { check, ...rest } = region(a);
  assert.deepEqual(call({ check, ...rest }), b);
  assert.throws(() => call({ ...rest, check: picker.check }), /different content/);
  assert.throws(() => call({ ...region(a), key: "stale" }), e => e.message.includes(c.digest) && e.message.includes(c.path));
  assert.deepEqual(call(picker), a);
  assert.equal(bytes(a.path), original);
});

test("preview CLI preserves variation selectors in JSON on creation, replay and recovery", t => {
  const { args, env } = world(t);
  const request = structuredClone(picker);
  const label = "Portland ☀\ufe0e", detail = "Maine\u{e0100}";
  Object.assign(request.sample.screens[0].choices[1], { label, detail });
  const run = input => {
    const text = execFileSync(process.execPath, [tool, ...args(input)], { env, encoding: "utf8" });
    assert.doesNotMatch(text, /[\ufe0e\u{e0100}]/u);
    return JSON.parse(text);
  };
  const created = run(request);
  assert.deepEqual(created.observed, { visible: ["or", "me"], selected: "me", label, detail, destination: "place" });
  assert.deepEqual(run(request), created);
  assert.deepEqual(run(readKey(request.key)), created);
});

test("a broken transition fails before save, a correction changes the destination and an interrupted draft is invisible", t => {
  const { call } = world(t);
  assert.throws(() => call({ ...delivery, check: { ...delivery.check, choose: "pick" } }), /Selected pick on confirm.*No ready/);
  const a = call(delivery);
  assert.equal(a.observed.destination, "confirm");
  const draft = join(dirname(dirname(a.path)), ".draft-interrupted");
  mkdirSync(draft);
  writeFileSync(join(draft, "revision.json"), "{");
  assert.deepEqual(call(readKey("order")), a);
  assert.throws(() => call({ ...schedule(a), check: delivery.check }), e => e.message.includes("Selected ship on time") && e.message.includes(a.path));
  const b = call(schedule(a));
  assert.equal(b.observed.destination, "time");
  assert.equal(b.earlier.length, 1);
  assert.deepEqual(call(readKey("order")), a);
});

test("the command never enrolls, takes work, settles a pending write or grants production credit", t => {
  const { project, call, env, dir, args } = world(t);
  const prod = (...args) => claude.sage([...args, "--project", project, "--chief", "C1"], env);
  prod("task", "add", "--title", "test", "--name", "Test", "--size", "small", "--priority", "P2");
  const a = call(delivery);
  assert.throws(() => prod("task", a.preview), /./);
  assert.throws(() => prod("gate", "answer", a.preview, "--option", "1"), /./);
  assert.throws(() => prod("merge-check", "--sha", a.digest), /./);
  const tasks = join(dir, "tasks.tsv");
  writeFileSync(tasks, bytes(tasks).replace(/\tC1\n/, "\t\n"));
  const pending = join(dir, "review-pending.json");
  writeFileSync(pending, "unfinished");
  const state = () => [snapshot(env.SAGE_SHARED_HOME), snapshot(project)];
  const before = state();
  assert.deepEqual(call(readKey("order")), a);
  assert.equal(call(schedule(a)).observed.destination, "time");
  assert.throws(() => call({ ...picker, task: "T1" }), /Expected fields/);
  assert.throws(() => claude.sage([...args(picker), "--lead", "R1"], env), /chief/);
  assert.throws(() => claude.sage(["preview", "--project", project, "--json", JSON.stringify(picker)], env), /chief/);
  assert.deepEqual(state(), before);
  const other = world(t);
  assert.throws(() => other.call(schedule(a)), /No ready preview/);
  assert.throws(() => other.call(readKey("order")), /No ready preview/);
  const second = claude.chiefFor(project, "another", env);
  assert.throws(() => claude.sage(["preview", "--chief", second, "--project", project, "--json", JSON.stringify(readKey("order"))], env), /No ready preview/);
});

test("a stopped session retains its task through a preview, with or without Autopilot, until another session takes it", t => {
  for (const autopilot of [false, true]) {
    const { project, dir, call, env } = world(t);
    const old = claude.chiefFor(project, "old", env);
    claude.sage(["task", "add", "--name", "Other", "--title", "Other job", "--size", "small", "--priority", "P2", "--chief", old, "--project", project], env);
    const at = new Date(Date.now() - 300000).toISOString();
    mkdirSync(join(dir, "live"), { recursive: true });
    writeFileSync(join(dir, "live", old + ".json"), JSON.stringify({ provider: "claude", checkout: project, sageMode: true, autopilot, at, ended: { at, reason: "prompt_input_exit" } }));
    env.SAGE_HOOKS_STATE = join(env.HOME, "hooks");
    mkdirSync(env.SAGE_HOOKS_STATE);
    writeFileSync(join(env.SAGE_HOOKS_STATE, "preview-session.json"), JSON.stringify({ sage: true, autopilot }));
    const before = snapshot(dir);
    const a = call(picker);
    assert.deepEqual(call(readKey("places")), a);
    call(region(a));
    assert.deepEqual(snapshot(dir), before);
    assert.match(claude.sage(["pickup", "T1", "--chief", "C1", "--project", project], env), /^T1 taken by C1 \(claude\) from C2 \(claude\)/);
  }
});

test("only a bounded interaction with plain text and local destinations is accepted", t => {
  const { call } = world(t);
  for (const change of [
    r => { r.sample.screens[0].script = "example"; },
    r => { r.sample.screens[0].choices[1].next = "https://example.invalid"; },
    r => { r.sample.screens[0].choices[0].id = "../other"; },
    r => { r.sample.screens[0].choices[1].id = "pick"; },
    r => { r.sample.screens[0].title = "X".repeat(101); },
    r => { r.check.visible.reverse(); },
    r => { r.sample.screens = [{ id: "method", title: "No controls" }]; },
    r => { delete r.turn; },
    r => { r.path = "other"; },
    r => { r.approved = true; },
  ]) {
    const request = structuredClone(delivery);
    change(request);
    assert.throws(() => call(request), /Preview stopped/);
  }
  assert.throws(() => call(readKey("order")), /No ready preview/);
});

test("F-T1474-20: the playbook's sample and each of its example edits make a page", t => {
  const { call } = world(t);
  const playbook = bytes(new URL("../packages/sage-core/references/playbooks/preview.md", import.meta.url));
  const request = JSON.parse(/```json\n(.*)\n```/.exec(playbook)[1]);
  const a = call(request);
  assert.equal(a.observed.destination, request.check.destination);
  const examples = [...playbook.matchAll(/`(\{"(?:screen|revert)"[^`]*\})`/g)].map(match => match[1]).filter(text => !text.includes("<"));
  assert.equal(examples.length, 3);
  let latest = a;
  for (const [n, example] of examples.entries()) {
    latest = call({ ...edit(a, `example${n}`, JSON.parse(example), request.check), latest: latest.digest });
    assert.equal(latest.observed.destination, request.check.destination, example);
  }
});

test("no files go to a checkout, logbook or linked preview path, even on setup failure", t => {
  const { call, project, env, dir } = world(t);
  const root = env.SAGE_WORKTREES;
  for (const where of [project, dir]) {
    env.SAGE_WORKTREES = join(where, "nested");
    assert.throws(() => call(picker), /overlaps/);
    assert.equal(existsSync(env.SAGE_WORKTREES), false);
  }
  env.SAGE_WORKTREES = root;
  const parent = join(root, basename(dir));
  mkdirSync(parent, { recursive: true });
  symlinkSync(project, join(parent, "previews"));
  const before = snapshot(project);
  assert.throws(() => call(picker), /link/);
  assert.deepEqual(snapshot(project), before);
});

test("competing Claude CLI edits publish exactly one complete revision and give the other the new path", async t => {
  const { call, args, env } = world(t);
  const a = call(picker);
  const compete = key => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [tool, ...args({ ...region(a), key })], { env });
    let text = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => { text += chunk; });
    child.on("error", reject);
    child.on("close", code => resolve({ code, text }));
  });
  const [winner, loser] = (await Promise.all(["one", "two"].map(compete))).sort((a, b) => a.code - b.code);
  assert.deepEqual([winner.code, loser.code], [0, 1], winner.text + loser.text);
  const b = JSON.parse(winner.text);
  assert.ok(loser.text.includes(b.path));
  assert.deepEqual(call({ ...readKey("last"), preview: a.preview }), b);
  assert.equal(b.earlier.length, 1);
});
