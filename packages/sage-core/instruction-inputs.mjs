import { createHash } from "node:crypto";
import { posix } from "node:path";
import { readFileSync } from "node:fs";
import { defaultBranch, mergedTree, NO_BASE_BRANCH, NO_DEFAULT_BRANCH, readLocalGit } from "./local-git.mjs";
import { parseToml } from "./toml.mjs";
import { fillRoleText, VERDICT_ROLES } from "./roles.mjs";
import { createRequire } from "node:module";

const FRONTMATTER = /^---\s*\n([\s\S]*?)---\s*\n?/;
let reader;
const importWords = markdown => {
  try { reader ??= createRequire(import.meta.url)("./import-words.mjs"); }
  catch (error) { reader = error.code === "ERR_REQUIRE_ESM" ? { cause: "sage needs Node 20.19 or later, or 22.12 or later; you run " + process.version } : {}; }
  if (!reader.pinned) throw Error("no Markdown lexer", { cause: reader.cause ?? "install the pinned marked package (npm ci), or use the built plugin" });
  return reader.importWords(markdown.slice(FRONTMATTER.exec(markdown)?.[0].length ?? 0));
};

const inputMap = name => JSON.parse(readFileSync(new URL(`../instruction-inputs/${name}.json`, import.meta.url), "utf8"));
const INSTALLED = [inputMap("codex"), inputMap("claude")];

const MANIFEST = ".sage/instruction-inputs.json";
const sha = value => createHash("sha256").update(value).digest("hex");
const PRINCIPLE_TABLE = /^export const ROLE_PRINCIPLES = Object\.freeze\(\{([\s\S]*?)^\}\);\n?/m;
const text = value => typeof value === "string" && value.length > 0 && value.length < 1024 && !/[\x00-\x1f]/.test(value);
const safePath = value => text(value) && !value.includes("\\") && !value.startsWith("/") && value.split("/").every(s => s && s !== ".." && s !== ".");
const directory = path => posix.dirname(path);
const body = lines => (FRONTMATTER.exec(lines.join("\n"))?.[0] ?? "").split("\n").length - 1;
const exclusions = data => {
  const paths = data.excludeImports ?? [];
  if (!Array.isArray(paths) || paths.length > 1024 || !paths.every(safePath)) throw Error("expected excludeImports to be a list of repository paths");
  return new Set(paths);
};
function* ancestors(scope) {
  for (;;) {
    yield scope;
    if (scope === ".") return;
    scope = directory(scope);
  }
}
const tree = (git, rev) => {
  const entries = git(["ls-tree", "--full-tree", "-lrz", rev]).toString().split("\0").filter(Boolean);
  return new Map(entries.map(row => {
    const cut = row.indexOf("\t"), [mode, , id, size] = row.slice(0, cut).split(/\s+/);
    return [row.slice(cut + 1), { mode, id, size: Number(size) }];
  }));
};

function readBlobs(git, files, paths, cache) {
  const pending = new Map();
  for (const path of paths) {
    const file = files.get(path);
    if (!file?.mode.startsWith("100") || cache.has(file.id)) continue;
    if (file.size > (2 << 20)) cache.set(file.id, Error("instruction input exceeds 2 MiB"));
    else pending.set(file.id, file.size);
  }
  const blobs = [...pending];
  for (let at = 0; at < blobs.length;) {
    const ids = [];
    let length = 0;
    while (at < blobs.length && length < (8 << 20)) {
      const [id, size] = blobs[at++];
      ids.push(id);
      length += size + 64;
    }
    const bytes = git(["cat-file", "--batch"], ids.join("\n") + "\n");
    let offset = 0;
    for (const id of ids) {
      const end = bytes.indexOf(10, offset), [object, type, size] = bytes.toString("ascii", offset, end).split(" ");
      if (object !== id || type !== "blob" || Number(size) !== pending.get(id)) throw Error("incomplete instruction blob " + id);
      offset = end + 1;
      try { cache.set(id, new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(offset, offset + Number(size)))); }
      catch { cache.set(id, Error("instruction input is not UTF-8")); }
      offset += Number(size) + 1;
    }
  }
}

function outsideFences(lines) {
  let fence = "";
  return lines.map(line => {
    const [, marker = "", info = ""] = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line) ?? [];
    if (!fence && marker && !(marker[0] === "`" && info.includes("`"))) { fence = marker; return false; }
    if (fence && marker[0] === fence[0] && marker.length >= fence.length && !info.trim()) { fence = ""; return false; }
    return !fence;
  });
}

function sectionRange(lines, open, heading, skipFront) {
  if (!heading) return [skipFront ? body(lines) : 0, lines.length];
  const level = (line, i) => open[i] && /^#{1,6} /.test(line) ? line.indexOf(" ") : 0;
  const found = lines.flatMap((line, i) => level(line, i) && line.replace(/^#{1,6} /, "").trim() === heading ? [i] : []);
  if (found.length !== 1) return null;
  const from = found[0] + 1, depth = level(lines[from - 1], from - 1);
  const next = lines.findIndex((line, i) => i >= from && level(line, i) && level(line, i) <= depth);
  return [from, next < 0 ? lines.length : next];
}

const mapPath = adapter => `${adapter.pluginRoot}/instruction-inputs/${adapter.provider}.json`;
function adaptersOf(files, get, problem) {
  const [codex, claude] = INSTALLED.map(adapter => {
    const file = mapPath(adapter);
    if (!files.has(file)) return adapter;
    try { return { ...adapter, ...JSON.parse(get(file)) }; }
    catch (e) { problem(file, file + ": correct the provider map: " + e.message, [file]); return adapter; }
  });
  return { codex, claude };
}

function required(path, files, adapters) {
  const targets = [], under = folder => [...files.keys()].filter(file => file.startsWith(folder) && file !== path && file.endsWith(".md"));
  if (posix.basename(path) === "SKILL.md") targets.push(...under(directory(path) + "/"));
  for (const { pluginRoot: root, requires = {} } of Object.values(adapters)) if (path.startsWith(root + "/"))
    for (const target of requires[path.slice(root.length + 1)] ?? [])
      targets.push(...(target.endsWith("/") ? under(root + "/" + target) : [root + "/" + target]));
  return targets;
}

function bindings(files, get, roots, rootByteLimit, { codex, claude }, problem, loaderCode) {
  const rows = [], loaders = new Map();
  const { roleMap: ROLE_MAP, roleLoader: ROLE_LOADER, roleBindings: BINDINGS } = codex;
  const add = (provider, role, scope, path, extra = {}) => rows.push({ provider, role, scope, path, ...extra });
  for (const path of files.keys()) {
    const name = posix.basename(path), scope = directory(path);
    if (roots.includes(name)) {
      const active = parent => roots.map(root => posix.join(parent,root)).find(path => files.has(path) && (get(path)?.trim() || get(path) === undefined));
      if (active(scope) === path) {
        const used = [...ancestors(scope)].slice(1).reduce((sum, parent) => sum + Buffer.byteLength(get(active(parent)) ?? ""), 0);
        if (used < rootByteLimit) add(codex.provider, "*", scope, path, { limit: rootByteLimit - used });
      }
    }
    const claudeScope = posix.basename(scope) === ".claude" ? directory(scope) : scope;
    if (claude.roots.includes(name)) add(claude.provider, "*", claudeScope, path, { imports: true });
    if (name === claude.fallback && !path.split("/").includes(".agents") && ![...ancestors(claudeScope)].some(parent =>
      [...claude.roots, ".claude/" + claude.roots[0]].some(root => files.has(posix.join(parent, root)))))
      add(claude.provider, "*", claudeScope, path, { imports: true });
    const rules = path.indexOf(claude.rules + "/");
    if (rules >= 0 && (!rules || path[rules - 1] === "/") && path.endsWith(".md"))
      add(claude.provider, "*", path.slice(0, Math.max(0, rules - 1)) || ".", path, { activation: true, imports: true });
    if (/(?:^|\/)\.cursor\/rules\/.+\.mdc$/.test(path)) add("cursor", "*", path.split(".cursor/rules/")[0] || ".", path, { activation: true });
    if (name === "SKILL.md") for (const adapter of [codex, claude]) {
      const parent = directory(scope);
      const root = adapter.skills.find(root => parent === root || parent.endsWith("/" + root));
      if (root) add(adapter.provider, "skill/" + posix.basename(scope), parent.slice(0, -(root.length + 1)) || ".", path, { front: true });
    }
    if (scope === claude.agents && name.endsWith(".md"))
      add(claude.provider, name.slice(0,-3), ".", path, { front: true, skills: true });
  }
  if (files.has(MANIFEST)) {
    try {
      const data = JSON.parse(get(MANIFEST));
      if (!Array.isArray(data.inputs) || data.version !== 1 || data.inputs.length > 1024) throw Error("expected version 1 and an inputs list");
      exclusions(data);
      for (const [path, digest] of Object.entries(data.loaders ?? {})) {
        if (!safePath(path) || !/^[a-f0-9]{64}$/.test(digest)) throw Error("invalid loader path or SHA-256");
        loaders.set(path, digest);
      }
      for (const row of data.inputs) {
        if (!safePath(row.path) || !text(row.provider) || !text(row.role) || !(row.scope === "." || safePath(row.scope)) ||
          (row.heading !== undefined && !text(row.heading)) || (row.source !== undefined && !safePath(row.source))) throw Error("invalid input, scope, source or heading");
        const existing = rows.find(r => r.provider === row.provider && r.role === row.role && r.scope === row.scope && r.path === row.path && r.heading === row.heading);
        if (!existing) add(row.provider, row.role, row.scope, row.path, { source: row.source, heading: row.heading });
        else if (row.source) {
          if (existing.source && existing.source !== row.source) throw Error("ambiguous source for " + row.path);
          existing.source = row.source;
        }
      }
    } catch (e) { problem(MANIFEST, "correct the instruction input declaration: " + e.message); }
  }
  if (files.has(ROLE_MAP) && files.has(ROLE_LOADER)) {
    const code = (get(ROLE_MAP) ?? "").replaceAll("\r\n","\n"), table = PRINCIPLE_TABLE.exec(code)?.[1];
    const checked = [[ROLE_LOADER, (get(ROLE_LOADER) ?? "").replaceAll("\r\n","\n"), [codex.loaderDigest]], [ROLE_MAP, code.replace(PRINCIPLE_TABLE,""), codex.rendererDigests]];
    for (const [path, content, known] of checked) loaderCode.set(JSON.stringify([codex.provider, path]), { provider: codex.provider, path, digest: sha(content), known });
    const unfamiliar = checked.filter(([,content,known]) => !known.includes(sha(content)));
    if (unfamiliar.length) {
      const related = [ROLE_LOADER, ROLE_MAP, BINDINGS, ...[...files.keys()].filter(path => path.startsWith(codex.pluginRoot + "/") && path.endsWith(".md"))];
      for (const [path] of unfamiliar) if (!loaders.has(path))
        problem(path, path + ": declare the sections this role loader delivers and register its digest", related);
      return { rows, loaders };
    }
    const pattern = /^\s*(?:"([a-z-]+)"|([a-z-]+)):\s*(\[(?:\s*"[a-z-]+"\s*,?)*\]),?\s*$/;
    if (!table || !table.trim().split("\n").every(line => pattern.test(line))) {
      if (!loaders.has(ROLE_MAP)) problem(ROLE_MAP, ROLE_MAP + ": declare the sections that this role map delivers", [ROLE_LOADER]);
    }
    else for (const line of table.trim().split("\n")) {
      const [, quoted, key, list] = pattern.exec(line), role = quoted || key;
      for (const name of JSON.parse(list)) add(codex.provider, role, ".", codex.principles + name + "/SKILL.md", { front: true });
      add(codex.provider, role, ".", posix.join(codex.roles, role + ".md"), { binding: role });
      if (role === "chief-of-staff") continue;
      add(codex.provider, role, ".", posix.join(codex.roles, "report.md"), { binding: "report" });
      if (VERDICT_ROLES.includes(role)) add(codex.provider, role, ".", posix.join(codex.roles, "review-report.md"), { binding: "review-report" });
      const reference = name => add(codex.provider, role, ".", posix.join(codex.references, name));
      reference(codex.approvals.includes(role) ? "approvals.md" : "sandbox-refusal.md");
      if (role === "lead") reference("lead-steps.md");
    }
  }
  return { rows, loaders };
}

const PACKAGE_NAME = /^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9_-]*(?:@[\w.-]+)?$/;
const LINK_KINDS = { "120000": "symlink", "160000": "submodule" };
const EVERY_PATH = Symbol("any file of the change can be an import of a file whose @ words sage cannot read");

const byLetters = new WeakMap();
function lowerCaseIndex(files) {
  if (!byLetters.has(files)) {
    const index = new Map(), add = path => index.set(path.toLowerCase(), (index.get(path.toLowerCase()) ?? new Set()).add(path));
    for (const path of files.keys()) path.split("/").forEach((_, i, parts) => add(parts.slice(0, i + 1).join("/")));
    byLetters.set(files, index);
  }
  return byLetters.get(files);
}
function reachOnCaseInsensitiveDisk(git, files, path, found = new Set()) {
  const parts = path.split("/"), index = lowerCaseIndex(files);
  for (let i = 1; i <= parts.length; i++) {
    const rest = parts.slice(i).join("/");
    for (const entry of index.get(parts.slice(0, i).join("/").toLowerCase()) ?? []) {
      const { mode, id } = files.get(entry) ?? {};
      if (!mode || found.has(entry) || (rest && !LINK_KINDS[mode])) continue;
      found.add(entry);
      const target = mode === "120000" ? git(["cat-file", "blob", id]).toString() : "/";
      const next = posix.join(directory(entry), target, rest);
      if (!target.startsWith("/") && !/^\.\.(?:\/|$)/.test(next)) reachOnCaseInsensitiveDisk(git, files, next, found);
    }
  }
  return found;
}
function importHold(git, files, row) {
  if (!row.imports || !row.via) return;
  const reached = [...reachOnCaseInsensitiveDisk(git, files, row.path)], exclude = " in excludeImports in " + MANIFEST + " in its own pull request, and merge that pull request first";
  const link = reached.find(entry => LINK_KINDS[files.get(entry).mode]);
  if (link) return { dependencies: reached, why: "the import goes through the " + LINK_KINDS[files.get(link).mode] + " " + link + ", which sage cannot read; point the import at the real path, or exclude the file with excludeImports in " + MANIFEST + " in its own pull request, and merge that pull request first" };
  if (reached.length) return { dependencies: reached, why: row.via + " imports it, but the repository has only " + reached.join(" and ") + ", which differs in letter case, and Claude Code loads it only from a disk that ignores letter case: write the exact name; if the @ word is no import, put it in a code span, or list " + row.path + exclude };
  return { why: row.via + " imports it, but the repository has no such file: correct the import or add the file; if the @ word is no import, put it in a code span, or list " + row.path + exclude };
}

function snapshot(git, files, cache, importable) {
  const valueOf = path => cache.get(files.get(path)?.id);
  const get = path => typeof valueOf(path) === "string" ? valueOf(path) : undefined;
  const unknown = new Map(), problem = (path, message, dependencies = []) => unknown.set(path, { message, dependencies });
  readBlobs(git, files, [MANIFEST, ...INSTALLED.map(mapPath)], cache);
  const adapters = adaptersOf(files, get, problem), { codex, claude } = adapters;
  readBlobs(git, files, [codex.roleMap, codex.roleLoader, codex.roleBindings, codex.chiefBindings, codex.config], cache);
  const settings = get(codex.config) ?? "";
  let roots = codex.roots, rootByteLimit = codex.rootByteLimit, configIssue;
  if ([codex.fallbackKey, codex.limitKey].some(key => settings.includes(key))) {
    try {
      const config = parseToml(settings), fallback = config[codex.fallbackKey] ?? [], limit = config[codex.limitKey] ?? rootByteLimit;
      if (!Array.isArray(fallback) || !fallback.every(name => safePath(name) && !name.includes("/")) || !Number.isSafeInteger(limit) || limit < 0)
        throw Error("invalid root instruction names or size limit");
      roots = [...roots, ...fallback];
      rootByteLimit = limit;
    } catch (error) { configIssue = codex.config + ": " + error.message; }
  }
  readBlobs(git, files, [...files.keys()].filter(path => roots.includes(posix.basename(path))), cache);
  const loaderCode = new Map(), { rows, loaders } = bindings(files, get, roots, rootByteLimit, adapters, problem, loaderCode);
  if (configIssue) problem(codex.config, configIssue, [...files.keys()].filter(path => roots.includes(posix.basename(path)) || (settings.includes(codex.fallbackKey) && path.endsWith(".md"))));
  readBlobs(git, files, [...loaders.keys()], cache);
  for (const [path, digest] of loaders) {
    const value = get(path), code = value === undefined ? undefined : sha(value.replaceAll("\r\n","\n"));
    if (code !== digest) problem(path, path + ": update the loader digest and its declared inputs", [MANIFEST]);
    else loaderCode.set(JSON.stringify([MANIFEST, path]), { provider: "*", path, digest, known: [digest] });
  }
  const delivered = new Map(), seen = new Set();
  for (let start = 0; start < rows.length;) {
    const group = rows.slice(start);
    start = rows.length;
    readBlobs(git, files, group.flatMap(r => [r.path, r.source].filter(Boolean)), cache);
    for (const row of group) {
      const { path, provider, role, scope, heading } = row;
      const key = JSON.stringify([provider, role, scope, path, heading]);
      if (seen.has(key)) continue;
      seen.add(key);
      if (seen.size > 8192) throw Error("too many delivered instruction sections");
      let raw = get(path);
      const unknownAt = (why, dependencies = []) => problem(key, path + ": " + why, [path, row.via, ...dependencies].filter(Boolean));
      if (raw === undefined) {
        const hold = importHold(git, files, row);
        unknownAt(valueOf(path)?.message ?? hold?.why ?? "resolve the missing or non-regular instruction input", hold?.dependencies);
        continue;
      }
      if (!row.heading) for (const target of required(path, files, adapters))
        rows.push({ provider, role, scope, path: target, front: posix.basename(target) === "SKILL.md", via: path });
      const sourceText = raw;
      if (row.limit !== undefined && Buffer.byteLength(raw) > row.limit) raw = Buffer.from(raw).subarray(0,row.limit).toString("utf8");
      raw = raw.replaceAll("\r\n","\n");
      let sourceLines, bindingSource;
      if (row.binding) {
        const chief = row.binding === "chief-of-staff", bindingPath = chief ? codex.chiefBindings : codex.roleBindings;
        try {
          const binding = JSON.parse(get(bindingPath));
          const values = chief ? binding : { ...(["report", "review-report"].includes(row.binding) ? {} : binding.common), ...binding[row.binding] };
          const template = raw;
          raw = fillRoleText(template,values);
          sourceLines = template.split("\n").flatMap((line,i) => line.replace(/\{\{([A-Z_]+)\}\}/g, (_,key) => values[key]).split("\n").map(() => i + 1));
          bindingSource = bindingPath;
        } catch { unknownAt("resolve the role placeholders from " + bindingPath, [bindingPath]); continue; }
      }
      const lines = raw.split("\n"), front = body(lines), open = outsideFences(lines);
      const range = sectionRange(lines, open, heading, row.front || row.activation);
      if (!range) { unknownAt("select one heading named " + heading); continue; }
      const [from, to] = range;
      const activation = row.activation ? lines.slice(0, front).join("\n") : "";
      if (row.skills) {
        for (const match of lines.slice(0, front).join("\n").matchAll(/^\s*-\s+sage:([\w-]+)\s*$/gm)) {
          rows.push({ provider, role, scope, path: posix.join(claude.pluginSkills, match[1], "SKILL.md"), front: true, via: path });
        }
      }
      let canonical = path, offset = 0, canonicalText = sourceText;
      if (row.source) {
        const source = get(row.source);
        if (source === undefined) { unknownAt("resolve canonical source " + row.source, [row.source]); continue; }
        const original = source.replaceAll("\r\n","\n").split("\n"), selected = sectionRange(original, outsideFences(original), heading, row.front || row.activation);
        if (selected && original.slice(...selected).join("\n") === lines.slice(from,to).join("\n")) {
          canonical = row.source;
          canonicalText = source;
          offset = selected[0] - from;
        }
      }
      const groupKey = JSON.stringify([provider, role, scope, canonical, heading ?? "", activation]);
      let title = "", block = [], lineNo = 0, endNo = 0, header = "";
      const parts = [];
      const finish = (context = title) => {
        if (!block.length) return;
        const value = block.join("\n").trim();
        parts.push({ value, title: context, from: lineNo, to: endNo });
        block = [];
      };
      for (let i = from; i < to; i++) {
        const line = lines[i], tableRow = open[i] && /^ {0,3}\|/.test(line);
        if (open[i] && /^#{1,6} /.test(line)) { finish(); title = line; }
        if (!line.trim() || /^\s*(?:[-*+] |\d+\. )/.test(line) || tableRow) finish();
        if (tableRow && !(open[i - 1] && /^ {0,3}\|/.test(lines[i - 1] ?? ""))) header = line;
        if (line.trim()) {
          endNo = (sourceLines?.[i] ?? i + 1) + offset;
          if (!block.length) lineNo = endNo;
          block.push(line);
        }
        if (tableRow) finish(title + "\n" + header);
      }
      finish();
      delivered.set(groupKey, { path: canonical, provider, role, scope, heading, activation, bindingSource, sourceDigest: sha(canonicalText), parts });
      if (!row.imports) continue;
      let words;
      try { words = importWords(raw); }
      catch (error) { unknownAt("sage cannot read the @ imports of this file with Claude Code's Markdown grammar: " + (error.cause ?? "simplify its Markdown, such as block quotes or lists nested thousands deep"), [EVERY_PATH]); continue; }
      for (const word of words) for (const file of importable(directory(path), word)) rows.push({ provider, role, scope, path: file, imports: true, via: path });
    }
  }
  return { delivered, unknown, loaderCode };
}

export function instructionTestCommands(project, head) {
  const registry = revision => {
    const file = readLocalGit(project, ["ls-tree", "--full-tree", "-l", revision, "--", MANIFEST]).toString();
    const match = /^100[0-7]{3} blob ([0-9a-f]{40})\s+(\d+)\t/.exec(file);
    if (!match || Number(match[2]) > (1 << 20)) return new Map();
    const manifest = JSON.parse(readLocalGit(project, ["cat-file", "blob", match[1]]).toString("utf8"));
    const commands = new Map();
    if (manifest.version !== 1 || !Array.isArray(manifest.tests) || manifest.tests.length > 256) return commands;
    for (const row of manifest.tests) {
      if (!text(row?.command) || !safePath(row.suite) || commands.has(row.command)) throw Error("invalid test command registration");
      commands.set(row.command,row.suite);
    }
    return commands;
  };
  try {
    const atHead = registry(head), atMain = registry(defaultBranch(project).sha);
    return new Map([...atHead].filter(([command,suite]) => atMain.get(command) === suite));
  } catch { return new Map(); }
}

function compare(git, main, merged, found) {
  const diff = git(["diff", "--no-ext-diff", "--no-textconv", "--find-renames", "-l1024", "--name-status", "-z", main, merged, "--"]).toString().split("\0");
  const changed = new Set(), previousPath = new Map();
  for (let i = 0; i < diff.length - 1;) {
    const status = diff[i++], path = diff[i++];
    changed.add(path);
    if (status.startsWith("R")) {
      const renamed = diff[i++];
      previousPath.set(renamed,path);
      changed.add(renamed);
    }
  }
  if (!changed.size) return { ...found, duties: [] };
  const cache = new Map(), trees = [main, merged].map(rev => tree(git, rev));
  const excluded = trees.map(files => {
    readBlobs(git, files, [MANIFEST], cache);
    try { return exclusions(JSON.parse(cache.get(files.get(MANIFEST)?.id))); } catch { return new Set(); }
  });
  const counted = path => !excluded.every(paths => paths.has(path));
  const present = new Set(trees.flatMap(files => [...files.keys()]).filter(counted));
  const importable = (folder, word) => {
    const bare = word.replace(/[.,;:!?)\]]+$/, "");
    if (!bare || /^~?\//.test(bare)) return [];
    const [target, marked] = [word, bare].map(w => posix.join(folder, w)), files = [...new Set([target, marked])].filter(path => present.has(path));
    if (files.length || !counted(marked)) return files;
    return trees.some(tree => reachOnCaseInsensitiveDisk(git, tree, marked).size) || !PACKAGE_NAME.test(bare) ? [marked] : [];
  };
  const [before, after] = trees.map(files => snapshot(git, files, cache, importable));
  const unresolved = [];
  for (const [key, issue] of after.unknown) {
    if (key === MANIFEST || before.unknown.get(key)?.message !== issue.message || [key, ...issue.dependencies].some(p => p === EVERY_PATH || changed.has(p))) unresolved.push(issue.message);
  }

  const places = [];
  for (const [key, section] of after.delivered) {
    const where = JSON.parse(key);
    where[3] = previousPath.get(section.path) ?? section.path;
    const earlier = before.delivered.get(key) ?? before.delivered.get(JSON.stringify(where));
    const old = new Set(earlier?.parts.map(p => JSON.stringify([p.title, p.value])) ?? []);
    for (const part of section.parts) {
      if (old.has(JSON.stringify([part.title, part.value]))) continue;
      places.push({ id: sha(JSON.stringify([key, part.from, part.to, part.title, part.value])), path: section.path, from: part.from, to: part.to, provider: section.provider,
        role: section.role, scope: section.scope, selector: section.heading || section.activation || "", bindingSource: section.bindingSource, digest: section.sourceDigest, text: part.value });
    }
  }
  for (const [key, { provider, path, digest, known }] of after.loaderCode) {
    if (!known.includes(digest) || before.loaderCode.get(key)?.known.includes(digest)) continue;
    places.push({ id: sha(JSON.stringify([key, digest])), path, from: 1, to: 1, provider, role: "*", scope: ".", selector: "", digest,
      text: `The role loader code of ${path} (SHA-256 ${digest.slice(0, 12)}) is registered only by this change, not by the default branch, so the check cannot list what it delivers: judge what this code gives each role.` });
  }
  return { ...found, duties: dutiesByText(places), unresolved };
}

function dutiesByText(places) {
  const duties = new Map();
  for (const { text, ...place } of places) {
    const same = text.replace(/\s+/g, " ").trim();
    if (!duties.has(same)) duties.set(same, { text, places: [] });
    duties.get(same).places.push(place);
  }
  return [...duties].map(([same, duty]) => ({ id: sha(JSON.stringify([same, ...duty.places.map(place => place.id).sort()])), ...duty }));
}

export function instructionExposure(project, head, branchOrCommit) {
  try {
    if (!/^[0-9a-f]{40}$/.test(head)) throw Error("give the full reviewed commit");
    const git = (args, input) => readLocalGit(project, args, input);
    const read = args => git(args).toString().trim();
    const at = /^[0-9a-f]{40}$/.test(branchOrCommit ?? "") ? { name: branchOrCommit, sha: branchOrCommit } : defaultBranch(project, branchOrCommit);
    if (!at) throw Error(branchOrCommit ? NO_BASE_BRANCH(branchOrCommit) : NO_DEFAULT_BRANCH);
    const { name, sha: main } = at, branch = name.replace(/^origin\//, "");
    const base = read(["merge-base", main, head]), found = { main, base, head };
    if (base === main) return compare(git, main, head, found);
    return mergedTree(project, main, head, merge => {
      if (merge.conflict) throw Error(`the branch conflicts with ${name}: take in ${branch}, then check again`);
      if (merge.oldGit) throw Error(`the branch lacks the tip of ${name}, and this Git cannot merge them with the attributes of ${branch}: take in ${branch} (merge ${name} into the branch), then check again`);
      return compare(merge.git, main, merge.tree, found);
    });
  } catch (e) { return { error: ("cannot compare the instruction inputs with the base branch: " + (e.status ? "Git exit " + e.status : e.message)).replace(/[^.]$/, "$&.") }; }
}
