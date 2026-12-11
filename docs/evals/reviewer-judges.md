# Reviewer judges: how often a review leads to a real fix

This page measures sage's reviewers as judges: how often they are right, how often a review run leads to a fix, and what the reviews cost. Main point: reviewers are usually right when they block, but nine findings in ten are low and about nine review runs in ten lead to no blocking fix. The study proposes one judge that must prove each problem against main, and a replay test on past heads comes first.

| | |
| --- | --- |
| **Study** | Task T1404 |
| **Data window** | 8 Nov to 10 Dec 2026; weighted tokens from 21 Nov 2026 |
| **Concluded** | 11 Dec 2026 |
| **Status** | Concluded. Its replay test waits for the reviewer replay of the [baseline](baseline.md). |

Each number has its kind: **measured** or **estimate**. See [the index](README.md#how-to-read-the-numbers).

## The question

When a reviewer blocks a pull request, is the problem real? How many review runs lead to a fix, and what does each real block cost in tokens?

## The method

- Read-only scripts over the logbook counted the findings, proof checks, fixes and tokens of each review role; each ran twice with the same result.
- A spot check read ten findings by hand.
- The study compared its design with prior art: contract tests, fail-before and pass-after tests, and studies of judge bias.

## The results

| Role | Findings (low share) | Blocking finding was real | Runs that led to a fix | Missed on the same head | Weighted tokens per real block |
| --- | --- | --- | --- | --- | --- |
| Code review | 1,525 (90%) | 121 of 125 | 83 of 636 | 7 of 132 | 3.6 M |
| Security review | 575 (84%) | 55 of 59 | 30 of 349 | 6 of 119 | 3.6 M |
| UX review | 490 (94%) | 28 of 28 | 18 of 186 | 2 of 51 | 2.6 M |
| QA | 1,085 (90%) | 84 of 96 | 41 of 616 | 8 of 116 | 4.4 M |
| CI checks | 18 (0%) | 17 of 17 | not counted | not counted | no model |

The counts are measured. The last column is an estimate: a role's mean weighted tokens per run, times all its runs, divided by its fixed medium or high findings.

<a href="../assets/eval-judges-fixes-light.svg">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/eval-judges-fixes-dark.svg">
  <img alt="Review runs that led to a blocking fix, measured from 8 November to 10 December 2026: code review 83 of 636 (13%), UX review 18 of 186 (10%), security review 30 of 349 (9%), QA 41 of 616 (7%)." src="../assets/eval-judges-fixes-light.svg" width="100%">
</picture>
</a>

### Five facts

| Fact | Value | Kind |
| --- | --- | --- |
| Proof checks that reproduced the finding | 214 of 229; 2 did not | measured |
| Second cycles: their share of review tokens, and the fixes they led to | 141 cycles, 34% of the weighted count, 15 fixes | measured |
| Low findings moved to follow-up tasks | 1,440, into 223 tasks; 87 tasks never started | measured |
| The worst case: one pull request | 8 cycles on one head, 34 h, 83 review runs, 11 questions to the owner | measured |
| Reviews' share of the merge path | a quarter (median share 0.25; 29 of 115 min, 298 merges) | measured |

A proof check reruns the reviewer's own script on the same head. So it shows that the finding repeats, not that the head is worse than main.

### The expected effect of the design

| Measure | Today | After all four steps | Kind |
| --- | --- | --- | --- |
| Review and QA tokens | 439 M weighted (943 Claude runs) | −50% to −80% | today measured, after estimate |
| All tokens | 1,038 M weighted (1,514 Claude runs) | −21% to −34% | today measured, after estimate |
| Merge path, median | 115 min | 85 to 105 min | today measured, after estimate |
| Real problems caught | today's level | 0 to −5 points; the replay test decides | estimate |
| Questions to the owner about repair rounds | 20 in a month | 0 to 5, plus owner checks of 6 to 12 min a week | today measured, after estimate |

## The limits

- "Blocking finding was real" is an upper bound for "worth a repair round": the state tool closes a finding when it is triaged fix or ask, also for a gap that did not need a round.
- Weighted tokens count Claude runs only; Codex runs have no weighted count.
- The time that repair rounds add to the merge path was not measured.
- Whether blocking findings are worse than main was not measured: today no proof runs on main.

## What changed because of it

The owner took the recommended answers on 11 Dec 2026:

- **First step:** a replay test of today's four reviews against one judge on 40 past heads with known answers; sage changes only what wins.
- **A high problem with no proof:** it stops the merge and comes to the owner as one question. A high problem that main also has does not block the pull request; the chief opens an urgent task for it.

| Change | Task | Pull request | State on 11 Dec 2026 |
| --- | --- | --- | --- |
| Judge replay: today's four reviews against one judge on 40 past heads | T1413 | none yet | waits for the reviewer replay (T1412, [PR 767](https://github.com/erickb336/sage-stack/pull/767)) |
