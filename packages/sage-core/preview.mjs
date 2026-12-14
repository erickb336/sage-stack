import { createHash, randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join, parse, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { checkAction, render } from "./preview-page.mjs";

const sha = text => createHash("sha256").update(text).digest("hex");
const normalized = value => JSON.stringify(value, (_, item) =>
  item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(k => [k, item[k]])) : item);

function requireThat(ok, reason) {
  if (!ok) throw new Error(reason);
}
function fields(obj, required, optional = []) {
  requireThat(obj && typeof obj === "object" && !Array.isArray(obj) &&
    required.every(k => Object.hasOwn(obj, k)) && Object.keys(obj).every(k => required.includes(k) || optional.includes(k)),
  `Expected fields ${required.join(", ")}${optional.length ? ` and optionally ${optional.join(", ")}` : ""}.`);
}
function text(value, max = 100) {
  requireThat(typeof value === "string" && value.trim() && value.length <= max &&
    !/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(value), `Use plain text of 1 to ${max} characters.`);
}
function identifier(value) {
  requireThat(typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value), "Use a short name with letters, digits, - or _.");
}
function list(items, max) {
  requireThat(Array.isArray(items) && items.length && items.length <= max, `Give 1 to ${max} items.`);
}
function unique(set, id) {
  identifier(id);
  requireThat(!set.has(id), "Give each screen and each choice its own name.");
  set.add(id);
}
function validate(sample, check) {
  fields(sample, ["start", "screens"]);
  list(sample.screens, 6);
  requireThat(Buffer.byteLength(JSON.stringify(sample)) <= 32768, "The sample exceeds 32 KiB.");
  const screens = new Set(), choices = new Set();
  for (const screen of sample.screens) {
    fields(screen, ["id", "title"], ["text", "search", "choices"]);
    unique(screens, screen.id);
    text(screen.title);
    if ("text" in screen) text(screen.text, 400);
    if ("search" in screen) requireThat(screen.choices && ["label", "both"].includes(screen.search), "Search label or both columns of a list.");
    if ("choices" in screen) {
      list(screen.choices, 40);
      for (const choice of screen.choices) {
        fields(choice, ["id", "label"], ["detail", "next"]);
        unique(choices, choice.id);
        text(choice.label);
        if ("detail" in choice) text(choice.detail);
      }
    }
  }
  requireThat(screens.has(sample.start), "Name the start screen.");
  for (const screen of sample.screens) for (const choice of screen.choices ?? [])
    requireThat(!("next" in choice) || screens.has(choice.next), "Each destination must name a local screen.");
  fields(check, ["query", "visible", "choose", "selected", "destination"]);
  if (check.query !== "") text(check.query);
  list(check.visible, 40);
  for (const id of [...check.visible, check.choose, check.selected, check.destination]) identifier(id);
}

function revise(sample, edit) {
  if (edit?.revert === true) {
    fields(edit, ["revert"]);
    return sample;
  }
  fields(edit, ["screen"], ["search", "choice", "next", "replace"]);
  const screen = sample.screens.find(s => s.id === edit.screen);
  requireThat(screen, "Name a screen in the chosen base.");
  if ("replace" in edit) {
    fields(edit, ["screen", "replace"]);
    requireThat(edit.replace?.id === screen.id, "Keep the screen name.");
    sample.screens[sample.screens.indexOf(screen)] = edit.replace;
  } else if ("search" in edit) {
    fields(edit, ["screen", "search"]);
    screen.search = edit.search;
  } else {
    fields(edit, ["screen", "choice", "next"]);
    const choice = screen.choices?.find(c => c.id === edit.choice);
    requireThat(choice, "Name a choice in the chosen screen.");
    choice.next = edit.next;
  }
  return sample;
}

const stat = path => lstatSync(path, { throwIfNoEntry: false });
const privateFolder = path => {
  const st = stat(path);
  requireThat(st?.isDirectory() && !(st.mode & 0o077), "Expected a private preview folder without links.");
};
function folderFor({ root, dir, checkout, project, chief }) {
  const scope = sha(normalized({ dir, id: chief.id, provider: chief.provider, at: chief.at }));
  const parent = join(root, basename(dir)), path = join(parent, "previews", scope);
  for (const forbidden of [checkout, project, dirname(dir)]) {
    const absolute = realpathSync(forbidden);
    requireThat(path !== absolute && !path.startsWith(absolute + sep), "Preview storage overlaps the project or shared logbook.");
  }
  let part = parse(path).root;
  for (const name of path.slice(part.length).split(sep)) {
    part = join(part, name);
    if (!stat(part)) {
      try { mkdirSync(part, { mode: 0o700 }); }
      catch (error) { if (error.code !== "EEXIST") throw error; }
    }
    requireThat(stat(part)?.isDirectory(), "A preview path is a link or is not a folder.");
    if (part === path || part === dirname(path)) privateFolder(part);
  }
  return path;
}

const page = folder => join(folder, "sample.html");
const data = folder => join(folder, "revision.json");
function ready(folder, readRegular) {
  privateFolder(folder);
  const read = file => {
    const st = stat(file);
    requireThat(st?.isFile() && st.nlink === 1 && !(st.mode & 0o077), "Expected a private preview file without links.");
    return readRegular(file, { link: false, max: 256 * 1024 });
  };
  const record = JSON.parse(read(data(folder)));
  const { digest, ...body } = record;
  requireThat(sha(JSON.stringify(body)) === digest && sha(read(page(folder))) === body.html, "A saved preview changed.");
  return { ...record, path: page(folder) };
}

const link = ({ digest, path }) => ({ digest, path, url: pathToFileURL(path).href });
function reply(record, history) {
  const earlier = history.filter(row => row.preview === record.preview && row.number < record.number).map(link);
  return JSON.stringify({ preview: record.preview, ...link(record), earlier,
    proof: "Selection logic checked", observed: record.observed });
}

function save(folder, record, html, readRegular) {
  const draft = join(folder, `.draft-${randomUUID()}`), final = join(folder, String(record.number));
  mkdirSync(draft, { mode: 0o700 });
  const options = { flag: "wx", mode: 0o400 };
  writeFileSync(page(draft), html, options);
  writeFileSync(data(draft), JSON.stringify(record), options);
  ready(draft, readRegular);
  requireThat(!stat(final), "This revision already exists.");
  renameSync(draft, final);
  return { ...record, path: page(final) };
}

export function preview(json, context) {
  const { readRegular, withLock, refuse } = context;
  let last;
  try {
    requireThat(typeof json === "string" && Buffer.byteLength(json) <= 49152, "Give one JSON request up to 48 KiB.");
    const request = JSON.parse(json);
    const folder = folderFor(context);
    return withLock(folder, () => {
      const history = [];
      for (const name of readdirSync(folder).filter(n => /^[1-9]\d*$/.test(n)).sort((a, b) => Number(a) - Number(b))) {
        const row = ready(join(folder, name), readRegular);
        requireThat(row.number === Number(name), "A saved revision moved.");
        history.push(row);
        if (row.preview === request?.preview) last = row;
      }
      const common = ["op", "turn", "key"];
      fields(request, common, ["preview", "sample", "check", "base", "latest", "edit"]);
      const { op, key, turn, check } = request;
      identifier(key);
      requireThat(typeof turn === "string" && /^[\w.:-]{1,128}$/.test(turn), "Give the direct owner turn reference.");
      const prior = history.find(row => row.key === key);
      if (op === "read") {
        fields(request, common, ["preview"]);
        const row = request.preview === undefined ? prior : last;
        requireThat(row, "No ready preview for this chief and project.");
        return reply(row, history);
      }
      const input = sha(normalized(request));
      if (prior) {
        requireThat(prior.input === input, "This request key already has different content.");
        return reply(prior, history);
      }
      let sample, preview;
      if (op === "new") {
        fields(request, [...common, "sample", "check"]);
        preview = `P${randomUUID()}`;
        sample = request.sample;
      } else {
        requireThat(op === "revise", "Use new, revise or read.");
        fields(request, [...common, "preview", "base", "latest", "edit", "check"]);
        preview = request.preview;
        requireThat(last, "No ready preview for this chief and project.");
        requireThat(last.digest === request.latest, "The latest revision changed.");
        const base = history.find(row => row.preview === preview && row.digest === request.base);
        requireThat(base, "No such base revision for this preview.");
        sample = revise(structuredClone(base.sample), request.edit);
      }
      validate(sample, check);
      const observed = checkAction(sample, check), html = render(sample);
      const body = { preview, number: (history.at(-1)?.number ?? 0) + 1, key, assertedTurn: turn,
        input, base: request.base, previous: last?.digest, sample, observed, html: sha(html) };
      const record = { ...body, digest: sha(JSON.stringify(body)) };
      return reply(save(folder, record, html, readRegular), history);
    });
  } catch (error) {
    refuse(`Preview stopped. ${error.message} ${last ? `Last ready revision ${last.digest} at ${last.path}` : "No ready file identified."}`);
  }
}
