# The CI repair

A lead reads this page when the CI wait prints `CI fail` while its task is at reviewing. The lead repairs the failure itself, in a repair round, as it repairs a finding. Only the chief records checks-pass, and only the chief merges.

In Claude Code, the CI wait is `wait <T> --ci`, and `sage` is the state tool of the lead's steps. In Codex, the CI wait is `ci-wait.mjs <T>`, and each `sage` command below is the sage tool of the same name (`verdict`, `finding_add`, `finding_triage`, `round`, `finding_close`, `task_set`).

## When

- Repair every failure on your head, also one that your pull request did not cause: a flaky test is a bug.
- End blocked, with `Left: the checks`, when CI fails on a repair's head (the task is at repairing), when the wait prints `CI unknown` (a check was cancelled, or gh failed), or when the task is held. The last line of the wait says so.

## Steps

1. Read the log of each failed job with the command on its line of the wait: `gh api repos/<owner>/<repo>/actions/jobs/<id>/logs --allow-escape-sequences`. It prints the log and writes no file. Do not use the failed-log option of gh run view: it writes the log into gh's cache folder, which the sandbox may refuse.
2. Record the failure: `sage verdict <T> --sha <sha> --kind checks-fail --pr <n>`, with the head that the wait names and the PR of tasks.tsv. It takes no `--run`. A checks-fail blocks its SHA for good, and the state tool then refuses a review or QA run on that SHA.
3. Add the finding: `sage finding add <T> --source checks --severity medium --summary=<word>`, then `sage finding triage <T> <K> fix`. It needs no `--proof`: the checks-fail on the head backs it.
4. `sage round <T>`. It names `checks` as the role to re-run: its re-check is the CI wait. The round counts toward the limit of rounds, as any round.
5. Give the repair to a fresh implementer, with the failed lines of the log. After its commit (in Codex, after you push), run the CI wait again.
6. After `CI pass` on the new head, close the finding (`sage finding close <T> <K>`), move the task to reviewing, and start the cycle on the new head. The state tool refuses the close while the head still has the checks-fail. After `CI fail` there, end blocked.

## An example in Claude Code

Task T1 (small: build, code review, QA), briefed, its lead run R1, branch `sage/t1-example`, PR 12, 1 clean cycle. The marks are those of the lead's worked example. CI fails on the first head; the job's link names the repository `o/r` and the job 7.

```text
$ sage task T1 set state=building branch=sage/t1-example
$ sage run add T1 --role implementer --branch sage/t1-example
→ R2 running · implementer on T1
> R2 sage:implementer
< R2 done: none
$ sage run done R2 --status done --tokens 41000
$ sage task T1 set state=reviewing pr=12
$ wait T1 --ci
→ CI fail · PR 12 · <sha>
    build fail · job 7 · log: gh api repos/o/r/actions/jobs/7/logs --allow-escape-sequences
$ gh api repos/o/r/actions/jobs/7/logs --allow-escape-sequences
→ build: not ok 1 - an empty name is refused
$ sage verdict T1 --sha <sha> --kind checks-fail --pr 12
$ sage finding add T1 --source checks --severity medium --summary=form-test-fails-in-ci
→ F-T1-1 open · medium · T1
$ sage finding triage T1 F-T1-1 fix
$ sage round T1
→ T1 repairing · round 1 of 3 · fix F-T1-1 · re-run checks on the repair's diff
$ sage run add T1 --role implementer --branch sage/t1-example
→ R3 running · implementer on T1
> R3 sage:implementer
< R3 done: none
$ sage run done R3 --status done --tokens 30000
$ wait T1 --ci
→ CI pass · PR 12 · <sha>
$ sage finding close T1 F-T1-1
$ sage task T1 set state=reviewing
$ sage run add T1 --role code-reviewer
→ R4 running · code-reviewer on T1
$ sage run add T1 --role qa
→ R5 running · qa on T1
> R4 sage:code-reviewer
> R5 sage:qa
< R4 CLEAN: none
< R5 PASS: none
$ sage run done R4 --status done --tokens 50000
$ sage verdict T1 --sha <sha> --kind review-clean --cycle 1 --pr 12 --run R4
$ sage run done R5 --status done --tokens 38000
$ sage verdict T1 --sha <sha> --kind qa-pass --cycle 1 --pr 12 --run R5
$ gh pr checks 12
→ build pass
$ sage task T1 set state=verifying
< lead-T1 ready: none
! sage verdict T1 --sha <sha> --kind checks-pass --cycle 1 --pr 12
! sage task T1 set state=verified
! sage merge-check --sha <sha> --pr 12
→ T1 may merge: 1 clean cycle on this SHA
```
