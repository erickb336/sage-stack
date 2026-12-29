# Eval results

This folder publishes what sage measured about itself: one page for each finished study, with its numbers, its limits and what changed because of it. Main point: each change to how sage works starts from a measured cost, and each page says which numbers are measured and which are estimates.

Each study read sage's own logbook (its record of tasks, runs, findings and verdicts) and GitHub, with read-only scripts. An evidence review checked each study before the owner decided. Every new eval, rerun or grading adds or updates a page here: the state tool refuses to conclude an eval task until a pull request that changes its page is open or merged (see [How sage works](../guide/how-it-works.md#routes)).

## The studies

| Study | Question | Main result | Date | Status (11 Dec 2026, or the row's own date) |
| --- | --- | --- | --- | --- |
| [Baseline](baseline.md) (T1402, T1409) | What does a merged pull request cost today? | 246 merged in 30 days; half needed no repair round; reviews use 43% of weighted tokens. 11 of 18 recorded CI failures came from the pull request's own change; the new pre-push command catches 8 of those 11. | 11 Dec 2026 | Concluded. Its first change is merged; its first eval is in review. |
| [Debloat](debloat.md) (T1403) | Which work does sage do twice? | Reviews and QA use 42.7% of weighted tokens, re-checks 6.6%. A first batch of three cuts should save 8 to 14% of agent spend (estimate). | 11 Dec 2026 | Concluded. Its first batch of cuts is in review. |
| [Reviewer judges](reviewer-judges.md) (T1404) | When a reviewer blocks, is it right, and is it worth it? | Blocking findings are usually real, but 84 to 94% of findings are low and 7 to 13% of review runs lead to a blocking fix. | 11 Dec 2026 | Concluded. Its replay test waits for the reviewer replay. |
| [Speed floor](speed-floor.md) (T1425) | Where do the minutes of a small pull request go? | A median of 53 minutes from first run to merge: build 22, CI wait 6, review 7.6. A speed change stays only when each quality bar holds within its measured noise. | 11 Dec 2026 | Concluded. The quality rule is chosen; the first speed trial has not started. |
| [Reviewer replay](reviewer-replay.md) (T1412) | How well does today's code reviewer find known problems, and how stable is it? | On 20 heads with a known problem, 7 of 34 reviews named it at medium or high (21%). Two reviews of one head differ on any medium or high finding in 8 of the 20 heads with two reports (16 known heads, 4 clean heads). A review costs a median of 169,000 weighted tokens and 6.1 minutes. Replay path D is dropped. | 11 Dec 2026 | Scored. Its harness fix is in review; T1413 to T1415 start from it. |
| [Check first](check-first.md) (T1426) | Which review catches could a check make? | About 31% of real catches look checkable; 69% need judgment. A full check-first route saves about 3.3% of review tokens (estimate). | 11 Dec 2026 | Concluded. Its CI gate and its first lint are merged. |
| [Throughput](throughput.md) (T1567, T1575, T1582) | What limits the useful merges of a week? | 63 useful merges a week, in sage-stack and a second, private project. Agents spend 56% of their time only on a wait for tests, and in 39% of the hours no helper agent works. No single change reaches the goal of 100. | 22 Dec 2026 | 22 Dec 2026: concluded. A rule against late repairs of rare problems is in force until 5 Jan 2027. The code reviewer now reads a test result that exists. One more change is planned. The test of a finder-only repair check said no: today's rule stays. |
| [Tests on GitHub](tests-on-github.md) (T1583) | Do builds get shorter when GitHub runs the long tests, not the Mac? | Expected, not measured: a typical build or repair in sage-stack gets about 4 to 10 minutes shorter, for $0, and more GitHub runs fail. | 22 Dec 2026 | 22 Dec 2026: in force. The failed runs are counted again on 30 Dec. |
| [Log commands](log-commands.md) (T1610) | Do small log commands help an agent more than ready queries? | No difference by the rule set before the runs: the right cause in 6 of 6 runs each way, a median of 1.3 minutes with ready queries and 1.2 with small commands, and 24.6 and 25.2 kB of text read (measured, on made-up data). sage adds no command by default. | 24 Dec 2026 | 24 Dec 2026: concluded. The ready queries stay. |
| [Starred repositories](starred-repos.md) (T1650, T1653, T1654) | What can sage take from the public projects that its owner starred? | Five small changes approved. Two tests: no rule to cut a task after three repairs, and no full test on past tasks. The saving of the first two changes is a replay at list prices (estimate), not proven live. | 26 Dec 2026 | 26 Dec 2026: three changes merged, their pass lines not read yet; one done; the change to the reviewers' judgments is in work. |
| [Unused guides](unused-guides.md) (T1633, T1658) | Which of sage's texts does no agent open? | 22 of 117 texts were hardly ever opened (measured), so sage ships 95. No start text got shorter, but the Codex chief no longer reads a 2,450-byte index of principles when it enters sage mode (measured). An open question: first reviews of small tasks find a medium or high problem in 71% of 21 tasks on Opus 5.6, after 35% of 23 on Opus 5.5, with the same start texts (measured; an observation, not a trial). | 26 Dec 2026 | 26 Dec 2026: the list is approved. T1657 will test if the builder or the reviewer changed. |
| [One builder](one-builder.md) (T1617) | Can one agent build a small task and also lead its checks? | One builder met 5 of 6 pass lines, with 6 agents for a typical small task against 8, but failed the quality line: a second look found a real problem in 7 of 12 results, and 3 were allowed. This does not show which way is better. A clearer rule for "medium" then failed its test on the 12 old versions: 3 of 7 known problems named at medium or high (5 needed), and 6 others above low (4 allowed) (measured). | 25 to 28 Dec 2026 | 28 Dec 2026: concluded. The usual way stays, and step 2 does not start. |
| [Repeated leads](repeated-leads.md) (T1632) | Why did some tasks need a second lead agent? | 57 of 163 tasks had 149 extra leads (measured), and most of them did useful work: work done twice is about 1.5% to 4% of all tokens since 22 December (estimate). 45 of 81 tasks (56%) needed a second lead before that day, and 12 of 82 (15%) since (measured). The cause of the fall is not proven. | 11 to 28 Dec 2026 | 28 Dec 2026: no new rule. A new count in about two weeks. A limit of five repair rounds is looked at after 5 Jan 2027. |

## How to read the numbers

Each number on these pages has one of these kinds:

| Kind | Meaning |
| --- | --- |
| **measured** | Counted from the logbook or GitHub by a script that reruns to the same output. The studies call this "real". |
| **estimate** | Calculated from measured numbers, with its basis on the page. |
| **goal** | A target with no measured basis yet. |

- **Weighted tokens** are sage's cost index: each agent's input, cache and output tokens, with a weight for each kind. Only Claude runs have them; Codex runs keep another count, so every token share counts Claude runs only.
- **Elapsed time** is wall-clock time from the first run to the merge, with its waits. **Agent time** is the time of agent runs.
- A **real catch** is a medium or high finding that was fixed.
- Task numbers (such as T1402) and pull request numbers link each result to the work that it started.

## What these pages leave out

The pages give small summary tables, not the raw records of the logbook. The studies' scripts and their full data stay on the owner's computer, because they hold local paths and run records.
