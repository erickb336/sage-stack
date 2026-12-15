import test from "node:test";
import assert from "node:assert/strict";
import { buildBoardModel } from "../packages/sage-core/board-model.mjs";
import { renderBoardText } from "../packages/sage-core/board-render.mjs";
import { NOW, releasesSource, releasesTables } from "./fixtures/board-releases.mjs";

const model = (tables = releasesTables()) => buildBoardModel([releasesSource(tables)], { now: NOW });
const partOf = (text, label) => text.split(new RegExp(`### (?:🔴 )?${label}\\n`))[1].split(/\n\n(?:### |More: |Quiet: |Archived: |Incomplete source: |Setting ignored: |Logbook note: )/)[0];

test("T996, T1217: a release name from the logbook is plain text on one line, with no HTML and no code fence", () => {
  const tables = releasesTables(), hostile = "<script>alert(1)</script>\n```\n# x", goal = '<img src=x onerror="alert(2)">';
  tables.releases[1] = { ...tables.releases[1], name: hostile, goal };
  for (const row of [...tables.tasks, ...tables.milestones]) if (row.release === "1.0") row.release = hostile;
  const text = renderBoardText(model(tables));
  assert.ok(partOf(text, "Milestones").startsWith("- ◎ Release ‹script›alert(1)‹/script› ``` # x: 1 of 10 tasks done.\n"), text);
  assert.ok(!text.includes("<") && !text.includes("onerror") && !text.includes("\n```"), text);
});

test("F-T996-2, T1217: a dropped milestone with tasks still in it, in a done release, keeps its line under Milestones, with its next step", () => {
  const tables = releasesTables();
  tables.tasks.push({ ...tables.tasks[0], id: "T950", title: "Old plan pilot", state: "framed", release: "", milestone: "M4" });
  tables.gates.push({ id: "G4", task: "T950", question: "Approve milestone M4? No task builds before you approve. Name: Old plan", options: "approve|change|drop", recommendation: "approve", default: "", answer: "drop", at: tables.gates[0].at });
  tables.milestones.push({ id: "M4", name: "Old plan", goal: "Sample goal.", pilot: "T950", gate: "G4", at: tables.milestones[0].at, release: "0.9" });
  const data = model(tables), text = renderBoardText(data);
  assert.equal(data.releases[0].releases[0].word, "done", "0.9 holds a done task and a stopped milestone: done");
  assert.ok(!text.includes("Release 0.9"), "a done release has no line");
  assert.ok(partOf(text, "Milestones").includes("\n- ◫ Old plan: you dropped it. 1 task is still in it. Ask the chief to take the task out of the milestone."), text);
  tables.tasks = tables.tasks.filter(task => task.id !== "T950");
  assert.ok(!renderBoardText(model(tables)).includes("Old plan"));
});



test("F-T996-42: the releases still show when an old logbook of the project is damaged", () => {
  const live = releasesSource(), old = releasesSource({ milestones: [], releases: [], gates: [], decisions: [] }, "codex");
  Object.assign(old.projects[0], { key: "codex/sage-old111", name: "sage-old111", checkout: null, displayName: null, old: { provider: "codex", of: live.projects[0].key }, diagnostics: ["tasks: line 2 has 2 cells, and its header has 12"] });
  const data = buildBoardModel([live, old], { now: NOW });
  assert.ok(data.milestoneNeeds.some(need => need.kind === "logbook"), "Needs you still says that the old logbook cannot be read");
  assert.ok(renderBoardText(data).includes("\n- ◎ Release 1.0: "), "the release shows");
});

test("F-T996-41: a damaged tasks or gates table makes no milestone advice that guesses: Needs you names the table and asks for a repair", () => {
  for (const [table, header] of [["tasks", 18], ["gates", 8]]) {
    const tables = releasesTables(), source = releasesSource(tables);
    delete tables[table];
    source.projects[0].diagnostics.push(`${table}: line 2 has 2 cells, and its header has ${header}`);
    const data = buildBoardModel([source], { now: NOW }), text = renderBoardText(data);
    const m5 = data.milestoneNeeds.find(need => need.milestone === "M5");
    assert.ok(m5 && m5.text.includes(`${table}.tsv`) && m5.text.endsWith("Ask the chief to repair the logbook."), JSON.stringify(m5));
  }
});

test("F-T996-12, F-T996-15, F-T996-16: owner text names a milestone by its level, never by its raw id", () => {
  const data = model(), text = renderBoardText(data);
  const stuck = releasesTables();
  stuck.tasks.find(task => task.id === "T1010").state = "abandoned";
  for (const view of [text, renderBoardText(model(stuck))]) for (const old of ["Milestone M6", "of M6", "M6 breakdown", "M6 Faster reviews"]) assert.ok(!view.includes(old), old);
});
