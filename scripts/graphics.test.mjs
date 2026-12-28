import { tempDir } from "./test-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { SIZES } from "../packages/sage-core/routes.mjs";
import { ROOT } from "./build.mjs";

const STEP = { Design: "design", "PE check": "pe", Build: "build", "Code review": "code-review", "Security review": "security-review", "UX review": "ux-review", QA: "qa", "Gather evidence": "investigate", "Evidence review": "evidence-review" };

function drawWithEditedRoutes(t, edit) {
  const dir = tempDir("sage-graphics-", t);
  mkdirSync(join(dir, "scripts"));
  mkdirSync(join(dir, "packages/sage-core"), { recursive: true });
  for (const file of ["graphics.mjs", "is-main.mjs"]) cpSync(join(ROOT, "scripts", file), join(dir, "scripts", file));
  const routes = join(dir, "packages/sage-core/routes.mjs");
  writeFileSync(routes, edit(readFileSync(join(ROOT, "packages/sage-core/routes.mjs"), "utf8")));
  return { dir, run: spawnSync("node", [join(dir, "scripts/graphics.mjs")], { encoding: "utf8" }) };
}

test("the guide's table gives each size its route of the core's table", () => {
  const [, table] = readFileSync(join(ROOT, "docs/guide/how-it-works.md"), "utf8").split("| Size | When | The least route |\n| --- | --- | --- |\n");
  const said = Object.fromEntries(table.split("\n\n")[0].split("\n").map((row) => row.split("|").map((cell) => cell.trim())).map(([, size, , route]) => [size.replaceAll("*", ""), route.split(" → ").filter((s) => !s.startsWith("**")).map((s) => STEP[s] ?? s)]));
  assert.deepEqual(said, SIZES);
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
