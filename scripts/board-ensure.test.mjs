import "./test-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs, { chmodSync, cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer, request } from "node:http";
import { createServer } from "node:net";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { finished } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { createBoardConfig, readBoardConfig, runBoardCli } from "../packages/sage-board/cli.mjs";
import { createBoardServer } from "../packages/sage-board/server.mjs";
import { boardPort, configId } from "../packages/sage-core/index.mjs";
import { buildBoardModel } from "../packages/sage-core/board-model.mjs";
import { renderBoardText } from "../packages/sage-core/board-render.mjs";
import { messageMiss } from "../packages/sage-core/message-checks.mjs";
import { boardCommandPort } from "./fixtures/board-port.mjs";

const CLI = fileURLToPath(new URL("../packages/sage-board/cli.mjs", import.meta.url));
const PLUGIN_CLI = fileURLToPath(new URL("../plugins/sage/board/cli.mjs", import.meta.url));

const TEST_CHILD = fileURLToPath(new URL("./board-test-child.mjs", import.meta.url));
const owned = new Map();
let beforeStop = () => {};
function startBoard(cli, args, env, cwd) {
  const child = spawn(process.execPath, [TEST_CHILD, cli, ...args], { cwd, env, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  const exited = new Promise((done, fail) => { child.once("error", fail); child.once("exit", done); });
  const closed = Promise.all([exited, finished(child.stdout), finished(child.stderr)]);
  owned.set(child, { home: env.HOME, closed });
  child.on("message", message => {
    if (message.kind === "stop-request") {
      beforeStop();
      for (const [root, record] of owned) if (record.home === env.HOME && root.connected) root.send({ kind: "close-pid", pid: message.pid }, () => {});
    }
  });
  return child;
}
async function closeChild(child) {
  if (child.connected) child.send({ kind: "close-tree" }, () => {});
  await owned.get(child).closed;
  owned.delete(child);
}
async function closeHome(home) {
  await Promise.all([...owned].filter(([, record]) => record.home === home).map(([child]) => closeChild(child)));
}
function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), "sage-board-ensure-"));
  t.after(async () => { await closeHome(join(dir, "home")); rmSync(dir, { recursive: true, force: true }); });
  const env = { ...process.env, HOME: join(dir, "home") };
  delete env.CODEX_HOME;
  delete env.SAGE_HOME;
  delete env.SAGE_SHARED_HOME;
  return { dir, env, config: join(dir, "home", ".config", "sage-board", "board.json") };
}

function resultOf(child) {
  return new Promise((resolve, reject) => {
    const failed = status => { cleanup(); reject(new Error(`board wrapper exited before its result (${status})`)); };
    const received = message => { if (message.kind === "result") { cleanup(); resolve(message); } };
    const cleanup = () => { child.off("close", failed); child.off("message", received); child.off("error", failed); };
    child.once("close", failed); child.once("error", failed); child.on("message", received);
  });
}
function board(cli, args, env) {
  const child = startBoard(cli, ["board", ...args], env);
  child.stdout.resume(); child.stderr.resume();
  return resultOf(child);
}

const get = (port) => new Promise((done) => {
  const req = request({ host: "127.0.0.1", port, path: "/", agent: false, headers: { Host: `127.0.0.1:${port}` } }, (response) => {
    let body = ""; response.setEncoding("utf8"); response.on("data", (chunk) => { body += chunk; });
    response.on("end", () => done({ status: response.statusCode, location: response.headers.location, body, board: response.headers["x-sage-board"] }));
  });
  req.once("error", (error) => done({ error: error.code }));
  req.end();
});

async function stop(dir, _port) { await closeHome(join(dir, "home")); }

test("T216: setup without --sources lists the standard Claude and Codex roots and the shared root of the current user, also when they are missing", async (t) => {
  const { dir, env, config } = scratch(t);
  const made = await board(CLI, ["--setup"], env);
  assert.equal(made.status, 0, made.stderr);
  assert.equal(made.stdout, `Board config created: ${config}. Start the board with node ${CLI} board --ensure\n`);
  const written = JSON.parse(readFileSync(config, "utf8"));
  assert.deepEqual(written.sources, [
    { id: "claude", label: "Claude", provider: "claude", path: join(dir, "home", ".claude", "sage") },
    { id: "codex", label: "Codex", provider: "codex", path: join(dir, "home", ".codex", "sage") },
    { id: "shared", label: "Shared", path: join(dir, "home", ".sage") },
  ]);
  assert.equal(written.port, 43123);
  assert.deepEqual(Object.keys(written).sort(), ["port", "sources", "version"], "T229, T1053: setup writes no secret, password or allowed hosts");
  assert.equal(statSync(config).mode & 0o777, 0o600);
  const moved = { ...env, CLAUDE_CONFIG_DIR: join(dir, "claude-config"), CODEX_HOME: join(dir, "codex-home") };
  const other = join(dir, "other", "board.json");
  assert.equal((await board(CLI, ["--setup", "--config", other], moved)).status, 0);
  assert.deepEqual(JSON.parse(readFileSync(other, "utf8")).sources.map((source) => source.path), [join(dir, "claude-config", "sage"), join(dir, "codex-home", "sage"), join(dir, "home", ".sage")]);
  const shared = join(dir, "shared", "board.json");
  assert.equal((await board(CLI, ["--setup", "--config", shared], { ...moved, SAGE_HOME: join(dir, "sage-home") })).status, 0);
  assert.deepEqual(JSON.parse(readFileSync(shared, "utf8")).sources, [{ id: "sage", label: "Sage", path: join(dir, "sage-home") }, { id: "shared", label: "Shared", path: join(dir, "sage-home", "shared") }]);
  const explicit = join(dir, "explicit", "board.json");
  assert.equal((await board(CLI, ["--setup", "--config", explicit, "--sources", JSON.stringify([{ id: "one", path: join(dir, "one") }])], env)).status, 0);
  assert.deepEqual(JSON.parse(readFileSync(explicit, "utf8")).sources, [{ id: "one", path: join(dir, "one") }]);
  const again = await board(CLI, ["--setup"], env);
  assert.equal(again.status, 1);
  assert.deepEqual(JSON.parse(readFileSync(config, "utf8")), written);
});

test("T216: ensure sets the board up, starts one detached server, and leaves a running server as it is", async (t) => {
  const { dir, env, config } = scratch(t);
  const port = await boardCommandPort();
  try {
    const first = await board(CLI, ["--ensure", "--port", String(port)], env);
    assert.equal(first.status, 0, first.stderr);
    assert.equal(first.stdout, `Sage board started: http://127.0.0.1:${port}/ · only on this Mac.\n`);
    const { secret, password, allowedHosts, sources } = JSON.parse(readFileSync(config, "utf8"));
    assert.deepEqual([secret, password, allowedHosts], [undefined, undefined, undefined], "T229, T1053: ensure writes no secret, password or allowed hosts");
    assert.deepEqual(sources.map((source) => source.id), ["claude", "codex", "shared"]);
    const page = await get(port);
    assert.deepEqual([page.status, page.location], [302, "/app/"], "the board's address opens the app");
    const pidFile = join(dir, "home", ".config", "sage-board", "board.pid"), log = join(dir, "home", ".config", "sage-board", "board.log");
    const pid = readFileSync(pidFile, "utf8");
    assert.match(pid, /^[1-9]\d*\n$/);
    assert.match(page.board, new RegExp(`^id=${configId(config)}; pid=${pid.trim()}; started=\\d+$`), "the server names this config and its own pid");
    assert.equal(statSync(log).mode & 0o777, 0o600);
    const second = await board(CLI, ["--ensure"], env);
    assert.equal(second.status, 0, second.stderr);
    assert.equal(second.stdout, `Sage board is running: http://127.0.0.1:${port}/ · only on this Mac.\n`);
    assert.equal(readFileSync(pidFile, "utf8"), pid, "no second server started");
    const settings = await board(CLI, ["--ensure", "--port", String(port)], env);
    assert.equal(settings.status, 1);
    assert.equal(settings.stderr, `sage board: the board config ${config} exists, and setup does not change it. To move the board to another port, run node ${CLI} board --port <port> --config ${config}. To change another setting, first run node ${CLI} board --stop --config ${config}, then edit that file, then ask for the board again. To set the board up again, remove the file first.\n`);
  } finally { await stop(dir, port); }
});

const UNREACHABLE = `--import=${JSON.stringify(fileURLToPath(new URL("./fixtures/unreachable-board.mjs", import.meta.url)))}`;

test("T1208: when this shell cannot reach 127.0.0.1 but the board's log has its ready line from this start, ensure says that the board started, gives its address, and exits with its own code", async (t) => {
  const { dir, env } = scratch(t);
  const port = await boardCommandPort();
  try {
    const run = await board(CLI, ["--ensure", "--port", String(port)], { ...env, NODE_OPTIONS: UNREACHABLE });
    assert.equal(run.stderr, `sage board: the board started, but this shell cannot reach 127.0.0.1 (for example a sandbox); open http://127.0.0.1:${port}/ in a browser.\n`);
    assert.equal(run.status, 3, "not 1, the code of a real failure");
    assert.equal(run.stdout, "");
    const page = await get(port);
    assert.equal(page.status, 302, "the board runs: a shell that can reach it gets its answer");
    assert.match(page.board, /^id=[a-f0-9]{16}; pid=\d+; started=\d+$/);
  } finally { await stop(dir, port); }
});

const listensLine = (port) => `sage board: a program listens on 127.0.0.1:${port}, but this shell cannot connect to it (for example a sandbox), so ensure starts no second board. If it is the board, open http://127.0.0.1:${port}/ in a browser. If it is another program: Stop that program, or move the board to a free port: run node ${CLI} board --port ${port + 1} (any free port from 1024 to 65535 works).\n`;

test("T1218 F-T1218-2: when the board runs but this shell cannot connect to it, ensure says that a program listens on the port, starts no second board, and exits with the unreachable code", async (t) => {
  const { dir, env, config } = scratch(t);
  const port = await boardCommandPort();
  try {
    assert.equal((await board(CLI, ["--ensure", "--port", String(port)], env)).status, 0);
    const log = join(dirname(config), "board.log"), pid = readFileSync(join(dirname(config), "board.pid"), "utf8"), logged = readFileSync(log, "utf8");
    const run = await board(CLI, ["--ensure"], { ...env, NODE_OPTIONS: UNREACHABLE });
    assert.equal(run.stderr, listensLine(port));
    assert.equal(run.status, 3, "the code of a shell that cannot reach the board, not 1");
    assert.equal(run.stdout, "");
    assert.equal(readFileSync(log, "utf8"), logged, "no second server wrote to the log");
    assert.equal(readFileSync(join(dirname(config), "board.pid"), "utf8"), pid);
    assert.match((await get(port)).board, new RegExp(`^id=${configId(config)}; pid=${pid.trim()}; started=\\d+$`), "the first board answers");
  } finally { await stop(dir, port); }
});

test("T1218 F-T1218-2: when another program holds the port and this shell cannot connect to it, ensure gives the same line and starts nothing, also when the log has a ready line from an earlier start", async (t) => {
  const { dir, env, config } = scratch(t);
  const port = await boardCommandPort();
  createBoardConfig(config, { sources: [{ id: "sample", path: join(dir, "logbooks") }], port });
  const log = join(dirname(config), "board.log"), earlier = `Sage board: http://127.0.0.1:${port}/ · only on this Mac.\n`;
  writeFileSync(log, earlier, { mode: 0o600 });
  const holder = createServer();
  await new Promise((done) => holder.listen(port, "127.0.0.1", done));
  try {
    const run = await board(CLI, ["--ensure"], { ...env, NODE_OPTIONS: UNREACHABLE });
    assert.equal(run.stderr, listensLine(port));
    assert.equal(run.status, 3);
    assert.equal(readFileSync(log, "utf8"), earlier, "no server started");
    assert.equal(existsSync(join(dirname(config), "board.pid")), false);
  } finally { await new Promise((done) => holder.close(done)); await stop(dir, port); }
});

test("F-T1386-15: each line that ensure --link prints, also when this shell cannot reach the board, passes the message check right after the chat board, as the board note asks; the same link in the chief's own words is stopped", async (t) => {
  const { dir, env } = scratch(t);
  const port = await boardCommandPort();
  const chat = renderBoardText(buildBoardModel([], { now: "2026-10-08T20:00:00Z" }), { port });
  try {
    const started = await board(CLI, ["--ensure", "--link", "--port", String(port)], { ...env, NODE_OPTIONS: UNREACHABLE });
    assert.match(started.stderr, /^sage board: the board started, but this shell cannot reach 127\.0\.0\.1 .*#pair=/);
    const listens = await board(CLI, ["--ensure", "--link"], { ...env, NODE_OPTIONS: UNREACHABLE });
    assert.match(listens.stderr, /^sage board: a program listens on 127\.0\.0\.1:\d+, .*#pair=/);
    const ready = await board(CLI, ["--ensure", "--link"], env);
    assert.match(ready.stdout, /^Sage board is running: .*#pair=/);
    for (const line of [started.stderr, listens.stderr, ready.stdout].map((out) => out.trimEnd())) {
      assert.equal(messageMiss(`${chat}\n\n${line}`), undefined, line);
      assert.ok(messageMiss(`${chat}\n\nOpen ${line.slice(line.indexOf("http"))}`)?.names.includes("pairing link"), "the link copied into own words");
      assert.deepEqual(messageMiss(`${chat}\n\n${line} T12 waits for G7. Shall I merge it?`)?.names, ["pairing link", "raw ids", "hidden ask"], "F-T1386-21: words added to the printed line");
      assert.deepEqual(messageMiss(`${chat}\n\n${line.replace("#pair=", "#pair=x or http://evil.example/#pair=")}`)?.names, ["pairing link"], "F-T1386-21: a link added to the printed line");
    }
  } finally { await stop(dir, port); }
});

const pairWith = (port, link) => new Promise((done, fail) => {
  const req = request({ host: "127.0.0.1", port, path: "/api/pair", method: "POST", agent: false, headers: { Host: `127.0.0.1:${port}`, Origin: `http://127.0.0.1:${port}`, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" } }, (response) => {
    let body = ""; response.setEncoding("utf8"); response.on("data", (chunk) => { body += chunk; });
    response.on("end", () => done({ status: response.statusCode, outcome: JSON.parse(body).outcome, cookie: Boolean(response.headers["set-cookie"]) }));
  });
  req.once("error", fail);
  req.end(JSON.stringify({ link }));
});

test("T1125: ensure --link gives the board's address with a one-time pairing link that the running board takes once, and a newer link replaces it", async (t) => {
  const { dir, env } = scratch(t);
  const port = await boardCommandPort();
  try {
    const line = new RegExp(`^Sage board (started|is running): http://127\\.0\\.0\\.1:${port}/app/#pair=([A-Za-z0-9_-]{43}) · only on this Mac\\. The link pairs the first browser that opens it, once, within 10 minutes\\.\\n$`);
    const first = await board(CLI, ["--ensure", "--link", "--port", String(port)], env);
    assert.equal(first.status, 0, first.stderr);
    const [, started, key] = line.exec(first.stdout) ?? assert.fail(first.stdout);
    assert.equal(started, "started");
    assert.doesNotMatch(readFileSync(join(dir, "home", ".config", "sage-board", "board.log"), "utf8"), new RegExp(key), "the key is not in the board's log");
    const second = await board(CLI, ["--ensure", "--link"], env);
    const [, running, newer] = line.exec(second.stdout) ?? assert.fail(second.stdout);
    assert.equal(running, "is running");
    assert.notEqual(newer, key, "each link has its own key");
    assert.deepEqual(await pairWith(port, key), { status: 200, outcome: "replaced", cookie: false });
    assert.deepEqual(await pairWith(port, newer), { status: 200, outcome: "paired", cookie: true });
    assert.deepEqual(await pairWith(port, newer), { status: 200, outcome: "used", cookie: false });
    assert.equal((await board(CLI, ["--ensure"], env)).stdout, `Sage board is running: http://127.0.0.1:${port}/ · only on this Mac.\n`, "without --link, ensure makes no link");
  } finally { await stop(dir, port); }
});

test("T1135: ensure --project names the chat's project in the link, by its logbook folder, read only; a folder with no logbook gives the link with no project", async (t) => {
  const { dir, env } = scratch(t);
  const port = await boardCommandPort(), checkout = join(dir, "work", "recipes"), logbook = join(dir, "home", ".claude", "sage", "recipes-1a2b3c");
  mkdirSync(checkout, { recursive: true }); mkdirSync(logbook, { recursive: true });
  writeFileSync(join(logbook, "checkout.txt"), `${checkout}\n`);
  writeFileSync(join(logbook, "tasks.tsv"), "id\ttitle\tsize\trisk\troute\tstate\tbranch\tpr\tround\tkeys\thold\textra\n");
  const before = readdirSync(logbook).sort();
  try {
    const linked = await board(CLI, ["--ensure", "--link", "--port", String(port), "--project", checkout], env);
    assert.equal(linked.status, 0, linked.stderr);
    assert.match(linked.stdout, new RegExp(`^Sage board started: http://127\\.0\\.0\\.1:${port}/app/#pair=[A-Za-z0-9_-]{43}&project=recipes-1a2b3c · only on this Mac\\.`));
    assert.equal((await board(CLI, ["--ensure", "--project", checkout], env)).stdout, `Sage board is running: http://127.0.0.1:${port}/app/#project=recipes-1a2b3c · only on this Mac.\n`, "without --link, the address opens the project");
    assert.equal((await board(CLI, ["--ensure", "--project", join(dir, "work", "elsewhere")], env)).stdout, `Sage board is running: http://127.0.0.1:${port}/ · only on this Mac.\n`, "no logbook names that folder, so the link names no project");
    assert.deepEqual(readdirSync(logbook).sort(), before, "the lookup writes nothing in the logbook");
    const plain = `Sage board is running: http://127.0.0.1:${port}/ · only on this Mac.\n`;
    for (const folder of [join(dir, "work", "re\u200bcipes"), "work/recipes"]) {
      const odd = await board(CLI, ["--ensure", "--project", folder], env);
      assert.deepEqual([odd.status, odd.stdout, odd.stderr], [0, plain, ""], `F-T1135-2: a folder that is not a plain absolute path still gives the address, with no project: ${JSON.stringify(folder)}`);
    }
  } finally { await stop(dir, port); }
});

test("T1135 F-T1135-1: ensure --project finds the project from a subfolder, a linked worktree and a linked path, read only", async (t) => {
  const { dir, env } = scratch(t);
  const port = await boardCommandPort(), checkout = join(dir, "work", "recipes"), worktree = join(dir, "work", "recipes-wt"), logbook = join(dir, "home", ".claude", "sage", "recipes-1a2b3c");
  mkdirSync(checkout, { recursive: true }); mkdirSync(logbook, { recursive: true });
  writeFileSync(join(logbook, "checkout.txt"), `${checkout}\n`);
  writeFileSync(join(logbook, "tasks.tsv"), "id\ttitle\tsize\trisk\troute\tstate\tbranch\tpr\tround\tkeys\thold\textra\n");
  const git = (...args) => { const run = spawnSync("git", ["-c", "user.name=Sample", "-c", "user.email=sample@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: checkout, env: { ...env, GIT_CONFIG_NOSYSTEM: "1" }, encoding: "utf8" }); assert.equal(run.status, 0, run.stderr); };
  git("init", "-q"); git("commit", "-q", "--allow-empty", "-m", "sample"); git("worktree", "add", "-q", "--detach", worktree);
  mkdirSync(join(checkout, "src")); mkdirSync(join(worktree, "src")); symlinkSync(join(dir, "work"), join(dir, "alias"));
  try {
    assert.equal((await board(CLI, ["--ensure", "--port", String(port), "--project", checkout], env)).status, 0);
    for (const folder of [join(checkout, "src"), worktree, join(worktree, "src"), join(dir, "alias", "recipes-wt", "src")]) {
      assert.equal((await board(CLI, ["--ensure", "--project", folder], env)).stdout, `Sage board is running: http://127.0.0.1:${port}/app/#project=recipes-1a2b3c · only on this Mac.\n`, folder);
    }
  } finally { await stop(dir, port); }
});

test("T1135 F-T1135-3: ensure --name-hex names the asked project in the link; a name of no project, or bad hex, gives no project", async (t) => {
  const { dir, env } = scratch(t);
  const port = await boardCommandPort(), logbook = join(dir, "home", ".claude", "sage", "recipes-1a2b3c"), hex = name => Buffer.from(name, "utf8").toString("hex");
  mkdirSync(logbook, { recursive: true });
  writeFileSync(join(logbook, "tasks.tsv"), "id\ttitle\tsize\trisk\troute\tstate\tbranch\tpr\tround\tkeys\thold\textra\n");
  try {
    const named = await board(CLI, ["--ensure", "--link", "--port", String(port), "--project", join(dir, "work", "other"), "--name-hex", hex("Recipes")], env);
    assert.match(named.stdout, /\/app\/#pair=[A-Za-z0-9_-]{43}&project=recipes-1a2b3c · /, "the asked name wins over the chat's folder");
    for (const bad of [hex("nothing"), "zz", "e2"]) assert.equal((await board(CLI, ["--ensure", "--name-hex", bad], env)).stdout, `Sage board is running: http://127.0.0.1:${port}/ · only on this Mac.\n`, bad);
    const alone = await board(CLI, ["--stop", "--name-hex", hex("recipes")], env);
    assert.deepEqual([alone.status, alone.stderr], [1, "sage board: --name-hex goes with --ensure only\n"]);
  } finally { await stop(dir, port); }
});

test("T216: ensure gives one line when another program holds the port, and starts nothing", async (t) => {
  const { dir, env, config } = scratch(t);
  const other = createHttpServer((request, response) => response.end("another program\n"));
  const otherPort = await boardCommandPort();
  await new Promise((accept) => other.listen(otherPort, "127.0.0.1", accept));
  const { port } = other.address();
  try {
    assert.equal((await board(CLI, ["--setup", "--port", String(port)], env)).status, 0);
    const busy = await board(CLI, ["--ensure"], env);
    assert.equal(busy.status, 1);
    assert.equal(busy.stdout, "");
    assert.equal(busy.stderr, `sage board: the board server is not running: another program answers on 127.0.0.1:${port}. Stop that program, or move the board to a free port: run node ${CLI} board --port ${port + 1} (any free port from 1024 to 65535 works).\n`);
    assert.equal(existsSync(join(dir, "home", ".config", "sage-board", "board.pid")), false);
    assert.equal(existsSync(join(dir, "home", ".config", "sage-board", "board.log")), false);
  } finally {
    other.closeAllConnections();
    await new Promise((accept) => other.close(accept));
    await stop(dir, port);
  }
});

test("T216: two ensures at once start one board, and board.pid names the process that answers (F-T216-6)", async (t) => {
  const { dir, env, config } = scratch(t);
  const port = await boardCommandPort();
  try {
    assert.equal((await board(CLI, ["--setup", "--port", String(port)], env)).status, 0);
    const both = await Promise.all([board(CLI, ["--ensure"], env), board(CLI, ["--ensure"], env)]);
    for (const run of both) assert.equal(run.status, 0, run.stderr);
    for (const run of both) assert.match(run.stdout, /^Sage board (?:started|is running): /);
    const answering = (await get(port)).board.match(/pid=(\d+)/)[1];
    assert.equal(readFileSync(join(dirname(config), "board.pid"), "utf8"), `${answering}\n`);
  } finally { await stop(dir, port); }
});

const SLOW_ANSWER = `--import=${JSON.stringify(fileURLToPath(new URL("./fixtures/slow-answer-board.mjs", import.meta.url)))}`;

test("T1271: while the first ensure's board holds the port and does not answer yet, a second ensure waits for it and exits 0, with one board", async (t) => {
  const { dir, env, config } = scratch(t);
  const port = await boardCommandPort(), bound = join(dir, "bound");
  try {
    assert.equal((await board(CLI, ["--setup", "--port", String(port)], env)).status, 0);
    const first = board(CLI, ["--ensure"], { ...env, NODE_OPTIONS: SLOW_ANSWER, BOARD_TEST_BOUND_FILE: bound });
    for (const end = Date.now() + 10_000; !existsSync(bound) && Date.now() < end;) await new Promise((wake) => setTimeout(wake, 20));
    assert.equal(existsSync(bound), true, "the first ensure's board holds the port");
    const second = await board(CLI, ["--ensure"], env);
    assert.equal(second.status, 0, second.stderr);
    assert.equal(second.stdout, `Sage board is running: http://127.0.0.1:${port}/ · only on this Mac.\n`);
    const started = await first;
    assert.equal(started.status, 0, started.stderr);
    assert.equal(started.stdout, `Sage board started: http://127.0.0.1:${port}/ · only on this Mac.\n`);
    const log = readFileSync(join(dirname(config), "board.log"), "utf8");
    assert.equal(log.split(`Sage board: http://127.0.0.1:${port}/ · only on this Mac.\n`).length, 2, "one server started");
    const answering = (await get(port)).board.match(/pid=(\d+)/)[1];
    assert.equal(readFileSync(join(dirname(config), "board.pid"), "utf8"), `${answering}\n`);
  } finally { await stop(dir, port); }
});

const leaveLock = (lock, age) => { writeFileSync(lock, "4242 stopped\n", { mode: 0o600 }); const at = new Date(Date.now() - age); utimesSync(lock, at, at); };
const LOCK_AGES = { "no start lock": null, "a fresh start lock": 0, "a stale start lock": 60_000 };

test("T1271 F-T1271-3: two ensures at once on a stale start lock start one board, both exit 0, and the lock is gone", async (t) => {
  const { dir, env, config } = scratch(t);
  const port = await boardCommandPort(), folder = dirname(config);
  try {
    assert.equal((await board(CLI, ["--setup", "--port", String(port)], env)).status, 0);
    leaveLock(join(folder, "board.lock"), LOCK_AGES["a stale start lock"]);
    const both = await Promise.all([board(CLI, ["--ensure"], env), board(CLI, ["--ensure"], env)]);
    for (const run of both) assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(both.map((run) => run.stdout.replace(/^Sage board (started|is running): .*\n$/, "$1")).sort(), ["is running", "started"]);
    assert.equal(readFileSync(join(folder, "board.log"), "utf8").split(`Sage board: http://127.0.0.1:${port}/ · only on this Mac.\n`).length, 2, "one server started");
    assert.deepEqual(readdirSync(folder).filter((name) => name.startsWith("board.lock")), []);
  } finally { await stop(dir, port); }
});

test("T1271 F-T1271-2: a start lock left by a stopped ensure does not hold an ensure while the board answers", async (t) => {
  const { dir, env, config } = scratch(t);
  const port = await boardCommandPort();
  try {
    assert.equal((await board(CLI, ["--ensure", "--port", String(port)], env)).status, 0);
    leaveLock(join(dirname(config), "board.lock"), LOCK_AGES["a fresh start lock"]);
    const from = Date.now(), run = await board(CLI, ["--ensure"], env);
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout, `Sage board is running: http://127.0.0.1:${port}/ · only on this Mac.\n`);
    assert.ok(Date.now() - from < 15_000, "timing-ok: a wait for the lock to go stale lasts 30 s, so 15 s leaves a wide margin on a busy machine");
  } finally { await stop(dir, port); }
});

test("T1271 F-T1271-1: a shell that cannot write the board's folder, with or without a start lock there, says that the board runs", async (t) => {
  const { dir, env, config } = scratch(t);
  const port = await boardCommandPort(), folder = dirname(config);
  try {
    assert.equal((await board(CLI, ["--ensure", "--port", String(port)], env)).status, 0);
    for (const [name, age] of Object.entries(LOCK_AGES)) {
      if (age !== null) leaveLock(join(folder, "board.lock"), age);
      chmodSync(folder, 0o500);
      try {
        const run = await board(CLI, ["--ensure"], env);
        assert.equal(run.stderr, "", name);
        assert.equal(run.stdout, `Sage board is running: http://127.0.0.1:${port}/ · only on this Mac.\n`, name);
        assert.equal(run.status, 0, name);
        const unreachable = await board(CLI, ["--ensure"], { ...env, NODE_OPTIONS: UNREACHABLE });
        assert.equal(unreachable.stderr, listensLine(port), name);
        assert.equal(unreachable.status, 3, name);
      } finally { chmodSync(folder, 0o700); rmSync(join(folder, "board.lock"), { force: true }); }
    }
  } finally { await stop(dir, port); }
});

test("T1271 F-T1218-2 F-T1271-1: a shell that cannot write the board's folder, with or without a start lock there, still says that a program listens that it cannot connect to", async (t) => {
  const { dir, env, config } = scratch(t);
  const port = await boardCommandPort(), folder = dirname(config);
  createBoardConfig(config, { sources: [{ id: "sample", path: join(dir, "logbooks") }], port });
  const holder = createServer();
  await new Promise((done) => holder.listen(port, "127.0.0.1", done));
  try {
    for (const [name, age] of Object.entries(LOCK_AGES)) {
      if (age !== null) leaveLock(join(folder, "board.lock"), age);
      chmodSync(folder, 0o500);
      try {
        const run = await board(CLI, ["--ensure"], { ...env, NODE_OPTIONS: UNREACHABLE });
        assert.equal(run.stderr, listensLine(port), name);
        assert.equal(run.status, 3, name);
        assert.deepEqual(readdirSync(folder), age === null ? ["board.json"] : ["board.json", "board.lock"], name);
      } finally { chmodSync(folder, 0o700); rmSync(join(folder, "board.lock"), { force: true }); }
    }
  } finally { await new Promise((done) => holder.close(done)); await stop(dir, port); }
});

test("T216: board --stop stops this config's board, and ensure says when the config changed after the start (F-T216-7)", async (t) => {
  const { dir, env, config } = scratch(t);
  const port = await boardCommandPort(), pidFile = join(dirname(config), "board.pid");
  try {
    assert.equal((await board(CLI, ["--ensure", "--port", String(port)], env)).status, 0);
    assert.equal((await get(port)).status, 302);
    const later = new Date(Date.now() + 5000); utimesSync(config, later, later);
    const changed = await board(CLI, ["--ensure"], env);
    assert.equal(changed.status, 0, changed.stderr);
    assert.equal(changed.stdout, `Sage board is running: http://127.0.0.1:${port}/, but ${config} changed after it started. Restart needed: run node ${CLI} board --stop then ask for the board again.\n`);
    const stopped = await board(CLI, ["--stop"], env);
    assert.equal(stopped.status, 0, stopped.stderr);
    assert.equal(stopped.stdout, `Board server stopped: 127.0.0.1:${port} is free. Ask for the board again to start it.\n`);
    assert.equal((await get(port)).error, "ECONNREFUSED");
    assert.equal(existsSync(pidFile), false, "the server removes its board.pid when it stops");
    assert.equal((await board(CLI, ["--stop"], env)).stdout, `No board server runs on 127.0.0.1:${port}.\n`);
    const again = await board(CLI, ["--ensure"], env);
    assert.match(again.stdout, /^Sage board started: /);
  } finally { await stop(dir, port); }
});

test("T395: the documented port change (stop, edit the port, ask again) leaves one board, on the new port (R1478-1)", async (t) => {
  const { dir, env, config } = scratch(t);
  const [oldPort, newPort] = [await boardCommandPort(), await boardCommandPort()];
  try {
    assert.equal((await board(CLI, ["--ensure", "--port", String(oldPort)], env)).status, 0);
    const stopped = await board(CLI, ["--stop", "--config", config], env);
    assert.equal(stopped.stdout, `Board server stopped: 127.0.0.1:${oldPort} is free. Ask for the board again to start it.\n`, stopped.stderr);
    writeFileSync(config, JSON.stringify({ ...JSON.parse(readFileSync(config, "utf8")), port: newPort }));
    const again = await board(CLI, ["--ensure"], env);
    assert.equal(again.stdout.startsWith(`Sage board started: http://127.0.0.1:${newPort}/`), true, again.stderr);
    assert.equal((await get(oldPort)).error, "ECONNREFUSED", "the old board does not run on beside the new one");
    const pid = readFileSync(join(dirname(config), "board.pid"), "utf8").trim();
    assert.match((await get(newPort)).board, new RegExp(`^id=${configId(config)}; pid=${pid}; started=\\d+$`));
  } finally { await stop(dir, oldPort); }
});

const listen = async (server) => { const port = await boardCommandPort(); await new Promise((accept) => server.listen(port, "127.0.0.1", accept)); return port; };
const shut = async (server) => { server.closeAllConnections?.(); await new Promise((accept) => server.close(accept)); };
const olderBoard = () => createHttpServer((request, response) => {
  response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'", "Cross-Origin-Resource-Policy": "same-origin" });
  response.end("<!doctype html><title>Sage board</title>\n");
});

const portFile = (config) => join(dirname(config), "board.port");
const snapshot = (config) => ({ text: readFileSync(config, "utf8"), mode: statSync(config).mode & 0o777 });

test("T1079: another program holds the port; the error names board --port, and that one command gives a working board on the new port and keeps every other setting", async (t) => {
  const { dir, env, config } = scratch(t);
  const other = createHttpServer((request, response) => response.end("another program\n"));
  const busyPort = await listen(other), newPort = await boardCommandPort();
  try {
    createBoardConfig(config, { sources: [{ id: "sample", path: join(dir, "logbooks") }], port: busyPort });
    writeFileSync(config, `${JSON.stringify({ ...JSON.parse(readFileSync(config, "utf8")), secret: "old-secret-value", pagesDir: join(dir, "exports") }, null, 2)}\n`);
    chmodSync(config, 0o640);
    const before = JSON.parse(readFileSync(config, "utf8"));
    const busy = await board(CLI, ["--ensure"], env);
    assert.equal(busy.status, 1);
    assert.match(busy.stderr, new RegExp(`another program answers on 127\\.0\\.0\\.1:${busyPort}\\. Stop that program, or move the board to a free port: run node ${CLI.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} board --port ${busyPort + 1} \\(any free port from 1024 to 65535 works\\)\\.\\n$`));
    const moved = await board(CLI, ["--port", String(newPort)], env);
    assert.equal(moved.status, 0, moved.stderr);
    assert.equal(moved.stdout, `Board moved to port ${newPort}: ${config} names it now.\nSage board started: http://127.0.0.1:${newPort}/ · only on this Mac.\nA Page link in a message from before still names port ${busyPort}: change the port in that link.\n`);
    assert.doesNotMatch(moved.stdout + moved.stderr + busy.stderr, /old-secret-value/, "no secret in the output");
    assert.deepEqual(JSON.parse(readFileSync(config, "utf8")), { ...before, port: newPort }, "only the port changed; the old pagesDir and secret keys stay");
    assert.equal(statSync(config).mode & 0o777, 0o640, "the file keeps its mode");
    const page = await get(newPort);
    assert.deepEqual([page.status, page.location], [302, "/app/"], "the board's address opens the app");
    assert.match(page.board, new RegExp(`^id=${configId(config)}; pid=\\d+; started=\\d+$`), "this config's board answers on the new port");
    assert.equal(readFileSync(portFile(config), "utf8"), `${newPort}\n`, "the board writes its port for the Page links");
    assert.equal(boardPort(env), newPort, "core reads that port for the Page links");
    assert.equal((await get(busyPort)).body, "another program\n", "the other program runs on");
  } finally { await shut(other); await stop(dir); }
});

test("T1079: board --port stops this config's running board and starts it on the new port, and a second run changes nothing", async (t) => {
  const { dir, env, config } = scratch(t);
  const [oldPort, newPort] = [await boardCommandPort(), await boardCommandPort()];
  try {
    assert.equal((await board(CLI, ["--ensure", "--port", String(oldPort)], env)).status, 0);
    assert.equal(readFileSync(portFile(config), "utf8"), `${oldPort}\n`);
    const moved = await board(CLI, ["--port", String(newPort), "--config", config], env);
    assert.equal(moved.status, 0, moved.stderr);
    assert.match(moved.stdout, new RegExp(`^Board moved to port ${newPort}: .* names it now\\. The board on 127\\.0\\.0\\.1:${oldPort} stopped\\.\\nSage board started: http://127\\.0\\.0\\.1:${newPort}/`));
    assert.equal((await get(oldPort)).error, "ECONNREFUSED", "the old board does not run on beside the new one");
    const pid = readFileSync(join(dirname(config), "board.pid"), "utf8").trim();
    assert.match((await get(newPort)).board, new RegExp(`^id=${configId(config)}; pid=${pid}; started=\\d+$`));
    const kept = snapshot(config);
    const again = await board(CLI, ["--port", String(newPort)], env);
    assert.equal(again.stdout, `Sage board is running: http://127.0.0.1:${newPort}/ · only on this Mac.\n`, again.stderr);
    assert.deepEqual(snapshot(config), kept);
  } finally { await stop(dir); }
});

test("T1079: board --port refuses a bad number, a busy port, a missing config and a file or folder that it cannot write, and then changes nothing and leaves the board running", async (t) => {
  const { dir, env, config } = scratch(t);
  const other = createHttpServer((request, response) => response.end("another program\n"));
  const [port, busyPort, newPort] = [await boardCommandPort(), await listen(other), await boardCommandPort()];
  try {
    const missing = await board(CLI, ["--port", String(newPort)], env);
    assert.equal(missing.stderr, `sage board: there is no board config at ${config} yet. Run node ${CLI} board --ensure --port ${newPort} to set the board up on port ${newPort} and start it.\n`);
    assert.equal(existsSync(config), false);
    assert.equal((await board(CLI, ["--ensure", "--port", String(port)], env)).status, 0);
    const kept = snapshot(config), pid = readFileSync(join(dirname(config), "board.pid"), "utf8");
    const unchanged = async (label) => {
      assert.deepEqual(snapshot(config), kept, `${label}: the config is as before`);
      assert.equal(readFileSync(join(dirname(config), "board.pid"), "utf8"), pid, `${label}: the same board runs`);
      assert.equal((await get(port)).status, 302, `${label}: the board still answers on its port`);
      assert.equal((await get(newPort)).error, "ECONNREFUSED", `${label}: nothing started on the new port`);
    };
    for (const value of ["0", "80", "1023", "65536", "abc", "4312a", "-5", "043124"]) {
      const bad = await board(CLI, ["--port", value], env);
      assert.equal(bad.status, 1, value);
      assert.equal(bad.stderr, `sage board: board --port needs a whole number from 1024 to 65535, not ${JSON.stringify(value)}. Nothing changed.\n`);
      await unchanged(value);
    }
    const busy = await board(CLI, ["--port", String(busyPort)], env);
    assert.equal(busy.stderr, `sage board: port ${busyPort} is not free (EADDRINUSE): another program on this Mac uses it. Choose another port from 1024 to 65535. Nothing changed.\n`);
    await unchanged("a busy port");
    chmodSync(config, 0o400);
    try {
      const file = await board(CLI, ["--port", String(newPort)], env);
      assert.equal(file.stderr, `sage board: this command cannot write ${config} (EACCES), so it cannot change the board config. Nothing changed.\n`);
    } finally { chmodSync(config, kept.mode); }
    await unchanged("a file that it cannot write");
    chmodSync(dirname(config), 0o500);
    try {
      const folder = await board(CLI, ["--port", String(newPort)], env);
      assert.equal(folder.stderr, `sage board: this command cannot write ${dirname(config)} (EACCES), so it cannot change the board config. Nothing changed.\n`);
    } finally { chmodSync(dirname(config), 0o700); }
    await unchanged("a folder that it cannot write");
  } finally { await shut(other); await stop(dir); }
});

test("T1079: board --port leaves a board of another config on the old port running, and moves this config", async (t) => {
  const { dir, env, config } = scratch(t);
  const [port, newPort] = [await boardCommandPort(), await boardCommandPort()];
  createBoardConfig(config, { sources: [{ id: "sample", path: join(dir, "logbooks") }], port });
  const otherConfig = join(dir, "other", "board.json");
  createBoardConfig(otherConfig, { sources: [{ id: "sample", path: join(dir, "logbooks") }], port });
  const other = createBoardServer({ ...readBoardConfig(otherConfig), id: configId(otherConfig) });
  try {
    await other.start();
    const moved = await board(CLI, ["--port", String(newPort)], env);
    assert.equal(moved.status, 0, moved.stderr);
    assert.doesNotMatch(moved.stdout, /stopped/);
    assert.match((await get(port)).board, new RegExp(`^id=${configId(otherConfig)};`), "the other config's board runs on");
    assert.match((await get(newPort)).board, new RegExp(`^id=${configId(config)};`));
  } finally { await other.close(); await stop(dir); }
});

test("T1079: board --port refuses a port that another program holds on 127.0.0.1, 0.0.0.0 or ::, and changes nothing (F-T1079-1, F-T1079-5)", async (t) => {
  const { dir, env, config } = scratch(t);
  const port = await boardCommandPort();
  try {
    assert.equal((await board(CLI, ["--ensure", "--port", String(port)], env)).status, 0);
    const kept = snapshot(config), pidFile = join(dirname(config), "board.pid"), pid = readFileSync(pidFile, "utf8"), running = (await get(port)).board;
    for (const host of ["127.0.0.1", "0.0.0.0", "::"]) {
      const holder = createHttpServer((request, response) => response.end("another program\n"));
      const holderPort = await boardCommandPort();
      const held = await new Promise((accept) => { holder.once("error", (error) => accept(error.code)); holder.listen(holderPort, host, () => accept(null)); });
      if (held && host !== "::") throw new Error(`the test cannot hold a port on ${host} (${held})`);
      await t.test(`a program on ${host}`, { skip: held ? `IPv6 is not available on this machine (${held})` : false }, async () => {
        const busyPort = holder.address().port;
        try {
          const busy = await board(CLI, ["--port", String(busyPort)], env);
          assert.equal(busy.status, 1);
          assert.equal(busy.stderr, `sage board: port ${busyPort} is not free (EADDRINUSE): another program on this Mac uses it. Choose another port from 1024 to 65535. Nothing changed.\n`);
          assert.deepEqual(snapshot(config), kept, "the config bytes and mode are as before");
          assert.equal(readFileSync(pidFile, "utf8"), pid, "board.pid is as before");
          assert.equal((await get(port)).board, running, "the same board still answers on its port");
          assert.equal((await get(busyPort)).body, "another program\n", "the other program runs on");
        } finally { await shut(holder); }
      });
    }
  } finally { await stop(dir); }
});

test("T1079: when the config write fails after the board stopped, board --port starts the board again on the old port and says so (F-T1079-2, F-T1079-11)", async (t) => {
  const { dir, env, config } = scratch(t);
  const [oldPort, newPort] = [await boardCommandPort(), await boardCommandPort()];
  const temporaries = () => readdirSync(dirname(config)).filter((name) => name.endsWith(".tmp"));
  try {
    assert.equal((await board(CLI, ["--ensure", "--port", String(oldPort)], env)).status, 0);
    const kept = snapshot(config);
    beforeStop = () => { for (const name of temporaries()) rmSync(join(dirname(config), name)); };
    let moved;
    try { moved = await board(CLI, ["--port", String(newPort)], env); } finally { beforeStop = () => {}; }
    assert.equal(moved.status, 1);
    assert.equal(moved.stderr, `sage board: this command cannot write ${config} (ENOENT), so the board config still names port ${oldPort}. The board on 127.0.0.1:${oldPort} stopped, and it started again there.\n`);
    assert.deepEqual(snapshot(config), kept, "the config is as before");
    assert.deepEqual(temporaries(), [], "no temporary copy of the config stays");
    const pid = readFileSync(join(dirname(config), "board.pid"), "utf8").trim();
    assert.match((await get(oldPort)).board, new RegExp(`^id=${configId(config)}; pid=${pid}; started=\\d+$`), "this config's board runs again on the old port");
    assert.equal((await get(newPort)).error, "ECONNREFUSED", "nothing started on the new port");
  } finally { await stop(dir); }
});

test("T1079: a config write that fails part way leaves no temporary copy of the config (F-T1079-7)", async (t) => {
  const { dir, env, config } = scratch(t);
  const [port, newPort] = [await boardCommandPort(), await boardCommandPort()];
  createBoardConfig(config, { sources: [{ id: "sample", path: join(dir, "logbooks") }], port });
  writeFileSync(config, `${JSON.stringify({ ...JSON.parse(readFileSync(config, "utf8")), secret: "old-secret-value" }, null, 2)}\n`);
  const kept = snapshot(config), write = fs.writeFileSync;
  fs.writeFileSync = (path, data, options) => {
    if (String(path).startsWith(dirname(config))) { write(path, String(data).slice(0, 20), options); throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" }); }
    return write(path, data, options);
  };
  syncBuiltinESMExports();
  try {
    await assert.rejects(runBoardCli(["board", "--port", String(newPort)], { env, output: () => {} }), { message: `this command cannot write ${config} (ENOSPC), so it cannot change the board config. Nothing changed.` });
  } finally { fs.writeFileSync = write; syncBuiltinESMExports(); }
  assert.deepEqual(snapshot(config), kept);
  assert.deepEqual(readdirSync(dirname(config)).sort(), ["board.json"], "no temporary copy of the config, with its old secret key, stays in the folder");
});

test("T1079: a board server that cannot write board.port stops and leaves no board.pid (F-T1079-4)", async (t) => {
  const { dir, env, config } = scratch(t);
  const port = await boardCommandPort();
  createBoardConfig(config, { sources: [{ id: "sample", path: join(dir, "logbooks") }], port });
  mkdirSync(join(portFile(config), "in-the-way"), { recursive: true });
  await assert.rejects(runBoardCli(["board", "--serve", "--config", config], { env, output: () => {} }));
  assert.equal(existsSync(join(dirname(config), "board.pid")), false, "no stale board.pid");
  assert.equal((await get(port)).error, "ECONNREFUSED", "the server stopped");
  assert.deepEqual(readdirSync(dirname(config)).filter((name) => name.endsWith(".tmp")), [], "no temporary file stays");
});

test("F-T229-32: after an upgrade, ensure asks for a restart of a board that started before the new code", async (t) => {
  const { dir, env, config } = scratch(t);
  const code = Math.max(...["cli.mjs", "server.mjs"].map((name) => statSync(join(dirname(CLI), name)).mtimeMs));
  let started = Math.floor(code - 10_000);
  const older = createHttpServer((_request, response) => {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'", "Cross-Origin-Resource-Policy": "same-origin", "X-Sage-Board": `id=${configId(config)}; pid=424242; started=${started}` });
    response.end();
  });
  const port = await listen(older);
  try {
    mkdirSync(dirname(config), { recursive: true });
    writeFileSync(config, JSON.stringify({ version: 1, sources: [{ id: "sample", path: join(dir, "logbooks") }], port, allowedHosts: ["sample.tailnet.ts.net"], secret: "sample-old-secret-sample-old-secret-sample-old" }));
    const written = new Date(code - 20_000); utimesSync(config, written, written);
    const found = await board(CLI, ["--ensure"], env);
    assert.equal(found.status, 0, found.stderr);
    assert.equal(found.stdout, `Sage board is running: http://127.0.0.1:${port}/, but the board command was updated after it started. Restart needed: run node ${CLI} board --stop then ask for the board again.\n`);
    started = Date.now();
    const restarted = await board(CLI, ["--ensure"], env);
    assert.equal(restarted.stdout, `Sage board is running: http://127.0.0.1:${port}/ · only on this Mac.\n`);
  } finally { await shut(older); }
});

const olderLine = (port) => `an older board server runs on 127.0.0.1:${port}. Stop it where it started: press Ctrl+C in its terminal, or for the login service run launchctl bootout gui/$(id -u)/dev.sage.board. Then ask for the board again.`;

test("T216: ensure names an older board server and how to stop it; stop sends it no signal, whatever board.pid holds (F-T216-3, 11, 16)", async (t) => {
  const { dir, env, config } = scratch(t);
  const older = olderBoard(), port = await listen(older);
  try {
    assert.equal((await board(CLI, ["--setup", "--port", String(port)], env)).status, 0);
    const found = await board(CLI, ["--ensure"], env);
    assert.equal(found.status, 1);
    assert.equal(found.stderr, `sage board: ${olderLine(port)}\n`);
    writeFileSync(join(dirname(config), "board.pid"), "424242\n");
    const signals = [], lines = [];
    await assert.rejects(runBoardCli(["board", "--stop"], { env, output: (line) => lines.push(line), kill: (...args) => signals.push(args) }), { message: olderLine(port) });
    assert.deepEqual(signals, [], "no signal to a process that the board does not name");
    assert.deepEqual(lines, []);
    assert.equal((await get(port)).status, 200, "the older board still runs");
  } finally { await shut(older); }
  const unnamed = createBoardServer({ ...readBoardConfig(config), port: await boardCommandPort() });
  try {
    await unnamed.start();
    const at = unnamed.address().port, path = join(dir, "unnamed", "board.json");
    createBoardConfig(path, { sources: [{ id: "sample", path: join(dir, "logbooks") }], port: at });
    const found = await board(CLI, ["--ensure", "--config", path], env);
    assert.equal(found.stderr, `sage board: ${olderLine(at)}\n`);
  } finally { await unnamed.close(); }
});

test("T216: a program that takes the port and never answers gives one line that the board does not answer (F-T216-3)", async (t) => {
  const { env, config } = scratch(t);
  const sockets = new Set(), silent = createServer((socket) => { sockets.add(socket); socket.on("error", () => {}); });
  const port = await listen(silent);
  try {
    assert.equal((await board(CLI, ["--setup", "--port", String(port)], env)).status, 0);
    const found = await board(CLI, ["--ensure"], env);
    assert.equal(found.status, 1);
    assert.equal(found.stderr, `sage board: the board does not answer: a program holds 127.0.0.1:${port} and gives no answer within 2 s. Stop that program, or move the board to a free port: run node ${CLI} board --port ${port + 1} (any free port from 1024 to 65535 works).\n`);
  } finally { for (const socket of sockets) socket.destroy(); await new Promise((accept) => silent.close(accept)); }
});

test("T216: a board of another config on the port is not reported as this one, and stop leaves it running (F-T216-10)", async (t) => {
  const { dir, env, config } = scratch(t);
  const port = await boardCommandPort();
  createBoardConfig(config, { sources: [{ id: "sample", path: join(dir, "logbooks") }], port });
  const otherConfig = join(dir, "other", "board.json");
  createBoardConfig(otherConfig, { sources: [{ id: "sample", path: join(dir, "logbooks") }], port });
  const other = createBoardServer({ ...readBoardConfig(otherConfig), id: configId(otherConfig) });
  try {
    await other.start();
    const found = await board(CLI, ["--ensure"], env);
    assert.equal(found.status, 1);
    assert.equal(found.stderr, `sage board: another board config holds 127.0.0.1:${port}. Stop that program, or move the board to a free port: run node ${CLI} board --port ${port + 1} (any free port from 1024 to 65535 works).\n`);
    writeFileSync(join(dirname(config), "board.pid"), `${process.pid}\n`);
    const signals = [];
    await assert.rejects(runBoardCli(["board", "--stop"], { env, output: () => {}, kill: (...args) => signals.push(args) }), /another board config holds/);
    assert.deepEqual(signals, [], "no signal to another config's board");
    assert.equal((await get(port)).status, 302);
  } finally { await other.close(); }
});

test("T216: stop sends no signal when board.pid does not name the process that answers, or is missing (F-T216-7)", async (t) => {
  const { dir, env, config } = scratch(t);
  const port = await boardCommandPort();
  createBoardConfig(config, { sources: [{ id: "sample", path: join(dir, "logbooks") }], port });
  const server = createBoardServer({ ...readBoardConfig(config), id: configId(config) });
  const signals = [], kill = (...args) => signals.push(args);
  try {
    await server.start();
    await assert.rejects(runBoardCli(["board", "--stop"], { env, output: () => {}, kill }), /has no board\.pid next to/);
    writeFileSync(join(dirname(config), "board.pid"), "999999\n");
    await assert.rejects(runBoardCli(["board", "--stop"], { env, output: () => {}, kill }), new RegExp(`is process ${process.pid}, but board\\.pid says 999999`));
    assert.deepEqual(signals, []);
  } finally { await server.close(); }
});

test("F-T216-12: when board.pid cannot be written, the server closes and the command fails, so no listener stays without it", async (t) => {
  const { dir, env, config } = scratch(t);
  const port = await boardCommandPort();
  createBoardConfig(config, { sources: [{ id: "sample", path: join(dir, "logbooks") }], port });
  mkdirSync(join(dirname(config), "board.pid", "inside"), { recursive: true });
  const child = startBoard(CLI, ["board", "--serve"], env);
  let stderr = ""; child.stderr.on("data", (chunk) => { stderr += chunk; });
  try {
    const status = await Promise.race([new Promise((done) => child.once("close", done)), new Promise((done) => setTimeout(done, 15_000, "still running").unref())]);
    assert.equal(status, 1, stderr);
    assert.match(stderr, /^sage board: /);
    assert.equal((await get(port)).error, "ECONNREFUSED");
  } finally { await closeChild(child); }
});

test("F-T216-13, T1079: the server writes board.pid and board.port as new files, so a hard link at those names does not change the file it points to", async (t) => {
  const { dir, env, config } = scratch(t);
  const port = await boardCommandPort();
  createBoardConfig(config, { sources: [{ id: "sample", path: join(dir, "logbooks") }], port });
  const other = join(dir, "other.txt"), pidFile = join(dirname(config), "board.pid");
  writeFileSync(other, "sample text that stays\n");
  linkSync(other, pidFile);
  const second = join(dir, "second.txt"), portPath = portFile(config);
  writeFileSync(second, "more sample text\n");
  linkSync(second, portPath);
  const server = await runBoardCli(["board", "--serve"], { env, output: () => {} });
  try {
    assert.equal(readFileSync(other, "utf8"), "sample text that stays\n");
    assert.equal(readFileSync(pidFile, "utf8"), `${process.pid}\n`);
    assert.equal(readFileSync(second, "utf8"), "more sample text\n");
    assert.equal(readFileSync(portPath, "utf8"), `${port}\n`);
    assert.deepEqual(readdirSync(dirname(config)).sort(), ["board.json", "board.pid", "board.port"], "no temporary file is left");
  } finally { await server.close(); }
  assert.equal(existsSync(pidFile), false);
  assert.equal(readFileSync(portPath, "utf8"), `${port}\n`, "the port stays for the Page links when the board stops");
  assert.equal(readFileSync(other, "utf8"), "sample text that stays\n");
});

test("T216, T1053, F-T1065-22: the board guide says that the board is for this Mac only, and gives ensure and the restart (F-T216-9)", () => {
  const guide = readFileSync(fileURLToPath(new URL("../packages/sage-board/README.md", import.meta.url)), "utf8");
  assert.match(guide, /It is for a desktop browser on this Mac only: it listens on 127\.0\.0\.1, needs no sign-in, and refuses every request that does not come from the Mac itself\./);
  assert.match(guide, /`board --ensure` does the first and the last step for you/);
  assert.match(guide, /node <path to board\/cli\.mjs> board --stop/);
  assert.match(guide, /The login service runs the same `--serve` command, so its board writes `board\.pid` too/);
  assert.match(guide, /A raw TCP forward connects from loopback and adds no proxy header, so it passes the access check\./);
  assert.match(guide, /A config from an earlier version can still hold the keys `allowedHosts`, `password` or `secret`\. It still loads, and this version of the board ignores those keys\. An installed copy of an earlier version does not ignore them/, "F-T1065-22: the guide says what to do about an old installed copy");
  assert.doesNotMatch(guide, /--set-password|Tailscale|tunnel|on the phone/i);
  assert.match(guide, /`--stop` sends it no signal, whatever `board\.pid` holds/);
});

function words(line, home) {
  const out = []; let word = null, quote = null;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quote) {
      if (char === quote) quote = null;
      else if (quote === '"' && char === "\\" && line[i + 1] === '"') { word += '"'; i++; }
      else if (quote === '"' && line.startsWith("$HOME", i)) { word += home; i += 4; }
      else if (quote === '"' && char === "$") throw new TypeError(`unexpected $ in the README command: ${line}`);
      else word += char;
    } else if (char === " ") { if (word !== null) out.push(word); word = null; }
    else if (char === '"' || char === "'") { quote = char; word ??= ""; }
    else if (/[$`\\;&|<>(){}*?]/.test(char)) throw new TypeError(`unexpected shell character in the README command: ${line}`);
    else word = (word ?? "") + char;
  }
  if (quote) throw new TypeError(`open quote in the README command: ${line}`);
  if (word !== null) out.push(word);
  return out;
}

test("F-T216-17: the board guide's set-up commands run as written in the board folder of an isolated plugin copy", async (t) => {
  const { dir, env } = scratch(t);
  const home = env.HOME, plugin = join(dir, "plugin");
  cpSync(fileURLToPath(new URL("../plugins/sage", import.meta.url)), plugin, { recursive: true });
  const guide = readFileSync(fileURLToPath(new URL("../packages/sage-board/README.md", import.meta.url)), "utf8");
  const block = guide.slice(guide.indexOf("To set it up by hand")).match(/```sh\n([\s\S]*?)```/)[1];
  const [setup, install, serve] = block.trim().split("\n").map((line) => words(line, home));
  assert.deepEqual([setup[0], install[0], serve[0]], ["node", "node", "node"]);
  const run = (args) => new Promise((done, fail) => {
    const child = spawn(process.execPath, args, { cwd: join(plugin, "board"), env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = ""; child.stdout.on("data", (chunk) => { stdout += chunk; }); child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.once("error", fail); child.once("close", (status) => done({ status, stdout, stderr }));
  });
  const made = await run(setup.slice(1));
  assert.equal(made.status, 0, made.stderr);
  const installed = await run(install.slice(1));
  assert.equal(installed.status, 0, installed.stderr);
  const cli = join(home, ".local", "share", "sage-board", "service", "packages", "board", "cli.mjs");
  assert.equal(installed.stdout.split("\n")[0], `Installed board command: ${cli}`);
  assert.equal(serve[1], cli, "the serve line names the path that install prints");
  const config = join(home, ".config", "sage-board", "board.json"), port = await boardCommandPort();
  writeFileSync(config, JSON.stringify({ ...JSON.parse(readFileSync(config, "utf8")), port }));
  const child = startBoard(serve[1], serve.slice(2), env, join(plugin, "board"));
  try {
    let stdout = "";
    const line = await new Promise((done, fail) => {
      const timer = setTimeout(() => fail(new Error(`no serve line: ${stdout}`)), 15_000);
      child.stdout.on("data", (chunk) => { stdout += chunk; if (stdout.includes("\n")) { clearTimeout(timer); done(stdout); } });
      child.once("close", (status) => { clearTimeout(timer); fail(new Error(`serve exited with ${status}`)); });
    });
    assert.equal(line, `Sage board: http://127.0.0.1:${port}/ · only on this Mac.\n`);
    assert.equal((await get(port)).status, 302);
  } finally {
    await closeChild(child);
  }
});

test("T921: in a sandbox with no network, as in Codex, ensure says that the sandbox blocks the port, and starts nothing", { skip: process.platform !== "darwin" && "macOS sandbox-exec only" }, async (t) => {
  const { dir, env, config } = scratch(t);
  const port = await boardCommandPort();
  const run = spawnSync("/usr/bin/sandbox-exec", ["-p", "(version 1)(allow default)(deny network*)", process.execPath, fileURLToPath(new URL("../plugins/sage-codex/board/cli.mjs", import.meta.url)), "board", "--ensure", "--port", String(port)], { env, encoding: "utf8" });
  assert.equal(run.stderr, `sage board: this command cannot reach 127.0.0.1:${port}: a sandbox blocks the local network here (EPERM). In Codex, run it escalated (outside the sandbox), or in Terminal on the Mac.\n`);
  assert.equal(run.status, 1);
  assert.equal(run.stdout, "");
  assert.equal(readBoardConfig(config).port, port, "setup made the config before the probe");
  assert.equal(existsSync(join(dir, "home", ".config", "sage-board", "board.log")), false, "no server started");
  assert.equal(existsSync(join(dir, "home", ".config", "sage-board", "board.pid")), false);
});

test("T922: on the first run in a sandbox, as in Codex, ensure gives one plain line about the board config folder, and makes nothing", { skip: process.platform !== "darwin" && "macOS sandbox-exec only" }, async (t) => {
  const { dir, env } = scratch(t), home = join(dir, "home");
  mkdirSync(join(home, ".config"), { recursive: true });
  const port = await boardCommandPort(), cli = fileURLToPath(new URL("../plugins/sage-codex/board/cli.mjs", import.meta.url));
  const sandboxed = args => spawnSync("/usr/bin/sandbox-exec", ["-p", `(version 1)(allow default)(deny network*)(deny file-write* (subpath "${home}"))`, process.execPath, ...args], { env, encoding: "utf8" });
  assert.match(sandboxed(["-e", `require("fs").writeFileSync(${JSON.stringify(join(home, "probe"))}, "")`]).stderr, /EPERM/);
  const run = sandboxed([cli, "board", "--ensure", "--port", String(port)]);
  assert.equal(run.stderr, `sage board: this command cannot write ${join(home, ".config", "sage-board")}: a sandbox or the system blocks writes there (EPERM). In Codex, run it escalated (outside the sandbox), or in Terminal on the Mac.\n`);
  assert.equal(run.status, 1);
  assert.equal(run.stdout, "");
  assert.deepEqual(readdirSync(home), [".config"]);
  assert.deepEqual(readdirSync(join(home, ".config")), [], "no config folder, no config and no server");
});

test("T216: the plugin carries the board command that the hook's note names, and it runs outside the checkout layout", async (t) => {
  const { env } = scratch(t);
  const made = await board(PLUGIN_CLI, ["--setup"], env);
  assert.equal(made.status, 0, made.stderr);
  const status = await board(PLUGIN_CLI, ["all", "--status"], env);
  assert.equal(status.status, 0, status.stderr);
});

test("board test teardown waits for an owned descendant after its shutdown handler starts", async (t) => {
  const { dir, env } = scratch(t), fixture = join(dir, "fixture.mjs");
  writeFileSync(fixture, `
    import { spawn } from "node:child_process";
    if (process.argv.includes("--descendant")) {
      process.stdin.resume();
      process.once("SIGTERM", () => console.log("closing"));
      console.log("ready");
    } else {
      const child = spawn(process.execPath, [process.argv[1], "board", "--descendant"], { stdio: ["pipe", "pipe", "pipe"] });
      child.stdout.on("data", chunk => process.stdout.write(chunk));
      process.on("message", message => { if (message.kind === "fixture-release") child.stdin.end(); });
      await new Promise(resolve => child.stdout.once("data", resolve));
    }
  `);
  const child = startBoard(fixture, ["board"], env);
  child.stdout.resume(); child.stderr.resume();
  await resultOf(child);
  let closed = false, timer, output = "";
  const stopping = new Promise((resolve, reject) => {
    child.stdout.on("data", chunk => { output += chunk; if (output.includes("closing\n")) resolve(); });
    timer = setTimeout(() => reject(new Error(`descendant did not receive shutdown: ${output}`)), 30_000);
  });
  const completed = closeChild(child).then(() => { closed = true; });
  try {
    await stopping;
    assert.equal(closed, false, "a shutdown request is not evidence of process exit");
  } finally {
    clearTimeout(timer);
    if (child.connected) child.send({ kind: "fixture-release" }, () => {});
    await completed;
  }
  assert.equal(closed, true);
});

test("board test supervisor closes its server tree when the parent disconnects", async (t) => {
  const { dir, env } = scratch(t), port = await boardCommandPort();
  const child = startBoard(CLI, ["board", "--ensure", "--port", String(port)], env);
  child.stdout.resume(); child.stderr.resume();
  const result = await resultOf(child);
  assert.equal(result.status, 0, result.stderr);
  assert.equal((await get(port)).status, 302);
  child.disconnect();
  await owned.get(child).closed;
  assert.equal((await get(port)).error, "ECONNREFUSED");
  assert.equal(existsSync(join(dir, "home", ".config", "sage-board", "board.pid")), false);
});
