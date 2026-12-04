import "./test-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { copyRepo } from "./repo-copy.mjs";

test("npm run check rejects change entries, including hidden Markdown, and accepts hidden metadata", (t) => {
  const dir = copyRepo("sage-change-files-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const check = () => spawnSync("node", [join(dir, "scripts/check.mjs")], { encoding: "utf8" });
  assert.equal(existsSync(join(dir, "changes")), false, "the repository has no changes/ folder");
  assert.equal(existsSync(join(dir, "CHANGELOG.md")), false, "the repository has no CHANGELOG.md");

  mkdirSync(join(dir, "changes"));
  writeFileSync(join(dir, "changes/T9999.md"), "---\ndate: 2026-11-12\n---\n- **A change.** What changed for users.\n");
  writeFileSync(join(dir, "changes/.DS_Store"), "\u0000\u0001Bud1");
  writeFileSync(join(dir, "changes/.T9998.md"), "- A hidden change.\n");
  writeFileSync(join(dir, "changes/.T9999.md.swp"), "editor metadata");
  mkdirSync(join(dir, "changes/archive"));
  writeFileSync(join(dir, "CHANGELOG.md"), "# Changelog\n\n- **A change.** What changed for users.\n");
  const refused = check();
  assert.equal(refused.status, 1);
  const rule = "the repository keeps no history file (T1014); delete it, and say what changed for users in the pull request description. Each release gets its notes on the releases page, https://github.com/erickb336/sage-stack/releases (CONTRIBUTING.md)";
  const lines = refused.stderr.split("\n").filter((l) => /changes\/|CHANGELOG/.test(l));
  const entries = ["CHANGELOG.md", "changes/.T9998.md", "changes/T9999.md", "changes/archive"];
  assert.deepEqual(lines.sort(), entries.map((path) => `✗ ${path}: ${rule}`).sort());

  rmSync(join(dir, "changes/T9999.md"));
  rmSync(join(dir, "changes/.T9998.md"));
  rmSync(join(dir, "changes/archive"), { recursive: true });
  rmSync(join(dir, "CHANGELOG.md"));
  const passed = check();
  assert.equal(passed.status, 0, passed.stderr);
});
