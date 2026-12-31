# Unused guides: which of sage's texts does no agent open?

sage is a team of AI agents that build, review and test code changes. It ships many texts for them: principles, skills, playbooks and guides. This page is about one count of who reads them.

Main point: **22 of the 117 texts were hardly ever opened, so sage now ships 95.** No start text got shorter, and each rule that waits for the owner's yes stays. One chief reads less: the Codex chief no longer reads an index of principles (2,450 bytes, measured) when it enters sage mode. The study also found an open question about first versions, in part 2.

| | |
| --- | --- |
| **Study** | Task T1633 counted the use. Task T1658 made the change. |
| **Data** | Part 1: the agents and main sessions of all projects on one Mac, 26 Nov to 26 Dec 2026. Part 2: small tasks of sage-stack and of a second, private project |
| **Date** | 26 Dec 2026 |
| **Status** | Part 1: the owner approved the list. Part 2: open, and T1657 will test it. |

Each number is **measured**, an **estimate** or a **goal** (see [the index](README.md#how-to-read-the-numbers)).

## Part 1: the use of the guides

Words used here: the **chief** is the session that leads the agents, and the **builder** is the agent that writes the code. A **principle** is a short rule. A **playbook** gives the chief the steps for one kind of work.

### The method

- A script read tool names, file paths, skill names and agent types. It read no chat text.
- It covered 8,012 Claude agents and 33 Claude main sessions, and 1,138 Codex agents and 24 Codex main sessions (measured). 14 of the Claude main sessions opened a text of sage, and 6 of the Codex ones opened a playbook.
- A search by name in 8,818 reports and 9,092 briefs (measured) looked for a sign that a text had an effect.
- A second agent counted 11 of the texts again. Its Claude counts matched, after it took out the reads of the check itself and one batch of a designer.

### The result

All counts are measured. "Opened" counts each agent or chief once for each text.

| Texts | Who opened them in 30 days | What happened |
| --- | --- | --- |
| **13 principles** that no agent starts with | Claude: nobody. Codex: at most 1 agent and 4 chiefs for each one. Until 18 December, many Claude agents still got some of them in their start text: "migrate callers" in 2,108 starts, for example (measured). | 9 are gone. 4 became 3 sentences in the builder's text, because past problems fit them. |
| **5 playbooks:** feature, architecture, refactor, undecided case, new rule | Claude: 1 chief opened one of them (feature), and 2 agents did. Codex: 3 to 5 chiefs opened each one, and 3 agents opened one. | Each became a line or a sentence in the chief's own text. |
| **Guide to hidden characters** | 1 Claude agent | Gone. The code removes these characters by itself. |
| **Codex's index of principles** | 5 Codex agents and 5 Codex chiefs | Gone. Half of its links (13 of 26) led to principles that go away. |
| **Guides for several sessions and for a moved head** | Claude: 6 and 5 agents or chiefs. Codex: 1 chief opened the first one. | Each moved, word for word, into a guide for the same rare moment. |

The size of all the texts, measured before and after the change:

| | Before | After |
| --- | --- | --- |
| Texts | 117 | 95 |
| Bytes | 634,586 | 602,529 (5% less) |
| The builder's start text | | 300 bytes more |
| The Claude chief's start text | | 65 bytes more |
| The Codex chief's start text | | 236 bytes more |
| The start texts of the other 10 roles | | no change |

So the gain is a simpler sage, not a lower cost.

### What stays, although few open it

- **Rare, but costly to lose:** the guide that repairs a damaged logbook, the lock of the main branch, and the access to a cloud.
- **"Attack the premise":** no agent starts with it, but 11 decisions of chiefs changed the plan by its idea (measured). The tool only named it. Now its message also gives the path.

### How we will know that it was right

The Codex chiefs did open the five playbooks, so that part is less sure. The test: watch the first 10 Codex tasks that add, remove or rename a part. The removal passes when, in 9 of 10, the chief asks before the owner loses something that they would notice (goal). If not, that playbook comes back.

The 13 principles need no test, because no agent started with them any more.

## Part 2: an open question about first versions

This is **an observation, not a trial.** The first reviews and QA of a small task look at its first version. The count is the share of small tasks where they found a medium or high problem.

| Start texts of the agents | Model of the builder | Small tasks | With a medium or high problem |
| --- | --- | --- | --- |
| Long, 26 Nov to 10 Dec | Opus 5.5 | 135 | 30% |
| Long, from 11 Dec | Opus 5.5 | 77 | 43% |
| Short, from 18 Dec | Opus 5.5 | 27 | 41% |
| Short, from 18 Dec | Opus 5.6 | 64 | 66% |

The numbers are measured. The start texts got shorter on 18 December: the builder's, for example, went from 10 principles to 3. On 22 December, the builders and the reviewers moved from Opus 5.5 to Opus 5.6.

The best comparison takes only the tasks where the builder, the code reviewer, the security reviewer and QA had exactly the same start texts:

| Model | Small tasks | With a medium or high problem |
| --- | --- | --- |
| Opus 5.5 | 23 | 35% |
| Opus 5.6 | 21 | 71% |

Both rows are measured. Chance alone gives such a gap about 2 times in 100 (estimate, by a test of the two shares).

**Nobody knows yet who changed.** The builder can make more mistakes, or the reviewer can be stricter. Both changed model on the same day.

**T1657 will test it:** both models review the same 25 old versions. The versions do not change, so a difference comes from the reviewer.

| Opus 5.6 against Opus 5.5, in versions with a medium or high problem | What it means |
| --- | --- |
| 5 or more versions more | The reviewer got stricter. |
| At most 1 more, or fewer | The reviewer is probably not the cause. Look at the builder. |
| 2 to 4 more | Not clear. Review each version once more. |

If the reviewer explains the whole rise, this test shows it about 8 times in 10. If nothing changed, it says "stricter" about 1 time in 12 (both estimates, from a simulation).

## What the study does not show

- **"No sign of effect" is not "no effect".** Agents seldom name a principle.
- **The three new sentences may not help.** No cheap test of their effect exists.
- **The shorter start texts are not cleared.** On the same model the share did not rise (43%, then 41%), but the groups are small. A harm of up to about 19 points is not excluded (estimate).
- **Some reads are not counted:** other people who run sage, a second account's own records, and a read through a path that a variable hides.
- **A rare text can have 1 or 2 reads too many,** because studies like this one opened the texts from 24 to 26 December.
- **Part 2 is about small tasks only,** and other changes to sage came in the same weeks.
