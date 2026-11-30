import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { testFiles, unrunTestFiles } from "./test-commands.mjs";

test("each scripts/*.test.mjs runs with no list to edit, a browser one in test:browser, and a test file in any other folder is reported by its path (T350, T1308)", (t) => {
  const root = mkdtempSync(join(tmpdir(), "sage-test-commands-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (path, text = "") => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
  for (const path of [
    "scripts/a.test.mjs", "scripts/b-browser.test.mjs", "scripts/browser-c.test.mjs", "scripts/publication-env.test.mjs",
    "scripts/x-tests.mjs", "scripts/x-1.test.mjs", "pkg/d.test.mjs", "scripts/helper.mjs",
    "scripts/fixtures/e.test.mjs", "pkg/sub/f.test.mjs",
    "plugins/p.test.mjs", "node_modules/m.test.mjs", "pkg/node_modules/n.test.mjs", ".claude/w.test.mjs",
  ]) write(path);
  assert.deepEqual(testFiles(root), {
    test: ["scripts/a.test.mjs", "scripts/x-1.test.mjs"],
    browser: ["scripts/b-browser.test.mjs", "scripts/browser-c.test.mjs", "scripts/publication-env.test.mjs"],
  });
  assert.deepEqual(unrunTestFiles(root), ["pkg/d.test.mjs", "pkg/sub/f.test.mjs", "scripts/fixtures/e.test.mjs"]);
});
