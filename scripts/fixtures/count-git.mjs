import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";

const calls = [];
const real = childProcess.execFileSync;
childProcess.execFileSync = function counted(file, args, ...rest) {
  const out = real.call(this, file, args, ...rest);
  if (/(?:^|\/)git$/.test(file)) calls.push({ args, bytes: out?.length ?? 0 });
  return out;
};
syncBuiltinESMExports();
process.on("exit", () => process.stderr.write(`git calls: ${JSON.stringify(calls)}\n`));
