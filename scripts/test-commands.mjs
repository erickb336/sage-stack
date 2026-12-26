import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const SKIP = {
  ".git": "git's own files",
  ".claude": "local agent worktrees: other checkouts of this repository",
  node_modules: "installed packages",
  plugins: "the build of packages/: its test files are copies, and npm test runs their sources",
};

const BROWSER_JOB = {
  "scripts/publication-env.test.mjs": "it needs no browser, but it runs in the static CI job with the browser tests since PR 612",
};

const allTestFiles = (root, dir = "") => readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
  const path = dir ? `${dir}/${entry.name}` : entry.name;
  if (entry.isDirectory()) return Object.hasOwn(SKIP, path) || entry.name === "node_modules" ? [] : allTestFiles(root, path);
  return entry.name.endsWith(".test.mjs") ? [path] : [];
});

export function testFiles(root) {
  const files = readdirSync(join(root, "scripts")).filter((name) => name.endsWith(".test.mjs")).map((name) => `scripts/${name}`).sort();
  const browser = (file) => file.includes("browser") || Object.hasOwn(BROWSER_JOB, file);
  return { test: files.filter((file) => !browser(file)), browser: files.filter(browser) };
}

export function unrunTestFiles(root) {
  return allTestFiles(root).filter((file) => !/^scripts\/[^/]+$/.test(file)).sort();
}

export const readShard = (text) => {
  const [n, m] = (/^(\d+)\/(\d+)$/.exec(text)?.slice(1) ?? []).map(Number);
  return n >= 1 && n <= m ? [n, m] : undefined;
};

export const runsInEachShard = (file) => /^import .* from "\.\/test-split\.mjs";$/m.test(readFileSync(file, "utf8"));

const USAGE = "usage: node scripts/test-commands.mjs [browser] [--list] [--all] [--shard <n>/<m>] [--test-<option>[ <value>]]... [<file filter>]...";

const NODE_FLAGS = new Set(["--test-coverage-include-all", "--test-force-exit", "--test-only", "--test-randomize", "--test-update-snapshots"]);

function parseArgs(args, env = {}) {
  const options = { set: "test", list: false, help: false, all: false, shard: undefined, node: [], filters: [] };
  for (let k = 0; k < args.length; k++) {
    const arg = args[k];
    if (arg === "browser") options.set = "browser";
    else if (arg === "--list") options.list = true;
    else if (arg === "--help") options.help = true;
    else if (arg === "--all") options.all = true;
    else if (arg === "--shard") options.shard = args[++k] ?? "";
    else if (arg.startsWith("--test-") && !arg.startsWith("--test-shard")) {
      if (arg.includes("=") || NODE_FLAGS.has(arg)) options.node.push(arg);
      else if (k + 1 < args.length) options.node.push(arg, args[++k]);
      else return { error: `${arg} takes a value` };
    } else if (arg.startsWith("-")) return { error: `unknown option ${arg}` };
    else if (arg === "") return { error: "an empty argument is not a file filter" };
    else options.filters.push(arg);
  }
  options.shard ??= options.set === "test" ? env.TEST_SHARD : undefined;
  if (options.shard === undefined) return options;
  const shard = readShard(options.shard);
  return shard ? { ...options, shard } : { error: `--shard takes <n>/<m> with 1 <= n <= m, not "${options.shard}"` };
}

function selectFiles(files, { filters, shard }, long) {
  let k = 0;
  const sharded = shard ? files.filter((file) => long(file) || k++ % shard[1] === shard[0] - 1) : files;
  return filters.length ? sharded.filter((file) => filters.some((filter) => file.includes(filter))) : sharded;
}

const realPath = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

if (process.argv[1] && import.meta.url === pathToFileURL(realPath(process.argv[1])).href) {
  const root = join(import.meta.dirname, ".."), options = parseArgs(process.argv.slice(2), process.env);
  if (options.help) {
    console.log(USAGE);
    process.exit(0);
  }
  if (options.error) {
    console.error(`${options.error}\n${USAGE}`);
    process.exit(2);
  }
  const long = (file) => runsInEachShard(join(root, file)), set = testFiles(root)[options.set], files = selectFiles(set, options, long);
  if (files.length === set.length && !options.all && !options.shard && (options.filters.length || options.node.length)) {
    console.error(`${options.filters.join(" ") || options.node.join(" ")} picks every test file; to run them all, give no argument or --all\n${USAGE}`);
    process.exit(2);
  }
  if (!files.length) {
    console.error(`no test file matches ${options.filters.join(" ") || "this shard"}; nothing ran\n${USAGE}`);
    process.exit(1);
  }
  if (options.list) {
    console.log(files.join("\n"));
    process.exit(0);
  }
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.TEST_SHARD;
  if (options.shard) env.TEST_SHARD = options.shard.join("/");
  const nodeSortsAbsolutePathsFirst = files.map((file) => (long(file) ? join(root, file) : file));
  const run = spawnSync(process.execPath, ["--test", ...options.node, ...nodeSortsAbsolutePathsFirst], { cwd: root, env, stdio: "inherit" });
  process.exit(run.status ?? 1);
}
