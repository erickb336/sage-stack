import fs, { constants, writeSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { fileURLToPath } from "node:url";

const slow = process.env.SAGE_TEST_SLOW_CHECKOUT, gate = process.env.SAGE_TEST_SLOW_GATE;
if (slow && gate) {
  const open = fs.openSync;
  fs.openSync = (path, ...rest) => {
    if (String(path).startsWith(`${slow}/`)) fs.closeSync(open(gate, constants.O_RDONLY));
    return open(path, ...rest);
  };
  syncBuiltinESMExports();
}

const startFor = Number(process.env.SAGE_TEST_READER_START ?? 0);
if (startFor && process.argv[1]?.endsWith("/sage-board/thread.mjs")) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, startFor);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { loadBoardApp } = await import("../../packages/sage-board/server.mjs");
  const { quietBoard } = await import("./quiet-board.mjs");
  const board = quietBoard({
    sources: JSON.parse(process.env.SAGE_TEST_SOURCES), port: Number(process.env.SAGE_TEST_PORT), duringRead: () => {},
    ...(process.env.SAGE_TEST_OUTSIDE_FOR && { outsideFor: Number(process.env.SAGE_TEST_OUTSIDE_FOR) }),
    ...(process.env.SAGE_TEST_OUTSIDE_AGAIN && { outsideAgain: Number(process.env.SAGE_TEST_OUTSIDE_AGAIN) }),
    app: loadBoardApp(fileURLToPath(new URL("../../plugins/sage/board/app", import.meta.url))),
  });
  await board.start();
  writeSync(1, "listening\n");
}
