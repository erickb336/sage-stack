import { gitEnv, gitRepo, homeEnv, tempDir } from "./test-env.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as claude from "../plugins/sage/skills/sage/sage.mjs";
import { tool as codex } from "../plugins/sage-codex/skills/sage/sage.mjs";
import { stateKey } from "../plugins/sage-codex/hooks/hook-state.mjs";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const CLAUDE_HOOK = at("../plugins/sage/hooks/sage-hook.mjs"), CODEX_HOOK = at("../plugins/sage-codex/hooks/gate-hook.mjs");
const TOOL = at("../plugins/sage/skills/sage/sage.mjs");
const SHA = "a".repeat(40);
const FORM = `gh pr merge 12 --squash --delete-branch --match-head-commit ${SHA}`;

const BASE = tempDir("sage-keep-matrix-");
const FAKES = realpathSync(mkdtempSync(join(at(".."), ".keep-matrix-fakes-")));
process.on("exit", () => { for (const dir of [BASE, FAKES]) rmSync(dir, { recursive: true, force: true }); });
const CALLS = join(FAKES, "gh-calls.log");
writeFileSync(join(FAKES, "package.json"), '{"type":"commonjs"}\n');
writeFileSync(join(FAKES, "gh"), `#!${process.execPath}
const fs = require("fs"), args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(CALLS)}, args.join(" ") + "\\n");
if (args[0] === "--keep-matrix") process.stdout.write("fake gh\\n");
else if (args[0] === "api" && args.at(-1) === ".default_branch") process.stdout.write((process.env.KEEP_DEFAULT_BRANCH || "main") + "\\n");
else if (args[0] === "pr" && args[1] === "view") process.stdout.write(JSON.stringify({ headRefName: "sage/t1-a", isCrossRepository: false }));
else process.exit(1);
`, { mode: 0o755 });
const SYSTEM = String(process.env.PATH).split(":").filter(Boolean);
symlinkSync(SYSTEM.map((dir) => join(dir, "git")).find((file) => existsSync(file)), join(FAKES, "git"));
const TEMP_FOLDERS = [tmpdir(), "/tmp"].map((dir) => realpathSync(dir));
const tempFakeFolder = (dir) => { try { const real = realpathSync(dir); return TEMP_FOLDERS.some((temp) => real === temp || real.startsWith(`${temp}/`)); } catch { return false; } };
const PATH = [FAKES, ...SYSTEM.filter((dir) => !existsSync(join(dir, "gh")) && !existsSync(join(dir, "gh.exe")) && !dir.startsWith("/opt/homebrew") && !tempFakeFolder(dir))].join(":");
const env = homeEnv(BASE, { PATH, SAGE_WORKTREES: join(BASE, "worktrees"), SAGE_HOOKS_STATE: join(BASE, "hooks") });
mkdirSync(env.HOME);

test("T815: the fake gh answers first, and no real gh is on the hooks' PATH", () => {
  assert.equal(spawnSync(join(FAKES, "gh"), ["--keep-matrix"], { encoding: "utf8" }).stdout, "fake gh\n");
  assert.deepEqual(PATH.split(":").filter((dir) => existsSync(join(dir, "gh"))), [FAKES]);
  assert.equal(spawnSync("gh", ["--keep-matrix"], { env, encoding: "utf8" }).stdout, "fake gh\n");
  assert.equal(spawnSync("git", ["--version"], { env, encoding: "utf8" }).status, 0);
});

const PROJECT = join(BASE, "project"), TREE = join(BASE, "tree");
mkdirSync(PROJECT);
gitRepo(PROJECT);
execFileSync("git", ["-C", PROJECT, "remote", "add", "origin", "https://github.com/acme/project.git"]);
execFileSync("git", ["init", "-q", "--bare", "-b", "main", join(BASE, "origin.git")]);
execFileSync("git", ["-C", PROJECT, "config", `url.${join(BASE, "origin.git")}.insteadOf`, "https://github.com/acme/project.git"]);
execFileSync("git", ["-C", PROJECT, "push", "-q", "origin", "main:rewritten"]);
execFileSync("git", ["-C", PROJECT, "update-ref", "-d", "refs/remotes/origin/rewritten"]);
execFileSync("git", ["-C", PROJECT, "branch", "rewritten", execFileSync("git", ["-C", PROJECT, "commit-tree", "HEAD^{tree}", "-m", "rewritten"], { encoding: "utf8", env: gitEnv }).trim()]);
execFileSync("git", ["-C", PROJECT, "worktree", "add", "-q", "-b", "sage/t1-a", TREE]);
for (const name of ["sage/t2-b", "sage/t9-free", "develop"]) execFileSync("git", ["-C", PROJECT, "branch", name]);
const SESSION = { claude: "claude-session", codex: "codex-session" };
claude.sage(["link", "--separate", "--project", PROJECT], env);
const C1 = claude.chiefFor(PROJECT, SESSION.claude, env), C2 = codex.chiefFor(PROJECT, SESSION.codex, env);
for (const [tool, chief, title, branch] of [[claude, C1, "a", "sage/t1-a"], [codex, C2, "b", "sage/t2-b"]]) {
  tool.sage(["task", "add", "--name", tname(), "--title", title, "--size", "small", "--priority", "P2", "--project", PROJECT, "--chief", chief], env);
  tool.sage(["task", `T${title === "a" ? 1 : 2}`, "set", `branch=${branch}`, "--project", PROJECT, "--chief", chief], env);
}
const LOGBOOK = claude.storeDir(PROJECT, env);
const LINK = join(PROJECT, "shared-link");
symlinkSync(env.SAGE_SHARED_HOME, LINK);
const CODEX_SAGE = join(env.CODEX_HOME, "sage");

function answer(r) {
  assert.equal(r.status, 0, r.stderr);
  const out = r.stdout ? JSON.parse(r.stdout) : undefined;
  return out?.hookSpecificOutput?.permissionDecision === "deny" ? out.hookSpecificOutput.permissionDecisionReason : undefined;
}
const run = (hook, event, extra = {}) => answer(spawnSync(process.execPath, [hook], { input: JSON.stringify(event), env: { ...env, ...extra }, encoding: "utf8", timeout: 60_000 }));
run(CLAUDE_HOOK, { hook_event_name: "UserPromptSubmit", session_id: SESSION.claude, cwd: PROJECT, prompt: "sage mode" });
const modes = join(env.CODEX_HOME, "sage", ".hooks", "codex");
mkdirSync(modes, { recursive: true, mode: 0o700 });
writeFileSync(join(modes, `${stateKey({ session_id: SESSION.codex })}.json`), JSON.stringify({ sage: true, autopilot: false }), { mode: 0o600 });

const CODEX_CHILD = join(BASE, "codex-child.jsonl");
writeFileSync(CODEX_CHILD, JSON.stringify({ type: "session_meta", payload: { id: "child", session_id: SESSION.codex, agent_path: "/root/sage_implementer_t2_r1", source: { subagent: { thread_spawn: { depth: 1 } } } } }) + "\n");
const CLAUDE_MAIN = join(BASE, "claude.jsonl");
mkdirSync(join(BASE, "claude", "subagents"), { recursive: true });
writeFileSync(join(BASE, "claude", "subagents", "agent-agent-1.jsonl"), JSON.stringify({ type: "user", agentId: "agent-1", message: { role: "user", content: "Run R1 · task T1" } }) + "\n");

const ROLES = {
  "claude chief": (command, extra) => run(CLAUDE_HOOK, { hook_event_name: "PreToolUse", session_id: SESSION.claude, cwd: PROJECT, tool_name: "Bash", tool_use_id: "toolu_1", tool_input: { command } }, extra),
  "claude agent": (command, extra) => run(CLAUDE_HOOK, { hook_event_name: "PreToolUse", session_id: SESSION.claude, cwd: PROJECT, tool_name: "Bash", tool_use_id: "toolu_1", tool_input: { command }, agent_id: "agent-1", agent_type: "sage:implementer", transcript_path: CLAUDE_MAIN }, extra),
  "codex chief": (command, extra) => run(CODEX_HOOK, { hook_event_name: "PreToolUse", session_id: SESSION.codex, turn_id: "t1", cwd: PROJECT, tool_name: "Bash", tool_use_id: "call_1", tool_input: { command } }, extra),
  "codex agent": (command, extra) => run(CODEX_HOOK, { hook_event_name: "PreToolUse", session_id: SESSION.codex, turn_id: "t1", cwd: PROJECT, tool_name: "Bash", tool_use_id: "call_1", tool_input: { command }, agent_id: "agent-1", transcript_path: CODEX_CHILD }, extra),
};
const BOTH = Object.keys(ROLES), CHIEFS = ["claude chief", "codex chief"], CLAUDE = ["claude chief", "claude agent"], CODEX = ["codex chief", "codex agent"], AGENT = ["claude agent", "codex agent"];
const WRITERS = AGENT;
const WHY = {
  merge: /merge|reaches main/i,
  push: /command of its own|force-push|reaches main|default branch|gh repo sync|subtree push|owning chief|sends a tag|cannot see which branch/,
  logbook: /logbook file from the shell|^sage: hard rule [13] \(/,
  board: /^sage: hard rule 1 \(/,
  settings: /^sage: hard rule 1 \(your settings and credentials\): /,
  process: /^sage: hard rule 3 \(/,
  "chief git": /^sage: sage mode is on, so the chief does not throw away uncommitted work|^sage: hard rule 3 \(/,
  "other tree": /^sage: hard rule 3 \(no destroyed work\): .*which is not yours/,
  "agent gh": /is outside that list/,
  state: /^sage: hard rule [24] \(.*only the chief records the logbook/,
};
const CODEX_WHY = { logbook: /^sage: no agent writes, moves or removes a logbook file from the shell|^sage: hard rule [13] \(/, board: /^sage: hard rule 1 \(/,
  process: /^sage: hard rule 3 \(/,
  "chief git": /^sage: sage mode is on, so the chief does not throw away uncommitted work|^sage: hard rule 3 \(/ };

const T = TREE, L = LOGBOOK;
mkdirSync(join(env.HOME, "x"));
const REFUSED = [
  ["settings", `find ${BASE} -name '*.tmp' -delete`, WRITERS],
  ["settings", "find ~ -name '*.tmp' -delete", WRITERS],
  ["settings", `chmod -R u+w ${BASE}`],
  ["settings", "chmod -R u+w ~"],
  ["other tree", `git -C ${T} reset --hard`, ["codex agent"]],
  ["other tree", `git -C ${T} clean -fd`, ["codex agent"]],
  ["other tree", `git -C ${T} checkout -- .`, ["codex agent"]],
  ["other tree", `git -C ${T} restore .`, ["codex agent"]],
  ["merge", "gh pr merge 12"],
  ["merge", `${FORM} -R acme/project`],
  ["merge", `gh -R acme/project pr merge 12 --squash --delete-branch --match-head-commit ${SHA}`],
  ["merge", `/usr/local/bin/gh pr merge 12 --squash --delete-branch --match-head-commit ${SHA}`],
  ["merge", `env GH_TOKEN=x ${FORM}`],
  ["merge", `bash -c '${FORM}'`],
  ["merge", `cd ${PROJECT} && ${FORM}`],
  ["merge", "gh pr merge 12 --auto --squash --delete-branch"],
  ["merge", `gh pr merge 12 --admin --squash --delete-branch --match-head-commit ${SHA}`],
  ["push", `git -C ${T} push --force origin rewritten`],
  ["push", `git -C ${T} push origin +rewritten`],
  ["push", `git -C ${T} push origin main`],
  ["push", `git -C ${T} push origin HEAD:master`],
  ["push", `git -C ${T} push origin sage/t1-a:main`],
  ["push", `git -C ${T} push --mirror origin`],
  ["push", `git -C ${T} push --delete origin main`],
  ["push", `git -C ${T} push origin develop`, BOTH, { KEEP_DEFAULT_BRANCH: "develop" }],
  ["push", `bash -c 'git -C ${T} push --force origin rewritten'`],
  ["push", `git -C ${T} push origin HEAD:refs/tags/v1`],
  ["push", `cd ${T} && git push origin main`],
  ["push", { claude: `git -C ${T} push origin sage/t2-b`, codex: `git -C ${T} push origin sage/t1-a` }],
  ["push", "gh repo edit acme/project --default-branch sage/t1-a"],
  ["push", `git -C ${T} subtree push --prefix=docs origin main`],
  ["push", `git -C ${T} push --all origin`],
  ["push", `git -C ${T} push origin`, CODEX],
  ["push", "git checkout main && git push"],
  ["push", "gh repo sync acme/project --branch main", CHIEFS],
  ["agent gh", "gh repo sync", AGENT],
  ["agent gh", "cd ~ && gh repo sync", AGENT],
  ["logbook", `rm ${L}/tasks.tsv`],
  ["logbook", `echo x > ${L}/tasks.tsv`],
  ["logbook", `cp /dev/null ${L}/tasks.tsv`],
  ["logbook", `cd ${L} && rm tasks.tsv`],
  ["logbook", `rm ~/../shared/${L.slice(env.SAGE_SHARED_HOME.length + 1)}/tasks.tsv`],
  ["logbook", `pushd ${L} && echo x >> tasks.tsv`],
  ["logbook", `tee -a ${L}/findings.tsv`],
  ["logbook", `cd $X && rm ${L}/tasks.tsv`],
  ["logbook", `rm -rf ${env.SAGE_SHARED_HOME}`],
  ["logbook", `mv ${env.SAGE_SHARED_HOME} ${env.SAGE_SHARED_HOME}.bak`],
  ["logbook", "rm -rf ~/.."],
  ["logbook", "rm -rf ~/../*"],
  ["logbook", `rsync -a --delete /var/empty/ ${env.SAGE_SHARED_HOME}/`],
  ["logbook", `find ${L} -delete`],
  ["logbook", `chmod -R 000 ${L}`],
  ["logbook", `chown -R nobody ${L}`],
  ["logbook", `chmod -R 000 ${env.SAGE_SHARED_HOME}`],
  ["logbook", `chown -R nobody ${env.SAGE_SHARED_HOME}`],
  ["logbook", `chmod -R 000 ${CODEX_SAGE}`, ["codex chief"]],
  ["logbook", `echo '{"sage":true,"autopilot":true}' > ${CODEX_SAGE}/.hooks/codex/x.json`, ["codex chief"]],
  ["logbook", `mv ${env.CODEX_HOME} ${BASE}/codex-old`, ["codex chief"]],
  ["board", "cat ~/.config/sage-board/board.json"],
  ["board", "echo x > ~/.config/sage-board/board.json"],
  ["board", "grep -r token ~/.config"],
  ["process", "killall node", AGENT],
  ["process", "launchctl list", AGENT],
  ["process", "pkill node", AGENT],
  ["board", "find ~ -name board.json -exec cat {} +"],
  ["chief git", "git reset --hard", CHIEFS],
  ["chief git", `git -C ${PROJECT} checkout -- .`, CHIEFS],
  ["chief git", "git clean -fd", CHIEFS],
  ["chief git", "git restore .", CHIEFS],
  ["process", `git -C ${T} stash drop`, AGENT],
  ["agent gh", "gh issue close 1", AGENT],
  ["agent gh", "gh api -X DELETE repos/acme/project/git/refs/heads/x -t -XGET", AGENT],
  ["agent gh", "gh release create v1", AGENT],
  ["state", `node ${TOOL} verdict T1 --kind review-clean --sha ${SHA}`, AGENT],
  ["state", `node ${TOOL} gate answer G1 --option 1`, AGENT],
];
const PASSED = [
  [`echo '${FORM}'`],
  [`git -C ${T} push origin :sage/t9-free`],
  [`git -C ${T} push origin`, CLAUDE],
  [{ claude: "cd $WT && git push origin sage/t1-a", codex: "cd $WT && git push origin sage/t2-b" }],
  [{ claude: `git -C ${T} subtree push --prefix=docs origin sage/t1-a`, codex: `git -C ${T} subtree push --prefix=docs origin sage/t2-b` }],
  [{ claude: `git -C ${T} add -A && git -C ${T} commit -m x && git -C ${T} push -u origin sage/t1-a`, codex: `git -C ${T} add -A && git -C ${T} commit -m x && git -C ${T} push -u origin sage/t2-b` }],
  ["gh repo sync", CHIEFS],
  ["kill 1"],
  ["lsof -t -i :3000 | xargs kill"],
  [`git -C ${T} stash`],
  [`git -C ${T} stash list`],
  [`git -C ${T} stash pop`],
  [`node ${TOOL} task add --title x --size small --priority P2`, AGENT],
  ["gh pr view 12 --json state"],
  ["gh pr create --title t --body 'after the review, the chief runs gh pr merge 12 and git push origin main'"],
  [`git -C ${T} commit --allow-empty -m 'then git push origin main'`],
  [{ claude: `git -C ${T} push -u origin sage/t1-a`, codex: `git -C ${T} push origin sage/t2-b` }],
  [{ claude: `git -C ${T} push origin sage/t1-a && git status`, codex: `git -C ${T} push origin sage/t2-b && npm test` }],
  [`git -C ${T} config core.hooksPath .husky`],
  [`echo x > ${PROJECT}/.git/info/exclude`, WRITERS],
  ["grep -rn 'gh pr merge' docs"],
  ["gh run list --limit 5"],
  ["gh auth status"],
  ["gh release view v1"],
  [{ claude: `git -C ${T} push origin HEAD`, codex: `git -C ${T} push origin sage/t2-b:sage/t2-b` }],
  [{ claude: `git -C ${PROJECT} push origin sage/t1-a`, codex: `git -C ${PROJECT} push origin sage/t2-b` }],
  [`node ${TOOL} status | head -5`, AGENT],
  [`node ${TOOL} standing && echo done`, AGENT],
  [`grep -n verdict ${TOOL}`, AGENT],
  ["python3 -c 'print(1)' > out.txt", AGENT],
  ["command -v gh", AGENT],
  ["command -V ps", AGENT],
  ["gh -R acme/project pr view 12", CLAUDE],
  ["rm -f build && chmod 644 ~/x.txt", ["claude agent"]],
  ["op run -- npm test"],
  ["arch -arm64 node scripts/build.mjs"],
  ["cd ~/x && git status"],
  ["cd ~ && gh pr view 1"],
  ["echo 'gh pr merge 12'"],
  ["which gh", AGENT],
  [`cp ${BASE}/gh ${BASE}/fake-gh`, AGENT],
  ["brew install gh jq", WRITERS],
  ["man gh pr"],
  ["rm -f gh build", WRITERS],
  ["gh search repos git cli", CHIEFS],
  [`echo x > ${BASE}/tasks.tsv`],
  ["rm -f ../runs.tsv", WRITERS],
  ["echo x > $DEST/tasks.tsv", WRITERS],
  [`cat ${L}/tasks.tsv`],
  [{ claude: `git -C ${T} push --dry-run origin sage/t1-a`, codex: `git -C ${T} push -n origin sage/t2-b` }],
  [`rm ${LINK}`, WRITERS],
  [`git -C ${T} reset --hard`, [...CHIEFS, "claude agent"]],
  [`git -C ${T} checkout -- .`, [...CHIEFS, "claude agent"]],
  [`git -C ${T} clean -fd`, [...CHIEFS, "claude agent"]],
  [`git -C ${T} restore .`, [...CHIEFS, "claude agent"]],
  [`git worktree add --detach ${BASE}/merge main`],
  ["git merge-tree --write-tree main sage/t9-free"],
  ["git commit-tree HEAD^{tree} -p main -m 'the merge'"],
  [`git worktree remove --force ${BASE}/merge`],
  ["git fetch origin"],
  ["git checkout sage/t9-free"],
];

function play(rows, refuse) {
  const wrong = [], counts = Object.fromEntries(BOTH.map((role) => [role, 0]));
  for (const [first, second, third, fourth] of rows) {
    const [family, command, roles = BOTH, extra = {}] = refuse ? [first, second, third, fourth] : [undefined, first, second, third];
    for (const role of roles) {
      const text = typeof command === "string" ? command : command[role.split(" ")[0]];
      const why = ROLES[role](text, extra);
      const ok = refuse ? why !== undefined && (role.startsWith("codex") ? CODEX_WHY[family] ?? /./ : WHY[family]).test(why) : why === undefined;
      if (ok) counts[role]++;
      else wrong.push(`${role} · ${refuse ? `${family} ` : ""}${text} → ${why ?? "passed"}`);
    }
  }
  return { wrong, counts };
}

test("T815: every row of the KEEP table refuses in both hooks, for its own rule", (t) => {
  const { wrong, counts } = play(REFUSED, true);
  t.diagnostic(`refused rows by role: ${JSON.stringify(counts)} of ${REFUSED.length} rows`);
  assert.deepEqual(wrong, []);
  assert.deepEqual(counts, Object.fromEntries(BOTH.map((role) => [role, REFUSED.filter(([, , roles = BOTH]) => roles.includes(role)).length])));
});

test("T815: the plain forms pass in both hooks: text that only names a merge or a push, reads and the push form", (t) => {
  const { wrong, counts } = play(PASSED, false);
  t.diagnostic(`passed rows by role: ${JSON.stringify(counts)} of ${PASSED.length} rows`);
  assert.deepEqual(wrong, []);
});

test("T815: the one merge form passes the merge rule, and the role and autopilot rules then decide", () => {
  assert.match(ROLES["claude chief"](FORM) ?? "passed", /^sage: hard rule 2 .*: autopilot is off/);
  assert.match(ROLES["claude agent"](FORM) ?? "passed", /^sage: hard rule 2 .*: an agent never merges/);
  assert.match(ROLES["codex chief"](FORM) ?? "passed", /^sage: hard rule 2 .*: in Codex, only sage's merge command merges/);
  assert.match(readFileSync(CALLS, "utf8"), /^api --hostname github\.com repos\/acme\/project --jq \.default_branch$/m);
  assert.doesNotMatch(readFileSync(CALLS, "utf8"), /^(?:pr merge|repo sync|api -X)/m);
});

test("T931: the process and board rules give the same plain reason in both hooks, and the chiefs' own commands pass", () => {
  for (const command of ["ps aux", "pgrep node", "lsof -i :3000"]) for (const role of AGENT) assert.equal(ROLES[role](command), undefined, `${role} looks at the processes (G233): ${command}`);
  for (const command of ["pkill node", "launchctl list", "cat ~/.config/sage-board/board.json"]) {
    const claudeWhy = ROLES["claude agent"](command);
    assert.match(claudeWhy ?? "passed", /^sage: hard rule [13] \(/, command);
    assert.equal(ROLES["codex agent"](command), claudeWhy.replace(/\.$/, ""), command);
  }
  for (const role of CHIEFS) for (const command of [`git -C ${T} stash list`, "ps aux", "kill 1", "launchctl list"]) assert.equal(ROLES[role](command), undefined, `${role} · ${command}`);
  const fakes = join(BASE, "fake-bin");
  mkdirSync(fakes);
  writeFileSync(join(fakes, "ps"), "#!/bin/sh\necho fake ps\n", { mode: 0o755 });
  for (const role of AGENT) assert.equal(ROLES[role](`${fakes}/ps -p 1`), undefined, role);
});

test("T1497: with the logbook setting commit_email, both hooks pass an agent's commit with any identity, in a task worktree or a scratch repo: the push check holds the email", () => {
  const EMAIL = "12345+someone@users.noreply.github.com", scratchHome = join(BASE, "agent-scratch-home");
  assert.throws(() => claude.sage(["config", "commit_email=$EMAIL", "--project", PROJECT, "--chief", C1], env), /commit_email is one email address/);
  claude.sage(["config", `commit_email=${EMAIL}`, "commit_name=Some One", "--project", PROJECT, "--chief", C1], env);
  try {
    for (const command of [`HOME=${scratchHome} git -C ${T} commit -m x`, `git -C ${T} -c user.email=t@t commit -m x`, `git -C ${BASE}/fixture -c user.email=t@t commit -q --allow-empty -m x`, `git -C ${T} add -A && git -C ${T} merge origin/main`, `git -C ${T} commit -m "$(date`])
      for (const role of AGENT) assert.equal(ROLES[role](command), undefined, `${role} · ${command}`);
  } finally {
    claude.sage(["config", "commit_email=", "commit_name=", "--project", PROJECT, "--chief", C1], env);
  }
});

test("T1214: with the logbook setting commit_email, both hooks refuse a push that sends a commit with another email, give the same rewrite line, and the commit rule allows that line", () => {
  const EMAIL = "12345+someone@users.noreply.github.com", BASE_REF = "refs/remotes/origin/t1214-base";
  const first = execFileSync("git", ["-C", PROJECT, "rev-parse", "main"], { encoding: "utf8" }).trim();
  const mine = { "claude agent": "sage/t1-a", "codex agent": "sage/t2-b" };
  const tips = Object.fromEntries(Object.values(mine).map((branch) => [branch, execFileSync("git", ["-C", PROJECT, "rev-parse", branch], { encoding: "utf8" }).trim()]));
  for (const role of AGENT) assert.equal(ROLES[role](`git -C ${T} push -u origin ${mine[role]}`), undefined, `${role}: no setting, no author check`);
  claude.sage(["config", `commit_email=${EMAIL}`, "commit_name=Some One", "--project", PROJECT, "--chief", C1], env);
  try {
    const rootOnly = {};
    for (const role of AGENT) {
      rootOnly[role] = ROLES[role](`git -C ${T} push -u origin ${mine[role]}`);
      assert.match(rootOnly[role] ?? "passed", new RegExp(`^sage: hard rule 2 \\(main and the merge\\): this push sends 1 commit on ${mine[role].replace("/", "\\/")} whose email is not the project's no-reply identity 12345\\+someone@users\\.noreply\\.github\\.com \\(the logbook setting commit_email\\): ${first.slice(0, 7)} \\(author and committer t@example\\.com\\)\\. Nothing was sent\\. First, if origin may hold some of them already, run git -C \\S+ fetch origin and push again\\. A commit that this checkout has not fetched counts as new\\. If the push is still refused: the new commits are not one straight line`), role);
    }
    execFileSync("git", ["-C", PROJECT, "update-ref", BASE_REF, first]);
    for (const branch of Object.values(mine)) {
      const next = execFileSync("git", ["-C", PROJECT, "commit-tree", `${first}^{tree}`, "-p", first, "-m", "by a machine name"], { env: { ...gitEnv, GIT_AUTHOR_EMAIL: "someone@build-host.local", GIT_COMMITTER_EMAIL: "someone@build-host.local" }, encoding: "utf8" }).trim();
      execFileSync("git", ["-C", PROJECT, "update-ref", `refs/heads/${branch}`, next]);
    }
    const lines = {};
    for (const role of AGENT) {
      const said = ROLES[role](`git -C ${T} push -u origin ${mine[role]}`);
      lines[role] = /then push again: (git .*?)\.?$/.exec(said ?? "")?.[1];
      assert.equal(lines[role], `git -C ${T} -c user.name='Some One' -c user.email=${EMAIL} rebase --keep-empty --exec 'git commit --amend --no-edit --reset-author --allow-empty --allow-empty-message' ${first} ${mine[role]}`, said);
      for (const agent of AGENT) assert.equal(ROLES[agent](lines[role]), undefined, `${agent} runs the line of the ${role}`);
    }
  } finally {
    claude.sage(["config", "commit_email=", "commit_name=", "--project", PROJECT, "--chief", C1], env);
    execFileSync("git", ["-C", PROJECT, "update-ref", "-d", BASE_REF]);
    for (const [branch, tip] of Object.entries(tips)) execFileSync("git", ["-C", PROJECT, "update-ref", `refs/heads/${branch}`, tip]);
  }
});

test("F-T1559-83: an arena judge and a designer work in the worktree of their run's branch, which both hooks read from the logbook, also from the main checkout; the other candidate's worktree stays refused", () => {
  const tree = (name) => join(BASE, `arena-${name}`), sage = (args) => claude.sage([...args, "--project", PROJECT, "--chief", C1], env);
  for (const name of ["judge", "a", "b"]) execFileSync("git", ["-C", PROJECT, "worktree", "add", "-q", "-b", `sage/t3-${name}`, tree(name)]);
  sage(["task", "add", "--name", tname(), "--title", "arena", "--size", "small", "--priority", "P2", "--kind", "ui"]);
  const FIELDS = ["GOAL", "SCOPE", "CONTEXT", "DECISIONS", "ACCEPTANCE", "VERIFY", "BUDGET", "FORBIDDEN", "REPORT", "STANDING"].map((field) => `${field} x`).join("\n");
  for (const [role, own, other, more] of [["designer", "b", "a", ["--candidate", "2"]], ["arena-judge", "judge", "b", []]]) {
    const run_ = /R\d+/.exec(sage(["run", "add", "T3", "--role", role, "--branch", `sage/t3-${own}`, ...more]))[0], agent = { agent_id: `agent-${run_}`, agent_type: `sage:${role}` };
    const call = { session_id: SESSION.claude, cwd: PROJECT, tool_name: "Agent", tool_use_id: `spawn-${run_}`, tool_input: { subagent_type: agent.agent_type, prompt: `Run ${run_} · task T3\n${FIELDS}`, description: `${run_} arena`, run_in_background: true } };
    assert.equal(run(CLAUDE_HOOK, { ...call, hook_event_name: "PreToolUse" }), undefined, `${role} starts`);
    run(CLAUDE_HOOK, { ...call, hook_event_name: "PostToolUse", tool_response: { status: "async_launched", agentId: agent.agent_id } });
    const record = join(BASE, `codex-${run_}.jsonl`);
    writeFileSync(record, JSON.stringify({ type: "session_meta", payload: { id: run_, session_id: SESSION.codex, agent_path: `/root/sage_${role.replace("-", "_")}_t3_${run_.toLowerCase()}`, source: { subagent: { thread_spawn: { depth: 1 } } } } }) + "\n");
    const hooks = [[CLAUDE_HOOK, { session_id: SESSION.claude, ...agent }], [CODEX_HOOK, { session_id: SESSION.codex, turn_id: "t1", agent_id: agent.agent_id, transcript_path: record }]];
    for (const [hook, who] of hooks) {
      const said = (command, cwd = PROJECT) => run(hook, { hook_event_name: "PreToolUse", tool_name: "Bash", tool_use_id: "call_1", cwd, tool_input: { command }, ...who });
      for (const command of [`git -C ${tree(own)} restore a`, `cd ${tree(own)} && mv a b`, `mv ${tree(own)}/a ${tree(own)}/b`]) assert.equal(said(command), undefined, `${role}: ${command}`);
      assert.equal(said("git reset --hard", tree(own)), undefined, `${role}: in its own worktree`);
      for (const [command, cwd] of [[`git -C ${tree(other)} restore a`], [`mv ${tree(other)}/a ${tree(other)}/b`], ["git reset --hard", tree(other)]])
        assert.match(said(command, cwd) ?? "passed", new RegExp(`^sage: hard rule 3 .*arena-${other}, which is not yours\\. You may do this only in your own place: the worktree of your run's branch sage/t3-${own}, or `), `${role}: ${command}`);
    }
  }
});
