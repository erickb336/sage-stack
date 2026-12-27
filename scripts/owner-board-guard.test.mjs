import "./test-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BOARD_PORT } from "../packages/sage-core/message.mjs";
import { boardCommandPort } from "./fixtures/board-port.mjs";
import { GUARD, LOG, OWNER_PORT } from "./fixtures/owner-board-guard.mjs";

const PROBE = new URL("../packages/sage-core/board-probe.mjs", import.meta.url).href;
const TRIES = `
import { createServer } from "node:net";
import { Worker } from "node:worker_threads";
import { probeBoard } from ${JSON.stringify(PROBE)};
const port = Number(process.argv[1]);
const listened = await new Promise((done) => createServer().once("error", (error) => done(error.code)).listen(port, "127.0.0.1", () => done("listening")));
const inWorker = 'import { connect } from "node:net"; import { parentPort } from "node:worker_threads"; connect(' + port + ', "127.0.0.1").once("error", (e) => parentPort.postMessage(e.code)).once("connect", () => parentPort.postMessage("connected"));';
const worker = await new Promise((done) => new Worker(inWorker, { eval: true }).once("message", done));
console.log(JSON.stringify({ probe: (await probeBoard({ port })).kind, listened, worker, fetched: await fetch("http://127.0.0.1:" + port + "/").then(() => "answered", (error) => error.cause?.code) }));
`;

async function guarded(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "sage-owner-guard-")));
  const port = await boardCommandPort(), accepted = [];
  const holder = createServer((socket) => { accepted.push(socket.remotePort); socket.destroy(); });
  await new Promise((done) => holder.listen(port, "127.0.0.1", done));
  t.after(async () => { await new Promise((done) => holder.close(done)); rmSync(dir, { recursive: true, force: true }); });
  const run = (vars) => spawnSync(process.execPath, ["--input-type=module", "-e", TRIES, String(port)], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: dir, SAGE_HOME: join(dir, "sage"), NODE_OPTIONS: GUARD, SAGE_TEST_GUARDED_PORTS: String(port), ...vars } });
  return { dir, port, accepted, run };
}

test("T1218: the guard watches the board's default port, the owner's board", () => {
  assert.equal(OWNER_PORT, BOARD_PORT);
});

test("T1218: under the guard, no connection and no listener reaches a guarded port, from the board probe, a worker thread or fetch, and each try goes to the run's log", async (t) => {
  const { dir, port, accepted, run } = await guarded(t);
  const log = join(dir, "owner-port.log");
  const tried = run({ [LOG]: log });
  assert.equal(tried.status, 0, tried.stderr);
  assert.deepEqual(JSON.parse(tried.stdout), { probe: "other", listened: "ESAGEOWNERPORT", worker: "ESAGEOWNERPORT", fetched: "ESAGEOWNERPORT" });
  assert.deepEqual(accepted, [], "the holder of the port saw no connection");
  const lines = readFileSync(log, "utf8").trim().split("\n");
  assert.equal(lines.length, 4, lines.join("\n"));
  assert.deepEqual(lines.map((line) => / (connects to|listens on) port (\d+):/.exec(line)?.slice(1)), [["listens on", String(port)], ["connects to", String(port)], ["connects to", String(port)], ["connects to", String(port)]]);
});

test("T1218: a test process that reaches a guarded port fails at its exit with one line for each try, also when the code under test swallows the error", async (t) => {
  const { accepted, run } = await guarded(t);
  const tried = run({ [LOG]: "" });
  assert.equal(tried.status, 1, "the process fails");
  assert.match(tried.stderr, /^A test reached the owner's board port 43123 \(T1218\)\. Nothing connected: the guard refused each try\. Give each test a free board port:\n- process \d+ listens on port \d+: /);
  assert.equal(tried.stderr.match(/^- process /gm).length, 4);
  assert.deepEqual(accepted, []);
  const quiet = spawnSync(process.execPath, ["--input-type=module", "-e", "await fetch('http://127.0.0.1:9/').catch(() => {})"], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: tmpdir(), NODE_OPTIONS: GUARD, [LOG]: "" } });
  assert.deepEqual([quiet.status, quiet.stderr], [0, ""], "a process that reaches no guarded port passes and prints nothing");
  assert.equal(existsSync(join(tmpdir(), `sage-test-owner-port-${quiet.pid}.log`)), false, "and leaves no log");
});

const SETUP = new URL("./test-env.mjs", import.meta.url).href;

async function decoyHome(t) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "sage-decoy-home-"))), port = await boardCommandPort(), accepted = [];
  mkdirSync(join(home, ".config", "sage-board"), { recursive: true });
  writeFileSync(join(home, ".config", "sage-board", "board.port"), `${port}\n`);
  writeFileSync(join(home, ".config", "sage-board", "board.json"), "{}\n");
  const holder = createServer((socket) => { accepted.push(socket.remotePort); socket.destroy(); });
  await new Promise((done) => holder.listen(port, "127.0.0.1", done));
  t.after(async () => { await new Promise((done) => holder.close(done)); rmSync(home, { recursive: true, force: true }); });
  const setup = (body) => spawnSync(process.execPath, ["--input-type=module", "-e", `import ${JSON.stringify(SETUP)};\nimport { spawnSync } from "node:child_process";\n${body}`], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: home } });
  return { home, accepted, setup };
}

test("T1439: under the shared test setup, a child whose env spreads process.env gets a scratch HOME, so the board probe never reads the board config of the home that the test started with", async (t) => {
  const { home, accepted, setup } = await decoyHome(t);
  const probe = `import { boardAnswers, boardFolder, servedPort } from ${JSON.stringify(PROBE)}; console.log(JSON.stringify({ folder: boardFolder(), port: servedPort(), answers: boardAnswers() }));`;
  const run = setup(`const child = spawnSync(process.execPath, ["--input-type=module", "-e", ${JSON.stringify(probe)}], { encoding: "utf8", env: { ...process.env } });\nprocess.stdout.write(child.stdout); process.stderr.write(child.stderr);`);
  assert.equal(run.status, 0, run.stderr);
  const seen = JSON.parse(run.stdout);
  assert.deepEqual([seen.port, seen.answers], [null, false], `the child read ${seen.folder}`);
  assert.ok(!seen.folder.startsWith(home), `the child's board folder ${seen.folder} is under the home that the test started with`);
  assert.deepEqual(accepted, [], "the holder of the decoy board port saw no connection");
});

test("T1439: the shared test setup refuses a child env whose HOME is the home that the test started with, and the file fails at its exit", async (t) => {
  const { home, setup } = await decoyHome(t);
  const run = setup(`for (const env of [{ PATH: process.env.PATH, HOME: ${JSON.stringify(home)} }, { PATH: process.env.PATH, HOME: ${JSON.stringify(`${home}/`)} }]) try { spawnSync(process.execPath, ["-e", ""], { env }); console.log("ran"); } catch (e) { console.log(e.message); }`);
  assert.equal(run.status, 1, run.stdout);
  assert.deepEqual(run.stdout.trim().split("\n").map((line) => /^a test reached the real home folder: spawnSync\(\) with an env whose HOME is the real home at file:.*\[eval1\]:\d+:\d+\. Give that env a scratch HOME\.$/.test(line)), [true, true], run.stdout);
  assert.match(run.stderr, /^A test reached the real home folder \(T944, T969\)\. Give each env a scratch HOME:\nat file:.*\[eval1\]/);
});

test("T1445: a test process that loads the shared test setup and reaches a guarded port also fails at its exit with one line for the try", async (t) => {
  const { dir, port, accepted } = await guarded(t);
  const run = spawnSync(process.execPath, ["--input-type=module", "-e", `import ${JSON.stringify(SETUP)};\nawait fetch("http://127.0.0.1:${port}/").catch(() => {});`], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: dir, SAGE_TEST_GUARDED_PORTS: String(port), [LOG]: "" } });
  assert.equal(run.status, 1, run.stderr);
  assert.equal(run.stderr.match(new RegExp(`^- process \\d+ connects to port ${port}: `, "gm"))?.length, 1, run.stderr);
  assert.deepEqual(accepted, []);
});
