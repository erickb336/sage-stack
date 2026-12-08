import { join } from "node:path";

const COLUMNS = ["id", "provider", "native", "at"];
export const CHIEF = /^C[1-9]\d*$/;
const NATIVE = /^[A-Za-z0-9_.:-]{1,256}$/;
const TABLE_MAX = 1024 * 1024;

export const chiefOnly = (cmd, [sub] = []) => ["unclaim", "pickup"].includes(cmd) || (cmd === "gate" && sub === "replace");

export function offerOf(task) {
  try {
    const offer = JSON.parse(task.offer || "null");
    return typeof offer?.id === "string" && CHIEF.test(offer.from) && CHIEF.test(offer.to) ? offer : undefined;
  } catch {
    return undefined;
  }
}

const providerOf = (label) => /\((\w+)\)$/.exec(label ?? "")?.[1] ?? "";
const named = (p) => (p ? `${p[0].toUpperCase()}${p.slice(1)}` : "");
function chiefWords(from, to, released) {
  const [a, b] = [providerOf(from), providerOf(to)], kind = b ? `${named(b)} ` : "";
  if (!from) return ["its owning chief", released === undefined ? `the ${kind}chief` : released ? `the ${kind}chief that gave it up` : `another ${kind}chief`];
  return a && b && a !== b ? [`the ${named(a)} chief`, `the ${named(b)} chief`] : [`its owning chief`, `another ${kind}chief`];
}
const and = (words) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words.join(""));
const roles = (runs) => (runs.length ? `${runs.length} ${runs.length === 1 ? "run ends" : "runs end"} as failed: ${and(runs.map((r) => `the ${r.role}`))}` : "No run ends as failed");
const runRefs = (runs, task = false) => (runs.length ? runs.map((r) => `${r.id} (${task ? `${r.task} ` : ""}${r.role})`).join(", ") : "none");

export const replaceQuestion = ({ from, to, task, pr, title, runs, label, released, moved, fresh, offered }) => {
  const back = !from && !!released && released === to, [was, now] = chiefWords(from && label(from), label(to), released ? back : undefined), what = `the task "${title}"${pr ? " and its pull request" : ""}`;
  const ask = from ? `Hand ${what} from ${was} to ${now}?` : back ? `Hand ${what} back to ${now}? It has no owning chief now.` : `Hand ${what} to ${now}? It has no owning chief${released ? ": the chief that owned it last gave it up" : moved ? `: it came in the move from the ${named(moved)} logbook` : ""}.`;
  const approve = [`${named(now)} owns the task.`, runs.length ? "Each of those runs ends as failed, and work that it did not report may be lost." : "", from ? `${named(was)} can no longer change it.` : "",
    `The branch keeps its name${pr ? ", and the pull request keeps its number" : ""}.`, fresh ? FRESH(now, "its latest commit") : "The reviews of its latest commit still count."].filter(Boolean).join(" ");
  const decline = offered ? `${was} keeps it, and the offer to ${now} ends` : `nothing changes, and ${from ? `${was} keeps it` : "the task stays with no owning chief"}`;
  const ref = [task, pr && `PR ${pr}`, `${from ? label(from) : "none"} → ${label(to)}`, released && `unclaimed by ${label(released)}`, !released && moved && `moved from the ${moved} logbook`, `runs ${runRefs(runs)}`, fresh && "fresh", offered && "offered"];
  return `${ask} ${roles(runs)}. Approve: ${approve} Decline: ${decline}. Ref: ${ref.filter(Boolean).join(" · ")}`;
};
const FRESH = (to, head) => `The reviews stay, and ${to} runs one fresh cycle of reviews on ${head} before it merges.`;
const taskRef = (t) => `${t.id}${t.pr ? ` (PR ${t.pr})` : ""}`;
export const batchQuestion = ({ from, to, tasks, runs, label, fresh }) => {
  const n = tasks.length, [was, now] = chiefWords(label(from), label(to));
  const approve = [`${named(now)} owns the ${n} tasks.`, runs.length ? "Each of those runs ends as failed, and work that it did not report may be lost." : "", `${named(was)} can no longer change them.`,
    "Each branch keeps its name, and each pull request keeps its number.", fresh ? FRESH(now, "each latest commit") : "The reviews of each latest commit still count."].filter(Boolean).join(" ");
  const failed = runs.length ? `${runs.length} ${runs.length === 1 ? "run ends" : "runs end"} as failed` : "No run ends as failed";
  return `Hand ${n} tasks from ${was} to ${now}? ${failed}. Approve: ${approve} Decline: nothing changes, and ${was} keeps the ${n} tasks. Ref: ${tasks.map(taskRef).join(", ")} · ${label(from)} → ${label(to)} · runs ${runRefs(runs, true)}${fresh ? " · fresh" : ""}`;
};
export const TAKEOVER_OPTIONS = "approve|decline";
const ID = (c) => `(?<${c}>C[1-9]\\d*)(?: \\((?<${c}P>\\S+)\\))?`, RUNS = "(?<runs>none|R[1-9]\\d* \\([^)]*\\)(?:, R[1-9]\\d* \\([^)]*\\))*)";
const OLD_FRESH = (to, head) => `The verdicts stay, and ${to} runs one fresh cycle on ${head} before it merges.`, OLD_OFFER_ENDS = (to) => `the offer to ${to} ends`;
const HAND = new RegExp(`^Hand (?<task>T[1-9]\\d*)(?: and PR [1-9]\\d*)? (?:from ${ID("from")} to ${ID("to")}\\?|to ${ID("to2")}\\? T[1-9]\\d* has no owning chief(?:: (?:${ID("rel")} (?:unclaimed|released) it last|it came in the move from the (?<moved>\\S+) logbook))?\\.) Runs that end as failed: ${RUNS}\\. Approve: (?<approve>.*?) Decline: (?<decline>[^.]*)\\. `);
const REPLACE = new RegExp(`^Replace chief ${ID("from")} of (?<task>T[1-9]\\d*) with ${ID("to")}\\? Runs that end as failed: ${RUNS}\\. Replace: `);
const REF = "T[1-9]\\d*(?: \\(PR [1-9]\\d*\\))?", BATCH_RUN = "R[1-9]\\d* \\([^)]*\\)", BATCH_RUNS = `(?<runs>${BATCH_RUN}(?:, ${BATCH_RUN})*)`;
const BATCH = new RegExp(`^Hand (?<n>[1-9]\\d*) tasks from ${ID("from")} to ${ID("to")}\\? Runs that end as failed: (?:none|[1-9]\\d*)\\. Approve: (?<approve>.*?) Decline: (?<decline>[^.]*)\\. Ref: (?<list>${REF}(?:, ${REF})*)(?: · runs ${BATCH_RUNS})?`);
const ONE_REF = new RegExp(` Ref: (?<task>T[1-9]\\d*)(?: · PR [1-9]\\d*)? · (?:none|${ID("from")}) → ${ID("to")}(?: · unclaimed by ${ID("rel")}| · moved from the (?<moved>\\S+) logbook)? · runs ${RUNS}(?<fresh> · fresh)?(?<offered> · offered)?(?: → \\S+)?$`);
const BATCH_REF = new RegExp(`^Hand (?<n>[1-9]\\d*) tasks .* Ref: (?<list>${REF}(?:, ${REF})*) · ${ID("from")} → ${ID("to")} · runs (?:none|${BATCH_RUNS})(?<fresh> · fresh)?(?: → \\S+)?$`);
export function replaceOf(gate) {
  const question = String(gate.question ?? ""), batch = (BATCH_REF.exec(question) ?? BATCH.exec(question))?.groups;
  const { from = "", fromP, to, toP, to2, to2P, relP, moved, runs, approve, decline, task, list, fresh, offered } = batch ?? (ONE_REF.exec(question) ?? HAND.exec(question) ?? REPLACE.exec(question))?.groups ?? {};
  const chief = to ?? to2, tasks = list ? list.split(", ").map((t) => t.split(" ")[0]) : [task];
  if (!chief || (batch && Number(batch.n) !== tasks.length)) return undefined;
  return { from, to: chief, tasks, fromProvider: fromP ?? relP ?? moved, toProvider: toP ?? to2P, runs: !runs || runs === "none" ? [] : runs.split(", ").map((r) => r.split(" ")[0]),
    fresh: fresh !== undefined ? true : !!approve?.endsWith(OLD_FRESH(chief, batch ? "each head" : "its head")),
    offered: offered !== undefined ? true : !batch && !!from && decline === `${from} stays the owning chief, and ${OLD_OFFER_ENDS(chief)}` };
}
export const crossed = (p) => (p.fromProvider || p.from ? p.fromProvider !== p.toProvider || !p.toProvider : false);

export const chiefsWhole = (cols, lines, rows) => cols.join("\t") === COLUMNS.join("\t") && lines.every((line) => line.split("\t").length === COLUMNS.length)
  && rows.every((r) => CHIEF.test(r.id) && r.provider && NATIVE.test(r.native))
  && new Set(rows.map((r) => r.id)).size === rows.length && new Set(rows.map((r) => `${r.provider}\t${r.native}`)).size === rows.length;

export function createChiefs({ now, provider, readRegular, refuse, rowsOf, sheetText, swap }) {
  function chiefs(dir) {
    const file = join(dir, "chiefs.tsv");
    const damaged = () => refuse(`${file} is damaged, so sage cannot tell which chief owns a task. Nothing changed. Ask the user to fix it, or update the sage plugin if a newer sage wrote it.`);
    let text;
    try {
      text = readRegular(file, { link: false, max: TABLE_MAX });
    } catch {
      damaged();
    }
    if (text === undefined) return [];
    const { cols, lines } = sheetText(text), rows = rowsOf({ cols, lines });
    if (!chiefsWhole(cols, lines, rows)) damaged();
    return rows;
  }
  const rowOf = (dir, native) => chiefs(dir).find((r) => r.provider === provider && r.native === native);
  function chiefRow(dir, native, chief, from) {
    if (!provider || !NATIVE.test(native ?? "")) refuse("sage has no session identity for this chief, so it cannot name the chief of this write. Nothing changed.");
    const rows = chiefs(dir), found = rowOf(dir, native);
    if (found) return found;
    const old = chief === undefined ? undefined : rows.find((r) => r.id === chief && r.provider === provider && r.native === from);
    if (chief !== undefined && !old) return undefined;
    const row = old ? { ...old, native } : { id: `C${Math.max(0, ...rows.map((r) => Number(r.id.slice(1)))) + 1}`, provider, native, at: now() };
    swap(join(dir, "chiefs.tsv"), `${[COLUMNS, ...(old ? rows.map((r) => (r === old ? row : r)) : [...rows, row]).map((r) => COLUMNS.map((c) => r[c]))].map((cells) => cells.join("\t")).join("\n")}\n`);
    return row;
  }
  return { chiefs, chiefRow, rowOf };
}
