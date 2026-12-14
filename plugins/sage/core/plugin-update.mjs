import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { lstatSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { join } from "node:path";
import { STABLE } from "./stable.mjs";

const HOST_MARKS = new Set([".git", ".in_use"]);
const REMOTE_MS = 3000;

function catalogSource(marketplace, catalog) {
  let entry;
  try { entry = JSON.parse(readFileSync(join(marketplace, catalog), "utf8"))?.plugins?.find((plugin) => plugin?.name === "sage"); } catch { return undefined; }
  return entry && (entry.source && typeof entry.source === "object" ? entry.source : { path: entry.source });
}
const onStable = (source) => source.ref === STABLE && typeof source.url === "string" && !source.url.startsWith("-") && typeof source.path === "string";

export function catalogOnStable(marketplace, catalog) {
  const source = catalogSource(marketplace, catalog);
  return source && onStable(source);
}

const blobId = (body) => createHash("sha1").update(`blob ${body.length}\0`).update(body).digest("hex");

function folderBlobs(root) {
  const blobs = new Map();
  const walk = (rel) => {
    for (const name of readdirSync(join(root, rel))) {
      if (!rel && HOST_MARKS.has(name)) continue;
      const path = rel ? `${rel}/${name}` : name, stat = lstatSync(join(root, path));
      if (stat.isDirectory()) walk(path);
      else blobs.set(path, blobId(stat.isSymbolicLink() ? Buffer.from(readlinkSync(join(root, path))) : readFileSync(join(root, path))));
    }
  };
  try { walk(""); } catch { return undefined; }
  return blobs;
}

function copyBlobs(copy, source) {
  const folder = source.path.replace(/^\.\//, "").replace(/\/+$/, "");
  const r = spawnSync("git", ["-C", copy, "ls-tree", "-r", "-z", `refs/remotes/origin/${STABLE}`, "--", folder], { encoding: "utf8", maxBuffer: 2 ** 28 });
  if (r.status !== 0 || !r.stdout) return undefined;
  return new Map(r.stdout.split("\0").filter(Boolean).map((line) => {
    const [meta, path] = line.split("\t");
    return [path.slice(folder.length + 1), meta.split(" ")[2]];
  }));
}

function remoteCommit(source) {
  const r = spawnSync("git", ["ls-remote", "--", source.url, `refs/heads/${STABLE}`], { encoding: "utf8", maxBuffer: 2 ** 20, timeout: REMOTE_MS, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  return r.status === 0 ? /^[0-9a-f]{40}\b/.exec(r.stdout)?.[0] : undefined;
}

function stableDiffers(places, source) {
  const copyHoldsStable = Boolean(places.installed);
  if (!copyHoldsStable) {
    const tip = places.commit && remoteCommit(source);
    return Boolean(tip) && tip !== places.commit;
  }
  const offered = copyBlobs(places.marketplace, source), installed = offered && folderBlobs(places.installed);
  return Boolean(installed) && (installed.size !== offered.size || [...offered].some(([path, id]) => installed.get(path) !== id));
}

export function updateLine(places, running) {
  const source = places?.marketplace && catalogSource(places.marketplace, places.catalog);
  if (!source) return undefined;
  const stable = onStable(source);
  if (stable && !stableDiffers(places, source)) return undefined;
  const what = stable ? `the ${STABLE} branch has another sage than the installed one` : `the catalog in the sage marketplace copy does not take sage from the ${STABLE} branch, so an update can install changes that are not reviewed yet`;
  if (running) return `update  ${what}, and ${running} run${running === 1 ? "" : "s"} of this logbook still run${running === 1 ? "s" : ""}. Recommend no update now: wait for a quiet moment, when no lead or agent runs.`;
  return `update  ${what}. Only the owner approves an update: ask the owner, and take no merge, restart or request to continue as approval. With the owner's yes, the owner runs in a terminal: ${stable ? places.step : places.toStable ?? places.step}. Then the owner starts a new session.`;
}
