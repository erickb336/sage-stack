# The checks without CI

A chief reads this page after a ready report (the task at verifying) or a blocked one (`Left: the checks`), in one of these cases:

- the full tests run on the Mac (the standing orders say so);
- the pull request has no checks, because the project has no CI;
- a job on GitHub never started, for any cause (for example the free minutes of a private project are used up, or the red job is from before a change of the setting), and no job that started failed.

In Codex, each `sage` command below is the sage tool of the same name (`config`, `log`, `lint`, `verdict`, `task_set`).

GitHub's checks do not decide here, so record no `checks-fail` from them. `tests=mac` changes nothing on GitHub: a red job that never started stays there. The saved full result of the exact head SHA (`gh pr view <n> --json headRefOid`) decides.

1. When a job never started and the standing orders do not name the Mac:
   - With the clean cycles and a saved full pass of the exact head SHA, go on with step 3: a commit keeps its result after a change of the setting.
   - Else run the job again once: `gh run rerun <run id> --failed`, with the run id of the job's link in `gh pr checks <n>`. When it starts, leave this page: GitHub's result decides, and a fresh lead waits for it when the clean cycles are missing.
   - When it does not start, read the cause in `gh run view <run id>`. When the free minutes of a private project are used up, run `sage config tests=mac`, tell the owner, and go on with step 2.
   - For another cause, tell the owner and stop here: the task waits for GitHub, and the setting stays.
2. When the clean cycles are missing and do not carry from a merge of main (the merge check says so), start a fresh lead. Else go on.
3. Take the saved full result of the exact head SHA: the lead's EVIDENCE has its path. With none, run the full tests once in the task's worktree, clean at that commit, and save the raw result with its SHA in the task's pages folder. When the project has no full tests, decide what stands for the checks.
4. When the full tests fail, record `checks-fail` and go on as after any failed check. Else log the decision with its reason: `sage log <T> "<decision>" --why "<reason>"`.
5. Record `checks-pass` yourself, after the lint check, as when CI passes.
6. Make the moves that are still open: reviewing to verifying (`sage task <T> set state=verifying`), then verified.
7. Tell the owner, and go on to the merge as when CI passes.
