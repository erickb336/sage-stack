import "./test-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { closeSync, constants, mkdirSync, mkdtempSync, openSync, realpathSync, rmSync, writeFileSync } from "node:fs";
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
  return { base, root, gate, slow: join(base, names[0]), released: [] };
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
    releaseEveryOpenOfTheGateWhileTheTestHoldsBothEnds(w);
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
