import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const COOKIE = "sage_board";
export const CODE_MS = 10 * 60_000;
const TRIES = 5, BROWSERS = 8, OLD_LINKS = 8, JSON_MAX = 65536;
const KEY = /^[A-Za-z0-9_-]{43}$/;
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const sha = text => createHash("sha256").update(text).digest("hex");
const same = (a, b) => typeof a === "string" && typeof b === "string" && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export const stateFolder = configPath => join(dirname(configPath), "state");

export function readJson(dir, name, max = JSON_MAX) {
  let fd;
  try { fd = openSync(join(dir, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > max) return null;
    const buffer = Buffer.alloc(stat.size), count = readSync(fd, buffer, 0, stat.size, 0);
    const value = JSON.parse(buffer.subarray(0, count).toString("utf8"));
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch { return null; } finally { closeSync(fd); }
}

const writeJson = (dir, name, value) => writeFile(dir, name, `${JSON.stringify(value)}\n`);
function writeFile(dir, name, body) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("the board's state folder must be an ordinary folder");
  const temp = join(dir, `.${name}.${randomBytes(6).toString("hex")}.tmp`);
  writeFileSync(temp, body, { flag: "wx", mode: 0o600 });
  try { renameSync(temp, join(dir, name)); } catch (error) { rmSync(temp, { force: true }); throw error; }
}

const SAVED = "last-read.json";
export function savedRead(dir, key, max) {
  try {
    const kept = readJson(dir, SAVED, max + 1024), model = kept?.key === sha(JSON.stringify(key)) && kept.model;
    const data = model && typeof model === "object" && !Array.isArray(model) && typeof model.at === "string" && Number.isFinite(Date.parse(model.at)) && JSON.stringify({ ...model, saved: true });
    return data && Buffer.byteLength(data) <= max ? data : null;
  } catch { return null; }
}
export function saveRead(dir, key, event) {
  try { writeFile(dir, SAVED, Buffer.concat([Buffer.from(`{"key":"${sha(JSON.stringify(key))}","model":`), Buffer.from(event), Buffer.from("}\n")])); } catch {}
}

const SEEN = "guides-seen.json";
const isRecord = value => !!value && typeof value === "object" && !Array.isArray(value);
export function firstSeen(dir, provider, names, at) {
  try {
    const all = readJson(dir, SEEN), kept = isRecord(all) ? all : {}, was = isRecord(kept[provider]) ? kept[provider] : null, seen = Object.fromEntries(names.map(name => [name, !was ? null : !Object.hasOwn(was, name) ? at : Number.isFinite(Date.parse(was[name])) ? was[name] : null]));
    if (!was || names.some(name => !Object.hasOwn(was, name))) writeJson(dir, SEEN, { ...kept, [provider]: { ...was, ...seen } });
    return seen;
  } catch { return {}; }
}

export function startPairing(dir, now = Date.now()) {
  const letters = Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
  writeJson(dir, "pair-code.json", { hash: sha(letters), expires: now + CODE_MS, tries: 0 });
  return `${letters.slice(0, 4)}-${letters.slice(4)}`;
}

export function startLink(dir, now = Date.now()) {
  const key = randomBytes(32).toString("base64url"), old = readJson(dir, "pair-link.json");
  const replaced = [...(typeof old?.hash === "string" ? [{ hash: old.hash, ...(old.state === "used" && { at: old.at }) }] : []), ...(Array.isArray(old?.replaced) ? old.replaced : [])].slice(0, OLD_LINKS);
  writeJson(dir, "pair-link.json", { hash: sha(key), expires: now + CODE_MS, state: "open", replaced });
  return key;
}

export function boardAccess(dir) {
  const browserOf = header => {
    const values = String(header ?? "").split(";").map(part => part.trim()).filter(part => part.startsWith(`${COOKIE}=`)).map(part => part.slice(COOKIE.length + 1)).filter(value => KEY.test(value));
    if (!values.length) return null;
    const paired = readJson(dir, "paired.json"), browsers = Array.isArray(paired?.browsers) ? paired.browsers : [];
    for (const value of values) { const browser = browsers.find(item => same(item?.hash, sha(value))); if (browser) return browser; }
    return null;
  };
  return {
    browserOf,
    tokenFits: (browser, given) => typeof given === "string" && same(browser.token, sha(given)),
    pairLink(key, paired, now = Date.now()) {
      const link = readJson(dir, "pair-link.json"), hash = typeof key === "string" && KEY.test(key) ? sha(key) : null;
      const open = hash && link && same(link.hash, hash) && link.state === "open" && link.expires > now, at = new Date(now).toISOString();
      if (paired) { if (open) writeJson(dir, "pair-link.json", { ...link, state: "used", at }); return { outcome: "already" }; }
      if (!hash || !link) return { outcome: "refused" };
      if (!same(link.hash, hash)) {
        const gone = (Array.isArray(link.replaced) ? link.replaced : []).find(old => same(old?.hash, hash));
        return !gone ? { outcome: "refused" } : gone.at ? { outcome: "used", at: gone.at } : { outcome: "replaced" };
      }
      if (link.state !== "open") return { outcome: "used", at: link.at };
      if (!open) return { outcome: "expired", ...(Number.isFinite(new Date(link.expires).getTime()) && { at: new Date(link.expires).toISOString() }) };
      const issued = issue(now);
      writeJson(dir, "pair-link.json", { ...link, state: "used", at });
      return { outcome: "paired", ...issued };
    },
    unpairAll() { writeJson(dir, "paired.json", { browsers: [] }); },
    pair(code, now = Date.now()) {
      const wanted = readJson(dir, "pair-code.json");
      if (!wanted || typeof wanted.hash !== "string" || !(wanted.expires > now) || !(wanted.tries < TRIES)) {
        rmSync(join(dir, "pair-code.json"), { force: true });
        return { problem: "No pairing code is waiting, or it ran out. Run the pairing command in Terminal again for a new code." };
      }
      const typed = String(code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (!same(sha(typed), wanted.hash)) {
        writeJson(dir, "pair-code.json", { ...wanted, tries: wanted.tries + 1 });
        return { problem: wanted.tries + 1 < TRIES ? "This code is not the one that the pairing command printed. Type it again." : "Five wrong codes: this code no longer works. Run the pairing command in Terminal again for a new code." };
      }
      const issued = issue(now);
      rmSync(join(dir, "pair-code.json"), { force: true });
      return issued;
    },
  };
  function issue(now) {
    const old = readJson(dir, "paired.json"), cookie = randomBytes(32).toString("base64url"), token = randomBytes(32).toString("base64url");
    const browsers = [...(Array.isArray(old?.browsers) ? old.browsers : []), { hash: sha(cookie), token: sha(token), at: new Date(now).toISOString() }].slice(-BROWSERS);
    writeJson(dir, "paired.json", { browsers });
    return { cookie, token };
  }
}
