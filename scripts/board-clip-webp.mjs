import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";

const QUALITY = "45";

function run(tool, args) {
  const done = spawnSync(tool, args, { encoding: "utf8" });
  if (done.error || done.status !== 0) throw new Error(`${tool} failed: ${done.error?.code ?? done.stderr}`);
}

export function requireWebpTools() {
  for (const tool of ["cwebp", "webpmux"]) if (spawnSync(tool, ["-version"]).status !== 0) throw new Error(`The clip needs ${tool} of libwebp on PATH. Install it (macOS: brew install webp, Debian or Ubuntu: apt install webp).`);
}

export function readPng(bytes) {
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20), size = { 2: 3, 6: 4 }[bytes[25]], line = width * size, data = [];
  if (bytes[24] !== 8 || !size || bytes[28]) throw new Error("a frame is not a PNG with 8 bits for each colour and no interlace");
  for (let at = 8; at < bytes.length; at += 12 + bytes.readUInt32BE(at)) if (bytes.toString("latin1", at + 4, at + 8) === "IDAT") data.push(bytes.subarray(at + 8, at + 8 + bytes.readUInt32BE(at)));
  const raw = inflateSync(Buffer.concat(data)), rows = [];
  for (let y = 0, above = Buffer.alloc(line); y < height; y++) {
    const start = y * (line + 1), filter = raw[start], row = raw.subarray(start + 1, start + 1 + line);
    for (let i = 0; i < line; i++) {
      const left = i < size ? 0 : row[i - size], up = above[i], corner = i < size ? 0 : above[i - size];
      if (filter === 1) row[i] += left;
      else if (filter === 2) row[i] += up;
      else if (filter === 3) row[i] += (left + up) >> 1;
      else if (filter === 4) { const a = Math.abs(up - corner), b = Math.abs(left - corner), c = Math.abs(left + up - 2 * corner); row[i] += a <= b && a <= c ? left : b <= c ? up : corner; }
    }
    rows.push(above = row);
  }
  return { width, height, size, rows };
}

export function changedBox(before, now) {
  let left = now.width, right = -1, top = -1, bottom = -1;
  for (let y = 0; y < now.height; y++) {
    const a = before.rows[y], b = now.rows[y];
    if (a.equals(b)) continue;
    if (top < 0) top = y;
    bottom = y;
    let from = 0, to = b.length - 1;
    while (a[from] === b[from]) from++;
    while (a[to] === b[to]) to--;
    left = Math.min(left, Math.floor(from / now.size)); right = Math.max(right, Math.floor(to / now.size));
  }
  if (top < 0) return null;
  left -= left % 2; top -= top % 2;
  return { x: left, y: top, width: right + 1 - left, height: bottom + 1 - top };
}

export function writeWebp({ files, frameTime, out }) {
  const parts = [];
  let before;
  for (const file of files) {
    const now = readPng(readFileSync(file)), box = before ? changedBox(before, now) : { x: 0, y: 0, width: now.width, height: now.height };
    before = now;
    if (!box) { parts.at(-1).time += frameTime; continue; }
    run("cwebp", ["-quiet", "-q", QUALITY, "-m", "6", "-crop", ...[box.x, box.y, box.width, box.height].map(String), file, "-o", `${file}.webp`]);
    parts.push({ ...box, file: `${file}.webp`, time: frameTime });
  }
  run("webpmux", [...parts.flatMap(({ file, time, x, y }) => ["-frame", file, `+${time}+${x}+${y}+0-b`]), "-loop", "0", "-o", out]);
}
