import "./test-env.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ROOT } from "./build.mjs";
import { roleMessage } from "../plugins/sage-codex/skills/sage/role.mjs";

const texts = (role) => [["claude", readFileSync(join(ROOT, "plugins/sage/agents", `${role}.md`), "utf8")], ["codex", roleMessage(role)]];

test("QA and the security reviewer reuse the implementer's test evidence on the same head, and keep their own probes", () => {
  for (const role of ["qa", "security-reviewer"]) {
    for (const [provider, text] of texts(role)) {
      assert.ok(text.includes("Do not run a test file again that the implementer ran on this head."), `${provider} ${role}: no reuse rule`);
      assert.ok(/when it names another head or there is none/.test(text), `${provider} ${role}: no fallback when the evidence is missing or on another head`);
      assert.ok(/probes/.test(text), `${provider} ${role}: its own probes are gone`);
    }
  }
  for (const [provider, text] of texts("qa")) {
    assert.ok(!/^2\. Run the project's checks\.$/m.test(text), `${provider} qa: the old step 2 is still there`);
    assert.ok(/## A proof check[\s\S]*Run each other proof there as written/.test(text), `${provider} qa: the proof check changed`);
  }
});

test("the lead waits for CI and runs the merge check after a clean merge of main, and starts a cycle only when the cycles do not carry", () => {
  for (const [provider, text] of texts("lead")) {
    assert.ok(/After a clean merge of main/.test(text) && /wait <T> --ci|wait for CI/.test(text), `${provider} lead: no C1 step`);
    assert.ok(/start a new cycle only when it says that the cycles do not carry/i.test(text), `${provider} lead: no carry rule`);
  }
});
