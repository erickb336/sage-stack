# Troubleshooting

Find what you see in the first column. For a question that this page does not answer, send `/sage:sage-help` and your question, for example `/sage:sage-help how do I see the board?`.

| You see | What to do |
| --- | --- |
| Sage mode did not switch on | Send `sage mode` alone, with no other words, then the request in a new message. Send `sage help` to see every phrase and whether sage mode is on ([The exact phrase](sage-mode.md#the-exact-phrase)). |
| The chief says that your message was near a phrase | The hook found a phrase with other words, a question mark or a quote mark. Send the exact phrase alone. |
| A line says that the sage hook could not read or save the sage mode, or that the mode file was damaged | Your phrase switched nothing. After an off phrase, press Esc to stop the work now. Then follow [When sage cannot read or save the mode](sage-mode.md#when-sage-cannot-read-or-save-the-mode). |
| A new version of sage has no effect | Start a new session ([Update](install.md#update)). |
| A merge "waits for review" | The project has `team_review=yes`, and no teammate with write access approved the head commit, or a teammate requested changes ([Team review on GitHub](team-review.md)). |
| A push is refused because a commit has another email | Run `git fetch <remote>` and push again. If it is still refused, the agent runs the rewrite line of the refusal. A merge commit, a root commit or another person's commit goes to you ([The commit identity of agents](autopilot.md#the-commit-identity-of-agents)). |
| A merge is refused: a read "did not answer in" its time, or "the hook's deadline ran out" | GitHub or git was slow. Run the merge again in a minute, and tell the chief if it is refused again. |
| A push is refused: "the hook cannot see which branch this push sends" | Name the branch: `git push -u origin <branch>` ([The push rules](autopilot.md#the-push-rules)). |
| A shell command is blocked, and Claude Code says that a hook failed or timed out | Nothing ran. Run the command again in a minute. If it is blocked again, start a new session. |
| A merge is refused because the checkout does not have a merge into main | Run `git fetch origin`, then merge again. For a shallow checkout, run `git fetch --unshallow origin`. |
| A push or a merge is refused | A push never writes the default branch, a tag or another chief's branch, never rewrites a remote branch, and an agent never merges ([The push rules](autopilot.md#the-push-rules)). Ask the chief what it needs. |
| A second push to a blank repository is refused | The first push made the task's branch the default branch. The chief creates main, then moves the default branch to it: both commands ask you. |
| No pull request opens | Check that `gh` is installed and logged in (`gh auth status`), and that the project has a GitHub remote. |
| A task waits and nothing moves | Send `show board`. An open question under "Needs you" holds the task until you answer. A task of a milestone waits for your approval of the breakdown, then for its pilot. |
| A pull request does not merge | A merge needs its clean cycles on the exact head commit, and a new commit starts again from cycle 1 ([What a merge needs](autopilot.md#what-a-merge-needs)). When another pull request changed the same files on main, merge main into the branch and wait for CI. |
| A line says that a report "is kept, but not recorded yet" | The report is safe: the logbook was busy when its agent stopped. Do nothing: the next write of any session records it. When the line gives another reason after the colon, send the line to the chief. |
| A run waits as "queued" | The Mac runs as many sage agents as `max_agents` allows ([The agent limit](limits.md#the-agent-limit)). |
| The board line says that the server is not running | The line says why, for example a busy port ([Change the board's port](board.md#change-the-boards-port)). |
| `board --install --login-file` refuses | Put a `node` link to your Node in a folder that you own and that is on PATH (for example `~/.local/bin/node`), then run the install again. |
| In Codex, no sage line shows and sage mode does not start | The sage hooks are not trusted. Type `/hooks` in the Codex CLI and trust them ([Check that the sage gate runs](codex.md#check-that-the-sage-gate-runs)). |
