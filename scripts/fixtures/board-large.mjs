import { mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { TABLES } from "../../packages/sage-core/logbook-fields.mjs";
import { USERS_FOLDER } from "../../packages/sage-core/pull-request.mjs";

const HOUR = 3_600_000;
const PROJECTS = ["shop", "notes", "maps", "mail", "music", "photos", "books", "travel", "garden", "kitchen"].map(name => `Sample ${name}`);
const THINGS = ["Search", "Price", "Upload", "Sign-in", "Export", "Offline", "Reminder", "Picture", "Address", "Invoice", "Calendar", "Payment"];
const PARTS = ["filters", "labels", "history", "limits", "errors", "layout", "sounds", "colours", "drafts", "links"];
const OPEN = ["framed", "building", "reviewing", "framed", "held", "framed", "repairing", "designing", "framed", "building", "framed"];
const ROLE = { building: "implementer", repairing: "implementer", reviewing: "code-reviewer", held: "qa", designing: "designer" };

export const largeFolder = i => { const name = PROJECTS[i].toLowerCase().replace(" ", "-"); return `${name}-${createHash("sha1").update(name).digest("hex").slice(0, 6)}`; };

export function writeLargeLogbooks(root, now, { tasks = 1600, open = 112, questions = 9 } = {}) {
  const at = hours => new Date(Date.parse(now) - hours * HOUR).toISOString(), hex = seed => createHash("sha1").update(seed).digest("hex");
  for (const [p, name] of PROJECTS.entries()) {
    const dir = join(root, largeFolder(p)), tables = Object.fromEntries(Object.keys(TABLES).map(table => [table, []]));
    const count = Math.floor(tasks / PROJECTS.length), openHere = Math.floor(open / PROJECTS.length) + (p < open % PROJECTS.length ? 1 : 0), asks = p < questions;
    let run = 0;
    const ran = (task, role, status, started, ended) => tables.runs.push({ id: `R${++run}`, task, role, round: "0", status, started: at(started), ended: ended === null ? "" : at(ended), chief: "C1" });
    for (let m = 1; m <= 8; m++) {
      tables.milestones.push({ id: `M${m}`, name: `${THINGS[m]} work`, goal: "Each screen opens with no wait.", pilot: `T${m}`, gate: `G${m}`, at: at(900) });
      tables.gates.push({ id: `G${m}`, task: `T${m}`, question: `Approve milestone M${m}?`, options: "approve|change|drop", recommendation: "approve", answer: "approve", at: at(900) });
    }
    mkdirSync(join(dir, USERS_FOLDER), { recursive: true });
    mkdirSync(join(dir, "live"), { recursive: true });
    for (let i = 1; i <= count; i++) {
      const id = `T${i}`, left = count - i, state = left < openHere ? OPEN[(left + p) % OPEN.length] : i % 40 === 0 ? "abandoned" : i % 25 === 0 ? "concluded" : "merged";
      const ended = ["merged", "concluded", "abandoned"].includes(state), age = ended ? (left - openHere) * 5 + 1 : left + 1, pr = state === "framed" || state === "designing" ? "" : String(i);
      const task = { id, title: `${THINGS[i % THINGS.length]} ${PARTS[(i * 7 + p) % PARTS.length]} ${i}: the screen shows them with no wait`, name: `${THINGS[i % THINGS.length]} ${PARTS[(i * 7 + p) % PARTS.length]} ${i}`, size: "small", risk: "", route: "build,code-review,qa", state, branch: pr && `sage/t${i}-sample`, pr, round: "0", priority: `P${i % 4}`, kind: "ui", milestone: `M${i % 8 + 1}`, chief: "C1", waits: state === "framed" && left ? `T${i + 1}` : "" };
      if (asks && left === 0) {
        task.state = "awaiting-you";
        tables.gates.push({ id: "G9", task: id, question: "Can a viewer copy a shared list into their own lists?", options: "Yes, as a private list|No", recommendation: "Yes, as a private list", answer: "", at: at(3 + p / 10) });
      }
      tables.tasks.push(task);
      if (ended) {
        ran(id, "lead", "done", age + 4, age); ran(id, "implementer", "done", age + 3.8, age + 1.5); ran(id, "code-reviewer", "done", age + 1.4, age + 0.6);
        for (const kind of ["checks-pass", "review-clean", "qa-pass"]) tables.ledger.push({ task: id, pr, sha: hex(id + p), kind, cycle: "1", run: "", at: at(age + 0.5) });
        tables.decisions.push({ at: at(age), task: id, decision: `state ${state}`, why: "sample" });
        if (state === "merged" && age < 200) writeFileSync(join(dir, USERS_FOLDER, `${id}.md`), `The list of ${name.toLowerCase()} opens in 0.4 seconds. Before, it took 3.\n`);
      } else if (state !== "framed") {
        ran(id, "lead", left % 3 ? "running" : "done", 1.5, left % 3 ? null : 0.4);
        ran(id, ROLE[state], left % 3 ? "running" : "done", 1, left % 3 ? null : 0.5);
      }
    }
    for (const [table, rows] of Object.entries(tables)) {
      const columns = [...TABLES[table], ...(table === "tasks" ? ["name", "chief"] : table === "runs" ? ["chief"] : [])];
      writeFileSync(join(dir, `${table}.tsv`), [columns.join("\t"), ...rows.map(row => columns.map(column => row[column] ?? "").join("\t"))].join("\n") + "\n");
    }
    writeFileSync(join(dir, "config.json"), JSON.stringify({ name }));
    writeFileSync(join(dir, "chiefs.tsv"), `id\tprovider\tnative\tat\nC1\t${p % 2 ? "codex" : "claude"}\tsample-session-${p}\t${at(48)}\n`);
    writeFileSync(join(dir, "live", "C1.json"), JSON.stringify({ at: at(0.02), sageMode: true, autopilot: true }));
  }
}
