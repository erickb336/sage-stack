import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { isMap, parseDocument } from "yaml";

const problems = [];
const MAX_ROLE_PRINCIPLES = 3;
const failOnProblems = () => { console.error([...new Set(problems)].map((p) => `✗ ${p}`).join("\n")); process.exit(1); };
const entry = readFileSync(join(import.meta.dirname, "../packages/sage-core/index.mjs"), "utf8").trimEnd().split("\n");
entry.forEach((line, k) => {
  if (!/^export \{ [\w$]+ \} from "\.\/[\w.-]+\.mjs";$/.test(line)) problems.push(`packages/sage-core/index.mjs:${k + 1}: write one export on each line, as export { name } from "./module.mjs";, so that two pull requests that each add an export edit different lines`);
  else if (entry.indexOf(line) < k) problems.push(`packages/sage-core/index.mjs:${k + 1}: this export line repeats line ${entry.indexOf(line) + 1}; delete it`);
  else if (k > 0 && entry[k - 1] > line) problems.push(`packages/sage-core/index.mjs:${k + 1}: keep the export lines sorted and each once; this line goes before line ${k}`);
});
if (problems.length) failOnProblems();

const { GENERATED, ROOT, outputs, filesUnder, parseSource } = await import("./build.mjs");
const { checkWords, flaggedWords } = await import("./dictionary.mjs");
const { BRIEF_FIELDS: CORE_BRIEF_FIELDS, FINDING_FORM, VERDICT_ROLES, ROLE_PRINCIPLES } = await import("../packages/sage-core/index.mjs");
const { TASK_KINDS } = await import("../packages/sage-core/logbook-fields.mjs");
const { BRIEF_FIELDS, REPORT_FIELDS } = await import("../plugins/sage/hooks/sage-hook.mjs");
const { handle: codexModeHook } = await import("../plugins/sage-codex/hooks/sage-codex-hook.mjs");
const { EVENTS: CODEX_EVENTS } = await import("../plugins/sage-codex/hooks/entries.mjs");
const { DEADLINE_SHARE: CODEX_SHARE, TIMEOUTS: CODEX_TIMEOUTS } = await import("../plugins/sage-codex/hooks/launch.mjs");
const { hostLimitProblems } = await import("./host-limits-check.mjs");
const { withoutPrinciplesTable } = await import("./principles-table.mjs");
const { PRINCIPLES_PAGE } = await import("./dictionary.mjs");
const { files: graphics } = await import("./graphics.mjs");
const { packageBoundaryProblems } = await import("./package-boundaries.mjs");
const { docFiles, linkProblems, paragraphProblems, readmeProblems } = await import("./readme-checks.mjs");
const { SHOTS, SHOTS_RECORD, sampleHash } = await import("./board-shots.mjs");
const { unrunTestFiles } = await import("./test-commands.mjs");
const { setupProblems } = await import("./setup-first.mjs");
const { referenceFiles, startTextProblems } = await import("./start-text.mjs");
const { pointerProblems } = await import("./rule-pointers.mjs");
const { KINDS: MESSAGE_KINDS } = await import("../packages/sage-core/message.mjs");
const { SAGE_RULES, lintProblems, ruleTestProblems } = await import("./lint-rules.mjs");
const { npxPinProblems } = await import("./npx-pin.mjs");

try { problems.push(...packageBoundaryProblems(ROOT)); }
catch { problems.push("package dependency analysis failed; check that imports resolve and package sources are valid"); }
const words = (s) => s.split(/\s+/).filter(Boolean).length;

for (const f of readdirSync(join(ROOT, "principles")).filter((f) => f.endsWith(".md") && f !== "README.md")) {
  try {
    const { meta, body } = parseSource(readFileSync(join(ROOT, "principles", f), "utf8"), f);
    for (const k of ["id", "name", "applyWhen", "source"]) if (!meta[k]) problems.push(`principles/${f}: missing "${k}"`);
    if (meta.id && `${meta.id}.md` !== f) problems.push(`principles/${f}: id "${meta.id}" does not match the file name`);
    if (meta.id && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(meta.id)) problems.push(`principles/${f}: id must be lowercase words joined by hyphens`);
    if (words(body) > 200) problems.push(`principles/${f}: ${words(body)} words; the limit is 200`);
  } catch (e) { problems.push(String(e.message)); }
}

const pluginDirs = ["plugins/sage", "plugins/sage-codex"];
for (const plugin of pluginDirs) {
  const skills = join(plugin, "skills");
  for (const d of readdirSync(join(ROOT, skills))) {
    const file = join(skills, d, "SKILL.md");
    if (!existsSync(join(ROOT, file))) { problems.push(`${file}: missing SKILL.md`); continue; }
    const m = /^---\n([\s\S]*?)\n---\n/.exec(readFileSync(join(ROOT, file), "utf8"));
    if (!m) { problems.push(`${file}: no frontmatter`); continue; }
    const doc = parseDocument(m[1]);
    if (doc.errors.length || !isMap(doc.contents)) { problems.push(`${file}: frontmatter must be a YAML mapping with unique keys`); continue; }
    const name = doc.get("name");
    const desc = doc.get("description");
    if (name !== d) problems.push(`${file}: name "${name}" must equal the folder name`);
    if (typeof name !== "string" || name.length > 64 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) problems.push(`${file}: name must be lowercase words joined by hyphens, at most 64 characters`);
    if (typeof desc !== "string" || !desc.trim()) problems.push(`${file}: missing description`);
    else if (desc.length > 1024) problems.push(`${file}: description over 1024 characters`);
    for (const { key } of doc.contents.items) {
      if (!["name", "description", "license", "allowed-tools", "metadata"].includes(key?.value)) problems.push(`${file}: key "${key}" is not in the shared skill format`);
    }
  }
}

const skillsDir = join(ROOT, "plugins/sage/skills");

const PLUGIN = join(ROOT, "plugins/sage");
const frontmatter = (file) => /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(readFileSync(file, "utf8"));
const agents = readdirSync(join(PLUGIN, "agents")).filter((f) => f.endsWith(".md"));
for (const f of agents) {
  const m = frontmatter(join(PLUGIN, "agents", f));
  if (!m) { problems.push(`agents/${f}: no frontmatter`); continue; }
  if (/^name:\s*(.+)$/m.exec(m[1])?.[1].trim() !== f.slice(0, -3)) problems.push(`agents/${f}: name must equal the file name`);
  if (!/^description:\s*\S/m.test(m[1])) problems.push(`agents/${f}: missing description`);
  for (const [, skill] of m[1].matchAll(/^\s+-\s+(\S+)\s*$/gm)) {
    const [ns, name] = skill.split(":");
    if (ns !== "sage" || !existsSync(join(skillsDir, name ?? "", "SKILL.md"))) problems.push(`agents/${f}: preloads ${skill}, which is not a sage skill`);
  }
  for (const [, name] of m[2].matchAll(/`sage:([a-z-]+)`/g)) {
    if (!agents.includes(`${name}.md`) && !existsSync(join(skillsDir, name, "SKILL.md"))) problems.push(`agents/${f}: names sage:${name}, which is neither an agent nor a skill`);
  }
  if (f !== "chief-of-staff.md" && !/^  - sage:report$/m.test(m[1])) problems.push(`agents/${f}: must preload sage:report`);
  if (VERDICT_ROLES.includes(f.slice(0, -3)) !== /^  - sage:review-report$/m.test(m[1])) problems.push(`agents/${f}: sage:review-report goes to the roles whose report backs a verdict (${VERDICT_ROLES.join(", ")}), and only to them`);
  const preloaded = [...m[1].matchAll(/^  - sage:principle-(\S+)$/gm)].map(([, p]) => p).sort().join(", ");
  const mapped = [...(ROLE_PRINCIPLES[f.slice(0, -3)] ?? [])].sort().join(", ");
  if (preloaded !== mapped) problems.push(`agents/${f}: preloads the principles [${preloaded}], but ROLE_PRINCIPLES in packages/sage-core/roles.mjs gives [${mapped}]`);
}
for (const role of Object.keys(ROLE_PRINCIPLES)) if (!agents.includes(`${role}.md`)) problems.push(`ROLE_PRINCIPLES names the role ${role}, which has no agent file in packages/sage-claude/agents/`);
const principleNames = readdirSync(join(ROOT, "principles")).filter((f) => f.endsWith(".md") && f !== "README.md").map((f) => f.slice(0, -3));
const mappedPrinciples = new Set(Object.values(ROLE_PRINCIPLES).flat());
for (const [role, names] of Object.entries(ROLE_PRINCIPLES)) if (names.length > MAX_ROLE_PRINCIPLES) problems.push(`ROLE_PRINCIPLES gives ${role} ${names.length} principles: at most ${MAX_ROLE_PRINCIPLES} load at a start (packages/sage-core/roles.mjs); the others stay skills that a brief or a request names when they fit`);
for (const p of mappedPrinciples) if (!principleNames.includes(p)) problems.push(`ROLE_PRINCIPLES names ${p}, which is not a file of principles/`);
const template = /## The brief[\s\S]*?```\n([\s\S]*?)```/.exec(frontmatter(join(PLUGIN, "agents/chief-of-staff.md"))?.[2] ?? "")?.[1] ?? "";
const briefFields = template.split("\n").map((l) => l.split(/\s+/)[0]).filter(Boolean);
if (CORE_BRIEF_FIELDS.join(" ") !== BRIEF_FIELDS.join(" ")) problems.push("the core brief fields differ from the hook contract");
if (briefFields.join(" ") !== BRIEF_FIELDS.join(" ")) problems.push(`agents/chief-of-staff.md: the brief template has ${briefFields.join(" ")}, the hook checks ${BRIEF_FIELDS.join(" ")}`);
const report = /```\n([\s\S]*?)```/.exec(readFileSync(join(skillsDir, "report/SKILL.md"), "utf8"))?.[1] ?? "";
const reportFields = report.split("\n").map((l) => l.split(/\s{2,}/)[0].trim()).filter(Boolean);
if (reportFields.join("|") !== REPORT_FIELDS.join("|")) problems.push(`skills/report: the template has ${reportFields.join(", ")}, the hook checks ${REPORT_FIELDS.join(", ")}`);
for (const file of ["plugins/sage/skills/sage/references/commands.md", "plugins/sage-codex/skills/sage/references/commands.md"])
  if (!readFileSync(join(ROOT, file), "utf8").includes(`A kind is one of: ${TASK_KINDS.join(", ")}.`)) problems.push(`${file}: the kind list is not "A kind is one of: ${TASK_KINDS.join(", ")}.", the kinds of the state tool`);
if (!/^FINDINGS\s.*$/m.exec(report)?.[0].includes(FINDING_FORM)) problems.push(`skills/report: the FINDINGS line does not give the hook's finding form ${FINDING_FORM}`);
for (const [name, text] of [["skills/report", readFileSync(join(skillsDir, "report/SKILL.md"), "utf8")], ...agents.map((f) => [`agents/${f}`, readFileSync(join(PLUGIN, "agents", f), "utf8")])]) {
  if ((name === "skills/report" || /For each finding, the/.test(text)) && !text.includes("on indented lines under")) problems.push(`${name}: a finding's detail must go on indented lines under the finding's line, the one form that the hook reads`);
}
for (const [event, groups] of Object.entries(JSON.parse(readFileSync(join(PLUGIN, "hooks/claude.json"), "utf8")).hooks)) for (const g of groups) for (const h of g.hooks) {
  const script = /\$\{CLAUDE_PLUGIN_ROOT\}\/([^"]+)"/.exec(h.command)?.[1];
  if (!script || !existsSync(join(PLUGIN, script))) problems.push(`hooks/claude.json ${event}: runs ${script ?? h.command}, which does not exist`);
}
problems.push(...hostLimitProblems(JSON.parse(readFileSync(join(PLUGIN, "hooks/claude.json"), "utf8")).hooks, CODEX_TIMEOUTS, CODEX_SHARE));
if (JSON.parse(readFileSync(join(PLUGIN, ".claude-plugin/plugin.json"), "utf8")).hooks !== "./hooks/claude.json") problems.push("plugin.json: Claude Code must load hooks/claude.json, the sage mode hook");

if (!existsSync(join(ROOT, "principles/LICENSE-pstack"))) problems.push("principles/LICENSE-pstack: missing; pstack's MIT licence must ship with the principles adapted from it");
for (const d of readdirSync(skillsDir)) {
  const f = join(skillsDir, d, "SKILL.md");
  if (!existsSync(f)) continue;
  for (const [, target] of readFileSync(f, "utf8").matchAll(/\]\(\.\.\/([a-z0-9-]+)\/SKILL\.md\)/g)) if (!existsSync(join(skillsDir, target, "SKILL.md"))) problems.push(`skills/${d}: links to ${target}, which does not ship`);
}

const drawn = new Map(graphics());
for (const [f, svg] of drawn) {
  const file = join(ROOT, "docs/assets", f);
  if (!existsSync(file) || readFileSync(file, "utf8") !== svg) problems.push(`docs/assets/${f}: out of date; run npm run graphics`);
  const width = +/viewBox="0 0 ([\d.]+)/.exec(svg)[1];
  const small = Math.min(...[...svg.matchAll(/font-size="([\d.]+)"/g)].map((m) => +m[1]));
  const PHONE = 324;
  if ((small * PHONE) / width < 7) problems.push(`docs/assets/${f}: a ${small} px text is ${((small * PHONE) / width).toFixed(1)} px on a phone; make it ${Math.ceil((7 * width) / PHONE)} px or more`);
}
for (const f of readdirSync(join(ROOT, "docs/assets")).filter((f) => f.endsWith(".svg") && !drawn.has(f))) problems.push(`docs/assets/${f}: scripts/graphics.mjs does not draw it; draw it there, or delete it`);
const readme = readFileSync(join(ROOT, "README.md"), "utf8");
const pages = docFiles(ROOT).map((f) => [relative(dirname(join(ROOT, f)), join(ROOT, "docs/assets")).replace(/\\/g, "/"), readFileSync(join(ROOT, f), "utf8")]);
for (const name of new Set([...drawn.keys()].map((f) => f.replace(/-(light|dark)\.svg$/, "")))) {
  const shown = ([assets, text]) => {
    const svg = (theme) => `${assets.replace(/[.]/g, "\\.")}/${name}-${theme}\\.svg`;
    return new RegExp(`<a href="${svg("light")}">\\n<picture>\\n\\s*<source media="\\(prefers-color-scheme: dark\\)" srcset="${svg("dark")}">\\n\\s*<img alt="[^"]+" src="${svg("light")}"[^>]*>\\n</picture>\\n</a>\\n`).test(text);
  };
  if (!pages.some(shown)) problems.push(`docs/assets/${name}-light.svg: no page shows it; show it in the README or a docs page as <a href="<path>/${name}-light.svg">, then <picture> with its dark <source> and an <img> with alt text, each on its own line`);
}

problems.push(...readmeProblems(readme), ...linkProblems(ROOT));
for (const f of docFiles(ROOT).filter((f) => f === "README.md" || f.startsWith("docs/guide/"))) problems.push(...paragraphProblems(f, readFileSync(join(ROOT, f), "utf8")));
for (const f of [...Object.values(SHOTS), SHOTS_RECORD]) if (!existsSync(join(ROOT, f))) problems.push(`${f}: missing; run node scripts/board-shots.mjs (see CONTRIBUTING.md)`);
if (existsSync(join(ROOT, SHOTS_RECORD)) && JSON.parse(readFileSync(join(ROOT, SHOTS_RECORD), "utf8")).sample !== sampleHash()) problems.push(`${SHOTS_RECORD}: the sample logbook changed after the board screenshots; run node scripts/board-shots.mjs (see CONTRIBUTING.md)`);

let dictionary;
try { dictionary = checkWords(parseSource(readFileSync(join(ROOT, "writing/dictionary.md"), "utf8"), "writing/dictionary.md").body); } catch (e) { problems.push(e.message); }
const readByPeople = [
  ...agents.map((f) => `plugins/sage/agents/${f}`),
  ...readdirSync(skillsDir).map((d) => `plugins/sage/skills/${d}/SKILL.md`).filter((f) => existsSync(join(ROOT, f)) && !readFileSync(join(ROOT, f), "utf8").includes(GENERATED)),
  ...referenceFiles().map((f) => `plugins/sage/${f}`),
  ...docFiles(ROOT),
  ...readdirSync(join(ROOT, "docs/assets")).filter((f) => f.endsWith(".svg")).map((f) => `docs/assets/${f}`),
];
for (const f of dictionary ? readByPeople : []) {
  const text = readFileSync(join(ROOT, f), "utf8");
  const found = flaggedWords(f === PRINCIPLES_PAGE ? withoutPrinciplesTable(text) : text, dictionary, { html: !f.endsWith(".md") });
  for (const h of found) problems.push(`${f}:${h.line}: "${h.word}" is a flagged word${h.use.length ? `; say ${h.use.join(" or ")}` : ""} (writing/dictionary.md)${f.startsWith("docs/assets/") ? "; fix it in scripts/graphics.mjs, then run npm run graphics" : ""}`);
}

let expected;
try {
  expected = outputs();
  for (const [rel, text] of expected) {
    const f = join(ROOT, rel);
    if (!existsSync(f) || readFileSync(f, "utf8") !== text) problems.push(`${rel}: out of date; run npm run build`);
  }
} catch (e) { problems.push(String(e.message)); }

const NO_HISTORY = "the repository keeps no history file (T1014); delete it, and say what changed for users in the pull request description. Each release gets its notes on the releases page, https://github.com/erickb336/sage-stack/releases (CONTRIBUTING.md)";
for (const f of readdirSync(ROOT).filter((f) => f.toLowerCase() === "changelog.md")) problems.push(`${f}: ${NO_HISTORY}`);
if (existsSync(join(ROOT, "changes"))) for (const f of readdirSync(join(ROOT, "changes")).filter((f) => !f.startsWith(".") || f.endsWith(".md"))) problems.push(`changes/${f}: ${NO_HISTORY}`);

const core = readFileSync(join(ROOT, "instructions/core.md"), "utf8");
if (Buffer.byteLength(core) > 8 * 1024) problems.push(`instructions/core.md: ${Buffer.byteLength(core)} bytes; keep it under 8 KiB (it loads into every session, so each byte costs context there)`);

try {
  const tokens = Math.min(...["UserPromptSubmit", "SessionStart"].map((e) => CODEX_EVENTS[e].additionalContextLimit ?? 2500));
  const limit = tokens * 4;
  const role = Buffer.byteLength(codexModeHook({ hook_event_name: "UserPromptSubmit", session_id: "check", prompt: "sage mode" }, {}).hookSpecificOutput.additionalContext);
  if (role > limit) problems.push(`Codex chief role: the sage hook gives ${role} bytes, ${role - limit} bytes over its limit of ${limit} bytes (0 bytes left; additionalContextLimit ${tokens} tokens at 4 bytes each, in packages/sage-codex/hooks/entries.mjs), so Codex would cut the rules. Shorten the chief text (packages/sage-core/roles/chief-of-staff.md) or raise the limit`);
} catch (e) { problems.push(`Codex chief role: ${e.message} (packages/sage-core/roles/chief-of-staff.md)`); }
try { problems.push(...await startTextProblems()); } catch (e) { problems.push(`start texts: ${e.message} (scripts/start-text.mjs)`); }
try { problems.push(...npxPinProblems()); } catch (e) { problems.push(`npx pin: ${e.message} (scripts/npx-pin.mjs)`); }
try { problems.push(...ruleTestProblems(), ...ruleTestProblems(SAGE_RULES)); } catch (e) { problems.push(`lint rule tests: ${e.message} (scripts/lint-rules.mjs)`); }
try { problems.push(...lintProblems(ROOT)); } catch (e) { problems.push(`lint scan: ${e.message} (scripts/lint-rules.mjs)`); }
problems.push(...pointerProblems());
{
  const PARTS = ["How the chief knows", "Agents prepare", "The owner's moment", "After the answer", "The owner learns"];
  const dir = "packages/sage-core/references/playbooks", at = "packages/sage-core/roles/chief-of-staff.md";
  const chief = readFileSync(join(ROOT, at), "utf8");
  const list = chief.slice(chief.indexOf("**Playbooks:**"), chief.indexOf("\n4. "));
  const triggers = new Map([...list.matchAll(/^ {3}- \*\*([^*]+)\*\* \(`([\w-]+\.md)`\): \S/gm)].map((m) => [m[2], m[1]]));
  const files = readdirSync(join(ROOT, dir)).filter((f) => f.endsWith(".md"));
  for (const file of files) {
    const text = readFileSync(join(ROOT, dir, file), "utf8"), name = /^# (.+)$/m.exec(text)?.[1], book = `${dir}/${file}`;
    const parts = [...text.matchAll(/^\d\. \*\*([^:*]+):\*\*/gm)].map((m) => m[1]);
    if (parts.join("|") !== PARTS.join("|")) problems.push(`${book}: the playbook has the parts ${parts.join(", ") || "none"}; give it the five parts in order: ${PARTS.join(", ")}`);
    const moment = text.slice(text.indexOf("3. **The owner's moment:**"), text.indexOf("\n4. "));
    const kinds = [...moment.matchAll(/message kind `([^`]+)`/gi)].map((m) => m[1]);
    if (!kinds.length || kinds.some((k) => !Object.hasOwn(MESSAGE_KINDS, k))) problems.push(`${book}: the owner's moment names the kinds ${kinds.join(", ") || "none"}; name each as message kind \`<kind>\` with a kind of packages/sage-core/message.mjs`);
    if (!/If the owner does not answer:/i.test(moment)) problems.push(`${book}: the owner's moment has no "If the owner does not answer:" line; write its default`);
    if (!triggers.has(file)) problems.push(`${at}: the Playbooks list has no trigger line "- **${name ?? "<title>"}** (\`${file}\`): <when>" for ${book}`);
    else if (triggers.get(file) !== name) problems.push(`${at}: the Playbooks line of ${file} names "${triggers.get(file)}", but its title is "${name ?? "none"}"; use one name`);
  }
  for (const file of triggers.keys()) if (!files.includes(file)) problems.push(`${at}: the Playbooks list names ${file}, which ${dir} does not have`);
}

const CLOCK = String.raw`(?:(?:Date\.now|performance\.now|process\.hrtime(?:\.bigint)?)\(\)|process\.cpuUsage\([^)]*\))`;
const FIX = 'assert CPU time (process.cpuUsage) as a ratio between two sizes with a generous bound, an order of events or a flag (for example: the lock holder still holds when the command returns), or a count. If none can, give the line a message that holds "timing-ok: <reason>"';
let timingOk = 0;
const testFiles = readdirSync(join(ROOT, "scripts")).filter((f) => f.endsWith(".test.mjs"));
const imported = testFiles.flatMap((f) => [...readFileSync(join(ROOT, "scripts", f), "utf8").matchAll(/["']\.\/([\w.-]+\.mjs)["']/g)].map((m) => m[1]));
for (const f of [...new Set([...testFiles, ...imported])].filter((f) => existsSync(join(ROOT, "scripts", f)))) {
  const raw = readFileSync(join(ROOT, "scripts", f), "utf8").split("\n"), STRING = /(["'`])(?:\\.|(?!\1)[^\\])*\1/g;
  const marked = raw.map((l) => (l.match(STRING) ?? []).some((text) => /timing-ok: \S/.test(text)));
  const lines = raw.map((l) => l.replace(STRING, '""'));
  const clocked = new Set();
  const takes = (text) => new RegExp(`${CLOCK}${clocked.size ? `|(?<![\\w$.])(?:${[...clocked].join("|")})(?![\\w$])` : ""}`).test(text);
  for (let before = -1; before !== clocked.size; ) {
    before = clocked.size;
    let fn;
    for (const line of lines) {
      const named = /(?:function\s+([\w$]+)|([\w$]+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[\w$]+)\s*=>)/.exec(line)?.slice(1).find(Boolean);
      fn = named ?? (/=>\s*\{|function\s*\(/.test(line) ? undefined : fn);
      const set = /(\[[^\]]*\]|\{[^}]*\}|[\w$]+)\s*=(?![=>])([^;]*)/.exec(line);
      if (set && takes(set[2])) for (const name of set[1].match(/[\w$]+/g)) clocked.add(name);
      if (fn && /\breturn\b/.test(line) && takes(line.replace(/^.*?\breturn\b/, ""))) clocked.add(fn);
    }
  }
  const term = `(?:${CLOCK}${clocked.size ? `|(?<![\\w$.])(?:${[...clocked].join("|")})(?![\\w$])` : ""})`;
  const number = String.raw`[\d_.]+`;
  const under = new RegExp(`${term}[^<>&|,;?]*?<=?\\s*${number}\\s*(?=[),;]|&&|\\|\\||$)|(?:^|[,(;]|&&|\\|\\|)\\s*${number}\\s*>=?[^<>&|,;?]*?${term}[^<>&|,;?]*`, "g");
  const ratio = new RegExp(`/\\s*\\(*\\s*${term}`);
  lines.forEach((line, i) => {
    const comparisons = [...line.matchAll(under)];
    if (!comparisons.some(([comparison]) => !ratio.test(comparison))) return;
    if (marked[i]) timingOk++;
    else problems.push(`scripts/${f}:${i + 1}: a test holds a wall-clock or CPU time under a fixed number, so a busy machine can break it. Instead, ${FIX}.`);
  });
}

for (const f of unrunTestFiles(ROOT)) problems.push(`${f}: no test command runs it; npm test and npm run test:browser run each scripts/*.test.mjs, so move it into scripts/`);
problems.push(...setupProblems(ROOT));

for (const dir of pluginDirs) {
  for (const file of filesUnder(join(ROOT, dir))) {
    const rel = file.slice(ROOT.length + 1);
    if (expected && !expected.has(rel)) problems.push(`${rel}: not in the package; run npm run build`);
  }
}

if (problems.length) failOnProblems();
console.log(`✓ all checks pass (${timingOk} timing ${timingOk === 1 ? "bound carries" : "bounds carry"} "timing-ok:")`);
