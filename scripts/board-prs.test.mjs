import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { buildBoardModel } from "../packages/sage-core/board-model.mjs";
import { boardOverview } from "../packages/sage-core/board-overview.mjs";
import { readBoardSources } from "../packages/sage-core/board-reader.mjs";
import { landingRule } from "../packages/sage-core/board-view.mjs";
import { writePrLogbook } from "./fixtures/board-pr-checkout.mjs";
import { editTable } from "./fixtures/logbook-edit.mjs";

const NOW = "2026-11-13T12:00:00.000Z";
const KEY = id => `shared/sample-app-abc123/${id}`;
const REPOSITORY = "https://github.com/sample-owner/sample-app";

function rows(t, change = null) {
  const dir = tempDir("sage-board-prs-"), before = process.env.SAGE_WORKTREES;
  process.env.SAGE_WORKTREES = join(dir, "worktrees");
  t.after(() => { if (before === undefined) delete process.env.SAGE_WORKTREES; else process.env.SAGE_WORKTREES = before; rmSync(dir, { recursive: true, force: true }); });
  const logbook = writePrLogbook(dir, NOW);
  change?.(logbook, join(dir, "logbooks"));
  const sources = [{ id: "shared", path: join(dir, "logbooks"), label: "Shared" }];
  const { tasks } = boardOverview(buildBoardModel(readBoardSources(sources, { now: Date.parse(NOW) }), { now: NOW, landing: landingRule(sources) }));
  return id => tasks.find(task => task.id === id);
}

const pick = task => ({ act: task.act.case, prUrl: task.prUrl, ci: task.ci, cycles: task.cycles, repairs: task.repairs.map(repair => repair.text) });

test("T1063: each row with a PR carries its GitHub link, clean cycles, CI state from the ledger, if it is ready to merge, and what the chief repairs", t => {
  const row = rows(t);
  assert.deepEqual(pick(row("T5")), { act: "merges", prUrl: `${REPOSITORY}/pull/14`, ci: "pass", cycles: { required: 1, clean: 1, reviews: true }, repairs: [] }, "verified, the merge check passes and autopilot is on: it merges by itself");
  assert.deepEqual(pick(row("T3")), { act: "works", prUrl: `${REPOSITORY}/pull/12`, ci: "pass", cycles: { required: 1, clean: 0, reviews: true }, repairs: [] }, "in review: CI passes, QA still runs");
  assert.deepEqual(pick(row("T8")), { act: "idle", prUrl: `${REPOSITORY}/pull/17`, ci: "fail", cycles: { required: 1, clean: 0, reviews: true }, repairs: ["Checks failed on the recorded PR head; the chief repairs it."] });
  assert.equal(row("T6").ci, null, "no checks verdict on the PR's head: CI is not known, not passing");
  assert.equal(row("T7").ci, null, "repairing: the ledger has no verdict on a new head yet");
  assert.equal(row("T7").prUrl, null, "no PR record names its repository, so the board makes no link");
  assert.equal(row("T9").doneAt, "2026-11-13T07:00:00.000Z", "merged 5 hours before now");
  assert.equal(row("T9").ci, "pass");
});

test("T1063: each row lists the tasks it waits for, met or not, and the tasks that change the same files", t => {
  const row = rows(t);
  assert.deepEqual(row("T6").waitsFor, [{ key: KEY("T5"), id: "T5", met: false }, { key: KEY("T1"), id: "T1", met: true }], "T5 by its waits cell, T1 as the pilot of M1");
  assert.equal(row("T6").waits, "after Sample retry backoff");
  assert.deepEqual(row("T13").waitsFor.filter(wait => !wait.met), [{ key: KEY("T6"), id: "T6", met: false }]);
  assert.equal(row("T13").pr, null);
  assert.deepEqual(row("T8").waitsFor, []);
  assert.deepEqual(row("T8").conflicts.map(other => other.id), ["T3"], "T8 (C1) and T3 (C2) change src/shared.js");
});

test("T1063: a PR cell that is not a whole number gets no link", t => {
  const row = rows(t, logbook => writeFileSync(join(logbook, "tasks.tsv"), readFileSync(join(logbook, "tasks.tsv"), "utf8").replace(/\t14\t/, "\t14/../../evil\t")));
  assert.equal(row("T5").pr, "14/../../evil");
  assert.equal(row("T5").prUrl, null);
  assert.equal(row("T3").prUrl, `${REPOSITORY}/pull/12`);
});

const verdict = (task, pr, sha, kind, cycle, at) => ({ task, pr, sha, kind, cycle, run: "", at });

test("T1081: a later checks pass on the same head, in another cycle, clears the checks failure: the row says CI passes and does not need you", t => {
  const row = rows(t, logbook => editTable(logbook, "ledger", list => [...list, verdict("T8", "17", "f".repeat(40), "checks-pass", "2", "2026-11-13T11:00:00.000Z")]));
  assert.deepEqual({ ci: row("T8").ci, repairs: row("T8").repairs, row: row("T8").row }, { ci: "pass", repairs: [], row: "waits" });
  const failing = rows(t);
  assert.deepEqual({ ci: failing("T8").ci, repairs: failing("T8").repairs.length, row: failing("T8").row }, { ci: "fail", repairs: 1, row: "waits" }, "without the later pass, the failure stays: the chief repairs it, so it does not need you (T1120 S8)");
});

test("T1081: a merged task counts every clean cycle that the ledger records, also when the configured count is lower now", t => {
  const row = rows(t, logbook => editTable(logbook, "ledger", list => [...list, ...["checks-pass", "review-clean", "qa-pass"].map(kind => verdict("T9", "11", "9".repeat(40), kind, "2", "2026-11-13T06:00:00.000Z"))]));
  assert.deepEqual(row("T9").cycles, { required: 1, clean: 2, reviews: true });
  assert.deepEqual(rows(t)("T9").cycles, { required: 1, clean: 1, reviews: true });
});

test("F-T1381-1, F-T1381-14: a verified PR in a logbook with no checkout: the merge check did not run, which is no reason to ask you: the row names the missing checkout, never a refusal or a read that goes on", t => {
  const row = rows(t, (logbook, root) => rmSync(join(root, "bindings.tsv")));
  assert.deepEqual([row("T5").act.case, row("T5").row], ["merges", "waits"]);
  assert.match(row("T5").merge, /^The merge check is not checked yet on [0-9a-f]{7}: the board knows no checkout of this project, so it cannot read the commits that the check needs\.$/);
});
