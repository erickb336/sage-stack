import "./test-env.mjs";
import { createHash } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { boardNote, createStateTool } from "../packages/sage-core/index.mjs";
import { installMergeHead } from "./fixtures/merge-head.mjs";

const HEADERS = {
  tasks: "id title size risk route state branch pr round keys",
  runs: "id task role round candidate branch status tokens report started ended",
  findings: "task key round source severity summary triage reason status",
  ledger: "task pr sha kind cycle run at",
  gates: "id task question options recommendation default answer at",
  decisions: "at task decision why",
};
const AT = "2026-01-01T00:00:00.000Z";
const task = (id, state, extra = {}) => ({ id, title: `Sample ${id}`, size: "small", risk: "", route: "build,code-review,qa", state, branch: "sample", pr: "", round: "0", keys: "", ...extra });
function table(directory, name, rows) {
  const fields = HEADERS[name].split(" ");
  writeFileSync(join(directory, `${name}.tsv`), `${fields.join("\t")}\n${rows.map(row => fields.map(field => row[field] ?? "").join("\t") + "\n").join("")}`);
}
function records(directory, rows) {
  writeFileSync(join(directory, "observations.json"), JSON.stringify({ version: 1, records: rows.map((row, i) => ({ id: `O${i + 1}`, task: "T1", source: "Sample recorder", basis: "observed", observedAt: AT, recordedAt: AT, ...row })) }));
}
function snapshot(directory) {
  return Object.fromEntries(readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = join(directory, entry.name);
    return entry.isDirectory() ? Object.entries(snapshot(file)).map(([name, value]) => [`${entry.name}/${name}`, value]) : [[entry.name, entry.isSymbolicLink() ? "symbolic link" : readFileSync(file).toString("hex")]];
  }));
}
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "sage-board-acceptance-")), project = join(dir, "project"), root = join(dir, "source-sample"), book = join(root, "project-abcdef");
  mkdirSync(project); mkdirSync(book, { recursive: true });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const name of Object.keys(HEADERS)) table(book, name, name === "tasks" ? [task("T1", "framed")] : []);
  writeFileSync(join(book, "checkout.txt"), `${project}\n`);
  const sources = [{ id: "sample", path: root, label: "Source sample" }], tool = createStateTool({ defaultRoot: () => root });
  const view = (format, id = "all", scope) => tool.sage(
    ["board", id, "--view", format, "--project", project, ...(scope ? ["--name-hex", Buffer.from(scope).toString("hex")] : [])],
    { ...process.env, SAGE_HOME: root, SAGE_BOARD_ROOTS: JSON.stringify(sources) });
  return { dir, project, root, book, sources, view };
}
const plain = text => text.replace(/\\(.)/g, "$1");
const partsOf = text => Object.fromEntries([...text.matchAll(/^### (?:🔴 )?([^\n]+)\n([\s\S]*?)(?=\n\n(?:### |Quiet: |Archived: |Incomplete source: |Setting ignored: |Logbook note: |More: )|(?![\s\S]))/gm)]
  .map(([, name, body]) => [name, body.split("\n").filter(line => line.startsWith("- "))]));

test("T280: the global board refuses a clean head with verdicts in another logbook and names only its folder", t => {
  const f = fixture(t), sha = installMergeHead(f.project), short = sha.slice(0, 7);
  const ledger = ["checks-pass", "review-clean", "qa-pass"].map(kind => ({ task: "T1", pr: "21", sha, kind, cycle: "1", at: AT }));
  table(f.book, "tasks", [task("T1", "verified", { pr: "21" })]);
  table(f.book, "ledger", ledger);
  writeFileSync(join(f.root, "projects.tsv"), `logbook\tat\thow\nproject-abcdef\t${AT}\tinit\n`);
  const detail = () => plain(f.view("task", "T1"));
  assert.ok(detail().includes(`The merge check passes on ${short}.`));
  const other = join(f.root, "stranger-123456");
  mkdirSync(other);
  table(other, "ledger", [ledger[0]]);
  const before = snapshot(f.root), text = f.view("chat"), refused = detail();
  assert.ok(partsOf(text)["Moving now"].some(line => line.includes("Sample T1")), text);
  assert.ok(refused.includes(`The merge check refuses ${short}. Stranger-123456 has verdicts on ${short}`), refused);
  assert.ok(!plain(text + refused).includes(f.root));
  assert.deepEqual(snapshot(f.root), before);
});

test("T205: two logbooks for one checkout keep both references and open only the requested task", t => {
  const f = fixture(t), other = fixture(t), key = "second/project-abcdef";
  writeFileSync(join(other.book, "checkout.txt"), f.project);
  f.sources.push({ id: "second", path: other.root, label: "Second" });
  table(f.book, "tasks", [task("T1", "held"), task("T2", "merged")]);
  records(f.book, [{ task: "T2", kind: "completion", data: { state: "merged", at: AT } }]);
  table(other.book, "tasks", [task("T1", "held", { title: "Other task" })]);
  const before = [snapshot(f.root), snapshot(other.root)];
  for (const text of [f.view("chat", "this"), f.view("chat", "all", "project")]) {
    assert.match(text, /\nRef: T1 T1$/);
    assert.deepEqual(partsOf(text)["Moving now"].sort(), ["- ⧗ Other task: held by the chief.", "- ⧗ Sample T1: held by the chief."]);
  }
  assert.throws(() => f.view("task", "T1"), /task is ambiguous/);
  assert.match(f.view("task", "T1", key), /^\*\*Other task\*\* T1\nSecond · /);
  assert.throws(() => f.view("task", "T2", key), /Nearest recorded ids: T1.*No task was opened/);
  assert.match(f.view("task", "T2"), /Sample T2/, "old tasks still open by id");
  assert.deepEqual([snapshot(f.root), snapshot(other.root)], before);
});

test("T205 acceptance: owner questions and hostile text remain escaped, complete and source-qualified", t => {
  const f = fixture(t);
  table(f.book, "tasks", [task("T1", "held", { title: "<script>sample</script> [sample](https://example.test)" })]);
  table(f.book, "gates", [{ id: "G1", task: "T1", question: "Pick <sample>?", options: "keep|change", recommendation: "keep", default: "keep", answer: "", at: AT }]);
  const text = f.view("chat");
  assert.ok(text.includes("\n- ‹script›sample‹/script›… Pick ‹sample›?\n  Options: 1 keep · 2 change.\n  Recommended: keep.\n"), text);
  assert.ok(text.endsWith("\nRef: T1 sample/project-abcdef/G1"), "the Ref line gives the full gate key");
  assert.ok(!text.includes("[sample](https://example.test)") && !text.includes("<") && !text.includes(String.fromCharCode(92)), "no link, no HTML and no backslash");
});

test("T205 acceptance: task details show verified briefs, report proof, run time and screenshots, then reject tampering", t => {
  const f = fixture(t), brief = "GOAL: Show recorded work\nSCOPE: Board\nACCEPTANCE: Keep both views equal\n- Preserve detail\nVERIFY: Tests\n", proof = "tests 12\npass 12\n<sample proof>\n";
  table(f.book, "tasks", [task("T1", "building")]);
  table(f.book, "runs", [{ id: "R1", task: "T1", role: "qa", status: "done", started: AT, ended: "2026-01-01T00:02:00.000Z", tokens: "200" }]);
  mkdirSync(join(f.book, "briefs")); mkdirSync(join(f.book, "reports")); mkdirSync(join(f.book, "artifacts"));
  const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6AAAAAElFTkSuQmCC", "base64");
  const saved = [["briefs/T1.md", brief, "brief", "Sample brief"], ["reports/R1.md", proof, "proof", "Sample proof"], ["artifacts/screen.png", image, "artifact", "Sample screenshot"]];
  for (const [path, content] of saved) writeFileSync(join(f.book, path), content);
  records(f.book, saved.map(([path, content, type, label]) => ({ kind: "artifact", data: { type, label, path, ...(type === "proof" ? { run: "R1" } : {}), sha256: createHash("sha256").update(content).digest("hex") } })));
  const before = snapshot(f.root), text = f.view("task", "T1");
  assert.ok(text.includes("Goal: Show recorded work")); assert.ok(text.includes("Acceptance: Keep both views equal\n- Preserve detail"));
  assert.ok(text.includes("tests 12\npass 12")); assert.ok(text.includes("120 s")); assert.ok(text.includes("peak context 200"));
  assert.ok(text.includes("R1 · digest verified")); assert.ok(text.includes("Full brief:")); assert.ok(text.includes("\\<sample proof\\>"));
  assert.ok(text.includes("Sample screenshot · local artifact; digest verified"));
  assert.ok(text.includes("digest verified")); assert.ok(!text.includes("content not verified"));
  assert.deepEqual(snapshot(f.root), before);
  writeFileSync(join(f.book, "reports/R1.md"), "TAMPERED CONTENT MUST NOT SHOW");
  const damaged = f.view("task", "T1"); assert.ok(damaged.includes("content not verified")); assert.ok(!damaged.includes("TAMPERED CONTENT MUST NOT SHOW"));
});

test("T205 acceptance: missing and malformed inputs show diagnostics without exposing content or initializing files", t => {
  const f = fixture(t);
  table(f.book, "tasks", [task("T1", "held")]);
  const valid = f.view("chat"); assert.ok(valid.includes("Sample T1"));
  f.sources.push({ id: "missing", path: join(f.dir, "does-not-exist") });
  writeFileSync(join(f.root, "config.json"), "SAMPLE_PRIVATE_CONFIG_DO_NOT_SHOW");
  writeFileSync(join(f.book, "runs.tsv"), "bad header\nSAMPLE_PRIVATE_TABLE_DO_NOT_SHOW\n");
  const before = snapshot(f.root), text = plain(f.view("chat"));
  assert.ok(text.includes("Incomplete source: missing")); assert.ok(text.includes("its folder is missing") && !text.includes("ENOENT"), "R1075-6: plain words, not the code"); assert.ok(text.includes("config: invalid JSON"));
  assert.ok(!text.includes("SAMPLE_PRIVATE_CONFIG_DO_NOT_SHOW")); assert.ok(!text.includes("SAMPLE_PRIVATE_TABLE_DO_NOT_SHOW"));
  assert.deepEqual(snapshot(f.root), before);
  rmSync(join(f.book, "runs.tsv"));
  const external = join(f.dir, "external.tsv"); writeFileSync(external, "SAMPLE_LINK_TARGET_DO_NOT_SHOW"); symlinkSync(external, join(f.book, "runs.tsv"));
  const linked = plain(f.view("chat")); assert.ok(linked.includes("its runs file is a link, which the board does not follow"), "R1075-6"); assert.ok(!linked.includes("SAMPLE_LINK_TARGET_DO_NOT_SHOW"));
  assert.equal(readFileSync(external, "utf8"), "SAMPLE_LINK_TARGET_DO_NOT_SHOW");
});

test("T922: in a sandbox that blocks every write, as Codex's does, the note's chat board shows a merge after the first board, and writes nothing", { skip: process.platform !== "darwin" && "macOS sandbox-exec only" }, t => {
  const f = fixture(t), home = join(f.dir, "home"), hour = new Date(Date.now() - 3600000).toISOString();
  mkdirSync(home);
  const done = (id, at) => ({ task: id, kind: "completion", observedAt: at, recordedAt: at, data: { state: "merged", at } });
  table(f.book, "tasks", [task("T1", "merged", { title: "First merge" }), task("T2", "reviewing", { title: "Second merge" })]);
  records(f.book, [done("T1", hour)]);
  const cli = fileURLToPath(new URL("../plugins/sage-codex/skills/sage/sage.mjs", import.meta.url));
  const env = { PATH: process.env.PATH, HOME: home, SAGE_HOME: f.root };
  const sandboxed = args => spawnSync("/usr/bin/sandbox-exec", ["-p", `(version 1)(allow default)(deny network*)(deny file-write* (subpath "${f.dir}"))`, process.execPath, ...args], { env, encoding: "utf8" });
  assert.match(sandboxed(["-e", `require("fs").writeFileSync(${JSON.stringify(join(f.root, "board.json"))}, "{}")`]).stderr, /EPERM/, "the profile blocks the write of board.json at the sage root");
  let args;
  boardNote({ kind: "board", scope: "all" }, f.project, { state: words => { args ??= words; return words; }, ensure: "", choice: "" });
  const argv = args.match(/'(?:[^']|'\\'')*'|\S+/g).map(word => word.startsWith("'") ? word.slice(1, -1).replaceAll("'\\''", "'") : word);
  assert.ok(argv.includes(f.project), args);
  const board = () => {
    const before = snapshot(f.dir), open = spawnSync(process.execPath, [cli, ...argv], { env, encoding: "utf8" });
    assert.equal(open.status, 0, open.stderr);
    assert.deepEqual(snapshot(f.dir), before, "the chat board writes nothing, also where a write would succeed");
    const run = sandboxed([cli, ...argv]);
    assert.equal(run.status, 0, run.stderr);
    return run.stdout;
  };
  const first = board();
  assert.deepEqual(partsOf(first)["Done since yesterday"].map(line => line.split(":")[0]), ["- ✓ First merge"], first);
  table(f.book, "tasks", [task("T1", "merged", { title: "First merge" }), task("T2", "merged", { title: "Second merge" })]);
  records(f.book, [done("T1", hour), done("T2", new Date().toISOString())]);
  const second = board();
  assert.deepEqual(partsOf(second)["Done since yesterday"].map(line => line.split(":")[0]), ["- ✓ Second merge", "- ✓ First merge"], "newest first; the list is since yesterday, not since the last board");
  assert.equal(existsSync(join(f.root, "board.json")), false);
});
