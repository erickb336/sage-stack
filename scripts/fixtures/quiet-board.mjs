import { EventEmitter, once } from "node:events";
import fs, { lstatSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { dirname, join } from "node:path";
import { createBoardServer } from "../../packages/sage-board/server.mjs";

const AGAIN = 200, GUARD = 30_000;
let probeId = 0;
const folder = path => lstatSync(path, { throwIfNoEntry: false })?.isDirectory() ? path : null;

export function quietBoard(options, { probe = folder(options.sources[0].path) ?? folder(dirname(options.sources[0].path)), create = createBoardServer } = {}) {
  let heard = null, readied = null;
  const board = create({ timeEvery: 3_600_000, booted: 0, ...options, settleReads: [], onWatch: (path, name) => heard?.(path, name) });
  const watch = target => !target ? undefined : new Promise((accept, reject) => {
    const marker = `watch-probe-${++probeId}.txt`;
    const write = () => writeFileSync(join(target, marker), "sample\n");
    const end = error => { heard = null; clearInterval(again); clearTimeout(guard); if (error) reject(error); else accept(); };
    const again = setInterval(write, AGAIN);
    const guard = setTimeout(() => end(new Error(`the board's watchers did not report ${join(target, marker)}`)), GUARD);
    heard = (path, name) => { if (path === target && name === marker) end(); };
    write();
  });
  const probeAndWait = async (target = probe) => { await watch(target); await board.idle(); };
  return Object.freeze({ ...board, probeAndWait, ready: () => readied ??= board.ready().then(() => probeAndWait()) });
}

export async function controlledWatches(start, whileControlled = board => board) {
  const original = fs.watch, watchers = new Map(), added = new EventEmitter();
  fs.watch = (path, callback) => {
    const watcher = new EventEmitter().on("change", callback);
    watchers.set(path, watcher);
    added.emit(path);
    return Object.assign(watcher, { close() { watchers.delete(path); } });
  };
  syncBuiltinESMExports();
  try {
    const board = await start({ probe: null });
    const watching = path => watchers.has(path) || once(added, path, { signal: AbortSignal.timeout(GUARD) });
    const notify = (path, event, name) => watchers.get(path).emit("change", event, name);
    return await whileControlled({ ...board, watchers, watching, notify });
  } finally { fs.watch = original; syncBuiltinESMExports(); }
}
