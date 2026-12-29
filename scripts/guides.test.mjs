import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { firstSeen } from "../plugins/sage/board/access.mjs";
import { guideText, pluginGuides, startText } from "../plugins/sage/board/guides.mjs";
import { DAY } from "../plugins/sage/core/board-page.mjs";
import { REASONS, guideFiles, guideUse } from "../plugins/sage/core/guides.mjs";
import { ROLES, ROLE_PRINCIPLES } from "../plugins/sage/core/roles.mjs";
import { roleMessage } from "../plugins/sage-codex/skills/sage/role.mjs";
import { guideNote, guideRequest, guideScope, guideTotal, noGuideUse, unusedIn } from "../plugins/sage/core/state-words.mjs";

const NOW = Date.parse("2026-12-27T12:00:00Z"), day = at => at.slice(0, 10), ago = days => NOW - days * DAY;
const WEEKS = Array.from({ length: 8 }, (_, i) => Date.parse("2026-12-21T00:00:00Z") - (7 - i) * 7 * DAY);
const PLUGIN = provider => fileURLToPath(new URL(`../plugins/${provider}`, import.meta.url));
const line = (run, more = {}) => JSON.stringify({ run, at: "2026-12-27T00:00:00Z", read: true, starts: [], opened: [], ...more });
const runs = (count, days, more = {}) => Array.from({ length: count }, (_, i) => ({ id: `R${i + 1}`, role: "implementer", task: `a/T${i % 9}`, ended: ago((i + 0.5) / count * days), codex: false, ...more }));
const use = (guides, runs, lines, more = {}) => guideUse({ guides: guides.map(guide => ({ kind: "Other guides", ...typeof guide === "string" ? { name: guide } : guide })), books: [{ runs, record: lines.join("\n") }], now: NOW, weeks: WEEKS, ...more });

test("the numbers equal a second count on a record of 2,000 agents with double lines, broken lines, odd names and guides that are gone", () => {
  let seed = 7;
  const next = most => (seed = seed * 48271 % 2147483647) % most, names = ["working-rules", "proof-check", "principle-prove-it-works", "report", "arena"], odd = ["../../etc/passwd", "__proto__", "constructor", "gone-guide", "", "Working-Rules"];
  const all = runs(2000, 60, {}).map((run, i) => ({ ...run, codex: i % 5 === 0 })), lines = [], pick = list => list.filter(() => next(3) === 0);
  for (const run of all.filter(run => !run.codex).reverse()) {
    if (next(10) === 0) lines.push(line(run.id, { starts: names, opened: names.map(name => [name, "x"]) }));
    if (next(12) === 0) lines.push("{\"run\":", "null", "7", "{}", "[]", line(run.id, { starts: "all" }));
    lines.push(line(run.id, { read: next(20) > 0, starts: [...pick(names), ...pick(odd)], opened: [...pick(names), ...pick(names), ...pick(odd)].map(name => [name, "2026-13-99"]) }));
  }
  lines.push(line("R99999", { starts: names }), line("__proto__", { starts: names }));
  const counted = use(names, all, lines);

  const recent = all.filter(run => run.ended >= NOW - 30 * DAY).map(run => ({ ...run, last: lines.filter(text => text.startsWith(`{"run":"${run.id}",`) && !text.includes("\"all\"")).map(text => JSON.parse(text)).at(-1) })), readable = recent.filter(run => run.last?.read);
  assert.deepEqual([counted.agents, counted.counted, counted.codex], [recent.length, readable.length, recent.filter(run => run.codex).length]);
  for (const guide of counted.guides) {
    const started = readable.filter(run => run.last.starts.includes(guide.name)), opened = readable.filter(run => run.last.opened.some(([name]) => name === guide.name)), either = [...new Set([...started, ...opened])];
    assert.deepEqual([guide.started, guide.opened, guide.used, guide.taskCount], [started.length, opened.length, either.length, new Set(either.map(run => run.task)).size], guide.name);
    assert.equal(guide.weeks.at(-1), either.filter(run => run.ended >= WEEKS.at(-1)).length, guide.name);
    assert.equal(guide.state, "used");
  }
  assert.equal(counted.guides.length, names.length, "a name that is not in the list makes no guide");
});

const ROWS = [
  ["a principle that no role gets", { guide: "principle-nobody-gets-it" }, "norole", "No role gets it now."],
  ["a guide for rare work", { guide: "readme-guide" }, "rare", "Only a README task needs it."],
  ["a principle whose role did not run", { guide: "principle-exhaust-the-design-space", starts: { designer: ["exhaust-the-design-space"] } }, "rare", "Only a designer gets it, and none ended in this time."],
  ...["arena", "commands", "cycles-and-merges", "merge-check-and-config"].map(guide => [`${guide}, a guide that only the chief opens`, { guide }, "uncounted", "Only the chief opens it."]),
  ["a principle that only the chief gets", { guide: "principle-attack-the-premise", starts: { "chief-of-staff": ["attack-the-premise"] } }, "uncounted", "Only the chief gets it."],
  ["a skill that agents start with", { guide: "report" }, "uncounted", "Agents start with it."],
  ["no use, and no reason", { guide: "fragile-patterns" }, "unknown", "The board does not know why."],
  ["a guide that came 5 days ago", { guide: { name: "fragile-patterns", since: ago(5) } }, "new", "New since 2026-12-22. 10 agents ended after it. It is too early to say that it has no use."],
  ["a guide with fewer than 30 agents after it", { guide: { name: "fragile-patterns", since: ago(14.6) } }, "new", "New since 2026-12-12. 29 agents ended after it. It is too early to say that it has no use."],
  ["an older guide with 30 agents after it", { guide: { name: "fragile-patterns", since: ago(15) } }, "unknown", "The board does not know why."],
  ["29 counted agents", { guide: "fragile-patterns", agents: 29 }, "early", "It is too early to say that it has no use."],
  ["a logbook that the board cannot read in part", { guide: "fragile-patterns", complete: false }, "early", "It is too early to say that it has no use."],
  ["a guide that only Codex agents open", { guide: { name: "roles", notCounted: "Only Codex agents open it." } }, "uncounted", "Only Codex agents open it."],
];
for (const [name, { guide, agents = 60, ...more }, state, words] of ROWS) test(`the rule for ${name}`, () => {
  const all = runs(agents, 30), found = use([guide], all, all.map(run => line(run.id)), more), [item] = found.guides, [head, text] = guideNote(item, day);
  assert.deepEqual([item.state, text], [state, words]);
  assert.equal(head.startsWith("Not used"), ["norole", "rare", "unknown"].includes(state));
  assert.equal(unusedIn(found.guides).length, head.startsWith("Not used") ? 1 : 0, "the number and the words come from the same rule");
});

test("no agent, no record and a short record each say so, and none says that a guide is not in use", () => {
  const all = runs(8, 3), none = use(["proof-check"], [], []), before = use(["proof-check"], all, []), codex = use(["proof-check"], all.map(run => ({ ...run, codex: true })), []), old = use(["proof-check"], all.map(run => ({ ...run, ended: ago(40) })), []);
  assert.equal(noGuideUse(none, day)[0], "No agent ran here yet.");
  assert.equal(noGuideUse(old, day)[0], "No agent ran here in 30 days.");
  assert.deepEqual([noGuideUse(before, day)[0], noGuideUse(codex, day)[1]], ["No record yet.", "8 Codex agents ended here in 30 days. sage counts only Claude agents now. You can read each text now."]);
  const short = use(["proof-check", "arena"], all, all.map((run, i) => line(run.id, { opened: i ? [] : [["proof-check", "x"]] })));
  assert.equal(noGuideUse(short, day), null);
  assert.deepEqual(guideTotal(short, day), [1, "guides have a use since 2026-12-24. It is too early to say that a guide is not in use: that needs 30 counted agents."]);
  assert.equal(guideScope(short, day), "Counted since 2026-12-24. The real numbers can be higher.");
});

test("a record of only some agents says how many, and which have none", () => {
  const all = runs(94, 29).map((run, i) => ({ ...run, codex: i % 3 === 1 })), lines = all.filter(run => !run.codex).slice(2).map(run => line(run.id));
  assert.match(guideScope(use(["report"], all, [...lines, line(all.at(-1).id, { read: false })]), day), /^Counted since .+\. No record: 31 Codex agents and 3 more\. The real numbers/);
});

const mixed = (seen, unseen, role, more = {}) => [[...runs(seen, 30), ...runs(unseen, 29, { role, ...more }).map(run => ({ ...run, id: `U${run.id}` }))], runs(seen, 30).map(run => line(run.id))];

test("a role that worked but has no record makes no claim that its principle is not in use", () => {
  const starts = { designer: ["sample", "chief-too"], "arena-judge": ["sample"], "chief-of-staff": ["chief-too"] }, names = ["principle-sample", "principle-chief-too"];
  const says = ([all, lines], more) => { const found = use(names, all, lines, { starts, ...more }); return [unusedIn(found.guides).length, ...found.guides.map(guide => guideNote(guide, day).join(": "))]; };
  const none = "Not counted yet: A designer gets it at the start, and sage has no record of that.", chief = who => `Not counted yet: ${who} gets it at the start, and sage has no record of that.`;
  assert.deepEqual(says(mixed(40, 5, "designer", { codex: true })), [0, none, chief("A designer or the chief")]);
  const [all, lines] = mixed(40, 5, "designer");
  assert.deepEqual(says([all, [...lines, ...all.slice(40).map(run => line(run.id, { read: false }))]]), [0, none, chief("A designer or the chief")]);
  assert.deepEqual(says(mixed(8, 5, "designer")), [0, none, chief("A designer or the chief")], "also before 30 agents are counted");
  assert.deepEqual(says(mixed(40, 5, "qa")), [1, "Not used: Only a designer or a judge gets it, and none ended in this time.", chief("The chief")]);
});

test("with agents that have no record, each number and each \"no agent\" speaks of the counted agents and names the others", () => {
  const [all, lines] = mixed(47, 22, "qa"), some = all.map((run, i) => ({ ...run, codex: i >= 52 })), item = { title: "A title", file: "x.md" };
  const found = use(["readme-guide", "working-rules", { name: "proof-check", since: ago(5) }], some, [line("R1", { opened: [["working-rules", "x"]] }), ...lines.slice(1)]), [rare, used, fresh] = found.guides.map(guide => ({ ...guide, ...item }));
  const scope = "Only 47 of 69 agents are counted: 17 Codex agents and 5 more have no record.";
  assert.equal(guideRequest("remove", rare, found, day), `Remove the guide “A title” (readme-guide, the file x.md of the plugin) from sage. No counted agent started with it or opened it since 2026-11-27. ${scope} Only a README task needs it. Before you remove it, find each text that names it. Show me what changes before you merge.`);
  for (const act of ["remove", "update"]) assert.ok(guideRequest(act, used, found, day).includes(` 1 counted agent started with it or opened it since 2026-11-27. ${scope} `), act);
  assert.match(guideTotal(found, day)[1], /no role gets them, or no counted agent opened them since/);
  assert.match(guideNote(fresh, day)[1], /^New since 2026-12-22\. 8 of 12 agents that ended after it are counted\. It is too early/);
  const part = { ...found, agents: 47, codex: 0, complete: false };
  assert.match(guideRequest("remove", rare, part, day), /No counted agent started with it or opened it since 2026-11-27\. The board cannot read a part of the record\. Only a README/);
  assert.equal(noGuideUse({ ...part, agents: 0, counted: 0, ran: false }, day)[0], "The board cannot read a part of the record.");
});

test("an old guide with few counted agents says how many of all the agents after it are counted", () => {
  const old = runs(50, 40).map(run => ({ ...run, id: `O${run.id}`, ended: run.ended - 10 * DAY })), all = runs(8, 9);
  const [item] = use([{ name: "proof-check", since: ago(60) }], [...all, ...old], all.map(run => line(run.id))).guides;
  assert.match(guideNote(item, day)[1], /^New since 2026-10-28\. 8 of 58 agents that ended after it are counted\./);
});

test("a request names the guide, its file and its use, and asks for the change before a merge", () => {
  const all = runs(60, 30), found = use(["readme-guide", "proof-check", "report"], all, all.map((run, i) => line(run.id, { opened: i < 4 ? [["proof-check", "x"]] : [] })));
  const [rare, used, start] = found.guides.map(guide => ({ ...guide, title: "A title", file: `core/references/${guide.name}.md` }));
  assert.equal(guideRequest("remove", rare, found, day), "Remove the guide “A title” (readme-guide, the file core/references/readme-guide.md of the plugin) from sage. No agent started with it or opened it since 2026-11-27. Only a README task needs it. Before you remove it, find each text that names it. Show me what changes before you merge.");
  assert.equal(guideRequest("update", used, found, day), "Update the guide “A title” (proof-check, the file core/references/proof-check.md of the plugin) of sage.\nWhat I want to change: …\nIf I name no change, propose a clearer text. 4 agents started with it or opened it since 2026-11-27. Show me the old and the new text side by side before you merge.");
  assert.match(guideRequest("update", rare, found, day), /What I want to change: …\n.* No agent started with it .* Only a README task needs it\. Show me/);
  for (const guide of [start, rare]) assert.doesNotMatch(guideRequest("update", guide, found, day), /Find out why/, "F-T1679-44");
  assert.match(guideRequest("remove", start, found, day), /Its use is not counted yet\. Agents start with it\./);
  assert.match(guideRequest("remove", rare, use(["report"], [], []), day), /sage has no record of its use yet\./);
});

test("both plugins give a list with a title and a text for each guide, and each reason names a guide of sage", () => {
  const claude = guideFiles(PLUGIN("sage"));
  assert.deepEqual(Object.keys(REASONS).filter(name => ![...claude.values()].includes(name)), []);
  for (const provider of ["sage", "sage-codex"]) {
    const plugin = pluginGuides(PLUGIN(provider), () => ({}));
    assert.equal(plugin.list.length, guideFiles(PLUGIN(provider)).size);
    for (const guide of plugin.list) { const { title, about, text } = guideText(plugin, guide); assert.ok(title && about && text.trim(), guide.name); assert.doesNotMatch(title, /^principle-/); assert.ok(!text.startsWith("---"), guide.name); }
    for (const role of Object.keys(ROLE_PRINCIPLES)) assert.ok(startText(plugin, role).length > 1000, `${provider} ${role}`);
  }
  assert.deepEqual(pluginGuides(PLUGIN("sage-codex"), () => ({})).list.filter(guide => guide.notCounted).map(guide => guide.name).includes("roles"), true);
  assert.deepEqual([pluginGuides(null), pluginGuides(fileURLToPath(new URL("../packages", import.meta.url)))], [null, null], "a copy with no plugin folder has no list");
});

for (const role of Object.keys(ROLE_PRINCIPLES)) test(`the start text of ${role} on a Claude board is the file that Claude Code gives it, then its principles`, () => {
  const plugin = pluginGuides(PLUGIN("sage"), () => ({})), file = readFileSync(join(plugin.root, "agents", `${role}.md`), "utf8"), own = file.slice(file.indexOf("\n---\n") + 5).trim(), text = startText(plugin, role).trim();
  assert.ok(own && text.startsWith(own), "the whole text of the agent's file comes first, without its front matter");
  for (const name of ROLE_PRINCIPLES[role]) assert.ok(text.indexOf(guideText(plugin, plugin.list.find(guide => guide.name === `principle-${name}`)).text.trim()) >= own.length, name);
});

for (const role of ROLES) test(`the start text of ${role} on a Codex board has each paragraph of its real start message, in order, up to the report parts`, () => {
  const plugin = pluginGuides(PLUGIN("sage-codex"), () => ({})), text = startText(plugin, role), message = roleMessage(role), end = message.search(/^# The (sage|review) report/m);
  assert.ok(end > 0, "the report parts come last");
  assert.ok(!text.includes(plugin.root) && !text.includes(process.execPath), "no path of this computer");
  const plain = words => words.replaceAll(process.execPath, "<node>").replaceAll(join(plugin.root, "skills/sage/role.mjs"), "<role.mjs>").replaceAll(join(plugin.root, "skills/sage/ci-wait.mjs"), "<ci-wait.mjs>")
    .replaceAll(`${plugin.root}/`, "").replace(/\]\([^)]*\)/g, "]").replace(/^#+ /gm, "# ");
  const shown = plain(text);
  let at = 0;
  for (const part of plain(message.slice(0, end)).split(/\n{2,}/).filter(part => part.trim() && !/^(# )?The principles of your role/.test(part))) {
    const found = shown.indexOf(part.trim(), at);
    assert.ok(found >= 0, `not in the board's text, or not in its place: ${part.slice(0, 120)}`);
    at = found + part.trim().length;
  }
});

test("a guide is new only from the second list on, and a guide whose file is gone keeps its row", t => {
  const dir = tempDir("sage-guide-list-", t), root = join(dir, "plugin"), state = join(dir, "state");
  cpSync(PLUGIN("sage"), root, { recursive: true });
  const list = at => pluginGuides(root, (provider, names) => firstSeen(state, provider, names, at));
  assert.ok(list("2026-12-01T00:00:00.000Z").list.every(guide => guide.since === null));
  mkdirSync(join(root, "skills/sample-guide"));
  writeFileSync(join(root, "skills/sample-guide/SKILL.md"), "---\nname: sample-guide\ndescription: \"A sample. Apply when you test.\"\n---\n\n# A sample\n\nText.\n");
  assert.deepEqual(list("2026-12-20T00:00:00.000Z").list.filter(guide => guide.since !== null).map(guide => [guide.name, guide.since]), [["sample-guide", Date.parse("2026-12-20T00:00:00.000Z")]]);
  const plugin = list("2026-12-25T00:00:00.000Z"), guide = plugin.list.find(item => item.name === "sample-guide");
  assert.equal(guide.since, Date.parse("2026-12-20T00:00:00.000Z"), "a later start keeps the first date");
  assert.deepEqual(guideText(plugin, guide), { title: "A sample", about: "Apply when you test.", text: "\n# A sample\n\nText.\n" });
  rmSync(join(root, guide.file));
  assert.deepEqual(guideText(plugin, guide), { title: "Sample guide", about: null, text: null });
  assert.equal(JSON.parse(readFileSync(join(state, "guides-seen.json"), "utf8")).claude["sample-guide"], "2026-12-20T00:00:00.000Z");
});

test("F-T1679-42, F-T1679-47: a damaged list of dates makes no guide new, and gives no date that is not a date", t => {
  const dir = tempDir("sage-guide-dates-", t), names = ["alpha", "beta"], at = "2026-12-20T00:00:00.000Z", kept = "2026-12-01T00:00:00.000Z", seen = text => { writeFileSync(join(dir, "guides-seen.json"), text); return firstSeen(dir, "claude", names, at); };
  for (const damaged of ["7", "[]", '{"claude":7}', '{"claude":[]}', '{"claude":"x"}']) assert.deepEqual(seen(damaged), { alpha: null, beta: null }, damaged);
  assert.deepEqual(seen(JSON.stringify({ claude: { alpha: "2026-99-99", beta: kept } })), { alpha: null, beta: kept });
  assert.deepEqual(seen(JSON.stringify({ claude: { beta: kept } })), { alpha: at, beta: kept }, "a guide that is not in a good list is new");
});
