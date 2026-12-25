# The working rules

Each agent in sage mode reads this page before it starts, in Claude Code and in Codex. It gives what the sage hook refuses, and how to work where nothing refuses. Four hard rules refuse. The rest is up to you.

## The four hard rules

A refusal by a hard rule starts with `hard rule <n>` and gives the way forward. An answer with no number is not a hard rule, for example at a start that the logbook cannot take, a report with a missing field, the end of a lead while its helper runs, a sage tool of Codex that is not for your role, a state tool write that names another chief, or a call that the hook could not read. Use the form that it names, or stop and put the command in your report. Never work around it. "Your" in a rule's name is the owner's.

| Rule | What it refuses | The way forward |
| --- | --- | --- |
| 1. Your settings and credentials | A write into the owner's settings, shell files and credential files, the installed plugins, the board's state or a logbook file. A read of a credential file and, for an agent, of the environment of a process (`ps eww`) | Change the logbook with the state tool. For the rest, ask in your report |
| 2. Main and the merge | A push to main, to a tag or to another chief's branch, a force-push, a merge by an agent, `gh repo edit --default-branch`, a verdict or a move of `stable` that is the chief's. When the project sets `commit_email` or `stable=yes`: a push of a commit with another email, or of `stable` | Push your task's branch by its name. Report the pull request as ready |
| 3. No destroyed work | A removal, a move or a reset of a place that is not your own: the main checkout, another worktree, a `.git` folder, the pages folder. `git checkout <file>` and `git rm -f` count too. Each such git command in a folder that the hook cannot read, also in your own worktree. `git stash drop` and `git stash clear`. `pkill`, `killall` and `launchctl` (the chief may run these three) | `git worktree remove <path>` without `--force`, never `rm -rf` in a loop over task folders. `git -C <the folder, written out> …`. `kill <process id>` for a process that you started |
| 4. Your yes | The first upload of a blank repository, the move of its default branch, each `gh` write but `gh pr create`, `comment` and `edit` (the chief may run more, such as `gh pr ready` and `gh issue create`), the forms that record the owner's answer, a message to the main thread in Codex, and `codex resume`, `fork` and `queue` | Put the question or the command in your report. The chief asks the owner first, also before `gh repo create`, `gh release create` and `gh repo edit`: no hook stops the chief there |

Your own place is your run's scratch folder, `<scratch>/<run id>/`. An implementer, a designer and an arena judge also own the worktree of their branch. The chief and a lead own the temp folder.

## Guidance

- **Files:** write in your task's worktree or in your run's scratch folder. Reviewers, QA and the other read-only roles report a problem and do not fix it.
- **The logbook:** only the chief and a lead record in it, with the state tool. Anyone may read it.
- **Git:** do not use `git stash`, because all worktrees share one list. To see another commit, use `git show <sha>:<path>` or a detached worktree in your scratch folder.
- **Processes:** stop only a process that you started. Code under test uses a fake process list and a fake `kill`.
- **Push:** push your task's branch with `git push origin <branch>`.
- **Messages:** message only your lead or the chief.
- **The board:** do not start, stop or move the owner's board.
- **Starts:** a lead is named `lead-T<n>`, and a helper is named by its run id.
- **Brief and report:** a brief has its ten fields, and a report its seven.
- **Proofs:** a proof command only reads, runs no inline code, and writes only in your scratch folder.
- **The cloud:** a deploy, spending and a delete of data wait for a gate. One exception, for a repair with full access, is in the cloud guide (`skills/cloud-work/SKILL.md`, part 4).

## Known limits

- The hook reads the plain forms of a command. It does not read a path in a variable, a path that `xargs` gets from a pipe (or puts in place of `%`), code in a script, or text piped into a shell. It cannot read a folder in a variable, a pattern or a `$(…)`, or a folder after `cd -`: there, rule 3 refuses a git command that throws work away, and `git worktree remove --force`. For a push, and for a literal path (not `.` or `*`) that you remove, your current folder and the last folder that the hook could read both count. For a push whose branch is in one, your current checkout counts. A plain value that the same command sets is read, but not a value with a space, a value made from another value of the same `export`, a value whose name is also a plain word in the command (`file=…; curl -F "file=@$file"`), or a value in a line with a `case` word in parentheses, a backtick in quotes or `$'…'`. A value that `source` changes is not seen.
- No rule reads these forms: `find -exec` with `sh -c` or `mv`; `GIT_DIR=`, `GIT_WORK_TREE=` and `git -c core.worktree=…`, where the folder in which git starts counts; `trap`; a path that a shell function gets as its argument; `chdir`; `rm` and `mv` after a `cd` with a pattern; `git submodule foreach`, `git read-tree`, `git checkout-index` and `git mv -f`; and, in curl, `file://`, `;headers=@<file>`, `--expand-data @<file>`, `--url @<file>`, `-T '{<file>,x}'`, a shortened long option (`--data-bin @<file>`), or a file joined to `-K`, `-E` or `-b`. A read with `dd if=` passes too.
- The worktree where the owner's session is open counts as the implementer's own when it has a detached HEAD (also during a rebase), because no branch then tells whose it is, or when the hook does not know the task. For a designer and an arena judge, it counts when the hook does not know the run's branch.
- In Claude Code, no hook sees an MCP tool, except a terminal tool.
- The email check does not see a commit that the same line makes before its push.
- On a logbook that is not shared, only the hard rules check a lead's writes.
