# The lead's worked example

This page goes with the lead's file (`agents/lead.md`): its words `sage` and `wait` are those of the lead's file. A lead reads it when it is not sure of a step's commands or their order.

## A worked example

Task T1 (small: build, code review, QA), framed, its lead run R1, branch `sage/t1-example`, PR 12, 1 clean cycle. The state tool records each review and QA run at its stop, so the lead types no `finding add` or `verdict` for it, and its `run done` only adds the tokens (left out here). R7's brief names the fix key F-T1-1 of its role, and R7's clean verdict on the repair's commit closes it; the low finding F-T1-2 stays on the polish list. A line that starts with `$` is a command that you run; `→` is what that command prints. `>` starts a helper; `<` is a report at its agent's stop, with its indented lines. `!` is what the sage does: `! sage …` is its state tool command, and `! stop R<n>` stops a helper with no report. `<sha>` is the full head SHA of the branch at that point.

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
→ R3 stopped · code-reviewer · FINDINGS · findings medium · sha <sha7> · recorded: F-T1-1 medium · no verdict yet
→ R4 stopped · qa · FAIL · findings low,medium · sha <sha7> · recorded: F-T1-2 low, F-T1-3 medium · no verdict yet
→ The state tool recorded each of these runs from its report: its end, its findings and its verdict. Do not record them again.
→ No helper of R1 runs.
$ sage run add T1 --role qa
→ R5 running · qa on T1
> R5 sage:qa
< R5 PASS: none
    - F-T1-1 reproduced
    - F-T1-3 not reproduced
$ wait T1
→ R5 stopped · qa · PASS · sha <sha7> · recorded: no finding · no verdict yet
$ sage finding triage T1 F-T1-3 dismiss --proof R5
→ F-T1-3 dismissed · dismiss · R4's verdict qa-pass on <sha7>, cycle 1
$ sage finding triage T1 F-T1-1 fix --proof R5
→ F-T1-1 open · fix · R3's verdict findings on <sha7>, cycle 1
$ sage round T1
→ T1 repairing · round 1 of 3 · fix F-T1-1 · after the repair's commit, move T1 to reviewing: the next cycle confirms each fix, with code-reviewer in it
$ sage run add T1 --role implementer --branch sage/t1-example
→ R6 running · implementer on T1
> R6 sage:implementer
< R6 done: none
$ sage run done R6 --status done --tokens 30000
$ sage task T1 set state=reviewing
$ wait T1 --ci
→ CI pass · PR 12 · <sha>
$ git rev-parse sage/t1-example
→ <sha>
$ sage run add T1 --role code-reviewer
→ R7 running · code-reviewer on T1
$ sage run add T1 --role qa
→ R8 running · qa on T1
> R7 sage:code-reviewer
> R8 sage:qa
< R7 CLEAN: none
    - F-T1-1 fixed
    Instruction {"project":"<project>","task":"T1","pr":"12","base":"<base>","main":"<base>","head":"<sha>","duty":"<id>","type":"judgment","claim":"Use the name the customer recognizes.","decision":"Use account credit on this form.","consequence":"The customer can match the amount to the credit on their bill.","reason":"The customer's billing terms determine which name fits."}
! stop R8
$ wait T1
→ R7 stopped · code-reviewer · CLEAN · sha <sha7> · recorded: no finding · verdict review-clean, cycle 1 · fixed: F-T1-1 closed
→ The state tool recorded each of these runs from its report: its end, its findings and its verdict. Do not record them again.
→ R8 stopped · qa · no report · sha none
→ End each of these runs (run done), with its findings and its verdict, then go on.
$ sage evidence T1 --pr 12 --sha <sha> --duty <id> --type judgment --run R7
→ Instruction judgment recorded for CLAUDE.md:1 on <sha>
$ sage run done R8 --status failed --why=gone
$ sage run add T1 --role qa
→ R9 running · qa on T1
> R9 sage:qa
< R9 PASS: - Q3 low README.md:40 a sentence of 31 words
$ wait T1
→ R9 stopped · qa · PASS · findings low · sha <sha7> · recorded: F-T1-4 low · verdict qa-pass, cycle 1
$ sage finding triage T1 F-T1-4 dismiss --reason=style-only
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
