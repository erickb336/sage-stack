# The lead's worked example

This page goes with the lead's file (`agents/lead.md`): its words `sage` and `wait` are those of the lead's file. A lead reads it when it is not sure of a step's commands or their order.

## A worked example

Task T1 (small: build, code review, QA), framed, its lead run R1, branch `sage/t1-example`, PR 12, 1 clean cycle. A line that starts with `$` is a command that you run; `→` is what that command prints. `>` starts a helper; `<` is a report at its agent's stop, with its indented lines. `!` is what the sage does: `! sage …` is its state tool command, and `! stop R<n>` stops a helper with no report. `<sha>` is the full head SHA of the branch at that point.

```text
$ sage status
$ sage standing
$ sage pages T1
$ sage task T1 set state=briefed
$ sage task T1 set state=building branch=sage/t1-example
$ sage run add T1 --role implementer --branch sage/t1-example
→ R2 running · implementer on T1
> R2 sage:implementer
< R2 done: none
$ wait T1
→ R2 stopped · implementer · DONE · sha
$ sage run done R2 --status done --tokens 41000
$ sage task T1 set state=reviewing pr=12
$ wait T1 --ci
→ CI pass · PR 12 · <sha>
$ git rev-parse sage/t1-example
→ <sha>
$ sage run add T1 --role code-reviewer
→ R3 running · code-reviewer on T1
$ sage run add T1 --role qa
→ R4 running · qa on T1
> R3 sage:code-reviewer
> R4 sage:qa
< R3 FINDINGS: - K1 medium src/form.js:12 an empty name saves a blank row
    proof: node --test test/form.test.mjs
    saw: not ok 3 - an empty name is refused
< R4 FAIL: - Q1 low src/form.js:30 the error text has a typo
    - Q2 medium src/form.js:41 a long name is cut
      proof: node --test test/name.test.mjs
      saw: not ok 2 - a long name is kept
$ wait T1
→ R3 stopped · code-reviewer · FINDINGS · findings medium
$ sage finding add T1 --source code-reviewer --severity medium --summary=empty-name-saves-a-row --run R3 --class state-edge
→ F-T1-1 open · medium · T1
$ sage run done R3 --status done --tokens 52000
$ sage finding add T1 --source qa --severity low --summary=typo-in-error-text --run R4 --class copy
→ F-T1-2 open · low · T1
$ sage finding add T1 --source qa --severity medium --summary=long-name-is-cut --run R4 --class state-edge
→ F-T1-3 open · medium · T1
$ sage run done R4 --status done --tokens 38000
$ sage run add T1 --role qa
→ R5 running · qa on T1
> R5 sage:qa
< R5 PASS: none
    - F-T1-1 reproduced
    - F-T1-3 not reproduced
$ sage run done R5 --status done --tokens 21000
$ sage finding triage T1 F-T1-3 dismiss --proof R5
$ sage verdict T1 --sha <sha> --kind findings --cycle 1 --pr 12 --run R3
$ sage verdict T1 --sha <sha> --kind qa-pass --cycle 1 --pr 12 --run R4
$ sage finding triage T1 F-T1-1 fix --proof R5
$ sage finding triage T1 F-T1-2 fix
$ sage round T1
→ T1 repairing · round 1 of 3 · fix F-T1-1,F-T1-2 · re-run code-reviewer,qa on the repair's diff
$ sage run add T1 --role implementer --branch sage/t1-example
→ R6 running · implementer on T1
> R6 sage:implementer
< R6 done: none
$ sage run done R6 --status done --tokens 30000
$ wait T1 --ci
→ CI pass · PR 12 · <sha>
$ sage run add T1 --role code-reviewer
→ R7 running · code-reviewer on T1
$ sage run add T1 --role qa
→ R8 running · qa on T1
> R7 sage:code-reviewer
> R8 sage:qa
< R7 CLEAN: none
< R8 PASS: none
$ sage run done R7 --status done --tokens 20000
$ sage run done R8 --status done --tokens 18000
$ sage finding close T1 F-T1-1
$ sage finding close T1 F-T1-2
$ sage task T1 set state=reviewing
$ git rev-parse sage/t1-example
→ <sha>
$ sage run add T1 --role code-reviewer
→ R9 running · code-reviewer on T1
$ sage run add T1 --role qa
→ R10 running · qa on T1
> R9 sage:code-reviewer
> R10 sage:qa
< R9 CLEAN: none
    Instruction {"project":"<project>","task":"T1","pr":"12","base":"<base>","main":"<base>","head":"<sha>","duty":"<id>","type":"judgment","claim":"Use the name the customer recognizes.","decision":"Use account credit on this form.","consequence":"The customer can match the amount to the credit on their bill.","reason":"The customer's billing terms determine which name fits."}
! stop R10
$ sage run done R9 --status done --tokens 50000
$ sage verdict T1 --sha <sha> --kind review-clean --cycle 1 --pr 12 --run R9
$ sage evidence T1 --pr 12 --sha <sha> --duty <id> --type judgment --run R9
→ Instruction judgment recorded for CLAUDE.md:1 on <sha>
$ sage run done R10 --status failed --why=gone
$ sage run add T1 --role qa
→ R11 running · qa on T1
> R11 sage:qa
< R11 PASS: - Q3 low README.md:40 a sentence of 31 words
$ sage finding add T1 --source qa --severity low --summary=long-sentence --run R11 --class copy
→ F-T1-4 open · low · T1
$ sage finding triage T1 F-T1-4 dismiss --reason=style-only
$ sage run done R11 --status done --tokens 36000
$ sage verdict T1 --sha <sha> --kind qa-pass --cycle 1 --pr 12 --run R11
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
