# Shared logbooks

A shared logbook is one logbook that Claude and Codex both use for a project, in the shared root (`~/.sage`, or `SAGE_SHARED_HOME`). With it, a Claude chief and a Codex chief work on one list of tasks, and the board shows one project. This page tells you how a project gets one, and which session takes which task.

## How a project gets one

- **A new project:** `sage init` makes a shared logbook when both plugins are updated (contract 2 in `plugins.tsv`) and no provider has a logbook of the repository yet. Else it makes a logbook for one provider, as before.
- **An existing project:** ask either chief to move the project ([Move an existing project](#move-an-existing-project)).
- **A second clone, or a moved checkout:** a command there stops and the chief asks you one choice: link to the project, or start separate. A fork with another GitHub remote is recommended to start separate.

The chief runs a link (`sage link --to <folder>` or `sage link --separate`) only after your answer. No command changes the answer later.

## One list of work

- All sessions of a project, Claude and Codex, share one list of tasks. Each task names the chief that works on it, and only that chief changes it, pushes its branch or merges it.
- **A free session takes the next task itself,** with no question to you. It takes the task nearest to its merge first, then the tasks of P0 and P1 that did not start. A task of P2 or P3 that did not start waits for your word.
- **`sage pickup` prints the list,** and `sage pickup T12` takes a task. A task is not free in these cases:

| Not free | Until |
| --- | --- |
| An agent works on it, or waits for a place | 30 minutes after the last agent ends |
| A question waits for you | 30 minutes after your answer |
| You told a session to wait with it | 30 minutes after its session ends the wait |
| You answered "keep held" to its hold question | You say what comes next |
| Its session put it on hold | That session or you move it on |
| You gave it to Claude or to Codex | You take that back: "Any session may take T12" |
| It is verified, and autopilot is off in its session | You merge it |
| It changed in the last 30 minutes | 30 minutes after its last change |

- **When a session stops,** its agents, its questions, its holds and the 30 minutes no longer keep its tasks. Your words to wait and your "keep held" still do. A session is stopped when it ended cleanly, when its program is surely gone, or after 8 h with no action, no agent at work and no open question of yours.
- **Your answer on the board** to a question of a stopped session goes to the next session that works in the project.
- **Your words stay with the task:** the session that takes it sees your request, your answers and what you said at each earlier take, the newest last. They still hold, and a later word counts before an earlier one.
- **When you tell a session to wait with a task,** it writes your words on the task with `sage log`. No other session then takes it without your word. The list shows it under "Not free yet", with your words and the day, when no agent works on it, no question is open and it waits for no other task.
- **The merge waits too,** until the session that has the task ends the wait with a line that says so: `sage log T12 "<why the wait ends>" --why "<reason>" --owner done`. It does that when your condition is met or you agree, and no other line ends the wait. A session that takes the task later sees your words at the take, and the same rule holds for it.
- **Two waits end one by one.** When you told two chats to wait with one task, for example until Friday and until the lawyer has read it, the end of one wait leaves the other. sage gives each wait a code, and the line that ends it names that code: `--owner done:<code>`.
- **When you say something else about a task of another session,** such as "make the button blue", the session that hears it writes your words on the task as a plain line. A session can also leave a note of its own there. Such a line holds only the merge, until the session that has the task answers it, and it does not keep the task from a free session.
- **Your word is enough:** say "Take T12 now" in any chat. That chief takes T12 also when it is not free, and the agents that work on it, or wait for a place, end. The branch and the pull request stay.
- **For one side only:** say "T12 is for Codex", and only a Codex session takes it.
- A task that moves between Claude and Codex runs one fresh cycle of reviews and QA before it merges.
- **Names:** to name a chief, rename it on the board, or ask the chief, for example "name C2 Night shift".

## Move an existing project

The move takes the open work of a project's Claude and Codex logbooks into one shared logbook. It runs once, after one question, and no command undoes it.

1. Update sage in Claude and in Codex, and restart both sessions.
2. Tell either chief to move the project. The chief shows you a preview, which changes nothing.
3. Answer the move question: move, or keep.
4. The chief moves the project and shows the end check. The board in either provider then shows one project.

- Each open task moves with a new number and with no chief, so any session can take it. Its PR, branch, round and the steps that the chief added stay, and a task that was verified goes back to reviewing.
- Finished tasks, the runs, the verdicts and the pairs of your taste page stay in the old logbooks, read-only; your taste lines move. The new logbook has a map page of old and new numbers, `move-map.html`.
- The preview refuses while a run runs, and while a plugin is not updated. It names each cause.
- When the Mac sleeps during the move, every command of the project refuses and names the one command that finishes it. The chief runs it at once.

## Counts and the board

- A shared project reads the cycle counts and `max_rounds` from the `config.json` of the shared root. The model keys and `arena` stay in each provider's root.
- After an update in Claude and in Codex, stop a running board server with the `board --stop` command that `board --ensure` prints, then ask for the board again ([A shared project on the board](board.md#a-shared-project-on-the-board)).
