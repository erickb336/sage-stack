# Check first: which review catches a check could make

This page measures which of the problems that reviews really caught a runnable check could have caught before any review. Main point: about 31% of the real review catches look checkable, and the other 69% need judgment. A full check-first route would save only about 3.3% of review tokens (estimate), so sage built two small parts: a CI gate before reviews, and a lint.

| | |
| --- | --- |
| **Study** | Task T1426 |
| **Data window** | The shared logbook; weighted tokens from 21 Nov to 11 Dec 2026; CI times from GitHub's run list of 11 Dec 2026 |
| **Concluded** | 11 Dec 2026 |
| **Status** | Concluded. Both changes are merged, as trials. |

Each number has its kind: **measured** or **estimate**. See [the index](README.md#how-to-read-the-numbers).

## The question

Reviews and QA use about 42% of the weighted agent tokens (439 of 1,038 M, measured). Which of their real catches could a check make before any review? A real catch is a medium or high finding that was fixed: there were 304.

## The method

- A sample of 100 of the 304 real catches, in proportion to each reviewer role, was sorted by hand into classes. 98 of them came from a review; a lead found the other 2 in red CI.
- A second reader sorted 20 of the 100 again and gave the same main class for 20 of 20 (partly blind: the reader knew the class rules).
- Scripts over the logbook and GitHub's CI run list gave the token costs, the CI times and the savings.

## The results

<a href="../assets/eval-check-classes-light.svg">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/eval-check-classes-dark.svg">
  <img alt="What could have caught each review catch, measured by a hand sort of 98 review catches, which are fixed medium or high findings: only judgment 69%, a contract test from the acceptance lines 23%, a generic check such as a lint, a replay or a size check 5%, a check that exists 2%. Checkable in all: 31%." src="../assets/eval-check-classes-light.svg" width="100%">
</picture>
</a>

| Class | Share | Range | Kind |
| --- | --- | --- | --- |
| A check that exists | 2% | 0–7% | measured |
| A contract test from the acceptance lines | 23% | 6–40% | measured |
| A generic check (lint, replay, size) | 5% | 0–37% | measured |
| Only judgment | 69% | 37–88% | measured |
| All checkable (the first three) | 31% | 6–63% | measured |

The low end of a range counts only sure sorts; the high end adds every borderline item, each with a 95% sampling interval.

### More facts

| Fact | Value | Kind |
| --- | --- | --- |
| Review tokens spent in runs that caught nothing real | 88% | measured |
| High catches in the sample that need judgment | all 6; for the security review, 17 of its 20 catches | measured |
| A second cycle on the same head | 117 M weighted tokens (27% of review tokens) for 20 of the 304 catches (7%) | measured |
| Merged tasks with no real review catch | 65%, which used 32% of review tokens | measured |

### What each part would save

| Part | Saving of review tokens | Kind | Decision |
| --- | --- | --- | --- |
| The full check-first route (contract tests, check lane, then judgment review) | about 3.3% (0.6–8.5%) | estimate | not built: a test-writer run for each task costs more than its part of the saving |
| A CI gate: no review or QA on a head until CI passes there | 1.37 M every 3 weeks (0.3%), from 1 case | measured, 1 case | built |
| The lints | about 0.8 M every 3 weeks (0.2%) | estimate | chosen; one lint built so far |
| A macOS CI lane | about 10 min of review saved in 3 weeks, against 3–8 min more CI on each head | estimate | not built |

The CI gate and the lints together save about 2.2 M every 3 weeks, 0.5% of review tokens, and pay back in 12 to 29 weeks (estimate). The gate is worth building only because it is small: its saving rests on one case, in which 2 review runs started on a head whose CI then failed.

How often the gate makes a review wait (measured): a review started before CI ended on 1 of 53 heads, and that head was red.

## The limits

- The class shares come from a hand sort of a sample; no test has confirmed them yet.
- The saving of the full route is a model that takes the catches on one head as independent; it is not a measured saving.
- The gate's saving rests on 1 case, so it has no spread: a quiet month gives it nothing to save.
- No macOS CI run was measured; the macOS lane's cost assumes that a test part takes 1.0 to 1.5 times as long on a Mac.

## What changed because of it

On 11 Dec 2026, the owner chose the lints and the CI gate now, each as a trial on the speed-quality scorecard (see the [speed floor](speed-floor.md)). That option also closed the test-writer run, the replay part and the macOS lane.

| Change | Task | Pull request | State on 11 Dec 2026 |
| --- | --- | --- | --- |
| CI gate: no review on a head before CI passes there; name a merge conflict and a possible stall | T1431 | [PR 768](https://github.com/erickb336/sage-stack/pull/768) | merged |
| Lint: a child-process read with no bound fails the check | T1432 | [PR 769](https://github.com/erickb336/sage-stack/pull/769) | merged |
