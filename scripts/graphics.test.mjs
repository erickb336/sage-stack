import "./test-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ROOT } from "./build.mjs";

function drawWithEditedRoutes(t, edit) {
  const dir = mkdtempSync(join(tmpdir(), "sage-graphics-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "scripts"));
  mkdirSync(join(dir, "packages/sage-core"), { recursive: true });
  for (const file of ["graphics.mjs", "is-main.mjs"]) cpSync(join(ROOT, "scripts", file), join(dir, "scripts", file));
  const routes = join(dir, "packages/sage-core/routes.mjs");
  writeFileSync(routes, edit(readFileSync(join(ROOT, "packages/sage-core/routes.mjs"), "utf8")));
  return { dir, run: spawnSync("node", [join(dir, "scripts/graphics.mjs")], { encoding: "utf8" }) };
}

test("the routes and the states graphics draw each size, step, state and move of the core's tables", () => {
  const drawn = (name) => readFileSync(join(ROOT, "docs/assets", `${name}-light.svg`), "utf8");
  for (const word of ["tiny", "small", "large", "investigate", "PE check", "Security review", "Evidence review"]) assert.match(drawn("routes"), new RegExp(`>${word}<`));
  for (const state of ["framed", "designing", "awaiting you", "briefed", "building", "held", "reviewing", "repairing", "replan", "verifying", "verified", "pr-ready", "merged", "concluded"]) assert.match(drawn("lifecycle"), new RegExp(`>${state}<`));
});

test("a new state in the table of moves stops the drawing, with the state's name", (t) => {
  const { run, dir } = drawWithEditedRoutes(t, (text) => text.replace("  merged: [],", "  merged: [],\n  parked: [],"));
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /draws the states [^\n]*but packages\/sage-core\/routes\.mjs has [^\n]*parked/);
  assert.equal(readdirSync(dir).includes("docs"), false, "no graphic is written");
});

test("a new move in the table of moves stops the drawing, with the move", (t) => {
  const { run } = drawWithEditedRoutes(t, (text) => text.replace('  replan: ["briefed"],', '  replan: ["briefed", "building"],'));
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /not drawn replan>building/);
});

test("a new step on a route stops the drawing, with the step's name", (t) => {
  const { run } = drawWithEditedRoutes(t, (text) => text.replace('small: ["build", "code-review", "qa"]', 'small: ["build", "code-review", "perf-review", "qa"]'));
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /draws no step "perf-review"/);
});

test("a step that moves to another size moves in the routes graphic", (t) => {
  const { run, dir } = drawWithEditedRoutes(t, (text) => text.replace('tiny: ["build"]', 'tiny: ["build", "qa"]'));
  assert.equal(run.status, 0, run.stderr);
  assert.match(readFileSync(join(dir, "docs/assets/routes-light.svg"), "utf8"), /Tiny: build, QA\./);
});
