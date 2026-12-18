# A lead at the agent cap, and a lead that ends blocked: an example

This page goes with the lead's file (`agents/lead.md`): its words `sage` and `wait`, its marks and its task T1 are those of the lead's file and its worked example (`skills/sage/references/lead-example.md`).

## A queued run and a cap

A lead reads this part when `run add` prints `R<n> is queued, place <k> · <role> on <T>`, or when the hook refuses a helper for a cap.

A queued run starts after its admission: run `wait --slot R<n>`, which returns when it is admitted, then start the helper within 10 minutes.

`wait --slot R<n>` waits up to 9 minutes for the admission of a queued run. It prints `R<n> (<role> on <T>) is admitted` with the time by which its helper must start, or that the run still waits (run it again).

- **A cap:** when the hook refuses a helper for a cap, wait for a helper's stop (`wait <T>`) and try again. Never end the run of a helper that still works. With no helper running, end with RESULT `cap`. List each run that you added and did not start: the sage ends it.

## An example that ends blocked

The same task, briefed, on a Mac whose agent cap is 2 (`max_agents=2`) and that runs no other agent: the lead and one helper. So QA waits in the queue until the review ends: the state tool ends the review's run at its stop, and that end admits QA. The cycle is clean, but QA's low finding needs its own follow-up task and no round comes. The lead ends blocked; the sage moves the finding, sets no state, and starts a fresh lead (`! start lead-T1`). The fresh lead reads the logbook, finds T1 at reviewing after its clean cycle, and goes on to step 6.

```text
$ sage task T1 set state=building branch=sage/t1-example
$ sage run add T1 --role implementer --branch sage/t1-example
→ R2 running · implementer on T1
> R2 sage:implementer
< R2 done: none
$ sage run done R2 --status done --tokens 41000
$ sage task T1 set state=reviewing pr=12
$ wait T1 --ci
$ sage run add T1 --role code-reviewer
→ R3 running · code-reviewer on T1
$ sage run add T1 --role qa
→ R4 is queued, place 1 · qa on T1
> R3 sage:code-reviewer
< R3 CLEAN: none
$ wait --slot R4
→ R4 (qa on T1) is admitted:
> R4 sage:qa
< R4 PASS: - Q1 low src/form.js:8 the name field has no label for screen readers
$ wait T1
→ R3 stopped · code-reviewer · CLEAN · sha <sha7> · recorded: no finding · verdict review-clean, cycle 1
→ R4 stopped · qa · PASS · findings low · sha <sha7> · recorded: F-T1-1 low · verdict qa-pass, cycle 1
→ The state tool recorded each of these runs from its report: its end, its findings and its verdict. Do not record them again.
→ No helper of R1 runs.
< lead-T1 blocked: - F-T1-1 low src/form.js:8 the name field has no label for screen readers
! sage run done R1 --status blocked --tokens 90000
! sage finding move T1 F-T1-1 --to label-the-name-field
→ F-T1-1 moved to T2 as F-T2-1
! sage run add T1 --role lead
→ R5 running · lead on T1
! start lead-T1
$ sage status
$ sage logbook
→ <logbook>
$ cat <logbook>/tasks.tsv
$ cat <logbook>/runs.tsv
$ cat <logbook>/findings.tsv
$ cat <logbook>/ledger.tsv
$ gh pr checks 12
→ build pass
$ sage task T1 set state=verifying
$ sage merge-check --sha <sha> --pr 12 --ready
→ Ready for the chief: every gap left is the chief's step.
< lead-T1 ready: none
! sage verdict T1 --sha <sha> --kind checks-pass --cycle 1 --pr 12
! sage task T1 set state=verified
! sage merge-check --sha <sha> --pr 12
→ T1 may merge: 1 clean cycle on this SHA
```
