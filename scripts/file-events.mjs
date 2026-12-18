import { mkdtempSync, rmSync, watch, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const WAIT_MS = 5000, AGAIN_MS = 200;
const NO_EVENT_A_CODE_THAT_NO_THROW_GIVES = 11;
const dir = mkdtempSync(join(tmpdir(), "file-events-"));
let writes = 0;
const write = () => writeFileSync(join(dir, `probe-${++writes}.txt`), "probe\n");
const exitWithoutClosingTheWatcher = (heard) => {
  rmSync(dir, { recursive: true, force: true });
  if (!heard) console.log(`no native file event in ${WAIT_MS / 1000} s`);
  process.exit(heard ? 0 : NO_EVENT_A_CODE_THAT_NO_THROW_GIVES);
};
const watcher = watch(dir, (event, name) => { if (name?.startsWith("probe-")) exitWithoutClosingTheWatcher(true); });
watcher.on("error", () => exitWithoutClosingTheWatcher(false));
setInterval(write, AGAIN_MS);
setTimeout(() => exitWithoutClosingTheWatcher(false), WAIT_MS);
write();
