# After a blocked report

These steps go with step 6 of **Run the route** in the chief's start text: a lead's blocked report. "Above" in them means that step or this page, and "you" means the chief.

Read the task's row in tasks.tsv (its state, PR, round and the round's fix `keys`) and its rows in findings.tsv and ledger.tsv, and decide from them. The only state moves that you make from the logbook are these two:
- repairing to reviewing (`sage task <T> set state=reviewing`), when a fix key of the round is still open after a blocked report. A lead moves on from an unconfirmed fix itself, with `sage round` at repairing, so it ends blocked here only for a new finding of the re-check. The fresh lead's `sage round` gives the next round, or a replan when the round fixed none of its keys.
- reviewing to verifying (`sage task <T> set state=verifying`), when the checks passed on the head after the clean cycles. Then record `checks-pass` and move the task to verified, as in step 5.

The state tool never moves a high finding to a follow-up task, and moves a medium fix key of the round only after the user's answer; a low one moves with `--why "<reason>"`. To move a medium fix key (for example while the task is held or in replan), ask the user first with `sage gate add <T> --question "Move <K> to a follow-up task?" --options "move|keep" --recommend <a> --message <file>`; after the answer move, run `sage finding move <T> <K> --to "<title>" --gate <G>`. Never dismiss a finding because the lead names it as `repeat of F-<x>`: that label is only information. Triage it fix (`sage finding triage <T> <K> fix`), at any severity, so that it joins the next round with F-<x>, or the replan when the round fixed none of its keys. You may move a low finding, or a new medium one from a re-check, with no gate. Before you move a new one, check in findings.tsv that the round closed no fix key with the same source: when it did, the finding may repeat that key, so do not move it; triage it fix for the next round.

**An unconfirmed low fix** (a low fix key of the round that the re-check did not confirm): the lead runs `sage round` for it like any unconfirmed fix, also when no medium or high finding is open (T804); after a blocked report, you may move it with `--why` instead. Only you dismiss or move a fix key, never a lead.

**The checks** (`Left: the checks`):
- They failed: record `checks-fail`, add a finding for the failure with `sage finding add <T> --source qa --severity medium --summary "<words>" --run <R> --class other`, where `<R>` is the task's lead run, and triage it fix (`sage finding triage <T> <K> fix`), so that the fresh lead's `round` names QA to re-check it on the repair's head. Then start the fresh lead.
- They still run: wait, and run `gh pr checks <n>` again. When they pass, make the move from reviewing to verifying above.
- There are none (no CI): read `skills/sage/references/merge-check-and-config.md` for its steps before you record `checks-pass`.
