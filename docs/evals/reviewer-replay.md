# Reviewer replay: how well today's code reviewer finds known problems

This page gives the first replay of sage's code reviewer on past heads. Main point: on heads with a known real problem, the code reviewer named the problem at medium or high in 7 of 34 reviews (21%). Two reviews of the same head often disagree: in 8 of the 20 heads with two reports, one review had a medium or high finding and the other had none. A review costs a median of 169,000 weighted tokens and 6.1 minutes. By the speed study's stop rule, replay path D is dropped.

| | |
| --- | --- |
| **Study** | Task T1412 |
| **Data** | 25 past heads from pull requests 496 to 760 (10 Nov to 10 Dec 2026); 50 reviews on 11 Dec 2026 |
| **Scored** | 11 Dec 2026 |
| **Status** | Scored. Its harness fix is in review in [PR 767](https://github.com/erickb336/sage-stack/pull/767); the next reviewer changes (T1413 to T1415) start from these numbers. |

Each number has its kind: **measured** or **estimate**. See [the index](README.md#how-to-read-the-numbers). A rate has its 95% Wilson range.

## The question

How often does today's code reviewer find a real problem? How often do two reviews of the same head disagree? What does one review cost? Later reviewer changes, such as one judge for all reviews (T1413), must beat these numbers.

## The method

- **The heads.** 20 heads had a known real problem: a reviewer found a medium or high finding on that exact head, and a later commit fixed it. 5 clean heads merged with every verdict clean and no later medium or high finding.
- **The reviews.** The code reviewer's definition of 5 Dec 2026 (before the duty lines of PR 778) reviewed each head 2 times. Each review ran in a scratch copy of the head, with no edit tools and no GitHub login. Its brief had the task's goal and acceptance lines, never the known finding.
- **The judge.** A judge model read each review of a known head. It said whether a finding names the same file and the same cause.
- **The checks.** The scoring script ran again on a copy of the results, and a second script counted every number again from the review and judge files. Both gave the same numbers.
- **The hand check.** An agent, not a person, compared the judge with 10 reviews by hand. Its input showed the judge's answer for each review, so the check was not blind: it can show that the judge's answers are plausible, not that an independent reader gives the same answers. A blind hand check is still to do.

## The results

| Measure | Value | 95% range | Kind |
| --- | --- | --- | --- |
| Reviews with a report | 42 of 50; 8 failed in the harness (see below) | | measured |
| Known problem named at medium or high (it stops the merge) | 7 of 34 judged reviews (21%) | 10 to 37% | measured |
| Known problem named at any severity | 12 of 34 (35%) | 21 to 52% | measured |
| Clean head with a medium or high finding | 2 of 8 reviews (25%) | 7 to 59% | measured |
| Heads whose two reviews differ: one has a medium or high finding, the other has none | 8 of 20 heads with two reports (40%): 16 known heads and 4 clean heads | 22 to 61% | measured |
| Known heads whose two reviews differ on the known problem at medium or high | 3 of 16 known heads with two judged reviews (19%) | 7 to 43% | measured |
| The judge agrees with the agent's hand check, which saw the judge's answers (not blind) | 10 of 10 | 72 to 100% | measured |

<a href="../assets/eval-replay-rates-light.svg">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/eval-replay-rates-dark.svg">
  <img alt="The code reviewer on 25 past heads, measured over 42 reviews with a report on 11 December 2026, with 95% Wilson ranges: known problem named at medium or high 7 of 34 (21%, range 10 to 37%); known problem named at any severity 12 of 34 (35%, range 21 to 52%); clean head with a medium or high finding 2 of 8 (25%, range 7 to 59%); heads whose two reviews differ on any medium or high finding 8 of 20 (40%, range 22 to 61%)." src="../assets/eval-replay-rates-light.svg" width="100%">
</picture>
</a>

### Where the misses are

| Known problem | Judged reviews | Named at medium or high | Named at any severity |
| --- | --- | --- | --- |
| First found by the code reviewer (13 heads) | 20 | 6 | 9 |
| First found by the security reviewer, QA or the UX reviewer (7 heads) | 14 | 1 | 3 |
| Only judgment could catch it | 15 | 5 | 7 |
| A contract test from the acceptance lines could catch it | 11 | 1 | 2 |
| A generic check or a check that exists could catch it | 8 | 1 | 3 |

All counts are measured; the classes come from the hand sort of the [check-first study](check-first.md). The groups are small, so a difference of one or two reviews is not a measured difference.

### What one review costs

| Measure | Value | Kind |
| --- | --- | --- |
| Weighted tokens per review | median 169,000 (p25 152,000, p90 271,000; 42 reviews) | measured |
| Minutes per review, from the start to the end of the process | median 6.1 (p25 3.7, p90 25.3, maximum 34; 42 reviews) | measured |
| The whole run | 8.93 M weighted tokens for the reviews (1.24 M of them in the 8 failed reviews) and 0.10 M for the judge, of a 32 M budget | measured |
| Agent time, all 50 reviews | 13.5 h: 7.5 h in the 42 reviews with a report, 6 h in the 8 that reached the time limit | measured |

The reviews ran 4 at a time on the owner's computer, and the times include that load. Each of the 42 reviews ended its process normally. From PR 767 on, a review also records the minutes to its report, so a review that waits after its report does not add the wait to its cost.

### The 8 failed reviews

Each failed review reached the harness's time limit of 45 minutes. Each one was running the project's long test files on the head, such as the hook test parts and the providers and dictionary tests.

| What the transcript shows | Reviews |
| --- | --- |
| The review started a test run in the background and ended its turn to wait for it ("I'll write the report when they finish"). The process stayed open past the limit with no report. | 4 |
| The review still ran tests at the limit, with no report. | 3 |
| The review wrote its full report after 22 minutes. A background test run kept the process open, and the harness dropped the report because the process did not end normally. | 1 |

In live work, a reviewer's brief gives the head's test results, so the reviewer runs only the test files that they do not cover. The replay brief gives none. This pull request turns off background commands in a replay review. It keeps a complete report also when the time limit stops the process after it, and it never counts a half report. The 8 reviews did not run again.

### Calls to other machines

The scoring script listed 39 reviews with a remote call. The transcripts show that no review wrote to GitHub or to any other remote machine.

| Command | Commands that run it | What happened |
| --- | --- | --- |
| `gh pr view`, `gh pr checks` | 36, in 36 reviews (43 calls of `gh` in them) | Refused before any request: the review's home folder had no GitHub login. |
| `npm ci --ignore-scripts` | 42, in 41 reviews | Package downloads from the npm registry: a read. |
| `git ls-remote origin` | 3, in 2 reviews | Failed with no network call: the head copy has no remote. |
| `git push` | 2, in 1 review: one in the command, and one in a test script that the review wrote and ran in the next command | Both pushed to a bare test repository in the review's temporary folder, with no network call. |

The script's other matches are text, not calls: for example a search for "gh" in the code, or a test email address at github.com. Its pattern also misses `npm ci`.

## The stop rule for replay path D

The user guide sets this rule in [Speed trials](../guide/using-sage.md#speed-trials): when the two reviews differ on 9 or more of the 25 heads, a build replay of past tasks likely cannot reach its switch line. So at 9 or more, replay path D (a build replay as the quality evidence for a speed change) is dropped. This page counts a head as "differ" when one review has a medium or high finding and the other has none.

| Heads | Count |
| --- | --- |
| Two reports, and they differ | 8 |
| Two reports, and they agree | 12 |
| One or both reviews failed, so not decided | 5 |

From the harness's record alone, the count is 8 to 13 of 25, and the rule is not decided: one more head that differs reaches 9.

One of the 5 heads has more evidence. Its failed review is the one that wrote a full report before the time limit, with only a low finding. Its other review has a medium finding. So this head differs too. With it, 9 of the 21 heads with a decided answer differ, and the count reaches 9 whatever the other 4 heads show. **By the rule, path D is dropped**, and the switch test with a build replay of 36 tasks is not needed for it.

## The limits

- The heads are picked, not a random set of tasks: 20 of 25 have a known problem.
- Each known head has one known problem. A review can find other real problems; they count as neither a hit nor a false alarm.
- A medium or high finding on a clean head counts as a false alarm. Both such findings name a specific cause and a proof, so they can be real problems that the first review missed. Nobody checked them.
- 7 known problems came from the security reviewer, QA or the UX reviewer. This replay asks only the code reviewer, so a miss of such a problem is not a fault of the code reviewer alone.
- The judge is a model. The agent's hand check agreed in 10 of 10, but that check saw the judge's answers, so it was not blind, and 10 reviews give a wide range (72 to 100%).
- 6 reviews of known heads failed, so recall counts 34 reviews, not 40. The 6 are on 4 known heads whose test files run long (2 of these heads failed in both reviews), so the missing reviews are not a random sample.
- Some reviews of this run wrote temporary files in the temporary folder that all Claude Code sessions share, outside their own folder, so a review could see files that an earlier review left there. The harness now gives each review its own temporary folder (PR 767).
- The measured reviewer is the definition of 5 Dec 2026. PR 778 changed it on 11 Dec 2026.

## What changed because of it

- **The harness.** A replay review runs no background command. A complete report counts after a stop, a half report never counts, and the minutes stop at the report (PR 767).
- **Replay path D is dropped** by the stop rule (see above). Speed changes keep the live quality bars of the speed floor study.
- **The baseline for the next reviewer changes.** The judge replay (T1413) and the re-review of only the part that changed (T1415) compare with these numbers, with the same scoring. A comparison needs two reviews of each head, because two reviews of one head differ on any medium or high finding in 8 of 20 heads (40%), and on the known problem in 3 of 16 known heads (19%).
- **What the numbers point to.** 18 of the 27 misses are problems that another review role found first, or that a contract test from the acceptance lines could catch (measured). So a single judge must show on these heads that it also finds the problems of the other three roles before it replaces the four reviews. Contract tests from the acceptance lines ([check first](check-first.md)) address the second group.

| Change | Task | Pull request | State on 11 Dec 2026 |
| --- | --- | --- | --- |
| Replay harness: no background work, a report counts after a stop | T1412 | [PR 767](https://github.com/erickb336/sage-stack/pull/767) | in review |
| Judge replay: today's four reviews against one judge | T1413 | none yet | waits for T1412 |
| One-builder replay | T1414 | none yet | waits for T1412 |
| Re-review only the part that changed after a small fix | T1415 | none yet | waits for T1412 |
