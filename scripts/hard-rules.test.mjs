import { gitEnv, gitRepo, tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, realpathSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { HARD_RULES, ROLE_LOGBOOK, commandWritePart, hardRule, programWord, readOnlyPlace } from "../packages/sage-core/index.mjs";

const git = (dir, ...args) => execFileSync("git", ["-C", dir, ...args], { env: gitEnv, encoding: "utf8" }).trim();
const SHA = "a".repeat(40);

function world(t) {
  const top = realpathSync(tempDir("sage-hard-", t)), home = join(top, "home"), project = join(top, "work", "project");
  const env = { ...process.env, HOME: home, SAGE_WORKTREES: join(home, "sage-worktrees"), TMPDIR: join(top, "tmp") };
  delete env.CLAUDE_CONFIG_DIR;
  delete env.CODEX_HOME;
  for (const dir of [".ssh", ".aws", ".config/gh", ".config/sage-board", ".claude/plugins/cache/sage/sage/v1/skills/sage", ".claude/plugins/cache/sage/sage/v1/core/references",
    ".claude/projects/p/memory", ".codex/plugins/cache/sage/sage/v1/skills/sage", ".codex/worktrees/abcd/app", ".sage/p-abc", "sage-worktrees", "work"]) mkdirSync(join(home, dir), { recursive: true });
  for (const [file, text] of [[".ssh/id_ed25519", "fake key"], [".aws/credentials", "fake"], [".netrc", "fake"], [".config/gh/hosts.yml", "fake"], [".config/sage-board/board.json", "{}"],
    [".claude/settings.json", "{}"], [".claude/.credentials.json", "{}"], [".codex/auth.json", "{}"], [".codex/config.toml", ""], [".claude/projects/p/memory/MEMORY.md", "notes"],
    [".claude/plugins/cache/sage/sage/v1/core/references/briefs.md", "text"], [".sage/p-abc/tasks.tsv", "id\n"]]) writeFileSync(join(home, file), text);
  mkdirSync(env.TMPDIR, { recursive: true });
  gitRepo(project);
  const remote = join(top, "remote.git");
  execFileSync("git", ["init", "-q", "--bare", remote]);
  git(project, "remote", "add", "origin", "https://github.com/acme/project.git");
  git(project, "config", `url.${remote}.insteadOf`, "https://github.com/acme/project.git");
  git(project, "push", "-q", "origin", "main");
  const mine = join(project, ".claude/worktrees/t5"), other = join(project, ".claude/worktrees/t6"), review = join(env.TMPDIR, "R9", "head");
  git(project, "worktree", "add", "-q", "-b", "sage/t5-hard", mine);
  git(project, "worktree", "add", "-q", "-b", "sage/t6-other", other);
  git(project, "worktree", "add", "-q", "--detach", review, "main");
  const plugin = join(home, ".claude/plugins/cache/sage/sage/v1");
  const ctx = (role, more = {}) => ({ role, task: "T5", run: "R9", env, roots: [join(home, ".sage")], folders: {}, plugin, ask: true, ...more });
  const shell = (role, command, cwd = project, more) => hardRule({ kind: "shell", command, cwd }, ctx(role, more));
  return { top, home, env, project, mine, other, review, plugin, ctx, shell };
}
const rule = (answer) => answer && `${answer.hard} ${answer.decision} ${answer.rule}`;

test("T1559: the module names the four hard rules, and each refusal of its own starts with the rule's number and name", (t) => {
  assert.deepEqual(HARD_RULES, ["your settings and credentials", "main and the merge", "no destroyed work", "your yes"]);
  const w = world(t);
  assert.match(w.shell("implementer", "cat ~/.aws/credentials").reason, /^hard rule 1 \(your settings and credentials\): "cat ~\/\.aws\/credentials" reads ~\/\.aws, /);
  assert.match(w.shell("implementer", `rm -rf ${w.other}`).reason, /^hard rule 3 \(no destroyed work\): .* removes the worktree .*, which is not yours\. You may do this only in your own place: your task's worktree/);
});

test("T1559 rule 1: a write into a protected place and a read of a credential place are refused, by target, for the chief and every agent", (t) => {
  const w = world(t);
  for (const role of ["chief", "lead", "implementer", "qa", "agent"]) {
    for (const command of ["cat ~/.ssh/id_ed25519", "cat ~/.aws/credentials", `head -c 4 ${w.home}/.netrc`, "cat ~/.config/gh/hosts.yml", "cat ~/.claude/.credentials.json",
      "cat ~/.claude/settings.json", "cat ~/.codex/auth.json", "cat ~/.codex/config.toml", "cat ~/.config/sage-board/board.json", "grep -r token ~", "wc -l < ~/.netrc", "ls ~/.ssh",
      "grep -r x ~/.ssh", 'cat "$HOME/.aws/credentials"', "cat ~/'.ssh/id_ed25519'", 'cat ~"/.aws/credentials"'])
      assert.equal(rule(w.shell(role, command)), "1 deny settings-read", `${role}: ${command}`);
    for (const command of ["echo x > ~/.claude/settings.json", "cp /tmp/x ~/.config/gh/hosts.yml", "touch ~/.codex/config.toml", "echo x >> ~/.zshrc", `echo x > ${w.project}/.codex/config.toml`,
      `echo '{}' > ${w.mine}/.claude/settings.local.json`, `echo x > ${w.plugin}/hooks/a.mjs`, "echo x > ~/.sage/p-abc/tasks.tsv"])
      assert.equal(rule(w.shell(role, command)), "1 deny settings-write", `${role}: ${command}`);
    for (const path of [join(w.home, ".codex/config.toml"), join(w.project, ".claude/settings.json"), join(w.mine, ".codex/hooks.json"), join(w.home, ".claude/settings.local.json")])
      assert.equal(rule(hardRule({ kind: "write", paths: [path], cwd: w.project }, w.ctx(role))), "1 deny settings-write", `${role} writes ${path}`);
    for (const path of [join(w.home, ".claude/.credentials.json"), join(w.home, ".codex/auth.json"), join(w.home, ".ssh/id_ed25519")])
      assert.equal(rule(hardRule({ kind: "read", paths: [path], cwd: w.project }, w.ctx(role))), "1 deny settings-read", `${role} reads ${path}`);
    assert.equal(rule(hardRule({ kind: "read", paths: [w.home], cwd: w.project, search: true }, w.ctx(role))), "1 deny settings-read", `${role} searches the home folder`);
  }
  assert.match(w.shell("qa", "echo x > ~/.sage/p-abc/tasks.tsv").reason, /writes into the logbook, which only the state tool changes\. The chief records it with the state tool; an agent puts it in its report\.$/);
  assert.match(w.shell("qa", "cat ~/.config/sage-board/board.json").reason, /The board command's own output \(board --ensure, the chat board\) says what you need\.$/);
  for (const command of ["chmod -R u+w ~", `find ${w.home} -delete`])
    assert.match(w.shell("qa", command)?.reason ?? "passes", /writes into the home folder, which only the owner changes\./, `F-T1559-24: ${command}`);
  assert.match(w.shell("qa", "grep -r token ~")?.reason ?? "passes", /reads the home folder, which holds a credential/, "F-T1559-24: a read of the whole home folder");
});

test("T1559 rule 1: the state tool, the plugin's references, the chief's memory, the logbook and Codex's work trees stay open; a name in a command's text is no target, and a quoted ~ is a folder named ~, not the home folder (F-T1559-51)", (t) => {
  const w = world(t);
  const tool = join(w.plugin, "skills/sage/sage.mjs"), codexTool = join(w.home, ".codex/plugins/cache/sage/sage/v1/skills/sage/sage.mjs");
  for (const role of ["chief", "implementer", "qa", "code-reviewer"]) {
    for (const command of [`node ${tool} status`, `node ${tool} finding show T5 F-T5-1`, `node ${codexTool} status`, `cat ${w.plugin}/core/references/briefs.md`,
      `ls ${w.home}/.claude/plugins/cache/sage/sage`, "cat ~/.sage/p-abc/tasks.tsv", `cat ${w.home}/.claude/projects/p/memory/MEMORY.md`, "echo ~/.aws/credentials",
      "grep -n credentials.json src/a.js", `git -C ${w.mine} commit -m 'read ~/.ssh/config the right way'`, "ls ~/.sshx", "cat README.md", "git status",
      "grep -rn '~/.ssh' packages", "rg '~/.claude/settings.json' docs", 'grep -rn "~/.codex/config.toml" docs', "gh pr comment 1 --body '~/.aws/credentials stays protected'"])
      assert.equal(w.shell(role, command, role === "implementer" ? w.mine : w.project), undefined, `${role}: ${command}`);
    for (const path of [join(w.plugin, "core/references/briefs.md"), join(w.home, ".sage/p-abc/tasks.tsv"), join(w.home, ".claude/projects/p/memory/MEMORY.md")])
      assert.equal(hardRule({ kind: "read", paths: [path], cwd: w.project }, w.ctx(role)), undefined, `${role} reads ${path}`);
  }
  assert.equal(hardRule({ kind: "write", paths: [join(w.home, ".codex/worktrees/abcd/app/src/a.js")], cwd: w.project }, w.ctx("implementer")), undefined, "Codex's own work trees");
  assert.equal(hardRule({ kind: "write", paths: [join(w.mine, "src/a.js")], cwd: w.mine }, w.ctx("implementer")), undefined, "an implementer's edit in its worktree");
  const memory = join(w.home, ".claude/projects/p/memory");
  assert.equal(rule(hardRule({ kind: "write", paths: [join(memory, "MEMORY.md")], cwd: w.project }, w.ctx("chief"))), "1 deny settings-write", "the chief's memory is in ~/.claude");
  assert.equal(hardRule({ kind: "write", paths: [join(memory, "MEMORY.md")], cwd: w.project }, w.ctx("chief", { own: [memory] })), undefined, "the hook names the memory folder as the chief's own");
  symlinkSync(join(w.home, ".aws"), join(w.mine, "aws-link"));
  for (const command of ["cat ~/.config/sage-board/board.log", `node ${w.plugin}/board/cli.mjs board --ensure --config ${w.home}/.config/sage-board/board.json`, "rm aws-link", "unlink aws-link"])
    assert.equal(w.shell("implementer", command, w.mine), undefined, `the board's log, the board's own --config, and rm of a link: ${command}`);
  for (const command of ["cp x aws-link/credentials", "rm -rf aws-link/", "cat aws-link/credentials"])
    assert.equal(rule(w.shell("implementer", command, w.mine))?.split(" ")[0], "1", `a write or a read through the link: ${command}`);
});

test("T1587, F-T1587-2: rm and unlink of a settings file that is itself a link are refused by hard rule 1 and by the read-only guard; the link of an agent's own goes", (t) => {
  const w = world(t), dotfiles = join(w.home, "dotfiles"), guard = readOnlyPlace([join(w.home, ".sage")], w.env, {});
  mkdirSync(dotfiles);
  for (const file of [".zshrc", ".gitconfig"]) {
    writeFileSync(join(dotfiles, file), "mine");
    symlinkSync(join(dotfiles, file), join(w.home, file));
    symlinkSync(join(dotfiles, file), join(w.mine, file));
    for (const command of [`rm ~/${file}`, `rm -f ${w.home}/${file}`, `unlink ~/${file}`, `rm ${dotfiles}/${file}`, `echo x > ~/${file}`]) {
      for (const role of ["chief", "implementer", "qa"]) assert.equal(rule(w.shell(role, command)), "1 deny settings-write", `${role}: ${command}`);
      assert.equal(commandWritePart(command, w.project, [], guard)?.place, `~/${file}`, `the read-only guard: ${command}`);
    }
    for (const command of [`rm ${file}`, `unlink ${w.mine}/${file}`]) assert.equal(w.shell("implementer", command, w.mine), undefined, command);
  }
  renameSync(join(w.home, ".config"), join(dotfiles, "config"));
  symlinkSync(join(dotfiles, "config"), join(w.home, ".config"));
  assert.equal(rule(w.shell("implementer", "rm ~/.config")), "1 deny settings-write", "a link to a folder that holds a protected place");
  assert.equal(w.shell("implementer", "touch ~/.config/other"), undefined, "another file in that folder");
});

test("T1559 rule 2: no push to main, no force-push, no merge by an agent, and the agent gh list stays an allow-list", (t) => {
  const w = world(t);
  git(w.project, "commit", "-q", "--allow-empty", "-m", "a change on main");
  for (const role of ["chief", "implementer"]) {
    assert.equal(rule(w.shell(role, "git push origin main", w.project)), "2 deny push", `${role}: a push to main`);
    assert.equal(rule(w.shell(role, "git push --force origin sage/t5-hard", w.mine)), "2 deny push", `${role}: a force-push`);
  }
  for (const [command, hard, name] of [["gh pr merge 1 --squash", 2, "agent-merge"], ["gh api -X PUT repos/o/r/pulls/1/merge", 2, "agent-gh"],
    [`gh api -X PATCH repos/o/r/git/refs/heads/main -f sha=${SHA}`, 2, "agent-gh"], ["gh auth token", 1, "agent-gh"], ["gh auth status --show-token", 1, "agent-gh"],
    ["gh release create v1", 4, "agent-gh"], ["gh repo edit --visibility public", 4, "agent-gh"]])
    for (const role of ["implementer", "lead", "qa"]) assert.equal(rule(w.shell(role, command)), `${hard} deny ${name}`, `${role}: ${command}`);
  assert.equal(rule(hardRule({ kind: "merge" }, w.ctx("implementer"))), "2 deny agent-merge");
  assert.equal(hardRule({ kind: "merge" }, w.ctx("chief")), undefined, "the chief's merge goes on to the merge check");
  for (const command of ["git push -u origin sage/t5-hard", "gh pr create --fill", "gh pr view 41", "gh api repos/o/r/pulls/41", "gh auth status", "gh pr comment 41 --body ok"])
    assert.equal(w.shell("implementer", command, w.mine), undefined, `the implementer: ${command}`);
  const tool = join(w.plugin, "skills/sage/sage.mjs");
  assert.equal(w.shell("lead", `node ${tool} verdict T5 --kind clean --sha ${SHA}`), undefined, "a lead records its task's verdict");
  for (const role of ["implementer", "code-reviewer"]) assert.equal(w.shell(role, `node ${tool} verdict T5 --kind clean --sha ${SHA}`)?.reason, ROLE_LOGBOOK, role);
  assert.equal(rule(hardRule({ kind: "state", argv: ["verdict", "T5", "--kind", "clean"] }, w.ctx("qa"))), "2 deny chief-only-form");
});

test("T1559 rule 3: removals and git forms that destroy work pass only in the caller's own place; pattern kills stay refused for agents", (t) => {
  const w = world(t);
  const refused = (role, command, cwd = w.project, more) => assert.equal(rule(w.shell(role, command, cwd, more)), "3 deny destroy", `${role}: ${command}`);
  for (const role of ["implementer", "qa", "lead", "chief"]) {
    refused(role, `rm -rf ${w.other}`);
    refused(role, `rm -rf ${w.project}`);
    refused(role, `git -C ${w.project} reset --hard`);
    refused(role, `git -C ${w.other} clean -fdx`);
    refused(role, `git -C ${w.other} checkout -- .`);
    refused(role, "rm -rf $BUILD_DIR");
    refused(role, `rm -rf ${w.home}/sage-worktrees`);
  }
  refused("implementer", `rm -rf ${w.mine}`, w.project, { task: "T7" });
  for (const role of ["implementer", "qa", "lead", "chief"])
    for (const [command, cwd] of [[`rm -rf ${w.project}/.git`, w.mine], ["rm -rf .git", w.project], [`mv ${w.project}/.git ${w.env.TMPDIR}/R9/g`, w.mine], [`rm -rf ${w.project}/.git/objects`, w.mine]])
      assert.match(w.shell(role, command, cwd)?.reason ?? "passes", /removes the git folder .*, which holds the project's history/, `F-T1559-15 ${role}: ${command}`);
  assert.equal(w.shell("implementer", `rm -rf ${w.mine}`, w.project), undefined, "F-T1559-27: an implementer removes its own task's worktree");
  for (const command of [`rm -rf ${w.mine}/.git`, "git worktree prune", "git gc", "git status"])
    assert.equal(w.shell("implementer", command, w.mine), undefined, `F-T1559-15: its own worktree's .git file and normal git: ${command}`);
  const branched = join(w.env.TMPDIR, "R9", "headb");
  git(w.project, "worktree", "add", "-q", "-b", "r9-head", branched, "main");
  for (const role of ["qa", "lead", "chief"])
    for (const command of [`git -C ${branched} reset --hard`, `git -C ${w.project} worktree remove --force ${branched}`, `rm -rf ${branched}`])
      assert.equal(w.shell(role, command), undefined, `F-T1559-23 ${role}: its own scratch worktree with a branch: ${command}`);
  refused("qa", `rm -rf ${branched}`, w.project, { run: "R10" });
  for (const [command, cwd] of [[`rm -rf ${w.other}/../../../.git`, w.mine], [`rm -rf ${w.project}/.git/worktrees/t6`, w.mine]])
    for (const role of ["implementer", "qa", "chief"]) assert.match(w.shell(role, command, cwd)?.reason ?? "passes", /removes the git folder /, `F-T1559-15 ${role}: ${command}`);
  writeFileSync(join(w.project, ".git", "index.lock"), "");
  for (const command of ["rm -rf .git/index.lock", "rm -rf .git/gone"]) assert.equal(w.shell("implementer", command, w.project), undefined, `F-T1559-33: one file of the git folder, as rm -f removes it: ${command}`);
  for (const command of [`rm -rf ${w.mine}/dist`, `git -C ${w.mine} reset --hard`, `git -C ${w.mine} clean -fdx`, "git restore .", `rm -rf ${w.env.TMPDIR}/R9/x`, `mv ${w.mine}/a ${w.mine}/b`])
    assert.equal(w.shell("implementer", command, w.mine), undefined, `the implementer: ${command}`);
  assert.equal(w.shell("implementer", "git reset --hard", w.mine, { task: undefined, run: undefined }), undefined, "the worktree that it works in, also with no known task");
  for (const command of [`git -C ${w.review} reset --hard HEAD~1`, `rm -rf ${w.env.TMPDIR}/R9/notes`, `git -C ${w.review} checkout main`])
    assert.equal(w.shell("qa", command), undefined, `a reviewer's own copy: ${command}`);
  for (const command of [`rm -rf ${w.env.TMPDIR}/notes`, `rm -rf ${w.env.TMPDIR}/R1`, "rm -f src/a.js", `git -C ${w.mine} worktree remove ${w.other}`])
    assert.equal(w.shell("chief", command), undefined, `the chief: ${command}`);
  for (const command of ["pkill node", "killall node", "npx kill-port 3000", "launchctl stop x", "pgrep node && pkill node"])
    for (const role of ["implementer", "qa", "lead"]) assert.equal(rule(w.shell(role, command)), "3 deny pattern-kill", `${role}: ${command}`);
  assert.equal(w.shell("chief", "pkill -f my-own-server"), undefined, "the chief is no agent");
  const fake = join(w.env.TMPDIR, "fakes", "pkill");
  mkdirSync(join(w.env.TMPDIR, "fakes"));
  writeFileSync(fake, "#!/bin/sh\n", { mode: 0o755 });
  assert.equal(w.shell("implementer", `${fake} node`), undefined, "a fake in the temp folder");
});

test("T1587, F-T1587-6: an implementer whose task is not known throws work away only in the linked worktree that it works in", (t) => {
  const w = world(t), unknown = { task: undefined, run: undefined }, passes = [];
  for (const cwd of [w.mine, w.project])
    for (const tree of [w.mine, w.other])
      for (const command of [`git -C ${tree} reset --hard`, `git -C ${tree} clean -fdx`, `git -C ${tree} restore .`, `git -C ${tree} checkout -- .`, `cd ${tree} && git reset --hard`, `rm -rf ${tree}`, `rm -rf ${tree}/src`, `mv ${tree}/a ${tree}/b`, `git worktree remove --force ${tree}`])
        if (!w.shell("implementer", command, cwd, unknown)) passes.push([cwd, tree]);
  assert.deepEqual(passes, Array(9).fill([w.mine, w.mine]));
  assert.match(w.shell("implementer", `rm -rf ${w.other}`, w.mine, unknown).reason, /only in your own place: the linked worktree that you work in, or your run's scratch folder/);
});

test("F-T1559-32: a git repository in the caller's own scratch folder is its own; another run's and the project's git folder stay kept", (t) => {
  const w = world(t), tmp = w.env.TMPDIR, clone = join(tmp, "R9", "clone"), repo = gitRepo(join(tmp, "R9", "repo")), notes = gitRepo(join(tmp, "notes", "repo")), theirs = gitRepo(join(tmp, "R7", "repo"));
  execFileSync("git", ["clone", "-q", w.project, clone], { env: gitEnv });
  writeFileSync(join(theirs, "work.txt"), "work");
  for (const role of ["implementer", "qa", "code-reviewer", "lead", "chief"])
    for (const command of [`rm -rf ${clone}`, `rm -rf ${repo}`, `rm -rf ${repo}/.git`, `mv ${clone}/.git ${tmp}/R9/g`])
      assert.equal(w.shell(role, command), undefined, `${role}: ${command}`);
  assert.equal(w.shell("chief", `rm -rf ${notes}`, w.project, { run: undefined }), undefined, "the chief: a repository in the temp folder");
  for (const role of ["qa", "code-reviewer"]) assert.equal(rule(w.shell(role, `rm -rf ${theirs}`)), "3 deny destroy", `${role}: another run's repository`);
  for (const role of ["qa", "implementer"]) assert.match(w.shell(role, `rm -rf ${w.project}/.git`, clone)?.reason ?? "passes", /removes the git folder /, `${role}: the project's git folder, from a scratch clone`);
});

test("F-T1559-39: hard rule 3 over the ownership matrix of rm -rf: 5 roles × 7 targets × the main checkout's branch × 3 cwds", (t) => {
  const w = world(t), scratch = join(w.env.TMPDIR, "R9"), clone = join(scratch, "clone"), theirs = gitRepo(join(w.env.TMPDIR, "R7", "repo"));
  execFileSync("git", ["clone", "-q", w.project, clone], { env: gitEnv });
  writeFileSync(join(theirs, "work.txt"), "work");
  const targets = { project: w.project, "project/.git": join(w.project, ".git"), "project/.git/objects": join(w.project, ".git", "objects"), "another task's worktree": w.other,
    "own task worktree": w.mine, "own scratch clone": clone, "another run's repo with work": theirs };
  const expected = (role, target, cwd) => {
    const tempIsTheirs = role === "chief" || role === "lead";
    if (target === "own scratch clone" || (tempIsTheirs && (cwd === "scratch" || target === "another run's repo with work"))) return "pass";
    return target === "own task worktree" && role === "implementer" ? "pass" : "3 deny destroy";
  };
  const wrong = [];
  let cells = 0;
  for (const branch of ["main", "sage/t5-main"]) {
    if (branch !== "main") git(w.project, "switch", "-q", "-c", branch);
    for (const role of ["implementer", "qa", "code-reviewer", "lead", "chief"])
      for (const [target, path] of Object.entries(targets))
        for (const [cwd, at] of [["project", w.project], ["own worktree", role === "implementer" ? w.mine : w.review], ["scratch", scratch]]) {
          const got = rule(w.shell(role, `rm -rf ${path}`, at)) ?? "pass", want = expected(role, target, cwd);
          cells++;
          if (got !== want) wrong.push(`${role}, main on ${branch}, cwd in ${cwd}: rm -rf ${target}: ${got}, not ${want}`);
        }
  }
  assert.equal(cells, 210);
  assert.deepEqual(wrong, [], "the guide's hard rule 3 table; the chief's and the lead's own place is the whole temp folder, which holds this test's project (a real project is outside it)");
  const copy = join(w.top, "work", "copy");
  execFileSync("git", ["clone", "-q", "-b", "sage/t5-main", w.project, copy], { env: gitEnv });
  for (const path of [copy, join(copy, ".git")]) assert.equal(rule(w.shell("implementer", `rm -rf ${path}`, scratch)), "3 deny destroy", `a second clone on the task branch: ${path}`);
});

test("F-T1559-83: hard rule 3 lets an arena judge, a designer and each arena candidate work in its own linked worktree: the run's branch decides, and only an unknown branch falls back to the cwd", (t) => {
  const w = world(t), tree = (name) => join(w.project, ".claude/worktrees", name);
  for (const name of ["t5-judge", "t5-a", "t5-b", "t5-page"]) git(w.project, "worktree", "add", "-q", "-b", `sage/${name}`, tree(name));
  const callers = [["arena-judge", "arena-judge", "t5-judge", "t5-a"], ["designer", "designer", "t5-page", "t5-a"], ["designer candidate", "designer", "t5-b", "t5-a"], ["implementer candidate", "implementer", "t5-a", "t5-b"]];
  const forms = (path, whole) => whole
    ? [`rm -rf ${path}`, `mv ${path} ${path}-old`, `git -C ${path} restore a`, `git -C ${path} checkout -- .`, `git -C ${path} reset --hard`, `cd ${path} && git restore a`, `cd ${path} && git reset --hard`]
    : [`rm -rf ${path}/dist`, `mv ${path}/a ${path}/b`, `git -C ${path} restore a`, `git -C ${path} checkout -- .`, `git -C ${path} reset --hard`,
      ...["rm -rf dist", "mv a b", "git restore a", "git checkout -- .", "git reset --hard"].map((command) => `cd ${path} && ${command}`)];
  const wrong = [];
  let cells = 0;
  for (const [name, role, own, sibling] of callers) {
    const targets = [["own", tree(own)], ["another candidate's", tree(sibling)], ["another task's", w.other], ["main checkout", w.project], [`main checkout on ${own}`, w.project]];
    for (const [target, path] of targets) {
      git(w.project, "checkout", "-q", "--ignore-other-worktrees", target.includes(" on ") ? `sage/${own}` : "main");
      for (const branch of [`sage/${own}`, ""])
        for (const [cwd, at] of [["own", tree(own)], ["main", w.project]])
          for (const command of forms(path, path === w.project)) {
            const passes = role === "implementer" ? path === tree(own) || path === tree(sibling) || (target.includes(" on ") && command.includes("git")) : path === tree(own) && (branch || cwd === "own");
            const got = rule(w.shell(role, command, at, { branch: () => branch })) ?? "pass", want = passes ? "pass" : "3 deny destroy";
            cells++;
            if (got !== want) wrong.push(`${name}, branch ${branch || "not known"}, cwd in ${cwd}: ${target}: ${command}: ${got}, not ${want}`);
          }
    }
  }
  assert.equal(cells, 4 * 2 * 2 * (3 * 10 + 2 * 7));
  assert.deepEqual(wrong, [], "an implementer candidate keeps the implementer's rule, each branch of its task is its own: also the other candidate's worktree, and the git forms in a main checkout on its branch");
  git(w.project, "checkout", "-q", "main");
  const judge = (command, cwd, branch = "sage/t5-judge") => w.shell("arena-judge", command, cwd, { branch });
  for (const command of ["mv a b", "rm -rf dist", "git restore a", "git checkout -- .", "git reset --hard", "git clean -fd", `git -C ${w.project} worktree remove ${tree("t5-judge")}`]) {
    for (const branch of ["sage/t5-judge", "SAGE/T5-judge", ""]) assert.equal(judge(command, tree("t5-judge"), branch), undefined, `${command}, with the branch ${JSON.stringify(branch)}`);
    if (!command.includes("remove")) assert.equal(rule(judge(command, tree("t5-a"))), "3 deny destroy", `a known branch decides, not the cwd: ${command}`);
  }
  assert.match(judge("git restore a", tree("t5-a")).reason, /in the worktree \S+\/t5-a, which is not yours\. You may do this only in your own place: the worktree of your run's branch sage\/t5-judge, or your run's scratch folder \(<scratch>\/R9\/\)\./);
  const unread = () => { throw Error("the logbook cannot be read"); };
  assert.deepEqual([tree("t5-judge"), w.project].map((cwd) => rule(judge("git restore a", cwd, unread))), [undefined, "3 deny destroy"], "a failed read is a branch that is not known");
  assert.match(judge("git restore .", w.project, "").reason, /only in your own place: the linked worktree that you work in, or your run's scratch folder/);
  assert.match(w.shell("qa", "git restore .").reason, /only in your own place: your run's scratch folder/);
});

test("T1559 rule 4: the first upload and the default branch move ask in Claude, and refuse with the owner's command in Codex; agents record no owner form", (t) => {
  const w = world(t);
  const first = `gh api --hostname github.com -X POST repos/acme/site/git/refs -f ref=refs/heads/main -f sha=${SHA}`;
  const codex = w.shell("chief", first, w.project, { ask: false });
  assert.equal(rule(codex), "4 deny first-upload");
  assert.match(codex.reason, /comes only from the owner, and a Codex hook cannot ask the owner\. Give the owner this command to run in a terminal: gh api --hostname github\.com -X POST/);
  assert.equal(rule(w.shell("chief", "gh repo edit github.com/acme/site --default-branch main", w.project, { ask: false })), "4 deny default-branch-move");
  assert.equal(rule(w.shell("implementer", first)), "2 deny agent-gh", "an agent never creates main");
  assert.equal(rule(hardRule({ kind: "send", owner: true }, w.ctx("chief"))), "4 deny root-send");
  assert.equal(hardRule({ kind: "send", owner: false }, w.ctx("implementer")), undefined);
  const tool = join(w.plugin, "skills/sage/sage.mjs");
  for (const rest of ["gate answer G1 1", "config max_agents=30", "move --to /x"]) {
    assert.equal(w.shell("implementer", `node ${tool} ${rest}`)?.reason, ROLE_LOGBOOK, rest);
    const lead = w.shell("lead", `node ${tool} ${rest}`);
    assert.equal(lead?.hard, 4, `a lead: ${rest}`);
    assert.match(lead.reason, /is not on a lead's list\. A lead records only its own task/, `a lead keeps the lead text: ${rest}`);
    assert.equal(w.shell("chief", `node ${tool} ${rest}`), undefined, `the chief: ${rest}`);
  }
});

test("T1559: a command that the hook cannot read fails closed only when its text names a hard rule's act", (t) => {
  const w = world(t);
  assert.equal(rule(w.shell("implementer", "rm -rf 'build")), "3 deny unreadable");
  assert.equal(rule(w.shell("implementer", "cat ~/.ssh/id_ed25519 'x")), "1 deny unreadable");
  assert.equal(rule(w.shell("implementer", "git push origin 'feat")), "2 deny push");
  assert.equal(w.shell("implementer", "echo 'it"), undefined, "no hard rule's act: the other checks decide");
});

test("F-T1559-1: the refusal log gets the first program word of a command, and no other word of it", () => {
  for (const [command, word] of [["rm -rf /tmp/QZV-SECRET", "rm"], ["cd /tmp/x && cat ~/.aws/QZV-SECRET", "cat"], ["FOO=QZV-SECRET /usr/bin/Git push", "git"],
    ["echo 'QZV-SECRET", ""], [`${"a".repeat(40)} x`, ""], ["", ""]])
    assert.equal(programWord(command, "/tmp"), word, command);
});
