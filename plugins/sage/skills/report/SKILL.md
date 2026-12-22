---
name: report
description: "The report that every sage agent ends with: STATUS, RESULT, EVIDENCE, FINDINGS, QUESTIONS, NOT VERIFIED, BRANCH. Use at the end of any task that the sage chief of staff gave you. Claude Code only."
license: MIT
---

# The sage report

End your work with this report, and nothing after it. Keep it to about 2,000 tokens or fewer, because the chief reads many reports; put long material in files that you name. When a field does not start a line, the sage hook stops you once and names the field. Your next stop ends your run with the report as it is. Write "none" in a field that has nothing.

```
STATUS        done, blocked or question
RESULT        the outcome, in the words your brief asks for (for example PASS or FAIL, CLEAN or FINDINGS)
EVIDENCE      each command you ran and its result; the paths of screenshots or output files
FINDINGS      none, or one line for each problem: - <key> <severity> <summary>, where the severity is high, medium or low and the summary gives the location and the steps that show it
QUESTIONS     each product question, its options and your recommendation
NOT VERIFIED  what you did not check, and why
BRANCH        the branch, its full 40-character head SHA (the commit you checked, after the word head) and the pull request link
```

Give each field once, at the start of a line that is not in a list or a code block. Put any detail of a finding on indented lines under its line.

Every claim has its evidence in the same report: the command and what it printed, or a screenshot. "It works" without a command or a screenshot is not evidence.

**Where the full tests run:** on the Mac when the project has no CI, its CI is off (its jobs never start) or your brief says so; else on GitHub.

Leave no server and no scratch worktree behind you. Start a server, a watcher or another command that keeps running only as a background task (the Bash tool with `run_in_background` true), never with `&`, `nohup`, `disown` or `setsid`: the hook refuses `kill`, so a process that you start another way runs on after you and holds its port until the chief stops it. Stop it with TaskStop and the task id from its start's result: the hook refuses a stop of any task that you did not start. A lead asks the sage to stop it. Before the report, stop each server or watcher of yours that still runs, and remove each worktree that you made: `git -C <project> worktree remove <path>`. Keep your scratch files and worktrees in your run's own scratch folder, `<scratch>/<run id>/`: the hook lets a helper remove a folder tree (`rm -r`, `rm -rf` or `git worktree remove --force`) only there. Add `--force` only for a worktree there that holds untracked files, such as screenshots. In EVIDENCE, list each server that you stopped and each worktree that you removed.

When you propose a task, a follow-up or a next step, show the dream (the 100x answer) beside the practical option, with its cost and a first step that we can measure this week, in RESULT or QUESTIONS, never under FINDINGS.

When you plan a likely next change, or a helper's report has one, give its one line in RESULT: what may come, and how to add it. It is a note for the user, not a proposal.
