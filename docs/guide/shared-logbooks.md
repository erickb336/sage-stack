# Shared logbooks

A shared logbook is one logbook that Claude and Codex both use for a project, in the shared root (`~/.sage`, or `SAGE_SHARED_HOME`). With it, a Claude chief and a Codex chief work on one list of tasks, and the board shows one project. This page tells you how a project gets one, who owns each task, and how a task passes to another chief.

## How a project gets one

- **A new project:** `sage init` makes a shared logbook when both plugins are updated (contract 2 in `plugins.tsv`) and no provider has a logbook of the repository yet. Else it makes a logbook for one provider, as before.
- **An existing project:** ask either chief to move the project ([Move an existing project](#move-an-existing-project)).
- **A second clone, or a moved checkout:** a command there stops and the chief asks you one choice: link to the project, or start separate. A fork with another GitHub remote is recommended to start separate.

The chief runs a link (`sage link --to <folder>` or `sage link --separate`) only after your answer. No command changes the answer later.

## One chief owns each task

- Each task names its owning chief. The chief that adds a task owns it. A write on another chief's task, and a push of its branch, is refused and names the owning chief.
- **Pick-up:** the work of a session that surely stopped passes to the next chief that writes, with one line to you and no question. A session is stopped when it ended cleanly, when its program is surely gone, or after 8 h with no action, no agent at work and no open question of yours.
- **Hand a task to another chief:** a live chief keeps its work, so tell either chief to take the task over, and answer the takeover question. The branch and the pull request stay. A task that moves between Claude and Codex runs one fresh cycle of reviews and QA before it merges.
- **Names:** to name a chief, rename it on the board, or ask the chief, for example "name C2 Night shift".

## Move an existing project

The move takes the open work of a project's Claude and Codex logbooks into one shared logbook. It runs once, after one question, and no command undoes it.

1. Update sage in Claude and in Codex, restart both sessions, and trust the Codex hooks again with `/hooks`.
2. Tell either chief to move the project. The chief shows you a preview, which changes nothing.
3. Answer the move question: move, or keep.
4. The chief moves the project and shows the end check. The board in either provider then shows one project.

- Each open task moves with a new number, and starts unclaimed. Its PR, branch and round stay, and a task that was verified goes back to reviewing.
- Finished tasks, the runs and the verdicts stay in the old logbooks, read-only. The new logbook has a map page of old and new numbers, `move-map.html`.
- The preview refuses while a run runs, and while a plugin is not updated. It names each cause.
- When the Mac sleeps during the move, every command of the project refuses and names the one command that finishes it. The chief runs it at once.

## Counts and the board

- A shared project reads the cycle counts and `max_rounds` from the `config.json` of the shared root. The model keys and `arena` stay in each provider's root.
- After an update in Claude and in Codex, stop a running board server with the `board --stop` command that `board --ensure` prints, then ask for the board again ([A shared project on the board](board.md#a-shared-project-on-the-board)).
