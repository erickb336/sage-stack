import "./test-env.mjs";
import { tname } from "./task-names.mjs";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const TOOL = fileURLToPath(new URL("../plugins/sage/skills/sage/sage.mjs", import.meta.url));

function world(t, { remote = "https://github.com/example/sample.git" } = {}) {
  const base = mkdtempSync(join(tmpdir(), "sage-t1442-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const fakes = join(base, "fakes"), calls = join(base, "gh-calls"), pulls = join(base, "pulls");
  mkdirSync(fakes);
  mkdirSync(pulls);
  for (const name of ["ps", "kill"]) writeFileSync(join(fakes, name), `#!/bin/sh\necho fake-${name} >&2\nexit 1\n`, { mode: 0o755 });
  writeFileSync(join(fakes, "gh"), `#!${process.execPath}
const fs = require("node:fs"), path = require("node:path"), args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(calls)}, args.join(" ") + "\\n");
if (args[0] === "--fake-proof") { console.log("FAKE-gh T1442"); process.exit(0); }
const [, n, files] = /^repos\\/\\{owner\\}\\/\\{repo\\}\\/pulls\\/(\\d+)(\\/files\\?per_page=100)?$/.exec(args[0] === "api" ? args[1] : "") ?? [];
const file = n && path.join(${JSON.stringify(pulls)}, n + ".json");
if (!file || !fs.existsSync(file)) { console.error("HTTP 404: Not Found"); process.exit(1); }
const pull = JSON.parse(fs.readFileSync(file, "utf8"));
if (files) for (const name of pull.files) console.log(JSON.stringify(name));
else console.log(JSON.stringify({ state: pull.state, merged: pull.merged ?? null, changed: pull.files.length, text: pull.title + "\\n" + pull.body }));
`);
  chmodSync(join(fakes, "gh"), 0o755);
  assert.equal(spawnSync(join(fakes, "gh"), ["--fake-proof"], { encoding: "utf8" }).stdout, "FAKE-gh T1442\n", "the fake gh answers");
  writeFileSync(calls, "");
  const env = { PATH: `${fakes}:/usr/bin:/bin`, HOME: join(base, "home"), SAGE_HOME: join(base, "sage"), SAGE_SHARED_HOME: join(base, "shared"), SAGE_TEST_PIDS: "{}",
    SAGE_TEST_MACHINE_ID: "test-machine", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  const project = join(base, "project");
  mkdirSync(project);
  execFileSync("git", ["init", "-q", "-b", "main", project], { env });
  execFileSync("git", ["-C", project, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "first"], { env });
  if (remote) execFileSync("git", ["-C", project, "remote", "add", "origin", remote], { env });
  const run = (...args) => {
    const r = spawnSync(process.execPath, [TOOL, ...args, "--project", project], { encoding: "utf8", env, timeout: 60_000 });
    const out = (r.stdout + r.stderr).trim();
    if (args.includes("state=concluded")) t.diagnostic(`sage ${args.join(" ")} → exit ${r.status}: ${out}`);
    return { status: r.status, out };
  };
  const ok = (...args) => { const r = run(...args); assert.equal(r.status, 0, `sage ${args.join(" ")}: ${r.out}`); return r.out; };
  const no = (...args) => { const r = run(...args); assert.notEqual(r.status, 0, `sage ${args.join(" ")} must refuse: ${r.out}`); return r.out; };
  const logbook = ok("init").replace(/^\S+ /, "");
  const table = (name) => {
    const [head, ...lines] = readFileSync(join(logbook, `${name}.tsv`), "utf8").replace(/\n+$/, "").split("\n"), cols = head.split("\t");
    return lines.map((line) => Object.fromEntries(line.split("\t").map((cell, i) => [cols[i], cell])));
  };
  const stateOf = (id) => table("tasks").find((row) => row.id === id).state;
  const pull = (n, fields) => writeFileSync(join(pulls, `${n}.json`), JSON.stringify({ state: "open", title: "A change", body: "", files: [], ...fields }));
  const ghCalls = () => readFileSync(calls, "utf8").split("\n").filter(Boolean);
  const evalTask = (kind = "eval") => {
    const id = ok("task", "add", "--name", tname(), "--priority", "P2", "--title", "Score the replay", "--size", "investigate", "--kind", kind).split(" ")[0];
    ok("task", id, "set", "state=verifying");
    ok("verdict", id, "--kind", "evidence-clean");
    return id;
  };
  return { run, ok, no, table, stateOf, pull, ghCalls, evalTask };
}

const PAGE = "docs/evals/replay.md";

test("T1442: an eval's conclude is refused until a pull request that changes its docs/evals page is open or merged and names the task", (t) => {
  const w = world(t);
  const id = w.evalTask();
  assert.match(w.no("task", id, "set", "state=concluded"), new RegExp(`${id} is of kind eval.*docs/evals/.*sage task ${id} set state=concluded page=<PR>`), "no page PR: the refusal names the next step");
  assert.equal(w.stateOf(id), "verifying", "nothing changed");
  assert.deepEqual(w.ghCalls(), [], "with no page PR named, gh is not asked");

  w.pull(11, { title: `Replay score (${id})`, files: ["packages/sage-core/state.mjs"] });
  assert.match(w.no("task", id, "set", "state=concluded", "page=11"), /PR 11 changes no file under docs\/evals\//);
  w.pull(12, { state: "closed", title: `Replay score (${id})`, files: [PAGE] });
  assert.match(w.no("task", id, "set", "state=concluded", "page=12"), /PR 12 is closed without a merge/);
  w.pull(13, { title: "Replay score (T99)", body: `Not ${id}0 either.`, files: [PAGE] });
  assert.match(w.no("task", id, "set", "state=concluded", "page=13"), new RegExp(`PR 13 does not name ${id}\\b`));
  assert.equal(w.stateOf(id), "verifying", "each refusal changed nothing");

  w.pull(14, { title: "Eval pages: the replay score", body: `The page of ${id}.`, files: ["docs/evals/README.md", PAGE, "scripts/graphics.mjs"] });
  assert.match(w.ok("task", id, "set", "state=concluded", "page=14"), new RegExp(`^${id} concluded .* · eval page: PR 14 \\(open\\) changes docs/evals/README.md, ${PAGE}`));
  assert.equal(w.stateOf(id), "concluded");
  assert.ok(w.table("decisions").some((row) => row.task === id && row.decision === "eval page PR 14"), "a decision row keeps the page PR");

  const merged = w.evalTask();
  w.pull(15, { state: "closed", merged: "2026-12-11T10:00:00Z", title: `Eval rerun (${merged})`, files: ["docs/evals/speed-floor.md"] });
  assert.match(w.ok("task", merged, "set", "state=concluded", "page=15"), / · eval page: PR 15 \(merged\) changes docs\/evals\/speed-floor\.md/, "a merged page PR counts too");
});

test("T1442: when gh cannot answer, or the project has no GitHub remote, the conclude is refused with the command to run again", (t) => {
  const w = world(t);
  const id = w.evalTask();
  const out = w.no("task", id, "set", "state=concluded", "page=20");
  assert.match(out, /sage cannot read PR 20 from GitHub: gh api \S+\/pulls\/20 failed: HTTP 404: Not Found\./);
  assert.match(out, new RegExp(`Check gh \\(gh auth status\\) and the network, then run again: sage task ${id} set state=concluded page=20\\. Nothing changed\\.$`));
  assert.equal(w.stateOf(id), "verifying");

  const plain = world(t, { remote: null });
  const local = plain.evalTask();
  assert.match(plain.no("task", local, "set", "state=concluded", "page=20"), /no GitHub remote origin, so sage cannot read PR 20\. Add the remote/);
  assert.equal(plain.stateOf(local), "verifying");
  assert.deepEqual(plain.ghCalls(), []);
});

test("T1442: the kind eval is for an investigation, page= comes only with an eval's conclude, and another kind concludes without gh", (t) => {
  const w = world(t);
  assert.match(w.no("task", "add", "--name", tname(), "--priority", "P2", "--title", "Build the scorer", "--size", "small", "--kind", "eval"), /has a build block, and the kind eval is for an investigation/);
  const build = w.ok("task", "add", "--name", tname(), "--priority", "P2", "--title", "Build the scorer", "--size", "small").split(" ")[0];
  assert.match(w.no("task", build, "set", "kind=eval"), new RegExp(`${build} has a build block`));

  const other = w.evalTask("docs");
  assert.match(w.no("task", other, "set", "state=concluded", "page=14"), new RegExp(`page= names the pull request of an eval's page.*${other} is not of kind eval`));
  assert.match(w.ok("task", other, "set", "state=concluded"), new RegExp(`^${other} concluded`));
  const late = w.evalTask("docs");
  w.pull(16, { title: `Replay page (${late})`, files: [PAGE] });
  assert.match(w.ok("task", late, "set", "kind=eval", "state=concluded", "page=16"), new RegExp(`^${late} concluded .* · eval page: PR 16`), "a kind set in the same command counts");
  assert.deepEqual(w.ghCalls().filter((call) => !call.includes("pulls/16")), [], "a task of another kind asks gh nothing");
});
