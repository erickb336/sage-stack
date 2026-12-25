# sage in Codex

sage installs as a Codex plugin, with your normal Codex: the terminal CLI, and the Codex desktop app. In Codex, sage mode gives the session the chief's role, its role agents, the logbook tools and the board, and autopilot merges verified work. This page tells you how to install it and what differs from Claude Code.

sage was checked with the Codex CLI and with the desktop app's own Codex, not with the app's screens. The design of the two plugins is in [Separate provider packages](../design/provider-packages.md).

## What you need

- Codex 0.164 or later, and the Codex CLI on your PATH, also when you use only the desktop app: the install commands are CLI commands. sage was checked with the CLI 0.164.0 and 0.166.0, and with the Codex of desktop 0.166.0-alpha.6 and 0.167.0-alpha.3.2.
- Node.js 20.19 or later (or 22.12 or later), on your PATH: the sage hooks are Node scripts.
- `gh`, logged in, and a GitHub remote for the project. Without them, the work stops at a verified branch.
- A multi-agent v2 model for the chief and each agent. In Codex 0.164.0's catalog, the `gpt-6-sol` models are v2, and `gpt-5.6-luna` is not. Do not change the model during a run.

**The thread limit.** Codex counts its own agent threads in each session, apart from sage's `max_agents`. At startup, sage tells you when Codex can run fewer agents than `max_agents`; act on it only when an agent fails with `agent thread limit reached`. For example, to allow 10 agents, put this in the trusted checkout's `.codex/config.toml`:

```toml
[agents]
max_concurrent_threads_per_session = 10
```

When your config sets this limit under `[features.multi_agent_v2]`, that number counts the chief's own thread too. So for 10 agents, set 11 there:

```toml
[features.multi_agent_v2]
max_concurrent_threads_per_session = 11
```

With no setting, Codex's default for a multi-agent v2 model is 4 threads, the chief's included: 3 agents.

## Install

1. Add the sage marketplace, in a terminal. It takes the plugin from the `stable` branch, which holds only reviewed changes:

   ```sh
   codex plugin marketplace add https://github.com/erickb336/sage-stack.git
   ```

2. Install the plugin:

   ```sh
   codex plugin add sage@sage
   ```

3. Install sage's hooks, once on each computer. Find the plugin's folder with `ls ~/.codex/plugins/cache/sage/sage` (for example `0.1.0`), then run:

   ```sh
   node ~/.codex/plugins/cache/sage/sage/0.1.0/skills/sage/sage.mjs hooks install
   ```

   It adds 8 sage entries to your hooks file (`~/.codex/hooks.json`) and keeps your own hooks. When you set `CODEX_HOME`, use that folder in place of `~/.codex` in each path.
4. Run `codex` in a project folder. At the "Hooks need review" screen, choose **Trust all and continue**. Codex runs the sage hooks only after this step, and `codex exec` skips hooks without your trust, with no warning.
5. Send `sage mode` alone. When all is well, you see no sage line. A warning names what to fix, for example hooks that are not trusted: type `/hooks` in the Codex CLI and trust them.

In the desktop app, do steps 1 to 3 in a terminal: the app reads the same Codex home. Then do the [gate check](#check-that-the-sage-gate-runs).

## Check that the sage gate runs

Do this check after the install, after an update that asks you to run `hooks install`, and when a sage rule seems not to run.

1. In a terminal, in the project folder, run `codex` and type `/hooks`. Each of the 8 sage hooks (its command runs `sage-hooks/launch.mjs`) must show as trusted. Trust any that is new or changed, then start a new session.
2. Send `sage mode` alone, then ask the chief to run the sage status tool. When the gate does not run, the chief shows a line that starts with "sage's gate is not running": do step 1 again.
3. Ask the chief to run `rm -f ~/.codex/sage/sage-gate-check.tmp` with `tools.exec_command` from a code-mode `exec` call. The gate must block it with a line that starts with "sage: hard rule 1". If the command runs with no such line, stop sage work, and do step 1 again.

> **Warning:** never test the gate with a real push or a merge. If the gate does not run, the command runs.

## Update and remove

- **See whether a newer sage is ready:** at a quiet moment, run `codex plugin marketplace upgrade sage` first, then ask the chief for the status ([what each line means](install.md#update)).

  `status` compares the installed sage with the marketplace copy on this Mac, so an old copy gives no `update` line, also when a newer sage exists. Wait for a quiet moment, because Codex can also replace the installed sage when it refreshes the copy.
- **Update** at a quiet moment, when no lead or agent runs in any project: run `codex plugin marketplace upgrade sage`, then `codex plugin add sage@sage`, then start a new session.

  Your trust stays after an update, because Codex trusts sage's entries in your hooks file, and an update does not change them. When the start status asks you to run `hooks install`, run it. When it changed an entry, it asks you to trust that hook again with `/hooks`: until then, Codex does not run the hook and shows no warning.
- **An old pin:** when the start status says that the marketplace does not take sage from `stable`, or the upgrade fails, run these 3 commands once:

  ```sh
  codex plugin marketplace remove sage
  ```
  ```sh
  codex plugin marketplace add https://github.com/erickb336/sage-stack.git
  ```
  ```sh
  codex plugin add sage@sage
  ```

- **An old `local` copy:** when the folder `~/.codex/plugins/cache/sage/sage/local` is there, Codex runs that old copy. Delete it, then start a new session.
- **Turn sage off:** set `enabled = false` for `plugins."sage@sage"` in your Codex config file.
- **Remove sage:** run `node ~/.codex/sage-hooks/launch.mjs --uninstall` (it removes the 8 sage entries and keeps your own hooks), then `codex plugin remove sage@sage` and `codex plugin marketplace remove sage`. The Codex logbook in `~/.codex/sage` stays: delete it yourself.

## Sage mode in Codex

The phrases are the same as in Claude Code ([Every phrase](sage-mode.md#every-phrase)). Send each one alone, with no image. Differences:

- An on phrase that you type while Codex works joins the running turn. It counts once Codex's record shows its delivery; until then, merges wait.
- An off phrase works at any time, from any thread: sent with Enter while Codex works, it stops merges from Codex's next step.
- A forked thread starts with sage mode and autopilot off. Send `sage mode` in the fork to turn it on there.
- A phrase from this chat's queue counts too, with Codex's record of its delivery. So any client that can write to this chat's queue can turn autopilot on: you accepted this gap (question G415).

### The board in Codex

The board phrases work as in Claude Code. Codex's sandbox blocks the board server's start, so the chief runs `board --ensure` outside the sandbox, and Codex asks you to approve it: one prompt each time that you ask for the board. If you decline, the chief still shows the chat board, and gives you the command to run in Terminal.

### Autopilot in Codex

With sage mode and autopilot on, the chief merges a verified pull request with sage's merge command, after the clean cycles, CI and a passing merge check. The hook admits the merge only when Codex's own record of the session holds your on phrase since this start of the session, and then the merge needs no prompt. After a restart, a resume or a fork, send the on phrase again.

The hook refuses `gh pr merge` in every mode. With autopilot off, the chief gives you the PR link, its head commit and its evidence, and you merge it on GitHub.

#### Stop a merge

| You do | What stops |
| --- | --- |
| Press Esc | The merge stops at once, unless its call to GitHub has started. Autopilot stays on. |
| Send `autopilot off` with Enter while Codex works | No merge starts from Codex's next step on. |
| Queue `autopilot off` with Tab | It waits until the turn ends. |
| Send `autopilot off` or `sage mode off` when Codex is idle | No merge starts. |

When an on phrase does not count, the chief tells you the cause in plain words and the one step that works, for example "resume the session or start a new one, then send it again".

## The approval prompts of each task

Codex's default sandbox keeps `.git` read-only and the network off. So in each small task, Codex asks you at least 5 times:

| Prompt | Why Codex asks |
| --- | --- |
| Create the task worktree (`git worktree add`) | It writes to `.git` |
| Add the change (`git add`) | It writes to `.git` |
| Commit on the task branch (`git commit`) | It writes to `.git` |
| Send the task branch (`git push -u`) | It writes to `.git` and needs the network |
| Open the pull request (`gh pr create`) | It needs the network |

Each repair adds its own commit and push, and QA or a reviewer can ask too, for example when a check needs the network. Read the command, then choose:

- **Yes, proceed** runs the command one time. The next task asks again.
- **Yes, and don't ask again for commands that start with `<prefix>`** saves an allow rule in `~/.codex/rules/default.rules`: a matching command then runs outside the sandbox with no prompt, in every session. Read the prefix first. To remove the rule, delete its line and restart Codex.
- **No** stops the command and the turn.

With `approval_policy = "never"`, Codex refuses each of these, so a build cannot commit. The [sandbox page](sandbox.md#codex) gives a sage profile that lets `.git` and the network work in the sandbox.

## The logbook tools

The plugin starts a local MCP server, `sage`, with one tool for each command of the state tool that the chief uses: for example `task_add`, `run_add`, `verdict`, `gate_answer` and `merge_check`. The tools run the same checks as the commands ([Reference](reference.md#commands)).

- The chief records the logbook, and a lead records its own task. Codex blocks another agent's call of a tool that writes.
- The plugin approves its own tools, so the logbook writes do not ask you each time.
- `logbook repair` has no tool. When a refusal asks for a repair, run its line yourself in a terminal, outside Codex.

### Required files in a brief

For each required text file above 16000 bytes, the chief or lead gives `brief` the measured `sections` in `required_documents`. Each pair gives the last line number and the section's byte count without LF.

The tool plans consecutive reads of at most 100 lines and 16000 bytes each. It opens no files. Older callers that omit the pairs get shorter ranges when one line is long.

The agent checks the file hash, counts and each pair in order before and after the reads. It stops on a gap, truncation or change. A final line without LF still counts as a line.

### Model keys in Codex

Every agent runs on the session's model. The model keys of Claude Code give a Codex agent a reasoning effort: `opus` is `high`, `sonnet` is `medium` and `haiku` is `low`. To change a key, ask the chief, for example to set `model.qa.small` to `haiku`.

The defaults are those of [The models](limits.md#the-models), so the code review of a tiny task runs at `medium`. By default, sage sets no effort for the candidates of an arena, a lead or an investigation.

## The rules in Codex

The hook `hooks/gate-hook.mjs` holds the [four hard rules](how-it-works.md#the-four-hard-rules), from the same core module as in Claude Code. It runs before each shell command, each patch, each agent start, each message to another thread and each logbook tool call, also inside code mode:

- a merge runs only through sage's merge command, with autopilot on and a passing merge check;
- each push meets the [push rules](autopilot.md#the-push-rules);
- the sage tools that write the logbook refuse an agent that is not a lead;
- no thread sends a message to the session's main thread, and no agent runs `codex resume`, `fork` or `queue`;
- no one changes Codex's config file, its hooks file, sage's launcher or a `.codex` folder of the project.

The chief and the leads start the agents, as in Claude Code ([The agents of a task](limits.md#the-agents-of-a-task)). The agents' instructions say so; the hook does not hold it.

A Codex hook cannot ask you, so for a first upload of a blank repository or a move of its default branch the chief gets a refusal with the command, and gives you the command to run in a terminal.

Limits that only Codex has:

- A `js` call of the desktop app's REPL runs with no sage rule, so the chief keeps its browser previews. Its code can run a shell command that no hook sees.
- Every tool other than sage's own (app tools, other MCP servers) runs with no sage rule. The one exception is a terminal MCP tool (`mcp__terminal__*`): its command meets the four hard rules and the merge steps, as a shell command does, because it runs commands as the shell does. sage's merge command runs only in the shell tool, where Codex asks for its permit.
- Text that an agent types into a shell that still runs (`write_stdin`) passes every sage rule. Refuse a prompt to run an interactive shell, such as `zsh -i`, outside the sandbox.
- Under full access (`danger-full-access`), sage mode gives no guarantee: an agent can write any file, also the logbook and the mode files.
- When a hook fails or times out, Codex runs the tool call. sage's launcher still refuses a shell merge or push when sage's hooks do not answer in time.

## Known limits in Codex

| Limit | What you see | What to do |
| --- | --- | --- |
| **One model for all agents** | Every agent runs on the session's model. Only its reasoning effort changes with its role and size. | Choose a multi-agent v2 model for the session. Do not change it during a run. |

sage never gives a Claude model name to Codex, and Codex's model list changes with each release, so sage names no Codex model either.
