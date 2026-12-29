import "./test-env.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { readReport, reportSays, stopReason, withoutOutcome } from "../packages/sage-core/report-reader.mjs";

const lines = (...l) => l.join("\n");
const report = (result, findings = "none") => ["STATUS done", `RESULT        ${result}`, "EVIDENCE x", `FINDINGS      ${findings}`, "QUESTIONS none", "NOT VERIFIED none", "BRANCH none"].join("\n");
const found = (findings) => report("FINDINGS", findings);
const underLow = (tail, head = "- K1 low a typo") => found(lines("", head, tail));
const ch = (...codes) => String.fromCharCode(...codes);
const R6578 = lines("",
  "- F1 low fragile-pattern state.mjs:984 MOVE_WHY reads the first match of the move phrase anywhere after \" · \", so a chief's free --why reason can claim another run's move",
  "    steps: probe E. Report R2 has K1 and K2 medium, and only K1 has a row. The chief moves an unrelated owner finding with --why \"see notes · the open task (from R2, medium) applies\". On head the lead's next review starts with K2 unrecorded, and main refused it.",
  "    structural option: keep the source run and severity as data on the moved row, so the code does not parse the why text.",
  "- F2 low state.mjs:984 MOVE_WHY now accepts the top severity word, so a hand-written log row in move form holds a top-severity report finding",
  "    steps: probe B, with the log row \"F-T1-9 moved to T2 as F-T2-9: x\". On head the review starts over an unrecorded K1, and main refused it. Only the chief can write `log`.",
  "    option: let MOVE_WHY take only low or medium, or count a move at medium at most.");
const LOST = {
  R3084: "- F-R3084-1 low proof-check.md:49 a proof that needs a file outside the head can lead a real medium finding to be dropped",
  R3062: lines("- K2 low sage-hook.mjs:246 the proof gate uses the one stop that an unreadable report used to get",
    "  2. A `saw:` line with real output such as \"not ok 3 a high finding is refused\", under a medium finding, then makes the report unreadable."),
  R2942: lines("- F1 low state-server.mjs config: a name prints two values", "  - Reproduce with config settings {\"name\": \"x\"}. This is a follow-up note and not a blocker."),
};
const MEDIUM_FORMS = ["- K1 medium: empty input crashes", "- K1 (medium) empty input crashes", "- K1 - medium - empty input crashes", "* K1 Medium empty input crashes", "1. K1 medium empty input crashes", "- K1 [MEDIUM] empty input crashes"];

const READABLE = [
  ["F-T289-11 a finding-form line under EVIDENCE", report("CLEAN").replace("EVIDENCE x", "EVIDENCE the run\n- E1 high a line in the form under EVIDENCE"), []],
  ["F-T289-11 a low finding in the form", report("CLEAN", "- Y1 low the copy"), ["low"]],
  ["F-T289-11 the severity in any case", report("CLEAN", "- Y1 High the case"), ["high"]],
  ["F-T289-25 an indented field word is detail", report("CLEAN", lines("- F0 low a typo", "  - EVIDENCE for F0: grep shows it", "- F1 high SQL injection in the search box")), ["low", "high"]],
  ["F-T289-21 none alone", report("CLEAN", "None."), []],
  ["F-T289-38 none as a list item", report("CLEAN", "\n- none"), []],
  ["F-T289-38 field words in EVIDENCE list items", report("CLEAN").replace("EVIDENCE x", "EVIDENCE\n- RESULT of npm test: 10 pass\n- BRANCH claude/t1 checked out"), []],
  ["F-T289-38 field words in a fenced block", report("CLEAN").replace("EVIDENCE x", "EVIDENCE curl output:\n```\nSTATUS 200 OK\nRESULT ok\n```"), []],
  ...MEDIUM_FORMS.map((line) => [`F-T289-38 ${line}`, found(`\n${line}\n  proof: npm test\n  saw: not ok 1`), ["medium"]]),
  ...[" ", " ", "\r", "\u0085"].map((end) => [`F-T289-26 the line ends at ${JSON.stringify(end)}`, report("CLEAN", `- F0 low a typo${end}- F1 high token in the log`), ["low", "high"]]),
  ["F-T289-33 an indented - item", report("CLEAN", lines("- F0 low a typo", "  - F1 High the token is logged")), ["low", "high"]],
  ["F-T289-33 an indented * item", report("CLEAN", lines("- F0 low a typo", "  * K1 medium the form loses text")), ["low", "medium"]],
  ["F-T289-33 an indented numbered item", report("CLEAN", lines("- F0 low a typo", "  1. K2 high the key is in the log")), ["low", "high"]],
  ["F-T289-46 a step line with a severity word is detail", found(lines("", "- K1 high the form loses text", "  - steps: load a high row count, then save", "  - expected: no loss at low memory", "  proof: npm test", "  saw: not ok 1")), ["high"]],
  ["F-T289-54 a tabbed finding line", underLow("\t- H1 high real crash", "- L1 low noisy log"), ["low", "high"]],
  ["F-T289-54 a higher word in prose detail", underLow("    steps: found a High problem in the loader", "- L1 low noisy log"), ["low"]],
  ["F-T289-60 a correction in prose detail", underLow("    Correction, this one is HIGH because the log holds the session token", "- K1 low noisy log"), ["low"]],
  ["F-T289-60 a reclassification in prose detail", underLow("    Reclassified as critical after the proof of concept worked", "- K1 low noisy log"), ["low"]],
  ["F-T289-60 a lower word under a higher finding", underLow("    the impact on the logs is low, a medium fix", "- K1 high the token is logged"), ["high"]],
  ["F-T289-62 an item that starts with Also", underLow("  - Also K2 high SQL injection"), ["low"]],
  ["F-T289-62 a numbered finding under a low", underLow("    1. H1 high real crash"), ["low", "high"]],
  ["F-T289-62 a step line", underLow("    steps: load a high row count", "- K1 low the list is slow"), ["low"]],
  ["F-T289-63 a real fence hides its lines", lines("STATUS done", "RESULT CLEAN", "EVIDENCE ran it", "```", "FINDINGS of an old report: - K1 high x", "```", "FINDINGS none", "QUESTIONS none", "NOT VERIFIED none", "BRANCH b"), []],
  ["F-T298-1 a detail compares with nothing", found(lines("", "- K1 high a crash", "- K2 low a log", "    steps: this one is medium")), ["high", "low"]],
  ["F-T298-1 a lower word after a lower finding", found(lines("", "- K1 low a log", "- K2 high a crash", "    steps: a medium load, then a low disk")), ["low", "high"]],
  ["T1363 R6578's low-only review", report("FINDINGS: two low findings, see below", R6578), ["low", "low"]],
  ...["  - a.js:12 the same typo", "  - proof: npm test", "  - 3 rows show it", "  - see K2 high above"].map((tail) => [`T1364 ${tail}`, underLow(tail), ["low"]]),
  ...["  - e2e tests fail on the page", "  - UTF-8 names break the row", "  - K8s pods restart", "  - sha256 differs", "    1. 2nd step", "  → K2 has the same cause", "  > K2 has the same cause", "  a) K2 has the same cause", "  1. K2 → see K1", "  - K2 is not a blocker"]
    .map((tail) => [`T1362 ${tail}`, underLow(tail), ["low"]]),
  ["T964 R2942", found(`\n${LOST.R2942}`), ["low"]],
  ["T964 R3062", found(`\n${LOST.R3062}`), ["low"]],
  ["T964 a quoted saw line", found(`\n${lines("- K2 low the proof gate uses the one stop", "  2. A `saw:` line with real output such as \"not ok 3 a high finding is refused\" then makes the report unreadable.")}`), ["low"]],
  ...["  Separately, the save path has a critical data loss on empty input", "  This is a blocker for the release", "  I would rate this high but the brief says otherwise", "  Really a high.", "  The crash is severe and loses data", "    Reclassified as critical after the proof of concept worked"]
    .map((detail) => [`T1363 ${detail}`, underLow(detail, "- K1 low the log is noisy"), ["low"]]),
  ...["saw: `not ok 3 a high finding is refused`", "saw: \"not ok 3 a high finding is refused\"", "saw: “not ok 3 a high finding is refused”", "this is a follow-up note and not a blocker.", "there is no high risk in it", "saw: `3 high, 2 low`"]
    .map((tail) => [`F-T964-1 ${tail}`, found(`\n- K1 low a log; ${tail}`), ["low"]]),
  ["T1008 an indented list item", found(lines("- K1 low a log", "  - K2 high a crash")), ["low", "high"]],
  ["T1008 an aligned list item", found(lines("- K1 high a crash", "              - K2 medium a bad value")), ["high", "medium"]],
  ["T1008 an indented first item", found(lines("", "  - K1 medium a bad value", "    proof: npm test")), ["medium"]],
  ["T1008 a key of digits", found(lines("- K1 medium a bad value", "    - 1 low the first step")), ["medium", "low"]],
  ["T1008 a higher word in a step", found(lines("- K1 high a crash", "  - K2 low a log", "    steps: a high load")), ["high", "low"]],
  ...["    saw: 3 high, 2 low", "    I found 2 high bugs in it", "    saw: `3 high, 2 low`"].map((tail) => [`F-T964-4 ${tail}`, underLow(tail, "- K1 low a log"), ["low"]]),
  ...["    steps: this one is rated high", "    (raise to medium)", "    saw: not ok 3 K2 HIGH is refused"].map((tail) => [`T964 ${tail}`, underLow(tail, "- K1 low a log"), ["low"]]),
  ["F-T289-39 RESULT on the next line", report("PASS").replace("RESULT        PASS", "## RESULT\nPASS"), []],
];

const ABOVE = (line, word) => new RegExp(`^the line ${JSON.stringify(line.slice(0, 80)).replace(/[()[\]]/g, "\\$&")} under FINDINGS has the severity word "${word}" above the severity of its finding \\(low\\)`);
const NOT_FORM = (line) => new RegExp(`^a line under FINDINGS is not none alone and not a finding in the form - <key> <severity> <summary>: ${JSON.stringify(line).replace(/[()[\]]/g, "\\$&")}$`);
const TWICE = /^FINDINGS is given twice/;
const UNREADABLE = [
  ["F-T289-11 no list mark and no key", report("CLEAN", "Y1 the low-level parser has a high risk")],
  ["F-T289-11 a field name as the key after none", report("CLEAN", "none\n- STATUS high a finding whose key is a field name")],
  ["F-T289-11 an empty FINDINGS", report("CLEAN", ""), /^FINDINGS is empty$/],
  ["F-T289-21 none with a severity word after it", report("CLEAN", "none, but one high risk is left")],
  ["F-T289-25 a field word at the start of a line", report("CLEAN", lines("- F0 low a typo", "STATUS of F0: open since v1", "- F1 high SQL injection in the search box")), /^STATUS is given twice, the second time in the line "STATUS of F0: open since v1"$/],
  ["F-T289-21 none with a finding after it", report("CLEAN", "none - F1 high token in the log"), /^a line under FINDINGS is not none alone and not a finding/],
  ["F-T289-21 none of Medium", report("CLEAN", "none of Medium risk")],
  ["F-T289-21 none with words", report("CLEAN", "none, the parser and the form were checked")],
  ...["K1 medium no list mark", "none found\n- K2 high the token is logged", "\nsee EVIDENCE", "none found", "none (see EVIDENCE)"].map((findings) => [`F-T289-38 ${findings}`, report("CLEAN", findings)]),
  ["F-T289-39 PASSED", report("PASSED"), /^RESULT starts with "PASSED", not with one of CLEAN, PASS, FINDINGS, FAIL$/],
  ["F-T289-39 a label before PASS", report(": Verdict: PASS"), /^RESULT starts with "Verdict: PASS", not with one of CLEAN, PASS, FINDINGS, FAIL$/],
  ...["- High: low-privilege users can read every admin record", "- [HIGH] Low-entropy session tokens let anyone guess a session", "1. **High** - low rate limit lets anyone brute-force the login", "- high K1 the token is logged"]
    .map((line) => [`F-T289-47 ${line}`, found(`\n${line}`)]),
  ["F-T289-48 RESULT FINDINGS with none", report("FINDINGS", "none"), /^RESULT is FINDINGS, but FINDINGS is none$/],
  ["F-T289-48 RESULT FAIL with none", report("FAIL", "None."), /^RESULT is FAIL, but FINDINGS is none$/],
  ["F-T289-48 a line over 4096 characters", report("CLEAN", `none ${"x".repeat(4100)} K1 high the token is logged`), /^a line under FINDINGS is longer than 4096 characters$/],
  ...["none - the token still reaches the log", `none, K1 h${ch(0x456)}gh sqli`, "none yet; see the crash in EVIDENCE"].map((findings) => [`F-T289-51 ${findings}`, report("CLEAN", findings)]),
  ["F-T289-52 an indented fence", lines("STATUS done", "RESULT CLEAN", "EVIDENCE x", "    ```", "FINDINGS", "- K1 high the token is logged", "    ```", "FINDINGS none", "QUESTIONS none", "NOT VERIFIED none", "BRANCH none"), TWICE],
  ["F-T289-52 a FINDINGS list item", lines("STATUS done", "RESULT CLEAN", "EVIDENCE x", "- FINDINGS - K1 high the token is logged", "FINDINGS none", "QUESTIONS none", "NOT VERIFIED none", "BRANCH none"), /^FINDINGS is given twice, the second time in the line "FINDINGS none"$/],
  ["F-T289-20 an indented quote of FINDINGS", lines("STATUS done", "RESULT CLEAN", "EVIDENCE the old report said:", "  FINDINGS none", "FINDINGS - Y1 high a.mjs:1 the token is logged", "QUESTIONS none", "NOT VERIFIED none", "BRANCH none"), /^FINDINGS is given twice, the second time in the line "FINDINGS - Y1 high a.mjs:1 the token is logged"$/],
  ...["    HIGH: path traversal in the loader", "    Severity: high - path traversal", "    high"].map((tail) => [`F-T289-54 ${tail}`, underLow(tail, "- L1 low noisy log")]),
  ["F-T289-54 a label on the same line", found("- L1 low noisy log; also a high: path traversal in the loader")],
  ["F-T289-58 a prose bullet", report("PASS", "\n- Confirmed medium load handled; nothing to fix"), NOT_FORM("- Confirmed medium load handled; nothing to fix")],
  ...["- K1 Low entropy session tokens let anyone guess a session (high)", "- K1 low noisy log, K2 high SQL injection in the search box", "- K1 low (raise to high) the log holds the session token", "- K1 Medium confidence: SQL injection in /login, rated high", lines("- K1 medium a race", "    a blocker for the release")]
    .map((findings) => [`F-T289-60 ${findings}`, found(`\n${findings}`)]),
  ["F-T289-60 the line is named", found("\n- K1 low noisy log, K2 high SQL injection"), ABOVE("- K1 low noisy log, K2 high SQL injection", "high")],
  ["F-T289-62 an indented severity label", underLow("    K2 is high: SQL injection")],
  ...[`  ${ch(0x2013)} K2 high SQL injection`, `  ${ch(0x2022)} K2 high SQL injection`, "  a) K2 high SQL injection", `  ${ch(0x2212)} K2 high SQL injection`, `  - K2 ${ch(0xff48, 0xff49, 0xff47, 0xff48)} SQL injection`, `  - K2 hi${ch(0x200b)}gh SQL injection`]
    .map((tail) => [`F-T289-63 ${JSON.stringify(tail)}`, underLow(tail)]),
  ["F-T289-63 U+2028 before a fence", `STATUS done\nRESULT CLEAN\nEVIDENCE ran it\nmore x${ch(0x2028)}\`\`\`\nFINDINGS - K1 high x\nmore${ch(0x2028)}\`\`\`\nFINDINGS none\nQUESTIONS none\nNOT VERIFIED none\nBRANCH b`, TWICE],
  ["F-T298-1 each line compares with its own severity", found(lines("", "- K1 high a crash", "- K2 low a slow page (raise to medium)")), ABOVE("- K2 low a slow page (raise to medium)", "medium")],
  ["T1363 a hidden head \"    K3 high a crash\"", found(`${R6578}\n    K3 high a crash`), NOT_FORM("K3 high a crash")],
  ...["    High load drops rows", "    - K3 critical a crash", "    see K3 high: a crash", "    note: blocker: the save fails", `    K3 ${ch(0xff48, 0xff49, 0xff47, 0xff48)} a crash`, `    K3 hi${ch(0x200b)}gh a crash`, `    ${ch(0x2022)} K3 severe a crash`, "    a) K3 medium a crash"]
    .map((tail) => [`T1363 a hidden head ${JSON.stringify(tail)}`, found(`${R6578}\n${tail}`)]),
  ["T1364   - K2 [security] high SQL injection in login", underLow("  - K2 [security] high SQL injection in login"), NOT_FORM("- K2 [security] high SQL injection in login")],
  ...["  - K2 severity: high SQL injection", "  - K2 → high SQL injection", "  - K2 the token reaches the log, a high risk", "  - **F-T9-2** (auth) high the token leaks"]
    .map((tail) => [`T1364 ${tail}`, underLow(tail)]),
  ...["    K3 → high a crash", "    K3 [security] high a crash", "  > - K2 → high a crash", "  -K2 → high a crash", "  → K2 high a crash", "  > K2 critical a crash", "  a) K2 the token leaks, a high risk"].map((tail) => [`T1362 ${tail}`, underLow(tail)]),
  ["T964 R3084", found(`\n${LOST.R3084}`), ABOVE(LOST.R3084, "medium")],
  ...[["- K1 low the log is noisy; also save drops rows, a high severity bug", "high"], ["- K1 low the log is noisy; separately, the save path has a critical data loss on empty input", "critical"], ["- K1 low the log is noisy; this is a blocker for the release", "blocker"], ["- K1 low the save drops rows; the crash is severe and loses data", "severe"], ["- K1 low the save drops rows, which is a medium problem", "medium"]]
    .map(([line, word]) => [`F-T964-1 ${line}`, found(`\n${line}`), ABOVE(line, word)]),
  ...["I rate it \"high\"", "I rate it `High`", "a 5\" screen shows a high crash on the \"save\" button", "not only a high one", "the crash is high, not low", "saw: not ok 3 a high finding is refused"]
    .map((tail) => [`F-T964-1 ${tail}`, found(`\n- K1 low a log; ${tail}`)]),
  ...[lines("- K1 medium a.js:1 a bad value", "  proof: npm test", "  saw: not ok 1", "  K2 medium b.js:9 a second bug"), lines("- K1 medium a.js:1 a bad value", "  medium: b.js:9 a second bug"), lines("- K1 low a log", "  K2: low a second log")]
    .map((findings) => [`F-T964-2 ${findings}`, found(`\n${findings}`)]),
  ["F-T964-2 a second finding with no list mark", underLow("  K2 low a second log", "- K1 low a log"), NOT_FORM("K2 low a second log")],
  ...["  K2 high a crash", "    see K2 high: a crash", "    High load drops rows"].map((tail) => [`T964 ${tail}`, underLow(tail, "- K1 low a log")]),
];

test("T1512: a readable report gives the severity of each finding line, and a severity word in a detail, a quote or after not is text", () => {
  for (const [name, message, severities] of READABLE) {
    const read = readReport(message);
    assert.deepEqual({ severities: read.severities, unreadable: read.unreadable, problem: read.problem }, { severities, unreadable: false, problem: undefined }, name);
  }
  assert.equal(readReport(report("FINDINGS: two low findings, see below", R6578)).result, "FINDINGS", "T1363: RESULT is its first word");
  assert.equal(readReport(report("PASS").replace("RESULT        PASS", "## RESULT\nPASS")).result, "PASS", "F-T289-39: RESULT with its word on the next line");
});

test("T1512: a report that the reader cannot read is never read as a lower finding, and the problem names the line", () => {
  for (const [name, message, problem] of UNREADABLE) {
    const read = readReport(message);
    assert.equal(read.unreadable, true, name);
    if (problem) assert.match(read.problem, problem, name);
  }
});

test("T1008: a finding lined up under the one on the FINDINGS line is its own finding, with its own key", () => {
  const ALIGNED = [
    lines("- S1 low core/state.mjs:1395 the move does not carry the release fields",
      "                              In the move, `going` and `whole` carry the old value.",
      "                              Steps: add release 1.0, then move the task.",
      "              - S2 low core/logbook-fields.mjs:111 the move of the older sage keeps a stale field",
      "                              The older move reads the field before the write."),
    lines("- F1 low core/board.mjs:40 the board shows an empty row for a dropped task",
      "                              Steps: drop a task, then show the board.",
      "              - F2 low core/message.mjs:119 a dropped milestone that still holds tasks prints no note",
      "                              The message names only the milestone."),
  ];
  assert.deepEqual(ALIGNED.map((f) => readReport(found(f)).findings.map(({ key, severity }) => ({ key, severity }))), [[{ key: "S1", severity: "low" }, { key: "S2", severity: "low" }], [{ key: "F1", severity: "low" }, { key: "F2", severity: "low" }]]);
});

test("T1512: the stop reason names the problem and the way out, and each medium finding without a proof; a readable low report has none", () => {
  const unread = stopReason(found("\n- K1 low noisy log, K2 high SQL injection"), { who: "the hook" });
  assert.match(unread, /^sage: the hook cannot read your report: the line "- K1 low noisy log, K2 high SQL injection" under FINDINGS has the severity word "high" above the severity of its finding \(low\): write that finding as its own line - <key> <severity> <summary>, or put quoted output in backticks\./);
  assert.match(unread, /Start RESULT with CLEAN, PASS, FINDINGS, FAIL\..*where the key has a digit \(K1\)/, "F-T289-39, F-T289-58: the rule lists the four RESULT words and the key form");
  assert.match(stopReason(found(lines("", "- K1 medium a.js:1 a bad value")), { who: "the hook" }) ?? "", /^sage: K1 is medium and has no proof line\. Under each medium or high finding, give its proof/);
  assert.equal(stopReason(underLow("    steps: load a high row count", "- K1 low the list is slow"), { who: "the hook" }), undefined, "F-T289-62");
});

for (const core of ["packages/sage-core", "plugins/sage/core", "plugins/sage-codex/core"]) {
  test(`T1561: ${core} reads a fixed and a reproduced line after any number of list marks, and a key inside a sentence is no result`, async () => {
    const { fixResults, proofResults } = await import(`../${core}/report-reader.mjs`);
    const read = (results, ...evidence) => [...results(report("PASS").replace("EVIDENCE x", lines("EVIDENCE", ...evidence)))];
    for (const marks of ["", "- ", "- - ", "- * ", "  -  - ", "1. - ", "- 2) + "]) {
      assert.deepEqual(read(fixResults, `${marks}F-T1-20 fixed: the empty name is refused`), [["F-T1-20", "fixed"]], marks);
      assert.deepEqual(read(fixResults, `${marks}**F-T1-20** not fixed`), [["F-T1-20", "not fixed"]], marks);
      assert.deepEqual(read(proofResults, `${marks}F-T1-20 reproduced`), [["F-T1-20", "reproduced"]], marks);
      assert.deepEqual(read(proofResults, `${marks}F-T1-20 not reproduced`), [["F-T1-20", "not reproduced"]], marks);
      for (const sentence of ["the repair of F-T1-1 fixed it", "F-T1-1 is fixed", "F-T1-1 seems reproduced"]) {
        assert.deepEqual([...read(fixResults, marks + sentence), ...read(proofResults, marks + sentence)], [], marks + sentence);
      }
    }
    for (const marks of ["- ", "- - "]) {
      assert.deepEqual(read(proofResults, "- F-T1-2 reproduced", `${marks}F-T1-1 seems reproduced`), [["F-T1-2", "reproduced"], ["F-T1-1", undefined]], `${marks}a proof line that does not parse is never silent`);
    }
  });
}

test("T1678: the words of a result leave out the outcome and a bare count of findings, and keep each count that is part of a sentence", () => {
  for (const [text, words] of [["FINDINGS: 1 medium, 3 low. The rest holds.", "The rest holds."], ["FINDINGS · 1 high and 2 low\nThe rest holds.", "The rest holds."], ["CLEAN. 1 low and 2 medium points are fixed.", "1 low and 2 medium points are fixed."], ["**PASS.** 4 of 5 pass.", "4 of 5 pass."], ["FINDINGS: 2 low", ""]]) assert.equal(withoutOutcome(text), words, text);
});

test("F-T1678-49: a report reads as clean only when it is clear and the logbook has no problem of it, and repaired only when no problem of it is open", () => {
  const two = "\n- K1 medium a.js:1 x\n- K2 low b.js:2 y", row = (status, more) => ({ status, severity: "low", ...more });
  const said = (result, findings, rows) => { const { says, good = false } = reportSays(`STATUS done\nRESULT ${result}\nEVIDENCE none\nFINDINGS ${findings}\nQUESTIONS none\nNOT VERIFIED none\nBRANCH none\n`, rows); return [says, good]; };
  for (const [got, says, good = false] of [
    [said("CLEAN", "none"), "found no problem", true],
    [said("PASS", "none"), "passed", true],
    [said("FINDINGS. One serious problem.", "\nF-T9-1 high src/pay.js:12 a payment is sent two times"), "found problems, but its report is not clear"],
    [said("CLEAN", "\nF-T9-1 high src/pay.js:12 a payment is sent two times"), "says that all is well, but its report is not clear"],
    [said("PASS", "\nOne test is slow."), "passed, but its report is not clear"],
    [said("FAIL", "none"), "did not pass, but its report is not clear"],
    [said("FINDINGS", "\n- K1 low a.js:1 x\n- K2 low b.js:2 a high risk"), "found 2 problems, but its report is not clear"],
    [said("CLEAN", "none", [row("open")]), "found 1 small problem"],
    [said("PASS", "none", [row("closed", { severity: "high" })]), "passed and found 1 problem, repaired"],
    [said("FINDINGS", two, [row("closed"), row("closed")]), "found 2 problems, both repaired"],
    [said("FINDINGS", two, [row("closed"), row("closed"), row("open")]), "found 3 problems, 2 repaired"],
    [said("FINDINGS", two, [row("closed"), row("open", { movedTo: "T4" })]), "found 2 problems, 1 repaired, 1 moved to another task"],
    [said("Failed. The build stops.", "none"), "Failed."],
    [said("DONE", "none"), "says DONE"],
  ]) assert.deepEqual(got, [says, good], says);
  assert.deepEqual(reportSays("The checks still run."), { says: "gives no result" });
});
