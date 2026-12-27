# A round hold

## The hold question

A round hold needs an explicit answer from the owner. A default answer does not lift the hold.

When `round` says held, it prints the command that asks the one hold question of that hold. Open that gate on the task with `--hold`: the state tool writes the question and its three answers, and records the gate as a hold question. For a task with four spent rounds and a current limit of three:

```text
sage gate add T1 --hold --recommend <n> --message <the question message file>
```

The gate asks "T1 is held after 4 repair rounds (limit 3). What next?". Each hold question counts only for the hold in which you asked it: when the hold ends, every hold question of the task is spent, also an open one. A task that is not held by its repair rounds gets no hold question. Recommend one answer, and never answer for the owner.

The message's one table has the three answers in its Answer column, each once and word for word: merge as it is, one more round and keep held. Put the details, such as what one more round fixes, in the Next cell. The gate numbers the answers in the order that the owner reads them: your pick first, then the others in the table's order. So the owner's answer n is option n, and `--recommend 1` is your pick. The state tool refuses other answers and a `--recommend` that is not the pick.

Record the owner's answer with `sage gate answer G1 --option <n> --project <folder>`, and use the actual gate ID. The output names the answer that it recorded. The answer merge as it is also needs `--confirm "merge as it is"`, so that a wrong number never moves a task on to its merge.

| Answer | What the state tool does | Your next step |
| --- | --- | --- |
| merge as it is | The answer moves the task out of the hold, with no repair round: to verifying when no medium or high finding is open and the branch tip has one clean cycle (the merge check still needs all the clean cycles of the task), else to reviewing. | Move or dismiss each open fix finding as the owner said (a medium fix of the round moves only after the owner answers move to a question that names it, and the move names that question: `--gate G<n>`). Then the lead runs the clean cycles. A later `round` holds the task again and needs a new hold question. |
| one more round | Nothing yet. | Run `sage task T1 set state=building approval=G1`, or `state=briefed` when a new brief is needed. The next `round` starts that round, also when the last one fixed none of its findings. |
| keep held | Nothing: the task stays held. | Wait for the owner. Ask the hold question again only when something changed. |

## One more round

The limit is `max_rounds + extra`. One "one more round" answer permits the next round above the greater of spent rounds and that limit. This example permits round five; round six holds again. The task keeps its cumulative rounds, PR, branch, earlier allowances and review minimum.

Missing, other, wrong-task, stale, malformed or used answers refuse before any changes. A repeated `sage task T1 set` call after success refuses and adds nothing. After an uncertain result, read the task before a new request. The allowance and used gate IDs share one task-row write. A question asked without `--hold`, also in the earlier form with the options `approve|decline`, is no hold question.

## An extra round in autopilot

While autopilot is on for your session, you give the next round past `max_rounds` yourself, up to 5 rounds in all, with the reason: `sage round T1 --why "<reason>"`. It works from the round hold or before it, and writes a decision row with the reason. Without `--why`, with autopilot off, or for round 6 and later, the round hold and the owner's question above stay. Only the chief gives such a round: a lead's `round` takes no `--why`.
