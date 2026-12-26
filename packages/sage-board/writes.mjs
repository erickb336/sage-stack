import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { ANSWERED_ON, checkoutLine, createStateTool } from "../sage-core/index.mjs";

const OWNER = [["gate", "answer"], ["gate", "undo"], ["chief", "name"]];
export const ARCHIVE_JOBS = { archive: ["config", "archived=yes"], restore: ["config", "archived=no"] };
const WRITE_MS = 30_000;
const maybe = text => ({ code: 2, pending: true, again: true, text });
const UNEXPECTED = maybe("Something went wrong on your Mac, so the board cannot tell if this was saved.");
export const ARCHIVED = "This project is archived. Restore it first, then try again.";
const REFUSED = {
  answered: ({ answer, at, via }) => ({ first: answer, text: `Another answer came first${at ? `, ${ANSWERED_ON[via]} at ${at}` : ""}: "${answer}". The first answer counts.` }),
  changed: () => ({ text: "The question changed after you read it. Read it again, then answer." }),
  archived: () => ({ text: ARCHIVED }),
  busy: () => ({ again: true, text: "This project is busy now. Try again in a moment." }),
};
const open = new Set();
export const archiveCommand = argv => Array.isArray(argv) && Object.values(ARCHIVE_JOBS).some(form => form.length === argv.length && form.every((word, i) => argv[i] === word));
export const ownerCommand = argv => archiveCommand(argv) || Array.isArray(argv) && argv.every(word => typeof word === "string") && OWNER.some(([cmd, sub]) => argv[0] === cmd && argv[1] === sub);
export const writesEnded = () => Promise.all(open);

function checkouts(shared, folder) {
  let text;
  try { text = readFileSync(join(shared, "bindings.tsv"), "utf8"); } catch { return []; }
  const [head, ...lines] = text.split("\n"), cols = head.split("\t");
  return lines.map(line => Object.fromEntries(line.split("\t").map((cell, i) => [cols[i], cell]))).filter(row => row.folder === folder && row.root?.startsWith("/")).flatMap(row => {
    try { return [realpathSync(row.root)]; } catch { return []; }
  });
}

function toldCheckout(dir) {
  let told = "";
  try {
    const file = join(dir, "checkout.txt"), stat = lstatSync(file);
    if (stat.isFile() && stat.size <= 65536) told = checkoutLine(readFileSync(file, "utf8"));
  } catch {}
  if (!isAbsolute(told)) return { unnamed: true, at: [] };
  try { return { at: [realpathSync(told)] }; } catch { return { at: [] }; }
}

function refusal({ unnamed, at }, argv) {
  const cause = unnamed || at.length ? "The board cannot tell which folder this project uses now, so it saved nothing." : "This project's folder is not on this Mac, so the board saved nothing.";
  return `${cause} ${archiveCommand(argv) ? `Ask the chief in this project's own chat to ${argv[1] === "archived=yes" ? "archive" : "restore"} it` : "Answer in the chief's chat"}.`;
}

export function ownerWrite({ shared, folder, argv, root = null }, env = process.env) {
  if (!ownerCommand(argv)) return { code: 1, text: "The board sends only the owner's commands: gate answer, gate undo, chief name, archive and restore." };
  if (root !== null && !archiveCommand(argv)) return { code: 1, text: "The board writes a Claude or Codex logbook only to archive or restore its project. Answer in the chief's chat." };
  const settings = { ...env, SAGE_SHARED_HOME: shared, ...(root !== null && { SAGE_HOME: root }) };
  const tool = createStateTool({ defaultRoot: () => root ?? join(shared, ".board-has-no-provider-root") });
  const dir = join(root ?? shared, folder);
  const found = root === null ? { at: checkouts(shared, folder) } : toldCheckout(dir);
  const project = found.at.find(at => { try { return tool.locate(at, settings).dir === dir; } catch { return false; } });
  if (!project) return { code: 1, text: refusal(found, argv) };
  const done = tool.command([...argv, "--project", project], settings);
  if (done.why) return { code: 1, ...REFUSED[done.why.kind](done.why) };
  if (done.code !== 2) return done;
  console.error(done.text);
  return UNEXPECTED;
}

export function writeInWorker(job, { timeout = WRITE_MS } = {}) {
  return new Promise(done => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { write: job } });
    const ended = new Promise(end => worker.once("exit", end)).then(() => open.delete(ended));
    open.add(ended);
    const timer = setTimeout(() => done(maybe("Your Mac was busy, so the board cannot tell yet if this was saved.")), timeout);
    worker.once("message", result => { clearTimeout(timer); done(result); });
    worker.once("error", error => { clearTimeout(timer); console.error(error); done(UNEXPECTED); });
    worker.once("exit", () => { clearTimeout(timer); done(UNEXPECTED); });
  });
}

if (!isMainThread && workerData?.write) parentPort.postMessage(ownerWrite(workerData.write));
