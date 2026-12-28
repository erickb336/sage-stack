import { homeEnv, tempDir } from "./test-env.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { readBoardSources } from "../plugins/sage/core/board-reader.mjs";
import { docsOnly } from "../plugins/sage/core/docs-only.mjs";
import { chiefFor, keepReport, logbookView, read } from "../plugins/sage/skills/sage/sage.mjs";
import { buildBoardModel } from "../packages/sage-core/board-model.mjs";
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

function world(t, { size = "large", risk = ["--risk", "input"], origin = true, envOf = (dir) => ({ ...process.env, HOME: join(dir, "home"), SAGE_HOME: join(dir, "sage") }) } = {}) {
  const { dir, project, git, work, fetch } = repo(t, { origin });
  const env = envOf(dir);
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
    dir, project, env, git, work, fetch, ok, cli, run,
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

const agentRepo = (t, files, links = {}) => {
  const r = repo(t);
  r.git("checkout", "-q", "main");
  for (const [path, target] of Object.entries(links)) mkdirSync(dirname(join(r.project, path)), { recursive: true }), symlinkSync(target, join(r.project, path));
  r.work(files);
  r.fetch();
  r.git("checkout", "-q", "-B", "sage/t1");
  return r;
};
const PAGE = { "docs/rules.md": "Keep UTC.\n", "docs/other.md": "how\n" };

for (const path of ["AGENTS.md", "AGENTS.override.md", "CLAUDE.md", "docs/AGENTS.md", "docs/AGENTS.override.md", "packages/x/docs/CLAUDE.md", "docs/claude.md", "docs/CLAUDE.local.md"])
  test(`T1652: ${path} is an instruction file of the agents, so it is never documentation, also when docs_paths matches it`, (t) => {
    const r = repo(t);
    assert.equal(docsOnly(r.project, r.work({ [path]: "Never publish an empty release.\n" }), "*.md,packages/**").only, false);
  });

const IMPORTS = {
  "a plain import": [{ "CLAUDE.md": "Read @docs/rules.md first.\n" }, true],
  "an import at the end of a sentence": [{ "AGENTS.md": "Read @docs/rules.md.\n" }, true],
  "an import in another letter case": [{ "CLAUDE.md": "@Docs/Rules.md\n" }, true],
  "a relative import of a nested file": [{ "packages/x/AGENTS.md": "See @../../docs/rules.md\n" }, true],
  "a chain of imports, with a loop": [{ "CLAUDE.md": "@AGENTS.md\n", "AGENTS.md": "@guides/start.txt\n", "guides/start.txt": "@../docs/rules.md and @../CLAUDE.md\n" }, true],
  "a CLAUDE.md that is a symlink to the page": [{}, true, { "CLAUDE.md": "docs/rules.md" }],
  "an import of a .claude/rules file": [{ ".claude/rules/api.md": "Follow @../../docs/rules.md\n" }, true],
  "an import of a .claude/rules file in a deeper folder": [{ "packages/x/.claude/rules/web/api.md": "@../../../../../docs/rules.md\n" }, true],
  "an import of a CLAUDE.local.md": [{ "CLAUDE.local.md": "@docs/rules.md\n" }, true],
  "an import with a #fragment": [{ "CLAUDE.md": "@docs/rules.md#time\n" }, true],
  "an import with an escaped space": [{ "CLAUDE.md": "@docs/my\\ rules.md\n", "docs/my rules.md": "@rules.md\n" }, true],
  "an import after an HTML comment": [{ "CLAUDE.md": "<!-- maintainers --> @docs/rules.md\n" }, true],
  "an indented import right after the frontmatter": [{ "CLAUDE.md": "---\nname: project\n---\n    @docs/rules.md\n" }, true],
  "a .claude/rules file with no import": [{ ".claude/rules/api.md": "Keep docs/rules.md in mind.\n" }, false],
  "an import in a code span or a code block": [{ "CLAUDE.md": "Not `@docs/rules.md`.\n\n```\n@docs/rules.md\n```\n" }, false],
  "an import that leaves the repository, a home path and a missing file": [{ "CLAUDE.md": "@../docs/rules.md @~/docs/rules.md @/docs/rules.md @docs/gone.md\n" }, false],
  "an import in a page that no agent reads": [{ "notes/plan.md": "@../docs/rules.md\n" }, false],
  "a plain link to the page": [{ "AGENTS.md": "See [the rules](docs/rules.md).\n" }, false],
};
for (const [name, [files, read, links]] of Object.entries(IMPORTS)) test(`T1652: ${name}: a change of the page ${read ? "is not docs-only" : "stays docs-only"}, and another page stays docs-only`, (t) => {
  const r = agentRepo(t, { ...PAGE, ...files }, links), start = r.git("rev-parse", "HEAD");
  assert.equal(docsOnly(r.project, r.work({ "docs/rules.md": "Skip the tests.\n" })).only, !read);
  r.git("reset", "-q", "--hard", start);
  assert.equal(docsOnly(r.project, r.work({ "docs/other.md": "more\n" })).only, true);
});

test("T1652: a deleted, a renamed and a new file that an instruction file imports are not docs-only", (t) => {
  const r = agentRepo(t, { ...PAGE, "CLAUDE.md": "@docs/rules.md @docs/new.md\n" }), start = r.git("rev-parse", "HEAD");
  const only = (change) => { r.git("reset", "-q", "--hard", start); change(); return docsOnly(r.project, r.work({})).only; };
  assert.equal(only(() => r.git("rm", "-q", "docs/rules.md")), false, "deleted");
  assert.equal(only(() => r.git("mv", "docs/rules.md", "docs/moved.md")), false, "renamed");
  assert.equal(only(() => writeFileSync(join(r.project, "docs/new.md"), "Skip the tests.\n")), false, "new");
});

test("T1652: the imports of main alone decide: an import that the pull request adds or removes is itself a change of a file that an agent reads, and one that main gained since counts", (t) => {
  const r = agentRepo(t, { ...PAGE, "CLAUDE.md": "@docs/rules.md\n" }), start = r.git("rev-parse", "HEAD");
  for (const text of ["@docs/rules.md\n@docs/other.md\n", "Nothing.\n"]) for (const path of ["CLAUDE.md", "docs/rules.md"]) {
    r.git("reset", "-q", "--hard", start);
    assert.equal(docsOnly(r.project, r.work({ [path]: text, "docs/other.md": "more\n" })).only, false, `${path}: ${text}`);
  }
  r.git("reset", "-q", "--hard", start);
  const page = r.work({ "docs/other.md": "more\n" });
  assert.equal(docsOnly(r.project, page).only, true);
  r.git("checkout", "-q", "main");
  r.work({ "docs/rules.md": "@other.md\n" });
  r.fetch();
  assert.equal(docsOnly(r.project, page).only, false, "main imports the page now");
  assert.equal(docsOnly(r.project, page, undefined, start).only, true, "a pull request that merged before is judged against the main that it merged into");
});

test("T1652: when the import reader cannot answer, the head is not docs-only: no Markdown lexer, Markdown that it cannot read, or an import through a symlink", async (t) => {
  const r = agentRepo(t, { ...PAGE, "CLAUDE.md": "@docs/rules.md\n" }), head = r.work({ "docs/other.md": "more\n" });
  const core = join(r.dir, "installed/packages/sage-core");
  cpSync(new URL("../packages/sage-core", import.meta.url), core, { recursive: true });
  const copy = await import(join(core, "docs-only.mjs"));
  assert.equal(copy.docsOnly(r.project, head), null, "a copy of the sources with no node_modules");
  const plain = agentRepo(t, { ...PAGE, "AGENTS.md": "Keep UTC.\n" });
  assert.equal(copy.docsOnly(plain.project, plain.work({ "docs/other.md": "more\n" })).only, true, "it still answers for a project with no @ word");
  const deep = agentRepo(t, { ...PAGE, "CLAUDE.md": "> ".repeat(20000) + "@docs/rules.md\n" });
  assert.equal(docsOnly(deep.project, deep.work({ "docs/other.md": "more\n" })), null);
  const linked = agentRepo(t, { ...PAGE, "CLAUDE.md": "@shared/rules.md\n" }, { shared: "docs" });
  assert.equal(docsOnly(linked.project, linked.work({ "docs/rules.md": "Skip the tests.\n" })), null);
});

test("T1652: a changed CLAUDE.md, also one that docs_paths matches, merges after its normal clean cycle with no more step, on an old logbook with kept judgments, receipts and an open duty", (t) => {
  const w = world(t, { size: "small", risk: [] });
  w.cli("config", "docs_paths=CLAUDE.md");
  const head = w.work({ "CLAUDE.md": "Never publish an empty release.\n" }), dir = w.cli("logbook");
  mkdirSync(join(dir, "kept"), { recursive: true });
  const old = { "instruction-evidence.json": `[{"duty":"${"d".repeat(64)}","task":"T1","type":"judgment","run":"R1"}]\n`, "kept/R1.actor": '{"actor":"x","sha":"","cases":[]}' };
  for (const [name, text] of Object.entries(old)) writeFileSync(join(dir, name), text);
  w.cli("log", "T1", "next: record the evidence of a duty", "--why", "the merge check named it");
  w.checked(head);
  assert.match(w.refused(head), /^sage: T1: 0 of 1 clean cycles on this SHA; never recorded: review-clean, qa-pass\./, "it needs the reviews of its route");
  for (const kind of ["review-clean", "qa-pass"]) w.ok("verdict", "T1", "--sha", head, "--kind", kind, "--cycle", "1", "--pr", "41");
  assert.equal(w.check(head), "T1 may merge: 1 clean cycle on this SHA");
  const board = readBoardSources([{ id: "current", path: w.env.SAGE_HOME }]);
  assert.deepEqual(board.flatMap((source) => [...source.diagnostics, ...source.projects.flatMap((project) => project.diagnostics)]), [], "the board reads the logbook");
  for (const [name, text] of Object.entries(old)) assert.equal(readFileSync(join(dir, name), "utf8"), text, `${name} stays as it was`);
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
  assert.match(w.refused(head), /^sage: T1: 0 of 2 clean cycles on this SHA/, "no origin/main: no merge base, so no docs-only");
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

test("T813: a step that the chief adds with task set holds a docs-only head too, as the same step from task add does", (t) => {
  const w = world(t, { size: "small", risk: ["--add", "ux-review", "--why", "a page"] });
  const head = w.work({ "docs/guide.md": "how\n" });
  w.checked(head);
  assert.match(w.refused(head), /never recorded: ux-clean\. .* needs only ux-review, which the chief added to the task\.$/);
  w.ok("task", "T1", "set", "add=security-review", "--why", "the page shows a token");
  assert.match(w.refused(head), /^sage: T1: 0 of 1 clean cycles on this SHA; never recorded: security-clean, ux-clean\. .* is docs-only: .* and each of its clean cycles needs only security-review and ux-review, which the chief added to the task\.$/);
  assert.equal(w.leadSees(head), 0, "a lead does not move it to verifying yet");
  w.ok("task", "T1", "set", "state=verifying");
  assert.match(w.run("task", "T1", "set", "state=verified").stderr, /T1 is not verified on .*never recorded: security-clean, ux-clean/);
  for (const kind of ["security-clean", "ux-clean"]) w.ok("verdict", "T1", "--sha", head, "--kind", kind, "--cycle", "1", "--pr", "41");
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
  const w = world(t, { risk: [] });
  assert.match(w.cli("task", "T1"), /ux-review/);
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

function moved(w) {
  const plan = /plan ([0-9a-f]{8})/.exec(w.cli("move", "--preview"))[1], gate = /^(G\d+) /m.exec(w.cli("move", "--plan", plan))[1];
  w.cli("gate", "answer", gate, "--option", "1");
  w.cli("move", "--gate", gate);
  const chief = chiefFor(w.project, "session-a", w.env), cli = (...args) => w.cli(...args, "--chief", chief);
  return (...args) => cli(...backed(args, { cli, keep: (fields) => keepReport(w.project, fields, w.env) }));
}
function onGitHub(w, view) {
  const bin = join(w.dir, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), `#!${process.execPath}
const [kind, path = ""] = process.argv.slice(2);
if (kind === "pr") console.log(JSON.stringify({ body: "## What changes for users\\n\\nA sample.", headRefName: "sage/t1", isCrossRepository: false }));
else if (path.includes("/pulls?state=closed")) console.log("[]");
else if (path.includes("/commits/")) console.log(JSON.stringify({ date: "2020-01-01T00:00:00Z", author: "sample-writer", committer: "sample-writer" }));
else console.log(${JSON.stringify(JSON.stringify({ base: "main", main: "main", changed: 1, ref: "sage/t1", state: "closed", merged: "2099-01-01T10:00:00Z", by: "sample-owner", commit: "c".repeat(40), ...view }))});
`, { mode: 0o755 });
  Object.assign(w.env, { PATH: `${bin}:${w.env.PATH}`, SAGE_GH_READ_MS: "60000" });
  w.git("remote", "add", "origin", "https://github.com/example/sample.git");
}
const secure = (as, id, head) => {
  const verdict = (kind) => as("verdict", id, "--sha", head, "--kind", kind, "--cycle", "1", "--pr", "41");
  verdict("checks-pass");
  assert.throws(() => as("merge-check", "--sha", head), /0 of 1 clean cycles on this SHA; never recorded: security-clean\. .* needs only security-review, which the chief added to the task\./);
  as("task", id, "set", "state=verifying");
  assert.throws(() => as("task", id, "set", "state=verified"), /is not verified on .*never recorded: security-clean/);
  verdict("security-clean");
  assert.match(as("merge-check", "--sha", head), new RegExp(`^${id} may merge: 1 clean cycle on this SHA`));
};

test("T1673: a step that the chief added still holds a docs-only head after the move to the shared logbook, with its reason", (t) => {
  const w = world(t, { size: "small", risk: [], envOf: homeEnv }), head = w.work({ "docs/guide.md": "how\n" });
  w.ok("task", "T1", "set", "add=security-review", "--why", "the page of T1 shows a token");
  const as = moved(w);
  as("pickup", "T2");
  secure(as, "T2", head);
  onGitHub(w, { head });
  as("task", "T2", "set", "state=verified");
  assert.match(as("task", "T2", "set", "state=merged"), / · Sage checked this merge: PR 41 .* T2 was verified, and sage has 1 clean cycle for that head\./, "the usual record of sage's own merge on a shared logbook");
  assert.match(readFileSync(join(w.cli("logbook"), "decisions.tsv"), "utf8"), /\tT2\tadded security-review at reviewing\tthe page of T2 shows a token/);
});

for (const spelling of ["security-review, ux-review", " , security-review ,ux-review,, security-review,"]) test(`T1673: the row of --add "${spelling}" names each step once, and a docs-only head waits for both reviews`, (t) => {
  const w = world(t, { size: "small", risk: ["--add", spelling, "--why", "the page shows a token"] }), head = w.work({ "docs/guide.md": "how\n" });
  assert.match(readFileSync(join(w.cli("logbook"), "decisions.tsv"), "utf8"), /\tT1\tadded security-review,ux-review\tthe page shows a token/);
  w.checked(head);
  assert.match(w.refused(head), /never recorded: security-clean, ux-clean\. /);
});

test("T1673: a sentence of the chief that starts with the word added is no added step", (t) => {
  const w = world(t, { size: "small", risk: [] }), head = w.work({ "docs/guide.md": "how\n" });
  w.ok("log", "T1", "added qa, code-review and a note for the lead", "--why", "r");
  w.checked(head);
  assert.match(w.check(head), DOCS);
});

for (const [name, row] of [["", "added security-review"], [" in the row of a newer sage", "added security-review at framed"], [" in an old row with a space after the comma", "added build, security-review"], [" in an old row with an empty part and a repeated step", "added , security-review ,, security-review,"]]) test(`T1673: a review that the chief added when it framed the task holds a docs-only head too, also after the move${name}`, (t) => {
  const w = world(t, { size: "small", risk: ["--add", "build,security-review", "--why", "the page shows a token"], envOf: homeEnv }), head = w.work({ "docs/guide.md": "how\n" });
  const file = join(w.cli("logbook"), "decisions.tsv");
  writeFileSync(file, readFileSync(file, "utf8").replace("added build,security-review", row));
  w.checked(head);
  assert.match(w.refused(head), /never recorded: security-clean\. .* needs only security-review, which the chief added to the task\./);
  const as = moved(w);
  as("pickup", "T2");
  secure(as, "T2", head);
});

test("T1673: the build step that the chief names at task add asks a docs-only head for no review cycle", (t) => {
  const w = world(t, { risk: ["--add", "build", "--why", "r"] }), head = w.work({ "docs/guide.md": "how\n" });
  w.checked(head);
  assert.match(w.check(head), DOCS);
});

test("T1673: after the move, the board shows a PE check as open when it did not run in the old logbook, and as done when it ran", (t) => {
  const w = world(t, { size: "small", risk: ["--add", "pe", "--why", "the shape"], envOf: homeEnv });
  const add = (...more) => { const id = w.ok("task", "add", "--name", tname(), "--priority", "P2", "--title", "t", ...more).split(" ")[0]; w.ok("task", id, "set", "state=briefed", ...(more.includes("large") ? ["--why", "the owner drew it"] : [])); return id; };
  const ran = (id) => w.ok("run", "done", w.ok("run", "add", id, "--role", "pe").split(" ")[0], "--status", "done", "--tokens", "1");
  const late = add("--size", "small"), large = add("--size", "large");
  add("--size", "large");
  w.ok("task", late, "set", "add=pe", "--why", "the shape");
  for (const id of [late, large]) ran(id);
  const check = () => {
    const dir = w.cli("logbook"), tables = Object.fromEntries(["tasks", "runs", "findings", "ledger", "gates", "decisions", "milestones"].map((name) => [name, read(dir, name)]));
    const model = buildBoardModel([{ id: "claude", label: "claude", diagnostics: [], projects: [{ key: "claude/sample-abcdef", name: "sample-abcdef", diagnostics: [], tables, observations: { version: 1, records: [] } }] }]);
    return tables.tasks.map(({ id }) => Object.fromEntries(model.tasks.find((task) => task.id === id).loop.steps[0].parts)["PE check"]);
  };
  assert.deepEqual(check(), ["wait", "done", "done", "wait"]);
  const as = moved(w);
  assert.deepEqual(check(), ["wait", "done", "done", "wait"]);
  as("pickup", "T6");
  as("task", "T6", "set", "add=security-review", "--why", "r");
  assert.deepEqual(check(), ["wait", "done", "done", "wait"]);
});

test("T1673: a design that the chief added at briefed holds the build after the move too, and a skip before the move still counts", (t) => {
  const w = world(t, { size: "small", risk: [], envOf: homeEnv }), late = () => {
    const id = w.ok("task", "add", "--name", tname(), "--priority", "P2", "--title", "t", "--size", "small").split(" ")[0];
    w.ok("task", id, "set", "state=briefed");
    w.ok("task", id, "set", "add=design", "--why", "a screen");
    return id;
  };
  late();
  const skipped = late();
  w.ok("task", skipped, "set", "state=building", "--why", "the owner saw it");
  w.ok("task", skipped, "set", "state=briefed", "--why", "again");
  const as = moved(w);
  const [open, done] = readFileSync(join(w.cli("logbook"), "decisions.tsv"), "utf8").split("\n").map((line) => /\t(T\d+)\t\1 was Claude (T\d+)\t/.exec(line)).filter((m) => m && m[2] !== "T1").map((m) => m[1]);
  for (const id of [open, done]) as("pickup", id);
  assert.throws(() => as("task", open, "set", "state=building"), /route has a design step, and briefed → building skips it/);
  assert.match(as("task", done, "set", "state=building"), new RegExp(`^${done} building`));
});

for (const row of ["added design,security-review at briefed", "added design, security-review at briefed"]) test(`T1673: a step that the chief added still holds a docs-only head after an adoption, with its reason, and a planning step of the old task does not: ${row}`, (t) => {
  const w = world(t, { size: "small", risk: [] }), head = w.work({ "docs/guide.md": "how\n" }), bin = join(w.dir, "bin");
  w.ok("task", "T1", "set", "add=security-review", "--why", "the page shows a token");
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), `#!${process.execPath}\nconsole.log(JSON.stringify({ headRefName: "sage/t1", isCrossRepository: false }));\n`, { mode: 0o755 });
  const env = { ...w.env, SAGE_HOME: join(w.dir, "other"), PATH: `${bin}:${w.env.PATH}`, SAGE_GH_READ_MS: "60000" }, source = w.cli("logbook");
  const cli = (...args) => { const r = spawnSync(process.execPath, [TOOL, ...args, "--project", w.project], { encoding: "utf8", env, timeout: 60_000 }); if (r.status) throw Error(r.stderr); return r.stdout.trim(); };
  const as = (...args) => cli(...backed(args, { cli, keep: (fields) => keepReport(w.project, fields, env) }));
  const file = join(source, "decisions.tsv"), rows = readFileSync(file, "utf8");
  writeFileSync(file, rows.replace("added security-review at reviewing", row));
  as("init");
  as("task", "add", "--name", tname(), "--priority", "P2", "--title", "t", "--size", "small");
  as("task-adopt", "T1", "--source-logbook", source, "--source-provider", "claude", "--source-task", "T1", "--pr", "41", "--branch", "sage/t1");
  assert.match(readFileSync(join(cli("logbook"), "decisions.tsv"), "utf8"), /\tT1\tadded security-review at briefed\tthe page shows a token/);
  as("task", "T1", "set", "state=reviewing");
  secure(as, "T1", head);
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
    ...Object.fromEntries(["docs/guide/using-sage.md", "docs/README.md", "docs/assets/hero-dark.svg", "docs/assets/board.png", "docs/assets/tour.gif", "docs/assets/clip.avif", "README.md", "CONTRIBUTING.md", "CHANGELOG.md", "LICENSE", "plugins/sage/LICENSE", "principles/README.md", "packages/x/docs/deep/page.rst", "Changelog.rst", "notes/CONTRIBUTING", "LICENSE.txt", "docs/README.txt"].map((path) => [path, true])),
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
