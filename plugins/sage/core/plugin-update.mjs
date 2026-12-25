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

const offStable = (marketplace) => `the catalog in the sage marketplace copy (${marketplace}) does not take sage from the ${STABLE} branch, so an update can install changes that are not reviewed yet`;

export function catalogWarning(marketplace, catalog) {
  const source = catalogSource(marketplace, catalog);
  return source && !onStable(source) ? offStable(marketplace) : undefined;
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

function copyBlobs(copy, source, commit) {
  const folder = source.path.replace(/^\.\//, "").replace(/\/+$/, "");
  const r = spawnSync("git", ["-C", copy, "ls-tree", "-r", "-z", commit, "--", folder], { encoding: "utf8", maxBuffer: 2 ** 28, env: { ...process.env, GIT_NO_LAZY_FETCH: "1" } });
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

function filesDiffer(places, source, commit) {
  const offered = copyBlobs(places.marketplace, source, commit), installed = offered && folderBlobs(places.installed);
  return installed && (installed.size !== offered.size || [...offered].some(([path, id]) => installed.get(path) !== id));
}

const DIFFERS = `the ${STABLE} branch has another sage than the installed one`;
const MAY_DIFFER = `the ${STABLE} branch moved after the installed sage, but the newer version may have no change for this app`;
const COMPARE = {
  copy: (places, source) => (filesDiffer(places, source, `refs/remotes/origin/${STABLE}`) ? DIFFERS : undefined),
  remote: (places, source) => {
    const tip = places.commit && remoteCommit(source);
    if (!tip || tip === places.commit) return undefined;
    const differ = filesDiffer(places, source, tip);
    return differ === undefined ? MAY_DIFFER : differ ? DIFFERS : undefined;
  },
};

export function updateLine(places, countRunning) {
  const source = places?.marketplace && catalogSource(places.marketplace, places.catalog);
  if (!source) return undefined;
  const stable = onStable(source), what = stable ? COMPARE[places.compare](places, source) : offStable(places.marketplace);
  if (!what) return undefined;
  const { running, unread } = countRunning();
  if (running) return `update  ${what}. ${running} sage agent${running === 1 ? "" : "s"} still run${running === 1 ? "s" : ""} on this Mac, ${unread ? "and sage could not count the agents of every project" : "counted in all projects"}. Recommend no update now: wait for a quiet moment, when no lead or agent runs in any project.`;
  return `update  ${what}. Only the owner approves an update: ask the owner, and take no merge, restart or request to continue as approval.${unread ? " First check that no agent runs in any project, because sage could not count the agents of every project." : ""} With the owner's yes, the owner runs in a terminal: ${stable ? places.step : places.toStable ?? places.step}. Then the owner starts a new session.`;
}
