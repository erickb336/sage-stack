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
import { ROLE_PRINCIPLES } from "../plugins/sage/core/roles.mjs";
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
  ["a principle whose role did not run", { guide: "principle-exhaust-the-design-space", starts: { designer: ["exhaust-the-design-space"] } }, "rare", "Only a designer gets it, and none worked in this time."],
  ["a guide that only the chief opens", { guide: "arena" }, "uncounted", "Only the chief opens it."],
  ["a principle that only the chief gets", { guide: "principle-attack-the-premise", starts: { "chief-of-staff": ["attack-the-premise"] } }, "uncounted", "Only the chief gets it."],
  ["a skill that agents start with", { guide: "report" }, "uncounted", "Agents start with it."],
  ["no use, and no reason", { guide: "fragile-patterns" }, "unknown", "sage does not know why."],
  ["a guide that came 5 days ago", { guide: { name: "fragile-patterns", since: ago(5) } }, "new", "New since 2026-12-22. 10 agents ended after it. It is too early to say that it has no use."],
  ["a guide with fewer than 30 agents after it", { guide: { name: "fragile-patterns", since: ago(14.6) } }, "new", "New since 2026-12-12. 29 agents ended after it. It is too early to say that it has no use."],
  ["an older guide with 30 agents after it", { guide: { name: "fragile-patterns", since: ago(15) } }, "unknown", "sage does not know why."],
  ["29 counted agents", { guide: "fragile-patterns", agents: 29 }, "early", "It is too early to say that it has no use."],
  ["a logbook that the board cannot read in part", { guide: "fragile-patterns", complete: false }, "early", "It is too early to say that it has no use."],
  ["a guide that only Codex agents open", { guide: { name: "roles", notCounted: "Only Codex agents open it." } }, "uncounted", "Only Codex agents open it."],
];
for (const [name, { guide, agents = 60, ...more }, state, words] of ROWS) test(`the rule for ${name}`, () => {
  const all = runs(agents, 30), found = use([guide], all, all.map(run => line(run.id)), more), [item] = found.guides, [head, text] = guideNote(item, day);
  assert.deepEqual([item.state, text], [state, words]);
  assert.equal(head.startsWith("Not in use"), ["norole", "rare", "unknown"].includes(state));
  assert.equal(unusedIn(found.guides).length, head.startsWith("Not in use") ? 1 : 0, "the number and the words come from the same rule");
});

test("no agent, no record and a short record each say so, and none says that a guide is not in use", () => {
  const all = runs(8, 3), none = use(["proof-check"], [], []), before = use(["proof-check"], all, []), codex = use(["proof-check"], all.map(run => ({ ...run, codex: true })), []), old = use(["proof-check"], all.map(run => ({ ...run, ended: ago(40) })), []);
  assert.equal(noGuideUse(none, day)[0], "No agent ran here yet.");
  assert.equal(noGuideUse(old, day)[0], "No agent ran here in 30 days.");
  assert.deepEqual([noGuideUse(before, day)[0], noGuideUse(codex, day)[1]], ["No record yet.", "8 Codex agents ended here in 30 days. sage counts only Claude agents now. You can read each text now."]);
  const short = use(["proof-check", "arena"], all, all.map((run, i) => line(run.id, { opened: i ? [] : [["proof-check", "x"]] })));
  assert.equal(noGuideUse(short, day), null);
  assert.deepEqual(guideTotal(short, day), [1, "guides have a use since 2026-12-24. It is too early to say that a guide is not in use: that needs 30 counted agents."]);
  assert.equal(guideScope(short, day), "Since 2026-12-24 · 8 of 8 agents counted. The chief's openings are not counted yet. The real numbers can be higher.");
});

test("a record of only some agents says how many, and which have none", () => {
  const all = runs(94, 29).map((run, i) => ({ ...run, codex: i % 3 === 1 })), lines = all.filter(run => !run.codex).slice(2).map(run => line(run.id));
  assert.match(guideScope(use(["report"], all, [...lines, line(all.at(-1).id, { read: false })]), day), /60 of 94 agents counted\. No record: 31 Codex agents and 3 more\./);
});

test("a request names the guide, its file and its use, and asks for the change before a merge", () => {
  const all = runs(60, 30), found = use(["readme-guide", "proof-check", "report"], all, all.map((run, i) => line(run.id, { opened: i < 4 ? [["proof-check", "x"]] : [] })));
  const [rare, used, start] = found.guides.map(guide => ({ ...guide, title: "A title", file: `core/references/${guide.name}.md` }));
  assert.equal(guideRequest("remove", rare, found, day), "Remove the guide “A title” (readme-guide, the file core/references/readme-guide.md of the plugin) from sage. No agent started with it or opened it since 2026-11-27. Only a README task needs it. Before you remove it, find each text that names it. Show me what changes before you merge.");
  assert.match(guideRequest("update", used, found, day), /^Update .* 4 agents started with it or opened it since .* Show me the old and the new text side by side before you merge\.$/);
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
