import "./test-env.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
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
