import "./test-env.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import * as core from "../packages/sage-core/index.mjs";

const base = realpathSync(mkdtempSync(join(tmpdir(), "sage-t1485-")));
process.on("exit", () => rmSync(base, { recursive: true, force: true }));
const home = join(base, "home"), worktrees = join(home, "sage-worktrees"), project = join(base, "project"), logbook = join(home, ".sage", "project-1");
const own = join(worktrees, "project-1", "t1"), other = join(worktrees, "project-1", "t2"), pages = join(worktrees, "project-1", "pages", "T1");
for (const folder of [home, worktrees, project, logbook, pages, join(home, ".claude"), join(home, ".codex"), join(home, ".ssh")]) mkdirSync(folder, { recursive: true });
const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { encoding: "utf8", stdio: "pipe" });
git("-C", project, "init", "-q", "-b", "main");
writeFileSync(join(project, "a.js"), "x\n");
git("-C", project, "add", ".");
git("-C", project, "commit", "-qm", "start");
git("-C", project, "worktree", "add", "-q", "-b", "claude/t1", own);
git("-C", project, "worktree", "add", "-q", "-b", "claude/t2", other);
const place = core.readOnlyPlace([logbook], { HOME: home, SAGE_WORKTREES: worktrees, TMPDIR: process.env.TMPDIR });
const write = (command, cwd = project) => core.commandWritePart(command, cwd, core.TEMP, place);

test("T1485: a reviewer's or QA's write whose target the hook cannot tell passes", () => {
  for (const command of [
    `node -e "require('fs').writeFileSync('a.js', 'y')"`, "echo x > $OUT/a.txt", "perl -pi -e s/x/y/ a.js", `awk '{print > "out.txt"}' a.js`,
    "tar -xf files.tar", "xargs rm -f < list.txt", "find . -name '*.tmp' -delete", "git -C $WT reset --hard", "git --work-tree=$WT checkout .",
    "python3 -c 'open(\"a.js\", \"w\").write(\"y\")'", "cd $(git rev-parse --show-toplevel) && echo x > a.js",
  ]) assert.equal(write(command), undefined, command);
});

test("T1485: a named write into each protected place is refused and names the place", () => {
  for (const [command, name] of [
    [`echo x > ${logbook}/tasks.tsv`, "the logbook"],
    ["echo '{}' > ~/.claude/settings.json", "~/.claude"],
    ["cp config.toml ~/.codex/config.toml", "~/.codex"],
    ["git -C /tmp/x/r archive -o ~/.codex/skills/x HEAD", "~/.codex"],
    ["echo key >> $HOME/.ssh/authorized_keys", "~/.ssh"],
    ["echo 'export X=1' >> ~/.zshrc", "~/.zshrc"],
    ["echo x > a.js", "the project's checkout"],
    ["sed -i '' s/x/y/ a.js", "the project's checkout"],
    [`echo x > ${other}/a.js`, "the sage worktrees folder"],
    [`rm -rf ${worktrees}/project-1/t3`, "the sage worktrees folder"],
    [`echo x > ${pages}/screen.png`, "the sage worktrees folder"],
  ]) {
    const found = write(command);
    assert.equal(found?.place, name, command);
    assert.match(core.readOnlyShell("qa", found), new RegExp(`^in sage mode, the qa agent changes no file in a protected place, also not from the shell, so "[^"]+" is refused: it writes into ${name.replace(/[.~]/g, "\\$&")}\\.`), command);
  }
});

test("T1485: each destructive git form is refused for a read-only role in the main checkout and in a task worktree, and runs in a scratch worktree", () => {
  const forms = ["reset --hard", "reset --hard HEAD~1", "checkout -- .", "checkout .", "checkout 0123abc", "checkout claude/t2", "switch main", "restore .", "clean -fd", "commit -am fix", "add -A", "merge main", "rebase main", "branch -D claude/t2"];
  for (const form of forms) {
    assert.equal(write(`git ${form}`)?.place, "the project's checkout", `main checkout: git ${form}`);
    assert.equal(write(`git ${form}`, own)?.place, "the sage worktrees folder", `own worktree: git ${form}`);
    assert.equal(write(`git -C ${other} ${form}`)?.place, "the sage worktrees folder", `another task's worktree: git ${form}`);
  }
  const scratch = mkdtempSync(join(tmpdir(), "sage-t1485-head-"));
  try {
    git("-C", project, "worktree", "add", "-q", "--detach", join(scratch, "head"), "HEAD");
    for (const form of forms) assert.equal(write(`git -C ${join(scratch, "head")} ${form}`), undefined, `scratch worktree: git ${form}`);
  } finally {
    git("-C", project, "worktree", "remove", "--force", join(scratch, "head"));
    rmSync(scratch, { recursive: true, force: true });
  }
});

test("T1485: the stop check names each checkout whose HEAD or git status changed since the start, and never throws", () => {
  const before = core.checkoutMarks(project, "claude/t1");
  assert.deepEqual(Object.keys(before).sort(), [own, project].sort(), "the main checkout and the task's branch worktree");
  assert.deepEqual(core.changedCheckouts(before), [], "nothing changed");
  writeFileSync(join(project, "stray.txt"), "x");
  assert.deepEqual(core.changedCheckouts(before), [project], "a new file in the main checkout");
  rmSync(join(project, "stray.txt"));
  assert.deepEqual(core.changedCheckouts(before), [], "the file is gone again: the check does not see an undone write");
  git("-C", own, "commit", "-q", "--allow-empty", "-m", "a reviewer's commit");
  assert.deepEqual(core.changedCheckouts(before), [own], "a commit in the task's worktree");
  writeFileSync(join(project, "a.js"), "y\n");
  const edited = core.checkoutMarks(project, "claude/t1");
  writeFileSync(join(project, "a.js"), "z\n");
  assert.deepEqual(core.changedCheckouts(edited), [], "a second edit of a changed file is a known blind spot");
  git("-C", project, "checkout", "-q", "a.js");
  assert.deepEqual(core.checkoutMarks(join(base, "not-a-checkout"), "claude/t1"), {}, "no git checkout: no marks");
  assert.deepEqual(core.changedCheckouts({ [join(base, "gone")]: "x" }), [], "a folder that git cannot read is no finding");
  assert.deepEqual(core.changedCheckouts(undefined), []);
});
