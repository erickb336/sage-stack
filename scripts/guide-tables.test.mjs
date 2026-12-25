import "./test-env.mjs";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BOARD_PHRASES } from "../packages/sage-core/board-intent.mjs";
import { COUNT_KEYS } from "../packages/sage-core/logbook-fields.mjs";
import { PHRASES } from "../packages/sage-core/mode-policy.mjs";
import { FORMS, READ_FORMS } from "../packages/sage-core/state-forms.mjs";
import { ROOT } from "./build.mjs";
import { GUIDE, guideTables, tableEnd, tableStart } from "./guide-tables.mjs";

const block = (name) => `${tableStart(name)}\n${tableEnd(name)}`;
function guide(t, pages) {
  const root = mkdtempSync(join(tmpdir(), "guide-tables-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, GUIDE), { recursive: true });
  for (const [name, text] of Object.entries(pages)) writeFileSync(join(root, GUIDE, name), text);
  return root;
}
const ALL = { "a.md": `# A\n\n${block("phrases")}\n`, "b.md": `# B\n\n${block("commands")}\n\nText after.\n\n${block("limits")}\n` };

test("the tables on the guide's pages hold every phrase, every command form and every setting of the code", () => {
  const pages = guideTables(ROOT), text = [...pages.values()].join("\n");
  for (const phrase of Object.keys(PHRASES)) assert.ok(text.includes(`| \`${phrase}\` |`), phrase);
  for (const [a, b] of BOARD_PHRASES) assert.ok(text.includes(`\`${a}\` or \`${b}\``), a);
  for (const { form } of FORMS) assert.ok(text.includes(`| \`sage ${form.replace(/\|/g, "\\|")}\` |`), form);
  for (const form of READ_FORMS) assert.ok(text.includes(`\`${form}\``), form);
  for (const [key, { value, floor, top }] of Object.entries(COUNT_KEYS)) assert.ok(text.includes(`| \`${key}\` | ${value} | ${floor} to ${top} |`), key);
});

test("a table fills only between its two lines, and the page text around it stays", (t) => {
  const pages = guideTables(guide(t, ALL)), b = pages.get(`${GUIDE}/b.md`);
  assert.ok(b.startsWith(`# B\n\n${tableStart("commands")}\n\nAny agent may run the read forms: `), b.slice(0, 200));
  assert.ok(b.includes(`${tableEnd("commands")}\n\nText after.\n\n${tableStart("limits")}`));
  assert.ok(b.includes("| `max_agents` | 40 | 1 to 50 |"));
  assert.equal(guideTables(guide(t, Object.fromEntries([...pages].map(([f, s]) => [f.split("/").pop(), s])))).get(`${GUIDE}/b.md`), b, "a second build gives the same page");
});

test("a command's row says who runs it: anyone for a read form, the owning chief or its lead for a task's write", () => {
  const text = guideTables(ROOT).get(`${GUIDE}/reference.md`);
  assert.match(text, /\| `sage status` \| anyone, also an agent \|/);
  assert.match(text, /\| `sage verdict <T>` \| the task's owning chief, or its lead \|/);
  assert.match(text, /\| `sage gate answer\\\|undo` \| you, or the chief for you \|/);
  assert.match(text, /\| `sage pages <T> record <file>` \| a chief, or the task's lead \|/);
  assert.match(text, /\| `sage gate add \[<T>\]` \| a chief; with `<T>`, the task's owning chief \|/);
  assert.match(text, /\| `sage milestone propose \[<M>\]` \| a chief \|/);
});

const guidePages = () => readdirSync(join(ROOT, GUIDE)).filter((name) => name.endsWith(".md")).map((name) => `${GUIDE}/${name}`);

test("no guide page has a placeholder such as <n> outside code: GitHub shows it as nothing", () => {
  for (const file of guidePages()) {
    const text = readFileSync(join(ROOT, file), "utf8").replace(/^ *(`{3,})[^\n]*\n[\s\S]*?^ *\1$/gm, "").replace(/`[^`\n]*`/g, "");
    assert.deepEqual(text.match(/<(?!\/?(?:a|br|picture|source|img|details|summary|strong)\b)[a-z][^>\n]*>/gi) ?? [], [], file);
  }
});

test("the help skill may read every guide page but the page that moved, and its list names the same pages", () => {
  const text = readFileSync(join(ROOT, "packages/sage-claude/skills/sage-help/SKILL.md"), "utf8");
  const allowed = [...text.matchAll(/Bash\(curl -fsS https:\/\/raw\.githubusercontent\.com\/erickb336\/sage-stack\/main\/([^)]+)\)/g)].map(([, path]) => path);
  const listed = [.../^ *The paths: (.*)$/m.exec(text)[1].matchAll(/`([^`]+)`/g)].map(([, path]) => path);
  assert.deepEqual(listed, allowed);
  assert.deepEqual([...allowed].sort(), ["README.md", ...guidePages().filter((file) => file !== `${GUIDE}/using-sage.md`)].sort());
});

test("a page that names an unknown table, and a table on no page, stop the build with the fix", (t) => {
  assert.throws(() => guideTables(guide(t, { ...ALL, "c.md": block("colours") })), /c\.md: there is no generated table "colours"/);
  assert.throws(() => guideTables(guide(t, { "a.md": ALL["a.md"] })), /no page of docs\/guide has the commands table/);
  assert.throws(() => guideTables(guide(t, { ...ALL, "a.md": tableStart("phrases") })), /a\.md: the phrases table needs the lines/);
});
