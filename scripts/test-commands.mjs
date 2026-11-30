import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = join(import.meta.dirname, ".."), args = process.argv.slice(2), set = args.includes("browser") ? "browser" : "test";
  const files = testFiles(root)[set];
  if (args.includes("--list")) {
    console.log(files.join("\n"));
    process.exit(0);
  }
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const shard = set === "test" && env.TEST_SHARD ? [`--test-shard=${env.TEST_SHARD}`] : [];
  const run = spawnSync(process.execPath, ["--test", ...shard, ...files], { cwd: root, env, stdio: "inherit" });
  process.exit(run.status ?? 1);
}
