# Starred repositories: what did sage take from them, and what did it drop?

sage is a team of AI agents that build, review and test code changes. The owner of sage starred some public projects on GitHub. This page is about one study of them: which ideas can make sage cheaper, faster or simpler.

Main point: **sage approved five small changes and after two tests it dropped the two bigger ideas.** Three changes are merged, one is done, and one is in work (26 Dec 2026). No saving is proven in live use yet. The study found no measured way to raise quality.

| | |
| --- | --- |
| **Study** | Task T1650 read 12 public repositories and sage's own records. Tasks T1653 and T1654 ran two tests. |
| **Data** | Past tasks and agent runs of sage, and the public pages and code of the 12 projects |
| **Date** | 26 Dec 2026 |
| **Status** | Changes 1 to 3 are merged, 5 is done and 4 is open. The two tests are finished. |

Each number is **measured**, an **estimate** or a **goal** (see [the index](README.md#how-to-read-the-numbers)). A pass line is the goal that was set before the start.

## The five changes

Words used here: the **lead** is the agent that runs one task, and the **builder** writes its code. **QA** and the **UX reviewer** try the result as a user. A **standing order** is a short rule that agents read when they start.

| Change and source of the idea | Expected or measured effect | Pass line (goal) | State, 26 Dec 2026 |
| --- | --- | --- | --- |
| **1. The lead and the builder keep their cached context for 1 hour, not 5 minutes.** From a loss that [firstmate](https://github.com/kunchenguid/firstmate/issues/3336) reports: an idle agent pays for its whole context again. | 10.7% and 13.2% lower agent cost in two weeks (estimate) | A run uses the 1-hour cache. After a week, pauses of 5 to 60 minutes lose less than 3% of the cost (19.7% before, measured). The new runs, priced with 5 minutes, show 5% or more saved. | Merged, [PR 899](https://github.com/erickb336/sage-stack/pull/899). Not read yet. |
| **2. QA and the UX reviewer start with only the tools that they use.** [oh-my-hermes](https://github.com/rlaope/oh-my-hermes/blob/8a877e39b4883e7232db2ac773ef371726d2f8d0/benchmarks/live-model-tools/v1/README.md?plain=1#L3762) counts the start text of a model call by its source. | About 2% lower agent cost (estimate, before the app's browser stayed on the list). The two roles lose the mail, desktop and other connector tools. | The first call is 25,000 tokens smaller. Both reports arrive, a tap in the iPhone simulator and a web screen work, and the next 10 QA runs miss no tool. | Merged, PR 899. Not read yet. |
| **3. Each long test file is spread over all 10 test jobs.** [exact](https://github.com/expo/exact/blob/4fbbb3275957329a6dbd0843003ce356d38cfffa/TESTING.md) notes that a test program takes at least as long as its slowest test. | The slowest job took 546 s before (measured). A model gave about 260 to 390 s after (estimate). | A median of 486 s or less for the slowest job over 10 runs | Merged, [PR 898](https://github.com/erickb336/sage-stack/pull/898). Not read yet: one run gave 332 s (measured), which proves nothing. |
| **4. Reviewers stop writing a judgment for each changed paragraph of an agent's instructions.** The normal reviews stay. From sage's own records. | About 715 lines of code and 1,458 of tests go (measured before the build). In 91 tasks, no case was found where the judgment caught a problem (measured, by a reading of the records). | None is possible, so the owner decided on the records. | In work (T1652), [PR 900](https://github.com/erickb336/sage-stack/pull/900) is open. |
| **5. Old standing orders go.** [Orca](https://github.com/stablyai/orca/pull/71996) cut about 68% of its fixed start text. In Orca's own test, Claude then passed 72 of 75 scenarios, after 64. | Less than 1% lower cost (estimate) | In the next 20 runs, no fault that a retired order would stop | Done: 4 orders are retired, and 5 more go only to the chief, the session that leads the agents. |

**The saving of PR 899 is a replay, not a live result.** The study priced past runs again, at list prices. Nobody knows if a plan's weekly allowance follows list prices. The live proof waits for the owner's next sage update.

## The two tests

A **repair round** is one repair of what the reviews found, followed by new reviews.

| Test | Result | Decision |
| --- | --- | --- |
| **Cut after three repairs** (T1653): take the failing part out, and merge the rest. The idea is near to a rule of [exact](https://github.com/expo/exact/blob/4fbbb3275957329a6dbd0843003ce356d38cfffa/llp/1177.010-how-a-piece-is-written.principle.md): after three failed tries, make the piece or its test setup simpler. | A replay of past tasks. The formal pass line is **"cannot tell"**: it needs two readers, and the second read only 8 of the 28 tasks (they agreed on 7). | No rule |
| **Past tasks as tests** (T1654): run a changed sage on old tasks, and let their tests judge. From [oh-my-hermes](https://github.com/rlaope/oh-my-hermes/blob/8a877e39b4883e7232db2ac773ef371726d2f8d0/benchmarks/product-ab/v1/README.md). | **Passed, 10 of 10** (7 needed): the tests of each task fail before its change and pass after it. But only 2 of the 10 are fair to another correct solution, 3 partly, and 5 are not. | No full test |

## What was dropped, and why

| Dropped | Why |
| --- | --- |
| **The rule to cut after three repairs** | The first reader judged that 13 of 26 tasks with 3 or more repair rounds could merge a part. After round 3, those 13 spent 12.0% of all weighted tokens of the study, sage's cost index (measured). But spent is not saved. |
| | The net saving is 5.6% in the best case and 3.0% without the largest task. A fair careful case is about 2.2 to 3.5%, and the strictest is 0.1% (all estimates). |
| | By one reader's count, 15 late faults were in the part that would merge, on 6 tasks. A second agent checked 8 in the code: at least 5 are worse than the main branch. |
| **The full test on past tasks** | 60 builds cost 87 to 120 million weighted tokens (estimate). They would show a 30-point drop in the pass rate in only 56 to 70% of cases, and a 20-point drop in 26 to 37% (estimates). |
| | Of 90 tasks, the tests of 54 want words that the brief (the builder's instructions) does not give (measured by a word search and a reading). About 24 can be fair (estimate, rough: 11 to 32). |
| **A first step: run the old tests on first versions** | It mostly repeats what sage's records say already: 32 of 90 tasks needed a repair (measured). |
| **A new rule about words in tests** | The words are part of the product: agents and the owner read them. The tests are not bad for sage; they cannot judge a second build. Replaced words cost only 67 old test lines in 90 changes (measured). |

The study also looked at three parts of sage that cost tokens, and kept them:

- **The proof check before a repair:** 0.9% of the tokens, and it dropped 2 of 446 findings since November (measured).
- **The second full review of a small task with a risk flag** (work on sign-ins, money, data and the like): 1.8% of the tokens. It found something on 0 of 17 tasks from 13 to 26 December (measured).
- **The independent reviews and QA:** they find nothing that matters in 82% of runs in the same weeks (measured). Nobody can say before a run which run will find something.

## What the study does not show

- **No saving is proven live.** The pass lines of changes 1, 2, 3 and 5 are not read yet.
- **No better quality.** The changes are about waste.
- **Not that the other projects' claims are true.** sage's study read their pages and code, and a second agent checked only a few claims. Orca's numbers are Orca's own test.
- **Not what a cut of a task really does.** Nobody built a cut version. Since 22 December, a late-round rule limits repair rounds for rare problems, so 12.0% probably overstates what a cut can still save.
- **Not how often a new build passes.** Test 2 ran no new build.

One more idea has no result yet. It continues the same lead after a short stop, in place of a new one, as [Orca](https://github.com/stablyai/orca/pull/72576) does with its follow-ups. The plan was to test it inside a trial of sage's builder. [That trial](one-builder.md) ended on 28 December 2026 without a test of the idea. The pass line for the idea: 30% fewer tokens after the stop (goal), no more findings and no new code in sage's hooks.
