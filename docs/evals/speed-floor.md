# Speed floor: where the minutes of a small pull request go

This page measures where the minutes of sage's fastest pull requests go, and how a speed change can stay only when quality holds. Main point: since 30 Nov 2026, a small pull request with no repair round and no owner question takes a median of 53 minutes from the first run to the merge. Three long steps in a row fill most of it: the build (22 min), a wait for CI before the review (6 min), and the review (7.6 min).

| | |
| --- | --- |
| **Study** | Task T1425 |
| **Data window** | "Today" is the 11 days from 30 Nov 2026; the 30 days to 11 Dec 2026 are context |
| **Concluded** | 11 Dec 2026 |
| **Status** | Concluded. The owner chose the quality rule; the first speed trial has not started. |

Each number has its kind: **measured**, **estimate** or **goal** (a target with no measured basis). See [the index](README.md#how-to-read-the-numbers).

## The question

What brings a small pull request from request to merge in under 5 minutes? And what must hold before a speed change stays, so that quality does not fall?

## The method

- Scripts over a frozen copy of the logbook tables and GitHub's CI run list gave each step's median time.
- A fit over 139 builds split the build time into writing, reading and tool turns (a model, because the logbook keeps no time per tool call).
- Each lever got a saving in minutes, with its basis.
- 2,000 simulated trials for each case, resampled from 212 real small pull requests, set the stop rule of each quality bar.

## The results

### Where the minutes go

| Measure | Value | Kind |
| --- | --- | --- |
| The floor: a small pull request with no repair round and no owner question, first run to merge | median 53 min (p25 31, p75 77), 30 pull requests from 30 Nov; 64 min over 30 days (106 pull requests) | measured |
| The builder ends after its first push | 0.6 min (64 builds); before 30 Nov 12.7 min (190 builds) | measured |
| The lead waits for CI between the build and the review | 6.0 min (p25 1.7, p75 6.8) | measured |
| CI on a pull request | 6.7 min (p90 8.2) from 30 Nov; 12.4 min before 20 Nov | measured |
| The chief acts after a lead reports | 0.3 min | measured |
| All 20 agent slots full | 0% of the time; no agent ran 33% of the time (4,320 samples, 30 days) | measured |
| A small build writes | 47k output tokens and reads 8.6 M cached tokens | measured |
| Tests that a change reaches | median 83% of test files | measured |
| Load average of the agents' Mac | 94 to 97 on 10 cores, at one sample | measured |

<a href="../assets/eval-speed-steps-light.svg">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/eval-speed-steps-dark.svg">
  <img alt="A small pull request, minutes by step. Measured medians from 30 November 2026, then the 5-minute budget, a goal: build to the first push 22.0, budget 2.0; review after CI 7.6, budget 1.5 beside CI; CI 6.7, budget 1.5 beside the review; the lead waits for CI before the review 6.0, budget 0; CI and reviews done to the merge 1.2, budget 0.3; start, the lead's turn, 0.8, budget 0.3. Step medians do not add up to the median path of 53 minutes." src="../assets/eval-speed-steps-light.svg" width="100%">
</picture>
</a>

The 5-minute budget is a goal: every long step must shrink about 8 times, and the review must run beside CI, not after it.

### Where the idle time goes

No agent runs for 60.5% of all elapsed time (measured). Almost none of it is the chief's turn:

| Idle hours of 246 pull requests, 30 days | Share | Kind |
| --- | --- | --- |
| Waits for another task to merge | 37% | measured |
| The session ended, and another chief took the task | 34% | measured |
| Gaps over 6 hours (night, usage limits) | 24% | measured |
| Gaps of 5 minutes to 6 hours | 5% | measured |
| Gaps under 5 minutes (the chief's turn, notices) | 0.2% | measured |

### The levers, ranked by minutes saved

| # | Lever | Saves (min) | Kind | Needs the owner's yes |
| --- | --- | --- | --- | --- |
| 1 | A build brief that names the files, the test and a line budget | 5 to 10 | estimate | no |
| 2 | The review starts at the push, beside CI | about 6 (5.7 to 8.1) | estimate | yes: a rule change |
| 3 | Fast mode for the build of small tasks | 0 to 6 | estimate | yes: money |
| 4 | One judge reads the diff only | 0 to 4 | estimate | yes: quality |
| 5 | No lead turn between steps | about 2 (1.4 to 2.1) | estimate | yes: the rule of one lead for each pull request |
| 6 | Balanced CI shards | 0 to 2 | estimate | no |
| 7 | Merge as the last verdict lands | about 1 (0.7 to 1.5) | estimate | no |
| 8 | Only the affected tests in the builder's loop | about 0.3 (0.2 to 0.8) | estimate | no |
| 9 | A lighter model for small, low-risk builds | unknown | no basis | yes: quality |
| 10 | Less load on the Mac | unknown | no basis | no |

The savings do not add up: levers 2, 4 and 6 share the CI and review time, and levers 1 and 3 share the writing.

### The quality scorecard

A speed change stays only when each quality bar holds within its measured noise. These are the bars, on small and tiny pull requests (higher is worse):

| Bar | Base, 30 days | Margin (the noise you already live with) | Kind |
| --- | --- | --- | --- |
| Needs a repair round | 44.8% (95 of 212) | 7 points | measured |
| Verdicts with a medium or high finding, per pull request | 0.37 | +0.12 | measured |
| The branch had a failed CI run on GitHub | 31.1% (66 of 212) | 10 points | measured |
| After the merge: a revert, or a fix task within 14 days | 1.9% (4 of 212) | 3 points | measured |

The owner's rule: what a quality rule costs in time (estimates from the simulated trials):

| Choice | Answer by | A harmless lever: kept, dropped | A bar worse by one margin: kept by mistake |
| --- | --- | --- | --- |
| A: margins at the measured noise (chosen) | 177 days; kept ones at a median of 135 | 45%, 55% | 1.6% to 3.2% |
| B: margins at 2 times the noise | 45 days | 41%, 59% | 12% to 20% |
| C: keep at the speed answer when no harm stop came | 34 days | 98%, 2% | 86% to 93% |

Under rule A, a clear harm (a bar worse by two margins) stops a trial in about 28 to 62 days (estimate). As one factorial trial, in which each lever gets its own split of every small task, all four quality levers get their answers in about 177 days, not 710 one after another (estimate).

For lever 1, the speed answer comes first (estimates): a halving of output tokens shows in 25 builds in each arm (about 8 days); the middle estimate of build minutes (1.4 times faster) needs 111 builds in each arm (about 34 days).

## The limits

- No time per tool call exists, so the split inside the build is a fit (r² 0.45).
- "Today" is 11 days and 30 floor pull requests: a small sample. The cause of the change on 30 Nov was not checked.
- Two quality bars are proxies: the second counts verdicts with a medium or high finding, and a fix task is found by its title.
- The stop rule's error rates come from a simulation that resamples past pull requests; they are estimates. The factorial assumes no strong interaction between levers; it is not simulated.
- GitHub's run list stops at 1,000 runs. The local timings ran under a heavy load.

## What changed because of it

On 11 Dec 2026, the owner chose quality rule A (strict, at the measured noise), run as one factorial trial, with only lever 1 in the trial now. Levers 2, 3 and 5 wait: lever 2 would undo the CI gate that the [check-first study](check-first.md) added.

| Change | Task | Pull request | State on 11 Dec 2026 |
| --- | --- | --- | --- |
| Speed-quality scorecard: each speed change runs as a trial, with one result line for the owner | T1428 | [PR 772](https://github.com/erickb336/sage-stack/pull/772) | in repair |
| Lever-1 trial: half of the small tasks get a build brief with the files, the test and a line budget | T1433 | none yet | waits for the scorecard |
