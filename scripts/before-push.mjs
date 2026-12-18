import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { testFiles } from "./test-commands.mjs";

const PHRASE_WORDS = 5;
const SHARED_NAME = 3;
const LIMITS = ["scripts/check.mjs", "scripts/start-text.mjs"];
const USAGE = "usage: node scripts/before-push.mjs [--base <commit>] [--list]";
const WATCHER_FIXTURE = "scripts/fixtures/quiet-board.mjs";
const PROBE_ANSWERS = new Map([[0, "on"], [11, "off"]]);

const git = (root, ...args) => {
  const run = spawnSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });
  if (run.status !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr.trim()}`);
  return run.stdout;
};
const lines = (text) => text.split("\n").filter(Boolean);
const paths = (text) => text.split("\0").filter(Boolean);
const readText = (path) => {
  const text = statSync(path, { throwIfNoEntry: false })?.isFile() ? readFileSync(path, "utf8") : "";
  return text.includes("\0") ? "" : text;
};
const words = (text) => text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
const phrases = (text) => {
  const all = words(text), set = new Set();
  for (let k = 0; k + PHRASE_WORDS <= all.length; k++) set.add(all.slice(k, k + PHRASE_WORDS).join(" "));
  return set;
};
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function changedFiles(root, base) {
  return [...new Set([...paths(git(root, "diff", "--name-only", "-z", "--no-renames", base)), ...paths(git(root, "ls-files", "-z", "--others", "--exclude-standard"))])].sort();
}

export function nameOf(path, tracked) {
  const parts = path.split("/");
  for (let k = parts.length - 1; k > 0; k--) {
    const tail = parts.slice(k).join("/");
    if (tracked.filter((file) => file === tail || file.endsWith(`/${tail}`)).length <= SHARED_NAME) return tail;
  }
  return path;
}

const CODE = /\.(?:[cm]?js|ts)$/;
const TEST = /(?:\.test|-tests)\.mjs$/;
const textOf = (path, text) => CODE.test(path)
  ? [...text.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)].map((m) => m[1] ?? m[2] ?? m[3]).flatMap((s) => s.split(/\$\{[^}]*\}/)).filter((s) => !/[;{}]|=>/.test(s))
  : [text];
const phrasesOf = (path, text) => new Set(textOf(path, text).flatMap((part) => [...phrases(part)]));

export function removedPhrases(root, base, changed) {
  const now = new Set(changed.flatMap((path) => [...phrasesOf(path, readText(join(root, path)))]));
  return changed.filter((path) => !TEST.test(path)).flatMap((path) => {
    const old = spawnSync("git", ["show", `${base}:${path}`], { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });
    const was = old.status === 0 && !old.stdout.includes("\0") ? old.stdout : "";
    return [...phrasesOf(path, was)].filter((phrase) => !now.has(phrase)).map((phrase) => ({ path, phrase }));
  });
}

function bodyOf(root, body, scratch) {
  const out = join(scratch, `${basename(body)}.json`);
  const run = spawnSync(process.execPath, [join(root, "scripts/test-list.mjs"), join(root, body), out], { cwd: root, encoding: "utf8", env: { ...process.env, HOME: scratch, SAGE_HOME: join(scratch, "sage") } });
  const text = readText(join(root, body));
  const tests = run.status === 0 ? JSON.parse(readFileSync(out, "utf8")) : [];
  if (!tests.length || tests.some(({ source }) => typeof source !== "string")) return { shared: text, tests: [] };
  return { shared: tests.reduce((rest, { source }) => rest.replace(source, ""), text), tests };
}

function helperText(root, file, sharedOf, seen = new Set()) {
  if (seen.has(file)) return "";
  seen.add(file);
  const text = readText(join(root, file));
  const helpers = [...text.matchAll(/from\s+["'](\.\/[^"']+)["']|import\(?\s*["'](\.\/[^"']+)["']/g)]
    .map((m) => join(dirname(file), m[1] ?? m[2]))
    .filter((path) => /^scripts\/(?:fixtures\/.+|[\w-]+-tests\.mjs)$/.test(path));
  return [text, ...helpers.map((path) => sharedOf(path) ?? helperText(root, path, sharedOf, seen))].join("\n");
}

export function selectTests(root, base, changed, scratch = mkdtempSync(join(tmpdir(), "before-push-"))) {
  const tracked = paths(git(root, "ls-files", "-z"));
  const bodies = new Map();
  const partOf = (file) => {
    const [, name, number] = /^scripts\/([\w-]+)-(\d+)\.test\.mjs$/.exec(file) ?? [];
    const body = `scripts/${name}-tests.mjs`;
    if (!name || !tracked.includes(body)) return undefined;
    if (!bodies.has(body)) bodies.set(body, bodyOf(root, body, scratch));
    const count = tracked.filter((path) => new RegExp(`^scripts/${escape(name)}-\\d+\\.test\\.mjs$`).test(path)).length;
    const { shared, tests } = bodies.get(body);
    return { body, shared, tests: tests.filter((_, k) => k % count === number - 1) };
  };
  const names = changed.map((path) => ({ path, pattern: new RegExp(`(?<![\\w.-])${escape(nameOf(path, tracked))}(?![\\w-])`) }));
  const removed = removedPhrases(root, base, changed);
  const { test, browser } = testFiles(root);
  const limits = LIMITS.map((path) => new RegExp(`(?<![\\w.-])${escape(basename(path))}(?![\\w-])`));
  const why = (text) => {
    const named = names.find(({ pattern }) => pattern.test(text));
    if (named) return `names ${named.path}`;
    const said = phrases(text), read = removed.find(({ phrase }) => said.has(phrase));
    if (read) return `reads "${read.phrase}", which ${read.path} no longer has`;
    return limits.some((pattern) => pattern.test(text)) ? "runs the size limits of npm run check, which a copy with more text can cross" : undefined;
  };
  const pick = (file) => {
    if (changed.includes(file)) return { why: "changed on this branch" };
    const part = partOf(file);
    const whole = why(helperText(root, file, (path) => (path === part?.body ? part.shared : undefined)));
    if (whole) return { why: whole };
    const hits = (part?.tests ?? []).map(({ name, source }) => ({ name, why: why(source) })).filter((hit) => hit.why);
    return hits.length ? { why: `${hits[0].why}, in ${hits.length} of its tests`, only: hits.map((hit) => hit.name) } : undefined;
  };
  return [...test, ...browser].map((file) => ({ file, ...pick(file) })).filter((p) => p.why);
}

export function ciShard(root, file) {
  const matrix = /shard:\s*\[([\d,\s]+)\]/.exec(readText(join(root, ".github/workflows/check.yml")));
  const { test } = testFiles(root), k = test.indexOf(file);
  return matrix && k >= 0 ? `${(k % matrix[1].split(",").length) + 1}/${matrix[1].split(",").length}` : undefined;
}

const seconds = (start) => `${((Date.now() - start) / 1000).toFixed(1)} s`;

function runOne(root, logs, command, args, env) {
  const start = Date.now(), log = join(logs, `${basename(args.at(-1)).replace(/[^\w.-]/g, "_")}.log`);
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.stderr.on("data", (chunk) => { out += chunk; });
    child.on("close", (code) => {
      writeFileSync(log, out);
      resolve({ ok: code === 0, time: seconds(start), out, tail: out.trimEnd().split("\n").slice(-30).join("\n") });
    });
  });
}

async function pool(items, size, work) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) await work(items[next++]);
  }));
}

export async function beforePush(root, { base, list = false, print = console.log } = {}) {
  const failed = [];
  const step = (ok, text, tail) => {
    print(`${ok ? "✔" : "✖"} ${text}`);
    if (!ok) failed.push(text);
    if (!ok && tail) print(tail.replace(/^/gm, "    | "));
  };
  const merge = base ? undefined : spawnSync("git", ["merge-base", "HEAD", "origin/main"], { cwd: root, encoding: "utf8" });
  if (merge && merge.status !== 0) {
    step(false, "no merge base with origin/main: run git fetch origin, or pass --base <commit>");
    return { failed };
  }
  const from = base ?? merge.stdout.trim();
  const logs = mkdtempSync(join(tmpdir(), "before-push-"));
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.TEST_SHARD;
  if (!list) {
    for (const name of ["build", "check"]) {
      const done = await runOne(root, logs, process.execPath, [`scripts/${name}.mjs`], env);
      step(done.ok, `npm run ${name} (${done.time})`, done.tail);
      if (name === "build" && !done.ok) return { failed, logs };
    }
  }
  const changed = changedFiles(root, from);
  const picked = selectTests(root, from, changed, logs);
  print(`${changed.length} files changed since ${from.slice(0, 12)}; ${picked.length} test files read them:`);
  if (list) {
    for (const { file, why } of picked) print(`  ${file}: ${why}`);
    return { failed, logs, picked };
  }
  const watching = picked.filter((p) => {
    const imported = new Set();
    helperText(root, p.file, () => undefined, imported);
    return imported.has(WATCHER_FIXTURE);
  });
  const events = watching.length ? PROBE_ANSWERS.get(spawnSync(process.execPath, ["scripts/file-events.mjs"], { cwd: root, env, stdio: "ignore", timeout: 30_000 }).status) ?? "no answer" : "on";
  const files = watching.map((p) => p.file).join(", ");
  if (events === "off") print(`- native file events are off here: this run skips the test files that watch real folders, and CI runs them: ${files}`);
  else if (events === "no answer") print(`- the file event probe (scripts/file-events.mjs) gave no answer (its 30 s limit or an error), so this run runs the test files that watch real folders: ${files}`);
  let browserReady;
  const noBrowser = (out) => out.includes("Browser prerequisite:") && !(browserReady ??= spawnSync(process.execPath, ["scripts/browser-prerequisite.mjs", "check"], { cwd: root, env, stdio: "ignore" }).status === 0);
  await pool(events === "off" ? picked.filter((p) => !watching.includes(p)) : picked, Math.max(1, Math.floor(availableParallelism() / 2)), async (p) => {
    const shard = ciShard(root, p.file);
    const only = (p.only ?? []).flatMap((name) => ["--test-name-pattern", `^${escape(name)}$`]);
    const done = await runOne(root, logs, process.execPath, ["--test", ...only, p.file], shard ? { ...env, TEST_SHARD: shard } : env);
    if (!done.ok && noBrowser(done.out)) return print(`- ${p.file}: skipped, no pinned browser (node scripts/browser-prerequisite.mjs setup); CI's static job runs it. It ${p.why}`);
    step(done.ok, `${p.file} (${done.time}): ${p.why}`, done.tail);
  });
  const open = lines(git(root, "status", "--porcelain"));
  step(!open.length, open.length ? `no commit holds ${open.length} of the changes (git status), so a push would not carry what this run tested: commit them` : "every change is in a commit");
  print(failed.length ? `FAIL: ${failed.length} failed. Logs: ${logs}` : `PASS. Logs: ${logs}`);
  return { failed, logs, picked };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2), options = {};
  for (let k = 0; k < args.length; k++) {
    if (args[k] === "--list") options.list = true;
    else if (args[k] === "--base" && args[k + 1]) options.base = args[++k];
    else {
      console.error(USAGE);
      process.exit(2);
    }
  }
  const { failed } = await beforePush(join(import.meta.dirname, ".."), options);
  process.exit(failed.length ? 1 : 0);
}
