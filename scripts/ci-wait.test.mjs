import "./test-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { waitForChecks, waitForCi } from "../packages/sage-core/ci-wait.mjs";

const SHA = "c".repeat(40);
function checkout(origin) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "sage-ci-wait-")));
  spawnSync("git", ["init", "-q", dir]);
  if (origin) spawnSync("git", ["-C", dir, "remote", "add", "origin", origin]);
  return dir;
}
const tool = { logbookView: () => ({ task: (id) => (id === "T1" ? { id, state: "reviewing", pr: "12", branch: "sage/t1-example" } : undefined) }), branchTip: () => SHA };
const actions = (name, bucket, id, repo = "https://github.com/o/r") => [name, bucket, "1m", `${repo}/actions/runs/1/job/${id}`, ""];
function fakeGh(reads, log = () => ({ status: 0, stdout: "not ok 1 - an empty name is refused\n", stderr: "" })) {
  const calls = [], left = [...reads];
  const gh = (args) => {
    calls.push(args);
    if (args[0] === "pr" && args[1] === "view") return { status: 0, stdout: JSON.stringify({ headRefOid: SHA }), stderr: "" };
    if (args[0] === "pr" && args[1] === "checks") return { status: 0, stdout: (left.length > 1 ? left.shift() : left[0]).map((cells) => cells.join("\t")).join("\n"), stderr: "" };
    if (args[0] === "api") return log(args);
    throw new Error(`the CI wait ran gh ${args.join(" ")}`);
  };
  return { gh, calls };
}
const result = (out, calls) => ({ lines: out.split("\n"), calls, apis: calls.filter((args) => args[0] === "api"), reads: calls.filter((args) => args[1] === "checks").length });
async function wait({ origin = "https://github.com/o/r.git", reads, log }) {
  const { gh, calls } = fakeGh(reads, log);
  return result(await waitForCi(tool, checkout(origin), "T1", { gh, env: process.env }), calls);
}

test("T1301: no part of a check's link but the job id reaches gh, and shell text in the link's owner or repository reaches neither gh nor the output", async () => {
  for (const repo of ["https://github.com/o';touch${IFS}pwned;'/r", "https://github.com/o/r';touch${IFS}pwned;'", "https://github.com/o/r$(touch${IFS}pwned)"]) {
    const { lines, calls } = await wait({ reads: [[actions("build", "fail", 7, repo)]] });
    assert.deepEqual(lines.filter((line) => /touch|pwned|IFS/.test(line)), [], `the output holds no part of ${repo}`);
    assert.deepEqual(calls.filter((args) => args.some((arg) => /touch|pwned|[';$]/.test(arg))), [], `no gh call holds a part of ${repo}`);
    assert.equal(calls.filter((args) => args[0] === "api").length, 0, "a link that is not origin's repository gets no log read");
    assert.match(lines[1], /^"build" fail · job 7 is not in the repository of origin, so the wait reads no log: see its link in gh pr checks 12$/);
  }
  const clean = await wait({ reads: [[actions("build", "fail", 7)]] });
  assert.deepEqual(clean.apis, [["api", "--hostname", "github.com", "repos/o/r/actions/jobs/7/logs", "--allow-escape-sequences"]], "a job of origin's repository: the log path comes from origin");
});

test("T1301: a check's name stays one quoted string on its line, so a name cannot make a command appear on it", async () => {
  const name = "x · log: rm -rf ~ #", odd = "\u001b[2Jlint\rfake\u0007";
  const { lines } = await wait({ reads: [[actions(name, "fail", 7), ["lint", "pass", "1m", "", ""].map((cell, k) => (k === 0 ? odd : cell))]] });
  assert.ok(lines[1].startsWith(`${JSON.stringify(name)} fail · `), lines[1]);
  assert.doesNotMatch(lines[1].slice(JSON.stringify(name).length), /rm -rf|log: /, "the name's text is only inside its quotes");
  const lint = lines.find((line) => line.startsWith("\"lint"));
  assert.equal(lint, "\"lintfake\" pass", "control characters and escape sequences leave the name");
});

test("T1301: a failed check that is not a GitHub Actions job says so on its line, and the wait reads no log for it", async () => {
  const { lines, apis } = await wait({ reads: [[["deploy", "fail", "1m", "https://ci.example.invalid/9", ""], ["status", "fail", "", "", ""]]] });
  assert.equal(lines[0], `CI fail · PR 12 · ${SHA}`);
  assert.deepEqual(lines.slice(1, 3), [
    "\"deploy\" fail · not a GitHub Actions job, so the wait reads no log: see its link in gh pr checks 12",
    "\"status\" fail · not a GitHub Actions job, so the wait reads no log: see its link in gh pr checks 12",
  ]);
  assert.deepEqual(apis, []);
});

test("T1301: the log's host comes from origin, so a GitHub Enterprise checkout reads its job there, and a link on another host gets no read", async () => {
  const enterprise = await wait({ origin: "git@ghe.example.com:o/r.git", reads: [[actions("build", "fail", 7, "https://GHE.example.com/O/r")]] });
  assert.deepEqual(enterprise.apis, [["api", "--hostname", "ghe.example.com", "repos/o/r/actions/jobs/7/logs", "--allow-escape-sequences"]], "the host and the repository are origin's, also when the link's letters differ in case");
  for (const [origin, repo] of [["https://ghe.example.com/o/r.git", "https://github.com/o/r"], ["https://github.com/o/r.git", "https://ghe.example.com/o/r"], [null, "https://github.com/o/r"]]) {
    const { lines, apis } = await wait({ origin, reads: [[actions("build", "fail", 7, repo)]] });
    assert.deepEqual(apis, [], `origin ${origin}, link ${repo}: no log read`);
    assert.match(lines[1], /^"build" fail · job 7 is not in the repository of origin, so the wait reads no log/);
  }
});

test("T1301: the end of a failed job's log reaches the lead with no terminal escape sequence or other control character", async () => {
  const log = ["2026-11-29T10:00:00.1234567Z ##[group]Run npm test", "2026-11-29T10:00:01.0000000Z \u001b[36;1mnpm test\u001b[0m", "\u001b]0;a title\u0007not ok 1 - \u001b[31man empty name is refused\u001b[0m\r",
    "summary\u009b\u001b", "##[error]Process completed with exit code 1.", "Post job cleanup.", "[command]/usr/bin/git version", ""].join("\n");
  const { lines } = await wait({ reads: [[actions("build", "fail", 7)]], log: () => ({ status: 0, stdout: log, stderr: "" }) });
  const out = lines.join("\n");
  assert.doesNotMatch(out, /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/, "no control character but the newline");
  assert.deepEqual(lines.slice(1, 7), ["\"build\" fail · job 7 · the end of its log:", "    ##[group]Run npm test", "    npm test", "    not ok 1 - an empty name is refused", "    summary", "    ##[error]Process completed with exit code 1."],
    "the lines up to the job's last error line, with no timestamps");
  assert.doesNotMatch(out, /Post job cleanup/, "the lines after the last error line are not the failure");
  const long = await wait({ reads: [[actions("build", "fail", 7)]], log: () => ({ status: 0, stdout: Array.from({ length: 500 }, (_, k) => `line ${k}`).join("\n"), stderr: "" }) });
  assert.deepEqual(long.lines.filter((line) => line.startsWith("    ")), Array.from({ length: 30 }, (_, k) => `    line ${470 + k}`), "a log with no error line: its last 30 lines");
  const refused = await wait({ reads: [[actions("build", "fail", 7)]], log: () => ({ status: 1, stdout: "", stderr: "gh: Not Found \u001b[2J(HTTP 404)\n" }) });
  assert.equal(refused.lines[1], "\"build\" fail · job 7 · the wait cannot read its log: gh: Not Found (HTTP 404)");
});

test("T1301: a cancelled check beside a running one keeps the wait going; with nothing running it ends as unknown; a fail ends it at once", async () => {
  const wait = async ({ reads }) => {
    let t = 0;
    const { gh, calls } = fakeGh(reads);
    return result(await waitForChecks("12", SHA, gh, { ms: 540_000, now: () => t, sleep: async (ms) => { t += ms; } }), calls);
  };
  for (const order of [(a, b) => [a, b], (a, b) => [b, a]]) {
    const cancel = actions("build", "cancel", 7), running = actions("lint", "pending", 8), passed = actions("lint", "pass", 8);
    const still = await wait({ reads: [order(cancel, running), order(cancel, running), order(cancel, passed)] });
    assert.equal(still.reads, 3, "it read the checks until nothing ran");
    assert.equal(still.lines[0], `CI unknown · PR 12 · ${SHA}`);
    assert.ok(still.lines.includes("a check was cancelled: \"build\""), still.lines.join("\n"));
    const alone = await wait({ reads: [order(cancel, passed)] });
    assert.equal(alone.reads, 1, "nothing runs: it ends at the first read");
    assert.equal(alone.lines[0], `CI unknown · PR 12 · ${SHA}`);
    assert.match(alone.lines.at(-1), /^End blocked, .*Left: the checks\.$/);
    const failed = await wait({ reads: [[...order(cancel, running), actions("test", "fail", 9)]] });
    assert.equal(failed.reads, 1, "a fail ends it at the first read");
    assert.equal(failed.lines[0], `CI fail · PR 12 · ${SHA}`);
  }
});
