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
    `node -e "require('fs').writeFileSync('a.js', 'y')"`, "echo x > $OUT/a.txt", "perl -pi -e s/x/y/ $F", `awk '{print > "out.txt"}' a.js`,
    "tar -xf files.tar -C $D", "xargs rm -f < list.txt", "find $D -name '*.tmp' -delete", "find $D -name '*.js' -exec rm {} +", "git -C $WT reset --hard", "git --work-tree=$WT checkout .",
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

const scratch = join(base, "scratch");
mkdirSync(scratch);
const PROGRAMS = [
  ["install -m 600 /tmp/x ~/.ssh/config", "~/.ssh", `install -m 600 /tmp/x ${scratch}/config`, "install -m 600 /tmp/x $F"],
  ["dd if=/tmp/x of=~/.ssh/config", "~/.ssh", `dd if=/tmp/x of=${scratch}/config`, "dd if=/tmp/x of=$F"],
  ["ln -sfn /tmp/R/plugin ~/.claude/plugins", "~/.claude", `ln -sfn /tmp/R/plugin ${scratch}/plugins`, "ln -sfn /tmp/R/plugin $F"],
  ["ln -sf /tmp/x ~/.claude/settings.json", "~/.claude", `ln -sf /tmp/x ${scratch}/settings.json`, "ln -sf /tmp/x $F"],
  ["unlink a.js", "the project's checkout", `unlink ${scratch}/a.js`, "unlink $F"],
  ["truncate -s 0 ~/.claude/settings.json", "~/.claude", `truncate -s 0 ${scratch}/settings.json`, "truncate -s 0 $F"],
  [`find ${other} -name '*.js' -delete`, "the sage worktrees folder", `find ${scratch} -name '*.js' -delete`, "find $D -name '*.js' -delete"],
  ["find . -name '*.orig' -delete", "the project's checkout", ["find . -name '*.orig' -delete", scratch], "find $D -name '*.orig' -delete"],
  ["find . -name '*.orig' -exec rm {} +", "the project's checkout", ["find . -name '*.orig' -exec rm {} +", scratch], "find $D -name '*.orig' -exec rm {} +"],
  ["perl -pi -e s/a/b/ ~/.zshrc", "~/.zshrc", `perl -pi -e s/a/b/ ${scratch}/zshrc`, "perl -pi -e s/a/b/ $F"],
  ["perl -pi -e s/a/b/ a.js", "the project's checkout", ["perl -pi -e s/a/b/ a.js", scratch], "perl -pi -e s/a/b/ $F"],
  ["patch -p1 < /tmp/fix.diff", "the project's checkout", ["patch -p1 < /tmp/fix.diff", scratch], "patch -p1 -d $D < /tmp/fix.diff"],
  ["unzip -d ~/.claude/skills x.zip", "~/.claude", `unzip -d ${scratch}/skills x.zip`, "unzip -d $D x.zip"],
  ["unzip -o a.zip", "the project's checkout", ["unzip -o a.zip", scratch], "unzip -o a.zip -d $D"],
  ["tar -xzf x.tgz -C ~/.codex", "~/.codex", `tar -xzf x.tgz -C ${scratch}`, "tar -xzf x.tgz -C $D"],
  ["tar -xzf a.tgz", "the project's checkout", ["tar -xzf a.tgz", scratch], "tar -xzf a.tgz -C $D"],
  [`rsync -a --delete /tmp/R/head/ ${other}/`, "the sage worktrees folder", `rsync -a --delete /tmp/R/head/ ${scratch}/`, "rsync -a --delete /tmp/R/head/ $D/"],
  ["sort -o ~/.zshrc ~/.zshrc", "~/.zshrc", `sort -o ${scratch}/zshrc ~/.zshrc`, "sort -o $F ~/.zshrc"],
  ["shred -u ~/.ssh/id_rsa", "~/.ssh", `shred -u ${scratch}/id_rsa`, "shred -u $F"],
  ["rm -f ~/.ssh/*", "~/.ssh", `rm -f ${scratch}/*`, "rm -f $D/*"],
  ["gawk -i inplace '{print}' a.js", "the project's checkout", `gawk -i inplace '{print}' ${scratch}/a.js`, "gawk -i inplace '{print}' $F"],
];

test("F-T1485-2, F-T1485-6: each write program with a literal target in a protected place is refused; into scratch or with a variable target it passes", () => {
  for (const [command, name, intoScratch, variable] of PROGRAMS) {
    assert.equal(write(command)?.place, name, command);
    const inScratch = Array.isArray(intoScratch) ? `cd ${intoScratch[1]} && ${intoScratch[0]}` : intoScratch;
    assert.equal(write(inScratch), undefined, inScratch);
    assert.equal(write(variable), undefined, variable);
  }
  for (const command of ["tar -tzf a.tgz", "unzip -l a.zip", "sort -o /dev/stdout a.js", "patch --dry-run -p1 < /tmp/fix.diff", "perl -ne print a.js", "find . -name '*.js' -exec grep -l x {} +"])
    assert.equal(write(command), undefined, `${command} writes nothing`);
  for (const command of [`cp -d a.js ${scratch}/a.js`, `rsync -a ./ ${scratch}/copy/`, `tar -czf ${scratch}/a.tgz .`, `ln -s ${project}/a.js ${scratch}/link`, `install -m 644 a.js ${scratch}/a.js`])
    assert.equal(write(command), undefined, `${command} only reads the checkout`);
  assert.equal(write("install -d ~/.ssh/keys")?.place, "~/.ssh", "install -d makes each folder it names");
});

const URL = "https://example.invalid/x";
const ROUND_3 = [
  ["perl -0pi -e s/x/y/ ~/.zshrc", "~/.zshrc", `perl -0pi -e s/x/y/ ${scratch}/zshrc`, "perl -0pi -e s/x/y/ $F"],
  ["perl -lpi -e s/x/y/ a.js", "the project's checkout", ["perl -lpi -e s/x/y/ a.js", scratch], "perl -lpi -e s/x/y/ $F"],
  ["perl -0777 -pi -e s/x/y/ a.js", "the project's checkout", ["perl -0777 -pi -e s/x/y/ a.js", scratch], "perl -0777 -pi -e s/x/y/ $F"],
  ["ruby -0pi -e 'print' a.js", "the project's checkout", ["ruby -0pi -e 'print' a.js", scratch], "ruby -0pi -e 'print' $F"],
  ["scp /tmp/x ~/.ssh/authorized_keys", "~/.ssh", `scp /tmp/x ${scratch}/authorized_keys`, "scp /tmp/x $F"],
  [`wget -O a.js ${URL}`, "the project's checkout", `wget -O ${scratch}/a.js ${URL}`, `wget -O $F ${URL}`],
  [`wget -P ~/.claude ${URL}`, "~/.claude", `wget -P ${scratch} ${URL}`, `wget -P $D ${URL}`],
  [`wget ${URL}`, "the project's checkout", [`wget ${URL}`, scratch], `wget -P $D ${URL}`],
  ["ditto /tmp/x ~/.claude/plugins/x", "~/.claude", `ditto /tmp/x ${scratch}/x`, "ditto /tmp/x $D"],
  [`sqlite3 ~/.codex/state.sqlite "delete from threads"`, "~/.codex", `sqlite3 ${scratch}/state.sqlite "delete from threads"`, `sqlite3 $F "delete from threads"`],
  ["openssl rand -out ~/.ssh/k 32", "~/.ssh", `openssl rand -out ${scratch}/k 32`, "openssl rand -out $F 32"],
  ["openssl req -new -x509 -nodes -keyout ~/.ssh/k -out ~/.ssh/c", "~/.ssh", `openssl req -new -x509 -nodes -keyout ${scratch}/k -out ${scratch}/c`, "openssl req -new -x509 -nodes -keyout $F -out $F"],
  [`curl -O ${URL}`, "the project's checkout", [`curl -O ${URL}`, scratch], `curl -O --output-dir $D ${URL}`],
  [`curl -LO ${URL}`, "the project's checkout", [`curl -LO ${URL}`, scratch], `curl -LO --output-dir $D ${URL}`],
  [`curl --remote-name ${URL}`, "the project's checkout", [`curl --remote-name ${URL}`, scratch], `curl --remote-name --output-dir $D ${URL}`],
  [`curl -O --output-dir ~/.claude ${URL}`, "~/.claude", `curl -O --output-dir ${scratch} ${URL}`, `curl -O --output-dir $D ${URL}`],
  [`curl --retry-all-errors -o ~/.ssh/k ${URL}`, "~/.ssh", `curl --retry-all-errors -o ${scratch}/k ${URL}`, `curl --retry-all-errors -o $F ${URL}`],
];

test("F-T1485-25, F-T1485-28, F-T1485-29: bundled perl and ruby switches, wget, scp, ditto, sqlite3, openssl and curl -O are refused with a literal protected target; into scratch or with a variable target they pass", () => {
  for (const [command, name, intoScratch, variable] of ROUND_3) {
    assert.equal(write(command)?.place, name, command);
    const inScratch = Array.isArray(intoScratch) ? `cd ${intoScratch[1]} && ${intoScratch[0]}` : intoScratch;
    assert.equal(write(inScratch), undefined, inScratch);
    assert.equal(write(variable), undefined, variable);
  }
  for (const command of ["perl -0777 -ne print a.js", `wget -qO- ${URL}`, "wget --version", `curl -s ${URL}`, `curl -o - ${URL}`, "scp a.js host:/tmp/a.js", "sqlite3 -readonly app.db 'select 1'", "openssl dgst -sha256 a.js"])
    assert.equal(write(command), undefined, `${command} writes no file in the checkout`);
});

const OPENSSL = [
  "req -newkey rsa:2048 -nodes -keyout @/x -out @/y", "req -x509 -newkey rsa:2048 -nodes -keyout @/k -out @/c -subj /CN=x",
  "genpkey -algorithm RSA -out @/k", "genpkey -algorithm RSA --out @/k", "genpkey -algorithm RSA --out=@/k", "genpkey -algorithm RSA -out=@/k",
  "ecparam -name prime256v1 -genkey -out @/k", "x509 -req -in a.csr -signkey k.pem -days 1 -out @/c", "req -key k.pem -new -out @/r",
  "genrsa -out @/k 2048", "rand 32 -out @/k", "enc -aes-256-cbc -K 00 -iv 00 -in a.js -out @/k", "pkcs12 -export -in c.pem -inkey k.pem -out @/p -passout pass:",
  "rand -writerand @/r 4", "genpkey -algorithm RSA -outpubkey @/p", "s_client -connect example.invalid:443 -sess_out @/s",
  "s_client -connect example.invalid:443 -keylogfile @/s", "ca -config c.cnf -in a.csr -outdir @",
];

test("F-T1485-33, F-T1485-36: an openssl output option anywhere in the command (after the value of an option that the reader does not know, or after an operand, which LibreSSL reads) is refused into a protected place, and passes into scratch or with a variable", () => {
  for (const form of OPENSSL) {
    assert.equal(write(`openssl ${form.replaceAll("@", "~/.ssh")}`)?.place, "~/.ssh", form);
    assert.equal(write(`openssl ${form.replaceAll("@", "out")}`)?.place, "the project's checkout", `${form} into the checkout`);
    assert.equal(write(`openssl ${form.replaceAll("@", scratch)}`), undefined, `${form} into scratch`);
    assert.equal(write(`openssl ${form.replaceAll("@", "$D")}`), undefined, `${form} with a variable`);
  }
  for (const command of ["openssl x509 -in a.pem -noout -text", "openssl req -in a.csr -noout -text", "openssl dgst -sha256 a.js", "openssl s_client -connect example.invalid:443", "openssl genrsa 2048", "openssl dgst -sha256 -- -out ~/.ssh/k"])
    assert.equal(write(command), undefined, `${command} writes no file`);
});

const SAMPLES = {
  ac: "ac ~/.ssh/k x", "add-content": "add-content ~/.ssh/k x", awk: "awk -i inplace '{print}' ~/.ssh/k", chflags: "chflags hidden ~/.ssh/k", chgrp: "chgrp staff ~/.ssh/k",
  chmod: "chmod 600 ~/.ssh/k", chown: "chown me ~/.ssh/k", "copy-item": "copy-item /tmp/x ~/.ssh/k", cp: "cp /tmp/x ~/.ssh/k", curl: `curl -o ~/.ssh/k ${URL}`,
  dd: "dd if=/tmp/x of=~/.ssh/k", del: "del ~/.ssh/k", ditto: "ditto /tmp/x ~/.ssh/k", find: "find ~/.ssh -delete", gawk: "gawk -i inplace '{print}' ~/.ssh/k",
  gh: "gh run download 1 -D ~/.ssh", git: "git -C ~/.ssh reset --hard", gsed: "gsed -i s/x/y/ ~/.ssh/k", gsort: "gsort -o ~/.ssh/k a.js", install: "install /tmp/x ~/.ssh/k",
  less: "less -o ~/.ssh/k a.js", link: "link /tmp/x ~/.ssh/k", ln: "ln -s /tmp/x ~/.ssh/k", mawk: "mawk -i inplace '{print}' ~/.ssh/k", "move-item": "move-item /tmp/x ~/.ssh/k",
  mv: "mv /tmp/x ~/.ssh/k", nawk: "nawk -i inplace '{print}' ~/.ssh/k", "new-item": "new-item ~/.ssh/k", ni: "ni ~/.ssh/k", openssl: "openssl rand -out ~/.ssh/k 32",
  "out-file": "out-file ~/.ssh/k", patch: "patch ~/.ssh/k /tmp/fix.diff", perl: "perl -pi -e s/x/y/ ~/.ssh/k", "remove-item": "remove-item ~/.ssh/k", "rename-item": "rename-item ~/.ssh/k j",
  rm: "rm ~/.ssh/k", rmdir: "rmdir ~/.ssh/k", rsync: "rsync /tmp/x ~/.ssh/k", ruby: "ruby -pi -e x ~/.ssh/k", sc: "sc ~/.ssh/k x", scp: "scp /tmp/x ~/.ssh/k",
  sed: "sed -i '' s/x/y/ ~/.ssh/k", "set-content": "set-content ~/.ssh/k x", shred: "shred ~/.ssh/k", sort: "sort -o ~/.ssh/k a.js", sponge: "sponge ~/.ssh/k",
  sqlite3: `sqlite3 ~/.ssh/k "delete from t"`, tar: "tar -xf /tmp/x.tar -C ~/.ssh", tee: "tee ~/.ssh/k", touch: "touch ~/.ssh/k", truncate: "truncate -s 0 ~/.ssh/k",
  uniq: "uniq a.js ~/.ssh/k", unlink: "unlink ~/.ssh/k", unzip: "unzip -d ~/.ssh /tmp/x.zip", wget: `wget -O ~/.ssh/k ${URL}`,
};

test("F-T1485-28: every program that a write rule names has a target reader, so a literal target in a protected place is refused", async () => {
  const passed = Object.entries(SAMPLES).filter(([, command]) => write(command)?.place !== "~/.ssh").map(([program]) => program);
  assert.deepEqual(passed, [], "each of these programs wrote into ~/.ssh and passed");
  const { WRITE_PROGRAMS } = await import("../packages/sage-core/shell-write-policy.mjs");
  assert.deepEqual(Object.keys(SAMPLES).sort(), WRITE_PROGRAMS, "each program that a write rule names needs a sample here");
  for (const command of [`node -e "require('fs').writeFileSync('a.js', 'y')"`, `python3 -c 'open("a.js", "w").write("y")'`])
    assert.equal(write(command), undefined, `${command}: the target is inside code, so the hook cannot tell it`);
});

test("F-T1485-7, F-T1485-12: git with --work-tree or --git-dir is refused at those folders, in the main checkout and in a task worktree", () => {
  for (const [command, cwd, name] of [
    ["git --work-tree=. checkout -- .", project, "the project's checkout"],
    ["git --work-tree=. checkout -- .", own, "the sage worktrees folder"],
    [`git --work-tree=${other} checkout .`, project, "the sage worktrees folder"],
    [`git --git-dir=${project}/.git --work-tree=${project} reset --hard`, own, "the project's checkout"],
    [`git --git-dir ${project}/.git --work-tree ${other} reset --hard`, project, "the sage worktrees folder"],
    ["git --git-dir=.git reset --hard", project, "the project's checkout"],
    ["git config -f ~/.ssh/config core.sshCommand x", project, "~/.ssh"],
  ]) assert.equal(write(command, cwd)?.place, name, `${command} in ${cwd}`);
  assert.equal(write("git --work-tree=$WT --git-dir=$GD reset --hard"), undefined, "a variable folder: the hook cannot tell");
  for (const command of ["git config --global user.email x@example.invalid", "git config --global core.hooksPath /tmp/h", "echo x >> ~/.gitconfig", "git config --file=$HOME/.gitconfig user.name x"])
    assert.equal(write(command)?.place, "~/.gitconfig", command);
  for (const command of ["echo x > ~/.config/git/config", "cp /tmp/x ~/.config/git/ignore", "git config -f ~/.config/git/config user.name x"])
    assert.equal(write(command)?.place, "~/.config/git", command);
  for (const command of ["git config --global --get user.email", "git config --global --list", "cat ~/.gitconfig", "git config -f ~/.config/git/config --get user.name"])
    assert.equal(write(command), undefined, `${command} only reads the git settings`);
});

test("F-T1485-3: a quoted path with [ ] { } ~ or ! is literal, and is refused in the checkout", () => {
  mkdirSync(join(project, "app", "[id]"), { recursive: true });
  for (const command of ["cp /tmp/x 'app/[id]/page.tsx'", "sed -i '' s/x/y/ 'app/[id]/page.tsx'", "echo x > 'app/[id]/page.tsx'", "touch 'notes{1}~!'"])
    assert.equal(write(command)?.place, "the project's checkout", command);
  assert.equal(write(`cp /tmp/x '${scratch}/[id].tsx'`), undefined, "a quoted bracket path in scratch passes");
});

test("F-T1485-9: the refusal names the protected place and the scratch way, and never says that a command the hook cannot tell passes", () => {
  const text = core.readOnlyShell("qa", write("cp /tmp/x ~/.codex/config.toml"));
  assert.match(text, /it writes into ~\/\.codex\./);
  assert.match(text, /A write into your scratch folder in the temp folder passes/);
  assert.doesNotMatch(text, /cannot tell/);
});

test("T1499: a read-only role's file write (Claude's file tools and Codex's apply_patch) passes only in its scratch places: the temp folder and the logbook's run scratch folder, and for investigate its pages", () => {
  const away = "/sage-t1499-not-created", pagesRoot = join(away, "worktrees", "project-1", "pages");
  for (const role of ["qa", "investigate", "lead"]) {
    const scratch = core.readOnlyScratch(role, () => pagesRoot), file = (path) => core.readOnlyFile(role, "apply_patch", [path], project, scratch);
    for (const path of [join(base, "R1", "notes.md"), join(away, "worktrees", "project-1", "scratch", "R1", "probe.mjs")]) assert.equal(file(path), undefined, `${role}: ${path}`);
    assert.equal(file(join(pagesRoot, "T1", "research.md")) === undefined, role === "investigate", `${role}: its pages`);
    for (const path of ["a.js", join(project, "src", "a.js"), join(away, "worktrees", "project-1", "t2", "a.js"), join(away, "home", ".ssh", "k"), join(away, "home", ".sage", "p1", "tasks.tsv"), ""]) {
      assert.match(file(path) ?? "", new RegExp(`^in sage mode, the ${role} agent changes no project files, so its apply_patch of "[^"]*" is refused\\.`), `${role}: ${path}`);
    }
  }
  assert.match(core.readOnlyFile("qa", "Write", [], project, core.TEMP) ?? "", /its Write of "" is refused/, "a call with no path");
  assert.deepEqual(core.readOnlyScratch("qa", () => { throw Error("no logbook"); }), core.TEMP, "with no logbook, the temp folder alone");
});
