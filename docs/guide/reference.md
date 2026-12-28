# Reference

This page lists the commands of sage's state tool, where sage keeps its files, and what it records for measurements. You rarely run a command yourself: you ask the chief in your own words, and it runs them.

## Commands

The state tool is `skills/sage/sage.mjs` in the plugin's folder; the chief runs it as `sage`. In Codex, the chief calls the logbook tool of the same name ([The logbook tools](codex.md#the-logbook-tools)). The agents' reference, `skills/sage/references/commands.md` in the plugin's folder, gives the options and rules of each command.

<!-- The commands table comes from the code (scripts/guide-tables.mjs): change the code, then run npm run build. -->

Any agent may run the read forms: `help`, `status`, `logbook`, `standing [--all]`, `config`, `task <T>`, `log <T>`, `finding show <T> <key>`, `pages <T>`, `merge-check --sha <sha>`, `board <T> --view task`, `pickup`, `stats [--task <T>]`, `worktrees`, `storage [plan]`, `prior-art [<topic>]`, `sandbox [entries]`, `trial list`, `scorecard` and `stable`. Every other form writes the logbook: only the chief and a lead record there.

| Command | Who runs it |
| --- | --- |
| `sage preview --json <request>` | a chief |
| `sage help` | anyone, also an agent |
| `sage status` | anyone, also an agent |
| `sage logbook` | anyone, also an agent |
| `sage standing [--all]` | anyone, also an agent |
| `sage config` | anyone, also an agent |
| `sage task <T>` | anyone, also an agent |
| `sage log <T>` | anyone, also an agent |
| `sage finding show <T> <key>` | anyone, also an agent |
| `sage pages <T>` | anyone, also an agent |
| `sage merge-check --sha <sha>` | anyone, also an agent |
| `sage board <T> --view task` | anyone, also an agent |
| `sage pickup` | anyone, also an agent |
| `sage stats [--task <T>]` | anyone, also an agent |
| `sage worktrees` | anyone, also an agent |
| `sage storage [plan]` | anyone, also an agent |
| `sage prior-art [<topic>]` | anyone, also an agent |
| `sage sandbox [entries]` | anyone, also an agent |
| `sage trial list` | anyone, also an agent |
| `sage scorecard` | anyone, also an agent |
| `sage stable` | anyone, also an agent |
| `sage run add <T>` | the task's owning chief, or its lead |
| `sage run done <R>` | the task's owning chief, or its lead |
| `sage run usage <R>` | a chief |
| `sage finding add <T>` | the task's owning chief, or its lead |
| `sage finding close <T> <key>` | the task's owning chief, or its lead |
| `sage finding triage <T> <key> <decision>` | the task's owning chief, or its lead |
| `sage finding move <T> <key>` | the task's owning chief |
| `sage verdict <T>` | the task's owning chief, or its lead |
| `sage lint <T>` | the task's owning chief, or its lead |
| `sage round <T>` | the task's owning chief, or its lead |
| `sage task <T> set <key=value>` | the task's owning chief, or its lead |
| `sage pages <T> record <file>` | a chief, or the task's lead |
| `sage task add` | a chief |
| `sage task names` | a chief |
| `sage task-adopt <T>` | the task's owning chief |
| `sage init` | a chief |
| `sage logbook repair` | you, or the chief for you |
| `sage standing add\|retire\|chief` | a chief |
| `sage milestone <M> set release=<name>` | a chief |
| `sage milestone propose [<M>]` | a chief |
| `sage release add` | a chief |
| `sage gate add [<T>]` | a chief; with `<T>`, the task's owning chief |
| `sage gate answer\|undo` | you, or the chief for you |
| `sage log <T> <decision> --why <why> [--owner yes\|done\|done:<code>]` | a chief |
| `sage observe <T>` | a chief |
| `sage config archived=<yes\|no>` | you, or the chief for you |
| `sage config <key=value>` | a chief |
| `sage projects rebuild` | you, or the chief for you |
| `sage move` | you, or the chief for you |
| `sage link` | you, or the chief for you |
| `sage pickup <T>` | a chief |
| `sage chief name <C> [<name>]` | you, or the chief for you |
| `sage storage clean <token>` | a chief |
| `sage message <T>` | a chief, with no chief id |
| `sage misses` | a chief, with no chief id |
| `sage worktrees prune --yes` | a chief, with no chief id |
| `sage stable move --sha <sha>` | a chief |
| `sage board` | a chief, with no chief id |
| `sage prior-art <topic> add` | a chief, with no chief id |
| `sage trial start\|stop <T>` | a chief |

<!-- The end of the commands table. -->

"You, or the chief for you" is your own act: it names no chief, so the line that sage prints works in your terminal too.

## Where sage keeps things

- **The logbook** of each project: in the shared root when Claude and Codex share it, else `~/.claude/sage/<project>-<hash>/` (in Codex, `~/.codex/sage/<project>-<hash>/`). It holds the tasks, the agent runs, the findings, the verdicts, your answers and the decisions. So a new session on the same Mac continues the work.
- **The shared root:** `~/.sage/`, or `SAGE_SHARED_HOME`. It holds the shared logbooks, `bindings.tsv` (which checkout uses which logbook), `plugins.tsv` and the `config.json` with `max_agents` ([Shared logbooks](shared-logbooks.md)).
- **The hook's state:** `~/.claude/sage/.hooks/` (in Codex, `~/.codex/sage/.hooks/codex/`): the mode, autopilot and the agent slots. You may delete its `cache/` folder at any time.
- **The pages** of each task: `~/sage-worktrees/<project>-<hash>/pages/<task>/`, outside the logbook. Agents save their research pages and designs there.
- **The board's config:** `~/.config/sage-board/`, when you use the board server.
- **The board's login service**, when you install it: `~/Library/LaunchAgents/dev.sage.board.plist`, and a copy of the board in `~/.local/share/sage-board/service/`.

## The record for measurements

sage keeps the facts that a measurement of its own work needs. The hooks and the state tool fill them by themselves, and no row keeps a command, a message or a secret.

| Fact | Where |
| --- | --- |
| Each hook refusal, with its rule id, role, task and run | `refusals.jsonl` in the logbook folder |
| The guides (skills, principles and references) of each ended Claude agent: the principles that it started with, and each guide that it opened with the Read tool, the Skill tool or a shell command, with the time of the first opening. Only names and times. `read` is false when sage could not read the agent's record | `guides.jsonl` in the logbook folder; the last line of a run counts |
| Each review run's own result (clean, low, medium, high or unreadable) and its head | The `result` and `result_sha` columns of `runs.tsv` |
| Why a reviewed head was replaced | `heads.jsonl` in the logbook folder |
| The weighted tokens of each run | The `spend_*` columns of `runs.tsv` |
| The cause of a bug: the task or pull request that made it | The `cause` column of `tasks.tsv`, which the chief sets |
| The kind and the place of a fault, and "came back" | The `fault` column of `tasks.tsv`, and a decision row with its date |
| The trials of speed changes, and each task's arm | `trials.json`, and a decision row for each task |

A shell command counts when it did not fail and `cat`, `sed`, `head`, `tail`, `less`, `awk`, `nl` or `bat` is the first word of a part that names the guide. The part gives the guide's full path, or it uses a full path that the same command set earlier: in a variable (`P=/full/folder; cat "$P/x.md"`) or with `cd /full/folder`. A search, a listing, a variable or folder that the command got in another way (such as `P=$(pwd)`, `export P=/full/folder`, a loop or `cd ..`) and all text after `<<` do not count.

A guide with no name in `guides.jsonl` can still be in use. sage does not record a skill that is not a principle and that an agent starts with, such as `report`. A Codex agent has no line, because no test has shown yet what its record holds for an opened guide.

## Speed trials

Every speed change runs as a trial: half of the tasks that it covers get the change (the trial arm), and half do not (the base arm). The chief runs `trial start <T>` and `trial stop <T>`, and `scorecard` prints one line for each trial.

The scorecard compares the two arms on four quality bars (repair rounds, medium or high verdicts, failed CI, and fixes after the merge) and on speed. A change stays only when each bar holds within its measured noise and the speed gain shows. When the two reviews of one head differ on 9 or more of 25 fixed heads, a build replay of past tasks likely cannot reach the switch line ([Reviewer replay](../evals/reviewer-replay.md)).
