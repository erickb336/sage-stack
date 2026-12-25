import { tempDir } from "./test-env.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { docsOnly } from "../plugins/sage/core/docs-only.mjs";
import { keepReport, logbookView } from "../plugins/sage/skills/sage/sage.mjs";
import { backed } from "./verdict-backing.mjs";

const TOOL = fileURLToPath(new URL("../plugins/sage/skills/sage/sage.mjs", import.meta.url));
const DOCS = /^T1 may merge: [0-9a-f]{7} is docs-only: (?:the one file|each of the \d+ files) that it changes since its merge base with origin\/main is /;

function repo(t, { origin = true } = {}) {
  const dir = tempDir("sage-docs-only-", t);
  const project = join(dir, "project");
  execFileSync("git", ["init", "-q", "-b", "main", project]);
  const git = (...args) => execFileSync("git", ["-C", project, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const work = (files, gone = []) => {
    for (const [name, text] of Object.entries(files)) mkdirSync(dirname(join(project, name)), { recursive: true }), writeFileSync(join(project, name), text);
    for (const name of gone) git("rm", "-q", name);
    git("add", "-A");
    git("commit", "-q", "-m", "work");
    return git("rev-parse", "HEAD");
  };
  work({ "src/app.js": "app\n", "README.md": "start\n" });
  const fetch = () => git("update-ref", "refs/remotes/origin/main", "main");
  if (origin) fetch();
  git("checkout", "-q", "-b", "sage/t1");
  return { dir, project, git, work, fetch };
}

function world(t, { size = "large", risk = ["--risk", "input"], origin = true } = {}) {
  const { dir, project, git, work, fetch } = repo(t, { origin });
  const env = { ...process.env, HOME: join(dir, "home"), SAGE_HOME: join(dir, "sage") };
  const run = (...args) => spawnSync(process.execPath, [TOOL, ...args, "--project", project], { encoding: "utf8", env, timeout: 60_000 });
  const cli = (...args) => {
    const r = run(...args);
    if (r.status) throw Error(`sage ${args.join(" ")} failed: ${r.stderr}`);
    return r.stdout.trim();
  };
  const ok = (...args) => cli(...backed(args, { cli, keep: (fields) => keepReport(project, fields, env) }));
  cli("init");
  ok("task", "add", "--name", tname(), "--priority", "P2", "--title", "t", "--size", size, ...risk);
  ok("task", "T1", "set", "branch=sage/t1", "pr=41");
  const skipsDesign = size === "large" ? ["--why", "the test skips the design step"] : [];
  for (const state of ["briefed", "building", "reviewing"]) ok("task", "T1", "set", `state=${state}`, ...(state === "briefed" ? skipsDesign : []));
  return {
    project, git, work, fetch, ok, cli, run,
    leadSees: (sha) => logbookView(project, env).cleanCycles("T1", sha),
    checked: (sha) => ok("verdict", "T1", "--sha", sha, "--kind", "checks-pass", "--cycle", "1", "--pr", "41"),
    check: (sha) => cli("merge-check", "--sha", sha, "--pr", "41"),
    refused: (sha) => {
      const r = run("merge-check", "--sha", sha, "--pr", "41");
      assert.equal(r.status, 1, `merge-check should refuse ${sha}, printed: ${r.stdout}`);
      return r.stderr.trim();
    },
  };
}

test("a document-only change that delivers an agent duty waits for evidence on its reviewed head", t => {
  const harbor = world(t);
  harbor.cli("config", "docs_paths=AGENTS.md");
  const head = harbor.work({ "AGENTS.md": "Never publish an empty release.\n" });
  harbor.checked(head);
  assert.match(harbor.refused(head), /AGENTS\.md:1.*evidence/i);
});

test("T1239: a docs-only head of a large task with a risk flag merges on checks-pass alone, and the message says why", (t) => {
  const w = world(t);
  const head = w.work({ "docs/guide.md": "how\n", "README.md": "more\n", "packages/x/docs/deep/page.rst": "deep\n", "plugins/sage/license": "MIT\n", "Changelog.rst": "1.0\n", "notes/CONTRIBUTING": "be kind\n" });
  const before = w.refused(head);
  assert.match(before, /^sage: T1: chief's step: checks-pass \(no checks-pass on this SHA\)\. .* [0-9a-f]{7} is docs-only: each of the 6 files .* no review cycle\.$/, "the read form that the lead runs before any verdict names the head docs-only, with the chief's step as its only gap");
  w.checked(head);
  const said = w.check(head);
  assert.match(said, DOCS);
  assert.match(said, /each of the 6 files/);
});

test("T1239: one file that is not documentation brings back the task's clean cycles: code, a skill, an agent file, a principle, markdown elsewhere", (t) => {
  const w = world(t);
  const docs = w.work({ "docs/guide.md": "how\n" });
  w.checked(docs);
  assert.match(w.check(docs), DOCS, "the docs-only head merges");
  for (const file of ["src/app.js", "packages/sage-claude/skills/report/SKILL.md", "packages/sage-claude/agents/lead.md", "principles/prove-it-works.md", "notes.md"]) {
    w.git("reset", "-q", "--hard", docs);
    const head = w.work({ [file]: "changed\n" });
    w.checked(head);
    assert.match(w.refused(head), /^sage: T1: 0 of 2 clean cycles on this SHA; never recorded: review-clean, security-clean, ux-clean, qa-pass\./, `${file} is not documentation, so the large task with a risk flag needs its 2 cycles`);
    assert.doesNotMatch(w.refused(head), /docs-only/);
  }
});

test("T1239: a rename or a deletion counts by its old path too: a move from src/ into docs/ is not docs-only", (t) => {
  const w = world(t);
  const moved = w.work({ "docs/app.js": "app\n" }, ["src/app.js"]);
  w.checked(moved);
  assert.match(w.refused(moved), /^sage: T1: 0 of 2 clean cycles on this SHA/);
  w.git("reset", "-q", "--hard", "main");
  const docsMove = w.work({ "docs/readme-old.md": "start\n" }, ["README.md"]);
  w.checked(docsMove);
  assert.match(w.check(docsMove), DOCS, "a move between two documentation paths stays docs-only");
});

test("T1239: open findings still block a docs-only head", (t) => {
  const w = world(t);
  const head = w.work({ "docs/guide.md": "how\n" });
  w.checked(head);
  assert.match(w.check(head), DOCS);
  w.cli("finding", "add", "T1", "--source", "checks", "--severity", "medium", "--summary=wrong-link");
  assert.match(w.refused(head), /^sage: T1 has open findings: F-T1-1\. .* is docs-only/);
});

test("T1239: docs_paths widens the documentation files of one project", (t) => {
  const w = world(t);
  const head = w.work({ "guides/start.txt": "go\n", "docs/a.md": "a\n" });
  w.checked(head);
  assert.match(w.refused(head), /^sage: T1: 0 of 2 clean cycles on this SHA/, "guides/ is not documentation by default");
  assert.equal(w.cli("config", "docs_paths=guides/**, **/*.adoc"), "name= archived=no start=normal docs_paths=guides/**,**/*.adoc");
  const said = w.check(head);
  assert.match(said, DOCS);
  assert.match(said, / is a match of the project's docs_paths or a \.md, /);
  assert.equal(w.cli("config", "docs_paths="), "name= archived=no start=normal");
  assert.match(w.refused(head), /^sage: T1: 0 of 2 clean cycles on this SHA/, "an empty docs_paths removes the globs");
});

test("T1239: when git gives no diff (no origin/main) the merge check keeps today's rules", (t) => {
  const w = world(t, { origin: false });
  const head = w.work({ "docs/guide.md": "how\n" });
  w.checked(head);
  assert.match(w.refused(head), /^sage: T1 has 2 gaps on this SHA:\n- T1: 0 of 2 clean cycles on this SHA/, "no origin/main: no merge base, so no docs-only");
  w.fetch();
  assert.match(w.check(head), DOCS, "with origin/main the same head is docs-only");
});

test("T1239: a docs-only head moves to verified with checks-pass alone", (t) => {
  const w = world(t);
  const head = w.work({ "docs/guide.md": "how\n" });
  w.checked(head);
  w.ok("task", "T1", "set", "state=verifying");
  assert.match(w.ok("task", "T1", "set", "state=verified"), /^T1 verified/);
});

test("T813: a step that the chief adds with task set holds a docs-only head too; the same step from task add does not", (t) => {
  const w = world(t, { size: "small", risk: ["--add", "ux-review", "--why", "a page"] });
  const head = w.work({ "docs/guide.md": "how\n" });
  w.checked(head);
  assert.match(w.check(head), DOCS, "task add acts as before");
  w.ok("task", "T1", "set", "add=security-review", "--why", "the page shows a token");
  assert.match(w.refused(head), /^sage: T1: 0 of 1 clean cycles on this SHA; never recorded: security-clean\. .* is docs-only: .* and each of its clean cycles needs only security-review, which the chief added to the task\.$/);
  assert.equal(w.leadSees(head), 0, "a lead does not move it to verifying yet");
  w.ok("task", "T1", "set", "state=verifying");
  assert.match(w.run("task", "T1", "set", "state=verified").stderr, /T1 is not verified on .*never recorded: security-clean/);
  w.ok("verdict", "T1", "--sha", head, "--kind", "security-clean", "--cycle", "1", "--pr", "41");
  assert.equal(w.check(head), "T1 may merge: 1 clean cycle on this SHA");
  assert.equal(w.leadSees(head), 1);
  assert.match(w.ok("task", "T1", "set", "state=verified"), /^T1 verified/);
});

test("T813: the cycles of the commit before a clean merge of main carry only with the verdict of the added step", (t) => {
  const w = world(t, { size: "small", risk: [] });
  const verdict = (sha, kind) => w.ok("verdict", "T1", "--sha", sha, "--kind", kind, "--cycle", "1", "--pr", "41");
  const reviewed = w.work({ "src/new.js": "new\n" });
  for (const kind of ["review-clean", "qa-pass"]) verdict(reviewed, kind);
  w.git("checkout", "-q", "main");
  w.work({ "src/other.js": "other\n" });
  w.fetch();
  w.git("checkout", "-q", "sage/t1");
  w.git("merge", "-q", "--no-edit", "main");
  const head = w.git("rev-parse", "HEAD");
  w.checked(head);
  assert.match(w.check(head), /^T1 may merge: 1 clean cycle, cycles carried from /);
  w.ok("task", "T1", "set", "add=ux-review", "--why", "a new line");
  assert.match(w.refused(head), /^sage: T1: 0 of 1 clean cycles on this SHA; never recorded: review-clean, ux-clean, qa-pass\./);
  verdict(reviewed, "ux-clean");
  assert.match(w.check(head), /^T1 may merge: 1 clean cycle, cycles carried from /);
});

test("T813: a step that joins another task does not hold a docs-only head", (t) => {
  const w = world(t, { size: "small", risk: ["--add", "ux-review", "--why", "a page"] });
  w.ok("task", "add", "--name", tname(), "--priority", "P2", "--title", "t", "--size", "small");
  w.ok("task", "T2", "set", "add=ux-review", "--why", "r");
  const head = w.work({ "docs/guide.md": "how\n" });
  w.checked(head);
  assert.match(w.check(head), DOCS);
});

test("T813: a step that joins in the same command as the move to verified counts at once on a docs-only head", (t) => {
  const w = world(t, { size: "small", risk: [] });
  const head = w.work({ "docs/guide.md": "how\n" });
  w.checked(head);
  assert.match(w.run("task", "T1", "set", "add=ux-review", "state=verified", "--why", "r").stderr, /T1 is not verified on .*never recorded: ux-clean/);
  assert.match(w.cli("task", "T1"), /^T1 reviewing .* route build,code-review,qa /);
});

function docsOnlyEachAlone(t, paths) {
  const r = repo(t), start = r.git("rev-parse", "HEAD");
  return Object.fromEntries(paths.map((path) => {
    r.git("reset", "-q", "--hard", start);
    return [path, docsOnly(r.project, r.work({ [path]: "x\n" })).only];
  }));
}

test("T1239 F-T1239-1, -2, -4, -5, -13: documentation is a README, CHANGELOG, LICENSE or CONTRIBUTING name, or a text or picture file under a docs folder; never code, config, MDX or a dot folder", (t) => {
  const paths = {
    ".github/workflows/changelog.yml": false, "scripts/changelog.mjs": false, "src/License.ts": false, ".husky/readme": false, "src/Readme.tsx": false, ".github/README.md": false, "README.en.md": false,
    "app/docs/page.tsx": false, "src/docs/handler.js": false, ".github/actions/docs/action.yml": false, "packages/x/hooks/docs/guard.mjs": false, "docs/conf.py": false, "docs/hooks.py": false, "docs/mkdocs.yml": false, "docs/page.mdx": false, ".github/docs/guide.md": false,
    "docs/CMakeLists.txt": false, "docs/requirements.txt": false, "packages/x/docs/deep/page.txt": false, "README.txt": true, "docs/LICENSE.txt": true, "notes/changelog.txt": true,
    ...Object.fromEntries(["docs/guide/using-sage.md", "docs/README.md", "docs/assets/hero-dark.svg", "docs/assets/board.png", "docs/assets/tour.gif", "README.md", "CONTRIBUTING.md", "CHANGELOG.md", "LICENSE", "plugins/sage/LICENSE", "principles/README.md", "packages/x/docs/deep/page.rst", "Changelog.rst", "notes/CONTRIBUTING", "LICENSE.txt", "docs/README.txt"].map((path) => [path, true])),
  };
  assert.deepEqual(docsOnlyEachAlone(t, Object.keys(paths)), paths);
});

test("T1239 F-T1239-4: a symlink or a submodule entry is not documentation, also as docs/*.md", (t) => {
  const r = repo(t), start = r.git("rev-parse", "HEAD"), page = r.work({ "docs/guide.md": "how\n" });
  assert.equal(docsOnly(r.project, page).only, true, "the page alone is docs-only");
  symlinkSync("../src/app.js", join(r.project, "docs/link.md"));
  assert.equal(docsOnly(r.project, r.work({})).only, false, "a symlink under docs/");
  r.git("reset", "-q", "--hard", page);
  r.git("update-index", "--add", "--cacheinfo", `160000,${start},docs/sub.md`);
  r.git("commit", "-q", "-m", "submodule");
  assert.equal(docsOnly(r.project, r.git("rev-parse", "HEAD")).only, false, "a submodule entry under docs/");
});

function mainNewerThanOrigin(t) {
  const w = world(t);
  w.git("checkout", "-q", "main");
  w.work({ "src/app.js": "app v2\n" });
  w.git("checkout", "-q", "sage/t1");
  return w;
}

test("T1239 F-T1239-6: with a stale origin/main, a merge of the newer main that keeps the old code is not docs-only", (t) => {
  const w = mainNewerThanOrigin(t);
  w.git("merge", "-q", "-s", "ours", "-m", "merge main, keep the old app", "main");
  const head = w.work({ "docs/guide.md": "how\n" });
  w.checked(head);
  assert.match(w.refused(head), /^sage: T1: 0 of 2 clean cycles on this SHA/);
});

test("T1239 F-T1239-6: with a stale origin/main, a branch on the newer main whose commit undoes its code is not docs-only", (t) => {
  const w = mainNewerThanOrigin(t);
  w.git("reset", "-q", "--hard", "main");
  const head = w.work({ "src/app.js": "app\n", "docs/guide.md": "how\n" });
  w.checked(head);
  assert.match(w.refused(head), /^sage: T1: 0 of 2 clean cycles on this SHA/);
});

test("T1239 F-T1239-6: a docs branch that merges a fetched main stays docs-only", (t) => {
  const w = world(t);
  w.work({ "docs/guide.md": "how\n" });
  w.git("checkout", "-q", "main");
  w.work({ "src/app.js": "app v2\n" });
  w.fetch();
  w.git("checkout", "-q", "sage/t1");
  w.git("merge", "-q", "-m", "merge main", "main");
  const head = w.git("rev-parse", "HEAD");
  w.checked(head);
  assert.match(w.check(head), DOCS);
});

test("T1239 F-T1239-10, F-T1239-3: docs_paths refuses a glob, or globs together, that match every file, and keeps the earlier value; a narrow value passes", (t) => {
  const w = world(t);
  w.cli("config", "docs_paths=guides/**");
  for (const glob of ["**", "**/*", "guides/**,**", "**/**/*", "*,*/**", "*,*/*,*/*/*", "*,**/*.*", "**/*.*"]) {
    const r = w.run("config", `docs_paths=${glob}`);
    assert.equal(r.status, 1, `docs_paths=${glob} is refused`);
    assert.match(r.stderr, /matches every file, so every pull request would merge with no review\. Nothing changed\./);
  }
  assert.equal(w.cli("config", "docs_paths=guides/**"), "name= archived=no start=normal docs_paths=guides/**", "the earlier value stays");
  assert.equal(w.cli("config", "docs_paths=*"), "name= archived=no start=normal docs_paths=*", "* alone matches only the top folder, so it stays allowed");
});

test("T1239 F-T1239-12: an executable file is never documentation, also a README, CHANGELOG, LICENSE or CONTRIBUTING name or a docs page", (t) => {
  const r = repo(t), start = r.git("rev-parse", "HEAD");
  const executable = (path, globs) => {
    r.git("reset", "-q", "--hard", start);
    assert.equal(docsOnly(r.project, r.work({ [path]: "x\n" }), globs).only, true, `${path} as a plain file is docs-only`);
    chmodSync(join(r.project, path), 0o755);
    return docsOnly(r.project, r.work({}), globs).only;
  };
  const paths = ["scripts/changelog", "bin/README", "LICENSE", "notes/CONTRIBUTING.md", "docs/guide.md", "README.md"];
  assert.deepEqual(Object.fromEntries(paths.map((path) => [path, executable(path)])), Object.fromEntries(paths.map((path) => [path, false])));
  assert.equal(executable("guides/run", "guides/**"), false, "a docs_paths glob admits no executable file");
});

test("T1239 F-T1239-16: no docs_paths glob admits a file in a dot folder", (t) => {
  const r = repo(t), start = r.git("rev-parse", "HEAD");
  const cases = [[".github/workflows/ci.yml", ".github/**"], [".github/workflows/ci.yml", ".*/**"], ["guides/.hooks/pre-commit.md", "guides/**"], [".husky/pre-push", "*/**"]];
  for (const [path, globs] of cases) {
    r.git("reset", "-q", "--hard", start);
    assert.equal(docsOnly(r.project, r.work({ [path]: "x\n" }), globs)?.only, false, `docs_paths=${globs} makes ${path} docs-only`);
  }
  r.git("reset", "-q", "--hard", start);
  assert.equal(docsOnly(r.project, r.work({ "guides/start.sh": "x\n" }), "guides/**").only, true, "the same kind of glob still admits a file outside dot folders");
});
