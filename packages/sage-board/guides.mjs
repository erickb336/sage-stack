import { closeSync, constants, existsSync, fstatSync, openSync, readFileSync, readSync } from "node:fs";
import { basename, dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { PRINCIPLE, ROLES, ROLE_PRINCIPLES, guideFiles, guideUse, mondays, providerOf, renderChiefInstructions, renderRoleInstructions, time, unseen } from "../sage-core/index.mjs";

const RECORD = "guides.jsonl", RECORD_MAX = 16 << 20, CHIEF = "chief-of-staff", WORDS_STEP = 50;
const PLAYBOOKS = join("core", "references", "playbooks") + sep, OWN_OF_PROVIDER = join("skills", "sage") + sep;
const PROVIDERS = [["claude", ".claude-plugin"], ["codex", ".codex-plugin"]];

export const pluginRoot = () => ["..", "../../plugins/sage"].map(path => fileURLToPath(new URL(path, import.meta.url))).find(root => PROVIDERS.some(([, folder]) => existsSync(join(root, folder, "plugin.json")))) ?? null;

const kindOf = (file, name) => name.startsWith(PRINCIPLE) ? "Principles" : basename(file) === "SKILL.md" ? "Skills" : file.startsWith(PLAYBOOKS) ? "Playbooks" : "Other guides";
export function pluginGuides(root, seenOf) {
  try {
    const [provider, folder] = PROVIDERS.find(([, folder]) => existsSync(join(root, folder, "plugin.json"))), files = guideFiles(root), seen = seenOf(provider, [...files.values()]);
    return { root, provider, repository: JSON.parse(readFileSync(join(root, folder, "plugin.json"), "utf8")).repository ?? null,
      list: [...files].map(([file, name]) => ({ name, file, kind: kindOf(file, name), since: time(seen[name]), notCounted: provider === "codex" && file.startsWith(OWN_OF_PROVIDER) ? "Only Codex agents open it." : null })).sort((a, b) => a.name.localeCompare(b.name, "en")) };
  } catch { return null; }
}

const FRONT = /^---\n([\s\S]*?)\n---\n/, GENERATED = /^\s*<!--[\s\S]*?-->\s*/, named = name => `${name.charAt(0).toUpperCase()}${name.slice(1).replaceAll("-", " ")}`;
export function guideText({ root }, { name, file }) {
  let all;
  try { all = readFileSync(join(root, file), "utf8"); } catch { return { title: named(name.replace(PRINCIPLE, "")), about: null, text: null }; }
  const front = FRONT.exec(all), text = all.slice(front?.[0].length ?? 0).replace(GENERATED, ""), said = /^description: (.+)$/m.exec(front?.[1] ?? "")?.[1];
  const title = /^# (.+)$/m.exec(text)?.[1] ?? named(name), about = said?.startsWith("\"") ? JSON.parse(said) : said ?? text.split(/\n\s*\n/).find(part => part.trim() && !part.startsWith("#"));
  return { title, about: about?.startsWith(`${title}. `) ? about.slice(title.length + 2) : about, text };
}

export const STARTERS = [CHIEF, ...ROLES];
function renderedRole({ root }, role) {
  const bindings = name => JSON.parse(readFileSync(join(root, `${name}-bindings.json`), "utf8"));
  if (role === CHIEF) return renderChiefInstructions(bindings("chief"));
  const all = bindings("role");
  return renderRoleInstructions(role, { ...all.common, ...all[role] });
}
const ASKERS = ["implementer", "designer", "arena-judge", "lead"];
const codexPart = ({ provider, root }, name) => provider === "codex" && name ? [readFileSync(join(root, OWN_OF_PROVIDER, "references", `${name}.md`), "utf8").trim()] : [];
export function startText(plugin, role) {
  try {
    const own = plugin.provider === "claude" ? readFileSync(join(plugin.root, "agents", `${role}.md`), "utf8").replace(FRONT, "") : renderedRole(plugin, role);
    return [own, ...codexPart(plugin, role === "lead" && "lead-steps"), ...ROLE_PRINCIPLES[role].map(name => guideText(plugin, plugin.list.find(guide => guide.name === PRINCIPLE + name)).text),
      ...codexPart(plugin, role !== CHIEF && (ASKERS.includes(role) ? "approvals" : "sandbox-refusal"))].join("\n\n");
  } catch { return null; }
}
const wordsIn = text => text && Math.round(text.split(/\s+/).length / WORDS_STEP) * WORDS_STEP;

function readRecord(dir) {
  let fd;
  try { fd = openSync(join(dir, RECORD), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); } catch (error) { return error.code === "ENOENT" ? "" : null; }
  try {
    const stat = fstatSync(fd), size = Math.min(stat.size, RECORD_MAX), bytes = Buffer.alloc(size);
    return stat.isFile() ? bytes.subarray(0, readSync(fd, bytes, 0, size, stat.size - size)).toString("utf8") : null;
  } catch { return null; } finally { closeSync(fd); }
}

export function guidesAnswer({ plugin, model, dirOf, key, now }) {
  if (!plugin) return { guides: null };
  const scope = model.projects.filter(project => key ? project.key === key : !project.archived), books = new Map();
  for (const task of model.tasks) {
    if (task.moved || !scope.some(project => project.key === task.group)) continue;
    const book = books.get(task.project) ?? books.set(task.project, { dir: dirOf(task), runs: [] }).get(task.project);
    for (const run of task.runs) if (time(run.ended) !== null) book.runs.push({ id: run.id, role: run.role, task: task.key, ended: time(run.ended), codex: providerOf(run, task) === "codex" });
  }
  const read = [...books.values()].map(({ dir, runs }) => ({ runs, record: dir ? readRecord(dir) : "" })), known = new Map(plugin.list.map(guide => [guide.name, guide]));
  const use = guideUse({ guides: plugin.list, books: read.map(book => ({ ...book, record: book.record ?? "" })), now, weeks: mondays(now).slice(0, -1), complete: !unseen(scope, "runs") && read.every(({ record }) => record !== null) });
  return { ...use, provider: plugin.provider, ownWork: model.tasks.some(task => !task.archived && task.repository !== null && task.repository === plugin.repository),
    guides: use.guides.map(guide => { const { title, about, text } = guideText(plugin, known.get(guide.name)); return { ...guide, title, about, file: known.get(guide.name).file, gone: text === null }; }),
    starts: STARTERS.map(role => ({ role, words: wordsIn(startText(plugin, role)), principles: ROLE_PRINCIPLES[role].map(name => PRINCIPLE + name) })) };
}
