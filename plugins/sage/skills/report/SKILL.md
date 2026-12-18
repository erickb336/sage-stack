---
name: report
description: "The report that every sage agent ends with: STATUS, RESULT, EVIDENCE, FINDINGS, QUESTIONS, NOT VERIFIED, BRANCH. Use at the end of any task that the sage chief of staff gave you. Claude Code only."
license: MIT
---

# The sage report

End your work with this report, and nothing after it. The chief of staff reads many reports, so keep it short: about 2,000 tokens or fewer, with long material in files that you name. When a field does not start a line, the sage hook stops you once and names the field. Your next stop ends your run with the report as it is. Write "none" in a field that has nothing.

```
STATUS        done, blocked or question
RESULT        the outcome, in the words your brief asks for (for example PASS or FAIL, CLEAN or FINDINGS)
EVIDENCE      each command you ran and its result; the paths of screenshots or output files
FINDINGS      none, or one line for each problem: - <key> <severity> <summary>, where the severity is high, medium or low and the summary gives the location and the steps that show it
QUESTIONS     each product question, its options and your recommendation
NOT VERIFIED  what you did not check, and why
BRANCH        the branch, its full 40-character head SHA (the commit you checked, after the word head) and the pull request link
```

Give each field once, at the start of a line that is not in a list or a code block. Under FINDINGS, write `none` alone, or one line for each finding in that form: a dash, the key, the severity, then the summary, for example `- F1 medium src/app.js:12 an empty name saves a blank row`. The key has a digit (F1, K2). Put any detail of a finding, such as the attack or the steps, on indented lines under its line. If a line names a severity above the finding's, write that problem as its own finding line. A role that finds no problems, such as an implementer, writes `none` and lists what it fixed in EVIDENCE.

The hook reads the report of a review or QA with one reader. It never reads a lower severity than you wrote, and it never reads a finding as none: a line that it cannot read makes the report unreadable. Start its RESULT with CLEAN, PASS, FINDINGS or FAIL; FINDINGS and FAIL need at least one finding. A finding is a line at any indent with a list mark, then the key, then the severity, with only marks around the severity (a colon, brackets, bold or a dash). The report is unreadable when a field is given twice (also FINDINGS as an indented line or a list item), when RESULT starts with another word, or when a line under FINDINGS is not `none` alone, a finding or indented detail under a finding. A line whose first word after any marks (a list mark, an arrow, a quote mark or `a)`) is a key (a word with a letter and a digit, such as K2) and that has a severity word, a line whose first or second word is a severity word, and a line with a severity word with a colon after it (`high:`) are never detail. A finding's severity comes only from its finding line, so write each finding's severity there. A severity word in a detail line is text. A finding line with a severity word above its own, also in a sentence, makes the report unreadable. The hook reads the words `high`, `medium` and `low`, and `critical`, `severe` and `blocker` as `high`, as whole words in any case, also in full-width letters or with zero-width characters. Only quoted output in backticks or double quotes (``saw: `not ok 3 a high finding is refused` ``) and a word right after not or no (`not a blocker`) are text. So `- K1 low a log, K2 high a crash` is unreadable, and so is `- K2 low a slow page (raise to medium)`. The hook stops you once to fix an unreadable report, and names the line; a lead records no verdict from it: the sage reads it.

In a review or QA after a repair round, your brief may list fix keys of your role, such as `F-T1-3`. Check each one on this head, and give it one line: `- <key> fixed` in EVIDENCE, or, when its problem is still there, a finding line with that key under FINDINGS (`- F-T1-3 medium <summary>`, with its proof). The state tool closes a key that your report marks fixed, and keeps open each one that it names again.

In a review or QA, each medium or high finding carries its proof, on indented lines under it: `proof: <one command, run from the repository root of the head>` and `saw: <the one output line that shows the problem>`, or for a screen `proof: screenshot <path>` and `steps: <the url and the actions>`. The command only reads, or writes only into your scratch folder; it runs no inline code, and git only to read. A proof check reruns it on a fresh copy of the head after the project's dependency install (such as `npm ci --ignore-scripts`), and drops a medium finding that does not show again. Put long output in a scratch file, and name its path. In a proof, saw or steps line, put output in backticks. A low finding needs no proof.

Every claim has its evidence in the same report: the command and what it printed, or a screenshot. "It works" without a command or a screenshot is not evidence.

Leave no server and no scratch worktree behind you. Start a server, a watcher or another command that keeps running only as a background task (the Bash tool with `run_in_background` true), never with `&`, `nohup`, `disown` or `setsid`: the hook refuses `kill`, so a process that you start another way runs on after you and holds its port until the chief stops it. Stop it with TaskStop and the task id from its start's result: the hook refuses a stop of any task that you did not start. A lead asks the sage to stop it. Before the report, stop each server or watcher of yours that still runs. Then remove each worktree that you made in your scratch folder: `git -C <project> worktree remove <path>`. Keep your scratch files and worktrees in your run's own scratch folder, `<scratch>/<run id>/`: the hook lets a helper remove a folder tree (`rm -r`, `rm -rf` or `git worktree remove --force`) only there. Add `--force` only for a worktree there that holds untracked files, such as screenshots. In EVIDENCE, list each server that you stopped and each worktree that you removed.

When you propose a task, a follow-up or a next step, show the dream (the 100x answer) beside the practical option, with its cost and a first step that we can measure this week. Put it in RESULT, or under QUESTIONS when it is a product question; never under FINDINGS, where a word such as high in its cost can make the report unreadable.
