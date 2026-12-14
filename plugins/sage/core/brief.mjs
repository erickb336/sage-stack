export const BRIEF_FIELDS = Object.freeze(["GOAL", "SCOPE", "CONTEXT", "DECISIONS", "ACCEPTANCE", "VERIFY", "BUDGET", "FORBIDDEN", "REPORT", "STANDING"]);

const HEADER = new RegExp(`^[*_#|>]*[ \\t]*(${BRIEF_FIELDS.join("|")})(?:[*_]*:|[*_]*(?: {2,}|\\t)|[*_ \\t]*$)[*_ \\t]*(.*)$`);
const LIST_ITEM = /^[-*+][ \t]|^\d+[.)][ \t]/;
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

export function briefSections(text) {
  const fields = {};
  let field, fence;
  for (const line of String(text).split(/\r?\n/)) {
    const mark = FENCE.exec(line);
    const opens = !fence && mark && !(mark[1][0] === "`" && mark[2].includes("`"));
    const closes = fence && mark && mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim();
    const inCode = Boolean(fence || opens);
    if (opens) fence = mark[1];
    else if (closes) fence = undefined;
    const match = !inCode && !/^\s/.test(line) && !LIST_ITEM.test(line) && HEADER.exec(line);
    if (match && !Object.hasOwn(fields, match[1])) [field, fields[match[1]]] = [match[1], match[2]];
    else if (field) fields[field] += `\n${line}`;
  }
  return Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, value.trim()]));
}

export function missingBriefFields(text) {
  const given = briefSections(text);
  return BRIEF_FIELDS.filter(field => !given[field]);
}

export function proofAssignment(scope, task) {
  if (!/^Proof check\b/i.test(scope)) return;
  const [first, ...lines] = scope.split("\n");
  const head = /^Proof check ([a-f0-9]{40})$/.exec(first)?.[1];
  const keys = new Set();
  for (const line of lines.map(line => line.trim()).filter(Boolean)) {
    if (keys.size && /^(?:[-*+]\s+)?(?:(?:proof|saw|steps):|no proof$)/i.test(line)) continue;
    const key = /^(?:- )?(F-T[1-9]\d*-[1-9]\d*):?$/.exec(line)?.[1];
    if (!key?.startsWith("F-" + task + "-") || keys.has(key)) return {};
    keys.add(key);
  }
  return head && keys.size ? { head, keys: [...keys] } : {};
}

