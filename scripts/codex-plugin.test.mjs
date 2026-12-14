import "./test-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { z } from "zod";
import { ROOT } from "./build.mjs";
import { capacityEstimate, sessionStatus } from "../plugins/sage-codex/hooks/session-start-hook.mjs";
import { modeDirectory, answer } from "../plugins/sage-codex/hooks/sage-codex-hook.mjs";
import { readMode, gate } from "../plugins/sage-codex/hooks/gate-hook.mjs";
import { tool } from "../plugins/sage-codex/skills/sage/sage.mjs";

const json = (path) => JSON.parse(readFileSync(join(ROOT, path), "utf8"));
const inside = (root) => z.string().startsWith("./").refine((path) => !relative(root, resolve(root, path)).startsWith(".."), "path leaves its root");

const marketplace = z.object({
  name: z.string().min(1),
  interface: z.object({ displayName: z.string().min(1) }),
  plugins: z.array(z.object({
    name: z.string().min(1),
    source: z.object({ source: z.literal("git-subdir"), url: z.string().url(), path: inside(ROOT), ref: z.string().min(1) }).strict(),
    policy: z.object({ installation: z.enum(["AVAILABLE", "INSTALLED_BY_DEFAULT", "NOT_AVAILABLE"]), authentication: z.enum(["ON_INSTALL", "ON_USE"]) }),
    category: z.string().min(1),
  }).strict()).min(1),
}).strict();

const manifest = (root) => z.object({
  name: z.string().regex(/^(?!.*(?:--|\.\.))[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/).max(64),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  description: z.string().min(1),
  author: z.object({ name: z.string(), email: z.string().optional(), url: z.string().optional() }).strict(),
  license: z.string(),
  repository: z.string().url(),
  interface: z.object({
    displayName: z.string().min(1),
    shortDescription: z.string().min(1),
    developerName: z.string().min(1),
    category: z.string().min(1),
    websiteURL: z.string().url(),
  }).strict(),
}).strict();

const PLUGIN = join(ROOT, "plugins/sage-codex");

test("the sage marketplace and the Codex manifest match the documented formats", () => {
  const market = marketplace.parse(json(".agents/plugins/marketplace.json"));
  assert.equal(`${market.plugins[0].name}@${market.name}`, "sage@sage");
  assert.equal(market.plugins[0].source.path, "./plugins/sage-codex");
  assert.equal(existsSync(join(ROOT, market.plugins[0].source.path, ".codex-plugin/plugin.json")), true, "the path is the built Codex plugin of this repository");
  const parsed = manifest(PLUGIN).parse(json("plugins/sage-codex/.codex-plugin/plugin.json"));
  assert.equal(parsed.name, market.plugins[0].name);
  assert.equal(manifest(PLUGIN).safeParse({ ...parsed, hooks: "./hooks/hooks.json" }).success, false);
  assert.equal(manifest(PLUGIN).safeParse({ ...parsed, agents: "./agents" }).success, false);
  assert.equal(marketplace.safeParse({ ...market, plugins: [{ ...market.plugins[0], policy: { installation: "AVAILABLE" } }] }).success, false);
});

function installed(t, { trust = [], cliVersion, threads = "[agents]\nmax_concurrent_threads_per_session = 10\n", more = {} } = {}) {
  const home = mkdtempSync(join(tmpdir(), "sage-codex-home-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const root = join(home, "plugins/cache/sage/sage/0.1.0");
  mkdirSync(root, { recursive: true });
  cpSync(PLUGIN, root, { recursive: true });
  writeFileSync(join(home, "config.toml"), `${threads}[plugins."sage@sage"]\nenabled = true\n` +
    trust.map((key) => `\n[hooks.state."${join(home, "hooks.json")}:${key}"]\ntrusted_hash = "sha256:00"\n`).join(""));
  const transcript = join(home, "rollout.jsonl");
  if (cliVersion) writeFileSync(transcript, JSON.stringify({ type: "session_meta", payload: { cli_version: cliVersion } }) + "\n");
  const { SAGE_HOME, ...inherited } = process.env;
  const env = { ...inherited, HOME: home, CODEX_HOME: home, ...more };
  const install = spawnSync(process.execPath, [join(root, "skills/sage/sage.mjs"), "hooks", "install"], { encoding: "utf8", env });
  assert.equal(install.status, 0, install.stderr);
  const run = (input) => {
    const r = spawnSync(process.execPath, [join(home, "sage-hooks/launch.mjs"), input.hook_event_name], { input: JSON.stringify({ session_id: "s1", cwd: home, transcript_path: transcript, ...input }), encoding: "utf8", env });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout) : "";
  };
  return { run, home, env };
}
const { stateKey } = await import(new URL("../plugins/sage-codex/hooks/hook-state.mjs", import.meta.url));

const output = (status, warning) => ({ ...(warning ? { systemMessage: warning } : {}), hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: `${status}\nAutopilot is off at each start of a session. To turn it on, the user sends "autopilot on" alone, while sage mode is on.${warning ? `\n${warning}` : ""}` } });
const ALL = ["session_start:0:0", "user_prompt_submit:0:0", "pre_tool_use:0:0", "permission_request:0:0", "post_tool_use:0:0", "subagent_start:0:0", "subagent_stop:0:0", "stop:0:0"];
const START = "To start sage mode, the user sends this message alone: sage mode";
const RESET = /could not turn autopilot off in the saved mode of this session\. Autopilot still merges nothing until the owner sends "autopilot on" again in this session\./;

test("T677 lifecycle: startup and resume turn autopilot off in the mode file; a failed reset says that merges still wait", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "sage-t115-reset-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = { HOME: home, CODEX_HOME: home, SAGE_HOME: join(home, "mode-root") };
  const dir = modeDirectory(env);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const input = { hook_event_name: "SessionStart", source: "resume", session_id: "synthetic-t115-root" };
  const file = join(dir, `${stateKey(input)}.json`);
  const options = { pluginRoot: join(ROOT, "plugins/sage-codex"), codexHome: home, env };
  const before = { sage: true, autopilot: true, given: true, off: "legacy" };
  const put = () => writeFileSync(file, JSON.stringify(before), { mode: 0o600 });
  const refusal = async () => {
    for (const extra of [{}, { agent_id: "child" }]) {
      const result = await gate({ ...input, ...extra, hook_event_name: "PreToolUse", tool_name: "Bash", cwd: home,
        tool_input: { command: `gh pr merge 41 --squash --delete-branch --match-head-commit ${"a".repeat(40)}` } }, { env });
      assert.equal(result.hookSpecificOutput.permissionDecision, "deny");
      assert.match(result.hookSpecificOutput.permissionDecisionReason, /^sage: in Codex, only sage's merge command merges/);
    }
  };
  for (const source of ["startup", "resume", "compact", "fork"]) {
    put();
    assert.deepEqual(readMode({ session: input.session_id }, env), { sage: true, autopilot: true }, source);
    await refusal();
    const result = sessionStatus({ ...input, source }, options);
    assert.match(result.hookSpecificOutput.additionalContext, /Autopilot is off at each start of a session\./);
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { ...before, autopilot: !["startup", "resume"].includes(source) });
    await refusal();
  }
  put();
  assert.throws(() => sessionStatus(input, { ...options, pluginRoot: join(home, "missing") }));
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { ...before, autopilot: false }, "reset precedes status metadata reads");
  put();
  chmodSync(dir, 0o500);
  try {
    assert.match(sessionStatus(input, options).systemMessage, RESET);
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), before, "failed reset does not claim to save");
    const failure = answer({ ...input, hook_event_name: "UserPromptSubmit", prompt: "autopilot off" }, env);
    assert.match(failure.systemMessage, /could not read or save/);
    assert.equal(failure.decision, undefined);
    await refusal();
  } finally { chmodSync(dir, 0o700); }
  for (const data of ["{", "null", '{"sage":true,"autopilot":"on"}']) {
    writeFileSync(file, data);
    assert.match(sessionStatus(input, options).systemMessage, RESET);
    assert.equal(readFileSync(file, "utf8"), data);
    assert.deepEqual(readMode({ session: input.session_id }, env), { sage: false, autopilot: false });
  }
});

test("the SessionStart hook gives a trusted install no warning for a newer Codex either (R1665-3, T1454)", (t) => {
  const { run } = installed(t, { trust: ALL, cliVersion: "0.164.0" });
  for (const source of ["startup", "resume", "clear"]) {
    assert.deepEqual(run({ hook_event_name: "SessionStart", source }), output(`sage 0.1.0 is installed. Codex 0.164.0. sage hooks: 8 of 8 are trusted (by their trust records; Codex checks each hash).\n${START}`), source);
  }
  for (const version of ["0.167.0", "0.167.0-alpha.3.2", "0.177.1", "0.178.0-alpha.1"]) {
    assert.deepEqual(installed(t, { trust: ALL, cliVersion: version }).run({ hook_event_name: "SessionStart", source: "startup" }), output(`sage 0.1.0 is installed. Codex ${version}. sage hooks: 8 of 8 are trusted (by their trust records; Codex checks each hash).\n${START}`), version);
  }
});

test("the SessionStart hook still warns about missing trust and a Codex that cannot merge", (t) => {
  const { run } = installed(t, { trust: ["session_start:0:0"], cliVersion: "0.168.0" });
  assert.deepEqual(run({ hook_event_name: "SessionStart", source: "resume" }), output(`sage 0.1.0 is installed. Codex 0.168.0. sage hooks: 1 of 8 are trusted (by their trust records; Codex checks each hash).\n${START}`,
    "sage: 7 of the 8 sage hooks are not trusted or turned off, so they do not run. To trust them or turn them on, type /hooks in the Codex CLI."));
  const old = installed(t, { trust: ALL, cliVersion: "0.163.0" }).run({ hook_event_name: "SessionStart", source: "startup" });
  assert.match(old.systemMessage, /Autopilot merges only in Codex 0\.164 and later/);
  assert.doesNotMatch(JSON.stringify(old), /not tested/);
});

test("on resume of a session over Node's string limit, the SessionStart hook still reads the Codex version (F-T473-1)", (t) => {
  const { run, home } = installed(t, { trust: ALL, cliVersion: "0.164.0" });
  truncateSync(join(home, "rollout.jsonl"), 600 * 2 ** 20);
  assert.deepEqual(run({ hook_event_name: "SessionStart", source: "resume" }), output(`sage 0.1.0 is installed. Codex 0.164.0. sage hooks: 8 of 8 are trusted (by their trust records; Codex checks each hash).\n${START}`));
});

test("T952, T1454: the SessionStart hook estimates capacity from config and names the setting to change", (t) => {
  const warning = (threads, files = {}, folder = "") => {
    const { run, home } = installed(t, { trust: ALL, cliVersion: "0.164.0", threads });
    for (const [path, text] of Object.entries(typeof files === "function" ? files(basename(home).toLowerCase().replace(/[^a-z0-9]+/g, "-")) : files)) { mkdirSync(join(home, path, ".."), { recursive: true }); writeFileSync(join(home, path), text); }
    return [run({ hook_event_name: "SessionStart", source: "startup", cwd: join(home, folder) }).systemMessage, join(home, "config.toml"), home];
  };
  const [none, , folder] = warning("");
  assert.equal(none.split("\n").length, 1, none);
  assert.match(none, /Codex config estimate: 3 agents .*default of 4 threads.*project cap is 10/);
  assert.doesNotMatch(none, /runs at most|in this session|fails to start/);
  assert.ok(none.includes(`set max_concurrent_threads_per_session = 10 under [agents] in ${join(folder, ".codex/config.toml")}, then start a new session.`), none);
  assert.match(none, /If you reach the thread limit/);
  for (const threads of ["[agents]\nmax_concurrent_threads_per_session = 6\n", "[agents]\nmax_threads = 6 # an alias\n", "agents.max_concurrent_threads_per_session = 6\n", "agents = { max_concurrent_threads_per_session = 6 }\n"]) {
    assert.match(warning(threads)[0], /config estimate: 6 agents .*project cap is 10.* set max_concurrent_threads_per_session = 10 under \[agents\] in /, threads);
  }
  for (const threads of ["[agents]\nmax_concurrent_threads_per_session = 20\n[features.multi_agent_v2]\nenabled = true\nmax_concurrent_threads_per_session = 10\n", "[agents]\nmax_concurrent_threads_per_session = 20\n[features]\nmulti_agent_v2 = { enabled = true, max_concurrent_threads_per_session = 10 }\n",
    "agents = { max_concurrent_threads_per_session = 20 }\nfeatures = { multi_agent_v2 = { enabled = true, max_concurrent_threads_per_session = 10 } }\n"]) {
    assert.match(warning(threads)[0], /config estimate: 9 agents .*counts the chief's own thread.*project cap is 10.* set max_concurrent_threads_per_session = 11 under \[features\.multi_agent_v2\] in /, threads);
  }
  for (const threads of ["[agents]\nmax_concurrent_threads_per_session = 10\n", "[agents]\nmax_concurrent_threads_per_session = 2\n[features.multi_agent_v2]\nenabled = true\nmax_concurrent_threads_per_session = 11\n", "[features]\nmulti_agent_v2 = true\n[agents]\nmax_concurrent_threads_per_session = 12\n"]) {
    assert.equal(warning(threads)[0], undefined, threads);
  }
  assert.equal(warning("", { "sage/config.json": JSON.stringify({ max_agents: 3 }) })[0], undefined, "3 agents fit in Codex's default");
  const project = (name) => ({ "sage/config.json": JSON.stringify({ max_agents: 3, [`cap.${name}`]: 5 }) });
  assert.match(warning("[agents]\nmax_concurrent_threads_per_session = 4\n", project)[0] ?? "", /config estimate: 4 agents .* project cap is 5/);

  for (const value of ["1_0", "+10", "+1_0"]) assert.equal(warning(`[agents]\nmax_concurrent_threads_per_session = ${value}\n`)[0], undefined, value);
  for (const value of ["1__0", "10_", "_10", "0_6"]) assert.match(warning(`[agents]\nmax_concurrent_threads_per_session = ${value}\n`)[0] ?? "", /config estimate: 3 agents /, `${value} is not a TOML integer`);

  for (const off of ["enabled = false\n", ""]) {
    assert.match(warning(`[features.multi_agent_v2]\n${off}max_concurrent_threads_per_session = 11\n`)[0] ?? "", /config estimate: 6 agents .*multi-agent v1.* set max_concurrent_threads_per_session = 10 under \[agents\] in /, off);
    assert.equal(warning(`[features.multi_agent_v2]\n${off}max_concurrent_threads_per_session = 11\n[agents]\nmax_concurrent_threads_per_session = 10\n`)[0], undefined, `${off}: both limits hold 10 agents`);
    assert.match(warning(`[agents]\nmax_concurrent_threads_per_session = 20\n[features.multi_agent_v2]\n${off}max_concurrent_threads_per_session = 5\n`)[0] ?? "", /config estimate: 4 agents .*features\.multi_agent_v2\.max_concurrent_threads_per_session = 5/, `${off}: the v2 limit still counts when it is the lower`);
  }
  for (const on of ["[features.multi_agent_v2]\nenabled = true\nmax_concurrent_threads_per_session = 11\n", "[features]\nmulti_agent_v2 = { enabled = true, max_concurrent_threads_per_session = 11 }\n"]) assert.equal(warning(on)[0], undefined, on);
});

test("T1056: the thread warning reads the agent limit of a shared project from its logbook, not from the Codex root", (t) => {
  const { run, home, env } = installed(t, { trust: ALL, cliVersion: "0.164.0", threads: "[agents]\nmax_concurrent_threads_per_session = 6\n", more: { SAGE_TEST_PIDS: "{}" } });
  const repo = join(home, "repo");
  mkdirSync(repo);
  for (const args of [["init", "-q", "-b", "main"], ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "first"]]) spawnSync("git", args, { cwd: repo, env });
  const sage = (...args) => tool.sage([...args, "--project", repo, ...tool.actorOptions(repo, args, { native: "test-chief" }, env)], env);
  sage("config", "max_agents=3");
  sage("link", "--separate");
  const warning = () => run({ hook_event_name: "SessionStart", source: "startup", cwd: repo }).systemMessage;
  assert.equal(warning(), undefined, "3 agents fit in 6");
  writeFileSync(join(tool.storeDir(repo, env), "config.json"), JSON.stringify({ max_agents: 8, max_leads: 5 }));
  assert.match(warning() ?? "", /config estimate: 6 agents .* project cap is 8/);
});

test("T1468: Codex normalises aliases in each layer before merging and shows estimates conditional on project trust", (t) => {
  const warning = (threads, files, folder = "") => {
    const { run, home } = installed(t, { trust: ALL, cliVersion: "0.164.0", threads });
    for (const [path, text] of Object.entries(files)) { mkdirSync(join(home, path, ".."), { recursive: true }); writeFileSync(join(home, path), text); }
    return { said: run({ hook_event_name: "SessionStart", source: "startup", cwd: join(home, folder) }).systemMessage, home };
  };
  const TEN = "[agents]\nmax_concurrent_threads_per_session = 10\n", FOUR = "[agents]\nmax_concurrent_threads_per_session = 4\n";
  const alias = warning(TEN, { ".codex/config.toml": "[agents]\nmax_threads = 6\n" });
  assert.match(alias.said ?? "", /config estimate: 6 agents .*if trusted.*10 agents/i);
  assert.equal(warning(TEN, { ".codex/config.toml": TEN + "max_threads = 4\n" }).said, undefined);
  const lower = warning(TEN, { ".codex/config.toml": FOUR });
  assert.match(lower.said ?? "", /config estimate: 4 agents .* under \[agents\] in /);
  assert.ok(lower.said.includes(`in ${join(lower.home, ".codex/config.toml")}, then`), lower.said);
  assert.match(lower.said, /Overrides, profiles and managed settings/, "the warning says what it does not see");
  assert.match(warning(TEN, { "repo/.git/HEAD": "ref: refs/heads/main\n", "repo/.codex/config.toml": FOUR }, "repo/src").said ?? "", /config estimate: 4 agents /, "the project root's file");
  assert.match(warning(TEN, { "repo/.git/HEAD": "ref: refs/heads/main\n", "repo/.codex/config.toml": TEN, "repo/src/.codex/config.toml": FOUR }, "repo/src").said ?? "", /config estimate: 4 agents /, "a nearer file wins");
  assert.equal(warning(TEN, { "repo/.git/HEAD": "ref: refs/heads/main\n", ".codex/config.toml": FOUR }, "repo/src").said, undefined, "a .codex folder above the project root is not the project's");
  const raise = warning(FOUR, { ".codex/config.toml": TEN });
  assert.match(raise.said ?? "", /config estimate: 10 agents .*if trusted.*4 agents/i);
  assert.ok(!raise.said.includes(`in ${join(raise.home, "config.toml")}, then`), raise.said);
});

test("T1468: when the mode is uncertain, each low limit gets the action for its own mode", t => {
  const home = mkdtempSync(join(tmpdir(), "sage-capacity-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cwd = join(home, "project"), file = join(cwd, ".codex/config.toml");
  mkdirSync(join(cwd, ".codex"), { recursive: true });
  for (const [agents, threads, cap] of [[4, 7, 12], [2, 5, 20], [6, 5, 12], [4, 5, 12], [12, 7, 12], [4, 13, 12]]) {
    writeFileSync(join(home, "config.toml"), `[agents]\nmax_threads = ${agents}\n`);
    writeFileSync(file, `[features.multi_agent_v2]\nmax_concurrent_threads_per_session = ${threads}\n`);
    const said = capacityEstimate(cwd, home, cap, true);
    assert.ok(said.includes(`estimate: ${Math.min(agents, threads - 1)} agents`), said);
    assert.equal(said.includes(`set max_concurrent_threads_per_session = ${cap} under [agents] in ${file}`), agents < cap, said);
    assert.equal(said.includes(`set max_concurrent_threads_per_session = ${cap + 1} under [features.multi_agent_v2] in ${file}`), threads <= cap, said);
    if (agents < cap && threads <= cap) {
      assert.match(said, /v1[^.]*set [^[]*\[agents\]/);
      assert.match(said, /v2\/v3[^.]*set [^[]*\[features\.multi_agent_v2\]/);
    }
  }
});

for (const kind of ["file", "hard link", "dangling", "folder", "ancestor", "user alias"]) {
  test(`T1468: give no edit path through a link (${kind})`, t => {
    const home = mkdtempSync(join(tmpdir(), "sage-link-"));
    t.after(() => rmSync(home, { recursive: true, force: true }));
    const cwd = join(home, "project"), folder = join(cwd, ".codex"), file = join(folder, "config.toml");
    const outside = join(home, "outside"), user = join(outside, "config.toml");
    mkdirSync(outside);
    writeFileSync(user, "[agents]\nmax_threads = 4\n");
    if (kind === "ancestor") symlinkSync(outside, cwd);
    else mkdirSync(cwd);
    if (kind === "folder") symlinkSync(outside, folder);
    else mkdirSync(folder);
    if (kind === "file") symlinkSync(user, file);
    if (kind === "hard link") linkSync(user, file);
    if (kind === "dangling") symlinkSync(join(outside, "missing"), file);
    if (kind === "user alias") {
      writeFileSync(file, "[agents]\nmax_threads = 4\n");
      symlinkSync(file, join(home, "config.toml"));
    }
    const said = capacityEstimate(cwd, kind === "user alias" ? home : outside, 12);
    assert.match(said, /project cap is 12/);
    assert.doesNotMatch(said, /set max_concurrent_threads_per_session|config\.toml/);
    assert.match(said, /[Cc]heck .*new session/);
    assert.equal(readFileSync(user, "utf8"), "[agents]\nmax_threads = 4\n");
  });
}

test("T1468: the user settings folder is shared even when its name differs in case", t => {
  const cwd = mkdtempSync(join(tmpdir(), "sage-case-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const home = join(cwd, ".CODEX");
  mkdirSync(home);
  if (!existsSync(join(cwd, ".codex"))) return t.skip("case-sensitive volume");
  for (const create of [false, true]) {
    if (create) writeFileSync(join(home, "config.toml"), "[agents]\nmax_threads = 4\n");
    const said = capacityEstimate(cwd, home, 12);
    assert.match(said, /project cap is 12/);
    assert.doesNotMatch(said, /set max_concurrent_threads_per_session|config\.toml/);
  }
});

test("the SessionStart hook says when it cannot read the Codex version, and ignores other events", (t) => {
  const { run } = installed(t, { trust: ALL });
  assert.deepEqual(run({ hook_event_name: "SessionStart", source: "startup" }), output(`sage 0.1.0 is installed. Codex version unknown. sage hooks: 8 of 8 are trusted (by their trust records; Codex checks each hash).\n${START}`,
    "sage: the hook could not read the Codex version, so some sage rules may not run. Autopilot merges in Codex 0.164 and later."));
  assert.equal(run({ hook_event_name: "UserPromptSubmit", prompt: "hello" }), "");
});

test("on resume with sage mode on, the status says that sage mode is on, not how to start it (R1663-3)", (t) => {
  const { run, home } = installed(t, { trust: ALL, cliVersion: "0.164.0" });
  const folder = join(home, "sage/.hooks/codex");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  writeFileSync(join(folder, `${stateKey({ session_id: "s1" })}.json`), JSON.stringify({ sage: true, autopilot: false, given: true }), { mode: 0o600 });
  assert.deepEqual(run({ hook_event_name: "SessionStart", source: "resume" }), output("sage 0.1.0 is installed. Codex 0.164.0. sage hooks: 8 of 8 are trusted (by their trust records; Codex checks each hash).\nsage mode is on in this session."));
  writeFileSync(join(folder, `${stateKey({ session_id: "s1" })}.json`), JSON.stringify({ sage: false, autopilot: false }), { mode: 0o600 });
  assert.deepEqual(run({ hook_event_name: "SessionStart", source: "resume" }), output(`sage 0.1.0 is installed. Codex 0.164.0. sage hooks: 8 of 8 are trusted (by their trust records; Codex checks each hash).\n${START}`));
});

test("the Codex guide shows the warnings that SessionStart gives for missing trust and an older Codex", (t) => {
  const guide = readFileSync(join(ROOT, "docs/guide/codex.md"), "utf8");
  for (const options of [{ trust: ALL.slice(0, 5), cliVersion: "0.168.0" }, { trust: ALL, cliVersion: "0.163.0" }]) {
    const { systemMessage } = installed(t, options).run({ hook_event_name: "SessionStart", source: "startup" });
    assert.ok(systemMessage && guide.includes(systemMessage), systemMessage);
  }
  assert.doesNotMatch(guide, /sage was not tested with Codex|outside the tested range/);
});

test("the Codex guide carries the owner's lines for install, trust, removal, the tools and the push limit (R1670, R1671-1, R1671-3, R1665-8)", () => {
  const guide = readFileSync(join(ROOT, "docs/guide/codex.md"), "utf8").replace(/\s+/g, " ");
  for (const line of [
    "To get it, run `npm install -g @openai/codex@0.164.0`.",
    "one tool for each command of the state tool that the chief uses.",
    "A reviewer's commit through these forms can also be pushed to the task's branch. Read the branch's commits before a merge, or keep autopilot off for such a task.",
    "when no sage hook is trusted, no sage hook runs, so you see no sage line at all, also no warning. If sage mode does not start, type `/hooks` in the Codex CLI",
    "Codex keeps the trust records of the sage hooks in your Codex config",
    "An update needs no new trust. Codex trusts each sage entry of your hooks file by its text and its place, not by sage's files",
    "It removes the 8 sage entries from your hooks file and the `~/.codex/sage-hooks` folder. Your own hooks stay.",
    "Codex 0.164.0 runs no hook for text that an agent types into a shell that still runs (`write_stdin`, for example after `zsh -i`). That text passes every sage rule",
  ]) assert.ok(guide.includes(line), line);
  assert.doesNotMatch(guide, /the chief and the leads use/);
  for (const rule of ["| The chief and a lead record the logbook |", "| A role agent starts no agents |", "| No agent runs Codex from the shell |"]) assert.ok(guide.includes(rule), `R1670-8: ${rule}`);
});

test("T470: the Codex guide and the README carry the owner's copy before the pilot", () => {
  const flat = (path) => readFileSync(join(ROOT, path), "utf8").replace(/\s+/g, " ");
  const texts = { guide: flat("docs/guide/codex.md"), readme: flat("README.md") };
  const lines = {
    guide: [
      "Codex 0.164.0 runs no hook for text that an agent types into a shell that still runs (`write_stdin`, for example after `zsh -i`). That text passes every sage rule, also a push or a merge. Autopilot off does not stop such a merge.",
      "- In workspace-write, the sandbox keeps this text off the network and keeps the logbook and the sessions folder closed. Keep network access off for the session (`[sandbox_workspace_write] network_access = false`, the default). When Codex asks to run an interactive shell (for example `zsh -i`) outside the sandbox, refuse.",
      "- `gh`, logged in (`gh auth login`), and a GitHub remote for the project. sage uses them for pull requests and the merge check; without them, work stops at a verified branch.",
      "Codex's review thread runs in the chief's session and has no agent id, but its record names a review source |",
      "If an agent says that the hook could not read Codex's record of its thread, start a new session in the project folder. If it happens again, report it with your Codex version.",
      "4. Send the on phrase alone (see [Turn on sage mode](#turn-on-sage-mode)). When all is well, you see no sage line",
      "You can send an on phrase also while Codex works: type it and press Enter, with no Esc first.",
      "An off phrase works at any time",
      "| Press Esc | The merge stops at once, unless its call to GitHub has started: that merge completes. Autopilot stays on: to stop later merges, send the off phrase. |",
      "| Send `autopilot off` with Enter while Codex works | No merge starts from Codex's next step on.",
      "| Queue `autopilot off` with Tab | It waits until the turn ends.",
      "The off phrase always counts, and nothing blocks it",
      "To update, run `codex plugin marketplace upgrade sage`, then `codex plugin add sage@sage` again. You get the newest version on `stable`.",
      "The Codex logbook in `~/.codex/sage` stays; delete that folder yourself to remove it.",
      "- Under full access (`danger-full-access`), sage mode gives no guarantee",
    ],
    readme: [
      "**sage-stack is a multi-agent development stack for Claude Code and Codex",
      "in Codex (the CLI and the desktop app), sage mode, autopilot, the shared logbook and the board phrases work through the sage plugin ([sage in Codex](docs/guide/codex.md))",
      "You also need Node.js 20.19 or later (or 22.12 or later on Node 22), `gh` logged in, and a GitHub remote for the project (see [What you need](docs/guide/codex.md#what-you-need)).",
    ],
  };
  const missing = Object.entries(lines).flatMap(([name, list]) => list.filter((line) => !texts[name].includes(line)).map((line) => `${name}: ${line}`));
  assert.deepEqual(missing, []);
  const wrong = {
    "guide: autopilot off as a mitigation of write_stdin": /network access off for role agents, or keep autopilot off/.test(texts.guide),
    "guide: step 4 says any message": /4\. Send a message\./.test(texts.guide),
    "README: a Claude Code plugin only": /sage is a Claude Code plugin for developers/.test(texts.readme),
  };
  assert.deepEqual(Object.entries(wrong).filter(([, found]) => found).map(([name]) => name), []);
});
