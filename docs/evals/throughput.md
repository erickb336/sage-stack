# Throughput: what limits the useful merges of a week

sage runs a team of AI agents that build, review and test code changes. This page asks what limits how much useful work that team finishes on one Mac. Main point: the team makes 63 useful merges a week, and more agents at one time is not the main answer. Agents spend 56% of their time only on a wait for tests, and in 39% of the hours no agent works at all. No single change reaches the first goal of 100 a week.

A **useful merge** is a merged pull request that changes something for a user or removes a cost. Repairs and follow-ups of earlier merges do not count, and test-only work does not count.

| | |
| --- | --- |
| **Studies** | Task T1567 (waits and late repairs) and task T1575 (the order of the steps, the queue and CI) |
| **Data** | sage-stack and a second, private project, 24 Nov to 21 Dec 2026; test times from 30 Nov |
| **Status** | Concluded on 22 Dec 2026. One rule is in force for two weeks, one change comes with this page, and two follow. |

Each number has its kind: **measured**, **estimate** or **goal**. See [the index](README.md#how-to-read-the-numbers).

## The question

Can more agents speed up the work, or does something in the system hold it back?

## The method

- Read-only scripts read both projects' logbooks (records of tasks and runs) and GitHub: 417 merges in 4 weeks. One agent sorted them by hand.
- The second study timed each command in 5,145 agent transcripts.
- One agent rated 60 late problems. A second reader rated 20 of them and agreed on 19.
- Another agent checked each study. This page uses the corrected numbers.

## The results

An **agent hour** is one agent at work for one hour. Three agents side by side for one hour make 3.

A **repair round** is one repair of the problems that the reviews found. After it, the reviews run again. A review cycle is one full set of reviews and QA on one commit.

| Measure | Value | Kind and study |
| --- | --- | --- |
| Useful merges a week, both projects | 63 (from 47 to 72) | measured, T1567 |
| The first goal | 100 a week | goal, T1567 |
| Hours in which no agent worked in either project | 39% (260 of 672) | measured, T1567 |
| Agent hours on merged tasks that came in repair round 3 or later | 30% (822 of 2,700) | measured, T1567 |
| Tasks with 3 or more repair rounds | 17% of the tasks, 55% of the agent hours | measured, T1567 |
| Agent time that is only a wait for tests | 56% (822 of 1,472 hours); a strict count gives 53% | measured, T1575 |
| Review cycles after a repair that find something new | 49%; the share does not fall in later rounds | measured, T1575 |
| Repeats of the full server tests on a commit that had a result, private project, last week | 26: 14 by code reviewers, 10 by QA, 2 by security reviewers | measured, T1575 |

The number 822 is in two rows by chance: the rows count different hours. "Last week" is 15 to 21 December.

### Why not more agents?

More agent hours do give more merges. But with 12 or more agents at work, reviews take about twice as long (measured). Dead runs of old projects held 12 of the 40 places for agents (measured). Task T1573 corrects that count first.

### What each change could give

Each value is an **estimate** of more useful merges a week, for that change alone. The second study counts only the hours that agents really ran, so the two scales differ. The gains overlap: do not add them up.

The **late-round rule** says: after repair round 2, a problem that is rare and that a person can recover from starts no new round. It is only for a task with no **risk flag**, the mark of a task that touches sign-in, data, money, secrets, the database's structure or input from outside.

| Change | T1567 | T1575 | The owner's answer |
| --- | --- | --- | --- |
| The late-round rule | +3 to +8 | +4 to +8 | yes |
| Choice 1: the code reviewer reads the test result that exists | not studied | less than 1 | yes |
| Choice 2: one work list for each project, not one for each lead session | not rated alone | none measured by itself | yes |
| Choice 3: after a repair, only the reviewer who found the problem checks it | +4 to +9 | +3 to +7 | test it first |
| Choice 4: one test queue, with the reviews beside it | not studied | +8 to +21, choice 1 included | not chosen |

- **Choice 1 gives less than 1 more useful merge a week.** Repeats are only a small part of the wait for tests. It comes first because it only removes work, with one line of text. The risk is low: a wrong result would mislead all reviewers.
- **Choice 2 helps the others.** When one session stops, another one can take over at once. Work in the empty hours could give +10 to +24 a week (estimate, T1567), and choice 2 is one part of that.
- **Choices 3 and 4 need new work** in each freed hour.
- **100 a week is only at the top of a range.** The late-round rule with choices 1 and 3 gives 69 to 77 (estimate). With choice 4 too, it is 78 to 101.

The second study advises against a limit on open tasks, a plan review before each build, and a merge queue.

## What changed because of it

The owner answered two questions on 22 December 2026:

- **G503, the late-round rule:** yes, for two weeks, until 5 January 2027, on tasks with no risk flag. A problem still starts a round when people often meet it, or when it loses data, shows private data, lets the wrong person in or lets a merge pass with no check. A failed test still needs a fix.
- **G505, the choices of the second study:** "1 and 2, test 3". sage does choices 1 and 2, and tests choice 3 first.

| Change | Task | Pull request | State on 22 Dec 2026 |
| --- | --- | --- | --- |
| The late-round rule | T1567 | none: a standing order for each agent | in force until 5 Jan 2027 |
| Choice 1 | T1580 | the one that added this page | built |
| Choice 2 | T1581 | none yet | planned |
| Choice 3 | T1415, after a test in T1582 | none yet | the test comes first |

### How we will know

No gain is measured yet. The next counts:

- **Choice 1:** last week, code reviewers repeated the full server tests 14 times (measured). The target is 3 or fewer (goal). Above 7 after one week, the line is not enough.
- **The late-round rule:** without it, two weeks have about 23 late rounds that only rare and recoverable problems started (estimate). The owner can keep the rule at 5 or fewer (goal). It stops at once when a problem that it let through does lasting harm.

## The limits

- **The late-round rule has a cost.** At most about 6 problems a week that people often meet, or that do lasting harm, are not found (estimate). Its gain is a judgement too.
- **Choice 3 has the largest risk.** In 71 of 237 repair rounds with a new problem, only an agent who had found nothing before saw it (measured).
- **The weekly count cannot prove a gain.** It moved between 47 and 72 with no rule, more than the expected gain.
- **Some runs are missing.** The transcripts cover 82% of the runs in sage-stack and 80% in the private project (measured). The rest are mostly Codex runs.
