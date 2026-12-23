# Throughput: what limits the useful merges of a week

This page is about sage, in which a team of AI agents builds, reviews and tests code changes on one Mac. It asks what limits the team's useful work in two projects: sage-stack and a second, private project. It counts the merged pull requests and the agent work of both, for the 4 weeks from 24 November to 21 December 2026.

Main point: the two projects make 63 useful merges a week (measured), and more agents at one time is not the main answer. Agents spend 56% of their time only on a wait for tests. In 39% of the hours, no helper agent (builder, reviewer, tester or designer) works; this count does not include the chiefs, the sessions that lead them. No single change reaches the first goal of 100 a week.

Two later studies of 22 December each tested one idea:

- **Can only the reviewer who found a problem check its repair?** No: today's rule stays ([the test](#the-test-of-choice-3-who-checks-a-repair)).
- **Can GitHub run the long tests in place of the Mac?** Yes, sage-stack does this now; the gain is expected, not yet measured ([Tests on GitHub](tests-on-github.md)).

A **useful merge** is a merged pull request that changes something for a user or removes a cost. Repairs and follow-ups of earlier merges, and test-only work, do not count.

| | |
| --- | --- |
| **Studies** | The first (task T1567): waits and late repairs. The second (T1575): the order of the steps, a test queue and CI (the tests that GitHub runs). A test of one choice (T1582). |
| **Data** | Merged pull requests and agent runs of sage-stack and the private project, 24 Nov to 21 Dec 2026. Test times from 30 Nov, without most Codex runs. |
| **Status** | Concluded on 22 Dec 2026 |

Each number has its kind: **measured**, **estimate** or **goal**. See [the index](README.md#how-to-read-the-numbers).

## The question

Can more agents speed up the work, or does something else hold it back?

## The method

- Read-only scripts read both projects' logbooks (records of tasks and runs) and GitHub: 417 merges in the 4 weeks. One agent sorted them by hand.
- The second study timed each command in 5,145 agent transcripts.
- One agent rated 60 late problems. A second reader agreed on 19 of 20.
- Another agent checked each study. This page uses the corrected numbers.

## The results

An **agent hour** is one agent at work for one hour.

A **repair round** is one repair of the problems that the reviews found. After it, a new review cycle starts: one full set of reviews and QA on one commit.

| Measure | Value | Kind and study |
| --- | --- | --- |
| Useful merges a week, both projects | 63 (from 47 to 72) | measured, first study |
| The first goal | 100 a week | goal, first study |
| Hours in which no helper agent (builder, reviewer, tester or designer) worked in either project | 39% (260 of 672) | measured, first study |
| Agent hours on merged tasks that came in repair round 3 or later | 30% (822 of 2,700) | measured, first study |
| Tasks with 3 or more repair rounds | 17% of the tasks, 55% of the agent hours | measured, first study |
| Agent time that is only a wait for tests | 56% (822 of 1,472 hours); a strict count gives 53% | measured, second study |
| Review cycles after a repair that find something new | 49%; the share does not fall in later rounds | measured, second study |
| Repeats of the full server tests on a commit that had a result, private project, last week | 26: 14 by code reviewers, 10 by QA, 2 by security reviewers | measured, second study |

The number 822 is in two rows by chance. "Last week" is 15 to 21 December.

### Why not more agents?

More agent hours do give more merges. But with 12 or more agents at work, reviews take about twice as long (measured). Dead runs of old projects held 12 of the 40 places for agents (measured). The first repair is to correct that count.

### What each change could give

Each value is an **estimate** of more useful merges a week, for that change alone. The second study counts only hours that agents really ran, so the two scales differ. The gains overlap: do not add them up.

The **late-round rule** says: after repair round 2, a rare problem that a person can recover from starts no new round. It is only for a task with no **risk flag**, the mark of work on sign-in, data, money, secrets, the database's structure or input from outside.

| Change | First study | Second study | The owner's answer |
| --- | --- | --- | --- |
| The late-round rule | +3 to +8 | +4 to +8 | yes |
| Choice 1: the code reviewer reads the test result that exists | not studied | less than 1 | yes |
| Choice 2: one work list for each project, not one for each session (a chat that leads agents) | not rated alone | none measured by itself | yes |
| Choice 3: after a repair, only the reviewer who found the problem checks it | withdrawn (was +4 to +9) | withdrawn (was +3 to +7) | test it first; the test said no |
| Choice 4: one test queue, with the reviews beside it | not studied | +8 to +21, choice 1 included | not chosen |

- **Choice 1 gives less than 1 more useful merge a week.** Repeats are only a small part of the wait for tests. It comes first because one line of text removes work.
- **The risk of choice 1 is low.** The one danger is a wrong saved result, because all reviewers would read it. The safeguard is a daily full test run on the private project's main branch, planned until 7 January 2027. It shows a wrong result within a day. It costs 45 to 60 minutes of the Mac a day, 5 to 7 hours a week (estimate).
- **What tests that main branch after 7 January is not decided,** so its cost is not known.
- **Choice 2 helps the others.** When one session stops, another can take over at once. Work in the empty hours could give +10 to +24 a week (estimate, first study), and choice 2 is one part of that.
- **Choice 4 has the largest gain, with conditions.** The +8 to +21 includes choice 1. It holds only when a session starts new work in each freed hour and the limits of the AI model subscription have room. The shorter waits for full tests alone give +5 to +10; the rest assumes faster other tests, and no data shows that.
- **Choice 4 was not chosen.** The second study put it last because it needs a new part and does not shorten the owner's wait. At the test speed of 15 to 21 December, one commit in ten would wait 2 hours or more in its queue (estimate).
- **100 a week is not in reach yet.** The late-round rule with choice 1 gives about 67 to 71 (estimate).

The second study advises against a merge queue, plan reviews and a limit on open tasks.

## The test of choice 3: who checks a repair

**No: after a repair, all reviewers and QA still check the new commit.** The question was if only the reviewer (or QA) who found a problem can check its repair, to save time without more problems.

**How it was counted.** A replay of past work: the 412 tasks of both projects that merged in the 4 weeks to 21 December. An AI agent rated each problem that the finder alone would not see. A **serious** problem is one that people often meet, or that is rare and does lasting harm.

| In 4 weeks, or a week (estimates) | On every task | On small tasks with no risk flag only |
| --- | --- | --- |
| More serious problems that reach a merge, in 4 weeks | 31 to 46, up to 24 with lasting harm | 3 (from 1 to 9), none with lasting harm |
| Agent hours saved a week, at most | 18 to 42 | 6 to 13 |
| More useful merges a week, at most | +2 to +6 | +1 to +2 |
| The usual (median) repair round gets shorter by | about 0 min in sage-stack, 0 to 1 min in the private project | not measured again |

A form for small tasks that also keeps the code reviewer lets 1 more serious problem through, or 4 with rare problems that let a merge pass with no check. It saves 5 to 11 agent hours a week and gains about +1 merge at most. Its usual repair round gets about 0 min shorter in sage-stack and 0 to 4 min in the private project. It adds a special rule and new code in the merge check, and a try of two weeks would save no hours.

**Why the gain is so small.** Until 18 December, a separate re-check ran before the full set of reviews. sage dropped it, so most of the saving is there already.

**Limits.** A replay cannot show how a finder works when it knows that it is alone. A second agent rated 54 of the problems blind and agreed on 52. Most of the serious problems on large tasks are in two tasks. The low end, 31, is there because the late-round rule can hide some of the 46 too.

## What changed because of it

The owner answered two questions on 22 December 2026:

- **The late-round rule:** yes, until 5 January 2027. A problem still starts a round when people often meet it, or when it loses data, shows private data, lets the wrong person in or lets a merge pass with no check. A failed test still needs a fix.
- **The choices of the second study:** "1 and 2, test 3". sage does choices 1 and 2. The test of choice 3 said no. On every task, 31 to 46 more serious problems would reach a merge in 4 weeks. On small tasks with no risk flag, only 3 more would, but almost no time is saved (estimates). So today's rule stays for all tasks.

| Change | Task | Pull request | State on 22 Dec 2026 |
| --- | --- | --- | --- |
| The late-round rule | T1567 | none: a rule that every agent reads | in force |
| Choice 1 | T1580 | [PR 847](https://github.com/erickb336/sage-stack/pull/847) | built; [PR 849](https://github.com/erickb336/sage-stack/pull/849) widened it to all roles |
| Choice 2 | T1581 | none yet | planned |

### How we will know

No gain is measured yet. The next counts:

- **Choice 1:** the second study counted the repeats of the full server tests by code reviewers in the private project: 14 from 15 to 21 December (measured). The target is 3 or fewer (goal). Above 7 after one week, the line is not enough.
- **The late-round rule:** without it, two weeks have about 23 late rounds that only rare and recoverable problems started. This is the first study's estimate for both projects, tasks with no risk flag only, from one agent's reading of a sample. The owner can keep the rule at 5 or fewer (goal). It stops at once when a problem that it let through does lasting harm.

## The limits

- **The late-round rule has a cost.** At most about 6 problems a week that people often meet, or that do lasting harm, are not found (estimate). Its gain is a judgement too.
- **The weekly count cannot prove a gain.** It moved between 47 and 72 with no rule, more than the expected gain.
- **Some runs are missing.** The transcripts cover 82% of the runs in sage-stack and 80% in the private project (measured). The rest are mostly Codex runs.
