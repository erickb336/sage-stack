# The working rules

Each agent in sage mode reads this page before it starts, in Claude Code and in Codex. It gives what the sage hook refuses, and how to work where nothing refuses. Four hard rules refuse. The rest is up to you.

## The four hard rules

A refusal by a hard rule starts with `hard rule <n>` and gives the way forward. Two answers have no number: a start that the logbook cannot take, and a sage tool of Codex that is not for your role. Use the form that it names, or stop and put the command in your report. Never work around it. "Your" in a rule's name is the owner's.

| Rule | What it refuses | The way forward |
| --- | --- | --- |
| 1. Your settings and credentials | A write into the owner's settings, shell files and credential files, the installed plugins, the board's state or a logbook file. A read of a credential file, and of the environment of a process (`ps eww`) | Change the logbook with the state tool. For the rest, ask in your report |
| 2. Main and the merge | A push to main, to a tag or to another chief's branch, a force-push, a commit with another email, a merge by an agent, a verdict that is the chief's, the move of `stable` | Push your task's branch by its name. Report the pull request as ready |
| 3. No destroyed work | A removal, a move or a reset of a place that is not your own: the main checkout, another worktree, a `.git` folder, the pages folder. `git checkout <file>` and `git rm -f` count too. `git stash drop` and `git stash clear`. `pkill`, `killall` and `launchctl` (the chief may run these three) | `git worktree remove <path>` without `--force`. `kill <process id>` for a process that you started |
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
- **The cloud:** a deploy, spending and a delete of data wait for a gate.

## Known limits

- The hook reads the plain forms of a command. It does not read a path in a variable, code in a script, or text piped into a shell. When the folder of a push, or of a git command that throws work away, is in a variable or a `$(…)`, or after `cd -`, your current folder and the last folder that the hook could read both count. So they do for `git worktree remove --force` of a path in a variable, and for a literal path (not `.` or `*`) that you remove after such a `cd`. For a push whose branch is in one, your current checkout counts. A plain value that the same command sets is read, but not in a line with a `case` word in parentheses, a backtick in quotes or `$'…'`. A value that `source` changes is not seen.
- In Claude Code, no hook sees an MCP tool, except a terminal tool.
- The email check does not see a commit that the same line makes before its push.
- On a logbook that is not shared, only the hard rules check a lead's writes.
