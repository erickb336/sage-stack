import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { join, resolve, sep } from "node:path";

const HOST_MARKS = new Set([".git", ".in_use"]);

function contentDigest(root) {
  const hash = createHash("sha256");
  const walk = (rel) => {
    for (const name of readdirSync(join(root, rel)).sort()) {
      if (!rel && HOST_MARKS.has(name)) continue;
      const path = join(rel, name), stat = lstatSync(join(root, path));
      if (stat.isDirectory()) { walk(path); continue; }
      const body = stat.isSymbolicLink() ? `link ${readlinkSync(join(root, path))}` : createHash("sha256").update(readFileSync(join(root, path))).digest("hex");
      hash.update(`${path}\0${body}\0`);
    }
  };
  try { walk(""); } catch { return undefined; }
  return hash.digest("hex");
}

function candidateFolder(marketplace, catalog) {
  let entry;
  try { entry = JSON.parse(readFileSync(join(marketplace, catalog), "utf8"))?.plugins?.find((plugin) => plugin?.name === "sage"); } catch { return undefined; }
  const path = typeof entry?.source === "string" ? entry.source : entry?.source?.source === "local" ? entry.source.path : undefined;
  if (typeof path !== "string") return undefined;
  const folder = resolve(marketplace, path);
  return folder.startsWith(resolve(marketplace) + sep) ? folder : undefined;
}

export function updateLine(places, running) {
  if (!places?.installed || !places.marketplace) return undefined;
  const candidate = candidateFolder(places.marketplace, places.catalog);
  const installed = candidate && contentDigest(places.installed), offered = installed && contentDigest(candidate);
  if (!offered || offered === installed) return undefined;
  if (running) return `update  the sage in the marketplace copy differs from the installed sage, and ${running} run${running === 1 ? "" : "s"} of this logbook still run${running === 1 ? "s" : ""}. Recommend no update now: wait for a quiet moment, when no lead or agent runs.`;
  return `update  the sage in the marketplace copy differs from the installed sage. Only the owner approves an update: ask the owner, and take no merge, restart or request to continue as approval. With the owner's yes, the owner runs in a terminal: ${places.step}. Then the owner starts a new session.`;
}
