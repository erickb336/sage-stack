# Debloat: stop doing work twice

This page measures where sage's agent tokens go and which work sage does twice. Main point: reviews and QA use 42.7% of the weighted tokens and the build 38.4%, and some checks repeat work that code or a later step already does. A first batch of three cuts should save 8 to 14% of agent spend (estimate) and keeps every rule that stops a wrong merge.

| | |
| --- | --- |
| **Study** | Task T1403 |
| **Data window** | The logbook, read on 11 Dec 2026 (UTC); most counts from 10 Nov 2026, the token shares from 21 Nov 2026 |
| **Concluded** | 11 Dec 2026 |
| **Status** | Concluded. Its first batch of cuts is in review. |

Each number has its kind: **measured** or **estimate**. See [the index](README.md#how-to-read-the-numbers).

## The question

Which parts of sage's work repeat work that code or a later step already does? Which of them can sage cut and still keep its safety core: the merge check, a new commit that starts again from cycle 1, the security review on risky tasks, and the proof check?

## The method

- Read-only queries over the logbook gave each share and count; each ran twice.
- An audit of the role texts looked for repeated checks, conflicting limits and history in the standing orders.
- Each cut got a saving (an estimate with its basis), a risk, and a mark when it would change the safety core.

## The results

<a href="../assets/eval-debloat-tokens-light.svg">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/eval-debloat-tokens-dark.svg">
  <img alt="Where the agent tokens go, measured as the share of weighted tokens of 1,500 Claude runs, 1,026 million in all: reviews and QA 42.7%, build 38.4%, lead 11.2%, investigate 4.3%, design and PE check 3.4%." src="../assets/eval-debloat-tokens-light.svg" width="100%">
</picture>
</a>

### What repeats

| Fact | Value | Kind |
| --- | --- | --- |
| Spend after the first repair round starts | 43.7% | measured |
| Re-checks: the round's reviewers check the new commit, then a full cycle checks it again | 6.6% of spend | measured |
| Lead runs that end blocked | 36% (226 of 618); for Claude chiefs only, 29% (136 of 476) | measured |
| Merged pull requests that needed 2 or more leads | 120 of 298 (40%); 2.0 lead runs per merged pull request | measured |
| Review findings that are low | 84 to 94% per reviewer (security 84%, code and QA 90%, UX 94%) | measured |
| Low findings sent to a repair round | 2,072 | measured |
| Start text of the chief and the lead | 99% and 95% of their limits | measured |
| A median small pull request, first helper run to merge | 1.8 h (108 min): build 37 min, reviews 23 min, wait for CI and the lead 5 min | measured |
| The worst case of the month | 8 repair rounds, 83 review runs and 34 h for one pull request | measured |

The parts of the small pull request are each their own median, so they do not add up to 108 minutes.

### The second cycle on risky tasks

| Fact | Value | Kind |
| --- | --- | --- |
| Large risky heads: the second cycle gave findings or a QA fail after a clean first cycle | 8 of 26 | measured |
| Small risky heads: the second cycle found a medium problem after a clean first cycle | 6 of 70 | measured |

So the study kept the second cycle on risky tasks.

### The cuts, ranked

| # | Cut | Saving (share of spend) | Batch | Changes the safety core |
| --- | --- | --- | --- | --- |
| 1 | The next cycle confirms the fixes; no separate re-check | 4 to 6% (estimate), and 10 to 20 min per round | 1 | no |
| 2 | Code records runs, findings and verdicts from the kept report, not the lead | 3 to 6% (estimate) | 1 | no |
| 3 | Low findings never start or extend a round | 2 to 5% (estimate) | 1 | no |
| 4 | Smaller start texts | 3 to 8% (estimate) | 2 | no |
| 5 | Lead text as goal and completion criteria | 1 to 3% (estimate) | 2 | no |
| 6 | Resume the implementer for a repair | 3 to 6% (estimate) | 2 | no |
| 7 | A clock and real time limits for agents | not measured | 2 | no |
| 8 | Review only the round's change, not a full cycle | 6 to 12% (estimate) | 3 | yes |
| 9 | One reviewer with code and UX lenses | 2 to 5% (estimate) | 3 | no |

Batch 1 together: 8 to 14% less agent spend (estimate), and 10 to 20 minutes less for each repair round (estimate).

## The limits

- The savings are estimates. The study measures them on the next 30 merged pull requests against the [baseline](baseline.md).
- CI time, turns per run, and the share of a lead's spend that goes to records were not measured.
- The outside article that started the study used a toy benchmark, so its numbers were used only as direction.

## What changed because of it

The owner took the recommended answers on 11 Dec 2026: build batch 1 now, test "one builder for each task" on past tasks first, and keep today's second cycle on small risky tasks.

| Change | Task | Pull request | State on 11 Dec 2026 |
| --- | --- | --- | --- |
| Batch 1: the next cycle confirms fixes, code records reports, a low finding joins no round | T1411 | [PR 766](https://github.com/erickb336/sage-stack/pull/766) | in review |
| One-builder replay on 20 to 30 past tasks, against today's chain of roles | T1414 | none yet | waits for the reviewer replay |
