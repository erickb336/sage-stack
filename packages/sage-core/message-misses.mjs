import { closeSync, constants, fstatSync, openSync, readdirSync, readSync } from "node:fs";
import { join } from "node:path";
import { PART_PROBLEMS, PROBLEM_NAMES } from "./message-checks.mjs";

export const MISS_FILES = ["message-misses.jsonl", "shape-misses.jsonl"];
const MAX_BYTES = 64 << 20;
const NO_REASON = "(no reason in the line)", UNKNOWN = "(not a reason of this sage)";

export function reasonOf(name) {
  if (typeof name !== "string") return UNKNOWN;
  if (PROBLEM_NAMES.has(name)) return name;
  const part = PART_PROBLEMS.find((prefix) => name.startsWith(`${prefix}: `));
  return part ? `${part}: (a part name of an older sage)` : UNKNOWN;
}

function readFile(path) {
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
    const info = fstatSync(fd);
    if (!info.isFile()) return { problem: "not a regular file" };
    if (info.size > MAX_BYTES) return { problem: `over ${MAX_BYTES >> 20} MiB` };
    const bytes = Buffer.alloc(info.size);
    return { text: bytes.toString("utf8", 0, readSync(fd, bytes, 0, info.size, 0)) };
  } catch (error) {
    return error?.code === "ENOENT" ? undefined : { problem: error?.code === "ELOOP" ? "a link" : "unreadable" };
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export function countMisses(text) {
  const counts = new Map(), out = { lines: 0, stopped: 0, unreadable: 0, counts };
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    out.lines++;
    let row;
    try { row = JSON.parse(line); } catch { row = undefined; }
    if (!row || typeof row !== "object" || Array.isArray(row)) { out.unreadable++; continue; }
    const stopped = row.stopped === true;
    if (stopped) out.stopped++;
    const reasons = Array.isArray(row.problems) && row.problems.length ? [...new Set(row.problems.map(reasonOf))] : [NO_REASON];
    for (const reason of reasons) {
      const c = counts.get(reason) ?? { stopped: 0, through: 0 };
      c[stopped ? "stopped" : "through"]++;
      counts.set(reason, c);
    }
  }
  return out;
}

export function hookFolders(roots, more = []) {
  const folders = [...more];
  for (const root of roots) {
    const hooks = join(root, ".hooks");
    folders.push(hooks);
    try { for (const entry of readdirSync(hooks, { withFileTypes: true })) if (entry.isDirectory()) folders.push(join(hooks, entry.name)); } catch {}
  }
  return [...new Set(folders)];
}

export function missesText(roots, more = []) {
  const folders = hookFolders(roots, more), parts = [];
  for (const folder of folders) for (const name of MISS_FILES) {
    const path = join(folder, name), file = readFile(path);
    if (!file) continue;
    if (file.problem) { parts.push(`${path} · not counted: ${file.problem}`); continue; }
    const c = countMisses(file.text);
    parts.push([`${path} · ${c.lines} ${c.lines === 1 ? "line" : "lines"} · ${c.stopped} stopped, ${c.lines - c.stopped - c.unreadable} not stopped${c.unreadable ? ` · ${c.unreadable} unreadable` : ""}`,
      "| reason | stopped | not stopped |", "| --- | --- | --- |",
      ...[...c.counts].sort((a, b) => b[1].stopped + b[1].through - a[1].stopped - a[1].through || (a[0] < b[0] ? -1 : 1))
        .map(([reason, n]) => `| ${reason} | ${n.stopped} | ${n.through} |`)].join("\n"));
  }
  const head = "Messages to the owner that the message check caught, counted by reason. A message with two reasons counts once under each. This command reads only the reason names: it prints, copies and keeps no message text.";
  return parts.length ? [head, ...parts].join("\n\n") : `${head}\n\nNo ${MISS_FILES.join(" or ")} in ${folders.join(", ")}: nothing to count.`;
}
