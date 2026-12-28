# After a blocked report

These steps go with step 6 of **Run the route** in the chief's start text: a lead's blocked report. "Above" in them means that step or this page, and "you" means the chief.

**A fix that needs no change** (`Left: the evidence review`, and the task has no pull request): start no fresh lead. Do the steps of **No change is the answer** in part 2 of `core/references/playbooks/broken.md`. The rest of this page is for each other blocked report, except its last part, which is for a ready report.

Read the task's row in tasks.tsv (its state, PR, round and the round's fix `keys`) and its rows in findings.tsv and ledger.tsv, and decide from them. The only state moves that you make from the logbook are these two:
- repairing to reviewing (`sage task <T> set state=reviewing`), when the repair's commit is on the branch after a blocked report, and CI does not fail or still run there. The next cycle confirms each fix key, and the fresh lead's `sage round` gives the next round for a key that it does not confirm, or a replan when the round fixed none of its keys.
- reviewing to verifying (`sage task <T> set state=verifying`), when the checks passed on the head after the clean cycles. Then record `checks-pass` and move the task to verified, as in step 5.

The state tool never moves a high finding to a follow-up task, and moves a medium fix key of the round only after the user's answer. To move a medium fix key (for example while the task is held or in replan), ask the user first with `sage gate add <T> --question "Move <K> to a follow-up task?" --options "move|keep" --recommend <a> --message <file>`; after the answer move, run `sage finding move <T> <K> --to "<title>" --gate <G>`. Never dismiss a finding because the lead names it as `repeat of F-<x>`: that label is only information. Triage it fix (`sage finding triage <T> <K> fix`) when it is medium or high, so that it joins the next round with F-<x>, or the replan when the round fixed none of its keys. Before you move a new medium one, check in findings.tsv that the round closed no fix key with the same source: when it did, the finding may repeat that key, so do not move it; triage it fix for the next round.

**A low finding** never joins a round: it stays on the polish list, or you dismiss it, or move it with no gate. When the user marks one important, raise it first (`sage finding add <T> --key <K> --severity medium`), then triage it fix. Only you dismiss or move a fix key, never a lead.

**The checks** (`Left: the checks`):
- The full tests run on the Mac, there are no checks (no CI), or a job never started, for any cause (and no job that started failed): follow `core/references/checks-without-ci.md`, because GitHub's checks do not decide then.
- They failed: when the task is at repairing, record nothing, and start the fresh lead, which repairs the failure in the round. A second CI failure in the round leaves the task at replan, or at held when the rounds are spent: start no lead there. At replan, attack the premise, then move the task to briefed with a new brief. At held, ask the hold question (`core/references/round-hold.md`). At another state, record `checks-fail`, add a finding for the failure with `sage finding add <T> --source qa --severity medium --summary "<words>" --run <R> --class other`, where `<R>` is the task's lead run, and triage it fix (`sage finding triage <T> <K> fix`), so that the fresh lead's `round` names QA for the next cycle on the repair's head. Then start the fresh lead.
- They still run: at repairing, start the fresh lead, which goes on with the wait. At reviewing, wait, and run `gh pr checks <n>` again. When they pass, make the move from reviewing to verifying above.

## A ready report on a moved head

These steps go with step 5 of **Run the route** in the chief's start text: a lead's ready report whose SHA is not the head SHA of its pull request on GitHub. "You" means the chief.

When they differ, the head moved past the clean cycles: record no verdict. The fresh lead reads the head with `git rev-parse <branch>`, so first bring GitHub's head into the local branch: `git fetch origin <branch>`, then a fast-forward. In the folder where `git worktree list` shows the branch, run `git -C <folder> merge --ff-only origin/<branch>`; when no folder has the branch, run `git fetch origin <branch>:<branch>`. When git refuses (the local branch has other commits, or the folder has changes), ask the user with `sage gate add`, and start no lead until the answer. Then start a fresh lead (step 7).
