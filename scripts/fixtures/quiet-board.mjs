import { lstatSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createBoardServer } from "../../packages/sage-board/server.mjs";

const AGAIN = 200, GUARD = 30_000;
let probeId = 0;
const folder = path => lstatSync(path, { throwIfNoEntry: false })?.isDirectory() ? path : null;

export function quietBoard(options, { probe = folder(options.sources[0].path) ?? folder(dirname(options.sources[0].path)), create = createBoardServer } = {}) {
  let heard = null, readied = null;
  const board = create({ timeEvery: 3_600_000, ...options, settleReads: [], onWatch: (path, name) => heard?.(path, name) });
  const watch = () => !probe ? undefined : new Promise((accept, reject) => {
    const prefix = `watch-probe-${++probeId}-`;
    let count = 0, latest;
    const write = () => { latest = `${prefix}${++count}.txt`; writeFileSync(join(probe, latest), "sample\n"); };
    const end = error => { heard = null; clearInterval(again); clearTimeout(guard); if (error) reject(error); else accept(); };
    const again = setInterval(write, AGAIN);
    const guard = setTimeout(() => end(new Error(`the board's watchers did not report ${join(probe, latest)}`)), GUARD);
    heard = (path, name) => {
      if (path !== probe || !name?.startsWith(prefix)) return;
      clearInterval(again);
      if (name === latest) end();
    };
    write();
  });
  const probeAndWait = async () => { await watch(); await board.idle(); };
  return Object.freeze({ ...board, probeAndWait, ready: () => readied ??= board.ready().then(probeAndWait) });
}
