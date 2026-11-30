import "./test-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { closeSync, constants, mkdirSync, mkdtempSync, openSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { boardCommandPort } from "./fixtures/board-port.mjs";
import { pageStream } from "./fixtures/board-stream.mjs";

const HOST = fileURLToPath(new URL("./fixtures/slow-checkout-board.mjs", import.meta.url));
const SEVERAL_TIMES_THE_NORMAL_START_OF_ABOUT_0_6_S_SO_A_BUSY_MAC_PASSES = 5000, START_MS = SEVERAL_TIMES_THE_NORMAL_START_OF_ABOUT_0_6_S_SO_A_BUSY_MAC_PASSES, UNREAD = "GitHub remote not read yet";

function world(names) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "sage-board-outside-"))), root = join(base, "claude", "sage"), gate = join(base, "gate.fifo");
  for (const name of names) {
    const book = join(root, `${name}-abc123`), checkout = join(base, name);
    mkdirSync(book, { recursive: true }); mkdirSync(join(checkout, ".git"), { recursive: true });
    writeFileSync(join(book, "tasks.tsv"), `id\ttitle\tsize\trisk\troute\tstate\tbranch\tpr\tround\tkeys\nT1\tSample ${name} task\tsmall\t\tbuild\tbuilding\tsage/t1\t\t0\t\n`);
    for (const table of ["runs", "findings", "ledger", "gates", "decisions", "milestones"]) writeFileSync(join(book, `${table}.tsv`), {
      runs: "id\ttask\trole\tround\tcandidate\tbranch\tstatus\ttokens\treport\tstarted\tended", findings: "task\tkey\tround\tsource\tseverity\tsummary\ttriage\treason\tstatus",
      ledger: "task\tpr\tsha\tkind\tcycle\trun\tat", gates: "id\ttask\tquestion\toptions\trecommendation\tdefault\tanswer\tat", decisions: "at\ttask\tdecision\twhy", milestones: "id\tname\tgoal\tpilot\tgate\tat",
    }[table] + "\n");
    writeFileSync(join(book, "checkout.txt"), `${checkout}\n`);
    writeFileSync(join(checkout, ".git", "config"), `[remote "origin"]\n\turl = git@github.com:sample-owner/${name}.git\n`);
  }
  assert.equal(spawnSync("mkfifo", [gate]).status, 0, "mkfifo makes the gate");
  const w = { base, root, gate, slow: join(base, names[0] ?? "no-checkout"), released: [] };
  return Object.assign(w, { release: () => releaseEveryOpenOfTheGateWhileTheTestHoldsBothEnds(w) });
}
function releaseEveryOpenOfTheGateWhileTheTestHoldsBothEnds(w) {
  if (w.released.length) return;
  w.released.push(openSync(w.gate, constants.O_RDONLY | constants.O_NONBLOCK));
  w.released.push(openSync(w.gate, constants.O_WRONLY | constants.O_NONBLOCK));
}

async function startBoard(t, w, env = {}) {
  const port = await boardCommandPort();
  const host = spawn(process.execPath, [HOST], { stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, ...env,
    NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import=${JSON.stringify(HOST)}`.trim(), SAGE_TEST_SLOW_CHECKOUT: w.slow, SAGE_TEST_SLOW_GATE: w.gate,
    SAGE_TEST_PORT: String(port), SAGE_TEST_SOURCES: JSON.stringify([{ id: "claude", label: "Claude", provider: "claude", path: w.root }]) } });
  const exited = new Promise(done => host.once("exit", done));
  t.after(async () => {
    w.release();
    host.kill("SIGKILL");
    await exited;
    for (const fd of w.released) closeSync(fd);
    rmSync(w.base, { recursive: true, force: true });
  });
  await new Promise((done, fail) => { host.stdout.once("data", done); host.once("exit", code => fail(new Error(`the board ended with ${code} before it listened`))); });
  const started = Date.now(), frames = [], controller = new AbortController(), page = pageStream();
  t.after(() => controller.abort());
  (async () => {
    const response = await fetch(`http://127.0.0.1:${port}/app/events`, { signal: controller.signal }), reader = response.body.getReader(), decoder = new TextDecoder();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      for (const frame of page.push(decoder.decode(value, { stream: true }))) if (frame.model) frames.push({ at: Date.now() - started, model: frame.model });
    }
  })().catch(() => {});
  const until = async (check, ms, what) => {
    for (const end = Date.now() + ms; Date.now() < end; await new Promise(wake => setTimeout(wake, 50))) { const found = frames.findLast(frame => check(frame.model)); if (found) return found; }
    assert.fail(`no model in ${ms} ms: ${what}; the last model's projects: ${JSON.stringify(frames.at(-1)?.model.projects.map(project => [project.name, project.sub]) ?? "no model at all")}`);
  };
  return { until };
}
const remote = (model, name) => model.projects.find(project => project.books.includes(`claude/${name}-abc123`))?.sub?.split(" · ")[0];

test("T1321: while a checkout's .git/config read waits, the board starts in its normal time and lists the project with its remote unknown, then shows the remote when the read ends", async t => {
  const w = world(["slowpoke"]);
  const board = await startBoard(t, w);
  const first = await board.until(model => model.projects.some(project => project.books.includes("claude/slowpoke-abc123")), START_MS, "the first model with the project");
  assert.ok(first.at < START_MS, `the board gave its first model ${first.at} ms after it listened`);
  assert.equal(remote(first.model, "slowpoke"), UNREAD, "the remote is unknown while its read waits");
  releaseEveryOpenOfTheGateWhileTheTestHoldsBothEnds(w);
  await board.until(model => remote(model, "slowpoke") === "sample-owner/slowpoke", START_MS, "the model with the remote after the read ended");
});

test("T1321: at the time limit, the board stops the read that waits and reads the other checkouts' remotes; the board keeps answering; the limit counts from the reader's ready line, so a reader that starts more slowly than the limit still reads", async t => {
  const w = world(["aslow", "fast"]);
  const LIMIT_MS = 1000, EACH_READER_STARTS_MORE_SLOWLY_THAN_THE_LIMIT_AS_ON_A_BUSY_CI_RUNNER = 1500, READER_START_MS = EACH_READER_STARTS_MORE_SLOWLY_THAN_THE_LIMIT_AS_ON_A_BUSY_CI_RUNNER;
  const TWO_READER_STARTS_AND_ONE_LIMIT_TWICE_OVER_PLUS_THE_NORMAL_WAIT_FOR_A_BUSY_RUNNER = 2 * (2 * READER_START_MS + LIMIT_MS) + START_MS, REMOTE_MS = TWO_READER_STARTS_AND_ONE_LIMIT_TWICE_OVER_PLUS_THE_NORMAL_WAIT_FOR_A_BUSY_RUNNER;
  const board = await startBoard(t, w, { SAGE_TEST_OUTSIDE_FOR: String(LIMIT_MS), SAGE_TEST_READER_START: String(READER_START_MS) });
  await board.until(model => model.projects.length === 2, START_MS, "the first model with both projects");
  const shown = await board.until(model => remote(model, "fast") === "sample-owner/fast", REMOTE_MS, "the model with the fast checkout's remote");
  assert.equal(remote(shown.model, "aslow"), UNREAD, "the remote of the checkout whose read waits stays unknown");
});

function blockedGitWorld(verified) {
  const w = world([]), book = join(w.root, "blocked-abc123"), checkout = join(w.base, "blocked"), config = join(checkout, ".git", "config"), at = "2026-11-30T10:00:00.000Z";
  assert.equal(spawnSync("git", ["init", "-q", checkout], { env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } }).status, 0, "git init makes the checkout");
  mkdirSync(book, { recursive: true });
  const tasks = Array.from({ length: verified }, (_, i) => `T${i + 1}\tSample verified task ${i + 1}\tsmall\t\tbuild,code-review\tverified\tsage/t${i + 1}\t${i + 5}\t0\t`);
  const ledger = tasks.map((_, i) => `T${i + 1}\t${i + 5}\t${String(i + 1).repeat(40)}\tchecks-pass\t1\t\t${at}`);
  for (const [table, rows] of Object.entries({
    tasks: ["id\ttitle\tsize\trisk\troute\tstate\tbranch\tpr\tround\tkeys", ...tasks], ledger: ["task\tpr\tsha\tkind\tcycle\trun\tat", ...ledger],
    runs: ["id\ttask\trole\tround\tcandidate\tbranch\tstatus\ttokens\treport\tstarted\tended"], findings: ["task\tkey\tround\tsource\tseverity\tsummary\ttriage\treason\tstatus"],
    gates: ["id\ttask\tquestion\toptions\trecommendation\tdefault\tanswer\tat"], decisions: ["at\ttask\tdecision\twhy"], milestones: ["id\tname\tgoal\tpilot\tgate\tat"],
  })) writeFileSync(join(book, `${table}.tsv`), `${rows.join("\n")}\n`);
  writeFileSync(join(book, "checkout.txt"), `${checkout}\n`);
  writeFileSync(join(w.root, "projects.tsv"), `logbook\tat\thow\nblocked-abc123\t${at}\tinit\n`);
  writeFileSync(join(w.base, "config.plain"), `[remote "origin"]\n\turl = git@github.com:sample-owner/blocked.git\n`);
  rmSync(config);
  assert.equal(spawnSync("mkfifo", [config]).status, 0, "mkfifo makes the checkout's .git/config a FIFO with no writer, so each open of it waits, as under a macOS privacy prompt");
  const gate = w.release;
  w.release = () => {
    gate();
    if (w.opened) return;
    w.opened = [openSync(config, constants.O_RDONLY | constants.O_NONBLOCK), openSync(config, constants.O_WRONLY | constants.O_NONBLOCK)];
    renameSync(join(w.base, "config.plain"), config);
    for (const fd of w.opened.reverse()) closeSync(fd);
  };
  return w;
}
const UNCHECKED = /^The merge check is not checked yet on [0-9a-f]{7}: the board is still reading the project's checkout\.$/;
const merges = model => model.tasks.filter(task => task.project === "blocked-abc123").map(task => task.why);

test("T1321 (F-T1321-2): while a checkout's files wait, a board with two verified tasks there starts in its normal time, says that the merge check is not checked yet, and checks it when the read ends", async t => {
  const w = blockedGitWorld(2);
  const board = await startBoard(t, w);
  const first = await board.until(model => model.projects.some(project => project.books.includes("claude/blocked-abc123")), START_MS, "the first model with the project");
  assert.ok(first.at < START_MS, `the board gave its first model ${first.at} ms after it listened`);
  assert.equal(merges(first.model).length, 2, "the model has both verified tasks");
  for (const why of merges(first.model)) assert.match(why, UNCHECKED, "each verified task says that its merge check is not checked yet");
  const ONE_READER_START_AND_THE_CHECKS_GIT_READS_ON_A_BUSY_RUNNER = 3 * START_MS;
  w.release();
  const checked = await board.until(model => merges(model).every(why => why && !UNCHECKED.test(why)), ONE_READER_START_AND_THE_CHECKS_GIT_READS_ON_A_BUSY_RUNNER, "the model with the merge checks after the read ended");
  for (const why of merges(checked.model)) assert.match(why, /^The merge check (?:refuses|passes on) [0-9a-f]{7}/, "the board ran the merge check when the checkout's read ended");
});

test("T1321 (F-T1321-6): a checkout whose read was stopped at the time limit is read again when its wait ends, with no other build of the board", async t => {
  const w = world(["aslow", "fast"]);
  const LIMIT_MS = 1000, AGAIN_MS = 2000;
  const board = await startBoard(t, w, { SAGE_TEST_OUTSIDE_FOR: String(LIMIT_MS), SAGE_TEST_OUTSIDE_AGAIN: String(AGAIN_MS) });
  const READER_STARTS_AND_THE_LIMIT_ON_A_BUSY_RUNNER = LIMIT_MS + 2 * START_MS;
  const fast = await board.until(model => remote(model, "fast") === "sample-owner/fast", READER_STARTS_AND_THE_LIMIT_ON_A_BUSY_RUNNER, "the model with the fast checkout's remote");
  assert.equal(remote(fast.model, "aslow"), UNREAD, "the board stopped the read that waited, so that remote is unknown");
  w.release();
  await board.until(model => remote(model, "aslow") === "sample-owner/aslow", AGAIN_MS + READER_STARTS_AND_THE_LIMIT_ON_A_BUSY_RUNNER, "the model with the remote of the checkout that was slow, after its wait");
});
