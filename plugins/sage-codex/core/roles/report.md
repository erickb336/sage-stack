# The sage report

End your work with this report, and nothing after it. Keep it to about 2,000 tokens or fewer, because the chief reads many reports; put long material in files that you name. {{REPORT_GATE}} Write "none" in a field that has nothing.

```
STATUS        done, blocked or question
RESULT        the outcome, in the words your brief asks for (for example PASS or FAIL, CLEAN or FINDINGS)
EVIDENCE      each command you ran and its result; the paths of screenshots or output files
FINDINGS      {{REPORT_FINDINGS}}
QUESTIONS     each product question, its options and your recommendation
NOT VERIFIED  what you did not check, and why
BRANCH        the branch, its full 40-character head SHA (the commit you checked, after the word head) and the pull request link
```

Give each field once, at the start of a line that is not in a list or a code block. Put any detail of a finding on indented lines under its line.

Every claim has its evidence in the same report: the command and what it printed, or a screenshot. "It works" without a command or a screenshot is not evidence.

**Where the full tests run:** on the Mac when the project has no CI, its CI is off (its jobs never start) or your brief says so; else on GitHub.

Leave no server and no scratch worktree behind you. {{BACKGROUND_WORK}} Before the report, stop each server or watcher of yours that still runs, and remove each worktree that you made: `git -C <project> worktree remove <path>`. Keep your scratch files and worktrees in your run's own scratch folder, `<scratch>/<run id>/`: the hook lets a helper remove a folder tree (`rm -r`, `rm -rf` or `git worktree remove --force`) only there. Add `--force` only for a worktree there that holds untracked files, such as screenshots. In EVIDENCE, list each server that you stopped and each worktree that you removed.

When you propose a task, a follow-up or a next step, show the dream (the 100x answer) beside the practical option, with its cost and a first step that we can measure this week, in RESULT or QUESTIONS, never under FINDINGS.

When you plan a likely next change, or a helper's report has one, give its one line in RESULT: what may come, and how to add it. It is a note for the user, not a proposal.
