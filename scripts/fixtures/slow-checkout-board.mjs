import childProcess from "node:child_process";
import fs, { appendFileSync, constants, mkdtempSync, writeSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const slow = process.env.SAGE_TEST_SLOW_CHECKOUT, gate = process.env.SAGE_TEST_SLOW_GATE, log = process.env.SAGE_TEST_READER_LOG;
const reader = process.argv[1]?.endsWith("/sage-board/thread.mjs");
if (slow && gate) {
  const open = fs.openSync;
  fs.openSync = (path, ...rest) => {
    if (String(path).startsWith(`${slow}/`)) fs.closeSync(open(gate, constants.O_RDONLY));
    return open(path, ...rest);
  };
  syncBuiltinESMExports();
}

if (log && !reader) {
  const spawn = childProcess.spawn;
  childProcess.spawn = (...args) => {
    const child = spawn(...args);
    if (args[1]?.[0]?.endsWith("/sage-board/thread.mjs")) {
      appendFileSync(log, `start ${child.pid}\n`);
      child.once("close", () => setImmediate(() => appendFileSync(log, `end ${child.pid}\n`)));
    }
    return child;
  };
  syncBuiltinESMExports();
}

if (reader && process.env.SAGE_TEST_READER_TEMP) appendFileSync(log, `temp ${mkdtempSync(join(tmpdir(), "sage-merge-tree-"))}\n`);
if (reader && process.env.SAGE_TEST_READER_NOISE) writeSync(1, "a line that is not JSON\n");
const startFor = Number(process.env.SAGE_TEST_READER_START ?? 0);
if (startFor && reader) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, startFor);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { loadBoardApp } = await import("../../packages/sage-board/server.mjs");
  const { quietBoard } = await import("./quiet-board.mjs");
  const board = quietBoard({
    sources: JSON.parse(process.env.SAGE_TEST_SOURCES), port: Number(process.env.SAGE_TEST_PORT), duringRead: () => {},
    ...(process.env.SAGE_TEST_OUTSIDE_FOR && { outsideFor: Number(process.env.SAGE_TEST_OUTSIDE_FOR) }),
    ...(process.env.SAGE_TEST_OUTSIDE_START && { outsideStart: Number(process.env.SAGE_TEST_OUTSIDE_START) }),
    ...(process.env.SAGE_TEST_OUTSIDE_AGAIN && { outsideAgain: Number(process.env.SAGE_TEST_OUTSIDE_AGAIN) }),
    app: loadBoardApp(fileURLToPath(new URL("../../plugins/sage/board/app", import.meta.url))),
  });
  process.once("SIGTERM", () => board.close().finally(() => process.exit(0)));
  await board.start();
  writeSync(1, "listening\n");
}
