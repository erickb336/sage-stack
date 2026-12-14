import { readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PICTURES = ["png", "jpg", "webp", "gif", "svg"];
const POLL_MS = 1000, WAIT_MS = 50 * 60_000;

export function updatesSince(folder, since = 0) {
  const dir = join(folder, "updates");
  let names;
  try { names = readdirSync(dir); } catch { return []; }
  return names.filter((name) => name.endsWith(".txt")).flatMap((name) => {
    const base = name.slice(0, -4), picture = PICTURES.map((type) => `${base}.${type}`).find((file) => names.includes(file));
    try {
      const at = statSync(join(dir, name)).mtimeMs;
      return at > since ? [{ name: base, at, line: readFileSync(join(dir, name), "utf8").trim().split("\n")[0].slice(0, 200), picture: picture && join(dir, picture), file: picture && `updates/${picture}` }] : [];
    } catch { return []; }
  }).sort((a, b) => a.at - b.at);
}

export async function waitForUpdates(folder, since = 0, { ms = WAIT_MS } = {}) {
  for (const end = Date.now() + ms; ;) {
    const found = updatesSince(folder, since);
    if (found.length || Date.now() >= end) return found;
    await new Promise((done) => setTimeout(done, POLL_MS));
  }
}

export function updatesText(found, since, waited) {
  const last = found.at(-1)?.at ?? since;
  const lines = found.map((u) => `${u.name} · ${new Date(u.at).toTimeString().slice(0, 5)} · ${u.line || "(an empty note)"}\n  picture: ${u.picture ? `${u.picture} (Page block file: ${u.file})` : "none"}`);
  return [...(lines.length ? lines : [waited ? `no update in ${Math.round(waited / 60_000)} minutes` : "no new update"]), `next: --since ${last}`].join("\n");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  const [folder, ...rest] = process.argv.slice(2), at = rest.indexOf("--since"), wait = rest.includes("--wait");
  const since = at < 0 ? 0 : Number(rest[at + 1]);
  if (!folder || !Number.isFinite(since) || rest.some((arg, i) => !["--wait", "--since"].includes(arg) && (at < 0 || i !== at + 1))) {
    console.error("usage: node updates.mjs <the task's pages folder> [--since <the number from the last next: line>] [--wait]");
    process.exit(2);
  }
  const ms = Number(process.env.SAGE_WAIT_MS) > 0 ? Number(process.env.SAGE_WAIT_MS) : WAIT_MS;
  const found = wait ? await waitForUpdates(folder, since, { ms }) : updatesSince(folder, since);
  console.log(updatesText(found, since, wait && ms));
}
