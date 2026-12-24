import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { realOf } from "./shared-root.mjs";

export const PICTURES = { png: "image/png", jpg: "image/jpeg", webp: "image/webp", gif: "image/gif", svg: "image/svg+xml" };
const POLL_MS = 1000, WAIT_MS = 50 * 60_000;
export const PICTURE_BUDGET = 400_000;

export function updatesSince(folder, since = 0) {
  const dir = join(folder, "updates");
  let names;
  try { names = readdirSync(dir); } catch { return []; }
  return names.filter((name) => name.endsWith(".txt")).flatMap((name) => {
    const base = name.slice(0, -4), picture = Object.keys(PICTURES).map((type) => `${base}.${type}`).find((file) => names.includes(file));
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

export const html = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pad = (n) => String(n).padStart(2, "0");
const when = (at) => { const d = new Date(at); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };

export const imageHtml = (alt, name, bytes) => `<img alt="${html(alt)}" src="data:${PICTURES[name.split(".").pop()]};base64,${bytes.toString("base64")}">`;
export const pageHtml = (title, css, body) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
${css}
</style></head><body>
${body}
</body></html>
`;

function pictureHtml(u) {
  if (!u.picture) return `<p class="note">No picture.</p>`;
  let bytes;
  try { bytes = readFileSync(u.picture); } catch { return `<p class="note">The picture ${html(u.file)} cannot be read.</p>`; }
  if (bytes.length > PICTURE_BUDGET) return `<p class="note">The picture is ${Math.ceil(bytes.length / 1000)} KB, over the page's limit of ${PICTURE_BUDGET / 1000} KB for one picture: open ${html(u.file)} in the pages folder.</p>`;
  return imageHtml(u.line, u.file, bytes);
}

const UPDATES_CSS = `body{margin:0;padding:12px;font:16px/1.4 system-ui,sans-serif;background:#fafafa;color:#111}
article{background:#fff;border:1px solid #ddd;border-radius:10px;padding:12px;margin:0 0 12px}
@media (prefers-color-scheme:dark){body{background:#111;color:#eee}article{background:#1d1d1d;border-color:#333}}
h1{font-size:20px;margin:4px 0 12px}h2{font-size:17px;margin:0 0 4px}
.note{margin:0 0 8px;color:#777;font-size:14px}img{display:block;max-width:100%;height:auto;border:1px solid #ccc;border-radius:6px}`;

export function writeUpdatesPage(folder) {
  const all = updatesSince(folder).reverse(), task = html(basename(folder));
  const items = all.map((u) => `<article><h2>${html(u.line || "(an empty note)")}</h2><p class="note">${when(u.at)} · ${html(u.name)}</p>${pictureHtml(u)}</article>`);
  const page = pageHtml(`${task} · updates`, UPDATES_CSS, `<h1>${task}: ${all.length === 1 ? "1 update" : `${all.length} updates`}, newest first</h1>
${items.join("\n")}`);
  const file = join(folder, "updates", "index.html");
  writeFileSync(file, page);
  return file;
}

export function updatesText(found, since, waited, page) {
  const last = found.at(-1)?.at ?? since;
  const lines = found.map((u) => `${u.name} · ${new Date(u.at).toTimeString().slice(0, 5)} · ${u.line || "(an empty note)"}\n  picture: ${u.picture ? `${u.picture} (Page block file: ${u.file})` : "none"}`);
  return [...(lines.length ? lines : [waited ? `no update in ${Math.round(waited / 60_000)} minutes` : "no new update"]), ...(page ? [`page: ${page} (Page block file: updates/index.html)`] : []), `next: --since ${last}`].join("\n");
}

if (fileURLToPath(import.meta.url) === realOf(process.argv[1] ?? "")) {
  const [folder, ...rest] = process.argv.slice(2), at = rest.indexOf("--since"), wait = rest.includes("--wait");
  const since = at < 0 ? 0 : Number(rest[at + 1]);
  if (!folder || !Number.isFinite(since) || rest.some((arg, i) => !["--wait", "--since"].includes(arg) && (at < 0 || i !== at + 1))) {
    console.error("usage: node updates.mjs <the task's pages folder> [--since <the number from the last next: line>] [--wait]");
    process.exit(2);
  }
  const ms = Number(process.env.SAGE_WAIT_MS) > 0 ? Number(process.env.SAGE_WAIT_MS) : WAIT_MS;
  const found = wait ? await waitForUpdates(folder, since, { ms }) : updatesSince(folder, since);
  console.log(updatesText(found, since, wait && ms, found.length > 0 && writeUpdatesPage(folder)));
}
