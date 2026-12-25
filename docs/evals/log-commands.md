# Log commands: do small commands help an agent more than ready queries?

sage is a team of AI agents that build, review and test code changes. This page is about one test of how such an agent reads the logs of a live service when it looks for a fault.

Main point: **by the rule that was set before the runs, there is no difference, so sage keeps the ready queries and adds no command by default.** All numbers are **measured**, on made-up data.

| | |
| --- | --- |
| **Study** | Task T1610. It answers the open question of the cloud plugins research (T1609) |
| **Data** | 12 runs of Claude agents on a made-up web shop |
| **Date** | 24 Dec 2026 |
| **Status** | Concluded. The ready queries stay. |

## What was compared

A project with a live service can have its own log skill: a short file that helps an agent read the logs. The test compared two ways to give that help:

- **Ready queries:** the project's log skill, with log queries that the agent can copy.
- **Small commands:** the same skill, plus three commands: `bin/logs errors`, `slow` and `request`.

Twelve fresh agents each got one customer complaint on a made-up web shop. Each agent had to find the cause in the shop's live logs. There were three faults, and each way got each fault twice.

The logs were in Amazon's AWS Emulator 1.0.1384 on the owner's Mac: about 26,900 lines in 24 log groups.

## The numbers

| Measure | Ready queries | Small commands |
| --- | --- | --- |
| Right cause (judged blind) | 6 of 6 | 6 of 6 |
| Minutes, median | 1.3 | 1.2 |
| Log searches, median, without `--help` | 11.5 | 12 |
| Failed calls | 0 | 0 |
| Text read from the tools, median | 24.6 kB | 25.2 kB |

## The rule and the result

The rule was set before the runs. Small commands win only with one of these:

- at least 3 more right causes of 6;
- as many right causes, at half the median minutes;
- as many right causes, at half the median text.

Small commands reached none of these.

**Why:** the agents with the commands used them 1 to 3 times each, for a first look or a last check. They also wrote 7 to 14 queries of their own. The real questions, such as "which orders share a payment id", fit no fixed command.

## What the test does not show

- **The sample is small:** 6 runs for each way, and a small gain can hide in it. Only a gain clearly larger than half would show reliably. A gain of exactly half meets the rule about 6 times in 10.
- **All agents found the faults fast,** so harder faults or larger logs can give another result. To add a command, a project still waits for the sign in part 4 of [`project-log-skill`](../../writing/project-log-skill.md), sage's guide for a project's log skill.
- **The count of right causes could not decide.** The ready queries got 6 of 6, so the small commands could not be better. The test does not say which way is better on faults that agents miss.
- **The emulator answers in under a second.** The minutes on real AWS will differ.
- **One model and one setup:** Claude Opus 5.6 with the owner's normal sage. Two runs also opened sage's cloud-work skill. Each agent saw about 9,000 lines in 8 log groups, not all of the logs.
- **There was no Codex run,** because it needs the owner's sign-in. No run used a real AWS account.
- **The test did not compare a project with and without a log skill.**

## Five runs were repeated

In five runs, agents wrote temporary files with the same names in one shared folder at the same time. Each of these runs was repeated alone, in a fresh test kit, with the same start text. The first five are not in the numbers.

The repeats ran alone, and the other seven runs ran beside others. So the minutes compare less well than the amounts of text read.

The scoring script also took a wrong start time from the transcripts. It now counts from the agent's first message.
