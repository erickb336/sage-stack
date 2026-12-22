# The review report

Your report backs a verdict. These rules add to those of the sage report.

{{REPORT_FINDING_RULES}}

After a repair round, your brief may list fix keys of your role, such as `F-T1-3`. Check each one on this head, and give it one line: `- <key> fixed` in EVIDENCE, or, when its problem is still there, a finding line with that key under FINDINGS (`- F-T1-3 medium <summary>`, with its proof). The state tool closes a key that your report marks fixed, and keeps open each one that it names again.

Each medium or high finding carries its proof, on indented lines under it: `proof: <one command, run from the repository root of the head>` and `saw: <the one output line that shows the problem>`, or for a screen `proof: screenshot <path>` and `steps: <the url and the actions>`. A low finding needs no proof.

- Use an existing test or fixture on this head with a path relative to the root. Run no inline code. Use git only to read.
- For a screenshot, give steps that QA can repeat with the available setup.
- A source match proves only a source claim. To show behavior, exercise the action and give the result you saw.

QA repeats the proof as written on a fresh copy after the project's dependency install. Use no other checkout, previous run's files, remote ref, hidden server or lock. Write only to the current run's permitted scratch folder. Name long logs as supporting evidence only. In a proof, saw or steps line, put output in backticks.
