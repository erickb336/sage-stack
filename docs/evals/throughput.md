# Throughput: what limits the useful merges of a week

On one Mac, sage runs a team of AI agents that build, review and test code changes. This page asks what limits the team's useful work. Main point: the team makes 63 useful merges a week, and more agents at one time is not the main answer. Agents spend 56% of their time only on a wait for tests, and in 39% of the hours no helper agent works. No single change reaches the first goal of 100 a week.

A **useful merge** is a merged pull request that changes something for a user or removes a cost. Repairs and follow-ups of earlier merges, and test-only work, do not count.

| | |
| --- | --- |
| **Studies** | Tasks T1567 (waits and late repairs), T1575 (step order, queue and CI) and T1582 (who checks a repair) |
| **Data** | sage-stack and a second, private project, 24 Nov to 21 Dec 2026; test times from 30 Nov |
| **Status** | Concluded on 22 Dec 2026 |

Each number has its kind: **measured**, **estimate** or **goal**. See [the index](README.md#how-to-read-the-numbers).

## The question

Can more agents speed up the work, or does something else hold it back?

## The method

- Read-only scripts read both projects' logbooks (records of tasks and runs) and GitHub: 417 merges in 4 weeks. One agent sorted them by hand.
- The second study timed each command in 5,145 agent transcripts.
- One agent rated 60 late problems. A second reader agreed on 19 of 20.
- Another agent checked each study. This page uses the corrected numbers.

## The results

An **agent hour** is one agent at work for one hour.

A **repair round** is one repair of the problems that the reviews found. After it, a new review cycle starts: one full set of reviews and QA on one commit.

| Measure | Value | Kind and study |
| --- | --- | --- |
| Useful merges a week, both projects | 63 (from 47 to 72) | measured, T1567 |
| The first goal | 100 a week | goal, T1567 |
| Hours in which no helper agent (builder, reviewer, tester or designer) worked in either project | 39% (260 of 672) | measured, T1567 |
| Agent hours on merged tasks that came in repair round 3 or later | 30% (822 of 2,700) | measured, T1567 |
| Tasks with 3 or more repair rounds | 17% of the tasks, 55% of the agent hours | measured, T1567 |
| Agent time that is only a wait for tests | 56% (822 of 1,472 hours); a strict count gives 53% | measured, T1575 |
| Review cycles after a repair that find something new | 49%; the share does not fall in later rounds | measured, T1575 |
| Repeats of the full server tests on a commit that had a result, private project, last week | 26: 14 by code reviewers, 10 by QA, 2 by security reviewers | measured, T1575 |

The number 822 is in two rows by chance. "Last week" is 15 to 21 December.

### Why not more agents?

More agent hours do give more merges. But with 12 or more agents at work, reviews take about twice as long (measured). Dead runs of old projects held 12 of the 40 places for agents (measured). Task T1573 corrects that count first.

### What each change could give

Each value is an **estimate** of more useful merges a week, for that change alone. The second study counts only hours that agents really ran, so the two scales differ. The gains overlap: do not add them up.

The **late-round rule** says: after repair round 2, a rare problem that a person can recover from starts no new round. It is only for a task with no **risk flag**, the mark of work on sign-in, data, money, secrets, the database's structure or input from outside.

| Change | T1567 | T1575 | The owner's answer |
| --- | --- | --- | --- |
| The late-round rule | +3 to +8 | +4 to +8 | yes |
| Choice 1: the code reviewer reads the test result that exists | not studied | less than 1 | yes |
| Choice 2: one work list for each project, not one for each session (a chat that leads agents) | not rated alone | none measured by itself | yes |
| Choice 3: after a repair, only the reviewer who found the problem checks it | not counted | not counted | test it first; the test said no |
| Choice 4: one test queue, with the reviews beside it | not studied | +8 to +21, choice 1 included | not chosen |

- **Choice 1 gives less than 1 more useful merge a week.** Repeats are only a small part of the wait for tests. It comes first because one line of text removes work.
- **The risk of choice 1 is low.** The one danger is a wrong saved result, because all reviewers would read it. The safeguard, and the cost, is a daily full test run on the private project's main branch, planned until 7 January 2027. It shows a wrong result within a day.
- **Choice 2 helps the others.** When one session stops, another can take over at once. Work in the empty hours could give +10 to +24 a week (estimate, T1567), and choice 2 is one part of that.
- **Choice 4 needs new work** in each freed hour. The second study puts it last: it is a new part to keep, and the queue can be slow on this Mac.
- **100 a week is not in reach yet.** The late-round rule with choice 1 gives about 67 to 71 (estimate).

The second study advises against a merge queue, plan reviews and a limit on open tasks.

## What changed because of it

The owner answered two questions on 22 December 2026:

- **The late-round rule:** yes, until 5 January 2027. A problem still starts a round when people often meet it, or when it loses data, shows private data, lets the wrong person in or lets a merge pass with no check. A failed test still needs a fix.
- **The choices of the second study:** "1 and 2, test 3". sage does choices 1 and 2. The test of choice 3 said no: used on all tasks, it would let 31 to 46 extra serious problems reach a merge in 4 weeks (estimate). So all reviewers and QA still check each repair.

| Change | Task | Pull request | State on 22 Dec 2026 |
| --- | --- | --- | --- |
| The late-round rule | T1567 | none: a standing order | in force |
| Choice 1 | T1580 | the one that added this page | built |
| Choice 2 | T1581 | none yet | planned |

### How we will know

No gain is measured yet. The next counts:

- **Choice 1:** last week, code reviewers in the private project repeated the full server tests 14 times (measured). The target is 3 or fewer (goal). Above 7 after one week, the line is not enough.
- **The late-round rule:** without it, two weeks have about 23 late rounds that only rare and recoverable problems started (estimate, both projects, tasks with no risk flag). The owner can keep the rule at 5 or fewer (goal). It stops at once when a problem that it let through does lasting harm.

## The limits

- **The late-round rule has a cost.** At most about 6 problems a week that people often meet, or that do lasting harm, are not found (estimate). Its gain is a judgement too.
- **The test of choice 3 is a replay of past work,** with ratings by AI agents. A second agent agreed on 52 of 54.
- **The weekly count cannot prove a gain.** It moved between 47 and 72 with no rule, more than the expected gain.
- **Some runs are missing.** The transcripts cover 82% of the runs in sage-stack and 80% in the private project (measured). The rest are mostly Codex runs.
