import "./test-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { copyRepo } from "./repo-copy.mjs";

test("npm run check applies the shared skill format to a Codex-only skill", (t) => {
  const dir = copyRepo("sage-check-skills-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const folder = "packages/sage-codex/skills/example";
  mkdirSync(join(dir, folder));
  function buildAndCheck(frontmatter) {
    writeFileSync(join(dir, folder, "SKILL.md"), `---\n${frontmatter}\n---\n\nExample.\n`);
    const run = (script) => spawnSync(process.execPath, [join(dir, "scripts", script)], { encoding: "utf8" });
    const build = run("build.mjs");
    assert.equal(build.status, 0, build.stderr);
    return run("check.mjs");
  }
  const bad = buildAndCheck("name: wrong\ndescription: Example\nhost_model: other");
  assert.equal(bad.status, 1, bad.stdout);
  assert.match(bad.stderr, /plugins\/sage-codex\/skills\/example\/SKILL\.md: name "wrong" must equal the folder name/);
  assert.match(bad.stderr, /plugins\/sage-codex\/skills\/example\/SKILL\.md: key "host_model" is not in the shared skill format/);
  const good = buildAndCheck("name: example\ndescription: Example\nmetadata:\n  source: local");
  assert.equal(good.status, 0, good.stderr);
});
