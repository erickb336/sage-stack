#!/usr/bin/env node
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderReportInstructions, renderReviewReportInstructions, renderRoleInstructions, VERDICT_ROLES, ROLE_PRINCIPLES } from "../../core/index.mjs";

const approvalRoles = new Set(["implementer", "designer", "arena-judge", "lead"]);

export function roleMessage(role) {
  const bindings = JSON.parse(readFileSync(new URL("../../role-bindings.json", import.meta.url), "utf8"));
  const instructions = renderRoleInstructions(role, { ...bindings.common, ...bindings[role] })
    .replace(/`(core\/references\/[^`]+)`/g, (_, path) => `\`${fileURLToPath(new URL(`../../${path}`, import.meta.url))}\``);
  return `${instructions}${role === "lead" ? leadSteps() : ""}${principles(role)}\n\n${reference(approvalRoles.has(role) ? "approvals.md" : "sandbox-refusal.md")}\n\n${VERDICT_ROLES.includes(role) ? `${renderReviewReportInstructions(bindings["review-report"])}\n\n` : ""}${renderReportInstructions(bindings.report)}\n`;
}

const reference = (name) => {
  const url = new URL(`references/${name}`, import.meta.url);
  return readFileSync(url, "utf8").trim()
    .replace(/\]\(((?:\.\.\/)*[\w/-]+\.md)(#[^)]*)?\)/g, (_, path, anchor = "") => `](<${fileURLToPath(new URL(path, url))}${anchor}>)`);
};
const principleFile = (name) => new URL(`../principle-${name}/SKILL.md`, import.meta.url);

function principles(role) {
  const names = ROLE_PRINCIPLES[role] ?? [];
  if (!names.length) return "";
  if (role === "lead") return `\n\nThe principles of your role: read ${names.map((name) => `\`${fileURLToPath(principleFile(name))}\``).join(" and ")} before you start.`;
  const text = (name) => readFileSync(principleFile(name), "utf8").replace(/^---\n[\s\S]*?\n---\n/, "").replace(/<!--[\s\S]*?-->/, "").trim().replace(/^# /, "## ");
  return `\n\n# The principles of your role\n\n${names.map(text).join("\n\n")}`;
}

const leadSteps = () => `\n\n${reference("lead-steps.md").replaceAll("<node>", process.execPath).replaceAll("<role.mjs>", fileURLToPath(import.meta.url))
  .replaceAll("<ci-wait.mjs>", fileURLToPath(new URL("ci-wait.mjs", import.meta.url)))}`;

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try { process.stdout.write(roleMessage(process.argv[2])); } catch (error) {
    console.error(`sage: ${error.message}. Give one role from references/roles.md.`);
    process.exit(1);
  }
}
