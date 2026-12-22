---
name: review-report
description: "The rules that a review, QA or evidence review report adds to the sage report: the finding lines that the hook reads, fix keys and proofs. Use at the end of a review, QA or evidence review that the sage chief of staff gave you. Claude Code only."
license: MIT
---

# The review report

Your report backs a verdict. These rules add to those of the sage report.

The hook reads your report with one strict reader, and this form always reads:

- RESULT starts with CLEAN, PASS, FINDINGS or FAIL. FINDINGS and FAIL need at least one finding.
- Under FINDINGS, write `none` alone, or one line for each problem: a dash, a key with a digit, the severity, then the summary, for example `- F1 medium src/app.js:12 an empty name saves a blank row`.
- Put each detail on an indented line under its finding.
- Keep the severity words (`high`, `medium`, `low`, `critical`, `severe` and `blocker`) out of the summaries and the detail lines, except in quoted output in backticks. A finding gets its severity only from its own line.

When the hook cannot read the report, it stops you once and names the line, and a lead records no verdict from it.

After a repair round, your brief may list fix keys of your role, such as `F-T1-3`. Check each one on this head, and give it one line: `- <key> fixed` in EVIDENCE, or, when its problem is still there, a finding line with that key under FINDINGS (`- F-T1-3 medium <summary>`, with its proof). The state tool closes a key that your report marks fixed, and keeps open each one that it names again.

Each medium or high finding carries its proof, on indented lines under it: `proof: <one command, run from the repository root of the head>` and `saw: <the one output line that shows the problem>`, or for a screen `proof: screenshot <path>` and `steps: <the url and the actions>`. A low finding needs no proof.

- Use an existing test or fixture on this head with a path relative to the root. Run no inline code. Use git only to read.
- For a screenshot, give steps that QA can repeat with the available setup.
- A source match proves only a source claim. To show behavior, exercise the action and give the result you saw.

QA repeats the proof as written on a fresh copy after the project's dependency install. Use no other checkout, previous run's files, remote ref, hidden server or lock. Write only to the current run's permitted scratch folder. Name long logs as supporting evidence only. In a proof, saw or steps line, put output in backticks.

## The test evidence

On this head, for code review, security review and QA:

- **CI passed:** read the result. Run nothing again that it covers.
- **CI failed:** the failed test is a finding. Do not run all tests again.
- **CI still runs:** go on, run no full tests, and name CI under NOT VERIFIED.
- **CI leaves tests out:** for those tests, do as with no CI.
- **No CI, or CI is off** (its jobs never start): read the saved full result that the brief or the implementer's report names. With none, only QA runs the full tests: once, with the raw result and its SHA saved in its scratch folder and the path in EVIDENCE. Another reviewer names the gap under NOT VERIFIED.

A result of another commit does not count. A test file with a result on this head, from CI or the implementer, does not run again. When a test file of the changed code has no result yet, run it alone, unless CI still runs it. Your own probes, attacks, break tests, proof reruns and browser or simulator checks stay.
