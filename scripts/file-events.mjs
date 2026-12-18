import { mkdtempSync, rmSync, watch, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const WAIT_MS = 5000, AGAIN_MS = 200;
const dir = mkdtempSync(join(tmpdir(), "file-events-"));
let writes = 0;
const write = () => writeFileSync(join(dir, `probe-${++writes}.txt`), "probe\n");
const end = (heard) => {
  clearInterval(again);
  clearTimeout(guard);
  watcher.close();
  rmSync(dir, { recursive: true, force: true });
  if (!heard) console.log(`no native file event in ${WAIT_MS / 1000} s`);
  process.exit(heard ? 0 : 1);
};
const watcher = watch(dir, (event, name) => { if (name?.startsWith("probe-")) end(true); });
watcher.on("error", () => end(false));
const again = setInterval(write, AGAIN_MS);
const guard = setTimeout(() => end(false), WAIT_MS);
write();
