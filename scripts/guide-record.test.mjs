import { tempDir } from "./test-env.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { spawnSync as rawSpawnSync } from "node:child_process";
import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { ROLE_PRINCIPLES } from "../plugins/sage/core/roles.mjs";

const PLUGIN = realpathSync(fileURLToPath(new URL("../plugins/sage", import.meta.url)));
const SECRET = "QZV-SECRET", T = (n) => `2026-12-26T10:00:0${n}.123Z`, kept = (n) => `2026-12-26T10:00:0${n}Z`;
const spawnSync = (command, args, options) => rawSpawnSync(command, args, { timeout: 60_000, killSignal: "SIGKILL", encoding: "utf8", ...options });
const FIELDS = ["STATUS done", "RESULT built", "EVIDENCE npm test: ok", "FINDINGS none", "QUESTIONS none", "NOT VERIFIED none", "BRANCH none"].join("\n");
const START = ROLE_PRINCIPLES.implementer.map((name) => `principle-${name}`);
const mdIn = (folder) => readdirSync(join(PLUGIN, folder), { recursive: true }).filter((file) => file.endsWith(".md")).map((file) => join(folder, file));
const REFERENCES = mdIn("core/references"), SKILL_FILES = mdIn("skills");
const nameOf = (file) => basename(basename(file) === "SKILL.md" ? dirname(file) : file, ".md");
const [reference, other] = REFERENCES, principle = SKILL_FILES.find((file) => /principle-[^/]+\/SKILL\.md$/.test(file) && !START.includes(nameOf(file)));

function project(t, plugin = PLUGIN) {
  const dir = tempDir("sage-guides-", t), folder = join(dir, "project");
  const env = { ...process.env, HOME: join(dir, "home"), SAGE_HOME: join(dir, "sage"), SAGE_HOOKS_STATE: join(dir, "hooks"), CODEX_HOME: join(dir, "codex"), CLAUDE_CONFIG_DIR: join(dir, "claude") };
  mkdirSync(env.HOME);
  spawnSync("git", ["init", "-q", "-b", "main", folder]);
  spawnSync("git", ["-C", folder, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "start"]);
  const send = (event) => {
    const r = spawnSync("node", [join(plugin, "hooks/launcher.mjs"), "sage-hook.mjs"], { input: JSON.stringify({ session_id: "s1", cwd: folder, ...event }), env });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout) : undefined;
  };
  const sage = (...args) => {
    const r = spawnSync("node", [join(plugin, "skills/sage/sage.mjs"), ...args, "--project", folder], { env });
    assert.equal(r.status, 0, `sage ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  send({ hook_event_name: "UserPromptSubmit", prompt: "sage mode" });
  sage("init");
  sage("task", "add", "--name", tname(), "--priority", "P2", "--title", "example", "--size", "small");
  sage("task", "T1", "set", "state=briefed");
  const logbook = sage("logbook"), file = join(logbook, "guides.jsonl");
  return { dir, folder, env, send, sage, logbook, file, lines: () => (existsSync(file) ? readFileSync(file, "utf8").trimEnd().split("\n").map((line) => JSON.parse(line)) : []) };
}

let branches = 0;
function agent(p, role = "implementer") {
  const run = p.sage("run", "add", "T1", "--role", role, ...(role === "lead" ? [] : ["--branch", `sage/t1-example-${++branches}`])).split(" ")[0], who = { agent_id: `agent-${run}`, agent_type: `sage:${role}` }, path = join(p.dir, `${who.agent_id}.jsonl`);
  const brief = [`Run ${run} · task T1`, "GOAL", "SCOPE", "CONTEXT", "DECISIONS", "ACCEPTANCE", "VERIFY", "BUDGET", "FORBIDDEN", "REPORT", "STANDING"].map((line, i) => (i ? `${line} x` : line)).join("\n");
  const started = p.send({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: { subagent_type: who.agent_type, name: role === "lead" ? "lead-T1" : run, description: run, prompt: brief, run_in_background: true }, tool_use_id: `start-${run}` });
  assert.notEqual(started?.hookSpecificOutput?.permissionDecision, "deny", started?.hookSpecificOutput?.permissionDecisionReason);
  p.send({ hook_event_name: "PostToolUse", tool_name: "Agent", tool_use_id: `start-${run}`, tool_response: { status: "async_launched", agentId: who.agent_id } });
  const add = (record) => appendFileSync(path, typeof record === "string" ? `${record}\n` : `${JSON.stringify(record)}\n`);
  add({ type: "user", message: { role: "user", content: brief } });
  p.send({ hook_event_name: "SubagentStart", ...who, agent_transcript_path: path });
  let calls = 0;
  const use = (name, input, timestamp, failed = false) => {
    const id = `call-${++calls}`;
    add({ type: "assistant", requestId: id, timestamp, message: { id, role: "assistant", content: [{ type: "tool_use", id, name, input }], usage: { input_tokens: 10, output_tokens: 2 } } });
    add({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "x", ...(failed && { is_error: true }) }] } });
  };
  const stop = (extra) => p.send({ hook_event_name: "SubagentStop", ...who, agent_transcript_path: path, stop_hook_active: false, last_assistant_message: FIELDS, ...extra });
  const row = () => {
    const [head, ...rows] = readFileSync(join(p.logbook, "runs.tsv"), "utf8").trimEnd().split("\n").map((line) => line.split("\t")), cells = rows.find((r) => r[0] === run);
    return Object.fromEntries(head.map((name, i) => [name, cells[i] ?? ""]));
  };
  return { run, who, path, add, use, stop, row, report: () => readFileSync(join(p.logbook, "reports", `${run}.md`), "utf8").trim() };
}

test("an ended agent gives one line with its start set and each guide that it opened, with the first time; a second end gives a line that wins", (t) => {
  const p = project(t), a = agent(p, "lead"), starts = ROLE_PRINCIPLES.lead.map((name) => `principle-${name}`);
  a.use("Read", { file_path: join(PLUGIN, reference) }, T(1));
  a.use("Skill", { skill: `sage:${nameOf(principle)}` }, T(2));
  a.use("Read", { file_path: join(PLUGIN, reference) }, T(3));
  a.use("Read", { file_path: join(PLUGIN, other) }, T(4), true);
  assert.equal(a.stop({ last_assistant_message: "I wait for a helper.", stop_hook_active: true }), undefined);
  const opened = [[nameOf(reference), kept(1)], [nameOf(principle), kept(2)]], [{ at, ...line }, ...more] = p.lines();
  assert.deepEqual([line, more], [{ run: a.run, read: true, starts, opened }, []], "a Read that failed opened nothing");
  assert.ok(Math.abs(Date.parse(at) - Date.now()) < 10 * 60_000);
  assert.equal(statSync(p.file).mode & 0o777, 0o600);
  assert.equal(a.row().spend_input, "40", "one read gives the tokens too");
  a.use("Read", { file_path: join(PLUGIN, other) }, T(5));
  a.stop();
  assert.deepEqual(p.lines().map((l) => [l.run, l.opened]), [[a.run, opened], [a.run, [...opened, [nameOf(other), kept(5)]]]]);
});

test("the record holds only names of the plugin's guides and times, also with hostile input", (t) => {
  const p = project(t), a = agent(p), fake = join(p.folder, reference), file = join(PLUGIN, reference);
  mkdirSync(dirname(fake), { recursive: true });
  writeFileSync(fake, SECRET);
  const out = join(p.dir, `${SECRET}-out.md`);
  symlinkSync(fake, out);
  for (const file_path of [fake, out, `${PLUGIN}/../${SECRET}/${reference}`, `${PLUGIN}/skills/../../../${SECRET}.md`, `${PLUGIN}/core/references/${SECRET}.md`, `${PLUGIN}/${"x".repeat(100_000)}.md`, `${file}\0${SECRET}.md`, reference, "", 7, null, { path: file }, [file]]) a.use("Read", { file_path }, T(1));
  for (const skill of [SECRET, `sage:${SECRET}`, nameOf(principle), `other:${nameOf(principle)}`, `sage:${nameOf(reference)}`, "sage:", "sage:__proto__", `sage:${"x".repeat(100_000)}`, 7, null]) a.use("Skill", { skill }, T(1));
  for (const command of [undefined, 7, null, [`cat ${file}`], { command: `cat ${file}` }]) a.use("Bash", { command }, T(1));
  a.use("Grep", { path: file, pattern: SECRET }, T(1));
  a.use("Read", { file_path: file }, SECRET);
  for (const time of [undefined, null, 7, [T(1)], { toString: 1 }]) a.use("Read", { file_path: file }, time);
  a.use("Read", undefined, T(1));
  a.add(`{"type":"assistant","usage" ${file} ${SECRET}`);
  a.add({ type: "user", timestamp: T(1), message: { role: "user", content: `the owner names ${file}, sage:${nameOf(principle)} and "usage" ${SECRET}` } });
  a.add({ type: "assistant", timestamp: T(1), message: { content: [null, 7, { type: "text", text: `${file} ${SECRET}` }], usage: { input_tokens: 1 } } });
  a.add("null");
  a.stop();
  assert.deepEqual(p.lines().map(({ at, ...line }) => line), [{ run: a.run, read: true, starts: START, opened: [] }]);
  const b = agent(p);
  b.use("Read", { file_path: `${PLUGIN}/skills/../${reference}` }, T(6));
  const link = join(p.dir, "linked-plugin");
  symlinkSync(PLUGIN, link);
  b.use("Read", { file_path: join(link, principle) }, T(7));
  b.stop();
  assert.deepEqual(p.lines().at(-1).opened, [[nameOf(reference), kept(6)], [nameOf(principle), kept(7)]], "another way to write a guide's own path counts, by the guide's name");
  const text = readFileSync(p.file, "utf8");
  assert.ok(!text.includes(SECRET) && !text.includes("/"), text);
});

test("a guide that a shell command shows counts once, with the time of its first opening, whichever way it was opened", (t) => {
  const p = project(t), a = agent(p), files = [...REFERENCES, ...SKILL_FILES], opened = [];
  const next = (n) => {
    const file = files.shift();
    opened.push([nameOf(file), kept(n)]);
    return join(PLUGIN, file);
  };
  const inPlugin = (file) => file.slice(PLUGIN.length + 1);
  const again = next(1), later = next(1);
  a.use("Bash", { command: `cat ${again} ${later}` }, T(1));
  a.use("Read", { file_path: again }, T(2));
  a.use("Bash", { command: `cat ${later}` }, T(2));
  a.use("Read", { file_path: next(3) }, T(3));
  for (const form of [
    (file) => `sed -n '1,80p' ${file}`, (file) => `head -n 5 "${file}"`, (file) => `cat '${file}' | tail -5`, (file) => `cd /tmp && nl ${file} 2>/dev/null; ls`,
    (file) => `# don't stop; here\nls || awk '/a;b|c/ { print "x" }' ${file}`, (file) => `cat \\\n  ${file} \\\n  > out.txt`, (file) => `git commit -m "it's; done" && less ${file}`,
    (file) => `bat ${file} - <<'EOF'\nx\nEOF`, (file) => `(cat ${file})`, (file) => `echo "a \\" b"; tail ${file}`,
    (file) => `P=${PLUGIN}; cat $P/${inPlugin(file)}`, (file) => `P="${PLUGIN}" && cat "\${P}/${inPlugin(file)}" | head`, (file) => `F=${file}; cat $F`, (file) => `R=${PLUGIN} Q=$R/${dirname(inPlugin(file))}\ncat x "$Q"/${basename(file)}`,
    (file) => `cd ${PLUGIN} 2>/dev/null && cat ${inPlugin(file)}`, (file) => `P=${PLUGIN}; cd "$P"; head ./${inPlugin(file)}`, (file) => `(cd ${PLUGIN} && cat ${inPlugin(file)})`, (file) => `P=${PLUGIN}; (P=/x; cd /x); X=$(P=/x); Y=\`P=/x; ls\`; P=/x ls; cat $P/${inPlugin(file)}`,
  ]) a.use("Bash", { command: form(next(5)) }, T(5));
  const several = [next(6), next(6), next(6)].map(inPlugin);
  a.use("Bash", { command: `P=${PLUGIN}; cat $P/${several[0]} $P/${several[1]}; cd $P; cat ${several[2]}` }, T(6));
  a.stop();
  assert.deepEqual(p.lines()[0].opened, opened);
});

test("a shell command that shows no guide gives no name, and nothing of a command reaches the record, also when it is hostile", (t) => {
  const p = project(t), a = agent(p), file = join(PLUGIN, reference), fake = join(p.folder, reference);
  mkdirSync(dirname(fake), { recursive: true });
  writeFileSync(fake, SECRET);
  for (const command of [
    `grep -n ${SECRET} ${file}`, `ls ${file}`, `wc -l ${file}`, `git diff ${file}`, `diff ${file} ${file}`, `echo cat ${file}`, `cat x | grep y ${file}`, `cat $(grep -l x ${file})`,
    `cat > ${file}`, `cat a >> "${file}"`, `cat a 2>${file}`, `cat > f <<'EOF'\ncat ${file}\nEOF\ncat ${file}`, `git commit -m "$(cat <<'EOF'\n"\ncat ${file}\nEOF\n)"`,
    `git commit -m "x; cat ${file}"`, `git commit -m 'x\ncat ${file}\n'`, `echo "\\"; cat ${file}"`, `ls # ; cat ${file}`, `echo x \\; cat ${file}`,
    `cat ${fake}`, `cat ${reference}`, `cat "$P${file}"`, `cat ${file}.bak`, `cat ${PLUGIN}/core/references/${SECRET}.md`, `cat ${file}\0${SECRET}.md`,
  ]) a.use("Bash", { command }, T(1));
  const P = `P=${PLUGIN}`, show = `cat $P/${reference}`, cd = `cd ${PLUGIN}`, relative = `cat ${reference}`;
  for (const command of [
    `cat $1${file}`, `${P}; cat $PLUGIN${file}`, `${P}; cat \${P:-x}/${reference}`, `${P}; cat \${P%/x}/${reference}`, `${P}; cat $(pwd)${file}`, `${P}; cat '$P/${reference}'`, `${P}; cat "\\$P/${reference}"`,
    `${P}; P=x; ${show}`, `${P}; P=$(pwd); ${show}`, `${P}$(pwd); ${show}`, `P=/x; P+=${PLUGIN}; ${show}`, `P=$'${PLUGIN}'; ${show}`, `${P}; for P in x; do\n${show}; done`, `${P}; read P; ${show}`, `${P}; unset P; ${show}`, `${P}; export P=/x; ${show}`,
    `${P} ${show}`, `${P} ls; ${show}`, `${show}; ${P}`, `(${P}); ${show}`, `${P}; grep x $P/${reference}`, `${P}; ls $P/${reference}`, `${P}; cat > $P/${reference}`,
    ...["cd", "cd -", "cd ..", "cd x", "cd $X", "pushd /x"].map((move) => `${cd}; ${move}; ${relative}`), `${relative}; ${cd}`, `ROOT=$(${cd} && pwd); ${relative}`, `(${cd}); ${relative}`, `ROOT=\`${cd}; pwd\`; ${relative}`, `${cd}; wc ${reference}`, `${cd}; git diff ${reference}`,
  ]) a.use("Bash", { command }, T(1));
  a.use("Bash", { command: `cat ${file} ${join(PLUGIN, other)}; false` }, T(1), true);
  a.use("Bash", { command: `${P}; ${show}; ${cd}; ${relative}; false` }, T(1), true);
  const big = (text) => text.repeat(Math.ceil(1_000_000 / text.length));
  for (const command of [`cat ".md ${big(`${SECRET} `)}`, `cat .md ${big("\\")}`, `cat ${big(`"' `)}.md`, big(`cat /${SECRET}/x.md;`), big(`cat ${fake}\n`), `cat /${big(SECRET)}.md`, big(`# ' cat ${file}`),
    `P=/${SECRET};${big("P=$P$P;")}cat $P/x.md`, `P=/${SECRET};cat ${big("$P")}/x.md`, `P=/${big(SECRET)};cat ${big("$P/x.md ")}`, `cd /${SECRET.repeat(400)};cat ${big("x.md ")}`, `cat .md ${big("${")}`, big(`cd /${SECRET};(P=/${SECRET};cat $P/x.md y.md;`)]) a.use("Bash", { command }, T(1));
  assert.equal(a.stop(), undefined);
  const { at, ...line } = p.lines()[0];
  assert.deepEqual(line, { run: a.run, read: true, starts: START, opened: [] });
  assert.equal(a.report(), FIELDS);
});

test("one odd time in a record loses only its own entry", (t) => {
  const p = project(t), a = agent(p), file = join(PLUGIN, reference);
  a.use("Read", { file_path: file }, T(1));
  a.use("Read", { file_path: file }, { toString: 1 });
  a.use("Read", { file_path: join(PLUGIN, other) }, [T(2)]);
  a.use("Read", { file_path: join(PLUGIN, other) }, T(3));
  a.stop();
  assert.deepEqual(p.lines().map((line) => line.opened), [[[nameOf(reference), kept(1)], [nameOf(other), kept(3)]]]);
});

test("an agent with no readable record gives read: false, and its end works as before", (t) => {
  const p = project(t);
  for (const path of [undefined, join(p.dir, "gone.jsonl"), join(p.dir, "empty.jsonl")]) {
    writeFileSync(join(p.dir, "empty.jsonl"), "");
    const a = agent(p);
    assert.equal(a.stop({ agent_transcript_path: path }), undefined);
    const { at, ...line } = p.lines().at(-1);
    assert.deepEqual(line, { run: a.run, read: false, starts: START, opened: [] });
    assert.equal(a.report(), FIELDS);
  }
});

test("a guide record that cannot be written never stops an agent's end, its report or its tokens", (t) => {
  const p = project(t), a = agent(p);
  a.use("Read", { file_path: join(PLUGIN, reference) }, T(1));
  mkdirSync(p.file);
  assert.equal(a.stop(), undefined, "no line can be appended, as on a full disk");
  assert.deepEqual([a.report(), a.row().spend_input], [FIELDS, "10"]);
  rmSync(p.file, { recursive: true });

  const b = agent(p), gone = `${p.logbook}-gone`;
  b.use("Read", { file_path: join(PLUGIN, reference) }, T(1));
  chmodSync(p.logbook, 0o500);
  try { b.stop(); } finally { chmodSync(p.logbook, 0o700); }
  if (process.getuid?.() !== 0) assert.deepEqual(p.lines(), [], "read-only");
  renameSync(p.logbook, gone);
  b.stop();
  assert.equal(existsSync(p.logbook), false, "a missing logbook is not made again");
});

test("the state tool and logbook repair leave guides.jsonl as it is", (t) => {
  const p = project(t), text = `${JSON.stringify({ run: "R1", at: kept(1), read: true, starts: [], opened: [] })}\n{"run":"R2","a`;
  writeFileSync(p.file, text, { mode: 0o600 });
  p.sage("run", "add", "T1", "--role", "implementer", "--branch", "sage/t1-example");
  writeFileSync(join(p.logbook, "runs.tsv"), "");
  p.sage("logbook", "repair", "--accept-loss", "runs");
  p.sage("task", "T1", "set", "priority=P1");
  assert.match(p.sage("status"), /T1/);
  assert.equal(readFileSync(p.file, "utf8"), text);
});

test("after an update, the new version's hook still counts a guide that an agent opened in the old version's folder", (t) => {
  const cache = join(tempDir("sage-guides-plugin-", t), "plugins/cache/sage/sage"), [old, now] = ["v1", "v2"].map((v) => join(cache, v));
  for (const to of [old, now]) cpSync(PLUGIN, to, { recursive: true });
  const p = project(t, now), a = agent(p);
  a.use("Read", { file_path: join(old, reference) }, T(1));
  a.use("Read", { file_path: join(now, principle) }, T(2));
  a.use("Read", { file_path: join(PLUGIN, other) }, T(3));
  a.stop();
  assert.deepEqual(p.lines()[0].opened, [[nameOf(reference), kept(1)], [nameOf(principle), kept(2)]]);
});

test("each guide of the plugin has a name of its own, and each principle of a role is in the list", () => {
  const names = [...SKILL_FILES, ...REFERENCES].map(nameOf);
  assert.deepEqual(names.filter((name, i) => names.indexOf(name) !== i), []);
  for (const name of Object.values(ROLE_PRINCIPLES).flat()) assert.ok(names.includes(`principle-${name}`), name);
});
