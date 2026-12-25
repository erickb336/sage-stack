# The board

The board is a view of your projects' logbooks: what needs you, what moves, what was done, and the milestones. It has two views:

- **The board in the chat:** `show board` prints a short digest as text. It needs no server.
- **The board in the browser:** a local page on this Mac, at `http://127.0.0.1:43123/` (or the [port that you moved it to](#change-the-boards-port)). It reads the same logbooks.

The board reads, and writes only the few actions of a [paired browser](#act-from-the-board). To change a task, a priority or a kind, ask the chief. Every screenshot on this page shows sample data.

## Ask for the board

Put a board phrase at the start of your message ([Every phrase](sage-mode.md#every-phrase)): `show board`, `show board for all`, `show board for <project>`, `show board <task id>` or `show status`. Bold around the phrase works, and so does a question mark right after it. In Codex, the board in the browser starts after you approve one prompt ([The board in Codex](codex.md#the-board-in-codex)).

`show board` also starts the board server when it does not run, and the chief gives you its address.

## The chat board

The chat board answers one question: "Do I need to do something, and is the work moving?" Its first line is the board's big sentence, for example "Needs you · 1 of 2: sample-shop asks: send the receipt by email or by text message?". Then come four parts, always in this order:

1. **Needs you:** each open question, with its options and the chief's recommendation, and each problem.
2. **Moving now:** each task that an agent or the chief works on.
3. **Done since yesterday:** the tasks merged or concluded today or yesterday.
4. **Milestones:** each release that is not done, and each open milestone with its count of merged tasks and its next task.

Each part shows at most 6 tasks. The last line, **Ref:**, keeps the ids of the tasks, questions and pull requests above it, for the chief. `show board T197` gives one task in full: its steps, runs, findings, artifacts and latest decisions.

## The state words

Each task, step, milestone and agent shows one of six state words. Each word has a mark, so it reads without colour too.

| Word | Mark | It means |
| --- | --- | --- |
| not started | ○ | The task exists, and no agent works on it yet. |
| waiting | ⧗ | It cannot start before another task, or before you approve its milestone. |
| needs you | ? | It waits for your answer to a question, or for your merge. |
| in progress | ▶ | Agents or the chief work on it. On a row, `▶` shows only while an agent works on it. |
| done | ✓ | It merged, or it was a study that ended. |
| stopped | ■ | Its work stopped for good. |

Two more marks:

- `!` is a problem: failed, blocked, Look at it or Stopped without a report. The problem shows after the word, for example "in progress · Look at it".
- `◌` is a state that the board does not know. It reads "unknown".

Two marks are not states:

- `⊘` is a wait that is never met: the task that it waits for stopped, so this task cannot start.
- 🔴 marks the chat board's Needs you part when something waits for you.

## The board in the browser

<img alt="All projects, the first screen of the board, with SAMPLE DATA: the What is this? line, one big sentence with the oldest question and its choices, the Then line, and a table with one row for each project: Projects, Moves now, Needs you and Done in 7 days." src="../assets/board-light.png#gh-light-mode-only" width="100%">
<img alt="All projects, the first screen of the board, with SAMPLE DATA: the What is this? line, one big sentence with the oldest question and its choices, the Then line, and a table with one row for each project: Projects, Moves now, Needs you and Done in 7 days." src="../assets/board-dark.png#gh-dark-mode-only" width="100%">

The board opens on **All projects**. It answers four questions with no click: which projects there are, what moves, what needs you, and what was done.

- **The big sentence** says the most important thing now: the oldest question with its choices, a problem, "All is well" while agents work, or "All is quiet". The chat board's first line uses the same rules.
- **The project table** has one row for each project: Projects (with each chief and its state), Moves now, Needs you and Done in 7 days. A click on a row opens the project.
- **Five levels:** All projects, a project, a milestone, a task and an agent's run. Each level has the same layout, and the breadcrumb at the top takes you up.
- **Keys:** press `?` for the list. `j` and `k` select a row, Enter opens it, `u` goes up, and `1`, `2` and `3` answer the selected question in a paired browser.
- **A phone:** the board works down to 390 px wide, with a bar at the bottom. It is for this Mac only: it has no remote access.

## The pages under More

<img alt="The Overview of the board, under More, with SAMPLE DATA: the chief chips under the top bar, Needs you with two questions and the recommended answer of each, the Sessions card, and the Milestones card by priority." src="../assets/board-overview.png" width="100%">

Each page under More shows one project. Pick the project with its name at the start of the top bar.

- **The Overview:** the agents against the limit (for example "Agents 8 of 40"), one chip for each chief with its autopilot state, the sessions, Needs you, the milestones, and what changed since you looked.
- **Sessions:** each chief is live, quiet (no action for 30 min), stopped or ended. A free session takes one task at a time, and its row then says "picked up 1 task at 15:59". The changes since you looked list each pick-up, for example "22 Dec, 15:59 · Claude · C3 picked up 1 task: 1 from Claude · C1 · no run lost".
- **Tasks:** every task, grouped by milestone, priority, chief or state. "may conflict" shows when another chief's open branch changes the same file.
- **Agents:** every agent of the project that runs now, by chief and lead, the queued runs, and a timeline.
- **Pull requests:** the tasks with a PR, grouped by the next action, with their clean cycles, CI and open findings. **Graph** draws which task waits for which.
- **Stats:** numbers and charts for all projects or one: PRs merged, open tasks, agent time, tokens, repair rounds and disk use.

<img alt="The Tasks page of the board, with SAMPLE DATA: the Group by switch, then the tasks of each milestone, one row for each task with its priority, title, kind, state word, chief and step." src="../assets/board-tasks.png" width="100%">

<img alt="The task page of T3, with SAMPLE DATA: the title, the state word and the facts line, the steps, the agents at work now, then the About tab with two may-conflict warnings, the milestone and its progress." src="../assets/board-task.png" width="100%">

<img alt="The Agents page of the board, with SAMPLE DATA: a box for each chief, each running lead as a card with its helpers, and the queued runs." src="../assets/board-agents.png" width="100%">

An agent's row shows its state and, when it needs a look, a flag:

| Shown | When |
| --- | --- |
| ▶ in progress | The logbook says that the run runs. |
| ⧗ waiting | A lead has at least one helper that still runs. |
| ! in progress · Stopped without a report | The agent's process ended, or its chief's session stopped, and no report came. The chief must end the run. |
| ! in progress · Look at it | A Claude agent was quiet for 15 min past the usual length of its step, or the run has no news for a day. |
| ▶ in progress · Codex: activity unknown | A Codex run: Codex sends no activity notes yet, so the board cannot tell a quiet agent from a working one. |

<img alt="The Pull requests page of the board, with SAMPLE DATA: the List and Graph switch, then the groups In review, Repairing and Ready to merge, each PR with its clean cycles, CI and findings." src="../assets/board-prs.png" width="100%">

<img alt="The Graph of the Pull requests page, with SAMPLE DATA: each PR or task as a box with its state, its chief and its clean cycles, an arrow to each task that waits for it, and a dashed link between two PRs that may conflict." src="../assets/board-pr-graph.png" width="100%">

## Act from the board

<img alt="The question view of G4, with SAMPLE DATA: the question, its chief and task, then each answer as a card with its next step and its cost, the chief's pick first." src="../assets/board-question.png" width="100%">

**Pair a browser once.** Send `show board` in a chief's chat, and click the link in its reply: one click opens the board and pairs the browser, within 10 minutes. With no chat open, the pairing card gives a command, `node <board folder>/cli.mjs board --pair`: run it in Terminal, then type its code on the board.

With a paired browser, you can:

| Action | What it writes |
| --- | --- |
| Answer a question: pick a choice, or open the question with its full text and material, then Send | `gate answer --via board`. The chief that owns the question applies it at its next step. |
| Undo a board answer, until the chief picks it up | `gate undo` |
| Rename a chief | `chief name` |
| Archive or restore the project | `config archived=yes` or `no` ([Archive a project](#archive-a-project)) |
| Stop the board | Nothing in a logbook. To open it again, send `show board`. |

The first answer wins. When you answered in a chat or on a card first, the board shows where and when, and a later board answer is not recorded. The board never merges: a merge that waits for you says "merge it in the chief's chat".

The question view and the reader show what the agents made: briefs, reports, Markdown pages and designs. They run no script of their own, and a design prototype runs in a sandbox that cannot act for the board.

<img alt="The reader with a question of the sample data, with SAMPLE DATA: Where, Approve and Choice, each under its short label, then the answers." src="../assets/board-reader.png" width="100%">

<img alt="The design of task T10 in the reader, with SAMPLE DATA: the versions v1 and v2, the Today and Compare two switch, and version v2 with its notes, its prototype link and two screens." src="../assets/board-design.png" width="100%">

<img alt="The question view at the width of a phone, 390 pixels, with SAMPLE DATA: the menu moves above the page, and the answers stack in one column." src="../assets/board-narrow.png" width="40%">

<img alt="All projects at the width of a phone, 390 pixels, with SAMPLE DATA: the What is this? line, the big sentence with its choices in one column, the project table with each row stacked, and the phone bar at the bottom." src="../assets/board-phone.png" width="40%">

## Archive a project

Archive puts a project away when you stop work on it. Choose Archive on the project's row in the picker, or "Archive project" at the foot of its Overview, or ask the chief in the project's chat.

- The board asks first, and warns when agents run, pull requests are open or a question waits. A running agent finishes its run; an open pull request stays open.
- An archived project keeps its whole logbook, takes no new task and merges nothing.
- For 10 seconds, the note has Undo. After that, choose Restore in the project's banner or in the picker's Archived list.

## A shared project on the board

A project with a [shared logbook](shared-logbooks.md) shows as one project, from Claude and from Codex. Each task shows the chief that works on it, for example `Claude · C1`. Any free session takes a free task itself ([One list of work](shared-logbooks.md#one-list-of-work)).

A task that the move took to the shared logbook shows its old number, for example `was Claude T640`. A finished task that stayed in its old logbook shows `Old · Claude · read-only`, and asks you nothing.

## The pages of a task

Agents save each task's pages (research, designs, the pages of the chief's messages) in the task's pages folder. The board shows them, read-only, at `http://127.0.0.1:<port>/pages/<logbook>/<task>/`. The task page's Artifacts tab lists them, and a Markdown page opens in the reader.

Each page opens in a sandbox: it cannot read the board or your files. A page may link to sites outside this Mac: when you click such a link, your browser opens that site, and the site gets everything in the link's address. The [board service guide](../../packages/sage-board/README.md) gives the full safety rules.

## The board server

The board server reads your logbooks, on this Mac only: it refuses every request that is not from the Mac itself. It does not ask GitHub, and it does not decide whether a pull request may merge.

- **A link in the chief's message** is checked before you see it. When the board does not answer, the hook starts it once, and the chief fixes a link that still does not open.
- **After an update** of sage or a change of the board's config, the board line says that a restart is needed: run the `board --stop` command that it gives, then ask for the board again.
- **To stop the board,** use "Stop the board" in its side bar, or run `board --stop`. It stops within a few seconds, also while it reads, and it still saves an answer that you sent just before. The chiefs and their agents keep working.

### Change the board's port

The board uses port 43123. When another program on the Mac uses that port, `show board` says so and gives the command that moves the board. Run it in Terminal, or ask the chief:

```sh
node <board folder>/cli.mjs board --port 43124
```

Use the board folder that the message names, and any free port from 1024 to 65535. The command checks the port, stops the board, writes the new port in the board config and starts the board there. The login service, if you set it up, reads the new port at its next start.

The [board service guide](../../packages/sage-board/README.md) gives the server's setup by hand and the login service.
