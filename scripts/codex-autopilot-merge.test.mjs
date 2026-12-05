import "./test-env.mjs";
import { appendSyntheticHistory } from "./fixtures/codex-history-padding.mjs";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const BUILT = fileURLToPath(new URL("../plugins/sage-codex", import.meta.url));
const RECORDS = JSON.parse(readFileSync(fileURLToPath(new URL("./fixtures/codex-owner-records.json", import.meta.url)), "utf8"));
const SCRATCH = realpathSync(mkdtempSync(join(tmpdir(), "sage-autopilot-merge-")));
process.on("exit", () => rmSync(SCRATCH, { recursive: true, force: true }));
const INSTALL_HOME = join(SCRATCH, "install-codex-home");
const PLUGIN = join(INSTALL_HOME, "plugins/cache/sage/sage/0.0.0");
cpSync(BUILT, PLUGIN, { recursive: true });
const MERGE = join(PLUGIN, "skills/sage/merge.mjs");
process.env.HOME = SCRATCH;
process.env.SAGE_HOME = join(SCRATCH, "sage");
process.env.CODEX_HOME = join(SCRATCH, "codex");

const FAKES = join(SCRATCH, "fakes");
const GH = join(FAKES, "gh");
const GH_LOG = join(SCRATCH, "gh.log");
const MARKER = "FAKE-gh T663";
mkdirSync(FAKES);
const GH_VARIABLES = ["GH_HOST", "GH_REPO", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN", "GH_CONFIG_DIR", "PATH"];
const TRUSTED_PATH = `${FAKES}:/fixture-trusted/bin`;
writeFileSync(GH, `#!${process.execPath}
const { appendFileSync, readdirSync } = require("node:fs");
const env = Object.fromEntries(${JSON.stringify(GH_VARIABLES)}.map((name) => [name, process.env[name] ?? null]));
appendFileSync(${JSON.stringify(GH_LOG)}, JSON.stringify({ args: process.argv.slice(2), env, cwd: process.cwd(), files: readdirSync(".") }) + "\\n");
console.log(${JSON.stringify(MARKER)});
`, { mode: 0o755 });
const ghCalls = () => (existsSync(GH_LOG) ? readFileSync(GH_LOG, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : []);

test("the fake gh is the one that runs: by its absolute path, and by name with PATH set to the fakes folder only", () => {
  const direct = spawnSync(GH, ["--version"], { encoding: "utf8", env: { PATH: FAKES, HOME: SCRATCH } });
  assert.equal(direct.stdout, `${MARKER}\n`);
  const byName = spawnSync(process.execPath, ["-e", 'require("node:child_process").execFileSync("gh", ["--version"], { stdio: "inherit" })'], { encoding: "utf8", env: { PATH: FAKES, HOME: SCRATCH } });
  assert.equal(byName.stdout, `${MARKER}\n`);
  assert.deepEqual(ghCalls().map((call) => call.args), [["--version"], ["--version"]]);
  rmSync(GH_LOG);
  console.log(`fake gh proven: ${MARKER}`);
});

const { ghFolder, mergeCommand, permitFile } = await import(MERGE);
const SESSION = "019a0000-0000-7000-8000-00000000beef";
const SHA = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
const REPO = "example-owner/example.repo";
function withMode(lines) {
  const template = RECORDS["exec-on"].find((o) => o.payload.role === "user" && o.payload.content?.[0]?.text === "autopilot on");
  const first = lines.findIndex((o) => o.payload.type === "task_started");
  const p = template.payload;
  const turn = "mode-turn";
  const start = { ...lines[first], payload: { ...lines[first].payload, turn_id: turn, turn_attribution: { ...lines[first].payload.turn_attribution, turn_id: turn } } };
  const mode = { ...template, payload: { ...p, content: [{ type: "input_text", text: "sage mode" }],
    internal_chat_message_metadata_passthrough: { ...p.internal_chat_message_metadata_passthrough, turn_id: turn } } };
  return [...lines.slice(0, first), start, mode, { type: "event_msg", payload: { type: "task_complete", turn_id: turn } }, ...lines.slice(first)];
}
let homes = 0;
function session(recordName = "exec-on", { mode = true } = {}) {
  const home = join(SCRATCH, `home-${++homes}`);
  const project = join(home, "project");
  mkdirSync(project, { recursive: true });
  const transcript = join(home, "record.jsonl");
  const lines = structuredClone(mode ? withMode(RECORDS[recordName]) : RECORDS[recordName]);
  const thread = lines[0].payload.id;
  lines[0].payload.id = SESSION;
  for (const line of lines) if (line.payload.thread_id === thread) line.payload.thread_id = SESSION;
  lines.push({ type: "event_msg", payload: { type: "task_started", turn_id: "merge-turn" } });
  writeFileSync(transcript, lines.map((line) => JSON.stringify(line)).join("\n") + "\n");
  const env = { PATH: FAKES, HOME: home, CODEX_HOME: join(home, "codex"), SAGE_HOME: join(home, "sage"), SAGE_SHARED_HOME: process.env.SAGE_SHARED_HOME,
    CODEX_SESSION_ID: SESSION, CODEX_THREAD_ID: SESSION, CODEX_TOOL_CALL_ID: `call_${homes}`, GH_HOST: "other.example", GH_REPO: "other/repository",
    GH_ENTERPRISE_TOKEN: "fake-enterprise-1", GITHUB_ENTERPRISE_TOKEN: "fake-enterprise-2", GH_CONFIG_DIR: join(home, "gh-config") };
  const turn = "merge-turn";
  const at = lines.findLastIndex((line) => line.payload.role === "user" && line.payload.content?.at(-1)?.text === "autopilot on");
  const key = at < 0 ? { turn: "no-on-yet", from: lines.length } : { turn: lines[at].payload.internal_chat_message_metadata_passthrough.turn_id, from: at };
  const onTurn = key.turn;
  const modeFile = join(home, "mode.json");
  writeFileSync(modeFile, JSON.stringify({ sage: true, autopilot: true, given: true, key }), { mode: 0o600 });
  const startFile = join(home, "start.json");
  writeFileSync(startFile, JSON.stringify({ session: SESSION, source: "startup", lines: 0, pid: 4242 }));
  return { env, project, transcript, turn, lines, mode: modeFile, startFile, onTurn, key };
}
function permit(s, fields = {}) {
  const file = permitFile(s.env.CODEX_TOOL_CALL_ID);
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const saved = { session: SESSION, callId: s.env.CODEX_TOOL_CALL_ID, turnStart: s.lines.length - 1, key: s.key, startFile: s.startFile, repo: REPO, pr: "41", sha: SHA, command: mergeCommand("41", SHA), cwd: s.project, turn: s.turn, transcript: s.transcript,
    mark: { session: SESSION, source: "startup", lines: 0, pid: 4242 }, mode: s.mode, gh: GH, path: TRUSTED_PATH, time: Date.now(), ...fields };
  writeFileSync(file, typeof fields === "string" ? fields : JSON.stringify(saved), { mode: 0o600 });
  return file;
}
function merge(s, args = ["41", SHA], env = {}) {
  const r = spawnSync(process.execPath, [MERGE, ...args], { cwd: s.project, encoding: "utf8", env: { ...s.env, ...env } });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}
const refused = (reason) => ({ status: 1, stdout: "", stderr: `sage: the merge command refuses: ${reason}.\n` });
const AGAIN = "Ask for the merge again";
const SWITCH_ON = 'To merge on autopilot, the owner sends "autopilot on" alone while sage mode is on, then asks for the merge again. Or the owner merges the pull request in GitHub';
const WAIT = `Codex's record shows no "autopilot on" of the owner at or after sage's saved place in its turn, since this session started. ${SWITCH_ON}`;
const UNDELIVERED = `Codex's record shows the owner's latest "autopilot on" without the record of its delivery (a completed message of this chat, with the same text and a client message id). ${SWITCH_ON}`;
function assertRefused(result, reason, label) {
  assert.deepEqual(result, refused(reason), label);
  assert.deepEqual(ghCalls(), [], `${label}: no gh call`);
}

test("with a valid merge permit and the owner's on switch, it runs gh pr merge once, for the permit's repository and the reviewed head only (F-T1354-6: a 65 MiB history, past the old 64 MiB cap, so the merge's reads stay far from the 6 s scan deadline on a loaded Mac)", () => {
  const s = session();
  appendSyntheticHistory(s.transcript, 65);
  assert.ok(statSync(s.transcript).size > 64 * 1024 * 1024, "the history is past the 64 MiB cap that the reader had before T1069");
  const file = permit(s);
  assert.deepEqual(merge(s), { status: 0, stdout: `${MARKER}\n`, stderr: "" });
  const folder = ghFolder();
  assert.equal(folder, join(INSTALL_HOME, "sage", ".hooks", "codex", "merge-folder"));
  assert.deepEqual(ghCalls(), [{ args: ["pr", "merge", "41", "--repo", REPO, "--squash", "--delete-branch", "--match-head-commit", SHA],
    env: { GH_HOST: null, GH_REPO: null, GH_ENTERPRISE_TOKEN: null, GITHUB_ENTERPRISE_TOKEN: null, GH_CONFIG_DIR: s.env.GH_CONFIG_DIR, PATH: TRUSTED_PATH }, cwd: folder, files: [] }]);
  assert.equal(statSync(folder).mode & 0o777, 0o700, "the folder is private");
  assert.equal(existsSync(file), false, "the permit is used up");
  assert.equal(existsSync(file.replace(/\.json$/, ".used.json")), false, "and no used permit stays");
  rmSync(GH_LOG);
  assertRefused(merge(s), `this command has no merge permit, or its merge permit was used. ${AGAIN}`, "the same call again");
});

test("T1087: concurrent consumption executes one fake merge", async () => {
  const s = session();
  permit(s);
  const execute = () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [MERGE, "41", SHA], { cwd: s.project, env: s.env, stdio: "ignore" });
    child.on("error", reject);
    child.on("close", resolve);
  });
  assert.deepEqual((await Promise.all([execute(), execute()])).sort(), [0, 1]);
  assert.equal(ghCalls().length, 1);
  rmSync(GH_LOG);
});

test("T1275: final binding accepts a sole pre-mark turn and refuses pre-mark competition", () => {
  for (const competing of [false, true]) {
    const s = session();
    const start = s.lines.find(row => row.payload.type === "task_started" && row.payload.turn_id === s.onTurn);
    const owner = s.lines.find(row => row.payload.role === "user" && row.payload.content?.[0]?.text === "autopilot on");
    s.turn = s.onTurn;
    s.lines = [s.lines[0], ...(competing ? [{ type: "event_msg", payload: { type: "task_started", turn_id: "other-before-mark" } }] : []), start, owner];
    writeFileSync(s.transcript, s.lines.map(JSON.stringify).join("\n") + "\n");
    s.key = { turn: s.onTurn, from: s.lines.length - 1 };
    writeFileSync(s.mode, JSON.stringify({ sage: true, autopilot: true, given: true, key: s.key }));
    const mark = { session: SESSION, source: "resume", lines: s.lines.length - 1, pid: 4242, sage: true };
    writeFileSync(s.startFile, JSON.stringify(mark));
    const file = permit(s, { mark, turnStart: s.lines.length - 2 });
    if (competing) assertRefused(merge(s), `the admitted root turn or owner authorization changed. ${AGAIN}`, "two pre-mark active turns");
    else {
      assert.deepEqual(merge(s), { status: 0, stdout: `${MARKER}\n`, stderr: "" });
      assert.equal(ghCalls().length, 1);
      assert.equal(ghCalls()[0].args.at(-1), SHA);
      rmSync(GH_LOG);
      assertRefused(merge(s), `this command has no merge permit, or its merge permit was used. ${AGAIN}`, "one use only");
    }
    assert.equal(existsSync(file), false);
  }
});

test("F-T663-21: a permit that the caller writes in a folder of its own SAGE_HOME, CODEX_HOME or HOME is not taken", () => {
  const s = session();
  const forged = join(SCRATCH, `forged-${s.env.CODEX_TOOL_CALL_ID}`);
  const name = `${createHash("sha256").update(s.env.CODEX_TOOL_CALL_ID).digest("hex")}.json`;
  const fields = { session: SESSION, repo: REPO, pr: "41", sha: SHA, command: mergeCommand("41", SHA), cwd: s.project, turn: s.turn, transcript: s.transcript,
    mark: { session: SESSION, source: "startup", lines: 0, pid: 1 }, mode: s.mode, gh: GH, time: Date.now() };
  const rest = s.env;
  for (const [variable, folder] of [["SAGE_HOME", forged], ["CODEX_HOME", join(forged, "sage")], ["HOME", join(forged, ".codex", "sage")]]) {
    const permits = join(folder, ".hooks", "codex", "permits");
    mkdirSync(permits, { recursive: true, mode: 0o700 });
    writeFileSync(join(permits, name), JSON.stringify(fields), { mode: 0o600 });
    assertRefused(merge({ ...s, env: { ...rest, [variable]: forged } }), `this command has no merge permit, or its merge permit was used. ${AGAIN}`, variable);
    rmSync(forged, { recursive: true, force: true });
  }
});

test("a copy of the plugin that is not installed as a Codex plugin has no permits, so it merges nothing", () => {
  const s = session();
  const r = spawnSync(process.execPath, [join(BUILT, "skills/sage/merge.mjs"), "41", SHA], { cwd: s.project, encoding: "utf8", env: s.env });
  assertRefused({ status: r.status, stdout: r.stdout, stderr: r.stderr }, "this copy of sage is not installed as a Codex plugin, so it has no merge permits. The owner merges the pull request in GitHub", "the repository's build");
});

test("F-T663-24: right before gh, sage mode and autopilot must still be on in the session's mode file", () => {
  for (const [name, content] of [["autopilot off", { sage: true, autopilot: false }], ["sage mode off", { sage: false, autopilot: false, off: "owner" }], ["a damaged mode file", "{not json"], ["no mode file", null]]) {
    const s = session();
    if (content === null) rmSync(s.mode);
    else writeFileSync(s.mode, typeof content === "string" ? content : JSON.stringify(content));
    permit(s);
    assertRefused(merge(s), `autopilot is off in sage's mode file of this session. ${SWITCH_ON}`, name);
  }
});

test("the arguments are exactly a pull request number and a 40-character head SHA", () => {
  const s = session();
  permit(s);
  for (const args of [[], ["41"], ["41", SHA, "--admin"], ["041", SHA], ["0", SHA], ["abc", SHA], ["41", SHA.slice(1)], ["41", SHA.toUpperCase()], ["41", `${SHA} `], [SHA, "41"], ["--", "41", SHA]]) {
    assertRefused(merge(s, args), "give exactly two arguments: the pull request number and its 40-character head SHA", JSON.stringify(args));
  }
});

test("only the root thread merges, and only with Codex's tool call id; a refused child leaves the permit", () => {
  const s = session();
  const file = permit(s);
  const chief = "only the chief merges, not a subagent. Ask the chief to run the merge";
  for (const env of [{ CODEX_THREAD_ID: "019a0000-0000-7000-8000-0000000c41d0" }, { CODEX_THREAD_ID: "" }, { CODEX_SESSION_ID: "", CODEX_THREAD_ID: "" }]) {
    assertRefused(merge(s, undefined, env), chief, JSON.stringify(env));
  }
  const { CODEX_THREAD_ID, CODEX_SESSION_ID, ...noIds } = s.env;
  assertRefused(merge({ ...s, env: noIds }), chief, "no ids");
  assertRefused(merge(s, undefined, { CODEX_TOOL_CALL_ID: "" }), `Codex gave this command no valid tool call id. ${AGAIN}`, "no call id");
  for (const id of ["bad/id", "bad id", "x".repeat(257)]) assertRefused(merge(s, undefined, { CODEX_TOOL_CALL_ID: id }), `Codex gave this command no valid tool call id. ${AGAIN}`, "malformed call id");
  assertRefused(merge(s, undefined, { CODEX_TOOL_CALL_ID: "call_other" }), `this command has no merge permit, or its merge permit was used. ${AGAIN}`, "another call's id");
  assert.equal(existsSync(file), true);
  assert.equal(merge(s).status, 0, "the root thread's own call still merges");
  rmSync(GH_LOG);
});

test("a merge permit that is damaged, old, or for another session, pull request, SHA or command refuses", () => {
  const cases = [
    [{ callId: "different-call" }, "the merge permit is for another tool call"],
    [{ cwd: SCRATCH }, "the merge permit is for another project"],
    [{ turn: "other-turn" }, "the admitted root turn or owner authorization changed"],
    [{ turnStart: 0 }, "the admitted root turn or owner authorization changed"],
    [{ time: Date.now() - 301_000 }, "the merge permit is not from the last 300 s"],
    [{ time: Date.now() + 60_000 }, "the merge permit is not from the last 300 s"],
    [{ session: "019a0000-0000-7000-8000-000000000bad" }, "the merge permit is for another session"],
    [{ pr: "42" }, "the merge permit is for another pull request"],
    [{ sha: "b".repeat(40) }, "the merge permit is for another head SHA"],
    [{ command: `gh pr merge 41 --squash --delete-branch --match-head-commit ${SHA}` }, "the merge permit is for another command"],
    [{ command: `${mergeCommand("41", SHA)} && echo` }, "the merge permit is for another command"],
    ["{", "the merge permit is damaged"],
    ["null", "the merge permit is damaged"],
    [{ pr: 41 }, "the merge permit is damaged"],
    [{ turn: undefined }, "the merge permit is damaged"],
    [{ time: "now" }, "the merge permit is damaged"],
    [{ mark: undefined }, "the merge permit is damaged"],
    [{ mark: 0 }, "the merge permit is damaged"],
    [{ mark: null }, "the merge permit is damaged"],
    [{ cwd: undefined }, "the merge permit is damaged"],
    [{ mode: undefined }, "the merge permit is damaged"],
    ...[undefined, "gh", "bin/gh", ""].map((gh) => [{ gh }, "the merge permit is damaged"]),
    ...[undefined, "", "bin", `${FAKES}:bin`, `${FAKES}::/usr/bin`, ["/usr/bin"]].map((path) => [{ path }, "the merge permit is damaged"]),
    ...[undefined, "", "example-owner", "github.com/example-owner/example.repo", "--admin/x", "example-owner/-x", "a/b/c", "a b/c", "../x", "x/..", "x/.", "-x/y"].map((repo) => [{ repo }, "the merge permit is damaged"]),
  ];
  for (const [fields, reason] of cases) {
    const s = session();
    const file = permit(s, fields);
    assertRefused(merge(s), `${reason}. ${AGAIN}`, JSON.stringify(fields));
    assert.equal(existsSync(file), false, "a refused permit is used up too");
  }
  const s = session();
  const target = join(s.env.HOME, "elsewhere.json");
  writeFileSync(target, "{}");
  const file = permitFile(s.env.CODEX_TOOL_CALL_ID);
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  symlinkSync(target, file);
  assertRefused(merge(s), `the merge permit is damaged. ${AGAIN}`, "a link in place of the permit");
});

test("in Codex's sandbox the permit cannot be taken: it asks the owner to approve the command outside the sandbox", () => {
  const s = session();
  const file = permit(s);
  chmodSync(dirname(file), 0o500);
  try {
    assertRefused(merge(s), "Codex's sandbox does not let it use its merge permit (EACCES). Approve the command to run outside the sandbox", "read-only permits folder");
  } finally { chmodSync(dirname(file), 0o700); }
  assert.equal(existsSync(file), true, "the permit stays for the escalated run");
});

test("right before gh it reads the record again: the owner's switch must be on, and the turn not stopped with Esc", () => {
  const NONE = `the owner has not turned autopilot on, with sage mode on, since this session started. ${SWITCH_ON}`;
  const off = session("tui-on-then-off");
  permit(off);
  assertRefused(merge(off), `the owner's latest autopilot switch is off. ${SWITCH_ON}`, "on, then off");
  const picture = session();
  const on = picture.lines.find((line) => line.payload.role === "user" && line.payload.content?.[0]?.text === "autopilot on");
  const p = on.payload;
  const offWithImage = { ...on, payload: { ...p, content: [{ type: "input_text", text: "autopilot off" }, { type: "input_image", image_url: "data:" }],
    internal_chat_message_metadata_passthrough: { ...p.internal_chat_message_metadata_passthrough, content_item_metadata: [{ provenance: { type: "user" } }, { provenance: { type: "user" } }] } } };
  writeFileSync(picture.transcript, `${readFileSync(picture.transcript, "utf8")}${JSON.stringify(offWithImage)}\n`);
  permit(picture);
  assertRefused(merge(picture), `the owner's latest autopilot switch is off. ${SWITCH_ON}`, "on, then off with an image");
  const real = session("image-off", { mode: false });
  permit(real);
  assertRefused(merge(real), `the owner's latest autopilot switch is off. ${SWITCH_ON}`, "a real record: the off with a local image");
  for (const name of ["hook-text-on", "goal-on", "fork"]) {
    const s = session(name);
    permit(s);
    assertRefused(merge(s), WAIT, name);
  }
  const modeOff = session("exec-on", { mode: false });
  permit(modeOff);
  assertRefused(merge(modeOff), NONE, "the on without the mode phrase");
  const resumed = session("exec-on-then-resume");
  const resumedMark = { session: SESSION, source: "resume", lines: resumed.lines.findIndex((line) => line.payload.type === "task_complete") + 1, pid: 4242 };
  writeFileSync(resumed.startFile, JSON.stringify(resumedMark));
  permit(resumed, { mark: resumedMark });
  assert.equal(merge(resumed).status, 0, "the owner's on after the resume");
  rmSync(GH_LOG);
  const marked = session();
  permit(marked, { mark: { lines: marked.lines.length } });
  assertRefused(merge(marked), WAIT, "a mark after the on");
  const outside = session();
  permit(outside, { mark: { lines: outside.lines.length + 1 } });
  assertRefused(merge(outside), "sage's note of this session start does not match Codex's record of this session. Resume the session or start a new one, then the owner sends \"autopilot on\" again. Or the owner merges the pull request in GitHub", "a mark past the record");
  const missing = session();
  permit(missing, { transcript: join(SCRATCH, "no-record.jsonl") });
  assertRefused(merge(missing), "sage cannot read Codex's record of this session. Ask for the merge again. If it refuses again, the owner merges the pull request in GitHub (ENOENT)", "no record");
  for (const cli of ["0.168.0", "0.169.0-alpha.8", "1.0.0"]) {
    const newer = session();
    const text = readFileSync(newer.transcript, "utf8");
    writeFileSync(newer.transcript, text.replace('"cli_version":"0.164.0"', `"cli_version":"${cli}"`));
    assert.notEqual(readFileSync(newer.transcript, "utf8"), text, cli);
    permit(newer);
    assert.deepEqual(merge(newer), { status: 0, stdout: `${MARKER}\n`, stderr: "" }, cli);
    assert.equal(ghCalls().length, 1, cli);
    rmSync(GH_LOG);
  }
  const version = session();
  writeFileSync(version.transcript, readFileSync(version.transcript, "utf8").replace('"cli_version":"0.164.0"', '"cli_version":"0.163.0"'));
  permit(version);
  assertRefused(merge(version), "this session runs Codex 0.163.0, and sage reads the records of Codex 0.164 and later only. Start a new session with Codex 0.164 or later, or the owner merges the pull request in GitHub", "an older Codex");
  const form = session();
  writeFileSync(form.transcript, `${readFileSync(form.transcript, "utf8")}{not json\n`);
  permit(form);
  assertRefused(merge(form), `sage does not know the form of Codex's record of this session. The owner merges the pull request in GitHub (line ${form.lines.length + 1} is not JSON)`, "a record of an unknown form");
  const esc = session("tui-on-then-esc");
  writeFileSync(esc.transcript, `${readFileSync(esc.transcript, "utf8")}${JSON.stringify({ type: "event_msg", payload: { type: "turn_aborted", turn_id: esc.turn } })}\n`);
  permit(esc);
  assertRefused(merge(esc), "the owner stopped the turn of this merge with Esc. Ask for the merge again only if the owner wants it", "turn_aborted for the permit's turn");
  const other = session("tui-on-then-esc");
  permit(other);
  assert.equal(merge(other).status, 0, "turn_aborted of another turn stops nothing");
  rmSync(GH_LOG);
});

test("F-T677-13, T764 (h): right before gh, an on that joins a running turn counts once the record shows it with its delivery record; without one, it counts for nothing", () => {
  const insertBefore = (s, line) => {
    const at = s.lines.findIndex((o) => o.payload.role === "user" && o.payload.content?.[0]?.text === "autopilot on");
    const first = { ...s.lines[at], payload: { ...s.lines[at].payload, content: [{ type: "input_text", text: "merge pull request 41" }] } };
    return [...s.lines.slice(0, at), first, ...s.lines.slice(at)];
  };
  const write = (s, rows) => writeFileSync(s.transcript, rows.map((line) => JSON.stringify(line)).join("\n") + "\n");
  const joined = session();
  write(joined, insertBefore(joined));
  permit(joined, { key: { ...joined.key, from: joined.key.from + 1 } });
  writeFileSync(joined.mode, JSON.stringify({ sage: true, autopilot: true, given: true, key: { ...joined.key, from: joined.key.from + 1 } }));
  assertRefused(merge(joined), UNDELIVERED, "codex exec records no client message id: an on that joins a running turn counts for nothing");
  const typed = session("tui-on-then-esc");
  const rows = insertBefore(typed);
  const key = { ...typed.key, from: typed.key.from + 1 };
  writeFileSync(typed.mode, JSON.stringify({ sage: true, autopilot: true, given: true, key }));
  const at = rows.findIndex((o) => o.payload.role === "user" && o.payload.content?.[0]?.text === "autopilot on");
  write(typed, [...rows.slice(0, at), ...rows.slice(at + 2)]);
  permit(typed, { key, turnStart: rows.length - 3 });
  assertRefused(merge(typed), WAIT, "the hook saved the key, and Codex has not written the typed on yet");
  write(typed, rows);
  permit(typed, { key, turnStart: rows.length - 1 });
  assert.deepEqual(merge(typed), { status: 0, stdout: `${MARKER}\n`, stderr: "" }, "the terminal UI's typed on, with its client message id, counts once Codex writes it");
  rmSync(GH_LOG);
  const started = session();
  permit(started);
  assert.deepEqual(merge(started), { status: 0, stdout: `${MARKER}\n`, stderr: "" }, "an on that starts its turn counts");
  rmSync(GH_LOG);
});

test("G415: right before gh, an on from this chat's queue counts only with Codex's record of its delivery to the saved turn", () => {
  const delivered = session("queue-on");
  permit(delivered);
  assert.deepEqual(merge(delivered), { status: 0, stdout: `${MARKER}\n`, stderr: "" }, "the owner's on, delivered from this chat's queue");
  rmSync(GH_LOG);
  const NONE = `the owner has not turned autopilot on, with sage mode on, since this session started. ${SWITCH_ON}`;
  const isDelivery = (o) => o.payload.item?.type === "UserMessage" && o.payload.item.content[0].text === "autopilot on";
  for (const [name, change, expected] of [
    ["extra words", (o) => { if (o.payload.role === "user" && o.payload.content[0].text === "autopilot on") o.payload.content[0].text = "autopilot on now"; if (isDelivery(o)) o.payload.item.content[0].text = "autopilot on now"; }, WAIT],
    ["a message to another chat", (o) => { if (isDelivery(o)) o.payload.thread_id = "019a0000-0000-7000-8000-00000000dead"; }, UNDELIVERED],
    ["no completed UserMessage", (o) => (isDelivery(o) ? null : o), UNDELIVERED],
    ["a completed UserMessage of another turn", (o) => { if (isDelivery(o)) o.payload.turn_id = "019a0000-0000-7000-8000-00000000a0a1"; }, UNDELIVERED],
    ["no client message id", (o) => { if (isDelivery(o)) delete o.payload.item.client_id; }, UNDELIVERED],
    ...["automation_cron_scheduled", "automation_heartbeat_scheduled", "goal", "app_tool_send_message"].map((trigger) =>
      [`a delivered turn with the origin ${trigger}`, (o) => { if (o.payload.turn_attribution?.turn_trigger === "queue") o.payload.turn_attribution.turn_trigger = trigger; }, NONE]),
    ["a delivered queue turn that an agent started", (o) => { if (o.payload.turn_attribution?.turn_trigger === "queue") o.payload.turn_attribution.initiating_agent_path = "/root/agent"; }, NONE],
  ]) {
    const s = session("queue-on");
    const rows = s.lines.map((o) => { const row = structuredClone(o); return change(row) === null ? null : row; }).filter(Boolean);
    assert.equal(rows.length, s.lines.length - (name === "no completed UserMessage" ? 1 : 0), name);
    assert.notDeepEqual(rows, s.lines, `${name}: the change applies`);
    writeFileSync(s.transcript, rows.map((line) => JSON.stringify(line)).join("\n") + "\n");
    permit(s);
    assertRefused(merge(s), expected, name);
  }
});

test("G415, T763 note 2, F5: right before gh, a second queued on counts only with its own delivery record, after the key that the hook moved to it", () => {
  const isDelivery = (o) => o.payload.item?.type === "UserMessage" && o.payload.item.content[0].text === "autopilot on";
  const second = "019a0000-0000-7000-8000-0000000000b2";
  const CHANGED = `the admitted root turn or owner authorization changed. ${AGAIN}`;
  for (const [name, own, keyed, permitted, expected] of [
    ["the second turn's own delivery, after its key", true, "second", "second", null],
    ["the second turn with only the first turn's delivery record", false, "second", "second", UNDELIVERED],
    ["the mode file's key moved after the admission", true, "second", "first", CHANGED],
  ]) {
    const s = session("queue-on");
    const start = s.lines.findIndex((o) => o.payload.turn_attribution?.turn_trigger === "queue");
    const first = s.lines[start].payload.turn_id;
    const end = s.lines.findIndex((o) => o.payload.type === "task_complete" && o.payload.turn_id === first);
    const block = JSON.parse(JSON.stringify(s.lines.slice(start, end + 1)).replaceAll(first, second));
    const at = block.findIndex(isDelivery);
    if (!own) block[at] = structuredClone(s.lines.find(isDelivery));
    const rows = [...s.lines.slice(0, -1), ...block, s.lines.at(-1)];
    writeFileSync(s.transcript, rows.map((line) => JSON.stringify(line)).join("\n") + "\n");
    const keys = { first: s.key, second: { turn: second, from: s.lines.length - 1 } };
    writeFileSync(s.mode, JSON.stringify({ sage: true, autopilot: true, given: true, key: keys[keyed] }));
    permit(s, { turnStart: rows.length - 1, key: keys[permitted] });
    if (expected) assertRefused(merge(s), expected, name);
    else {
      assert.deepEqual(merge(s), { status: 0, stdout: `${MARKER}\n`, stderr: "" }, name);
      rmSync(GH_LOG);
    }
  }
});

test("F-T677-33, T764 (i): right before gh, only an on in the turn of the mode file's key counts; an old mode file with no key counts nothing", () => {
  const s = session();
  const elsewhere = { turn: "019a0000-0000-7000-8000-00000000a0a1", from: 0 };
  writeFileSync(s.mode, JSON.stringify({ sage: true, autopilot: true, given: true, key: elsewhere }));
  permit(s, { key: elsewhere });
  assertRefused(merge(s), WAIT, "the mode file's key is another turn's");
  const later = session();
  const past = { ...later.key, from: later.key.from + 1 };
  writeFileSync(later.mode, JSON.stringify({ sage: true, autopilot: true, given: true, key: past }));
  permit(later, { key: past });
  assertRefused(merge(later), WAIT, "the key's place is after the on: an earlier on of the same turn counts for nothing");
  const old = session();
  writeFileSync(old.mode, JSON.stringify({ sage: true, autopilot: true, given: true, onTurn: old.key.turn }));
  permit(old);
  assertRefused(merge(old), `sage's mode file of this session has no saved place for the owner's "autopilot on", because it is from before a sage update. ${SWITCH_ON}`, "a mode file saved before the key");
  const oldPermit = session();
  permit(oldPermit, { key: undefined, ownerTurn: oldPermit.key.turn });
  assertRefused(merge(oldPermit), `the merge permit is damaged. ${AGAIN}`, "a permit saved before the key");
});

test("a failed gh gives its cause and a next step, and the permit is still used up", () => {
  const s = session();
  const file = permit(s);
  const failing = join(SCRATCH, "failing");
  mkdirSync(failing);
  writeFileSync(join(failing, "gh"), `#!${process.execPath}\nprocess.exit(4);\n`, { mode: 0o755 });
  rmSync(file);
  permit(s, { gh: join(failing, "gh") });
  assert.deepEqual(merge(s), { status: 4, stdout: "",
    stderr: "sage: gh pr merge failed (exit status 4): the head may have moved, the pull request may not be ready to merge, or gh may not be logged in. Check the pull request in GitHub, then ask for the merge again.\n" });
  assert.equal(existsSync(file), false);
  const none = session();
  const missing = join(SCRATCH, "no-gh", "gh");
  permit(none, { gh: missing });
  assert.deepEqual(merge(none), { status: 1, stdout: "",
    stderr: `sage: gh pr merge could not start (ENOENT): gh may not be installed at ${missing}, or sage cannot use its folder ${ghFolder()}. Check the pull request in GitHub, then ask for the merge again.\n` });
  assert.deepEqual(ghCalls(), [], "the gh on PATH never runs: only the permit's gh file");
});
