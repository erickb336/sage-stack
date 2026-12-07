import "./test-env.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildBoardModel } from "../packages/sage-core/board-model.mjs";
import { renderTaskText } from "../packages/sage-core/board-render.mjs";
import { messageMiss } from "../packages/sage-core/message-checks.mjs";

export const SAMPLES = readFileSync(fileURLToPath(new URL("./fixtures/stop-messages.txt", import.meta.url)), "utf8")
  .split(/^==== /m).slice(1).map((part) => {
    const [head, ...body] = part.split("\n"), [, name, expect] = /^(.*) \| expect: (.*)$/.exec(head);
    return { name, text: body.join("\n").trim(), expect: expect === "none" ? [] : expect.split(", ") };
  });

test("the sample stop messages: each one gets exactly the problems that its line expects", () => {
  assert.ok(SAMPLES.length >= 10, `${SAMPLES.length} samples`);
  for (const { name, text, expect } of SAMPLES) assert.deepEqual(messageMiss(text)?.names ?? [], expect, name);
});

test("a message with no kind line is checked: its note names each problem, and the rules for every message", () => {
  const { kind, names, note } = messageMiss("Nothing has changed: T12 waits for G7.\n\nShould I start the wait again?");
  assert.equal(kind, null);
  assert.deepEqual(names, ["raw ids", "hidden ask"]);
  assert.match(note, /^sage: the owner reads your last message cold, and it breaks sage's rules for a message to the owner:\n- raw ids in the message: T12, G7\./);
  assert.match(note, /- the message asks the owner something, but has no "Needs you" part/);
});

test("only the three rules hold for a message with no kind: a long code block and tree marks pass", () => {
  assert.equal(messageMiss(`Done.\n\`\`\`\n${"x".repeat(120)}\n├─ a\n\`\`\``), undefined);
  assert.equal(messageMiss("The tree:\n├─ a\n└─ b"), undefined);
});

test("the ask rule reads only the message's own words: a heading, a quote, a table row, code and a link with ? do not ask", () => {
  for (const text of ["### What changed?\n\nThe board.", "> Can it wait?\n\nIt can.", "| Ask? | Yes |\n| --- | --- |", "Run `ls?`", "See http://127.0.0.1:43123/app/?", "**Why?**\nThe disk was full."])
    assert.equal(messageMiss(text), undefined, text);
  for (const text of ["Merge it now?", "- Should the old pages go?", "Approve the design? **", "Shall I go on (with the build)?"])
    assert.deepEqual(messageMiss(text)?.names, ["hidden ask"], text);
});

test("a pairing link passes only after the chat board, also in a message that names a kind", () => {
  const link = "Open http://127.0.0.1:4/app/#PAIR=abc to pair.";
  assert.deepEqual(messageMiss(link)?.names, ["pairing link"]);
  assert.equal(messageMiss(`sage board · 07:18 CET\n\n### Needs you\nNothing waits for you.\n\nMore: http://127.0.0.1:4\n\n${link}`), undefined);
  assert.deepEqual(messageMiss(`sage board · 07:18 CET\n\nMore: http://127.0.0.1:4\n\nRef: T9\n\nT9 waits. ${link}`)?.names, ["raw ids"], "the chief's own words after the board are checked");
  assert.ok(messageMiss(`PROGRESS\n\n${link}`).names.includes("pairing link"), "a message that names a kind");
});

test("F-T1378-4: the owner's task view, printed as it is at the start of the reply, passes; the chief's own words after it are checked", () => {
  const model = buildBoardModel([{ id: "sample", label: "Sample source", diagnostics: [], projects: [{ key: "sample/p", name: "p", diagnostics: [], tables: { tasks: [{ id: "T1", title: "Board names", size: "small", risk: "", route: "build,code-review,qa", state: "held", branch: "", pr: "7", round: "1", keys: "" }], gates: [] } }] }], { now: "2026-10-08T20:00:00Z" });
  const view = renderTaskText(model.tasks[0]);
  assert.match(view, /^\*\*Board names\*\* T1\n[\s\S]* PR 7\n/, "the view names the task's ids");
  assert.equal(messageMiss(view), undefined);
  assert.equal(messageMiss(`${view}\n\nThe task waits for its build.`), undefined);
  assert.deepEqual(messageMiss(`${view}\n\nT1 waits. Shall I start it?`)?.names, ["raw ids", "hidden ask"]);
  assert.deepEqual(messageMiss("**Board names** T1 merged today.")?.names, ["raw ids"], "a bold name with an id is no view");
});

test("F-T1378-5: a board reply that asks its open questions in the question's text form passes; that form is checked as a question", () => {
  const board = "sage board · 07:18 CET\n\n### 🔴 Needs you\n- Board pages: keep them? Answer below.\n\nMore: http://127.0.0.1:43123\n\nRef: sage-43265b/G434\n\nSage board is running: http://127.0.0.1:43123/app/#pair=abc · only on this Mac.";
  const question = SAMPLES.find((s) => s.name === "question that names its kind").text;
  assert.equal(messageMiss(`${board}\n\n${question}`), undefined);
  assert.deepEqual(messageMiss(`${board}\n\n${question.replace("\n\n### Due\n\nFriday.", "")}`)?.names, ["missing: Due"]);
  assert.deepEqual(messageMiss(`${board}\n\nThe board pages wait. Keep them?`)?.names, ["hidden ask"], "a plain ask after the board still needs Needs you");
});

test("F-T1378-9: ordinary prose: answered questions, a marked Needs you and a bold Ref pass; a key with its project and a question that ends in a path are caught", () => {
  for (const text of ["- Can the stop loop?\n  No: it stops once.", "Can the stop loop?\nNo: it stops once.", "Done.\n\n### 🔴 Needs you\n\nShall I merge it?", "Merged.\n\n**Ref:** T12 · PR 44", "Merged. **Ref:** T12", "Read it and/or skip it, as you like."])
    assert.equal(messageMiss(text), undefined, text);
  for (const [text, names] of [["The question sage-43265b/G434 waits.", ["raw ids"]], ["Shall I delete /Users/you/pages/old.html?", ["hidden ask"]], ["Shall I delete ~/old/?", ["hidden ask"]],
    ["Keep the logs and/or?", ["hidden ask"]], ["- Can the stop loop?\n- Does it stop an agent?", ["hidden ask"]], ["Merge it now?\n1. Yes\n2. No", ["hidden ask"]]])
    assert.deepEqual(messageMiss(text)?.names, names, text);
  assert.equal(messageMiss("See pages/T1375/research.md and ./T1375/notes/."), undefined, "a relative path with a file name, or that ends in /, is a path");
});
