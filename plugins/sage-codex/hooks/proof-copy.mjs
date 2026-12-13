import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { proofResults, readReport } from "../core/index.mjs";
import { tool } from "../skills/sage/sage.mjs";
import { privateDirectory, readState, saveState } from "./hook-state.mjs";

const runFolder = (project, run, env) => join(dirname(tool.pagesRoot(project, env)), "scratch", run);
const receipt = (project, run, env) => join(tool.storeDir(project, env), "kept", run + ".proof");
const identity = path => {
  const info = lstatSync(path, { bigint: true });
  if (!info.isDirectory() || realpathSync.native(path) !== path) throw Error("the proof folder changed");
  return [info.dev, info.ino, info.birthtimeNs].join("-");
};

function checkoutWithBorrowedObjects(project, path, head, env) {
  const clean = Object.fromEntries(Object.entries(env).filter(([key]) => !key.startsWith("GIT_")));
  Object.assign(clean, { GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "" });
  const git = (cwd, ...args) => execFileSync("git", ["-C", cwd, ...args], {
    env: clean, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 3000, maxBuffer: 16 << 20,
  });
  const objects = git(project, "rev-parse", "--path-format=absolute", "--git-path", "objects").trimEnd();
  if (/[\r\n]/.test(objects) || realpathSync.native(objects) !== objects) throw Error("unsafe object path");
  git(path, "init", "-q", "--template=");
  writeFileSync(join(path, ".git/objects/info/alternates"), objects + "\n", { flag: "wx" });
  if (git(path, "ls-tree", "-rz", head).split("\0").some(row => row && !/^100(?:644|755) blob /.test(row)))
    throw Error("the tree contains a link or submodule");
  git(path, "checkout", "--detach", "-q", head);
  if (git(path, "rev-parse", "HEAD").trim() !== head || git(path, "status", "--porcelain")) throw Error("unclean copy");
}

export function startProof(project, child, scope, tip, session, env) {
  if (!/^Proof check\b/i.test(scope)) return {};
  const head = /^Proof check ([a-f0-9]{40})$/.exec(scope.split("\n")[0])?.[1];
  if (child.role !== "qa" || !head || tip !== head) return { why: "A proof check needs the assigned QA run and its full branch head." };
  const file = receipt(project, child.run, env), root = runFolder(project, child.run, env);
  const record = { ...child, head, session, name: "proof-" + randomUUID() };
  try { writeFileSync(file, JSON.stringify(record), { flag: "wx", mode: 0o600 }); }
  catch { return { why: "The proof check could not claim a fresh copy for this run." }; }
  try {
    const path = join(root, record.name);
    const protectedRoots = [project, tool.storeDir(project, env), env.SAGE_HOME, env.CODEX_HOME, join(env.HOME, ".codex")];
    if (protectedRoots.some(dir => dir && root.startsWith(resolve(dir) + "/"))) throw Error("unsafe scratch root");
    privateDirectory(root);
    if (realpathSync.native(root) !== root) throw Error("unsafe scratch path");
    mkdirSync(path, { mode: 0o700 });
    record.identity = identity(path);
    saveState(file, record);
    checkoutWithBorrowedObjects(project, path, head, env);
    saveState(file, { ...record, ready: true });
    return { note: `Proof copy: ${path}\nDetached head ${head}. Sage removes this copy at stop.` };
  } catch {
    return { note: "Proof copy unavailable. Run no proofs. Give RESULT INCOMPLETE and could not run for every key." };
  }
}

export function finishProof(project, child, input, env) {
  let record;
  try { record = readState(receipt(project, child.run, env)); }
  catch (error) { if (error.code === "ENOENT") return {}; throw error; }
  if (input.session_id !== record.session || (input.agent_id !== undefined && input.agent_id !== child.thread) ||
    Object.keys(child).some(key => record[key] !== child[key]) || !/^proof-[0-9a-f-]{36}$/.test(record.name))
    throw Error("the proof receipt does not match this child");
  const text = input.last_assistant_message;
  const outcomes = [...proofResults(text ?? "").values()];
  const valid = outcomes.length > 0 && (record.ready === true || outcomes.every(value => value === "could not run")) &&
    readReport(text).result === (outcomes.includes("could not run") ? "INCOMPLETE" : "PASS");
  if (record.identity) {
    const path = join(runFolder(project, child.run, env), record.name);
    try {
      if (identity(path) !== record.identity) throw Error("the proof folder changed");
      rmSync(path, { recursive: true });
    } catch {
      return { valid, warning: `sage: could not verify or remove the proof copy at ${path}. Tell the chief.` };
    }
  }
  return { valid };
}
