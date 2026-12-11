import { createHash, randomUUID } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

let folder;
const memory = new Map();
export const keepStartAnswers = (dir) => { folder = dir; };

const fileOf = (kind, key) => folder && join(folder, kind, `${createHash("sha256").update(key).digest("hex").slice(0, 32)}.json`);
function load(kind, key) {
  if (memory.has(`${kind}:${key}`)) return memory.get(`${kind}:${key}`);
  const file = fileOf(kind, key);
  if (!file) return undefined;
  let fd;
  try {
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const s = fstatSync(fd);
    if (!s.isFile() || s.size > 64 * 1024) return undefined;
    const kept = JSON.parse(readFileSync(fd, "utf8"));
    return kept?.key === key ? kept : undefined;
  } catch { return undefined; } finally { if (fd !== undefined) closeSync(fd); }
}
function save(kind, key, value) {
  const kept = { key, ...value };
  memory.set(`${kind}:${key}`, kept);
  const file = fileOf(kind, key);
  if (!file) return;
  const temp = `${file}.${randomUUID()}`;
  try {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(temp, JSON.stringify(kept), { flag: "wx", mode: 0o600 });
    renameSync(temp, file);
  } catch {} finally { rmSync(temp, { force: true }); }
}

const facts = (path, withTimes = true) => {
  try {
    const s = lstatSync(path, { bigint: true });
    return [s.dev, s.ino, s.mode, s.uid, ...(withTimes ? [s.size, s.mtimeNs, s.ctimeNs] : [])].join(":");
  } catch (e) {
    if (e.code === "ENOENT") return "none";
    throw e;
  }
};
const small = (path) => readFileSync(path, "utf8").trim();
const realAt = (base, value) => realpathSync.native(resolve(base, value));

function checkoutProof({ top, common, gitDir }) {
  const marker = join(top, ".git"), linked = gitDir !== common;
  const shape = linked
    ? dirname(gitDir) === join(common, "worktrees")
      && realAt(top, /^gitdir: (.+)$/.exec(small(marker))?.[1] ?? "\0") === gitDir
      && realAt(gitDir, small(join(gitDir, "gitdir"))) === marker
      && realAt(gitDir, small(join(gitDir, "commondir"))) === common
    : common === marker;
  if (!shape) return undefined;
  return [facts(top, false), facts(marker, linked), facts(join(common, "config")), facts(join(gitDir, "config.worktree")), facts(join(common, "commondir")),
    ...(linked ? [facts(common, false), facts(gitDir, false), facts(join(gitDir, "gitdir")), facts(join(gitDir, "commondir"))] : [])].join("|");
}

export function cachedRoot(path, fresh) {
  try {
    const kept = load("roots", path);
    if (kept && realpathSync.native(path) === kept.top) {
      const now = checkoutProof(kept);
      if (now && now === kept.proof) return dirname(kept.common);
    }
  } catch {}
  const answer = fresh();
  if (answer.top) {
    try {
      const now = checkoutProof(answer);
      if (now && realpathSync.native(path) === answer.top) save("roots", path, { top: answer.top, common: answer.common, gitDir: answer.gitDir, proof: now });
    } catch {}
  }
  return answer.root;
}

export function cachedMachine(boot, fresh) {
  const kept = load("machine", "id");
  if (typeof kept?.id === "string" && Number.isFinite(boot) && Math.abs(kept.boot - boot) <= 60_000) return kept.id;
  const id = fresh();
  if (typeof id === "string" && Number.isFinite(boot)) save("machine", "id", { id, boot });
  return id;
}
