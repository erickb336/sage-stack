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

The chat uses six state words for a task, a step, a milestone and an agent. Each word has a mark, so it reads without colour too. The board in the browser shows the step of a task, for example Build, and says the rest in a few words.

| Word | Mark | It means |
| --- | --- | --- |
| not started | ○ | The task exists, and no agent works on it yet. |
| waiting | ⧗ | It cannot start or merge before another task, or it cannot start before you approve its milestone. |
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

<img alt="The page Now with SAMPLE DATA: what came today, then your work now with one time line for each task that moves. Beside them, the question that needs you with its two answers, and the next question in one row." src="../assets/board-light.png#gh-light-mode-only" width="100%">
<img alt="The page Now with SAMPLE DATA: what came today, then your work now with one time line for each task that moves. Beside them, the question that needs you with its two answers, and the next question in one row." src="../assets/board-dark.png#gh-dark-mode-only" width="100%">

The board opens on **Now**, and shows its last saved read at once, with its age, while it reads again. With no saved read, the bar and the title show at once, and gray shapes stand where the cards will be. The bar has five pages:

| Page | What it answers |
| --- | --- |
| **Now** | What changed since I looked, what needs my answer, and what moves? |
| **Needs you** | Which questions and problems wait for me, what does each answer lead to, and what does it cost? |
| **Work** | Where is each task, and why does it wait? It has four views: Board, List, Time and Order. |
| **Agents** | Who works now, and on what? What guides them? |
| **Results** | What did I get, and what did it cost? |

**The project filter** at the top right shows all projects or one, and it stays when you change the page. With more than four projects, it shows three and a list with a search, in the same order and with the same marks. The first names are the projects with a question, then those with a problem, then those with work that moves.

**The jump box** opens with ⌘K (Ctrl+K on other systems), and with the button "Jump to anything" at the top right. See [Jump to anything](#jump-to-anything).

**The menu** (`···`) has light or dark, [the notification of a question](#a-notification-when-a-question-comes), the projects with [Archive](#archive-a-project), the keys, [this browser](#act-from-the-board), "About this board", and "Stop the board". "About this board" says when the board read the logbooks, how many of the [places for agents](#agents) are in use, and how much space the logbooks take.

The word at the top right says how fresh the page is: "live", "from 14:05, updates now", "not updated since 14:05" when a new read failed, or "not running" when the board stopped. Then a note says how to start it: type `show board` in a chief's chat. The page stays as it was at its last read, and the answers wait until the board runs again.

**With no project yet,** the page shows the three steps to start one, and two examples of what you will see then. The mark "Example" says that a card is not your work, and its buttons do nothing.

**When the board cannot read a part of a logbook,** one note at the top of each page names the project and what is missing: "The board cannot read all of Sample notes. This page leaves out its agents." The note has a request to copy for the chief.

- A count that may be higher shows as "3+", or as "?" when the board knows nothing.
- **Needs you** never says that nothing needs you when the board cannot know it.

### Now

- **Needs you:** the oldest question, with its answers, the chief's pick first. In a browser that is not [paired](#act-from-the-board), the answers are off, and a line says how to turn them on. Each other question is one row below it, and a click on it shows the full text.
- **After your answer,** the next question takes its place. A gray line keeps Undo until the chief takes the answer.
- **A problem,** for example a [chief that stopped](#needs-you), has its own card. The card says where to paste the request, "Copy the request" copies it and then shows the copied text, and a link opens the tasks. "Nothing moves" shows when no agent works on your started tasks, with a request to copy for the chief.
- **Since you looked:** the tasks done, the new questions and the stopped projects after your last look in this browser. Each count is a link to them, and a chief with no sign of life for 8 hours counts as stopped. The newest three tasks stand below, with the first line of the text for users of each pull request, and a green dot on each new one.
- **Your work now:** only the tasks that move, at most 8 of them, the next to finish first, each with its [time line](#the-time-line-of-a-task). A task that the chief put on hold is in this list only while an agent works on it. The card also names the time when the last one is likely done.
- **Each count** under it, for example "2 tasks stand still" or "See all 12 tasks that move", opens the list of Work with only these tasks.
- **Projects:** what moves in each project, and what it needs. A click on a project filters the board. The card and the names of the projects show only when the page has more than one project.

**When a look ends:**

- The board keeps the time when you last saw it, on any of its pages. This time stays in your browser.
- When you come back after 30 minutes or more, "Since you looked" counts from that time. A shorter break or a reload changes nothing.
- Before your first look has an end, the card says "Today".

### A notification when a question comes

On Now, when nothing needs you, or in the menu, choose **Tell me when a question comes**. The browser asks you once to allow it. From then on, it shows a notification with the project and the question, and a click opens that question.

- It comes only while the board is open in a tab and no tab of the board is in view. With no open tab, nothing comes.
- Each question comes once, also a second merge question of the same task. Several questions in one minute come as one notification with a count.
- The same place in the menu turns it off at once. When the browser blocks notifications, the menu says so. Allow them for the page in the settings of the browser.

### The time line of a task

Now, the view Time and an open task show the same time line. The line with the clock moves each minute.

| Mark | What it shows |
| --- | --- |
| a low grey bar | An agent plans. |
| a full blue bar | An agent builds. |
| a pink bar with a thin line in it | An agent reviews. |
| a thin line below them | The lead of the task works. A lead that builds alone shows only this line. |
| amber stripes | The task waits for you. |
| red stripes | The work stopped. |
| a dashed box | No agent works on the task. |
| a dotted line, then a box of thin stripes | The task has a likely finish. The box goes from the earliest time to the latest. |

A bar with a cut left edge started before the first time on the line. A box that fades at the right edge goes on after the last time. The words beside the name give the full range.

An open task also gives the time of each step in words. "Build 1 h 06 and again since 11:42" means that the earlier builds took 1 h 6 min, and that a new one runs since 11:42.

### The likely finish

"25 min to 2 h 40 left" says how much longer the task will take when the agents work without a stop. It comes from the finished tasks of the same size in the same project, from the same step on:

- The range leaves out the shortest fifth and the longest fifth of these tasks. So a task can finish before the range or after it.
- The likely finish is a time of the day, so the range gets shorter while the agents work.
- The time that a task waited for you, or had no agent, does not count.

| The words | What they mean |
| --- | --- |
| "25 min to 2 h 40 left" | The likely finish, in steps of 5 minutes. |
| "in Build since 11:42" | There is no range: fewer than 8 finished tasks compare with this one, or the board cannot read when they finished. |
| "longer than usual" | The task took longer than its range. |
| "waits for you" | Your answer comes first, so there is no range. |
| "no agent for 2 days" | An agent must start first, so there is no range. |

### Needs you

<img alt="The page Needs you, with SAMPLE DATA: the list of what waits, the question with one card for each answer, its next step and its cost, the chief's pick first, and the pages to read first." src="../assets/board-question-light.png#gh-light-mode-only" width="100%">
<img alt="The page Needs you, with SAMPLE DATA: the list of what waits, the question with one card for each answer, its next step and its cost, the chief's pick first, and the pages to read first." src="../assets/board-question.png#gh-dark-mode-only" width="100%">

The page shows one question in full, and the list of all that waits for you. The order is the same as on Now: the questions and the merges that wait for you, the oldest first, then the problems.

- **Each answer** says what it leads to and what it costs, with the chief's pick first. One click on "Choose" sends it, in a [paired browser](#act-from-the-board).
- **After your answer,** the next question opens. The line "Sent" in the list has Undo until the chief takes the answer.
- **A due time** shows in amber under the question and in the list, when the chief gave one. The answer that the chief takes without you stands beside it.
- **Why it asks** has the reasons and the facts of the chief. It stands under the question, above the answers.
- **A question with more than one choice** has a table for each choice there, with what each answer leads to and the chief's pick. The panel of its task shows the same tables above the buttons.
- **To read first** has the pages that the question names, then the design, the pages of its task and what the agent found. A page opens over the question, with the answers under it.
- **A design question** names its version when the task has more than one design question open. The button "Open the design" shows it, and "Approve with your words" opens a field for your words. The question stays while this field or a page is open, also when an earlier answer did not arrive: a line under the question says so.
- **A chief that stopped** is one problem, with its started tasks. Open a chat in the folder that the page names, and paste the text that "Copy the request" copies: that chat takes up the tasks. A question of this chief says that nothing starts until you open the chat, and a merge says to ask for it there.
- **Another problem** says what happened, and gives a request to copy for the chief.

The board asks you for a merge only when autopilot is off for the chief of the task, or when the board cannot tell. A task that you told to wait says "On hold" with your words, and its merge is no question.

### Jump to anything

<img alt="The jump box over the page Work, with SAMPLE DATA: the word shared in the field, then the task and the two agents at work that match it." src="../assets/board-jump.png" width="100%">

Type a part of a name or a number. The box finds projects, the pages of the board, tasks, milestones, releases and agents, in all projects. A project or a page with that name comes first.

**What you got** has the tasks that ended with this word in their result, also when their name does not have it. The files of the tasks and the agents that ended come after them, because the board looks for them on the disk.

A design is one row, "Design", and it opens with its versions side by side.

- **A number** such as `T32`, `32` or `PR 28` puts that task first. `M2` finds that milestone, `R12` that agent, and `1.0` that release.
- **The arrow keys** choose a row, and Enter opens it.
- **The last line** says how many more there are, for example "19 more. Type more letters."
- **"Looking for files…"** stands in the box while the board still looks and nothing else matches.
- **Esc** closes the box and brings you back. When the box opened something, Esc or Back closes that too, and the focus returns to where you were before the box. If a panel was open below the box, Back returns to it, and Esc closes all of them and goes to the page.

### Keys

Press `?` for this list:

| Key | What it does |
| --- | --- |
| ⌘K | Opens the jump box. |
| `/` | Goes to the filter of Work. The down arrow then goes to the first task. On another page, `/` opens the jump box. |
| `1` `2` `3` | Chooses that answer, in a paired browser. |
| `j` `k` | Goes to the next or previous row, question or open task. |
| ← ↑ ↓ → | Moves between the cards of the board. |
| Enter or `o` | Opens the selected row. On a question, Enter goes to its first answer. |
| Esc or `u` | Closes what is open, or goes one step back. |
| `g` then `n`, `i`, `w`, `a` or `r` | Opens Now, Needs you, Work, Agents or Results. |
| `g` then `p` | Opens the list of projects. |

- **The numbers** show on the answers while the keys work. On Now and in an open task, select the question first: press `j` on Now, or Tab in the task.
- **When a control goes away,** the focus goes to the next one, or to the heading of its part.
- **No key works while you type** in a field.
- **To turn off the keys of one character,** use the switch "Single-letter keys" in the same list, for example when you use voice control. ⌘K, Enter, Esc and the arrow keys still work. This browser keeps your choice.

The board is for this Mac only: it has no remote access. A link from an older board still opens the right page: `#stats`, for example, opens Results.

### Work

<img alt="The board of the page Work, with SAMPLE DATA: the columns Up next, Plan, Build, Review and Done today, with one card for each task. The cards that need you are amber and come first." src="../assets/board-work-light.png#gh-light-mode-only" width="100%">
<img alt="The board of the page Work, with SAMPLE DATA: the columns Up next, Plan, Build, Review and Done today, with one card for each task. The cards that need you are amber and come first." src="../assets/board-work.png#gh-dark-mode-only" width="100%">

The board has a column for each step of a task:

| Column | What is in it |
| --- | --- |
| **Up next** | Tasks that did not start, and tasks that wait for another task. A card says "free to start", what it waits for, or why it cannot start, and its priority. |
| **Plan** | The chief and its agents settle what to build. |
| **Build** | Agents build it, repair it or look for the cause of a problem. A task on hold stays here. |
| **Review** | Reviews, tests and the merge check. "Ready to merge" shows only when the merge check agrees. The card is green and says "Merges by itself" when autopilot is on, until its chief gave no sign of life for 8 hours: then it is a problem. |
| **Done today** | What was merged or concluded today, and an older task that still has a question for you. "Earlier results" opens Results. |

A task keeps its column when it waits for you. Its card turns amber, says "Needs you" and shows the question. In each column, the cards come in this order:

1. the tasks that need you;
2. a problem, or a task that cannot start;
3. a repair;
4. the tasks that move, the nearest likely finish first. A card shows its range;
5. the tasks with no agent, the longest quiet time first. These cards have a dashed edge.

In Up next, the priority comes first, then the tasks that others wait for. A long column shows its first cards. "Show 4 more, 2 with no agent" says what is below, and a card of the first three groups is never there.

**The list** shows each task in one line, by step, milestone, priority or chief. It also has the older tasks, and those that you stopped.

Its columns are the task, its project, its step, its priority, its pull request and its state now. With one project chosen, the milestone stands in place of the project. Each column stands at the same place in each group.

The old copy of a task that [moved to a shared logbook](#a-shared-project-on-the-board) comes last.

<img alt="The list of the page Work, with SAMPLE DATA: the groups Needs you, Ready to merge and more, with one line for each task: its name, project, step, priority, pull request and state." src="../assets/board-work-list.png" width="100%">

**The filter** finds a task by any word on its card, on its line or in the title of its group, and by a word of its result. It also finds its number, pull request, priority, kind or chief: `T32`, `#28`, `P0`, `bug-fix`, `Codex`.

- The words of a state count together: `in review` finds the tasks in review, and `up next` those that are next.
- Each more word finds fewer tasks: `in review checkout`.
- A view shows only some tasks: for example, the board shows the open tasks and those done today. When the filter also finds others, it says so, for example "3 open, 1 more in the list", with a link that opens the list with the same filter.
- A count on Now opens the list with its own filter, for example "2 tasks stand still". "Clear the filter" brings back all tasks, or your own filter.

**Time** shows each started task on one time line, for 7 hours or 7 days. The 7 days also show the tasks that are done, and how long each one took. A long list shows its first rows, and "Show 40 more" adds the next ones.

<img alt="The view Time of the page Work, with SAMPLE DATA: one time line for each started task, with its steps, the time that it waited for you, and its likely finish." src="../assets/board-work-time-light.png#gh-light-mode-only" width="100%">
<img alt="The view Time of the page Work, with SAMPLE DATA: one time line for each started task, with its steps, the time that it waited for you, and its likely finish." src="../assets/board-work-time.png#gh-dark-mode-only" width="100%">

**Order** shows what waits for what. "Free to start" comes first, when there is such a task: these tasks wait for nothing. Then each milestone has its tasks from left to right, with "then" between a task and those that wait for it.

- Each card names the task that it waits for, for example "after Invoice colours". The line under the name of a milestone counts its tasks that are done and open.
- Each open task that did not start is here, also one that waits for your approval of its milestone.
- A started task is here only when it waits for another task or for you, or when another task waits for it. After your answer, it stays until the chief takes the answer. The view Time shows the other started tasks.

<img alt="The view Order of the page Work, with SAMPLE DATA: the tasks that are free to start, then two milestones with their tasks from left to right." src="../assets/board-work-order.png" width="100%">

The address keeps the view, so a reload, Back and a bookmark open it again.

### A task, a milestone or a release

A click on a task opens it beside the page. This is the panel. The left edge of the page stays where it is, and the card that you opened stays in view.

Esc, Back or a click on the cross closes it, and the focus goes back to the row that you opened. The arrows at its top go to the next task on the page.

<img alt="The task Sample shared limits open beside the board, with SAMPLE DATA: its state, its steps with the parts of its review, its time line, the agents at work now, and its files." src="../assets/board-task.png" width="100%">

It shows, in this order:

- the state in one sentence, and the steps. The review names its parts: the checks, each reviewer and QA;
- its [time line](#the-time-line-of-a-task), the time of each step and the [likely finish](#the-likely-finish);
- the question that waits for you, which you can [answer there](#act-from-the-board), or the problem with a request to copy for the chief;
- the agents at work now. When none works, it gives a request to copy: "No agent works on task T13 "Map colours" in Sample shop. Go on with it, or tell me what stops it.";
- for a done task, what changed for you;
- what it is for, with the criteria and which ones are checked;
- its reports, one row each. The row says what the agent found, before you open it. "Its report is not clear" means that the board cannot read all of it, so open the report;
- its design and its newest files;
- its [agents over time](#the-agents-of-a-task-over-time), in one small picture;
- what comes before and after it, and an open branch that changes the same file. This is only a note: the second one to merge may need one more step;
- your earlier answers, the cost, and "All files and history", one click away. The history has one sentence for each event.

The line at the top names the milestone and the release of the task. A click opens each one in the same place:

- **A milestone** shows its goal, how much is done, its problem or the question that waits for your approval, and its tasks. You can answer the question there. The heading of a milestone in the list opens it too.
- **A release** shows its goal and its milestones, with how much of each is done.

### The agents of a task over time

<img alt="The agents of a task on one time line, open in the panel, with SAMPLE DATA: a lead and its helpers, each with its bar and how long it worked." src="../assets/board-lanes.png" width="100%">

In the panel of a task, a click on "See each agent" opens **Agents over time**. It shows who worked on the task, and when.

- **Each agent has one line** with its role, how long it worked, and a bar at its time. The helpers stand under the lead that was at work when they started. An agent that started with no lead at work stands alone.
- **The words of the line** say when an agent is at work, failed, is blocked, ended with a question, waits for a free place, or has no end time in the records. With no end time, only its start has a mark.
- **"Repair 1"** stands above the agents of the first repair round, and so on for each round.
- **A task with more than 12 agents** has one line for each lead, with the newest open. A click on a lead opens and closes its agents. The page shows 20 of them, and "Show more" shows the rest.
- **A new lead that starts while you read** gets its own closed line. What you have open stays open.
- **A click on an agent** opens it. Back returns to its line.

With the keyboard, Tab goes to the lines, the up and down arrow keys move between them, and Enter opens one.

### A file or a design

<img alt="The report of a code reviewer open in the panel over the page Work, with SAMPLE DATA: its result, then its findings, and the link Open in its own tab." src="../assets/board-file.png" width="100%">

A file opens in the panel too: from a task, an agent, a question or the jump box. The button at the top left goes back to where you were, for example "‹ Sample shared limits". When you open it from the question that waits for it, the answers stand under it.

- **A report** starts with its result, then has each problem with its state now, for example "Repaired". The numbers of the pull request and the agent stand only in its last line.
- **A brief or a Markdown page** opens as text, with its parts.
- **A page in HTML, a prototype, a picture or a text file** opens as it is. A prototype has the name of its version, for example "Version 2 prototype". After a click inside a page in HTML or a prototype, the keys go to that page, so close it with the cross.
- **A PDF** opens in its own tab.
- **"Open in its own tab"** opens any file in full.

<img alt="The design of a task in the panel, with SAMPLE DATA: the versions 1 and 2 side by side, the tabs for one version, and the link to the prototype." src="../assets/board-design.png" width="100%">

**A design** shows its last two versions side by side. The tabs show one version in full, with its notes. A design with candidates has a tab for each.

## Agents

<img alt="The page Agents with SAMPLE DATA: the two chiefs with their state, then one card for each task with an agent at work: its step, its likely finish, and its agents." src="../assets/board-agents-light.png#gh-light-mode-only" width="100%">
<img alt="The page Agents with SAMPLE DATA: the two chiefs with their state, then one card for each task with an agent at work: its step, its likely finish, and its agents." src="../assets/board-agents.png#gh-dark-mode-only" width="100%">

The page shows who works now, and on what. The line at the top counts the agents, and names the projects where a merge waits for your yes. Each task with an agent at work has one card.

- **When you open the page,** the cards with a problem come first, then those that need you, then the nearest likely finish.
- **While you read,** each card keeps its place when an agent starts or ends. The card of a new task comes last.
- **A chief that stopped** has a red card above the others, with the tasks that wait and the link "What to do".

**An agent's row** names its role and how long it has worked. A second line says more only when there is something to know:

| The words | What they mean |
| --- | --- |
| waits for a free place | All places for agents on this Mac are in use. The agent starts by itself when a place is free. |
| longer than usual | The agent was quiet for 15 minutes past the usual length of its step. |
| ! stopped with no report | The agent ended, or the session of its chief stopped, and no report came. The chief must end the run. |
| ! failed | The agent stopped with a problem. |

Codex sends no activity notes yet, so a quiet Codex agent has no second line.

**The places for agents** are one limit for all projects on this Mac. When all are in use and a task waits for one, a line at the top says how many tasks wait, and how many agents you allow at once.

**The chiefs** stand beside the cards, the stopped ones first. Each one has the name of its project, and shows whether it is live, quiet or stopped, and its tasks. "asks before a merge" stands on a chief that merges only after your yes.

A click on a chief opens its facts. There you can choose "Show only its tasks", and give it a name of your own in a [paired browser](#act-from-the-board). To put its project away, use [Archive](#archive-a-project) in the menu.

### Guides

<img alt="The view Guides of the page Agents, with SAMPLE DATA: how many guides are not used, the unused ones with their reason, then each used guide with the number of agents and small bars for each week." src="../assets/board-guides-light.png#gh-light-mode-only" width="100%">
<img alt="The view Guides of the page Agents, with SAMPLE DATA: how many guides are not used, the unused ones with their reason, then each used guide with the number of agents and small bars for each week." src="../assets/board-guides.png#gh-dark-mode-only" width="100%">

The view **Guides** shows what sage gives to its agents to read: the principles, the skills, the playbooks and the other guides. The guides that nobody uses come first. The numbers are for the last 30 days, or from the day the record starts, and the line at the top says which.

- **"Started with it"** means that the text was in the agent's start. **"Opened it"** means that the agent read it later. Neither one shows that the text helped.
- **The numbers can be too low.** The view counts the Claude agents that have a record, and the line at the top says how many agents have none.
- **Not counted yet:** Codex agents, and what the chief opens. The [reference](reference.md) says what the record holds.

| The words | What they mean |
| --- | --- |
| No agent ran here yet, or No record yet | There is nothing to count. You can read each text. |
| No use yet | No agent used it, and it is too early to say more: fewer than 30 agents are counted, or the board cannot read a part of the record. |
| New, no use yet | It came with an update less than 14 days ago, or fewer than 30 counted agents ended after it. |
| Not used: no role gets it | A principle that is in no agent's start. |
| Not used: for rare work | sage knows the work that needs it, for example a task on a cloud. |
| Not used | The board does not know why. Look at these first. |
| Not counted yet | Only the chief or a Codex agent opens it, or agents start with it and the record does not count that. A principle is here too when an agent that gets it worked, and no such agent has a record. |

**What each agent starts with** is at the end of the page. A click on a role shows its whole start text.

<img alt="A principle open in the panel beside the view Guides, with SAMPLE DATA: when to apply it, how many agents started with it and opened it, a bar for each week, and the roles that get it at the start." src="../assets/board-guide.png" width="100%">

A click on a guide opens it in the panel: its use, who gets it at the start, the tasks that used it, and its text as an agent gets it. The text is that of the plugin that the board runs from, for Claude or for Codex.

**Update it** and **Remove it** show when one of your projects is sage itself. Each one writes a request that you can change, copy and send in a chief's chat. The board changes nothing.

- The request says how many agents have no record.
- For a guide in use, **Update it** has a line for what you want to change.

### An agent

<img alt="The lead of a task open in the panel over the page Agents, with SAMPLE DATA: how long it has worked, what it was asked to do, and its files." src="../assets/board-agent.png" width="100%">

A click on an agent opens it in the panel: how long it has worked or how it ended, what its role does, what it was asked to do, its result, and its files. When it has a problem, the panel says what you can do. The board never stops an agent: ask the chief for that.

## Results

<img alt="The page Results with SAMPLE DATA: what you got today, yesterday and last week, the number of tasks done in each week, then the tasks, the agent time and the tokens of this week so far." src="../assets/board-results-light.png#gh-light-mode-only" width="100%">
<img alt="The page Results with SAMPLE DATA: what you got today, yesterday and last week, the number of tasks done in each week, then the tasks, the agent time and the tokens of this week so far." src="../assets/board-results.png#gh-dark-mode-only" width="100%">

- **What you got:** each task that was done in the last 7 days, the newest first, with what changed for you. A green dot marks each one that came [after your last look](#now). The older tasks are in the list of Work.
- **Tasks done each week:** the last 8 weeks, with the number on each bar. The week that still runs has an empty bar and says "so far". A click on a bar chooses that week.
- **The chosen week:** the tasks done, the agent time and the tokens, then the same three for each project. The numbers of the table add up to the three at the top. The tokens of Codex are their own count, because the two providers do not count in the same way.

With all projects chosen, the page leaves out the archived ones.

A number that the board could not read in full shows as "3+", "45 h or more" or "?". When some agents have no count of tokens, a line under the table says that the real number is higher. "not counted" means that no agent has a count.

## Act from the board

**Pair a browser once.** Send `show board` in a chief's chat, and click the link in its reply: one click opens the board and pairs the browser, within 10 minutes.

With no chat open, open the board's menu and choose **This browser**. It gives a command, `node <board folder>/cli.mjs board --pair`: run it in Terminal, then type its code there.

A browser that is not paired shows everything, also the answers. Their buttons are off until you pair it.

With a paired browser, you can:

| Action | What it writes |
| --- | --- |
| Answer a question: one click on Now, on Needs you, or in the open task or milestone | `gate answer --via board`. The chief that owns the question applies it at its next step. |
| Undo a board answer, until the chief takes it | `gate undo` |
| Rename a chief | `chief name` |
| Archive or restore the project | `config archived=yes` or `no` ([Archive a project](#archive-a-project)) |
| Stop the board | Nothing in a logbook. To open it again, send `show board`. |

The buttons work as soon as you see them. After an answer, a second click within half a second does nothing, so a double click never answers the next question.

The board says "On its way" until your Mac has the answer, then "Sent". When an answer does not arrive, the question comes back and says why. It offers "Try again" when a new try can help, and a new try never records a second answer.

The first answer wins. When you answered in a chat or on a card first, the board shows where and when, and a later board answer is not recorded. The line "Not sent" with the answer that counts then stays until you close it.

The board never merges: a merge that waits for you says "merge it in the chief's chat", or which chat to open when that chief stopped.

The panels show what the agents made: briefs, reports, Markdown pages and designs. They run no script of their own, and a design prototype runs in a sandbox that cannot act for the board.

## Archive a project

Archive puts a project away when you stop work on it. Open the board's menu, choose **Projects**, then choose Archive on the project's row. Or ask the chief in the project's chat.

- The board asks first, and warns when agents run, pull requests are open or a question waits. A running agent finishes its run; an open pull request stays open.
- An archived project keeps its whole logbook, takes no new task and merges nothing.
- For 10 seconds, the note has Undo. After that, choose Restore in the same list, under Archived, or in the project's banner.

## A shared project on the board

A project with a [shared logbook](shared-logbooks.md) shows as one project, from Claude and from Codex. Each task shows the chief that works on it, for example `Claude · C1`. Any free session takes a free task itself ([One list of work](shared-logbooks.md#one-list-of-work)).

A task that the move took to the shared logbook shows its old number, for example `was Claude T640`. The old copy of that task says that it moved, shows no steps, and has the link "Open the live task". A finished task that stayed in its old logbook shows `Old · Claude · read-only`, and asks you nothing.

## The pages of a task

Agents save each task's pages (research, designs, the pages of the chief's messages) in the task's pages folder. The board shows them, read-only, at `http://127.0.0.1:<port>/pages/<logbook>/<task>/`. The open task lists them, and each one opens in the [panel](#a-file-or-a-design).

Each page opens in a sandbox: it cannot read the board or your files. A page may link to sites outside this Mac: when you click such a link, your browser opens that site, and the site gets everything in the link's address. The [board service guide](../../packages/sage-board/README.md) gives the full safety rules.

## The board server

The board server reads your logbooks, on this Mac only: it refuses every request that is not from the Mac itself. It does not ask GitHub, and it does not decide whether a pull request may merge.

- **A link in the chief's message** is checked before you see it. When the board does not answer, the hook starts it once, and the chief fixes a link that still does not open.
- **After an update** of sage or a change of the board's config, the board line says that a restart is needed: run the `board --stop` command that it gives, then ask for the board again.
- **To stop the board,** use "Stop the board" in its menu, or run `board --stop`. It stops within a few seconds, also while it reads, and it still saves an answer that you sent just before. The chiefs and their agents keep working.

### Change the board's port

The board uses port 43123. When another program on the Mac uses that port, `show board` says so and gives the command that moves the board. Run it in Terminal, or ask the chief:

```sh
node <board folder>/cli.mjs board --port 43124
```

Use the board folder that the message names, and any free port from 1024 to 65535. The command checks the port, stops the board, writes the new port in the board config and starts the board there. The login service, if you set it up, reads the new port at its next start.

The [board service guide](../../packages/sage-board/README.md) gives the server's setup by hand and the login service.
