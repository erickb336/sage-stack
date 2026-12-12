import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { TABLES } from "../../packages/sage-core/logbook-fields.mjs";
import { appTables } from "./board-app.mjs";

const HOUR = 3_600_000;
const calm = tables => {
  tables.gates = tables.gates.filter(gate => !["G4", "G5"].includes(gate.id));
  tables.tasks = tables.tasks.map(task => ["T10", "T30"].includes(task.id) ? { ...task, state: "building" } : task);
  tables.runs = tables.runs.map(run => run.id === "R1" ? { ...run, status: "done" } : run);
};
export const STOPPED_HOURS = 0.4;
const EDITS = {
  asks: () => {},
  calm,
  quiet: (tables, at) => { calm(tables); tables.runs = tables.runs.map(run => ({ ...run, status: "done", ended: at(0.2) })); },
  empty: tables => { for (const name of Object.keys(tables)) tables[name] = []; },
  stopped: (tables, at) => { calm(tables); tables.runs = tables.runs.map(run => run.id === "R2" ? { ...run, status: "failed", ended: at(STOPPED_HOURS) } : run); },
};
const CHIEF_AGE = { live: 0.02, quiet: 2, none: null };

export const FRONT_STATES = {
  question: [["sample-shop-5a0b1c", "asks", "live"], ["sample-api-6b1c2d", "calm", "live"], ["sample-docs-7c2d3e", "quiet", "none"]],
  well: [["sample-shop-5a0b1c", "calm", "live"], ["sample-api-6b1c2d", "calm", "live"], ["sample-docs-7c2d3e", "quiet", "none"]],
  one: [["sample-shop-5a0b1c", "calm", "live"]],
  stopped: [["sample-mobile-8d3e4f", "stopped", "quiet"], ["sample-shop-5a0b1c", "calm", "live"], ["sample-api-6b1c2d", "calm", "live"]],
  "stopped-live": [["sample-mobile-8d3e4f", "stopped", "live"], ["sample-api-6b1c2d", "quiet", "live"]],
  failure: [["sample-api-6b1c2d", "calm", "live", { damaged: true }], ["sample-shop-5a0b1c", "calm", "live"], ["sample-mobile-8d3e4f", "calm", "live"]],
  quiet: [["sample-shop-5a0b1c", "quiet", "none"], ["sample-docs-7c2d3e", "quiet", "none"]],
  archived: [["sample-shop-5a0b1c", "quiet", "none", { archived: true }]],
  fresh: [["sample-shop-5a0b1c", "quiet", "none"], ["sample-new-9e4f5a", "empty", "live"]],
  empty: [],
};

export function writeFrontBook(root, now, [name, edit, chief, { damaged = false, archived = false } = {}]) {
  const at = hours => new Date(Date.parse(now) - hours * HOUR).toISOString(), tables = appTables(now), dir = join(root, name);
  EDITS[edit](tables, at);
  tables.tasks = tables.tasks.map(task => ({ ...task, chief: "C1" }));
  tables.runs = tables.runs.map(run => ({ ...run, chief: "C1" }));
  mkdirSync(join(dir, "live"), { recursive: true });
  for (const [table, rows] of Object.entries(tables)) {
    const columns = [...TABLES[table], ...(["tasks", "runs"].includes(table) ? ["chief"] : [])];
    writeFileSync(join(dir, `${table}.tsv`), [columns.join("\t"), ...rows.map(row => columns.map(column => row[column] ?? "").join("\t"))].join("\n") + "\n");
  }
  if (CHIEF_AGE[chief] !== null) {
    writeFileSync(join(dir, "chiefs.tsv"), `id\tprovider\tnative\tat\nC1\tclaude\tsession-${name}\t${at(48)}\n`);
    writeFileSync(join(dir, "live", "C1.json"), JSON.stringify({ at: at(CHIEF_AGE[chief]).slice(0, 19) + "Z", sageMode: true, autopilot: false }));
  }
  if (damaged) writeFileSync(join(dir, "runs.tsv"), "not a header\n");
  if (archived) writeFileSync(join(dir, "config.json"), JSON.stringify({ archived: true }));
  return dir;
}

export function writeFrontState(root, now, state) {
  mkdirSync(root, { recursive: true });
  return FRONT_STATES[state].map(book => writeFrontBook(root, now, book));
}
