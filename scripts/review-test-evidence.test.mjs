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
    assert.ok(text.includes("Your own probes, break tests and proof reruns stay."), `${provider} qa: its own break tests or proof reruns are gone`);
    assert.ok(!/^2\. Run the project's checks\.$/m.test(text), `${provider} qa: the old step 2 is still there`);
    assert.ok(/## A proof check[\s\S]*Run each other proof there as written/.test(text), `${provider} qa: the proof check changed`);
  }
});

test("after a clean merge of main, the lead waits for CI and ends blocked for the chief's checks, and never acts on a carry itself", () => {
  const ending = "`main merged. Left: the checks`";
  for (const [provider, text] of texts("lead")) {
    assert.ok(!/merge check carries|cycles (do not )?carry|carried to the new head/.test(text), `${provider} lead: it acts on the merge check's carry by itself`);
    if (provider === "codex") {
      assert.ok(text.includes(`After a clean merge of main into the branch, with no checks-pass on the new head yet, wait for CI. When CI passes, start no cycle: end blocked, with RESULT ${ending}`), "codex lead: no C1 step");
      continue;
    }
    const step = (n) => text.match(new RegExp(`^${n}\\. \\*\\*[\\s\\S]*?(?=^${n + 1}\\. \\*\\*)`, "m"))?.[0] ?? "";
    assert.ok(step(1).includes(`and the clean cycles are not on the PR's head SHA (\`git rev-parse <branch>\`): after a clean merge of main with no checks-pass yet, \`wait <T> --ci\`; at \`CI pass\` end blocked, RESULT ${ending}; else \`sage task <T> set state=reviewing\`, then step 3.`), "claude lead: step 1 has no C1 rule");
    assert.ok(step(3).startsWith("3. **Cycle.**"), "claude lead: no step 3");
    assert.ok(!/merge of main/.test(step(3)), "claude lead: step 3 has a rule for a merge of main");
  }
});
