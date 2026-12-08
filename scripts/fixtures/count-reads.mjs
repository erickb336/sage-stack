import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";

let reads = 0;
for (const name of ["readFileSync", "readdirSync", "statSync", "lstatSync", "openSync", "existsSync"]) {
  const real = fs[name];
  fs[name] = function counted(...args) { reads++; return real.apply(this, args); };
}
syncBuiltinESMExports();
process.on("exit", () => process.stderr.write(`file reads: ${reads}\n`));
