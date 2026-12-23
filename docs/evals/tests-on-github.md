# Tests on GitHub: can GitHub run the long tests in place of the Mac?

sage is a team of AI agents that build, review and test code changes on one Mac. This page is about one idea to make it faster: GitHub runs the long tests, and the agents do not wait for them on the Mac.

Main point: **yes for sage-stack, and it has done this since 22 December 2026.** The study expects a typical build or repair to get about 4 to 10 minutes shorter, for $0 (estimate). No gain is measured yet.

| | |
| --- | --- |
| **Study** | Task T1583, a follow-up of the [throughput study](throughput.md) |
| **Data** | sage-stack and a second, private project, up to 22 Dec 2026 |
| **Status** | Decided and built on 22 Dec 2026. The first count is on 30 Dec. |

## How it was counted

The study measured the past waits, failed GitHub runs, pushes and prices. It then replayed past builds with the new habit: the builder (the agent that writes the code) ends its run at the push. Nothing was tried live. A second agent checked the study, and this page has the corrected numbers.

## What the study found for sage-stack

| Measure | Value | Kind |
| --- | --- | --- |
| The builder's wait for long tests, median since 10 December | 12.5 min, about 0 with the change | measured, then estimate |
| The same since 19 December, 20 builds only | 4.6 min | measured |
| GitHub runs that fail | 14% before, 29 to 37% expected | measured, then estimate |
| Cost of one more failed run, median | 13 to 19 min | estimate |
| Agent hours freed a week | 8 to 24 | estimate |
| More useful merges a week | up to about +3 | estimate |
| Money | $0, because the project is public | |

A **useful merge** is a merged pull request that changes something for a user or removes a cost.

## The limits

- **Much of the gain may be there already.** Since 19 December, 17 of 19 builders end at the push. The work is also slower and the tests are shorter, so the low end of 4 to 10 minutes is likely for now.
- **Not all of the wait goes.** The builder's whole wait was 23 minutes since 10 December, and about half is other waiting, which stays.
- **GitHub can queue.** It runs 20 jobs at once, and one push uses 13. With several pushes together, a run took 7.5 minutes, not 6.
- **One week cannot show a gain in merges.** Useful merges move between 47 and 72 a week with no change.
- **Not measured:** the new waits, the new share of failed runs, the hours freed and the added merges.

## The decision

The owner decided on 22 December 2026:

- **In sage-stack, GitHub runs the full tests on each push.** The Mac runs the build, the static check (about 5 seconds), the test files of the changed code, and checks in a browser or a simulator. See [PR 849](https://github.com/erickb336/sage-stack/pull/849).
- **For a private project, a setting says where its full tests run,** on GitHub or on the Mac. See [PR 852](https://github.com/erickb336/sage-stack/pull/852).
- **No paid GitHub minutes without the owner's word.** For the private project, the study estimated about $65 to $100 a month to run part of its tests on GitHub. One timed run with free minutes would give the exact price.

## How we will know

This is a plan, not a result. On 30 December, the share of failed GitHub runs on pull requests in sage-stack is counted again. It was 14% before, and 29 to 37% is expected. Above 40%, the change is taken back.
