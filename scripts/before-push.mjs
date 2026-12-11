import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { testFiles } from "./test-commands.mjs";

const PHRASE_WORDS = 5;
const SHARED_NAME = 3;
const LIMITS = ["scripts/check.mjs", "scripts/start-text.mjs"];
const USAGE = "usage: node scripts/before-push.mjs [--base <commit>] [--list]";

const git = (root, ...args) => {
  const run = spawnSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });
  if (run.status !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr.trim()}`);
  return run.stdout;
};
const lines = (text) => text.split("\n").filter(Boolean);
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
  return [...new Set([...lines(git(root, "diff", "--name-only", "--no-renames", base)), ...lines(git(root, "ls-files", "--others", "--exclude-standard"))])].sort();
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
  const tests = run.status === 0 ? JSON.parse(readFileSync(out, "utf8")).map((call) => call.source) : [];
  if (!tests.length || tests.some((source) => typeof source !== "string")) return { shared: text, tests: [] };
  return { shared: tests.reduce((rest, source) => rest.replace(source, ""), text), tests };
}

function helperText(root, file, parts, seen = new Set()) {
  if (seen.has(file)) return "";
  seen.add(file);
  const text = readText(join(root, file));
  const helpers = [...text.matchAll(/from\s+["'](\.\/[^"']+)["']|import\(?\s*["'](\.\/[^"']+)["']/g)]
    .map((m) => join(dirname(file), m[1] ?? m[2]))
    .filter((path) => /^scripts\/(?:fixtures\/.+|[\w-]+-tests\.mjs)$/.test(path));
  return [text, ...helpers.map((path) => parts(file, path) ?? helperText(root, path, parts, seen))].join("\n");
}

export function selectTests(root, base, changed, scratch = mkdtempSync(join(tmpdir(), "before-push-"))) {
  const tracked = lines(git(root, "ls-files"));
  const bodies = new Map();
  const parts = (file, body) => {
    const part = /^scripts\/([\w-]+)-(\d+)\.test\.mjs$/.exec(file);
    if (!part || body !== `scripts/${part[1]}-tests.mjs`) return undefined;
    if (!bodies.has(body)) bodies.set(body, bodyOf(root, body, scratch));
    const count = tracked.filter((path) => new RegExp(`^scripts/${escape(part[1])}-\\d+\\.test\\.mjs$`).test(path)).length;
    const { shared, tests } = bodies.get(body);
    return [shared, ...tests.filter((_, k) => k % count === part[2] - 1)].join("\n");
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
  return [...test, ...browser].map((file) => ({ file, browser: browser.includes(file), why: why(helperText(root, file, parts)) })).filter((p) => p.why);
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
      resolve({ ok: code === 0, time: seconds(start), log, tail: out.trimEnd().split("\n").slice(-30).join("\n") });
    });
  });
}

async function pool(items, size, work) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const k = next++;
      results[k] = await work(items[k]);
    }
  }));
  return results;
}

export async function beforePush(root, { base, list = false, print = console.log } = {}) {
  const from = base ?? git(root, "merge-base", "HEAD", "origin/main").trim();
  const logs = mkdtempSync(join(tmpdir(), "before-push-"));
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.TEST_SHARD;
  const failed = [];
  const step = (ok, text, tail) => {
    print(`${ok ? "✔" : "✖"} ${text}`);
    if (!ok) failed.push(text);
    if (!ok && tail) print(tail.replace(/^/gm, "    | "));
  };
  if (!list) {
    for (const name of ["build", "check"]) {
      const done = await runOne(root, logs, process.execPath, [`scripts/${name}.mjs`], env);
      step(done.ok, `npm run ${name} (${done.time})`, done.tail);
      if (name === "build" && !done.ok) return { failed, logs };
    }
  }
  const changed = changedFiles(root, from);
  const picked = selectTests(root, from, changed);
  print(`${changed.length} files changed since ${from.slice(0, 12)}; ${picked.length} test files read them:`);
  if (list) {
    for (const { file, why } of picked) print(`  ${file}: ${why}`);
    return { failed, logs, picked };
  }
  const browserReady = !picked.some((p) => p.browser) || spawnSync(process.execPath, ["scripts/browser-prerequisite.mjs", "check"], { cwd: root, env, stdio: "ignore" }).status === 0;
  const runs = await pool(picked, Math.max(1, Math.floor(availableParallelism() / 2)), async (p) => {
    if (p.browser && !browserReady) return { skipped: true };
    const shard = p.browser ? undefined : ciShard(root, p.file);
    return runOne(root, logs, process.execPath, ["--test", p.file], shard ? { ...env, TEST_SHARD: shard } : env);
  });
  picked.forEach((p, k) => {
    if (runs[k].skipped) print(`- ${p.file}: skipped, no pinned browser (node scripts/browser-prerequisite.mjs setup); CI's static job runs it. It ${p.why}`);
    else step(runs[k].ok, `${p.file} (${runs[k].time}): ${p.why}`, runs[k].tail);
  });
  const open = lines(git(root, "status", "--porcelain"));
  step(!open.length, open.length ? `no commit holds ${open.length} of the changes (git status), so a push would not carry what this run tested: commit them` : "every change is in a commit");
  print(failed.length ? `FAIL: ${failed.length} failed. Logs: ${logs}` : `PASS. Logs: ${logs}`);
  return { failed, logs, picked };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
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
