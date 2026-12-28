# One builder: can one agent build a small task and lead its checks?

sage is a team of AI agents that build, review and test code changes. We tried fewer agents for a small change: one **builder** built it and also led its checks.

**Main point: the trial failed for quality, and the new checking rule that we tested next failed too. sage keeps the usual way, where a lead agent starts separate builders and checkers.**

- **The trial** met 5 of its 6 pass lines. It failed the quality line: a second look found a real problem in 7 of 12 results, and 3 were allowed (measured).
- **The rule test** missed both of its lines. It rated 3 of 7 known problems medium or high (at least 5 needed), and 6 other problems (at most 4 allowed).

The trial cannot say which way gives better results.

| | |
| --- | --- |
| **Study** | Task T1617 |
| **Data** | 12 small tasks of sage itself, with no risk flag, in Claude Code. For the comparison: 65 and 37 tasks built the usual way, and a new code review of 5 of them |
| **Date** | 25 to 28 Dec 2026. The trial's records were read as they were on 28 Dec, 02:10 UTC |
| **Status** | Concluded on 28 Dec 2026. The usual way stays. |

Each number is **measured**, an **estimate** or a **goal** (see [the index](README.md#how-to-read-the-numbers)).

## What was compared

- **The usual way:** a lead agent starts one or more builders. After each version, a code reviewer and a QA agent check it. A repair gets a new builder.
- **One builder:** it builds the change itself, starts the same checkers, and repairs what they find.

After each merge, a new code reviewer and a new QA agent looked at the merged change. They did not know how it was built. A **real problem** is one that they rated medium or high and that the leading session accepted.

## The lines and the result

All results are measured.

| Line, set before the trial | Result | Met? |
| --- | --- | --- |
| Typical agents that lead or build: 2 or fewer (usual: 3) | 1 | Yes |
| At most 6 of 12 tasks above 7 million weighted tokens | 1, or 2 at most with the missing counts | Yes |
| At most 16 repairs in all | 15 | Yes, just |
| At most 6 of 12 tasks above 3 hours | 1 | Yes |
| The second look finds a real problem in at most 3 of 12 | **7** | **No** |
| One restart on purpose: no work lost, no question asked twice | Nothing lost | Yes |

## Beside the usual way

The usual tasks are small, have no risk flag and ran on the same model, from 22 December. All are measured, but one token number.

| | One builder, 12 tasks | Usual way, 37 tasks |
| --- | --- | --- |
| Typical agents, all roles | 6 | 8 |
| Average repairs | 1.25 | 0.92 |
| Typical hours, first agent to merge | 1.8 | 1.8 |
| Typical weighted tokens | 2.9 million counted, about 3.4 with the missing counts (estimate) | 4.1 million, only the 32 tasks with a full count |

- **A token saving is not shown.** Chance gives a result as good in 29% of draws (estimate). The 12 usual tasks of the same days used about the same: 3.0 million.
- **More repairs** are possible, not shown: chance gives 15 or more in 13% of draws (estimate).
- **The group matters.** 5 of the 37 are repairs that the second looks asked for. Without them, the usual way has 10 agents, 1.0 repairs, 1.7 hours and 5.4 million tokens. Chance then gives the trial's tokens in 18% of draws and its repairs in 21%.

## The second look at both ways

| | Tasks with a real problem | 95% limits (estimate) |
| --- | --- | --- |
| One builder, code review and QA | 7 of 12 | 28% to 85% |
| One builder, code review only | 6 of 12 | 21% to 79% |
| Usual way, code review only | 2 of 5 | 5% to 85% |

If both ways were the same, chance would give a gap like 6 of 12 against 2 of 5 in 56% of cases (estimate). Five tasks are too few to compare.

## Why did it find so much?

| Possible cause | What speaks for it | What speaks against it |
| --- | --- | --- |
| **The checkers rate too low** | In 3 of the 7 tasks, the task's own checkers had reported the problem as low, and in 2 more a part of it. One of the two usual tasks shows the same | In 4 of the 7, a problem was not reported at all. Read from the reports |
| **The second look had a clearer rule** | All 23 of its kept instructions have a rule for medium that was written for that change. The own checks had only general rules for what blocks a merge. Its QA also used a stronger model | In 2 tasks, a second-look QA with the clear rule rated the same problem low |
| **A trial rule for late repairs** | From the second repair round on, sage rates rare problems with an easy way back low, until 5 January. The mark of that rule stands on three of the seven, once a round too early | Four of the seven had no such round |
| **The present model** | First checks find more problems on it: 71% of small tasks, after 35% (see [Unused guides](unused-guides.md)) | Nobody knows yet if the builder or the reviewer changed |
| **The way of building** | More repairs, and more failed GitHub checks: 3 of 12 tasks against 2 of 37 | The first checks found a medium or high problem in 8 of 12 first versions, and in 23 of 37 of the usual way: 67% and 62% |
| **Harder tasks** | One task had an unclear rule in its instructions | The seven are not larger: typically 92 changed lines, against 100 |

No cause is proven. With a correct rating of each problem that the checkers reported, 4 of 12 results would still have a real problem.

Four of the seven were partly or fully in sage before the change. Without the one that is fully older, the count is 6 of 12, and the line still fails.

## The rule test

This was step 1 of a next test, on 28 December 2026. It tried one clear rule for "medium" in place of the general rule for what blocks a merge. In short, a finding is medium in two cases:

- It breaks a safety boundary: data, a secret or a setting can be lost, changed or exposed, or a change can merge without its checks.
- In a case that really happens, a person or an agent gets a false or missing result, takes a wrong action or cannot go on.

12 strong checkers (general agents on Opus 5.6) each got one of the 12 versions, as it was before its merge. Each read the code and used the change, with the reviewer's work and the rule in its brief, and no commit list, project notes or memory.

| Pass line, set before the test; both had to hold | Result (measured) | Met? |
| --- | --- | --- |
| Known problems named at medium or high: at least 5 of 7 | **3** of 7 (5 of 7 at any severity) | **No** |
| Other problems above low, in all 12 versions: at most 4 | **6** | **No** |

- **The 4 misses:** 2 problems were found and rated low, and 2 were not found.
- **All 6 others look real,** so they were not false alarms. Their versions had passed their own checks. For 3 of the 6, the second look had found no real problem in the version, but it had seen one of them and rated it low. For the other 3, it had found other real problems there. The reader of the count ran 1 of the 6 and read the code or texts for 5. Tasks T1673 and T1675 record the repairs, not yet in sage on 28 December 2026.
- **Four earlier looks did not count:** their agent type could only read. The version that one of them had finished got a fresh checker.

**Step 2,** 8 new tasks with one builder, does not start. That was decided for a miss before the test.

## What it cost

The 12 tasks took 47.6 million weighted tokens, the second looks 12.9 million, and the 7 repair tasks 17.8 million (measured; 14 runs have no count). The leading session's own tokens are not in these numbers.

The rule test took 2.5 million tokens, the sum of what its agents reported, and 60 minutes on the clock, up to 4 at once (measured). These may not be weighted tokens, so do not compare them with the numbers above.

## What the study does not show

- **If one builder is as good as the usual way.** The groups are too small, the usual way had no second QA, and a real difference can hide.
- **Other work.** No large task, no task with a risk flag, no other project and no Codex run was in the trial.
- **The cause.** The rule test changed the rule and used a stronger checker together, so it cannot tell their effects apart.
- **The test's counts** come from one look at each version, by one model. Another look can give other numbers.
