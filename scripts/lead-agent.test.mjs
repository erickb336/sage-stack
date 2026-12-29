import { tempDir } from "./test-env.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { spawnSync as rawSpawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { keepReport, leadProblem, logbookView, readsOnly } from "../plugins/sage/skills/sage/sage.mjs";
import { backed } from "./verdict-backing.mjs";
import { QUESTION } from "./fixtures/question-message.mjs";
import { splitTest } from "./test-split.mjs";
import { leadProblem as leadPolicy, leadRequest } from "../packages/sage-core/lead-policy.mjs";

const test = splitTest();

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const LAUNCHER = [at("../plugins/sage/hooks/launcher.mjs"), "sage-hook.mjs"];
const TOOL = at("../plugins/sage/skills/sage/sage.mjs");
const WAIT = at("../plugins/sage/hooks/wait.mjs");
const LEAD_FILE = at("../plugins/sage/agents/lead.md");
const TEXT = readFileSync(LEAD_FILE, "utf8");
const CI_REPAIR = readFileSync(at("../plugins/sage/core/references/ci-repair.md"), "utf8");
const BLOCKED_EXAMPLE = readFileSync(at("../plugins/sage/skills/sage/references/lead-blocked-example.md"), "utf8");
const WORKED_EXAMPLE = readFileSync(at("../plugins/sage/skills/sage/references/lead-example.md"), "utf8");
const spawnSync = (command, args, options) => rawSpawnSync(command, args, { timeout: 60_000, killSignal: "SIGKILL", encoding: "utf8", ...options });
const BRIEF = ["GOAL build the form", "SCOPE src/", "CONTEXT none", "DECISIONS none", "ACCEPTANCE it works", "VERIFY npm test", "BUDGET 1 hour of agent time",
  "FORBIDDEN no merge", "REPORT the report of the sage:report skill", "STANDING The standing orders apply in full: read them with `sage standing` before you start, and put the same pointer in every helper brief."].join("\n");
const OUTCOME = /^- \S+ (?:fixed|not fixed|reproduced|not reproduced|could not run)$/;
const report = (result, findings) => {
  const [first, ...all] = findings.split("\n").map((line) => line.trim()), none = first === "none";
  const said = all.filter((line) => OUTCOME.test(line)), more = all.filter((line) => !OUTCOME.test(line));
  const lines = none ? [first] : [first, ...more.map((line) => (/^- \S+ (?:low|medium|high) /.test(line) ? line : `  ${line}`))];
  const proven = lines.flatMap((line, k) => (/^- \S+ (?:medium|high) /.test(line) && !/^\s+proof:/.test(lines[k + 1] ?? "") ? [line, "  proof: npm test", "  saw: not ok 1"] : [line]));
  return ["STATUS        done", `RESULT        ${result}`, "EVIDENCE      npm test: pass", ...said, ...(none ? more : []), `FINDINGS      ${proven.join("\n")}`,
    "QUESTIONS     none", "NOT VERIFIED  none", "BRANCH        sage/t1-example"].join("\n");
};
const denied = (out) => out?.hookSpecificOutput?.permissionDecision === "deny" ? out.hookSpecificOutput.permissionDecisionReason : undefined;
const words = (text) => text.trim().split(/\s+/).join(" ");
const FAKE_GH = `#!/usr/bin/env node
const fs = require("fs"), path = require("path").join(__dirname, "checks");
const a = process.argv.slice(2);
if (a.length === 5 && a[0] === "pr" && a[1] === "view" && /^[1-9][0-9]*$/.test(a[2]) && a[3] === "--json" && a[4] === "headRefOid") {
  const remote = require("path").join(__dirname, "remote"), where = fs.existsSync(remote) ? ["--git-dir", fs.readFileSync(remote, "utf8")] : [];
  const sha = require("child_process").execFileSync("git", [...where, "rev-parse", "sage/t1-example"], { encoding: "utf8" }).trim();
  console.log(JSON.stringify({ headRefOid: sha }));
  process.exit(0);
}
if (a.join(" ") === "api --hostname github.com repos/o/r/actions/jobs/7/logs --allow-escape-sequences") { console.log("build: not ok 1 - an empty name is refused"); process.exit(0); }
if (a.join(" ") === "pr view 12 --repo o/r --json body") { console.log(JSON.stringify({ body: "## What changes for users\\n\\nThe form refuses an empty name." })); process.exit(0); }
if (a[0] === "api") process.exit(require("child_process").spawnSync(${JSON.stringify(at("fixtures/fake-gh/gh"))}, a, { stdio: "inherit" }).status);
if (!(a.length === 3 && a[0] === "pr" && a[1] === "checks" && /^[1-9][0-9]*$/.test(a[2]))) { console.error("the fake gh knows only gh pr checks <n> and gh pr view <n> --json headRefOid: " + a.join(" ")); process.exit(1); }
const [state, ...rest] = fs.existsSync(path) ? fs.readFileSync(path, "utf8").split("\\n").filter(Boolean) : [];
if (state) fs.writeFileSync(path, rest.join("\\n"));
console.log("build\\t" + (state ?? "pass") + "\\t1m\\thttps://github.com/o/r/actions/runs/1/job/7\\t");
`;
const DEFAULT_CAP = (() => {
  const root = tempDir("sage-lead-config-");
  const out = spawnSync("node", [TOOL, "config"], { env: { ...process.env, HOME: join(root, "home"), SAGE_HOME: join(root, "sage"), SAGE_SHARED_HOME: join(root, "shared") } }).stdout;
  return Number(/(?:^|\s)max_agents=(\d+)(?:\s|$)/.exec(out)?.[1] ?? assert.fail(`sage config prints no max_agents: ${out}`));
})();
const LEAD_RESULTS = [.../\*\*RESULT\*\*: first line ((?:`\w+`(?:, | or )?)+)/.exec(TEXT)?.[1].matchAll(/`(\w+)`/g) ?? assert.fail("agents/lead.md lists the RESULT words")].map((m) => m[1]);
const DISPATCH = JSON.parse(readFileSync(at("../plugins/sage/chief-bindings.json"), "utf8")).DISPATCH;
const STEP_6 = /^ {3}6\. \*\*A blocked report:\*\*[\s\S]*?(?=^ {3}7\. )/m.exec(DISPATCH)?.[0] ?? assert.fail("the chief bindings have step 6, a blocked report");
const BLOCKED_STEP = STEP_6
  + (STEP_6.includes("`skills/sage/references/blocked-report.md`") ? readFileSync(at("../plugins/sage/skills/sage/references/blocked-report.md"), "utf8") : assert.fail("step 6 points to its reference"));
const SAGE_MOVES = [...BLOCKED_STEP.matchAll(/^(?: {3})?- (\w+) to (\w+) \(`sage task <T> set state=\2`\)/gm)].map((m) => `${m[1]}>${m[2]}`);
const READY_STEP = (/^ {3}5\. \*\*A ready report\*\*[\s\S]*?(?=^ {3}6\. )/m.exec(DISPATCH)?.[0] ?? assert.fail("the chief bindings have step 5, a ready report"))
  + (DISPATCH.includes("read **A ready report on a moved head** in `skills/sage/references/blocked-report.md`") ? BLOCKED_STEP.split("\n## A ready report on a moved head\n")[1] : assert.fail("step 5 points to its reference for a moved head"));
function sageSays(start, values = {}, within = "") {
  const line = BLOCKED_STEP.split("\n").find((l) => l.includes(within) && l.includes(`\`${start}`)) ?? assert.fail(`the chief bindings' step 6 has no \`${start} ...\` in a line with "${within}"`);
  const span = [...line.matchAll(/`(sage [^`]+)`/g)].map((m) => m[1]).find((s) => s.startsWith(start));
  return `! ${span.replace(/F-<x>|<[^>]+>/g, (hole) => ({ "<T>": "T1", ...values })[hole] ?? assert.fail(`no value for ${hole} in "${span}"`))}`;
}
function readySays(start, values = {}) {
  const span = [...READY_STEP.matchAll(/`((?:git|gh|sage) [^`]+)`/g)].map((m) => m[1]).find((s) => s.startsWith(start)) ?? assert.fail(`the chief bindings' step 5 has no \`${start} ...\``);
  return `! ${span.replace(/<[^>]+>/g, (hole) => ({ "<n>": "12", "<branch>": "sage/t1-example", ...values })[hole] ?? assert.fail(`no value for ${hole} in "${span}"`))}`;
}
function leadSays(form, within, values = {}) {
  const line = TEXT.split("\n").find((l) => l.includes(within) && l.includes(`\`${form}\``)) ?? assert.fail(`agents/lead.md has no \`${form}\` in a line with "${within}"`);
  return `$ ${form.replace(/<[^>]+>/g, (hole) => ({ "<T>": "T1", ...values })[hole] ?? assert.fail(`no value for ${hole} in "${form}" (${line.slice(0, 40)})`))}`;
}
const shellWords = (text) => [...text.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]);
const RUN_ADD = (() => {
  const forms = /It prints the run id: `([^`]+)`, or `([^`]+)` when/.exec(TEXT)?.slice(1) ?? assert.fail("agents/lead.md states what run add prints, running or queued");
  return new RegExp(`^(?:${forms.map((form) => form.split(/(<[^>]+>)/).map((part) => (/^<[^>]+>$/.test(part) ? "\\S+" : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join("")).join("|")})(?: · .*)?$`, "s");
})();

function block(heading, text = TEXT) {
  const m = new RegExp(`^## ${heading}\\n[\\s\\S]*?^\`\`\`text\\n([\\s\\S]*?)^\`\`\`$`, "m").exec(text);
  assert.ok(m, `the file has a text block under "## ${heading}"`);
  return m[1].split("\n").filter(Boolean).reduce((lines, line) => (/^\s/.test(line) && lines.length ? lines.with(-1, `${lines.at(-1)}\n${line}`) : [...lines, line]), []);
}
function table(first) {
  const m = new RegExp(`^\\| ${first} \\|.*\\n\\|[- |]+\\|\\n((?:\\|.*\\|\\n)+)`, "m").exec(TEXT);
  assert.ok(m, `agents/lead.md has a table that starts with "| ${first} |"`);
  return m[1].trim().split("\n").map((row) => row.slice(1, -1).split("|").map((cell) => cell.trim()));
}

const GH_LIMIT_THAT_NO_LOAD_REACHES = { SAGE_GH_READ_MS: String(60_000) };
function project({ size = "small", config = [], framed = false, add = [], file, contents = "changed\n", checks = [], origin, env: more = {} } = {}) {
  const dir = tempDir("sage-lead-agent-");
  const folder = join(dir, "project"), bin = join(dir, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), FAKE_GH, { mode: 0o755 });
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, HOME: join(dir, "home"), SAGE_HOME: join(dir, "sage"), SAGE_SHARED_HOME: join(dir, "shared-root"), SAGE_HOOKS_STATE: join(dir, "hooks"), ...GH_LIMIT_THAT_NO_LOAD_REACHES, ...more };
  const git = (...args) => spawnSync("git", ["-C", folder, ...args]).stdout.trim();
  spawnSync("git", ["init", "-q", "-b", "main", folder]);
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "start");
  if (origin) git("config", "protocol.https.allow", "never"), git("remote", "add", "origin", origin);
  git("update-ref", "refs/remotes/origin/main", "main");
  const piped = (input, ...args) => spawnSync("git", ["-C", folder, ...args], { input }).stdout.trim();
  const send = (event) => {
    const r = spawnSync("node", LAUNCHER, { input: JSON.stringify({ session_id: "s1", cwd: folder, ...event }), env });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout) : undefined;
  };
  const scripts = { sage: TOOL, wait: WAIT };
  const run = (program, args) => spawnSync(scripts[program] ? "node" : program, scripts[program] ? [scripts[program], ...args] : args, { cwd: folder, env });
  const tool = (...args) => {
    const r = spawnSync("node", [TOOL, ...args, "--project", folder], { env });
    assert.equal(r.status, 0, `the sage's sage ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const chief = (...args) => tool(...backed(args, { cli: tool, keep: (fields) => keepReport(folder, fields, env) }));
  const p = { folder, send, run, chief, lead: undefined, leads: 0 };
  p.checks = (...states) => writeFileSync(join(bin, "checks"), states.join("\n"));
  p.checks(...checks);
  p.startLead = (task = "T1") => {
    const id = `lead-${++p.leads}`, call = `start-${id}`;
    const start = { subagent_type: "sage:lead", name: `lead-${task}`, description: `lead-${task}`, prompt: BRIEF, run_in_background: true };
    const why = denied(send({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: start, tool_use_id: call }));
    if (why) return why;
    send({ hook_event_name: "PostToolUse", tool_name: "Agent", tool_use_id: call, tool_response: { status: "async_launched", agentId: id } });
    send({ hook_event_name: "SubagentStart", agent_id: id, agent_type: "sage:lead" });
    p.lead = { agent_id: id, agent_type: "sage:lead" };
  };
  send({ hook_event_name: "UserPromptSubmit", prompt: "sage mode" });
  chief("init");
  for (const setting of config) chief("config", setting);
  chief("task", "add", "--name", tname(), "--priority", "P2", "--title", "example", "--size", size, ...add.flatMap((block) => ["--add", block, "--why", "a-screen-first"]));
  if (!framed) chief("task", "T1", "set", "state=briefed", ...(size === "large" ? ["--why", "the test skips the design step"] : []));
  chief("run", "add", "T1", "--role", "lead");
  assert.equal(p.startLead(), undefined, "the sage starts lead-T1");
  p.commit = () => {
    const parent = git("rev-parse", "--verify", "--quiet", "sage/t1-example") || git("rev-parse", "main");
    const tree = file ? piped(`100644 blob ${piped(contents, "hash-object", "-w", "--stdin")}\t${file}\n`, "mktree") : `${parent}^{tree}`;
    const sha = git("-c", "user.name=t", "-c", "user.email=t@t", "commit-tree", tree, "-p", parent, "-m", "work");
    git("update-ref", "refs/heads/sage/t1-example", sha);
  };
  p.head = () => git("rev-parse", "sage/t1-example");
  p.remote = () => {
    const bare = join(dir, "origin.git");
    spawnSync("git", ["init", "-q", "--bare", bare]);
    writeFileSync(join(bin, "remote"), bare);
    git("remote", "remove", "origin");
    git("remote", "add", "origin", bare);
    git("push", "-q", "origin", "main", "sage/t1-example");
    return bare;
  };
  p.remoteCommit = (bare) => {
    const remote = (...args) => spawnSync("git", ["--git-dir", bare, ...args]).stdout.trim();
    const parent = remote("rev-parse", "sage/t1-example");
    const sha = remote("-c", "user.name=t", "-c", "user.email=t@t", "commit-tree", `${parent}^{tree}`, "-p", parent, "-m", "remote work");
    remote("update-ref", "refs/heads/sage/t1-example", sha);
    return sha;
  };
  p.git = git;
  p.setState = (state) => {
    const file = join(chief("logbook"), "tasks.tsv"), [header, ...rows] = readFileSync(file, "utf8").trimEnd().split("\n"), column = header.split("\t").indexOf("state");
    writeFileSync(file, [header, ...rows.map((row) => row.startsWith("T1\t") ? row.split("\t").map((cell, i) => (i === column ? state : cell)).join("\t") : row)].join("\n") + "\n");
  };
  p.ask = (command) => {
    const why = denied(send({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command }, ...p.lead })), [cmd, ...args] = command.startsWith(`node ${TOOL} `) ? command.slice(TOOL.length + 6).split(" ") : [];
    if (why || !cmd || readsOnly([cmd, ...args])) return why;
    const view = logbookView(folder, env), pos = args.filter((arg, k) => !arg.startsWith("--") && !/^--[^=]+$/.test(args[k - 1] ?? ""));
    const opt = Object.fromEntries(args.flatMap((arg, k) => (arg.startsWith("--") ? [arg.includes("=") ? [arg.slice(2, arg.indexOf("=")), arg.slice(arg.indexOf("=") + 1)] : [arg.slice(2), args[k + 1]]] : [])));
    const told = leadProblem(view, view.leadRun("T1"), leadRequest(cmd, pos, opt), folder, env);
    return told && `sage: ${told}`;
  };
  return p;
}

function play(lines, p) {
  const roles = {}, ran = [], sage = [], moves = [];
  let printed, last, logbook, recheck = new Set(), output, outAt = 0;
  let blocked = false;
  const fill = (text) => text.replaceAll("<sha>", () => p.head()).replaceAll("<sha7>", () => p.head().slice(0, 7)).replaceAll("<logbook>", () => logbook ?? assert.fail("<logbook> before sage logbook"));
  for (const line of lines) {
    const [mark, ...rest] = line.split(" "), text = rest.join(" ");
    const was = printed;
    printed = undefined;
    if (mark === "→" && was === undefined && output) {
      const want = words(fill(text)), at = output.findIndex((l, i) => i > outAt && `${words(l)} `.startsWith(`${want} `));
      assert.ok(at > outAt, `the file says "${text}", and no later line of the output starts so: "${output.join("\n")}"`);
      outAt = at;
      continue;
    }
    output = mark === "→" && was !== undefined ? was.split("\n") : undefined;
    outAt = 0;
    if (mark === "$") {
      const [program, ...args] = fill(text).split(" ");
      assert.ok(["sage", "wait", "git", "gh", "cat"].includes(program), `agents/lead.md: the lead runs "${line}", which is not a command that the file teaches`);
      const command = program === "sage" ? `node ${TOOL} ${args.join(" ")}` : program === "wait" ? `node ${WAIT} ${args.join(" ")}` : [program, ...args].join(" ");
      assert.equal(p.ask(command), undefined, `the hook refuses: ${line}`);
      assert.ok(!(program === "sage" && args[0] === "verdict" && args[args.indexOf("--kind") + 1] === "checks-pass"), `${line}: the checks-pass verdict is the sage's (! sage verdict ...)`);
      if (program === "sage" && args[0] === "finding" && args[1] === "close") assert.deepEqual([...recheck], [], `${line}: round named a role that has not reported since`);
      const r = p.run(program, args), read = program === "sage" && args[0] === "merge-check";
      assert.ok(r.status === 0 || (read && r.status === 1), `${line}: ${r.stderr}`);
      last = printed = (r.status ? r.stderr : r.stdout).trim();
      if (program === "sage") p.send({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command }, tool_response: { stdout: r.stdout, stderr: r.stderr, interrupted: false }, ...p.lead });
      if (program === "wait" && args[1] === "--ci" && /^CI pass /.test(printed)) recheck.delete("checks");
      if (program === "sage" && args[0] === "round") recheck = new Set(/ with (\S+) in it$/.exec(printed)?.[1].split(",") ?? []);
      if (program === "sage" && args[0] === "run" && args[1] === "add") assert.match(printed, RUN_ADD, `${line}: the file says that run add prints ${RUN_ADD}`);
      ran.push([program, ...args].join(" "));
    } else if (mark === "→") {
      assert.ok(was !== undefined, `agents/lead.md: "${line}" does not follow a command`);
      if (text === "<logbook>") (logbook = was), assert.match(logbook, /^\//, "sage logbook prints a folder");
      else {
        const want = words(fill(text)).split(" ");
        assert.deepEqual(words(was).split(" ").slice(0, want.length), want, `the file says "${text}", the command printed "${was}"`);
      }
    } else if (mark === ">") {
      const [run, type] = rest;
      roles[run] = type;
      const spawn = { subagent_type: type, name: run, description: `${type} for ${run}`, prompt: BRIEF, run_in_background: true };
      assert.equal(denied(p.send({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: spawn, tool_use_id: `spawn-${run}`, ...p.lead })), undefined, `the hook refuses: ${line}`);
      p.send({ hook_event_name: "PostToolUse", tool_name: "Agent", tool_use_id: `spawn-${run}`, tool_response: { status: "async_launched", agentId: `child-${run}` }, ...p.lead });
      p.send({ hook_event_name: "SubagentStart", agent_id: `child-${run}`, agent_type: type });
    } else if (mark === "<") {
      const [who, said] = rest, result = said.replace(/:$/, ""), findings = rest.slice(2).join(" ");
      const agent = who === "lead-T1" ? p.lead : { agent_id: `child-${who}`, agent_type: roles[who] };
      assert.ok(agent?.agent_type, `agents/lead.md: "${line}" is a report of no agent that started`);
      if (agent.agent_type === "sage:implementer") p.commit();
      if (who === "lead-T1") assert.ok(LEAD_RESULTS.includes(result), `${line}: the file gives the lead's RESULT only as ${LEAD_RESULTS.join(", ")}`);
      if (who === "lead-T1" && result === "blocked") blocked = true;
      recheck.delete(agent.agent_type.slice("sage:".length));
      const out = p.send({ hook_event_name: "SubagentStop", ...agent, stop_hook_active: false, last_assistant_message: report(result, fill(findings)) });
      assert.equal(out?.decision, undefined, `the stop gate blocks ${who}'s report: ${out?.reason}`);
      if (who === "lead-T1") p.lead = undefined;
    } else if (mark === "!" && rest[0] === "sage") {
      const to = /^task T1 set state=(\S+)$/.exec(rest.slice(1).join(" "))?.[1], move = to && `${p.chief("task", "T1").split(" ")[1]}>${to}`;
      if (blocked && to && to !== "verified") assert.ok(SAGE_MOVES.includes(move), `${line}: after a blocked report the sage moves the task only as the chief bindings say (${SAGE_MOVES.join(", ")}), not ${move}`);
      if (blocked && to && to !== "verified") moves.push(move);
      last = printed = p.chief(...shellWords(fill(rest.slice(1).join(" "))));
      sage.push(fill(text));
    } else if (mark === "!" && rest[0] === "gh") {
      const r = p.run("gh", rest.slice(1));
      assert.equal(r.status, 0, `${line}: ${r.stderr}`);
      last = printed = r.stdout.trim();
    } else if (mark === "!" && rest[0] === "git") {
      const command = fill(text);
      assert.equal(denied(p.send({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } })), undefined, `the hook refuses the sage's ${line}`);
      const r = p.run("git", shellWords(command).slice(1));
      last = printed = `${r.status === 0 ? "ok" : "refused"} ${(r.stdout + r.stderr).trim()}`;
      sage.push(command);
    } else if (mark === "!" && rest[0] === "stop") {
      p.send({ hook_event_name: "PreToolUse", tool_name: "TaskStop", tool_input: { task_id: `child-${rest[1]}` } });
    } else if (mark === "!" && rest[0] === "start") {
      assert.equal(p.startLead(rest[1].slice("lead-".length)), undefined, `the hook refuses: ${line}`);
      blocked = false;
    } else assert.fail(`agents/lead.md: the example line "${line}" starts with no known mark ($, →, >, <, ! sage, ! gh, ! git, ! stop, ! start)`);
  }
  return { ran, sage, moves, printed: last };
}

const EXAMPLES = [["A worked example", { framed: true, file: "CLAUDE.md", contents: "Use the name the customer recognizes.\n" }, WORKED_EXAMPLE], ["An example that ends blocked", { config: ["max_agents=2", "tests=mac"] }, BLOCKED_EXAMPLE], ["An example in Claude Code", { checks: ["fail"], origin: "https://github.com/o/r.git" }, CI_REPAIR]];

test("T301: each example of the lead file runs through the hook, from lead-T1's start to a passing merge check, and the examples run every command that the file teaches", () => {
  const ran = [];
  for (const [heading, options, text] of EXAMPLES) {
    const { ran: here, sage, printed } = play(block(heading, text), project(options));
    assert.match(sage.at(-1), /^sage merge-check --sha [0-9a-f]{40} --pr 12$/, `"${heading}" ends with the merge check`);
    assert.match(printed, /^T1 may merge/, `and the merge check of "${heading}" passes`);
    ran.push(...here);
  }
  const taught = [...TEXT.matchAll(/`((?:sage|wait|git|gh|cat|node <path to skills\/sage\/sage\.mjs>) [^`]+)`/g)].map((m) => m[1].replace(/^node <path to skills\/sage\/sage\.mjs> /, "sage "));
  assert.ok(taught.length > 20, "the file teaches its commands in code spans");
  for (const form of taught) {
    const shape = new RegExp(`^${form.split(/(<[^>]+>)/).map((part) => (/^<[^>]+>$/.test(part) ? "\\S+" : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join("")}$`);
    assert.ok(ran.some((command) => shape.test(command)), `agents/lead.md teaches "${form}", and no example runs it in full`);
  }
});

const BUILT = ["$ sage task T1 set state=building branch=sage/t1-example", "$ sage run add T1 --role implementer --branch sage/t1-example", "> R2 sage:implementer", "< R2 done: none",
  "$ sage run done R2 --status done --tokens 1", "$ sage task T1 set state=reviewing pr=12", "$ git rev-parse sage/t1-example", "$ sage run add T1 --role code-reviewer", "→ R3 running · code-reviewer on T1",
  "$ sage run add T1 --role qa", "→ R4 running · qa on T1", "> R3 sage:code-reviewer", "> R4 sage:qa"];
const FRESH = ["$ sage status", "$ sage logbook", "→ <logbook>", "$ cat <logbook>/tasks.tsv", "$ cat <logbook>/findings.tsv"];

const CLEAN = ["< R3 CLEAN: none", "< R4 PASS: none", "$ wait T1", "→ R3 stopped · code-reviewer · CLEAN · sha <sha7> · recorded: no finding · verdict review-clean, cycle 1",
  "→ R4 stopped · qa · PASS · sha <sha7> · recorded: no finding · verdict qa-pass, cycle 1"];

test("T301 D3: after a CI failure the sage adds the finding for QA and triages it fix, so the fresh lead goes on from step 1 to the round, which names QA; the next cycle confirms the fix, and the task then merges", () => {
  const p = project();
  p.checks("fail");
  const { sage, printed } = play([...BUILT, ...CLEAN, "$ gh pr checks 12", "→ build fail", "< lead-T1 blocked: none",
    "! sage run done R1 --status blocked --tokens 1", "! sage verdict T1 --sha <sha> --kind checks-fail --cycle 1 --pr 12",
    sageSays("sage finding add <T> --source", { "<words>": "the CI build fails", "<R>": "R1" }, "They failed:"), "→ F-T1-1 open · medium · T1", sageSays("sage finding triage <T> <K> fix", { "<K>": "F-T1-1" }, "They failed:"),
    "! sage run add T1 --role lead", "→ R5 running · lead on T1", "! start lead-T1",
    ...FRESH, "$ sage round T1", "→ T1 repairing · round 1 of 3 · fix F-T1-1 · after the repair's commit and its CI, move T1 to reviewing: the next cycle confirms each fix, with qa in it",
    "$ sage run add T1 --role implementer --branch sage/t1-example", "→ R6 running · implementer on T1", "> R6 sage:implementer", "< R6 done: none", "$ sage run done R6 --status done --tokens 1",
    "$ sage task T1 set state=reviewing",
    "$ sage run add T1 --role code-reviewer", "→ R7 running · code-reviewer on T1", "$ sage run add T1 --role qa", "→ R8 running · qa on T1", "> R7 sage:code-reviewer", "> R8 sage:qa",
    "< R7 CLEAN: none", "< R8 PASS: none\n- F-T1-1 fixed", "$ wait T1", "→ R7 stopped · code-reviewer · CLEAN · sha <sha7> · recorded: no finding · verdict review-clean, cycle 1",
    "→ R8 stopped · qa · PASS · sha <sha7> · recorded: no finding · verdict qa-pass, cycle 1",
    "$ gh pr checks 12", "→ build pass", "$ sage task T1 set state=verifying", "< lead-T1 ready: none",
    "! sage verdict T1 --sha <sha> --kind checks-pass --cycle 1 --pr 12", "! sage task T1 set state=verified", "! sage merge-check --sha <sha> --pr 12"], p);
  assert.match(sage.at(-1), /^sage merge-check --sha [0-9a-f]{40} --pr 12$/);
  assert.match(printed, /^T1 may merge/, "the repair's head merges after one full cycle, which confirmed the fix");
  assert.equal(findingOf(p, "F-T1-1")?.at(-1), "closed", "QA's clean verdict on the repair's commit closed the fix key");
});

const REPAIRED = (extra, limit = 3) => [...BUILT, `< R3 FINDINGS: - K1 medium a.mjs:1 the token is logged${extra ? `\n- K2 ${extra} a.mjs:2 the log line has no label` : ""}`, "< R4 PASS: none",
  "$ wait T1", `→ R3 stopped · code-reviewer · FINDINGS · findings ${extra ? `medium,${extra}` : "medium"} · sha <sha7> · recorded: F-T1-1 medium${extra ? `, F-T1-2 ${extra}` : ""} · no verdict yet`,
  "$ sage run add T1 --role qa", "→ R5 running · qa on T1", "> R5 sage:qa", `< R5 PASS: none\n- F-T1-1 reproduced${extra === "medium" ? "\n- F-T1-2 reproduced" : ""}`,
  "$ wait T1", "→ R5 stopped · qa · PASS · sha <sha7> · recorded: no finding · no verdict",
  ...(extra === "medium" ? ["$ sage finding triage T1 F-T1-1 fix --proof R5", "$ sage finding triage T1 F-T1-2 fix --proof R5", "→ F-T1-2 open · fix · R3's verdict findings on <sha7>, cycle 1"]
    : ["$ sage finding triage T1 F-T1-1 fix --proof R5", "→ F-T1-1 open · fix · R3's verdict findings on <sha7>, cycle 1"]),
  "$ sage round T1", `→ T1 repairing · round 1 of ${limit} · fix ${extra === "medium" ? "F-T1-1,F-T1-2" : "F-T1-1"} · after the repair's commit and its CI, move T1 to reviewing: the next cycle confirms each fix, with code-reviewer in it`,
  "$ sage run add T1 --role implementer --branch sage/t1-example", "→ R6 running · implementer on T1", "> R6 sage:implementer", "< R6 done: none", "$ sage run done R6 --status done --tokens 1"];
const REPAIR = (extra, limit = 3) => [...REPAIRED(extra, limit), leadSays("sage task <T> set state=reviewing", "After its commit is on the branch"),
  "$ sage run add T1 --role code-reviewer", "→ R7 running · code-reviewer on T1", "$ sage run add T1 --role qa", "→ R8 running · qa on T1", "> R7 sage:code-reviewer", "> R8 sage:qa"];
const repeatFix = (key) => sageSays("sage finding triage <T> <K> fix", { "<K>": key }, "Never dismiss a finding because the lead names it");
const findingOf = (p, key) => readFileSync(join(p.chief("logbook"), "findings.tsv"), "utf8").split("\n").map((row) => row.split("\t")).find((cells) => cells[1] === key)?.slice(0, 9);

const leadRound = () => leadSays("sage round <T>", "does not confirm");

test("T1411 cut 1: the next full cycle confirms a fix: the lead closes nothing and runs no re-check, and the review's clean verdict on the repair's commit closes the fix key", () => {
  const p = project();
  const { sage, ran } = play([...REPAIR(), "< R7 CLEAN: none\n- F-T1-1 fixed", "< R8 PASS: none", "$ wait T1",
    "→ R7 stopped · code-reviewer · CLEAN · sha <sha7> · recorded: no finding · verdict review-clean, cycle 1 · fixed: F-T1-1 closed",
    "$ gh pr checks 12", "→ build pass", "$ sage task T1 set state=verifying"], p);
  assert.deepEqual(sage, [], "no step of the sage");
  assert.equal(findingOf(p, "F-T1-1").at(-1), "closed", "the fix key closed with the cycle's verdict");
  assert.deepEqual(ran.filter((c) => /^sage (?:finding (?:add|close)|verdict|run done R[3-578]\b)/.test(c)), [], "the lead typed no record of a review or QA report and no close");
  assert.match(p.chief("task", "T1"), /^T1 verifying /);
});

test("T301 D1, F-T301-55, T600, T1411: a fix that the next cycle does not confirm is never moved: it stays open, triaged fix, and the lead's round from reviewing re-plans the task", () => {
  const p = project();
  const { printed, sage } = play([...REPAIR(), "< R7 FINDINGS: - F-T1-1 medium a.mjs:1 the token is still logged", "< R8 PASS: none", "$ wait T1",
    "→ R7 stopped · code-reviewer · FINDINGS · findings medium · sha <sha7> · recorded: F-T1-1 medium again · verdict findings, cycle 1", leadRound()], p);
  assert.match(printed, /^T1 replan: round 1 did not fix F-T1-1\./, "the unconfirmed fix re-plans the task instead of a move");
  assert.match(p.chief("task", "T1"), /^T1 replan /);
  assert.deepEqual(sage, [], "no step of the sage");
  assert.deepEqual(findingOf(p, "F-T1-1").slice(-3), ["fix", "", "open"], "the fix key stays open, triaged fix: it is not dismissed");
});

test("T600, T1411: a lead whose cycle leaves one fix key unconfirmed reaches the next round, with no step of the sage, and takes the task to verifying", () => {
  const p = project();
  const { sage } = play([...REPAIR("medium"), "< R7 FINDINGS: - F-T1-2 medium a.mjs:2 the log line still has no label\n- F-T1-1 fixed", "< R8 PASS: none",
    "$ wait T1", "→ R7 stopped · code-reviewer · FINDINGS · findings medium · sha <sha7> · recorded: F-T1-2 medium again · verdict findings, cycle 1 · fixed: F-T1-1 closed · not confirmed: F-T1-2, for the next round (sage round T1)",
    leadRound(), "→ T1 repairing · round 2 of 3 · fix F-T1-2 · after the repair's commit and its CI, move T1 to reviewing: the next cycle confirms each fix, with code-reviewer in it",
    "$ sage run add T1 --role implementer --branch sage/t1-example", "→ R9 running · implementer on T1", "> R9 sage:implementer", "< R9 done: none", "$ sage run done R9 --status done --tokens 1",
    "$ sage task T1 set state=reviewing",
    "$ sage run add T1 --role code-reviewer", "→ R10 running · code-reviewer on T1", "$ sage run add T1 --role qa", "→ R11 running · qa on T1", "> R10 sage:code-reviewer", "> R11 sage:qa",
    "< R10 CLEAN: none", "< R11 PASS: none", "$ wait T1", "→ R10 stopped · code-reviewer · CLEAN · sha <sha7> · recorded: no finding · verdict review-clean, cycle 1 · fixed: F-T1-2 closed",
    "$ gh pr checks 12", "→ build pass", "$ sage task T1 set state=verifying"], p);
  assert.deepEqual(sage, [], "no step of the sage");
  assert.equal(p.leads, 1, "and no fresh lead");
  assert.match(p.chief("task", "T1"), /^T1 verifying /);
});

test("T600: a lead's round acts only on its own task: another task's repairing row is refused", () => {
  const p = project();
  play([...REPAIR("medium"), "< R7 FINDINGS: - F-T1-2 medium a.mjs:2 the log line still has no label\n- F-T1-1 fixed", "< R8 PASS: none"], p);
  p.chief("task", "add", "--name", tname(), "--priority", "P2", "--title", "other", "--size", "small");
  for (const state of ["briefed", "building", "reviewing"]) p.chief("task", "T2", "set", `state=${state}`);
  const run = p.chief("run", "add", "T2", "--role", "qa").split(" ")[0];
  p.chief("finding", "add", "T2", "--source", "qa", "--severity", "medium", "--summary", "other", "--run", run, "--class", "other");
  p.chief("finding", "triage", "T2", "F-T2-1", "fix");
  assert.match(p.chief("round", "T2"), /^T2 repairing · round 1 of 3 · fix F-T2-1 /, "T2 sits at repairing with an open fix key");
  assert.match(p.ask(`node ${TOOL} round T2`) ?? "", /^sage: T2 is not of T1, and a lead records only its own task\./, "lead-T1's round of T2");
  assert.match(p.ask(`node ${TOOL} task T2 set state=reviewing`) ?? "", /^sage: T2 is not of T1, and a lead records only its own task\./, "lead-T1's move of T2");
  assert.equal(p.ask(`node ${TOOL} round T1`), undefined, "its own round passes");
  assert.match(p.chief("task", "T2"), /^T2 repairing /, "T2 stays");
});

test("T600: a lead's round past the limit holds the task for the owner: the lead writes nothing more, and the move out needs the owner's gate", () => {
  const p = project({ config: ["max_rounds=1"] });
  const { printed } = play([...REPAIR("medium", 1), "< R7 FINDINGS: - F-T1-2 medium a.mjs:2 the log line still has no label\n- F-T1-1 fixed", "< R8 PASS: none", leadRound()], p);
  assert.match(printed, /^T1 held: 1 repair round did not make it clean\. Stop and ask the user the hold question: sage gate add T1 --hold --recommend <n> --message <file>\.$/);
  assert.match(p.chief("task", "T1"), /^T1 held /);
  assert.match(p.ask(`node ${TOOL} round T1`) ?? "", /^sage: T1 is held, so its lead records nothing and starts no agent\./, "the lead writes nothing more");
  assert.match(p.run("sage", ["task", "T1", "set", "state=building"]).stderr, /T1 needs one approval=<G> with a move from a round hold/, "no move out without the owner's gate");
});

test("T301 F-T301-55: a high finding of the next cycle that the lead calls a repeat of a closed fix key stays open: it blocks the merge and gets the next round", () => {
  const p = project();
  play([...REPAIR(), "< R7 FINDINGS: - K2 high b.mjs:9 user input reaches a shell command\n- F-T1-1 fixed", "< R8 PASS: none",
    "$ wait T1", "→ R7 stopped · code-reviewer · FINDINGS · findings high · sha <sha7> · recorded: F-T1-2 high · no verdict yet",
    "< lead-T1 blocked: - F-T1-2 high b.mjs:9 user input reaches a shell command, repeat of F-T1-1",
    "! sage run done R1 --status blocked --tokens 1", repeatFix("F-T1-2")], p);
  assert.deepEqual(findingOf(p, "F-T1-2").slice(-3), ["fix", "", "open"], "the high repeat stays open");
  assert.equal(findingOf(p, "F-T1-1").at(-1), "closed", "R7's report said F-T1-1 fixed, so its verdict closed the key");
  const verifying = p.run("sage", ["task", "T1", "set", "state=verifying"]);
  assert.match(verifying.stderr, /T1 has open findings: F-T1-2 \(fix\)/, "the task cannot reach verifying");
  play(["! sage verdict T1 --sha <sha> --kind checks-pass --cycle 1 --pr 12"], p);
  const merge = p.run("sage", ["merge-check", "--sha", p.head(), "--pr", "12"]);
  assert.notEqual(merge.status, 0, "the merge check refuses");
  assert.match(merge.stdout + merge.stderr, /open findings: F-T1-2/, "because the high repeat is open");
  const { printed: next } = play(["! sage run add T1 --role lead", "→ R9 running · lead on T1", "! start lead-T1", ...FRESH, "$ sage round T1"], p);
  assert.match(next, /^T1 repairing · round 2 of 3 · fix F-T1-2 · after the repair's commit/, "the next round fixes it");
});

test("T1411 cut 3: a low finding of a cycle never joins a round: the round takes only the medium one, the lead's triage of the low one to fix is refused, and the open low finding, which the lead names in its ready report, blocks no merge", () => {
  const p = project();
  play([...REPAIRED("low")], p);
  assert.deepEqual(findingOf(p, "F-T1-2").slice(-3), ["", "", "open"], "the low finding stays open with no triage");
  const tried = p.run("sage", ["finding", "triage", "T1", "F-T1-2", "fix"]);
  assert.match(tried.stderr, /F-T1-2 is low, and a low finding never joins a repair round\. A low finding ends with its task: it stays open as a record and never blocks a merge\./, "the refusal says what happens to it");
  const { printed } = play([leadSays("sage task <T> set state=reviewing", "After its commit is on the branch"),
    "$ sage run add T1 --role code-reviewer", "→ R7 running · code-reviewer on T1", "$ sage run add T1 --role qa", "→ R8 running · qa on T1", "> R7 sage:code-reviewer", "> R8 sage:qa",
    "< R7 CLEAN: none\n- F-T1-1 fixed", "< R8 PASS: none", "$ gh pr checks 12", "→ build pass", "$ sage task T1 set state=verifying", "< lead-T1 ready: - F-T1-2 low a.mjs:2 the log line has no label",
    "! sage verdict T1 --sha <sha> --kind checks-pass --cycle 1 --pr 12", "! sage task T1 set state=verified", "! sage merge-check --sha <sha> --pr 12"], p);
  assert.match(printed, /^T1 may merge/, "the open low finding blocks no merge");
  assert.equal(findingOf(p, "F-T1-2").at(-1), "open", "it stays open");
  assert.match(BLOCKED_STEP, /\*\*A low finding\*\* ends with its task/, "step 6 says so to the sage");
});

const REPLAN_BLOCKED = () => [...REPAIRED(), "< lead-T1 blocked: none", "! sage run done R1 --status blocked --tokens 1", sageSays("sage task <T> set state=reviewing"),
  "! sage run add T1 --role lead", "→ R7 running · lead on T1", "! start lead-T1", ...FRESH,
  "$ sage run add T1 --role code-reviewer", "→ R8 running · code-reviewer on T1", "$ sage run add T1 --role qa", "→ R9 running · qa on T1", "> R8 sage:code-reviewer", "> R9 sage:qa",
  "< R8 FINDINGS: - F-T1-1 medium a.mjs:1 the token is still logged", "< R9 PASS: none", leadRound(), "→ T1 replan: round 1 did not fix F-T1-1.",
  "< lead-T1 blocked: - F-T1-1 medium a.mjs:1 the token is still logged, not fixed by round 1", "! sage run done R7 --status blocked --tokens 1"];

test("T301 F-T301-65: in replan, a lead's report cannot steer the sage into moving a medium fix key: the move waits for the user's answer to the gate of step 6", () => {
  const p = project();
  play(REPLAN_BLOCKED(), p);
  const move = sageSays("sage finding move <T> <K> --to", { "<K>": "F-T1-1", "<title>": "stop logging the token", "<G>": "G1" }, "To move a medium fix key");
  const tried = p.run("sage", shellWords(move.slice("! sage ".length)));
  assert.match(tried.stderr, /^sage: G1 is not a gate of this logbook: --gate names an answered gate of T1 whose question names F-T1-1 and whose chosen option is move/, "R1031 probe A: no move without the user's answer");
  const { printed } = play([sageSays("sage gate add <T>", { "<K>": "F-T1-1", "<a>": "keep", "<file>": QUESTION }, "To move a medium fix key"), "→ G1 open · Move F-T1-1 to a follow-up task?",
    "! sage gate answer G1 --option 1", "→ G1 answered · move", move], p);
  assert.match(printed, /^F-T1-1 moved to T2 as F-T2-1 /, "after the answer move, the key moves");
});

test("T301 F-T301-48: a fresh lead at building skips the move to building; after a done implementer run it moves the task to reviewing with its PR", () => {
  const p = project();
  play(["$ sage task T1 set state=building branch=sage/t1-example", "$ sage run add T1 --role implementer --branch sage/t1-example", "→ R2 running · implementer on T1",
    "> R2 sage:implementer", "< R2 done: none", "$ sage run done R2 --status done --tokens 1", "< lead-T1 blocked: none",
    "! sage run done R1 --status blocked --tokens 1", "! sage run add T1 --role lead", "→ R3 running · lead on T1", "! start lead-T1",
    ...FRESH, "$ cat <logbook>/runs.tsv"], p);
  assert.match(p.ask(`node ${TOOL} task T1 set state=building branch=sage/t1-example`) ?? "", /T1 is building: a lead moves it only to reviewing/, "the move of step 2 is refused at building");
  play([leadSays("sage task <T> set state=reviewing pr=<n>", "At building", { "<n>": "12" })], p);
  assert.match(p.chief("task", "T1"), /^T1 reviewing .* PR 12 · P2$/, "the fresh lead goes on to reviewing with the PR");
});

test("T301 F-T301-50, T1411: a fresh lead at repairing whose repair's commit is on the branch moves the task to reviewing, then runs the cycle that confirms the fix", () => {
  const p = project();
  play([...REPAIRED(), "< lead-T1 blocked: none", "! sage run done R1 --status blocked --tokens 1", "! sage run add T1 --role lead", "→ R7 running · lead on T1", "! start lead-T1", ...FRESH,
    leadSays("sage task <T> set state=reviewing", "when the repair's commit is on the branch"),
    "$ sage run add T1 --role code-reviewer", "→ R8 running · code-reviewer on T1", "$ sage run add T1 --role qa", "→ R9 running · qa on T1", "> R8 sage:code-reviewer", "> R9 sage:qa",
    "< R8 CLEAN: none\n- F-T1-1 fixed", "< R9 PASS: none", "$ gh pr checks 12", "→ build pass", "$ sage task T1 set state=verifying"], p);
  assert.match(p.chief("task", "T1"), /^T1 verifying /);
  assert.equal(findingOf(p, "F-T1-1").at(-1), "closed", "the cycle closed the fix key");
});

test("T301 F-T301-49: after a ready report whose head moved, the sage records no verdict, and the fresh lead moves the task from verifying back to reviewing and runs the cycle on the new head; the task then merges", () => {
  const p = project();
  play([...BUILT, ...CLEAN, "$ gh pr checks 12", "→ build pass", "$ sage task T1 set state=verifying"], p);
  assert.match(p.ask(`node ${TOOL} task T1 set state=reviewing`) ?? "", /has a full clean cycle, so T1 stays at verifying/, "on the head of the clean cycles, the lead's move back is refused");
  play(["< lead-T1 ready: none"], p);
  p.commit();
  assert.match(READY_STEP, /When they differ, the head moved past the clean cycles: record no verdict\.[^\n]*Then start a fresh lead \(step 7\)/, "step 5 sends a moved head to a fresh lead");
  const { printed } = play(["! sage run done R1 --status done --tokens 1", "! sage run add T1 --role lead", "→ R5 running · lead on T1", "! start lead-T1", ...FRESH, "$ git rev-parse sage/t1-example",
    leadSays("sage task <T> set state=reviewing", "not on the PR's head SHA"),
    "$ sage run add T1 --role code-reviewer", "→ R6 running · code-reviewer on T1", "$ sage run add T1 --role qa", "→ R7 running · qa on T1", "> R6 sage:code-reviewer", "> R7 sage:qa",
    "< R6 CLEAN: none", "< R7 PASS: none", "$ sage run done R6 --status done --tokens 1", "$ sage verdict T1 --sha <sha> --kind review-clean --cycle 1 --pr 12 --run R6",
    "$ sage run done R7 --status done --tokens 1", "$ sage verdict T1 --sha <sha> --kind qa-pass --cycle 1 --pr 12 --run R7",
    "$ gh pr checks 12", "→ build pass", "$ sage task T1 set state=verifying", "< lead-T1 ready: none",
    "! sage verdict T1 --sha <sha> --kind checks-pass --cycle 1 --pr 12", "! sage task T1 set state=verified", "! sage merge-check --sha <sha> --pr 12"], p);
  assert.match(printed, /^T1 may merge/, "the new head merges after its own clean cycle");
});

test("T301 F-T301-69: after a ready report whose head moved only on GitHub, the sage brings that head into the local branch before the fresh lead, which runs the cycle on it; the task then merges", () => {
  const p = project();
  play([...BUILT, ...CLEAN, "$ gh pr checks 12", "→ build pass", "$ sage task T1 set state=verifying", "< lead-T1 ready: none"], p);
  const bare = p.remote(), old = p.head(), moved = p.remoteCommit(bare);
  assert.notEqual(moved, old, "the head moved on GitHub only");
  play(["! sage run done R1 --status done --tokens 1", readySays("gh pr view"), `→ {"headRefOid":"${moved}"}`,
    readySays("git fetch origin <branch>"), "→ ok", readySays("git fetch origin <branch>:"), "→ ok"], p);
  assert.equal(p.head(), moved, "the local branch has GitHub's head before the fresh lead starts");
  const { printed } = play(["! sage run add T1 --role lead", "→ R5 running · lead on T1", "! start lead-T1", ...FRESH, "$ git rev-parse sage/t1-example", `→ ${moved}`,
    leadSays("sage task <T> set state=reviewing", "not on the PR's head SHA"),
    "$ sage run add T1 --role code-reviewer", "→ R6 running · code-reviewer on T1", "$ sage run add T1 --role qa", "→ R7 running · qa on T1", "> R6 sage:code-reviewer", "> R7 sage:qa",
    "< R6 CLEAN: none", "< R7 PASS: none", "$ sage run done R6 --status done --tokens 1", "$ sage verdict T1 --sha <sha> --kind review-clean --cycle 1 --pr 12 --run R6",
    "$ sage run done R7 --status done --tokens 1", "$ sage verdict T1 --sha <sha> --kind qa-pass --cycle 1 --pr 12 --run R7",
    "$ gh pr checks 12", "→ build pass", "$ sage task T1 set state=verifying", "< lead-T1 ready: none",
    "! sage verdict T1 --sha <sha> --kind checks-pass --cycle 1 --pr 12", "! sage task T1 set state=verified", "! sage merge-check --sha <sha> --pr 12"], p);
  assert.match(printed, /^T1 may merge/, "GitHub's head merges after its own clean cycle");
});

test("T301 F-T301-69: a branch in a worktree fast-forwards there; when the local branch has other commits, git refuses, and the sage asks the user", () => {
  const p = project();
  play([...BUILT, ...CLEAN, "$ gh pr checks 12", "→ build pass", "$ sage task T1 set state=verifying", "< lead-T1 ready: none", "! sage run done R1 --status done --tokens 1"], p);
  const bare = p.remote(), wt = join(p.folder, "..", "worktree");
  p.git("worktree", "add", "-q", wt, "sage/t1-example");
  const moved = p.remoteCommit(bare);
  play([readySays("git fetch origin <branch>"), "→ ok", readySays("git -C", { "<folder>": wt }), "→ ok"], p);
  assert.equal(p.head(), moved, "the worktree's branch has GitHub's head");
  spawnSync("git", ["-C", wt, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "local only"]);
  p.remoteCommit(bare);
  const { printed } = play([readySays("git fetch origin <branch>"), "→ ok", readySays("git -C", { "<folder>": wt })], p);
  assert.match(printed, /^refused /, "git refuses a merge that is no fast-forward");
  assert.match(READY_STEP, /When git refuses \(the local branch has other commits, or the folder has changes\), ask the user with `sage gate add`, and start no lead until the answer\./, "step 5 sends it to the user");
});

test("T301 F-T301-67, F-T301-75: a lead moves the task from verifying or verified back to reviewing only when the head has no full clean cycle of the route; a head that cannot be read stays", () => {
  const p = project();
  p.chief("task", "T1", "set", "branch=sage/t1-example");
  p.commit();
  const STATES = ["verifying", "verified"];
  const back = (state) => (p.setState(state), p.ask(`node ${TOOL} task T1 set state=reviewing`));
  const verdict = (kind, cycle, sha = p.head()) => p.chief("verdict", "T1", "--sha", sha, "--kind", kind, "--cycle", cycle);
  for (const state of STATES) assert.equal(back(state), undefined, `${state}: no verdict on the head`);
  verdict("qa-pass", "1");
  verdict("review-clean", "2");
  for (const state of STATES) assert.equal(back(state), undefined, `${state}: QA in cycle 1 and the review in cycle 2 are no full clean cycle (F-T301-75)`);
  verdict("review-clean", "1", p.head().toUpperCase());
  for (const state of STATES) assert.match(back(state) ?? "", new RegExp(`T1's head [0-9a-f]{7} has a full clean cycle, so T1 stays at ${state}`), `${state}: cycle 1 is full (F-T301-67, R1028 m_verified_same_probe)`);
  p.commit();
  for (const state of STATES) assert.equal(back(state), undefined, `${state}: the head moved past the clean cycle`);
  p.chief("task", "T1", "set", "branch=sage/t1-gone");
  for (const state of STATES) assert.match(back(state) ?? "", new RegExp(`the head of T1's branch cannot be read, so T1 stays at ${state}`), `${state}: fail closed`);
});

test("T301 F-T301-58: after a ready report whose checks fail, the sage does as after a blocked report: the fresh lead at verifying repairs through round, which names QA", () => {
  const p = project();
  p.checks("pass", "fail");
  play([...BUILT, ...CLEAN, "$ gh pr checks 12", "→ build pass", "$ sage task T1 set state=verifying", "< lead-T1 ready: none", "! sage run done R1 --status done --tokens 1", "! gh pr checks 12", "→ build fail"], p);
  assert.match(READY_STEP, /When a check fails, still runs, or there are none, read \*\*The checks\*\* in `skills\/sage\/references\/blocked-report\.md` and do its steps/, "step 5 sends a failed check to the reference that holds The checks");
  assert.match(BLOCKED_STEP, /^\*\*The checks\*\* \(`Left: the checks`\):$/m, "the reference that step 5 names has The checks");
  const { printed } = play(["! sage verdict T1 --sha <sha> --kind checks-fail --cycle 1 --pr 12",
    sageSays("sage finding add <T> --source", { "<words>": "the CI build fails", "<R>": "R1" }, "They failed:"), "→ F-T1-1 open · medium · T1", sageSays("sage finding triage <T> <K> fix", { "<K>": "F-T1-1" }, "They failed:"),
    "! sage run add T1 --role lead", "→ R5 running · lead on T1", "! start lead-T1", ...FRESH, "$ sage round T1"], p);
  assert.match(printed, /^T1 repairing · round 1 of 3 · fix F-T1-1 · after the repair's commit and its CI, move T1 to reviewing: the next cycle confirms each fix, with qa in it$/, "the fresh lead at verifying goes to step 5, and round names QA");
});

const CHECKS_BLOCKED = () => [...BUILT, ...CLEAN, "$ gh pr checks 12", "→ build pending", "< lead-T1 blocked: none",
  "! sage run done R1 --status blocked --tokens 1", "! gh pr checks 12", "→ build pass", sageSays("sage task <T> set state=verifying"),
  "! sage verdict T1 --sha <sha> --kind checks-pass --cycle 1 --pr 12", "! sage task T1 set state=verified", "! sage merge-check --sha <sha> --pr 12"];
const pendingChecks = () => {
  const p = project();
  p.checks("pending");
  return p;
};

test("T301 checks still run:after a blocked report, the sage waits, and after the checks pass it makes its move to verifying; the task then merges", () => {
  const { printed, moves } = play(CHECKS_BLOCKED(), pendingChecks());
  assert.match(printed, /^T1 may merge/);
  assert.deepEqual(moves, ["reviewing>verifying"], "the sage's one state move");
});

test("T803: a lead that the sage starts on a framed task briefs it itself as step 1 says, then builds; a framed task with a design step stays the sage's", () => {
  const p = project({ framed: true });
  play([leadSays("sage task <T> set state=briefed", "framed:"), "$ sage task T1 set state=building branch=sage/t1-example", "$ sage run add T1 --role implementer --branch sage/t1-example", "→ R2 running · implementer on T1"], p);
  assert.match(p.chief("task", "T1"), /^T1 building /, "the lead took its framed task to building");
  const design = project({ framed: true, add: ["design"] });
  assert.match(design.chief("task", "T1"), /^T1 framed .*route design,/, "a framed task with a design step");
  assert.match(design.ask(`node ${TOOL} task T1 set state=briefed`) ?? "", /^sage: T1 is framed, and its route has a design step: the chief runs the design before the brief\. Report to your chief\.$/);
  assert.match(design.chief("task", "T1"), /^T1 framed /, "it stays framed");
});

test("T803: the lead's CI wait is one allowed command; it waits while CI runs on the branch's head, and ends when CI ends", () => {
  const p = project({ origin: "https://github.com/o/r.git", env: { SAGE_WAIT_MS: "4000" } });
  play([...BUILT.slice(0, 6)], p);
  const wait = () => {
    assert.equal(p.ask(`node ${WAIT} T1 --ci`), undefined, "the hook lets the lead run the CI wait");
    const r = p.run("wait", ["T1", "--ci"]);
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim().split("\n");
  };
  p.checks("pending", "pending", "pass");
  assert.deepEqual(wait(), [`CI pass · PR 12 · ${p.head()}`, "\"build\" pass", "CI passed on this head: start the reviews and QA on it. When CI leaves tests out, name their saved result in each brief."], "it waits through two pending reads, and ends at the pass");
  assert.equal(readFileSync(join(p.folder, "..", "bin", "checks"), "utf8"), "", "it read the checks three times: it ended when CI ended");
  p.checks("pending", "fail");
  assert.deepEqual(wait().slice(0, 3), [`CI fail · PR 12 · ${p.head()}`, "\"build\" fail · job 7 · the failure in its log, each log line after a |:", "    | build: not ok 1 - an empty name is refused"], "a failed check ends the wait, with the job's log from origin's repository");
  p.chief("config", "tests=mac");
  p.checks("fail");
  assert.deepEqual(wait(), [`CI mac · PR 12 · ${p.head()}`, "This project's full tests run on the Mac (the owner's setting): go on, with no wait for CI. In each brief, name the head's saved full result, or say that none exists. In your report, give its path in EVIDENCE. When none exists at the end, end blocked, with Left: the checks."], "T1586: with tests=mac the wait ends at once");
  assert.equal(readFileSync(join(p.folder, "..", "bin", "checks"), "utf8"), "fail", "T1586: it read no check");
  p.chief("config", "tests=github");
  p.checks(...Array(200).fill("pending"));
  assert.match(wait().join("\n"), /^CI runs · PR 12 · [0-9a-f]{40}\n"build" pending\nCI still runs after 0 minutes: run this command again\.$/, "CI that runs past the wait: run it again");
  p.checks();
  p.remote();
  p.commit();
  assert.match(wait()[1], /^PR 12's head is [0-9a-f]{7}, not the branch's head [0-9a-f]{7} after 0 minutes: run this command again\.$/);
  assert.match(p.run("wait", ["T1", "--ci", "12"]).stdout, /^usage: node wait\.mjs <T> \[--ci\]/, "the wait takes no PR: it reads the task's own");
});

test("T301: the lead file's state table is the state tool's: each move in it passes, and each other move of the lead is refused", () => {
  const p = project();
  const moves = table("From").map(([from, to]) => `${from}>${to}`);
  assert.ok(moves.length >= 5, "the file has its state table");
  const STATES = ["framed", "designing", "awaiting-you", "briefed", "building", "reviewing", "repairing", "verifying", "verified", "pr-ready", "held", "replan", "merged", "concluded", "abandoned"];
  p.chief("task", "T1", "set", "branch=sage/t1-example");
  p.commit();
  const wrong = [], clean = "reviewing>verifying";
  for (const from of STATES) {
    p.setState(from);
    for (const to of STATES) {
      if (to === from || `${from}>${to}` === clean) continue;
      const passes = p.ask(`node ${TOOL} task T1 set state=${to}`) === undefined;
      if (passes !== moves.includes(`${from}>${to}`)) wrong.push(`${from} to ${to}: the hook ${passes ? "lets it pass" : "refuses it"}`);
    }
  }
  assert.deepEqual(wrong, [], "the file's state table and the state tool differ");
  assert.ok(moves.includes(clean), "the file has the move to verifying");
  p.setState("reviewing");
  assert.match(p.ask(`node ${TOOL} task T1 set state=verifying`) ?? "", /^sage: T1's head [0-9a-f]{7} has no full clean cycle yet .* so T1 stays at reviewing: record them first\.$/, "no clean cycle on the head");
  for (const kind of ["review-clean", "qa-pass"]) p.chief("verdict", "T1", "--sha", p.head(), "--kind", kind, "--cycle", "1");
  assert.equal(p.ask(`node ${TOOL} task T1 set state=verifying`), undefined, "a full clean cycle on the head");
});

test("T301, T1411: the state tool records from each review or QA report the one kind that the report implies, and the lead types no verdict", () => {
  const CASES = [
    ["code-reviewer", "CLEAN: none", "review-clean"],
    ["security-reviewer", "CLEAN: none", "security-clean"],
    ["ux-reviewer", "CLEAN: none", "ux-clean"],
    ["code-reviewer", "FINDINGS: - K1 low a.js:1 a typo", "review-clean"],
    ["qa", "PASS: none", "qa-pass"],
    ["qa", "FAIL: - Q1 low a.js:1 a typo", "qa-pass"],
    ["code-reviewer", "FINDINGS: - K1 medium a.js:1 an empty name saves a row", "findings"],
    ["qa", "FAIL: - Q1 high a.js:1 the form loses data", "qa-fail"],
  ];
  const p = project({ size: "large", config: ["max_agents=20"] });
  play(["$ sage task T1 set state=building branch=sage/t1-example", "$ sage run add T1 --role implementer --branch sage/t1-example", "> R2 sage:implementer", "< R2 done: none",
    "$ sage run done R2 --status done --tokens 1", "$ sage task T1 set state=reviewing pr=12"], p);
  const kindOf = (run) => readFileSync(join(p.chief("logbook"), "ledger.tsv"), "utf8").split("\n").map((row) => row.split("\t")).filter((cells) => cells.includes(run)).map((cells) => cells.find((c) => /^(?:review|security|ux)-clean$|^qa-(?:pass|fail)$|^findings$/.test(c)));
  const wrong = [];
  let keys = 0;
  CASES.forEach(([role, said, want], i) => {
    const run = `R${i + 3}`, severe = / (?:medium|high) /.test(said), low = / low /.test(said);
    play([`$ sage run add T1 --role ${role}`, `> ${run} sage:${role}`, `< ${run} ${said}`], p);
    if (low || severe) keys++;
    if (severe) p.chief("finding", "triage", "T1", `F-T1-${keys}`, "fix");
    const got = kindOf(run);
    if (got.length !== 1 || got[0] !== want) wrong.push(`${role} "${said}": the state tool recorded ${got.join(", ") || "no kind"}, not ${want}`);
    if (severe) p.chief("finding", "triage", "T1", `F-T1-${keys}`, "dismiss", "--reason", "a-fixture");
  });
  assert.deepEqual(wrong, [], "the recorded kinds and the reports differ");
});

test("T301: the lead file's default agent cap is the state tool's, and with a cap of 10 one lead and its helpers fill this Mac", () => {
  const cap = Number(/At most (\d) helpers run at once/.exec(TEXT)?.[1] ?? assert.fail("the file states its helper cap"));
  const stated = Number(/\(`max_agents`, (\d+) by default\)/.exec(TEXT)?.[1] ?? assert.fail("the file states the default agent cap"));
  assert.equal(stated, DEFAULT_CAP, "the file's default agent cap is the state tool's");
  const BUILD = ["$ sage task T1 set state=building branch=sage/t1-example", "$ sage run add T1 --role implementer --branch sage/t1-example", "> R2 sage:implementer", "< R2 done: none",
    "$ sage run done R2 --status done --tokens 1", "$ sage task T1 set state=reviewing pr=12"];
  const ROLES = ["code-reviewer", "security-reviewer", "ux-reviewer", "qa"];
  const FULL = cap + 1, p = project({ size: "large", config: [`max_agents=${FULL}`] });
  play(BUILD, p);
  play(Array.from({ length: FULL - 1 }, (_, i) => [`$ sage run add T1 --role ${ROLES[i % ROLES.length]}`, `> R${i + 3} sage:${ROLES[i % ROLES.length]}`]).flat(), p);
  const id = `R${FULL + 2}`, command = `node ${TOOL} run add T1 --role qa`;
  assert.equal(p.ask(command), undefined);
  const added = p.run("sage", ["run", "add", "T1", "--role", "qa"]), out = added.stdout.toString();
  assert.equal(added.status, 0, added.stderr.toString());
  assert.match(out, new RegExp(`^${id} is queued, place 1 · qa on T1 · .*this Mac runs ${FULL} of its ${FULL} sage agents \\(max_agents, for all projects\\)\\.`), "the lead's next run waits in the queue under the cap");
  assert.ok(TEXT.includes("`R<n> is queued, place <k> · <role> on <T>`"), "the lead file names the queue line");
  p.send({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command }, tool_response: { stdout: out, stderr: "", interrupted: false }, ...p.lead });
  const spawn = () => denied(p.send({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: { subagent_type: "sage:qa", name: id, description: `${id} qa`, prompt: BRIEF, run_in_background: true }, tool_use_id: `spawn-${id}`, ...p.lead }));
  assert.match(spawn() ?? "", new RegExp(`^sage: ${id} is queued, place 1 of 1: this Mac runs ${FULL} of its ${FULL} sage agents \\(max_agents, for all projects\\), .* Run node \\S+wait\\.mjs --slot ${id} .*Then start this helper again\\.$`));
  p.chief("task", "add", "--name", tname(), "--priority", "P2", "--title", "second", "--size", "small");
  p.chief("task", "T2", "set", "state=briefed");
  const second = p.chief("run", "add", "T2", "--role", "lead");
  assert.match(second, new RegExp(`^R${FULL + 3} is queued, place 2 · lead on T2`), "a second lead waits behind it");
  p.send({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: `node ${TOOL} run add T2 --role lead` }, tool_response: { stdout: second, stderr: "", interrupted: false } });
  const done = `node ${TOOL} run done R3 --status failed --why stopped`, ended = p.run("sage", ["run", "done", "R3", "--status", "failed", "--why", "stopped"]);
  assert.match(ended.stdout.toString(), new RegExp(`^R3 failed\\n${id} admitted · qa on T1: `), "the chief's end of a helper run admits the lead's queued run");
  const told = p.send({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: done }, tool_response: { stdout: ended.stdout.toString(), stderr: "", interrupted: false } })?.hookSpecificOutput?.additionalContext ?? "";
  assert.ok(told.includes(`sage: ${id} (qa on T1) is admitted from the queue. lead-T1 added it, so the lead starts its agent: you do nothing.`), `the chief hears that its lead added ${id}, so it starts no second agent (F-T1057-16): ${told}`);
  assert.equal(spawn(), undefined, "the admitted run, which the lead owns from its queued line, starts at once: R3 has ended, so it does not count as a helper (T1560)");
});

test("T301: the state tool refuses what the lead file says is the sage's, so the examples' passes are real", () => {
  const p = project();
  for (const args of ["finding move T1 F-T1-1 --to later", "task T1 set state=merged", "run add T1 --role lead", "run add T1 --role pe", "gate add T1 --question q --options a,b --recommend a", "log T1 x --why y"]) {
    assert.match(p.ask(`node ${TOOL} ${args}`) ?? "", /^sage: /, `the lead's ${args}`);
  }
});

test("T301: the lead file gets only the tools that a lead needs", () => {
  const tools = /^tools: (.+)$/m.exec(TEXT.split("\n---\n")[0])?.[1].split(", ") ?? assert.fail("agents/lead.md lists its tools");
  assert.deepEqual(tools.filter((t) => !["Bash", "Read", "Edit", "Write", "Grep", "Glob", "Agent", "SendMessage"].includes(t)), [], "no tool past the lead's own: no web, no MCP");
  for (const t of ["Bash", "Agent", "SendMessage"]) assert.ok(tools.includes(t), `the examples need ${t}`);
  for (const t of ["Edit", "Write"]) assert.ok(tools.includes(t), `a builder needs ${t} (T1618); the hook refuses it to every other lead`);
});

const stepOf = (text, n) => new RegExp(`^( *)${n}\\. \\*\\*[\\s\\S]*?(?=^\\1${n + 1}\\. |(?![\\s\\S]))`, "m").exec(text)?.[0] ?? assert.fail(`no step ${n}`);

const MERGE_READ = /`(merge-check --sha <sha> --pr <n>)`/.exec(TEXT)?.[1] ?? assert.fail("agents/lead.md teaches the merge check as a read");
const DOCS_START = ["$ sage task T1 set state=building branch=sage/t1-example", "$ sage run add T1 --role implementer --branch sage/t1-example", "→ R2 running · implementer on T1", "> R2 sage:implementer", "< R2 done: none",
  "$ sage run done R2 --status done --tokens 1", "$ sage task T1 set state=reviewing pr=12", "$ wait T1 --ci", "→ CI pass · PR 12 · <sha>", `$ sage ${MERGE_READ.replace("<n>", "12")}`];

test("T1239: on a docs-only head the lead's merge check says docs-only, the lead runs no review or QA, moves to verifying after CI, and the task merges on checks-pass", () => {
  const p = project({ file: "README.md" });
  const { ran, printed } = play([...DOCS_START, "→ sage: T1: chief's step: checks-pass (no checks-pass on this SHA). The chief runs the checks on it and records checks-pass. <sha7> is docs-only:", "$ gh pr checks 12", "→ build pass", "$ sage task T1 set state=verifying",
    "$ sage merge-check --sha <sha> --pr 12 --ready", "→ Ready for the chief: every gap left is the chief's step.", "< lead-T1 ready: none",
    "! sage verdict T1 --sha <sha> --kind checks-pass --cycle 1 --pr 12", "! sage task T1 set state=verified", "! sage merge-check --sha <sha> --pr 12"], p);
  assert.match(printed, /^T1 may merge: [0-9a-f]{7} is docs-only: the one file that it changes since its merge base with origin\/main is /);
  assert.deepEqual(ran.filter((command) => /run add T1 --role (?!implementer)/.test(command)), [], "the lead starts no review or QA on a docs-only head");
});

test("T1239: on a head that is not docs-only the merge check says nothing of docs, and the state tool keeps the lead at reviewing until a clean cycle", () => {
  const p = project({ file: "app.js" });
  const { printed } = play(DOCS_START, p);
  assert.match(printed, /^sage: T1 has 2 gaps on this SHA:\n- T1: 0 of 1 clean cycles on this SHA; never recorded: review-clean, qa-pass\. .*\n- T1: chief's step: checks-pass \(no checks-pass on this SHA\)/, "the lead sees every gap of a fresh head, the chief's step last");
  assert.equal(p.run("sage", ["merge-check", "--sha", p.head(), "--pr", "12", "--ready"]).status, 1, "the ready form refuses while a cycle is missing");
  assert.match(p.ask(`node ${TOOL} task T1 set state=verifying`) ?? "", /has no full clean cycle yet/);
});

test("T591 R2119: the lead's cycle reads its roles from the route, so a tiny arena's lead adds no QA run, and a route with a review is not sent past the cycle", () => {
  const steps = TEXT.split("## Steps")[1] ?? assert.fail("the lead file has steps");
  const cycle = stepOf(steps, 3);
  assert.match(cycle, /one run for each review and QA role of the route, and no other/);
  assert.doesNotMatch(cycle, /and for QA/, "QA is a role of the route like the others");
  assert.match(cycle, /A tiny arena has only the code review, so it gets no QA run/);
  assert.doesNotMatch(stepOf(steps, 2), /A tiny task has no review or QA/, "a tiny arena has a review, so its size does not skip the cycle");
  assert.match(stepOf(steps, 2), /A route with no review or QA has no cycle: run `wait <T> --ci`, then go to the checks in step 6/);
});

test("T301 F-T301-51: the state moves that the chief bindings give the sage after a blocked report are the moves that the tests of this file play", () => {
  const played = [...play(REPLAN_BLOCKED(), project()).moves, ...play(CHECKS_BLOCKED(), pendingChecks()).moves];
  assert.deepEqual([...new Set(played)].sort(), [...SAGE_MOVES].sort(), "the moves of the chief bindings' step 6 and the moves that the tests play differ");
});

test("T1212: in the lead policy, a lead records checks-fail only on the head of its branch and its own PR, never checks-pass, and needs no proof check for its checks finding while checks-fail is on the head", () => {
  const HEAD = "c".repeat(40), task = { id: "T1", state: "reviewing", pr: "12", round: "0", keys: "" };
  const checks = { task: "T1", key: "F-T1-1", source: "checks", severity: "medium", triage: "", status: "open" }, qa = { ...checks, key: "F-T1-2", source: "qa" };
  const view = { task: (id) => (id === "T1" ? task : undefined), row: (id) => [checks, qa].find((f) => f.key === id), findings: () => [checks, qa], shas: () => new Set(), unrecorded: () => [] };
  const ask = (cmd, pos, opt = {}, failed = true) => leadPolicy(leadRequest(cmd, pos, opt), { lead: { task: "T1" }, view, head: () => HEAD, proof: (f) => (failed && f.source === "checks" ? { sha: HEAD } : undefined) });
  assert.match(ask("verdict", ["T1"], { kind: "checks-pass", sha: HEAD, pr: "12" }), /^the checks-pass verdict is the chief's/);
  assert.equal(ask("verdict", ["T1"], { kind: "checks-fail", sha: HEAD.toUpperCase(), pr: "12" }), undefined, "its own head and PR, with no run");
  assert.match(ask("verdict", ["T1"], { kind: "checks-fail", sha: "d".repeat(40), pr: "12" }), /^a lead records checks-fail only on the head of T1's branch, c{40}, where/, "another SHA");
  assert.match(ask("verdict", ["T1"], { kind: "checks-fail", sha: HEAD, pr: "13" }), /^a lead's verdict names its task's PR \(pr 12\)/, "another PR");
  assert.equal(ask("finding", ["triage", "T1", "F-T1-1", "fix"]), undefined, "the checks finding, with checks-fail on the head");
  assert.match(ask("finding", ["triage", "T1", "F-T1-1", "fix"], {}, false), /^F-T1-1 is medium: in a cycle, a lead triages it fix only with --proof R<n>/, "with no checks-fail on the head");
  assert.match(ask("finding", ["triage", "T1", "F-T1-2", "fix"]), /^F-T1-2 is medium: in a cycle, a lead triages it fix only with --proof R<n>/, "a qa finding");
});

const CI_FAILED = (key) => ["$ sage verdict T1 --sha <sha> --kind checks-fail --pr 12", "$ sage finding add T1 --source checks --severity medium --summary=ci", `→ ${key} open`, `$ sage finding triage T1 ${key} fix`, "$ sage round T1"];
const NEXT_LEAD = (run) => ["! sage run add T1 --role lead", `→ ${run} running · lead on T1`, "! start lead-T1", ...FRESH];

test("T1663: at a CI fail, the lead's wait names the step that fits: a repair, go on with the repair that the round has already, or, after a second failure, the round that ends in replan", () => {
  const p = project({ env: { SAGE_WAIT_MS: "4000" } });
  const wait = () => (p.checks("fail"), p.run("wait", ["T1", "--ci"]).stdout.trim().split("\n").at(-1));
  const REPAIR_IT = /record checks-fail on this head.*and run round .*At repairing, the failure joins the round that runs\. When round prints replan or held \(a second CI failure in the round\), end blocked\./;
  const GO_ON = /^CI failed on this head, and the round that runs has this failure already: .*Record nothing again, and do not run round\. Do the repair now \(step 5 of the CI repair\), then run this command again\.$/;
  play(REPAIRED(), p);
  assert.match(wait(), REPAIR_IT, "the first failure on the repair's commit");
  assert.match(play(CI_FAILED("F-T1-2"), p).printed, /the CI failure F-T1-2 joined round 1/);
  play(["! sage run done R1 --status failed --why stopped", ...NEXT_LEAD("R7")], p);
  assert.match(wait(), GO_ON, "a fresh lead, before the CI repair's commit");
  play(["$ sage run add T1 --role implementer --branch sage/t1-example", "→ R8 running · implementer on T1", "> R8 sage:implementer", "< R8 done: none", "$ sage run done R8 --status done"], p);
  assert.match(wait(), REPAIR_IT, "a second failure, on the CI repair's commit");
  play(["$ sage verdict T1 --sha <sha> --kind checks-fail --pr 12"], p);
  play(["$ sage finding add T1 --source checks --severity medium --summary=ci-again"], p);
  assert.match(wait(), /do only these: triage F-T1-3 fix and run round .*At repairing, the failure joins the round that runs\. When round prints replan or held \(a second CI failure in the round\), end blocked\./, "a lead that stopped before round: the new finding is not in the round");
  assert.match(play(["$ sage finding triage T1 F-T1-3 fix", "$ sage round T1"], p).printed, /^T1 replan: round 1 did not fix F-T1-1,F-T1-2\./);
  p.setState("reviewing");
  assert.match(wait(), /do only these: run round /, "reviewing, with the whole failure on record");
  p.commit();
  assert.match(wait(), REPAIR_IT, "reviewing, on a new head");
  p.setState("verifying");
  assert.match(wait(), /^CI failed on this head, and a CI repair starts only from reviewing or repairing \(this task is at another state\): end blocked, with the failed checks in EVIDENCE and Left: the checks\.$/, "another state");
});

const IMPLEMENTS = (run) => ["$ sage run add T1 --role implementer --branch sage/t1-example", `→ ${run} running · implementer on T1`, `> ${run} sage:implementer`, `< ${run} done: none`, `$ sage run done ${run} --status done`];
const LEFT = (steps) => new RegExp(`Then repair it: the logbook has the other steps of this failure, so do only these: ${steps} \\(the CI repair of your lead steps\\)\\. `);
const IN_THE_ROUND = /^CI failed on this head, and the round that runs has this failure already: /;

test("T1667 F-T1667-1, F-T1667-6: after a stop at each step of a repair with two CI failures, the wait names only the steps that are left, and no failure is without a finding", () => {
  const p = project({ env: { SAGE_WAIT_MS: "4000" } });
  const wait = (state = "fail") => (p.checks(state), p.run("wait", ["T1", "--ci"]).stdout.trim().split("\n").at(-1));
  const failsAt = (key, end) => {
    assert.match(wait(), /Then repair it: record checks-fail on this head, add a finding with source checks, triage it fix and run round /, `${key}: nothing is on record`);
    play(["$ sage verdict T1 --sha <sha> --kind checks-fail --pr 12"], p);
    assert.match(wait(), LEFT("add a finding with source checks, triage it fix and run round"), `${key}: after the verdict`);
    play(["$ sage finding add T1 --source checks --severity medium --summary=ci", `→ ${key} open`], p);
    assert.match(wait(), LEFT(`triage ${key} fix and run round`), `${key}: after the finding`);
    play([`$ sage finding triage T1 ${key} fix`], p);
    assert.match(wait(), LEFT("run round"), `${key}: after the triage`);
    assert.match(play(["$ sage round T1"], p).printed, end);
  };
  play(REPAIRED().slice(0, REPAIRED().indexOf("$ sage round T1") + 1), p);
  assert.match(wait("pass"), /^The repair of the round is not on the branch yet: /, "right after round, on the reviewed head");
  play(IMPLEMENTS("R6"), p);
  assert.match(wait("pass"), /^First move T1 to reviewing\. CI passed on this head: start the reviews and QA on it\./, "the repair's commit, with no CI failure");
  failsAt("F-T1-2", /the CI failure F-T1-2 joined round 1/);
  assert.match(wait(), IN_THE_ROUND);
  play(IMPLEMENTS("R7"), p);
  assert.match(wait("pass"), /^First close F-T1-2 \(finding close\): this head has its repair, then move T1 to reviewing\. CI passed on this head: /, "the CI repair's commit");
  failsAt("F-T1-3", /^T1 replan: round 1 did not fix F-T1-1,F-T1-2\./);
  assert.deepEqual(readFileSync(join(p.chief("logbook"), "ledger.tsv"), "utf8").match(/checks-fail/g).length, 2, "each failure has one verdict");
});

test("T1667 F-T1667-1: in a round that started from a CI failure, also one that the chief recorded, the wait knows that failure and does not take a new one for it", () => {
  for (const byChief of [false, true]) {
    const p = project({ env: { SAGE_WAIT_MS: "4000" } });
    const wait = () => (p.checks("fail"), p.run("wait", ["T1", "--ci"]).stdout.trim().split("\n").at(-1));
    play(BUILT.slice(0, BUILT.findIndex((line) => line.includes("state=reviewing")) + 1), p);
    play(byChief ? ["! sage verdict T1 --sha <sha> --kind checks-fail --cycle 1 --pr 12", "! sage finding add T1 --source qa --severity medium --summary ci --run R1 --class other", "→ F-T1-1 open", "! sage finding triage T1 F-T1-1 fix", "$ sage round T1"] : CI_FAILED("F-T1-1"), p);
    assert.match(wait(), IN_THE_ROUND, `by the chief: ${byChief}: the round's own failure`);
    play(IMPLEMENTS("R3"), p);
    play(["$ sage verdict T1 --sha <sha> --kind checks-fail --pr 12"], p);
    assert.match(wait(), LEFT("add a finding with source checks, triage it fix and run round"), `by the chief: ${byChief}: a new failure with no finding`);
  }
});

test("T1667 F-T1667-6: a fresh lead that finds the CI repair committed and CI passed gets the close of the CI finding from the wait, then the move, at repairing and at reviewing", () => {
  const p = project({ env: { SAGE_WAIT_MS: "4000" } });
  const wait = () => (p.checks("pass"), p.run("wait", ["T1", "--ci"]).stdout.trim().split("\n").at(-1));
  play([...REPAIRED(), ...CI_FAILED("F-T1-2"), ...IMPLEMENTS("R7"), "! sage run done R1 --status failed --why stopped", ...NEXT_LEAD("R8")], p);
  assert.match(wait(), /^First close F-T1-2 \(finding close\): this head has its repair, then move T1 to reviewing\. CI passed on this head: /);
  play(["$ sage task T1 set state=reviewing"], p);
  assert.match(wait(), /^First close F-T1-2 \(finding close\): this head has its repair\. CI passed on this head: /, "a lead that moved it first");
  play(["$ sage finding close T1 F-T1-2"], p);
  assert.match(wait(), /^CI passed on this head: start the reviews and QA on it\./);
});

const pluginText = (file) => readFileSync(at(`../plugins/${file}`), "utf8");
test("T1667 F-T1667-2: while CI runs, the lead of each plugin waits again, and the chief has a step for a task at repairing", () => {
  for (const lead of [TEXT, pluginText("sage-codex/skills/sage/references/lead-steps.md")]) {
    assert.match(lead, /After `CI runs`, run (?:the wait|it) again, until your brief's stop time\. After another answer, or at the stop time, (?:end|report) blocked, with `Left: the checks`\./);
    assert.doesNotMatch(lead, /After any other answer, leave the task at repairing/);
  }
  assert.match(BLOCKED_STEP, /^- They still run: at repairing, start the fresh lead, which goes on with the wait\./m);
  assert.match(pluginText("sage-codex/skills/sage/references/roles.md"), /When a check still runs and the task is at repairing, start a fresh lead, which goes on with the wait\./);
});

test("T1667 F-T1667-4: no text moves a repair to reviewing before CI passed on its commit", () => {
  for (const plugin of ["sage", "sage-codex"]) {
    assert.match(pluginText(`${plugin}/core/references/cycles-and-merges.md`), /After a round, the task moves to reviewing once CI passed on the repair's commit/);
    assert.match(pluginText(`${plugin}/core/roles/chief-of-staff.md`), /Once the repair passes CI, move the task to reviewing/);
  }
});

test("T1667 F-T1667-8: the chief's page of each plugin names the state after a second CI failure in a round, and its next step", () => {
  for (const chief of [BLOCKED_STEP, pluginText("sage-codex/skills/sage/references/roles.md")]) {
    assert.match(chief, /A second CI failure in the round leaves the task at replan, or at held when the rounds are spent: start no lead there\. At replan, attack the premise, then move the task to briefed with a new brief\./);
  }
});

test("T1663: after a lead that ended blocked at repairing while CI ran, and then a CI failure, the chief records nothing, and the fresh lead's failure joins the round", () => {
  const p = project({ env: { SAGE_WAIT_MS: "4000" } });
  play([...REPAIRED(), "< lead-T1 blocked: none", "! sage run done R1 --status blocked --tokens 1"], p);
  assert.match(BLOCKED_STEP, /^- They failed: when the task is at repairing, record nothing, and start the fresh lead,/m);
  p.checks("fail");
  assert.match(play([...NEXT_LEAD("R7"), "$ wait T1 --ci", "→ CI fail", ...CI_FAILED("F-T1-2")], p).printed, /the CI failure F-T1-2 joined round 1/);
});

test("T1663: the CI repair page's example of a failure on a repair's commit runs from round 1 to the cycle that confirms the finding", () => {
  const p = project({ origin: "https://github.com/o/r.git" });
  play(REPAIRED(), p);
  p.checks("fail", "pass");
  assert.match(p.run("wait", ["T1", "--ci"]).stdout, /At repairing, the failure joins the round that runs\./, "the wait sends the lead to the page");
  p.checks("fail", "pass");
  const { sage } = play([...block("A failure on a repair's commit", CI_REPAIR), "$ sage run add T1 --role code-reviewer", "→ R8 running · code-reviewer on T1", "$ sage run add T1 --role qa", "→ R9 running · qa on T1", "> R8 sage:code-reviewer", "> R9 sage:qa",
    "< R8 CLEAN: none\n- F-T1-1 fixed", "< R9 PASS: none", "$ gh pr checks 12", "→ build pass", "$ sage task T1 set state=verifying"], p);
  assert.deepEqual(sage, [], "no step of the chief");
  assert.equal(p.leads, 1, "and no fresh lead");
  assert.match(p.chief("task", "T1"), /^T1 verifying .* round 1 /);
});

test("T1601: a lead stays in the background, also when the chief's start leaves out run_in_background: its agent file says so", () => {
  assert.match(TEXT.split("\n---\n", 1)[0], /^background: true$/m);
});
