import { createRequire } from "node:module";
import { posix } from "node:path";
import { defaultBranch, readLocalGit } from "./local-git.mjs";

const NAMES = ["readme", "changelog", "license", "contributing"];
const PAGES = ["md", "rst", "adoc", "png", "jpg", "jpeg", "gif", "webp", "avif", "svg"], TEXT = ["md", "txt", "rst", "adoc"];
const WIDE = ["x.mjs", "src/x.py", ".github/workflows/ci.yml"];
const AGENT_TEXT = /(?:^|\/)(?:agents(?:\.override)?|claude(?:\.local)?|\.claude\/rules\/.+)\.md$/i, FRONTMATTER = /^---\s*\n([\s\S]*?)---\s*\n?/;
const NEVER = ["100755", "120000", "160000"];
export const DOCS_RULE = "a .md, .rst, .adoc or picture file under a docs folder, or a README, CHANGELOG, LICENSE or CONTRIBUTING file with no extension or a .md, .txt, .rst or .adoc one; never an instruction file of the agents (AGENTS.md, AGENTS.override.md, CLAUDE.md, CLAUDE.local.md or a .claude/rules file), a file that one of them imports with @, an executable file, a symlink or a file in a dot folder";

function globPattern(glob) {
  let out = "";
  for (let i = 0; i < glob.length; i++) {
    if (glob.startsWith("**/", i)) (out += "(?:.*/)?"), (i += 2);
    else if (glob.startsWith("**", i)) (out += ".*"), (i += 1);
    else if (glob[i] === "*") out += "[^/]*";
    else if (glob[i] === "?") out += "[^/]";
    else out += glob[i].replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${out}$`);
}

export const globsOf = (text) => String(text ?? "").split(",").map((glob) => glob.trim()).filter(Boolean);

export function docsPathsProblem(text) {
  const globs = globsOf(text), patterns = globs.map(globPattern);
  return globs.length > 0 && WIDE.every((path) => patterns.some((glob) => glob.test(path)))
    && `the value ${JSON.stringify(globs.join(","))} matches every file, so every pull request would merge with no review`;
}

function isDoc(path, globs) {
  const folders = path.split("/"), name = folders.pop().toLowerCase(), dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1) : "", stem = dot > 0 ? name.slice(0, dot) : name;
  if (AGENT_TEXT.test(path) || folders.some((folder) => folder.startsWith("."))) return false;
  if (globs.some((glob) => glob.test(path))) return true;
  return (folders.includes("docs") && PAGES.includes(ext)) || (NAMES.includes(stem) && (dot < 0 || TEXT.includes(ext)));
}

function rawFiles(text) {
  const out = [], parts = text.split("\0");
  for (let i = 0; i < parts.length; i++) {
    if (!parts[i].startsWith(":")) continue;
    const modes = parts[i].slice(1).split(" ", 2);
    out.push([parts[++i], modes]);
  }
  return out;
}

function importsOf(text) {
  if (!text.includes("@") || text.includes("\0")) return [];
  const { pinned, importWords } = createRequire(import.meta.url)("./import-words.mjs");
  if (!pinned) throw Error("not the pinned Markdown lexer");
  return importWords(text.slice(FRONTMATTER.exec(text)?.[0].length ?? 0)).flatMap((word) => [word, word.replace(/[.,;:!?)\]]+$/, "")]);
}

function textsOf(git, files) {
  const bytes = git(["cat-file", "--batch"], files.map(({ id }) => `${id}\n`).join(""));
  let at = 0;
  return files.map(({ id }) => {
    const from = bytes.indexOf(10, at) + 1, [object, type, size] = bytes.toString("ascii", at, from).trim().split(" ");
    if (object !== id || type !== "blob") throw Error(`git gave no text of ${id}`);
    at = from + Number(size) + 1;
    return bytes.toString("utf8", from, at - 1);
  });
}

function agentTexts(git, main) {
  const files = new Map(), found = new Set();
  for (const row of git(["ls-tree", "-r", "-z", "--full-tree", main]).toString().split("\0").filter(Boolean)) {
    const [, mode, id, path] = /^(\d+) \w+ (\w+)\t([\s\S]+)$/.exec(row), name = path.toLowerCase();
    files.set(name, [...(files.get(name) ?? []), { path, mode, id }]);
  }
  for (let next = [...files.keys()].filter((name) => AGENT_TEXT.test(name)); next.length;) {
    for (const name of next) found.add(name);
    const read = next.flatMap((name) => files.get(name) ?? []).filter(({ mode }) => mode !== "160000");
    const links = textsOf(git, read).flatMap((text, i) => (read[i].mode === "120000" ? [text] : importsOf(text))
      .filter((to) => !/^~?\//.test(to)).map((to) => posix.join(posix.dirname(read[i].path), to).toLowerCase()));
    for (const name of links) for (let up = posix.dirname(name); up !== "."; up = posix.dirname(up))
      if (files.get(up)?.some(({ mode }) => mode === "120000")) throw Error(`${name} goes through a symlink`);
    next = [...new Set(links)].filter((name) => !found.has(name));
  }
  return found;
}

export function docsOnly(project, sha, docsPaths, mergedInto) {
  if (docsPaths !== undefined && (typeof docsPaths !== "string" || docsPathsProblem(docsPaths))) return null;
  let files, commits, branch, only;
  const globs = globsOf(docsPaths).map(globPattern);
  try {
    const git = (...args) => readLocalGit(project, args).toString();
    branch = defaultBranch(project);
    if (!branch) return null;
    const main = mergedInto ?? branch.sha;
    const base = git("merge-base", main, sha).trim(), raw = ["--raw", "-z", "--no-renames", "--no-abbrev", "--ignore-submodules=none"];
    files = rawFiles(git("diff", ...raw, base, sha, "--"));
    commits = rawFiles(git("log", ...raw, "--no-merges", "--format=", `${base}..${sha}`, "--"));
    const changed = [...files, ...commits];
    only = files.length > 0 && changed.every(([path, modes]) => !modes.some((mode) => NEVER.includes(mode)) && isDoc(path, globs));
    if (only) {
      const read = agentTexts((args, input) => readLocalGit(project, args, input), main);
      only = !changed.some(([path]) => read.has(path.toLowerCase()));
    }
  } catch {
    return null;
  }
  return { only, count: files.length, extra: globs.length > 0, sha, name: branch.name };
}

export const docsNote = ({ sha, count, extra, name }, late = []) =>
  `${sha.slice(0, 7)} is docs-only: ${count === 1 ? "the one file" : `each of the ${count} files`} that it changes since its merge base with ${name} is ${extra ? "a match of the project's docs_paths or " : ""}${DOCS_RULE}. So it needs checks-pass, and lint-pass when the project lints, and ${late.length ? `each of its clean cycles needs only ${late.join(" and ")}, which the chief added to the task` : "no review cycle"}.`;
