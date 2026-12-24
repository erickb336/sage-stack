import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./build.mjs";

export const RULE_POINTERS = Object.freeze({
  "prior-art": {
    task: "T1143",
    texts: [
      "packages/sage-core/roles/designer.md",
      "packages/sage-core/roles/pe.md",
      "packages/sage-core/roles/investigate.md",
      "packages/sage-core/roles/arena-judge.md",
      "packages/sage-core/roles/chief-of-staff.md",
      "packages/sage-core/references/playbooks/design.md",
      "packages/sage-core/references/playbooks/architecture.md",
      "packages/sage-core/references/design-format.md",
      "packages/sage-codex/skills/sage/references/briefs.md",
    ],
  },
  "fragile-patterns": {
    task: "T1149",
    texts: [
      "packages/sage-core/roles/designer.md",
      "packages/sage-core/roles/pe.md",
      "packages/sage-core/roles/code-reviewer.md",
      "packages/sage-core/roles/security-reviewer.md",
      "packages/sage-core/roles/chief-of-staff.md",
      "packages/sage-core/references/playbooks/design.md",
      "packages/sage-core/references/playbooks/architecture.md",
      "packages/sage-core/references/playbooks/new-rule.md",
      "packages/sage-codex/skills/sage/references/briefs.md",
    ],
  },
  "working-rules": {
    task: "T1563",
    texts: [
      "packages/sage-claude/agents/lead.md",
      "packages/sage-core/roles/arena-judge.md",
      "packages/sage-core/roles/chief-of-staff.md",
      "packages/sage-core/roles/code-reviewer.md",
      "packages/sage-core/roles/designer.md",
      "packages/sage-core/roles/evidence-review.md",
      "packages/sage-core/roles/implementer.md",
      "packages/sage-core/roles/investigate.md",
      "packages/sage-core/roles/lead.md",
      "packages/sage-core/roles/pe.md",
      "packages/sage-core/roles/qa.md",
      "packages/sage-core/roles/security-reviewer.md",
      "packages/sage-core/roles/ux-reviewer.md",
    ],
  },
  "look-check": {
    task: "T1599",
    texts: [
      "packages/sage-claude/agents/lead.md",
      "packages/sage-core/roles/qa.md",
      "packages/sage-core/roles/ux-reviewer.md",
      "packages/sage-core/references/playbooks/design.md",
    ],
  },
  "checks-without-ci": {
    task: "T1586",
    texts: [
      "packages/sage-claude/chief-bindings.json",
      "packages/sage-claude/skills/sage/references/blocked-report.md",
      "packages/sage-codex/skills/sage/references/roles.md",
    ],
  },
});

export const ruleFile = (name) => `packages/sage-core/references/${name}.md`;
export const pointer = (name) => `\`core/references/${name}.md\``;

export function pointerProblems(read = (path) => readFileSync(join(ROOT, path), "utf8")) {
  return Object.entries(RULE_POINTERS).flatMap(([name, { task, texts }]) => texts
    .filter((path) => !read(path).includes(pointer(name)))
    .map((path) => `${path}: no pointer to the ${name} rule; name ${pointer(name)} where the text applies the rule (${task})`));
}
