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

test("F-T1386-9: a pairing link passes only in the board's start line after the chat board, also in a message that names a kind", () => {
  const link = "Open http://127.0.0.1:4/app/#PAIR=abc to pair.", board = "sage board · 07:18 CET\n\n### Needs you\nNothing waits for you.\n\nMore: http://127.0.0.1:4";
  assert.deepEqual(messageMiss(link)?.names, ["pairing link"]);
  assert.equal(messageMiss(`${board}\n\nSage board started: http://127.0.0.1:4/app/#pair=abc · only on this Mac.`), undefined);
  assert.deepEqual(messageMiss(`${board}\n\n${link}`)?.names, ["pairing link"], "F-T1386-9: a link written by hand after the board");
  assert.deepEqual(messageMiss(`${board}\n\nSage board started: http://127.0.0.1:4/app/#pair=abc · only on this Mac.\n\n\`\`\`\nhttp://127.0.0.1:4/app/#pair=abc\n\`\`\``)?.names, ["pairing link"], "a second copy in code");
  assert.deepEqual(messageMiss(`sage board · 07:18 CET\n\nMore: http://127.0.0.1:4\n\nRef: T9\n\nT9 waits. ${link}`)?.names, ["pairing link", "raw ids"], "the chief's own words after the board are checked");
  assert.ok(messageMiss(`PROGRESS\n\n${link}`).names.includes("pairing link"), "a message that names a kind");
});

test("F-T1396-11: the line before a pasted chat board is the board's only when it is the board's headline, with its label; the chief's own line there is still checked", () => {
  const own = "Open http://127.0.0.1:4/app/#pair=abc to pair. Shall I merge T12?", board = "sage board · 07:18 CET\n\n### Needs you\nNothing waits for you.\n\nMore: http://127.0.0.1:4";
  const names = ["pairing link", "raw ids", "hidden ask"];
  assert.deepEqual(messageMiss(`${board}\n\n${own}`)?.names, names, "after the board");
  assert.deepEqual(messageMiss(`${own}\n\n${board}`)?.names, names, "right before the board");
  assert.deepEqual(messageMiss(`Needs you soon: T12. ${own}\n\n${board}`)?.names, names, "a line that only starts like a label");
  for (const line of ["All is quiet: Nothing moves and nothing needs you.", "Needs you · 1 of 3: sample app asks: Keep the old pages?", "Needs you: sample app asks: Keep the old pages?", "Not updated: Not updated since 07:10 CET."])
    assert.equal(messageMiss(`${line}\n\n${board}`), undefined, line);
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

const BOARD = "sage board · 07:18 CET\n\n### Needs you\nNothing waits for you.\n\nMore: http://127.0.0.1:43123\n\nRef: T1";

test("F-T1386-2: a question right before a code block asks: the block ends its paragraph, so the line after the block is no answer", () => {
  assert.deepEqual(messageMiss("Shall I run this?\n```\nnpm test\n```\nIt takes a minute.")?.names, ["hidden ask"]);
  assert.equal(messageMiss("Can the stop loop?\nNo: it stops once."), undefined, "a question with its answer on the next line still passes");
});

test("F-T1386-3: the board's start line ends the chat board only in its printed forms, and a task view ends with its last decision row", () => {
  assert.deepEqual(messageMiss(`${BOARD}\n\nSage board shows T12 waiting. Shall I merge it?`)?.names, ["raw ids", "hidden ask"], "the chief's own line that starts like the start line");
  for (const line of ["Sage board started: http://127.0.0.1:43123/app/#pair=abc · only on this Mac.", "Sage board is running: http://127.0.0.1:43123/ · only on this Mac.",
    "Sage board is running: http://127.0.0.1:43123/, but the board command was updated after it started. Restart needed: run node board.mjs board --stop then ask for the board again."])
    assert.equal(messageMiss(`${BOARD}\n\n${line}`), undefined, line);
  const model = buildBoardModel([{ id: "sample", label: "Sample source", diagnostics: [], projects: [{ key: "sample/p", name: "p", diagnostics: [], tables: { tasks: [{ id: "T1", title: "Board names", size: "small", risk: "", route: "build,code-review,qa", state: "held", branch: "", pr: "7", round: "1", keys: "" }], gates: [],
    decisions: [{ at: "2026-10-08T19:00:00Z", task: "T1", decision: "held", why: "waits for T2 · see G4" }] } }] }], { now: "2026-10-08T20:00:00Z" });
  const view = renderTaskText(model.tasks[0]);
  assert.match(view, /\*\*Latest decisions\*\*\n2026-10-08T19\\:00\\:00Z · held · /, "the view ends with a decision row");
  assert.equal(messageMiss(view), undefined);
  assert.deepEqual(messageMiss(`${view}\nT1 waits for its build.`)?.names, ["raw ids"], "own words straight after the last row");
  assert.deepEqual(messageMiss(`${view}\nNext · build · then QA, T1 goes on.`)?.names, ["raw ids"], "F-T1386-16: own words in the shape a · b · c are no decision row: a row starts with its time");
  const empty = renderTaskText({ ...model.tasks[0], decisions: [] });
  assert.match(empty, /\*\*Latest decisions\*\*\nNo decisions recorded\.$/);
  assert.equal(messageMiss(empty), undefined);
  assert.deepEqual(messageMiss(`${empty}\nNote · T12 waits · merge it?`)?.names, ["raw ids", "hidden ask"], "F-T1386-20: after a view with no decisions too");
});

test("F-T1386-4: a line that only looks like the start of a view, with no end line, is read as the chief's own words", () => {
  assert.deepEqual(messageMiss("sage board · today\n\nT12 waits. Shall I merge it? http://x/#pair=abc")?.names, ["pairing link", "raw ids", "hidden ask"]);
  assert.deepEqual(messageMiss("**Status** T12 · merged\n\nShall I start the next one?")?.names, ["raw ids", "hidden ask"]);
});

test("F-T1386-7: a question with an emoji after its mark asks the owner", () => {
  for (const text of ["The build is ready. Merge it now? 🚀", "Shall I go on? 👍🏽", "Keep it? 🙂️"]) assert.deepEqual(messageMiss(text)?.names, ["hidden ask"], text);
  assert.equal(messageMiss("The build is ready 🚀"), undefined);
});

test("F-T1386-19: a tick or a cross after a question answers it on its line, so a status checklist asks nothing", () => {
  for (const mark of ["✅", "✔", "✔️", "☑️", "✓", "❌", "✖", "✗", "❎"]) {
    const text = `Status:\n\n- Tests pass? ${mark}\n- Docs updated? ${mark}\n- CI green? ✅`;
    assert.equal(messageMiss(text), undefined, text);
  }
  assert.deepEqual(messageMiss("Status:\n\n- Tests pass? ✅\n- Merge it now? 🚀")?.names, ["hidden ask"], "a question with no tick on its line still asks");
});

test("F-T1386-11: the reply to an unknown task, printed as it is, passes; the chief's own words after it are checked", () => {
  const unknown = "sage: Unknown task T9. Nearest recorded ids: T8, T10, T7. No task was opened.";
  assert.equal(messageMiss(unknown), undefined);
  assert.equal(messageMiss(`${unknown}\n\nThe nearest tasks are the login fix and the board names.`), undefined);
  assert.deepEqual(messageMiss(`${unknown}\n\nDo you mean T8?`)?.names, ["raw ids", "hidden ask"]);
});

test("F-T1386-21: after the chat board, only the exact lines of the board's start command pass; any other text, link or id on such a line is checked", () => {
  const port = "43123", pair = "http://127.0.0.1:43123/app/#pair=Q2xhdWRlIG5ldmVyIHBhc3RlcyB0aGlzIGxpbmsgYnkgaGFuZA&project=sage-43265b";
  const pairs = " The link pairs the first browser that opens it, once, within 10 minutes.";
  const exact = [`Sage board started: ${pair} · only on this Mac.${pairs}`, `Sage board is running: ${pair} · only on this Mac.${pairs}`,
    `sage board: the board started, but this shell cannot reach 127.0.0.1 (for example a sandbox); open ${pair} in a browser.${pairs}`,
    `sage board: a program listens on 127.0.0.1:${port}, but this shell cannot connect to it (for example a sandbox), so ensure starts no second board. If it is the board, open ${pair} in a browser.${pairs} If it is another program: Stop that program, or move the board to a free port: run node '/Users/o b/.claude/plugins/sage/board/cli.mjs' board --port 43124 --config /Users/ob/.config/sage-board/board.json (any free port from 1024 to 65535 works).`];
  for (const line of exact) assert.equal(messageMiss(`${BOARD}\n\n${line}`), undefined, line);
  for (const line of ["sage board: T12 waits for G7. Shall I merge it?", "Sage board started: T12 waits for G7. Shall I merge it?"])
    assert.deepEqual(messageMiss(`${BOARD}\n\n${line}`)?.names, ["raw ids", "hidden ask"], line);
  assert.deepEqual(messageMiss(`${BOARD}\n\n${exact[0]} T12 waits for G7. Shall I merge it?`)?.names, ["pairing link", "raw ids", "hidden ask"], "words added to an exact line");
  for (const line of [exact[2].replace(pair, `${pair} or http://evil.example/#pair=q`), exact[0].replace(pair, `${pair}&next=http://evil.example`), `sage board: open ${pair} now.`, exact[3].replace("node '/Users/o b", "node 'http://evil.example/#pair=q")])
    assert.deepEqual(messageMiss(`${BOARD}\n\n${line}`)?.names, ["pairing link"], line);
});

test("F-T1386-2 (kept as today): a question with another line right under it, in the same paragraph, counts as answered and passes", () => {
  for (const text of ["Should I merge it?\nIt merges at noon.", "- Can the stop loop?\n  No: it stops once."]) assert.equal(messageMiss(text), undefined, text);
  assert.deepEqual(messageMiss("Should I merge it?\n\nIt merges at noon.")?.names, ["hidden ask"], "a blank line ends the paragraph");
});

test("F-T1386-6 (kept as today): a question that the chief answers only in the next paragraph still asks the owner", () => {
  assert.deepEqual(messageMiss("Why did the build fail?\n\nThe disk was full, so I cleaned it.")?.names, ["hidden ask"]);
  assert.equal(messageMiss("Why did the build fail?\nThe disk was full, so I cleaned it."), undefined, "the same answer on the next line passes");
});

test("F-T1386-1 (kept as today): a name in the shape of an id, such as G20, is stopped once as a raw id", () => {
  assert.deepEqual(messageMiss("The G20 summit moved the release to Friday.")?.names, ["raw ids"]);
  assert.equal(messageMiss("The summit moved the release to Friday."), undefined, "the same words without the id-shaped name pass");
});

test("F-T1386-10 (kept as today): the Ref line is not read, so ids and a question in its prose pass", () => {
  assert.equal(messageMiss("Done.\n\nRef: T901 and also T902 waits for G5. Shall I merge it?"), undefined);
  assert.deepEqual(messageMiss("Done. T902 waits for G5.\n\nRef: T901")?.names, ["raw ids"], "the same ids above the Ref line are read");
});
