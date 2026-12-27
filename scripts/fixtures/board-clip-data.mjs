import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { TABLES, TASK_ADDED } from "../../packages/sage-core/logbook-fields.mjs";

const HOUR = 3_600_000, MIN = 60_000;
export const HERO = "Gift cards", QUESTION = "Can a gift card pay for shipping too?";
const YES = "A: yes, the whole order", NO = "B: no, only the items";
const BRIEF = `ROLE        Designer
GOAL        A customer can buy a gift card and pay with it.
ACCEPTANCE
- The card arrives by email
- The balance shows at checkout
BUDGET      1 hour of agent time
REPORT      The report.
`;
const PROJECTS = {
  "corner-shop-5a11e0": {
    T1: ["Refund emails", "done", 41, { pr: "38" }], T2: ["Order tracking", "review", 34, { pr: "41" }], T3: ["Faster checkout", "build", 28], T4: ["Low-stock alerts", "next", 85],
    T5: [HERO, "gone", 12], T7: ["Size guide", "next", 95],
  },
  "trip-planner-7b0a7d": {
    T2: ["Share a trip", "review", 22, { pr: "17" }], T3: ["Offline maps", "build", 44], T4: ["Split the costs", "plan", 19], T5: ["Packing list", "next", 80],
  },
};
const STATE = { next: "framed", plan: "designing", ask: "awaiting-you", answered: "awaiting-you", build: "building", review: "reviewing", done: "merged" };
const AGENTS = { plan: ["designer"], build: ["implementer"], review: ["code-reviewer", "qa"] };
const PAST = ["Coupons", "Sign-in", "Saved carts", "Photo zoom", "Receipts", "Reviews", "Gift wrap", "Stock count", "Sale page", "Order notes", "Returns", "Store hours"];
const SHA = "3f9c1ab27d5e4c60918a7b3e2d1f0c4a5b6978d1";

export function clipLogbook(root, now) {
  const books = Object.fromEntries(Object.entries(PROJECTS).map(([folder, tasks]) => [folder, Object.fromEntries(Object.entries(tasks).map(([id, [name, step, ago, extra = {}]]) => [id, { name, step, ago, pr: "", ...extra }]))]));
  const at = minutes => new Date(Date.parse(now) - minutes * MIN).toISOString();
  const write = folder => {
    const dir = join(root, folder), tables = Object.fromEntries(Object.keys(TABLES).map(name => [name, []])), tasks = Object.entries(books[folder]);
    let run = 100;
    mkdirSync(join(dir, "briefs"), { recursive: true });
    const add = (task, role, status, from, to, spend) => { if (books[folder][task]?.name === HERO) writeFileSync(join(dir, "briefs", `R${run}.md`), BRIEF); tables.runs.push({ id: `R${run++}`, task, role, round: "0", status, chief: "C1", started: at(from), admitted: at(from), ended: to === null ? "" : at(to), model: "opus", spend_weighted: spend }); };
    for (const [i, name] of PAST.entries()) {
      const id = `T${60 + i}`, end = (26 + i * 11) * 60, build = 24 + i * 15, review = 12 + i * 7;
      tables.tasks.push({ id, title: name, size: "small", route: "build,code-review,qa", state: "merged", round: "0", priority: "P2", chief: "C1" });
      add(id, "designer", "done", end + build + review + 18, end + build + review, 420000); add(id, "implementer", "done", end + build + review, end + review, 1500000);
      add(id, "code-reviewer", "done", end + review, end, 900000); add(id, "lead", "done", end + build + review + 24, end, 700000);
      tables.decisions.push({ at: at(end), task: id, decision: "state merged", why: "sample" });
    }
    for (const [id, { name, step, ago, pr }] of tasks.filter(([, task]) => task.step !== "gone")) {
      tables.tasks.push({ id, title: name, size: "small", route: "design,build,code-review,qa", state: STATE[step], round: "0", priority: "P1", chief: "C1", request: name === HERO ? "Customers can buy a gift card, and pay with it." : "", pr: ["review", "done"].includes(step) ? pr : "", branch: pr && `sage/${id.toLowerCase()}` });
      for (const role of AGENTS[step] ?? []) add(id, role, "running", Math.min(ago, 9), null);
      if (name === HERO && step !== "plan") add(id, "designer", "done", 11, 1, 380000);
      if (step === "done") tables.decisions.push({ at: at(ago), task: id, decision: "state merged", why: "sample" });
      if (step === "ask" || step === "answered") tables.gates.push({ id: "G1", task: id, question: QUESTION, options: `${YES}|${NO}`, recommendation: YES, default: "", answer: "", answered: step === "answered" ? JSON.stringify({ via: "board", at: at(0), answer: YES }) : "", at: at(0) });
      if (name === HERO && ["build", "review", "done"].includes(step)) tables.gates.push({ id: "G1", task: id, question: QUESTION, options: `${YES}|${NO}`, recommendation: YES, default: "", answer: YES, at: at(1) });
    }
    tables.decisions.unshift(...tables.tasks.map(({ id }) => ({ at: at(9000), task: id, decision: TASK_ADDED, why: "framed" })));
    mkdirSync(join(dir, "gates"), { recursive: true });
    for (const [name, rows] of Object.entries(tables)) {
      const columns = [...TABLES[name], ...(["tasks", "runs"].includes(name) ? ["chief"] : []), ...(name === "runs" ? ["admitted", "spend_weighted"] : []), ...(name === "tasks" ? ["request"] : []), ...(name === "gates" ? ["answered"] : [])];
      const file = join(dir, `${name}.tsv`);
      writeFileSync(`${file}.new`, `${[columns.join("\t"), ...rows.map(row => columns.map(column => row[column] ?? "").join("\t"))].join("\n")}\n`);
      renameSync(`${file}.new`, file);
    }
    writeFileSync(join(dir, "gates", "G1.json"), JSON.stringify({ gate: "G1", task: "T5", at: at(0), message: { kind: "question", title: QUESTION, blocks: [
      { t: "table", head: ["Answer", "Next", "Cost"], rows: [[YES, "One balance for the whole order.", "About 1 h of agent time."], [NO, "Shipping is paid by card.", "No extra time."]], pick: 1 },
    ] }, text: "QUESTION" }));
    writeFileSync(join(dir, "chiefs.tsv"), `id\tprovider\tnative\tat\nC1\tclaude\tsession-a\t${at(2880)}\n`);
  };
  mkdirSync(root, { recursive: true });
  for (const folder of Object.keys(books)) write(folder);
  writeFileSync(join(root, "projects.tsv"), `logbook\tat\thow\n${Object.keys(books).map(folder => `${folder}\t${at(9000)}\tinit\n`).join("")}`);
  const find = name => Object.entries(books).flatMap(([folder, tasks]) => Object.values(tasks).map(task => ({ folder, task }))).find(({ task }) => task.name === name);
  return {
    set(changes) { const touched = new Set(); for (const [name, change] of Object.entries(changes)) { const { folder, task } = find(name); Object.assign(task, change); touched.add(folder); } for (const folder of touched) write(folder); },
  };
}
