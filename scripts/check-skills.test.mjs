import "./test-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { copyRepo } from "./repo-copy.mjs";

test("npm run check applies the shared skill format to a Codex-only skill, and rejects change entries, also hidden Markdown, and a stale graphic, but accepts hidden metadata", (t) => {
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
  assert.equal(existsSync(join(dir, "changes")), false, "the repository has no changes/ folder");
  assert.equal(existsSync(join(dir, "CHANGELOG.md")), false, "the repository has no CHANGELOG.md");
  mkdirSync(join(dir, "changes/archive"), { recursive: true });
  writeFileSync(join(dir, "changes/T9999.md"), "---\ndate: 2026-11-12\n---\n- **A change.** What changed for users.\n");
  writeFileSync(join(dir, "changes/.DS_Store"), "\u0000\u0001Bud1");
  writeFileSync(join(dir, "changes/.T9998.md"), "- A hidden change.\n");
  writeFileSync(join(dir, "changes/.T9999.md.swp"), "editor metadata");
  writeFileSync(join(dir, "CHANGELOG.md"), "# Changelog\n\n- **A change.** What changed for users.\n");
  const graphic = join(dir, "docs/assets/arena-light.svg");
  const drawn = readFileSync(graphic, "utf8");
  writeFileSync(graphic, `${drawn}\n`);
  const bad = buildAndCheck("name: wrong\ndescription: Example\nhost_model: other");
  assert.equal(bad.status, 1, bad.stdout);
  assert.match(bad.stderr, /plugins\/sage-codex\/skills\/example\/SKILL\.md: name "wrong" must equal the folder name/);
  assert.match(bad.stderr, /plugins\/sage-codex\/skills\/example\/SKILL\.md: key "host_model" is not in the shared skill format/);
  assert.match(bad.stderr, /✗ docs\/assets\/arena-light\.svg: out of date; run npm run graphics/);
  const rule = "the repository keeps no history file (T1014); delete it, and say what changed for users in the pull request description. Each release gets its notes on the releases page, https://github.com/erickb336/sage-stack/releases (CONTRIBUTING.md)";
  const lines = bad.stderr.split("\n").filter((l) => /changes\/|CHANGELOG/.test(l));
  assert.deepEqual(lines.sort(), ["CHANGELOG.md", "changes/.T9998.md", "changes/T9999.md", "changes/archive"].map((path) => `✗ ${path}: ${rule}`).sort());
  writeFileSync(graphic, drawn);
  for (const path of ["changes/T9999.md", "changes/.T9998.md", "changes/archive", "CHANGELOG.md"]) rmSync(join(dir, path), { recursive: true });
  const good = buildAndCheck("name: example\ndescription: Example\nmetadata:\n  source: local");
  assert.equal(good.status, 0, good.stderr);
});
