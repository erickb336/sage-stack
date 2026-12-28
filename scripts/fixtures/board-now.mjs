import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { TABLES } from "../../packages/sage-core/logbook-fields.mjs";
import { USERS_FOLDER } from "../../packages/sage-core/pull-request.mjs";

const HOUR = 3_600_000, DAY = 24;
const today = new Date();
export const SUNDAY_NOON = new Date(today.getFullYear(), today.getMonth(), today.getDate() + (7 - today.getDay()) % 7, 12);
const EXTRA = { tasks: ["name", "chief"], runs: ["chief", "spend_weighted"], gates: ["kind", "answered"] };
const LIVE = { live: 0.02, quiet: 2, stopped: 3, none: null };
const DONE = ["merged", "concluded", "abandoned"];
export const PICK = "Yes, as a private list";
const said = (label, text) => ({ t: "field", label, text }), page = (title, task, file) => ({ t: "page", title, task, file });
const LISTS = { question: "Can a viewer copy a shared list into their own lists?", options: `${PICK}|No`, recommendation: PICK, rows: [["No", "Viewers can only read the list.", "No extra time"], [PICK, "The plan adds a \"Copy to my lists\" button.", "1 to 2 h more agent time"]],
  blocks: [said("Choice", "This sets what a viewer may do. It goes into the plan and the tests."), said("Default", "The task waits until you answer."), page("The plan", "T1", "plan.md"), page("Prototype", "T1", "prototype.html")], pages: { "plan.md": "# The plan\n\nA viewer reads a shared list.\n\n## Copy\n\nThe copy is private to the viewer.\n", "prototype.html": "<!doctype html><title>Prototype</title><h1>Shared list</h1><button>Copy to my lists</button>\n" } };
const CRASH = { question: "Send crash reports on their own, or ask each time?", options: "Ask each time|On their own", recommendation: "Ask each time", rows: [["Ask each time", "A small box asks after a crash.", "30 to 60 min more agent time"], ["On their own", "The app sends each report and says so in Settings.", "No extra time"]],
  blocks: [said("Choice", "A report holds the screen name and the app version, and no notes.")] };
const DESIGN = { question: "Approve the design of Start page?", options: "Approve|Approve with your words|New version", recommendation: "Approve", kind: "design", rows: [["Approve", "The build starts.", "2 to 6 h of agent time"], ["Approve with your words", "Your words go to the builder.", "The same, plus your change"], ["New version", "The designer makes version 3.", "1 to 2 h of agent time"]],
  blocks: [said("Choice", "Your last map fills the page. One tap goes on from there.")], pages: { "designs/v2/version.json": JSON.stringify({ title: "v2", about: "Your last map fills the page.", today: true }), "designs/v2/index.html": "<!doctype html><title>Start page</title><h1>Start page</h1><p>Sample design.</p>\n" } };

const shop = [
  { name: "Shared lists", state: "awaiting-you", asks: LISTS, asked: 3 },
  { name: "Checkout fix", state: "reviewing", agents: ["code-reviewer"] },
  { name: "Price alerts", state: "repairing", agents: ["lead", "implementer"] },
  { name: "Order history", state: "building", last: 5 },
  { name: "A page for orders", state: "framed" },
  { name: "Order emails", state: "merged", last: 0.4, got: "Buyers get one email for each order. Before, some got two." },
  { name: "Price labels", state: "merged", last: 0.8, got: "Each price shows its currency." },
];
const notes = [
  { name: "Crash reports", state: "awaiting-you", asks: CRASH, asked: 0.7 },
  { name: "Search filters", state: "building", agents: ["implementer"] },
  { name: "Tag colours", state: "designing", agents: ["designer"] },
  { name: "Login page", state: "framed", waits: "T2" },
  { name: "Faster search", state: "merged", last: 1.2, got: "A search answers in 0.4 seconds. Before, it took 3." },
];
const maps = [
  { name: "Start page", state: "awaiting-you", asks: DESIGN, asked: 0.25 },
  { name: "Slow uploads", state: "building", agents: ["implementer"], route: "investigate" },
  { name: "Map colours", state: "verifying", last: 3 * DAY },
  { name: "Old map tiles", state: "held", last: 2 * DAY },
];
const MILESTONES = [{ id: "M1", name: "Checkout", goal: "Fewer people leave before they pay.", pilot: "T9" }, { id: "M2", name: "Sharing", goal: "Two people can plan one trip.", pilot: "T5" }];
const PAY = { goal: "The Pay button works on the first tap.", criteria: ["The first tap pays once", "A second tap does nothing"], budget: "2 hours of agent time and 1.5 M tokens" };
const each = [
  { name: "Order history", state: "framed", milestone: "M1", waits: "T9" },
  { name: "Gift notes", state: "framed", waits: "T17", priority: "P2" },
  { name: "Trip notes", state: "framed", milestone: "M2", priority: "P3" },
  { name: "Share by link", state: "framed", milestone: "M2", agents: ["designer"] },
  { name: "Shared lists", state: "awaiting-you", milestone: "M2", asks: LISTS, asked: 3, last: 3, route: "design,pe,build,code-review" },
  { name: "Tag colours", state: "replan", last: 2 * DAY },
  { name: "Search filters", state: "briefed", last: 0.5 },
  { name: "Slow uploads", state: "building", agents: ["implementer"], route: "investigate,evidence-review", kind: "bug-fix" },
  { name: "Checkout fix", state: "reviewing", milestone: "M1", agents: ["lead", "code-reviewer"], brief: PAY, priority: "P0", kind: "bug-fix" },
  { name: "Price alerts", state: "repairing", milestone: "M1", agents: ["lead", "implementer"] },
  { name: "Map legend", state: "repairing", last: 1.5 * DAY },
  { name: "Old map tiles", state: "held", last: 2 * DAY },
  { name: "Map colours", state: "verifying", last: 3 * DAY },
  { name: "Offline maps", state: "verified", last: 0.5 },
  { name: "Order emails", state: "merged", milestone: "M1", last: 0.4, got: "Buyers get one email for each order. Before, some got two." },
  { name: "Why uploads stop", state: "concluded", last: 30, route: "investigate,evidence-review" },
  { name: "Badges", state: "abandoned", last: 5 },
  { name: "Photo upload", state: "building", failed: 0.4 },
];
const past = Array.from({ length: 14 }, (_, i) => { const hours = [0.3, 0.5, 0.8, 1, 1.3, 1.6, 2, 2.4, 2.8, 3.2, 3.6, 4, 4.5, 6][i], end = 30 + i * 9; return { name: `Past work ${i + 1}`, state: "merged", last: end, runs: [["designer", end + hours, end + hours * 0.85], ["implementer", end + hours * 0.8, end + hours * 0.3], ["code-reviewer", end + hours * 0.3, end]] }; });
const timed = [
  { name: "Shared lists", state: "awaiting-you", asks: LISTS, asked: 2.8, milestone: "M2", runs: [["lead", 3, null], ["designer", 2.95, 2.8]] },
  { name: "Checkout fix", state: "reviewing", milestone: "M1", runs: [["lead", 1.4, null], ["designer", 1.4, 1.15], ["implementer", 1.15, 0.5], ["code-reviewer", 0.5, null]] },
  { name: "Slow uploads", state: "building", route: "investigate,evidence-review", runs: [["investigate", 0.35, null]] },
  { name: "Price alerts", state: "repairing", milestone: "M1", runs: [["lead", 2.2, null], ["designer", 2.2, 1.9], ["implementer", 1.9, 0.8], ["code-reviewer", 0.8, 0.3], ["implementer", 0.3, null]] },
  { name: "Photo upload", state: "building", runs: [["lead", 0.45, null]] },
  { name: "Offline maps", state: "designing", size: "large", runs: [["designer", 0.25, null]] },
  { name: "Old import", state: "building", runs: [["implementer", 9, null]] },
  { name: "Map colours", state: "verifying", last: 3 * DAY },
  { name: "Gift notes", state: "building", runs: [["lead", 2, 0.6], ["designer", 2, 1.7], ["implementer", 1.7, 0.6]] },
  { name: "Share by link", state: "framed", milestone: "M2", waits: "T1" },
  { name: "Trip notes", state: "framed", milestone: "M2", waits: "T6,T1" },
  { name: "Order history", state: "framed", milestone: "M1", waits: "T2" },
  { name: "A page for orders", state: "framed" },
  { name: "Login page", state: "framed", priority: "P2" },
  { name: "Order emails", state: "merged", last: 1.5, got: "Buyers get one email for each order. Before, some got two.", runs: [["lead", 3.6, 1.5], ["implementer", 3.5, 2], ["qa", 2, 1.5]] },
  ...past,
];
const answered = tasks => tasks.map(({ asks, asked, ...task }) => asks ? { ...task, state: "building", agents: ["implementer"] } : task);
const quiet = tasks => answered(tasks).map(({ agents, ...task }) => ({ ...task, last: task.last ?? 0.5 }));
const fail = tasks => tasks.map(task => task.name === "Slow uploads" ? { ...task, agents: [], failed: 0.4 } : task);

const book = (id, name, tasks, more) => ({ id, name, tasks, ...more });
const three = change => [book("sample-shop-5a0b1c", "Sample shop", change(shop)), book("sample-notes-6b1c2d", "Sample notes", change(notes), { provider: "codex" }), book("sample-maps-7c2d3e", "Sample maps", change(maps))];
const WEEK = 7 * DAY, DID = [[6, 9], [9, 14], [7, 11], [12, 19], [10, 15], [15, 22], [13, 21], [4, 12]];
const weeksOf = (share, count) => DID.flatMap(([tasks, spent], week) => Array.from({ length: Math.ceil(tasks * share) }, (_, i) => {
  const last = (7 - week) * WEEK + 2 + i * (week === 7 ? 9 : 14);
  return { name: `Sample change ${week + 1}-${i + 1}`, state: "merged", last, got: "The page opens in 0.4 seconds. Before, it took 3.", runs: [["lead", last + 1.5, last, count(spent)], ["implementer", last + 1.3, last + 0.3, count(spent)]] };
}));
const claude = spent => ({ spend_weighted: String(spent * 40_000) }), codex = spent => ({ usage_provider: "codex", tokens: String(spent * 30_000) });
const team = (n, roles = ["code-reviewer", "implementer", "qa"]) => [["lead", 5, null], ...Array.from({ length: n - 1 }, (_, i) => [roles[i % roles.length], 4.8 - i * 0.02, null])];
const LONG = "Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft of the sample shop";
const wentOf = (count, tokens, leadOf = i => i % 4 === 0) => Array.from({ length: count }, (_, i) => { const last = 2 + i * 9; return { name: `Sample part ${i + 1}`, state: "merged", last, got: "The page opens in 0.4 seconds. Before, it took 3.", runs: [...leadOf(i) ? [["lead", last + 4, last + 2.2, tokens(20)]] : [], ["lead", last + 2, last, tokens(20)], ["implementer", last + 1.9, last + 0.9, tokens(48)], ["code-reviewer", last + 0.8, last + 0.4, tokens(32)]] }; });
const HELPERS = ["implementer", "code-reviewer", "qa", "implementer"];
const underLead = (from, to, helpers, more) => { const each = (from - (to ?? 0)) / (helpers + 1); return [["lead", from, to, more], ...Array.from({ length: helpers }, (_, i) => [HELPERS[i % HELPERS.length], from - 0.05 - i * each, from - 0.1 - (i + 1) * each])]; };
const leadsOf = (sizes, hours, gap = 0.5) => sizes.flatMap((helpers, i) => { const from = (sizes.length - i) * (hours + gap); return underLead(from, i === sizes.length - 1 ? null : from - hours, helpers, i === 2 ? { status: "failed" } : {}); });
const overTime = [
  { name: "Slow uploads", state: "building", runs: [["investigate", 0.35, null]] },
  { name: "Checkout fix", state: "reviewing", runs: [["lead", 1.4, null], ["implementer", 1.2, 0.55], ["code-reviewer", 0.5, 0.35], ["qa", 0.5, 0.4], ["implementer", 0.35, 0.25, { round: "1" }], ["code-reviewer", 0.2, null, { round: "1" }], ["qa", 0.15, null, { round: "1" }]] },
  { name: "Faster search", state: "merged", last: 2, got: "A search answers in 0.4 seconds. Before, it took 3.", runs: leadsOf([9, 8, 7, 6], 4.4).map(([role, from, to, more]) => [role, from + 2, (to ?? 0) + 2, more]) },
  { name: "Price labels", state: "building", runs: leadsOf([32, 32, 32, 32, 32, 32, 40], 5.6) },
  { name: "Order history", state: "framed" },
  { name: "Price alerts", state: "repairing", runs: [["pe", 30, 29.8], ["lead", 29, 27], ["implementer", 28.9, 28], ["implementer", 27.9, 27.2, { status: "failed" }], ["lead", 6, null], ["implementer", 5.9, 5, { round: "2", status: "blocked" }], ["designer", 5, 4.5, { candidate: "A" }], ["qa", 4.4, 4.2, { status: "question" }], ["security-reviewer", 4, null, { status: "done" }], ["code-reviewer", 0.1, null, { status: "queued" }]] },
];
export const NOW_STATES = {
  went: [book("sample-shop-5a0b1c", "Sample shop", wentOf(12, claude)), book("sample-notes-6b1c2d", "Sample notes", wentOf(10, codex, () => false), { provider: "codex" }), book("sample-maps-7c2d3e", "Sample maps", wentOf(4, claude))],
  lanes: [book("sample-shop-5a0b1c", "Sample shop", overTime)],
  question: three(tasks => tasks),
  calm: three(answered),
  still: three(quiet),
  stopped: three(answered).map(item => item.name === "Sample maps" ? { ...item, tasks: fail(quiet(maps)), chief: "quiet" } : item),
  "stopped-live": three(tasks => fail(answered(tasks))),
  damaged: three(answered).map(item => item.name === "Sample notes" ? { ...item, damaged: true } : item),
  archived: [book("sample-shop-5a0b1c", "Sample shop", quiet(shop), { chief: "none", archived: true })],
  first: [],
  weeks: [book("sample-shop-5a0b1c", "Sample shop", [...shop, ...weeksOf(1, claude)]), book("sample-notes-6b1c2d", "Sample notes", [...notes, ...weeksOf(0.7, codex)], { provider: "codex" }), book("sample-maps-7c2d3e", "Sample maps", [...maps, ...weeksOf(0.3, claude)])],
  crowd: [book("sample-shop-5a0b1c", "Sample shop", [7, 32, 32, 32, 32, 32, 32, 40].map((n, i) => ({ name: `Sample part ${i + 1}`, state: i % 2 ? "building" : "reviewing", runs: team(n) })))],
  flags: [book("sample-shop-5a0b1c", "Sample shop", [
    { name: "Checkout fix", state: "building", runs: [["lead", 2, null], ["designer", 1.9, 1.4]], failed: 0.3 },
    { name: "Slow uploads", state: "designing", size: "large", runs: [["designer", 0.4, null, { candidate: "A" }], ["designer", 0.4, null, { candidate: "B" }]] },
    { name: "Shared lists", state: "awaiting-you", asks: LISTS, asked: 2.8, runs: [["lead", 3, null]] },
    { name: LONG, state: "building", runs: [["lead", 26, null], ["qa", 0.02, null]] },
  ], { autopilot: true }), book("sample-notes-6b1c2d", LONG, [{ name: "Price alerts", state: "reviewing", runs: [["lead", 12, null], ["security-reviewer", 11, null]] }, { name: "Old import", state: "building", last: 30 }], { chief: "stopped", provider: "codex" })],
  each: [book("sample-shop-5a0b1c", "Sample shop", each, { milestones: MILESTONES })],
  time: [book("sample-shop-5a0b1c", "Sample shop", timed, { milestones: [{ ...MILESTONES[0], pilot: "T2" }, { ...MILESTONES[1], pilot: "T1" }] })],
};

const write = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };
function writeBook(root, now, { id: folder, name, tasks, provider = "claude", chief = "live", damaged = false, archived = false, autopilot = false, milestones = [] }) {
  const at = hours => new Date(Date.parse(now) - hours * HOUR).toISOString(), dir = join(root, folder), tables = Object.fromEntries(Object.keys(TABLES).map(table => [table, []]));
  mkdirSync(join(dir, "live"), { recursive: true });
  mkdirSync(join(dir, USERS_FOLDER));
  const run = (task, role, status, started, ended = null, more = {}) => tables.runs.push({ id: `R${tables.runs.length + 1}`, task, role, status, round: "0", chief: "C1", started: at(started), ended: ended === null ? "" : at(ended), ...more });
  for (const [i, { pilot, ...milestone }] of milestones.entries()) {
    const gate = `G${91 + i}`;
    tables.milestones.push({ pilot, gate, at: at(48), ...milestone });
    tables.gates.push({ id: gate, task: pilot, question: `Approve milestone ${milestone.id}?`, options: "approve|change|drop", recommendation: "approve", answer: "approve", at: at(48) });
  }
  for (const [i, { state, asks, asked, agents = [], runs = [], last, failed, got, brief, waits = "", route = "build,code-review", ...task }] of tasks.entries()) {
    const id = `T${i + 1}`, pr = ["framed", "designing", "awaiting-you", "building"].includes(state) ? "" : String(20 + i);
    tables.tasks.push({ id, title: `${task.name} for each user`, name: task.name, size: "small", route, state, branch: pr && `sage/t${i + 1}-sample`, pr, round: "0", priority: "P1", kind: "ui", chief: "C1", waits, ...task });
    if (asks) {
      const { rows, blocks, pages, ...gate } = asks;
      tables.gates.push({ id: `G${i + 1}`, task: id, answer: "", at: at(asked), ...gate });
      if (rows) write(join(dir, "gates", `G${i + 1}.json`), JSON.stringify({ message: { kind: "question", title: asks.question, blocks: [{ t: "table", head: ["Answer", "Next", "Cost"], rows }, ...blocks] } }));
      for (const [file, text] of Object.entries(process.env.SAGE_WORKTREES && pages || {})) write(join(process.env.SAGE_WORKTREES, folder, "pages", id, file), text);
    }
    if (last !== undefined && !runs.length) run(id, "implementer", "done", last + 1, last);
    for (const [role, from, to, more] of runs) run(id, role, to === null ? "running" : "done", from, to, more);
    if (failed !== undefined) run(id, "implementer", "failed", failed + 1, failed);
    for (const role of agents) run(id, role, "running", 0.3);
    if (DONE.includes(state)) tables.decisions.push({ at: at(last), task: id, decision: `state ${state}`, why: "sample" });
    if (brief) {
      mkdirSync(join(dir, "briefs"), { recursive: true });
      writeFileSync(join(dir, "briefs", `${tables.runs.find(run => run.task === id).id}.md`), ["ROLE        Lead", `GOAL        ${brief.goal}`, "ACCEPTANCE", ...brief.criteria.map(line => `- ${line}`), `BUDGET      ${brief.budget}`, "REPORT      The report."].join("\n"));
    }
    if (got) writeFileSync(join(dir, USERS_FOLDER, `${id}.md`), `${got}\n`);
  }
  for (const [table, rows] of Object.entries(tables)) {
    const columns = [...TABLES[table], ...EXTRA[table] ?? []];
    writeFileSync(join(dir, `${table}.tsv`), [columns, ...rows.map(row => columns.map(column => row[column] ?? ""))].map(cells => cells.join("\t")).join("\n") + "\n");
  }
  writeFileSync(join(dir, "config.json"), JSON.stringify({ name, ...archived && { archived } }));
  if (LIVE[chief] !== null) {
    writeFileSync(join(dir, "chiefs.tsv"), `id\tprovider\tnative\tat\nC1\t${provider}\tsession-${folder}\t${at(48)}\n`);
    writeFileSync(join(dir, "live", "C1.json"), JSON.stringify({ at: at(LIVE[chief]), sageMode: true, autopilot, ...chief === "stopped" && { ended: { reason: "logout", at: at(LIVE[chief]) } } }));
  }
  if (damaged) writeFileSync(join(dir, "runs.tsv"), "not a header\n");
  return dir;
}

export function writeNowState(root, now, state) {
  mkdirSync(root, { recursive: true });
  return (Array.isArray(state) ? state : NOW_STATES[state]).map(item => writeBook(root, now, item));
}

export function writeMovedState(root, oldRoot, now) {
  const id = "sample-shop-5a0b1c", from = task => JSON.stringify({ version: 2, provider: "claude", task }), M1 = [{ ...MILESTONES[0], pilot: "T1" }];
  const shared = writeBook(root, now, { id, name: "Sample shop", milestones: M1, tasks: [
    { name: "Checkout fix", state: "building", agents: ["implementer"], milestone: "M1", adoption: from("T1") },
    { name: "Price alerts", state: "building", agents: ["implementer"] },
    { name: "Gift notes", state: "framed", milestone: "M1", adoption: from("T2") },
    { name: "Price labels", state: "merged", milestone: "M1", last: 0.5, adoption: from("T4") },
  ] });
  const old = writeBook(oldRoot, now, { id, name: "Sample shop", milestones: M1, tasks: [
    { name: "Checkout fix", state: "building", milestone: "M1", last: 48 },
    { name: "Gift notes", state: "framed", milestone: "M1", waits: "T1" },
    { name: "Order emails", state: "merged", milestone: "M1", last: 30 },
    { name: "Price labels", state: "merged", milestone: "M1", last: 0.5 },
  ] });
  writeFileSync(join(old, "moved.json"), "{}\n");
  writeFileSync(join(shared, "sources.tsv"), `provider\tpath\tat\nclaude\t${old}\t${now}\n`);
}
