import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { ROLE_PRINCIPLES } from "../../packages/sage-core/roles.mjs";
import { editTable } from "./logbook-edit.mjs";

const DAY = 86_400_000, ROLES = ["lead", "implementer", "code-reviewer", "implementer", "qa", "lead", "code-reviewer", "designer", "security-reviewer", "qa"];
const OPENS = [["working-rules", 1], ["dictionary", 2], ["proof-check", 3], ["fragile-patterns", 4], ["prior-art", 9], ["ci-repair", 13]];

export const guideLine = ({ id, role, ended }, i) => `${JSON.stringify({ run: id, at: ended, read: true, starts: (ROLE_PRINCIPLES[role] ?? []).map(name => `principle-${name}`), opened: OPENS.filter(([, each]) => i % each === 0).map(([name]) => [name, ended]) })}\n`;

export function writeGuideRecord(dir, now, { agents = 60, days = 45, lines = () => true } = {}) {
  const at = i => new Date(now - (i + 0.5) / agents * days * DAY).toISOString(), ended = [];
  editTable(dir, "runs", rows => {
    const tasks = [...new Set(rows.map(row => row.task))];
    for (let i = agents - 1; i >= 0; i--) ended.push({ id: `R${9000 - i}`, task: tasks[i % tasks.length], role: ROLES[i % ROLES.length], status: "done", round: "0", chief: "C1", started: new Date(Date.parse(at(i)) - 1_800_000).toISOString(), ended: at(i), i });
    return [...rows, ...ended];
  });
  appendFileSync(join(dir, "guides.jsonl"), ended.filter(({ i }) => lines(i)).map(run => guideLine(run, run.i)).join(""));
}
