# Using sage

This page is the user guide to sage mode in Claude Code. It gives the rules behind the README's [quick start](../../README.md#quick-start) and [What to say](../../README.md#what-to-say): every phrase, when the chief asks you, how to update, stop and uninstall sage, and what to do when something goes wrong.

In sage's words, the **chief** is the main session in sage mode: your chief of staff. The [Concepts](concepts.md) page gives every word.

## Try a local sample

In Claude Code, Codex desktop or the Codex terminal, ask the chief in your shared project for a local prototype. For example, “Show me a local sample where I choose pickup or delivery and see a confirmation.” Use invented details. You need the usual plugin and a browser.

Turn sage mode on in that session, so that the chief follows the sample steps. A session with sage mode off can make a sample too.

In Claude Code and in Codex, the first sample also makes the session a chief of the project, as the first change of any chief does. It takes no task and changes no task owner. In sage mode, each chief of the project applies your board answers to questions that no chief owns, so this session can apply them too.

The chief gives you the file path. Open it in your system browser if the chat cannot open local files.

“Selection logic checked” tells you what the model of the controls selected and where it went. It does not mean anyone opened a browser.

Try a choice, then use **Reset** to start again. The page keeps nothing from your visit.

Ask in the same chat to change a choice, search or destination. Each change saves a new file. Earlier links still work, even if you go back to an old version.

The files and their sample data stay on your machine under the project's `previews` folder in the sage worktrees area, outside the board and logbook.

| Chief's command | What you get |
| --- | --- |
| `preview --json <request>` with `new` | A private page with text, choices, search or a change of screen. |
| The same command with `revise` | A separate revision and links to earlier files. |
| The same command with `read` | A saved result by request key or the latest revision by sample id. |

The chief asks and waits if the request mixes a sample and an app change, or could mean two samples. A sample uses no helpers, server, real data or external services.

A refusal stops that action. A failed edit leaves the earlier file in place.

“Looks good” keeps the sample as it is. To change the app, ask for the change directly.

The chief starts a fresh task with the normal approvals, reviews, tests and merge checks. The sample gives no approval or test credit, even with Autopilot.

## Every phrase

Send each phrase as a message of its own. Sage mode and autopilot switch only on the exact phrase as the whole message (the rules are below):

| Send this, alone | What happens |
| --- | --- |
| `sage mode` or `sage mode on` | The session becomes your chief of staff. Send your request in the next message. |
| `sage mode and autopilot on` | Turn on both in one message. The chief confirms both settings in one line. The same reviews and checks apply. |
| `sage mode off` | A normal session again, for the rest of the session. Autopilot goes off too. |
| `autopilot on` | While sage mode is on: verified pull requests merge by themselves after their clean cycles. |
| `autopilot off` | Verified pull requests wait for you again. |
| `sage help` | A list of every phrase, and whether sage mode and autopilot are on now. It switches nothing. |

The board and status phrases work at the start of your message. [Ask for the board](board.md#ask-for-the-board) gives their rules:

| Send this | What you see |
| --- | --- |
| `show board` or `sage board` | The board of this project in the chat, and the address of the board in the browser. |
| `show board for all` or `sage board for all projects` | The board of every project. |
| `show board for <project>` or `sage board for <project>` | The board of one project. |
| `show board <task id>`, `sage board <task id>` or `board <task id>` | One task in full, for example `show board T1`. |
| `show status` or `sage status` | The task states, the agents and what needs you, and the open tasks with no priority or no name. |

These words work inside a request. They switch nothing:

| Put this in your request | What happens |
| --- | --- |
| `arena` or `arena <n>`, for example `arena 4` | The chief runs an [arena](how-it-works.md#the-arena) for the design: 3 candidates by default, or the number that you give, and a judge that combines them. A large task of kind ui or design gets an arena by default. |
| `no arena` | For a large task of kind ui or design: the chief frames it with one designer and no arena, and the state tool keeps your reason. |
| Archive this project, or restore it | The chief sets `config archived=yes` (or `no`) for the chat's own project, and the logbook records the date. An archived project keeps its whole logbook and lets running agents finish, but it takes no new task or run, ends its queued runs as failed, and merges nothing. When you ask for new work there, the chief restores it first and tells you in one line; the [board](board.md#archive-a-project) archives and restores any project. |

<a href="../assets/tip-start-light.svg">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/tip-start-dark.svg">
  <img alt="The toad sage's tip: to switch sage mode on, send the words sage mode alone, with no quote marks. To switch it off, send the words sage mode off alone. With any other words, the message switches nothing." src="../assets/tip-start-light.svg" width="100%">
</picture>
</a>

"sage help" also tells you the rules below.

### The exact phrase

A switch needs the exact phrase as the whole message. The hook reads your message in this way:

- It removes the spaces and line breaks at the ends.
- It ignores the letter case.
- It allows one full stop at the end.
- Nothing else counts: no other words, no question mark, no quote mark or bullet, no look-alike letter and no hidden character.

So "sage mode. Fix the crash" switches nothing. Send "sage mode" first, then the request.

Autopilot turns on only while sage mode is on. "sage mode off" also turns autopilot off.

When autopilot turns on, sage reads once per session (with `gh`, read only) whether the default branch of the repository requires a pull request, through a ruleset or a branch protection rule. If not, the confirmation adds one warning line with the steps to turn it on. Autopilot still runs, and a failed read says "could not check".

### A message near a phrase

A message near a phrase switches nothing. Instead, the hook gives the chief a note with the exact phrase to ask you for. The chief tells you only when your message was not a question.

| Your message | The note to the chief |
| --- | --- |
| It starts with sage mode or autopilot, for example "sage mode. Fix the crash". | A firm note. |
| It names sage mode or autopilot with an on or off word (such as on, off, stop or pause) in a sentence. | A softer note. |
| It names sage mode or autopilot without such a word. | No note, so you can talk about the modes freely. |
| It is a phrase that changes nothing, for example "sage mode off" when sage mode is already off. | No note. |

### Only your own text counts

Claude Code does not tell the hook who wrote a prompt. It puts a frame around most text that you did not type:

- an agent's report, in a task notification (`<task-notification>`);
- a message from another session (`<cross-session-message>`);
- a system reminder.

Text inside a frame never turns a mode on, also when it is exactly a phrase. Only the frame of a queued message can turn autopilot off (see the next section). When Claude Code joins your message to frames, the hook reads the prompt in this way:

- Your text before the first frame and after the last frame is your message.
- Text between two frames counts as agent text, because an agent can close its frames early and open new ones.
- When the hook cannot read the frames, for example a frame that does not close, nothing in the prompt switches.

### A message that you send while Claude works

A message that you send while Claude works waits in a queue, and joins the running turn after the current tool call. Claude Code gives the hook that message bare: the same fields and the same text as a message that you send when Claude is idle. So each phrase works as when you send it alone, an on phrase too.

This was checked on Claude Code 2.1.289 to 2.1.332, in the terminal and in the desktop app.

Only Claude's model sees your queued message in a frame ("The user sent a new message while you were working"). The hook does not get that frame from Claude Code, so it reads the frame as text that an agent can write:

- A whole frame of this kind after the last other frame can only turn autopilot off. "sage mode off" in it turns only autopilot off, and sage mode stays on.
- The frame before another frame switches nothing.
- When such a frame, or a prompt with frames that the hook cannot read, has a phrase, the chief asks you to send the phrase again as a message alone.

### Prompts that the hook cannot tell from yours

Claude Code also gives the hook some prompts that you did not type, bare and with no field that names the sender. When such a prompt is exactly a phrase, it switches a mode as your message does. Each one needs Claude or an agent to send the exact whole phrase on purpose, so these are documented limits:

| Source | What the hook gets |
| --- | --- |
| A prompt that Claude schedules for itself with the CronCreate tool, when it fires | The bare text, with a new prompt id. Claude Code's docs name the prompts of `/loop` as the same kind of scheduled prompt. |
| A line that a program writes to the session's inbox socket (`$CLAUDE_CODE_MESSAGING_SOCKET`), for example a hook or a Bash command of the session | The bare text. In a running turn, it joins that turn like your queued message. |
| Before Claude Code 2.1.328: the output of code that Claude runs in a Code Mode session | Not checked: a possible bare source. |

Two other sources come in a frame, so a phrase in them switches nothing:

| Source | What the hook gets |
| --- | --- |
| A message that another session sends with `SendMessage`, to an idle or a busy session | The text inside `<cross-session-message from="..." from-name="..." from-mode="...">`. |
| The report of a background agent | A `<task-notification>` with the report in `<result>`. |

## When the chief asks you

The chief interrupts you at most once per task. It puts all the product questions of the task in that one batch, and each part comes with a recommendation and a default. A product question is one whose answer you would notice: what you see, which data is kept, who can do what.

Four exceptions can interrupt you again:

- An irreversible action always gets its own yes.
- A new fact that changes an earlier answer can bring the question back.
- A large task's design goes to you after the PE check, as a design question. It waits for your approval ([A design question](#a-design-question)).
- An escalation: the work finds something that the chief cannot decide alone. For example:
  - The task is held or needs a new plan.
  - An agent stops at a new product question.
  - A finding needs a decision.
  - The arena candidates do not converge.

Engineering choices, such as file formats and names, are the chief's. It decides them and logs them.

You answer in your own words, or pick an option. When you do not answer, the work behind the question waits; the rest goes on.

### A big goal

At a quiet moment (no lead of the chief runs, and no question waits for you), the chief can ask you about one big goal, by the delusion protocol ([Principles](principles.md)). It reads the logbook's data (tasks, findings, runs and tokens) and proposes one goal about 100x better for you.

- **The question:** the goal, the data behind it, its cost and a first step that we can measure this week. The chief frames that first step as a task and asks you on it.
- **Approve:** the chief briefs the task.
- **Reject:** the chief logs your reason on the task and abandons it.

At most one big goal waits for you at a time.

The chief, the lead, the designer, the PE, the investigate agent and the arena judge start with the delusion protocol.

Every other agent gets it through the report: when an agent proposes a task, a follow-up or a next step, its report shows the dream (the 100x answer) beside the practical option, with its cost and a first step that we can measure this week, in RESULT, or under QUESTIONS when it is a product question. You pick the product direction. An agent makes an engineering choice itself and names it in its report, and the chief logs it.

### A design page

Every design that the agents make for you is one page in the same format, in Claude and in Codex. You read it in one scroll, with no tabs and nothing behind a click. It has ten parts, in this order:

1. The title, and one sentence: what changes for you.
2. The problem: the real story as a picture, with real numbers only.
3. After: the same story with the design in place, labelled sample.
4. How it works: one diagram of at most 6 boxes, and the prior art, with a link to each source that the agents read.
5. What you will see: each screen or surface that you meet, with its states side by side, in sample data.
6. What the agents do: one plain line for each role.
7. Rules: the rules and the edge cases.
8. Your choices: each open question, with the recommended option first.
9. Cost and plan: the pull requests in order, and the cost in agent time and human time.
10. Under the hood: the engineering details, for engineers only.

Each design also has the diagrams that fit it: a state chart for how a thing moves between states, an architecture diagram for the parts and their links, and a flow chart for the steps and the decisions.

A design check reads the page before you get it:

- It names each missing part, and it fails on a page with no diagram, tabs or hidden parts, code above "Under the hood", invented data that is not labelled sample, or fewer than 2 web links (`http` or `https`) to the prior art in "How it works".
- The designer and the arena judge run it, and the chief runs it again before it sends you the design.
- The format and the check are in `core/references/design-format.md` and `core/design-page.mjs` in the plugin's folder.

### A design question

When a design waits for your approval, the chief asks a design question. It has three fixed choices:

| Choice | What happens |
| --- | --- |
| Approve | sage keeps a copy of the design in the logbook, and the build starts. |
| Approve with your words | The same, and your words go with the approval, as one answer: `Approve with your words: <your words>`. The build follows them. |
| New version | The designer makes a new version, and the chief asks you again. Nothing is copied. |

- **Your words.** On the board, pick choice 2 and type your words (at most 1,000 characters) under it. In the chat, pick choice 2, and the chief asks you for the words.
- **The copy.** At the chief's pickup of an approval, sage copies the design's pages to `designs/<task>/<question>/` in the logbook, with a manifest: the answer, the time, and each file's size and sha256. A cleanup of the pages folder keeps it.
- **Copy limits.** Plain files only, with no link, at most 200 pages and 30 MiB.
- **Files left out.** sage copies only pages, at most 4 levels down in the pages folder, and it follows no link. The chief's output and the manifest name each file that it leaves out, and why: not a page, a link, or too deep.
- **Not copied.** When the design is gone or too big, your answer still counts. The chief's output and the logbook's decisions say "not copied" and why.
- **No other way to the build.** A design task moves from waiting for you to the build only on an approval of its latest design question.

### A hold question

A task is held when its repair rounds are spent (3 by default) and its findings are not fixed yet. The chief then asks you one hold question, for example "T12 is held after 3 repair rounds (limit 3). What next?". It has three fixed answers:

| Answer | What happens |
| --- | --- |
| merge as it is | The task leaves the hold with no repair round: back to review, or to verifying when no medium or high finding is open and its last commit has one clean cycle. It still needs its clean cycles to merge, so the chief moves or dismisses the open findings as you say. A later repair holds the task again, with a new question. |
| one more round | The task gets one more repair round, as before. |
| keep held | Nothing changes. The task waits for you. |

- **The answers as you read them.** The chief's message lists exactly these three answers, its pick first, and the gate numbers them in that order. So "the first one" is the answer that the chief records.
- **Merge only by name.** The chief records merge as it is only with its words, not with a number alone, so a wrong number never sends a task on to its merge.
- **Only your answer counts.** No chief and no lead can lift a hold by itself. One exception stays: with autopilot on, the chief can give itself a round, up to round 5 in all, with a reason in the decision trail.
- **Findings of the round.** A medium finding of the last round moves to a follow-up task only after your answer that names it.
- **One answer for one hold.** Each answer counts once. When a hold ends, each question of that hold is spent, also one that you did not answer yet: an answer to it later moves nothing, and a later hold gets a new question.
- **Older questions.** A hold question from before this change, also one with the answers approve and decline, counts no more. The chief asks it again.

### Prior art

Each design, engineering check (PE), arena and investigation names its prior art: the existing stacks and tools that do the same job, and what sage takes from them. The agents follow one rule, in Claude and in Codex (`core/references/prior-art.md` in the plugin's folder):

1. Write the problem and its limits in one line, and search by that line.
2. Check sage's own history first: the prior-art index, the logbook and earlier research pages.
3. Scan 10 to 20 candidates: other agent stacks first, then your trusted list (it starts with pstack), then mature tools, then classic practice.
4. Read the best 2 or 3 from pages that the agent fetches, never from memory, with one failure and one opposite example.
5. Report them in one table: what they do, what we take, where we differ and why, the link and the date read.

The prior-art index keeps those tables, one file for each topic, in `~/.sage/prior-art/` on your Mac. Claude and Codex use the same folder. Agents do not write it: they save the rows that they propose in a file and name it in their report, and the chief adds the rows from that file.

| Command | Who runs it | What happens |
| --- | --- | --- |
| `sage prior-art` | The chief. | Prints the index folder and each topic with its row count. |
| `sage prior-art <topic>` | The chief, before a design, PE or investigate brief. | Prints the topic's table, which the chief puts in the brief's CONTEXT. |
| `sage prior-art <topic> add --file '<path>'` | The chief, after a report names a file of proposed rows. In Codex, the `prior_art` tool does all three. | Adds the rows to the topic's file. A bad row refuses the whole add and names its line; a row whose link is in the topic already stays out. |

### Fragile patterns

Each design, engineering check (PE), code review and security review looks for code patterns that break easily and cost much to keep. The agents follow one rule, in Claude and in Codex (`core/references/fragile-patterns.md` in the plugin's folder).

The first pattern applies in every project, in any language. The other three apply only to sage's own code: its hooks and its two providers.

| Pattern | Where | The structural option |
| --- | --- | --- |
| A special case that a general rule, a table or the data could hold, such as a branch on one customer id, one plan name or one feature-flag value, or a second table of the same facts. The strongest sign: it is next to an earlier fix of the same area. | Every project | A fix of the shared cause, or the case moved into the data or the one table that owns it. |
| A new hook rule | sage's own code | The state tool, the merge check or a shared rule module. A new hook rule needs proof that none of them can do the job. |
| One rule written twice, once for Claude and once for Codex | sage's own code | One shared implementation in core, which both providers call. |
| Parsing an agent's shell command to guess its intent | sage's own code | A structural boundary, such as a state tool command or a file permission. |

| Role | What it does with a pattern |
| --- | --- |
| Designer | Names it and its structural option in the design's rules part. |
| PE | Rates the part CHANGE and names the structural option; QUESTION only when that option changes what you see or do. |
| Implementer | Does not write the special case: it follows the model-the-domain principle. |
| Code reviewer, security reviewer | Reports it as a finding of the class `fragile-pattern`. It is low, with the structural option, unless it breaks a function or a safety boundary. |
| Chief | Names each open `fragile-pattern` finding under Weak points in its report to you. |

A finding's class is one of `state-edge`, `speed`, `copy`, `layout`, `security`, `fragile-pattern` or `other`.

### Each question takes one answer

You can answer a question in the chat, on a choice card in Claude or in Codex, or on the board. The first answer counts, wherever you give it.

A later answer to the same question is refused, and the refusal names the first answer, where you gave it and when. The chief then tells you which answer counts.

An answer on the board only records your choice. The chief that owns the question applies it at its next step, and then the answer acts: for example, it hands a task to another chief.

Until then, you can take a board answer back. An answer in the chat or on a card acts at once.

| Command (the state tool) | Who and when | Result |
| --- | --- | --- |
| `sage gate answer <G> --option <n> --via <place>` | The chief records your answer, with its own `--chief` in a shared logbook, so that the gate keeps which chief applied it. The place is `chat`, `claude-card`, `codex-card` or `board`; with no `--via`, it is `chat`. | A gate with an answer refuses, and names that answer, its place and its time. A board answer waits for its chief; any other answer acts at once. A breakdown gate keeps its own rule: it answers once, and a change of mind proposes the milestone again. |
| `sage gate undo <G>` | You, or the chief when you ask. Only for a board answer that no chief has picked up yet. | The answer goes, and the question is open again. After the pickup, or for an answer from the chat or a card, it refuses and says why. |
| `sage gate answer <G> ... --via board --seen <digest>` | The board in the browser, for your paired browser. The digest names the question and the options that you saw. | Refused when the question changed after you read it. |
| `node <board folder>/cli.mjs board --ensure --link --project <chat folder>` | The chief, when you send `show board`. The hooks refuse `--link` from an agent. | The board's address with a one-time pairing link and the chat's project. One click on it opens the board on that project and pairs the browser, within 10 minutes ([Act from the board](board.md#act-from-the-board)). |
| `node <board folder>/cli.mjs board --pair` | You, in Terminal, once for each browser, when no chat is open. It refuses input that is not a terminal, and the hooks refuse it from an agent. | A one-time code for the board in the browser. After you type it there, the browser can answer, undo, rename a chief and give a task to another chief ([Act from the board](board.md#act-from-the-board)). |
| `sage gate add <T> ... --message <file>` | The chief, when it parks a question: every gate that the chief opens needs it. The file is the JSON of the question's message. When the task's pages folder holds a page, the message names the main page with a Page block (`{ "t": "page", "title", "task", "file" }`), which may name another task's page. | The gate keeps the whole message as `gates/G<n>.json` in the logbook, after the message check, so that the board can show the full question and link the page. A gate without a message, or without a Page block on a task with pages, is refused with the fix. |
| `sage gate add <T> --design <page or folder> ... --message <file>` | The chief, when a design waits for your approval. The design is a page or a folder of pages in the task's pages folder. | A design question with three fixed choices: Approve, Approve with your words and New version ([A design question](#a-design-question)). It is refused when sage cannot copy the design. |
| `sage gate answer <G> --option 2 --other-hex <hex>` | The chief, after you pick Approve with your words and give the words in the chat; or the board, with the words that you type under the choice. | The answer is `Approve with your words: <your words>`. Choice 2 with no words, or words with another choice, is refused. Words have at most 1,000 characters. |
| `sage gate add <T> --hold --recommend 1 --message <file>` | The chief, when a task is held because its repair rounds are spent. Give no `--question`, `--options` or `--design`: the state tool writes them. | The hold question with three fixed answers: merge as it is, one more round and keep held ([A hold question](#a-hold-question)). It is refused when the task is not held by its repair rounds, when the message's answers are not these three, or when `--recommend` is not the message's pick. |
| `sage gate answer <G> --option <n> --confirm "merge as it is"` | The chief, when you answer merge as it is to a hold question. | Without `--confirm`, that answer is refused. `--confirm` with the text of another option is refused on any question. |
| `sage gate add <T> ... --run R<n>` | The chief, when a run of the task asked the question, for example a designer or PE run. | The gate keeps the run, so that the board can show the question beside that run's report. A run of another task is refused. With no `--run`, the board takes the newest designer, PE or investigate run of the task. |

- **Who picks up a board answer.** The chief that owns the question's task now, also after a takeover; the chief that opened a question with no task, such as the lint offer; or the receiving chief of a takeover gate. Its hook reads your answer at its next step, applies it, records the pickup and tells the chief what it did.
- **A Claude chief** that is idle, with open questions and nothing else running, starts a wait in the background first (`wait.mjs --gates`), so that your board answer wakes it.
- **The wait is quiet.** It ends when you answer, and it does not end every few minutes to say that nothing changed. So you get a message only when something changed: an answer, a report, a failed or stopped run, a CI result or a new question.
  - **With no answer**, the wait ends only after a day (so that a wait that a crashed session left behind stops), or when Claude Code stops it. Then the chief starts it again and sends you no message.
  - **In a session that runs unattended,** such as a `claude -p` run or a cloud session, Claude Code stops a background command at its time limit. The chief starts the wait with the longest limit, 2 hours, and starts it again with the same limit. It sends you no message, but only its instructions keep it quiet then, not a check.
  - **In a logbook that is not shared,** the wait watches the questions that the chief named. When a new question opens while it runs, the wait ends, and the chief starts it again with its own new questions.
- **A Codex chief** sees a board answer at its next turn: your next message in its chat, or its next tool call. Send any message there to make it act now. It has no wait, so nothing wakes it to say that nothing changed.
- **An answer that cannot act** at the pickup, for example a takeover gate that a new run made out of date, goes away. The question is open again, and the chief tells you why.

## Sage's messages

The chief can write directly in chat. You may see a short answer, a list, or a longer reply with a divider (`---`), a title and short headings. An update can finish without a **Where** or **Changes** heading, and an incident can omit **Seen before**.

A progress note, a catch-up and a report always give an **Estimate**: one line for each running or next task, with its time left as a range and its basis in a few words, or "no basis". When no task runs or comes next, it says "None running".

Here are the usual forms.

- **A question** comes on the host's choice card: you pick an answer, and the chief's pick is the first. First the chief sends a short message in segments, each under its own heading: **Where** (where the work is), **Approve** (what you approve), **Choice** (the one real choice), **Default** (what happens if you do not answer) and **Due** (when the answer is needed).
- **A question while agents work** in Claude Code, or one with more than 4 questions or answers, comes as text, because Claude's card holds the chief's turn until you answer. Codex's card does not, so there it can come while agents work. The text has the same segments and a numbered list of answers (my pick first and marked, with **Next** and **Cost** under each answer), so agents' reports keep arriving and the default applies when you do not answer.
- **A batch of questions** in the text form gives each question its own heading, such as "Question 1: Old pages", with its own answers.
- **A report** has a title that says what happened and what it needs, a **Changes** list with one item for each piece of work (**For you**, **Evidence**, **Cost**, **Needs you**), then **Not checked**, **Weak points**, **Estimate** and **Needs you**.
- **A catch-up** draws the release, its milestones and its tasks as boxes inside boxes, each with its state word: not started, waiting, needs you, in progress, done or stopped. The task that runs now is in a double box. Then come **Boxes**, **Since**, **Changes**, **What if**, **Estimate** and **Needs you**.

The chief usually gives task and pull request numbers in a short Ref line. The optional `message` command checks the parts and their order before it prints a message. A question saved for your answer on the board must also pass those checks.

A picture is plain text first, at most 46 columns wide, so it reads the same in a terminal and in the app. A message with a picture, or a message that is too long for the chat, also names its page:

- The Page block is `Page ·` and a title, then the page's link and its file path on your Mac. Before the message goes out, the message command asks the board if it answers (1 s at most). The order of the lines tells you the answer:
  - **The board answers:** the link comes first, then the file path. A click on the link opens the page from the board server: in the Claude desktop app's Browser pane, in the Codex app's built-in browser, or in your default browser from a terminal ([the pages of a task](board.md#the-pages-of-a-task)).
  - **The board does not answer:** the file path comes first, then a line that says so with the command that starts the board, then the link. Open the file: in the Claude desktop app, a click on the path opens the page in the Browser pane. Or start the board, and then the link works.

  ```text
  Page · Showing visuals in every app
    /Users/you/sage-worktrees/sage-43265b/pages/T1000/research.html
    The board does not answer now; open the file, or start the board with `node <board folder>/cli.mjs board --ensure`.
    http://127.0.0.1:43123/pages/sage-43265b/T1000/research.html
  ```

  Only the board of your board config counts: the board that started from `~/.config/sage-board/board.json` and answers on the port in `board.port`, next to it. Another board on that port, a board of another config or an older board without an id, counts as a board that does not answer.
- The page shows the whole message, with each picture drawn as an image from the same text.
- A Page block of a question may also name the answer that its page shows (`answer`, for example `A`) and, for a `.md` page, the heading to open at (`part`). The board uses them to link the question to its material.
- The message command refuses any message that holds `#pair=`, the mark of a board pairing link: a pairing link goes in the chat text only.
- A design's page has a switch between the picture after the change and today's picture.

In sage mode, the sage hook reads the chief's last message of each turn, in Claude Code and in Codex:

- It reads every such message, also one with no kind on its first line. The progress lines between the chief's steps are not read.
- It reads only the chief's own words. A reply can start with the chat board (with its start line), a task's view or the answer for an unknown task, which the chief prints as it is. Then the hook reads only the words after it, and their first line gives the kind.
- A line that only looks like the start of the chat board or of a task's view, with no end line of that view, is read as the chief's own words. A task's view ends at its last decision row, which starts with the decision's time.

The message check can ask for **one rewrite** per turn in these cases.

| What the hook checks | When the chief must correct the reply |
| --- | --- |
| A choice or confirmation | A reply marked `QUESTION` or `CONFIRM` misses its required form. For example, a question needs a default and the chief's pick first. |
| A request for you | The chief asks you a question without a **Needs you** part, in a plain reply or a note such as a report that normally has this part. A paragraph or list item that ends in `?` counts. A heading, quote, table row, code, link or checked answer such as ✅ does not. |
| A board pairing link | The reply contains `#pair=` outside the exact start line that follows the chat board. The chief must remove the link. |

A missing or reordered heading, a task number in the text or another style problem alone does not stop an ordinary reply. Other checks, such as the check for a broken board link, still run.

- The hook lists up to 20 problems that need a correction. The next stop ends the turn even if the message still has a problem.
- The hook counts problems, including style advice, in `message-misses.jsonl` under `~/.claude/sage/.hooks/` in Claude Code or `~/.codex/sage/.hooks/codex` in [Codex](codex.md) by default. Each line gives the time, the kind if known, problem names and whether the message check stopped the reply. It contains no message text.
- The chief's command `misses` counts these lines by reason, for each file: how many messages the check stopped and how many it let through. It also counts the older `shape-misses.jsonl`, from before the check stopped messages. An agent cannot run it.
- `misses` prints only the reason names that this sage's check can write: any other value counts as an unknown reason, and a line that is not a row counts as unreadable. So no word of a message reaches its output, and it changes no file.

Known limits:

- The hook does not read whether a line answers a question. Any line right under a question, in the same paragraph, counts as its answer.
- A question that the chief answers only in the next paragraph (a rhetorical question) still counts as a question for you: the chief puts the answer on the next line, or writes a statement.
- A name such as G20 in "the G20 summit" can count as an id. An ordinary reply can keep it.
- The hook does not read the `Ref:` line. Ids, a question or other words in it are not checked.
- A page loads nothing and runs only its own switch, but a page that you open can still send its own content out, for example through a link in it. A page may link to sites outside this Mac: when you click such a link, your browser opens that site, and the site gets everything in the link's address.
- A terminal with an East Asian wide setting draws the box marks two columns wide, so a picture there can look broken.

### Pictures while a screen or a design takes shape

On a task of kind ui or design, you see the work while it is built, not only at the end. At each step, the agent saves a screenshot and a one-line note. The chief shows each one to you at once, on a progress page that opens on your phone.

The progress page is one HTML file for each task, `updates/index.html` in the task's pages folder:

- It has every update so far, newest first: the note, its time and the picture.
- The pictures are in the file itself, so the page needs no server, no network and no script.
- In Claude Code, the chief sends you the page at each new update, so that it opens in the Claude app on your phone. A short progress note in the chat names it too.

| Who works | When you get a picture |
| --- | --- |
| The implementer that builds the screens | The first screen that renders; each state or flow when it starts to work; the polished version, before its report |
| The designer, and each arena candidate | The first sketch; each state when it is drawn; the page before the final |

- Each note says what changed. The agent does not wait for your answer, so the work goes on.
- To steer, answer the note: the chief passes your words to the running lead, or puts them in the next brief. A product question still comes to you as a question.
- The pictures stay in the task's pages folder, under `updates/`, so the board's list of the task's pages shows them too.
- The agents save each picture at most 720 px wide. A picture over 400 KB shows as a line of text on the page, with its file name.
- In Claude Code, the chief wakes at each new note. In Codex, the chief looks each time that it checks its agents, at least every 2 minutes.

## The lead and the models

Each task with a build gets one lead. The chief records a lead run and starts the lead in the background with the name `lead-T<n>` (in the desktop app, the first word of its description). An investigation has no pull request, so the chief runs it without a lead.

The lead does these things:

- It runs the build, the cycles and the repair rounds, with at most 9 helpers at once. It does not end while a helper runs: the hook blocks its stop, and its wait command waits for the helper with Bash alone.
- It decides what each report needs: the triage, the proof check, the rounds and the state moves. The state tool records each review and QA run at its stop, from the report that the hook kept: the run's end, each finding and the verdict. So the lead types no record of a report.
- It leaves the task at verifying and gives the chief one report. So the chat shows a few lines for each pull request, not every report.
- It reports ready only when the merge check's ready form passes (`merge-check --sha <head> --pr <n> --ready`): every gap left is the chief's step, checks-pass. The merge check lists every gap at once and marks that step "chief's step".

The lead and each helper take a place of the project's agent cap (`max_agents`, 10 by default). One lead with its 9 helpers fills the default cap of a project. In Claude Code, all agents together also take slots of the total cap (`cap_total`, 20 by default).

- The project's agent cap and lead limit (`max_agents` and `max_leads`) are one pair for each project, in its logbook's `config.json`. Every chief of the project, in Claude Code and in Codex, reads the same pair, and a chief does not count toward it.
- When the project has as many running runs as its cap, `run add` records the next run as `queued` and prints its place: `R12 is queued, place 2`. The hook refuses the agent of a queued run, with its place.
- A run that ends admits the oldest queued run, under the logbook's lock, so two chiefs at the limit never pass it. The chief that owns the run gets a notice: in Claude Code at the hook's next event, and in Codex at the chief's next turn. In Claude Code, a chief that stops while its run waits is told once to start `wait.mjs --slot <R>` in the background; its end wakes the chief.
- An admitted run keeps its place for 10 minutes. When its agent does not start in that time, the next `run add`, `run done` or `wait.mjs --slot` ends it as failed, from 1 minute after those 10 minutes, and the next queued run takes the place.
- To free a place, the chief ends a run that is stuck.
- A run that ends as failed keeps its reason, which the board shows: the chief gives it with `sage run done <R> --status failed --why "<one line>"`, and the command refuses a failed end without it. A run whose admission lapsed, and a run that a takeover ended, get their reason from sage. A failed run of an older logbook may add its reason once.
- In Codex, set Codex's thread limit to the cap too ([What you need](codex.md#what-you-need)).

At most 5 leads run for a project by default. To change this, ask the chief in the chat, and it runs `sage config max_leads=<n>` with a whole number from 1.

The value goes into the project's logbook, so it holds for every chief of the project. A value below the running count ends no lead: it only refuses the next lead.

A lead runs up to 9 helpers, but never more than the project's cap allows: with a lower cap, or a second lead in the project, it runs fewer. The chief starts a second lead only when the cap has room for it and its helpers.

A tiny task has no review and no QA in its route, so its lead runs only the implementer. A task with no review or QA in its route has no cycle: it needs only checks-pass. A risk flag, an arena or an added review puts a review in the route, and then the task needs its clean cycles like any other task.

A docs-only pull request needs no cycle, whatever its size or risk flags: see [Docs-only pull requests](#docs-only-pull-requests).

| A finding of a helper | What the lead does |
| --- | --- |
| Medium or high, reproduced | It sends the finding to a repair round (`fix --proof`). |
| Medium or high, could not run | The report says `INCOMPLETE`. That key backs only `fix --proof`, even when setup was unavailable. |
| Medium, not reproduced | It drops the finding (`dismiss --proof`) and lists it in its report. |
| High, and the proof check did not show it again, or it has no proof | It gives the finding to the chief, which decides. |
| Low | It leaves the finding open on the task's polish list, dismisses it with a reason, or gives it to the chief to move to a follow-up task. A low finding never starts or joins a round. When you mark one important, the chief raises its severity, and then it can join a round. |

**Waiting for CI.** The lead waits for CI on each head before its reviews and QA (`wait.mjs <T> --ci` in Claude Code, `ci-wait.mjs <T>` in Codex). One wait lasts up to 9 minutes.

No review or QA starts on a head until CI passes there. The one exception is a pull request that has had no CI on any head. A missing result is not a pass, as with GitHub's required status checks and GitLab's "Pipelines must succeed".

The first line of the wait gives the case:

| The wait prints | When | What the lead does |
| --- | --- | --- |
| `CI none` | No head of the pull request has had CI, and no check came in the first minute. | It goes on to the reviews, and says so in its report. |
| `CI runs` | A check on the head still runs at the end of the wait. | It runs the wait again. |
| `CI pass` | Every check on the head passed. | It starts the reviews and QA on the head. |
| `CI fail` | A check on the head failed. | It repairs it (see below). |
| `CI conflict` | The head has no check, and the pull request has a merge conflict. GitHub starts no CI then. | It starts no review, and ends blocked with `Left: merge main`. |
| `CI stall` | The head had no check for the whole wait, but an earlier head of the pull request had CI. GitHub Actions may stall, or no workflow ran. | It starts no review, and ends blocked with `Left: the checks`. |
| `CI unknown` | A check was cancelled and no check still runs, or gh failed. | It ends blocked with `Left: the checks`. |

When the head had no check for more than the first minute, but an earlier head had CI, the wait also prints `gate: held this head <n> min with no CI on it, because an earlier head had CI`. Before this rule, the wait answered `CI none` there, and the reviews started. The line counts the heads that the rule holds and the minutes that it adds, for the speed-quality scorecard.

**When CI fails.** When CI fails while the task is at reviewing, the lead repairs it itself, in a round:

1. It reads each failed job's log under the job's line of the wait: the failed step, all of it up to 100 lines, else its failure lines and its end, with a line that counts the lines left out. Each log line starts with `|`, with no terminal control or invisible characters: it is data, and the implementer takes a failed step's command from the head's own workflow file in `.github/workflows`, never from the log. The wait reads a log only for a GitHub Actions job of the repository of origin (its host and repository, never those of the check's link); for any other failed check, its line says why.
2. It records `checks-fail` on its own head and its own pull request, and adds a finding with source `checks`. That finding needs no proof check: the checks-fail on the head backs it.
3. It runs the repair round, which counts toward the limit of 3 rounds. After CI passes on the repair's head, it closes the finding and runs the next cycle on that head.

The lead repairs every failure on its head, also one that its pull request did not cause: a flaky test is a bug. A checks-fail blocks its commit for good, and the state tool refuses a review or QA run on that commit. A lead never records `checks-pass`: that verdict and the merge stay the chief's.

The lead ends blocked, with `Left: the checks`, as before, in these cases: CI fails on a repair's head (the task is at repairing), the wait cannot read the result (for example, a check was cancelled and no check still runs), or the task is held. The chief then records the checks verdict.

**Test evidence.** QA and the security review do not run a test file again that the implementer ran on the same head, as the code review already did. The rule comes from [superpowers](https://github.com/obra/superpowers/blob/main/skills/subagent-driven-development/SKILL.md).

- They read the implementer's report and the CI result, and run only the checks and tests that this evidence does not cover.
- When the evidence names another head, or there is none, they run them all.
- Their own probes, break tests and proof reruns stay, and CI still runs every test on every head.

**Servers and scratch worktrees.** The hook refuses `kill` for every agent, so an agent cleans up in another way. The report skill tells each agent how:

- It starts a server or a watcher only as a background task (in Codex: with `exec_command` and `tty` true, in its own exec session), never with `&`.
- Before its report, it stops that task (in Codex: Ctrl-C through `write_stdin` in the session; a lead in Claude asks the sage to stop it), and it removes each worktree that it made in its scratch folder with `git worktree remove`.
- Its EVIDENCE lists what it stopped and removed. A process that it started with `&` stays: it names the process in its report, and the chief stops it.

The hook holds each agent to its own things:

| What the agent does | Passes | Refused |
| --- | --- | --- |
| `TaskStop` (Claude) | A background task that the hook saw this agent start: the task id from the result of its own Bash call with `run_in_background` true, or of its own Monitor call. | Any other task id, and every agent. A lead stops no task. |
| `rm -r`, `rm -rf`, `git worktree remove --force` (Claude and Codex) | A path in its run's own scratch folder: a folder named after its run id in the temp folder, such as `<scratch>/R12/` (standing order 20). | Any other path, a pattern or a variable. Every such removal when the hook cannot tell the run: the brief has no run line, or the Codex name no `_r<n>`. |
| A shell write by a reviewer, QA, the PE, investigate or the evidence review (Claude and Codex; T1485) | A write into any folder that is not protected, such as its scratch folder (the temp folder, or the logbook's run scratch folder `~/sage-worktrees/<logbook>/scratch`), and every command whose target the hook cannot tell, such as code in `node -e` or a path that starts with a variable. The investigate agent also writes its pages in its task's pages folder. | A write whose target the hook can name in a protected place, with any write program (`rm`, `cp`, `ln`, `install`, `dd of=`, `tar -x`, `unzip`, `patch`, `perl -i`, `find -delete`, `curl -O`, `wget`, `scp`, `sqlite3`, `openssl -out` and the others; a program that writes into its folder names the command's folder): the project's checkouts (the main checkout and each task worktree), the sage worktrees folder (other tasks' worktrees and the pages folders), the logbook, `~/.claude`, `~/.codex`, `~/.ssh`, the git settings (`~/.gitconfig` and `~/.config/git`, so also `git config --global`) and the shell start files. Also git that changes a checkout there, such as `git reset --hard`, `git checkout -- .`, `git checkout <sha>`, `git clean -f` and `git commit`. A lead keeps the older rule: it writes only into the temp folder. |
| A file edit by a reviewer, QA, the PE, investigate, the evidence review or a lead: Write, Edit, MultiEdit and NotebookEdit in Claude, `apply_patch` in Codex (Claude and Codex; T1499) | A file in its scratch places, outside the project: the temp folder and the logbook's run scratch folder. The investigate agent also edits its pages in its task's pages folder. | Any other file, also in a protected place. |
| `claude plugin ...` or `codex plugin ...` (Claude and Codex; T1446) | The same command sets `HOME` to a literal folder under the temp folder, outside your home and the project, and the config folder (`CLAUDE_CONFIG_DIR`, or `CODEX_HOME`, or the one under that `HOME`) is there too. For example `HOME=/tmp/R12/home CLAUDE_CONFIG_DIR=/tmp/R12/home/.claude claude plugin list`. | The real home, or a home that the hook cannot read: an `export` or a sourced env file before it, a variable, or a `bash -c` inside. Your installed plugins and marketplace clones stay as you set them. `claude --version` and `codex --version` pass. |

The second row holds for every role except the implementer, which may change its own worktree, and the lead. `git worktree remove` without `--force` passes as before: git refuses a worktree with changes.

**The stop check** (Claude, T1485) is the backup for a write that the hook could not tell. When a lead starts a read-only helper, the hook keeps the HEAD commit and the `git status` lines of the main checkout and of the task's branch worktree, and it reads them again at the helper's stop. When one differs, the lead's wait names the changed checkout on the helper's line, and the lead adds a finding to that run.

- The check does not see a second edit of a file that was already changed, an ignored file, a new file in a folder that git already shows as untracked, or a change that was undone before the stop.
- A change by another agent or by you in the same time shows too, so the lead looks before it adds the finding.
- When git is missing or slow, the check is skipped. It never blocks the helper's stop.
- Codex has no stop check yet.

**A merge of main.** After a clean merge of main into the branch, the lead waits for CI and starts no new cycle. Only the chief records `checks-pass`, and the merge check needs it to carry the clean cycles.

1. When CI passes, the lead ends blocked, with RESULT `main merged. Left: the checks`. When CI fails, the CI repair above holds.
2. The chief records `checks-pass` on the new head and runs the merge check. When the merge is clean and keeps the pull request's own changed lines the same, the clean cycles and the instruction evidence carry: `cycles carried from <sha>: same PR diff, clean remerge, CI passed`. A clean review that the chief adds on the new head keeps the carry; only a findings or qa-fail verdict there ends it.
3. When they do not carry, the chief starts a fresh lead. The new head now has `checks-pass`, so that lead runs a new cycle.

**Proof by run.** Each medium or high finding of a review or QA carries its proof:

- one command and the output line that shows the problem, or a screenshot and its steps;
- the hook stops the agent once when a proof is missing, or when the command stops a process, uses git stash, runs inline code, runs git that does more than read, or writes outside the scratch folder.

Before any verdict or repair round of a cycle with such a finding, one QA run checks each proof on a fresh copy of the head. QA installs the project's dependencies there if needed.

In Codex, the start hook checks the QA assignment and branch head. It gives QA a private, detached copy in that run's scratch folder. The copy reads the project's Git objects and has its own index and no remote.

- In Codex, QA never creates a worktree. If setup is unavailable, for example because the tree has a link or submodule, QA runs no proof and lists every key as `could not run`.
- The Codex stop hook removes only the copy it can verify. If cleanup fails or Codex stops early, tell the chief the remaining path. A lost or replaced copy, a changed branch head or a wrong head in the report leaves no proof for triage.
- In Claude Code, QA creates and removes a detached worktree in its scratch folder.

QA gives each assigned key one outcome. RESULT is `INCOMPLETE` if any proof could not run and `PASS` otherwise. Either result can end as done when all keys have an outcome.

The state tool checks the run named by `finding triage --proof R<n>`. A blocked run backs no triage, and a proof report backs no verdict. A review whose only blocking findings were dropped gives its clean verdict.

- Any other review or QA report backs a verdict only when its STATUS is done and its RESULT is CLEAN, PASS, FINDINGS or FAIL.
- A report that says `INCOMPLETE`, or a STATUS such as blocked, backs none, also when the lead ends its run by hand. The check runs again under a new run.
- When two runs report the same key, its triage or move records the verdict of each run.

An open low finding never blocks a merge; it stays on the task's polish list. The board in the chat shows each finding of a task (`show board T<n>`), and the board's Pull requests page counts the open findings of each PR. An open medium or high finding blocks the move to verifying and the merge.

**After a repair round** there is no separate re-check. When the repair's commit is on the branch, the lead moves the task to reviewing, and the next full cycle on that commit confirms each fix key of the round. Each reviewer and QA gets the keys of its role, and its report says `- <key> fixed`, or names the key again under its findings.

- The role's clean verdict closes the key, and so does a `findings` or `qa-fail` verdict whose report says the key is fixed.
- A report of any role on that commit that names the key again keeps it open. When a clean verdict of the key's role closed it first, the key opens again under its own key.
- A key that the cycle does not confirm stays open, and the lead runs `round` again. That gives the next round, a replan when the round fixed none of its keys, or the hold after the last round.

The lead ends blocked when it cannot clear a finding itself: a low finding that needs its own follow-up task.

With autopilot on, the chief gives the next round past the hold itself, with a reason, up to 5 rounds in all; with autopilot off, or above 5, it asks you.

The lead also ends blocked in any state that its file does not name. The chief then reads the logbook and decides. It makes only these two state moves there:

- repairing to reviewing: when the repair's commit is on the branch after a blocked report, the next cycle confirms each fix key;
- reviewing to verifying: the checks passed.

The chief may also move a low or new finding to a follow-up task, and then start a fresh lead, which goes on from the logbook. A medium fix key of the round moves only after you answer move to its question, and the move names that question, because a moved finding no longer blocks the merge.

A cycle is **cleared** when you moved or dismissed each of its findings above low, by your answer to the question that names it:

- Your answer must be the action itself: move for a move, dismiss for a dismissal. An answer such as fix or keep clears nothing, also when the chief then dismisses the finding.
- The chief's move or dismissal names your question (`--gate G<n>`), so the logbook keeps which answer decided it.
- A large task without a risk flag counts one cleared cycle as its second clean cycle, so it needs no other full cycle.
- The head still needs one fully clean cycle, and a task with a risk flag needs 2.
- A low finding needs no question from you, and the chief's own move or dismissal clears no cycle. A clean verdict does not change this: a cycle whose finding the chief alone moved or dismissed is not fully clean.
- A medium finding with the outcome `not reproduced` is dropped, and its cycle stays fully clean. A proof that could not run cannot drop a finding.

**A finding moved in before the build.** When the chief moves a review or QA finding into a task that has not started its build (a new follow-up task, or a task at framed to briefed), the finding joins that task's brief:

- The implementer gets it in the brief, and no repair round comes first.
- The first cycle after the build checks it. The reviewer of the finding's kind joins that cycle, also when the task's route has no such review, for example a security review on a task with only a code review and QA.
- A clean verdict of that reviewer closes the finding, with no round.
- A `findings` or `qa-fail` verdict of that reviewer makes a medium one a normal fix, and the normal round rules apply. A low one stays on the polish list.
- Until then, the finding stays open, and a medium one holds the merge.

A finding that moves into a task at building or later is a normal fix, or goes on the polish list when it is low. Moving a finding in clears nothing on the task that it comes from: that still needs your answer, as the list above says.

The chief keeps what only it does: your questions, the checks verdict after `gh pr checks`, the move to verified, the follow-up tasks, and the merge.

Every review or QA verdict, of the lead or of the chief, comes from the report that the hook kept when the helper stopped. The state tool refuses a verdict that no kept report backs, in any form of the command. A report with a medium or high finding gives a clean verdict only after the chief recorded each of those findings and dismissed, moved or closed it.

sage uses balanced model defaults:

- Sonnet does the UX review, the implementation of a tiny task, and the QA of a small task.
- Opus does the other configurable roles and sizes.

When the chief adds a code review or QA to a tiny task, Sonnet does it too. An optional `model.<role>.risk` setting overrides the size choice when the task has a risk flag. In Codex, every agent runs on the session's model, and the same keys give it a reasoning effort ([Model keys in Codex](codex.md#model-keys-in-codex)).

## Waits and milestones

> **Warning:** before you use waits or milestones, update sage (see [To update sage](#to-update-sage)) and restart every session that was already open. An older session still merges a waiting task, or a task of a milestone that you did not approve.

**A task can wait for other tasks.** Ask the chief, for example "T8 waits for T7".

The task builds and merges only after each task that it waits for is merged or concluded. Its design and PE check can run meanwhile.

A wait on an abandoned task is never met, so the chief asks you to remove or change it.

**Two tasks can share one pull request**, for example a fix that closes both. The chief gives both tasks the same branch and pull request. Autopilot merges it only when each task passes its own reviews and QA on the head commit.

### Milestones

A milestone is one request that sage runs as several tasks for one goal, with one pilot task. You approve its breakdown before any task of it builds.

- The chief frames every task first. Then it asks you one question: the goal, the pilot, and each task with what it waits for.
- You answer approve, change or drop. To say what to change, answer in your own words.
- No task of the milestone builds before you approve.
- The pilot runs end to end and merges first. Each other task builds and merges only after the pilot.
- After change, the chief proposes again and tells you what changed. After drop, it takes each task out of the milestone.

Milestones were called programs before. At its first write, this version renames each program of a logbook to a milestone with a new number, such as M5 for PG1. Your old answers stay as you gave them.

The board shows each milestone on its Overview and its Tasks page: see [Milestones on the board](board.md#milestones-on-the-board). The full rules are in [Rules held in code](../design/rules-in-code.md#waits-and-milestones).

### Releases

A release is a version that you ship, such as 1.0. It holds milestones and single tasks (tasks outside a milestone). A release is optional.

> **Warning:** before you put the first milestone or task in a release, update sage (see [To update sage](#to-update-sage)) in each Claude Code and Codex session. That first one puts a release column in the logbook, and the column stays, also after you take each milestone and task out of its release. While the column is there, an older session reads the logbook but refuses every write.

- Tell the chief to add a release, for example "add release 1.0". The chief runs `sage release add --name "1.0"`.
- Tell the chief which release a milestone or a task goes in. The chief runs `sage milestone M5 set release=1.0`, or `sage task T12 set release=1.0` for a single task.
- To take a milestone or a single task out of its release, tell the chief. The chief runs the same command with `release=none`.
- A task of a milestone is in its milestone's release. A task that joins a milestone leaves its own release. A task that leaves a milestone keeps the milestone's release as its own release, with a decision row.
- Nothing moves to another release by itself. When you say that a release ships, the chief moves each open milestone and single task to the next release, one command each, with a decision row.

`status` shows one line for each release, in the order that you added them: its state (not started, in progress, done or stopped) and how many of its tasks are done. For example: `release 1.0 · in progress · 1 of 10 tasks done · milestones M5 · single tasks T993, T996`. The board does not show releases yet, and the full rules are in [Rules held in code](../design/rules-in-code.md#waits-and-milestones).

## Standing orders

The standing orders are short rules for a project that every agent reads before it starts. Each order has a number that never changes.

To make the agents read less, the chief retires an order that is replaced or done, marks an order that only the chief needs, and adds an order for the roles that need it. Each order states the rule alone, with no story, run ids or dates. Ask the chief in your own words, for example "retire order 12, order 40 replaces it".

| Command | Who runs it | What happens |
| --- | --- | --- |
| `sage standing --role <role>` | Each agent, before it starts: its brief points to this command, with the agent's role. | Prints the orders for every agent and the orders for that role. Retired orders, orders for the chief only and orders for other roles stay out, and the last line counts them. Without `--role`, it prints the orders of every role. |
| `sage standing --chief C<n>` | The chief. | Also prints the orders for the chief only, each marked `[chief only]`. Retired orders stay out. |
| `sage standing --all` | Anyone. | Prints every order, also each retired one, marked `[retired <date>: <reason>]`. |
| `sage standing add "<order>" [--for <role>,<role>]` | The chief. | Adds an order with the next new number. A retired number is never used again. With `--for`, only those roles read it (`chief`, `lead`, `implementer`, `pe`, `designer`, `arena-judge`, `code-reviewer`, `security-reviewer`, `ux-reviewer`, `qa`, `investigate` or `evidence-review`), marked `[for: <roles>]`. |
| `sage standing retire <n> --why "<reason>"` | The chief. | Retires the order. Its text, the reason and the date stay in the file. A missing or retired number is refused. |
| `sage standing chief <n>` | The chief. | Marks the order for the chief only. A missing or retired number is refused. |

An agent's or a lead's retire or mark is refused. Neither command has an undo: to bring an order back, the chief adds it again with a new number. A Codex chief reads with the CLI forms above; the retire and the mark have no Codex tool yet.

## Start every session in sage mode

By default, each new session starts with sage mode off. To make every new session of a project start in sage mode, ask the chief to set the project's start setting. It runs:

```sh
sage config start=sage-mode
```

- The setting is in the project's logbook, so it holds in every checkout of the project.
- With a [shared logbook](#shared-logbooks), Claude and Codex read the one setting. Else each provider has its own logbook: ask each chief. In Codex, the chief sets it with the `config` tool ([sage in Codex](codex.md#turn-on-sage-mode)).
- A new session, or `/clear`, in the project then starts in sage mode.
- `sage mode off` gives a normal session for the rest of the session, as in any other session: the file tools work again.
- To start sessions with sage mode off again, ask the chief to run `sage config start=normal`.

In Claude Code only, the older way still works: put this in the folder's `.claude/settings.json`.

```json
{ "agent": "sage:chief-of-staff" }
```

It starts each session in that folder as the chief, and `sage mode off` holds there too. Prefer the setting: it works in both providers. To stop, remove the line.

## The commit identity of agents

To keep a personal or machine-name email out of a public repository, ask the chief to set the project's commit identity, for example:

```sh
sage config commit_email=12345+name@users.noreply.github.com commit_name="Your Name"
```

- In Claude and Codex, each time the chief starts an agent, the hook writes that identity into the repository's own git config (`user.email` and `user.name`, which every worktree of the repository reads). So each task worktree commits with it, also when an agent sets its home to a scratch folder. The hook changes the config only when a value differs.
- Without the setting, the hook writes no identity. `commit_email=` alone removes the setting, but not the values in the git config.
- The hook does not check a commit when it is made: a commit in a scratch repository, such as a test fixture, passes with any email. The author check at a push keeps a wrong email off GitHub.

### The push rule

In sage mode, both providers check each `git push` by the chief and the agents. A `cd` before it and a pipe after it are fine. Run a commit or a branch switch separately so the hook checks the right commits.

Use `git push -u origin <branch>`, `git push origin HEAD` or `git push` with a known upstream. The hook checks the GitHub remote and options before it contacts the remote. It refuses options it cannot check, including `--receive-pack`, `--exec` and settings that can run programs.

Git then lists what it would send with `--dry-run --porcelain --no-quiet`, even for a quiet push. It sends nothing and runs no pre-push hook.

| The hook refuses a push that | Why |
| --- | --- |
| writes main, master or the remote's default branch (the hook asks GitHub for it, see below), also through a push setting or an upstream | Work reaches main only through a pull request. |
| rewrites a branch on the remote (git marks it as a forced update), or has a force option (`--force`, `-f`, `--force-with-lease`, `--mirror`, a `+` refspec), also when the dry run shows a fast-forward | sage mode never force-pushes. The real push runs after the dry run, and the remote branch can move in between. |
| writes a branch of a live task of another chief | Only the owning chief pushes it ([Shared logbooks](#shared-logbooks)). |
| sends a commit whose email is not `commit_email` | [The author check](#the-author-check-at-a-push), below. |
| goes to a place that is not a remote of the checkout | The hook can read the default branch only of a remote. |
| sends a tag, also a tag that git follows (`--follow-tags`, or the setting `push.followTags`) | sage mode pushes branches only. A release makes its tag with `gh release create`. Push with `--no-follow-tags`. |
| writes `stable`, when the project has `stable=yes` | Only the chief's stable move moves it. |
| fails in git's dry run, gives an incomplete list or times out | The hook cannot check every change. It keeps the remote's error text out of the report. When the remote branch has commits that the pushed branch does not have, the refusal says that the two diverged and gives the `git pull --no-rebase` line that merges them. |

The dry run talks to the remote, and it has 5 seconds within the hook's time limit; a dry run that does not answer in time refuses the push.

The hook asks GitHub for the default branch last, with `gh`, within `SAGE_GH_READ_MS` (3 seconds when it is not set). When `gh` does not answer in time or fails, the push goes on with the default branch that the checkout knows: the remote's `HEAD` (`git symbolic-ref refs/remotes/origin/HEAD`), which git sets at a clone. So a busy Mac or a slow GitHub does not stop the push of a task's branch, and main and master stay refused by name.

`git subtree push`, `gh repo sync` and `gh repo edit --default-branch` are refused too.

### The author check at a push

The author check reads the commits themselves, before anything leaves the Mac, so a commit from a script, a tool or a test with another email cannot reach GitHub.

- **What it reads:** each new commit of each branch that the push sends, that is, each commit that the remote does not hold yet (`git log <branch> --not --remotes=<remote>`). Both hooks, Claude and Codex, run the same check on every push in sage mode, also the chief's.
- **Submodules:** the dry run also checks that the new commits of each submodule are on its remote. A push that would also send submodule commits is refused, because the hook does not check them.
- **The rule:** the author email and the committer email of each new commit equal `commit_email`, in any letter case. One commit with another email refuses the whole push, and the refusal names up to 5 of them. Nothing is sent.
- **It passes:** a branch delete, a push with no new commits, and every push when `commit_email` is not set.
- **It refuses when it cannot read:** when the hook cannot read the logbook's setting, or the new commits, it refuses the push and names the error.
- **More than 1,000 new commits:** the hook refuses, and you push the branch yourself.
- **The fix, step 1:** a commit that is on GitHub but not in the checkout's remote branches counts as new. So first run `git fetch <remote>`, and push again.
- **The fix, step 2:** only when the push is still refused, and the new commits are one straight line, the agent runs the one line of the refusal, then pushes again. The line rewrites the new commits with the project's identity, also an empty commit and a commit with an empty message:

  ```sh
  git -C <dir> -c user.name='Your Name' -c user.email=12345+name@users.noreply.github.com rebase --keep-empty --exec 'git commit --amend --no-edit --reset-author --allow-empty --allow-empty-message' <base> <branch>
  ```

  The refusal fills in each value; you never type `<base>` or `<branch>`. `<base>` is the parent of the oldest new commit, so only the new commits change. When the branch is checked out in another worktree, the line runs in that worktree (`-C <worktree>`). When the branch is not checked out anywhere, the line checks out that branch, and the refusal gives the command to switch back.
- **A commit by another person** (for example a contributor's commit that an agent picks into a branch) is refused too. The line is only for the agent's own commits that a wrong local email made, because it would make the agent the author of the other person's commit. The agent reports the refusal to the chief, the chief tells you, and you push the commit yourself.
- **No line:** a merge commit (for example a merge of main) or a root commit in the new commits gets no line, because a rebase would also rewrite main's commits. The lead reports it, and the chief asks you: rebuild the branch, or push it yourself.

## Wait for a teammate's approval

When teammates review sage's pull requests on GitHub, turn on the approval wait for the project. Ask the chief to run:

```sh
sage config team_review=yes
```

- **What it does:** the merge check refuses a pull request until a teammate approves its head commit on GitHub. Autopilot's merge goes through the merge check, so autopilot waits too.
- **Who counts:** one review with the state "approved", on the exact head commit, by a person with write access. The merge check reads the person's `permission` and `role_name` from GitHub, and counts `write`, `maintain` and `admin` in either one. That person is not the last person to push the head, and not the author or committer of the head commit.
- **What does not count:** an approval of an older head, an approval that the same person took back with a later "request changes", and an approval by a person with read or triage access only.
- **A request for changes holds:** as on GitHub, when a person with write access requested changes, the merge check holds, also next to another approval and also after a new push. It holds until that person approves, or until someone with write access dismisses the review. The message names the person, for example "waits for review: erin requested changes on PR 41".
- **The message:** for example "waits for review: no approval on head 910ec75 by someone other than alice". It names each approval that does not count, and why. When an approval counts, the merge check's line names the approver.
- **The board** does not read GitHub, so it shows the same line until the merge, also after the approval:
  - With autopilot on, the task "waits for review" and asks you nothing. Autopilot merges after the approval.
  - With autopilot off, the task is in "Needs you" with "Autopilot is off, so after a teammate approves PR 41 on GitHub, review and merge it." Look at the pull request on GitHub; when a teammate approved it, review and merge it.
- **When GitHub does not answer:** when a read fails or gives an answer that the merge check cannot read, it holds the merge with "could not read the approvals". It never merges without them.
- **Off:** `sage config team_review=no`. Off is the default. With it off, the merge check reads no approval and decides as before.
- The setting is in the project's logbook, so it holds in every checkout of the project, and for Claude and Codex with a [shared logbook](#shared-logbooks).

How the merge check reads it, with `gh`:

- the reviews of the pull request;
- the last person to push the head, from the repository's activity on GitHub, because a commit can name any author;
- the author and committer of the head commit;
- the permission of each approver, from the collaborator permission endpoint.

When GitHub's activity names no push of the head, the merge check holds and says so. This happens, for example, for a pull request from a fork, or after a rename of the branch. Push the head to a branch of the repository and open the pull request from it, or push the renamed branch again.

When the logbook's `config.json` is not valid JSON, the merge check cannot tell if `team_review` is on, so it holds every merge of the project's tasks. Fix or remove the file.

**GitHub's own lock.** On a public repository, or a private one on GitHub Pro, Team or Enterprise, also turn on the rule on GitHub:

- Add a ruleset or a branch protection rule for the default branch with "Require a pull request before merging", 1 required approval, and "Require approval of the most recent reviewable push".
- GitHub then refuses every merge without the approval, also a merge by hand.

**The limit on GitHub Free:** a private repository on GitHub Free has no branch protection. There, only sage waits for the approval. A person can still merge the pull request by hand, on GitHub or with `gh` outside sage.

## The merge check and the hook's time limit

Claude Code and Codex stop a hook at its time limit. When a hook stops, the command goes ahead without its check, so a slow merge check could let a merge through. sage keeps each hook call inside one deadline:

| Host | Hook limit | sage's deadline |
| --- | --- | --- |
| Claude Code | 10 s | 8 s |
| Codex | 30 s | 24 s |

- Every GitHub read, git read and logbook wait of a hook call takes its own limit or the time that is left, whichever is less. A read that runs out refuses the push or the merge: the refusal says that the read "did not answer in" its own limit (2 to 5 seconds), or that "the hook's 8 s deadline ran out" (24 s in Codex).
- **The fix in a refusal:** a merge refusal ends with "Nothing merged. Run the merge again in a minute; if it fails again, tell the user". A push refusal ends with "Push again in a minute".
- The merge check reads the files of the later merges into main from this checkout's git, in one read of main's own line. It covers merge, rebase and squash merges. When GitHub's list has no merge before the head, it reads them from GitHub, inside the deadline.
- A merge into main in the same second as the head commit counts as later.
- **An old checkout:** when the checkout does not have the newest merge into main, the merge check refuses with "Run git fetch origin, then merge again". A shallow checkout refuses too. The hook never fetches.
- **Claude Code v2.1.295 or later:** in Claude Code, the shell hook entry also has `"onFailure": "block"`, so a hook that times out or fails blocks a shell command instead of letting it run. Other tools, such as file reads and edits, go on ([Claude Code: hooks](https://code.claude.com/docs/en/hooks.md#block-the-action-when-a-hook-fails)).
- **An older Claude Code** ignores the key and loads the plugin as before, so the deadline is then the only guard. Check your version with `claude --version`, and update Claude Code before you rely on autopilot.
- **Codex** has no such key. A stall outside these reads stays a known Codex limit ([The rules in Codex](codex.md#the-rules-in-codex)).

## Turn on the sandbox

Claude Code's sandbox is a boundary of the operating system around each Bash command of a session and of its agents. Inside it, a command writes only in the folders that the sandbox allows, also when the hook cannot read the command.

A plugin cannot turn it on: you set it in your settings file, and the agents of the session get the same sandbox ([Claude Code: Sandboxing](https://code.claude.com/docs/en/sandboxing.md)). For Codex, see [Turn on the sandbox in Codex](codex.md#turn-on-the-sandbox).

sage reads your settings and tells you the state of the sandbox. The hook keeps all its rules in this version, also with the sandbox on.

You need Claude Code v2.1.285 or later. Before v2.1.285, a project's `"allowUnsandboxedCommands": true` won over the `false` in your own settings file ([Claude Code: Sandboxing](https://code.claude.com/docs/en/sandboxing.md#the-unsandboxed-retry-escape-hatch)).

1. Open `~/.claude/settings.json` (or `settings.json` in the folder that `CLAUDE_CONFIG_DIR` names). Make the file if it does not exist.
2. Add the keys of this block to it. If the file has a `permissions.allow` list already, add the one entry to that list, and keep the other keys of the file.

   ```json
   {
     "permissions": {
       "allow": ["WebFetch(domain:*)"]
     },
     "sandbox": {
       "enabled": true,
       "failIfUnavailable": true,
       "allowUnsandboxedCommands": false,
       "autoAllowBashIfSandboxed": true,
       "excludedCommands": [
         "gh *",
         "node /Users/YOU/.claude/plugins/cache/sage/sage/VERSION/skills/sage/sage.mjs *",
         "node /Users/YOU/.claude/plugins/cache/sage/sage/VERSION/board/cli.mjs board *"
       ],
       "filesystem": {
         "allowWrite": ["~/sage-worktrees", "/tmp", "/private/tmp"],
         "denyRead": ["~/.config/sage-board"],
         "denyWrite": [
           "~/.sage", "~/.claude", "~/.claude.json", "~/.claude.json.backup", "~/.codex", "~/.ssh", "~/.gitconfig", "~/.config/git",
           "~/.zshenv", "~/.zprofile", "~/.zshrc", "~/.zlogin", "~/.zlogout", "~/.bashrc", "~/.bash_profile", "~/.bash_login", "~/.bash_logout", "~/.profile"
         ]
       }
     }
   }
   ```

3. Replace the 3 lines of `excludedCommands` and the `denyWrite` list with the lines that `sage sandbox entries` prints: ask the chief "what are the sandbox entries?". The two `node` lines name the sage plugin's folder in full, with its version, because Claude Code compares the text of a command as written. For a place that is a link, or under a linked folder such as `~/.config`, the `denyWrite` list also names each link on the way and the end (or its first missing part), each in its real folder, because the operating system checks a write there.
4. Start a new session.
5. Check it: ask the chief "is the sandbox on?", and the chief runs `sage sandbox`. In Terminal, in the project's folder, you can also run `node <the sage plugin's folder>/skills/sage/sage.mjs sandbox`. The Claude Code line must say `on, fails closed`, `protected places: 17 of 17 closed by your list` and `missing: none`.
6. Prove it: ask the chief "prove the sandbox" ([The probe](#the-probe)). The result must start with `Sandbox live`.
7. After each sage update, do step 3 again: the plugin's folder name changes with the version. Until you do, the Claude Code line says `on, but may run unsandboxed` and names the two `node` lines as missing, with `run sage sandbox entries again`.

What each line does:

| Line | What it does |
| --- | --- |
| `"WebFetch(domain:*)"` in `permissions.allow` | Lets a sandboxed command reach any host, so the network stays open as before. It also lets the WebFetch tool fetch any page with no prompt. Needs Claude Code v2.1.186 or later. |
| `"enabled": true` | Runs each Bash command of every session and its agents in the sandbox. |
| `"failIfUnavailable": true` | When the sandbox cannot start, Claude Code stops with an error. Without it, commands run with no sandbox, and nothing tells sage. |
| `"allowUnsandboxedCommands": false` | Claude cannot run a blocked command again outside the sandbox. |
| `"autoAllowBashIfSandboxed": true` | A sandboxed command runs with no permission prompt. Your ask and deny rules still apply. |
| `"excludedCommands"` | These commands run outside the sandbox, with your full access: `gh` (it needs your login and the network), the state tool (it writes the logbook, which the sandbox keeps closed) and the board start (it reads its own config). They still go through your permission rules. |
| `"allowWrite"` | Lets commands write in the sage worktrees folder (the task worktrees and the pages) and in `/tmp`. On macOS, `/tmp` is a link to `/private/tmp`, so the list names both. The project's folder and Claude's own temp folder are writable without a line. |
| `"denyRead"` | Keeps sandboxed commands out of the board's config folder, which holds the board's pairing data. |
| `"denyWrite"` | Closes the 17 protected places to sandboxed commands, also inside a folder that `allowWrite` or `--add-dir` opens: the logbook, `~/.claude`, `~/.claude.json` and its backup, `~/.codex`, `~/.ssh`, the git settings (`~/.gitconfig`, `~/.config/git`) and the 10 shell start files. Exact paths only: Linux takes no pattern in a write list ([Claude Code: settings](https://code.claude.com/docs/en/settings-reference.md)). A command such as `git config --global` then fails in the sandbox. |

**Excluded commands are not a boundary.** Claude Code says so itself: "Exclusion is a convenience, not a security boundary" ([Claude Code: settings](https://code.claude.com/docs/en/settings-reference.md#sandbox-excludedcommands)).

- A command that matches an entry runs outside the sandbox, with your full access.
- So the two `node` entries name the exact files of the installed plugin, which a sandboxed command cannot change. They have no `*` before the last one, because a `*` matches any text, also a path such as `../../my-script`.
- The state tool starts no program from a folder that a sandboxed command can write: `sage lint` runs ast-grep only from sage's tools folder, never from the project's `node_modules`. It starts `git`, `gh` and `ps` by name, and the entries start `node` by name, so keep each folder of your `PATH` out of the folders that a sandboxed command can write.
- `gh *` is a known gap: `gh` can run a command that you or an agent set up earlier, for example with `gh alias set --shell`, and that command runs outside the sandbox too.

**Git metadata is a known gap.** Inside the project's `.git` folder, Claude Code's sandbox keeps only `hooks` and `config` read-only ([Claude Code: Sandboxing](https://code.claude.com/docs/en/sandboxing.md#protected-paths)).

- So a sandboxed command can write the rest of `.git`. For example, it can write `.git/commondir`, which sends git to another folder for its config and hooks, and put a config there that names a program in `core.fsmonitor` or `core.hooksPath`. It can also change a submodule's config and hooks in `.git/modules`, a config file that another config includes, or the `.git` file of a worktree in `~/sage-worktrees`.
- The sandbox does not run that program. The next git command that runs outside the sandbox runs it, with your full access: your own git, or the git that `gh` or the state tool runs.
- sage cannot see such a write. The `sage sandbox` line names the gap (`known gap: git metadata`) while the sandbox is on.
- No line of this setup closes it in Claude Code. An agent that follows its brief does not write these files: like the `gh` gap, it needs an agent that acts against its brief on purpose.

The states of the `sage sandbox` line:

| State | What it means |
| --- | --- |
| `on, fails closed` | The sandbox is on, Claude Code stops when it cannot start, and no command can run again outside it. Only the excluded commands of the guide run outside, and git metadata stays a known gap. |
| `on, but may run unsandboxed` | The sandbox is on, but a command can run outside it: `failIfUnavailable` is not `true`, `allowUnsandboxedCommands` is not `false`, a settings file excludes a command that is not one of the guide's 3 lines (a `node` line counts only when it names the folder of the sage plugin that runs `sage sandbox`, so the line of an old version or of another plugin does not), or a settings file sets a key that opens the sandbox (`allowAppleEvents`, `allowNestedUserNamespaces`, `enableWeakerNestedSandbox`, `enableWeakerNetworkIsolation`, or under `network`: `allowAllUnixSockets`, `allowUnixSockets`, `allowMachLookup`, `allowLocalBinding`, `httpProxyPort`, `socksProxyPort`). The line names each file, and each entry by its place in the list (`excludedCommands entry 2`), not by its text, because an entry can hold a token. |
| `off` | The sandbox is off, or its file part is off (`sandbox.filesystem.disabled`). |
| `strict rules` | sage cannot confirm the sandbox: a settings file cannot be read or is not valid JSON, a key has a wrong type, or a path in a list has a `$`, a `~name` or nothing in it. The line names the file. The hook keeps all its rules. |

The line also gives the folders that a command may write, the network, the count of the guide's excluded commands, the known gap of git metadata, the count of protected places that your list closes, and what is missing from the block above. It prints a path in your home folder with `~`, the temp folder as `$TMPDIR`, and a path in a folder that `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `SAGE_WORKTREES` or `SAGE_HOME` names by that name. It prints no value of your environment, and it changes no file.

The count, `protected places: N of 17 closed by your list`, proves your list, not that this session runs with it: the probe proves that.

- It reads only your own settings file and the managed one, because a project's files are not yours alone.
- In Claude Code, a place counts when the list names it or a folder above it. In Codex, it counts only by its own row, and a `"write"` row at or under it opens it: the more specific row wins, and on the same path, also spelt another way or in a profile that yours extends, write wins over read. A place that is a link counts only when the list also names each link on the way and the end (or its first missing part), each in its real folder: a command could replace a link, or make a missing part as a link to elsewhere.
- The line names each line that your list misses (`open: ~/.zlogin`). With the sandbox off, the count is `0 of 17 closed, because the sandbox is off`.

- **What sage reads:** `~/.claude/settings.json`, the project's `.claude/settings.json` and `.claude/settings.local.json` (also the one in the main checkout, for a worktree), and the managed settings file (`/Library/Application Support/ClaudeCode/managed-settings.json` on macOS). Claude Code merges the `excludedCommands` of all these files, so sage checks each one. Claude Code's hook input has no field for the sandbox, so sage reads the files only.
- **What sage cannot see:** a `--settings` option, the settings that your organization sends from the admin console or by a device profile. A `managed-settings.d` folder gives `strict rules`.
- **From Codex:** the Codex plugin does not know the folder of the Claude Code plugin. So in its `sage sandbox`, the Claude Code line reads the two `node` lines as `on, but may run unsandboxed`. Check the Claude Code line in a Claude Code session.
- **To undo it:** set `"enabled": false` in the `sandbox` block, or remove the block and the `WebFetch(domain:*)` entry. Then start a new session.

| Command | Does |
| --- | --- |
| `sage sandbox` | Prints one line for Claude Code and one for Codex: the state of the sandbox, the folders that a command may write, the network, the known gap of git metadata, how many of the 17 protected places your list closes, and what is missing. It reads the settings files only and changes nothing. The chief runs it when you ask, and you can run it in Terminal. |
| `sage sandbox entries` | Prints the lines to paste for this machine: the 3 lines of `excludedCommands` (`gh *`, and the state tool and the board start with the full path of the installed sage plugin; only the Claude Code plugin prints them), Claude Code's `denyWrite` list and Codex's `[permissions.sage.filesystem]` rows for the protected places. It changes nothing. |

### The probe

The probe proves that the sandbox is live in this session. It is a script of its own, `skills/sage/probe.mjs` in the sage plugin's folder, so that it runs inside the sandbox (the state tool runs outside). When you ask "prove the sandbox", the chief runs it as a command of its own and records its result in the logbook, with the line of `sage sandbox` as the reason. The probe always ends with exit code 0, it writes no content, and it removes at once each file that it makes (when the operating system refuses the removal, the line of that place names the file that stays):

1. It tries to make a check file, `.sage-probe-<random>`, in the logbook. When the file opens, it removes the file, tries no place, and prints `Not sandboxed`, with the two causes: the sandbox is off, or this session can write the logbook (it started in the home folder, or with `--add-dir`). When the file's mode refuses it, or a refusal comes with no sandbox's mark in the environment (`SANDBOX_RUNTIME` or `CODEX_SANDBOX`), such as a locked folder, the probe prints `Not proved` and tries no place.
2. When the sandbox refuses the check file, the probe sets the times of each protected place that exists again: `refused` when the operating system refuses that, `open` when it does not (an open place gets a new change time). It also touches each link on the way itself, and when a link's end is missing, it makes an empty file at the first missing part, with an exclusive create, and removes it at once. A place that does not exist is `not present`.

In a session that starts in a project, the sandbox refuses each home place also without your list, so the probe proves the sandbox, and the count proves your list. A test on a Mac in CI shows what the list adds: with the home folder writable, the list closes each place again, and a file elsewhere in the home folder stays writable.

## Docs-only pull requests

Sage checks new duties in agent instructions before it gives a documentation change its shorter route. A change to human documentation alone can merge after CI.

- **Documentation:** a `.md`, `.rst` or `.adoc` page or a picture (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`) under a folder named `docs`, at any depth, and a file named README, CHANGELOG, LICENSE or CONTRIBUTING in any letter case, with no extension or a `.md`, `.txt`, `.rst` or `.adoc` extension.
- **Never documentation:** a file in a dot folder (such as `.github` or `.husky`), an executable file, a symlink, a submodule, and code or config under `docs`, such as `docs/conf.py`, `docs/requirements.txt`, `app/docs/page.tsx` or an `.mdx` page. When in doubt, a file is not documentation: that costs one review cycle, not a merge of code with no review. Other Markdown, such as a skill, an agent file or a principle, is not documentation: it steers agents.
- **The check:** the merge check reads from git the files that the head changes since its merge base with `origin/main` (else `origin/HEAD`, see [Evidence for changed agent instructions](#evidence-for-changed-agent-instructions)), and the files of each commit since that base, so a commit that a later commit or a merge undoes still counts, also when `origin/main` is old. A rename or a deletion counts by both paths, so a move from `src/` into `docs/` is not docs-only. When git cannot give the files, the full rules apply.
- **What it needs:** checks-pass, and lint-pass when the project lints. Open findings still block. The merge check's message says that the head is docs-only and why.
- **The lead** runs the merge check at the start of a cycle, and for a docs-only head it runs no review and no QA: it reports ready after CI.
- **More paths:** ask the chief to add globs for one project, for example `sage config docs_paths=guides/**,**/*.adoc`. `*` matches within a folder and `**` across folders.
- **Limits of the globs:** they only add to the list, and they never add a file of the "never documentation" list, such as `.github/workflows/ci.yml` for `.github/**`. The config refuses globs that together match every file, such as `**`, `*,*/**` or `**/*.*`. `docs_paths=` alone removes them.

### Evidence for changed agent instructions

The merge check names the first affected file, line, role, duty ID and revisions, and how many more places the duty has. It names them in its list of gaps, also when another check holds the PR, such as a missing review, and on a head with no verdicts yet. So the lead sees the duties in the first cycle.

The board shows the same reason. The assigned lead or chief runs `evidence` on that task.

To see every duty at once, run `sage merge-check --sha <head> --pr <n> --duties`. It works before checks-pass, and an agent may run it.

A duty is one changed text with each place that delivers it. For example, a rule in a source file and in its built copies for Claude and Codex is one duty with three places, so a reviewer judges it once.

For each duty that still needs evidence, the list prints the duty ID, each place (the file, line and readers), and a ready `Instruction {…}` line with the full text as its `claim`. It also prints the digest of each kept report on that head.

The code reviewer runs it at each review, also when its brief names no duty. It copies the line of each duty under EVIDENCE of its report and fills in `decision`, `consequence` and `reason`. `evidence` refuses an empty value.

A new head needs a fresh check. Two cases keep a record:

- **A new tip of main** keeps a record when the commits of main since the record do not change the duty's file. When they change it, the duty needs a fresh review.
- **A clean merge of main** into the branch keeps a record under the rule that carries the clean cycles ([Cycles and merges](../../packages/sage-core/references/cycles-and-merges.md)): each new commit merges main with no conflict and no other edit, and the pull request's own diff is the same. The duty must have the same ID on the new head: the same text at the same places, with the same readers. A duty gets a new ID, and needs a fresh review, when the merge moves or changes one of its places, also when its other places stay the same.

A clean verdict on a merged head, also of a review that gives instruction evidence, does not stop the carry of the clean cycles or of the evidence. So after a merge of main, a review of the new duties or of the merge does not make the head need a new QA run, or a fresh judgment of the duties that kept their IDs.

The instruction evidence compares the head with the base branch that GitHub names for the pull request: `origin/<base>`, for example `origin/develop` in a git-flow project. The merge check, `merge-check --duties` and `evidence` read that name from GitHub with `gh`. When the checkout has no `origin/<base>`, the merge check holds the PR and says what to do: run `git fetch origin`, then check again.

The other parts of the merge check (docs-only, lint and the carry of cycles) compare the head with one main branch: `origin/main`, else `origin/HEAD` when the checkout has no `origin/main`, for example in a project whose default branch is master. The instruction evidence uses that branch too when GitHub does not answer, for example in a project with no GitHub remote.

A clone writes `origin/HEAD`, but a later change of the default branch on the remote does not change it, so `origin/main` comes first. When the checkout records neither, the merge check holds the PR and says what to do: run `git remote set-head origin --auto` in the project's checkout, then check again.

The board never asks GitHub, so it always uses `origin/main`, else `origin/HEAD`. For a pull request into another branch, the board can show a duty that the merge check does not hold, or miss a duty that the merge check holds.

By default Sage reads scoped root instructions, project skills, scoped rules and the built Sage role inputs from both Git revisions. Declare additional inputs in `.sage/instruction-inputs.json`. Give one row per provider, role and directory.

An `@` import in a `CLAUDE.md`, or in a rules file in `.claude/rules/`, counts when its target is a file of the repository, of any type, because Claude Code loads it: for example `@docs/rules.md`, `@docs/rules.txt`, `@CONVENTIONS` or `@package.json`. As in Claude Code, a path starts from the folder of the file that imports it, so a rules file writes `@../../docs/rules.md` for `docs/rules.md`.

Sage finds the `@` words of a file with Claude Code's own grammar:

1. It removes the frontmatter as Claude Code does: from a first line `---` to the next `---`, also one inside a line, and the spaces after it.
2. It reads the rest with the Markdown lexer `marked`, with GitHub's extensions off.

So a word in bold, italic or link text, such as `**@docs/rules.md**`, is an import. A word in a code span, a code block (fenced or indented), an HTML block or an HTML comment is not.

When Sage cannot read the `@` words of an instruction file, any file could be one of its imports. So the merge check holds every PR of the project, and the hold names the file and says what to do. This happens in two cases:

- The Markdown of the file is too deep for the lexer, such as block quotes nested thousands deep: simplify its Markdown.
- Sage has no lexer of the pinned version: install the pinned `marked` package (`npm ci`), or use the built plugin, which carries it. This happens in a copy of Sage's source files with no `node_modules`, such as the board's standalone install from a checkout. It happens too in a copy that finds another version of `marked` in a `node_modules` folder above it.

One exception comes from Claude Code's reader: it also reads the whole text of a list item. So in a list item, a word after a space counts, also in a comment.

Then Sage reads the path of each word as Claude Code does:

- A backslash before a space is part of the path: `@Design\ Docs/api-conventions.md`.
- Another backslash ends the path: `@docs/rules.md\x` imports `docs/rules.md`.
- A heading fragment names its file: `@docs/api.md#naming` imports `docs/api.md`.

An `@` word that names no file of the repository, on the base branch or on the head, is unresolved, so the merge check holds the PR. The hold says how to clear it: correct the import or add the file. If the word is no import, such as `@alice`, put it in a code span, or put its path in the `excludeImports` list (see below) in its own pull request, and merge that pull request first.

A word that differs from a file only in letter case, such as `@docs/readme` for `docs/README` or `@guides/setup` for `Guides/setup`, holds too, because Claude Code loads the file only from a disk that ignores letter case. The hold stays when the pull request changes the file that it names.

These `@` words hold nothing, because they import no file of the repository: a word in a code span or a code block, a package name such as `@playwright/test` or `@playwright/test@1.49`, a home import such as `@~/notes.md`, and an absolute path. An e-mail address such as `ops@harbor.test` is no `@` word, because a space must come before the `@`. Claude Code also imports nothing from `@@name` or `@<name>`.

When the pull request removes an imported file, the merge check holds the PR: remove the import too, or keep the file.

An import through a symlink or a submodule of the repository, such as `@shared/rules.md` when `shared` is a symlink, is unresolved, so the merge check holds the PR, also when the path has no extension, when the name of the symlink differs in letter case (`Shared`), or when one symlink points to another. The hold names the symlink or the submodule and the next step: point the import at the real path, or exclude the file in the `excludeImports` list (see below) in its own pull request, and merge that pull request first. A hold that the base branch already has stays when the pull request changes a link or a file that the import reaches, also at the end of a chain of symlinks.

An imported file that holds no rules for agents, such as `package.json`, makes a duty on each change. To stop this, exclude it in `.sage/instruction-inputs.json`: put its path, from the repository root, in the `excludeImports` list. An exclusion counts only when the base branch and the head both have it, so the pull request that adds it still needs evidence for its own changes to that file.

```json
{"version":1,"inputs":[],"excludeImports":["package.json"]}
```

An optional `heading` selects the content under one Markdown heading. An optional `source` identifies an identical copy. Both paths start at the repository root.

```json
{"version":1,"inputs":[{"provider":"codex","role":"lead","scope":"app","path":"docs/release.md","heading":"For agents"}]}
```

Keep custom loaders and their declarations together. The optional `loaders` object maps a loader path to the SHA-256 of its UTF-8 text with LF line endings. Update its digest and inputs when the loader changes.

Sage trusts a loader digest only when the default branch registers it. When a pull request registers a new digest, the loader's code is one duty: an independent reviewer judges what it now gives each role. The digests of the Codex role loader and role map in Sage's provider map work the same way.

Sage checks the rules that a change adds or expands. A change that removes a rule from an instruction file makes no duty today.

- **A place:** each paragraph, list item or table row, so a change of one row of a table is one place.
- **A duty:** the places with the same text. A duty needs one judgment.
- **The same text:** two texts are the same when they differ only in spaces and line breaks. Any other difference, also one word, makes a separate duty.
- **An older record:** a record made before sage grouped the places names one place, not a duty. It does not count, so the duty needs a fresh judgment.

A missing source or an ambiguous heading that affects the change holds the merge. An edit to a human section outside the selected heading continues on the normal route.

Give the independent reviewer the duty from the merge check. In EVIDENCE the reviewer's retained report includes one line that starts with `Instruction {`: the word, one space and a JSON object on the same line, for example `Instruction {"type":"judgment",…}`.

Sage reads only the EVIDENCE lines that start with `Instruction {`. Another line, such as a sentence that starts with the word "Instruction", is text. A line that starts with `Instruction {` but is not one JSON object stops all evidence from that report, and the refusal names the line.

A review gives the project logbook name, task, PR number as text, merge base, tip of main, reviewed head, duty ID and type. Use the JSON keys `project`, `task`, `pr`, `base`, `main`, `head`, `duty` and `type`. For `project`, the absolute path of a checkout of the project works too.

Give the exact delivered text in `claim`. Anonymous agent output and judge scores carry only the fields below.

| Type | Evidence in the retained report |
| --- | --- |
| `judgment` or `editorial` | Give the agent's concrete `decision`, its `consequence` for the user and the `reason` that a test cannot decide the case or the meaning stayed the same. |
| `executable` | Give the test file (`suite`), case (`test`), `input`, `expected` and `relevance`. The `result` object names the QA `run` and the digest of the QA report (`digest`). The QA report, not the `result` object, holds the `case` entry: a separate `Instruction {…}` line in its EVIDENCE with the same suite, case, input and expected result, plus `observed`, and no copy of the test output: the hook keeps it. |
| `plan` | Register the claim, measure, `controlInstruction`, `treatmentInstruction`, positive `minimumGain` and `pairs` before the agents start. Each pair gives its task, two anonymous labels of 16 hex digits and the treatment position (0 or 1, alternating). |
| `efficacy` | Give the claim, measure, uncertainty, named run and digest for the `judge` and the QA `audit`, and one `work` reference per label. Each reference gives the run and report digest. |

A text that claims a measured gain, such as better performance, speed, cost or quality, needs a `plan` made before the measure and an `efficacy` result. A judgment alone does not clear such a claim.

Sage does not find such a claim in the text by itself, so the merge check and the `--duties` list say this rule with each duty. Each reviewer and QA that gets the duty reports such a claim as a finding and writes no judgment entry for it.

QA runs the test as a command of its own, at the root of a clean checkout of the reviewed head. The checkout is a worktree of the project, not a clone: make it with `git -C <project checkout> worktree add --detach <new folder> <head>`.

Sage recognizes `node --test --test-reporter=tap <suite>` for a tracked test file. The hook checks the completed command output and the named case.

A Claude agent's shell starts each command in the project's folder, so QA names its checkout in the same command:

```sh
cd /tmp/R12/head && node --test --test-reporter=tap scripts/release.test.mjs
```

Give the absolute path of the checkout after `cd`, and the suite path from the root of that checkout. The same form works in Codex.

A case in a suite has the names of its suites and its own name, joined with ` > `, for example `release > empty release`.

The hook keeps the result only when the checkout still has the files of the reviewed head, and no file of that commit changed after the test started.

Any change to the checkout after the test starts voids the result: a checkout of another commit, a reset or an edit of the folder before the QA report, also when the change was undone. Then QA runs the test again.

For another test runner, add a `tests` row to `.sage/instruction-inputs.json` with its exact `command` and repository-relative `suite`. The registration must match on the default branch and the reviewed head. The runner must print a complete TAP result with named cases.

QA can put `cd <checkout> && ` before a registered command too.

Each assigned implementer receives its task case, label and instruction. It returns an `output` entry with `label`, `taskCase` and `artifact`. The judge receives anonymous artifacts and their SHA-256 digests in a separate brief.

The judge returns `scores` with `measure`, `blinded: true` and one `{artifact,value}` per artifact digest. Keep assignment labels and conditions out of the judge's brief and output.

QA checks the retained briefs. Its `exposure` entry gives `judge`, the brief digest (`judgeBrief`), `observation`, `blinded`, `isolated` and each assignment (`run`, `brief`, `artifact`, `treatment`, `clean`). Each pair must meet the registered gain.

For example, a reviewer can assess whether “refund” or “account credit” describes the customer's transaction. The report names the choice, its effect on the customer's expectation, and the missing context that a word list cannot check.

Record the review verdict on the reviewed head. Only a review whose verdict is clean (or a QA pass) backs evidence: a review with any medium or high finding backs none, also for a duty that the finding is not about.

A `result`, `judge`, `audit` or `work` reference names a run and the digest of its kept report: the `--duties` list prints each digest. Codex uses the `evidence` tool with the same named fields.

The command keeps a single record when retried.

```text
sage evidence T7 --pr 41 --sha <head> --duty <id> --type judgment --run R9
```

Sage reads the digest of R9's kept report itself; `--digest` is optional. The reviewer must be another agent than each implementer, designer and arena-judge run of the task. `--author` is optional: it names one of those runs, also one of an earlier head.

A historical report without that identity needs a fresh assignment. Evidence applies only to the named project, pull request, revisions and duty.

## To update sage

sage never updates on its own: you run the update commands when you choose. An update replaces sage's files under each running session, so update only at a quiet moment, when no lead or agent runs.

Only you approve an update: the chief never runs it, and a merge, a restart or a request to continue is not an approval.

To see whether an update changes anything, ask the chief for the status. The state tool's `status` compares the installed sage with the newest sage on the `stable` branch, and it writes nothing:

| What `status` shows | What it means |
| --- | --- |
| No `update` line | The installed sage is the sage of `stable`, so an update changes nothing. sage also shows no line when it cannot read `stable`, for example offline. |
| An `update` line that says to wait for a quiet moment | An update changes sage, and a run of the logbook still runs. Do not update now. |
| An `update` line that says that only the owner approves an update | An update changes sage, and no run runs. The line gives the update commands. |

An update changes sage when `stable` has another sage than the installed one, or when your marketplace copy does not take sage from `stable` (a catalog from before the `stable` branch).

In Claude Code, `status` compares the commit of the installed sage with the newest commit of `stable` on GitHub: one read, of at most 3 seconds. In Codex, it compares the files with the `stable` branch in the marketplace copy, with no network read ([Update and remove](codex.md#update-and-remove)).

To update, run these two commands in a terminal, in this order:

```sh
claude plugin marketplace update sage
```

```sh
claude plugin update sage@sage
```

The first command reads sage's newest catalog. Claude Code does not read it again by itself, because auto-update is off by default for a marketplace that Anthropic does not run. The second command installs the newest sage of the catalog.

Keep auto-update off, so that sage's files change only when you update ([Claude Code: Keep plugins updated](https://code.claude.com/docs/en/discover-plugins.md#keep-plugins-updated)).

An install from before the `stable` branch needs the first command once. Without it, the second command says that sage is already at the newest version, and you keep your old version.

You get the newest version on sage's `stable` branch. A change merges into `main` first, and the chief moves `stable` forward only past changes whose reviews are clean, after CI passed on `main` ([Where you get sage](how-it-works.md#where-you-get-sage-the-stable-branch)). So an update never gives you a change that waits for its reviews.

The update applies to every running session at its next event: each hook event runs the newest installed sage. This holds for sessions that started on this version of sage or a later one.

A new hook event or matcher needs a restart, and so do the instructions that a session already read (its skills and agent texts). When you are not sure, start a new session.

sage needs Claude Code v2.1.295 or later, so that a failed or stopped hook blocks a shell command ([The merge check and the hook's time limit](#the-merge-check-and-the-hooks-time-limit)). Check it with `claude --version`, and update Claude Code with `claude update` ([Claude Code: setup](https://code.claude.com/docs/en/setup.md)).

## Stop a running task

- **To stop one task or agent**, tell the chief in your own words, for example "stop the run on T3". There is no fixed phrase. The chief stops the agent, and the agent's slot frees when it ends.
- **To stop merges now**, send `autopilot off` alone. Pull requests then wait for you.
- **To stop the chief's current turn**, press Esc in Claude Code, as in any session.
- **To leave sage mode**, send `sage mode off` alone. Ask the chief to stop the running agents first, if you want them to stop too.

Nothing reaches main without a pull request, so a stopped task leaves at most a branch and an open pull request. Close or delete them on GitHub when you do not want them.

## The lint check

A repository can have lint rules of its own: an [ast-grep](https://ast-grep.github.io) project file, `sgconfig.yml`, at its root. When the main branch has one, sage checks each pull request with those rules before it merges. Sage's own rules refuse code comments ([the no-comments rule set](../../packages/sage-core/lint/README.md)), a hard-coded task, run or gate id such as `"T1216"` in sage's product code (`lint/rules/no-hard-coded-ids.yml`, pattern 4 of the [fragile patterns](#fragile-patterns)), a test server on port 0, which on Linux can get the owner's board port (`lint/rules/no-system-picked-test-port.yml`), and a call in sage's product code that reads a child process's output with no `maxBuffer`, which fails on a large repository (`lint/rules/no-unbounded-child-output.yml`).

- **What it checks:** only the lines that the pull request adds, also a moved or an edited line. A line that the pull request does not touch never fails.
- **Whose rules:** the rules, `sgconfig.yml` and `.gitattributes` of the tip of `origin/main`, also when the pull request started before they changed. A pull request that changes a rule does not change its own check.
- **Which lines:** the diff from the merge base of the head and `origin/main`, so a change that reached main after the pull request started is not its problem.
- **When:** the chief runs `sage lint <T> --sha <sha>` on the final head, before the merge check. A lead may run it earlier.
- **The result:** lint-pass, or lint-fail with each file and line and the rule's message. The merge check refuses a head without lint-pass.

| The pull request has | lint |
| --- | --- |
| A new comment, or an old comment on an edited or moved line | Fails, and names the file and the line. |
| ast-grep's suppression comment anywhere in a changed file | Fails for the whole file: the suppression hides lines from the rules. |
| A changed file that ast-grep skips (not UTF-8), or a file of more than 10 MiB | Fails, and names the file. |
| A renamed file, or a symbolic link or a submodule that became a file | Every line counts as added, under the rules of its new path. |
| A file with no ast-grep language, no rule, a symbolic link, or a file marked `linguist-generated` or `linguist-vendored` in the main branch's `.gitattributes` | Passes, and lists the file as not checked. |

A repository without `sgconfig.yml` at the root of `origin/main` gets no lint verdict and no block. The first lint there opens one gate for you, the lint offer: add the rules, not now, or never for this project ([The lint offer](#the-lint-offer)). A repository with no `origin/main`, no `origin/HEAD` and a root `sgconfig.yml` in its checkout gets no lint verdict, and the merge check refuses: lint needs a remote named origin with a branch named main, or an `origin/HEAD`.

When a YAML file in a rule folder of `origin/main` has more than 10 MiB, lint refuses, names the file and records no verdict.

The check needs ast-grep 0.51.1 in sage's tools folder. When it does not find it there, it refuses. It never runs a copy in the project's `node_modules`: a command in the sandbox can write that folder, and the state tool runs outside the sandbox.

It then puts sage's pinned lockfile in the tools folder and prints the command that installs from it: `npm ci --ignore-scripts --prefix <tools folder>`. The chief runs it only with your yes.

### The lint offer

sage offers its no-comments rules to a repository with no `sgconfig.yml` at the root of `origin/main`. The rules go into the repository only after your yes, through a pull request, and then the repository owns them.

| Your answer | What happens |
| --- | --- |
| add the rules (recommended) | The chief frames one small task, whose brief lists the repository's languages (from the files of `origin/main`, by extension) and the linter settings that require comments. The task adds a root `sgconfig.yml`, a rule with rule tests for each of those languages only, and turns those settings off, in a pull request. The same yes installs ast-grep 0.51.1 in sage's tools folder from sage's lockfile, when the tools folder has no copy. |
| not now (the default) | Nothing changes. The offer comes back with a lint 30 days after the gate opened. |
| never for this project | sage records `lint_offer=never` in the project's config, and the offer does not come back. `sage config lint_offer=ask` brings it back. |

The steps of the task are in [Adopt the rules](../../packages/sage-core/lint/README.md#adopt-the-rules).

## Clean up worktrees

Each task builds in its own git worktree, so a busy project collects old ones. The idea of this clean-up comes from pstack's worktree audit playbook.

To remove them, ask the chief in your own words, for example "clean up the old worktrees". The chief runs `sage worktrees` first and shows you the list, then runs `sage worktrees prune --yes`.

Each line of the list gives the path, the branch, the task, the task's state and one reason:

| Reason | Means | The prune |
| --- | --- | --- |
| `merged` | The task of the worktree is merged. | Removes it when it is clean. |
| `concluded` | The task of the worktree is concluded. | Removes it when it is clean. |
| `abandoned` | The task of the worktree is abandoned. | Removes it when it is clean. |
| `branch merged` | No task names the branch, and a merge brought the branch's own commits into origin/main. | Removes it when it is clean. |
| `open` | The task is not merged, concluded or abandoned yet, so its work may still need the folder. | Keeps it. |
| `unknown` | No task names the branch, and the branch is not in origin/main, or it adds no commit to origin/main, or git could not check it. Or the worktree has no branch. | Keeps it. |

- A worktree matches a task only through the logbook: the branch of the task, or of one of its runs. A number in a branch's name does not count, because older branches carry the numbers of another logbook.
- A branch that adds no commit to origin/main is `unknown`, not `branch merged`: it is on the main line of origin/main, for example at its tip, where a new run starts before its first commit. A branch that was merged with no merge commit (a fast-forward) reads the same way, so the prune keeps it too.
- The list uses the origin/main that git has now, and prints its commit. It does not fetch, so fetch first when main moved.
- The prune also keeps the primary checkout, the worktree that the command runs in, a locked worktree, a worktree that holds another worktree, and a worktree with uncommitted changes, untracked files, ignored files or unpushed commits. A commit counts as pushed when a remote branch holds it, or when the ledger has a verdict on it or on a later commit of its task: a squash merge deletes the task's branch on GitHub.
- An ignored file, such as `.env`, or a whole ignored folder, such as `secrets/`, keeps the worktree, because `git worktree remove` deletes ignored files with the folder. The reason names them, for example `ignored files that the prune would delete: .env, secrets/`.
- Only two ignored folders keep no worktree, because a package install or a build makes them again: `node_modules` and `dist`, at any depth, also as a link, but not as a regular file. The prune deletes them with the worktree, so keep no work of your own in them; only a git repository inside one (a `.git` entry at any depth) keeps the worktree. The removed line names them, for example `removed <path> · merged · also deleted ignored node_modules/`.
- The list of these folders is `REBUILT` in `packages/sage-core/worktrees.mjs`.
- It prints each path that it removes or keeps, with the reason. It removes the entry of a worktree whose folder is gone, and it deletes no branch.
- Only the chief runs it. A lead, a reviewer or QA cannot.

## Disk use and cleanup

The logbook stays small, but the sage worktrees folder (`~/sage-worktrees/<project>-<hash>/`) grows with each task. To see the disk use, or to free space, ask the chief in your own words, for example "how much disk does sage use?".

| Command | What it does |
| --- | --- |
| `sage storage` | Prints sizes and removes nothing: the logbook by kind (tables, kept briefs, kept reports, kept stop reports), the sage worktrees folder by kind (pages, task worktrees, other folders), and the 15 largest tasks. |
| `sage storage plan` | Prints what a cleanup would remove, with sizes, and removes nothing. Its last line gives a token. |
| `sage storage clean <token>` | Removes exactly the planned worktrees, after your yes to the plan. |

The plan lists only the worktrees in the project's sage worktrees folder whose task is merged, concluded or abandoned:

- A clean worktree gets a `remove` line, with its size. The line names its build leftovers, such as `node_modules/` (see `REBUILT` above), with their size: git deletes them with the folder.
- A worktree with uncommitted changes, untracked files, ignored files, unpushed commits, a git repository inside a build leftover, or tracked files that git status does not check (skip-worktree or assume-unchanged) gets the line `kept <path> · <task> · has unsaved work: <what>`.
- The other reasons of the prune above also keep a worktree, and so does a path with a link in it, or a path that resolves outside the folder.
- A worktree of a task in any other state (building, reviewing, held and so on) is never in the plan.
- The plan never lists the logbook, its kept briefs and reports, or the pages folder: design versions and research stay.

The cleanup keeps the safety of the hook, which refuses the chief's `rm` of a work tree in the sage worktrees folder:

1. **The token.** The token is a hash of the plan's content: each worktree's path, commit, branch, tasks with their states, and the reason it stays. The chief runs the clean only after your yes to the plan.
2. **A stale plan.** The clean makes the plan again. It refuses a missing or wrong token, and a plan whose task states or worktrees changed, and removes nothing: run the plan again.
3. **The check again.** Just before it removes a worktree, the clean checks it again for unsaved work and for the folder boundary.
4. **Git.** It removes each worktree with `git worktree remove`, without `--force`, so git also refuses a worktree with changes. It deletes no branch.
5. **The folder boundary.** It never follows a link out of the sage worktrees folder, and it refuses a path that resolves outside it.
6. **The record.** It writes a decision row in the logbook for each worktree that it removes, with the token and the size.

Only the chief runs the clean; a lead, a reviewer or QA cannot.

## Uninstall sage

1. If you sent the board phrase (`show board`) on the Mac, or started the board server, a server may still run after the chat. Stop it first, in a terminal, before you delete the plugin cache. To find the installed version, use the "Version:" line under `sage@sage` in the output of this command:

   ```sh
   claude plugin list
   ```

   Replace `<version>` with that value, then run the command:

   ```sh
   v=<version> && node ~/.claude/plugins/cache/sage/sage/$v/board/cli.mjs board --stop
   ```

   When the command fails with "Cannot find module", the version is wrong. List the folders with `ls ~/.claude/plugins/cache/sage/sage/`, and use the one that matches the "Version:" line. If you already uninstalled sage, `claude plugin list` shows no version: use a folder from that list.

   If you already deleted the plugin cache, reinstall sage with both commands of the [Quick start](../../README.md#quick-start) (`claude plugin marketplace add erickb336/sage-stack`, then `claude plugin install sage@sage`), do this step, then uninstall again. Ctrl+C and `launchctl` do not stop a server that the board phrase started, because it runs detached. Only a server that you installed as a login service also needs step 2.

2. If you installed the board's login service, stop it and remove its login file. The login file starts the board at each login until you remove it:

   ```sh
   launchctl bootout "gui/$(id -u)/dev.sage.board"
   ```

   ```sh
   rm ~/Library/LaunchAgents/dev.sage.board.plist
   ```

3. If the folder `~/.local/share/sage-board` exists, remove its installed copy (`service/`) and its pages folder (`pages/`). The board has no command that removes them.

   > **Warning:** this command also deletes the HTML files that an older board exported to `pages/`. Copy each file that you want to keep first.

   ```sh
   rm -r ~/.local/share/sage-board
   ```

4. If you set up the Remote Control server, send `/sage:remote-control server off`, then `/sage:remote-control off`.
5. If a folder starts every session in sage mode, remove the `"agent": "sage:chief-of-staff"` line from its `.claude/settings.json` (see [Start every session in sage mode](#start-every-session-in-sage-mode)).
6. Remove the plugin, in a terminal:

   ```sh
   claude plugin uninstall sage@sage
   ```

7. Remove the marketplace:

   ```sh
   claude plugin marketplace remove sage
   ```

8. Start a new session. A session that was open still has sage's instructions.

Claude Code keeps the plugin files in `~/.claude/plugins/cache/sage/` after the uninstall. It removes each version 14 days later, but only while another plugin is still installed ([plugin loading](https://code.claude.com/docs/en/plugins/loading)). To remove them at once, delete that folder, but only after step 1: the stop command is in it.

The uninstall keeps your logbooks, the task pages in each project's pages folder and the board's config; only step 3 deletes the HTML files that an older board exported. They are plain files in the folders below. Delete them yourself when you no longer want the record.

## Shared logbooks

A shared logbook is one logbook that Claude and Codex both use for a project. A project uses one when its checkout has a row in `bindings.tsv` in the shared root.

- Sage finds the logbook again at each command.
- A project gets a row by a link, by [the move](#move-an-existing-project) of an existing project, or by `init` of a new project (see the table below). An existing project that did not move has no row, and it works as before.
- Linked worktrees use the row of their main checkout.

`sage init` of a project with no logbook picks its place:

| When | `init` makes |
| --- | --- |
| Both plugins are at contract 2 in `plugins.tsv` (updated and restarted), or the other provider is recorded as unused, and neither provider root has a logbook of this repository | A shared logbook and its row. It says that the project now uses the shared logbook. |
| A plugin is below contract 2 or has no row, or a provider root has a logbook of this repository (also a clone's or a fork's, also through a link) | A legacy logbook, as before. The chief can [move the project](#move-an-existing-project) later. |
| The folder is not a Git repository, the folder is a shallow clone and the shared root has no logbook yet, the shared root cannot be written, or sage cannot read a folder of the other provider's root | A legacy logbook, as before. A shallow clone gets the prompt below when the shared root has a logbook. |
| Sage cannot read a folder of the root of the provider that runs `init`, and the root has no known project list yet (its first command) | No logbook: `init` refuses, names the folder and asks the owner to fix its rights. After that first command, `init` starts a legacy logbook, as in the row above. |
| The checkout has the first commit of a shared logbook | No logbook: it refuses with the link prompt below. |

Only the move gate records a provider as unused today. That answer counts for every project of the shared root.

The chief runs a link only after your answer in the chat:

| Command | Does |
| --- | --- |
| `sage link --separate` | Makes a new shared logbook and a row for this checkout. |
| `sage link --to <folder>` | Adds a row for this checkout to a logbook of the shared root. Use it for a second clone, or for a checkout that you moved. |

A Codex chief calls the `link` tool of the same name. A retry changes nothing.

When a command stops in a new clone, or in a folder with a wrong link, the chief asks you one choice in the chat, with its recommendation. The text of the choice comes from the state tool's refusal, so both providers ask it in the same words:

| The command stops because | Your options |
| --- | --- |
| This folder has no row, but it has the first commit of a shared logbook | Link to that project (for a second clone), or start separate (for a fork that is now its own project). The recommendation follows the GitHub remote: the same remote or no remote recommends the link, and another remote (a fork) recommends separate, except in the cases under this table. When two shared logbooks have that first commit, the one with the same remote is recommended. |
| This folder's row names another project's logbook | Start separate, or link to another project by its name |
| This folder's row names a logbook that is missing | Restore the folder from a copy, start separate, or link to another project |
| This folder is a shallow clone, and the shared root has a logbook | Fetch its full history (recommended), or start separate. A shallow clone's first commit is its newest one, so sage cannot tell which project it is a clone of. |

For another remote, sage first asks GitHub with `gh api`, for 3 seconds at most:

- One repository id for both remotes (a renamed repository) recommends the link. The text says "GitHub says <old> is now <new>".
- Two repository ids recommend separate, as for a fork.
- When GitHub gives no answer (no gh, an error, or no answer in 3 seconds), sage looks at the newest row of that logbook. When its folder is gone, sage recommends the link, because this folder looks like that folder, moved. A gone folder in an older row does not count: a live checkout was linked after it.

When sage cannot read a GitHub remote, the text names the folder that has none. A remote URL with a user name or a token in it counts as its repository; the text never shows the token. The last line of each text starts with "For the chief:": it is the command that the chief runs after your reply.

No sage command can change the answer later. After a link, the board shows one project with each linked checkout, for example `2 checkouts: lantern, lantern-b` (see [the board guide](board.md)). When two linked checkouts have the same folder name, the board numbers them, for example `lantern #2`: the link prompt and the message after the link say the number of this folder.

| Situation | Result |
| --- | --- |
| The project has a logbook in the Claude or Codex root | The link refuses, because the link would hide its tasks. Keep using that logbook, or ask the chief to [move the project](#move-an-existing-project). |
| The checkout is already linked to another logbook | The link refuses. A checkout has one logbook, so keep using that one. No command takes a linked checkout to another logbook. |
| You moved a checkout or cloned it again, so its new path has no row | Each command and `init` refuse with the link prompt: it names the logbook with the same first commit, and the command of each choice (`sage link --to <folder>`, or `sage link --separate` for another project). The old row stays and does no harm. When the first checkout of the logbook is gone, its oldest live clone owns the logbook: a foreign row cannot take it. |
| `--to` names a logbook whose owner has no first commit in common with this checkout | The link refuses. A shallow clone needs its full history first: `git fetch --unshallow`. |
| Git cannot read the first commit of a new clone (a damaged repository, or more than 5 s) | No refusal names the shared logbook, so `init` makes a legacy logbook, and a later link refuses: it would hide that logbook's tasks. Before `init`, repair the repository, then run the command again. |
| The Git call for the first commit takes more than 5 s | The link refuses and makes no row. Run the link again. A later write of a row with no commits tries again. |
| Git cannot read the repository: for example a broken config, an unknown repository extension, or a garbage HEAD or branch ref | The link refuses and makes no row, and a later write of a row with no commits tries again. Repair the repository, then run the link again. Never delete a `.git` folder: it holds the history and any unpushed work. |
| The checkout is a linked worktree whose target is gone: its `.git` is a file that points to a removed worktree | The link refuses and makes no row. Repair the worktree, or delete that `.git` file, then run the link again. |
| The shared root cannot be written, or a provider root cannot be read | The link refuses, names the path and makes no row. |
| A row names a missing logbook | Each read and write of that project refuses and offers the link. The link replaces that row. |
| A logbook has rows with no first commit in common | The owner is the oldest row with commits whose checkout is still on the disk, or the oldest row when all are gone. Each read and write of another row refuses in that checkout. The link replaces that row there. |
| `bindings.tsv` has two rows for one path, or cannot be read | Every command of every project refuses. Sage never falls back to another logbook. Fix the file. |
| `bindings.tsv` is gone, and `bindings.made` shows that sage made it | Every command of every project refuses. Restore the table from a copy. If no project uses the shared root, remove `bindings.made`. |
| `SAGE_SHARED_HOME` is a relative path | Every command refuses. Each folder must find the same root. |
| A project has a marker that its move did not finish | Each command refuses and says to run the move again. |
| A move of the project stopped, and its plan is saved | Each command of the project, in Claude and in Codex, refuses and names the command that finishes the move: `sage move --gate <G>`. A link refuses too, also a `--to` that names the new logbook. |

A moved folder with no Git commits, or that is no Git repository, has no first commit, so sage cannot compare it. This is a limit.

**One chief owns each task.** A task's `chief` column names its owning chief, and `task add` gives the task to the chief that adds it. An existing project shows no change: only a shared logbook has this column and `chiefs.tsv`.

- Each chief has a row in `chiefs.tsv`, with its provider and its session. Sage mode adds the row when it turns on, also for a chief that only reads.
- Each chief's own hook keeps `live/C<n>.json` in the logbook: its checkout, sage mode, autopilot and the time. It writes the file at most once a minute, and at once when sage mode or autopilot changes.
- The board shows a chief as quiet when that time is over 30 minutes old and the chief has no running run. It shows a chief as stopped only by the pick-up rules below: the session ended, its program is surely gone, or 8 h passed with no action, no running run and no open question of yours.
- A chief with an open question of yours is not stopped: the board shows that it waits for you. A stopped chief shows no sage mode and no autopilot state.
- A chief with no live file, or with a time more than 5 minutes in the future, shows unknown values: the board does not know its sage mode, its autopilot or whether it stopped.
- The board in the browser shows each chief as a chip under its top bar, by its default name, "provider · folder · start time". The folder part has at most 30 characters, and when two chiefs have the same name, each name ends with its chief id.
- To give a chief your own name, rename it on the board (the chief's menu, then Rename), or ask the chief in the chat, for example "name C2 Night shift". Either runs the state tool's `chief name C<n> <name>`, and the same command with no name clears your name.
- A name has 1 to 60 characters, with no space at its start or end and no two spaces together. It has no tab, line break or other control, format or hidden character, and at least one visible character. A bad entry in `chief-names.json` hides only that chief's name: the board shows its default name and a warning.
- A resume keeps the session, so it is the same chief.
- Claude's `/clear` keeps the chief: Claude's two clear signs (the end of the old session and the start of the new one in the same program) link the new session to the same chief, and sage mode stays on. Autopilot does not carry over: say its phrase again. A Codex `/new` makes a new chief.

| Who | Writes |
| --- | --- |
| The owning chief | Its own task: `task <T> set`, `task names` for each task of its file, `round`, `run add`, `run done`, `finding add`, `triage`, `close`, `move`, `verdict`, `gate add <T>`, `milestone propose` for its pilot and each of its tasks, `log <T>` and `unclaim`. |
| A lead | What the chief of its lead run may write, on the task of that run only, while that run runs. |
| Any chief | `task add`, `pickup`, `gate add` with no task, `gate replace`, `init`, `standing add`, `standing retire`, `standing chief`, `config`, `log -`, `pages <T> record`, `observe`, `run usage`, `release add` and `milestone <M> set release=`. |
| You | `gate answer`, in your own words, from either provider, `gate undo`, `gate give`, each form of `logbook repair` (`--accept-loss`, `--accept-change-loss`, or both), `projects rebuild` and `chief name`: each is your act and names no chief, so the line that sage prints works in your terminal. |
| A stop hook | The report and the end of the run of its own slot, so no report is lost. |
| A push hook | After a push of a task's branch, in either provider: the `files` record of each open task on that branch, as `observe <T> files` writes it (the paths that the branch changes against origin/main, at most 500). A failure never stops the push. The board model marks two open tasks of different chiefs that change one file as "may conflict": a warning, never a wait. |
| A helper, or a command with no chief | Nothing. It only reads, with the read forms of the state tool: `help`, `status`, `logbook`, `standing [--all]`, `config`, `task <T>`, `log <T>`, `finding show <T> <key>`, `pages <T>`, `merge-check --sha <sha>`, `board <T> --view task`, `stats [--task <T>]`, `worktrees`, `storage [plan]`, `prior-art [<topic>]`, `sandbox [entries]`, `trial list`, `scorecard` and `stable`. Every other form is a write. |

- In Claude, the hook adds the id to each write that gives none: `--chief C<n>` for the chief's session, and `--lead R<n>` for a lead, its own lead run. It adds a value only when the session or the lead gives exactly one. A wrong id still refuses and names the right one.
- The write must be one command of its own: after `cd` or in a pipe, the hook does not read it, and the state tool asks for the id.
- A Codex chief or lead adds nothing, because the server knows its session.
- A checkout has no chief until it has a row, so `link` needs none.

| Situation | Result |
| --- | --- |
| The task belongs to another chief | The write refuses, names the owning chief and changes nothing, on every path. To take the task, a chief opens a takeover gate for you. |
| A push of a branch that a live task of another chief uses | The hook refuses `git push`, also from the chief's agents, and names the owning chief and the takeover gate. A task uses its `branch=` and the branch of each of its runs. A branch that no task uses, or that only an ended task uses, takes the push. |
| The task has no owning chief | The next write of a chief picks it up first (see below), so the write goes on. Two chiefs do not pick it up, and their write refuses and names the takeover gate: the chief that unclaimed the task, and, for a task that came in the move and that no chief claimed, a chief of the other provider. |
| A chief abandons a task that it unclaimed | It may do it, with a reason, and needs no takeover gate: `sage task <T> set state=abandoned --why "<reason>" --chief C<n>`, or `task_set` with that state alone and `why` in Codex. The task keeps no chief, and the decision row keeps the reason and the chief. |
| `task-adopt` in a shared logbook | It refuses: after the move, the other provider's tasks are in the logbook already. An old, separate logbook keeps `task-adopt` as before. |

**Pick-up: the work of a stopped session passes on.** Before each write of a chief, the state tool picks up, in one locked write, the work of each session that surely stopped, and each task with no owning chief. You get one line in the chat, and no question.

| A session is stopped when | Example |
| --- | --- |
| It ended cleanly | You exited Claude, or you said the off phrase in it. After the off phrase, the program still runs, so the session stays live until no agent of it runs. |
| Its program is surely gone | Sage saw the same program in two actions at least 1 min apart, on this Mac, and that program no longer runs. |
| 8 h with no action, no agent at work and no open gate of its own | A closed Codex desktop thread: the app stays open, so only this rule passes its work on. |

- A live or quiet session keeps all its work. Only you move it, with your answer to a takeover gate.
- The pick-up takes the stopped session's open tasks, its running and queued runs, and its open gates. A running run ends as failed, with "lost: its session stopped at <time>"; a queued run stays queued for the new chief. Each open offer of an older sage ends.
- It writes one decision row for each source, with a typed `handover` cell: `from`, `to`, `fromProvider`, `toProvider`, `reason`, `since`, `tasks`, `lost`, `queued` and `gates`. The board reads it.
- The first live session that writes picks up; the logbook lock decides a race, and the second one picks up nothing.
- A pick-up that stops half way finishes at the next write, from the saved change.
- The chief tells you in one line what passed to it, and starts each lost run again at once, within the agent limit. The places of a stopped session's agents stop counting at once.
- A task picked up from the other provider needs one fresh cycle before it merges. Autopilot stays with each session: a picked-up task merges only under the picking session's own autopilot.
- `sage pickup --chief C<n>`, or the `pickup` tool in Codex, runs the same step alone and prints what passed, or "nothing to pick up".

**Hand a task to another chief.** A live chief keeps its work. To move a task away from a live chief, in either direction between Claude and Codex, tell either chief to take it over, and answer the takeover gate in either chat.

The commands claim, offer, cancel and accept are gone: the pick-up and your give question do their jobs.

A Claude chief adds `--chief C<n>` to each command below. A Codex chief calls the tool of the same name: `unclaim` or `gate_replace`.

| Command | Who and when | Result |
| --- | --- | --- |
| `sage unclaim <T>` | The owning chief. The task has no active or unknown run. | The task has no owning chief, and the next pick-up of another chief takes it. The chief that unclaimed it gets it back only through a takeover gate. Its work and reports stay. |
| `sage gate give <T> --to C<n>` | You, or the chief when you ask: your act, so it names no chief. | The same takeover gate as `gate replace`, to the one chief that you name. The receiving chief applies your answer. In Codex, the `gate_give` tool. |
| `sage gate replace <T> --to C<n>` | Any chief: for a task of another, live chief, or for a task that it unclaimed itself. | The takeover gate for you, with the options approve and decline, or the gate that is open already for the same task and chiefs. It asks `Hand the task "Board names" and its pull request from the Codex chief to the Claude chief?`, and names the role of each run that will end as failed. It says what each answer does, and that the branch keeps its name, the PR its number and the verdicts stay; its last part, `Ref:`, has the ids of the task, the PR, the two chiefs and the runs. |
| `sage gate replace T4,T7,T9 --to C<n>` | Any chief: for the tasks of one other, live chief. | One takeover gate for the whole list. It asks "Hand 3 tasks from the Codex chief to the Claude chief?", and its Ref line names the tasks, their PRs, the two chiefs and each run that will end as failed, so it reads the same with 3 tasks or 50. Approve moves every task of the list in one write; decline moves none. |

- An unclaim that waits for a run names the takeover gate too: a run of unknown status may never end, and only a takeover ends it.
- A list opens no gate when one of its tasks cannot move. The refusal names each one: a task that is not in the logbook, is merged, concluded or abandoned, belongs to the new chief already or to another chief, has no owning chief (it gets a gate of its own), is in another open takeover gate, or is in the list twice. Nothing changes: take them out of the list and run it again.
- At your answer, a list moves all its tasks or none. When one task changed after the gate opened (a new owning chief, or a new run), the answer approve refuses, names the task or the run, and moves none: answer decline, and the chief opens a new gate.
- A transfer changes no run: each run keeps the chief that dispatched it.
- You answer a takeover gate as you answer any gate, and only once. The answer approve does one write: it sets the chief, ends each named run as failed, and writes the typed `handover` cell. A gate of an older sage has the options replace and keep, and still answers: replace does the same write.
- The branch keeps its name, and the PR keeps its number.
- When another worktree of the repository holds the branch, the answer's line names it. Below it, one safe command that frees it, with its files kept, stands alone on a line, with the path quoted for the shell: `git -C '<worktree>' switch --detach`. Then the new chief checks out the branch in its own worktree.
- Sage never prints `--force`. For a worktree path with a control character, it prints no command.
- One ledger: a verdict counts on its commit, whichever chief recorded it.
- A chief that took a task from a chief of the other provider, by your answer or by a pick-up, runs one cycle of reviews and QA on the head first, records each verdict, then merges. That cycle counts only the verdicts of review and QA runs that started after the hand-over. The merge check reads the typed `handover` cell, not the gate's text, and the board shows the task in review until that cycle.
- A move between two chiefs of one provider needs no new cycle.
- `merge-check --chief C<n>` judges for that chief, as the hook does: a live task of another chief refuses. A Codex chief's `merge_check` passes its chief by itself.
- Decline, or your own words, change nothing, and the line says so: the task keeps its chief, no run ended, and the gate is spent. To change the chief later, a chief opens a new gate.
- A chief never answers a takeover gate by itself: only your answer counts. This rule is an instruction, not a check. No code ties the answer to your message, as for other gates.
- A takeover gate refuses your answer approve when the owning chief changed, or when a new run started after it opened. Answer decline, and the chief opens a new gate.
- The replaced chief gets a refusal that names the new owning chief, also for `gh pr merge`. Its lead writes nothing, because the lead run ended.
- A run that ended as blocked or failed keeps a late report once, with its arrival time, so no report is lost. `task <T>` prints its path. That report backs no verdict.
- Claude's stop hook keeps the late report of any role with a known run. Codex keeps it for a child that has the run in its task name.

This check prevents mistakes. It does not stop an agent that gives another chief's id on purpose. An older sage does not write a shared logbook that has the `chief` column: it refuses and asks you to update the plugin, and its reads go on.

**Cycle counts.**

- A shared project reads `cycles.*` and `max_rounds` from the `config.json` of the shared root, and `sage config` writes them there.
- The first shared write takes the largest value of both provider roots for each count, so a project never needs fewer cycles than you wrote. A later link leaves the shared counts.
- Model keys, `arena`, the agent caps and the hook state stay in each provider root.

**The board.** The board shows a shared project as one project, in Claude and in Codex, in the chat and in the browser. It only reads, and an existing project looks as before ([board guide](board.md#a-shared-project-on-the-board)).

After you update sage in Claude and in Codex, stop a running board server with the `board --stop` command that `board --ensure` prints, then ask for the board again. A board server that started before the update reads with its old code.

### Move an existing project

The move takes the open work of a project's Claude and Codex logbooks into one shared logbook. It runs once, after one gate, and no command undoes it.

1. Update sage in Claude and in Codex, restart both sessions, and trust the Codex hooks again with `/hooks`.
2. Tell either chief to move the project. The chief shows you the preview, which changes nothing.
3. Answer the move gate: move, or keep.
4. The chief moves the project and gives you the end check. Open the board in either provider: you see one project.

| Command | Does |
| --- | --- |
| `sage move --preview` | Reads and changes nothing. It prints what moves by provider with the new numbers, what stays, the next numbers, the checks and the plan: a fingerprint of everything that the move would write. |
| `sage move --plan <plan>` | Opens the move gate, if the logbooks still give that plan. Its first line is `G<n> open · move · plan <plan>`. |
| `sage move --gate <G>` | Moves, after your answer. It checks the plan again, then prints each step, the end check by table and by provider, the map page, the backup copies and the restore steps. |

The move gate is your act, so the move names no chief. In Codex, the chief uses the `move` tool of the sage MCP server, with the same three forms.

| What | After the move |
| --- | --- |
| An open task | Moves with a new number, Claude's first, and starts unclaimed. Its priority, size, route, round, branch and PR stay: an adoption record of version 2 keeps the old task, its branch and its PR. A task in verifying, verified or pr-ready returns to reviewing. |
| A task in a repair round | Keeps its round and its round keys. A round key whose finding closed before the move gets a new key with no row, so the next round counts as before the move. |
| Its open findings, its gates (answered ones too), its milestone, its waits and its PR history | Move with new numbers, also each finding key (through the gate's own task first), task or milestone number in a moved gate's question. A wait on a merged or concluded task counts as met. Each moved finding's summary names its old key. |
| An open gate with no task | Moves with a new number. The open gates take the first numbers. |
| A task that a task of the other logbook adopted | Moves with the task that adopted it: its open findings, its gates and its milestone go to that task too. In a chain of adoptions, each task moves with the last task of the chain. |
| A finished task of a milestone that moves (for example its merged pilot) | Moves with the milestone, finished, with a new number, so the milestone keeps its pilot, its breakdown approval and its done count. |
| A finished task, the runs, the verdicts and the kept reports | Stay in the old logbook, read-only. The board shows each finished task with its Old label. A moved task gets fresh reviews and QA. |
| The standing orders | Claude's keep their numbers. Codex's follow under a heading, with new numbers and the old Codex number in brackets, and a Codex line with no number (the rest of an order, or a note) stays where it was. A repeated order stays: ask the chief to remove it. |
| The old logbooks | Each gets `moved.json`, a `moved` column in its task table with each new number, and a backup copy, `tasks.before-move.tsv`. Every write there refuses. Its decisions get the highest new number of the map for each kind of id, and the logbook of the move gate gets a row that the gate moved the project: a restore by hand keeps these rows. |
| Each checkout of the repository with a logbook | Gets a row in `bindings.tsv`. |

The new logbook holds `sources.tsv` (its old logbooks, which the board reads) and `move-map.html`, a page of each old and new number, with a tab for each kind of row (tasks, gates, milestones, findings) and a find box. The map page shows paths, so it stays on your Mac.

For 7 days after the move, the board shows a banner that names the map page and the logbook folder that holds it. The move prints times in your Mac's own time zone, with the zone as an offset from UTC (for example `09:33 UTC+05:30`), and the board prints them in UTC.

| Situation | Result |
| --- | --- |
| A run runs in the project | The preview refuses and names each run. The chief starts no new run. Tell the other provider's chief to start none either. |
| A provider's plugin is below contract 2 | The preview refuses and shows each provider's contract. Update sage in that provider, restart it and trust its hooks again. |
| A provider has no row in `plugins.tsv` | The gate offers "move, and record that provider as unused" in place of "move", because a plain move waits for that provider's row. It recommends keep while that provider has a logbook of the repository. |
| The move also links other checkouts of the repository | The preview and the gate name each one by its path and provider. If one of them is another project, answer keep, and tell the chief which one. |
| Another checkout with the same first commit has another GitHub remote than this one (a fork) | The move leaves it out, and the preview and the gate name it. Its logbooks are not moved or marked, it gets no row, and it keeps working as a project of its own. A checkout with no GitHub remote moves, as a clone; a remote that Git cannot read refuses the preview. |
| A folder cannot be written (for example the Claude folder from the Codex sandbox) | The preview refuses and names each folder. Ask the other provider's chief to move the project. |
| A wait names an abandoned task, or a milestone's pilot is not in the logbook | The preview refuses. Change the waits, or fix the pilot or take the open tasks out of the milestone, then ask again. |
| A finished task has an open gate | The preview refuses and lists each such gate with its task, state and question, because its old logbook is read-only after the move and no one could answer it there. Answer each gate, then ask again. |
| A logbook changed after the preview | Nothing moves. The refusal says what changed and that the gate is closed, and the chief shows a new preview and opens a new gate. An older move gate refuses and names the newer one, and the same `--plan` again shows the open gate again. |
| The move stopped (the Mac slept) | Every command of the project, in Claude and in Codex, refuses and names the same command. The chief runs it at once, from any checkout of the move, and it goes on from the next step. If an old logbook changed before the move marked it, nothing moves, the new logbook goes aside, and the chief starts again with a new preview. |
| A command waited for an old logbook while the move ran | It refuses while the plan is there, also on a logbook that the move did not mark yet, and names the command that finishes the move. |
| A saved plan names a folder, an old logbook or a checkout that is not this repository's, or no old logbook that holds its answered move gate, or its rows do not match its own fingerprint | The move refuses, and it writes nothing. Check the plan file. |
| The end check finds a count that does not match | The refusal names each missing record and no command: running the move again does not change it. The old logbooks still hold every record, and every command of the project refuses while the plan stays, so start no work there. Compare the new logbook with the old logbooks and the map, then rename the plan file (`moves/<folder>.json` in the shared root) to `<folder>.json.aside` to keep the new logbook as it is, or restore by hand. |
| A plan file in the shared root cannot be read | Every project of the shared root refuses and names that file, because sage cannot tell which project it moves. Check the file. |
| `logbook repair --accept-loss decisions` in the moved logbook | The repair writes the move's id floors again, from the old logbooks, so no old number comes back. |

To restore by hand (no command does this). Warning: work recorded after the move stays only in the new logbook, and these steps do not bring it back.

1. Stop every session of this project in Claude and in Codex.
2. In each old logbook folder, replace `tasks.tsv` with `tasks.before-move.tsv`.
3. In each old logbook folder, delete `moved.json`.
4. In `~/.sage/bindings.tsv`, delete the rows that name the new logbook.
5. In `~/.sage/projects.tsv`, delete the row of the new logbook.
6. Rename the new logbook's folder `~/.sage/<folder>` to `~/.sage/.<folder>.restored-<plan>`, where `<plan>` is the move's plan. The board reads no folder whose name starts with a dot, so no task shows twice, and a later move can use the folder name again. Keep it until you are sure.
7. If the plan `~/.sage/moves/<folder>.json` is there (an end check that did not match keeps it), rename it to `<folder>.json.aside`. While it is there, every command of the project refuses.

After a restore, the old move gate moves nothing: to move again, ask the chief for a new preview, and answer a new gate. A new task, gate or milestone takes a number above the move's map, from the rows that the move wrote in the old logbooks' decisions.

**Limits.**

- `plugins.tsv` shows the contract of the last command that each provider ran. A session that started before the update still runs the old code, so the gate asks you to check that every session restarted.
- An older plugin refuses a write to an old logbook, because it does not know the `moved` column. In the new logbook it gives new numbers above the move's floors, but its merge check refuses a moved task: it does not know adoption version 2.
- The move also takes the logbooks of each clone with the same first commit. It leaves out a fork only when both checkouts have a GitHub remote and the two differ: a fork with no GitHub remote moves too, so answer keep, and tell the chief which folder is another project.
- The move first finishes each saved change that an earlier write left in the old logbooks.
- The move prints its steps at the end, not as each one ends: the chief's chat shows them when the command returns.
- Sage finds each provider's legacy logbook through the roots that its adapter names, from its own environment. A provider that runs with a custom `CLAUDE_CONFIG_DIR` or `CODEX_HOME` that the other provider does not see has a root that the other one cannot read, so `init` there may start a shared logbook while that root holds a logbook of the repository, and the move from the other provider does not take it. Keep both settings the same in Claude and in Codex, or unset.

## Where sage keeps things

- **The logbook** of each project: in the shared root (below) when Claude and Codex share it, else `~/.claude/sage/<project>-<hash>/` (in Codex, `~/.codex/sage/<project>-<hash>/`). It holds the tasks, the agent runs, the findings, the verdicts, your answers and the decision trail. So you can leave and come back: a new session on the same Mac continues the work, and Remote Control lets you follow it from a phone.
- **The shared root**: `~/.sage/`, or `SAGE_SHARED_HOME`. It holds the logbooks that Claude and Codex share, `bindings.tsv` (which checkout uses which logbook), `plugins.tsv` (which providers ran) and the cycle counts of the shared logbooks. See [Shared logbooks](#shared-logbooks).
- **The hook's state**: `~/.claude/sage/.hooks/`. It keeps the mode, autopilot and the agent slots, and in `cache/` the answers that the hook keeps between starts: the project root of each checkout (used only while its git files are unchanged), the Mac's id and the compiled hook code. You may delete `cache/` at any time.
- **The pages** of each task: `~/sage-worktrees/<project>-<hash>/pages/<task>/`, outside the logbook. Agents save their research pages and designs there. The chief makes the folder and prints its path.
- **The board's config**: `~/.config/sage-board/`, when you use the board server. It holds `board.json`, `board.log` and `board.pid`, and `board.lock` while `board --ensure` starts the board.
- **The board's login service**, when you install it ([Optional login startup](../../packages/sage-board/README.md#optional-login-startup)): the login file `~/Library/LaunchAgents/dev.sage.board.plist`, and the installed copy of the board in `~/.local/share/sage-board/service/`.
- **The board's old export folder**: `~/.local/share/sage-board/pages/`, when an older board's setup named it. An older board saved its HTML file exports there; the board of today exports nothing.

## The record for measurements

sage keeps the facts that a measurement of its own work needs, such as an eval that replays past reviews. The hooks and the state tool fill them by themselves; only the cause of a bug comes from the chief. No row keeps a command, a message or a secret.

| Fact | Where | Who fills it |
| --- | --- | --- |
| Each hook refusal | `refusals.jsonl` in the logbook folder: the time, the provider, the event, the tool, the rule id, and the role, task and run of the agent | The Claude hook and the Codex gate, at each refusal. The rule id is a fixed name for each check, such as `logbook-write-lead`. |
| Each review run's own result | The `result` and `result_sha` columns of `runs.tsv`: clean, low, medium, high or unreadable, from the report, and the head that the report read | The state tool, when it records a review, QA or evidence-review run at its stop, or at its `run done`, from the report that the hook kept. So a cycle's result stays also when no verdict was recorded. |
| Why a reviewed head was replaced | `heads.jsonl` in the logbook folder: the old and the new head, the old head's verdicts, the task's round and state, the open findings to fix by severity, the merge commits between the heads, and a cause | The state tool, at the first push after a review verdict (the push note of the hook). The cause is the first that holds of: rewrite (the new head does not contain the old one), fix of medium or high findings, main merge, ci repair, fix of low findings only, not recorded. |
| The weighted tokens of each run | The `spend_*` columns of `runs.tsv` | The Claude hook from the agent's transcript; the Codex report check from the session record (see [Sage on Codex](codex.md)). |
| The cause of a bug | The `cause` column of `tasks.tsv`: the merged task (`T12`), the pull request (`PR 44`) or `unknown` | The chief, with `task <T> set cause=...` on the task that fixes the bug. `task add --kind bug-fix` reminds the chief. |
| The trials of speed changes, and each task's arm | `trials.json` in the logbook folder: each trial's task, the sizes and risk flags that it covers, its start and its end; a decision row `trial <T> arm base` or `trial <T> arm trial` for each task | The chief, with `trial start` and `trial stop`; the state tool writes the arm when it frames a task (`task add`, `finding move --to` and the lint task), and prints it. See [Speed trials](#speed-trials). |

The results of CI stay on GitHub: the logbook keeps each task's branch and pull request, so a measurement reads them with `gh run list --branch <branch>`.

## Speed trials

Every speed change runs as a trial on the speed-quality scorecard. Half of the tasks that the trial covers get the change (the trial arm), and half do not (the base arm). The scorecard compares the two arms on four quality bars and on speed, and applies your rule A (G462): a change stays only when each bar holds within its measured noise and the speed gain shows.

**Start and end a trial.** The chief runs these commands; you need to do nothing.

- `trial start <T>` starts the trial of the speed change of task `<T>`. `--sizes` (small,tiny by default) and `--risk` (`any` by default, or `none` for only the tasks with no risk flag) say which tasks it covers. `trial list` shows them.
- Each covered task framed after the start gets its arm at framing, from a hash of the task id and the trial's task id. The chief briefs a task of the trial arm with the change, and a task of the base arm without it.
- A task framed before the start is in neither arm.
- Each trial has its own split, so several trials run on the same tasks at the same time (a factorial): each trial compares half of all its tasks with the other half.
- `trial stop <T> --why "<reason>"` ends the trial: new tasks get no arm of it.

**The first trial: a tighter brief (T1433).** It starts after you update the plugin, when the chief runs `trial start T1433`.

- **Trial arm:** the BUDGET field of the build brief also names the files to change, the test that proves the change and a line budget. The line budget is a guide: the implementer may go past it, and says why in its report.
- **Base arm:** the brief stays as before.
- **Expected gain:** about 5 to 10 of a small build's 22 minutes, 1.2x to 1.6x (estimate; T1425 research, part 4).

**Your line.** `scorecard` prints one line for each trial: its task and name, its result (trial, keep, drop or harm stop), then the measured numbers, base arm first: the PRs merged in each arm, each bar's value in the base arm and the trial arm and its state (holding, held or harm), the build minutes and output tokens, and the next check. A line with sample data:

```text
T1433 Brief budget: trial · measured, base and trial: 12 and 11 PRs merged of 15 and 14 tasks · repair rounds 42% and 45% holding · medium or high verdicts a PR 0.33 and 0.36 holding · failed CI 33% and 27% holding · after the merge 0% and 9% holding · build minutes 26 and 19, output tokens 48k and 30k (medians) · next check at 20 PRs in each arm, hold check at 160
```

**The bars.** Each bar counts merged PRs of the arm; higher is worse. The base and the margin are measured on the 212 small and tiny PRs of the 30 days to 11 December (the T1425 research, part 7).

| Bar | Base | Margin |
| --- | --- | --- |
| Repair rounds: the PR needed a repair round | 44.8% | 7 points |
| Medium or high verdicts: the PR's review and QA verdicts with a medium or high finding, a PR | 0.37 | +0.12 |
| Failed CI: the PR's branch had a failed run on GitHub | 31.1% | 10 points |
| After the merge: a revert on main, or a task whose `cause` names the PR within 14 days of the merge | 1.9% | 3 points |

**The rule.**

- **Harm stop**, checked after each 10 PRs in each arm: stop when, for any bar, the chance that the trial arm is worse reaches 99.9% (99.5% for the bar after the merge). Each arm has a Beta(1, 1) prior.
- **Hold**, checked at 160, 320, 480 and 630 PRs in each arm: a bar holds when the chance that the trial arm is worse by less than its margin reaches 99% (97.5% for failed CI). A bar that holds stays held.
- **Keep**: all four bars hold, and the trial arm's build minutes are lower (one-sided 5%).
- **Drop**: a harm stop; or, after 30 builds in each arm, output tokens base ÷ trial under 0.87; or, at 630 PRs in each arm, a bar does not hold or the build minutes are not lower.

The harm stop in counts, with the base arm at its base (trial arm minus base arm; estimate from 2,000 simulated trials):

| PRs in each arm | 10 | 20 | 30 | 50 | 100 | 200 |
| --- | --- | --- | --- | --- | --- | --- |
| PRs with a repair round | 6 | 9 | 12 | 15 | 22 | 31 |
| Medium or high verdicts | 15 | 18 | 21 | 25 | 32 | 43 |
| PRs with failed CI | 7 | 10 | 12 | 15 | 22 | 30 |
| Reverts or fix tasks | 5 | 7 | 8 | 9 | 10 | 12 |

**How long** (estimate, at 7.1 small and tiny PRs a day): 630 PRs in each arm take about 177 days, and a clear harm stops a trial sooner. A trial with `--risk none` fills more slowly: 96 of 571 small or tiny tasks carry a risk flag, so its arms fill at about 83% of the flow, about 213 days, not 177. The lighter model on small, low-risk builds (lever 9) is such a trial: start it with `--sizes small,tiny --risk none`.

**Limits.**

- Failed CI comes from one read of GitHub's failed pull_request runs since the first trial's start. GitHub lists at most 1,000 of them (about 236 days at 4.2 failed runs a day, estimate). When GitHub does not answer, gives a list that sage cannot read, or lists fewer runs than its count, the line says "not read", and no trial can keep.
- The bar after the merge counts a PR only after the 14 days that follow its merge, so a PR merged less than 14 days ago is not in that bar yet. It counts a fix task only when the chief records its `cause`.
- A build replay of past tasks (choice D of the research) is not built. Its size would come from the measured count of its switch test: tasks = 6.18 × d ÷ 0.07², where d is the share of the 36 test tasks whose two runs differ.
- At the switch line, 9 of 36 (a measured 25%), a build replay needs about 316 replayed tasks. Over 10% to 30%, it needs about 130 to 380 tasks, 250 to 1,500 agent hours (estimate: 2 runs a task, 1 to 2 agent hours each).
- One code reviewer's noise (T1412: two trials of each of 25 fixed heads) is not surely a floor of the repair bar of the whole chain: a cycle has more reviewers, and more reviewers can lower the share of tasks whose two runs differ. So when 9 or more of the 25 heads differ, a build replay likely cannot reach the switch line; it is not certain.

## Troubleshooting

| You see | What to do |
| --- | --- |
| Sage mode did not switch on | Send `sage mode` alone, with no other words, then the request in a new message. Send `sage help` to see every phrase and whether sage mode is on. |
| The chief says that your message was near a phrase | The hook found a phrase with other words, a question mark or a quote mark. Send the exact phrase alone. |
| A phrase did nothing while Claude worked | A phrase that you send while Claude works counts as when you send it alone, but only as the whole message. Send the exact phrase alone ([A message that you send while Claude works](#a-message-that-you-send-while-claude-works)). |
| A new version of sage has no effect | Start a new session (see [To update sage](#to-update-sage)). |
| A merge "waits for review" | The project has `team_review=yes`, and no teammate with write access approved the head commit on GitHub, or a teammate with write access requested changes. Ask a teammate to approve the pull request, then merge again ([Wait for a teammate's approval](#wait-for-a-teammates-approval)). |
| A push is refused because a commit has another email | The project has `commit_email`, and a new commit of the push has another author or committer email. First run `git fetch <remote>`, and push again; only if it is still refused, run the rewrite line of the refusal, then push again. A refusal with no line (a merge commit or a root commit) and a commit by another person go to you: you push them yourself ([The author check at a push](#the-author-check-at-a-push)). |
| A push or a merge is refused: a read "did not answer in" its time, or "the hook's deadline ran out" | GitHub or git was slow. Do what the refusal says, "Run the merge again in a minute" or "Push again in a minute", and tell the chief if it is refused again ([The merge check and the hook's time limit](#the-merge-check-and-the-hooks-time-limit)). |
| A shell command is blocked, and Claude Code says that a hook failed or timed out | Claude Code v2.1.295 or later blocks a shell command when sage's hook does not answer (the `onFailure` block), so nothing ran. Run the command again in a minute. If it is blocked again, start a new session, and tell the chief if that does not help ([The merge check and the hook's time limit](#the-merge-check-and-the-hooks-time-limit)). |
| A merge is refused because the checkout does not have a merge into main | The checkout is old. Run `git fetch origin`, then merge again. For a shallow checkout, run `git fetch --unshallow origin` ([The merge check and the hook's time limit](#the-merge-check-and-the-hooks-time-limit)). |
| A push or a merge is refused | The hook refuses it: a push never writes the default branch, a tag or another chief's branch, never rewrites a remote branch, and an agent never merges ([The push rule](#the-push-rule)). A push also needs a remote URL on `github.com` (not an ssh host alias); when `gh` cannot answer, the hook uses the default branch that the checkout knows. Ask the chief what it needs. |
| A second push to a blank repository is refused | The first push made the task's branch the default branch. The chief creates main, then runs `gh repo edit github.com/<owner>/<repo> --default-branch main`. Both commands ask you, and the hook refuses the move past 20 commits on the default branch, 5 branches or 3 open pull requests. |
| No pull request opens | Check that `gh` is installed and logged in (`gh auth status`), and that the project has a GitHub remote. Without a remote, the work stops at a verified branch. |
| A task waits and nothing moves | Send `show board`. An open question under "Needs you" holds the task until you answer. A task of a milestone waits for your approval of the breakdown, then for its pilot. |
| A pull request does not merge | A merge needs its clean cycles on the exact head commit. A new commit starts again from cycle 1, except a clean merge of main that keeps the pull request's own change the same and passes CI. When a pull request merged into main after the last CI changed one of the same files, the merge check names the files and that pull request: merge main into the branch and wait for CI on the new head. |
| The board line says that the server is not running | The line says why: for example a busy port, or an older board server on the port. See the [board service guide](../../packages/sage-board/README.md). |
| `board --install --login-file` refuses | It needs a `node` command on PATH that does not change at an upgrade. Put a `node` link to your Node in a folder that you own and that is on PATH (for example `~/.local/bin/node`), then run the install again. |

For a question that this page does not answer, send `/sage:sage-help` and your question, for example `/sage:sage-help how do I see the board?`.
