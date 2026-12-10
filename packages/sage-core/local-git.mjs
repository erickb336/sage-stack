import { execFileSync } from "node:child_process";
import { lstatSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readTime, timedOut } from "./host-limits.mjs";

function trustedGit() {
  const candidates = process.platform === "darwin"
    ? ["/Library/Developer/CommandLineTools/usr/bin/git", "/Applications/Xcode.app/Contents/Developer/usr/bin/git"]
    : process.platform === "linux" ? ["/usr/bin/git", "/bin/git"] : [];
  for (const candidate of candidates) {
    try {
      const executable = realpathSync(candidate);
      for (let path = executable; ; path = dirname(path)) {
        const stat = lstatSync(path);
        if (stat.uid !== 0 || (stat.mode & 0o022)
          || (path === executable ? !stat.isFile() || !(stat.mode & 0o111) : !stat.isDirectory())) throw Error("untrusted Git path");
        if (path === dirname(path)) break;
      }
      return executable;
    } catch {}
  }
  throw Error("no trusted system Git executable is available");
}

let gitStopsByItsOwnLimit = true;
export const gitInOutsideReader = () => { gitStopsByItsOwnLimit = false; };

export function readLocalGit(project, args, input, { timeout: cap = 5000, maxBuffer = 32 * 1024 * 1024, objects = null } = {}) {
  const what = `git ${args.find((word) => !word.startsWith("-")) ?? ""}`.trim(), timeout = gitStopsByItsOwnLimit ? readTime(cap, what) : 0;
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
  Object.assign(env, {
    GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_NO_REPLACE_OBJECTS: "1", GIT_GRAFT_FILE: "/dev/null",
    GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "", GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0",
    ...objects && { GIT_OBJECT_DIRECTORY: objects.write, GIT_ALTERNATE_OBJECT_DIRECTORIES: `"${objects.read.replace(/[\\"]/g, "\\$&")}"` },
  });
  try {
    return execFileSync(trustedGit(), ["--no-replace-objects", "-c", "core.commitGraph=false", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null",
      "-c", "protocol.allow=never", "-C", project, ...args],
    { env, input, timeout, maxBuffer, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"] });
  } catch (e) {
    throw e?.code === "ETIMEDOUT" ? timedOut(what, cap, timeout) : e;
  }
}

export const gitPaths = (project, args) => readLocalGit(project, args).toString().replace(/\n$/, "").split("\n");

export const NO_DEFAULT_BRANCH = "the checkout records no default branch of origin (no origin/main and no origin/HEAD). Run git remote set-head origin --auto in the project's checkout, then check again";

export const NO_BASE_BRANCH = base => `the checkout has no origin/${base}, the base branch of the pull request on GitHub. Run git fetch origin in the project's checkout, then check again`;

export function defaultBranch(project, base) {
  const read = args => {
    try { return readLocalGit(project, args).toString().trim(); }
    catch (e) { if (typeof e?.status !== "number") throw e; return ""; }
  };
  const at = ref => {
    const sha = ref.startsWith("refs/remotes/origin/") && read(["rev-parse", "--verify", "--quiet", "--end-of-options", ref + "^{commit}"]);
    return sha ? { name: ref.slice("refs/remotes/".length), sha } : null;
  };
  if (base) return at("refs/remotes/origin/" + base);
  return at("refs/remotes/origin/main") ?? at(read(["symbolic-ref", "--quiet", "refs/remotes/origin/HEAD"]));
}

export function mergedTree(project, ours, theirs, use, attributes = ours) {
  const write = mkdtempSync(join(tmpdir(), "sage-merge-tree-"));
  try {
    const objects = { write, read: readLocalGit(project, ["rev-parse", "--path-format=absolute", "--git-path", "objects"]).toString().trim() };
    const git = (args, input) => readLocalGit(project, args, input, { objects });
    let tree;
    try { tree = git([`--attr-source=${attributes}`, "-c", "core.attributesFile=/dev/null", "merge-tree", "--write-tree", "--no-messages", ours, theirs]).toString().split("\n")[0]; }
    catch (e) {
      if (e?.status === 1) return use({ conflict: true });
      if (e?.status === 129) return use({ oldGit: true });
      throw e;
    }
    return use({ tree, git });
  } finally { rmSync(write, { recursive: true, force: true }); }
}
