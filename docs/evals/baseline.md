# Baseline: what a merged pull request costs

This page gives sage's first measured baseline: what one merged pull request cost in agent tokens, time, reviews and owner questions. Main point: in 30 days, sage merged 246 pull requests, and half of them needed no repair round. Reviews used the most tokens (43%), and 11 of 18 recorded CI failures came from the pull request's own change, so sage now runs its own checks before each push.

| | |
| --- | --- |
| **Study** | Task T1402, with the follow-up task T1409 |
| **Data window** | The 30 days to 11 Dec 2026, 00:00 UTC (some rows: all time, from 8 Nov 2026) |
| **Concluded** | 11 Dec 2026 |
| **Status** | Concluded. Its first change is merged; its first eval is in review. |

Each number has its kind: **measured** (from the logbook or GitHub, with a script) or **estimate** (calculated, with its basis). See [the index](README.md#how-to-read-the-numbers).

## The question

What does a merged pull request cost today, in tokens, time, review runs and owner questions? Which change should sage build first, and how will we know if it helped?

## The method

- Eight read-only scripts read the logbook tables, and one command read GitHub's list of CI runs.
- Each script ran twice from scratch with the same cut-off; the outputs were the same.
- Three numbers were counted again by hand, and five pull requests were checked against GitHub.
- The study also designed an eval suite: replay past heads with a known problem, compare two versions of a role blind, and decide only when the gap is larger than the noise.

## The results

### Cost and speed

| Measure | Value | Kind |
| --- | --- | --- |
| Merged pull requests in 30 days | 246 | measured |
| Merged with no repair round | 50% (124 of 246); all time 55% (163 of 298) | measured |
| Repair rounds per merged pull request | mean 0.83 · median 0 · p90 2 · max 8 | measured |
| All review runs per merged pull request | mean 9.1 · median 6 · p90 24 | measured |
| Weighted tokens per merged pull request | median 4.7 M (p25 2.3 M, p75 6.9 M), over the 88 pull requests with a full count | measured |
| Share of weighted tokens: reviews and build | reviews 43% · build 38% | measured |
| Elapsed time, first run to merge | median 2.2 h (p25 1.1 h, p75 4.9 h, p90 11.8 h) | measured |
| Request to merge (task added to merged) | median 6.4 h, over 184 tasks | measured |
| Agent time, summed over helper runs | median 2.0 h | measured |
| CI runs that failed (GitHub) | 18% (122 of 675) | measured |
| Recorded CI failures caused by the pull request's own change | 11 of 18 | measured |
| Clean cycles on a head that was then replaced | 104 of 549 cycles (19%) | measured |

Elapsed time is not agent time: it includes waits, and several runs can run at once.

<a href="../assets/eval-baseline-time-light.svg">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/eval-baseline-time-dark.svg">
  <img alt="Where the time to merge goes, measured over 246 merged pull requests and 2,586 elapsed hours in the 30 days to 11 December 2026: no agent runs 60.5%, review runs 10.4%, only the lead runs 10.0%, build runs 8.4%, a question to the owner is open 5.6%, repair runs 4.5%, design runs 0.5%." src="../assets/eval-baseline-time-light.svg" width="100%">
</picture>
</a>

### The reviewers, all time

| Role | Findings per run | Medium or high per run | Dismissed | Proof check: reproduced of those that ran |
| --- | --- | --- | --- | --- |
| Code reviewer | 1.06 | 0.18 | 11% | 90 of 90 |
| Security reviewer | 0.93 | 0.20 | 25% | 40 of 40 |
| QA | 0.80 | 0.10 | 28% | 53 of 55 |
| UX reviewer | 1.08 | 0.10 | 14% | 21 of 21 |
| Evidence review | 1.90 | 0.43 | 27% | not checked |

All values in this table are measured.

- **Precision proxy (measured):** 204 of the 206 proof checks that ran (99%) reproduced the reviewer's medium or high finding. A proof check shows that the output appears again, not that the problem matters.
- **Recall proxy (measured):** on 133 heads with two or more cycles, later cycles found 20 new medium or high findings that the first cycle missed.
- **Agreement (measured):** reviewers often disagree; Cohen's kappa between two roles is 0.05 to 0.37.
- **Low findings (measured):** 87% of 4,083 finding rows are low.

### The owner

| Measure | Value | Kind |
| --- | --- | --- |
| Questions to the owner on merged pull requests | 106 (0.43 per merged pull request) | measured |
| Answer time | median 19 min · p75 2.3 h · p90 4.1 h | measured |
| The owner took the recommendation | 80% of 127 answers | measured |
| Owner minutes per merged pull request | 1.2 to 3.2 min | estimate |

### The own-change checks (task T1409)

The study recommended a first change: run the project's checks before each push. Task T1409 built it as `npm run before-push`. Its pull request replayed the command on the failing head of each of the 11 recorded own-change CI failures:

| Result on the 11 past failures | Count | Kind |
| --- | --- | --- |
| Caught | 8 | measured |
| Mostly caught (one part depends on CI's checkout) | 1 | measured |
| Not caught (browser tests: the command did not pick them, and the agents' Mac has no pinned browser to run them) | 2 | measured |

The study's estimate before the build: the failed CI share falls from 18% to 7–13% (estimate). The new share is not measured yet. On 22 Dec 2026, task T1585 removed the command, because CI runs the same tests.

## The limits

- The ledger misses failing cycles: 49 of the 135 pull requests with a repair round show only clean cycles.
- Weighted tokens are complete for only 88 of the 246 merged pull requests. Codex runs (598 in the 30 days) have no weighted count, so every token share counts Claude runs only.
- Only one kind of hook refusal has a log, so the refusal count comes from what agents wrote in their reports.
- Owner minutes are an estimate; corrections by the owner are not measured, because no field marks a correction.
- Escaped bugs (5, all time) are a lower bound: no field records the cause.

## What changed because of it

The owner took both recommendations on 11 Dec 2026: the first eval is a replay of today's code reviewer against itself (to measure its noise), and the first change is the own-change checks, with a smaller re-review after a small fix to follow after its own eval.

| Change | Task | Pull request | State on 11 Dec 2026 |
| --- | --- | --- | --- |
| Complete the record for evals: every cycle verdict, CI results, weighted tokens per run | T1408 | [PR 762](https://github.com/erickb336/sage-stack/pull/762) | merged |
| `npm run before-push`: the build, the check and the tests that read the changed files | T1409 | [PR 764](https://github.com/erickb336/sage-stack/pull/764) | merged |
| Reviewer replay: today's code reviewer on 25 past heads, 2 trials each | T1412 | [PR 767](https://github.com/erickb336/sage-stack/pull/767) | in review |
| Re-review only the part that changed after a small fix | T1415 | none yet | waits for the reviewer replay |
