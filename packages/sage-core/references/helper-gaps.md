# A helper with no report, or a report that the hook cannot read

A lead reads this page when a helper ends with no report, or when the hook cannot read a review or QA report, or when the state tool did not record one.

## A report that the hook cannot read

- A review or QA report that the hook cannot read backs no verdict, and only the sage can end its run.
- Do not end that run, and do not stop for it. Name the run in FINDINGS of your report as a gap, and go on with your other helpers.
- The wait does not return for that run, because only the sage ends it. The wait names the run once, in the first output that has it. It lists each such run again when no helper of yours runs.
- End blocked only when no helper of yours runs. The sage reads the report and ends the run.

## A report that the state tool did not record

When a line says that a report `is kept, but not recorded yet` (the logbook was busy, or the stop hook ended in the middle), do only step 2: `run done`, as each other write, first records the whole report. For a recorded run with no verdict, `run done` records the verdict, or says why none comes and what to do. The state tool records a review or QA run at its stop only when the hook can read its report, its STATUS is done and (in Claude Code) the run changed no checkout. When the wait asks you to end such a run (`End each of these runs (run done)`), or in Codex the run still runs after its report, record it yourself, in this order:

1. Add each finding of its report: `sage finding add <T> --source <role> --severity <severity> --summary=<word> --run <R> --class <class>`.
2. End the run with the STATUS of its report: `sage run done <R> --status <done, blocked, question or failed>`. `failed` also needs `--why "<the reason>"`.
3. Only for a report whose STATUS is done and whose RESULT is CLEAN, PASS, FINDINGS or FAIL: after the proof check and the triage, record its verdict on the commit that the report names: `sage verdict <T> --sha <sha> --kind <kind> --cycle <n> --pr <n> --run <R>`.

A report with another STATUS or with RESULT INCOMPLETE says that its check did not finish, so it backs no verdict, and the state tool refuses one. A QA PASS is refused in the same way when its EVIDENCE has the line `- <key> could not run`, where the key is one word, such as `3`, `A3` or `dark-mode`. The state tool finds only this form. When a QA PASS says in other words that a check of the acceptance did not run, the state tool records `qa-pass`. Run QA again yourself, and do not report the task as ready before that result.

Run the review or QA again under a new run. The findings of the first report still count: a medium or high one that you mark fix needs its repair, also when the new run passes. When the check cannot run on this machine, the chief takes it out of the acceptance, and the brief of the new run says so.

In Codex, the tools of the same names do the same (`finding_add`, `run_done`, `verdict`).

## A helper with no report

- When a helper gave its report, but its stop hook did not finish (for example on a loaded Mac), do nothing special: in Claude Code, the wait and `run done` read the report from the helper's own transcript and record it. They read it only when its first message is the brief of its own Agent call, and its last message is a full report.
- A helper that ends with no report (the sage stopped it, or it died) ends as `sage run done <R> --status failed --why "<the reason>"`, for example `--why "its agent stopped with no report"`.
- When the hook says that the helper's slot still holds its lease, wait, or ask the sage to end the run. Once the logbook shows the run as ended, it holds you no longer.
- When a start gave no agent (for example, the app stopped it), start the helper again with the same run, in a new message. In Claude Code, the new start takes the place of the first one at once. Do not end the run, and do not add a new one.
- Never stop a helper yourself: ask the sage.
- Never end or use a run that you did not add: ask the sage.
