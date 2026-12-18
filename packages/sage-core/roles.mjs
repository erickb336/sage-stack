import { readFileSync } from "node:fs";
import { BACKS } from "./report.mjs";

export const ROLES = new Set(["lead", "implementer", "pe", "designer", "arena-judge", "code-reviewer", "security-reviewer", "ux-reviewer", "qa", "investigate", "evidence-review"]);

export const ROLE_PRINCIPLES = Object.freeze({
  "chief-of-staff": ["experience-first", "delusion-protocol", "never-block-on-the-human"],
  lead: ["experience-first", "never-block-on-the-human", "prove-it-works"],
  implementer: ["laziness-protocol", "fix-root-causes", "prove-it-works"],
  pe: ["model-the-domain", "laziness-protocol", "explain-the-number"],
  designer: ["experience-first", "delusion-protocol", "exhaust-the-design-space"],
  "arena-judge": ["exhaust-the-design-space", "experience-first", "prove-it-works"],
  "code-reviewer": ["test-behavior-not-implementation", "laziness-protocol", "model-the-domain"],
  "security-reviewer": ["boundary-discipline"],
  "ux-reviewer": ["experience-first"],
  qa: ["prove-it-works", "test-behavior-not-implementation", "explain-the-number"],
  investigate: ["delusion-protocol", "build-the-lever", "explain-the-number"],
  "evidence-review": ["explain-the-number"],
});
const render = (name, bindings) => fillRoleText(readFileSync(new URL(`./roles/${name}.md`, import.meta.url), "utf8").trim(), bindings);

export function fillRoleText(text, bindings) {
  const keys = [...new Set([...text.matchAll(/\{\{([A-Z_]+)\}\}/g)].map(match => match[1]))];
  if (!bindings || typeof bindings !== "object" || Array.isArray(bindings)
    || Object.keys(bindings).length !== keys.length || keys.some(key => !Object.hasOwn(bindings, key)
      || typeof bindings[key] !== "string" || !bindings[key].trim() || bindings[key].length > 16 * 1024
      || /\{\{|\}\}|\0/.test(bindings[key]))) throw Error("Role instructions require exact provider bindings");
  return text.replace(/\{\{([A-Z_]+)\}\}/g, (_, key) => bindings[key]);
}

export function renderRoleInstructions(role, bindings = {}) {
  if (!ROLES.has(role)) throw Error("Unknown child role");
  return render(role, bindings);
}

export function renderReportInstructions(bindings) {
  return render("report", bindings);
}

export const VERDICT_ROLES = Object.freeze(Object.keys(BACKS));

export function renderReviewReportInstructions(bindings) {
  return render("review-report", bindings);
}

export function renderChiefInstructions(bindings) {
  return render("chief-of-staff", bindings);
}
