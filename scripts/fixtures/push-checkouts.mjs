import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";

const reads = JSON.parse(process.env.SAGE_TEST_PUSH_READS);
const run = childProcess.execFileSync;
childProcess.execFileSync = (file, args, options) => {
  if (file === "git" && options?.encoding === "utf8") {
    const answer = reads[JSON.stringify(args)];
    if (answer !== undefined) return answer;
  }
  return run(file, args, options);
};
syncBuiltinESMExports();
