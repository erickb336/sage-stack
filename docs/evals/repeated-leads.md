# Repeated leads: why did some tasks need a second lead?

In sage, a team of AI agents that change code, a **lead** is the agent that takes one task from its instructions to a finished pull request. It starts helpers that build and check. The **chief** is the session that gives each lead its task and talks to the owner. When a lead ends before the task is finished, a new lead reads the task again and goes on.

**Main point: most second leads did useful work, and most causes were seen much less from 22 December. sage adds no new rule, and will count again in about two weeks.**

- 57 of 163 tasks had 149 extra leads, leads after the first one (measured).
- 45 of 81 tasks (56%) that started before 22 December needed a second lead, and 12 of 82 (15%) since (measured).
- Work done twice is about 1.5% to 4% of all tokens since 22 December (estimate).

| | |
| --- | --- |
| **Study** | Task T1632 |
| **Data** | The logbook of sage itself, and no other project: 163 tasks with a lead |
| **Date** | 11 to 28 Dec 2026 |
| **Status** | Decided on 28 Dec 2026: no new rule. |

Each number is **measured** or an **estimate** (see [the index](README.md#how-to-read-the-numbers)).

## The causes

Each extra lead has one main cause. The counts are measured, but the cause of each is the judgment of one reader of the records.

| Cause | Extra leads, all | Since 22 Dec |
| --- | --- | --- |
| The allowed repairs ran out, and one more needed a yes | 33 | 7 |
| A step that only the chief may do | 22 | 4 |
| The lead was cut off: a restart, a pause, an update or a lost connection | 18 | 2 |
| The main branch moved, so the pull request needed an update | 17 | 1 |
| The task went from one chief to another | 16 | 0 |
| A tool refused a step or timed out | 14 | 2 |
| The instructions missed a part or were wrong | 8 | 0 |
| A test outside the task failed | 8 | 0 |
| The goal changed after the build: an answer of the owner or of the chief | 6 | 4 |
| The lead run was recorded too early and ended in seconds | 3 | 3 |
| A limit was reached: time, places for agents or the weekly allowance | 3 | 1 |
| One stop on purpose, as a test | 1 | 1 |
| **All** | **149** | **25** |

A change of chief was not the main cause of any extra lead since 22 December. But 4 of those 25 leads also had another chief than the lead before.

## Were they waste?

Mostly not. About 91% of the tokens of the extra leads and their helpers paid for new work, such as a new repair or a first check of new code (estimate, by the study's narrow count, 11 to 28 December).

**How "done twice" was counted:** a new lead's read of the task, a review or test that the same role had already finished in that repair round, and helpers that were lost with their lead.

That narrow count gives 1.5% of all tokens since 22 December. Wider rules for a repeated check or a lost helper give up to 4% (estimate). Builds that a changed goal made useless are not in this range, and add up to 1% (estimate).

## Since 22 December

| Tasks with a second lead | Before 22 Dec | Since |
| --- | --- | --- |
| All tasks (measured) | 45 of 81 (56%) | 12 of 82 (15%) |
| With the same time for each task: a second lead within 24 hours (measured) | 40 of 81 (49%) | 12 of 74 (16%) |
| Small tasks with no risk flag, Claude Code only, one chief (measured) | 16 of 41 (39%) | 8 of 54 (15%) |

**The cause of the fall is not proven.** Some changes to sage merged in these weeks, and their dates fit. But the work changed too, and on 22 December the model changed. The fall may also have begun before that day: from 18 to 21 December, 4 of 13 such small tasks (31%) needed a second lead, too few to tell apart from 15%.

## What we decided

| Question | Decision |
| --- | --- |
| Ask the owner before the build starts? | **No new rule** |
| Let a lead do five repair rounds, not three, before it must stop? | **Look at it after 5 January 2027** |
| All other causes | No change now |

**The first proposal did not hold.** The study proposed that no lead starts before the owner answers a question that can change the result. It named four builds since 22 December that changed after they started. An independent check read each one, and only one of the four supports the rule:

- In one, the lead started while a question to the owner was open, and the answer changed the design.
- In one, the question came later, from a planned trial of the built text.
- In one, the owner approved with no change, and the second lead repaired a review finding.
- In one, the chief made the goal wider after its own measurement.

The one case saves at most about 2.3 million weighted tokens and 1.8 agent hours a week (estimate). The cost would be that work which now goes on with a default waits, at night until the morning.

**Five repair rounds** would save under 0.1% of the tokens (estimate). The risk is that a bad approach goes on for two more rounds. A trial of another rule about late repairs runs until 5 January, so this change waits.

**Next:** count again in about two weeks.

## What the study does not show

- **A long period.** "Since 22 December" is 6.8 days and 25 extra leads, so a rate for each week can be wrong by half (estimate).
- **A second reader.** One reader gave all 149 causes. An independent check read 15 of them: it would label 1 another way, and 2 more are open to debate.
- **Why the fall happened.** The study cannot separate the changes to sage, the change of model and the change of work.
- **The chief's own tokens** between two leads are not counted.
- **The price of a new read** of a task rests on few runs: 4 in Claude Code and 3 in Codex.
- **Other projects.** The numbers come from sage's own tasks only.
