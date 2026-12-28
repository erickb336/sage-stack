#!/usr/bin/env node
import { spawn } from "node:child_process";
import { accessSync, chmodSync, closeSync, constants, existsSync, fstatSync, linkSync, mkdirSync, lstatSync, statSync, openSync, readSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { request } from "node:http";
import { createServer as createNetServer } from "node:net";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { BOARD_CONFIG, BOARD_LINE, BOARD_PORT, boardFolder, boardProjectKey, boardView, configId, PORT_FILE, probeBoard as probe, sharedRoot } from "../sage-core/index.mjs";
import { installBoard, stableNodePath, writeLoginFile } from "./install.mjs";
import { createBoardServer } from "./server.mjs";
import { startLink, startPairing, stateFolder } from "./access.mjs";

const parseJson = text => { try { return JSON.parse(text); } catch { throw new TypeError("board JSON is invalid"); } };
const boundedPath = path => { if (typeof path !== "string" || !isAbsolute(path) || path.length > 4096 || /[\p{Cc}\p{Cf}]/u.test(path)) throw new TypeError("use a bounded absolute path without control characters"); return resolve(path); };
function noLinkedParents(path) {
  const parts = resolve(path).split(sep).filter(Boolean); let current = sep;
  for (const part of parts.slice(0, -1)) {
    current = resolve(current, part);
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (stat && (!stat.isDirectory() || stat.isSymbolicLink())) throw new TypeError("board output parent must be an ordinary directory");
  }
}
function outsideRoots(file, sources) {
  for (const source of sources) {
    if (within(file, source.path) || process.platform === "darwin" && within(file.toLowerCase(), source.path.toLowerCase())) return false;
    const root = statSync(source.path, { throwIfNoEntry: false });
    if (!root) continue;
    let parent = dirname(file);
    while (true) {
      const stat = statSync(parent, { throwIfNoEntry: false });
      if (stat && stat.dev === root.dev && stat.ino === root.ino) return false;
      const next = dirname(parent); if (next === parent) break; parent = next;
    }
  }
  return true;
}
const within = (file, root) => { const part = relative(root, file); return part === "" || part !== ".." && !part.startsWith(`..${sep}`) && !isAbsolute(part); };
function readConfigFile(path) {
  noLinkedParents(path);
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd); if (!stat.isFile() || stat.size > 65536) throw new TypeError("board config must be a regular file of at most 64 KiB");
    const buffer = Buffer.alloc(65537), count = readSync(fd, buffer, 0, buffer.length, 0);
    if (count !== stat.size || count > 65536) throw new TypeError("board config changed during the read");
    return { raw: parseJson(new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, count))), mode: stat.mode & 0o777 };
  } finally { closeSync(fd); }
}
export function readBoardConfig(path) {
  path = boundedPath(path);
  return validateBoardConfig(readConfigFile(path).raw, path);
}
const RETIRED_KEYS = ["allowedHosts", "secret", "password", "pagesDir"];
export function validateBoardConfig(config, configPath = null) {
  const allowed = ["version", "sources", "port", ...RETIRED_KEYS];
  if (!config || config.version !== 1 || Object.keys(config).some(key => !allowed.includes(key)) || !Array.isArray(config.sources) || !config.sources.length) throw new TypeError("board config needs version 1 and explicit sources");
  const ids = new Set();
  const sources = config.sources.map(source => {
    if (!source || !/^[a-zA-Z0-9_-]{1,80}$/.test(source.id ?? "") || ids.has(source.id) || Object.keys(source).some(key => !["id", "label", "path", "provider"].includes(key))) throw new TypeError("board sources need distinct ids and known fields");
    ids.add(source.id); return { ...source, path: boundedPath(source.path) };
  });
  const port = config.port ?? BOARD_PORT;
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new TypeError("board port must be from 1024 to 65535");
  if (configPath && !outsideRoots(resolve(configPath), sources)) throw new TypeError("board config must stay outside logbook roots");
  return { version: 1, sources, port };
}
export function createBoardConfig(path, { sources, port = BOARD_PORT } = {}) {
  path = boundedPath(path);
  const config = validateBoardConfig({ version: 1, sources, port }, path);
  noLinkedParents(path);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  try { writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`, { flag: "wx", mode: 0o600 }); }
  catch (error) { throw error.code === "EEXIST" ? new TypeError(existingConfig(path)) : error; }
  return config;
}
const existingConfig = path => `the board config ${path} exists, and setup does not change it. To move the board to another port, run ${boardCommand("--port <port>", path, {}, true)}. To change another setting, first run ${boardCommand("--stop", path, {}, true)}, then edit that file, then ask for the board again. To set the board up again, remove the file first.`;
export const standardSources = (env = process.env) => [...(env.SAGE_HOME ? [{ id: "sage", label: "Sage", path: resolve(env.SAGE_HOME) }] : [
  { id: "claude", label: "Claude", provider: "claude", path: resolve(env.CLAUDE_CONFIG_DIR || join(env.HOME || homedir(), ".claude"), "sage") },
  { id: "codex", label: "Codex", provider: "codex", path: resolve(env.CODEX_HOME || join(env.HOME || homedir(), ".codex"), "sage") },
]), SHARED_SOURCE(env)];
export const providerRoots = (env = process.env) => standardSources(env).filter(source => source.id !== "shared").map(source => ({ path: source.path, provider: source.provider ?? null }));
const SHARED_SOURCE = env => ({ id: "shared", label: "Shared", path: sharedRoot(env) });
export const readSources = (sources, env = process.env) => {
  if (sources.some(source => source.id === "shared")) return sources;
  const at = sources.findIndex(source => resolve(source.path) === sharedRoot(env));
  return at < 0 ? [...sources, SHARED_SOURCE(env)] : sources.map((source, i) => i === at ? { ...source, id: "shared" } : source);
};
export const defaultConfigPath = (env = process.env) => join(boardFolder(env), BOARD_CONFIG);

function boardCommand(option, configPath, env, explicit = false) {
  const quote = text => /[^\w@%+=:,./-]/.test(text) ? `'${text.replaceAll("'", "'\\''")}'` : text;
  return ["node", quote(fileURLToPath(import.meta.url)), "board", option, ...(!explicit && configPath === defaultConfigPath(env) ? [] : ["--config", quote(configPath)])].join(" ");
}

const lookPastAStoppingBoard = async config => { const found = await probe(config); return ["other", "timeout"].includes(found.kind) ? probe(config) : found; };
const UNREACHABLE_EXIT = 3;
const ESCALATE = "In Codex, run it escalated (outside the sandbox), or in Terminal on the Mac.";
const moveCommand = (configPath, config, env) => boardCommand(`--port ${config.port < 65535 ? config.port + 1 : 1024}`, configPath, env);
const moveHint = (configPath, config, env) => BOARD_LINE.move(moveCommand(configPath, config, env));
function notOurs(found, configPath, config, env) {
  const at = `127.0.0.1:${config.port}`, elsewhere = moveHint(configPath, config, env);
  if (found.kind === "none") return null;
  if (found.kind === "blocked") return `this command cannot reach ${at}: a sandbox blocks the local network here (EPERM). ${ESCALATE}`;
  if (found.kind === "board") return found.id === configId(configPath) ? null : `another board config holds ${at}. ${elsewhere}`;
  if (found.kind === "older") return `an older board server runs on ${at}. Stop it where it started: press Ctrl+C in its terminal, or for the login service run launchctl bootout gui/$(id -u)/dev.sage.board. Then ask for the board again.`;
  if (found.kind === "timeout") return `the board does not answer: a program holds ${at} and gives no answer within 2 s. ${elsewhere}`;
  return `the board server is not running: another program answers on ${at}. ${elsewhere}`;
}

function linkProject(config, { project, "name-hex": hex }, env) {
  try {
    if (hex !== undefined && !/^(?:[0-9a-f]{2}){1,2048}$/.test(hex)) return null;
    const name = hex === undefined ? null : new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(hex, "hex"));
    return name !== null || project ? boardProjectKey({ sources: readSources(config.sources, env), project: name === null ? boundedPath(project) : null, name, providerRoots: providerRoots(env) }) : null;
  } catch { return null; }
}
const LOCK_OF_A_STOPPED_ENSURE_MS = 30_000;
const stale = path => Date.now() - (lstatSync(path, { throwIfNoEntry: false })?.mtimeMs ?? Date.now()) > LOCK_OF_A_STOPPED_ENSURE_MS;
function takeLock(lock, mine) {
  try { accessSync(dirname(lock), constants.W_OK); writeFileSync(lock, mine, { flag: "wx", mode: 0o600 }); return "mine"; }
  catch (error) { if (error.code !== "EEXIST") return "none"; }
  if (!stale(lock)) return "busy";
  const onlyOneRenameWins = `${lock}.${randomBytes(6).toString("hex")}`;
  try { renameSync(lock, onlyOneRenameWins); } catch (error) { return error.code === "ENOENT" ? "busy" : "none"; }
  const tooLateSoItIsTheWinnersNewLock = !stale(onlyOneRenameWins);
  if (tooLateSoItIsTheWinnersNewLock) try { linkSync(onlyOneRenameWins, lock); } catch {}
  rmSync(onlyOneRenameWins, { force: true });
  return takeLock(lock, mine);
}
async function ensureBoard(configPath, config, ...rest) {
  const lock = join(dirname(configPath), "board.lock"), mine = `${process.pid} ${randomBytes(8).toString("hex")}\n`;
  for (let looked = false;; looked = true) {
    const held = takeLock(lock, mine);
    if (held === "none") return ensureAlone(configPath, config, ...rest);
    if (held === "mine") try { return await ensureAlone(configPath, config, ...rest); } finally { if (logSince(lock, 0) === mine) rmSync(lock, { force: true }); }
    const aBoardAnswers = !looked && (await probe(config)).kind === "board";
    if (aBoardAnswers) return ensureAlone(configPath, config, ...rest);
    await new Promise(wake => setTimeout(wake, 100));
  }
}
async function ensureAlone(configPath, config, env, link = false, project = null) {
  const url = `http://127.0.0.1:${config.port}/`, opens = project && `project=${project}`;
  const address = () => link ? `${url}app/#pair=${startLink(stateFolder(configPath))}${opens ? `&${opens}` : ""}` : `${url}${opens ? `app/#${opens}` : ""}`;
  const ready = start => BOARD_LINE.ready(start, address(), link);
  const found = await lookPastAStoppingBoard(config), refused = notOurs(found, configPath, config, env);
  if (refused) throw new Error(refused);
  if (found.kind === "board") {
    const code = Math.max(...["cli.mjs", "server.mjs"].map(name => statSync(fileURLToPath(new URL(name, import.meta.url))).mtimeMs));
    const changed = lstatSync(configPath).mtimeMs > found.started ? `${configPath} changed` : code > found.started ? "the board command was updated" : null;
    return changed ? `${BOARD_LINE.running}${url}, but ${changed} after it started. Restart needed: run ${boardCommand("--stop", configPath, env)} then ask for the board again.` : ready(BOARD_LINE.running);
  }
  if (await bind(config.port) === "EADDRINUSE") {
    const now = await probe(config), problem = notOurs(now, configPath, config, env);
    if (now.kind === "board" && !problem) return ready(BOARD_LINE.running);
    if (problem) throw new Error(problem);
    throw Object.assign(new Error(BOARD_LINE.listens(config.port, address(), link, moveCommand(configPath, config, env))), { exitCode: UNREACHABLE_EXIT });
  }
  const log = join(dirname(configPath), "board.log");
  const out = openSync(log, constants.O_WRONLY | constants.O_CREAT | constants.O_NOFOLLOW | constants.O_APPEND, 0o600), from = fstatSync(out).size;
  const served = () => logSince(log, from).includes(`Sage board: ${url} · only on this Mac.\n`);
  let exited = false, child;
  try { child = spawn(process.execPath, [fileURLToPath(import.meta.url), "board", "--serve", "--config", configPath], { cwd: dirname(configPath), detached: true, stdio: ["ignore", out, out] }); }
  finally { closeSync(out); }
  child.once("exit", () => { exited = true; }).once("error", () => { exited = true; }).unref();
  for (const end = Date.now() + 10_000; Date.now() < end;) {
    const done = exited, listening = served(), now = await probe(config), problem = notOurs(now, configPath, config, env);
    if (now.kind === "board" && !problem) return ready(BOARD_LINE.started);
    if (problem && now.kind !== "timeout") throw new Error(problem);
    if (done || listening && now.kind === "none") break;
    await new Promise(wake => setTimeout(wake, 100));
  }
  if (!exited && served()) throw Object.assign(new Error(BOARD_LINE.unreachable(address(), link)), { exitCode: UNREACHABLE_EXIT });
  throw new Error(`the board server ${exited ? "did not start" : "did not answer within 10 s"}. See its log: ${log}`);
}
const linkAnswer = (url, port, timeout, hops = 2) => new Promise(done => {
  const req = request({ host: "127.0.0.1", port, path: `${url.pathname}${url.search}`, method: "GET", agent: false, timeout, headers: { Host: url.host } }, response => {
    response.resume();
    let next;
    try { next = response.headers.location && new URL(response.headers.location, url); } catch {}
    if (hops && response.statusCode >= 300 && response.statusCode < 400 && next?.origin === url.origin) done(linkAnswer(next, port, timeout, hops - 1));
    else done(response.statusCode);
  });
  req.once("timeout", () => req.destroy(Object.assign(new Error("timeout"), { code: "TIMEOUT" })));
  req.once("error", error => done({ ECONNREFUSED: "none", TIMEOUT: "timeout", EPERM: "blocked" }[error.code] ?? "other"));
  req.end();
});
const SAID = { none: "no answer: nothing listens on the port", timeout: "no answer within 2 s", other: "a failed connection", 404: "404, no such page" };
export async function checkBoardLinks(links, { env = process.env, budgetMs = 20_000, configPath = defaultConfigPath(env) } = {}) {
  let config = null, setup = null;
  try { config = readBoardConfig(configPath); } catch (error) { setup = error.code === "ENOENT" ? "the board has no config yet" : `the board config cannot be read (${error.message})`; }
  const port = config?.port ?? BOARD_PORT, end = Date.now() + budgetMs;
  const ownLink = link => { try { const url = new URL(link); return url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname) && Number(url.port) === port ? [url.href] : []; } catch { return []; } };
  let left = [...new Set(links.flatMap(ownLink))].slice(0, 5).map(href => ({ url: new URL(href) })), started = config ? null : setup;
  while (config && left.length) {
    const timeout = Math.max(100, Math.min(2000, end - Date.now()));
    await Promise.all(left.map(async link => { link.answer = await linkAnswer(link.url, port, timeout); }));
    left = left.filter(link => link.answer !== 200);
    if (!left.length || left.some(link => link.answer === "blocked")) return null;
    if (!started && left.some(link => link.answer === "none")) {
      started = await ensureBoard(configPath, config, env).then(() => "started", error => `the board did not start: ${error.message}`);
      if (started === "started") continue;
      break;
    }
    if (!left.some(link => link.answer === 503 || link.answer === "none") || Date.now() + 250 >= end) break;
    await new Promise(wake => setTimeout(wake, 250));
  }
  if (!left.length) return null;
  const answers = left.map(({ url, answer }) => answer === undefined ? url.href : `${url.href} gives ${answer === 503 ? `503 after ${Math.round(budgetMs / 1000)} s, because the board still reads its logbooks` : SAID[answer] ?? answer}`).join("; ");
  const todo = left.every(link => link.answer === 404) ? "Fix the path of the link (the logbook, the task or the file name)"
    : left.every(link => link.answer === 503) ? "Wait a few seconds, then check the link again"
    : `Run ${boardCommand("--ensure", configPath, env)} and read its message`;
  const why = started && started !== "started" ? ` ${started[0].toUpperCase()}${started.slice(1)}.` : "";
  return `sage: a board link in your message does not work: ${answers}.${why} ${todo}, then send the message again. This check stops a message once: your next stop passes.`;
}
function logSince(log, from) {
  let fd;
  try {
    fd = openSync(log, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const buffer = Buffer.alloc(65536);
    return buffer.subarray(0, readSync(fd, buffer, 0, buffer.length, from)).toString("utf8");
  } catch { return ""; } finally { if (fd !== undefined) closeSync(fd); }
}

const pidPath = configPath => join(dirname(configPath), "board.pid");
const writePid = (configPath, pid) => replaceFile(pidPath(configPath), `${pid}\n`);
function readPid(configPath) {
  let fd;
  try { fd = openSync(pidPath(configPath), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
  try {
    const buffer = Buffer.alloc(32), text = buffer.subarray(0, fstatSync(fd).isFile() ? readSync(fd, buffer, 0, 32, 0) : 0).toString("ascii");
    return /^[1-9]\d{0,9}\n?$/.test(text) ? Number(text) : null;
  } finally { closeSync(fd); }
}
function stageFile(path, text, mode = 0o600) {
  const temporary = join(dirname(path), `.board-${randomBytes(6).toString("hex")}.tmp`);
  try { writeFileSync(temporary, text, { flag: "wx", mode }); chmodSync(temporary, mode); return temporary; }
  catch (error) { if (error.code !== "EEXIST") rmSync(temporary, { force: true }); throw error; }
}
function commitFile(temporary, path) {
  try { renameSync(temporary, path); } catch (error) { rmSync(temporary, { force: true }); throw error; }
}
const replaceFile = (path, text, mode) => commitFile(stageFile(path, text, mode), path);

const bind = port => new Promise(done => {
  const server = createNetServer();
  server.once("error", error => done(error.code ?? "EINVAL"));
  server.listen(port, "127.0.0.1", () => server.close(() => done(null)));
});
const free = async port => {
  const taken = await bind(port);
  if (taken) return taken;
  const { kind } = await probe({ port });
  return kind === "none" ? null : kind === "blocked" ? "EPERM" : "EADDRINUSE";
};
async function movePort(configPath, value, env, kill) {
  const port = /^[1-9]\d{3,4}$/.test(value) ? Number(value) : 0;
  if (port < 1024 || port > 65535) throw new TypeError(`board --port needs a whole number from 1024 to 65535, not ${JSON.stringify(value.slice(0, 20))}. Nothing changed.`);
  if (!lstatSync(configPath, { throwIfNoEntry: false })) throw new TypeError(`there is no board config at ${configPath} yet. Run ${boardCommand(`--ensure --port ${port}`, configPath, env)} to set the board up on port ${port} and start it.`);
  const { raw, mode } = readConfigFile(configPath), old = validateBoardConfig(raw, configPath);
  if (port === old.port) return ensureBoard(configPath, old, env);
  const taken = await free(port);
  if (taken === "EPERM") throw new Error(`this command cannot test port ${port}: a sandbox blocks the local network here (EPERM). ${ESCALATE} Nothing changed.`);
  if (taken) throw new Error(`port ${port} is not free (${taken}): another program on this Mac uses it. Choose another port from 1024 to 65535. Nothing changed.`);
  for (const path of [configPath, dirname(configPath)]) {
    try { accessSync(path, constants.W_OK); } catch (error) { throw new Error(`this command cannot write ${path} (${error.code}), so it cannot change the board config. Nothing changed.`); }
  }
  const text = `${JSON.stringify({ ...raw, port }, null, 2)}\n`, config = validateBoardConfig({ ...raw, port }, configPath);
  const found = await lookPastAStoppingBoard(old);
  if (found.kind === "blocked") throw new Error(`${notOurs(found, configPath, old, env)} Nothing changed.`);
  const stopped = found.kind === "board" && found.id === configId(configPath) ? ` The board on 127.0.0.1:${old.port} stopped.` : "";
  const cannotWrite = error => `this command cannot write ${configPath} (${error.code ?? error.message}), so`;
  let staged;
  try { staged = stageFile(configPath, text, mode); }
  catch (error) { throw new Error(`${cannotWrite(error)} it cannot change the board config. Nothing changed.`); }
  if (stopped) {
    try { await stopBoard(configPath, old, env, kill); }
    catch (error) { rmSync(staged, { force: true }); throw new Error(`${error.message} The board config still names port ${old.port}.`); }
  }
  try { commitFile(staged, configPath); }
  catch (error) {
    const back = !stopped ? "" : await ensureBoard(configPath, old, env).then(
      () => ` The board on 127.0.0.1:${old.port} stopped, and it started again there.`,
      failed => ` The board on 127.0.0.1:${old.port} stopped, and it did not start again: ${failed.message}`);
    throw new Error(`${cannotWrite(error)} the board config still names port ${old.port}.${back}`);
  }
  const moved = `Board moved to port ${port}: ${configPath} names it now.${stopped}`;
  let ready;
  try { ready = await ensureBoard(configPath, config, env); } catch (error) { throw new Error(`${moved} But ${error.message}`); }
  return `${moved}\n${ready}\nA Page link in a message from before still names port ${old.port}: change the port in that link.`;
}

async function stopBoard(configPath, config, env, kill) {
  const at = `127.0.0.1:${config.port}`;
  let found = await lookPastAStoppingBoard(config), pid = readPid(configPath);
  if (found.kind === "board" && found.pid !== pid) { found = await lookPastAStoppingBoard(config); pid = readPid(configPath); }
  if (found.kind === "none") return `No board server runs on ${at}.`;
  const problem = notOurs(found, configPath, config, env);
  if (problem) throw new Error(problem);
  if (!pid) throw new Error(`the board on ${at} has no board.pid next to ${configPath}, so this command cannot tell its process. Stop it where it started (for example launchctl bootout).`);
  if (found.pid !== pid) throw new Error(`the board on ${at} is process ${found.pid}, but board.pid says ${pid}. Stop it where it started (for example launchctl bootout).`);
  try { kill(pid, "SIGTERM"); } catch (error) { if (error.code !== "ESRCH") throw error; }
  for (const end = Date.now() + 10_000;; await new Promise(wake => setTimeout(wake, 100))) {
    const last = Date.now() >= end, now = await probe(config);
    if (now.kind === "none" || last && await bind(config.port) === null) return `Board server stopped: ${at} is free. Ask for the board again to start it.`;
    if (now.kind === "board" && now.pid !== pid) throw new Error(`the board server stopped, and another board server started on ${at} (process ${now.pid}).`);
    if (last) throw new Error(`the board server got the stop signal, but ${at} is still taken after 10 s.`);
  }
}

function parse(argv) {
  if (argv[0] !== "board") throw new TypeError("use: sage board [this|all|project|Tn] --config <absolute path> [--ensure|--stop|--setup|--serve|--pair|--install|--port <port>|--status]");
  const options = {}, values = [];
  for (let i = 1; i < argv.length; i++) {
    const value = argv[i];
    if (!value.startsWith("--")) { values.push(value); continue; }
    const key = value.slice(2);
    if (["set-password", "allowed-hosts"].includes(key)) throw new TypeError(`--${key} is gone: the board is for a browser on this Mac only, with no password and no other host.`);
    if (["html", "out", "pages"].includes(key)) throw new TypeError(`--${key} is gone: the board has no HTML file export. Open the board in the browser, or ask for the board in the chat.`);
    if (!["config", "project", "scope", "serve", "status", "setup", "ensure", "link", "name-hex", "stop", "pair", "sources", "port", "install", "install-dir", "login-file"].includes(key) || Object.hasOwn(options, key)) throw new TypeError("unknown or repeated board option");
    if (["serve", "status", "setup", "ensure", "link", "stop", "pair", "install"].includes(key)) options[key] = true;
    else { if (!argv[i + 1] || argv[i + 1].startsWith("--")) throw new TypeError(`--${key} needs a value`); options[key] = argv[++i]; }
  }
  if ((options.link || options["name-hex"] !== undefined) && !options.ensure) throw new TypeError(`--${options.link ? "link" : "name-hex"} goes with --ensure only`);
  if (values.length > 1 || [options.serve, options.status, options.setup, options.ensure, options.stop, options.pair, options.install].filter(Boolean).length > 1) throw new TypeError("board needs one scope and one format");
  return { options, value: values[0] ?? "all" };
}
export async function runBoardCli(argv, { output = line => process.stdout.write(`${line}\n`), env = process.env, kill = (pid, signal) => process.kill(pid, signal), input = process.stdin } = {}) {
  const { options, value } = parse(argv), explicit = options.config !== undefined;
  options.config ??= defaultConfigPath(env);
  if (options.scope && (options.serve || options.setup || options.ensure || options.stop || options.pair || options.install)) throw new TypeError("--scope is only for a task lookup");
  if (options.pair) {
    if (value !== "all" || options.project || options.sources || options.port || options["install-dir"] || options["login-file"]) throw new TypeError("pair takes only --config");
    if (!input?.isTTY) throw new TypeError("board --pair runs only in Terminal, with your keyboard as its input, because it prints a one-time code for your eyes only. Open Terminal on this Mac and run it there.");
    const configPath = boundedPath(options.config), config = readBoardConfig(configPath), code = startPairing(stateFolder(configPath));
    output(`Pairing code: ${code}\nOpen http://127.0.0.1:${config.port}/app/ in your browser. In the board's menu, choose "This browser", type the code in the "Pairing code" field, then choose Pair. The code works once, within 10 minutes. After that, this browser can answer questions, undo an answer, rename chiefs and give tasks to another chief.\nIf the page has no such menu, the board that runs is older than this one: run ${boardCommand("--stop", configPath, env, explicit)}, ask for the board again, and reload the page.`);
    return null;
  }
  if (options.port && !["serve", "status", "setup", "ensure", "stop", "install"].some(key => options[key])) {
    if (value !== "all" || options.project || options.sources || options["install-dir"] || options["login-file"]) throw new TypeError("board --port takes only --config");
    output(await movePort(boundedPath(options.config), options.port, env, kill)); return null;
  }
  const missing = options.ensure && !lstatSync(boundedPath(options.config), { throwIfNoEntry: false });
  if (options.setup || missing) {
    if (value !== "all" || options.sources?.length > 65536 || options.project && options.setup || options["install-dir"] || options["login-file"]) throw new TypeError("setup takes --config, with optional sources and port");
    if (options.port && !/^[1-9]\d*$/.test(options.port)) throw new TypeError("port must be a positive integer");
    createBoardConfig(options.config, { sources: options.sources ? parseJson(options.sources) : standardSources(env), port: options.port ? Number(options.port) : BOARD_PORT });
    if (options.setup) { output(`Board config created: ${boundedPath(options.config)}. Start the board with ${boardCommand("--ensure", boundedPath(options.config), env, explicit)}`); return null; }
  } else if (options.sources || options.port) throw new TypeError(options.ensure ? existingConfig(boundedPath(options.config)) : "source and service settings require --setup");
  if (options.ensure) {
    if (value !== "all" || options["install-dir"] || options["login-file"]) throw new TypeError("ensure takes --config, the chat's --project or --name-hex, and the setup settings for a new config");
    const config = readBoardConfig(options.config);
    output(await ensureBoard(boundedPath(options.config), config, env, options.link, linkProject(config, options, env))); return null;
  }
  if (options.stop) {
    if (value !== "all" || options.project || options["install-dir"] || options["login-file"]) throw new TypeError("stop takes only --config");
    output(await stopBoard(boundedPath(options.config), readBoardConfig(options.config), env, kill)); return null;
  }
  const config = readBoardConfig(options.config);
  if (options.install) {
    if (value !== "all" || !options["install-dir"] || options.project) throw new TypeError("install needs --install-dir and --config");
    const installDir = boundedPath(options["install-dir"]);
    if (!outsideRoots(installDir, config.sources)) throw new TypeError("installation must stay outside logbook roots");
    const plistPath = options["login-file"] ? boundedPath(options["login-file"]) : null;
    if (plistPath && !outsideRoots(plistPath, config.sources)) throw new TypeError("login file must stay outside logbook roots");
    if (plistPath) noLinkedParents(plistPath);
    const nodePath = plistPath ? stableNodePath() : process.execPath;
    const installed = installBoard({ installDir, configPath: boundedPath(options.config), nodePath, allowNodeAlias: Boolean(plistPath) });
    output(`Installed board command: ${installed.cliPath}`);
    if (plistPath) {
      writeLoginFile({ plistPath, installDir, configPath: boundedPath(options.config), nodePath, allowNodeAlias: true });
      output(`Login file created: ${plistPath}. Start it with launchctl when ready.`);
    }
    return null;
  }
  if (options["install-dir"] || options["login-file"]) throw new TypeError("installation paths require --install");
  if (options.serve) {
    if (value !== "all" || options.project) throw new TypeError("server uses all configured sources; no project option");
    const configPath = boundedPath(options.config), server = createBoardServer({ ...config, sources: readSources(config.sources, env), providerRoots: providerRoots(env), id: configId(configPath), stateDir: stateFolder(configPath), pairCommand: boardCommand("--pair", configPath, env), onStop: () => close() });
    const close = async () => { try { if (readPid(configPath) === process.pid) rmSync(pidPath(configPath), { force: true }); } finally { await server.close(); } };
    try { await server.start(); } catch (error) { throw error.code === "EADDRINUSE" ? new Error(`${error.message} ${moveHint(configPath, config, env)}`) : error; }
    try { writePid(configPath, process.pid); replaceFile(join(dirname(configPath), PORT_FILE), `${config.port}\n`); } catch (error) { await close(); throw error; }
    output(`Sage board: http://127.0.0.1:${config.port}/ · only on this Mac.`);
    return { ...server, close };
  }
  const taskId = /^T[1-9]\d*$/.test(value) ? value : null;
  if (options.scope && !taskId) throw new TypeError("--scope selects the exact project of a task lookup");
  const format = options.status ? "status" : taskId ? "task" : "chat";
  output(boardView({ sources: readSources(config.sources, env), scope: taskId ? options.scope ?? "this" : value, project: options.project ?? process.cwd(), providerRoots: providerRoots(env), taskId, format, port: config.port }));
  return null;
}
if (existsSync(process.argv[1] ?? "") && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const server = await runBoardCli(process.argv.slice(2));
    if (server) { const stop = () => { server.close().then(() => { process.exitCode = 0; }).catch(() => { process.exitCode = 1; }); }; process.on("SIGINT", stop); process.on("SIGTERM", stop); }
  } catch (error) {
    const line = error.code === "EPERM" && error.path ? `this command cannot write ${error.path}: a sandbox or the system blocks writes there (EPERM). ${ESCALATE}` : error.message;
    process.stderr.write(`${BOARD_LINE.problem}${line}\n`); process.exitCode = error.exitCode ?? 1;
  }
}
