import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { TABLES, TASK_ADDED } from "../../packages/sage-core/logbook-fields.mjs";
import { USERS_FOLDER } from "../../packages/sage-core/pull-request.mjs";

const MIN = 60_000, WEEK = 7 * 24 * 60;
const PICKED = 43;
const ASKED = "Split the costs", QUESTION = "Who can see the shared costs?";
const YES = "A: everyone on the trip", NO = "B: only the people who pay";
const LIVE = {
  "corner-shop-5a11e0": [
    { name: "Order tracking", pr: "41", merged: 62, got: "Customers see where their parcel is.", runs: [["lead", -84, 62], ["designer", -84, -70], ["implementer", -70, -12], ["code-reviewer", -12, 57], ["qa", -12, 60]] },
    { name: "Faster checkout", pr: "42", merged: 84, got: "Customers pay in two taps.", runs: [["lead", -52, 84], ["designer", -52, -40], ["implementer", -40, 16], ["code-reviewer", 16, 78], ["qa", 16, 82]] },
    { name: "Low-stock alerts", runs: [] }, { name: "Size guide", runs: [] },
  ],
  "trip-planner-7b0a7d": [
    { name: ASKED, size: "tiny", runs: [["lead", -66], ["designer", -66, -44], ["implementer", 44]], asked: -44 },
    { name: "Share a trip", pr: "17", runs: [["lead", -38], ["designer", -38, -24], ["implementer", -24, 45], ["code-reviewer", 45], ["qa", 45]] },
    { name: "Offline maps", runs: [["designer", -20, 6], ["implementer", 6]] },
    { name: "Packing list", runs: [] },
  ],
};
const DID = {
  "corner-shop-5a11e0": [2, 3, 2, 4, 4, 5, 5, 6], "trip-planner-7b0a7d": [1, 2, 3, 3, 2, 4, 4, 4],
};
const GOT = {
  "corner-shop-5a11e0": [["Refund emails", "Customers get an email when a refund is paid."], ["Saved carts", "A cart is still there on the next visit."], ["Photo zoom", "A tap on a photo makes it large."], ["Gift wrap", "Customers can add gift wrap at checkout."], ["Stock count", "Each product shows how many are left."], ["Coupons", "A code takes the discount off at once."], ["Store hours", "The shop shows when it is open."], ["Returns", "Customers can start a return on their own."], ["Sale page", "All sale items are on one page."], ["Order notes", "Customers can add a note to an order."]],
  "trip-planner-7b0a7d": [["Trip photos", "Friends add photos to the same trip."], ["Weather", "Each day shows its forecast."], ["Map search", "A search on the map finds a place by name."], ["Day plan", "Drag a place to another day."], ["Time zones", "Times follow the place, not the phone."], ["Print a trip", "A trip prints on one page."], ["Trip copy", "Copy a trip and change the dates."], ["Bookings", "A booking email becomes a stop."]],
};
const CHIEF = { "corner-shop-5a11e0": "Shop chief", "trip-planner-7b0a7d": "Trip chief" };
const STEPS = { lead: null, designer: "designing", implementer: "building", "code-reviewer": "reviewing", qa: "reviewing" };
const SPEND = { lead: 1.1, designer: 0.5, implementer: 2.4, "code-reviewer": 0.9, qa: 0.8 };

function past(folder) {
  const own = GOT[folder], tasks = folder < "d" ? [] : Array.from({ length: 10 }, (_, i) => { const end = -(9 + i) * WEEK; return { name: `Small change ${i + 1}`, size: "tiny", got: "", merged: end, pr: "", runs: [["lead", end - 46 - i * 4, end], ["designer", end - 46 - i * 4, end - 24 - i * 4], ["implementer", end - 24 - i * 4, end]] }; });
  DID[folder].toReversed().forEach((count, back) => {
    for (let i = 0; i < count; i++) {
      const n = tasks.length - (folder < "d" ? 0 : 10), [name, got] = own[n % own.length];
      const end = back ? -back * WEEK - 400 - i * 1130 + (folder < "d" ? 0 : 190) : -(folder < "d" ? [64, 1220, 1500, 2700, 2900, 4000] : [1310, 1440, 2800, 4100])[i];
      const plan = 9 + n * 5 % 9, build = 40 + n * 23 % 75, review = 44 + n * 17 % 62, from = end - plan - build - review;
      const again = n % 7 === 3 ? [["lead", from - 6, end - review - 4]] : [];
      tasks.push({ name: n < own.length ? name : `${name} ${1 + Math.floor(n / own.length)}`, got, merged: end, pr: String(40 - n), runs: [...again, ["lead", again.length ? end - review - 2 : from - 4, end], ["designer", from, from + plan], ["implementer", from + plan, end - review], ["code-reviewer", end - review, end - 5], ["qa", end - review, end - 2]] });
    }
  });
  return tasks;
}

export function tabsLogbook(root, firstFrame) {
  const start = Date.parse(firstFrame), books = Object.fromEntries(Object.entries(LIVE).map(([folder, tasks]) => [folder, [...tasks, ...past(folder)]]));
  let now = 0, answer = null;
  const at = minutes => new Date(start + Math.round(minutes * MIN)).toISOString();
  const table = (dir, name, rows) => {
    const columns = [...TABLES[name], ...{ tasks: ["chief"], runs: ["chief", "admitted", "spend_weighted"], gates: ["answered"] }[name] ?? []], file = join(dir, `${name}.tsv`);
    writeFileSync(`${file}.new`, `${[columns, ...rows.map(row => columns.map(column => row[column] ?? ""))].map(cells => cells.join("\t")).join("\n")}\n`);
    renameSync(`${file}.new`, file);
  };
  const write = folder => {
    const dir = join(root, folder), rows = Object.fromEntries(Object.keys(TABLES).map(name => [name, []]));
    for (const [i, { name, runs, pr, merged, got, asked, size = "small" }] of books[folder].entries()) {
      const id = `T${i + 1}`, seen = runs.filter(([role, from]) => from <= now && (asked === undefined || role !== "implementer" || answer !== null)), done = merged <= now, asks = asked !== undefined && (answer === null || now < PICKED);
      const last = seen.filter(([role]) => role !== "lead").at(-1)?.[0], state = done ? "merged" : asks ? "awaiting-you" : asked !== undefined ? "building" : last ? STEPS[last] : "framed";
      rows.tasks.push({ id, title: name, size, route: "design,build,code-review,qa", state, round: "0", priority: "P1", chief: "C1", pr: ["merged", "reviewing"].includes(state) ? pr : "", branch: ["merged", "reviewing"].includes(state) ? `sage/t${i + 1}` : "" });
      rows.decisions.push({ at: at(-9 * WEEK), task: id, decision: TASK_ADDED, why: "framed" });
      for (const [k, [role, from, to = Infinity]] of seen.entries()) rows.runs.push({ id: `R${100 + i * 10 + k}`, task: id, role, round: "0", status: to <= now ? "done" : "running", chief: "C1", started: at(from), admitted: at(from), ended: to <= now ? at(to) : "", model: "opus", spend_weighted: to <= now ? String(Math.round(SPEND[role] * 1e6)) : "" });
      if (done) { rows.decisions.push({ at: at(merged), task: id, decision: "state merged", why: "sample" }); writeFileSync(join(dir, USERS_FOLDER, `${id}.md`), `${got}\n`); }
      if (asked !== undefined) rows.gates.push({ id: "G1", task: id, question: QUESTION, options: `${YES}|${NO}`, recommendation: YES, default: "", at: at(asked), answer: asks ? "" : YES, answered: answer === null ? "" : JSON.stringify({ via: "board", at: at(answer), answer: YES }) });
    }
    rows.decisions.sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : 0);
    for (const [name, own] of Object.entries(rows)) table(dir, name, own);
    writeFileSync(join(dir, "live", "C1.json"), JSON.stringify({ at: at(now), sageMode: true, autopilot: true }));
  };
  for (const folder of Object.keys(books)) {
    const dir = join(root, folder);
    for (const name of ["live", "gates", USERS_FOLDER]) mkdirSync(join(dir, name), { recursive: true });
    writeFileSync(join(dir, "chiefs.tsv"), `id\tprovider\tnative\tat\nC1\tclaude\tsession-${folder}\t${at(-2880)}\n`);
    writeFileSync(join(dir, "chief-names.json"), JSON.stringify({ C1: CHIEF[folder] }));
    if (books[folder].some(task => task.asked !== undefined)) writeFileSync(join(dir, "gates", "G1.json"), JSON.stringify({ gate: "G1", task: "T1", at: at(-44), message: { kind: "question", title: QUESTION, blocks: [
      { t: "table", head: ["Answer", "Next", "Cost"], rows: [[YES, "Agents build one page with all costs.", "About 1 h of agent time."], [NO, "Each cost also gets its own list of people.", "About 3 h of agent time."]], pick: 1 },
    ] }, text: "QUESTION" }));
    write(folder);
  }
  writeFileSync(join(root, "projects.tsv"), `logbook\tat\thow\n${Object.keys(books).map(folder => `${folder}\t${at(-9 * WEEK)}\tinit\n`).join("")}`);
  return {
    to(minute, { answered = answer } = {}) { now = minute; answer = answered; for (const folder of Object.keys(books)) write(folder); },
  };
}
